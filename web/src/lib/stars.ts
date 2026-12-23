import { type Day, YEAR_DAYS, nextAnniversary } from "./days.ts";
import { MerkleTree } from "./merkle.ts";

export interface Star {
  /** Number in the Fifth Catalogue of Nearby Stars, and the muxed id of the star's address. */
  number: number;
  name: string;
  /** Degrees. */
  ra: number;
  dec: number;
  lightDays: number;
  errorDays: number;
  /** Apparent brightness from Earth. The eye stops at about 6; larger is fainter. */
  mag: number;
  kelvin: number;
  constellation: string;
  /** The constellation our Sun would shine in for somebody living there. */
  sunIn: string;
}

export interface CatalogueFile {
  root: string;
  fields: string[];
  stars: unknown[][];
}

export const lightYears = (star: Star): number => star.lightDays / YEAR_DAYS;

/** The day the light of `day` gets to the star, give or take `errorDays`. */
export const arrival = (star: Star, day: Day): Day => day + star.lightDays;

/** The contract's rule: the light may already be there, given how well the distance is known. */
export const isReached = (star: Star, day: Day, tonight: Day): boolean => arrival(star, day) - star.errorDays <= tonight;

export const NAKED_EYE = 6;

/** Past the last star this many days are let go by, so that the edge is not a wall. */
const EDGE_DAYS = 200;

/** Why a day has no star: it is still to come, its light has met none yet, or it has passed them all. */
export type Gap = "future" | "early" | "late";

/** Half of the world cannot see the other half's stars. These bounds suit homes up to 50 degrees from the equator. */
export const seenFromNorth = (star: Star): boolean => star.dec > -30;
export const seenFromSouth = (star: Star): boolean => star.dec < 30;

export class Catalogue {
  readonly root: string;
  /** Nearest first. */
  readonly stars: readonly Star[];
  private readonly index: Map<number, number>;
  private tree?: MerkleTree;

  constructor(file: CatalogueFile) {
    this.root = file.root;
    this.stars = file.stars.map((row) => Object.fromEntries(file.fields.map((field, i) => [field, row[i]])) as unknown as Star);
    this.index = new Map(this.stars.map((star, i) => [star.number, i]));
  }

  get(number: number): Star | undefined {
    const i = this.index.get(number);
    return i === undefined ? undefined : this.stars[i];
  }

  proof(star: Star): Uint8Array[] {
    this.tree ??= new MerkleTree(this.stars);
    return this.tree.proof(this.index.get(star.number)!);
  }

  /** The star the light of `day` is passing on `tonight`, or the last one it passed. Null if it has reached none. */
  at(day: Day, tonight: Day, after = 0): Star | null {
    return best(
      this.stars.filter((s) => s.lightDays > after && isReached(s, day, tonight)),
      (s) => Math.abs(arrival(s, day) - tonight) + s.errorDays / 2,
    );
  }

  /** The most recent star on the way that needs no telescope. */
  lastVisible(day: Day, tonight: Day, canSee: (star: Star) => boolean): Star | null {
    return best(
      this.stars.filter((s) => s.mag < NAKED_EYE && canSee(s) && isReached(s, day, tonight)),
      (s) => Math.abs(arrival(s, day) - tonight) + s.errorDays,
    );
  }

  /** The last star the light has left behind, going by the best estimate alone. Null if none lies beyond `after`. */
  latest(day: Day, tonight: Day, after: number): Star | null {
    return this.stars.findLast((s) => s.lightDays > after && arrival(s, day) <= tonight) ?? null;
  }

  /** The first star still ahead of the light. Null beyond the edge of the catalogue. */
  next(day: Day, tonight: Day, after = 0): Star | null {
    return this.stars.find((s) => s.lightDays > after && !isReached(s, day, tonight)) ?? null;
  }

  /** Null for a day whose light is near a star. */
  gap(day: Day, tonight: Day): Gap | null {
    if (day > tonight) return "future";
    const reached = this.at(day, tonight);
    if (!reached) return "early";
    return !this.next(day, tonight) && tonight - arrival(reached, day) > EDGE_DAYS ? "late" : null;
  }

  /** The star to visit on each of the coming anniversaries. */
  comingYears(day: Day, tonight: Day, after: number, count: number): { on: Day; star: Star }[] {
    const visits: { on: Day; star: Star }[] = [];
    let from = tonight;
    for (let i = 0; i < count; i++) {
      from = nextAnniversary(day, from);
      const star = this.at(day, from, after);
      if (!star) break;
      visits.push({ on: from, star });
      after = star.lightDays;
    }
    return visits;
  }

  /** The stars people know by name that the light has passed, in order. */
  landmarks(day: Day, tonight: Day): Star[] {
    return this.stars.filter((s) => LANDMARKS.has(s.name) && isReached(s, day, tonight));
  }
}

const LANDMARKS = new Set([
  "Proxima Centauri", "Barnard's Star", "Sirius", "Procyon", "Altair", "Vega", "Fomalhaut", "Pollux",
  "Arcturus", "Capella", "Alderamin", "Caph", "Aldebaran", "Hamal", "Regulus", "Merak",
]);

function best(stars: Star[], score: (star: Star) => number): Star | null {
  let winner: Star | null = null;
  for (const star of stars) if (!winner || score(star) < score(winner)) winner = star;
  return winner;
}

/** Cartesian position in light-years, J2000 equatorial axes. */
export function position(star: Pick<Star, "ra" | "dec" | "lightDays">): [number, number, number] {
  const ra = (star.ra * Math.PI) / 180;
  const dec = (star.dec * Math.PI) / 180;
  const r = star.lightDays / YEAR_DAYS;
  return [r * Math.cos(dec) * Math.cos(ra), r * Math.cos(dec) * Math.sin(ra), r * Math.sin(dec)];
}

/** How bright the Sun looks from there. */
export const sunMagnitudeFrom = (star: Star): number => 4.83 + 5 * Math.log10(lightYears(star) / 32.61563777);
