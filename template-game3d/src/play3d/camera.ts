import * as THREE from 'three';
import type { Keys } from './keys';
import type { World } from './world';

export interface ChaseOptions {
  /** How far behind, in metres. */
  distance?: number;
  /** How far above the thing's feet the camera looks. */
  height?: number;
  /** How steeply it looks down, in degrees. */
  pitch?: number;
  /** How quickly it swings round behind a thing that walks away from it: 0 never, 1 a moment. */
  swing?: number;
  /** The side it starts on, in degrees: 0 looks along -z. */
  yaw?: number;
}
export interface AboveOptions { height?: number; back?: number; lead?: number }

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The camera. One part gives it a thing to keep in view (`cam.chase(player)` from behind,
 * `cam.above(player)` from over it, `cam.at(...)` standing still), and no other part moves it.
 * The player turns it with Q and E or by dragging; it comes closer when a wall is in between.
 */
export class Cam {
  /** Which way it looks, in radians round the up axis: 0 looks along -z. Movement is steered by this. */
  yaw = 0;
  private mode: 'chase' | 'above' | 'still' = 'still';
  private target: THREE.Object3D | null = null;
  private o = { distance: 7, height: 1.4, pitch: 22, swing: 0.5, back: 9, lead: 2 };
  private aim = new THREE.Vector3(); private started = false; private pitch = 0; private kick = 0; private shakeFor = 0; private shakeBy = 0; private baseFov: number;
  private drag: { x: number; y: number } | null = null; private off: () => void;
  constructor(readonly camera: THREE.PerspectiveCamera, private world: World, private keys: Keys, host: HTMLElement) {
    this.baseFov = camera.fov;
    const down = (e: PointerEvent) => { if (e.button === 0 && !document.documentElement.hasAttribute('data-mx-picking')) this.drag = { x: e.clientX, y: e.clientY }; };
    const move = (e: PointerEvent) => {
      if (!this.drag || this.mode !== 'chase') return;
      this.yaw = wrap(this.yaw - (e.clientX - this.drag.x) * 0.006); this.pitch = Math.max(-0.1, Math.min(1.2, this.pitch + (e.clientY - this.drag.y) * 0.004));
      this.drag = { x: e.clientX, y: e.clientY };
    };
    const up = () => { this.drag = null; };
    host.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    this.off = () => { host.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }
  /** Follow a thing from behind and above. */
  chase(target: THREE.Object3D, o: ChaseOptions = {}): void {
    this.mode = 'chase'; this.target = target; Object.assign(this.o, o);
    if (o.yaw !== undefined) this.yaw = THREE.MathUtils.degToRad(o.yaw);
    this.pitch = THREE.MathUtils.degToRad(this.o.pitch); this.started = false;
  }
  /** Look down on a thing from over it, always from the same side: for a game seen from above. */
  above(target: THREE.Object3D, o: AboveOptions = {}): void {
    this.mode = 'above'; this.target = target; this.o.height = o.height ?? 14; this.o.back = o.back ?? 9; this.o.lead = o.lead ?? 2; this.yaw = 0; this.started = false;
  }
  /** Stand still at one place and look at another: a title, a room seen from its corner. */
  at(from: [number, number, number], to: [number, number, number]): void {
    this.mode = 'still'; this.target = null; this.camera.position.set(...from); this.aim.set(...to); this.camera.lookAt(this.aim);
    this.yaw = Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
  }
  /** The direction on the ground that the keys mean: `keys.x` to the right of the view, `keys.y` towards it. */
  steer(x: number, y: number, into = new THREE.Vector3()): THREE.Vector3 {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    into.set(x * c + y * s, 0, y * c - x * s);
    return into.lengthSq() > 1 ? into.normalize() : into;
  }
  shake(strength = 0.5, ms = 160): void { this.shakeBy = Math.max(this.shakeBy, 0.25 * strength); this.shakeFor = Math.max(this.shakeFor, ms / 1000); }
  /** A short push of the lens: a big blow, a dash, a win. */
  punch(amount = 0.08): void { this.kick = Math.max(this.kick, amount); }

  /** Called by the stage every frame, after the parts. `real` is the time that passed whether or not the world held still. */
  update(real: number): void {
    const cam = this.camera, t = this.target;
    if (t && this.mode === 'chase') {
      this.yaw = wrap(this.yaw - this.keys.turn * 2.2 * real);
      // A thing that walks away to one side draws the camera round behind it.
      const b = this.world.bodyOf(t);
      if (b && this.o.swing > 0 && !this.drag && !this.keys.turn) {
        const speed = Math.hypot(b.v.x, b.v.z);
        if (speed > 1) { const heading = Math.atan2(-b.v.x, -b.v.z), off = wrap(heading - this.yaw); if (Math.abs(off) < 2.6) this.yaw = wrap(this.yaw + off * ease(this.o.swing * 1.6, real)); }
      }
      const look = new THREE.Vector3(t.position.x, t.position.y + this.o.height, t.position.z);
      if (!this.started) { this.aim.copy(look); this.started = true; } else this.aim.lerp(look, ease(10, real));
      const back = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
      // Nearer when a wall is between the camera and what it follows.
      const far = Math.max(1.2, this.world.ray(this.aim, back, this.o.distance + 0.4) - 0.4);
      cam.position.copy(this.aim).addScaledVector(back, Math.min(this.o.distance, far));
      cam.lookAt(this.aim);
    } else if (t && this.mode === 'above') {
      const b = this.world.bodyOf(t), look = new THREE.Vector3(t.position.x + (b ? b.v.x : 0) * 0.12 * this.o.lead, t.position.y, t.position.z + (b ? b.v.z : 0) * 0.12 * this.o.lead);
      if (!this.started) { this.aim.copy(look); this.started = true; } else this.aim.lerp(look, ease(6, real));
      cam.position.set(this.aim.x, this.aim.y + this.o.height, this.aim.z + this.o.back); cam.lookAt(this.aim);
    }
    if (this.shakeFor > 0) {
      this.shakeFor -= real; const k = this.shakeBy * Math.min(1, this.shakeFor * 8);
      cam.position.x += (Math.random() - 0.5) * k; cam.position.y += (Math.random() - 0.5) * k; cam.position.z += (Math.random() - 0.5) * k;
      if (this.shakeFor <= 0) this.shakeBy = 0;
    }
    this.kick *= Math.exp(-9 * real);
    const fov = this.baseFov * (1 + this.kick);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }
  destroy(): void { this.off(); }
}
