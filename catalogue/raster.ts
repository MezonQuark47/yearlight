import { crc32, deflateSync } from "node:zlib";

/** Writes an 8-bit greyscale PNG. */
export function greyPng(pixels: Uint8Array, width: number, height: number): Buffer {
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    rows.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8);
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

type Ring = [number, number][];

/** Fills longitude/latitude rings on a plate carrée map. Holes work because crossings alternate. */
export function fillRings(rings: Ring[], width: number, height: number): Uint8Array {
  const pixels = new Uint8Array(width * height);
  const crossings: number[][] = Array.from({ length: height }, () => []);
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const [x0, y0] = toPixel(ring[i]!, width, height);
      const [x1, y1] = toPixel(ring[i + 1]!, width, height);
      const [top, bottom] = y0 < y1 ? [y0, y1] : [y1, y0];
      for (let y = Math.max(0, Math.ceil(top - 0.5)); y + 0.5 < bottom && y < height; y++) {
        crossings[y]!.push(x0 + ((y + 0.5 - y0) * (x1 - x0)) / (y1 - y0));
      }
    }
  }
  crossings.forEach((xs, y) => {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      pixels.fill(255, y * width + Math.round(xs[i]!), y * width + Math.round(xs[i + 1]!));
    }
  });
  return pixels;
}

const toPixel = ([lon, lat]: [number, number], width: number, height: number): [number, number] => [
  ((lon + 180) / 360) * width,
  ((90 - lat) / 180) * height,
];
