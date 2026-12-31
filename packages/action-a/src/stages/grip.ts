import { aimBone, rigidify } from "../affine.ts";

import { sampleWeapon, traitsOf } from "../definition.ts";
import { clamp, inertialOffset } from "../core.ts";
import { solveLimb, type ArmSolution, type LimbSolution } from "../ik.ts";
import type { ActorInput, ActorState } from "./state.ts";

const CHANNELS = ["x", "y", "rotation"] as const;
const vector = () => ({ x: 0, y: 0, rotation: 0 });

/** Stage 4: the weapon hand. The authored grip path is the target; the arm is
 *  solved to it with rigid segments, and a change of attack is absorbed by an
 *  inertial offset instead of a pop. */
export class WeaponGrip {
  /** Where the grip is this frame, in actor-local space. */
  readonly target = vector();
  readonly arm: ArmSolution = {
    jointX: 0,
    jointY: 0,
    x: 0,
    y: 0,
    direction: 0,
  };
  private drawArm: LimbSolution = { jointX: 0, jointY: 0, x: 0, y: 0 };
  /** False until one solve has happened; the next solve then starts fresh. */
  ready = false;
  private velocity = vector();
  private correction = vector();
  private momentum = vector();
  private correctedAt = -999;
  private instance: string | number | undefined;
  private action = "idle";
  private active = false;
  private state: ActorState;
  constructor(state: ActorState) {
    this.state = state;
  }
  reset() {
    this.arm.direction = 0;
    this.ready = this.active = false;
    this.action = "idle";
    this.instance = undefined;
    this.correctedAt = -999;
    for (const c of CHANNELS) this.correction[c] = this.momentum[c] = 0;
  }
  solve(input: ActorInput, dt: number) {
    const { rig, world, layers, lastCombat, combatInstance } = this.state;
    const slots = rig.slots;
    const combat = layers.combat;
    const motion = rig.combat?.motion(lastCombat ?? "idle");
    const shoulder = world[slots.front.upper],
      elbow = world[slots.front.lower],
      wrist = world[slots.front.end];
    const target = this.target;
    const oldX = target.x,
      oldY = target.y,
      oldR = target.rotation;
    const active = motion && combat.enabled && combat.weight > 0;
    let retarget: boolean;
    if (active) {
      sampleWeapon(motion, combat.age, target, this.state.airWeight);
      const pitch = input.aimPitch ?? 0;
      if (pitch) {
        const c = Math.cos(pitch),
          s = Math.sin(pitch);
        const gx = target.x,
          gy = target.y;
        target.x = gx * c - gy * s;
        target.y = gx * s + gy * c;
        target.rotation += pitch;
      }
      target.x += shoulder.x;
      target.y += shoulder.y;
      // Fade the constrained sword with its combat layer, including recovery.
      const weight = combat.weight;
      target.x = wrist.x + (target.x - wrist.x) * weight;
      target.y = wrist.y + (target.y - wrist.y) * weight;
      target.rotation =
        wrist.rotation +
        Math.atan2(
          Math.sin(target.rotation - wrist.rotation),
          Math.cos(target.rotation - wrist.rotation),
        ) *
          weight;
      retarget =
        this.ready &&
        (this.instance !== combatInstance || this.action !== lastCombat);
    } else {
      target.x = wrist.x;
      target.y = wrist.y;
      target.rotation = wrist.rotation;
      retarget = this.active && this.ready;
    }
    if (retarget) {
      this.correction.x = oldX - target.x;
      this.correction.y = oldY - target.y;
      this.correction.rotation = oldR - target.rotation;
      for (const c of CHANNELS) this.momentum[c] = this.velocity[c];
      this.correctedAt = input.clock;
    }
    for (const c of CHANNELS)
      target[c] += inertialOffset(
        this.correction[c],
        this.momentum[c],
        input.clock - this.correctedAt,
        0.045,
      );
    if (rig.weaponStyle === "staff" && (input.castCharge ?? 0) > 0.04) {
      const cast = clamp(input.castCharge ?? 0, 0, 1);
      target.y -=
        cast * 3.5 +
        (input.reduced ? 0 : Math.sin(input.clock * 8) * 1.4 * cast);
      target.rotation += cast * 0.06;
    } else if (rig.weaponStyle === "shield") {
      const recoil = clamp(this.state.guardRecoil, 0, 1.5);
      const brace = clamp(input.guardBrace ?? 0, 0, 1);
      if (recoil > 0.01 || brace > 0.01) {
        target.x -= recoil * 8;
        target.rotation -= recoil * 0.22;
        if (input.guardBroken) {
          target.x -= 8;
          target.rotation += 0.55;
        }
      }
    }
    const lengths = rig.arms.front;
    const solved = this.state.contact.solve(
      {
        id: "grip",
        kind: "grip",
        anchorX: shoulder.x,
        anchorY: shoulder.y,
        x: target.x,
        y: target.y,
        upper: lengths.upper,
        lower: lengths.lower,
        bend: -1,
        weight: 1,
        valid: true,
        arm: this.arm,
        ready: this.ready,
      },
      dt,
    );
    aimBone(shoulder, shoulder.x, shoulder.y, solved.jointX, solved.jointY);
    aimBone(elbow, solved.jointX, solved.jointY, solved.x, solved.y);
    wrist.x = solved.x;
    wrist.y = solved.y;
    wrist.rotation = target.rotation;
    rigidify(wrist);
    this.state.hand.x = solved.x;
    this.state.hand.y = solved.y;
    Object.assign(world[slots.front.shoulder], shoulder);
    Object.assign(world[slots.front.elbow], elbow);
    this.state.armError = Math.hypot(
      wrist.x - (elbow.x + elbow.c * lengths.lower),
      wrist.y - (elbow.y + elbow.d * lengths.lower),
    );
    const traits = traitsOf(rig, input.action);
    const reacting =
      !!input.doll?.active ||
      traits.layer === "reaction" ||
      !!input.guardBroken;
    if (
      rig.weaponStyle === "bow" &&
      (input.bowDraw ?? 0) > 0.04 &&
      this.state.recovery.output.hand.weight <= 0
    ) {
      const draw = clamp(input.bowDraw ?? 0, 0, 1);
      const drawWeight = clamp(draw * 3, 0, 1);
      const drawPull = 4 + draw * 16;
      const nockX = wrist.x - wrist.a * drawPull;
      const nockY = wrist.y - wrist.b * drawPull;
      const backArm = world[slots.back.upper],
        backFore = world[slots.back.lower],
        backEnd = world[slots.back.end];
      const backLen = rig.arms.back;
      const tx = backEnd.x + (nockX - backEnd.x) * drawWeight;
      const ty = backEnd.y + (nockY - backEnd.y) * drawWeight;
      const solvedBack = solveLimb(
        backArm.x,
        backArm.y,
        tx,
        ty,
        backLen.upper,
        backLen.lower,
        1,
        this.drawArm,
      );
      aimBone(
        backArm,
        backArm.x,
        backArm.y,
        solvedBack.jointX,
        solvedBack.jointY,
      );
      aimBone(
        backFore,
        solvedBack.jointX,
        solvedBack.jointY,
        solvedBack.x,
        solvedBack.y,
      );
      Object.assign(world[slots.back.shoulder], backArm);
      Object.assign(world[slots.back.elbow], backFore);
      backEnd.x = solvedBack.x;
      backEnd.y = solvedBack.y;
    } else if (
      (rig.weaponStyle === "greatsword" || rig.twoHanded) &&
      !reacting &&
      !input.wallContact &&
      this.state.recovery.output.hand.weight <= 0
    ) {
      const blend = clamp(input.twoHandBlend ?? 1, 0, 1);
      if (blend > 0.04) {
        const pommel = rig.pommelOffset ?? 12;
        const px = wrist.x + wrist.c * pommel;
        const py = wrist.y + wrist.d * pommel;
        const backArm = world[slots.back.upper],
          backFore = world[slots.back.lower],
          backEnd = world[slots.back.end];
        const backLen = rig.arms.back;
        const tx = backEnd.x + (px - backEnd.x) * blend;
        const ty = backEnd.y + (py - backEnd.y) * blend;
        const solvedBack = solveLimb(
          backArm.x,
          backArm.y,
          tx,
          ty,
          backLen.upper,
          backLen.lower,
          1,
          this.drawArm,
        );
        aimBone(
          backArm,
          backArm.x,
          backArm.y,
          solvedBack.jointX,
          solvedBack.jointY,
        );
        aimBone(
          backFore,
          solvedBack.jointX,
          solvedBack.jointY,
          solvedBack.x,
          solvedBack.y,
        );
        Object.assign(world[slots.back.shoulder], backArm);
        Object.assign(world[slots.back.elbow], backFore);
        backEnd.x = solvedBack.x;
        backEnd.y = solvedBack.y;
      }
    } else if (
      rig.weaponStyle === "shield" &&
      !reacting &&
      !input.wallContact &&
      (input.guardBrace ?? 0) > 0.05 &&
      this.state.recovery.output.hand.weight <= 0
    ) {
      const brace = clamp(input.guardBrace ?? 0, 0, 1);
      const center = rig.shieldCenter ?? { x: -4, y: 2 };
      const hx = wrist.x + wrist.a * center.x + wrist.c * center.y;
      const hy = wrist.y + wrist.b * center.x + wrist.d * center.y;
      const backArm = world[slots.back.upper],
        backFore = world[slots.back.lower],
        backEnd = world[slots.back.end];
      const backLen = rig.arms.back;
      const tx = backEnd.x + (hx - backEnd.x) * brace;
      const ty = backEnd.y + (hy - backEnd.y) * brace;
      const solvedBack = solveLimb(
        backArm.x,
        backArm.y,
        tx,
        ty,
        backLen.upper,
        backLen.lower,
        1,
        this.drawArm,
      );
      aimBone(
        backArm,
        backArm.x,
        backArm.y,
        solvedBack.jointX,
        solvedBack.jointY,
      );
      aimBone(
        backFore,
        solvedBack.jointX,
        solvedBack.jointY,
        solvedBack.x,
        solvedBack.y,
      );
      Object.assign(world[slots.back.shoulder], backArm);
      Object.assign(world[slots.back.elbow], backFore);
      backEnd.x = solvedBack.x;
      backEnd.y = solvedBack.y;
    } else if (
      (rig.weaponStyle === "spellblade" || input.offhandCast) &&
      !reacting &&
      !input.wallContact &&
      input.offhandCast &&
      input.offhandCast.weight > 0.03 &&
      this.state.recovery.output.hand.weight <= 0
    ) {
      const cast = input.offhandCast;
      const w = clamp(cast.weight, 0, 1);
      const p = clamp(cast.progress ?? 0.5, 0, 1);
      const backArm = world[slots.back.upper],
        backFore = world[slots.back.lower],
        backEnd = world[slots.back.end];
      const backLen = rig.arms.back;
      let aimX = cast.target?.x;
      let aimY = cast.target?.y;
      if (aimX === undefined || aimY === undefined) {
        if (cast.mode === "blade-trace") {
          const along = rig.bladeLength * (0.14 + 0.24 * p);
          const sway = input.reduced ? 0 : Math.sin(input.clock * 7.2) * 2.5;
          aimX = wrist.x - wrist.c * along + wrist.a * (2 + sway);
          aimY = wrist.y - wrist.d * along + wrist.b * (2 + sway);
        } else if (cast.mode === "cast-aim") {
          const bob = input.reduced ? 0 : Math.sin(input.clock * 6.4) * 3.2;
          aimX = backArm.x + (backLen.upper + backLen.lower) * 0.86;
          aimY = backArm.y - 6 + bob - p * 4;
        } else {
          const phase = input.reduced ? 0.5 : input.clock * 5.2;
          aimX = backArm.x - 4 + Math.cos(phase) * 7;
          aimY = backArm.y - 11 + Math.sin(phase) * 4.5 - p * 3;
        }
      }
      const tx = backEnd.x + (aimX - backEnd.x) * w;
      const ty = backEnd.y + (aimY - backEnd.y) * w;
      const solvedBack = solveLimb(
        backArm.x,
        backArm.y,
        tx,
        ty,
        backLen.upper,
        backLen.lower,
        cast.mode === "cast-aim" ? -1 : 1,
        this.drawArm,
      );
      aimBone(
        backArm,
        backArm.x,
        backArm.y,
        solvedBack.jointX,
        solvedBack.jointY,
      );
      aimBone(
        backFore,
        solvedBack.jointX,
        solvedBack.jointY,
        solvedBack.x,
        solvedBack.y,
      );
      Object.assign(world[slots.back.shoulder], backArm);
      Object.assign(world[slots.back.elbow], backFore);
      backEnd.x = solvedBack.x;
      backEnd.y = solvedBack.y;
    }
    if (dt > 0 && this.ready) {
      this.velocity.x = (wrist.x - oldX) / dt;
      this.velocity.y = (wrist.y - oldY) / dt;
      this.velocity.rotation = (wrist.rotation - oldR) / dt;
    }
    target.x = wrist.x;
    target.y = wrist.y;
    this.instance = combatInstance;
    this.action = lastCombat ?? input.action;
    this.active = !!active;
    this.ready = true;
  }
}
