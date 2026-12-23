//! The star catalogue, known to the contract only by its Merkle root.
//!
//! `catalogue/build.ts` makes the root from the published star table and `web/src/lib/merkle.ts`
//! makes the proofs. All three have to hash the same bytes.

use soroban_sdk::{contracttype, Bytes, BytesN, Env, Vec};

const LEAF: u8 = 0;
const PAIR: u8 = 1;

/// One entry of the catalogue.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Star {
    /// Number in the Fifth Catalogue of Nearby Stars (CNS5).
    pub number: u64,
    /// Days light needs from Earth to the star.
    pub light_days: u32,
    /// How many days off `light_days` can be, from the error of the measured distance.
    pub error_days: u32,
}

impl Star {
    pub fn is_listed(&self, env: &Env, root: &BytesN<32>, proof: &Vec<BytesN<32>>) -> bool {
        let mut node = self.hash(env);
        for sibling in proof.iter() {
            node = hash_pair(env, &node, &sibling);
        }
        node == *root
    }

    pub(crate) fn hash(&self, env: &Env) -> BytesN<32> {
        let mut bytes = Bytes::from_array(env, &[LEAF]);
        bytes.extend_from_array(&self.number.to_be_bytes());
        bytes.extend_from_array(&self.light_days.to_be_bytes());
        bytes.extend_from_array(&self.error_days.to_be_bytes());
        env.crypto().sha256(&bytes).to_bytes()
    }
}

/// The smaller hash goes first, so a proof does not have to say which side it came from.
pub(crate) fn hash_pair(env: &Env, a: &BytesN<32>, b: &BytesN<32>) -> BytesN<32> {
    let (low, high) = if a < b { (a, b) } else { (b, a) };
    let mut bytes = Bytes::from_array(env, &[PAIR]);
    bytes.append(low.as_ref());
    bytes.append(high.as_ref());
    env.crypto().sha256(&bytes).to_bytes()
}
