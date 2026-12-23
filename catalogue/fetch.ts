/**
 * Downloads the sources that are too large to keep in the repository into catalogue/source, about
 * 65 MB. Files that are already there are left alone. Licences are listed in CREDITS.md.
 */
import { existsSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

const SOURCES = [
  { file: "hyg_v44.csv.gz", url: "https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz" },
  { file: "eso0932a.jpg", url: "https://cdn.eso.org/images/large/eso0932a.jpg" },
  { file: "ne_50m_land.geojson", url: "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson" },
  { file: "cities500.txt", url: "https://download.geonames.org/export/dump/cities500.zip", unpack: onlyFileInZip },
];

/** Reads the one file of a simple archive by way of the directory at its end. */
function onlyFileInZip(zip: Buffer): Buffer {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  const entry = zip.readUInt32LE(end + 16);
  const packed = zip.readUInt32LE(entry + 20);
  const local = zip.readUInt32LE(entry + 42);
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  return inflateRawSync(zip.subarray(start, start + packed));
}

await Promise.all(
  SOURCES.map(async ({ file, url, unpack }) => {
    const target = new URL(`source/${file}`, import.meta.url);
    if (existsSync(target)) return;
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
    const body = Buffer.from(await answer.arrayBuffer());
    writeFileSync(target, unpack ? unpack(body) : body);
    console.log(`${file}, ${(body.length / 1e6).toFixed(1)} MB`);
  }),
);
