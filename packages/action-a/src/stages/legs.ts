import { rotateAbout } from "../affine.ts";

import { clamp } from "../core.ts";
import type { SupportInput } from "../support/controller.ts";
import type { ActorInput, ActorState } from "./state.ts";

function fillSupportInput(
  out: SupportInput,
  value: ActorInput,
  state: ActorState,
): SupportInput {
  out.skillPose = value.skillPose;
  out.x = value.x;
  out.y = value.y;
  out.clock = value.clock;
  out.vx = value.vx;
  out.vy = value.vy;
  out.facing = value.facing;
  out.grounded = value.grounded;
  out.action = value.action;
  out.support = value.support;
  out.doll = value.doll;
  out.enabled = state.supportEnabled && state.contactEnabled;
  out.gait = state.gait;
  out.turnAt = state.turnAt;
  out.root = state.world[state.rig.slots.root];
  out.feet = state.feet;
  out.combatWeight = state.rig.combat?.motion(state.lastCombat ?? "idle")
    ? state.layers.combat.weight
    : 0;
  out.combatAge = state.layers.combat.age;
  return out;
}

/** Stage 3: plant the feet. The support controller picks the foot targets and
 *  the balance shift; the body follows, then each leg is solved to its target
 *  and the leg sprites are placed. */
export function solveLegs(
  state: ActorState,
  input: ActorInput,
  previous: ActorInput | null,
) {
  const { rig, world, parts, contacts } = state;
  const slots = rig.slots;
  const cur = fillSupportInput(state.supportInputScratch, input, state);
  const prev = previous
    ? fillSupportInput(state.prevSupportInputScratch, previous, state)
    : null;
  const result = state.support.update(cur, prev, rig);
  state.surfaceSlope = result.surfaceSlope;
  state.edgeBalance.active = result.edgeBalance.active;
  state.edgeBalance.side = result.edgeBalance.side;
  state.edgeBalance.ratio = result.edgeBalance.ratio;
  const { targets, mobile } = result;
  if (!input.grounded && input.wallContact && !input.doll?.active) {
    const wallLocalX = clamp(
      (input.wallContact.x - input.x) * input.facing,
      -rig.leg * 1.4,
      rig.leg * 1.4,
    );
    const wSign = Math.sign(input.wallContact.side * input.facing) || 1;
    const wallIdx = wSign > 0 ? 1 : 0;
    const outerIdx = 1 - wallIdx;
    targets[wallIdx].x = wallLocalX - wSign * 2;
    targets[wallIdx].y = -11;
    targets[wallIdx].stance = false;
    targets[outerIdx].x = -wSign * (rig.footSpan * 0.7);
    targets[outerIdx].y = 5;
    targets[outerIdx].stance = false;
  }
  const balanceX = result.balanceX;
  for (let i = 0; i < result.events.length; i++)
    state.motes.push(result.events[i]);
  state.support.constrainBody(world[slots.hip].x, world[slots.hip].y, rig);
  rotateAbout(
    state.fillChestWorld(),
    world[slots.chest].x,
    world[slots.chest].y,
    result.chestLean,
  );
  const pelvis = result.pelvisY;
  // Translate the complete hip subtree together, never an isolated IK origin.
  for (const bone of rig.bones)
    if (bone.name !== slots.root) {
      const t = world[bone.name];
      t.x += balanceX;
      t.y += pelvis;
    }
  state.pelvisOffset.x = balanceX;
  state.pelvisOffset.y = pelvis;
  const alpha = world[slots.root].alpha;
  const segment = (
    key: string,
    ax: number,
    ay: number,
    bx: number,
    by: number,
  ) =>
    parts
      .get(key)!
      .setPosition((ax + bx) / 2, (ay + by) / 2)
      .setRotation(Math.atan2(by - ay, bx - ax) - Math.PI / 2)
      .setDisplaySize(rig.legSkin.width, Math.hypot(bx - ax, by - ay) * 1.3)
      .setAlpha(alpha);
  for (let i = 0; i < 2; i++) {
    const { x: targetX, y: targetY, stance } = targets[i];
    const hx = world[slots.hip].x + (i ? 1 : -1) * rig.footSpan * 0.6,
      hy = world[slots.hip].y;
    // The ragdoll solves its own legs; hand it the raw targets.
    const solved = input.doll?.active
      ? { jointX: hx, jointY: hy, x: targetX, y: targetY }
      : state.contact.solve(
          {
            id: `foot${i}`,
            kind: "foot",
            anchorX: hx,
            anchorY: hy,
            x: targetX,
            y: targetY,
            upper: rig.leg,
            lower: rig.leg,
            bend: rig.knees[i],
            weight: contacts[i].weight,
            valid: state.contactEnabled && stance && !rig.flying,
            surfaceId: input.support?.id,
            surfaceX: ((input.support?.x ?? input.x) - input.x) * input.facing,
            surfaceY: (input.support?.y ?? input.y) - input.y,
          },
          previous ? input.clock - previous.clock : 0,
        );
    const kx = solved.jointX,
      ky = solved.jointY,
      fx = solved.x,
      fy = solved.y;
    if (state.hips.length > i) {
      state.hips[i].x = hx;
      state.hips[i].y = hy;
    } else state.hips.push({ x: hx, y: hy });
    if (state.knees.length > i) {
      state.knees[i].x = kx;
      state.knees[i].y = ky;
    } else state.knees.push({ x: kx, y: ky });
    if (state.feet.length > i) {
      state.feet[i].x = fx;
      state.feet[i].y = fy;
    } else state.feet.push({ x: fx, y: fy });
    segment(`thigh${i}`, hx, hy, kx, ky);
    segment(`shin${i}`, kx, ky, fx, fy);
    parts.get(`knee${i}`)!.setPosition(kx, ky).setAlpha(alpha);
    parts
      .get(`ankle${i}`)!
      .setPosition(fx, fy - 2)
      .setAlpha(alpha);
    parts
      .get(`foot${i}`)!
      .setPosition(fx, fy)
      .setRotation(
        stance
          ? result.footSlopes[i] * input.facing +
              (mobile
                ? clamp((contacts[i].phase / rig.stance - 0.7) / 0.3) * 0.2
                : 0)
          : !input.grounded && input.wallContact
            ? i ===
              (Math.sign(input.wallContact.side * input.facing) > 0 ? 1 : 0)
              ? -0.75 * (Math.sign(input.wallContact.side * input.facing) || 1)
              : 0.25
            : result.edgeBalance.active
              ? 0.38
              : -0.35,
      )
      .setAlpha(alpha);
  }
}
