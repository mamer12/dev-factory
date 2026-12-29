import * as T from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { defaultAvatarLoader } from 'rocketbox-threejs';
import { look } from './looks.ts';
import type { Box } from './plan.ts';
import { Prowl } from './prowl.ts';
import { dice } from './random.ts';

const COATS = ['orange-tabby', 'calico', 'black-cat'] as const;
/** In a toy town the cat is made of the same stuff as everything else. */
const TOY_COATS = ['#ffa14a', '#fff1dc', '#3a4166'].map((color) => new T.MeshStandardMaterial({ color, roughness: 0.75 }));
/** How fast the paws go in the recorded walk and trot. */
const WALKS = 0.5;
const TROTS = 1.35;
const HURRY = 0.85;
type Clip = 'Idle' | 'Sit' | 'Walk' | 'Trot' | 'Meow';

const litters = new Map<string, Promise<GLTF>>();
const litter = (coat: string): Promise<GLTF> => {
  const known = litters.get(coat) ?? defaultAvatarLoader().loadAsync(`/models/cats/${coat}.glb`);
  litters.set(coat, known);
  known.catch(() => litters.delete(coat));
  return known;
};

/** The office cat. It answers to nobody, but it does notice visitors. */
export class Cat {
  readonly root = new T.Group();
  readonly #mind: Prowl;
  #body: T.Object3D | null = null;
  #mixer: T.AnimationMixer | null = null;
  #clips: readonly T.AnimationClip[] = [];
  #now: { action: T.AnimationAction; clip: Clip } | null = null;
  #time = 0;
  #gone = false;

  /** `boxes` is everything solid on this floor. */
  constructor(floor: T.Group, seed: number, boxes: readonly Box[], onArrive: () => void) {
    this.#mind = new Prowl(boxes, dice(seed + 9));
    this.#place();
    floor.add(this.root);
    void litter(COATS[seed % COATS.length]!).then((gltf) => {
      if (this.#gone) return;
      const body = clone(gltf.scene);
      body.traverse((o) => { if (!(o instanceof T.SkinnedMesh)) return; o.frustumCulled = false; if (look().people === 'toy') o.material = TOY_COATS[seed % TOY_COATS.length]!; });
      this.root.add(body);
      this.#body = body;
      this.#mixer = new T.AnimationMixer(body);
      this.#clips = gltf.animations;
      this.#show('Sit');
      onArrive();
    }).catch((error: unknown) => console.error('[cat]', error));
  }

  #place(): void {
    this.root.position.set(this.#mind.at.x, 0, this.#mind.at.z);
    this.root.rotation.y = this.#mind.yaw;
  }

  #show(name: Clip): void {
    if (this.#now?.clip === name || !this.#mixer) return;
    const clip = this.#clips.find((c) => c.name.toLowerCase().includes(name.toLowerCase()));
    if (!clip) return;
    const action = this.#mixer.clipAction(clip);
    const isOnce = name === 'Sit' || name === 'Meow';
    action.setLoop(isOnce ? T.LoopOnce : T.LoopRepeat, isOnce ? 1 : Infinity);
    action.clampWhenFinished = isOnce;
    action.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play();
    // From one gait to the next the paws keep their place in the step.
    if (this.#now && !isOnce && this.#now.clip !== 'Sit') action.time = (this.#now.action.time / this.#now.action.getClip().duration) * clip.duration;
    this.#now?.action.crossFadeTo(action, name === 'Sit' ? 0.5 : 0.3, false);
    this.#now = { action, clip: name };
  }

  /** `you` is where you stand in the world, or null when you are not here. */
  update(dt: number, you: T.Vector3 | null): void {
    if (!this.#mixer || dt === 0) return;
    this.#time += dt;
    const floor = this.root.parent!;
    const here = you ? floor.worldToLocal(you.clone()) : null;
    this.#mind.update(dt, here && here.y > -0.5 && here.y < 3 ? here : null);
    this.#place();
    const { speed, mood } = this.#mind;
    if (speed > 0.07) {
      this.#show(speed > HURRY ? 'Trot' : 'Walk');
      this.#now?.action.setEffectiveTimeScale(Math.max(0.5, speed / (speed > HURRY ? TROTS : WALKS)));
    } else if (mood !== 'move') this.#show(mood === 'sit' ? 'Sit' : mood === 'meow' ? 'Meow' : 'Idle');
    this.#mixer.update(dt);
    // A sitting cat still breathes.
    this.#body?.scale.setY(1 + Math.sin(this.#time * 2.4) * 0.008);
  }

  dispose(): void {
    this.#gone = true;
    this.#mixer?.stopAllAction();
    this.root.traverse((o) => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose(); });
    this.root.removeFromParent();
  }
}
