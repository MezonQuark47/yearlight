# Yearlight

Pick a day from the life of someone you miss. The light that left Earth that day is still
travelling, and tonight it is passing a real star.

Yearlight works out which one, takes you there, and lets you light it for them. The gift goes
straight to a hospice. What you keep is a glass plate of that star, the kind observatories used to
make, with their name on it in ink. Once the Earth has gone round the Sun again, the light is one
light-year further, at another star, and the family can add the next plate.

**[Open Yearlight](https://mezonquark47.github.io/yearlight/)**: it runs on Stellar's test network, so
there is nothing to install and no wallet is needed.

**[Watch the film](https://youtu.be/0KXBDl2Sa0g)**: 82 seconds of the real site, with a real payment on the
test network.

| On the test network | |
| --- | --- |
| The contract | [`CAMQMWG4AB5NVUGXRLCWYBFMB235LXGDSI77UPZRPUECSLPXLYYA5CKB`](https://stellar.expert/explorer/testnet/contract/CAMQMWG4AB5NVUGXRLCWYBFMB235LXGDSI77UPZRPUECSLPXLYYA5CKB) |
| `open`: 25 lumens light GJ 11346 for a day in June 1987 | [`5a5b90a3`](https://stellar.expert/explorer/testnet/tx/5a5b90a3443c5f3c211e8fdcac818024b67e3dc99f59595dcf9bb49f176d516e) |
| `give`: 10 more for the same star | [`f2faaf99`](https://stellar.expert/explorer/testnet/tx/f2faaf996bd7572a96e229714ecf0f57257e2c00ea7c00acedf0430d2d8ee54e) |
| `add_plate`: the example keepsake reaches its fourth star | [`199d6fc8`](https://stellar.expert/explorer/testnet/tx/199d6fc8f1b3290bb8d81f75e9c8032041a78fd225d9d36aa3e6b0cda7c1ff42) |

![The light of a day in 1987 as a growing sphere, passing Vega and Fomalhaut](docs/journey.jpg)

## How to run

```sh
npm install && npm run demo
```

Then open http://localhost:5173. That is all: Node 22.18 or newer, no wallet, no keys, no money.
The site talks to the contract on Stellar's test network and can give from a throwaway account it
makes for you. If you have the Varial wallet (it used to be called Freighter) on Test Net, you can
use that instead.

What to try:

1. Click the day, the month or the year to choose another date, or leave 14 June 1987, and press
   **Find that star**.
2. Press **Light this star**, write a name, and give some test lumens.
3. Copy the private link and open it in another window. It is the only thing that opens the plate.
4. Press **See an example** to look at a keepsake after four years.
5. Open **For hospices**: your gift is in the hospice's book, next to the number of its star.

## What happens on Stellar

**A star has an address.** Stellar accounts can carry a number, and that is how exchanges tell their
customers apart. Here the account is the hospice's and the number is the star's: `M…` for Vega at
one hospice, another `M…` for Vega at the next. The lumens land in the hospice's own account, and
the network's record of the payment carries the star. A hospice needs no software for this: [its
gift book](https://mezonquark47.github.io/yearlight/hospice.html) is read from the public history,
and so are gifts from somebody who has never seen this site and pays to a star from any wallet that
knows `M` addresses. If the hospice is itself a contract, the same works with `W…` addresses
(CAP-84).

**The contract is a clock and a map, not a till.** It never holds a lumen, and there is no fee. One
call checks the star, moves the gift from giver to hospice, and writes the plate, or does nothing at
all. What it insists on:

- the star is in the catalogue, by a Merkle proof against a root fixed at deployment;
- the light of that day has had time to get there, going by the ledger's own clock;
- each new plate lies further out than the last, so a keepsake never gets ahead of the light;
- the money goes to a cause on the list;
- whoever adds a plate holds the private link.

**Names stay out of it.** The ledger is public for good, so the name and the words never go there.
They travel in the part of the link after `#`, which browsers do not send to servers. The contract
stores a hash of them, salted with a secret from the same link, so that nobody can swap the words
later or find a name by guessing.

| Call | Who | What it does |
| --- | --- | --- |
| `open` | holder of a new link | starts a keepsake for a day, with its first star |
| `add_plate` | holder of the link | adds the next star the light has reached |
| `give` | anybody | gives more to a star that is already lit; its dot on the plate grows |
| `keepsake`, `cause`, `lit`, `catalogue` | anybody | read |
| `list_cause`, `close_cause` | admin | list a cause, or stop new gifts to it |

The admin can do those last two things and nothing else. The contract has no upgrade function. It is
[one file of Rust](contract/src/lib.rs) plus [the Merkle check](contract/src/catalogue.rs).

## Who it is for

Hospices already do this once a year. Ashgate Hospice in England asks people to
[dedicate a star in a virtual night sky](https://ashgatehospice.org.uk/light-up-a-life/) each winter,
for a suggested £25, and takes the stars down again in time for the next year's appeal. Nightingale
House in Wales has held its [Light Up a Life](https://www.nightingalehouse.co.uk/light-up-a-life/)
for thirty years and suggests £20 or more. Neither has anything to do with this project; they show
that the wish is there.

Yearlight gives that evening a reason to come back. The star is a real one, the date is that
person's own, and next year there is a new star because the light has really moved. The site offers
the next five anniversaries as a calendar file.

We do not name stars and do not sell them.

## How the star is found

The stars come from the [Fifth Catalogue of Nearby Stars](https://doi.org/10.1051/0004-6361/202244250):
4,106 of them within 83 light-years, 293 of which can be seen without a telescope. A star's distance
is stored as days of light travel together with its error, and the site shows both. Half of the
errors are 15 days or less.

Stars are not evenly spaced, so "tonight" is closer for some days than for others:

| A day in | the nearest star the light has reached is off tonight by about |
| --- | --- |
| 1945 to 1984 | 2 or 3 days |
| 1985 to 1994 | 5 days |
| 1995 to 2004 | 12 days |
| 2005 to 2014 | a month |
| 2015 to 2022 | four months or more |

Where the gap is larger than the error, the site says "It passed Kruger 60 five months ago" and not
"tonight". Light younger than about four years has not met a star at all, and light from before
about 1943 has left the catalogue. For those days the site explains why and suggests another.

## Limits

- It runs on the test network. The lumens are worthless, the three causes are invented, and test
  networks are wiped now and then.
- Whoever has the link can read the words and add plates. If every copy is lost, nobody can bring it
  back.
- Lumens paid straight to a star's address reach the hospice and its gift book, but the contract does
  not see them, so the dot on the plate does not grow.
- Entries on the ledger are paid up for about half a year at a time, and every gift renews them. A
  keepsake nobody touches for longer is archived, not deleted: the next gift to it brings it back.
- Desktop only for now.

## Everything else

```sh
npm test                 # site and catalogue
npm run test:contract    # the contract (needs Rust)
npm run build            # the static site, into dist/
```

To run the whole story against a network of your own, with Docker and Stellar CLI 30 or newer:

```sh
npm run network                          # a private Stellar network on port 8000
npm run build:contract
npm run test:network                     # deploys, gives, refuses, checks every balance
npm run deploy -- local
YEARLIGHT_NETWORK=local npm run demo
```

```
contract/     the Soroban contract and its tests
web/src/lib   days, stars, Merkle proofs, the private link, calls to the contract; no DOM
web/src/scene the 3D sky: 121,000 real stars, the Earth at night, the light, a star close up
web/src/ui    the plate, the paper sleeve, the light table
catalogue/    turns the published star tables into the files the site and the contract use
tools/        deployment, and the tests that need a network
```

The code is under the [MIT licence](LICENSE). Star tables, pictures and fonts keep their own; see
[CREDITS.md](CREDITS.md).
