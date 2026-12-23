import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes } from "@noble/hashes/utils.js";

/**
 * The contract knows the star catalogue only by its Merkle root. The hashing here has to match
 * `contract/src/catalogue.rs` byte for byte; contract/testdata/catalogue.txt keeps the two honest.
 */
export interface Leaf {
  number: number;
  lightDays: number;
  errorDays: number;
}

const LEAF = 0;
const PAIR = 1;

export function hashLeaf({ number, lightDays, errorDays }: Leaf): Uint8Array {
  const bytes = new Uint8Array(17);
  const view = new DataView(bytes.buffer);
  bytes[0] = LEAF;
  view.setBigUint64(1, BigInt(number));
  view.setUint32(9, lightDays);
  view.setUint32(13, errorDays);
  return sha256(bytes);
}

/** The smaller hash goes first, so a proof does not have to say which side it came from. */
function hashPair(a: Uint8Array, b: Uint8Array): Uint8Array {
  const [low, high] = compare(a, b) < 0 ? [a, b] : [b, a];
  return sha256(concatBytes(Uint8Array.of(PAIR), low, high));
}

function compare(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

export class MerkleTree {
  private readonly levels: Uint8Array[][];

  constructor(leaves: readonly Leaf[]) {
    if (leaves.length === 0) throw new Error("A catalogue needs at least one star");
    this.levels = [leaves.map(hashLeaf)];
    while (this.levels.at(-1)!.length > 1) {
      const below = this.levels.at(-1)!;
      const level: Uint8Array[] = [];
      for (let i = 0; i < below.length; i += 2) {
        const right = below[i + 1];
        level.push(right ? hashPair(below[i]!, right) : below[i]!);
      }
      this.levels.push(level);
    }
  }

  get root(): Uint8Array {
    return this.levels.at(-1)![0]!;
  }

  /** The hashes needed to get from the leaf at `index` up to the root. */
  proof(index: number): Uint8Array[] {
    const path: Uint8Array[] = [];
    for (const level of this.levels.slice(0, -1)) {
      const sibling = level[index ^ 1];
      if (sibling) path.push(sibling);
      index >>= 1;
    }
    return path;
  }
}
