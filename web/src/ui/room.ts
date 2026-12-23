import { calendarFile } from "../lib/calendar.ts";
import type { Keepsake, Plate as Entry, Receipt, Yearlight } from "../lib/chain.ts";
import { type Day, longDate, monthAndYear, today } from "../lib/days.ts";
import type { FarStar } from "../lib/far-stars.ts";
import { keyOf, type Link, seal } from "../lib/keepsake.ts";
import { arrival, type Catalogue, type Star } from "../lib/stars.ts";
import { clamp01, mix, smooth } from "../scene/tween.ts";
import { byId, copy, download, play } from "./dom.ts";
import { type Cause, readLumens } from "./jacket.ts";
import { Plate } from "./plate.ts";

export interface Disc {
  x: number;
  y: number;
  radius: number;
}

type Ledger = typeof import("./ledger.ts");

/** The dark room: a keepsake's plates on the light table, and what can be done with them. */
export class Room {
  onAdd: (link: Link, keepsake: Keepsake, star: Star) => void = () => {};

  private readonly room = byId("room");
  private readonly topUp = byId<HTMLFormElement>("top-up");
  private readonly plate: Plate;
  /** Out of sight, for the small pictures. */
  private readonly spare: Plate;
  private readonly catalogue: Catalogue;
  private readonly site: Yearlight;
  private readonly ledger: Ledger;
  private readonly causes: readonly Cause[];
  private link!: Link;
  private keepsake!: Keepsake;
  private shown = 0;

  constructor(sky: readonly FarStar[], catalogue: Catalogue, site: Yearlight, ledger: Ledger, causes: readonly Cause[]) {
    this.plate = new Plate(byId<HTMLCanvasElement>("plate"), sky, catalogue.stars);
    this.spare = new Plate(document.createElement("canvas"), sky, catalogue.stars);
    this.catalogue = catalogue;
    this.site = site;
    this.ledger = ledger;
    this.causes = causes;
    this.listen();
  }

  /**
   * Lays out a keepsake with its newest plate on top. With `from`, the picture starts as the
   * negative of that star on the screen and pulls back until the whole plate is in view.
   */
  async open(link: Link, keepsake: Keepsake, from?: Disc, receipt?: Receipt): Promise<void> {
    this.link = link;
    this.keepsake = keepsake;
    this.room.classList.add("settling");
    byId("sample").hidden = this.site.deployment.example !== this.fragment;
    this.choose(keepsake.plates.length - 1, receipt);
    this.lookAhead();
    byId("strip").replaceChildren();
    await Plate.loadFonts();
    this.prepare();
    this.plate.draw(0, 0);
    if (from) await this.pullBack(from);
    else await play(1.6, (t) => this.plate.draw(smooth(t), 0));
    this.room.classList.remove("settling");
    await play(2.6, (t) => this.plate.draw(1, t));
    if (keepsake.plates.length > 1) await this.fillStrip();
  }

  private get entry(): Entry {
    return this.keepsake.plates[this.shown]!;
  }

  private get star(): Star {
    return this.starOf(this.entry);
  }

  private starOf(entry: Entry): Star {
    return this.catalogue.get(entry.star)!;
  }

  private get fragment(): string {
    return location.hash.slice(1);
  }

  private causeName(account: string): string {
    return this.causes.find((cause) => cause.account === account)?.name ?? "a cause that is no longer listed";
  }

  private choose(index: number, receipt?: Receipt): void {
    this.shown = index;
    const { star, entry } = this;
    byId("title").textContent = `${star.name} is lit.`;
    this.showGiven(receipt);

    byId("address").textContent = this.ledger.starAddress(entry.cause, entry.star);
    byId("address-text").textContent =
      `Lumens sent to it reach ${this.causeName(entry.cause)}, marked with the number of this star.`;

    const words = this.link.words;
    this.plate.canvas.ariaLabel = `Photographic plate of ${star.name} in ${star.constellation}. In ink: ${words.name}. ${words.message}`;
  }

  private showGiven(receipt?: Receipt): void {
    const { entry } = this;
    const lumens = this.ledger.toLumens(entry.stroops).toLocaleString("en", { maximumFractionDigits: 7 });
    const gifts = entry.gifts === 1 ? "" : ` in ${entry.gifts} gifts`;
    const line = `${lumens} ${lumens === "1" ? "lumen" : "lumens"}${gifts} went straight to ${this.causeName(entry.cause)}. Nothing was kept back.`;
    const { explorer } = this.site.deployment;
    byId("given").replaceChildren(line);
    if (receipt && explorer) byId("given").append(" ", outside(`${explorer}/tx/${receipt.hash}`, "See the payment"));
  }

  private prepare(plate = this.plate, index = this.shown): void {
    const entry = this.keepsake.plates[index]!;
    plate.prepare({
      star: this.starOf(entry),
      day: this.keepsake.day,
      words: this.words,
      number: index + 1,
      cause: this.causeName(entry.cause),
      lumens: this.ledger.toLumens(entry.stroops),
      url: location.href,
    });
  }

  /** Words that do not match the sealed print were changed after the plate was made, so they are not shown. */
  private get words() {
    const sealed = seal(this.link);
    const genuine = sealed.every((byte, i) => byte === this.keepsake.words[i]);
    return genuine ? this.link.words : { name: "", message: "(The words in this link are not the ones that were sealed.)" };
  }

  /** What comes next: a star that can be added now, and the one to come back for. */
  private lookAhead(): void {
    const { catalogue, keepsake } = this;
    const last = keepsake.plates.at(-1)!.lightDays;
    const now = catalogue.latest(keepsake.day, today(), last);
    const [next] = catalogue.comingYears(keepsake.day, today(), last, 1);
    byId("ahead-text").textContent = next
      ? `On ${longDate(next.on)} the light will be at ${next.star.name}, in ${next.star.constellation}. Come back that day and add its plate.`
      : "The light is close to the edge of our catalogue. There is no star left for next year.";
    const button = byId("add-plate");
    button.hidden = !now;
    if (now) button.textContent = `It has already come to ${now.name}. Add that plate now`;
  }

  /** The dot starts where the star was, as large as it was, and shrinks into its place on the plate. */
  private async pullBack(from: Disc): Promise<void> {
    const { canvas, target } = this.plate;
    canvas.style.transform = "";
    const box = canvas.getBoundingClientRect();
    const dot = { x: target.x * box.width, y: target.y * box.height, radius: target.radius * box.width };
    const start = Math.log(from.radius / dot.radius);
    await play(3.6, (t) => {
      const near = smooth(t);
      const scale = Math.exp(mix(start, 0, near));
      const x = mix(from.x, box.left + dot.x, near) - box.left - dot.x * scale;
      const y = mix(from.y, box.top + dot.y, near) - box.top - dot.y * scale;
      canvas.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      this.plate.draw(clamp01((t - 0.2) / 0.7), 0);
    });
    canvas.style.transform = "";
  }

  private async fillStrip(): Promise<void> {
    const { keepsake } = this;
    const strip = byId("strip");
    for (const index of keepsake.plates.keys()) {
      this.prepare(this.spare, index);
      this.spare.draw();
      const small = Object.assign(document.createElement("canvas"), { width: 270, height: 216 });
      small.getContext("2d")!.drawImage(this.spare.canvas, 0, 0, 270, 216);
      strip.append(this.thumbnail(small, index));
      this.markCurrent();
      // One a frame, so that the page stays alive with a hundred of them.
      await new Promise(requestAnimationFrame);
      if (keepsake !== this.keepsake) return;
    }
    strip.scrollLeft = strip.scrollWidth;
  }

  private thumbnail(canvas: HTMLCanvasElement, index: number): HTMLElement {
    const star = this.starOf(this.keepsake.plates[index]!);
    const button = Object.assign(document.createElement("button"), { type: "button" });
    button.append(canvas, star.name, document.createElement("br"), monthAndYear(arrival(star, this.keepsake.day)));
    button.addEventListener("click", () => {
      this.choose(index);
      this.prepare();
      this.markCurrent();
      void play(0.9, (t) => this.plate.draw(t, 1));
    });
    const item = document.createElement("li");
    item.append(button);
    return item;
  }

  private markCurrent(): void {
    [...byId("strip").children].forEach((item, i) => (item.ariaCurrent = String(i === this.shown)));
  }

  private listen(): void {
    const button = (id: string) => byId<HTMLButtonElement>(id);
    button("copy-link").addEventListener("click", () => void copy(button("copy-link"), location.href));
    button("copy-address").addEventListener("click", () => void copy(button("copy-address"), byId("address").textContent!));
    button("save").addEventListener("click", async () => download(await this.plate.toPng(), `yearlight ${this.star.name}.png`));
    button("calendar").addEventListener("click", () => this.saveCalendar(this.keepsake.day));
    button("add-plate").addEventListener("click", () => {
      const star = this.catalogue.latest(this.keepsake.day, today(), this.keepsake.plates.at(-1)!.lightDays);
      if (star) this.onAdd(this.link, this.keepsake, star);
    });
    this.topUp.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.addLight();
    });
  }

  private saveCalendar(day: Day): void {
    const visits = this.catalogue.comingYears(day, today(), this.keepsake.plates.at(-1)!.lightDays, 5);
    download(new Blob([calendarFile(visits, day, new Date())], { type: "text/calendar" }), "yearlight.ics");
  }

  /** Anybody with the link can give to the star that is on the table. The dot grows at once. */
  private async addLight(): Promise<void> {
    const trouble = this.topUp.querySelector<HTMLElement>(".trouble")!;
    const button = this.topUp.querySelector("button")!;
    const lumens = readLumens(byId<HTMLInputElement>("extra").value);
    trouble.textContent = lumens >= 1 ? "" : "The smallest gift is 1 lumen.";
    if (trouble.textContent) return;
    button.disabled = true;
    button.textContent = "Adding";
    try {
      const { deployment } = this.site;
      const own = new FormData(this.topUp).get("payer") === "wallet";
      const giver = await (own ? this.ledger.walletGiver : this.ledger.testGiver)(deployment);
      const receipt = await this.site.give(giver, keyOf(this.link), this.entry, lumens);
      const before = this.ledger.toLumens(this.entry.stroops);
      this.keepsake = (await this.site.keepsake(keyOf(this.link)))!;
      this.showGiven(receipt);
      const after = this.ledger.toLumens(this.entry.stroops);
      await play(1.4, (t) => this.plate.draw(1, 1, mix(before, after, smooth(t))));
    } catch (error) {
      trouble.textContent = this.ledger.explain(error);
    } finally {
      button.disabled = false;
      button.textContent = "Add";
    }
  }
}

function outside(href: string, text: string): HTMLAnchorElement {
  return Object.assign(document.createElement("a"), { href, textContent: text, target: "_blank", rel: "noreferrer" });
}
