import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Group, LinearFilter, Mesh, Points, Quaternion,
  ShaderMaterial, SphereGeometry, type Texture, Vector3,
} from "three";
import { noise } from "./noise.ts";

const groundVertex = /* glsl */ `
  varying vec3 local;
  varying vec3 normalOut;
  varying vec3 place;
  void main() {
    local = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    place = world.xyz;
    normalOut = normalize(world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const groundFragment = /* glsl */ `
  ${noise}
  uniform sampler2D land;
  uniform vec3 sun;
  varying vec3 local;
  varying vec3 normalOut;
  varying vec3 place;

  void main() {
    vec3 p = normalize(local);
    vec2 uv = vec2(0.5 + atan(p.y, p.x) / 6.2831853, 0.5 + asin(p.z) / 3.1415927);
    float ground = texture2D(land, uv).r;
    float height = dot(normalOut, sun);
    float day = smoothstep(-0.02, 0.32, height);
    float dusk = smoothstep(-0.16, 0.02, height) * (1.0 - day);

    vec3 night = mix(vec3(0.008, 0.015, 0.030), vec3(0.018, 0.024, 0.034), ground);
    vec3 noon = mix(vec3(0.03, 0.10, 0.20), vec3(0.20, 0.19, 0.15), ground);
    float cover = smoothstep(0.50, 0.72, clouds(p * 7.0 + clouds(p * 15.0)));
    noon = mix(noon, vec3(0.72, 0.78, 0.86), cover * 0.85);
    night += vec3(0.020, 0.026, 0.038) * cover * 0.6;

    vec3 eye = normalize(cameraPosition - place);
    float haze = pow(1.0 - max(dot(normalOut, eye), 0.0), 3.0);
    vec3 colour = night + noon * day + vec3(0.30, 0.15, 0.07) * dusk * 0.5;
    colour += haze * mix(vec3(0.012, 0.030, 0.050), vec3(0.32, 0.55, 0.95), day);
    gl_FragColor = vec4(colour, 1.0);
  }
`;

const airVertex = /* glsl */ `
  varying vec3 place;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    place = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// How bright the air is depends on how close the line of sight passes to the ground.
const airFragment = /* glsl */ `
  uniform vec3 sun;
  varying vec3 place;

  void main() {
    vec3 ray = normalize(place - cameraPosition);
    float along = -dot(cameraPosition, ray);
    vec3 closest = cameraPosition + ray * along;
    float height = length(closest) - 1.0;
    float air = height > 0.0 ? exp(-height / 0.011) : exp(height / 0.014);
    float sunHeight = dot(normalize(closest), sun);
    float day = smoothstep(-0.10, 0.30, sunHeight);
    float dawn = smoothstep(-0.22, 0.0, sunHeight) * (1.0 - smoothstep(0.02, 0.22, sunHeight));
    vec3 blue = vec3(0.30, 0.58, 1.0) * day * 1.35;
    vec3 orange = mix(vec3(0.75, 0.22, 0.07), vec3(1.0, 0.66, 0.36), smoothstep(-0.16, 0.05, sunHeight)) * dawn * exp(-max(height, 0.0) / 0.005);
    // The Sun itself is still under the horizon; this is the light that comes round.
    float glow = pow(max(dot(ray, sun), 0.0), 40.0) * exp(-abs(height) / 0.03) * 0.8;
    float airglow = exp(-pow((height - 0.0155) / 0.0042, 2.0)) * 0.10;
    vec3 night = vec3(0.10, 0.20, 0.30) * 0.42;
    gl_FragColor = vec4((blue + orange + night * (1.0 - day)) * air + vec3(0.35, 0.75, 0.55) * airglow * (1.0 - day) + vec3(1.0, 0.80, 0.56) * glow, 1.0);
  }
`;

const townVertex = /* glsl */ `
  attribute float people;
  uniform vec3 sun;
  uniform float pixels;
  varying float strength;
  varying float radius;
  varying float warmth;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 up = normalize(world.xyz);
    vec3 eye = cameraPosition - world.xyz;
    float facing = dot(up, normalize(eye));
    float dark = 1.0 - smoothstep(-0.12, 0.05, dot(up, sun));
    float size = clamp((people - 3.0) / 4.4, 0.0, 1.0);
    strength = dark * smoothstep(0.0, 0.12, facing) * (0.16 + 1.15 * pow(size, 1.5));
    strength *= min(1.0, pow(1.2 / length(eye), 2.0));
    radius = (0.85 + 5.2 * pow(size, 2.4)) * clamp(0.55 / length(eye), 0.35, 1.6);
    warmth = fract(people * 91.7);
    gl_Position = projectionMatrix * viewMatrix * world;
    if (strength < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = max(radius * 2.0, 1.5) * pixels;
  }
`;

const townFragment = /* glsl */ `
  varying float strength;
  varying float radius;
  varying float warmth;
  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    if (r > 1.0) discard;
    vec3 lamp = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.86, 0.66), warmth);
    float light = exp(-r * r * 3.2);
    gl_FragColor = vec4(mix(lamp, vec3(1.0, 0.93, 0.82), light * 0.35) * light * strength, 1.0);
  }
`;

/**
 * The night side of the Earth in Earth radii, north along +z. Every light is a real town, as
 * bright as it has people.
 */
export class Earth extends Group {
  private readonly sun = new Vector3(0, 1, 0);
  private readonly towns: Points<BufferGeometry, ShaderMaterial>;

  constructor(land: Texture, towns: DataView) {
    super();
    land.generateMipmaps = false;
    land.minFilter = LinearFilter;
    const sun = { value: this.sun };

    const ground = new Mesh(
      new SphereGeometry(1, 160, 100),
      new ShaderMaterial({ vertexShader: groundVertex, fragmentShader: groundFragment, uniforms: { land: { value: land }, sun } }),
    );
    const air = new Mesh(
      new SphereGeometry(1.12, 96, 64),
      new ShaderMaterial({
        vertexShader: airVertex, fragmentShader: airFragment, uniforms: { sun },
        side: BackSide, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
      }),
    );
    this.towns = new Points(
      townGeometry(towns),
      new ShaderMaterial({
        vertexShader: townVertex, fragmentShader: townFragment, uniforms: { sun, pixels: { value: 1 } },
        blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
      }),
    );
    this.towns.frustumCulled = false;
    this.towns.renderOrder = 1;
    air.renderOrder = 2;
    this.add(ground, this.towns, air);
  }

  set pixels(ratio: number) {
    this.towns.material.uniforms.pixels!.value = ratio;
  }

  lightFrom(direction: Vector3): void {
    this.sun.copy(direction).normalize();
  }

  /** Turns the globe so that a place is straight below `towards`, with `heading` as its north. */
  turnTo(latitude: number, longitude: number, towards: Vector3, heading: Vector3): void {
    const up = onGlobe(longitude, latitude);
    const north = new Vector3(0, 0, 1).addScaledVector(up, -up.z).normalize();
    const flat = heading.clone().addScaledVector(towards, -heading.dot(towards)).normalize();
    const first = new Quaternion().setFromUnitVectors(up, towards);
    const turned = north.applyQuaternion(first);
    const angle = Math.atan2(new Vector3().crossVectors(turned, flat).dot(towards), turned.dot(flat));
    this.quaternion.setFromAxisAngle(towards, angle).multiply(first);
  }
}

function onGlobe(longitude: number, latitude: number): Vector3 {
  const lon = (longitude * Math.PI) / 180;
  const lat = (latitude * Math.PI) / 180;
  return new Vector3(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat));
}

function townGeometry(view: DataView): BufferGeometry {
  const count = view.byteLength / 6;
  const places = new Float32Array(count * 3);
  const people = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const longitude = (view.getUint16(i * 6, true) / 65535) * 360 - 180;
    const latitude = (view.getUint16(i * 6 + 2, true) / 65535) * 180 - 90;
    onGlobe(longitude, latitude).multiplyScalar(1.0008).toArray(places, i * 3);
    people[i] = (view.getUint16(i * 6 + 4, true) / 65535) * 8;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(places, 3));
  geometry.setAttribute("people", new BufferAttribute(people, 1));
  return geometry;
}
