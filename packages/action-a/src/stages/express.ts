import { phaseOf, traitsOf } from "../definition.ts";

import { clamp, type Pose } from "../core.ts";
import { ImpulseController } from "../impulse/controller.ts";
import { IntentController, type IntentInput } from "../intent/controller.ts";
import type { RecoveryInput } from "../recovery/controller.ts";
import type { ActorInput, ActorState } from "./state.ts";

/** Stage 2: additive body expression on the composed local pose: airborne
 *  counter-rotation, wingbeat or walker sway, force impulses, attention,
 *  post-hit crouch, hit mirroring and landing squash. */
export class BodyExpression {
  readonly impulse = new ImpulseController();
  readonly intent = new IntentController();
  impulseEnabled = true;
  intentEnabled = true;
  private state: ActorState;
  private readonly shoulderScratch = { x: 0, y: 0 };
  private readonly clampBones: readonly [string, string, string];
  private readonly intentInput: IntentInput = {
    clock: 0,
    x: 0,
    y: 0,
    facing: 1,
    vx: 0,
    action: "idle",
    age: 0,
    target: undefined,
    lockedDirection: undefined,
    suppressed: false,
  };
  private readonly recoveryInput: RecoveryInput = {
    clock: 0,
    grounded: true,
    x: 0,
    y: 0,
    facing: 1,
    action: "idle",
    doll: undefined,
    support: undefined,
    shoulder: undefined,
    reach: 0,
    cancel: undefined,
  };
  constructor(state: ActorState) {
    this.state = state;
    const slots = state.rig.slots;
    this.clampBones = [slots.hip, slots.chest, slots.head];
  }
  reset() {
    this.impulse.reset();
    this.intent.reset();
    this.state.guardRecoil = 0;
    this.state.guardRecoilVel = 0;
  }
  apply(pose: Pose, input: ActorInput, reacting: boolean, frameDt = 0.016) {
    const { rig, layers, recovery } = this.state;
    const slots = rig.slots;
    const traits = traitsOf(rig, input.action);
    if (layers.locomotion.enabled) rig.bodyMotion?.(pose, input, this.state);
    if (input.alpha !== undefined) pose[slots.root].alpha *= input.alpha;
    if (
      input.grounded &&
      Math.abs(this.state.surfaceSlope) > 0.04 &&
      !reacting
    ) {
      const localSlope = this.state.surfaceSlope * input.facing;
      pose[slots.chest].rotation += clamp(-localSlope * 0.36, -0.22, 0.22);
      pose[slots.head].rotation += clamp(localSlope * 0.2, -0.14, 0.14);
    }
    if (this.state.edgeBalance.active && !reacting && !input.doll?.active) {
      const { side, ratio } = this.state.edgeBalance;
      const wobble = input.reduced
        ? 0
        : Math.sin(input.clock * 5.2) * 0.14 * ratio;
      pose[slots.chest].rotation += (-side * 0.18 + wobble) * ratio;
      pose[slots.head].rotation += (side * 0.24 - wobble * 0.5) * ratio;
      pose[slots.back.upper].rotation +=
        (-0.95 + (input.reduced ? 0 : Math.sin(input.clock * 7.4) * 0.35)) *
        ratio;
      pose[slots.back.lower].rotation -= 0.35 * ratio;
    }
    if (
      !input.grounded &&
      input.wallContact &&
      !reacting &&
      !input.doll?.active
    ) {
      const wSign = Math.sign(input.wallContact.side * input.facing) || 1;
      pose[slots.chest].rotation += -wSign * 0.16;
      pose[slots.head].rotation += -wSign * 0.12;
    }
    if (
      rig.weaponStyle === "staff" &&
      (input.castCharge ?? 0) > 0.04 &&
      !reacting
    ) {
      const cast = clamp(input.castCharge ?? 0, 0, 1);
      const wave = input.reduced ? 0 : Math.sin(input.clock * 6.8);
      pose[slots.hip].y -= 2.5 * cast + wave * 1.6 * cast;
      pose[slots.chest].rotation -= 0.1 * cast;
      pose[slots.head].rotation -= 0.08 * cast;
      pose[slots.back.upper].rotation += (-0.28 + wave * 0.14) * cast;
    } else if (rig.weaponStyle === "greatsword" && !reacting) {
      const phase =
        input.skillPose?.phase ??
        (traits.phases ? phaseOf(traits.phases, input.age) : traits.stage);
      if (phase === "anticipation" || phase === "windup") {
        pose[slots.chest].rotation -= 0.12;
        pose[slots.head].rotation += 0.06;
      } else if (phase === "release") {
        pose[slots.chest].rotation += 0.15;
        pose[slots.hip].x += 3;
      }
    } else if (rig.weaponStyle === "shield") {
      const dt = clamp(frameDt, 0, 0.05);
      const impact = clamp(input.guardImpact ?? 0, 0, 1);
      if (impact > 0.05) {
        this.state.guardRecoil = Math.max(this.state.guardRecoil, impact);
        this.state.guardRecoilVel = Math.max(
          this.state.guardRecoilVel,
          impact * 8,
        );
      }
      const accel =
        -140 * this.state.guardRecoil - 18 * this.state.guardRecoilVel;
      this.state.guardRecoilVel += accel * dt;
      this.state.guardRecoil = clamp(
        this.state.guardRecoil + this.state.guardRecoilVel * dt,
        0,
        1.5,
      );
      if (!reacting) {
        const brace = clamp(input.guardBrace ?? 0, 0, 1);
        pose[slots.chest].rotation +=
          brace * 0.12 - this.state.guardRecoil * 0.24;
        pose[slots.head].rotation -=
          brace * 0.08 + this.state.guardRecoil * 0.14;
        pose[slots.hip].x -= this.state.guardRecoil * 4.5;
        if (input.guardBroken) {
          pose[slots.chest].rotation -= 0.32;
          pose[slots.head].rotation -= 0.24;
        }
      }
    } else if (rig.weaponStyle === "spellblade" && !reacting) {
      const charge = clamp(
        input.dualCast?.charge ?? input.castCharge ?? 0,
        0,
        1,
      );
      const releaseAge = input.dualCast?.releaseAge;
      if (charge > 0.04) {
        const wave = input.reduced ? 0 : Math.sin(input.clock * 6.5);
        pose[slots.hip].y -= 3.2 * charge + wave * 1.4 * charge;
        pose[slots.chest].rotation -= 0.08 * charge;
        pose[slots.head].rotation -= 0.06 * charge;
      }
      if (releaseAge !== undefined && releaseAge >= 0 && releaseAge < 0.34) {
        const burst = Math.sin(clamp(releaseAge / 0.34) * Math.PI);
        pose[slots.chest].rotation += 0.14 * burst;
        pose[slots.head].rotation -= 0.08 * burst;
        pose[slots.hip].y -= 2.2 * burst;
      }
    }
    if (this.impulseEnabled) {
      const impulse = this.impulse.update(
        input,
        rig.motion.impulseGain,
        traits.impulse === "hit"
          ? -Math.sign((input.hitDirection ?? 1) * input.facing)
          : traits.impulse,
      );
      const ownership = input.doll?.active ? 0 : 1;
      pose[slots.hip].x += impulse.hip * ownership;
      pose[slots.chest].rotation += impulse.chest * ownership;
      pose[slots.front.upper].rotation += impulse.shoulder * ownership;
      pose[slots.head].rotation += impulse.head * ownership;
      const ornament = slots.ornament ? pose[slots.ornament] : undefined;
      if (ornament) ornament.rotation += impulse.ornament * ownership;
    }
    if (this.intentEnabled) {
      const ii = this.intentInput;
      ii.clock = input.clock;
      ii.x = input.x;
      ii.y = input.y;
      ii.facing = input.facing;
      ii.vx = input.vx;
      ii.action = input.action;
      ii.age = input.age;
      ii.target = input.intentTarget;
      ii.lockedDirection = input.lockedDirection;
      ii.suppressed =
        !!input.doll?.active ||
        input.skillPose?.phase === "release" ||
        (!!traits.phases && phaseOf(traits.phases, input.age) === "release") ||
        traits.layer === "reaction" ||
        recovery.output.hand.weight > 0;
      const intent = this.intent.update(ii, rig.motion.attention);
      pose[slots.head].rotation += intent.head;
      pose[slots.chest].rotation += intent.chest;
    }
    if (rig.armed && this.state.recoveryEnabled) {
      const shoulder = this.state.world[slots.back.upper];
      const back = rig.arms.back;
      const ri = this.recoveryInput;
      ri.clock = input.clock;
      ri.grounded = input.grounded;
      ri.x = input.x;
      ri.y = input.y;
      ri.facing = input.facing;
      ri.action = input.action;
      ri.doll = input.doll;
      ri.support = input.support;
      if (shoulder) {
        this.shoulderScratch.x = input.x + shoulder.x * input.facing;
        this.shoulderScratch.y = input.y + shoulder.y;
        ri.shoulder = this.shoulderScratch;
      } else {
        ri.shoulder = undefined;
      }
      ri.reach = back.upper + back.lower - 0.5;
      ri.cancel = traits.recoveryCancel;
      const crouch = recovery.update(ri);
      pose[slots.hip].y += crouch.crouch;
      pose[slots.chest].rotation -= crouch.crouch * 0.018;
      pose[slots.head].rotation += crouch.crouch * 0.012;
      pose[slots.back.upper].rotation += crouch.tuck * 0.5;
    }
    if (traits.mirrorsHit && input.hitDirection !== undefined) {
      const side = -Math.sign(input.hitDirection * input.facing || -1);
      pose[slots.chest].rotation *= side;
      pose[slots.hip].x *= side;
    }
    const land =
      Math.sin(
        clamp((input.clock - this.state.landAt) / rig.motion.landSquash) *
          Math.PI,
      ) * this.state.landImpact;
    if (!reacting && layers.locomotion.enabled) {
      pose[slots.hip].y += land * rig.motion.landDip;
      pose[slots.chest].scaleY *= 1 - land * 0.12;
      pose[slots.chest].scaleX *= 1 + land * 0.08;
    }
    const st = this.state.status.output;
    if (st.kind || st.breakoutBurst > 0) {
      pose[slots.hip].x += st.shiverX;
      pose[slots.hip].y += st.torsoCrouch - st.breakoutBurst * 5;
      pose[slots.chest].rotation +=
        st.torsoCrouch * 0.04 +
        st.strugglePull * 0.16 +
        st.dizzyPhase * 0.45 -
        st.breakoutBurst * 0.24;
      pose[slots.head].rotation += st.headDroop + st.dizzyPhase;
      pose[slots.front.upper].rotation -=
        st.strugglePull * 0.38 + st.breakoutBurst * 0.45;
      pose[slots.back.upper].rotation +=
        st.strugglePull * 0.44 + st.breakoutBurst * 0.55;
    }
    // Body expression stays readable even with decorative motion disabled.
    for (const b of this.clampBones) {
      pose[b].scaleX = clamp(pose[b].scaleX, 0.85, 1.15);
      pose[b].scaleY = clamp(pose[b].scaleY, 0.85, 1.15);
    }
  }
}
