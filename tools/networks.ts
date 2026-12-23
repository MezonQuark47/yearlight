import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Asset, Keypair, Networks } from "@stellar/stellar-sdk";

const file = (path: string) => new URL(`../${path}`, import.meta.url);

export const networks = {
  local: {
    network: "local",
    passphrase: Networks.STANDALONE,
    rpc: "http://localhost:8000/rpc",
    friendbot: "http://localhost:8000/friendbot",
    horizon: "http://localhost:8000",
  },
  testnet: {
    network: "testnet",
    passphrase: Networks.TESTNET,
    rpc: "https://soroban-testnet.stellar.org",
    friendbot: "https://friendbot.stellar.org",
    horizon: "https://horizon-testnet.stellar.org",
    explorer: "https://stellar.expert/explorer/testnet",
  },
} as const;

export type NetworkName = keyof typeof networks;

export function chosenNetwork(name = process.argv[2]): NetworkName {
  if (name === "local" || name === "testnet") return name;
  throw new Error("Say which network: local or testnet");
}

/** The contract that native lumens live in. */
export const lumensOn = (network: NetworkName): string => Asset.native().contractId(networks[network].passphrase);

export async function fund(network: NetworkName, address: string): Promise<void> {
  const answer = await fetch(`${networks[network].friendbot}?addr=${address}`);
  if (!answer.ok && !(await answer.text()).includes("already")) throw new Error(`Friendbot said ${answer.status} for ${address}`);
}

/** Test keys live in .keys/<network>.json, which git ignores. Missing ones are made and funded. */
export async function keys(network: NetworkName, names: string[]): Promise<Record<string, Keypair>> {
  const path = file(`.keys/${network}.json`);
  const stored: Record<string, string> = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const missing = names.filter((name) => !stored[name]);
  for (const name of missing) stored[name] = Keypair.random().secret();
  if (missing.length > 0) {
    mkdirSync(file(".keys/"), { recursive: true });
    writeFileSync(path, JSON.stringify(stored, null, 2));
  }
  const pairs = Object.fromEntries(names.map((name) => [name, Keypair.fromSecret(stored[name]!)]));
  await Promise.all(Object.values(pairs).map((pair) => fund(network, pair.publicKey())));
  return pairs;
}
