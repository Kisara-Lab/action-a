# @kisara-lab/action-a

Layered, procedural skeletal animation for 2D action characters. Authored
clips are blended on three layers (locomotion, combat, reaction) and then
corrected by solvers: planted feet and balance, complex terrain adaptation,
multi-weapon arm IK, status ailment choreography, an autonomous floating parry
shield, body impulses, attention, a hit ragdoll and the get-up after it.

The core has no dependencies and no renderer. `@kisara-lab/action-a/phaser`
draws it in a Phaser 3 scene (Canvas renderer).

Status: pre-release (`v0.2.1`), extracted from Dewlight Gate. The API may
change.

## Use

```ts
import { createPhaserActor } from "@kisara-lab/action-a/phaser";
import type { RigDefinition } from "@kisara-lab/action-a";

const hero: RigDefinition = {
  kind: "hero",
  bones: [{ name: "root", rest: {} } /* hip, torso, head, arms … */],
  skin: [{ bone: "torso", texture: "tunic", width: 27, height: 31 }],
  slots: { root: "root", hip: "hip", chest: "torso", head: "head" /* … */ },
  actions: { slash: { layer: "combat", latched: true, phases: [0.065, 0.16] } },
  clip: (action) => clips[action],
  // leg, stride, support, doll, motion … see RigDefinition
};

const actor = createPhaserActor(scene, hero, { texture: "hero-atlas" });

// once per simulation tick
actor.draw({
  x,
  y,
  clock,
  facing,
  vx,
  vy,
  grounded,
  action: "slash",
  age: clock - attackStartedAt,
  instance: `attack:${attackStartedAt}`,
});
```

- **Rig** — bones, skin sprites, leg and arm lengths, and `slots` that tell the
  engine which bone is the hip, the chest, the weapon hand and so on. The engine
  never names a bone or an action itself.
- **Actions** — plain strings. `actions[name]` holds the traits the engine
  needs (which layer, whether feet stay planted, whether it fires an impulse).
  `idle`, `walk`, `run`, `rise`, `apex` and `fall` are requested by the
  locomotion layer and should have clips.
- **Input** — everything the game knows this tick (`ActorInput`). Gameplay
  state is read-only to the engine; it never moves the character.
- **Pipeline** — `compose → express → legs → grip | doll → brace → follow →
floatingShield → view → trail`, one file per stage in `src/stages`.

The rig is a biped with two arms. Other body plans are not supported yet.

## What's new in `0.2.1`

- **Greatsword anticipation fix** — `BodyExpression` now checks
  `phase === "anticipation" || phase === "windup"` and falls back to
  `traits.stage`, matching `phaseOf()` and `SkillPhase`.
- **Out-of-order `chestBones` BFS** — `ActorState` collects the full chest
  descendant subtree regardless of bone ordering in `rig.bones`.
- **Hot-path allocations & clip cache** — switched `Animator` clip cache to
  `WeakMap`, removed `Object.values` and per-frame input/array spreads across
  `core`, `compose`, `express`, `legs`, `doll`, `support`, and `actor`.

## What's new in `0.2.0`

- **Complex terrain** — per-foot surface sampling (`support.heightAt`) for
  steps and curbs, slope-matched boot angles and torso compensation
  (`support.slope`), ledge-edge single-leg balance (`edgeBalance`), and airborne
  wall-slide back-palm bracing (`wallContact`).
- **Weapon styles & dual-hand IK** — `weaponStyle` supports `"blade"`, `"bow"`
  (`bowDraw` / `bowTwang` / `aimPitch`), `"staff"` (`castCharge` /
  `castColor`), `"greatsword"` (`twoHanded` / `pommelOffset` / `twoHandBlend`),
  `"shield"` (`guardBrace` / `guardImpact` / `guardBroken` / `shieldCenter`),
  and `"spellblade"` (`offhandCast`, `dualCast`, `bladeEnchants`).
- **Status ailments (`StatusController`)** — `snared`, `frozen` (locks gait
  and pose), `stunned`, `chilled` (scales gait speed), `burned`, active
  `struggle` motion, and `breakoutAge` shatter bursts.
- **Floating parry shield (`FloatingShieldController`)** — pure underdamped
  spring solver with deflect recoil, flash, shatter decay, and recharge
  progress.
- **Lifecycle & visuals** — `teleport` preserves state across intentional
  blinks, `setWeaponVisible(false)` cleanly hides `slots.front.end` and clears
  its trail, `destroy()` tears down views, `worldBone()` / `weaponTip()` expose
  solved world coordinates, and `ActorInput` adds `tint`, `hitFlash`, `scaleX`,
  `scaleY`, `trailColor`, `trailEdgeColor`, `echoColor`, and custom `legSkin`
  atlas frames.

## Renderers

Implement `ActorView` to draw with something else: create one `RigPart` per
skin sprite in `state.parts` (draw order) plus the leg parts `thigh{i}`,
`shin{i}`, `knee{i}`, `ankle{i}` and `foot{i}` for legs 0 and 1, which the
solvers place themselves. Then present them in `submit` and draw
overlays in `render`. `src/phaser/view.ts` is the reference.
