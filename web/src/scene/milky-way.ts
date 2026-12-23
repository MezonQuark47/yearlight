import { BackSide, LinearFilter, Mesh, ShaderMaterial, SphereGeometry, type Texture } from "three";

const vertexShader = /* glsl */ `
  varying vec3 direction;
  void main() {
    direction = position;
    gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
    gl_Position.z = gl_Position.w * 0.9995;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D photo;
  uniform float strength;
  varying vec3 direction;

  // J2000 equatorial to galactic. The photo is laid out in galactic coordinates.
  const mat3 GALACTIC = mat3(
    -0.0548755604,  0.4941094279, -0.8676661490,
    -0.8734370902, -0.4448296300, -0.1980763734,
    -0.4838350155,  0.7469822445,  0.4559837762);

  void main() {
    vec3 g = GALACTIC * normalize(direction);
    vec2 uv = vec2(0.5 - atan(g.y, g.x) / 6.2831853, 0.5 + asin(clamp(g.z, -1.0, 1.0)) / 3.1415927);
    vec3 light = max(texture2D(photo, uv).rgb - 0.045, 0.0);
    // The camera saw more magenta than an eye would.
    float magenta = max(min(light.r, light.b) - light.g, 0.0);
    light -= magenta * vec3(0.9, 0.0, 0.55);
    light = light * 1.18 / (1.0 + light * 0.35);
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    vec3 night = vec3(0.010, 0.017, 0.032);
    gl_FragColor = vec4(night + light * vec3(0.95, 0.97, 1.02) * strength + grain / 200.0, 1.0);
  }
`;

/** The ESO panorama as a backdrop. It never gets closer: eighty light-years are nothing to it. */
export class MilkyWay extends Mesh<SphereGeometry, ShaderMaterial> {
  constructor(photo: Texture) {
    photo.generateMipmaps = false;
    photo.minFilter = LinearFilter;
    super(
      new SphereGeometry(1, 48, 32),
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        side: BackSide,
        depthTest: false,
        depthWrite: false,
        uniforms: { photo: { value: photo }, strength: { value: 1 } },
      }),
    );
    this.frustumCulled = false;
    this.renderOrder = -10;
  }

  set strength(amount: number) {
    this.material.uniforms.strength!.value = amount;
  }
}
