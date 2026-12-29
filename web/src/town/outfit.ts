import * as T from 'three';
import type { Avatar } from 'rocketbox-threejs';
import { extrasFor } from './extras.ts';
import type { Me } from './me.ts';

/** From the middle of the neck joint to the point between the eyes, on every body of this family. */
const EYES_UP = Math.atan2(0.09, 0.085);

/** Dyes the clothes and leaves the skin alone: hands and arms are painted on the same picture as the shirt. */
function dye(source: T.MeshStandardMaterial, colour: string, keepsWhite: boolean): T.MeshStandardMaterial {
  const cloth = source.clone();
  cloth.onBeforeCompile = (shader) => {
    shader.uniforms.dye = { value: new T.Color(colour) };
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform vec3 dye;\nvoid main() {').replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 c = diffuseColor.rgb;
        float most = max(c.r, max(c.g, c.b));
        float least = min(c.r, min(c.g, c.b));
        float strong = (most - least) / (most + 0.001);
        float hue = (c.g - c.b) / (c.r - c.b + 0.001);
        float isSkin = step(c.g, c.r) * step(c.b, c.g) * smoothstep(0.3, 0.42, strong) * smoothstep(0.08, 0.16, hue) * (1.0 - smoothstep(0.62, 0.75, hue)) * smoothstep(0.03, 0.09, most);
        float light = dot(c, vec3(0.2126, 0.7152, 0.0722));
        float isWhite = ${keepsWhite ? '(1.0 - smoothstep(0.12, 0.25, strong)) * smoothstep(0.32, 0.5, light)' : '0.0'};
        vec3 dyed = dye * clamp(0.42 + light * 1.9, 0.0, 1.35);
        diffuseColor.rgb = mix(dyed, c, clamp(isSkin + isWhite, 0.0, 1.0));
      }`);
  };
  cloth.customProgramCacheKey = () => `dyed-${keepsWhite}`;
  return cloth;
}

/** Puts your choices on a realistic body. Returns how to take them off again. */
export function wearOn(avatar: Avatar, me: Me, bodyName: string): () => void {
  const undo: (() => void)[] = [];
  if (me.outfit) {
    for (const mesh of avatar.skinnedMeshes) {
      const before = mesh.material;
      if (!(before instanceof T.MeshStandardMaterial) || !before.name.includes('_body')) continue;
      const cloth = dye(before, me.outfit, bodyName.startsWith('Business'));
      mesh.material = cloth;
      // Kept a moment longer, so the next colour can use the same prepared shader.
      undo.push(() => { mesh.material = before; setTimeout(() => cloth.dispose(), 1000); });
    }
  }
  const extras = extrasFor(me);
  const [head, left, right] = ['Head', 'LEye', 'REye'].map((n) => avatar.getBone(`Bip01 ${n}`));
  if (extras && head && left && right) {
    head.updateWorldMatrix(true, true);
    const at = (b: T.Object3D): T.Vector3 => head.worldToLocal(b.getWorldPosition(new T.Vector3()));
    const [l, r] = [at(left), at(right)];
    const eyes = l.clone().add(r).multiplyScalar(0.5);
    // Bones have axes of their own. The line between the eyes and the line up to them say which way a head looks.
    const side = l.clone().sub(r).normalize();
    const up = eyes.clone().normalize();
    const own = new T.Matrix4().makeBasis(side, up, side.clone().cross(up));
    const plain = new T.Vector3(0, Math.sin(EYES_UP), Math.cos(EYES_UP));
    const model = new T.Matrix4().makeBasis(new T.Vector3(1, 0, 0), plain, new T.Vector3(1, 0, 0).cross(plain));
    extras.quaternion.setFromRotationMatrix(own.multiply(model.transpose()));
    extras.position.copy(eyes);
    head.add(extras);
    undo.push(() => { extras.removeFromParent(); extras.geometry.dispose(); });
  }
  return () => undo.forEach((f) => f());
}
