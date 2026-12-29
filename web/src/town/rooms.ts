import * as T from 'three';
import type { Look } from './looks.ts';
import { CEILING_LOW, DESK, DESKS, HOUSE, RECEPTION, SHELF, STOREY, WALL_THICK } from './plan.ts';

/**
 * What you see through a window without building the room: the shader follows your eye to the wall, floor or ceiling behind it.
 * A house shows its own open office. The city around it shows many small rooms.
 */
export const ROOMS = ['litRooms', 'quietRooms', 'litHall', 'quietHall', 'cityRooms'] as const;
export type RoomsName = (typeof ROOMS)[number];
export const isRooms = (name: string): name is RoomsName => (ROOMS as readonly string[]).includes(name);

const VERTEX = `
  varying vec3 at; varying vec3 eye; varying vec3 out_;
  #include <fog_pars_vertex>
  void main() {
    at = position; out_ = normal;
    eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const SHARED = `
  uniform vec3 wallColor; uniform vec3 accent; uniform vec3 floorColor; uniform vec3 deskColor; uniform vec3 lampColor; uniform vec3 daylight;
  uniform float glow; uniform float gain;
  varying vec3 at; varying vec3 eye; varying vec3 out_;
  #include <fog_pars_fragment>
  float box(vec2 p, vec2 middle, vec2 halfSize, float soft) { vec2 d = abs(p - middle) - halfSize; return 1.0 - smoothstep(-soft, soft, max(d.x, d.y)); }
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }`;

const END = `
    gl_FragColor = vec4(c * gain, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

const spread = (values: readonly number[]): string => [...new Set(values)].map((v) => v.toFixed(2)).join(', ');
const DESK_X = [...new Set(DESKS.map((d) => d.x))];
const DESK_Z = [...new Set(DESKS.map((d) => d.z))];

/** One open floor, as wide as the house, with its desks when it is an office. */
const HOUSE_ROOM = `${SHARED}
  uniform float hasDesks;
  const vec3 HALF = vec3(${(HOUSE.w / 2 - WALL_THICK).toFixed(2)}, ${CEILING_LOW.toFixed(2)}, ${(HOUSE.d / 2 - WALL_THICK).toFixed(2)});
  void main() {
    vec3 d = normalize(at - eye);
    vec3 p = vec3(at.x, mod(at.y, ${STOREY.toFixed(2)}), at.z);
    vec3 way = (vec3(d.x > 0.0 ? HALF.x : -HALF.x, d.y > 0.0 ? HALF.y : 0.0, d.z > 0.0 ? HALF.z : -HALF.z) - p) / (d + vec3(1e-5));
    float far = min(way.x, min(way.y, way.z));
    vec3 q = p + d * far;
    vec3 c;
    float light = 0.45 + 0.55 * glow;
    if (far == way.y && d.y > 0.0) {
      float lamp = 0.0;
      for (int i = 0; i < 5; i++) for (int k = 0; k < 4; k++) lamp = max(lamp, box(q.xz, vec2(-8.0 + float(i) * 4.0, -5.0 + float(k) * 3.4), vec2(0.62, 0.18), 0.03));
      c = mix(vec3(0.86) * light, lampColor * (0.5 + 1.6 * glow), lamp);
    } else if (far == way.y) c = floorColor * light * (0.9 + 0.1 * step(0.5, fract(q.x * 1.8)));
    else {
      bool isBack = far == way.z && d.z < 0.0;
      c = (isBack ? accent : wallColor) * light * (0.72 + 0.28 * smoothstep(0.0, 1.4, q.y));
      if (far == way.x) { float w = 0.0; for (int i = 0; i < 4; i++) w = max(w, box(vec2(q.z, q.y), vec2(-5.4 + float(i) * 3.6, 1.87), vec2(1.15, 0.88), 0.03)); c = mix(c, daylight, w); }
      if (isBack && hasDesks > 0.5) c = mix(c, wallColor * light, box(q.xy, vec2(6.1, 1.85), vec2(1.75, 0.72), 0.02));
      c *= 0.8 + 0.2 * smoothstep(0.0, 0.5, HALF.y - q.y);
    }
    c *= mix(0.72, 1.0, exp(-0.09 * far)); // deeper in, it is dimmer
    if (hasDesks > 0.5) {
      float xs[${DESK_X.length}] = float[](${spread(DESK_X)});
      float zs[${DESK_Z.length}] = float[](${spread(DESK_Z)});
      float near = far;
      float down = (${DESK.h.toFixed(2)} - p.y) / (d.y == 0.0 ? 1e-5 : d.y);
      if (down > 0.0 && down < near) {
        vec3 s = p + d * down; float on = 0.0;
        for (int i = 0; i < ${DESK_X.length}; i++) for (int k = 0; k < ${DESK_Z.length}; k++) on = max(on, box(s.xz, vec2(xs[i], zs[k]), vec2(${(DESK.w / 2).toFixed(2)}, ${(DESK.d / 2).toFixed(2)}), 0.02));
        if (on > 0.5) { c = deskColor * light; near = down; }
      }
      for (int k = 0; k < ${DESK_Z.length}; k++) {
        float t = (zs[k] - p.z) / (abs(d.z) < 1e-4 ? 1e-4 : d.z);
        if (t < 0.0 || t > near) continue;
        vec2 s = (p + d * t).xy;
        float legs = 0.0; float screen = 0.0;
        for (int i = 0; i < ${DESK_X.length}; i++) {
          legs = max(legs, max(box(s, vec2(xs[i] - 0.55, 0.36), vec2(0.2, 0.36), 0.015), box(s, vec2(xs[i] + 0.76, 0.36), vec2(0.03, 0.36), 0.015)));
          screen = max(screen, box(s, vec2(xs[i], 1.12), vec2(0.33, 0.2), 0.015));
        }
        if (max(legs, screen) > 0.5) { c = legs > screen ? deskColor * 0.45 * light : vec3(0.05, 0.06, 0.08) + vec3(0.16, 0.24, 0.34) * glow; near = t; }
      }
    } else { // the counter and the shelf of a welcome hall
      float t = (${(RECEPTION.z + RECEPTION.d / 2).toFixed(2)} - p.z) / (abs(d.z) < 1e-4 ? 1e-4 : d.z);
      vec2 s = (p + d * t).xy;
      if (t > 0.0 && t < far && box(s, vec2(${RECEPTION.x.toFixed(2)}, 0.54), vec2(${(RECEPTION.w / 2).toFixed(2)}, 0.54), 0.015) > 0.5) c = deskColor * light * (0.75 + 0.35 * step(1.0, s.y));
      else if (far == way.z && d.z < 0.0) c = mix(c, deskColor * light * (0.55 + 0.45 * step(0.88, fract(q.y / 0.52))), box(q.xy, vec2(${SHELF.x.toFixed(2)}, 1.1), vec2(${(SHELF.w / 2).toFixed(2)}, 1.1), 0.015));
    }
${END}`;

/** Many small rooms behind one long band of glass, with blinds at different heights and the sky on the glass. */
const CITY_ROOMS = `${SHARED}
  uniform float isNight; uniform float mirror; uniform vec3 skyTop; uniform vec3 skyLow; uniform vec3 below; uniform vec3 frame;
  const vec3 ROOM = vec3(3.0, 3.4, 4.2);
  void main() {
    vec3 d = normalize(at - eye);
    bool isSide = abs(out_.x) > abs(out_.z);
    vec3 face = normalize(out_);
    float along = isSide ? at.z : at.x;
    vec3 s = vec3(along, at.y - 0.35, 0.0);
    vec3 cell = vec3(floor(s.xy / ROOM.xy), floor(dot(at, face)) + (isSide ? 71.0 : 0.0));
    vec3 p = vec3(mod(s.x, ROOM.x), mod(s.y, ROOM.y), 0.0);
    vec3 r = vec3(isSide ? d.z : d.x, d.y, max(-dot(d, face), 0.02));
    vec3 way = vec3((r.x > 0.0 ? ROOM.x - p.x : -p.x) / (abs(r.x) < 1e-4 ? 1e-4 : r.x), (r.y > 0.0 ? ROOM.y - p.y : -p.y) / (abs(r.y) < 1e-4 ? 1e-4 : r.y), ROOM.z / r.z);
    float far = min(way.x, min(way.y, way.z));
    vec3 q = p + r * far;
    float one = hash(cell); float two = hash(cell + 9.1);
    float isOn = isNight > 0.5 ? step(0.68, one) : 0.35 + 0.65 * step(0.6, one);
    vec3 paint = mix(wallColor, accent, step(0.72, two) * 0.8);
    float deep = 1.0 - 0.5 * q.z / ROOM.z;
    vec3 c = far == way.y ? (r.y > 0.0 ? mix(vec3(0.8), lampColor * 1.7, box(q.xz, vec2(1.5, 2.0), vec2(0.7, 0.18), 0.05)) : floorColor * 0.7) : paint * (far == way.z ? 0.75 : 0.6);
    c *= isOn * mix(deep, 1.0, isNight) * (isNight > 0.5 ? 1.0 : 0.55);
    // A blind pulled down some of the way.
    float drop = floor(two * 5.0) * 0.28;
    float blind = step(2.55 - drop, p.y);
    c = mix(c, wallColor * (isNight > 0.5 ? 0.12 + 0.75 * isOn : 0.62) * (0.88 + 0.12 * step(0.5, fract(p.y * 9.0))), blind * step(0.2, one));
    float edge = 1.0 - clamp(r.z, 0.0, 1.0);
    vec3 up = d - 2.0 * dot(d, face) * face;
    vec3 seen = mix(skyLow, skyTop, smoothstep(0.0, 0.55, up.y)) ;
    seen = mix(below, seen, smoothstep(-0.25, 0.05, up.y));
    c = mix(c, seen, min(1.0, mirror + 0.7 * edge * edge * edge) * (isNight > 0.5 ? 0.5 : 1.0));
    float bar = max(smoothstep(0.05, 0.03, min(p.x, ROOM.x - p.x)), smoothstep(0.035, 0.02, abs(p.x - ROOM.x * 0.5)));
    c = mix(c, frame, bar);
${END}`;

/** Light inside, before the camera's exposure: a lit room by day, one with the lamps off, and the same at night. */
const BRIGHT = { day: { lit: 0.62, quiet: 0.26, city: 0.7 }, night: { lit: 1.15, quiet: 0.13, city: 0.95 } } as const;

export function roomsMaterial(name: RoomsName, look: Look, paint: Readonly<Record<'wall' | 'accent' | 'floor' | 'desk' | 'frame', string>>): T.ShaderMaterial {
  const isCity = name === 'cityRooms';
  const isLit = name.startsWith('lit');
  const { night, sky, air } = look;
  const [top, , low] = sky === 'day' ? ['#5f93cc', '', '#d3dfe6'] as const : sky;
  const color = (hex: string): T.IUniform => ({ value: new T.Color(hex) });
  const power = BRIGHT[night ? 'night' : 'day'];
  return new T.ShaderMaterial({
    fog: true, vertexShader: VERTEX, fragmentShader: isCity ? CITY_ROOMS : HOUSE_ROOM,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      wallColor: color(paint.wall), accent: color(paint.accent), floorColor: color(paint.floor), deskColor: color(paint.desk), frame: color(paint.frame),
      lampColor: color('#fff1d6'), daylight: color(low), skyTop: color(top), skyLow: color(low),
      // Glass seen from above mirrors the street instead of the sky.
      below: { value: new T.Color(look.palette ? top : '#3a3f42').lerp(new T.Color(low), look.palette ? 0.35 : 0) },
      glow: { value: Number(isLit || isCity) }, gain: { value: power[isCity ? 'city' : isLit ? 'lit' : 'quiet'] / air.out.exposure },
      hasDesks: { value: Number(name.endsWith('Rooms')) }, isNight: { value: Number(night) },
      // In the painted looks the glass is mostly sky, which keeps their colours light.
      mirror: { value: look.palette ? 0.62 : 0.14 },
    },
  });
}
