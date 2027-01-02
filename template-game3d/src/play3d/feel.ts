import * as THREE from 'three';
import type { Cam } from './camera';
import type { Keys } from './keys';
import { own } from './own';
import { sfx } from './sound';
import type { Body, World } from './world';

type Thing = THREE.Object3D;
export interface BurstOptions { count?: number; color?: THREE.ColorRepresentation; speed?: number; life?: number; size?: number; gravity?: number; up?: number }
export interface HitOptions {
  /** Where the blow came from: the thing is thrown away from it. */
  from?: THREE.Vector3 | Thing;
  power?: number; lift?: number;
  /** How long it cannot act, in milliseconds. */
  stun?: number;
  /** One of many small blows: the flash and the knockback only. */
  quiet?: boolean;
}
export interface MoverOptions {
  speed?: number;
  /** How high a full jump goes, in metres. */
  jump?: number;
  /** Jumps in the air after the first. */
  airJumps?: number;
  /** How quickly it reaches its speed on the ground and in the air: 1 at once. */
  grip?: number; airGrip?: number;
  /** Do the jump and landing effects (squash, dust, sound). */
  effects?: boolean;
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const spring = (t: number) => 1 + Math.exp(-6 * t) * Math.cos(12 * t) * -1;

/**
 * The effects that make a game answer the player: the camera's shake, the pause on a blow,
 * sparks, rings, numbers that fly up, squash and stretch, knockback. One line each.
 */
export class Feel {
  /** The world is holding still on a blow. The kit does not call `update` meanwhile. */
  held = false;
  private holdFor = 0;
  private runs: { left: number; total: number; fn: (t: number) => void; done?: () => void }[] = [];
  private waits: { left: number; fn: () => void }[] = [];
  private bits: { mesh: THREE.Mesh; v: THREE.Vector3; life: number; total: number; gravity: number }[] = [];
  private floats: { thing: Thing; y: number; spin: number; rise: number; at: number }[] = [];
  private stunned = new WeakMap<Thing, number>();
  private clock = 0;
  private bitShape = new THREE.BoxGeometry(1, 1, 1);
  constructor(readonly scene: THREE.Scene, private world: World, private cam: Cam, private camera: THREE.PerspectiveCamera, private layer: HTMLElement) {}

  /** Shake the camera: 0.3 a tap, 1 an explosion. */
  shake(strength = 0.5, ms = 160): void { this.cam.shake(strength, ms); }
  /** A short push of the lens. */
  punch(amount = 0.08): void { this.cam.punch(amount); }
  /** Hold the world still for a moment: the weight of a blow. */
  stop(ms = 60): void { this.holdFor = Math.max(this.holdFor, ms / 1000); this.held = true; }
  /** A wash of colour over the whole picture: red when hurt, white on a big hit. */
  flash(color = '#ffffff', ms = 140, by = 0.45): void {
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;inset:0;background:${color};opacity:${by};pointer-events:none;transition:opacity ${ms}ms ease-out;`;
    this.layer.appendChild(el); requestAnimationFrame(() => { el.style.opacity = '0'; }); setTimeout(() => el.remove(), ms + 80);
  }
  /** Call `fn` later, in the game's time. It is forgotten when the stage ends. */
  after(ms: number, fn: () => void): void { this.waits.push({ left: ms / 1000, fn: own.later(fn) }); }
  /** Call `fn` every frame for a while with how far along it is, 0 to 1. */
  tween(ms: number, fn: (t: number) => void, done?: () => void): void { this.runs.push({ left: ms / 1000, total: ms / 1000, fn: own.later(fn), done: done ? own.later(done) : undefined }); }

  /** Sparks thrown from a place. */
  burst(at: THREE.Vector3, o: BurstOptions = {}): void {
    const n = o.count ?? 12, mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(o.color ?? '#ffffff'), transparent: true });
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(this.bitShape, mat), a = Math.random() * Math.PI * 2, s = (o.speed ?? 5) * (0.4 + Math.random() * 0.6);
      mesh.position.copy(at); mesh.scale.setScalar((o.size ?? 0.14) * (0.6 + Math.random() * 0.8)); mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      this.scene.add(mesh);
      const life = ((o.life ?? 520) / 1000) * (0.6 + Math.random() * 0.4);
      this.bits.push({ mesh, v: new THREE.Vector3(Math.cos(a) * s, (o.up ?? 4) * (0.3 + Math.random() * 0.7), Math.sin(a) * s), life, total: life, gravity: o.gravity ?? 14 });
    }
  }
  /** A puff at the feet: a jump, a landing, a turn. */
  dust(at: THREE.Vector3, color: THREE.ColorRepresentation = '#e9dcc9'): void { this.burst(at, { count: 6, color, speed: 2.2, up: 1.2, life: 380, size: 0.16, gravity: 2 }); }
  /** A ring that spreads on the ground from a place. */
  ring(at: THREE.Vector3, color: THREE.ColorRepresentation = '#ffffff', radius = 1.6, ms = 320): void {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 32), mat); mesh.rotation.x = -Math.PI / 2; mesh.position.copy(at); mesh.position.y += 0.06; this.scene.add(mesh);
    this.tween(ms, (t) => { mesh.scale.setScalar(0.2 + easeOut(t) * radius); mat.opacity = 1 - t; }, () => { mesh.removeFromParent(); mesh.geometry.dispose(); mat.dispose(); });
  }
  /** Words that rise from a place in the world and fade: '+50', 'Miss'. */
  pop(at: THREE.Vector3, text: string, color = '#ffffff', size = 40): void {
    const p = at.clone().project(this.camera); if (p.z > 1) return;
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;left:${(p.x * 0.5 + 0.5) * 100}%;top:${(-p.y * 0.5 + 0.5) * 100}%;transform:translate(-50%,-50%) scale(0.6);font-weight:800;font-size:${size / 10}cqh;color:${color};text-shadow:0 0.3cqh 0 rgba(0,0,0,0.5);pointer-events:none;transition:transform 620ms cubic-bezier(.2,1.2,.4,1),opacity 620ms ease-in;white-space:nowrap;`;
    el.textContent = text; this.layer.appendChild(el);
    requestAnimationFrame(() => { el.style.transform = 'translate(-50%,-260%) scale(1)'; el.style.opacity = '0'; }); setTimeout(() => el.remove(), 700);
  }
  /** Squash and stretch: `squash(hero, 1.25, 0.75)` on landing, `(0.8, 1.25)` on a jump. It springs back. */
  squash(thing: Thing, wide: number, tall: number, ms = 220): void {
    const base = (thing.userData.mxScale as THREE.Vector3 | undefined) ?? thing.scale.clone(); thing.userData.mxScale = base;
    this.tween(ms, (t) => { const k = 1 - spring(t); thing.scale.set(base.x * (1 + (wide - 1) * k), base.y * (1 + (tall - 1) * k), base.z * (1 + (wide - 1) * k)); }, () => thing.scale.copy(base));
  }
  /** Make a thing hover and turn where it is: a coin, a key, a heart. */
  float(thing: Thing, o: { rise?: number; spin?: number } = {}): void { this.floats.push({ thing, y: thing.position.y, spin: o.spin ?? 2, rise: o.rise ?? 0.18, at: Math.random() * 6 }); }
  /** Show a thing and hide it in turn for a while: it cannot be hurt just now. */
  blink(thing: Thing, ms = 900): void { this.tween(ms, (t) => { thing.visible = Math.floor(t * ms / 70) % 2 === 0; }, () => { thing.visible = true; }); }
  /** Turn a thing white (or another colour) for a moment. */
  tint(thing: Thing, color: THREE.ColorRepresentation = '#ffffff', ms = 110): void {
    const c = new THREE.Color(color), seen: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial][] = [];
    thing.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return; const was = m.material as THREE.MeshStandardMaterial; if (!('emissive' in was) || m.userData.mxTinted) return; const now = was.clone(); now.emissive = c; now.emissiveIntensity = 1.6; m.material = now; m.userData.mxTinted = true; seen.push([was, now]); });
    this.after(ms, () => { let i = 0; thing.traverse((o) => { const m = o as THREE.Mesh; if (!m.userData?.mxTinted) return; const pair = seen[i++]; if (pair) { m.material = pair[0]; pair[1].dispose(); } m.userData.mxTinted = false; }); });
  }
  /** A blow lands on a thing: it flashes white and is thrown back; unless `quiet`, the world holds still, a ring spreads and it sounds. */
  hit(thing: Thing, o: HitOptions = {}): void {
    this.tint(thing);
    const b = this.world.bodyOf(thing), from = o.from ? ('isObject3D' in o.from ? o.from.position : o.from) : null;
    if (b) {
      const away = from ? new THREE.Vector3(thing.position.x - from.x, 0, thing.position.z - from.z) : new THREE.Vector3(0, 0, 0);
      if (away.lengthSq() < 1e-6) away.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      away.normalize().multiplyScalar(o.power ?? 9); b.v.x = away.x; b.v.z = away.z; b.v.y = Math.max(b.v.y, o.lift ?? 5);
    }
    this.stunned.set(thing, this.clock + (o.stun ?? 320) / 1000);
    if (o.quiet) return;
    this.stop(60); this.ring(thing.position, '#ffffff', 1.2, 240); this.squash(thing, 1.25, 0.8, 200); sfx.hit();
  }
  /** Whether a thing is still thrown back from a blow: it should not steer itself meanwhile. */
  reeling(thing: Thing): boolean { return this.clock < (this.stunned.get(thing) ?? 0); }
  /** A thing is beaten: it bursts in its colour and is gone from the game. */
  beat(thing: Thing, color: THREE.ColorRepresentation = '#ffffff'): void {
    const at = thing.position.clone(); at.y += (this.world.bodyOf(thing)?.height ?? 0.6) / 2;
    this.burst(at, { color, count: 16 }); this.ring(thing.position, color); this.world.remove(thing);
  }
  /**
   * The sweep of a strike in front of a thing: draws the arc and returns the things of a group it reaches.
   * `reach` is how far, `wide` how wide in degrees.
   */
  slash<T extends Thing = Thing>(by: Thing, group: string, o: { reach?: number; wide?: number; color?: THREE.ColorRepresentation } = {}): T[] {
    const reach = o.reach ?? 2.2, wide = THREE.MathUtils.degToRad(o.wide ?? 120), facing = by.rotation.y;
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(o.color ?? '#ffffff'), transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(reach * 0.55, reach, 20, 1, -wide / 2, wide), mat), arc = new THREE.Group();
    // The ring is drawn round +x and laid flat; a thing faces +z when its turn is 0.
    ring.rotation.x = -Math.PI / 2; arc.add(ring); arc.rotation.y = facing - Math.PI / 2;
    arc.position.copy(by.position); arc.position.y += (this.world.bodyOf(by)?.height ?? 1.2) * 0.5; this.scene.add(arc);
    this.tween(170, (t) => { mat.opacity = 1 - t; arc.scale.setScalar(0.85 + t * 0.25); }, () => { arc.removeFromParent(); ring.geometry.dispose(); mat.dispose(); });
    const fx = Math.sin(facing), fz = Math.cos(facing);
    return this.world.group(group).all<T>().filter((t) => {
      const dx = t.position.x - by.position.x, dz = t.position.z - by.position.z, far = Math.hypot(dx, dz), r = this.world.bodyOf(t)?.radius ?? 0.4;
      if (far > reach + r || Math.abs(t.position.y - by.position.y) > 2) return false;
      return far < r + 0.3 || Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / far))) <= wide / 2;
    });
  }

  /** Called by the stage every frame. `real` is the time that passed, whether or not the world held still. */
  update(real: number): void {
    if (this.holdFor > 0) { this.holdFor -= real; if (this.holdFor <= 0) this.held = false; }
    this.clock += this.held ? 0 : real;
    for (const r of [...this.runs]) { r.left -= real; const t = Math.min(1, 1 - r.left / r.total); r.fn(t); if (r.left <= 0) { this.runs.splice(this.runs.indexOf(r), 1); r.done?.(); } }
    if (!this.held) for (const w of [...this.waits]) { w.left -= real; if (w.left <= 0) { this.waits.splice(this.waits.indexOf(w), 1); w.fn(); } }
    for (const b of [...this.bits]) {
      b.life -= real; b.v.y -= b.gravity * real; b.mesh.position.addScaledVector(b.v, real); b.mesh.rotation.x += real * 6;
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, b.life / b.total);
      if (b.life <= 0) { b.mesh.removeFromParent(); this.bits.splice(this.bits.indexOf(b), 1); }
    }
    for (const f of [...this.floats]) {
      if (!f.thing.parent) { this.floats.splice(this.floats.indexOf(f), 1); continue; }
      f.at += real; f.thing.position.y = f.y + Math.sin(f.at * 2.4) * f.rise; f.thing.rotation.y += f.spin * real;
    }
  }
}

/**
 * The player's movement on foot, seen from behind or from above: runs where the keys point as
 * the camera sees it, turns to face where it goes, jumps. It forgives: a jump still happens a
 * moment after walking off an edge, one pressed a moment early is remembered, and letting go
 * cuts it short. Do not write your own in its place.
 */
export class Mover {
  speed: number; jump: number; airJumps: number; grip: number; airGrip: number; effects: boolean;
  /** Which way it faces, in radians: the thing's turn. */
  facing = 0;
  /** What it is doing, for whoever draws it: its legs, its lean. */
  moving = false;
  private coyote = 0; private wanted = 0; private jumped = 0; private rising = false;
  private dir = new THREE.Vector3();
  readonly body: Body;
  constructor(readonly thing: THREE.Object3D, private world: World, private keys: Keys, private cam: Cam, private feel: Feel, o: MoverOptions = {}) {
    const b = world.bodyOf(thing); if (!b) throw new Error('Mover: give the thing a body first (world.body(thing))');
    this.body = b; this.speed = o.speed ?? 7; this.jump = o.jump ?? 2.4; this.airJumps = o.airJumps ?? 0; this.grip = o.grip ?? 0.25; this.airGrip = o.airGrip ?? 0.08; this.effects = o.effects ?? true;
    this.facing = thing.rotation.y;
  }
  /** Throw it upwards: a spring, a bounce off an enemy's head. `height` in metres. */
  launch(height: number): void { this.body.v.y = Math.sqrt(2 * this.world.gravity * this.body.gravity * height); this.rising = false; this.coyote = 0; }
  /** Call every frame from the player's part. `steer` false while it cannot be steered (thrown back, the run is over). */
  update(dt: number, steer = true): void {
    const b = this.body, k = this.keys;
    if (b.landed > 0) { this.jumped = 0; if (this.effects) { this.feel.squash(this.thing, 1.22, 0.8); this.feel.dust(this.thing.position); if (b.landed > 14) this.feel.shake(0.25); sfx.land(); } }
    this.coyote = b.floor ? 0.12 : Math.max(0, this.coyote - dt);
    if (b.floor) this.jumped = 0;
    if (k.pressed('jump')) this.wanted = 0.13; else this.wanted = Math.max(0, this.wanted - dt);
    const want = steer ? this.cam.steer(k.x, k.y, this.dir) : this.dir.set(0, 0, 0);
    const g = 1 - Math.pow(1 - (b.floor ? this.grip : this.airGrip), dt * 60);
    b.v.x += (want.x * this.speed - b.v.x) * g; b.v.z += (want.z * this.speed - b.v.z) * g;
    this.moving = want.lengthSq() > 0.01;
    if (this.moving) {
      const to = Math.atan2(want.x, want.z), off = Math.atan2(Math.sin(to - this.facing), Math.cos(to - this.facing));
      this.facing += off * (1 - Math.pow(0.0001, dt * 2)); this.thing.rotation.y = this.facing;
    }
    const grounded = this.coyote > 0;
    if (steer && this.wanted > 0 && (grounded || this.jumped < this.airJumps)) {
      if (!grounded) this.jumped++;
      b.v.y = Math.sqrt(2 * this.world.gravity * b.gravity * this.jump); this.wanted = 0; this.coyote = 0; this.rising = true;
      if (this.effects) { this.feel.squash(this.thing, 0.8, 1.22); this.feel.dust(this.thing.position); sfx.jump(); }
    }
    // Letting go of the key cuts the jump short.
    if (this.rising && b.v.y > 0 && !k.down('jump')) { b.v.y *= 0.5; this.rising = false; }
    if (b.v.y <= 0) this.rising = false;
  }
}

/** Steer a thing with a body towards a place on the ground at a speed, turning it to face there. For what chases, flees or patrols. */
export function steer(world: World, thing: THREE.Object3D, to: THREE.Vector3 | { x: number; z: number }, speed: number, dt: number, grip = 0.15): number {
  const b = world.bodyOf(thing); if (!b) return 0;
  const dx = to.x - thing.position.x, dz = to.z - thing.position.z, far = Math.hypot(dx, dz);
  const g = 1 - Math.pow(1 - grip, dt * 60), k = far > 0.05 ? speed / far : 0;
  b.v.x += (dx * k - b.v.x) * g; b.v.z += (dz * k - b.v.z) * g;
  if (far > 0.05) { const want = Math.atan2(dx, dz), off = Math.atan2(Math.sin(want - thing.rotation.y), Math.cos(want - thing.rotation.y)); thing.rotation.y += off * Math.min(1, dt * 8); }
  return far;
}
