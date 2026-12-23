/**
 * Puts a fresh contract on a test network, lists the demo causes, makes the example keepsake and
 * writes web/public/deployments/<network>.json for the site.
 *
 *   npm run build:contract && node tools/deploy.ts testnet
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { Asset, contract, type Keypair, Operation, rpc, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { hexToBytes } from "@noble/hashes/utils.js";
import { type Deployment, type Giver, Yearlight } from "../web/src/lib/chain.ts";
import { dayFrom } from "../web/src/lib/days.ts";
import { keyOf, newLink, toFragment } from "../web/src/lib/keepsake.ts";
import { Catalogue } from "../web/src/lib/stars.ts";
import { chosenNetwork, keys, lumensOn, type NetworkName, networks } from "./networks.ts";

const file = (path: string) => new URL(`../${path}`, import.meta.url);
const WASM = file("contract/target/wasm32v1-none/release/yearlight.wasm");

/** The most to pay to get into a ledger, in stroops. */
const FEE = "1000000";

/** Invented for the demo. Nobody real is behind these accounts. */
const DEMO_CAUSES = [
  { key: "hospice", name: "Demo hospice", about: "Beds, nurses and quiet rooms" },
  { key: "nights", name: "Demo night nurses", about: "Somebody at home until morning" },
  { key: "children", name: "Demo children's hospice", about: "For families with a very ill child" },
];

/**
 * A keepsake as it looks after four years, so that visitors can see where this goes. The person is
 * invented. The day is a Saturday in June; the stars are where its light was in the summers of 2023
 * to 2026. The first gift on every plate is the one that lit the star, the others came later.
 */
const EXAMPLE = {
  day: dayFrom(1977, 6, 18)!,
  words: { name: "Nana Ruth", message: "You and Grandad danced until the band went home." },
  plates: [
    { star: "18 Scorpii", gifts: [25, 10] },
    { star: "26 Draconis", gifts: [25] },
    { star: "GJ 67", gifts: [40, 15, 5] },
    { star: "Alderamin", gifts: [50, 20] },
  ],
};

type AdminClient = contract.Client & {
  list_cause(args: { account: string; name: string }, options: contract.MethodOptions): Promise<contract.AssembledTransaction<null>>;
};

export const readCatalogue = () => new Catalogue(JSON.parse(readFileSync(file("web/public/sky/neighbours.json"), "utf8")));

/** Builds, pays for and sends one operation, and waits until it is in a ledger. */
async function submit(network: NetworkName, signer: Keypair, operation: xdr.Operation): Promise<void> {
  const { rpc: url, passphrase } = networks[network];
  const server = new rpc.Server(url, { allowHttp: url.startsWith("http://") });
  const tx = new TransactionBuilder(await server.getAccount(signer.publicKey()), { fee: FEE, networkPassphrase: passphrase })
    .addOperation(operation)
    .setTimeout(120)
    .build();
  const ready = await server.prepareTransaction(tx);
  ready.sign(signer);
  const { hash } = await server.sendTransaction(ready);
  const done = await server.pollTransaction(hash, { attempts: 40 });
  if (done.status !== "SUCCESS") throw new Error(`Transaction ${hash} ended as ${done.status}`);
}

/** Public networks come with the lumen contract; a new local one has to be given it. */
async function ensureLumens(network: NetworkName, admin: Keypair): Promise<void> {
  if (network !== "local") return;
  await submit(network, admin, Operation.createStellarAssetContract({ asset: Asset.native() })).catch((error) => {
    if (!String(error).includes("ExistingValue")) throw error;
  });
}

export async function deploy(network: NetworkName): Promise<Deployment> {
  const { admin, ...causes } = await keys(network, ["admin", ...DEMO_CAUSES.map((c) => c.key)]);
  await ensureLumens(network, admin!);
  const wasm = readFileSync(WASM);
  await submit(network, admin!, Operation.uploadContractWasm({ wasm }));
  const wasmHash = createHash("sha256").update(wasm).digest("hex");
  const signer = { publicKey: admin!.publicKey(), signTransaction: admin!, fee: FEE };
  const { rpc: rpcUrl, passphrase } = networks[network];
  const deployed = await contract.Client.deploy<AdminClient>(
    { admin: admin!.publicKey(), lumens: lumensOn(network), catalogue: hexToBytes(readCatalogue().root) },
    { wasmHash, rpcUrl, networkPassphrase: passphrase, allowHttp: rpcUrl.startsWith("http://"), ...signer },
  );
  const client = (await deployed.signAndSend()).result;

  for (const { key, name } of DEMO_CAUSES) {
    const listing = await client.list_cause({ account: causes[key]!.publicKey(), name }, signer);
    await listing.signAndSend();
  }
  return {
    ...networks[network],
    contract: client.options.contractId,
    causes: DEMO_CAUSES.map(({ key, name, about }) => ({ account: causes[key]!.publicKey(), name, about })),
  };
}

/** Returns the private part of the example's link, which is public in this one case. */
async function makeExample(network: NetworkName, site: Yearlight): Promise<string> {
  const catalogue = readCatalogue();
  const pairs = Object.values(await keys(network, ["daughter", "grandson", "neighbour"]));
  const family: Giver[] = pairs.map((pair) => ({ address: pair.publicKey(), signTransaction: pair }));
  const cause = site.deployment.causes[0]!.account;
  const link = newLink(EXAMPLE.words);
  for (const [i, { star: name, gifts }] of EXAMPLE.plates.entries()) {
    const star = catalogue.stars.find((s) => s.name === name)!;
    if (i === 0) await site.open(family[0]!, link, EXAMPLE.day, star, cause, gifts[0]!);
    else await site.addPlate(family[0]!, link, star, cause, gifts[0]!);
    const plate = (await site.keepsake(keyOf(link)))!.plates.at(-1)!;
    for (const [j, lumens] of gifts.slice(1).entries()) await site.give(family[j + 1]!, keyOf(link), plate, lumens);
  }
  return toFragment(link);
}

if (import.meta.main) {
  const network = chosenNetwork();
  const deployment = await deploy(network);
  const site = await Yearlight.connect(deployment, readCatalogue());
  for (const { account } of deployment.causes) console.log((await site.cause(account))?.name, account);
  deployment.example = await makeExample(network, site);
  writeFileSync(file(`web/public/deployments/${network}.json`), `${JSON.stringify(deployment, null, 2)}\n`);
  console.log(`Contract ${deployment.contract} on ${network}`);
}
