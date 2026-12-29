import type { WebGLRenderer } from 'three';
import { useStore } from '../store.ts';

const LIGHT_FRAME_MS = 1000 / 30;
const WINDOW = 240;
const SLOW_FPS = 45;
const SLOW_FOR_MS = 4000;
const TRY_AGAIN_MS = 45_000;
const BUSY_LOAD = 1.15;
const REST_FRAMES = 30;

class Stats {
  readonly gaps: number[] = [];
  readonly work: number[] = [];
  calls = 0;
  triangles = 0;
  #rest = REST_FRAMES;

  /** Something changed: draw for a moment even while paused. */
  wake(): void { this.#rest = REST_FRAMES; }
  resting(): boolean { return this.#rest-- <= 0; }

  add(gap: number, work: number): void {
    this.gaps.push(gap); this.work.push(work);
    if (this.gaps.length > WINDOW) { this.gaps.shift(); this.work.shift(); }
  }

  report() {
    const sorted = this.gaps.toSorted((a, b) => a - b);
    const mean = sorted.reduce((n, g) => n + g, 0) / Math.max(1, sorted.length);
    const at = (q: number): number => sorted[Math.floor((sorted.length - 1) * q)] ?? 0;
    const cpu = this.work.reduce((n, g) => n + g, 0) / Math.max(1, this.work.length);
    return { fps: mean ? 1000 / mean : 0, p50: at(0.5), p95: at(0.95), p99: at(0.99), cpu, calls: this.calls, triangles: this.triangles, frames: sorted.length };
  }
}

export const stats = new Stats();
Object.assign(window, { diwanStats: () => stats.report() });

/** One loop for the whole scene. It caps, pauses and slows down in one place. */
export function startLoop(draw: (seconds: number) => void, gl: WebGLRenderer): () => void {
  let raf = 0;
  let last = performance.now();
  let slowSince = 0;
  let lightSince = 0;
  let average = 16;
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    const { light, paused, quality, snapshot, list } = useStore.getState();
    const gap = now - last;
    if (light && gap < LIGHT_FRAME_MS - 3) return;
    if (list || (paused && stats.resting())) { last = now; return; }
    last = now;
    const began = performance.now();
    gl.info.autoReset = false;
    gl.info.reset();
    draw(now / 1000);
    stats.calls = gl.info.render.calls;
    stats.triangles = gl.info.render.triangles;
    if (gap <= 0 || gap > 500) return; // the first frame, or the tab was hidden
    stats.add(gap, performance.now() - began);
    judge(now, gap, light, quality, snapshot ? snapshot.machine.load / snapshot.machine.cores : 0);
  };

  function judge(now: number, gap: number, light: boolean, quality: string, load: number): void {
    const { set } = useStore.getState();
    if (quality !== 'auto') { if (light !== (quality === 'light')) set({ light: quality === 'light' }); return; }
    if (light) {
      if (now - lightSince > TRY_AGAIN_MS && load < BUSY_LOAD * 0.8) set({ light: false });
      slowSince = 0;
      return;
    }
    average += (gap - average) * 0.04;
    const struggling = average > 1000 / SLOW_FPS || load > BUSY_LOAD;
    if (!struggling) { slowSince = 0; return; }
    slowSince ||= now;
    if (now - slowSince > SLOW_FOR_MS) { lightSince = now; slowSince = 0; average = 16; set({ light: true }); }
  }

  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
