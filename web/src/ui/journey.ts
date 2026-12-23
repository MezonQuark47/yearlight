import { type Day, monthAndYear, YEAR_DAYS } from "../lib/days.ts";
import { arrival, lightYears, position, type Star } from "../lib/stars.ts";
import type { Sky } from "../scene/sky.ts";
import { byId } from "./dom.ts";

interface Tag {
  star: Star;
  at: [number, number, number];
  element: HTMLElement;
  width: number;
  /** It has made room for a newer name. */
  gone: boolean;
}

/** A name stays while the light travels this many light-years more. */
const STAY_LY = 5;

/** Two names closer than this, one above the other, cannot both be read. */
const LINE_PX = 50;

/** The counter and the names that light up while the light travels. */
export class Journey {
  private readonly when = byId("when");
  private readonly far = byId("far");
  private readonly tags = byId("tags");
  private readonly sky: Sky;
  private day: Day = 0;
  private ly = 0;
  /** Nearest star first. */
  private shown: Tag[] = [];

  constructor(sky: Sky) {
    this.sky = sky;
  }

  start(day: Day, landmarks: readonly Star[]): void {
    this.day = day;
    this.shown = landmarks.map((star) => {
      const element = document.createElement("li");
      element.append(star.name, " ");
      element.append(Object.assign(document.createElement("span"), { textContent: monthAndYear(arrival(star, day)) }));
      return { star, at: position(star), element, width: 0, gone: false };
    });
    this.tags.replaceChildren(...this.shown.map((tag) => tag.element));
    for (const tag of this.shown) tag.width = tag.element.offsetWidth;
    this.reach(0);
  }

  /** The light has come this many light-years. */
  reach(ly: number): void {
    this.ly = ly;
    this.when.textContent = monthAndYear(this.day + Math.round(ly * YEAR_DAYS));
    this.far.textContent = `${ly.toFixed(1)} light-years from home`;
  }

  /** Keeps every name next to its star. Where two would overlap, the older one gives way. */
  follow(): void {
    const newer: { x: number; y: number; width: number }[] = [];
    for (const tag of this.shown.toReversed()) {
      const { x, y, visible } = this.sky.project(tag.at);
      const since = this.ly - lightYears(tag.star);
      if (since >= 0 && since < STAY_LY && visible) {
        tag.gone ||= newer.some((other) => Math.abs(other.y - y) < LINE_PX && x < other.x + other.width && other.x < x + tag.width);
        if (!tag.gone) newer.push({ x, y, width: tag.width + 14 });
      }
      tag.element.classList.toggle("lit", since >= 0 && since < STAY_LY && !tag.gone);
      tag.element.classList.toggle("gone", tag.gone);
      tag.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      tag.element.hidden = !visible;
    }
  }

  end(): void {
    this.shown = [];
    this.tags.replaceChildren();
  }
}
