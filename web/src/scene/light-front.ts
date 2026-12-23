import { AdditiveBlending, DoubleSide, IcosahedronGeometry, Mesh, ShaderMaterial } from "three";
import { noise } from "./noise.ts";

const vertexShader = /* glsl */ `
  varying vec3 place;
  varying vec3 outward;
  varying vec3 toEye;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    place = world.xyz;
    outward = normalize(position);
    toEye = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
    gl_Position.z = gl_Position.w * 0.998;
  }
`;

// The dust stands still in space and the shell only shows where it cuts through, as in Hubble's
// pictures of the light echo around V838 Monocerotis. Growing the shell is what makes it move.
const fragmentShader = /* glsl */ `
  ${noise}
  uniform float strength;
  varying vec3 place;
  varying vec3 outward;
  varying vec3 toEye;

  void main() {
    float facing = abs(dot(outward, normalize(toEye)));
    float edge = pow(1.0 - facing, 2.6);
    vec3 p = place * 0.085;
    float warp = clouds(p * 0.9 + 4.0);
    float dust = clouds(p * 1.6 + warp * 2.2);
    float veil = smoothstep(0.42, 0.78, dust);
    float threads = pow(1.0 - abs(2.0 * clouds(p * 3.1 + warp * 3.0) - 1.0), 9.0);
    float light = edge * (0.30 + 0.85 * veil) + veil * 0.075 + threads * (0.06 + 0.5 * edge);
    vec3 ember = mix(vec3(0.62, 0.27, 0.13), vec3(1.0, 0.80, 0.55), clamp(veil + edge * 0.5, 0.0, 1.0));
    vec3 cold = vec3(0.42, 0.56, 0.78);
    gl_FragColor = vec4(mix(ember, cold, smoothstep(0.55, 0.30, warp) * 0.6) * light * strength, 1.0);
  }
`;

/** One day's light: a sphere around the Sun, one light-year larger every year. */
export class LightFront extends Mesh<IcosahedronGeometry, ShaderMaterial> {
  constructor() {
    super(
      new IcosahedronGeometry(1, 24),
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        blending: AdditiveBlending,
        side: DoubleSide,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        uniforms: { strength: { value: 0 } },
      }),
    );
    this.frustumCulled = false;
    this.visible = false;
  }

  show(radius: number, strength: number): void {
    this.visible = strength > 0.003 && radius > 0.01;
    this.scale.setScalar(Math.max(radius, 0.01));
    this.material.uniforms.strength!.value = strength;
  }
}
