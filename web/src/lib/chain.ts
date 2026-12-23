import {
  Account,
  Address,
  contract,
  encodeMuxedContractAddress,
  MuxedAccount,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import type { Day } from "./days.ts";
import { keyOf, type Link, seal, sign } from "./keepsake.ts";
import type { Catalogue, Star } from "./stars.ts";

/** Written by `tools/deploy.ts` into `web/public/deployments`. */
export interface Deployment {
  network: "testnet" | "local";
  passphrase: string;
  rpc: string;
  friendbot: string;
  /** Stellar's public history service, for the gift book. */
  horizon: string;
  /** Block explorer for transactions and accounts, if the network has one. */
  explorer?: string;
  contract: string;
  /** The names are the ones the contract holds as well. */
  causes: { account: string; name: string; about: string }[];
  /** The part after `#` of a ready-made keepsake. */
  example?: string;
}

/** Whoever pays: a wallet, or a throwaway key on a test network. */
export interface Giver {
  address: string;
  signTransaction: contract.ClientOptions["signTransaction"];
}

export interface Plate {
  star: number;
  lightDays: number;
  cause: string;
  madeOn: Day;
  gifts: number;
  stroops: bigint;
}

export interface Keepsake {
  day: Day;
  words: Uint8Array;
  plates: Plate[];
}

export interface Receipt {
  hash: string;
  ledger: number;
}

const STROOPS = 10_000_000n;
/** The most a giver pays to get into a ledger, on top of what the call itself costs: 0.01 lumen. */
const INCLUSION_FEE = "100000";

export const toStroops = (lumens: number): bigint => BigInt(Math.round(lumens * Number(STROOPS)));
export const toLumens = (stroops: bigint): number => Number(stroops) / Number(STROOPS);

/** The star's own address at a cause: the cause's account, carrying the star's number. */
export function starAddress(cause: string, star: number): string {
  return cause.startsWith("C")
    ? encodeMuxedContractAddress(cause, String(star))
    : new MuxedAccount(new Account(cause, "0"), String(star)).accountId();
}

/** A failed call, by the number the contract gave. Numbers below 101 come from the lumen contract. */
export class Refused extends Error {
  readonly code: number;
  constructor(code: number) {
    super(`The contract refused with error ${code}`);
    this.code = code;
  }
}

type Call<T> = Promise<contract.AssembledTransaction<T>>;
type Options = contract.MethodOptions;

interface GiftArgs {
  from: string;
  to: string;
  stroops: bigint;
  keepsake: Uint8Array;
}

interface PlateArgs extends GiftArgs {
  star: { number: bigint; light_days: number; error_days: number };
  proof: Uint8Array[];
  signature: Uint8Array;
}

interface Methods {
  open(args: PlateArgs & { day: number; words: Uint8Array }, options: Options): Call<unknown>;
  add_plate(args: PlateArgs, options: Options): Call<unknown>;
  give(args: GiftArgs, options: Options): Call<unknown>;
  keepsake(args: { keepsake: Uint8Array }): Call<RawKeepsake | undefined>;
  cause(args: { account: string }): Call<{ name: string; open: boolean } | undefined>;
  lit(): Call<Uint8Array>;
  catalogue(): Call<Uint8Array>;
}

interface RawKeepsake {
  day: number;
  words: Uint8Array;
  plates: { star: bigint; light_days: number; cause: string; made_on: number; gifts: number; stroops: bigint }[];
}

export class Yearlight {
  readonly deployment: Deployment;
  private readonly client: contract.Client & Methods;
  private readonly catalogue: Catalogue;

  private constructor(deployment: Deployment, catalogue: Catalogue, client: contract.Client & Methods) {
    this.deployment = deployment;
    this.catalogue = catalogue;
    this.client = client;
  }

  static async connect(deployment: Deployment, catalogue: Catalogue): Promise<Yearlight> {
    const client = await contract.Client.from<Methods>({
      contractId: deployment.contract,
      networkPassphrase: deployment.passphrase,
      rpcUrl: deployment.rpc,
      allowHttp: deployment.rpc.startsWith("http://"),
    });
    return new Yearlight(deployment, catalogue, client);
  }

  async cause(account: string): Promise<{ name: string; open: boolean } | null> {
    return (await this.client.cause({ account })).result ?? null;
  }

  async keepsake(key: Uint8Array): Promise<Keepsake | null> {
    const raw = (await this.client.keepsake({ keepsake: key })).result;
    if (!raw) return null;
    return {
      day: raw.day,
      words: Uint8Array.from(raw.words),
      plates: raw.plates.map((p) => ({
        star: Number(p.star),
        lightDays: p.light_days,
        cause: p.cause,
        madeOn: p.made_on,
        gifts: p.gifts,
        stroops: p.stroops,
      })),
    };
  }

  /** Numbers of all stars somebody has given to. */
  async litStars(): Promise<number[]> {
    const bits = (await this.client.lit()).result;
    const numbers: number[] = [];
    bits.forEach((byte, i) => {
      for (let bit = 0; bit < 8; bit++) if (byte & (1 << bit)) numbers.push(i * 8 + bit);
    });
    return numbers;
  }

  async catalogueRoot(): Promise<Uint8Array> {
    return Uint8Array.from((await this.client.catalogue()).result);
  }

  open(giver: Giver, link: Link, day: Day, star: Star, cause: string, lumens: number): Promise<Receipt> {
    const args = { ...this.plate(giver, link, star, cause, lumens), day, words: seal(link) };
    return send(giver, (options) => this.client.open(args, options));
  }

  addPlate(giver: Giver, link: Link, star: Star, cause: string, lumens: number): Promise<Receipt> {
    return send(giver, (options) => this.client.add_plate(this.plate(giver, link, star, cause, lumens), options));
  }

  give(giver: Giver, key: Uint8Array, plate: Plate, lumens: number): Promise<Receipt> {
    const args = { from: giver.address, to: starAddress(plate.cause, plate.star), stroops: toStroops(lumens), keepsake: key };
    return send(giver, (options) => this.client.give(args, options));
  }

  private plate(giver: Giver, link: Link, star: Star, cause: string, lumens: number): PlateArgs {
    return {
      from: giver.address,
      to: starAddress(cause, star.number),
      stroops: toStroops(lumens),
      keepsake: keyOf(link),
      star: { number: BigInt(star.number), light_days: star.lightDays, error_days: star.errorDays },
      proof: this.catalogue.proof(star),
      signature: sign(link, claim(this.deployment.contract, link, giver.address, star.number)),
    };
  }
}

/** The bytes the link signs: contract, keepsake, giver and star, as the contract builds them. */
function claim(contractId: string, link: Link, giver: string, star: number): Uint8Array {
  return xdr.ScVal.scvVec([
    new Address(contractId).toScVal(),
    xdr.ScVal.scvBytes(keyOf(link)),
    new Address(giver).toScVal(),
    nativeToScVal(BigInt(star), { type: "u64" }),
  ]).toXdr();
}

async function send(giver: Giver, call: (options: Options) => Call<unknown>): Promise<Receipt> {
  try {
    const tx = await call({ publicKey: giver.address, signTransaction: giver.signTransaction, fee: INCLUSION_FEE });
    if (tx.simulation && "error" in tx.simulation) throw new Error(tx.simulation.error);
    const sent = await tx.signAndSend();
    const done = sent.getTransactionResponse;
    if (done?.status !== "SUCCESS") throw new Error(`Transaction ended as ${done?.status}`);
    return { hash: sent.sendTransactionResponse!.hash, ledger: done.ledger };
  } catch (error) {
    const code = /Error\(Contract, #(\d+)\)/.exec(String(error))?.[1];
    throw code ? new Refused(Number(code)) : error;
  }
}
