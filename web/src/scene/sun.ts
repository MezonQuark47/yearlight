import { AdditiveBlending, Group, IcosahedronGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector3, type Camera } from "three";
import { glow } from "./colour.ts";
import { noise } from "./noise.ts";

const surfaceVertex = /* glsl */ `
  varying vec3 local;
  varying vec3 facing;
  varying vec3 toEye;
  void main() {
    local = position;
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    facing = normalize(normalMatrix * position);
    toEye = normalize(-seen.xyz);
    gl_Position = projectionMatrix * seen;
  }
`;

const surfaceFragment = /* glsl */ `
  ${noise}
  uniform float time;
  uniform float power;
  uniform vec3 tint;
  uniform float spots;
  varying vec3 local;
  varying vec3 facing;
  varying vec3 toEye;

  void main() {
    float mu = clamp(dot(normalize(facing), normalize(toEye)), 0.0, 1.0);
    vec3 p = normalize(local);
    float slow = time * 0.035;
    float swirl = clouds(p * 2.6 + vec3(0.0, slow, 0.0));
    float cells = clouds(p * 26.0 + swirl * 5.0 + vec3(slow, 0.0, -slow));
    float fine = noise(p * 95.0 + swirl * 7.0 + vec3(0.0, 0.0, time * 0.3));
    float heat = 0.34 + 0.50 * smoothstep(0.24, 0.76, cells) + 0.16 * (fine - 0.5) + 0.42 * swirl;

    float dark = smoothstep(0.64, 0.74, clouds(p * 3.1 + 11.0)) * spots;
    heat *= 1.0 - 0.62 * dark;
    float bright = smoothstep(0.56, 0.82, clouds(p * 5.2 - slow * 2.0 + 3.0));
    heat += bright * 0.34;

    float limb = 0.26 + 0.74 * pow(mu, 0.6);
    float light = heat * limb * power;
    vec3 ember = tint * tint * tint * 0.30;
    vec3 flame = tint * tint;
    vec3 colour = mix(ember, flame, smoothstep(0.05, 0.50, light));
    colour = mix(colour, tint, smoothstep(0.40, 0.85, light));
    colour = mix(colour, mix(tint, vec3(1.0), 0.78), smoothstep(0.80, 1.35, light));
    // The rim melts into the corona.
    gl_FragColor = vec4(colour, smoothstep(0.0, 0.16, mu));
  }
`;

const glareVertex = /* glsl */ `
  varying vec2 at;
  void main() {
    at = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const glareFragment = /* glsl */ `
  ${noise}
  uniform float time;
  uniform float power;
  uniform vec3 tint;
  uniform float reach;
  varying vec2 at;

  void main() {
    float r = length(at) * reach;
    vec2 way = at / max(length(at), 0.0001);
    float rays = clouds(vec3(way * 2.6, time * 0.03)) * clouds(vec3(way * 9.0, r * 0.35 - time * 0.02));
    float past = max(r - 1.0, 0.0);
    float near = exp(-past * 6.5);
    float far = pow(1.0 / max(r, 1.0), 2.7);
    float loops = smoothstep(0.55, 0.75, clouds(vec3(way * 5.0, time * 0.05))) * exp(-past * 14.0);
    float fade = 1.0 - smoothstep(reach * 0.55, reach, r);
    float light = (near * 0.55 + far * (0.10 + 0.95 * rays) + loops * 0.35) * fade * power;
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    gl_FragColor = vec4(mix(tint * tint, tint, near) * light + grain / 160.0 * fade, 1.0);
  }
`;

const REACH = 7;

/** A star seen from close by: boiling surface, darker rim, corona. */
export class Sun extends Group {
  private readonly uniforms = {
    time: { value: 0 },
    power: { value: 1 },
    tint: { value: new Vector3(1, 0.8, 0.5) },
    spots: { value: 1 },
    reach: { value: REACH },
  };
  private readonly glare: Mesh;
  /** Radius in light-years. Vastly too large, or there would be nothing to see. */
  radius = 0.012;

  constructor() {
    super();
    const { uniforms } = this;
    const surface = new Mesh(new IcosahedronGeometry(1, 48), new ShaderMaterial({ vertexShader: surfaceVertex, fragmentShader: surfaceFragment, uniforms, transparent: true }));
    this.glare = new Mesh(
      new PlaneGeometry(2 * REACH, 2 * REACH),
      new ShaderMaterial({
        vertexShader: glareVertex, fragmentShader: glareFragment, uniforms,
        blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
      }),
    );
    this.glare.renderOrder = 1;
    surface.renderOrder = 2;
    this.add(this.glare, surface);
    this.visible = false;
  }

  become(kelvin: number, absoluteMagnitude: number): void {
    const [r, g, b] = glow(kelvin);
    // An eye this close would call every star white. A little more colour tells them apart.
    if (kelvin < 6600) this.uniforms.tint.value.set(r, g ** 1.25, b ** 1.5);
    else this.uniforms.tint.value.set(r * 0.94, g, b);
    this.uniforms.spots.value = kelvin < 5200 ? 1 : 0.35;
    const size = Math.min(1.35, Math.max(0.8, 1.32 - absoluteMagnitude * 0.034));
    this.radius = 0.012 * size;
    this.scale.setScalar(this.radius);
  }

  set power(amount: number) {
    this.uniforms.power.value = amount;
  }

  update(seconds: number, camera: Camera): void {
    this.uniforms.time.value = seconds;
    this.glare.quaternion.copy(camera.quaternion);
  }
}
