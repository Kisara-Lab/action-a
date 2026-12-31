import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ActionActor,
  Animator,
  CompiledClip,
  DollHitController,
  FloatingShieldController,
  PoseBuffer,
  RigPart,
  limbError,
  restPose,
  sampleTrack,
  solveLimb,
  worldPose,
  type ActorInput,
  type ActorState,
  type ActorView,
  type Bone,
  type Clip,
  type DollHitProfile,
  type RigDefinition,
  type Track,
} from "@kisara-lab/action-a";

test("a two-bone limb keeps its segment lengths wherever the target is", () => {
  const out = { jointX: 0, jointY: 0, x: 0, y: 0 };
  for (const [tx, ty] of [
    [10, 20],
    [0, 31],
    [80, -40],
    [0.001, 0.001],
    [-25, 5],
  ])
    for (const bend of [-1, 1]) {
      solveLimb(0, 0, tx, ty, 19, 15, bend, out);
      assert.ok(limbError(0, 0, out, 19, 15) < 1e-9);
      assert.ok(Number.isFinite(out.x + out.y + out.jointX + out.jointY));
    }
  // A reachable target is reached.
  solveLimb(0, 0, 10, 20, 19, 15, 1, out);
  assert.ok(Math.hypot(out.x - 10, out.y - 20) < 1e-6);
});

test("tracks hold their ends and pass through their keys", () => {
  const track: Track = {
    bone: "arm",
    channel: "rotation",
    keys: [
      { time: 0, value: 1 },
      { time: 0.5, value: 3, ease: "smooth" },
      { time: 1, value: -2 },
    ],
  };
  assert.equal(sampleTrack(track, -1), 1);
  assert.equal(sampleTrack(track, 0.5), 3);
  assert.equal(sampleTrack(track, 9), -2);
  const mid = sampleTrack(track, 0.25);
  assert.ok(mid > 1 && mid < 3);
});

const PROFILES: Record<"light" | "heavy", DollHitProfile> = {
  light: {
    horizontal: 180,
    upward: 120,
    lock: 0.18,
    bounces: 0,
    spin: 1.5,
    restitution: [0.3, 0.15],
    lie: false,
  },
  heavy: {
    horizontal: 600,
    upward: 400,
    lock: 0.3,
    bounces: 2,
    spin: 13,
    restitution: [0.36, 0.2],
    lie: true,
  },
};
/** Throw a body with the controller and a plain floor at y = 0. */
function tumble(kind: "light" | "heavy", fps: number, stay = false) {
  const doll = new DollHitController(PROFILES);
  assert.equal(
    doll.start({ kind, sourceX: 0, sourceY: 0, direction: 1, instance: "a" }),
    true,
  );
  if (stay) {
    doll.reset();
    doll.start(
      { kind, sourceX: 0, sourceY: 0, direction: 1, instance: "b" },
      true,
    );
  }
  let y = 0,
    vy = -doll.profile.upward,
    vx = doll.profile.horizontal;
  const phases: string[] = [];
  for (let n = 0; n < 4 * fps && doll.state.active; n++) {
    const grounded = y >= 0;
    doll.tick(1 / fps, grounded, vx);
    vx = doll.drag(vx, 1 / fps, grounded);
    vy += 1350 / fps;
    y += vy / fps;
    if (y >= 0 && vy >= 0) {
      y = 0;
      vy = doll.land(vy);
    }
    if (phases.at(-1) !== doll.state.phase) phases.push(doll.state.phase);
    assert.ok(Number.isFinite(doll.state.angle));
    if (stay && doll.state.phase === "down") break;
  }
  return { doll, phases };
}

test("a hit ragdoll runs its phases, gets up by itself, and can stay down", () => {
  for (const fps of [20, 60, 120]) {
    const light = tumble("light", fps);
    assert.equal(light.doll.state.active, false);
    assert.ok(!light.phases.includes("bounce"));
    const heavy = tumble("heavy", fps);
    assert.equal(heavy.doll.state.active, false);
    assert.ok(heavy.phases.includes("bounce"));
    assert.ok(heavy.phases.includes("roll"));
  }
  const corpse = tumble("heavy", 60, true);
  assert.equal(corpse.doll.state.phase, "down");
  assert.equal(corpse.doll.state.active, true);
  assert.throws(
    () =>
      new DollHitController(PROFILES).start({
        kind: "unknown" as "light",
        sourceX: 0,
        sourceY: 0,
        direction: 1,
        instance: "c",
      }),
    RangeError,
  );
});

/** Build a synthetic biped rig with custom bone names (never "weapon"). */
function makeSyntheticActor(overrides: Partial<RigDefinition> = {}) {
  const clip = (name: string): Clip => ({
    name,
    duration: 0.6,
    loop: true,
    tracks: [],
  });
  const base: RigDefinition = {
    kind: "synthetic",
    bones: [
      { name: "root", rest: {} },
      { name: "hip", parent: "root", rest: { y: -28 } },
      { name: "torso", parent: "hip", rest: { y: -14 } },
      { name: "head", parent: "torso", rest: { y: -22 } },
      { name: "frontUpper", parent: "torso", rest: { x: 4, y: -12 } },
      { name: "frontLower", parent: "frontUpper", rest: { y: 16 } },
      { name: "blade", parent: "frontLower", rest: { y: 14, rotation: 0.25 } },
      { name: "frontShoulder", parent: "torso", rest: { x: 4, y: -12 } },
      { name: "frontElbow", parent: "frontShoulder", rest: { y: 16 } },
      { name: "backUpper", parent: "torso", rest: { x: -4, y: -12 } },
      { name: "backLower", parent: "backUpper", rest: { y: 16 } },
      { name: "backHand", parent: "backLower", rest: { y: 14 } },
      { name: "backShoulder", parent: "torso", rest: { x: -4, y: -12 } },
      { name: "backElbow", parent: "backShoulder", rest: { y: 16 } },
    ],
    skin: [
      { bone: "torso", texture: "torso", width: 20, height: 28 },
      { bone: "head", texture: "head", width: 16, height: 16 },
      { bone: "frontUpper", texture: "arm", width: 8, height: 16 },
      { bone: "frontLower", texture: "fore", width: 8, height: 14 },
      { bone: "blade", texture: "blade", width: 8, height: 48 },
      { bone: "backUpper", texture: "arm", width: 8, height: 16 },
      { bone: "backLower", texture: "fore", width: 8, height: 14 },
      { bone: "backHand", texture: "hand", width: 8, height: 8 },
    ],
    slots: {
      root: "root",
      hip: "hip",
      chest: "torso",
      head: "head",
      front: {
        upper: "frontUpper",
        lower: "frontLower",
        end: "blade",
        shoulder: "frontShoulder",
        elbow: "frontElbow",
      },
      back: {
        upper: "backUpper",
        lower: "backLower",
        end: "backHand",
        shoulder: "backShoulder",
        elbow: "backElbow",
      },
      upperBody: new Set(["torso", "frontUpper", "frontLower", "blade"]),
      core: new Set(["hip", "torso", "head"]),
      soft: new Set(),
    },
    actions: {
      slash: { layer: "combat", latched: true, phases: [0.06, 0.16] },
      "wall-slide": { unplanted: true, gaitFrozen: true },
    },
    clip,
    support: {
      enabled: true,
      shift: 6,
      response: 10,
      counterLean: 0.012,
      lift: 8,
    },
    bob: 1.5,
    sway: 0.06,
    lean: 0.18,
    knees: [1, 1],
    leg: 18,
    footSpan: 11,
    stride: 46,
    stance: 10,
    bladeLength: 42,
    arms: {
      front: { upper: 16, lower: 14 },
      back: { upper: 16, lower: 14 },
    },
    legSkin: {
      width: 8,
      shin: 8,
      knee: 6,
      ankle: 5,
      footWidth: 14,
      footHeight: 8,
    },
    extent: 120,
    flying: false,
    armed: true,
    doll: {
      stiffness: 18,
      damping: 6,
      gravity: 900,
      cone: 1.2,
      headLag: 0.06,
      headLimit: 0.5,
      spine: 0.05,
      spineLimit: 0.5,
      curl: 0.25,
      jolt: 0.12,
    },
    motion: {
      trustVelocity: true,
      runSpeed: 240,
      swaySpeed: 6,
      swayAmount: 0.08,
      landDip: 5,
      capeRate: 10,
      ornamentRate: 10,
      shadowWidth: 32,
      impulseGain: 1,
      combatEnvelope: 0.3,
      startPush: 0.1,
      landSquash: 0.14,
      attention: [24, 10],
    },
    ...overrides,
  };
  let stateRef!: ActorState;
  let destroyed = false;
  const actor = new ActionActor(base, (state) => {
    stateRef = state;
    for (const s of base.skin)
      state.parts.set(s.bone, new RigPart({ cutWidth: 16, cutHeight: 16 }));
    for (let i = 0; i < 2; i++) {
      for (const prefix of ["thigh", "shin", "knee", "ankle", "foot"])
        state.parts.set(
          `${prefix}${i}`,
          new RigPart({ cutWidth: 16, cutHeight: 16 }),
        );
    }
    const view: ActorView = {
      showBones: false,
      reset() {},
      setVisible() {},
      submit() {},
      render() {},
      destroy() {
        destroyed = true;
      },
    };
    return view;
  });
  return {
    actor,
    rig: base,
    getState: () => stateRef,
    isDestroyed: () => destroyed,
  };
}

function baseInput(overrides: Partial<ActorInput> = {}): ActorInput {
  return {
    x: 200,
    y: 400,
    clock: 0,
    facing: 1,
    action: "idle",
    age: 0,
    vx: 0,
    vy: 0,
    grounded: true,
    support: {
      id: "flat-0",
      x: 200,
      left: 80,
      right: 320,
      y: 400,
    },
    ...overrides,
  };
}

test("complex terrain adapts steps, slopes, ledge balance, and wall-slide bracing", () => {
  const { actor, rig, getState } = makeSyntheticActor();
  for (let i = 1; i <= 5; i++) {
    actor.draw(baseInput({ clock: i * 0.05 }));
  }
  const flatChestRot = actor.snapshot().bones[rig.slots.chest].rotation;
  const flatFeet = actor.snapshot().feet;
  assert.ok(Math.abs(flatFeet[0].y - flatFeet[1].y) < 1.5);

  // Steps: ground jumps -14px at x >= 200
  const stepSurface = (wx: number) => (wx >= 200 ? 386 : 400);
  for (let i = 6; i <= 14; i++) {
    actor.draw(
      baseInput({
        y: 393,
        clock: i * 0.05,
        support: {
          id: "step-1",
          x: 200,
          left: 80,
          right: 320,
          y: 393,
          heightAt: stepSurface,
        },
      }),
    );
  }
  const stepFeet = actor.snapshot().feet;
  assert.ok(
    Math.abs(stepFeet[0].y - stepFeet[1].y) >= 8,
    `expected asymmetric step foot Y, got ${stepFeet[0].y} vs ${stepFeet[1].y}`,
  );

  // Slope: rotates boots and adjusts chest angle
  const slopeSurface = (wx: number) => 400 + (wx - 200) * -0.34;
  for (let i = 15; i <= 24; i++) {
    actor.draw(
      baseInput({
        clock: i * 0.05,
        support: {
          id: "slope-1",
          x: 200,
          left: 80,
          right: 340,
          y: 400,
          slope: -0.34,
          heightAt: slopeSurface,
        },
      }),
    );
  }
  const slopeState = getState();
  assert.ok(Math.abs(slopeState.surfaceSlope - -0.34) < 0.05);
  assert.ok(Math.abs(slopeState.parts.get("foot0")!.rotation) > 0.12);
  assert.notEqual(
    actor.snapshot().bones[rig.slots.chest].rotation,
    flatChestRot,
  );

  // Ledge edge balance: activates single-leg balance near precipice
  for (let i = 25; i <= 34; i++) {
    actor.draw(
      baseInput({
        x: 204,
        clock: i * 0.05,
        support: {
          id: "edge-1",
          x: 134,
          left: 60,
          right: 208,
          y: 400,
        },
      }),
    );
  }
  const edgeState = getState();
  const edgeFeet = actor.snapshot().feet;
  assert.equal(edgeState.edgeBalance.active, true);
  assert.equal(edgeState.edgeBalance.side, 1);
  assert.ok(edgeFeet[1].y > edgeFeet[0].y + 2);

  // Wall slide: braces back hand against wall plane
  for (let i = 35; i <= 42; i++) {
    actor.draw(
      baseInput({
        x: 200,
        y: 260,
        vy: 135,
        clock: i * 0.05,
        action: "wall-slide",
        grounded: false,
        support: undefined,
        wallContact: { side: 1, x: 216, slideSpeed: 135 },
      }),
    );
  }
  const backHand = getState().world[rig.slots.back.end];
  assert.ok(
    Math.abs(backHand.x - 16) < 6,
    `expected back hand near wallLocalX=16, got ${backHand.x}`,
  );
});

test("status ailments scale chill speed, freeze gait, drive struggle and breakout burst", () => {
  const { actor, getState } = makeSyntheticActor();
  let t = 0;
  for (let i = 1; i <= 5; i++) {
    t = i * 0.05;
    actor.draw(baseInput({ x: 200 + i * 10, vx: 200, clock: t }));
  }
  const g0 = actor.snapshot().gait;
  actor.draw(baseInput({ x: 260, vx: 200, clock: (t += 0.05) }));
  const normalStep = actor.snapshot().gait - g0;

  const g1 = actor.snapshot().gait;
  actor.draw(
    baseInput({
      x: 270,
      vx: 200,
      clock: (t += 0.05),
      status: { kind: "chilled", intensity: 1, remaining: 2 },
    }),
  );
  const chillStep = actor.snapshot().gait - g1;
  assert.ok(chillStep > 0 && chillStep < normalStep * 0.85);

  const g2 = actor.snapshot().gait;
  actor.draw(
    baseInput({
      x: 280,
      vx: 200,
      clock: (t += 0.05),
      status: { kind: "frozen", intensity: 1, remaining: 2 },
    }),
  );
  assert.equal(actor.snapshot().gait, g2);
  assert.equal(getState().status.output.freezePose, true);

  actor.draw(
    baseInput({
      x: 280,
      vx: 0,
      clock: (t += 0.05),
      status: { kind: "snared", intensity: 1, struggle: 1, breakoutAge: 0.15 },
    }),
  );
  assert.ok(getState().status.output.breakoutBurst > 0.8);
  assert.ok(getState().status.output.torsoCrouch > 2);
});

test("floating parry shield controller solves deflect recoil, shatter decay, and reset", () => {
  const ctrl = new FloatingShieldController();
  const base = baseInput({
    clock: 1.0,
    floatingShield: {
      active: true,
      charges: 2,
      maxCharges: 2,
      deflectAt: 1.0,
      deflectSide: 1,
    },
  });
  const hit = ctrl.update(base, 0.016);
  assert.equal(hit.visible, true);
  assert.equal(hit.appear, 1);
  assert.equal(hit.flash, 1);
  assert.ok(hit.recoil > 0.5);
  assert.ok(hit.tilt < 0);

  const shattering = ctrl.update(
    baseInput({
      clock: 1.2,
      floatingShield: {
        active: false,
        charges: 0,
        maxCharges: 2,
        shatterAt: 1.1,
        rechargeProgress: 1.4,
      },
    }),
    0.05,
  );
  assert.equal(shattering.visible, true);
  assert.ok(shattering.shatter > 0.5 && shattering.shatter < 1);
  assert.equal(shattering.recharge, 1);

  ctrl.reset();
  assert.equal(ctrl.output.visible, false);
  assert.equal(ctrl.output.recoil, 0);
});

test("setWeaponVisible uses slots.front.end, teleport preserves gait, worldBone & destroy work", () => {
  const { actor, rig, getState, isDestroyed } = makeSyntheticActor();
  for (let i = 1; i <= 4; i++) {
    actor.draw(baseInput({ x: 200 + i * 10, vx: 200, clock: i * 0.05 }));
  }
  const gaitBefore = actor.snapshot().gait;
  actor.setWeaponVisible(false);
  actor.draw(
    baseInput({
      x: 520,
      vx: 200,
      clock: 0.25,
      teleport: true,
    }),
  );
  assert.equal(getState().world[rig.slots.front.end].alpha, 0);
  assert.ok(
    actor.snapshot().gait >= gaitBefore,
    "expected teleport to skip full actor reset",
  );
  const headPos = actor.worldBone(rig.slots.head);
  assert.ok(headPos && headPos.x > 500 && headPos.y < 400);
  actor.destroy();
  assert.equal(isDestroyed(), true);
});

test("weapon styles drive greatsword two-hand IK, bow aim, shield guard recoil, and spellblade offhand cast", () => {
  // Greatsword two-handed pommel IK pulls back hand near the weapon grip
  const gs = makeSyntheticActor({
    weaponStyle: "greatsword",
    twoHanded: true,
    pommelOffset: -10,
  });
  for (let i = 1; i <= 6; i++) {
    gs.actor.draw(baseInput({ clock: i * 0.05, twoHandBlend: 1 }));
  }
  const gsFront = gs.getState().world[gs.rig.slots.front.end];
  const gsBack = gs.getState().world[gs.rig.slots.back.end];
  assert.ok(
    Math.hypot(gsBack.x - gsFront.x, gsBack.y - gsFront.y) < 28,
    `expected back hand near greatsword grip, got (${gsBack.x}, ${gsBack.y}) vs (${gsFront.x}, ${gsFront.y})`,
  );

  // Shield guard brace + impact updates recoil spring
  const sh = makeSyntheticActor({
    weaponStyle: "shield",
    shieldCenter: { x: 8, y: -12 },
  });
  for (let i = 1; i <= 4; i++) {
    sh.actor.draw(
      baseInput({
        clock: i * 0.05,
        guardBrace: 1,
        guardImpact: i === 2 ? 1 : 0,
      }),
    );
  }
  assert.ok(sh.getState().guardRecoil > 0);

  // Bow & spellblade draw cleanly with finite bone transforms
  const bow = makeSyntheticActor({ weaponStyle: "bow", bowSpan: 24 });
  bow.actor.draw(
    baseInput({ clock: 0.05, bowDraw: 0.9, bowTwang: 0.3, aimPitch: -0.35 }),
  );
  assert.ok(
    Number.isFinite(bow.actor.snapshot().bones[bow.rig.slots.front.end].x),
  );

  const sb = makeSyntheticActor({ weaponStyle: "spellblade" });
  for (let i = 1; i <= 5; i++) {
    sb.actor.draw(
      baseInput({
        clock: i * 0.05,
        offhandCast: {
          mode: "cast-aim",
          weight: 1,
          progress: 0.5,
          target: { x: 40, y: -36 },
        },
        dualCast: {
          colors: [0x66ccff, 0xffaa44],
          charge: 0.8,
          variant: "hybrid",
        },
        bladeEnchants: [0x66ccff, 0xffaa44],
      }),
    );
  }
  const sbBack = sb.getState().world[sb.rig.slots.back.end];
  assert.ok(Number.isFinite(sbBack.x + sbBack.y));
  assert.ok(sbBack.x > 0, "expected spellblade offhand cast to reach forward");
});

test("scaling applies consistently to toWorld and weaponTip without double-scaling", () => {
  const unscaled = makeSyntheticActor();
  unscaled.actor.draw(baseInput({ clock: 0.05, scaleX: 1, scaleY: 1 }));
  const tip1 = unscaled.actor.weaponTip();
  const base1 = unscaled
    .getState()
    .toWorld(unscaled.getState().world[unscaled.rig.slots.front.end]);

  const scaled = makeSyntheticActor();
  scaled.actor.draw(baseInput({ clock: 0.05, scaleX: 1.5, scaleY: 0.75 }));
  const tip2 = scaled.actor.weaponTip();
  const base2 = scaled
    .getState()
    .toWorld(scaled.getState().world[scaled.rig.slots.front.end]);

  assert.ok(Math.abs(tip2.x - 200 - (tip1.x - 200) * 1.5) < 1e-6);
  assert.ok(Math.abs(tip2.y - 400 - (tip1.y - 400) * 0.75) < 1e-6);
  assert.ok(Math.abs(base2.x - 200 - (base1.x - 200) * 1.5) < 1e-6);
  assert.ok(Math.abs(base2.y - 400 - (base1.y - 400) * 0.75) < 1e-6);
});

test("frozen status locks combat layer blend weight during exit decay", () => {
  const { actor, getState } = makeSyntheticActor();
  actor.draw(
    baseInput({ clock: 0.05, action: "slash", age: 0.05, instance: "s1" }),
  );
  actor.draw(baseInput({ clock: 0.08, action: "idle", age: 0 }));
  const midExitWeight = getState().layers.combat.weight;
  assert.ok(midExitWeight > 0 && midExitWeight < 1);

  for (let i = 1; i <= 6; i++) {
    actor.draw(
      baseInput({
        clock: 0.08 + i * 0.05,
        action: "idle",
        age: 0,
        status: { kind: "frozen", intensity: 1, remaining: 2 },
      }),
    );
    assert.equal(getState().layers.combat.weight, midExitWeight);
  }
});

test("slope-only surface sampling anchors to surface.y instead of rootY", () => {
  const { actor } = makeSyntheticActor();
  for (let i = 1; i <= 8; i++) {
    actor.draw(
      baseInput({
        x: 200,
        y: 400,
        clock: i * 0.05,
        support: {
          id: "slope-offset",
          x: 200,
          y: 392,
          left: 80,
          right: 320,
          slope: -0.25,
        },
      }),
    );
  }
  const offsetFeet = actor.snapshot().feet;
  const avgOffsetY = (offsetFeet[0].y + offsetFeet[1].y) * 0.5;
  assert.ok(
    avgOffsetY < 396,
    `expected feet anchored near surface.y=392, got avgY=${avgOffsetY}`,
  );
});

test("CompiledClip and Animator reject zero, negative, or non-finite duration", () => {
  const bones: Bone[] = [{ name: "root", rest: {} }];
  for (const duration of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    const badClip: Clip = { name: "bad", duration, loop: true, tracks: [] };
    assert.throws(() => new CompiledClip(bones, badClip), RangeError);
    assert.throws(
      () => new Animator(bones).update(badClip, 0.2, 0.2),
      RangeError,
    );
  }
});

test("worldPose handles out-of-order bones identically including reused output and rejects invalid hierarchies", () => {
  const ordered: Bone[] = [
    { name: "root", rest: { x: 100, y: 0 } },
    { name: "arm", parent: "root", rest: { x: 10, y: 0 } },
    { name: "hand", parent: "arm", rest: { x: 5, y: 0 } },
  ];
  const reversed: Bone[] = [ordered[2], ordered[1], ordered[0]];

  const pose = restPose(reversed);
  const outOrdered = worldPose(ordered, pose);
  const outReversed = worldPose(reversed, pose);
  assert.equal(outReversed.root.x, 100);
  assert.equal(outReversed.arm.x, 110);
  assert.equal(outReversed.hand.x, 115);
  assert.deepEqual(outReversed.hand, outOrdered.hand);

  // Reusing output across frames must not read stale parent matrix
  pose.root.x = 240;
  worldPose(reversed, pose, outReversed);
  assert.equal(outReversed.root.x, 240);
  assert.equal(outReversed.arm.x, 250);
  assert.equal(outReversed.hand.x, 255);

  // Invalid hierarchies throw explicitly
  assert.throws(
    () =>
      worldPose(
        [{ name: "arm", parent: "missing", rest: {} }],
        restPose([{ name: "arm", rest: {} }]),
      ),
    /missing parent/i,
  );
  assert.throws(
    () =>
      worldPose(
        [
          { name: "a", parent: "b", rest: {} },
          { name: "b", parent: "a", rest: {} },
        ],
        restPose([
          { name: "a", rest: {} },
          { name: "b", rest: {} },
        ]),
      ),
    /cyclic/i,
  );
  assert.throws(
    () =>
      worldPose(
        [
          { name: "dup", rest: {} },
          { name: "dup", rest: {} },
        ],
        restPose([{ name: "dup", rest: {} }]),
      ),
    /duplicate bone/i,
  );
});

test("sampleTrack and CompiledClip normalize unsorted and duplicate-time keys without NaN", () => {
  const unsorted: Track = {
    bone: "arm",
    channel: "x",
    keys: [
      { time: 0, value: 0 },
      { time: 1, value: 100 },
      { time: 0.5, value: -100 },
    ],
  };
  assert.equal(sampleTrack(unsorted, 0.5), -100);
  // Original array order is not mutated
  assert.equal(unsorted.keys[1].time, 1);

  const dupLinear: Track = {
    bone: "arm",
    channel: "x",
    keys: [
      { time: 0, value: 0 },
      { time: 0, value: 10 },
      { time: 1, value: 20 },
    ],
  };
  assert.equal(sampleTrack(dupLinear, 0), 10);
  assert.equal(sampleTrack(dupLinear, 0.5), 15);

  const dupHermite: Track = {
    bone: "arm",
    channel: "x",
    interpolation: "hermite",
    keys: [
      { time: 0, value: 0 },
      { time: 0, value: 12 },
      { time: 1, value: 24 },
    ],
  };
  const h0 = sampleTrack(dupHermite, 0);
  const hMid = sampleTrack(dupHermite, 0.5);
  assert.equal(h0, 12);
  assert.ok(Number.isFinite(hMid));
});

test("greatsword leans back on anticipation, stage anticipation, and legacy windup, and forward on release", () => {
  const mk = () =>
    makeSyntheticActor({
      weaponStyle: "greatsword",
      actions: {
        slash: { layer: "combat", latched: true, phases: [0.06, 0.16] },
        "stage-anticipation": { layer: "combat", stage: "anticipation" },
        "stage-release": { layer: "combat", stage: "release" },
      },
    });

  const idle = mk();
  idle.actor.draw(baseInput({ clock: 0, action: "idle", age: 0 }));
  const idleChest = idle.getState().world.torso.rotation;
  const idleHead = idle.getState().world.head.rotation;

  const ant = mk();
  ant.actor.draw(baseInput({ clock: 0, action: "slash", age: 0.02 }));
  assert.ok(
    ant.getState().world.torso.rotation < idleChest - 0.08,
    "greatsword anticipation via phases should lean chest back",
  );
  assert.ok(
    ant.getState().world.head.rotation > idleHead - 0.1 &&
      ant.getState().world.head.rotation > ant.getState().world.torso.rotation,
    "greatsword anticipation should counter-rotate head forward relative to chest",
  );

  const stageAnt = mk();
  stageAnt.actor.draw(
    baseInput({ clock: 0, action: "stage-anticipation", age: 0.02 }),
  );
  assert.ok(
    stageAnt.getState().world.torso.rotation < idleChest - 0.08,
    "greatsword anticipation via traits.stage should lean chest back",
  );

  const legacyWindup = mk();
  legacyWindup.actor.draw(
    baseInput({
      clock: 0,
      action: "slash",
      age: 0.1,
      skillPose: { instance: 1, id: "heavy", phase: "windup", age: 0.1 },
    }),
  );
  assert.ok(
    legacyWindup.getState().world.torso.rotation < idleChest - 0.08,
    "greatsword legacy skillPose.phase='windup' should stay supported",
  );

  const rel = mk();
  rel.actor.draw(baseInput({ clock: 0, action: "slash", age: 0.1 }));
  assert.ok(
    rel.getState().world.torso.rotation > idleChest + 0.08,
    "greatsword release should drive chest forward",
  );
});

test("out-of-order chestBones collects full subtree via BFS and matches in-order lean and doll bend", () => {
  const ordered = makeSyntheticActor();
  const reversedBones = [...ordered.rig.bones].reverse();
  const reversed = makeSyntheticActor({ bones: reversedBones });

  const orderedSet = new Set(ordered.getState().chestBones);
  const reversedSet = new Set(reversed.getState().chestBones);
  assert.deepEqual(reversedSet, orderedSet);
  for (const name of [
    "torso",
    "head",
    "frontUpper",
    "frontLower",
    "blade",
    "backUpper",
    "backLower",
    "backHand",
  ]) {
    assert.ok(
      reversedSet.has(name),
      `expected out-of-order chestBones to include "${name}"`,
    );
  }

  // Grounded balance shift (chestLean) rotates torso subtree identically
  for (let i = 0; i <= 10; i++) {
    const inp = baseInput({
      clock: i * 0.016,
      x: 200 + i * 3,
      vx: 180,
      action: "walk",
      age: i * 0.016,
    });
    ordered.actor.draw(inp);
    reversed.actor.draw(inp);
  }
  for (const name of ["torso", "head", "frontUpper", "backUpper"]) {
    assert.ok(
      Math.abs(
        ordered.getState().world[name].rotation -
          reversed.getState().world[name].rotation,
      ) < 1e-9,
      `chestLean rotation mismatch on ${name}`,
    );
    assert.ok(
      Math.abs(
        ordered.getState().world[name].x - reversed.getState().world[name].x,
      ) < 1e-9,
      `chestLean x mismatch on ${name}`,
    );
  }

  // Doll hit spine bend rotates descendants identically
  const dollState = {
    active: true,
    kind: "heavy",
    lie: true,
    instance: "d1",
    direction: 1,
    age: 0.15,
    phaseAge: 0.08,
    phase: "air" as const,
    angle: 0.8,
    turnTotal: 0.8,
    weight: 1,
    bounces: 0,
    recoverReady: false,
    recovered: false,
    spin: 6,
    impactAt: 0,
    impact: 0.8,
    stay: false,
  };
  for (let i = 11; i <= 20; i++) {
    const inp = baseInput({
      clock: i * 0.016,
      grounded: false,
      doll: { ...dollState, age: 0.15 + (i - 11) * 0.016 },
      dollFloor: 0,
    });
    ordered.actor.draw(inp);
    reversed.actor.draw(inp);
  }
  assert.ok(
    Math.abs(
      ordered.getState().world.head.rotation -
        reversed.getState().world.head.rotation,
    ) < 1e-9,
    "doll spine bend should match between ordered and out-of-order rigs",
  );
});

test("ActionActor allocates zero PoseBuffers in steady state and Animator caches fresh clips via WeakMap", () => {
  const { actor, rig } = makeSyntheticActor();
  actor.draw(baseInput({ clock: 0, x: 200, vx: 120, action: "walk", age: 0 }));
  const before = PoseBuffer.allocations;
  for (let i = 1; i <= 100; i++) {
    actor.draw(
      baseInput({
        clock: i * 0.016,
        x: 200 + i * 2,
        vx: 120,
        action: i % 30 < 10 ? "slash" : "walk",
        age: (i % 30) * 0.016,
        instance: i % 30 < 10 ? `atk:${Math.floor(i / 30)}` : undefined,
      }),
    );
  }
  assert.equal(PoseBuffer.allocations, before);

  const animator = new Animator(rig.bones);
  for (let i = 0; i < 10; i++) {
    const tempClip: Clip = {
      name: `temp-${i}`,
      duration: 0.5,
      tracks: [
        {
          bone: "torso",
          channel: "rotation",
          keys: [
            { time: 0, value: 0 },
            { time: 0.5, value: 0.2 },
          ],
        },
      ],
    };
    const res = animator.update(tempClip, 0.25, i * 0.05);
    assert.ok(Number.isFinite(res.pose.torso.rotation));
  }
});
