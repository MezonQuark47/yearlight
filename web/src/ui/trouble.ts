import { Refused } from "../lib/chain.ts";
import { Trouble } from "../lib/givers.ts";

/** Errors of contract/src/lib.rs, and the one of the lumen contract that people run into. */
const REFUSALS: Record<number, string> = {
  10: "There are not enough lumens in that account.",
  101: "This cause is no longer on the list. Please choose another one.",
  102: "This cause has stopped taking gifts. Please choose another one.",
  103: "The smallest gift is 1 lumen.",
  106: "The light has not reached that star yet.",
  107: "This keepsake already has a plate of that star, or of one further out.",
  110: "This keepsake is full. It holds 120 plates, one for every year.",
};

/** What went wrong, in words that say what to do next. */
export function explain(error: unknown): string {
  if (error instanceof Trouble) return error.message;
  if (error instanceof Refused) return REFUSALS[error.code] ?? `The contract refused this (error ${error.code}). Nothing was sent.`;
  if (/account not found/i.test(String(error))) return "That account has no lumens on this network yet.";
  console.error(error);
  return "The network did not answer. Nothing seems to have been sent; please try again.";
}
