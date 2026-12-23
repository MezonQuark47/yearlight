import { type Day, dayFrom, daysIn, monthName, partsOf } from "../lib/days.ts";
import { byId } from "./dom.ts";

type Part = "date" | "month" | "year";

/** What is said about a day, and whether it has a star to offer. */
export interface Remark {
  text: string;
  possible: boolean;
}

const PARTS = ["date", "month", "year"] as const;

const SHEETS: Record<Part, { name: string; columns: number; text: (value: number) => string }> = {
  date: { name: "Day", columns: 7, text: String },
  month: { name: "Month", columns: 3, text: monthName },
  year: { name: "Year", columns: 10, text: String },
};

/** Room at the sides of a sheet, and between a word and the pane below it, in pixels. */
const MARGIN = 20;
const GAP = 9;

/** Long enough to see the ring close before the pane moves on. */
const LINGER_MS = 460;
const TYPING_MS = 900;

/**
 * The date in the middle of the headline. Its three words share one pane of glass with everything
 * they could say; it slides from word to word until all three have been chosen.
 */
export class DateField {
  onDone = () => {};

  private readonly wanted: Record<Part, number>;
  private readonly remark: (day: Day) => Remark;
  private readonly words: Record<Part, HTMLButtonElement>;
  private readonly sheets: Record<Part, HTMLFieldSetElement>;
  private readonly pane = byId("pane");
  private readonly note = document.createElement("p");
  private readonly ring = document.createElementNS("http://www.w3.org/2000/svg", "path");
  private readonly settled = new Set<Part>();
  private open: Part | null = null;
  private typed = "";
  private typedAt = 0;

  constructor(start: Day, firstYear: number, lastYear: number, remark: (day: Day) => Remark) {
    this.wanted = partsOf(start);
    this.remark = remark;
    this.words = { date: this.word("date"), month: this.word("month"), year: this.word("year") };
    this.sheets = { date: sheet("date", 1, 31), month: sheet("month", 1, 12), year: sheet("year", firstYear, lastYear) };

    const ink = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.ring.setAttribute("pathLength", "1");
    ink.append(this.ring);
    this.note.role = "status";
    this.pane.append(ink, this.sheets.date, this.sheets.month, this.sheets.year, this.note);
    byId("date").append(this.words.date, " ", this.words.month, " ", this.words.year);
    this.write();
    this.listen();
  }

  get day(): Day {
    const { year, month, date } = this.shown;
    return dayFrom(year, month, date)!;
  }

  /** Back to the beginning, with all three still to be chosen. */
  focus(): void {
    this.settled.clear();
    this.words.date.focus();
  }

  /** What the headline says: the 31st becomes the 30th in June, unless the month is yet to be chosen. */
  private get shown(): Record<Part, number> {
    const { year, month, date } = this.wanted;
    return { year, month, date: this.open === "date" ? date : Math.min(date, daysIn(year, month)) };
  }

  private word(part: Part): HTMLButtonElement {
    const word = Object.assign(document.createElement("button"), { type: "button", ariaHasPopup: "dialog", ariaExpanded: "false" });
    word.addEventListener("click", () => (this.open === part ? this.close() : this.show(part)));
    return word;
  }

  private show(part: Part): void {
    const opening = this.open === null;
    this.wanted[part] = this.shown[part];
    this.open = part;
    this.write();
    for (const p of PARTS) {
      this.words[p].ariaExpanded = String(p === part);
      this.sheets[p].classList.toggle("on", p === part);
    }
    if (part === "year") this.dimYears();
    this.say();
    this.place();
    if (opening) {
      // Without this it would glide in from where it was last closed.
      this.pane.getBoundingClientRect();
      this.pane.classList.add("open");
      this.pane.inert = false;
    }
    const current = this.options(part).find((option) => Number(option.value) === this.wanted[part])!;
    current.checked = true;
    current.focus({ preventScroll: true });
    this.draw();
  }

  private close(): void {
    if (!this.open) return;
    this.words[this.open].ariaExpanded = "false";
    this.open = null;
    this.pane.classList.remove("open");
    this.pane.inert = true;
    this.write();
  }

  /** This word is settled; go on to one that is not. */
  private advance(from: Part): void {
    if (this.open !== from) return;
    this.settled.add(from);
    const { year, month, date } = this.wanted;
    const next = from === "date" && date > daysIn(year, month) ? "month" : PARTS.find((part) => !this.settled.has(part));
    if (next) return this.show(next);
    this.close();
    this.onDone();
  }

  private set(part: Part, value: number): void {
    this.wanted[part] = value;
    this.write();
    this.draw();
    this.say();
  }

  private write(): void {
    for (const part of PARTS) {
      const text = SHEETS[part].text(this.shown[part]);
      const word = this.words[part];
      if (word.textContent === text) continue;
      word.textContent = text;
      word.ariaLabel = `${SHEETS[part].name}: ${text}`;
      word.animate([{ opacity: 0.1 }, { opacity: 1 }], { duration: 500, easing: "ease-out" });
    }
  }

  /** Says something about the day as it is, or as it would be with another `value` for the open word. */
  private say(value?: number): void {
    const parts = this.shown;
    if (this.open && value !== undefined) Object.assign(parts, this.wanted, { [this.open]: value });
    const { year, month, date } = parts;
    const day = dayFrom(year, month, date);
    this.note.textContent = day === null ? `There was no ${date} ${monthName(month)} ${year}.` : this.remark(day).text;
  }

  private dimYears(): void {
    const { month } = this.wanted;
    for (const option of this.options("year")) {
      const year = Number(option.value);
      option.disabled = !this.remark(dayFrom(year, month, Math.min(this.wanted.date, daysIn(year, month)))!).possible;
    }
  }

  private options(part: Part): HTMLInputElement[] {
    return [...this.sheets[part].querySelectorAll("input")];
  }

  /** Hangs the pane under the open word, as large as its sheet. */
  private place(): void {
    if (!this.open) return;
    const word = this.words[this.open];
    const { offsetWidth, offsetHeight } = this.sheets[this.open];
    const width = offsetWidth + 2 * MARGIN;
    const frame = this.pane.offsetParent!.getBoundingClientRect();
    const left = Math.min(word.offsetLeft, document.documentElement.clientWidth - frame.left - width - MARGIN);
    const { style } = this.pane;
    style.left = `${left}px`;
    style.top = `${word.offsetTop + word.offsetHeight + GAP}px`;
    style.width = `${width}px`;
    style.height = `${offsetHeight + this.note.offsetHeight}px`;
    style.setProperty("--word", `${word.offsetLeft - left}px`);
    style.setProperty("--word-width", `${word.offsetWidth}px`);
  }

  /** Rings the chosen option, as stars used to be ringed on the glass. */
  private draw(): void {
    if (!this.open) return;
    const sheet = this.sheets[this.open];
    const text = sheet.querySelector<HTMLElement>(":checked + span")!;
    const box = text.getBoundingClientRect();
    const from = sheet.getBoundingClientRect();
    this.ring.setAttribute("d", loop(box.x - from.x + box.width / 2, box.y - from.y + box.height / 2, box.width / 2 + 13, 19));
    this.ring.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 380, easing: "ease-out" });
  }

  private listen(): void {
    const valueUnder = (event: Event) => (event.target as Element).closest("label")?.querySelector("input")?.value;
    this.pane.addEventListener("pointerover", (event) => {
      const value = valueUnder(event);
      this.say(value === undefined ? undefined : Number(value));
    });
    this.pane.addEventListener("pointerleave", () => this.say());
    this.pane.addEventListener("mousedown", (event) => {
      // A click beside the options must not take the keyboard away from them.
      if (!(event.target as Element).matches("input")) event.preventDefault();
    });
    this.pane.addEventListener("change", (event) => {
      const { name, value } = event.target as HTMLInputElement;
      this.set(name as Part, Number(value));
    });
    this.pane.addEventListener("click", (event) => {
      // Arrow keys click too, but a hand on the mouse has made up its mind.
      const { open } = this;
      if (open && event.detail > 0 && (event.target as Element).matches("input")) setTimeout(() => this.advance(open), LINGER_MS);
    });
    for (const place of [byId("date"), this.pane]) place.addEventListener("keydown", (event) => this.press(event));
    document.addEventListener("pointerdown", (event) => {
      const at = event.target as Element;
      if (!at.closest("#pane, #date")) this.close();
    });
    addEventListener("resize", () => this.place());
  }

  private press(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    const letter = /^[a-z\d]$/i.test(key);
    if (!this.open) {
      const word = PARTS.find((part) => this.words[part] === event.target);
      if (!word || (!letter && key !== "ArrowDown")) return;
      this.show(word);
      if (letter) this.type(key);
    } else if (key === "Escape" || (key === "Tab" && event.shiftKey)) {
      const word = this.words[this.open];
      this.close();
      word.focus();
    } else if (key === "Enter" || key === "Tab") this.advance(this.open);
    else if (key === "ArrowUp") this.step(-SHEETS[this.open].columns);
    else if (key === "ArrowDown") this.step(SHEETS[this.open].columns);
    else if (letter) this.type(key);
    else return;
    event.preventDefault();
  }

  private step(by: number): void {
    const options = this.options(this.open!);
    this.take(options[options.findIndex((option) => option.checked) + by]);
  }

  /** "1961" or "ju" goes to the first option that starts like that. */
  private type(key: string): void {
    const now = performance.now();
    this.typed = now - this.typedAt < TYPING_MS ? this.typed + key.toLowerCase() : key.toLowerCase();
    this.typedAt = now;
    this.take(this.options(this.open!).find((option) => option.ariaLabel!.toLowerCase().startsWith(this.typed)));
  }

  private take(option: HTMLInputElement | undefined): void {
    if (!option || option.disabled) return;
    option.checked = true;
    option.focus({ preventScroll: true });
    this.set(this.open!, Number(option.value));
  }
}

function sheet(part: Part, first: number, last: number): HTMLFieldSetElement {
  const { name, columns, text } = SHEETS[part];
  const sheet = Object.assign(document.createElement("fieldset"), { className: part, ariaLabel: name });
  sheet.style.setProperty("--columns", String(columns));
  for (let value = first; value <= last; value++) {
    const label = document.createElement("label");
    // They come out one by one, like stars.
    label.style.animationDelay = `${Math.round(Math.random() * 300)}ms`;
    const shown = document.createElement("span");
    // The eye looks for the last two figures of a year.
    if (part === "year") shown.innerHTML = `<small>${String(value).slice(0, 2)}</small>${String(value).slice(2)}`;
    else shown.textContent = text(value);
    label.append(Object.assign(document.createElement("input"), { type: "radio", name: part, value, ariaLabel: text(value) }), shown);
    sheet.append(label);
  }
  return sheet;
}

/** Once round by hand, and a little further. */
function loop(x: number, y: number, rx: number, ry: number): string {
  const at = (a: number, b: number) => `${(x + a * rx).toFixed(1)} ${(y + b * ry).toFixed(1)}`;
  return (
    `M${at(-0.58, -0.84)}C${at(0.16, -1.2)} ${at(1.06, -0.78)} ${at(1.02, 0.02)}S${at(0.16, 1.1)} ${at(-0.3, 0.98)}` +
    `S${at(-1.12, 0.36)} ${at(-1, -0.14)}S${at(-0.36, -1.08)} ${at(0.34, -0.96)}`
  );
}
