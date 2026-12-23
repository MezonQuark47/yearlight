import "./style.css";
import type { Deployment } from "./lib/chain.ts";
import { readFarStars } from "./lib/far-stars.ts";
import { fromFragment, keyOf } from "./lib/keepsake.ts";
import { Catalogue } from "./lib/stars.ts";
import { byId } from "./ui/dom.ts";
import { Plate } from "./ui/plate.ts";

const json = async (path: string) => (await fetch(path)).json();
const catalogue = new Catalogue(await json("sky/neighbours.json"));
byId("stars").textContent = catalogue.stars.length.toLocaleString("en");

const [{ starAddress, toLumens, Yearlight }, deployment] = await Promise.all([
  import("./ui/ledger.ts"),
  json(`deployments/${__NETWORK__}.json`) as Promise<Deployment>,
]);

/** The address in the figure is a real one, worked out here. */
const vega = catalogue.stars.find((star) => star.name === "Vega")!;
const { account } = deployment.causes[0]!;
byId("account").textContent = account;
byId("number-name").textContent = `The number of ${vega.name} in the catalogue`;
byId("number").textContent = String(vega.number);
byId("star-address").textContent = starAddress(account, vega.number);

/** The example's newest plate, as the ledger has it. */
async function showExample(fragment: string): Promise<void> {
  const link = fromFragment(fragment)!;
  const site = await Yearlight.connect(deployment, catalogue);
  const keepsake = (await site.keepsake(keyOf(link)))!;
  const plate = keepsake.plates.at(-1)!;
  const star = catalogue.get(plate.star)!;
  const cause = await site.cause(plate.cause);
  const [sky] = await Promise.all([fetch("sky/background.bin").then((answer) => answer.arrayBuffer()), Plate.loadFonts()]);

  const address = new URL(`./#${fragment}`, location.href).href;
  const picture = new Plate(byId<HTMLCanvasElement>("plate"), readFarStars(new DataView(sky)), catalogue.stars);
  picture.prepare({
    star,
    day: keepsake.day,
    words: link.words,
    number: keepsake.plates.length,
    cause: cause!.name,
    lumens: toLumens(plate.stroops),
    url: address,
  });
  picture.draw();
  byId("example-star").textContent = star.name;
  byId<HTMLAnchorElement>("example").href = address;
}

if (deployment.example) await showExample(deployment.example);
