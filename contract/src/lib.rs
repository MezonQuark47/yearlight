//! Yearlight: gifts in memory of someone, tied to real stars.
//!
//! The light that left Earth on a given day is still travelling. A keepsake holds such a day and a
//! row of plates, one for each star that light has reached. Every plate is a gift: lumens go
//! straight from the giver to a cause, and this contract never holds any.
//!
//! What the contract insists on:
//! - the star is real: it is in the catalogue whose Merkle root was set at deployment;
//! - the light of the keepsake's day has reached that star;
//! - each new plate lies further out than the last, so a keepsake grows only as fast as light;
//! - the money goes to a listed cause.
#![no_std]

mod catalogue;
#[cfg(test)]
mod test;

pub use catalogue::Star;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    xdr::ToXdr, Address, Bytes, BytesN, Env, MuxedAddress, String, Vec,
};

/// One lumen, in stroops.
const SMALLEST_GIFT: i128 = 10_000_000;
/// One plate a year for longer than anyone lives.
const MAX_PLATES: u32 = 120;
/// Room for one bit per star. CNS5 numbers stop at 5930.
const LIT_BYTES: usize = 742;
const SECONDS_PER_DAY: u64 = 86_400;

#[contracttype]
enum DataKey {
    Admin,
    Lumens,
    Catalogue,
    Lit,
    Cause(Address),
    Keepsake(BytesN<32>),
}

/// Somebody the lumens can go to, such as a hospice.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Cause {
    pub name: String,
    pub open: bool,
}

/// A star the light has reached, and what was given there.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plate {
    pub star: u64,
    pub light_days: u32,
    pub cause: Address,
    pub made_on: i32,
    pub gifts: u32,
    pub stroops: i128,
}

/// What a private link opens. Days count from 1 January 1970 and are negative before it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Keepsake {
    pub day: i32,
    /// Salted hash of the name and words. They stay in the link and never come here.
    pub words: BytesN<32>,
    pub plates: Vec<Plate>,
}

/// Numbered from 101 because a failed payment passes on the lumen contract's own error, 1 to 13.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The receiving account is not a cause listed here.
    UnknownCause = 101,
    /// The cause no longer takes gifts.
    CauseClosed = 102,
    /// Less than one lumen.
    GiftTooSmall = 103,
    /// The star is not in the catalogue, or its distance was changed.
    NotInCatalogue = 104,
    /// The address paid to does not carry this star's number.
    WrongStarAddress = 105,
    /// The light of that day is still on its way to this star.
    LightNotThereYet = 106,
    /// The light had already passed this star when the last plate was made.
    AlreadyPassed = 107,
    KeepsakeExists = 108,
    UnknownKeepsake = 109,
    KeepsakeFull = 110,
    /// No plate of this star, for this cause, on the keepsake.
    NoSuchPlate = 111,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Gift {
    #[topic]
    pub cause: Address,
    #[topic]
    pub star: u64,
    pub keepsake: BytesN<32>,
    pub from: Address,
    pub stroops: i128,
}

#[contract]
pub struct Yearlight;

#[contractimpl]
impl Yearlight {
    /// `lumens` is the network's native asset contract, `catalogue` the Merkle root of the star list.
    /// Neither can be changed later, and the contract cannot be upgraded.
    pub fn __constructor(env: Env, admin: Address, lumens: Address, catalogue: BytesN<32>) {
        let settings = env.storage().instance();
        settings.set(&DataKey::Admin, &admin);
        settings.set(&DataKey::Lumens, &lumens);
        settings.set(&DataKey::Catalogue, &catalogue);
        save(&env, &DataKey::Lit, &Bytes::from_array(&env, &[0; LIT_BYTES]));
    }

    /// Lists a cause, renames it, or opens it again. Admin only.
    pub fn list_cause(env: Env, account: Address, name: String) {
        require_admin(&env);
        save(&env, &DataKey::Cause(account), &Cause { name, open: true });
    }

    /// Stops new gifts to a cause. Plates already made stay as they are. Admin only.
    pub fn close_cause(env: Env, account: Address) -> Result<(), Error> {
        require_admin(&env);
        let mut cause = Self::cause(env.clone(), account.clone()).ok_or(Error::UnknownCause)?;
        cause.open = false;
        save(&env, &DataKey::Cause(account), &cause);
        Ok(())
    }

    /// Starts a keepsake for `day` with its first plate.
    ///
    /// `to` is the star's address: the cause's own account carrying the star's number (M..., or
    /// W... when the cause is a contract). `keepsake` is an ed25519 public key whose secret is in
    /// the private link; `signature` shows that the giver has that link.
    #[allow(clippy::too_many_arguments)]
    pub fn open(
        env: Env,
        from: Address,
        to: MuxedAddress,
        stroops: i128,
        keepsake: BytesN<32>,
        day: i32,
        words: BytesN<32>,
        star: Star,
        proof: Vec<BytesN<32>>,
        signature: BytesN<64>,
    ) -> Result<(), Error> {
        let key = DataKey::Keepsake(keepsake.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::KeepsakeExists);
        }
        let empty = Keepsake { day, words, plates: Vec::new(&env) };
        let opened = expose(&env, empty, &keepsake, &from, &to, stroops, &star, &proof, &signature)?;
        save(&env, &key, &opened);
        Ok(())
    }

    /// Adds the next star the light has reached. Needs the private link, like `open`.
    #[allow(clippy::too_many_arguments)]
    pub fn add_plate(
        env: Env,
        from: Address,
        to: MuxedAddress,
        stroops: i128,
        keepsake: BytesN<32>,
        star: Star,
        proof: Vec<BytesN<32>>,
        signature: BytesN<64>,
    ) -> Result<(), Error> {
        let current = Self::keepsake(env.clone(), keepsake.clone()).ok_or(Error::UnknownKeepsake)?;
        let grown = expose(&env, current, &keepsake, &from, &to, stroops, &star, &proof, &signature)?;
        save(&env, &DataKey::Keepsake(keepsake), &grown);
        Ok(())
    }

    /// Gives more to a plate that is already there. Open to anyone, no link needed.
    pub fn give(
        env: Env,
        from: Address,
        to: MuxedAddress,
        stroops: i128,
        keepsake: BytesN<32>,
    ) -> Result<(), Error> {
        let mut current = Self::keepsake(env.clone(), keepsake.clone()).ok_or(Error::UnknownKeepsake)?;
        let cause = to.address();
        let index = current
            .plates
            .iter()
            .position(|plate| to.id() == Some(plate.star) && plate.cause == cause)
            .ok_or(Error::NoSuchPlate)? as u32;

        send(&env, &from, &to, stroops, &keepsake)?;

        let mut plate = current.plates.get_unchecked(index);
        plate.gifts += 1;
        plate.stroops += stroops;
        current.plates.set(index, plate);
        save(&env, &DataKey::Keepsake(keepsake), &current);
        Ok(())
    }

    pub fn keepsake(env: Env, keepsake: BytesN<32>) -> Option<Keepsake> {
        env.storage().persistent().get(&DataKey::Keepsake(keepsake))
    }

    pub fn cause(env: Env, account: Address) -> Option<Cause> {
        env.storage().persistent().get(&DataKey::Cause(account))
    }

    /// Which stars have been given to: bit `n % 8` of byte `n / 8` is star number `n`.
    pub fn lit(env: Env) -> Bytes {
        env.storage().persistent().get(&DataKey::Lit).unwrap()
    }

    pub fn catalogue(env: Env) -> BytesN<32> {
        env.storage().instance().get(&DataKey::Catalogue).unwrap()
    }
}

/// Checks the star, sends the gift and returns the keepsake with the new plate on it.
#[allow(clippy::too_many_arguments)]
fn expose(
    env: &Env,
    mut keepsake: Keepsake,
    key: &BytesN<32>,
    from: &Address,
    to: &MuxedAddress,
    stroops: i128,
    star: &Star,
    proof: &Vec<BytesN<32>>,
    signature: &BytesN<64>,
) -> Result<Keepsake, Error> {
    if !star.is_listed(env, &Yearlight::catalogue(env.clone()), proof) {
        return Err(Error::NotInCatalogue);
    }
    if to.id() != Some(star.number) {
        return Err(Error::WrongStarAddress);
    }
    let today = today(env);
    let soonest = i64::from(keepsake.day) + i64::from(star.light_days) - i64::from(star.error_days);
    if soonest > i64::from(today) {
        return Err(Error::LightNotThereYet);
    }
    if keepsake.plates.last().is_some_and(|last| star.light_days <= last.light_days) {
        return Err(Error::AlreadyPassed);
    }
    if keepsake.plates.len() >= MAX_PLATES {
        return Err(Error::KeepsakeFull);
    }

    // Signed over this contract, this giver and this star, so it is no use to anybody else.
    let claim = (env.current_contract_address(), key.clone(), from.clone(), star.number);
    env.crypto().ed25519_verify(key, &claim.to_xdr(env), signature);

    send(env, from, to, stroops, key)?;
    light_up(env, star.number);

    keepsake.plates.push_back(Plate {
        star: star.number,
        light_days: star.light_days,
        cause: to.address(),
        made_on: today,
        gifts: 1,
        stroops,
    });
    Ok(keepsake)
}

fn send(
    env: &Env,
    from: &Address,
    to: &MuxedAddress,
    stroops: i128,
    keepsake: &BytesN<32>,
) -> Result<(), Error> {
    from.require_auth();
    if stroops < SMALLEST_GIFT {
        return Err(Error::GiftTooSmall);
    }
    let account = to.address();
    let cause = Yearlight::cause(env.clone(), account.clone()).ok_or(Error::UnknownCause)?;
    if !cause.open {
        return Err(Error::CauseClosed);
    }
    let lumens: Address = env.storage().instance().get(&DataKey::Lumens).unwrap();
    token::TokenClient::new(env, &lumens).transfer(from, to, &stroops);

    Gift {
        cause: account,
        star: to.id().unwrap_or_default(),
        keepsake: keepsake.clone(),
        from: from.clone(),
        stroops,
    }
    .publish(env);
    Ok(())
}

fn light_up(env: &Env, star: u64) {
    let mut lit = Yearlight::lit(env.clone());
    let byte = (star / 8) as u32;
    let bit = 1u8 << (star % 8);
    let before = lit.get(byte).unwrap_or_else(|| panic_with_error!(env, Error::NotInCatalogue));
    if before & bit == 0 {
        lit.set(byte, before | bit);
        save(env, &DataKey::Lit, &lit);
    }
}

fn today(env: &Env) -> i32 {
    (env.ledger().timestamp() / SECONDS_PER_DAY) as i32
}

fn require_admin(env: &Env) {
    let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
    admin.require_auth();
}

/// Writes an entry and pays its rent as far ahead as the network allows, about half a year.
/// After that it is archived, not lost: the next transaction that uses it brings it back.
fn save<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey, value: &V) {
    let longest = env.storage().max_ttl();
    env.storage().persistent().set(key, value);
    env.storage().persistent().extend_ttl(key, longest, longest);
    env.storage().instance().extend_ttl(longest, longest);
}
