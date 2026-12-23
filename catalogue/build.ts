/**
 * Turns the published star tables into the files the site and the contract use.
 *
 *   npm run catalogue
 *
 * web/public/sky/neighbours.json   stars a keepsake can use, with the Merkle root the contract stores
 * web/public/sky/background.bin    every other catalogued star, for drawing the sky
 * contract/testdata/catalogue.txt  a few proofs, so the Rust tests check against this file's hashing
 */
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { bytesToHex } from "@noble/hashes/utils.js";
import { MerkleTree } from "../web/src/lib/merkle.ts";
import { YEAR_DAYS } from "../web/src/lib/days.ts";
import { borders, constellation } from "./constellations.ts";
import { parseCsv, type Row } from "./csv.ts";

const here = (path: string) => new URL(path, import.meta.url);
const read = (path: string) => readFileSync(here(path), "utf8");

/** Positions and distances are moved to the start of this year with each star's own motion. */
const EPOCH = 2027;
const LY_PER_PARSEC = 3.261563777;
const KM_PER_S = 299_792.458;

/** A date is only worth stating if the distance is known this well. Bright stars get more room. */
const MAX_ERROR_DAYS = 60;
const MAX_ERROR_DAYS_BRIGHT = 400;
const NAKED_EYE = 6;

/**
 * GJ 10212 is known to 68 days. It came in when a faulty colour made it look bright, and it stays:
 * the contract on the ledger knows this list by its root and would refuse every star if one were missing.
 */
const STAYS = 397;

interface Neighbour {
  number: number;
  name: string;
  component: string;
  ra: number;
  dec: number;
  lightDays: number;
  errorDays: number;
  mag: number;
  kelvin: number;
  constellation: string;
  sunIn: string;
}

const inConstellation = borders(read("source/constellations_roman87.dat"));

function interpolate(table: [number, number][], x: number): number {
  const i = table.findIndex(([at]) => at >= x);
  if (i === -1) return table.at(-1)![1];
  if (i === 0) return table[0]![1];
  const [x0, y0] = table[i - 1]!;
  const [x1, y1] = table[i]!;
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

/** Surface temperature from the Gaia G - RP colour. Good to a few hundred kelvin, enough to tint a star. */
const kelvinFromGaia = (colour: number) =>
  interpolate([[-0.2, 14000], [0, 9700], [0.2, 7800], [0.38, 6500], [0.49, 5770], [0.6, 5050], [0.8, 4300], [1, 3700], [1.15, 3300], [1.4, 2950], [1.6, 2500]], colour);

/** The same from B - V, after Ballesteros (2012). */
const kelvinFromBV = (bv: number) => 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));

/** The usual G - RP colour of a red dwarf by its absolute magnitude: medians of the catalogue itself. */
const usualColour = (absolute: number) =>
  interpolate([[8, 0.95], [9, 1.07], [10, 1.15], [11, 1.21], [12, 1.27], [13, 1.35], [14, 1.43], [15, 1.52]], absolute);

/** Beside a close companion Gaia takes in the light of both, and the star comes out redder than any star is. */
const believable = (colour: number, absolute: number) =>
  absolute > 7.5 && colour > usualColour(absolute) + 0.25 ? usualColour(absolute) : colour;

/** What an eye sees (V) from what Gaia measures (G), after Riello et al. (2021), table C.2. */
function visualFromGaia(g: number, colour: number): number {
  const bpRp = 1.35 * colour + 0.55 * colour ** 2 + 0.32 * colour ** 3;
  return g + 0.02704 - 0.01424 * bpRp + 0.2156 * bpRp ** 2 - 0.01426 * bpRp ** 3;
}

const GREEK: Record<string, string> = {
  Alp: "Alpha", Bet: "Beta", Gam: "Gamma", Del: "Delta", Eps: "Epsilon", Zet: "Zeta", Eta: "Eta", The: "Theta",
  Iot: "Iota", Kap: "Kappa", Lam: "Lambda", Mu: "Mu", Nu: "Nu", Xi: "Xi", Omi: "Omicron", Pi: "Pi", Rho: "Rho",
  Sig: "Sigma", Tau: "Tau", Ups: "Upsilon", Phi: "Phi", Chi: "Chi", Psi: "Psi", Ome: "Omega",
};
const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** "Sirius", else "Zeta¹ Reticuli", else "61 Cygni". Null when the star only has catalogue numbers. */
function traditionalName(star: Row): string | null {
  if (star.proper) return star.proper;
  if (!star.con) return null;
  const { genitive } = constellation(star.con);
  const [letter = "", index] = (star.bayer ?? "").split("-");
  if (GREEK[letter]) return `${GREEK[letter]}${index ? SUPERSCRIPT[Number(index)] : ""} ${genitive}`;
  return star.flam ? `${star.flam} ${genitive}` : null;
}

const hyg = parseCsv(gunzipSync(readFileSync(here("source/hyg_v44.csv.gz"))).toString("utf8")).filter((s) => s.id !== "0");
const byHipparcos = new Map(hyg.filter((s) => s.hip).map((s) => [s.hip, s]));

function readNeighbour(row: Row): Neighbour | null {
  // Objects Gaia could not measure in visible light are nearly all brown dwarfs.
  if (!row.parallax || !row.g_mag_resulting || !row.g_rp_resulting) return null;
  const parallax = Number(row.parallax);
  const g = Number(row.g_mag_resulting);
  const absolute = g + 5 * Math.log10(parallax / 100);
  const colour = believable(Number(row.g_rp_resulting), absolute);
  const brownDwarf = absolute > 15.5 && colour > 1.3;
  const whiteDwarf = absolute > 10 && colour < 0.9;
  if (brownDwarf || whiteDwarf) return null;

  const years = EPOCH - Number(row.epoch);
  const lightYears = (1000 / parallax) * LY_PER_PARSEC;
  const drift = (Number(row.rv) / KM_PER_S) * years;
  const sigmaDays = lightYears * YEAR_DAYS * (Number(row.parallax_error) / parallax);
  const visual = visualFromGaia(g, colour);
  // Faint companions carry the Hipparcos number of the bright star beside them, but not its name or its light.
  const listed = byHipparcos.get(row.hip_id ?? "");
  const named = listed && Math.abs(Number(listed.mag) - visual) < 1 ? listed : undefined;
  const mag = named ? Number(named.mag) : visual;
  // One more day covers time zones and the motion of stars with no measured speed.
  const errorDays = Math.ceil(sigmaDays) + 1;
  const number = Number(row.cns5_id);
  if (errorDays > (mag < NAKED_EYE ? MAX_ERROR_DAYS_BRIGHT : MAX_ERROR_DAYS) && number !== STAYS) return null;

  const dec = Number(row.dec) + (Number(row.pmdec) * years) / 3.6e6;
  const ra = (Number(row.ra) + (Number(row.pmra) * years) / 3.6e6 / Math.cos((dec * Math.PI) / 180) + 360) % 360;
  return {
    number,
    name: (named && traditionalName(named)) || `GJ ${row.gj_id}`,
    component: row.component_id ?? "",
    ra,
    dec,
    lightDays: Math.round((lightYears + drift) * YEAR_DAYS),
    errorDays,
    mag,
    kelvin: Math.round(kelvinFromGaia(colour) / 50) * 50,
    constellation: constellation(inConstellation(ra, dec)).name,
    sunIn: constellation(inConstellation((ra + 180) % 360, -dec)).name,
  };
}

const neighbours = parseCsv(read("source/cns5.csv"))
  .map(readNeighbour)
  .filter((s) => s !== null)
  .sort((a, b) => a.lightDays - b.lightDays || a.number - b.number);

// "61 Cygni" is two stars: where a name is shared, each keeps its component letter.
const uses = new Map<string, number>();
for (const { name } of neighbours) uses.set(name, (uses.get(name) ?? 0) + 1);
for (const star of neighbours) {
  if (uses.get(star.name)! > 1 || star.name.startsWith("GJ ")) star.name = `${star.name} ${star.component}`.trim();
}
const names = new Set(neighbours.map((s) => s.name));
if (names.size !== neighbours.length) throw new Error("Two stars ended up with the same name");

const tree = new MerkleTree(neighbours);
const root = bytesToHex(tree.root);
const lines = neighbours.map((s) =>
  JSON.stringify([s.number, s.name, +s.ra.toFixed(5), +s.dec.toFixed(5), s.lightDays, s.errorDays, +s.mag.toFixed(2), s.kelvin, s.constellation, s.sunIn]),
);
writeFileSync(
  here("../web/public/sky/neighbours.json"),
  `{"root":"${root}",\n"fields":["number","name","ra","dec","lightDays","errorDays","mag","kelvin","constellation","sunIn"],\n"stars":[\n${lines.join(",\n")}\n]}\n`,
);

const samples = [0, 1, neighbours.length >> 1, neighbours.length - 1];
writeFileSync(
  here("../contract/testdata/catalogue.txt"),
  [
    "# Written by catalogue/build.ts. number light_days error_days proof...",
    `root ${root}`,
    ...samples.map((i) => {
      const { number, lightDays, errorDays } = neighbours[i]!;
      return ["star", number, lightDays, errorDays, ...tree.proof(i).map(bytesToHex)].join(" ");
    }),
    "",
  ].join("\n"),
);

/** Stars already in `neighbours` are left out, by position: 0.06 degrees covers 27 years of the fastest one. */
const isNeighbour = (() => {
  const cells = new Map<string, Neighbour[]>();
  const key = (ra: number, dec: number) => `${Math.floor(ra)},${Math.floor(dec)}`;
  for (const s of neighbours) cells.set(key(s.ra, s.dec), [...(cells.get(key(s.ra, s.dec)) ?? []), s]);
  return (ra: number, dec: number) => {
    const shrink = Math.cos((dec * Math.PI) / 180);
    for (const [dr, dd] of [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => [a, b] as const))) {
      for (const s of cells.get(key((ra + dr + 360) % 360, dec + dd)) ?? []) {
        if (Math.hypot((s.ra - ra) * shrink, s.dec - dec) < 0.06) return true;
      }
    }
    return false;
  };
})();

/** 100,000 parsecs is how HYG writes "distance unknown". */
const FARTHEST_LY = 100_000 * LY_PER_PARSEC;
const background = hyg
  .map((s) => ({ ra: Number(s.ra) * 15, dec: Number(s.dec), ly: Number(s.dist) * LY_PER_PARSEC, mag: Number(s.mag), bv: s.ci ? Number(s.ci) : 0.6 }))
  .filter((s) => !(s.ly < 110 && isNeighbour(s.ra, s.dec)))
  .sort((a, b) => a.mag - b.mag);

const RECORD = 8;
const packed = new DataView(new ArrayBuffer(background.length * RECORD));
background.forEach((s, i) => {
  const at = i * RECORD;
  packed.setUint16(at, Math.round((s.ra / 360) * 65535), true);
  packed.setUint16(at + 2, Math.round(((s.dec + 90) / 180) * 65535), true);
  packed.setUint16(at + 4, Math.round((Math.log(Math.max(s.ly, 1)) / Math.log(FARTHEST_LY)) * 65535), true);
  packed.setUint8(at + 6, Math.min(255, Math.max(0, Math.round((s.mag + 2) * 16))));
  packed.setUint8(at + 7, Math.min(255, Math.round(kelvinFromBV(s.bv) / 100)));
});
writeFileSync(here("../web/public/sky/background.bin"), new Uint8Array(packed.buffer));

console.log(`${neighbours.length} neighbours, ${neighbours.filter((s) => s.mag < NAKED_EYE).length} of them visible to the naked eye`);
console.log(`farthest: ${neighbours.at(-1)!.name}, ${(neighbours.at(-1)!.lightDays / YEAR_DAYS).toFixed(1)} light-years`);
console.log(`${background.length} background stars`);
console.log(`root ${root}`);
