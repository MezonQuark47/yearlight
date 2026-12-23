/** The whole story against a real network. Needs `npm run network` first. */
import { beforeAll, describe, expect, it } from "vitest";
import { bytesToHex } from "@noble/hashes/utils.js";
import { Asset, contract, Keypair, Operation, rpc, scValToNative, TransactionBuilder } from "@stellar/stellar-sdk";
import { type Giver, type Receipt, Refused, starAddress, toLumens, Yearlight } from "../web/src/lib/chain.ts";
import { dayFrom, today } from "../web/src/lib/days.ts";
import { giftsTo, type PaymentRecord } from "../web/src/lib/gifts.ts";
import { keyOf, newLink, seal } from "../web/src/lib/keepsake.ts";
import { deploy, readCatalogue } from "./deploy.ts";
import { fund, lumensOn, networks } from "./networks.ts";

const DAY = dayFrom(1987, 6, 14)!;
const { rpc: rpcUrl, passphrase } = networks.local;
const server = new rpc.Server(rpcUrl, { allowHttp: true });
const catalogue = readCatalogue();
const star = catalogue.at(DAY, today())!;
const link = newLink({ name: "Test", message: "Only the link knows this." });

let site: Yearlight;
let hospice: string;
let giver: Giver & { keys: Keypair };

async function newGiver() {
  const keys = Keypair.random();
  await fund("local", keys.publicKey());
  return { keys, address: keys.publicKey(), signTransaction: keys };
}

async function balance(id: string): Promise<number> {
  type Lumens = { balance(args: { id: string }): Promise<contract.AssembledTransaction<bigint>> };
  const lumens = await contract.Client.from<Lumens>({ contractId: lumensOn("local"), rpcUrl, networkPassphrase: passphrase, allowHttp: true });
  return toLumens((await lumens.balance({ id })).result);
}

/** What the lumen contract put on record for a transaction. */
async function lumenEvents({ hash, ledger }: Receipt): Promise<unknown[]> {
  const { events } = await server.getEvents({
    startLedger: ledger,
    filters: [{ type: "contract", contractIds: [lumensOn("local")] }],
  });
  return events.filter((event) => event.txHash === hash).map((event) => scValToNative(event.value));
}

const refusal = (call: Promise<unknown>) =>
  call.then(() => 0, (error: unknown) => (error instanceof Refused ? error.code : Promise.reject(error)));

beforeAll(async () => {
  const deployment = await deploy("local");
  site = await Yearlight.connect(deployment, catalogue);
  hospice = deployment.causes[0]!.account;
  giver = await newGiver();
}, 120_000);

describe("on a real network", { timeout: 60_000 }, () => {
  it("knows the same catalogue as the site", async () => {
    expect(bytesToHex(await site.catalogueRoot())).toBe(catalogue.root);
    expect(await site.cause(hospice)).toEqual({ name: "Demo hospice", open: true });
  });

  it("opens a keepsake and pays the hospice in one step", async () => {
    const before = await balance(hospice);
    const receipt = await site.open(giver, link, DAY, star, hospice, 25);
    expect(receipt.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await balance(hospice)).toBe(before + 25);
    expect(await balance(site.deployment.contract)).toBe(0);
    expect(await lumenEvents(receipt)).toContainEqual({ amount: 250_000_000n, to_muxed_id: BigInt(star.number) });

    const keepsake = (await site.keepsake(keyOf(link)))!;
    expect(keepsake.day).toBe(DAY);
    expect(bytesToHex(keepsake.words)).toBe(bytesToHex(seal(link)));
    expect(keepsake.plates).toEqual([
      { star: star.number, lightDays: star.lightDays, cause: hospice, madeOn: today(), gifts: 1, stroops: 250_000_000n },
    ]);
    expect(await site.litStars()).toEqual([star.number]);
  });

  it("lets a relative add to the same star", async () => {
    const [plate] = (await site.keepsake(keyOf(link)))!.plates;
    await site.give(await newGiver(), keyOf(link), plate!, 10);
    const [after] = (await site.keepsake(keyOf(link)))!.plates;
    expect([after!.gifts, toLumens(after!.stroops)]).toEqual([2, 35]);
  });

  it("refuses a star the light has not reached, and one it already has", async () => {
    const ahead = catalogue.next(DAY, today())!;
    expect(await refusal(site.addPlate(giver, link, ahead, hospice, 5))).toBe(106);
    expect(await refusal(site.addPlate(giver, link, star, hospice, 5))).toBe(107);
  });

  it("refuses a gift the giver cannot pay", async () => {
    const poor = newLink({ name: "", message: "" });
    expect(await refusal(site.open(giver, poor, DAY, star, hospice, 1_000_000))).toBeGreaterThan(0);
    expect(await site.keepsake(keyOf(poor))).toBeNull();
  });

  it("gives every star an address any wallet can pay", async () => {
    const to = starAddress(hospice, star.number);
    expect(to).toMatch(/^M/);
    const before = await balance(hospice);
    const tx = new TransactionBuilder(await server.getAccount(giver.address), { fee: "10000", networkPassphrase: passphrase })
      .addOperation(Operation.payment({ destination: to, asset: Asset.native(), amount: "3" }))
      .setTimeout(60)
      .build();
    tx.sign(giver.keys);
    const { hash } = await server.sendTransaction(tx);
    const done = await server.pollTransaction(hash, { attempts: 30 });
    if (done.status !== "SUCCESS") throw new Error(done.status);
    expect(await balance(hospice)).toBe(before + 3);

    expect(await lumenEvents({ hash, ledger: done.ledger })).toContainEqual({ amount: 30_000_000n, to_muxed_id: BigInt(star.number) });
  });

  it("writes all of them into the hospice's gift book", async () => {
    const history = async () => {
      const answer = await fetch(`${networks.local.horizon}/accounts/${hospice}/payments?order=asc&limit=200`);
      const { _embedded } = (await answer.json()) as { _embedded: { records: PaymentRecord[] } };
      return giftsTo(hospice, _embedded.records).slice(-3).map(({ lumens, star: number, direct }) => [lumens, number, direct]);
    };
    // Horizon follows the ledger with a little delay.
    await expect.poll(history, { timeout: 20_000, interval: 500 }).toEqual([
      [25, star.number, false],
      [10, star.number, false],
      [3, star.number, true],
    ]);
  });
});
