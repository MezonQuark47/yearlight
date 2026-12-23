import { encode } from "uqr";
import { type Day, longDate } from "../lib/days.ts";
import type { FarStar } from "../lib/far-stars.ts";
import type { Words } from "../lib/keepsake.ts";
import { arrival, lightYears, type Star } from "../lib/stars.ts";
import { clamp01, mix, smooth } from "../scene/tween.ts";

/** Eight by ten inches, the size observatories used, at 200 dots an inch. */
const WIDTH = 2000;
const HEIGHT = 1600;
/** How much sky fits across, in degrees. */
const FIELD = 17;
const TARGET = { x: 700, y: 560 };

const GLASS = "#d5dbd6";
const EMULSION = "#14171a";
const INK = "#1b2a4a";
const HAND = "Licorice";
const PRINT = "Noto Serif Display";

/** On the paper label. */
const HEADING = `600 40px "${PRINT}"`;
const FACTS = `500 31px "${PRINT}"`;

export interface Picture {
  star: Star;
  day: Day;
  words: Words;
  /** 1 for the first plate of a keepsake. */
  number: number;
  cause: string;
  lumens: number;
  /** The private link, for the printed code. */
  url: string;
}

interface Dot {
  x: number;
  y: number;
  radius: number;
  /** Under the writing, where a full stop too many would change what it says. */
  faded?: boolean;
}

interface Stroke {
  text: string;
  size: number;
  x: number;
  y: number;
  width: number;
}

/**
 * A photographic plate: a negative on glass, so stars are black and the sky is clear. The dots are
 * the real stars around the target; the writing is done on the glass in ink, as observers did.
 */
export class Plate {
  readonly canvas: HTMLCanvasElement;
  private readonly sky: readonly FarStar[];
  private readonly neighbours: readonly Star[];
  private readonly paint: CanvasRenderingContext2D;
  private readonly sprite = dotSprite();
  /** Which way round the pane lies. One pane, turned four ways, does for all plates. */
  private side: [number, number] = [1, 1];
  private label?: HTMLCanvasElement;
  private dots: Dot[] = [];
  private lines: Stroke[] = [];
  private loop: [number, number][] = [];
  private lumens = 0;

  constructor(canvas: HTMLCanvasElement, sky: readonly FarStar[], neighbours: readonly Star[]) {
    this.canvas = canvas;
    this.sky = sky;
    this.neighbours = neighbours;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.paint = canvas.getContext("2d")!;
  }

  /** Fonts have to be there before anything is written with them. */
  static async loadFonts(): Promise<void> {
    const faces = [`100px "${HAND}"`, `100px "${PRINT}"`, HEADING, FACTS];
    await Promise.all(faces.map((face) => document.fonts.load(face, "aığ")));
  }

  prepare(picture: Picture): void {
    const random = seeded(picture.star.number * 131 + picture.number);
    this.lumens = picture.lumens;
    this.side = [random() < 0.5 ? 1 : -1, random() < 0.5 ? 1 : -1];
    this.label = paperLabel(picture);
    this.lines = this.layOut(picture);
    this.dots = this.starsAround(picture.star).map((dot) => ({ ...dot, faded: this.lines.some((line) => covers(line, dot)) }));
    this.loop = handDrawnLoop(random);
  }

  /** The middle and size of the target's dot, as fractions of the plate. */
  get target(): { x: number; y: number; radius: number } {
    return { x: TARGET.x / WIDTH, y: TARGET.y / HEIGHT, radius: burn(this.lumens) / WIDTH };
  }

  /** `developed` brings out the stars, brightest first; `written` runs the pen. Both go from 0 to 1. */
  draw(developed = 1, written = 1, lumens = this.lumens): void {
    const { paint } = this;
    this.lumens = lumens;
    paint.globalCompositeOperation = "source-over";
    paint.globalAlpha = 1;
    paint.save();
    paint.translate(WIDTH / 2, HEIGHT / 2);
    paint.scale(...this.side);
    paint.drawImage(glassPane(), -WIDTH / 2, -HEIGHT / 2);
    paint.restore();

    paint.globalCompositeOperation = "multiply";
    this.dots.forEach((dot, rank) => {
      const alpha = clamp01((developed * 1.35 - rank / this.dots.length) / 0.35);
      if (alpha > 0) this.burnIn(dot, alpha * (dot.faded ? 0.2 : 0.94));
    });
    this.burnIn({ ...TARGET, radius: burn(lumens) }, 1);
    this.halation(burn(lumens));

    this.write(written);
    paint.globalCompositeOperation = "source-over";
    paint.globalAlpha = smooth(clamp01(written * 5));
    paint.drawImage(this.label!, 0, 0);
    paint.globalAlpha = 1;
  }

  toPng(): Promise<Blob> {
    return new Promise((done, fail) => this.canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("The browser could not save the picture"))), "image/png"));
  }

  private starsAround(target: Star): Dot[] {
    const scale = WIDTH / (2 * Math.tan((FIELD * Math.PI) / 360));
    const nearby = this.neighbours.filter((star) => star.number !== target.number);
    return [...this.sky, ...nearby]
      .flatMap(({ ra, dec, mag }) => {
        const at = gnomonic(ra, dec, target);
        if (!at) return [];
        const [x, y] = [TARGET.x + at[0] * scale, TARGET.y + at[1] * scale];
        const inside = x > -40 && x < WIDTH + 40 && y > -40 && y < HEIGHT + 40;
        return inside ? [{ x, y, radius: Math.min(36, Math.max(1.5, 1.7 * 1.38 ** (9.2 - mag))) }] : [];
      })
      .sort((a, b) => b.radius - a.radius);
  }

  private burnIn({ x, y, radius }: Dot, alpha: number): void {
    const size = radius * 1.35;
    this.paint.globalAlpha = alpha;
    this.paint.drawImage(this.sprite, x - size, y - size, size * 2, size * 2);
  }

  /** Strong light goes through the emulsion and comes back from the far side of the glass as a ring. */
  private halation(radius: number): void {
    const { paint } = this;
    const reach = radius * 3.1;
    const ring = paint.createRadialGradient(TARGET.x, TARGET.y, radius * 0.8, TARGET.x, TARGET.y, reach);
    ring.addColorStop(0, "rgb(20 23 26 / 0.38)");
    ring.addColorStop(0.3, "rgb(20 23 26 / 0.12)");
    ring.addColorStop(0.62, "rgb(20 23 26 / 0.07)");
    ring.addColorStop(0.75, "rgb(20 23 26 / 0.15)");
    ring.addColorStop(1, "rgb(20 23 26 / 0)");
    paint.globalAlpha = 1;
    paint.fillStyle = ring;
    paint.beginPath();
    paint.arc(TARGET.x, TARGET.y, reach, 0, Math.PI * 2);
    paint.fill();
  }

  private write(progress: number): void {
    const { paint } = this;
    paint.save();
    paint.globalAlpha = 0.92;
    paint.strokeStyle = paint.fillStyle = INK;
    paint.lineCap = paint.lineJoin = "round";

    const drawn = Math.floor(this.loop.length * clamp01(progress / 0.22));
    for (let i = 1; i < drawn; i++) {
      paint.lineWidth = 4.2 + 2.2 * Math.sin(i * 0.045);
      paint.beginPath();
      paint.moveTo(...this.loop[i - 1]!);
      paint.lineTo(...this.loop[i]!);
      paint.stroke();
    }

    const total = this.lines.reduce((sum, line) => sum + line.width, 0);
    let before = 0;
    for (const line of this.lines) {
      const share = clamp01(((progress - 0.24) / 0.76) * (total / line.width) - before / line.width);
      before += line.width;
      if (share <= 0) break;
      paint.save();
      paint.translate(line.x, line.y);
      paint.rotate(-0.022);
      paint.beginPath();
      paint.rect(-60, -line.size * 1.2, mix(0, line.width + 120, share), line.size * 2.2);
      paint.clip();
      paint.font = `${line.size}px "${HAND}", "${PRINT}"`;
      paint.fillText(line.text, 0, 0);
      paint.restore();
    }
    paint.restore();
  }

  /** The name large beside the star, the words under it. Long texts get smaller letters. */
  private layOut({ words, day }: Picture): Stroke[] {
    const { paint } = this;
    const lines: Stroke[] = [];
    const left = TARGET.x + 250;
    const room = WIDTH - left - 110;
    const add = (text: string, size: number, x: number, y: number) => {
      paint.font = `${size}px "${HAND}", "${PRINT}"`;
      lines.push({ text, size, x, y, width: paint.measureText(text).width });
    };
    const name = words.name.trim() || longDate(day);
    paint.font = `230px "${HAND}", "${PRINT}"`;
    const nameSize = Math.min(230, (230 * room) / paint.measureText(name).width);
    let y = TARGET.y + 60;
    add(name, nameSize, left, y);

    const size = words.message.length > 90 ? 100 : 122;
    paint.font = `${size}px "${HAND}", "${PRINT}"`;
    for (const text of wrap(words.message, (line) => paint.measureText(line).width <= room - 40)) {
      y += size * (lines.length === 1 ? 1.25 : 0.98);
      add(text, size, left + 34 + lines.length * 5, y);
    }
    return lines;
  }
}

const covers = (line: Stroke, { x, y }: Dot): boolean =>
  x > line.x - 20 && x < line.x + line.width + 20 && y > line.y - line.size * 0.75 && y < line.y + line.size * 0.3;

/** Radius of a lit star on a full-sized plate. It grows with the gift, but a small gift is easily seen too. */
export const burn = (lumens: number): number => 15 + 13 * Math.log10(1 + lumens);

/** Tangent-plane projection with north up and east to the left, as one sees the sky. */
function gnomonic(ra: number, dec: number, centre: Star): [number, number] | null {
  const [a, d, a0, d0] = [ra, dec, centre.ra, centre.dec].map((degrees) => (degrees * Math.PI) / 180) as [number, number, number, number];
  const depth = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(a - a0);
  if (depth < 0.9) return null;
  const east = (Math.cos(d) * Math.sin(a - a0)) / depth;
  const north = (Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(a - a0)) / depth;
  return [-east, -north];
}

function wrap(text: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const longer = line ? `${line} ${word}` : word;
      if (line && !fits(longer)) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** One turn and a bit round the star, then a flick towards the writing. */
function handDrawnLoop(random: () => number): [number, number][] {
  const start = -0.35 + random() * 0.3;
  const wobble = [random() * 6, random() * 6];
  const points: [number, number][] = [];
  for (let i = 0; i <= 260; i++) {
    const angle = start + (i / 260) * Math.PI * 2.14;
    const radius = 112 + 7 * Math.sin(angle * 2 + wobble[0]!) + 4 * Math.sin(angle * 3 + wobble[1]!) + i * 0.045;
    points.push([TARGET.x + Math.cos(angle) * radius * 1.06, TARGET.y + Math.sin(angle) * radius * 0.97]);
  }
  return points;
}

function dotSprite(): HTMLCanvasElement {
  const [canvas, paint] = blank(256, 256);
  const fade = paint.createRadialGradient(128, 128, 0, 128, 128, 128);
  fade.addColorStop(0, EMULSION);
  fade.addColorStop(0.6, EMULSION);
  fade.addColorStop(0.8, "rgb(20 23 26 / 0.5)");
  fade.addColorStop(1, "rgb(20 23 26 / 0)");
  paint.fillStyle = fade;
  paint.fillRect(0, 0, 256, 256);
  return canvas;
}

let pane: HTMLCanvasElement | undefined;

/** Clear glass with a fogged rim, silver grain, dust and the scratches of a long life in a drawer. */
function glassPane(): HTMLCanvasElement {
  if (pane) return pane;
  const [canvas, paint] = blank(WIDTH, HEIGHT);
  const random = seeded(1885);
  pane = canvas;
  paint.fillStyle = GLASS;
  paint.fillRect(0, 0, WIDTH, HEIGHT);

  const lamp = paint.createRadialGradient(WIDTH * 0.46, HEIGHT * 0.42, 200, WIDTH / 2, HEIGHT / 2, WIDTH * 0.72);
  lamp.addColorStop(0, "rgb(238 241 236 / 0.75)");
  lamp.addColorStop(0.55, "rgb(213 219 214 / 0)");
  lamp.addColorStop(1, "rgb(120 134 132 / 0.55)");
  paint.fillStyle = lamp;
  paint.fillRect(0, 0, WIDTH, HEIGHT);

  for (let i = 0; i < 26; i++) {
    const [x, y, size] = [random() * WIDTH, random() * HEIGHT, 90 + random() * 320];
    const fog = paint.createRadialGradient(x, y, 0, x, y, size);
    fog.addColorStop(0, `rgb(96 112 112 / ${0.03 + random() * 0.05})`);
    fog.addColorStop(1, "rgb(96 112 112 / 0)");
    paint.fillStyle = fog;
    paint.fillRect(x - size, y - size, size * 2, size * 2);
  }

  // The crosses observatories printed on the plate to measure how the emulsion had shrunk.
  paint.strokeStyle = "rgb(20 23 26 / 0.28)";
  paint.lineWidth = 1.4;
  for (let x = 200; x < WIDTH; x += 200) {
    for (let y = 160; y < HEIGHT; y += 160) {
      paint.beginPath();
      paint.moveTo(x - 9, y);
      paint.lineTo(x + 9, y);
      paint.moveTo(x, y - 9);
      paint.lineTo(x, y + 9);
      paint.stroke();
    }
  }

  for (let i = 0; i < 16; i++) {
    const [x, y, angle, length] = [random() * WIDTH, random() * HEIGHT, random() * Math.PI, 40 + random() * 340];
    paint.strokeStyle = random() < 0.6 ? "rgb(248 250 246 / 0.5)" : "rgb(20 23 26 / 0.16)";
    paint.lineWidth = 0.6 + random() * 1.1;
    paint.beginPath();
    paint.moveTo(x, y);
    paint.quadraticCurveTo(x + Math.cos(angle) * length * 0.5 + 12, y + Math.sin(angle) * length * 0.5, x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    paint.stroke();
  }
  for (let i = 0; i < 90; i++) {
    paint.fillStyle = `rgb(20 23 26 / ${0.1 + random() * 0.25})`;
    paint.fillRect(random() * WIDTH, random() * HEIGHT, 1 + random() * 2, 1 + random() * 2);
  }

  const pixels = paint.getImageData(0, 0, WIDTH, HEIGHT);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (random() + random() - 1) * 17;
    for (let c = 0; c < 3; c++) pixels.data[i + c]! += grain;
  }
  paint.putImageData(pixels, 0, 0);

  // Where the emulsion stops short of the edge, only green bottle glass is left.
  paint.strokeStyle = "rgb(116 140 134 / 0.75)";
  paint.lineWidth = 26;
  paint.strokeRect(0, 0, WIDTH, HEIGHT);
  paint.strokeStyle = "rgb(20 23 26 / 0.3)";
  paint.lineWidth = 2;
  paint.strokeRect(15, 15, WIDTH - 30, HEIGHT - 30);
  return canvas;
}

/** The slip of paper glued to the lower corner: what, when, and the code that opens the link. */
function paperLabel({ star, day, number, cause, url }: Picture): HTMLCanvasElement {
  const [canvas, paint] = blank(WIDTH, HEIGHT);
  paint.translate(74, 1262);
  paint.rotate(-0.006);
  paint.fillStyle = "#e9e9e0";
  paint.shadowColor = "rgb(20 23 26 / 0.35)";
  paint.shadowBlur = 10;
  paint.shadowOffsetY = 3;
  paint.fillRect(0, 0, 1130, 268);
  paint.shadowColor = "transparent";

  const code = encode(url, { ecc: "L", border: 0 });
  const module = Math.floor(236 / code.size);
  const inset = (268 - module * code.size) / 2;
  paint.fillStyle = EMULSION;
  code.data.forEach((row, y) => row.forEach((dark, x) => dark && paint.fillRect(inset + x * module, inset + y * module, module, module)));

  const left = inset * 2 + module * code.size + 14;
  paint.fillStyle = INK;
  paint.font = HEADING;
  paint.fillText(`${star.name}, ${star.constellation}`, left, 66);
  paint.font = FACTS;
  const facts = [
    `${lightYears(star).toFixed(1)} light-years. Yearlight plate ${number}.`,
    `Light of ${longDate(day)}, here on ${longDate(arrival(star, day))}`,
    `give or take ${star.errorDays} ${star.errorDays === 1 ? "day" : "days"}. Lit for ${cause}.`,
  ];
  facts.forEach((line, i) => paint.fillText(line, left, 122 + i * 46, 1130 - left - 24));
  return canvas;
}

function blank(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext("2d")!];
}

/** The same plate has to look the same every time it is opened. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
