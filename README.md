# ACTION-A

Three small TypeScript libraries for 2D action games, extracted from the game
[Dewlight Gate](https://github.com/Kisara-Lab/rogue-dewlight-gate).

- **[`@dewlight/action-a`](packages/action-a)** — layered, procedural skeletal
  animation. Authored clips are blended on locomotion, combat and reaction
  layers, then corrected by solvers: planted feet and balance, complex terrain
  (steps, slopes, ledge balance, wall-slide bracing), multi-weapon IK styles
  (`blade`, `bow`, `staff`, `greatsword`, `shield`, `spellblade`), status
  ailments & breakout bursts, an autonomous floating parry shield, body
  impulses, attention, a hit ragdoll and the get-up after it. The core has no
  dependencies and no renderer; `@dewlight/action-a/phaser` draws it in
  Phaser 3 (Canvas).
- **[`@dewlight/action-skill`](packages/action-skill)** — frame-rate independent
  simulation of moves and skills: three phases, hit windows, forced movement,
  launches, instant blinks, gravity scaling, two-stage follow-ups, cooldowns,
  input buffering, hit-confirmed cancels, air-charge resets and per-target hit
  de-duplication. Pure logic, no dependencies.
- **[`@dewlight/action-camera`](packages/action-camera)** — simulation-clock 2D
  side-scrolling action camera: turn-hysteresis horizontal look-ahead, vertical
  deadzone anchoring, true-fall tracking, arena/encounter framing, look-up/down
  offsets, smooth focus pulls, bounds clamping and reduced-motion support. Pure
  logic, no dependencies.

The three packages do not depend on each other. Use any one alone.

## Status

Pre-release (`v0.2.0`).

- **Not on npm yet.** Clone the repository to try it. The package names may
  change before the first publish.
- The API may change without notice.
- `action-a` rigs are bipeds with two arms. Other body plans are not supported.
- The only renderer is Phaser 3 with the Canvas renderer. `ActorView` is the
  seam for writing another.

## Using it

Each package has its own README with a minimal example:

- [packages/action-a/README.md](packages/action-a/README.md)
- [packages/action-skill/README.md](packages/action-skill/README.md)
- [packages/action-camera/README.md](packages/action-camera/README.md)

None of the packages ship game content. You supply the rig (bones, sprites,
which bone plays which role), the clips, the action traits, the skill
definitions and the camera bounds; the engines never name a bone, an action or
a skill themselves.

## Development

Requires Node 22.

```sh
npm install
npm run build # compiles all three packages to packages/*/dist
npm test      # runs tests/*.test.ts against the TypeScript source
npm run typecheck
npm run format:check
```

```
packages/
  action-a/       animation engine
    src/aegis/      floating parry shield spring solver
    src/stages/     one file per pipeline stage
    src/status/     status ailment, struggle & breakout solver
    src/phaser/     Phaser 3 adapter
  action-skill/   move and skill runtime
  action-camera/  simulation-clock 2D camera
tests/            engine-only tests, no game content
```

Inside this repository the packages resolve to their TypeScript source through
the `source` export condition; published builds resolve to `dist`.

## License

[MIT](LICENSE)
