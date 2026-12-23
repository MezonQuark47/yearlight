import "./style.css";
import type { Deployment } from "./lib/chain.ts";
import { longDate } from "./lib/days.ts";
import { type Gift, giftsTo, type PaymentRecord, toCsv } from "./lib/gifts.ts";
import { Catalogue } from "./lib/stars.ts";
import { byId, download } from "./ui/dom.ts";
import { burn } from "./ui/plate.ts";

/** Horizon hands out at most this many payments at a time. */
const PAGE = 200;

interface Page {
  _embedded: { records: PaymentRecord[] };
  _links: { next: { href: string } };
}

const json = async <T>(path: string): Promise<T> => {
  const answer = await fetch(path);
  if (!answer.ok) throw new Error(`${path} answered ${answer.status}`);
  return answer.json() as Promise<T>;
};

const tabs = byId("tabs");
const save = byId<HTMLButtonElement>("save");
const older = byId<HTMLButtonElement>("older");
const entries = byId("entries");
const [catalogue, deployment] = await Promise.all([
  json<ConstructorParameters<typeof Catalogue>[0]>("sky/neighbours.json").then((file) => new Catalogue(file)),
  json<Deployment>(`deployments/${__NETWORK__}.json`),
]);

/** The cause whose book is open, and what has been read of it so far. */
let account = deployment.causes[0]!.account;
let gifts: Gift[] = [];
let next = "";

async function open(whose: string): Promise<void> {
  account = whose;
  gifts = [];
  entries.replaceChildren();
  next = `${deployment.horizon}/accounts/${account}/payments?order=desc&limit=${PAGE}`;
  await turnPage();
}

async function turnPage(): Promise<void> {
  const whose = account;
  const page = await json<Page>(next);
  // Another book may have been opened in the meantime.
  if (whose !== account) return;
  next = page._links.next.href;
  older.hidden = page._embedded.records.length < PAGE;
  const more = giftsTo(account, page._embedded.records);
  gifts = [...gifts, ...more];
  entries.append(...more.map(row));

  const total = gifts.reduce((sum, gift) => sum + gift.lumens, 0);
  const stars = new Set(gifts.map((gift) => gift.star).filter((star) => star !== null)).size;
  byId("sum").textContent = gifts.length
    ? `${count(gifts.length, "gift")}, ${total.toLocaleString("en")} lumens, for ${count(stars, "star")}${older.hidden ? "" : " so far"}.`
    : "Nothing has been given yet.";
  save.disabled = gifts.length === 0;
}

const count = (n: number, thing: string): string => `${n.toLocaleString("en")} ${thing}${n === 1 ? "" : "s"}`;

function row(gift: Gift): HTMLTableRowElement {
  const star = gift.star === null ? undefined : catalogue.get(gift.star);
  const line = document.createElement("tr");
  const cell = (...content: (string | Node)[]) => line.insertCell().append(...content);

  const dot = document.createElement("i");
  dot.style.width = `${burn(gift.lumens) * 0.5}px`;
  cell(dot);
  cell(small("b", star?.name ?? "No star"), small("small", star?.constellation ?? "sent to the hospice itself"));
  cell(gift.lumens.toLocaleString("en", { maximumFractionDigits: 7 }));
  const time = gift.at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const day = longDate(Math.floor((gift.at.getTime() - gift.at.getTimezoneOffset() * 60_000) / 86_400_000));
  cell(day, small("small", time));
  const from = `${gift.from.slice(0, 5)}…${gift.from.slice(-4)}`;
  cell(deployment.explorer ? payment(gift, from) : from, small("small", gift.direct ? "straight from a wallet" : "with a plate"));
  return line;
}

const small = (tag: "b" | "small", textContent: string): HTMLElement => Object.assign(document.createElement(tag), { textContent });

function payment(gift: Gift, textContent: string): HTMLAnchorElement {
  const href = `${deployment.explorer}/tx/${gift.transaction}`;
  return Object.assign(document.createElement("a"), { href, textContent, target: "_blank", rel: "noreferrer" });
}

const report = (error: unknown) => {
  console.error(error);
  byId("sum").textContent = "The history of the network is not answering. Please try again in a minute.";
};

tabs.append(
  ...deployment.causes.map((cause) => {
    const label = document.createElement("label");
    const input = { type: "radio", name: "cause", value: cause.account, checked: cause.account === account };
    label.append(Object.assign(document.createElement("input"), input), cause.name);
    return label;
  }),
);
tabs.addEventListener("change", (event) => void open((event.target as HTMLInputElement).value).catch(report));
older.addEventListener("click", () => void turnPage().catch(report));
save.addEventListener("click", () => {
  const { name } = deployment.causes.find((cause) => cause.account === account)!;
  download(new Blob([toCsv(gifts, (number) => catalogue.get(number))], { type: "text/csv" }), `yearlight ${name.toLowerCase()}.csv`);
});
await open(account).catch(report);
