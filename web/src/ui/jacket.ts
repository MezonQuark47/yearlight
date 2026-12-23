import { type Day, longDate } from "../lib/days.ts";
import type { Words } from "../lib/keepsake.ts";
import type { Star } from "../lib/stars.ts";
import { byId } from "./dom.ts";

export interface Order {
  words: Words;
  lumens: number;
  cause: string;
  payer: "test" | "wallet";
}

export interface Cause {
  account: string;
  name: string;
  about: string;
}

/** Whole and broken lumens, with a comma or a point. NaN for anything else. */
export const readLumens = (text: string): number => (/^\d+([.,]\d{1,7})?$/.test(text.trim()) ? Number(text.trim().replace(",", ".")) : Number.NaN);

/** The paper sleeve that is filled in before a plate is exposed. */
export class Jacket {
  onSend: (order: Order) => void = () => {};
  onLeave: () => void = () => {};

  private readonly form = byId<HTMLFormElement>("jacket");
  private readonly name = byId<HTMLInputElement>("name");
  private readonly message = byId<HTMLTextAreaElement>("message");
  private readonly other = byId<HTMLInputElement>("other");
  private readonly trouble = this.form.querySelector<HTMLElement>(".trouble")!;
  private adding = false;

  constructor() {
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.send();
    });
    byId("leave").addEventListener("click", () => this.onLeave());
    this.other.addEventListener("input", () => this.pick("gift", "other"));
    this.form.querySelector('[name="gift"][value="other"]')!.addEventListener("change", () => this.other.focus());
  }

  /** When a plate is added to a keepsake, the name and the words are already there. */
  show(star: Star, day: Day, adding: boolean): void {
    const title = Object.assign(document.createElement("b"), { textContent: `${star.name}, ${star.constellation}` });
    byId("jacket-star").replaceChildren(title, document.createElement("br"), `for the light of ${longDate(day)}`);
    byId("inscription").hidden = byId("privacy").hidden = adding;
    this.adding = adding;
    this.trouble.textContent = "";
    (adding ? this.form.querySelector<HTMLInputElement>('[name="gift"]:checked')! : this.name).focus();
  }

  offer(causes: readonly Cause[]): void {
    const box = byId("causes");
    box.querySelectorAll("label").forEach((label) => label.remove());
    causes.forEach(({ account, name, about }, i) => {
      const label = document.createElement("label");
      label.className = "line";
      const radio = Object.assign(document.createElement("input"), { type: "radio", name: "cause", value: account, checked: i === 0 });
      const text = document.createElement("span");
      text.append(`${name} `, Object.assign(document.createElement("small"), { textContent: about }));
      label.append(radio, text);
      box.append(label);
    });
  }

  complain(text: string): void {
    this.trouble.textContent = text;
    this.trouble.scrollIntoView({ block: "nearest" });
  }

  private send(): void {
    const entries = new FormData(this.form);
    const gift = String(entries.get("gift"));
    const lumens = readLumens(gift === "other" ? this.other.value : gift);
    const cause = entries.get("cause");
    if (!(lumens >= 1)) return this.complain("The smallest gift is 1 lumen.");
    if (!cause) return this.complain("The list of causes has not arrived yet. Please try again in a moment.");
    if (!this.adding && !this.name.value.trim() && !this.message.value.trim()) return this.complain("Write a name or a few words first.");
    this.trouble.textContent = "";
    this.onSend({
      words: { name: this.name.value.trim(), message: this.message.value.trim() },
      lumens,
      cause: String(cause),
      payer: entries.get("payer") === "wallet" ? "wallet" : "test",
    });
  }

  private pick(name: string, value: string): void {
    this.form.querySelector<HTMLInputElement>(`[name="${name}"][value="${value}"]`)!.checked = true;
  }
}
