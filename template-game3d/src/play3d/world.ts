import * as THREE from 'three';
import { own } from './own';

type Listener = (value: number, before: number) => void;

/** Numbers the parts share (score, lives, coins). They outlive a stage: the score shown on the end screen. */
export class Store {
  private values = new Map<string, number>();
  private listeners = new Map<string, Listener[]>();
  get(key: string, otherwise = 0): number { return this.values.get(key) ?? otherwise; }
  set(key: string, value: number): void {
    const before = this.get(key);
    this.values.set(key, value);
    if (before !== value) for (const fn of this.listeners.get(key) ?? []) fn(value, before);
  }
  add(key: string, by = 1): number { this.set(key, this.get(key) + by); return this.get(key); }
  /** Called at once with the value as it is, and on every change after. */
  on(key: string, fn: Listener): void { const heard = own.later(fn); this.listeners.set(key, [...(this.listeners.get(key) ?? []), heard]); heard(this.get(key), this.get(key)); }
  all(): Record<string, number> { return Object.fromEntries(this.values); }
  /** A new stage keeps the values and drops the listeners of the stage that ended. */
  quiet(): void { this.listeners.clear(); }
}

/** Something nothing passes through: a box that stands along the axes of the world. */
export interface Solid { box: THREE.Box3; of: THREE.Object3D | null; moving: boolean; moved: THREE.Vector3; on: boolean }

export interface BodyOptions {
  /** Half its width, in metres. */
  radius?: number;
  height?: number;
  /** How hard it falls, as a share of the world's gravity. 0 for a thing that flies. */
  gravity?: number;
  /** The ledge it walks up without a jump. */
  step?: number;
  /** false for a thing that passes through walls (a ghost, a shot that handles its own hits). */
  blocked?: boolean;
}

/**
 * What makes a thing fall, stand and stop at walls. A part sets `v` (metres a second) and the
 * kit moves the thing every frame; the thing's position is at its feet. Never set the
 * position of a thing with a body to move it: use `world.place`.
 */
export class Body {
  readonly v = new THREE.Vector3();
  radius: number; height: number; gravity: number; step: number; blocked: boolean;
  /** Standing on something. */
  floor = false;
  /** Stopped by a wall this frame. */
  wall = false;
  /** How fast it was falling when it landed this frame, or 0. */
  landed = 0;
  /** Seconds since it last stood on something. */
  air = 0;
  under: Solid | null = null;
  fallen = false;
  constructor(readonly thing: THREE.Object3D, o: BodyOptions = {}) {
    this.radius = o.radius ?? 0.4; this.height = o.height ?? 1.6; this.gravity = o.gravity ?? 1; this.step = o.step ?? 0.35; this.blocked = o.blocked ?? true;
  }
}

const bodies = new WeakMap<THREE.Object3D, Body>();
const EPS = 1e-4;

/** A named list of things (enemies, coins, shots) that every part that asks by that name shares. */
export class Group {
  private things = new Set<THREE.Object3D>();
  constructor(readonly name: string, private world: World) {}
  /** Put a thing in the group, and in the scene if it is nowhere yet. */
  add<T extends THREE.Object3D>(thing: T): T { this.things.add(thing); if (!thing.parent) this.world.scene.add(thing); return thing; }
  has(thing: THREE.Object3D): boolean { return this.things.has(thing); }
  drop(thing: THREE.Object3D): void { this.things.delete(thing); }
  get size(): number { return this.things.size; }
  all<T extends THREE.Object3D = THREE.Object3D>(): T[] { return [...this.things] as T[]; }
  each<T extends THREE.Object3D = THREE.Object3D>(fn: (thing: T) => void): void { for (const t of [...this.things]) fn(t as T); }
  /** The things within `reach` metres of a place, nearest first. */
  near<T extends THREE.Object3D = THREE.Object3D>(at: THREE.Vector3, reach: number): T[] {
    return ([...this.things] as T[]).filter((t) => t.position.distanceTo(at) <= reach).sort((a, b) => a.position.distanceTo(at) - b.position.distanceTo(at));
  }
}

/**
 * What the parts of a stage share, so that no part imports another: named groups of things,
 * what is solid, the ground, the player, the numbers, and words said between parts
 * (`world.say('hurt', 1)`, `world.hear('hurt', fn)`).
 */
export class World {
  readonly store: Store;
  /** The player's thing, set by the player's part. */
  player: THREE.Object3D | null = null;
  /** `play`, `won`, `over`, or a word of the game's own. Parts stop what they do when it is not `play`. */
  state = 'play';
  /** Set from the test bar of the workspace's preview: while it is true nothing may harm the player. */
  safe = false;
  /** Metres a second, every second. */
  gravity = 28;
  /** Whatever falls below this is said to have fallen: `world.hear('fell', (thing) => ...)`. */
  pit = -30;
  private groups = new Map<string, Group>();
  private solids: Solid[] = [];
  private moving: Body[] = [];
  private floorAt: ((x: number, z: number) => number) | null = null;
  private words = new Map<string, ((...args: never[]) => void)[]>();
  private touches: { a: THREE.Object3D; group: string; fn: (thing: THREE.Object3D) => void; reach: number | null }[] = [];
  constructor(readonly scene: THREE.Scene, store: Store) { this.store = store; }

  /** The same name gives the same group to every part. */
  group(name: string): Group {
    let g = this.groups.get(name);
    if (!g) { g = new Group(name, this); this.groups.set(name, g); }
    return g;
  }

  /**
   * The ground as a height at every place: `world.ground(() => 0)` for a flat floor,
   * a function of x and z for hills. Without one there is nothing under the solids.
   */
  ground(height: (x: number, z: number) => number): void { this.floorAt = height; }
  /** How high the ground is at a place, or far below where there is none. */
  groundAt(x: number, z: number): number { return this.floorAt ? this.floorAt(x, z) : -Infinity; }

  /**
   * Make a thing solid: nothing with a body passes through the box around it. The box stands
   * along the world's axes, so turn a wall by a quarter and not by a little. `moving` for a
   * platform or a door that a part moves: what stands on it is carried.
   */
  solid<T extends THREE.Object3D>(thing: T, o: { moving?: boolean } = {}): T {
    if (!thing.parent) this.scene.add(thing);
    thing.updateWorldMatrix(true, true);
    this.solids.push({ box: new THREE.Box3().setFromObject(thing), of: thing, moving: o.moving ?? false, moved: new THREE.Vector3(), on: true });
    return thing;
  }
  /** A solid box with nothing to see: an edge of the world, a wall of glass. */
  wall(min: [number, number, number], max: [number, number, number]): Solid {
    const s: Solid = { box: new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)), of: null, moving: false, moved: new THREE.Vector3(), on: true };
    this.solids.push(s); return s;
  }
  /** Stop a thing being solid (a door that opened, a crate that broke). */
  unsolid(thing: THREE.Object3D): void { this.solids = this.solids.filter((s) => s.of !== thing); }

  /** Give a thing a body: it falls, stands on the ground and on solids, and stops at walls. */
  body(thing: THREE.Object3D, o: BodyOptions = {}): Body {
    const b = new Body(thing, o); bodies.set(thing, b); this.moving.push(b);
    if (!thing.parent) this.scene.add(thing);
    return b;
  }
  bodyOf(thing: THREE.Object3D): Body | null { return bodies.get(thing) ?? null; }
  /** Put a thing with a body somewhere, standing still. */
  place(thing: THREE.Object3D, x: number, y: number, z: number): void { thing.position.set(x, y, z); const b = bodies.get(thing); if (b) { b.v.set(0, 0, 0); b.floor = false; b.under = null; } }
  /** Take a thing out of the game: out of the scene, its groups, its body. */
  remove(thing: THREE.Object3D): void {
    thing.removeFromParent();
    for (const g of this.groups.values()) g.drop(thing);
    this.moving = this.moving.filter((b) => b.thing !== thing); bodies.delete(thing);
    this.unsolid(thing);
    this.touches = this.touches.filter((t) => t.a !== thing);
  }

  /**
   * Call `fn` for each thing of a group that touches `a`, every frame it does. Two things
   * touch when their bodies overlap; a thing without a body is a ball of `reach` metres.
   */
  touch<T extends THREE.Object3D = THREE.Object3D>(a: THREE.Object3D, group: string, fn: (thing: T) => void, reach?: number): void {
    this.touches.push({ a, group, fn: own.later(fn) as (thing: THREE.Object3D) => void, reach: reach ?? null });
  }

  /** How far a ray goes before it meets something solid or the ground, up to `max`. */
  ray(from: THREE.Vector3, dir: THREE.Vector3, max: number): number {
    const ray = new THREE.Ray(from, dir.clone().normalize()), hit = new THREE.Vector3();
    let best = max;
    for (const s of this.solids) { if (s.on && ray.intersectBox(s.box, hit)) best = Math.min(best, hit.distanceTo(from)); }
    if (this.floorAt) {
      // The ground is walked along: hills are low and a few steps find it.
      const steps = 12;
      for (let i = 1; i <= steps; i++) { const d = (best * i) / steps, p = ray.at(d, hit); if (p.y < this.floorAt(p.x, p.z)) { best = Math.min(best, (best * (i - 1)) / steps); break; } }
    }
    return best;
  }
  /** Whether a straight line between two places is clear of solids. */
  sees(a: THREE.Vector3, b: THREE.Vector3): boolean { const d = b.clone().sub(a), far = d.length(); return far < EPS || this.ray(a, d, far) >= far - 0.01; }

  say(word: string, ...args: unknown[]): void { for (const fn of [...(this.words.get(word) ?? [])]) (fn as (...a: unknown[]) => void)(...args); }
  /** Called whenever the word is said, for as long as this run of the stage lasts. */
  hear(word: string, fn: (...args: never[]) => void): void { this.words.set(word, [...(this.words.get(word) ?? []), own.later(fn)]); }

  /** Where the things of every group are, for whoever watches the game from outside. */
  where(): Record<string, { x: number; y: number; z: number }[]> {
    const out: Record<string, { x: number; y: number; z: number }[]> = {};
    const r = (n: number) => Math.round(n * 100) / 100;
    for (const [name, g] of this.groups) out[name] = g.all().slice(0, 60).map((o) => ({ x: r(o.position.x), y: r(o.position.y), z: r(o.position.z) }));
    return out;
  }
  /** The solid boxes, for whoever watches the game from outside: [minX, minY, minZ, maxX, maxY, maxZ]. */
  boxes(): number[][] { const r = (n: number) => Math.round(n * 100) / 100; return this.solids.filter((s) => s.on).slice(0, 400).map((s) => [s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z].map(r)); }

  /** One frame of the world: platforms move, bodies fall and are stopped, touches are told. Called by the stage. */
  step(dt: number): void {
    const was = new THREE.Box3();
    for (const s of this.solids) {
      if (!s.moving || !s.of) { s.moved.set(0, 0, 0); continue; }
      was.copy(s.box); s.of.updateWorldMatrix(true, true); s.box.setFromObject(s.of);
      s.moved.copy(s.box.min).sub(was.min);
    }
    for (const b of [...this.moving]) this.move(b, dt);
    for (const t of [...this.touches]) {
      if (!t.a.parent) continue;
      const g = this.groups.get(t.group); if (!g) continue;
      for (const thing of g.all()) if (thing !== t.a && thing.parent && this.touching(t.a, thing, t.reach)) t.fn(thing);
    }
  }

  private touching(a: THREE.Object3D, b: THREE.Object3D, reach: number | null): boolean {
    const ba = bodies.get(a), bb = bodies.get(b);
    const ra = ba?.radius ?? 0.4, rb = bb?.radius ?? reach ?? 0.5, ha = ba?.height ?? ra * 2, hb = bb?.height ?? rb * 2;
    const dx = a.position.x - b.position.x, dz = a.position.z - b.position.z, r = ra + (reach !== null && bb ? Math.max(rb, reach) : rb);
    if (dx * dx + dz * dz > r * r) return false;
    // A thing without a body is placed by its middle, one with a body by its feet.
    const a0 = ba ? a.position.y : a.position.y - ha / 2, b0 = bb ? b.position.y : b.position.y - hb / 2;
    return a0 < b0 + hb && b0 < a0 + ha;
  }

  private move(b: Body, dt: number): void {
    const p = b.thing.position;
    b.landed = 0; b.wall = false;
    // Carried by what it stands on.
    if (b.under && b.under.moving) p.add(b.under.moved);
    if (b.gravity) b.v.y = Math.max(b.v.y - this.gravity * b.gravity * dt, -60);
    const fall = b.v.y;
    let dx = b.v.x * dt, dz = b.v.z * dt;
    const dy = b.v.y * dt;
    // In steps no longer than half its width, so that nothing fast goes through a thin wall.
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz), Math.abs(dy)) / Math.max(0.1, b.radius * 0.5)));
    let stood = false; b.under = null;
    for (let i = 0; i < n; i++) {
      if (b.blocked) {
        if (dx) { p.x += dx / n; if (this.pushOut(b, 0)) { b.v.x = 0; dx = 0; b.wall = true; } }
        if (dz) { p.z += dz / n; if (this.pushOut(b, 2)) { b.v.z = 0; dz = 0; b.wall = true; } }
      } else { p.x += dx / n; p.z += dz / n; }
      p.y += dy / n;
      if (b.blocked) {
        const hit = this.pushOut(b, 1);
        if (hit) { if (b.v.y <= 0 && hit.up) { stood = true; b.under = hit.solid; } b.v.y = 0; }
      }
      const g = b.blocked || b.gravity ? this.groundAt(p.x, p.z) : -Infinity;
      if (p.y <= g) { p.y = g; if (b.v.y < 0) b.v.y = 0; stood = true; }
    }
    // Keeps to the ground when walking down a slope or off a low step.
    if (!stood && b.floor && fall <= 0 && b.gravity) {
      const g = this.groundAt(p.x, p.z);
      if (p.y - g > 0 && p.y - g <= b.step) { p.y = g; b.v.y = 0; stood = true; }
    }
    if (stood && !b.floor && fall < -1) b.landed = -fall;
    b.floor = stood; b.air = stood ? 0 : b.air + dt;
    // Said once for each fall: a part that hears it puts the thing back with `place`.
    if (p.y < this.pit) { if (!b.fallen) { b.fallen = true; this.say('fell', b.thing); } } else b.fallen = false;
  }

  /** Move a body out of whatever solid it is in, along one axis. Says what it met. */
  private pushOut(b: Body, axis: 0 | 1 | 2): { solid: Solid; up: boolean } | null {
    const p = b.thing.position, r = b.radius;
    let met: { solid: Solid; up: boolean } | null = null;
    for (const s of this.solids) {
      if (!s.on) continue;
      const m = s.box.min, M = s.box.max;
      if (p.x + r <= m.x + EPS || p.x - r >= M.x - EPS || p.z + r <= m.z + EPS || p.z - r >= M.z - EPS || p.y + b.height <= m.y + EPS || p.y >= M.y - EPS) continue;
      if (axis === 1) {
        // From above it lands on top, from below it bumps its head.
        const up = p.y + b.height / 2 > (m.y + M.y) / 2;
        p.y = up ? M.y : m.y - b.height; met = { solid: s, up };
      } else {
        // A low ledge is walked up.
        const rise = M.y - p.y;
        if (b.floor && rise > 0 && rise <= b.step && this.free(b, M.y + EPS * 2)) { p.y = M.y; b.under = s; continue; }
        const mid = axis === 0 ? (m.x + M.x) / 2 : (m.z + M.z) / 2, at = axis === 0 ? p.x : p.z;
        const to = at < mid ? (axis === 0 ? m.x : m.z) - r : (axis === 0 ? M.x : M.z) + r;
        if (axis === 0) p.x = to; else p.z = to;
        met = { solid: s, up: false };
      }
    }
    return met;
  }
  /** Whether a body would fit where it is, at another height. */
  private free(b: Body, y: number): boolean {
    const p = b.thing.position, r = b.radius;
    return !this.solids.some((s) => s.on && p.x + r > s.box.min.x + EPS && p.x - r < s.box.max.x - EPS && p.z + r > s.box.min.z + EPS && p.z - r < s.box.max.z - EPS && y + b.height > s.box.min.y + EPS && y < s.box.max.y - EPS);
  }
}
