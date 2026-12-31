import { clamp } from "../core.ts";

import { traitsOf, type MovePose, type RigDefinition } from "../definition.ts";
import {
  approach,
  balanceTarget,
  footPhase,
  supportWeight,
  type FootPhase,
  type SupportProfile,
} from "../balance.ts";
export interface SupportSurface {
  id: string | number;
  x: number;
  y: number;
  left?: number;
  right?: number;
  /** Ground surface slope in radians (+ = slopes down to the right, - = slopes up to the right). */
  slope?: number;
  /** Optional world-X terrain height sampler for stairs, curbs, and compound slopes. */
  heightAt?: (worldX: number) => number;
}
export interface SupportState {
  x: number;
  y: number;
  planted: boolean;
  phase: number;
  cycle: number;
  weight: number;
  stage: FootPhase;
  localX: number;
  localY: number;
  surfaceId?: string | number;
}
export interface SupportInput {
  skillPose?: MovePose;
  x: number;
  y: number;
  clock: number;
  vx: number;
  vy?: number;
  facing: number;
  grounded: boolean;
  action: string;
  support?: SupportSurface;
  doll?: { active: boolean };
  enabled: boolean;
  gait: number;
  turnAt: number;
  root: { x: number; y: number; rotation: number };
  feet: readonly { x: number; y: number }[];
  combatWeight: number;
  combatAge: number;
}
export interface SupportOutput {
  targets: { x: number; y: number; stance: boolean }[];
  balanceX: number;
  pelvisY: number;
  chestLean: number;
  mobile: boolean;
  planted: boolean;
  footSlopes: [number, number];
  surfaceSlope: number;
  edgeBalance: { active: boolean; side: -1 | 1; ratio: number };
  events: { x: number; y: number; time: number; kind: "step" }[];
}
export type SupportRig = RigDefinition;
function sampleSurfaceHeight(
  surface: SupportSurface | undefined,
  worldX: number,
  rootY: number,
  maxStep: number,
): { deltaY: number; slope: number } {
  if (!surface) return { deltaY: 0, slope: 0 };
  const groundY = surface.heightAt
    ? surface.heightAt(worldX)
    : surface.slope
      ? surface.y + (worldX - surface.x) * Math.tan(surface.slope)
      : surface.y;
  const deltaY = clamp(groundY - rootY, -maxStep, maxStep);
  const slope = surface.heightAt
    ? clamp(
        Math.atan2(
          surface.heightAt(worldX + 6) - surface.heightAt(worldX - 6),
          12,
        ),
        -0.65,
        0.65,
      )
    : clamp(surface.slope ?? 0, -0.65, 0.65);
  return { deltaY, slope };
}
const contact = (): SupportState => ({
  x: 0,
  y: 0,
  planted: false,
  phase: 1,
  cycle: -1,
  weight: 0,
  stage: "swing",
  localX: 0,
  localY: 0,
});
/** Visual contact solver. Never writes the gameplay root, health or control state. */
export class SupportController {
  readonly contacts = [contact(), contact()];
  readonly output: SupportOutput = {
    targets: [
      { x: 0, y: 0, stance: false },
      { x: 0, y: 0, stance: false },
    ],
    balanceX: 0,
    pelvisY: 0,
    chestLean: 0,
    mobile: false,
    planted: false,
    footSlopes: [0, 0],
    surfaceSlope: 0,
    edgeBalance: { active: false, side: 1, ratio: 0 },
    events: [],
  };
  private stopAt = -999;
  private stopFeet = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  private stopFeetCount = 0;
  private oldFeet = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  private balanceX = 0;
  private skillFoot = { x: 0, y: 0 };
  reset() {
    this.contacts.forEach((c) =>
      Object.assign(c, contact(), { surfaceId: undefined }),
    );
    this.stopAt = -999;
    this.stopFeetCount = 0;
    this.balanceX = 0;
    this.output.balanceX = 0;
    this.output.pelvisY = this.output.chestLean = 0;
    this.output.mobile = this.output.planted = false;
    this.output.footSlopes[0] = this.output.footSlopes[1] = 0;
    this.output.surfaceSlope = 0;
    this.output.edgeBalance.active = false;
    this.output.edgeBalance.side = 1;
    this.output.edgeBalance.ratio = 0;
    for (const target of this.output.targets)
      Object.assign(target, { x: 0, y: 0, stance: false });
    this.output.events.length = 0;
  }
  constrainBody(hipX: number, hipY: number, rig: SupportRig) {
    let pelvis = 0;
    if (this.output.planted)
      for (let i = 0; i < 2; i++) {
        const t = this.output.targets[i];
        if (!t.stance) continue;
        const dx =
          t.x - hipX - this.output.balanceX - (i ? 1 : -1) * rig.footSpan * 0.6;
        pelvis = Math.max(
          pelvis,
          t.y -
            Math.sqrt(Math.max(1, (rig.leg * 2 - 0.05) ** 2 - dx * dx)) -
            hipY,
        );
      }
    this.output.pelvisY = pelvis;
    this.output.chestLean = -this.output.balanceX * rig.support.counterLean;
    return this.output;
  }
  private sampleFeet = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  update(input: SupportInput, previous: SupportInput | null, rig: SupportRig) {
    if (!previous || input.clock - previous.clock <= 1 / 120 + 1e-8)
      return this.sample(input, previous, rig);
    const duration = input.clock - previous.clock;
    if (duration > 0.25) {
      this.reset();
      return this.sample(input, null, rig);
    }
    const events: SupportOutput["events"] = [];
    const sample = { ...previous, feet: this.sampleFeet };
    const prior = { ...previous, feet: this.sampleFeet };
    for (let i = 0; i < 2; i++)
      Object.assign(this.sampleFeet[i], input.feet[i] ?? { x: 0, y: 0 });
    const startGait =
      input.gait -
      Math.abs(
        input.x -
          previous.x -
          (input.support && previous.support?.id === input.support.id
            ? input.support.x - previous.support.x
            : 0),
      ) /
        rig.stride;
    let elapsed = 0;
    while (elapsed < duration - 1e-8) {
      elapsed = Math.min(duration, elapsed + 1 / 120);
      const u = elapsed / duration;
      Object.assign(sample, input, {
        clock: previous.clock + elapsed,
        x: previous.x + (input.x - previous.x) * u,
        y: previous.y + (input.y - previous.y) * u,
        vx: previous.vx + (input.vx - previous.vx) * u,
        feet: this.sampleFeet,
        gait:
          input.grounded &&
          previous.grounded &&
          !traitsOf(rig, input.action).gaitFrozen
            ? startGait + (input.gait - startGait) * u
            : input.gait,
      });
      if (
        input.skillPose &&
        previous.skillPose?.instance === input.skillPose.instance
      )
        sample.skillPose = {
          ...input.skillPose,
          age:
            previous.skillPose.age +
            (input.skillPose.age - previous.skillPose.age) * u,
        };
      if (input.support && previous.support?.id === input.support.id)
        sample.support = {
          ...input.support,
          x: previous.support.x + (input.support.x - previous.support.x) * u,
          y: previous.support.y + (input.support.y - previous.support.y) * u,
          left:
            input.support.left === undefined ||
            previous.support.left === undefined
              ? input.support.left
              : previous.support.left +
                (input.support.left - previous.support.left) * u,
          right:
            input.support.right === undefined ||
            previous.support.right === undefined
              ? input.support.right
              : previous.support.right +
                (input.support.right - previous.support.right) * u,
        };
      this.sample(sample, prior, rig);
      events.push(...this.output.events);
      for (let i = 0; i < 2; i++)
        Object.assign(this.sampleFeet[i], this.output.targets[i]);
      Object.assign(prior, sample);
    }
    this.output.events.length = 0;
    this.output.events.push(...events);
    return this.output;
  }
  private sample(
    input: SupportInput,
    previous: SupportInput | null,
    rig: SupportRig,
  ) {
    if (previous && input.clock === previous.clock) return this.output;
    this.output.events.length = 0;
    if (
      previous &&
      Math.abs(previous.vx) > 5 &&
      Math.abs(input.vx) <= 5 &&
      input.grounded
    ) {
      this.stopAt = input.clock;
      const n = Math.min(2, input.feet.length);
      this.stopFeetCount = n;
      for (let i = 0; i < n; i++) {
        this.stopFeet[i].x = previous.x + input.feet[i].x * previous.facing;
        this.stopFeet[i].y = previous.y + input.feet[i].y;
      }
    }
    let oldFeetCount = 0;
    if (previous) {
      oldFeetCount = Math.min(2, input.feet.length);
      for (let i = 0; i < oldFeetCount; i++) {
        this.oldFeet[i].x = previous.x + input.feet[i].x * previous.facing;
        this.oldFeet[i].y = previous.y + input.feet[i].y;
      }
    }
    const mobile =
      rig.support.enabled &&
      input.grounded &&
      Math.abs(input.vx) > 5 &&
      !traitsOf(rig, input.action).stepBlocked;
    const planted =
      !input.doll?.active &&
      input.grounded &&
      !traitsOf(rig, input.action).unplanted &&
      !rig.flying &&
      input.enabled;
    const dt = previous ? Math.max(0, input.clock - previous.clock) : 0;
    const span = (rig.stride * rig.stance) / 2;
    const targets = this.output.targets;
    const surface = input.support;
    const maxStep = rig.leg * 0.72;
    let edgeActive = false;
    let edgeSide: -1 | 1 = 1;
    let edgeRatio = 0;
    if (
      planted &&
      !mobile &&
      surface?.left !== undefined &&
      surface?.right !== undefined &&
      surface.right - surface.left > rig.footSpan * 1.5
    ) {
      const distLeft = input.x - surface.left;
      const distRight = surface.right - input.x;
      const edgeThresh = rig.footSpan + 6;
      const minEdge = Math.min(distLeft, distRight);
      if (minEdge < edgeThresh) {
        edgeRatio = clamp(1 - minEdge / edgeThresh, 0, 1);
        edgeActive = edgeRatio > 0.12;
        const dropDir = distRight < distLeft ? 1 : -1;
        edgeSide = dropDir * input.facing >= 0 ? 1 : -1;
      }
    }
    this.output.edgeBalance.active = edgeActive;
    this.output.edgeBalance.side = edgeSide;
    this.output.edgeBalance.ratio = edgeRatio;
    for (let i = 0; i < 2; i++) {
      const sign = i ? 1 : -1,
        phase = (input.gait + i * 0.5) % 1;
      const cycle = Math.floor(input.gait + i * 0.5);
      const contact = this.contacts[i];
      let localX = sign * rig.footSpan,
        localY = 0;
      let stance = !mobile || phase < rig.stance;
      const turning =
        planted && input.clock - input.turnAt < 0.075 && contact.planted;
      if (turning) stance = true;
      const stoppedSwing =
        !mobile &&
        planted &&
        previous?.grounded &&
        !contact.planted &&
        input.clock - this.stopAt < 0.08 + (input.clock - previous.clock);
      // A swing foot settles over 80ms rather than snapping to its neutral target.
      if (stoppedSwing && i < this.stopFeetCount) {
        const u = clamp((input.clock - this.stopAt) / 0.08);
        localX = (this.stopFeet[i].x - input.x) * input.facing;
        localY = (this.stopFeet[i].y - input.y) * (1 - u);
        stance = u >= 1;
      }
      if (mobile) {
        if (stance) localX += span * (1 - (2 * phase) / rig.stance);
        else {
          const u = (phase - rig.stance) / (1 - rig.stance);
          localX += -span + 2 * span * (u * u * (3 - 2 * u));
          localY =
            -Math.sin(u * Math.PI) *
            rig.support.lift *
            clamp(Math.abs(input.vx) / 220, 0.5, 1);
        }
      } else if (!input.grounded || rig.flying) {
        const rise = clamp((-(input.vy ?? 0) + 100) / 350);
        localX = sign * (8 + rise * 3);
        localY = -4 - rise * (i ? 3 : 8);
        if (rig.footOffset && input.skillPose && !input.doll?.active) {
          this.skillFoot.x = this.skillFoot.y = 0;
          rig.footOffset(
            input.skillPose,
            i,
            input.combatWeight,
            this.skillFoot,
          );
          localX += this.skillFoot.x;
          localY += this.skillFoot.y;
        } else if (input.combatWeight > 0) {
          const tuck =
            Math.sin(
              clamp(input.combatAge / rig.motion.combatEnvelope) * Math.PI,
            ) * input.combatWeight;
          localX += (i ? -9 : 6) * tuck;
          localY -= (i ? 4 : 9) * tuck;
        }
      }
      if (
        edgeActive &&
        sign !== edgeSide &&
        surface?.left !== undefined &&
        surface?.right !== undefined
      ) {
        // Pull the inner safe foot cleanly inward on the platform to hold balance.
        const safeWorldX = clamp(
          input.x + localX * input.facing,
          surface.left + 4,
          surface.right - 4,
        );
        localX = (safeWorldX - input.x) * input.facing;
        stance = true;
      }
      if (traitsOf(rig, input.action).feetFollowRoot) {
        const r = input.root.rotation,
          px = localX,
          py = localY;
        localX = input.root.x + Math.cos(r) * px - Math.sin(r) * py;
        localY = input.root.y + Math.sin(r) * px + Math.cos(r) * py;
      }
      if (contact.planted && surface && contact.surfaceId === surface.id) {
        contact.x = surface.x + contact.localX;
        contact.y = surface.y + contact.localY;
      }
      const inside =
        !surface ||
        surface.left === undefined ||
        surface.right === undefined ||
        ((contact.planted && contact.surfaceId === surface.id
          ? contact.x
          : input.x + localX * input.facing) >= surface.left &&
          (contact.planted && contact.surfaceId === surface.id
            ? contact.x
            : input.x + localX * input.facing) <= surface.right);
      const reachable =
        !contact.planted || Math.abs(contact.x - input.x) < rig.leg * 1.85;
      if (!inside || !reachable || (edgeActive && sign === edgeSide))
        stance = false;
      const footWorldX =
        contact.planted && stance ? contact.x : input.x + localX * input.facing;
      const terrain =
        planted && stance
          ? sampleSurfaceHeight(surface, footWorldX, input.y, maxStep)
          : { deltaY: 0, slope: 0 };
      this.output.footSlopes[i] = terrain.slope;
      if (planted && stance) {
        if (
          !contact.planted ||
          contact.surfaceId !== input.support?.id ||
          (!turning && cycle !== contact.cycle) ||
          (!turning && phase < contact.phase) ||
          (previous &&
            (!input.support || input.support.id !== previous.support?.id) &&
            Math.abs(previous.y - input.y) > 2)
        ) {
          contact.x = input.x + localX * input.facing;
          const base = sampleSurfaceHeight(
            surface,
            contact.x,
            input.y,
            maxStep,
          );
          contact.y = input.y + base.deltaY;
          this.output.footSlopes[i] = base.slope;
          contact.surfaceId = input.support?.id;
          contact.localX = contact.x - (input.support?.x ?? 0);
          contact.localY = contact.y - (input.support?.y ?? 0);
          if (mobile)
            this.output.events.push({
              x: contact.x,
              y: contact.y,
              time: input.clock,
              kind: "step",
            });
        } else {
          // Follow stepped or sloped surface height smoothly even while planted on a wide support.
          contact.y = input.y + terrain.deltaY;
          contact.localY = contact.y - (input.support?.y ?? 0);
        }
        contact.planted = true;
        localX = (contact.x - input.x) * input.facing;
        localY = contact.y - input.y;
      } else {
        contact.planted = false;
        if (edgeActive && sign === edgeSide) {
          localX = edgeSide * (rig.footSpan * 0.85 + 2);
          localY = 5 + Math.sin(input.clock * 5.2) * 2.5 * edgeRatio;
        } else if (i < oldFeetCount && previous) {
          const targetX = input.x + localX * input.facing;
          const targetY = input.y + localY;
          const ox = this.oldFeet[i].x;
          const oy = this.oldFeet[i].y;
          const dx = targetX - ox,
            dy = targetY - oy;
          const weight = Math.min(
            1,
            (Math.max(0, input.clock - previous.clock) * 900) /
              Math.max(0.001, Math.hypot(dx, dy)),
          );
          localX = (ox + dx * weight - input.x) * input.facing;
          localY = oy + dy * weight - input.y;
        } else if (planted) {
          localY = Math.min(localY, terrain.deltaY);
        }
      }
      contact.phase = phase;
      contact.cycle = cycle;
      contact.stage =
        !planted || !stance
          ? "swing"
          : mobile
            ? footPhase(phase, rig.stance)
            : "stance";
      const load =
        planted && stance
          ? mobile
            ? Math.max(0.1, supportWeight(phase, rig.stance))
            : 1
          : 0;
      contact.weight = previous ? approach(contact.weight, load, dt, 28) : load;
      Object.assign(targets[i], { x: localX, y: localY, stance });
    }
    this.output.surfaceSlope =
      (this.output.footSlopes[0] + this.output.footSlopes[1]) * 0.5;
    const acceleration =
      previous && dt > 0
        ? clamp((input.vx - previous.vx) / dt, -1800, 1800)
        : 0;
    const baseShift = planted
      ? balanceTarget(
          targets[0].x,
          targets[1].x,
          this.contacts[0].weight,
          this.contacts[1].weight,
          acceleration,
          input.facing,
          rig.support,
        )
      : 0;
    const shift = edgeActive
      ? clamp(
          baseShift - edgeSide * rig.support.shift * 0.72 * edgeRatio,
          -rig.support.shift,
          rig.support.shift,
        )
      : baseShift;
    this.balanceX = approach(this.balanceX, shift, dt, rig.support.response);
    this.output.balanceX = this.balanceX;
    this.output.mobile = mobile;
    this.output.planted = planted;
    return this.output;
  }
}
