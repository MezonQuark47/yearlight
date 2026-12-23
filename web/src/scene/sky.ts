import { Matrix4, PerspectiveCamera, Quaternion, Scene, TextureLoader, Vector3, WebGLRenderer } from "three";
import type { FarStar } from "../lib/far-stars.ts";
import { lightYears, position, type Star } from "../lib/stars.ts";
import { Earth } from "./earth.ts";
import { LightFront } from "./light-front.ts";
import { MilkyWay } from "./milky-way.ts";
import { StarField } from "./star-field.ts";
import { Sun } from "./sun.ts";
import { clamp01, easeIn, linear, mix, smooth, Tweens } from "./tween.ts";

const FIELD_OF_VIEW = 42;
const DEGREES = Math.PI / 180;
/** In Earth radii. The Earth is not drawn from beyond this. */
const FAR_AWAY = 4000;

/** Unit vectors of the galaxy in J2000 equatorial axes. */
const GALACTIC_CENTRE = new Vector3(-0.0548755604, -0.8734370902, -0.4838350155);
const GALACTIC_EAST = new Vector3(0.4941094279, -0.44482963, 0.7469822445);
const GALACTIC_NORTH = new Vector3(-0.867666149, -0.1980763734, 0.4559837762);

/** The opening shot: over the night side, with the Milky Way standing on the horizon. */
const OPENING = { longitude: 349, latitude: 21, roll: -14, height: 1.3, pitch: 57 };

export interface Spot {
  x: number;
  y: number;
  visible: boolean;
}

/**
 * The 3D side of the site. Space is drawn in light-years with the Sun at the origin; the Earth is
 * a second scene in Earth radii, seen by a camera that turns together with the first.
 */
export class Sky {
  readonly tweens = new Tweens();
  /** Called after every frame, for whatever has to follow the picture. */
  onFrame: () => void = () => {};

  private readonly renderer: WebGLRenderer;
  private readonly space = new Scene();
  private readonly home = new Scene();
  private readonly lens = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.0002, 10);
  private readonly homeLens = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.01, 100);
  private readonly milkyWay: MilkyWay;
  private readonly field: StarField;
  private readonly earth: Earth;
  private readonly front = new LightFront();
  private readonly sun = new Sun();

  private readonly place = new Vector3();
  private readonly heading = new Quaternion();
  private height = OPENING.height;
  private shift = 0;
  private readonly pointer = { x: 0, y: 0, smoothX: 0, smoothY: 0 };
  private frame = 0;
  private last = 0;
  private seconds = 0;
  private sharpness = Math.min(devicePixelRatio, 1.75);
  private readonly pace = { frames: 0, seconds: 0 };

  private constructor(canvas: HTMLCanvasElement, milkyWay: MilkyWay, field: StarField, earth: Earth) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.autoClear = false;
    this.milkyWay = milkyWay;
    this.field = field;
    this.earth = earth;
    this.space.add(milkyWay, field, this.front, this.sun);
    this.home.add(earth);
    this.setOpening();
    this.resize();
    addEventListener("resize", () => this.resize());
    addEventListener("pointermove", (event) => {
      this.pointer.x = (event.clientX / innerWidth) * 2 - 1;
      this.pointer.y = (event.clientY / innerHeight) * 2 - 1;
    });
  }

  static async load(canvas: HTMLCanvasElement, neighbours: readonly Star[], background: readonly FarStar[]): Promise<Sky> {
    const textures = new TextureLoader();
    const [photo, land, towns] = await Promise.all([
      textures.loadAsync("sky/milkyway.jpg"),
      textures.loadAsync("earth/land.png"),
      fetch("earth/towns.bin").then((answer) => answer.arrayBuffer()),
    ]);
    return new Sky(canvas, new MilkyWay(photo), new StarField(neighbours, background), new Earth(land, new DataView(towns)));
  }

  start(): void {
    if (this.frame) return;
    this.last = performance.now();
    const loop = (now: number) => {
      this.frame = requestAnimationFrame(loop);
      const seconds = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.seconds += seconds;
      this.tweens.advance(seconds);
      this.draw(seconds);
      this.keepUp(seconds);
      this.onFrame();
    };
    this.frame = requestAnimationFrame(loop);
  }

  /** Stops drawing while something else covers the picture. */
  pause(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  lightUp(numbers: readonly number[]): void {
    this.field.lightUp(numbers);
  }

  set power(amount: number) {
    this.sun.power = amount;
  }

  /**
   * Leaves the Earth, follows the light outwards for `years` and ends in front of `star`.
   * `onLight` hears how many light-years the light has come.
   */
  async travel(star: Star, years: number, onLight: (ly: number) => void): Promise<void> {
    const { towardsEarth, up } = openingAxes();
    const away = new Vector3(...position(star)).normalize();
    const north = upright(away);
    const { aside, above } = square(away, north);

    await this.tweens.run(2.6, (t) => {
      this.height = OPENING.height * Math.exp(mix(0, 13, easeIn(t)));
      const pitch = OPENING.pitch * DEGREES * (1 - smooth(clamp01(t * 1.5)));
      this.look(tilt(towardsEarth, up, pitch), tilt(up, towardsEarth, -pitch));
      this.place.copy(towardsEarth).multiplyScalar(-4 * easeIn(t));
      this.field.chart = smooth(clamp01(t * 2 - 1));
      this.milkyWay.strength = mix(1, 0.55, t);
    }, linear);

    const from = facing(towardsEarth, up);
    const side = away.clone().multiplyScalar(0.47).addScaledVector(aside, 0.86).addScaledVector(above, 0.24).normalize();
    const to = facing(side.clone().negate(), north);
    await this.tweens.run(Math.min(8, 4 + years / 10), (t) => {
      const light = years * mix(t, smooth(t), 0.7);
      this.heading.slerpQuaternions(from, to, smooth(t));
      this.place.set(0, 0, 1).applyQuaternion(this.heading).multiplyScalar(4 + 2.75 * light);
      this.field.front = light;
      this.front.show(light, smooth(clamp01(t * 6)) * 0.9);
      this.shift = 0.1 * smooth(t);
      onLight(light);
    }, linear);

    await this.approach(star, 3.8);
  }

  /** Puts the camera in front of a star at once. */
  goTo(star: Star): void {
    this.height = FAR_AWAY;
    this.place.set(...position(star)).multiplyScalar(1.02);
    void this.approach(star, 0.01);
    this.tweens.advance(1);
  }

  /** Flies from wherever the camera is to another star. */
  visit(star: Star): Promise<void> {
    return this.approach(star, 3.4);
  }

  private async approach(star: Star, seconds: number): Promise<void> {
    const target = new Vector3(...position(star));
    const away = target.clone().normalize();
    const north = upright(away);
    const { aside, above } = square(away, north);
    // From behind the star, looking home: the Sun ends up as a small light to its left.
    const end = away.clone().multiplyScalar(0.94).addScaledVector(aside, 0.335).addScaledVector(above, 0.1).normalize();

    const begin = this.place.clone().sub(target);
    const distance = begin.length();
    begin.normalize();
    const turn = new Quaternion().setFromUnitVectors(begin, end);
    const still = new Quaternion();
    const before = this.heading.clone();
    const [shift, glow] = [this.shift, this.front.visible ? 0.9 : 0];
    const radius = this.front.scale.x;

    let arrived = false;
    const arrive = () => {
      if (arrived) return;
      arrived = true;
      this.sun.become(star.kelvin, star.mag - 5 * Math.log10(lightYears(star) / 32.6156));
      this.sun.position.copy(target);
      this.sun.visible = true;
    };
    const stop = 0.012 * 4.5;
    const swap = Math.min(4, distance / 2);

    await this.tweens.run(seconds, (t) => {
      const near = smooth(t);
      const out = Math.exp(mix(Math.log(distance), Math.log(stop), near));
      if (out < swap) arrive();
      const direction = begin.clone().applyQuaternion(still.clone().identity().slerp(turn, smooth(clamp01(t * 1.15))));
      this.place.copy(target).addScaledVector(direction, out);
      this.heading.slerpQuaternions(before, facing(direction.negate(), north), smooth(clamp01(t * 1.9)));
      this.shift = mix(shift, 0.2, near);
      this.front.show(radius, glow * (1 - smooth(clamp01(t * 1.7))));
      this.field.chart = 1 - near;
      this.milkyWay.strength = mix(0.55, 0.8, near);
    }, linear);
    this.field.front = -1;
  }

  /** The star brightens until the whole picture is light. */
  async flare(): Promise<void> {
    await this.tweens.run(0.9, (t) => (this.power = mix(1.5, 7, t)), easeIn);
  }

  /** Back above the Earth, as when the page was opened. */
  reset(): void {
    this.sun.visible = false;
    this.power = 1;
    this.front.show(0, 0);
    this.field.front = -1;
    this.field.chart = 0;
    this.milkyWay.strength = 1;
    this.shift = 0;
    this.setOpening();
  }

  /** Where a point in light-years is on the page, in CSS pixels. */
  project(point: readonly [number, number, number]): Spot {
    const at = new Vector3(...point).applyMatrix4(this.lens.matrixWorldInverse);
    const visible = at.z < 0;
    at.applyMatrix4(this.lens.projectionMatrix);
    return { x: ((at.x + 1) / 2) * innerWidth, y: ((1 - at.y) / 2) * innerHeight, visible };
  }

  /** The disc of the star in front of the camera, in CSS pixels. */
  starDisc(): { x: number; y: number; radius: number } {
    const { x, y } = this.project(this.sun.position.toArray());
    const angle = Math.asin(Math.min(1, this.sun.radius / this.lens.position.distanceTo(this.sun.position)));
    return { x, y, radius: (Math.tan(angle) / Math.tan((FIELD_OF_VIEW / 2) * DEGREES)) * (innerHeight / 2) };
  }

  private setOpening(): void {
    const { towardsEarth, up, right } = openingAxes();
    const pitch = OPENING.pitch * DEGREES;
    const ahead = tilt(towardsEarth, up, pitch);
    this.height = OPENING.height;
    this.place.set(0, 0, 0);
    this.look(ahead, tilt(up, towardsEarth, -pitch));
    // The part of the world the visitor is probably in, going by the clock.
    const longitude = -new Date().getTimezoneOffset() / 4;
    this.earth.turnTo(17, longitude - 4, towardsEarth.clone().negate(), ahead);
    this.earth.lightFrom(ahead.clone().multiplyScalar(0.62).addScaledVector(right, 0.72).addScaledVector(towardsEarth, 0.34));
  }

  private look(ahead: Vector3, up: Vector3): void {
    this.heading.copy(facing(ahead, up));
  }

  private draw(seconds: number): void {
    const { lens, homeLens, pointer } = this;
    const follow = 1 - Math.exp(-seconds * 2.5);
    pointer.smoothX += (pointer.x - pointer.smoothX) * follow;
    pointer.smoothY += (pointer.y - pointer.smoothY) * follow;
    const drift = Math.sin(this.seconds * 0.11) * 0.006;
    const sway = new Quaternion().setFromAxisAngle(UP, -pointer.smoothX * 0.022 + drift);
    sway.multiply(new Quaternion().setFromAxisAngle(RIGHT, -pointer.smoothY * 0.014));

    lens.quaternion.copy(this.heading).multiply(sway);
    lens.position.copy(this.place);
    homeLens.quaternion.copy(lens.quaternion);
    homeLens.position.copy(openingAxes().towardsEarth).multiplyScalar(-this.height);
    homeLens.far = this.height + 10;
    homeLens.near = Math.max(0.01, this.height - 3);
    for (const camera of [lens, homeLens]) {
      camera.setViewOffset(innerWidth, innerHeight, -this.shift * innerWidth, 0, innerWidth, innerHeight);
      camera.updateMatrixWorld();
    }
    this.sun.update(this.seconds, lens);

    this.renderer.clear();
    this.renderer.render(this.space, lens);
    if (this.height < FAR_AWAY) {
      this.renderer.clearDepth();
      this.renderer.render(this.home, homeLens);
    }
  }

  /** On a slow machine a softer picture is better than a stuttering one. */
  private keepUp(seconds: number): void {
    this.pace.frames++;
    this.pace.seconds += seconds;
    if (this.pace.frames < 45) return;
    const average = this.pace.seconds / this.pace.frames;
    this.pace.frames = this.pace.seconds = 0;
    if (average > 1 / 34 && this.sharpness > 0.7) {
      this.sharpness *= 0.8;
      this.resize();
    }
  }

  private resize(): void {
    const ratio = this.sharpness;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.field.pixels = ratio;
    this.earth.pixels = ratio;
    for (const camera of [this.lens, this.homeLens]) camera.aspect = innerWidth / innerHeight;
  }
}

const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);

/** Turns `from` towards `to` by an angle. The two have to be perpendicular. */
const tilt = (from: Vector3, to: Vector3, angle: number): Vector3 =>
  from.clone().multiplyScalar(Math.cos(angle)).addScaledVector(to, Math.sin(angle));

/** The orientation of a camera that looks along `ahead`. */
function facing(ahead: Vector3, up: Vector3): Quaternion {
  return new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), ahead, up));
}

/** An "up" that keeps the Milky Way level, unless the view is straight along it. */
const upright = (ahead: Vector3): Vector3 => (Math.abs(ahead.dot(GALACTIC_NORTH)) > 0.93 ? GALACTIC_EAST : GALACTIC_NORTH);

/** The two directions at right angles to `away`: level, and as near to `up` as it gets. */
function square(away: Vector3, up: Vector3): { aside: Vector3; above: Vector3 } {
  const aside = new Vector3().crossVectors(away, up).normalize();
  return { aside, above: new Vector3().crossVectors(aside, away) };
}

function openingAxes(): { towardsEarth: Vector3; up: Vector3; right: Vector3 } {
  const l = OPENING.longitude * DEGREES;
  const b = OPENING.latitude * DEGREES;
  const flat = GALACTIC_CENTRE.clone().multiplyScalar(Math.cos(l)).addScaledVector(GALACTIC_EAST, Math.sin(l));
  const ahead = tilt(flat, GALACTIC_NORTH, b);
  const down = tilt(GALACTIC_NORTH, flat, -b).negate();
  const across = new Vector3().crossVectors(down, ahead);
  const right = tilt(down, across, OPENING.roll * DEGREES);
  const up = new Vector3().crossVectors(right, ahead);
  const pitch = OPENING.pitch * DEGREES;
  return { towardsEarth: tilt(ahead, up, -pitch), up: tilt(up, ahead, pitch), right };
}

