import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

/**
 * A keepsake is opened by its link. The part after `#` holds a secret seed and the private words;
 * browsers never send that part to a server, and nothing here does either.
 */
export interface Link {
  seed: Uint8Array;
  words: Words;
}

export interface Words {
  name: string;
  message: string;
}

export const MAX_NAME = 40;
export const MAX_MESSAGE = 140;

export const newLink = (words: Words): Link => ({ seed: randomBytes(32), words });

/** The keepsake's public name on the ledger. */
export const keyOf = (link: Link): Uint8Array => ed25519.getPublicKey(link.seed);

export const sign = (link: Link, message: Uint8Array): Uint8Array => ed25519.sign(message, link.seed);

/** What the ledger stores instead of the words. The seed salts it, so short names cannot be guessed. */
export function seal(link: Link): Uint8Array {
  const salt = sha256(concatBytes(utf8ToBytes("yearlight words"), link.seed));
  return sha256(concatBytes(salt, utf8ToBytes(textOf(link.words))));
}

export const toFragment = (link: Link): string => `${base64url(link.seed)}.${base64url(utf8ToBytes(textOf(link.words)))}`;

/** Null for anything that is not a complete link. */
export function fromFragment(fragment: string): Link | null {
  const [seed, text, ...rest] = fragment.replace(/^#/, "").split(".").map(fromBase64url);
  if (!seed || !text || rest.length > 0 || seed.length !== 32) return null;
  const [name = "", ...message] = new TextDecoder().decode(text).split("\n");
  return { seed, words: { name, message: message.join("\n") } };
}

const textOf = ({ name, message }: Words): string => `${name.replaceAll("\n", " ")}\n${message}`;

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

function fromBase64url(text: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
