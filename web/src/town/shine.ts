import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** Soft light around bright things, warm highlights and cool shadows. Everything but the last step runs on a small picture. */

const VERTEX = 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const LEVELS = 4;
/** How bright something must be before it begins to glow, and where it glows fully. */
const KNEE = { day: [1.25, 2.6], evening: [0.92, 2], night: [0.62, 1.15] };
const pass = (fragmentShader: string, uniforms: Record<string, T.IUniform>, more: T.ShaderMaterialParameters = {}): T.ShaderMaterial => (
  new T.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: `varying vec2 at; uniform sampler2D from; uniform vec2 texel; ${fragmentShader}`, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { from: { value: null }, texel: { value: new T.Vector2() }, ...uniforms }, ...more })
);

export class Shine {
  readonly #scene = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 });
  readonly #small = Array.from({ length: LEVELS }, () => new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false }));
  readonly #quad = new FullScreenQuad();
  readonly #size = new T.Vector2();
  /** Only what is brighter than paper, with a soft beginning. Very bright spots are held back so they do not flicker. */
  readonly #bright = pass(`uniform float exposure; uniform vec2 knee; void main() {
    vec3 c = vec3(0.0); float sum = 0.0;
    for (int i = 0; i < 4; i++) { vec3 s = texture2D(from, at + texel * vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0)).rgb; float w = 1.0 / (1.0 + max(s.r, max(s.g, s.b))); c += s * w; sum += w; }
    c *= 1.0 / sum; float v = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(knee.x, knee.y, v * exposure), 1.0); }`, { exposure: { value: 1 }, knee: { value: new T.Vector2() } });
  readonly #down = pass('void main() { gl_FragColor = 0.5 * texture2D(from, at) + 0.125 * (texture2D(from, at + texel) + texture2D(from, at - texel) + texture2D(from, at + vec2(texel.x, -texel.y)) + texture2D(from, at + vec2(-texel.x, texel.y))); }', {});
  readonly #up = pass(`void main() { vec2 t = texel; gl_FragColor = (texture2D(from, at + vec2(-t.x, 0.0)) + texture2D(from, at + vec2(t.x, 0.0)) + texture2D(from, at + vec2(0.0, t.y)) + texture2D(from, at + vec2(0.0, -t.y))
    + 2.0 * (texture2D(from, at + t * 0.5) + texture2D(from, at - t * 0.5) + texture2D(from, at + vec2(t.x, -t.y) * 0.5) + texture2D(from, at + vec2(-t.x, t.y) * 0.5))) / 12.0; }`, {}, { blending: T.AdditiveBlending, transparent: true });
  readonly #last = pass(`uniform sampler2D glow; uniform float strength; void main() {
    vec3 c = texture2D(from, at).rgb + texture2D(glow, at).rgb * strength;
    float v = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c *= mix(vec3(0.965, 0.985, 1.045), vec3(1.035, 1.0, 0.955), smoothstep(0.08, 0.85, v));
    c = max(mix(vec3(v), c, 1.07), 0.0);
    vec2 d = at - 0.5; c *= 1.0 - 0.28 * smoothstep(0.25, 0.85, dot(d, d) * 2.0);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`, { glow: { value: null }, strength: { value: 0 } }, { toneMapped: true });

  render(gl: T.WebGLRenderer, scene: T.Scene, camera: T.Camera, strength: number, hour: keyof typeof KNEE): void {
    const { x, y } = gl.getDrawingBufferSize(new T.Vector2());
    if (this.#size.x !== x || this.#size.y !== y) {
      this.#size.set(x, y);
      this.#scene.setSize(x, y);
      this.#small.forEach((t, i) => t.setSize(Math.max(1, x >> (i + 2)), Math.max(1, y >> (i + 2))));
    }
    gl.setRenderTarget(this.#scene);
    gl.render(scene, camera);
    const { autoClear } = gl;
    const draw = (material: T.ShaderMaterial, from: T.WebGLRenderTarget, to: T.WebGLRenderTarget | null): void => {
      material.uniforms.from!.value = from.texture;
      (material.uniforms.texel!.value as T.Vector2).set(1 / from.width, 1 / from.height);
      gl.setRenderTarget(to);
      this.#quad.material = material;
      this.#quad.render(gl);
    };
    this.#bright.uniforms.exposure!.value = gl.toneMappingExposure;
    // By day only the sun and what it hits may glow. The darker it is, the more a lantern does.
    (this.#bright.uniforms.knee!.value as T.Vector2).fromArray(KNEE[hour]);
    draw(this.#bright, this.#scene, this.#small[0]!);
    for (let i = 1; i < LEVELS; i++) draw(this.#down, this.#small[i - 1]!, this.#small[i]!);
    gl.autoClear = false;
    for (let i = LEVELS - 1; i > 0; i--) draw(this.#up, this.#small[i]!, this.#small[i - 1]!);
    gl.autoClear = autoClear;
    this.#last.uniforms.glow!.value = this.#small[0]!.texture;
    this.#last.uniforms.strength!.value = strength;
    draw(this.#last, this.#scene, null);
  }

  dispose(): void {
    for (const t of [this.#scene, ...this.#small]) t.dispose();
    for (const m of [this.#bright, this.#down, this.#up, this.#last]) m.dispose();
    this.#quad.dispose();
  }
}
