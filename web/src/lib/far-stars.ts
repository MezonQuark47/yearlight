/** A star too far away for a keepsake. It is there to be looked at. */
export interface FarStar {
  ra: number;
  dec: number;
  ly: number;
  mag: number;
  kelvin: number;
}

const RECORD = 8;
const FARTHEST_LY = 326156.3777;

/** Reads sky/background.bin as catalogue/build.ts wrote it, brightest first. */
export function readFarStars(view: DataView): FarStar[] {
  return Array.from({ length: view.byteLength / RECORD }, (_, i) => {
    const at = i * RECORD;
    return {
      ra: (view.getUint16(at, true) / 65535) * 360,
      dec: (view.getUint16(at + 2, true) / 65535) * 180 - 90,
      ly: FARTHEST_LY ** (view.getUint16(at + 4, true) / 65535),
      mag: view.getUint8(at + 6) / 16 - 2,
      kelvin: view.getUint8(at + 7) * 100,
    };
  });
}
