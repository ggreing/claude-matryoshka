import * as Phaser from 'phaser';
import type { Keys } from './keys';
import { sfx } from './sound';

type Sprite = Phaser.Types.Physics.Arcade.SpriteWithDynamicBody;
type Seen = Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;
const DOT = 'kit-dot', ARC = 'kit-arc';

export interface BurstOptions { count?: number; tint?: number; speed?: number; life?: number; size?: number; gravity?: number; angle?: [number, number] }
export interface HitOptions { /** Where the blow came from: the thing is thrown away from it. */ from: { x: number; y?: number }; power?: number; lift?: number; /** Milliseconds the thing cannot steer. */ stun?: number; /** Only the flash and the knockback: for a game where many small blows land every second, where a pause and a sound on each would be noise. */ quiet?: boolean }
export interface SlashOptions { reach?: number; height?: number; color?: number; ms?: number }

/**
 * What makes a game feel like one: the camera that leads, the pause on a hit, the knockback, the
 * dust, the numbers that fly up. A game without these plays like a spreadsheet. Every part gets
 * this as `c.feel`, and uses it for everything that happens: nothing in a game happens silently.
 */
export class Feel {
  private stopped = 0;
  private waddlers: { thing: Seen; degrees: number }[] = [];
  private look = { target: null as Seen | null, ahead: 0, lerp: 0.1, x: 0, y: 0, facing: () => 1 };
  constructor(readonly scene: Phaser.Scene) {
    if (!scene.textures.exists(DOT)) { const g = scene.make.graphics({}, false); g.fillStyle(0xffffff).fillCircle(8, 8, 8); g.generateTexture(DOT, 16, 16); g.destroy(); }
    if (!scene.textures.exists(ARC)) {
      // A crescent: a thick bright edge that thins to nothing at both ends, with a soft inside.
      const t = scene.textures.createCanvas(ARC, 128, 160); const p = t?.getContext();
      if (t && p) {
        const g = p.createRadialGradient(8, 80, 30, 8, 80, 112); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.62, 'rgba(255,255,255,.18)'); g.addColorStop(0.9, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        p.fillStyle = g; p.beginPath(); p.arc(8, 80, 112, -0.72, 0.72); p.arc(-26, 80, 96, 0.6, -0.6, true); p.closePath(); p.fill(); t.refresh();
      }
    }
  }

  // ---- the camera

  /**
   * The camera goes with a thing and looks ahead of it: `ahead` pixels in the direction it
   * faces, so the player sees where they are going, not where they have been. `facing` returns
   * -1 or 1. Call once, when the thing exists; set the camera's bounds to the level's size.
   */
  follow(target: Seen, options: { ahead?: number; lerp?: number; up?: number; facing?: () => number } = {}): void {
    const { ahead = 110, lerp = 0.1, up = 40, facing = () => 1 } = options;
    this.look = { target, ahead, lerp, x: 0, y: up, facing };
    this.scene.cameras.main.startFollow(target, true, lerp, lerp, 0, up);
  }
  /** A shake: 0.2 for a landing, 0.5 for a hit, 1 for an explosion. */
  shake(strength = 0.5, ms = 140): void { this.scene.cameras.main.shake(ms, 0.012 * strength); }
  flash(color = 0xffffff, ms = 110): void { this.scene.cameras.main.flash(ms, (color >> 16) & 255, (color >> 8) & 255, color & 255); }
  /** The picture jumps a little closer and settles: for a heavy blow, a pickup that matters, a win. */
  punch(amount = 0.04, ms = 160): void { const cam = this.scene.cameras.main; cam.zoom = 1 + amount; this.scene.tweens.add({ targets: cam, zoom: 1, duration: ms, ease: 'Quad.out' }); }
  /**
   * The world holds still for a moment (40 to 90 ms) on a blow that lands. It is what makes a
   * hit feel heavy. Effects started before the call still play.
   */
  stop(ms = 60): void {
    const until = this.scene.time.now + ms;
    if (until <= this.stopped) return;
    const fresh = this.stopped <= this.scene.time.now; this.stopped = until;
    if (!fresh) return;
    this.scene.physics.world.pause(); this.scene.anims.pauseAll();
    const wait = () => { if (this.scene.time.now >= this.stopped) { this.scene.physics.world.resume(); this.scene.anims.resumeAll(); } else this.scene.time.delayedCall(16, wait); };
    this.scene.time.delayedCall(ms, wait);
  }
  /** Is the world held still by `stop`? Movers do nothing meanwhile. */
  get held(): boolean { return this.scene.time.now < this.stopped; }

  // ---- things that fly off

  burst(x: number, y: number, o: BurstOptions = {}): void {
    const { count = 10, tint = 0xffffff, speed = 200, life = 420, size = 0.6, gravity = 500, angle = [0, 360] } = o;
    const e = this.scene.add.particles(x, y, DOT, { speed: { min: speed * 0.35, max: speed }, angle: { min: angle[0], max: angle[1] }, lifespan: { min: life * 0.5, max: life }, scale: { start: size, end: 0 }, gravityY: gravity, tint, emitting: false });
    e.setDepth(50); e.explode(count); this.scene.time.delayedCall(life + 80, () => e.destroy());
  }
  /** A puff at the feet: on a jump, a landing, a turn at speed, a dash. `dir` is the way the dust goes (-1, 0, 1). */
  dust(x: number, y: number, dir = 0, tint = 0xe9dcc9): void { this.burst(x, y, { count: 6, tint, speed: 90, life: 320, size: 0.5, gravity: -60, angle: dir === 0 ? [200, 340] : dir < 0 ? [180, 250] : [290, 360] }); }
  /** A ring that opens and fades: where something was picked up, where a blow landed. */
  ring(x: number, y: number, color = 0xffffff, radius = 46, ms = 260): void {
    const c = this.scene.add.circle(x, y, 6).setStrokeStyle(4, color).setDepth(50);
    this.scene.tweens.add({ targets: c, radius, alpha: 0, duration: ms, ease: 'Quad.out', onUpdate: () => c.setStrokeStyle(4 * c.alpha + 1, color, c.alpha), onComplete: () => c.destroy() });
  }
  /** Words or a number that rise and fade: `+50`, `-1`, `COMBO x3`. */
  pop(x: number, y: number, text: string, color = '#ffffff', size = 20): void {
    const t = this.scene.add.text(x, y, text, { fontFamily: 'ui-rounded, "Trebuchet MS", system-ui, sans-serif', fontStyle: 'bold', fontSize: `${size}px`, color, stroke: '#1d1b33', strokeThickness: 5 }).setOrigin(0.5).setDepth(60).setScale(0.4);
    this.scene.tweens.add({ targets: t, scale: 1, duration: 120, ease: 'Back.out' });
    this.scene.tweens.add({ targets: t, y: y - 44, alpha: 0, duration: 520, delay: 180, ease: 'Quad.in', onComplete: () => t.destroy() });
  }
  /** A fading copy of a thing where it is now. Call every few frames while it dashes or is thrown. */
  ghost(of: Seen, tint = 0xffffff, ms = 220): void {
    const g = this.scene.add.image(of.x, of.y, of.texture.key, of.frame.name).setFlipX(of.flipX).setScale(of.scaleX, of.scaleY).setTint(tint).setAlpha(0.5).setDepth(of.depth - 1);
    this.scene.tweens.add({ targets: g, alpha: 0, duration: ms, onComplete: () => g.destroy() });
  }

  // ---- what happens to a thing

  /** Squeeze and spring back: `squash(s, 1.25, 0.75)` on landing, `(0.8, 1.2)` on a jump. */
  squash(thing: Seen, sx: number, sy: number, ms = 150): void {
    // A body takes its size from its thing's scale. Squeezing the picture must not squeeze the
    // body, or the thing sinks into the ground and jumps out of it: the body is held as it was.
    const body = (thing as Partial<Sprite>).body as Phaser.Physics.Arcade.Body | undefined;
    let keep = thing.getData('kit-body') as { w: number; h: number; ox: number; oy: number } | undefined;
    if (body && !body.isCircle && !keep && 'sourceWidth' in body) { keep = { w: body.sourceWidth, h: body.sourceHeight, ox: body.offset.x, oy: body.offset.y }; thing.setData('kit-body', keep); }
    const hold = () => {
      if (!body || !keep || !thing.active) return;
      const fx = thing.scaleX || 1, fy = thing.scaleY || 1;
      body.setSize(keep.w / fx, keep.h / fy, false);
      body.setOffset((keep.ox + thing.width * thing.originX * (fx - 1)) / fx, (keep.oy + thing.height * thing.originY * (fy - 1)) / fy);
    };
    this.scene.tweens.killTweensOf(thing); thing.setScale(sx, sy); hold();
    this.scene.tweens.add({ targets: thing, scaleX: 1, scaleY: 1, duration: ms, ease: 'Back.out', onUpdate: hold, onComplete: hold });
  }
  /**
   * Life for a character that is one picture, with no walking frames (a sketch, an
   * illustration): it rocks from foot to foot as it moves, faster the faster it goes, and
   * stands still when it stops. Call once, when the thing exists.
   */
  waddle(thing: Seen, degrees = 7): void { this.waddlers.push({ thing, degrees }); }
  /** Flickers for as long as it cannot be hurt again. */
  blink(thing: Seen, ms = 900): void {
    this.scene.tweens.add({ targets: thing, alpha: 0.25, duration: 70, yoyo: true, repeat: Math.max(1, Math.round(ms / 140)), onComplete: () => thing.setAlpha(1) });
  }
  /**
   * A blow lands on a thing: it turns white for an instant, is thrown back from where the blow
   * came and up a little, and the world holds still. Use it for the player being hurt and for
   * an enemy being struck alike. It does not take the life: the part that owns the thing does.
   */
  hit(thing: Sprite, o: HitOptions): void {
    const { from, power = 260, lift = 300, stun = 220, quiet = false } = o;
    const away = thing.x >= from.x ? 1 : -1;
    thing.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL); this.scene.time.delayedCall(90, () => { if (thing.active) thing.clearTint().setTintMode(Phaser.TintModes.MULTIPLY); });
    if (thing.body && thing.body.moves !== false) {
      // Where things fall, it is thrown to the side and up. Seen from above, straight away from the blow.
      if (thing.body.allowGravity && this.scene.physics.world.gravity.y !== 0) thing.setVelocity(away * power, -lift);
      else { const v = new Phaser.Math.Vector2(thing.x - from.x, thing.y - (from.y ?? thing.y)); if (v.lengthSq() < 1) v.set(away, 0); v.normalize().scale(power); thing.setVelocity(v.x, v.y); }
    }
    thing.setData('stunned', this.scene.time.now + stun);
    if (quiet) return;
    this.squash(thing, 0.8, 1.2, 180); this.stop(55); this.ring(thing.x, thing.y, 0xffffff, 34, 200); sfx.hit();
  }
  /** Can the thing steer, or is it still reeling from `hit`? */
  reeling(thing: Seen): boolean { return this.scene.time.now < ((thing.getData('stunned') as number | undefined) ?? 0); }
  /**
   * A swing: a bright arc sweeps in front of `owner` and is gone. Returns the box it covers:
   * give it to `struck` to find what it reached.
   */
  slash(owner: Seen, dir: number, o: SlashOptions = {}): Phaser.Geom.Rectangle {
    const { reach = 70, height = 64, color = 0xfff1c1, ms = 130 } = o;
    const arc = this.scene.add.image(owner.x, owner.y, ARC).setOrigin(dir > 0 ? 0.06 : 0.94, 0.5).setTint(color).setDepth(owner.depth + 1).setFlipX(dir < 0).setScale(reach / 112, height / 140).setAngle(-dir * 55);
    this.scene.tweens.add({ targets: arc, angle: dir * 45, duration: ms, ease: 'Cubic.out' });
    this.scene.tweens.add({ targets: arc, alpha: 0, scaleX: (reach / 112) * 1.15, duration: ms * 0.7, delay: ms * 0.5, onComplete: () => arc.destroy() });
    sfx.swing();
    return new Phaser.Geom.Rectangle(dir > 0 ? owner.x : owner.x - reach, owner.y - height / 2, reach, height);
  }
  /** The living things of a group that a box reaches. */
  struck<T extends Seen>(area: Phaser.Geom.Rectangle, group: Phaser.GameObjects.Group): T[] {
    return (group.getChildren() as T[]).filter((o) => o.active && Phaser.Geom.Rectangle.Overlaps(area, o.getBounds()));
  }
  /** A thing is beaten: it bursts, swells and is gone. */
  beat(thing: Seen, tint = 0xffffff): void {
    this.burst(thing.x, thing.y, { count: 16, tint, speed: 260 }); this.ring(thing.x, thing.y, tint, 54);
    const body = (thing as Partial<Sprite>).body; if (body) body.enable = false;
    this.scene.tweens.add({ targets: thing, scaleX: 1.5, scaleY: 0.2, alpha: 0, duration: 160, ease: 'Quad.in', onComplete: () => thing.destroy() });
  }
  /** Puts a thing somewhere at rest. Never set `x` and `y` of a thing with a body: the body stays behind and the thing sinks into the ground. */
  place(thing: Sprite, x: number, y: number): void { thing.body.reset(x, y); thing.setData('stunned', 0); }

  /** The stage calls this every frame. */
  update(): void {
    if (this.waddlers.length > 0) {
      this.waddlers = this.waddlers.filter((w) => w.thing.active);
      for (const { thing, degrees } of this.waddlers) {
        const body = (thing as Partial<Sprite>).body, speed = body ? Math.min(1, Math.hypot(body.velocity.x, body.velocity.y) / 160) : 1;
        thing.setAngle(speed < 0.08 ? thing.angle * 0.8 : Math.sin(this.scene.time.now / 70) * degrees * speed);
      }
    }
    const l = this.look; if (!l.target || !l.target.active) return;
    l.x = Phaser.Math.Linear(l.x, -l.facing() * l.ahead, 0.04);
    this.scene.cameras.main.setFollowOffset(l.x, l.y);
  }
}

export interface RunnerOptions { speed?: number; jump?: number; /** 0 to 1: how fast it reaches speed on the ground and in the air. */ grip?: number; air?: number; coyote?: number; buffer?: number; /** Jumps allowed before landing: 2 is a double jump. */ jumps?: number }

/**
 * A thing that runs and jumps the way a good platformer's does: it reaches speed quickly, can
 * still jump a moment after walking off a ledge, remembers a jump pressed a moment early, jumps
 * lower when the key is let go, and squashes, puffs dust and sounds as it does. Make one in the
 * player's `create` and call `update(dt)` every frame.
 */
export class Runner {
  facing = 1;
  onFloor = false;
  private coyote = 0; private buffer = 0; private left = 0; private noCut = 0; private wasFloor = false; private fell = 0;
  private o: Required<RunnerOptions>;
  constructor(readonly thing: Sprite, private keys: Keys, private feel: Feel, options: RunnerOptions = {}) {
    this.o = { speed: 270, jump: 610, grip: 0.24, air: 0.1, coyote: 100, buffer: 120, jumps: 1, ...options };
  }
  /** Thrown up by a spring or a bounce off an enemy: the height is not cut when no key is held. */
  launch(velocity: number): void { this.thing.setVelocityY(-Math.abs(velocity)); this.noCut = this.thing.scene.time.now + 700; this.coyote = 0; }
  /** Steers the thing. `steer` false leaves the keys out: a cutscene, the end of a level. */
  update(dt: number, steer = true): void {
    const t = this.thing, b = t.body, ms = dt * 1000;
    if (this.feel.held) return;
    this.onFloor = b.blocked.down || b.touching.down;
    if (this.onFloor && !this.wasFloor) { if (this.fell > 260) { this.feel.squash(t, 1.22, 0.8); this.feel.dust(t.x, b.bottom); sfx.land(); if (this.fell > 700) this.feel.shake(0.2, 90); } this.left = this.o.jumps; }
    this.fell = this.onFloor ? 0 : Math.max(this.fell, b.velocity.y);
    this.wasFloor = this.onFloor;
    this.coyote = this.onFloor ? this.o.coyote : this.coyote - ms;
    const reeling = this.feel.reeling(t), want = steer && !reeling ? this.keys.x : 0;
    this.buffer = steer && this.keys.pressed('jump') ? this.o.buffer : this.buffer - ms;
    if (!reeling) {
      if (want !== 0 && want !== this.facing && this.onFloor && Math.abs(b.velocity.x) > this.o.speed * 0.7) this.feel.dust(t.x, b.bottom, -want);
      b.setVelocityX(Phaser.Math.Linear(b.velocity.x, want * this.o.speed, this.onFloor ? this.o.grip : this.o.air));
      if (want !== 0) { this.facing = want; t.setFlipX(want < 0); }
    }
    if (this.buffer > 0 && !reeling && (this.coyote > 0 || this.left > 0)) {
      if (this.coyote <= 0) { this.left--; this.feel.ring(t.x, b.bottom, 0xffffff, 26, 180); } else this.left = this.o.jumps - 1;
      b.setVelocityY(-this.o.jump); this.coyote = 0; this.buffer = 0;
      this.feel.squash(t, 0.8, 1.22); this.feel.dust(t.x, b.bottom); sfx.jump();
    }
    if (!this.keys.down('jump') && t.scene.time.now > this.noCut && b.velocity.y < -220) b.setVelocityY(b.velocity.y * 0.86);
  }
}

/** A thing steered in all four directions: a top-down hero, a ship. It leans into its turns by easing. */
export class Walker {
  facing = { x: 0, y: 1 };
  /** `speed` may be changed while the game runs: boots, mud, a dash. */
  constructor(readonly thing: Sprite, private keys: Keys, private feel: Feel, public speed = 220, private grip = 0.2) {}
  update(_dt: number, steer = true): void {
    if (this.feel.held) return;
    const b = this.thing.body, reeling = this.feel.reeling(this.thing);
    const v = new Phaser.Math.Vector2(steer && !reeling ? this.keys.x : 0, steer && !reeling ? this.keys.y : 0).normalize();
    if (reeling) return;
    b.setVelocity(Phaser.Math.Linear(b.velocity.x, v.x * this.speed, this.grip), Phaser.Math.Linear(b.velocity.y, v.y * this.speed, this.grip));
    if (v.lengthSq() > 0) { this.facing = { x: v.x, y: v.y }; if (v.x !== 0) this.thing.setFlipX(v.x < 0); }
  }
}
