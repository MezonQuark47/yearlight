import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";
import { YEAR_DAYS } from "../lib/days.ts";
import type { FarStar } from "../lib/far-stars.ts";
import { lightYears, position, type Star } from "../lib/stars.ts";
import { glow } from "./colour.ts";

const PARSECS_10_IN_LY = 32.6156;

const vertexShader = /* glsl */ `
  attribute float absolute;
  attribute vec3 tint;
  attribute float neighbour;
  attribute float lit;
  uniform float pixels;
  uniform float limit;
  uniform float front;
  uniform float chart;
  varying vec3 colour;
  varying float strength;
  varying float radius;

  void main() {
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    float away = max(length(seen.xyz), 0.0005);
    float magnitude = absolute + 5.0 * log2(away / ${PARSECS_10_IN_LY}) / log2(10.0);
    float flux = pow(10.0, 0.4 * (limit - magnitude));

    // Years since the light of that day went by. A star flashes as it does, then keeps an ember.
    float since = front - length(position);
    float spark = neighbour * step(0.0, front) * (since < 0.0 ? exp(since * 4.0) : max(1.25 * exp(-since / 1.6), 0.30));
    float remembered = lit * 0.8;

    strength = min(1.0, 0.42 * pow(flux, 0.62)) * (1.0 - 0.55 * chart * (1.0 - neighbour));
    strength += neighbour * chart * 0.16 + spark + remembered;
    radius = 0.95 + pow(max(flux, 0.02), 0.25) + spark * 6.8 + remembered * 2.0;
    colour = mix(tint, vec3(1.0, 0.76, 0.44), clamp(spark * 1.4 + remembered, 0.0, 0.9));

    gl_Position = projectionMatrix * seen;
    // Real distances run from 4 to 300,000 light-years: depth is not worth keeping, only the sign is.
    gl_Position.z = gl_Position.w * 0.999;
    if (strength < 0.012) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    radius = min(radius, 26.0);
    gl_PointSize = radius * 2.0 * pixels;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 colour;
  varying float strength;
  varying float radius;

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    if (r > 1.0) discard;
    float core = r * radius / (0.75 + 0.16 * radius);
    core = exp(-core * core);
    float glare = pow(1.0 - r, 3.0) * 0.5 * smoothstep(2.2, 5.0, radius);
    gl_FragColor = vec4((mix(colour, vec3(1.0), 0.55) * core + colour * glare) * strength, 1.0);
  }
`;

interface Dot {
  at: [number, number, number];
  absolute: number;
  kelvin: number;
}

/** Every star as a point at its real place, as bright as it looks from wherever the camera is. */
export class StarField extends Points<BufferGeometry, ShaderMaterial> {
  private readonly rows = new Map<number, number>();

  constructor(neighbours: readonly Star[], background: readonly FarStar[]) {
    const dots: Dot[] = neighbours.map((star) => ({
      at: position(star),
      absolute: star.mag - 5 * Math.log10(lightYears(star) / PARSECS_10_IN_LY),
      kelvin: star.kelvin,
    }));
    dots.push({ at: [0, 0, 0], absolute: 4.83, kelvin: 5770 });
    for (const star of background) {
      dots.push({
        at: position({ ra: star.ra, dec: star.dec, lightDays: star.ly * YEAR_DAYS }),
        absolute: star.mag - 5 * Math.log10(star.ly / PARSECS_10_IN_LY),
        kelvin: star.kelvin,
      });
    }

    const geometry = new BufferGeometry();
    const float = (size: number) => new BufferAttribute(new Float32Array(dots.length * size), size);
    const attributes = { position: float(3), tint: float(3), absolute: float(1), neighbour: float(1), lit: float(1) };
    dots.forEach((dot, i) => {
      attributes.position.setXYZ(i, ...dot.at);
      attributes.tint.setXYZ(i, ...glow(dot.kelvin));
      attributes.absolute.setX(i, dot.absolute);
      attributes.neighbour.setX(i, i < neighbours.length ? 1 : 0);
    });
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);

    super(
      geometry,
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        uniforms: { pixels: { value: 1 }, limit: { value: 6.5 }, front: { value: -1 }, chart: { value: 0 } },
      }),
    );
    this.frustumCulled = false;
    neighbours.forEach((star, i) => this.rows.set(star.number, i));
  }

  /** How far the light has come, in light-years. Negative switches the flashes off. */
  set front(ly: number) {
    this.material.uniforms.front!.value = ly;
  }

  /** 1 shows every neighbour, also those far too faint to see. */
  set chart(amount: number) {
    this.material.uniforms.chart!.value = amount;
  }

  set pixels(ratio: number) {
    this.material.uniforms.pixels!.value = ratio;
  }

  /** Gives the stars somebody has already given to their own small light. */
  lightUp(numbers: readonly number[]): void {
    const lit = this.geometry.getAttribute("lit") as BufferAttribute;
    for (const number of numbers) {
      const row = this.rows.get(number);
      if (row !== undefined) lit.setX(row, 1);
    }
    lit.needsUpdate = true;
  }
}
