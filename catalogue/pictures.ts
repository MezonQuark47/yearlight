/**
 * Makes the pictures of the sky and the Earth. Only needed when they should look different:
 * the results are in the repository.
 *
 *   node catalogue/fetch.ts && node catalogue/pictures.ts      (needs ffmpeg)
 *
 * web/public/sky/milkyway.jpg   the ESO panorama without its stars, which the site draws itself
 * web/public/earth/land.png     land and water
 * web/public/earth/towns.bin    every town on Earth, for the lights of the night side
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fillRings, greyPng } from "./raster.ts";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

function milkyWay(): void {
  const width = 6000;
  const height = 3000;
  const photo = path("source/eso0932a.jpg");
  const raw = (filter: string) =>
    execFileSync("ffmpeg", ["-v", "error", "-i", photo, "-vf", filter, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], {
      maxBuffer: width * height * 3 + 1,
    });
  // Anything much brighter than its surroundings is a star and is cut down to them. The wide
  // median is for the brightest stars, whose glare is larger than the small patch.
  const original = raw("null");
  const near = raw("median=radius=8");
  const wide = raw(`scale=${width / 6}:${height / 6}:flags=area,median=radius=8,scale=${width}:${height}:flags=bicubic`);
  const out = Buffer.alloc(original.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(original[i]!, near[i]! * 1.25 + 4, wide[i]! * 2 + 16);
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${width}x${height}`, "-i", "-",
    "-vf", "gblur=sigma=0.7", "-q:v", "5", path("../web/public/sky/milkyway.jpg"),
  ], { input: out, maxBuffer: 1 << 20 });
}

function land(): void {
  const { features } = JSON.parse(readFileSync(path("source/ne_50m_land.geojson"), "utf8"));
  const rings = features.flatMap(({ geometry }: { geometry: { type: string; coordinates: never } }) =>
    geometry.type === "Polygon" ? geometry.coordinates : (geometry.coordinates as unknown[][]).flat(),
  );
  writeFileSync(path("../web/public/earth/land.png"), greyPng(fillRings(rings, 2048, 1024), 2048, 1024));
}

/** Six bytes a town: longitude, latitude, and the logarithm of how many people live there. */
function towns(): void {
  const rows = readFileSync(path("source/cities500.txt"), "utf8").trim().split("\n").map((line) => line.split("\t"));
  const places = rows
    .map((row) => ({ lat: Number(row[4]), lon: Number(row[5]), people: Number(row[14]) }))
    .filter((town) => town.people >= 1000)
    .sort((a, b) => b.people - a.people);
  const packed = new DataView(new ArrayBuffer(places.length * 6));
  places.forEach(({ lat, lon, people }, i) => {
    packed.setUint16(i * 6, Math.round(((lon + 180) / 360) * 65535), true);
    packed.setUint16(i * 6 + 2, Math.round(((lat + 90) / 180) * 65535), true);
    packed.setUint16(i * 6 + 4, Math.round((Math.log10(people) / 8) * 65535), true);
  });
  writeFileSync(path("../web/public/earth/towns.bin"), new Uint8Array(packed.buffer));
  console.log(`${places.length} towns`);
}

milkyWay();
land();
towns();
