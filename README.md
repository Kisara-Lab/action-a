<div align="center">

# ACTION-A

**English** | [简体中文](README.zh-CN.md)

> **Layered procedural skeletal animation, frame-rate independent skill simulation, and a simulation-clock 2D camera.**  
> Zero-dependency TypeScript cores extracted from [Rogue Dewlight Gate](https://github.com/Kisara-Lab/rogue-dewlight-gate) — turn minimal authored clips into physics-responsive 2D action characters without a Spine or DragonBones runtime.

[![npm](https://img.shields.io/npm/v/%40kisara-lab%2Faction-a?label=npm&color=cb3837&logo=npm)](https://www.npmjs.com/org/kisara-lab)
[![Version](https://img.shields.io/badge/version-v0.2.0-5c6ac4)](https://github.com/Kisara-Lab/action-a)
![Zero-Dep Core](https://img.shields.io/badge/core%20deps-0-2da44e)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![Phaser 3](https://img.shields.io/badge/adapter-Phaser%203%20Canvas-7c3aed)
![Tests](https://img.shields.io/badge/unit%20tests-29%20passed-2da44e)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-Dewlight%20Gate-2ea44f?logo=github)](https://kisara-lab.github.io/rogue-dewlight-gate/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[Visual Showcase](#visual-showcase) · [Packages](#packages-at-a-glance) · [Pipeline](#how-action-a-works) · [Quick Start](#quick-taste) · [Capabilities](#key-capabilities) · [Development](#development)

</div>

---

## Visual Showcase

Captured live from the **ACTION-A** and **ACTION-SKILL** debug labs and production stages inside [Rogue Dewlight Gate](https://github.com/Kisara-Lab/rogue-dewlight-gate):

|                           Real-Time Skeleton, Contacts & Swing Trail                            |                          120 Hz Skill Hit Window & Buffered Combo                           |
| :---------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------: |
| ![Skeleton joints, contact markers, weapon axis and swing trail](docs/media/action-a-bones.png) | ![Active 120 Hz skill hitbox, dash trail and grip markers](docs/media/action-skill-lab.png) |
| **One Biped Rig, Five Weapon IK Styles (`blade` / `shield` / `bow` / `staff` / `spellblade`)**  |                    **Slope-Matched Boots & Torso Balance Compensation**                     |
|            ![Multi-weapon Elven Legion and hero rigs](docs/media/weapon-styles.png)             |    ![Hero standing on a sloped surface with matched boots](docs/media/terrain-slope.png)    |

---

## Packages at a Glance

The three packages **do not depend on each other** — adopt the full stack or pull in just one.

| Package                                                   | Role                                        |                  Runtime Deps                  | Key Features                                                                                                                                                            |                    Docs                    |
| :-------------------------------------------------------- | :------------------------------------------ | :--------------------------------------------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------: |
| **[`@kisara-lab/action-a`](packages/action-a)**           | Procedural 2D skeletal animation engine     | `0` core<br/>(`phaser` optional for `/phaser`) | 3-layer clip blending, terrain & foot planting, 6 weapon IK styles, status ailments, floating parry shield, hit ragdoll & recovery, weapon trails                       |   [README](packages/action-a/README.md)    |
| **[`@kisara-lab/action-skill`](packages/action-skill)**   | Frame-rate independent move & skill runtime |                      `0`                       | Fixed `1/120 s` substeps, 3 phases, hit windows, forced movement, launches, instant blinks, gravity scaling, 2-stage follow-ups, input buffering, hit-confirmed cancels | [README](packages/action-skill/README.md)  |
| **[`@kisara-lab/action-camera`](packages/action-camera)** | Simulation-clock 2D side-scrolling camera   |                      `0`                       | Turn-hysteresis look-ahead, vertical deadzone anchoring, true-fall tracking, arena/encounter framing, landmark focus pulls, reduced motion                              | [README](packages/action-camera/README.md) |

> **Zero game content baked in.** You supply the rig (bones, textures, role slots), clips, action traits, skill definitions, and camera bounds. The engines never hardcode a bone name, action name, or skill ID.

---

## How `action-a` Works

Gameplay **always owns the truth** (`x`, `y`, `vx`, `vy`, state). Every tick, `action-a` reads a plain `ActorInput` snapshot, runs a deterministic 10-stage solver pipeline, and emits transforms without ever mutating gameplay physics:

```mermaid
flowchart LR
  IN["ActorInput (read-only)"] --> C["compose (3-layer blend)"]
  C --> E["express (attention & recoil)"]
  E --> L["legs (planting, terrain & balance)"]
  L --> G["grip (6 weapon IK) / doll (ragdoll)"]
  G --> B["brace (landing & wall)"]
  B --> F["follow (cape & scarf inertia)"]
  F --> S["floatingShield (spring solver)"]
  S --> V["view (ActorView submit)"]
  V --> T["trail (subsampled ribbon)"]
```

Each stage lives in its own focused file inside [`packages/action-a/src/stages/`](packages/action-a/src/stages), making custom extensions straightforward.

---

## Quick Taste

Install any package independently from npm:

```sh
npm install @kisara-lab/action-a
npm install @kisara-lab/action-skill
npm install @kisara-lab/action-camera
```

### 1. `@kisara-lab/action-a/phaser` — Animate a rig every tick

```ts
import { createPhaserActor } from "@kisara-lab/action-a/phaser";

const actor = createPhaserActor(scene, heroRig, { texture: "hero-atlas" });

// Called once per simulation tick (read-only gameplay snapshot)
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

### 2. `@kisara-lab/action-skill` — Deterministic 1/120 s skill simulation

```ts
import { SkillRuntime, skillContains } from "@kisara-lab/action-skill";

const skills = new SkillRuntime(moveDefinitions);

skills.request("thrust", { energy, grounded, facing }); // buffers for 0.2 s by default
const step = skills.tick(dt, { energy, grounded, facing, blocked: stunned });

energy -= step.cost;
x += step.dx;
if (step.blink) {
  x += step.blink.dx;
  y += step.blink.dy;
}
for (const hit of step.hits) {
  for (const enemy of enemies) {
    if (skillContains(hit, { x, y }, enemy) && skills.claim(hit, enemy.id))
      damage(enemy);
  }
}
```

### 3. `@kisara-lab/action-camera` — Pause-safe 2D action framing

```ts
import { ActionCamera } from "@kisara-lab/action-camera";

const camera = new ActionCamera();
camera.update(
  { x, y, vx, vy, clock: simTime, onGround, groundY, lookDown, arena },
  width,
  height,
  baseZoom,
  worldWidth,
  floorY,
  reducedMotion,
  minX,
);
renderer.setScroll(camera.x, camera.y);
renderer.setZoom(camera.zoom);
```

Full API references and complete examples live in each package README:
[action-a](packages/action-a/README.md) · [action-skill](packages/action-skill/README.md) · [action-camera](packages/action-camera/README.md)

---

## Key Capabilities

- **6 Weapon IK Styles**: `"blade"`, `"bow"` (`bowDraw` / `bowTwang` / `aimPitch`), `"staff"` (`castCharge` / `castColor`), `"greatsword"` (two-handed pommel IK & blend), `"shield"` (brace, damped recoil, guard break), and `"spellblade"` (offhand cast, dual cast, blade enchants).
- **Complex Terrain Adaptation**: Per-foot height sampling (`support.heightAt`) for steps and curbs, slope-matched boot angles and torso pitch (`support.slope`), single-leg ledge balance (`edgeBalance`), and airborne wall-slide back-palm bracing (`wallContact`).
- **Status Ailments & Breakout Bursts**: Built-in `StatusController` handling `snared`, `frozen` (locks gait & pose blend weights), `stunned`, `chilled` (scales gait speed), `burned`, active `struggle` thrashing, and `breakoutAge` shatter bursts.
- **Hit Ragdoll & Recovery Tech**: `DollHitController` drives knockback tumbling, wall/ground bounces, and player-timed ground/air recovery back onto planted feet.
- **Autonomous Floating Parry Shield**: Underdamped spring solver (`FloatingShieldController`) tracking deflect recoil, flash, shatter decay, and recharge progress.
- **Scale-Aware Weapon Trails & Topology Validation**: `CompiledClip` validates positive finite durations, `orderedBones()` performs cached topological sorting (rejecting cycles/missing parents/duplicates), track keys pre-normalize duplicate timestamps without `0/0` `NaN`, and `WeaponTrail` interpolates `scaleX`/`scaleY` across subsamples.
- **Pluggable Renderers via `ActorView`**: Phaser 3 (Canvas) works out of the box through `@kisara-lab/action-a/phaser`. Implement `ActorView` (create `RigPart` sprites, apply transforms in `submit`, draw overlays in `render`) to target PixiJS, raw Canvas 2D, or WebGL.

---

## Production Showcase

ACTION-A powers **[Rogue Dewlight Gate](https://github.com/Kisara-Lab/rogue-dewlight-gate)** ([Play Live on GitHub Pages](https://kisara-lab.github.io/rogue-dewlight-gate/)), a 2D action roguelike featuring **261 procedural skeletal parts** (`222` combat + `39` civic town NPCs), multi-weapon Elven Legion formations, dual-slot Twin-Chant boss AI, Abyssal Outland demons, and a three-tier border town.

---

## Development

Requires **Node.js `>= 22`**.

```sh
npm ci
npm run format:check
npm run typecheck
npm run build         # compiles all three packages to packages/*/dist
npm test              # runs tests/*.test.ts directly against TypeScript source
```

```text
packages/
├── action-a/         # layered procedural animation engine
│   ├── src/aegis/      # floating parry shield spring solver
│   ├── src/stages/     # one file per pipeline stage
│   ├── src/status/     # status ailment, struggle & breakout solver
│   ├── src/doll-hit/   # hit ragdoll simulation
│   ├── src/support/    # terrain height, slope & ledge sampling
│   └── src/phaser/     # Phaser 3 Canvas adapter
├── action-skill/     # 1/120 s move & skill runtime
└── action-camera/    # simulation-clock 2D side-scrolling camera
tests/                # 29 engine-only unit tests (no game content)
docs/media/           # visual showcase screenshots
```

Inside this workspace, packages resolve to TypeScript source via the `"source"` export condition; built consumers resolve to `dist/`.

---

## Status & Limits

Pre-release (**`v0.2.0`**):

- Published under the **`@kisara-lab/*`** npm scope (`v0.2.0`). APIs may still evolve before `1.0.0`.
- `action-a` rigs currently assume **bipeds with two arms**. Other body plans are not supported yet.
- The built-in renderer adapter targets **Phaser 3 (Canvas)**. Implement `ActorView` for other renderers.

## License

[MIT](LICENSE)
