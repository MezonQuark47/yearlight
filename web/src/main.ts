import "./style.css";
import type { Deployment, Keepsake, Receipt } from "./lib/chain.ts";
import { type Day, dayFrom, longDate, monthAndYear, partsOf, today, YEAR_DAYS } from "./lib/days.ts";
import { readFarStars } from "./lib/far-stars.ts";
import { fromFragment, keyOf, type Link, newLink, toFragment } from "./lib/keepsake.ts";
import { arrival, Catalogue, lightYears, seenFromNorth, seenFromSouth, type Star, sunMagnitudeFrom } from "./lib/stars.ts";
import { aboutDay, howToSee, kindOf, passing, wayPoints } from "./lib/words.ts";
import { Sky } from "./scene/sky.ts";
import { easeIn } from "./scene/tween.ts";
import { DateField } from "./ui/date-field.ts";
import { byId, play } from "./ui/dom.ts";
import { type Cause, Jacket, type Order } from "./ui/jacket.ts";
import { Journey } from "./ui/journey.ts";
import { Room } from "./ui/room.ts";

type Stage = "ask" | "travel" | "arrive" | "write" | "expose" | "room";

const show = (stage: Stage) => {
  document.body.dataset.stage = stage;
};

const tonight = today();
const jacket = new Jacket();
const complaint = byId("question").querySelector<HTMLElement>(".trouble")!;

const json = async <T>(path: string): Promise<T> => (await fetch(path)).json() as Promise<T>;
const [catalogue, background] = await Promise.all([
  json<ConstructorParameters<typeof Catalogue>[0]>("sky/neighbours.json").then((file) => new Catalogue(file)),
  fetch("sky/background.bin").then(async (answer) => readFarStars(new DataView(await answer.arrayBuffer()))),
]);
/** The pane of years starts with the decade that is leaving the catalogue just now. */
const firstDecade = Math.floor(partsOf(tonight - catalogue.stars.at(-1)!.lightDays).year / 10) * 10;
const dateField = new DateField(dayFrom(1987, 6, 14)!, firstDecade, partsOf(tonight).year, (day) => {
  const gap = catalogue.gap(day, tonight);
  return { text: aboutDay(day, tonight, gap), possible: gap === null };
});
const sky = await Sky.load(byId<HTMLCanvasElement>("sky"), catalogue.stars, background);
const journey = new Journey(sky);
const pace = matchMedia("(prefers-reduced-motion: reduce)").matches ? 500 : 1;
sky.tweens.rate = pace;

/** The contract, its causes and the room that shows its plates. */
const ledger = (async () => {
  const [parts, deployment] = await Promise.all([import("./ui/ledger.ts"), json<Deployment>(`deployments/${__NETWORK__}.json`)]);
  const site = await parts.Yearlight.connect(deployment, catalogue);
  const listed = await Promise.all(
    deployment.causes.map(async ({ account, about }): Promise<Cause | null> => {
      const cause = await site.cause(account);
      return cause?.open ? { account, about, name: cause.name } : null;
    }),
  );
  const causes = listed.filter((cause) => cause !== null);
  jacket.offer(causes);
  const room = new Room(background, catalogue, site, parts, causes);
  room.onAdd = addPlate;
  return { parts, site, causes, room };
})();

/** What the visitor is looking at. `adding` is the keepsake that is about to get another plate, if any. */
let day: Day = 0;
let star: Star;
let adding: { link: Link; keepsake: Keepsake } | null = null;

async function find(chosen: Day): Promise<void> {
  complaint.textContent = "";
  const reason = whyNot(chosen);
  if (reason) {
    complaint.textContent = reason;
    return;
  }
  day = chosen;
  star = catalogue.at(day, tonight)!;
  journey.start(day, catalogue.landmarks(day, tonight));
  show("travel");
  await sky.travel(star, (tonight - day) / YEAR_DAYS, (ly) => journey.reach(ly));
  journey.end();
  arrive();
}

/** Days whose light is not near any star we know, each with a way out. */
function whyNot(chosen: Day): string | null {
  switch (catalogue.gap(chosen, tonight)) {
    case "future":
      return "That day is still to come.";
    case "early": {
      const out = ((tonight - chosen) / YEAR_DAYS).toFixed(1);
      const first = catalogue.next(chosen, tonight)!;
      return `That light is ${out} light-years out and has not met a star yet. The first, ${first.name}, comes on ${longDate(arrival(first, chosen))}. Try an earlier day from their life.`;
    }
    case "late": {
      const edge = Math.floor(lightYears(catalogue.stars.at(-1)!));
      return `That light has gone past the last star in our catalogue, ${edge} light-years out. Try a later day from their life: a wedding, a journey, the day you were born.`;
    }
    default:
      return null;
  }
}

function arrive(): void {
  sky.tweens.rate = pace;
  const { headline, dates } = passing(star, day, tonight);
  const kind = kindOf(star);
  const passed = wayPoints(catalogue.landmarks(day, tonight).filter((s) => s !== star && s.lightDays < star.lightDays), day);
  byId("headline").textContent = `${headline}.`;
  byId("facts").textContent =
    `${kind[0]!.toUpperCase()}${kind.slice(1)} in ${star.constellation}, ${lightYears(star).toFixed(1)} light-years from here. ${howToSee(star)}`;
  byId("dates").textContent = dates + (passed && ` On the way it went by ${passed}.`);
  byId("back").textContent = `Look back at Earth from there, and ${longDate(day)} is only now happening.`;
  byId("light").textContent = adding ? "Add this plate" : "Light this star";
  byId("again").hidden = adding !== null;
  byId("home-text").textContent = sunSeenFrom(star);
  offerVisibleStars();
  show("arrive");
}

function sunSeenFrom({ sunIn }: Star): string {
  const magnitude = sunMagnitudeFrom(star);
  if (magnitude > 6) return `Our Sun is here, in ${sunIn}, just too faint to see.`;
  return `Our Sun, from there: a ${magnitude < 3 ? "bright" : "faint"} star in ${sunIn}.`;
}

/** Most of the Sun's neighbours are too faint to see, so offer the last ones that are not. */
function offerVisibleStars(): void {
  const halves = [
    { half: "northern", star: catalogue.lastVisible(day, tonight, seenFromNorth) },
    { half: "southern", star: catalogue.lastVisible(day, tonight, seenFromSouth) },
  ];
  const wanted = adding ? [] : halves.filter((h) => h.star && h.star !== star);
  const same = halves[0]!.star === halves[1]!.star;
  const rows = (same ? wanted.slice(0, 1) : wanted).map(({ half, star: other }) => {
    const button = Object.assign(document.createElement("button"), { type: "button", className: "quiet", textContent: other!.name });
    button.addEventListener("click", () => void visit(other!));
    const item = document.createElement("li");
    const where = same ? "" : `, from the ${half} half of the world`;
    const there = arrival(other!, day);
    const when = there <= tonight ? `The light went by in ${monthAndYear(there)}` : `The light is due around ${monthAndYear(there)}`;
    item.append(button, ` in ${other!.constellation}${where}. ${when}.`);
    return item;
  });
  byId("others").querySelector("ul")!.replaceChildren(...rows);
}

async function visit(other: Star): Promise<void> {
  star = other;
  show("travel");
  byId("when").textContent = star.name;
  byId("far").textContent = `${lightYears(star).toFixed(1)} light-years from home`;
  await sky.visit(star);
  arrive();
}

async function light(order: Order): Promise<void> {
  const progress = (text: string) => (byId("progress").textContent = text);
  progress(order.payer === "wallet" ? "Waiting for your wallet." : "Opening a test account for you.");
  show("expose");
  let waiting = true;
  void sky.tweens.run(9, (t) => waiting && (sky.power = 1 + 0.6 * t));
  const giveUp = (reason: string) => {
    waiting = false;
    sky.power = 1;
    show("write");
    jacket.complain(reason);
  };

  const connected = await ledger.catch(() => null);
  if (!connected) return giveUp("The Stellar network is not answering. Nothing was sent; please try again later.");
  const { parts, site, causes, room } = connected;
  const link = adding?.link ?? newLink(order.words);
  const plates = adding?.keepsake.plates.length ?? 0;
  const look = () => site.keepsake(keyOf(link));
  let receipt: Receipt | undefined;
  try {
    const giver = await (order.payer === "wallet" ? parts.walletGiver : parts.testGiver)(site.deployment);
    // From here on the gift may go through whatever happens to this page, so the link goes first.
    history.replaceState(null, "", `#${toFragment(link)}`);
    progress(`${order.lumens} lumens are on their way to ${causes.find((c) => c.account === order.cause)!.name}.`);
    receipt = adding
      ? await site.addPlate(giver, link, star, order.cause, order.lumens)
      : await site.open(giver, link, day, star, order.cause, order.lumens);
  } catch (error) {
    // An answer can get lost after the gift has arrived. Only the ledger knows.
    const arrived = await look().then((k) => (k?.plates.length ?? 0) > plates, () => false);
    if (!arrived) {
      if (!adding) history.replaceState(null, "", location.pathname + location.search);
      return giveUp(parts.explain(error));
    }
  }
  const keepsake = (await look())!;
  adding = null;
  waiting = false;

  const veil = byId("veil");
  await Promise.all([sky.flare(), play(0.95, (t) => (veil.style.opacity = String(easeIn(t))))]);
  const disc = sky.starDisc();
  sky.pause();
  show("room");
  void play(0.7, (t) => (veil.style.opacity = String(1 - t)));
  await room.open(link, keepsake, disc, receipt);
}

/** From the light table back into space: from the keepsake's last star to the next one. */
function addPlate(link: Link, keepsake: Keepsake, next: Star): void {
  adding = { link, keepsake };
  sky.reset();
  sky.start();
  sky.goTo(catalogue.get(keepsake.plates.at(-1)!.star)!);
  void visit(next);
}

/** A private link was opened. */
async function visitKeepsake(link: Link): Promise<void> {
  byId("progress").textContent = "Looking for the plate.";
  show("expose");
  const { site, room } = await ledger;
  const keepsake = await site.keepsake(keyOf(link));
  if (!keepsake) {
    show("ask");
    complaint.textContent = "There is no keepsake behind this link. If the gift was sent just now, wait a few seconds and load the page again.";
    return;
  }
  day = keepsake.day;
  sky.pause();
  show("room");
  await room.open(link, keepsake);
}

async function start(): Promise<void> {
  sky.start();
  byId("sky").classList.add("ready");
  const link = fromFragment(location.hash);
  if (link) await visitKeepsake(link);

  const { site } = await ledger;
  if (site.deployment.example) {
    const example = byId<HTMLAnchorElement>("example");
    example.href = `#${site.deployment.example}`;
    example.hidden = false;
  }
  const lit = await site.litStars();
  sky.lightUp(lit);
  byId("lit").textContent = `${lit.length.toLocaleString("en")} of our ${catalogue.stars.length.toLocaleString("en")} nearest stars ${lit.length === 1 ? "has" : "have"} been lit so far.`;
}

byId("question").addEventListener("submit", (event) => {
  event.preventDefault();
  void find(dateField.day);
});
dateField.onDone = () => byId("find").focus();
byId("skip").addEventListener("click", () => {
  sky.tweens.rate = 40;
});
byId("light").addEventListener("click", () => {
  show("write");
  jacket.show(star, day, adding !== null);
});
byId("again").addEventListener("click", () => {
  sky.reset();
  show("ask");
  dateField.focus();
});
jacket.onLeave = () => show("arrive");
jacket.onSend = (order) => void light(order);
addEventListener("hashchange", () => location.reload());

sky.onFrame = () => {
  const { stage } = document.body.dataset;
  if (stage === "travel") journey.follow();
  if (stage === "arrive") {
    const { x, y } = sky.project([0, 0, 0]);
    const home = byId("home");
    home.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    home.classList.toggle("low", y > innerHeight / 2);
  }
};

start().catch((error) => {
  console.error(error);
  if (document.body.dataset.stage === "expose") show("ask");
  byId("lit").textContent = "The Stellar network is not answering, so stars can be found but not lit right now.";
});
