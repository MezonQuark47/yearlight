extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{
        storage::Persistent as _, Address as _, AuthorizedFunction, Events as _, Ledger as _,
        MuxedAddress as _,
    },
    token::{StellarAssetClient, TokenClient},
    xdr::ToXdr,
    Address, BytesN, Env, Event, MuxedAddress, String, Vec,
};

use crate::{catalogue::hash_pair, DataKey, Error, Gift, Star, Yearlight, YearlightClient};

const LUMEN: i128 = 10_000_000;
/// 23 December 2026.
const TONIGHT: i32 = 20_810;
/// 14 June 1987.
const DAY: i32 = 6_373;
const WORDS: [u8; 32] = [7; 32];

/// Stars along the road of `DAY`, nearest first. Tonight its light has travelled 14,437 days.
const NEAR: Star = star(3591, 1_551, 2);
const TONIGHTS: Star = star(2292, 14_438, 5);
const NEXT_YEAR: Star = star(4000, 14_700, 4);

const fn star(number: u64, light_days: u32, error_days: u32) -> Star {
    Star { number, light_days, error_days }
}

/// A catalogue built in the test, hashed the way `web/src/lib/merkle.ts` does it.
struct Catalogue {
    levels: std::vec::Vec<std::vec::Vec<BytesN<32>>>,
    stars: std::vec::Vec<Star>,
}

impl Catalogue {
    fn new(env: &Env, stars: &[Star]) -> Self {
        let mut levels = std::vec![stars.iter().map(|s| s.hash(env)).collect::<std::vec::Vec<_>>()];
        while levels.last().unwrap().len() > 1 {
            let level = levels.last().unwrap().chunks(2);
            let level = level.map(|pair| match pair {
                [a, b] => hash_pair(env, a, b),
                odd => odd[0].clone(),
            });
            let level = level.collect();
            levels.push(level);
        }
        Self { levels, stars: stars.to_vec() }
    }

    fn root(&self) -> BytesN<32> {
        self.levels.last().unwrap()[0].clone()
    }

    fn proof(&self, env: &Env, star: &Star) -> Vec<BytesN<32>> {
        let mut index = self.stars.iter().position(|s| s.number == star.number).unwrap_or(0);
        let mut path = Vec::new(env);
        for level in &self.levels[..self.levels.len() - 1] {
            if let Some(sibling) = level.get(index ^ 1) {
                path.push_back(sibling.clone());
            }
            index /= 2;
        }
        path
    }
}

struct Scene {
    env: Env,
    contract: Address,
    lumens: Address,
    catalogue: Catalogue,
    admin: Address,
    giver: Address,
    hospice: Address,
    link: SigningKey,
}

/// What a contract call came back with, without the SDK's nesting.
type Outcome = Result<(), Option<Error>>;

macro_rules! outcome {
    ($call:expr) => {
        match $call {
            Ok(_) => Ok(()),
            Err(Ok(error)) => Err(Some(error)),
            Err(Err(_)) => Err(None),
        }
    };
}

impl Scene {
    fn new() -> Self {
        Self::with_stars(&[NEAR, TONIGHTS, NEXT_YEAR])
    }

    fn with_stars(stars: &[Star]) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let lumens = env.register_stellar_asset_contract_v2(admin.clone()).address();
        let catalogue = Catalogue::new(&env, stars);
        let contract = env.register(Yearlight, (admin.clone(), lumens.clone(), catalogue.root()));
        let scene = Self {
            giver: Address::generate(&env),
            hospice: Address::generate(&env),
            link: SigningKey::from_bytes(&[42; 32]),
            env,
            contract,
            lumens,
            catalogue,
            admin,
        };
        scene.set_day(TONIGHT);
        scene.fund(&scene.giver, 1_000);
        scene.yearlight().list_cause(&scene.hospice, &scene.text("Test hospice"));
        scene
    }

    fn yearlight(&self) -> YearlightClient<'_> {
        YearlightClient::new(&self.env, &self.contract)
    }

    fn balance(&self, of: &Address) -> i128 {
        TokenClient::new(&self.env, &self.lumens).balance(of)
    }

    fn fund(&self, who: &Address, lumens: i128) {
        StellarAssetClient::new(&self.env, &self.lumens).mint(who, &(lumens * LUMEN));
    }

    fn set_day(&self, day: i32) {
        self.env.ledger().set_timestamp(day as u64 * 86_400 + 43_200);
    }

    fn text(&self, text: &str) -> String {
        String::from_str(&self.env, text)
    }

    fn key(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, self.link.verifying_key().as_bytes())
    }

    fn sign(&self, with: &SigningKey, giver: &Address, star: &Star) -> BytesN<64> {
        let claim = (self.contract.clone(), self.key(), giver.clone(), star.number).to_xdr(&self.env);
        let claim: std::vec::Vec<u8> = claim.iter().collect();
        BytesN::from_array(&self.env, &with.sign(&claim).to_bytes())
    }

    fn open(&self, day: i32, star: &Star) -> Outcome {
        self.open_with(day, star, &MuxedAddress::new(&self.hospice, star.number), 25 * LUMEN, &self.link)
    }

    fn open_with(&self, day: i32, star: &Star, to: &MuxedAddress, stroops: i128, signer: &SigningKey) -> Outcome {
        outcome!(self.yearlight().try_open(
            &self.giver,
            to,
            &stroops,
            &self.key(),
            &day,
            &BytesN::from_array(&self.env, &WORDS),
            star,
            &self.catalogue.proof(&self.env, star),
            &self.sign(signer, &self.giver, star),
        ))
    }

    fn add_plate(&self, star: &Star) -> Outcome {
        outcome!(self.yearlight().try_add_plate(
            &self.giver,
            &MuxedAddress::new(&self.hospice, star.number),
            &(5 * LUMEN),
            &self.key(),
            star,
            &self.catalogue.proof(&self.env, star),
            &self.sign(&self.link, &self.giver, star),
        ))
    }

    fn give(&self, from: &Address, to: &MuxedAddress, stroops: i128) -> Outcome {
        outcome!(self.yearlight().try_give(from, to, &stroops, &self.key()))
    }
}

#[test]
fn opening_a_keepsake_sends_the_lumens_straight_to_the_cause() {
    let s = Scene::new();
    s.open(DAY, &TONIGHTS).unwrap();

    let gift = Gift {
        cause: s.hospice.clone(),
        star: TONIGHTS.number,
        keepsake: s.key(),
        from: s.giver.clone(),
        stroops: 25 * LUMEN,
    };
    let events = s.env.events().all().filter_by_contract(&s.contract);
    assert_eq!(events, [gift.to_xdr(&s.env, &s.contract)]);

    assert_eq!(s.balance(&s.giver), 975 * LUMEN);
    assert_eq!(s.balance(&s.hospice), 25 * LUMEN);
    assert_eq!(s.balance(&s.contract), 0);

    let keepsake = s.yearlight().keepsake(&s.key()).unwrap();
    assert_eq!(keepsake.day, DAY);
    assert_eq!(keepsake.words, BytesN::from_array(&s.env, &WORDS));
    assert_eq!(keepsake.plates.len(), 1);
    let plate = keepsake.plates.get(0).unwrap();
    assert_eq!((plate.star, plate.light_days), (TONIGHTS.number, TONIGHTS.light_days));
    assert_eq!((plate.cause, plate.made_on), (s.hospice.clone(), TONIGHT));
    assert_eq!((plate.gifts, plate.stroops), (1, 25 * LUMEN));
}

#[test]
fn the_token_records_which_star_was_given_to() {
    let s = Scene::new();
    s.open(DAY, &TONIGHTS).unwrap();
    let transfer = std::format!("{:?}", s.env.events().all().filter_by_contract(&s.lumens));
    assert!(transfer.contains("to_muxed_id") && transfer.contains("U64(2292)"), "{transfer}");
}

#[test]
fn the_giver_signs_for_the_whole_call() {
    let s = Scene::new();
    s.open(DAY, &TONIGHTS).unwrap();
    let auths = s.env.auths();
    let [(who, signed)] = auths.as_slice() else { panic!("one signature expected: {auths:?}") };
    assert_eq!(who, &s.giver);
    let AuthorizedFunction::Contract((contract, function, _)) = &signed.function else { panic!() };
    assert_eq!((contract, function), (&s.contract, &soroban_sdk::symbol_short!("open")));
    assert_eq!(signed.sub_invocations.len(), 1);
}

#[test]
fn only_catalogued_stars_count() {
    let s = Scene::new();
    assert_eq!(s.open(DAY, &star(1, 14_438, 5)), Err(Some(Error::NotInCatalogue)));
    // A real star moved closer, so that the light would be there sooner.
    assert_eq!(s.open(DAY, &star(4000, 14_000, 4)), Err(Some(Error::NotInCatalogue)));
    assert_eq!(s.open(DAY, &star(2292, 14_438, 900)), Err(Some(Error::NotInCatalogue)));
}

#[test]
fn a_star_has_to_wait_for_the_light() {
    let s = Scene::new();
    let first_possible = DAY + (NEXT_YEAR.light_days - NEXT_YEAR.error_days) as i32;
    s.set_day(first_possible - 1);
    assert_eq!(s.open(DAY, &NEXT_YEAR), Err(Some(Error::LightNotThereYet)));
    assert!(s.yearlight().keepsake(&s.key()).is_none());
    s.set_day(first_possible);
    assert_eq!(s.open(DAY, &NEXT_YEAR), Ok(()));
}

#[test]
fn a_keepsake_grows_outwards_and_no_faster_than_light() {
    let s = Scene::new();
    s.open(DAY, &TONIGHTS).unwrap();
    assert_eq!(s.add_plate(&TONIGHTS), Err(Some(Error::AlreadyPassed)));
    assert_eq!(s.add_plate(&NEAR), Err(Some(Error::AlreadyPassed)));
    assert_eq!(s.add_plate(&NEXT_YEAR), Err(Some(Error::LightNotThereYet)));

    s.set_day(TONIGHT + 365);
    s.add_plate(&NEXT_YEAR).unwrap();
    let plates = s.yearlight().keepsake(&s.key()).unwrap().plates;
    assert_eq!(plates.len(), 2);
    assert_eq!(plates.get(1).unwrap().made_on, TONIGHT + 365);
    assert_eq!(s.balance(&s.hospice), 30 * LUMEN);
}

#[test]
fn days_before_1970_work() {
    let s = Scene::new();
    // 1 July 1950 plus 27,000 days is in 2024.
    let far = star(5, 27_000, 20);
    let s1950 = Scene::with_stars(&[far.clone()]);
    s1950.open(-7_124, &far).unwrap();
    assert_eq!(s1950.yearlight().keepsake(&s1950.key()).unwrap().day, -7_124);
    // The same day has not reached anything 90 light-years away.
    let farther = star(6, 32_872, 20);
    let s90 = Scene::with_stars(&[farther.clone()]);
    assert_eq!(s90.open(-7_124, &farther), Err(Some(Error::LightNotThereYet)));
    drop(s);
}

#[test]
fn anyone_can_add_to_a_plate() {
    let s = Scene::new();
    s.open(DAY, &TONIGHTS).unwrap();
    let cousin = Address::generate(&s.env);
    s.fund(&cousin, 50);
    s.give(&cousin, &MuxedAddress::new(&s.hospice, TONIGHTS.number), 10 * LUMEN).unwrap();

    let plate = s.yearlight().keepsake(&s.key()).unwrap().plates.get(0).unwrap();
    assert_eq!((plate.gifts, plate.stroops), (2, 35 * LUMEN));
    assert_eq!(s.balance(&s.hospice), 35 * LUMEN);
    assert_eq!(s.balance(&cousin), 40 * LUMEN);
}

#[test]
fn a_later_gift_goes_to_the_same_star_and_cause() {
    let s = Scene::new();
    assert_eq!(
        s.give(&s.giver, &MuxedAddress::new(&s.hospice, TONIGHTS.number), LUMEN),
        Err(Some(Error::UnknownKeepsake))
    );
    s.open(DAY, &TONIGHTS).unwrap();
    let other = Address::generate(&s.env);
    s.yearlight().list_cause(&other, &s.text("Another"));
    let missing = Err(Some(Error::NoSuchPlate));
    assert_eq!(s.give(&s.giver, &MuxedAddress::new(&other, TONIGHTS.number), LUMEN), missing);
    assert_eq!(s.give(&s.giver, &MuxedAddress::new(&s.hospice, NEAR.number), LUMEN), missing);
    assert_eq!(s.give(&s.giver, &MuxedAddress::from(&s.hospice), LUMEN), missing);
}

#[test]
fn the_address_must_carry_the_number_of_the_star() {
    let s = Scene::new();
    let wrong = Err(Some(Error::WrongStarAddress));
    let other_star = MuxedAddress::new(&s.hospice, NEAR.number);
    assert_eq!(s.open_with(DAY, &TONIGHTS, &other_star, LUMEN, &s.link), wrong);
    let no_star = MuxedAddress::from(&s.hospice);
    assert_eq!(s.open_with(DAY, &TONIGHTS, &no_star, LUMEN, &s.link), wrong);
}

#[test]
fn opening_and_adding_need_the_private_link() {
    let s = Scene::new();
    let to = MuxedAddress::new(&s.hospice, TONIGHTS.number);
    let stranger = SigningKey::from_bytes(&[9; 32]);
    assert_eq!(s.open_with(DAY, &TONIGHTS, &to, LUMEN, &stranger), Err(None));

    // A signature made for one giver is no use to another.
    let thief = Address::generate(&s.env);
    s.fund(&thief, 50);
    let stolen = s.yearlight().try_open(
        &thief,
        &to,
        &LUMEN,
        &s.key(),
        &DAY,
        &BytesN::from_array(&s.env, &WORDS),
        &TONIGHTS,
        &s.catalogue.proof(&s.env, &TONIGHTS),
        &s.sign(&s.link, &s.giver, &TONIGHTS),
    );
    assert_eq!(outcome!(stolen), Err(None));
    assert_eq!(s.balance(&thief), 50 * LUMEN);
}

#[test]
fn a_keepsake_opens_once() {
    let s = Scene::new();
    s.open(DAY, &TONIGHTS).unwrap();
    assert_eq!(s.open(DAY + 1, &TONIGHTS), Err(Some(Error::KeepsakeExists)));
    assert_eq!(s.yearlight().keepsake(&s.key()).unwrap().day, DAY);
}

#[test]
fn a_gift_is_at_least_one_lumen() {
    let s = Scene::new();
    let to = MuxedAddress::new(&s.hospice, TONIGHTS.number);
    for stroops in [LUMEN - 1, 0, -LUMEN] {
        let small = s.open_with(DAY, &TONIGHTS, &to, stroops, &s.link);
        assert_eq!(small, Err(Some(Error::GiftTooSmall)));
    }
    s.open_with(DAY, &TONIGHTS, &to, LUMEN, &s.link).unwrap();
    assert_eq!(s.give(&s.giver, &to, LUMEN - 1), Err(Some(Error::GiftTooSmall)));
}

#[test]
fn nothing_is_kept_when_the_payment_fails() {
    let s = Scene::new();
    let to = MuxedAddress::new(&s.hospice, TONIGHTS.number);
    assert_eq!(s.open_with(DAY, &TONIGHTS, &to, 1_001 * LUMEN, &s.link), Err(None));
    assert!(s.yearlight().keepsake(&s.key()).is_none());
    assert_eq!(s.yearlight().lit().iter().map(u32::from).sum::<u32>(), 0);
}

#[test]
fn gifts_only_go_to_open_causes() {
    let s = Scene::new();
    let stranger = MuxedAddress::new(Address::generate(&s.env), TONIGHTS.number);
    assert_eq!(s.open_with(DAY, &TONIGHTS, &stranger, LUMEN, &s.link), Err(Some(Error::UnknownCause)));

    s.open(DAY, &TONIGHTS).unwrap();
    let to = MuxedAddress::new(&s.hospice, TONIGHTS.number);
    s.yearlight().close_cause(&s.hospice);
    assert_eq!(s.give(&s.giver, &to, LUMEN), Err(Some(Error::CauseClosed)));
    s.yearlight().list_cause(&s.hospice, &s.text("Open again"));
    assert_eq!(s.give(&s.giver, &to, LUMEN), Ok(()));

    let nobody = s.yearlight().try_close_cause(&Address::generate(&s.env));
    assert_eq!(outcome!(nobody), Err(Some(Error::UnknownCause)));
}

#[test]
fn only_the_admin_lists_and_closes_causes() {
    let s = Scene::new();
    s.yearlight().list_cause(&s.giver, &s.text("x"));
    assert_eq!(s.env.auths()[0].0, s.admin);
    s.yearlight().close_cause(&s.giver);
    assert_eq!(s.env.auths()[0].0, s.admin);

    s.env.set_auths(&[]);
    assert!(s.yearlight().try_list_cause(&s.giver, &s.text("x")).is_err());
    assert!(s.yearlight().try_close_cause(&s.hospice).is_err());
}

#[test]
fn lit_stars_are_marked_by_number() {
    let s = Scene::new();
    s.open(DAY, &TONIGHTS).unwrap();
    let lit = s.yearlight().lit();
    let numbers: std::vec::Vec<u64> = (0..lit.len() as u64 * 8)
        .filter(|n| lit.get((n / 8) as u32).unwrap() & (1 << (n % 8)) != 0)
        .collect();
    assert_eq!(numbers, [TONIGHTS.number]);
}

#[test]
fn a_keepsake_stops_at_120_plates() {
    let stars: std::vec::Vec<Star> = (0..121).map(|i| star(i + 1, 1_000 + i as u32, 1)).collect();
    let s = Scene::with_stars(&stars);
    s.env.cost_estimate().budget().reset_unlimited();
    s.open(DAY, &stars[0]).unwrap();
    for star in &stars[1..120] {
        s.add_plate(star).unwrap();
    }
    assert_eq!(s.add_plate(&stars[120]), Err(Some(Error::KeepsakeFull)));
}

#[test]
fn using_a_keepsake_keeps_it_as_long_as_the_network_allows() {
    let s = Scene::new();
    s.open(DAY, &TONIGHTS).unwrap();
    s.env.as_contract(&s.contract, || {
        let left = s.env.storage().persistent().get_ttl(&DataKey::Keepsake(s.key()));
        assert_eq!(left, s.env.storage().max_ttl());
    });
}

/// `catalogue/build.ts` wrote this file with the TypeScript hashing the site uses.
#[test]
fn proofs_from_the_site_are_accepted() {
    let env = Env::default();
    let file = include_str!("../testdata/catalogue.txt");
    let bytes = |hex: &str| {
        let mut out = [0u8; 32];
        for (i, byte) in out.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).unwrap();
        }
        BytesN::from_array(&env, &out)
    };
    let root = bytes(file.lines().find_map(|line| line.strip_prefix("root ")).unwrap());
    let mut checked = 0;
    for line in file.lines().filter_map(|line| line.strip_prefix("star ")) {
        let fields: std::vec::Vec<&str> = line.split(' ').collect();
        let listed = star(fields[0].parse().unwrap(), fields[1].parse().unwrap(), fields[2].parse().unwrap());
        let mut proof = Vec::new(&env);
        fields[3..].iter().for_each(|hex| proof.push_back(bytes(hex)));

        assert!(listed.is_listed(&env, &root, &proof));
        let nearer = Star { light_days: listed.light_days - 1, ..listed.clone() };
        assert!(!nearer.is_listed(&env, &root, &proof));
        checked += 1;
    }
    assert_eq!(checked, 4);
}
