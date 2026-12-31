import Phaser from "phaser";
import { RigPart } from "../part.ts";
import {
  attachCanvasRig,
  type PhaserPart,
  type RigRenderStyle,
} from "./canvas.ts";
import type { WeaponGrip } from "../stages/grip.ts";
import type { ActorInput, ActorState } from "../stages/state.ts";
import type { WeaponTrail } from "../stages/trail.ts";
import type { ActorView } from "../view.ts";
import { clamp } from "../core.ts";
import { traitsOf } from "../definition.ts";

interface Echo {
  container: Phaser.GameObjects.Container;
  images: PhaserPart[];
  style: RigRenderStyle;
  born: number;
}

/** Stage 8 and the output side: owns every display object. Sprites are created
 *  once in a fixed order; nothing is allocated while animating. */
export class PhaserActorView implements ActorView {
  readonly container: Phaser.GameObjects.Container;
  readonly debug: Phaser.GameObjects.Graphics;
  readonly trail: Phaser.GameObjects.Graphics;
  readonly accents: Phaser.GameObjects.Graphics;
  /** Dash and blink afterimages. */
  readonly echoes: Echo[] = [];
  showBones = false;
  private echoAt = -999;
  private state: ActorState;
  private style: RigRenderStyle = { tintAlpha: 0.16 };
  /** `texture` is the atlas key whose frames the rig skin names. */
  constructor(
    scene: Phaser.Scene,
    state: ActorState,
    texture: string,
    depth: number,
    echoes: boolean,
  ) {
    this.state = state;
    const { rig, parts } = state;

    this.container = scene.add.container(0, 0).setDepth(depth);
    const drawn: PhaserPart[] = [];
    attachCanvasRig(this.container, () => drawn, rig.extent, this.style);
    this.trail = scene.add.graphics().setDepth(depth + 0.15);
    this.accents = scene.add.graphics().setDepth(depth - 0.1);
    this.debug = scene.add.graphics().setDepth(depth + 1);
    const atlas = scene.textures.get(texture);
    const add = (
      name: string,
      frame: string,
      w: number,
      h: number,
      originY = 0.5,
    ) => {
      if (!atlas?.has(frame)) {
        console.error(
          `[action-a] missing atlas frame "${frame}" in "${texture}"`,
        );
      }
      const part = new RigPart(scene.textures.getFrame(texture, frame))
        .setDisplaySize(w, h)
        .setOrigin(0.5, originY);
      drawn.push(part);
      parts.set(name, part);
    };
    // Draw order: skin behind the legs, the legs, then the rest by depth.
    for (const s of rig.skin.filter((s) => (s.depth ?? 0) < 0))
      add(s.bone, s.texture, s.width, s.height, s.originY);
    const leg = rig.legSkin;
    const legFrame = leg.legFrame ?? "leg";
    const shinFrame = leg.shinFrame ?? "limb";
    const jointFrame = leg.jointFrame ?? "joint";
    const bootFrame = leg.bootFrame ?? "boot";
    for (let i = 0; i < 2; i++) {
      add(`thigh${i}`, legFrame, leg.width, rig.leg * 1.3);
      add(`shin${i}`, shinFrame, leg.shin, rig.leg * 1.3);
      add(`knee${i}`, jointFrame, leg.knee, leg.knee);
      add(`ankle${i}`, jointFrame, leg.ankle, leg.ankle);
      add(`foot${i}`, bootFrame, leg.footWidth, leg.footHeight, 0.82);
    }
    for (const s of rig.skin
      .filter((s) => (s.depth ?? 0) >= 0)
      .sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0)))
      add(s.bone, s.texture, s.width, s.height, s.originY);
    if (echoes)
      for (let i = 0; i < 5; i++) {
        const container = scene.add
          .container(0, 0)
          .setDepth(depth - 0.2)
          .setVisible(false);
        const images = drawn.map((source) =>
          new RigPart(source.frame).setOrigin(source.originX, source.originY),
        );
        const echoStyle: RigRenderStyle = {
          tint: 0xb9e5d4,
          tintAlpha: 0.62,
        };
        attachCanvasRig(container, () => images, rig.extent, echoStyle);
        this.echoes.push({ container, images, style: echoStyle, born: -999 });
      }
  }
  reset() {
    this.echoAt = -999;
    for (const e of this.echoes) {
      e.born = -999;
      e.container.setVisible(false);
    }
  }
  setVisible(value: boolean) {
    this.container.setVisible(value);
    this.trail.setVisible(value);
    this.accents.setVisible(value);
    this.debug.setVisible(value && this.showBones);
    if (!value) this.echoes.forEach((e) => e.container.setVisible(false));
  }
  destroy() {
    this.container.destroy();
    this.trail.destroy();
    this.accents.destroy();
    this.debug.destroy();
    for (const e of this.echoes) e.container.destroy();
    this.echoes.length = 0;
  }
  /** Write the solved skeleton to its sprites and place the actor in the scene. */
  submit(input: ActorInput) {
    const { rig, world, parts } = this.state;
    for (const skin of rig.skin) {
      const t = world[skin.bone];
      parts
        .get(skin.bone)!
        .setPosition(t.x, t.y)
        .setDisplaySize(skin.width, skin.height)
        .setAlpha(t.alpha)
        .setMatrix(t.a, t.b, t.c, t.d);
    }
    const sx = input.scaleX ?? 1;
    const sy = input.scaleY ?? 1;
    this.style.tint = input.tint;
    this.style.hitFlash = input.hitFlash ?? 0;
    this.container
      .setPosition(input.x, input.y)
      .setScale(input.facing * sx, sy);
    if (
      (traitsOf(rig, input.action).echo || input.echo) &&
      !input.reduced &&
      input.clock - this.echoAt > 0.035 &&
      this.echoes.length
    ) {
      const echo = this.echoes.reduce((a, b) => (a.born < b.born ? a : b));
      echo.born = input.clock;
      echo.style.tint = input.echoColor ?? input.tint ?? 0xb9e5d4;
      this.echoAt = input.clock;
      echo.container
        .setPosition(input.x, input.y)
        .setScale(input.facing * sx, sy);
      let i = 0;
      for (const source of parts.values())
        echo.images[i++]
          .setPosition(source.x, source.y)
          .setRotation(source.rotation)
          .setDisplaySize(source.displayWidth, source.displayHeight)
          .setAlpha(source.alpha)
          .setMatrix(
            source.matrix?.a ?? Math.cos(source.rotation),
            source.matrix?.b ?? Math.sin(source.rotation),
            source.matrix?.c ?? -Math.sin(source.rotation),
            source.matrix?.d ?? Math.cos(source.rotation),
          );
    }
  }
  /** Redraw the frame's vector overlays: sword ribbon, ground shadow, dust
   *  motes, the optional skeleton, and the fading dash echoes. */
  render(input: ActorInput, trail: WeaponTrail, grip: WeaponGrip) {
    const state = this.state,
      { rig, world } = state;
    const fillCol = input.trailColor ?? 0xc9eee0;
    const edgeCol = input.trailEdgeColor ?? 0xfff4ce;
    const g = this.trail;
    g.clear();
    if (!input.reduced) {
      for (let n = 1; n < trail.history.length; n++) {
        const a = trail.history[n - 1],
          b = trail.history[n];
        const speed =
          Math.hypot(b.tip.x - a.tip.x, b.tip.y - a.tip.y) /
          Math.max(0.001, b.time - a.time);
        const force = clamp(speed / 900, 0.15, 1);
        const alpha = clamp(1 - (input.clock - b.time) / 0.2) * 0.5 * force;
        g.fillStyle(fillCol, alpha);
        g.fillTriangle(a.tip.x, a.tip.y, b.tip.x, b.tip.y, b.base.x, b.base.y);
        g.fillTriangle(
          a.tip.x,
          a.tip.y,
          b.base.x,
          b.base.y,
          a.base.x,
          a.base.y,
        );
        g.lineStyle(1 + force * 2.6, edgeCol, alpha * 2);
        g.lineBetween(a.tip.x, a.tip.y, b.tip.x, b.tip.y);
      }
      const glow = input.weaponGlow ?? 0;
      if (rig.weaponStyle !== "bow" && glow > 0.01 && rig.armed) {
        const pulse = 0.78 + 0.22 * Math.sin(input.clock * 14);
        g.lineStyle(9, edgeCol, 0.16 * glow * pulse);
        g.lineBetween(trail.base.x, trail.base.y, trail.tip.x, trail.tip.y);
        g.lineStyle(3.2, fillCol, 0.4 * glow * pulse);
        g.lineBetween(trail.base.x, trail.base.y, trail.tip.x, trail.tip.y);
        const glint = 4 + glow * 5;
        g.lineStyle(1.4, 0xfffdf0, 0.75 * glow * pulse);
        g.lineBetween(
          trail.tip.x - glint,
          trail.tip.y,
          trail.tip.x + glint,
          trail.tip.y,
        );
        g.lineBetween(
          trail.tip.x,
          trail.tip.y - glint,
          trail.tip.x,
          trail.tip.y + glint,
        );
      }
    }
    if (rig.weaponStyle === "bow" && rig.armed) {
      const w = world[rig.slots.front.end];
      const span = rig.bowSpan ?? 32;
      const draw = clamp(input.bowDraw ?? 0, 0, 1);
      const twang = input.reduced ? 0 : clamp(input.bowTwang ?? 0, 0, 1);
      const glow = input.weaponGlow ?? 0;
      const top = state.toWorld({
        x: w.x - w.c * span,
        y: w.y - w.d * span,
      });
      const bot = state.toWorld({
        x: w.x + w.c * span,
        y: w.y + w.d * span,
      });
      const pull =
        draw > 0.01 ? 4 + draw * 16 : Math.sin(input.clock * 95) * twang * 5.5;
      const nock = state.toWorld({
        x: w.x - w.a * pull,
        y: w.y - w.b * pull,
      });
      g.lineStyle(3.5, fillCol, 0.24 + draw * 0.28);
      g.lineBetween(top.x, top.y, nock.x, nock.y);
      g.lineBetween(nock.x, nock.y, bot.x, bot.y);
      g.lineStyle(1.5, draw > 0.4 ? edgeCol : 0xffaa88, 0.78 + draw * 0.22);
      g.lineBetween(top.x, top.y, nock.x, nock.y);
      g.lineBetween(nock.x, nock.y, bot.x, bot.y);
      if (draw > 0.04) {
        const pulse = input.reduced
          ? 0.9
          : 0.8 + 0.2 * Math.sin(input.clock * 14);
        g.lineStyle(7, fillCol, (0.18 + glow * 0.22) * draw * pulse);
        g.lineBetween(nock.x, nock.y, trail.tip.x, trail.tip.y);
        g.lineStyle(2.4, edgeCol, 0.88);
        g.lineBetween(nock.x, nock.y, trail.tip.x, trail.tip.y);
        const dx = trail.tip.x - nock.x;
        const dy = trail.tip.y - nock.y;
        const dLen = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / dLen;
        const uy = dy / dLen;
        const px = -uy;
        const py = ux;
        g.fillStyle(fillCol, 0.94);
        g.fillTriangle(
          trail.tip.x + ux * 6,
          trail.tip.y + uy * 6,
          trail.tip.x - ux * 6 + px * 4.5,
          trail.tip.y - uy * 6 + py * 4.5,
          trail.tip.x - ux * 6 - px * 4.5,
          trail.tip.y - uy * 6 - py * 4.5,
        );
        if (!input.reduced && glow > 0.01) {
          const glint = 4 + glow * 6;
          g.lineStyle(1.4, 0xfffdf0, 0.78 * glow * pulse);
          g.lineBetween(
            trail.tip.x - glint,
            trail.tip.y,
            trail.tip.x + glint,
            trail.tip.y,
          );
          g.lineBetween(
            trail.tip.x,
            trail.tip.y - glint,
            trail.tip.x,
            trail.tip.y + glint,
          );
        }
      }
    }
    if (
      rig.weaponStyle === "staff" &&
      rig.armed &&
      (input.castCharge ?? 0) > 0.08
    ) {
      const cast = clamp(input.castCharge ?? 0, 0, 1);
      const col = input.castColor ?? 0x8ef7dc;
      const cx = trail.tip.x;
      const cy = trail.tip.y;
      const radius = 10 + cast * 12;
      const rot = input.reduced ? 0 : input.clock * 2.4;
      g.lineStyle(1.8, col, 0.32 + cast * 0.5);
      g.strokeCircle(cx, cy, radius);
      // Rotating 6-point hexagram / star sigil & orbiting mana motes around staff tip.
      drawHexagram(g, cx, cy, radius, rot);
      if (!input.reduced) {
        for (let i = 0; i < 4; i++) {
          const a = -rot * 1.4 + (i * Math.PI) / 2;
          const orbit = radius + 4 + Math.sin(input.clock * 6 + i) * 2.5;
          g.fillStyle(0xffffff, 0.72 * cast);
          g.fillCircle(cx + Math.cos(a) * orbit, cy + Math.sin(a) * orbit, 2.2);
        }
      }
    } else if (rig.weaponStyle === "shield" && rig.armed) {
      const impact = clamp(input.guardImpact ?? state.guardRecoil * 0.8, 0, 1);
      const w = world[rig.slots.front.end];
      const front = state.toWorld({
        x: w.x + 8,
        y: w.y - rig.bladeLength * 0.35,
      });
      if (impact > 0.08) {
        const ringR = 14 + (1 - impact * 0.5) * 18;
        g.lineStyle(2.4, 0xc7f5ff, impact * 0.75);
        g.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3;
          const px = front.x + Math.cos(a) * ringR * 0.72;
          const py = front.y + Math.sin(a) * ringR;
          if (k === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.closePath();
        g.strokePath();
      }
      if (input.guardBroken && !input.reduced) {
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3 + 0.3;
          const dist = 10 + ((input.clock * 28 + k * 7) % 18);
          const sx = front.x + Math.cos(a) * dist;
          const sy = front.y + Math.sin(a) * dist;
          g.fillStyle(k % 2 ? 0xffd98a : 0xd2f4ff, 0.82);
          g.fillTriangle(sx, sy - 3, sx + 3, sy + 2, sx - 3, sy + 2);
        }
      }
    } else if (rig.weaponStyle === "spellblade" && rig.armed) {
      this.renderSpellblade(g, input, trail);
    }
    if (input.floatingShield) {
      this.renderFloatingShield(g, input);
    }
    const a = this.accents;
    a.clear();
    if (input.grounded) {
      a.fillStyle(0x102d32, 0.22);
      a.fillEllipse(
        input.x,
        input.y + 2,
        rig.motion.shadowWidth * (input.scaleX ?? 1),
        5,
      );
    }
    if (!input.reduced && !input.grounded && input.wallContact) {
      const wx = input.wallContact.x;
      for (let i = 0; i < 3; i++) {
        const phase = (input.clock * 3.8 + i * 0.33) % 1;
        a.fillStyle(0xd8eed0, (1 - phase) * 0.65);
        a.fillCircle(
          wx - input.wallContact.side * (2 + phase * 5),
          input.y - 42 + phase * 32,
          1.6 * (1 - phase * 0.4),
        );
      }
    }
    const stInput = input.status;
    const stOut = state.status.output;
    if (stInput) {
      const struggle = clamp(stInput.struggle ?? 0, 0, 1);
      if (stInput.kind === "snared") {
        const col = struggle > 0.1 ? 0xffe8ff : 0xd685ff;
        const pulse = input.reduced
          ? 1
          : 0.78 + 0.22 * Math.sin(input.clock * 11);
        const jitter =
          struggle > 0.05 && !input.reduced
            ? Math.sin(input.clock * 38) * 3.5
            : 0;
        a.lineStyle(3.2, col, (0.85 + struggle * 0.15) * pulse);
        a.strokeEllipse(input.x + jitter, input.y - 10, 34, 10);
        a.strokeEllipse(input.x - jitter, input.y - 30, 36, 11);
        a.lineStyle(2.0, 0xa8ffe4, 0.85);
        a.lineBetween(input.x - 15, input.y - 4, input.x + 15, input.y - 32);
        a.lineBetween(input.x + 15, input.y - 4, input.x - 15, input.y - 32);
      } else if (stInput.kind === "frozen") {
        const cx = input.x + stOut.shiverX;
        const cy = input.y - 34;
        a.fillStyle(0x94ecff, 0.28);
        a.lineStyle(2.2, 0xd8faff, 0.88);
        a.beginPath();
        a.moveTo(cx, cy - 36);
        a.lineTo(cx + 22, cy - 14);
        a.lineTo(cx + 18, cy + 32);
        a.lineTo(cx - 18, cy + 32);
        a.lineTo(cx - 22, cy - 14);
        a.closePath();
        a.fillPath();
        a.strokePath();
        a.lineStyle(1.2, 0xffffff, 0.65);
        a.lineBetween(cx - 10, cy - 22, cx + 6, cy + 10);
      } else if (stInput.kind === "stunned") {
        const headWorld = state.toWorld(world[rig.slots.head]);
        a.lineStyle(1.4, 0xffe680, 0.45);
        a.strokeEllipse(headWorld.x, headWorld.y - 24, 34, 9);
        for (let k = 0; k < 3; k++) {
          const ang =
            (input.reduced ? 0 : input.clock * 4.2) + (k * Math.PI * 2) / 3;
          const sx = headWorld.x + Math.cos(ang) * 18;
          const sy = headWorld.y - 24 + Math.sin(ang) * 5;
          a.fillStyle(0xffe680, 0.96);
          a.fillCircle(sx, sy, 3.2);
          a.lineStyle(1.6, 0xfffdf0, 0.95);
          a.lineBetween(sx - 5.5, sy, sx + 5.5, sy);
          a.lineBetween(sx, sy - 5.5, sx, sy + 5.5);
        }
      } else if (stInput.kind === "chilled" && !input.reduced) {
        a.lineStyle(1.4, 0x8be0ff, 0.55);
        a.strokeEllipse(input.x, input.y - 2, 34, 8);
        for (let i = 0; i < 4; i++) {
          const p = (input.clock * 1.4 + i * 0.25) % 1;
          a.fillStyle(0xc8f4ff, (1 - p) * 0.78);
          a.fillCircle(
            input.x + Math.sin(i * 2.1 + input.clock * 3) * 16,
            input.y - 54 + p * 50,
            1.8,
          );
        }
      } else if (stInput.kind === "burned" && !input.reduced) {
        for (let i = 0; i < 5; i++) {
          const p = (input.clock * 2.6 + i * 0.2) % 1;
          a.fillStyle(i % 2 ? 0xff7b47 : 0xffd06b, (1 - p) * 0.88);
          a.fillCircle(
            input.x + Math.cos(i * 1.7 + input.clock * 5) * 13,
            input.y - 8 - p * 48,
            2.2 * (1 - p * 0.4),
          );
        }
      }
      if (stOut.breakoutBurst > 0.05 && !input.reduced) {
        const tBreak = clamp((stInput.breakoutAge ?? 0) / 0.35, 0, 1);
        const rad = 14 + tBreak * 34;
        const col = stInput.kind === "frozen" ? 0xc0f6ff : 0xe4b0ff;
        a.lineStyle(2.4, 0xffffff, stOut.breakoutBurst * 0.78);
        a.strokeCircle(input.x, input.y - 30, rad);
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + 0.2;
          const sx = input.x + Math.cos(ang) * rad * 0.92;
          const sy = input.y - 30 + Math.sin(ang) * rad * 0.92;
          a.fillStyle(i % 2 ? 0xffffff : col, stOut.breakoutBurst * 0.9);
          a.fillTriangle(sx, sy - 4, sx + 4, sy + 3, sx - 4, sy + 3);
        }
      }
    }
    if (!input.reduced)
      for (const p of state.motes) {
        const t = (input.clock - p.time) / 0.35,
          scale = p.kind === "step" ? 1 : 2;
        a.lineStyle(1, 0xd6edc6, (1 - t) * 0.4);
        a.strokeEllipse(p.x, p.y, 8 + t * 24 * scale, 3 + t * 3);
        for (let i = 0; i < 3; i++) {
          a.fillStyle(0xe8edc4, (1 - t) * 0.55);
          a.fillCircle(
            p.x + (i - 1) * t * 12 * scale,
            p.y - Math.sin(t * Math.PI) * 8 * scale,
            1.2,
          );
        }
      }
    const d = this.debug;
    d.clear();
    if (this.showBones) {
      d.lineStyle(1, 0xffd988, 0.9);
      for (const b of rig.bones) {
        const p = state.toWorld(world[b.name]);
        if (b.parent) {
          const q = state.toWorld(world[b.parent]);
          d.lineBetween(p.x, p.y, q.x, q.y);
        }
        d.strokeCircle(p.x, p.y, 2);
      }
      state.feet.forEach((f, i) => {
        const p = state.toWorld(f),
          k = state.toWorld(state.knees[i]),
          h = state.toWorld(state.hips[i]);
        d.lineBetween(h.x, h.y, k.x, k.y);
        d.lineBetween(k.x, k.y, p.x, p.y);
        d.lineStyle(1, 0x90ffd5, 1);
        d.strokeCircle(p.x, p.y, 3);
        const c = state.contacts[i];
        if (c.planted) {
          d.fillStyle(0x90ffd5, 0.25 + c.weight * 0.6);
          d.fillCircle(c.x, c.y, 2 + c.weight * 3);
        }
      });
      if (rig.armed) {
        const target = state.toWorld(grip.target);
        d.lineStyle(1, 0xf9c1ff, 1);
        d.strokeCircle(target.x, target.y, 3);
      }
      d.lineStyle(1, 0xff9aab, 1);
      d.lineBetween(trail.base.x, trail.base.y, trail.tip.x, trail.tip.y);
    }
    for (const e of this.echoes)
      e.container
        .setVisible(
          input.visible !== false &&
            !input.reduced &&
            input.clock - e.born < 0.22,
        )
        .setAlpha(clamp(1 - (input.clock - e.born) / 0.22) * 0.34);
  }
  private renderSpellblade(
    g: Phaser.GameObjects.Graphics,
    input: ActorInput,
    trail: WeaponTrail,
  ) {
    const state = this.state,
      { rig, world } = state;
    const tip = trail.tip,
      base = trail.base;
    const dx = tip.x - base.x,
      dy = tip.y - base.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len,
      ny = dx / len;
    const phaseBase = input.reduced ? 0 : input.clock * 7.5;
    if (input.bladeEnchants?.length) {
      for (let slot = 0; slot < 2; slot++) {
        const col = input.bladeEnchants[slot];
        if (col === undefined) continue;
        const offsetPhase = slot * Math.PI;
        for (const [lw, color, alpha] of [
          [4.2, col, 0.36],
          [1.5, 0xffffff, 0.86],
        ] as const) {
          g.lineStyle(lw, color, alpha);
          g.beginPath();
          for (let i = 0; i <= 8; i++) {
            const t = i / 8;
            const env = 0.35 + 0.65 * Math.sin(t * Math.PI);
            const wave =
              Math.sin(t * Math.PI * 3 - phaseBase + offsetPhase) * 3.8 * env;
            const px = base.x + dx * t + nx * wave;
            const py = base.y + dy * t + ny * wave;
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.strokePath();
        }
        g.fillStyle(col, 0.85);
        g.fillCircle(tip.x, tip.y, 2.6 + (slot === 0 ? 0.6 : 0));
      }
    }
    const dc = input.dualCast;
    if (!dc) return;
    const [colA, colB] = dc.colors;
    const charge = clamp(dc.charge, 0, 1);
    const palm = state.toWorld(world[rig.slots.back.end]);
    const midX = (base.x + tip.x) * 0.5;
    const midY = (base.y + tip.y) * 0.5;
    const rot = input.reduced ? 0 : input.clock * 2.5;
    if (charge > 0.06) {
      const rA = 8 + charge * 7;
      const rB = 7.5 + charge * 6.5;
      g.lineStyle(1.6, colA, 0.38 + charge * 0.48);
      g.strokeCircle(tip.x, tip.y, rA);
      drawHexagram(g, tip.x, tip.y, rA, rot);
      const aspectB = dc.variant === "hybrid" ? 0.72 : 1;
      g.lineStyle(1.6, colB, 0.38 + charge * 0.48);
      g.strokeEllipse(palm.x, palm.y, rB * 2, rB * 2 * aspectB);
      drawHexagram(g, palm.x, palm.y, rB, -rot, aspectB);
      if (dc.variant === "enchant") {
        g.lineStyle(2.2, colB, 0.42 * charge);
        g.lineBetween(palm.x, palm.y, midX, midY);
        g.lineStyle(1.4, colA, 0.45 * charge);
        g.strokeCircle(midX, midY, 6 + charge * 4);
      } else if (dc.variant === "hybrid") {
        g.lineStyle(1.5, colB, 0.55 * charge);
        g.lineBetween(palm.x + 8, palm.y - 4, palm.x + 15, palm.y);
        g.lineBetween(palm.x + 8, palm.y + 4, palm.x + 15, palm.y);
      } else {
        g.lineStyle(2.0, colA, 0.35 * charge);
        g.lineBetween(tip.x, tip.y, palm.x, palm.y);
        g.lineStyle(1.1, colB, 0.55 * charge);
        g.lineBetween(tip.x, tip.y, palm.x, palm.y);
      }
      if (!input.reduced) {
        for (let k = 0; k < 3; k++) {
          const a = rot * 1.6 + (k * Math.PI * 2) / 3;
          g.fillStyle(colA, 0.78 * charge);
          g.fillCircle(
            tip.x + Math.cos(a) * (rA + 3),
            tip.y + Math.sin(a) * (rA + 3),
            1.9,
          );
          g.fillStyle(colB, 0.78 * charge);
          g.fillCircle(
            palm.x + Math.cos(-a) * (rB + 3),
            palm.y + Math.sin(-a) * (rB + 3) * aspectB,
            1.9,
          );
        }
      }
    }
    if (
      dc.releaseAge !== undefined &&
      dc.releaseAge >= 0 &&
      dc.releaseAge < 0.36
    ) {
      const u = dc.releaseAge / 0.36;
      const fade = 1 - u;
      const cx = (tip.x + palm.x) * 0.5;
      const cy = (tip.y + palm.y) * 0.5;
      const br = 12 + u * 26;
      g.lineStyle(2.4 * fade + 0.6, colA, 0.85 * fade);
      g.strokeCircle(cx, cy, br);
      drawHexagram(g, cx, cy, br * 0.88, u * 1.4);
      g.lineStyle(1.8 * fade + 0.5, colB, 0.8 * fade);
      drawHexagram(g, cx, cy, br * 0.68, -u * 1.8);
      if (!input.reduced) {
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3 + u * 0.5;
          const r1 = br * 0.55;
          const r2 = br * 1.18;
          g.lineStyle(1.8, k % 2 ? colB : colA, 0.82 * fade);
          g.lineBetween(
            cx + Math.cos(a) * r1,
            cy + Math.sin(a) * r1,
            cx + Math.cos(a) * r2,
            cy + Math.sin(a) * r2,
          );
        }
      }
    }
    if (dc.interrupted && !input.reduced) {
      for (let k = 0; k < 6; k++) {
        const anchor = k % 2 ? tip : palm;
        const a = (k * Math.PI) / 3 + 0.4;
        const d = 8 + ((input.clock * 26 + k * 5) % 16);
        const sx = anchor.x + Math.cos(a) * d;
        const sy = anchor.y + Math.sin(a) * d;
        g.fillStyle(k % 2 ? colB : colA, 0.85);
        g.fillTriangle(sx, sy - 3, sx + 3, sy + 2, sx - 3, sy + 2);
      }
    }
  }
  private renderFloatingShield(
    g: Phaser.GameObjects.Graphics,
    input: ActorInput,
  ) {
    const fs = input.floatingShield;
    if (!fs) return;
    const out = this.state.floatingShield.output;
    const col = fs.color ?? 0xc084fc;
    const crackCol = fs.crackColor ?? 0xff6b8b;
    const lowCharge = fs.charges === 1;
    const tintCol = lowCharge ? crackCol : col;

    // 1. Orbiting diamond shield charge pips when Aegis is online
    if (fs.active && fs.charges > 0) {
      const rot = input.reduced ? 0 : input.clock * 2.1;
      for (let i = 0; i < fs.charges; i++) {
        const ang = rot + (i * Math.PI * 2) / Math.max(1, fs.charges);
        const px = input.x + Math.cos(ang) * 32;
        const py = input.y - 36 + Math.sin(ang) * 12;
        const pulse =
          lowCharge && !input.reduced
            ? 0.72 + 0.28 * Math.sin(input.clock * 11)
            : 1;
        g.fillStyle(tintCol, 0.72 * pulse);
        g.fillTriangle(px, py - 5, px + 4, py, px, py + 5);
        g.fillTriangle(px, py - 5, px - 4, py, px, py + 5);
        g.lineStyle(1.1, 0xfff4d6, 0.9 * pulse);
        g.strokeCircle(px, py, 5.2);
      }
    } else if (!fs.active && (fs.rechargeProgress ?? 0) > 0.02) {
      // Subtle arcane recharge arc while regenerating after shatter
      const p = clamp(fs.rechargeProgress ?? 0, 0, 1);
      g.lineStyle(1.8, col, 0.36);
      g.beginPath();
      g.arc(
        input.x,
        input.y - 36,
        30,
        -Math.PI / 2,
        -Math.PI / 2 + p * Math.PI * 2,
      );
      g.strokePath();
    }

    // 2. Pop-in hexagonal floating parry shield facing incoming blade
    if (out.appear > 0.05) {
      const pos = this.state.toWorld({ x: out.localX, y: out.localY });
      const scale = 0.72 + 0.28 * out.appear + out.flash * 0.2;
      const rx = 17 * scale;
      const ry = 27 * scale;
      const sideSign = Math.sign(pos.x - input.x) || input.facing || 1;
      const rot = (input.reduced ? 0 : input.clock * 3.2) * sideSign;

      g.fillStyle(tintCol, 0.22 * out.appear + out.flash * 0.18);
      g.lineStyle(
        2.8,
        out.flash > 0.25 ? 0xffffff : tintCol,
        0.92 * out.appear,
      );
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + out.tilt * 0.5;
        const px = pos.x + Math.cos(a) * rx;
        const py = pos.y + Math.sin(a) * ry;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fillPath();
      g.strokePath();

      g.lineStyle(1.4, 0xffeaa8, 0.8 * out.appear);
      drawHexagram(g, pos.x, pos.y, 11 * scale, rot, 1.35);

      if (lowCharge) {
        g.lineStyle(1.8, 0xffd1dc, 0.9 * out.appear);
        g.lineBetween(pos.x - 6, pos.y - 11, pos.x + 2, pos.y - 1);
        g.lineBetween(pos.x + 2, pos.y - 1, pos.x - 4, pos.y + 10);
      }

      if (out.flash > 0.05) {
        const waveR = 20 + (1 - out.flash) * 26;
        g.lineStyle(2.4, 0xfff8dc, out.flash * 0.88);
        g.beginPath();
        g.arc(
          pos.x,
          pos.y,
          waveR,
          sideSign > 0 ? -0.95 : Math.PI - 0.95,
          sideSign > 0 ? 0.95 : Math.PI + 0.95,
        );
        g.strokePath();
        const gl = 8 + out.flash * 9;
        g.lineStyle(2, 0xffffff, out.flash * 0.95);
        g.lineBetween(pos.x - gl, pos.y, pos.x + gl, pos.y);
        g.lineBetween(pos.x, pos.y - gl, pos.x, pos.y + gl);
      }
    }

    // 3. Shatter burst when 2nd skill breaks Aegis
    if (out.shatter > 0.02 && !input.reduced) {
      const u = 1 - out.shatter;
      const ringR = 18 + u * 42;
      g.lineStyle(3 * out.shatter, 0xffffff, 0.85 * out.shatter);
      g.strokeCircle(input.x, input.y - 36, ringR);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + u * 0.8;
        const sx = input.x + Math.cos(a) * ringR * 0.9;
        const sy = input.y - 36 + Math.sin(a) * ringR * 0.9;
        g.fillStyle(k % 2 ? 0xffd280 : crackCol, 0.9 * out.shatter);
        g.fillTriangle(sx, sy - 5, sx + 4, sy + 3, sx - 4, sy + 3);
      }
    }
  }
}

function drawHexagram(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  aspectY = 1,
) {
  for (let tri = 0; tri < 2; tri++) {
    g.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = rot + (tri * Math.PI) / 3 + (k * Math.PI * 2) / 3;
      const px = cx + Math.cos(a) * radius;
      const py = cy + Math.sin(a) * radius * aspectY;
      if (k === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.strokePath();
  }
}
