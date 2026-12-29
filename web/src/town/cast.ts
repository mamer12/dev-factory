import { AnimationClip, type KeyframeTrack, Vector3 } from 'three';
import { type Avatar, AvatarAnimator, type ClipSet, clipSetUrl, clipSkeletonFor, loadAvatar, loadClipSet } from 'rocketbox-threejs';
import type { Agent } from '../../../shared/types.ts';
import { hash } from './random.ts';
import { MEN, WOMEN } from './wardrobe.ts';

const WOMEN_NAMES = /^(Maryam|Fatima|Ruqaya|Shahad|Dina|Hiba|Rania|Tiba|Lina|Samar|Yasmin|Farah|Nadia|Layla|Aya|Reem|Maha|Dalia|Suha|Amal|Rawan|Zahra|Hala|Ghada|Israa|Muna|Basma|Sura|Nawal|Abeer|Sara|Noor|Zainab|Huda|Jasmine)\b/;
/** Which body an agent gets. The names are invented here too, so this is costume and says nothing about a real person. */
export function bodyFor(agent: Pick<Agent, 'id' | 'name'>, taken: ReadonlySet<string>): string {
  const seed = hash(agent.id + agent.name);
  const known = WOMEN_NAMES.test(agent.name);
  const pool = known || (/^[A-Z][a-z]+$/.test(agent.name) && seed % 5 === 0) ? WOMEN : MEN;
  const order = pool.map((_, i) => pool[(seed + i) % pool.length]!);
  return order.find((b) => !taken.has(b)) ?? order[0]!;
}

export type Act = 'type' | 'think' | 'ride' | 'drive' | 'sit' | 'sit_drink' | 'sit_phone' | 'sit_read' | 'sit_text' | 'stand' | 'look' | 'yawn' | 'drink' | 'eat' | 'phone' | 'text' | 'read' | 'wave' | 'talk' | 'listen' | 'walk';
type Recipe = { base: string; over?: string; seated?: boolean };
/** Every activity, as one ready-made movement or a seated body with someone else's arms on top. */
const RECIPES: Readonly<Record<Act, Recipe>> = {
  type: { base: 'work_table', seated: true }, ride: { base: 'work_table', seated: true }, drive: { base: 'work_table', seated: true }, think: { base: 'sit_table_idle', seated: true }, sit: { base: 'sit_chair_idle', seated: true },
  sit_drink: { base: 'sit_chair_idle', over: 'drink', seated: true }, sit_phone: { base: 'sit_chair_idle', over: 'phone_talk', seated: true },
  sit_read: { base: 'sit_chair_idle', over: 'newspaper', seated: true }, sit_text: { base: 'sit_chair_idle', over: 'phone_text', seated: true },
  stand: { base: 'idle_breathe' }, look: { base: 'idle_look_around' }, yawn: { base: 'yawn' }, drink: { base: 'drink' }, eat: { base: 'drink' }, phone: { base: 'phone_talk' },
  text: { base: 'phone_text' }, read: { base: 'newspaper' }, wave: { base: 'wave' }, talk: { base: 'talk' }, listen: { base: 'listen' }, walk: { base: 'walk' },
};
const ARMS = /(Clavicle|UpperArm|Forearm|Hand|Finger)/;
const HEAD = /(Neck|Head)/;

/** The lower body of one clip with the arms and head of another. */
function layer(base: AnimationClip, over: AnimationClip): AnimationClip {
  const top = (t: KeyframeTrack): boolean => ARMS.test(t.name) || HEAD.test(t.name);
  const under = base.tracks.filter((t) => !top(t)).map((t) => t.clone().trim(0, over.duration));
  return new AnimationClip(`${base.name}+${over.name}`, over.duration, [...under, ...over.tracks.filter(top)]);
}

export interface Move { clip: AnimationClip; loop: boolean; seated: boolean; /** What the hands hold, by the library's clip name. */ holds: string; /** Where the hips are, so a seated body can be put on a chair. */ hips: Vector3; speed: number }
export interface Body { avatar: Avatar; moves: ReadonlyMap<Act, Move> }

const bodies = new Map<string, Promise<Body>>();

function movesFor(avatar: Avatar, set: ClipSet): Map<Act, Move> {
  const animator = new AvatarAnimator(avatar);
  const pelvis = avatar.getBone('Bip01 Pelvis')!;
  const moves = new Map<Act, Move>();
  for (const [act, r] of Object.entries(RECIPES) as [Act, Recipe][]) {
    const base = set.clipFor(r.base, avatar);
    const over = r.over ? set.clipFor(r.over, avatar) : null;
    if (!base) continue;
    const clip = over ? layer(base, over) : base;
    animator.play(clip, { fade: 0 });
    animator.update(0);
    avatar.scene.updateMatrixWorld(true);
    moves.set(act, {
      clip, seated: r.seated ?? false, holds: r.over ?? r.base, loop: act !== 'yawn' && act !== 'wave',
      hips: avatar.scene.worldToLocal(pelvis.getWorldPosition(new Vector3())), speed: set.info(r.base)?.speed ?? 1,
    });
  }
  animator.dispose();
  return moves;
}

/** Loads a body once. Everyone who looks like it gets a copy that shares its skin. */
export function loadBody(name: string): Promise<Body> {
  const known = bodies.get(name);
  if (known) return known;
  const loading = (async (): Promise<Body> => {
    const avatar = await loadAvatar({ id: name, lod: 'mid', baseUrl: '/models/people' }, { castShadow: false, receiveShadow: true });
    const set = await loadClipSet(clipSetUrl(clipSkeletonFor(avatar) ?? (name.includes('Female') ? 'female' : 'male'), '/models/moves/'));
    return { avatar, moves: movesFor(avatar, set) };
  })();
  bodies.set(name, loading);
  loading.catch(() => bodies.delete(name));
  return loading;
}
