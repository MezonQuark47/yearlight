/** Colour of a glowing body, 0 to 1, after Tanner Helland's fit to the black-body curve. */
export function glow(kelvin: number): [number, number, number] {
  const t = kelvin / 100;
  const red = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const green = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const blue = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  return [red, green, blue].map((c) => Math.min(1, Math.max(0, c / 255))) as [number, number, number];
}
