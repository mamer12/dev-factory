import CameraControls from 'camera-controls';
import * as T from 'three';
import type { Agent, Department, Snapshot } from '../../../shared/types.ts';
import type { Focus, Layout, LiftStop, Near, Place as Room, View } from '../store.ts';
import { Cat } from './cat.ts';
import { Confetti } from './confetti.ts';
import { Crowd } from './crowd.ts';
import type { Band } from './glow.ts';
import type { Figure } from './figure.ts';
import { buildFloor, CEILING, type Floor, FURNITURE_SHADE, lightScreen, Shade } from './inside.ts';
import { buildShell, buildSkyline, buildStreets, light, mark, type Shell } from './outside.ts';
import { byGroup } from '../groups.ts';
import { gardenOf, gardenSolids, groundAt, northOf } from './land.ts';
import { shelves } from '../parcels.ts';
import { HOST, HOST_SEAT } from './lobby.ts';
import { isPlayful, look, type Look, sunsetOf } from './looks.ts';
import { stats } from './loop.ts';
import { discard } from './parts.ts';
import { activeText, isActive } from '../active.ts';
import { isPage, isPageRoom } from '../pages.ts';
import { BOARD, type Box, type Building, DESK_SPOTS, doorstep, DOOR, HOUSE, type House, isInside, KERB, LIFT, moveAlong, planTown, type Point, SHELF, solids, STOREY, streetOf, toLocal, toWorld, towerOf, type TownPlan, WALL_THICK, WELCOME, WELCOME_SPOT, worldYaw } from './plan.ts';
import { count, type Count, type Seat, seatAll, spotOf } from './seating.ts';
import { cloudsOf, domeFor } from './sky.ts';
import { type TagInfo, Tags } from './tags.ts';
import { Traffic } from './traffic.ts';
import { atLift, LIFT_EXIT, type Place } from './walk.ts';
import { EYES, type Gaze, Walker } from './walker.ts';
import { wayTo } from './path.ts';
import { Marker } from './marker.ts';
import type { Me } from './me.ts';
import { Breeze } from './breeze.ts';
import { Film, FILM_SECONDS } from './film.ts';
import { Garden } from './garden.ts';
import { Shine } from './shine.ts';
import { mistOver, ROCK } from './story.ts';
import { MIRRORED } from './water.ts';
import { Garage } from './garage.ts';
import type { Food } from '../foods.ts';
import { InHand } from './food.ts';
import { isFree, SNACK_SECONDS, type Thing, thingNear, THINGS } from './things.ts';
import { Townsfolk } from './townsfolk.ts';
import { type Rest, You } from './you.ts';

CameraControls.install({ THREE: T });

const FOV = { walk: 62, follow: 58, above: 32, film: 46 } as const;
const [, SUNDOWN] = sunsetOf();
const NEAR = { foot: 0.08, above: 1.5 } as const;
/** How often the shadows move while the sun goes down. */
const SUN_STEPS = 90;
const PANEL = 392;
/** The card with the news of a place, on the left. */
const BRIEF = 346;
const REACH = 2.9;
/** How high your eyes are on a chair. */
const SEATED_EYES = 1.2;
const SETTLE_SECONDS = 0.6;
/** One click never sends you further than this. */
const FARTHEST = 60;
const STROLL = 8;
/** Further away than this you have left the conversation. */
const TALKS_WITHIN = 4.4;
const LAMPLIGHT = { sky: new T.Color('#fff0da'), ground: new T.Color('#c49a6c') } as const;
/** Width of the setup card with its margin. */
const SETUP = 450;
const RISE_SECONDS = 0.7;
const RISE_STEP = 0.12;
const PEEK = 15;
const SHUT_STOREYS = 6;
/** Seconds a hand-over waits for both people to be in the room. */
const REPLAY_WAIT = 12;
const bandFor = (agents: readonly Agent[]): Band | null => (agents.some((a) => a.state === 'needs_you') ? 'needs' : agents.some(isActive) ? 'busy' : null);
/** From here the whiteboard can be read. */
const BOARD_REACH = 4.2;
const BOARD_STAND = 3.4;

export interface Events {
  onPick: (focus: Focus) => void;
  onSpace: (space: string) => void;
  onNear: (near: Near) => void;
  /** Someone set off on a click. */
  onGo: () => void;
  /** Someone wants to read the whiteboard of a project. */
  onBoard: (project: string) => void;
  /** The slow tour is over. */
  onFilmEnd: () => void;
  /** You want a word with someone from town, or walked away. */
  onFolk: (id: string | null) => void;
  onLift: (lift: { here: number; stops: LiftStop[] } | null) => void;
}
/** Where a visitor stood, and in which town. */
export interface Stay { town: string; at: Place; yaw: number; pitch: number }
export interface Facts { snapshot: Snapshot; spaces: readonly { id: string; name: string }[]; layout: Layout; still: boolean; /** Someone is choosing what the city will be. */ planning: boolean }
interface Open { house: string; floor: number; built: Floor; crowd: Crowd; cats: readonly Cat[] }

const sameFocus = (a: Focus, b: Focus): boolean => a.level === b.level && ('id' in a ? a.id : '') === ('id' in b ? b.id : '');
const busy = (agents: readonly Agent[]): boolean => agents.some((a) => a.state !== 'finished' && a.state !== 'quiet');

/** One renderer for the whole visit. Shared shapes and paints remember every renderer that drew them, so a new one per town would never be freed. */
let shared: T.WebGLRenderer | null = null;


/** The whole town: owns the 3D scene and everything that moves in it. */
export class TownView {
  readonly tags: Tags;
  readonly #gl: T.WebGLRenderer;
  readonly #scene = new T.Scene();
  readonly #camera = new T.PerspectiveCamera(FOV.walk, 1, 0.06, 900);
  readonly #look = look();
  readonly #from = new T.Vector3(...this.#look.sun.from).normalize();
  readonly #dome = domeFor(this.#look, this.#from);
  readonly #clouds = this.#look.clouds ? cloudsOf(this.#look.clouds) : null;
  readonly #sun = new T.DirectionalLight(this.#look.sun.color, this.#look.sun.power);
  readonly #lamps = [0, 1, 2].map(() => new T.PointLight('#ffe7c4', 0, 13, 1.6));
  readonly #warmth = new T.HemisphereLight(this.#look.fill.sky, this.#look.fill.ground, this.#look.air.out.fill);
  #indoors = 0;
  readonly #outdoors = { sky: new T.Color(this.#look.fill.sky), ground: new T.Color(this.#look.fill.ground) };
  readonly #shade = new Shade();
  readonly #shells = new Map<string, { key: string; shell: Shell; house: House }>();
  readonly #above: CameraControls;
  readonly #walker: Walker;
  readonly #seats = new Map<string, Map<string, Seat>>();
  readonly #tallest = new Map<string, Count>();
  #order: string[] = [];
  #plan: TownPlan = planTown([]);
  /** Trees, lamps and benches of the streets as they are built now. */
  #posts: readonly Box[] = [];
  #ground: T.Group[] = [];
  #groundKey = '';
  #foreground: T.Group | null = null;
  #traffic: Traffic | null = null;
  #replay: { from: string; to: string; kind: 'assigned' | 'reported'; until: number } | null = null;
  #facts: Facts | null = null;
  #open: Open | null = null;
  #view: View = 'walk';
  /** Where you look from and to. In third person the camera itself stands behind you. */
  readonly #eyes = new T.Vector3();
  readonly #ahead = new T.Vector3();
  readonly #you = new You(() => stats.wake());
  readonly #marker = new Marker();
  readonly #confetti = new Confetti();
  #dressing = false;
  #focus: Focus = { level: 'building' };
  #hover: string | null = null;
  #near = '';
  #break: { thing: Thing; house: string | null; floor: number; left: number; age: number; near: number; rest: Rest } | null = null;
  #breakView: View = 'above';
  readonly #cup = new InHand();
  #breeze: Breeze | null = null;
  #garden: Garden | null = null;
  #ranges: T.Group | null = null;
  readonly #shine = this.#look.bloom ? new Shine() : null;
  /** The slow tour: how long it has run, and where the light was when it began. */
  #film: { film: Film; seconds: number } | null = null;
  #dusk = 0;
  #isLight = false;
  #garage: Garage | null = null;
  #folk: Townsfolk | null = null;
  #talking: string | null = null;
  #last = 0;
  #size = { w: 1, h: 1 };
  #resized: (() => void) | null = null;
  #placed = false;
  /** The visitor turned the picture themselves, so it is no longer fitted for them. */
  #moved = false;
  #aside = 0;

  /** `stay` puts a visitor back where they stood, for example after choosing another look. */
  constructor(readonly host: HTMLElement, readonly events: Events, readonly stay: Stay | null = null) {
    this.#gl = shared ??= new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.canvas.tabIndex = -1; // can be given the keyboard, but is no stop of its own
    const el = this.#gl.domElement;
    el.ariaHidden = 'true';
    host.append(el);
    Object.assign(this.#gl, { toneMapping: this.#look.tone === 'film' ? T.ACESFilmicToneMapping : T.NeutralToneMapping, toneMappingExposure: this.#look.air.out.exposure });
    this.#gl.shadowMap.enabled = true;
    this.#gl.shadowMap.type = T.PCFShadowMap;
    this.#gl.shadowMap.autoUpdate = false;
    this.#above = new CameraControls(this.#camera, el);
    Object.assign(this.#above, { smoothTime: 0.4, draggingSmoothTime: 0.09, minPolarAngle: 0.25, maxPolarAngle: 1.38, minDistance: 6, maxDistance: 210, dollyToCursor: true, enabled: false });
    this.#above.mouseButtons.right = CameraControls.ACTION.TRUCK;
    this.#above.addEventListener('control', () => { this.#moved = true; stats.wake(); });
    this.#walker = new Walker(el, this.#plan.start);
    this.#walker.onUse = () => this.use();
    this.tags = new Tags((info) => this.#pickTag(info));
    host.append(this.tags.root);
    this.#light();
    this.#listen(el);
  }

  get renderer(): T.WebGLRenderer { return this.#gl; }
  get canvas(): HTMLCanvasElement { return this.#gl.domElement; }

  /** Kept so it can be given back: the texture alone does not free it. */
  #reflections: T.WebGLRenderTarget | null = null;

  #light(): void {
    const pmrem = new T.PMREMGenerator(this.#gl);
    const dome = new T.Scene();
    this.#dome.sunDot(false);
    dome.add(this.#dome.mesh);
    this.#reflections = pmrem.fromScene(dome, 0, 0.1, 1000);
    this.#scene.environment = this.#reflections.texture;
    this.#dome.sunDot(true);
    pmrem.dispose();
    this.#scene.environmentIntensity = this.#look.air.out.sky;
    const { color, near, far } = this.#look.haze;
    this.#scene.fog = new T.Fog(color, near, far);
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(4096, 4096);
    this.#sun.shadow.bias = -0.0004;
    this.#sun.shadow.normalBias = 0.05;
    if (this.#clouds) this.#scene.add(this.#clouds);
    for (const o of [this.#dome.mesh, this.#sun, this.#warmth, ...this.#lamps]) o.traverse((m) => m.layers.enable(MIRRORED));
    this.#scene.add(this.#dome.mesh, this.#sun, this.#sun.target, this.#shade.mesh, this.#warmth, this.#you.root, this.#you.scarf.mesh, this.#marker.mesh, this.#confetti.mesh, this.#camera, ...this.#lamps);
    this.#camera.add(this.#cup.mesh);
  }

  resize(w: number, h: number, light: boolean): void {
    this.#size = { w: Math.max(1, w), h: Math.max(1, h) };
    // A new size empties the picture, so it waits for the moment the next one is drawn.
    this.#isLight = light;
    this.#resized = () => { this.#gl.setPixelRatio(light ? 0.9 : Math.min(devicePixelRatio, 1.5)); this.#gl.setSize(this.#size.w, this.#size.h); };
    this.#camera.aspect = this.#size.w / this.#size.h;
    this.#camera.updateProjectionMatrix();
    if (this.#placed && !this.#moved && this.#view === 'above') this.#fly(false);
    stats.wake();
  }

  // ---- What the files say -------------------------------------------------

  sync(facts: Facts): void {
    const changedSpace = this.#facts?.snapshot.space !== facts.snapshot.space;
    this.#facts = facts;
    if (changedSpace) { this.#order = []; this.#seats.clear(); this.#tallest.clear(); this.#close(); }
    const { departments } = facts.snapshot;
    const known = new Set(this.#order);
    const fresh = departments.filter((d) => !known.has(d.id)).toSorted((a, b) => Number(busy(b.agents)) - Number(busy(a.agents)) || b.lastActiveAt - a.lastActiveAt);
    const alive = new Set(departments.map((d) => d.id));
    this.#order = [...this.#order.filter((id) => alive.has(id)), ...fresh.map((d) => d.id)];
    const [stood, looked, wasOpen] = [this.#standing(), this.#lookedAt(), this.#open !== null];
    this.#build(this.#buildings(facts));
    if (this.#placed) this.#follow(stood);
    for (const d of departments) this.#seats.set(d.id, seatAll(d.agents, this.#floorsOf(d.id).length, this.#seats.get(d.id) ?? new Map()));
    for (const { shell, house } of this.#shells.values()) house.storeys.forEach((s, floor) => light(shell, floor, s.project ? busy(this.#department(s.project)?.agents ?? []) : this.#isMine(house)));
    for (const { shell, house } of this.#shells.values()) house.storeys.forEach((s, floor) => mark(shell, floor, bandFor(s.project ? this.#department(s.project)?.agents ?? [] : [])));
    const opened = this.#view === 'above' && this.#open ? this.#shells.get(this.#open.house) : undefined;
    if (opened) this.#hideOpenBand(opened.shell, this.#open!.floor);
    if (this.#open) this.#fill(this.#open);
    const isLost = looked !== this.#lookedAt() || (wasOpen && !this.#open);
    if (this.#placed && this.#view === 'above' && this.#focus.level !== 'building' && isLost) this.#fly(true);
    if (facts.planning && this.#placed && this.#view === 'above' && this.#focus.level === 'building') this.#fly(true);
    if (!this.#placed) { this.#placed = true; this.#settle(); if (this.#view === 'above') this.#fly(false); }
    this.#retag();
    stats.wake();
  }

  /** The project or lobby around the visitor, so a building that moves can take them along. */
  #standing(): { house: House; project: string | null; part: number } | null {
    const { at } = this.#walker;
    const house = this.#shells.get(at.house ?? '')?.house;
    if (!house) return null;
    const project = house.storeys[at.floor]?.project || null;
    return { house, project, part: project ? this.#floorsOf(project).findIndex((f) => f.house.id === house.id && f.floor === at.floor) : 0 };
  }

  #follow(stood: { house: House; project: string | null; part: number } | null): void {
    const { at, yaw, pitch } = this.#walker;
    if (!stood && !at.house) {
      const inTheWay = this.#plan.houses.find((h) => isInside(h, at));
      if (inTheWay) { const p = doorstep(inTheWay); this.#walker.put({ x: p.x, z: p.z, house: null, floor: 0 }, p.yaw); }
      return;
    }
    const floors = stood?.project ? this.#floorsOf(stood.project) : [];
    const same = stood && !stood.project ? this.#shells.get(stood.house.id)?.house : undefined;
    const now = same && at.floor < same.storeys.length ? { house: same, floor: at.floor } : floors[stood?.part ?? 0] ?? floors[0];
    if (!stood || !now) { this.#walker.put({ ...this.#plan.start, house: null, floor: 0 }, this.#plan.start.yaw); return; }
    const { house, floor } = now;
    if (house.id === at.house && floor === at.floor && house.x === stood.house.x && house.z === stood.house.z && house.facing === stood.house.facing) return;
    const p = moveAlong(stood.house, house, at, yaw);
    this.#walker.put({ x: p.x, z: p.z, house: house.id, floor }, p.yaw, pitch);
  }

  /** Where the camera from above is pointed, to notice when it moves away. */
  #lookedAt(): string {
    const focus = this.#focus;
    const place = focus.level === 'department' ? this.#floorsOf(focus.id)[0] : focus.level === 'person' ? this.#seatOf(focus.departmentId, focus.id) : null;
    return place ? [place.house.id, place.floor, place.house.x, place.house.z].join(' ') : '';
  }

  get #town(): string { return `${this.#facts?.snapshot.space}.${this.#facts?.layout}`; }
  where(): Stay | null { return this.#placed ? { town: this.#town, at: this.#walker.at, yaw: this.#walker.yaw, pitch: this.#walker.pitch } : null; }
  #settle(): void {
    const { stay } = this;
    const storeys = stay?.at.house ? this.#shells.get(stay.at.house)?.house.storeys.length ?? 0 : Infinity;
    this.#isBack = stay !== null && stay.town === this.#town && stay.at.floor < storeys;
    if (stay && this.#isBack) this.#walker.put(stay.at, stay.yaw, stay.pitch);
    else this.#walker.put({ ...this.#plan.start, house: null, floor: 0 }, this.#plan.start.yaw);
  }

  /** Reception, or the tower of the space you are in. Other towers are shut. */
  #isMine(house: House): boolean { return house.id === WELCOME.id || house.id === `tower:${this.#facts?.snapshot.space}`; }
  #lobby(): House | undefined { return this.#plan.houses.find((h) => this.#isMine(h) && h.storeys[0]?.kind === 'lobby'); }

  #department(id: string): Department | undefined { return this.#facts?.snapshot.departments.find((d) => d.id === id); }

  /** Buildings only ever grow while you watch, so nothing jumps when someone leaves. */
  #buildings({ snapshot, spaces, layout }: Facts): Building[] {
    const projects = byGroup(this.#order.map((id) => this.#department(id)!)).flatMap((g) => g.departments).map((d) => {
      const { id } = d;
      const now = count(d.agents);
      const most = this.#tallest.get(id) ?? now;
      const kept = { desks: Math.max(now.desks, most.desks), rest: Math.max(now.rest, most.rest), docks: Math.max(now.docks, most.docks) };
      this.#tallest.set(id, kept);
      return { id, name: d.name, ...kept };
    });
    if (layout === 'street') return [WELCOME, ...streetOf(projects)];
    return spaces.map((s) => (s.id === snapshot.space
      ? towerOf({ id: `tower:${s.id}`, name: s.name }, projects)
      : towerOf({ id: `tower:${s.id}`, name: s.name }, Array.from({ length: SHUT_STOREYS }, (_, i) => ({ id: '', name: String(i), desks: 0, rest: 0 }))) as Building));
  }

  #build(buildings: readonly Building[]): void {
    const town = planTown(buildings);
    this.#plan = this.#look.land === 'story' ? { ...town, garden: gardenOf(town.z0) } : town;
    const keep = new Set(this.#plan.houses.map((h) => h.id));
    let changed = false;
    for (const [id, old] of this.#shells) if (!keep.has(id)) { discard(old.shell.group); this.#shells.delete(id); changed = true; if (this.#open?.house === id) this.#close(); }
    for (const house of this.#plan.houses) {
      const key = JSON.stringify([house.name, house.storeys.map((s) => [s.project, this.#department(s.project ?? '')?.name]), house.x, house.z, house.index]);
      const old = this.#shells.get(house.id);
      if (old?.key === key) { this.#shells.set(house.id, { ...old, house }); continue; }
      if (this.#open?.house === house.id) this.#close();
      if (old) discard(old.shell.group);
      const shell = buildShell(house, []);
      this.#shells.set(house.id, { key, shell, house });
      this.#scene.add(shell.group);
      if (!old && this.#placed && !this.#facts?.still) { shell.group.scale.y = 0.001; this.#rising.set(shell.group, -RISE_STEP * [...this.#rising.values()].filter((t) => t <= 0).length); }
      changed = true;
    }
    const groundKey = JSON.stringify([this.#plan.streets.length, this.#plan.x1]);
    if (groundKey !== this.#groundKey) {
      this.#groundKey = groundKey;
      this.#ground.forEach(discard);
      const { back, front } = buildSkyline(this.#plan);
      front.visible = this.#onFoot;
      this.#foreground = front;
      const { group, posts } = buildStreets(this.#plan);
      this.#posts = posts;
      this.#ground = [group, back, front];
      this.#scene.add(...this.#ground);
      this.#garden?.dispose();
      this.#garden = this.#plan.garden ? new Garden(this.#plan.garden) : null;
      this.#ranges = this.#garden ? back : null;
      if (this.#garden) { this.#scene.add(this.#garden.group); back.traverse((o) => o.layers.enable(MIRRORED)); this.#paint(); }
      // The way of the tour belongs to the old edge of town.
      if (this.#film) this.events.onFilmEnd();
      this.#breeze?.dispose();
      this.#breeze = this.#look.land === 'story' ? new Breeze(this.#plan, this.#facts?.still ?? false) : null;
      if (this.#breeze) this.#scene.add(this.#breeze.group);
      this.#traffic?.dispose();
      this.#traffic = this.#look.traffic ? new Traffic(this.#plan) : null;
      if (this.#traffic) this.#scene.add(this.#traffic.group);
      changed = true;
    }
    this.#plan = { ...this.#plan, stands: [...this.#plan.stands, ...this.#posts, ...(this.#garden ? [...this.#garden.posts, ...gardenSolids(this.#garden.land)] : [])] };
    if (changed || !this.#garage) this.#parkAll();
    if (changed) this.#aimSun();
  }

  /** Bikes stand in front of doors, so they move when the houses do. Whoever is riding gets off first. */
  #parkAll(): void {
    this.#garage?.leave(this.#walker, this.#plan);
    this.#garage?.dispose();
    this.#garage = new Garage(this.#plan, (at) => groundAt(this.#plan, at));
    this.#scene.add(this.#garage.group);
    this.#folk?.dispose();
    this.#folk = new Townsfolk(this.#plan, () => stats.wake());
    this.#folk.talk(this.#talking);
    this.#scene.add(this.#folk.group);
  }

  /** New buildings come up out of the ground one after another. */
  readonly #rising = new Map<T.Group, number>();
  #raise(dt: number): void {
    if (this.#rising.size === 0) return;
    for (const [group, before] of this.#rising) {
      const t = before + dt / RISE_SECONDS;
      group.scale.y = Math.max(0.001, t < 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 3 * Math.cos(t * 5));
      if (t >= 1 || !group.parent) this.#rising.delete(group); else this.#rising.set(group, t);
    }
    this.#gl.shadowMap.needsUpdate = true;
    stats.wake();
  }

  #aimSun(): void {
    const { x0, x1, z1 } = this.#plan;
    const z0 = northOf(this.#plan);
    const reach = Math.hypot(x1 - x0, z1 - z0) / 2 + 6;
    const middle = new T.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
    this.#sun.target.position.copy(middle);
    this.#sun.position.copy(middle).addScaledVector(this.#from, 180);
    Object.assign(this.#sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 10, far: 360 });
    this.#sun.shadow.camera.updateProjectionMatrix();
    this.#gl.shadowMap.needsUpdate = true;
  }

  // ---- One open floor -----------------------------------------------------

  #floorsOf(project: string): { house: House; floor: number }[] {
    return this.#plan.houses.flatMap((house) => house.storeys.flatMap((s, floor) => (s.project === project && project ? [{ house, floor }] : [])));
  }
  #seatOf(project: string, id: string): { house: House; floor: number; seat: Seat } | null {
    const seat = this.#seats.get(project)?.get(id);
    const at = seat && this.#floorsOf(project)[seat.floor];
    return seat && at ? { ...at, seat } : null;
  }

  #enter(house: House, floor: number): void {
    if (this.#open?.house === house.id && this.#open.floor === floor) return;
    this.#close();
    const { shell } = this.#shells.get(house.id)!;
    const storey = house.storeys[floor]!;
    const built = buildFloor(house, floor, storey.kind === 'lobby' ? (house.id === WELCOME.id ? 'Welcome' : `Welcome to ${house.name}`) : this.#department(storey.project ?? '')?.name ?? '');
    shell.group.add(built.group);
    shell.storeys[floor]!.blinds.visible = false;
    const crowd = new Crowd(built.group, () => { stats.wake(); this.#retag(); });
    this.#open = { house: house.id, floor, built, crowd, cats: (isPlayful() ? [0, 1] : [0]).map((n) => new Cat(built.group, house.index * 7 + floor + n, solids(house, floor), () => stats.wake())) };
    this.#fill(this.#open);
    this.#cutAway();
    this.#lamps.forEach((lamp, i) => {
      const p = toWorld(house, { x: -6.6 + i * 6.6, z: 0 });
      lamp.position.set(p.x, KERB + floor * STOREY + CEILING - 0.95, p.z); // far enough from the ceiling to leave no white spot on it
      lamp.intensity = 8;
    });
  }

  #close(): void {
    if (!this.#open) return;
    const { house, floor, built, crowd, cats } = this.#open;
    this.#open = null;
    crowd.dispose();
    cats.forEach((cat) => cat.dispose());
    built.dispose();
    const storey = this.#shells.get(house)?.shell.storeys[floor];
    if (storey) storey.blinds.visible = true;
    this.#lamps.forEach((l) => { l.intensity = 0; });
    this.#cutAway();
    this.#retag();
  }

  #fill({ house, floor, crowd, built }: Open): void {
    const storey = this.#shells.get(house)?.house.storeys[floor];
    const d = storey?.project ? this.#department(storey.project) : undefined;
    const lobby = storey?.kind === 'lobby';
    const seats = lobby ? HOST_SEAT : this.#seats.get(storey?.project ?? '') ?? new Map<string, Seat>();
    if (d) built.board(d.agents);
    if (lobby) built.parcels(shelves(this.#facts?.snapshot.parcels ?? []).fresh.length);
    crowd.sync(lobby ? [HOST] : d?.agents ?? [], seats, storey?.part ?? 0, this.#facts?.still ?? false);
    const working = new Set((d?.agents ?? []).flatMap((a) => { const s = seats.get(a.id); return s?.zone === 'desk' && s.floor === storey?.part && a.state !== 'quiet' ? [s.index] : []; }));
    built.screens.forEach((screen, i) => lightScreen(screen, i, working.has(i)));
    this.#retag();
  }

  /** From above you look into the open floor, so the line around it would only be in the way. */
  #hideOpenBand(shell: Shell, open: number): void { shell.storeys.forEach((s, floor) => { if (s.band) s.band.visible = floor !== open; }); }

  /** From above, the open floor loses its ceiling and everything over it. On foot, buildings are whole. */
  #cutAway(): void {
    const open = this.#view === 'above' ? this.#open : null;
    if (this.#foreground) this.#foreground.visible = this.#onFoot;
    for (const [id, { shell }] of this.#shells) {
      const cut = open?.house === id ? open.floor : Infinity;
      shell.storeys.forEach((s, floor) => { s.group.visible = floor <= cut; });
      this.#hideOpenBand(shell, cut);
      shell.roof.visible = cut === Infinity;
    }
    if (this.#open) this.#open.built.ceiling.visible = !open;
    this.#gl.shadowMap.needsUpdate = true;
    stats.wake();
  }

  // ---- Where you are ------------------------------------------------------

  get #onFoot(): boolean { return this.#view !== 'above'; }
  /** Someone reading a panel or a page stands still. */
  get #mayWalk(): boolean { return this.#onFoot && !this.#dressing && this.#focus.level !== 'person' && !isPage(this.#focus); }

  setView(view: View): void {
    if (view === this.#view) return;
    const wasOnFoot = this.#onFoot;
    this.#view = view;
    if (view !== 'follow') this.#you.hide();
    if (view === 'above') this.#marker.show(0, null, 0, true);
    this.#walker.curves = view === 'follow';
    if (wasOnFoot && this.#onFoot) { this.#camera.fov = FOV[view]; this.#camera.updateProjectionMatrix(); stats.wake(); return; } // the same walk, seen from elsewhere
    this.#garage?.leave(this.#walker, this.#plan);
    this.#above.enabled = view === 'above';
    this.#walker.release();
    this.#camera.fov = FOV[view];
    this.#camera.near = view === 'above' ? NEAR.above : NEAR.foot;
    this.#camera.updateProjectionMatrix();
    this.events.onLift(null);
    if (view === 'above') this.#fly(false);
    else if (this.#focus.level !== 'building') this.#visit(this.#focus);
    this.#walker.enabled = this.#mayWalk;
    this.#cutAway();
    this.#retag();
  }

  /** This town was built again around someone who already stood somewhere: they are not sent anywhere. */
  #isBack = false;

  /** What your character looks like. While you change that, it stands still and faces you. */
  dress(me: Me | null, isDressing: boolean): void {
    if (me) void this.#you.choose(me);
    if (isDressing && !this.#dressing) {
      const { at, yaw, height } = this.#walker;
      this.#walker.release();
      this.#walker.turnTo({ yaw: You.roomyYaw(this.#plan, at, yaw, height), pitch: -0.02 });
    }
    this.#dressing = isDressing;
    this.#walker.enabled = this.#mayWalk;
    stats.wake();
  }

  /** Stops a walk that was going on. */
  halt(): void { this.#walker.release(); stats.wake(); }

  setFocus(focus: Focus): void {
    const mine = sameFocus(focus, this.#focus);
    this.#focus = focus;
    this.#walker.enabled = this.#mayWalk;
    if (!mine || focus.level === 'person' || isPage(focus)) this.#walker.release();
    if (!mine) { if (this.#view === 'above') this.#fly(true); else if (!this.#isBack) this.#visit(focus); }
    this.#isBack = false;
    this.#retag();
    stats.wake();
  }

  /** Tells the page where you walked, without being sent there again. */
  #tell(focus: Focus): void { if (!sameFocus(focus, this.#focus)) { this.#focus = focus; this.events.onPick(focus); } }

  /** Puts a walking visitor where they asked to be: at a door, or in front of a person. */
  #visit(focus: Focus): void {
    const { at } = this.#walker;
    if (focus.level === 'building') return;
    if (focus.level === 'place') {
      const spot = this.#spotFor(focus);
      if (!spot) return; // a page, not a spot in the city
      const lobby = this.#lobby();
      if (!lobby) return;
      const near = this.#reach();
      if (near?.kind === 'place' && near.id === focus.id) return; // already standing there
      if (at.house === lobby.id && at.floor === 0 && Math.hypot(at.x - spot.at.x, at.z - spot.at.z) < 2.5) return;
      this.#walker.put(spot.at, spot.face.yaw);
      return;
    }
    const floors = this.#floorsOf(focus.level === 'department' ? focus.id : focus.departmentId);
    const first = floors[0];
    if (!first) return;
    if (focus.level === 'department') {
      if (floors.some((f) => f.house.id === at.house && f.floor === at.floor)) return;
      if (first.floor > 0) { this.#rideTo(first.house, first.floor); return; }
      const p = doorstep(first.house);
      this.#walker.put({ x: p.x, z: p.z, house: null, floor: 0 }, p.yaw);
      return;
    }
    const found = this.#seatOf(focus.departmentId, focus.id);
    const spot = this.#spotFor(focus);
    if (!found || !spot) return;
    const person = this.#open?.crowd.people.get(focus.id);
    if (person && at.house === found.house.id && at.floor === found.floor && person.root.getWorldPosition(new T.Vector3()).distanceTo(this.#eyes) < REACH + 1.6) return;
    this.#walker.put(spot.at, spot.face.yaw, spot.face.pitch);
  }

  /** Where to stand, and look, to talk to someone or to see the shelf. */
  #spotFor(focus: Focus): { at: Place; face: Gaze } | null {
    if (focus.level === 'place') {
      const lobby = this.#lobby();
      if (!lobby || isPageRoom(focus.id)) return null;
      const aim = focus.id === 'reception' ? WELCOME_SPOT : SHELF;
      const [p, q] = [toWorld(lobby, { x: aim.x, z: aim.z + 3 }), toWorld(lobby, aim)];
      return { at: { ...p, house: lobby.id, floor: 0 }, face: { yaw: Math.atan2(q.x - p.x, q.z - p.z), pitch: -0.02 } };
    }
    const found = focus.level === 'person' ? this.#seatOf(focus.departmentId, focus.id) : null;
    const agent = this.#agent(focus);
    if (!found || !agent) return null;
    const spot = spotOf(found.seat, agent.state);
    // Across the desk, or a polite step away from anyone else.
    const away = spot.use === 'desk' ? 1.85 : spot.yaw > 1 && spot.use === 'front' ? 1.5 : 1.7;
    // Meet their eyes: people stand or sit, bots are small.
    const height = agent.level === 'bot' ? 0.75 : spot.use === 'desk' || spot.use === 'sofa' || spot.use === 'table' ? 1.2 : 1.5;
    const p = toWorld(found.house, { x: spot.x + Math.sin(spot.yaw) * away + (spot.use === 'desk' ? 0.45 : 0), z: spot.z + Math.cos(spot.yaw) * away });
    const q = toWorld(found.house, spot);
    return { at: { ...p, house: found.house.id, floor: found.floor }, face: { yaw: Math.atan2(q.x - p.x, q.z - p.z), pitch: Math.atan2(height - EYES, away) * 0.85 } };
  }

  #rideTo(house: House, floor: number): void {
    const p = toWorld(house, LIFT_EXIT);
    this.#walker.put({ ...p, house: house.id, floor }, worldYaw(house, LIFT_EXIT.yaw));
  }
  /** Called by the lift's buttons. */
  ride(floor: number): void {
    const house = this.#shells.get(this.#walker.at.house ?? '')?.house;
    if (house?.storeys[floor]) this.#rideTo(house, floor);
    this.canvas.focus();
  }

  use(): void {
    if (!this.#onFoot) return;
    if (this.#talking) { this.events.onFolk(this.#talking); return; } // the talk is open, so the key belongs to it
    const near = this.#reach();
    if (near?.kind === 'person') this.events.onPick({ level: 'person', id: near.id, departmentId: near.departmentId });
    if (near?.kind === 'place') this.events.onPick({ level: 'place', id: near.id });
    if (near?.kind === 'board') this.events.onBoard(near.id);
    if (near?.kind === 'lift') this.#openLift();
    if (near?.kind === 'folk') this.events.onFolk(near.id);
    if (near?.kind === 'thing') { if (near.id.startsWith('ride.')) this.#useRide(near.id); else this.#useThing(near.id); }
  }

  /** Whom you talk to in the street. */
  talkTo(id: string | null): void {
    const them = id && id !== this.#talking ? this.#folk?.where(id) : null;
    this.#talking = id;
    this.#folk?.talk(id);
    if (id) this.#walker.release();
    if (them) this.#walker.turnTo({ yaw: Math.atan2(them.x - this.#walker.at.x, them.z - this.#walker.at.z), pitch: -0.04 });
    stats.wake();
  }

  /** You eat where you stand, turned a little so you can see it from behind too. */
  eat(food: Food): void {
    if (!this.#onFoot || this.#garage?.riding) return;
    this.#walker.release();
    const { at, yaw } = this.#walker;
    const act = food === 'tea' ? 'drink' : 'eat';
    const thing: Thing = { id: 'meal', label: '', at, yaw, from: at, act, seconds: SNACK_SECONDS, isUpstairs: false, food };
    this.#break = { thing, house: at.house, floor: at.floor, left: thing.seconds, age: 0, near: 0, rest: { x: at.x, z: at.z, yaw: yaw + 2.1, act, food, eaten: 0 } };
    this.canvas.focus();
    stats.wake();
  }

  #useRide(id: string): void {
    if (this.#garage?.riding) this.#garage.leave(this.#walker, this.#plan); else this.#garage?.mount(id, this.#walker);
    stats.wake();
  }

  /** You sit down or have a coffee. Walking on ends it. */
  #useThing(id: string): void {
    const { house: at, floor } = this.#walker.at;
    const house = this.#shells.get(at ?? '')?.house;
    const thing = THINGS.find((t) => t.id === id);
    if (!house || !thing || this.#break) { this.#break = null; return; }
    const spot = toWorld(house, thing.at);
    const out = worldYaw(house, thing.yaw);
    this.#break = { thing, house: house.id, floor, left: thing.seconds, age: 0, near: 0, rest: { ...spot, yaw: out, act: thing.act, food: thing.food, eaten: 0 } };
    // From behind you look at yourself in the seat. With your own eyes you look out from it.
    const isSeat = thing.seconds === Infinity;
    const { x, z } = this.#walker.at;
    const yaw = !isSeat ? worldYaw(house, Math.PI / 2) : this.#view === 'walk' ? out : Math.atan2(spot.x - x, spot.z - z);
    this.#walker.go([], () => {}, { yaw, pitch: this.#view === 'walk' ? -0.05 : -0.12 });
    stats.wake();
  }

  /** Runs once a frame, after you were moved and before the camera is put behind you. */
  #rest(dt: number, still: boolean): void {
    const now = this.#break;
    const { at, speed, goal, height } = this.#walker;
    // You may still be slowing down from the way here.
    if (now) now.age += dt;
    if (now && ((now.age > SETTLE_SECONDS && Math.hypot(speed.x, speed.z) > 0.25) || goal || at.house !== now.house || at.floor !== now.floor || (now.left -= dt) < 0 || !this.#mayWalk || (this.#breakView !== this.#view && !now.thing.food))) this.#break = null;
    this.#breakView = this.#view;
    const own = this.#break;
    if (own?.thing.food) own.rest.eaten = 1 - own.left / own.thing.seconds;
    this.#cup.show(this.#view === 'walk' ? own?.thing.food ?? null : null, own?.rest.eaten);
    this.#cup.update(still ? 0 : dt);
    if (!own) return;
    stats.wake();
    own.near = still ? 1 : Math.min(1, own.near + dt / 0.5);
    if (this.#view === 'walk' && own.thing.seconds === Infinity) this.#camera.position.lerp(new T.Vector3(own.rest.x, height + SEATED_EYES, own.rest.z), own.near * own.near * (3 - 2 * own.near));
  }

  #peopleHere(house: House): Point[] {
    return this.#open?.house === house.id ? [...this.#open.crowd.people.values()].map((p) => toLocal(house, p.root.getWorldPosition(new T.Vector3()))) : [];
  }

  #openLift(): void {
    const { house, floor } = this.#walker.at;
    const storeys = this.#shells.get(house ?? '')?.house.storeys;
    if (!storeys) return;
    const stops = storeys.map((s, i) => ({ floor: i, name: s.kind === 'lobby' ? 'Lobby' : `${this.#department(s.project ?? '')?.name ?? 'Closed'}${s.part ? `, ${s.part + 1}` : ''}` }));
    this.#walker.release();
    this.events.onLift({ here: floor, stops });
  }

  #reach(): Near {
    if (this.#break) return { kind: 'thing', id: this.#break.thing.id, label: this.#break.thing.seconds === Infinity ? 'Stand up' : this.#break.thing.act === 'drink' ? 'Put the cup down' : 'Put it away' };
    if (this.#garage?.riding) return { kind: 'thing', ...this.#garage.near(this.#walker.at, this.#ahead)! };
    const open = this.#open;
    const { at } = this.#walker;
    const eye = this.#eyes;
    const ahead = this.#ahead;
    let best: { id: string; name: string; score: number } | null = null;
    if (open && open.house === at.house && open.floor === at.floor) {
      for (const p of open.crowd.people.values()) {
        const to = p.root.getWorldPosition(new T.Vector3()).setY(eye.y - 0.35).sub(eye);
        const far = to.length();
        const aim = to.normalize().dot(ahead);
        if (far < REACH && aim > 0.86 && (!best || aim > best.score)) best = { id: p.agent.id, name: p.agent.name, score: aim };
      }
    }
    const house = this.#shells.get(at.house ?? '')?.house;
    if (best) return best.id === HOST.id ? { kind: 'place', id: 'reception' } : { kind: 'person', id: best.id, name: best.name, departmentId: house!.storeys[at.floor]!.project! };
    if (house && house.storeys[at.floor]?.kind === 'lobby') {
      const p = toLocal(house, at);
      if (Math.abs(p.x - SHELF.x) < SHELF.w / 2 + 0.6 && p.z - SHELF.z < REACH) return { kind: 'place', id: 'deliveries' };
    }
    const project = house?.storeys[at.floor]?.project;
    if (house && project) {
      const p = toLocal(house, at);
      if (Math.abs(p.x - BOARD.x) < BOARD.w / 2 + 0.4 && p.z + HOUSE.d / 2 < BOARD_REACH) return { kind: 'board', id: project };
    }
    if (atLift(house, at)) return { kind: 'lift' };
    const thing = house && thingNear(toLocal(house, at), { x: ahead.x * house.facing, z: ahead.z * house.facing }, house.storeys[at.floor]?.kind === 'lobby', this.#peopleHere(house));
    if (thing) return { kind: 'thing', id: thing.id, label: thing.label };
    const folk = house ? null : this.#folk?.near(at, ahead);
    if (folk) return { kind: 'folk', id: folk.id, who: folk.who };
    const ride = house ? null : this.#garage?.near(at, ahead);
    return ride ? { kind: 'thing', ...ride } : null;
  }

  /** Looking from above: flies to the town, a floor or a person. */
  #fly(glide: boolean): void {
    const move = glide && !this.#facts?.still;
    this.#moved = false;
    const focus = this.#focus;
    const project = focus.level === 'department' ? focus.id : focus.level === 'person' ? focus.departmentId : null;
    const seat = focus.level === 'person' ? this.#seatOf(focus.departmentId, focus.id) : null;
    if (focus.level === 'place') { this.#flyToRoom(focus.id, move); return; }
    const place = seat ?? (project ? this.#floorsOf(project)[0] : null);
    if (!place) {
      this.#close();
      const { houses, streets, z0, z1 } = this.#plan;
      const free = Math.max(0.7, (this.#size.w - (this.#setupOpen && this.#size.w > 820 ? SETUP : 0)) / this.#size.h);
      const tall = Math.max(4, ...houses.map((h) => h.storeys.length * STOREY));
      const half = Math.max(24, ...houses.map((h) => Math.abs(h.x) + HOUSE.w / 2));
      const z = streets.reduce((n, s) => n + s.z, 0) / streets.length;
      const lens = Math.tan(T.MathUtils.degToRad(FOV.above / 2));
      const far = Math.max((half * 1.12) / lens / free, (tall * 0.86) / lens, ((z1 - z0) * 0.36) / lens, 78);
      void this.#above.setFocalOffset(0, 0, 0, move);
      void this.#above.setLookAt(far * (tall > half ? 0.45 : 0.16), tall * 0.42 + far * (tall > half ? 0.36 : 0.56), z + far * (tall > half ? 0.78 : 0.8), 0, tall * 0.5, z, move);
      return;
    }
    this.#enter(place.house, place.floor);
    this.#frame(place.house, place.floor, seat ? toWorld(place.house, spotOf(seat.seat, this.#agent(focus)!.state)) : null, move);
  }

  #flyToRoom(room: Room, move: boolean): void {
    if (isPageRoom(room)) return;
    const lobby = this.#lobby();
    if (!lobby) return;
    this.#enter(lobby, 0);
    this.#frame(lobby, 0, toWorld(lobby, room === 'reception' ? WELCOME_SPOT : { x: SHELF.x, z: SHELF.z + 0.4 }), move, room === 'reception' ? { far: 11, panel: false } : { far: 10, panel: true });
  }

  /** Puts one floor in the picture, or one person on it. */
  #frame(house: House, floor: number, seat: Point | null, move: boolean, close = { far: 7, panel: true }): void {
    // On a small screen the cards hang over the top instead of standing at the side.
    const small = this.#size.w <= 820;
    const wide = (this.#size.w - (small ? 0 : BRIEF)) / this.#size.h;
    const y = KERB + floor * STOREY;
    const at = seat ?? { x: house.x, z: house.z };
    const front = house.facing;
    const far = seat ? close.far : Math.max(25, 37 / Math.min(1.6, wide));
    // Keep the person or the floor in the part of the picture the card does not cover.
    const pixel = (2 * far * Math.tan(T.MathUtils.degToRad(FOV.above / 2))) / this.#size.h;
    const aside = small ? 0 : !seat ? -BRIEF / 2 : close.panel ? PANEL / 2 : 0;
    void this.#above.setFocalOffset(aside * pixel, seat && !close.panel && small ? -0.16 * this.#size.h * pixel : 0, 0, move);
    const pitch = seat ? 0.42 : 0.72;
    void this.#above.setLookAt(at.x + far * 0.34, y + far * pitch, at.z + front * far * Math.sqrt(1 - 0.34 ** 2 - pitch ** 2), at.x, y + (seat ? 0.9 : 0.4), at.z + (seat ? 0 : front * 0.6), move);
  }
  #agent(focus: Focus): Agent | undefined { return focus.level === 'person' ? this.#department(focus.departmentId)?.agents.find((a) => a.id === focus.id) : undefined; }

  // ---- Every frame --------------------------------------------------------

  frame(seconds: number, paused: boolean): void {
    const gap = Math.max(0, seconds - this.#last);
    const dt = Math.min(0.05, gap);
    this.#last = seconds;
    const still = this.#facts?.still ?? false;
    if (this.#film) stats.wake();
    else if (this.#onFoot) {
      this.#walker.isCalm = still;
      this.#walker.update(dt, this.#plan, this.#camera, still);
      this.#rest(dt, still);
      const seat = this.#garage?.update(dt, this.#walker) ?? null;
      this.#eyes.copy(this.#camera.position);
      this.#camera.getWorldDirection(this.#ahead);
      if (this.#view === 'follow') this.#you.follow(dt, this.#walker, this.#plan, this.#camera, { seat, isTalking: this.#focus.level === 'person' || this.#talking !== null, isDressing: this.#dressing, isSmall: this.#size.w <= 820, still, rest: this.#break?.rest ?? null });
      if (this.#walker.moving) stats.wake();
      this.#marker.show(dt, this.#walker.goal, this.#walker.goal && !this.#walker.at.house ? groundAt(this.#plan, this.#walker.goal) : this.#walker.height, still);
      if (this.#talking && (this.#walker.at.house || (this.#folk?.far(this.#talking, this.#walker.at) ?? Infinity) > TALKS_WITHIN)) this.events.onFolk(null);
      this.#whereAmI();
    } else if (this.#above.update(dt)) stats.wake();
    // The tour keeps real time even when a picture takes long.
    if (this.#film) this.#play(paused ? 0 : Math.min(0.25, gap));
    this.#dome.mesh.position.copy(this.#camera.position);
    // Haze belongs to the distance behind the town, not to the air between you and it.
    const back = this.#view === 'above' && !this.#film ? this.#above.distance : 0;
    Object.assign(this.#scene.fog as T.Fog, { near: this.#look.haze.near * (back ? 0.25 : 1) + back, far: this.#look.haze.far * (back ? 0.75 : 1) + back });
    this.#adapt(dt);
    this.#raise(dt);
    if (!paused) {
      this.#dome.update(dt);
      if (this.#garden && !still) this.#garden.update(!this.#isLight);
      this.#breeze?.update(dt, this.#onFoot && !this.#walker.at.house ? this.#eyes : null);
      this.#traffic?.update(dt, this.#onFoot ? this.#eyes : null);
      if (this.#clouds) this.#clouds.rotation.y += dt * 0.004;
      this.#tryReplay(seconds);
      if (this.#confetti.update(dt)) stats.wake();
    }
    this.#folk?.update(paused ? 0 : dt, this.#onFoot && !this.#walker.at.house ? this.#walker.at : null, this.#camera.position, !this.#onFoot, (p) => groundAt(this.#plan, p));
    this.#open?.crowd.update(paused ? 0 : dt, this.#onFoot ? this.#eyes : null);
    for (const cat of this.#open?.cats ?? []) cat.update(paused ? 0 : dt, this.#onFoot ? this.#eyes : null);
    this.#shadeAll();
    for (const t of this.#tagged) t.person.top(t.info.at);
    this.#makeRoom(dt, still);
    this.#camera.updateMatrixWorld();
    this.tags.place(this.#camera, this.#size.w, this.#size.h);
    this.#resized?.();
    this.#resized = null;
    this.#garden?.water.reflect(this.#gl, this.#scene, this.#camera, !this.#isLight);
    if (this.#shine && !this.#isLight) this.#shine.render(this.#gl, this.#scene, this.#camera, this.#look.bloom, this.#look.stars ? 'night' : this.#look.night ? 'evening' : 'day'); else this.#gl.render(this.#scene, this.#camera);
  }

  // ---- The slow tour ------------------------------------------------------

  /** One camera move through the calm town, from day to sunset. Afterwards you stand where you stood. */
  film(on: boolean): void {
    if (on === (this.#film !== null) || (on && !this.#plan.garden)) return;
    this.#film = on ? { film: new Film(this.#plan.garden!), seconds: 0 } : null;
    this.host.dataset.film = String(on);
    this.#walker.release();
    if (on) { this.#break = null; this.#cup.show(null); this.#marker.show(0, null, 0, true); }
    this.#walker.enabled = !on && this.#mayWalk;
    this.#above.enabled = !on && this.#view === 'above';
    this.#you.root.visible = this.#you.scarf.mesh.visible = !on && this.#view === 'follow';
    Object.assign(this.#camera, { fov: on ? FOV.film : FOV[this.#view], near: on || this.#view !== 'above' ? NEAR.foot : NEAR.above });
    this.#camera.updateProjectionMatrix();
    if (!on) { this.#turnLight(0); if (this.#view === 'above' && !this.#moved) this.#fly(false); }
    stats.wake();
  }

  #play(dt: number): void {
    const now = this.#film!;
    now.seconds += dt;
    const { at, look: to, dusk } = now.film.shot(now.seconds);
    this.#camera.position.copy(at);
    this.#camera.lookAt(to);
    this.#eyes.copy(at);
    if (!this.#look.night) this.#turnLight(dusk);
    if (now.seconds >= FILM_SECONDS) this.events.onFilmEnd();
  }

  /** From the light of now towards sunset: the sky, the sun, the mist and the water together. */
  #turnLight(dusk: number): void {
    // Shadows are drawn again only now and then, or they would cost every picture twice.
    const isStep = Math.floor(dusk * SUN_STEPS) !== Math.floor(this.#dusk * SUN_STEPS) || (dusk === 0 && this.#dusk !== 0);
    this.#dusk = dusk;
    this.#paint();
    if (isStep) this.#aimSun();
  }

  #paint(): void {
    const now = this.#look;
    const color = (of: (l: Look) => string): T.Color => new T.Color(of(now)).lerp(new T.Color(of(SUNDOWN)), this.#dusk);
    const sky = ([0, 1, 2] as const).map((i) => color((l) => l.sky[i]!)) as [T.Color, T.Color, T.Color];
    const [haze, light] = [color((l) => l.haze.color), color((l) => l.sun.color)];
    const power = T.MathUtils.lerp(now.sun.power, SUNDOWN.sun.power, this.#dusk);
    this.#from.set(...now.sun.from).normalize().lerp(new T.Vector3(...SUNDOWN.sun.from).normalize(), this.#dusk).normalize();
    this.#dome.paint?.(sky, this.#from, light);
    (this.#scene.fog as T.Fog | null)?.color.copy(haze);
    this.#sun.color.copy(light);
    this.#sun.intensity = power;
    this.#outdoors.sky.copy(color((l) => l.fill.sky));
    this.#outdoors.ground.copy(color((l) => l.fill.ground));
    if (!now.night) { this.#warmth.color.copy(this.#outdoors.sky); this.#warmth.groundColor.copy(this.#outdoors.ground); }
    if (this.#ranges) mistOver(this.#ranges, haze, new T.Color(now.night ? ROCK.night : ROCK.day).lerp(new T.Color('#8b6a80'), this.#dusk * 0.7));
    this.#garden?.paint({ sky: sky[0], low: sky[2], haze, sun: this.#from, light, power, isNight: now.night });
  }

  #setupOpen = false;
  /** The setup card stands on the left, so the city moves to the right. */
  leaveRoom(on: boolean): void {
    if (on === this.#setupOpen) return;
    this.#setupOpen = on;
    if (this.#placed && this.#view === 'above' && this.#focus.level === 'building') this.#fly(true);
    stats.wake();
  }

  /** On foot, whoever you talk to moves into the part of the picture the panel leaves free. */
  #makeRoom(dt: number, still: boolean): void {
    const goal = this.#size.w <= 820 ? 0 : this.#setupOpen ? -SETUP / 2 : this.#onFoot && this.#focus.level === 'person' ? PANEL / 2 : 0;
    if (Math.abs(goal - this.#aside) < 0.3 && this.#aside === goal) return;
    this.#aside = still || Math.abs(goal - this.#aside) < 0.5 ? goal : this.#aside + (goal - this.#aside) * Math.min(1, dt * 7);
    const { w, h } = this.#size;
    if (this.#aside === 0) this.#camera.clearViewOffset(); else this.#camera.setViewOffset(w, h, this.#aside, 0, w, h);
    stats.wake();
  }

  /** Finished work was accepted: paper in the air, right where you look, and whoever is free waves. */
  party(): void {
    if (this.#facts?.still) return;
    const at = this.#onFoot ? this.#eyes.clone().addScaledVector(this.#ahead, 2.6).add(new T.Vector3(0, -0.5, 0)) : this.#above.getTarget(new T.Vector3());
    this.#confetti.throw(at, this.#onFoot ? 1 : Math.max(1, this.#above.distance / 7));
    this.#open?.crowd.cheer();
    stats.wake();
  }

  /** Plays a hand-over again as soon as both people are in the room. */
  replay(project: string, from: string, to: string, kind: 'assigned' | 'reported'): void {
    this.#replay = { from, to, kind, until: this.#last + REPLAY_WAIT };
    const at = this.#seatOf(project, from);
    if (at && (this.#open?.house !== at.house.id || this.#open.floor !== at.floor)) {
      if (this.#view === 'above') { this.#enter(at.house, at.floor); this.#frame(at.house, at.floor, null, !this.#facts?.still); } else this.#rideTo(at.house, at.floor);
    }
    stats.wake();
  }
  #tryReplay(seconds: number): void {
    const r = this.#replay;
    if (r && (seconds > r.until || this.#open?.crowd.replay(r.from, r.to, r.kind))) this.#replay = null;
  }

  /** Eyes get used to a room: less sky light and warmer air indoors. */
  #adapt(dt: number): void {
    const goal = this.#film ? 0 : this.#onFoot ? Number(this.#walker.at.house !== null) : this.#open ? 0.55 : 0;
    this.#indoors += (goal - this.#indoors) * Math.min(1, dt * 3);
    const mix = (k: 'sky' | 'fill' | 'exposure'): number => T.MathUtils.lerp(T.MathUtils.lerp(this.#look.air.out[k], SUNDOWN.air.out[k], this.#dusk), this.#look.air.in[k], this.#indoors);
    this.#scene.environmentIntensity = mix('sky');
    this.#warmth.intensity = mix('fill');
    if (this.#look.night) { // ceiling lamps are warm, whatever colour the sky has
      this.#warmth.color.lerpColors(this.#outdoors.sky, LAMPLIGHT.sky, this.#indoors);
      this.#warmth.groundColor.lerpColors(this.#outdoors.ground, LAMPLIGHT.ground, this.#indoors);
    }
    this.#gl.toneMappingExposure = mix('exposure');
  }

  #whereAmI(): void {
    if (isPage(this.#focus)) { if (this.#near) { this.#near = ''; this.events.onNear(null); } return; }
    const { at } = this.#walker;
    const inside = this.#shells.get(at.house ?? '')?.house;
    if (inside) {
      if (inside.id.startsWith('tower:') && inside.id !== `tower:${this.#facts?.snapshot.space}`) { this.events.onSpace(inside.id.slice(6)); return; }
      this.#enter(inside, at.floor);
      const project = inside.storeys[at.floor]?.project;
      const staying = this.#focus.level === 'person' || (this.#focus.level === 'place' && inside.storeys[at.floor]?.kind === 'lobby');
      if (!staying) this.#tell(project ? { level: 'department', id: project } : { level: 'building' });
    } else {
      const door = this.#nearestDoor(at);
      if (door) this.#enter(door, 0); else this.#close();
      if (this.#focus.level === 'department' || this.#focus.level === 'place') this.#tell({ level: 'building' });
    }
    const near = this.#focus.level === 'person' ? null : this.#reach();
    const key = near ? `${near.kind}.${near.kind === 'lift' ? '' : near.id}${near.kind === 'thing' ? near.label : ''}` : '';
    if (key === this.#near) return;
    this.#near = key;
    this.events.onNear(near);
    if (near?.kind !== 'lift') this.events.onLift(null);
    this.#retag();
  }

  #nearestDoor(at: Point): House | null {
    const near = this.#plan.houses.map((h) => { const d = doorstep(h, 0); return { h, far: Math.hypot(d.x - at.x, d.z - at.z) }; }).filter((x) => x.far < PEEK && !isInside(x.h, at)).toSorted((a, b) => a.far - b.far)[0];
    return near?.h ?? null;
  }

  #shadeAll(): void {
    this.#shade.clear();
    const open = this.#open;
    const house = open && this.#shells.get(open.house)?.house;
    if (open && house) {
      const y = KERB + open.floor * STOREY + 0.03;
      const lobby = house.storeys[open.floor]!.kind === 'lobby';
      for (const [x, z, w, d] of lobby ? FURNITURE_SHADE.slice(DESK_SPOTS.length, -2) : FURNITURE_SHADE) { const p = toWorld(house, { x, z }); this.#shade.add(p.x, y, p.z, w, d); }
      for (const p of open.crowd.people.values()) { const q = toWorld(house, p.root.position); this.#shade.add(q.x, y + 0.004, q.z, 0.85, 0.85); }
      for (const cat of open.cats) { const c = toWorld(house, cat.root.position); this.#shade.add(c.x, y + 0.004, c.z, 0.45, 0.45); }
    }
    this.#garage?.shade((x, z, w, d) => this.#shade.add(x, groundAt(this.#plan, { x, z }) + 0.03, z, w, d));
    this.#folk?.shade((x, z, w, d) => this.#shade.add(x, groundAt(this.#plan, { x, z }) + 0.03, z, w, d));
    if (this.#you.shown && !this.#garage?.riding) { const { x, y, z } = this.#you.at; this.#shade.add(x, y + 0.034, z, 0.85, 0.85); }
    this.#shade.done();
  }

  // ---- Names and pointing -------------------------------------------------

  #tagged: { person: Figure; info: TagInfo }[] = [];

  /** Quiet by default: on foot only the person in front of you, from above the buildings, then who is at work. */
  #retag(): void {
    const list: TagInfo[] = [];
    this.#tagged = [];
    const { snapshot } = this.#facts ?? {};
    if (!snapshot) return;
    const focus = this.#focus;
    const open = this.#open;
    for (const person of open?.crowd.people.values() ?? []) {
      const { agent } = person;
      const chosen = (focus.level === 'person' && focus.id === agent.id) || this.#hover === agent.id;
      const wanted = this.#onFoot ? chosen || this.#near === `person.${agent.id}` || (agent === HOST && this.#near === 'place.reception') || agent.state === 'needs_you' : chosen || agent === HOST || (focus.level === 'department' && agent.rank !== 'helper' && agent.state !== 'finished') || agent.state === 'needs_you';
      if (!wanted) continue;
      const info: TagInfo = { id: agent.id, kind: 'person', text: agent.name, more: chosen ? agent.model : '', state: agent.state, at: new T.Vector3(), rank: chosen ? 0 : 1, label: agent === HOST ? `${agent.name}, reception` : `${agent.name}, ${agent.model || 'model unknown'}`, mustRead: chosen };
      this.#tagged.push({ person, info });
      list.push(info);
    }
    if (this.#view === 'above' && focus.level === 'building') {
      for (const house of this.#plan.houses) {
        const agents = house.storeys.flatMap((s) => (s.project ? this.#department(s.project)?.agents ?? [] : []));
        const need = agents.filter((a) => a.state === 'needs_you').length;
        const active = agents.filter(isActive).length;
        list.push({ id: `house:${house.id}`, kind: 'house', text: house.name, more: active ? `${active} active` : '', state: need ? 'needs_you' : active ? 'working' : '', at: new T.Vector3(house.x, KERB + house.storeys.length * STOREY + 1.6, house.z), rank: 1, mustRead: true, label: `${house.name}${need ? `, ${need} need you` : ''}${active ? `, ${activeText(agents)} active` : ''}` });
      }
      const over = this.#hover?.startsWith('floor:') ? JSON.parse(this.#hover.slice(6)) as { house: string; floor: number } : null;
      const house = over && this.#shells.get(over.house)?.house;
      const project = house?.storeys[over!.floor]?.project;
      if (house && project && house.id.startsWith('tower:')) list.push({ id: 'floor', kind: 'house', text: this.#department(project)?.name ?? '', more: '', state: '', at: new T.Vector3(house.x, KERB + (over!.floor + 0.5) * STOREY, house.z + (house.facing * HOUSE.d) / 2), rank: 0, mustRead: true, label: '' });
    }
    this.tags.sync(list);
  }

  #pickTag(info: TagInfo): void {
    if (info.kind === 'person') {
      const storey = this.#shells.get(this.#open?.house ?? '')?.house.storeys[this.#open?.floor ?? 0];
      this.#pickPerson(info.id, storey?.project);
      return;
    }
    const house = this.#plan.houses.find((h) => `house:${h.id}` === info.id);
    if (house) this.#pickHouse(house, Math.max(0, house.storeys.findIndex((s) => s.project)));
  }

  #pickPerson(id: string, project: string | null | undefined): void {
    if (id === HOST.id) this.events.onPick({ level: 'place', id: 'reception' });
    else if (project) this.events.onPick({ level: 'person', id, departmentId: project });
  }

  #pickHouse(house: House, floor: number): void {
    if (house.id.startsWith('tower:') && house.id !== `tower:${this.#facts?.snapshot.space}`) { this.events.onSpace(house.id.slice(6)); return; }
    const project = house.storeys[floor]?.project;
    if (project) this.events.onPick({ level: 'department', id: project });
    else if (house.storeys[floor]?.kind === 'lobby') this.events.onPick({ level: 'place', id: 'reception' });
  }

  #personAt(px: number, py: number): string | null {
    let best: string | null = null;
    let nearest = 1;
    const v = new T.Vector3();
    for (const p of this.#open?.crowd.people.values() ?? []) {
      const top = p.top(v).project(this.#camera).clone();
      if (top.z > 1) continue;
      const mid = p.root.getWorldPosition(v).add(new T.Vector3(0, 0.85, 0)).project(this.#camera);
      const x = (mid.x * 0.5 + 0.5) * this.#size.w; const y = (0.5 - mid.y * 0.5) * this.#size.h;
      const half = Math.max(14, Math.abs(top.y - mid.y) * this.#size.h * 0.5);
      const far = Math.max(Math.abs(px - x) / (half * 0.7), Math.abs(py - y) / half);
      if (far < nearest) { nearest = far; best = p.agent.id; }
    }
    return best;
  }

  /** Goes over to someone and starts talking. Someone who cannot be reached on foot is visited at once. */
  #walkToPerson(id: string, project: string | null | undefined): void {
    const focus: Focus | null = id === HOST.id ? { level: 'place', id: 'reception' } : project ? { level: 'person', id, departmentId: project } : null;
    const spot = focus && this.#spotFor(focus);
    if (!focus || !spot) return;
    const talk = (): void => this.events.onPick(focus);
    const { at } = this.#walker;
    const way = this.#mayWalk && Math.hypot(at.x - spot.at.x, at.z - spot.at.z) > 0.6 ? wayTo(this.#plan, at, spot.at) : [];
    if (way.length) this.#walker.go(way, talk, spot.face); else talk();
  }

  #walkToBoard({ house, project }: { house: House; project: string }): void {
    const read = (): void => this.events.onBoard(project);
    if (this.#reach()?.kind === 'board' || !this.#mayWalk) { read(); return; }
    const spot = toWorld(house, { x: BOARD.x, z: -HOUSE.d / 2 + BOARD_STAND });
    const way = wayTo(this.#plan, this.#walker.at, spot);
    if (way.length) this.#walker.go(way, read, { yaw: worldYaw(house, Math.PI), pitch: 0.05 }); else read();
  }

  /** They may have walked on in the meantime, so you catch up with them. */
  #walkToFolk(id: string, to: Point, tries = 3): void {
    const { at } = this.#walker;
    const way = Math.hypot(to.x - at.x, to.z - at.z) > 0.6 ? wayTo(this.#plan, at, to) : [];
    const arrive = (): void => {
      if (!this.#folk) return;
      if (this.#folk.far(id, this.#walker.at) < TALKS_WITHIN) { this.events.onFolk(id); return; }
      const next = this.#folk.beside(id, this.#walker.at);
      if (tries > 0 && next) this.#walkToFolk(id, next, tries - 1);
    };
    if (way.length) this.#walker.go(way, arrive); else arrive();
  }

  /** Click where you want to be: the ground, a door, a floor of a building, the lift or the shelf. */
  #walkTo(px: number, py: number): void {
    const { at, height } = this.#walker;
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2((px / this.#size.w) * 2 - 1, 1 - (py / this.#size.h) * 2), this.#camera);
    const { origin, direction } = ray.ray;
    const slope = at.house ? null : this.#hillUnder(ray.ray);
    const far = slope ?? (direction.y < -0.01 ? (height - origin.y) / direction.y : Infinity);
    const ground = far < Infinity ? ray.ray.at(far, new T.Vector3()) : null;
    const inside = this.#shells.get(at.house ?? '')?.house;
    const go = (to: Point, then?: () => void): void => { const way = wayTo(this.#plan, at, to); if (way.length) this.#walker.go(way, then); else this.#walker.release(); };
    if (inside) {
      const hits = (x: number, z: number, w: number, d: number, tall: number): boolean => {
        const [p, q] = [toWorld(inside, { x: x - w / 2, z: z - d / 2 }), toWorld(inside, { x: x + w / 2, z: z + d / 2 })];
        const hit = ray.ray.intersectBox(new T.Box3(new T.Vector3(Math.min(p.x, q.x), height, Math.min(p.z, q.z)), new T.Vector3(Math.max(p.x, q.x), height + tall, Math.max(p.z, q.z))), new T.Vector3());
        return hit !== null && hit.distanceTo(origin) < far + 0.3;
      };
      if (inside.storeys.length > 1 && hits(LIFT.x, LIFT.z, LIFT.size, LIFT.size, CEILING)) { go(toWorld(inside, LIFT_EXIT), () => this.#openLift()); return; }
      if (inside.storeys[at.floor]?.kind === 'lobby' && hits(SHELF.x, SHELF.z, SHELF.w, SHELF.d, 2.2)) { const spot = this.#spotFor({ level: 'place', id: 'deliveries' }); if (spot) go(spot.at, () => this.events.onPick({ level: 'place', id: 'deliveries' })); return; }
      const isLobby = inside.storeys[at.floor]?.kind === 'lobby';
      const thing = THINGS.find((t) => isFree(t, isLobby, this.#peopleHere(inside)) && (t.on ? hits(t.on.x, t.on.z, 0.7, 1.2, 1.4) : hits(t.at.x, t.at.z, 0.75, 0.75, 0.95)));
      if (thing) { go(toWorld(inside, thing.from), () => this.#useThing(thing.id)); return; }
      const aim = ground ?? ray.ray.at(HOUSE.d, new T.Vector3());
      go(isInside(inside, aim) ? aim : this.#throughDoor(inside, aim));
      return;
    }
    const hit = this.#houseAt(px, py);
    if (this.#walker.drive) { // what you ride drives there
      const to = hit && hit.far < far ? doorstep(hit.house, 2.5) : ground;
      if (to) { this.#walker.release(); this.#walker.drive.aim = { x: to.x, z: to.z }; }
      return;
    }
    const folk = this.#folk?.under(ray.ray, at);
    if (folk && Math.hypot(folk.at.x - at.x, folk.at.z - at.z) < FARTHEST) { this.#walkToFolk(folk.id, folk.at); return; }
    const ride = this.#garage?.under(ray.ray);
    const beside = ride && this.#garage!.beside(ride.id);
    if (ride && beside) { go(beside, () => { this.#garage?.mount(ride.id, this.#walker); }); return; }
    if (hit && hit.far < far) { this.#walkInto(hit.house, hit.floor, go); return; }
    // The sky is not a place, but it is a direction.
    const flat = Math.hypot(direction.x, direction.z) || 1;
    const aim = ground ?? { x: at.x + (direction.x / flat) * STROLL, z: at.z + (direction.z / flat) * STROLL };
    const { x0, x1, z1 } = this.#plan;
    go({ x: T.MathUtils.clamp(aim.x, Math.max(x0, at.x - FARTHEST), Math.min(x1, at.x + FARTHEST)), z: T.MathUtils.clamp(aim.z, Math.max(northOf(this.#plan), at.z - FARTHEST), Math.min(z1, at.z + FARTHEST)) });
  }

  /** How far along a look the hill or the bridge begins. */
  #hillUnder({ origin, direction }: T.Ray): number | null {
    if (!this.#plan.garden) return null;
    for (let t = 0.5; t < FARTHEST; t += 0.25) {
      const p = { x: origin.x + direction.x * t, z: origin.z + direction.z * t };
      if (origin.y + direction.y * t <= groundAt(this.#plan, p)) return t;
    }
    return null;
  }

  /** Outside through the open front door, or up to the wall in that direction. */
  #throughDoor(house: House, aim: Point): Point {
    const [from, to] = [toLocal(house, this.#eyes), toLocal(house, aim)];
    const front = HOUSE.d / 2;
    const across = from.x + (to.x - from.x) * ((front - from.z) / (to.z - from.z || 1e-6));
    if (this.#walker.at.floor === 0 && to.z > front && Math.abs(across) < DOOR.w / 2) return aim;
    const edge = { x: HOUSE.w / 2 - 0.9, z: front - 0.9 };
    return toWorld(house, { x: T.MathUtils.clamp(to.x, -edge.x, edge.x), z: T.MathUtils.clamp(to.z, -edge.z, edge.z) });
  }

  #walkInto(house: House, floor: number, go: (to: Point, then?: () => void) => void): void {
    if (house.id.startsWith('tower:') && !this.#isMine(house)) { go(doorstep(house, 2.5)); return; }
    if (floor > 0 && house.storeys.length > 1) go(toWorld(house, LIFT_EXIT), () => { if (this.#walker.at.house === house.id) this.ride(floor); });
    else go(toWorld(house, { x: 0, z: HOUSE.d / 2 - 2 }));
  }

  /** The project whose whiteboard is under the pointer. */
  #boardAt(px: number, py: number): { house: House; project: string } | null {
    const house = this.#open && this.#shells.get(this.#open.house)?.house;
    const project = house?.storeys[this.#open!.floor]?.project;
    if (!house || !project || (this.#onFoot && this.#walker.at.house !== house.id)) return null;
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2((px / this.#size.w) * 2 - 1, 1 - (py / this.#size.h) * 2), this.#camera);
    const y = KERB + this.#open!.floor * STOREY + BOARD.y;
    const [p, q] = [toWorld(house, { x: BOARD.x - BOARD.w / 2, z: -HOUSE.d / 2 + WALL_THICK }), toWorld(house, { x: BOARD.x + BOARD.w / 2, z: -HOUSE.d / 2 + WALL_THICK + 0.1 })];
    const box = new T.Box3(new T.Vector3(Math.min(p.x, q.x), y - BOARD.h / 2, Math.min(p.z, q.z)), new T.Vector3(Math.max(p.x, q.x), y + BOARD.h / 2, Math.max(p.z, q.z)));
    return ray.ray.intersectsBox(box) ? { house, project } : null;
  }

  #houseAt(px: number, py: number): { house: House; floor: number; far: number } | null {
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2((px / this.#size.w) * 2 - 1, 1 - (py / this.#size.h) * 2), this.#camera);
    const hit = new T.Vector3();
    let best: { house: House; floor: number; far: number } | null = null;
    for (const house of this.#plan.houses) {
      const tall = house.storeys.length * STOREY;
      const box = new T.Box3(new T.Vector3(house.x - HOUSE.w / 2, KERB, house.z - HOUSE.d / 2), new T.Vector3(house.x + HOUSE.w / 2, KERB + tall, house.z + HOUSE.d / 2));
      if (!ray.ray.intersectBox(box, hit)) continue;
      const far = hit.distanceTo(this.#camera.position);
      if (!best || far < best.far) best = { house, floor: Math.min(house.storeys.length - 1, Math.floor((hit.y - KERB) / STOREY)), far };
    }
    return best;
  }

  readonly #gone = new AbortController();

  #listen(el: HTMLCanvasElement): void {
    const { signal } = this.#gone;
    let down: { x: number; y: number } | null = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; stats.wake(); }, { signal });
    el.addEventListener('pointerup', (e) => {
      if (!down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const box = el.getBoundingClientRect();
      this.#click(e.clientX - box.left, e.clientY - box.top);
    }, { signal });
    el.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      const box = el.getBoundingClientRect();
      const [x, y] = [e.clientX - box.left, e.clientY - box.top];
      const who = this.#personAt(x, y);
      const house = who || this.#onFoot || this.#focus.level !== 'building' ? null : this.#houseAt(x, y);
      const hover = who ?? (house ? `floor:${JSON.stringify({ house: house.house.id, floor: house.floor })}` : null);
      el.style.cursor = hover || this.#boardAt(x, y) || (this.#onFoot && this.#mayWalk) ? 'pointer' : 'grab';
      if (hover !== this.#hover) { this.#hover = hover; this.#retag(); stats.wake(); }
    }, { signal });
    el.addEventListener('wheel', (e) => { if (this.#view === 'follow') { e.preventDefault(); this.#you.zoom(e.deltaY); stats.wake(); } }, { signal, passive: false });
    el.addEventListener('pointerleave', () => { if (this.#hover) { this.#hover = null; this.#retag(); } }, { signal });
  }

  #click(x: number, y: number): void {
    if (this.#dressing) return;
    const who = this.#personAt(x, y);
    const open = this.#open && this.#shells.get(this.#open.house)?.house.storeys[this.#open.floor];
    if (who && !this.#onFoot) { this.#pickPerson(who, open?.project); return; }
    if (this.#onFoot) {
      if (this.#focus.level === 'person' && !who) { this.events.onPick({ level: 'department', id: this.#focus.departmentId }); return; }
      this.events.onLift(null);
      const board = who ? null : this.#boardAt(x, y);
      if (who) this.#walkToPerson(who, open?.project); else if (board) this.#walkToBoard(board); else this.#walkTo(x, y);
      if (this.#walker.goal) this.events.onGo();
      stats.wake();
      return;
    }
    const board = this.#boardAt(x, y);
    if (board) { this.events.onBoard(board.project); return; }
    const hit = this.#houseAt(x, y);
    if (!hit) { if (this.#focus.level !== 'building') this.events.onPick({ level: 'building' }); return; }
    if (this.#focus.level === 'building') this.#pickHouse(hit.house, hit.floor);
  }

  dispose(): void {
    this.#close();
    this.#you.dispose();
    this.#marker.dispose();
    this.#confetti.dispose();
    this.#cup.dispose();
    this.#breeze?.dispose();
    this.#garden?.dispose();
    this.#shine?.dispose();
    this.#garage?.dispose();
    this.#folk?.dispose();
    this.#walker.dispose();
    this.#above.dispose();
    for (const { shell } of this.#shells.values()) discard(shell.group);
    this.#ground.forEach(discard);
    this.#traffic?.dispose();
    this.#shade.dispose();
    this.#sun.dispose();
    this.#reflections?.dispose();
    // Shared shapes and paints load again by themselves when the next town needs them.
    this.#scene.traverse((o) => {
      if (!(o instanceof T.Mesh || o instanceof T.Points)) return;
      (o.geometry as T.BufferGeometry).dispose();
      for (const m of [o.material].flat() as T.Material[]) { if (m instanceof T.MeshStandardMaterial || m instanceof T.MeshBasicMaterial) m.map?.dispose(); m.dispose(); }
    });
    this.tags.root.remove();
    this.#gone.abort();
    this.#gl.renderLists.dispose();
    this.#gl.domElement.remove();
  }
}
