# @kisara-lab/action-camera

Simulation-clock 2D side-scrolling action camera with turn-hysteresis
look-ahead, vertical deadzone anchoring, true-fall tracking, arena and encounter
framing, look-up/down offsets, landmark focus pulls, bounds clamping and
reduced-motion support. Pure TypeScript, no dependencies, no renderer.

Status: pre-release (`v0.2.1`), extracted from Dewlight Gate. The API may
change.

## Use

```ts
import { ActionCamera } from "@kisara-lab/action-camera";

const camera = new ActionCamera();

// once per simulation tick
camera.update(
  {
    x: player.x,
    y: player.y,
    vx: player.vx,
    vy: player.vy,
    clock: simTime,
    onGround: player.onGround,
    groundY: player.groundY,
    lookDown: holdingDown,
    arena: bossArena,
  },
  viewportWidth,
  viewportHeight,
  baseZoom,
  worldWidth,
  floorY,
  reducedMotion,
  minX,
);

renderer.setScroll(camera.x, camera.y);
renderer.setZoom(camera.zoom);
```

## Features

- **Simulation-clock safe** — `clock` drives all easing; keeping `clock`
  constant while paused freezes every camera value.
- **Snap on start/teleport** — snaps immediately on the first tick, viewport
  resize, clock rewind, `reset()`, or jumps exceeding `550` units.
- **Turn-hysteresis look-ahead** — leads ahead in the movement direction and
  waits for `70` units of opposite travel before flipping sides, preventing
  jitter during micro-adjustments.
- **Vertical deadzone & fall tracking** — anchors vertically while grounded so
  hops and low ledges stay calm, and accelerates downward when truly falling.
- **Arena & encounter framing** — zooms out smoothly to keep locked boss
  arenas or combat encounters comfortably in frame.
- **Focus pulls** — `focusOn(x, y, clock)` glides smoothly toward a landmark
  over 3 seconds (automatically cancelled if the player moves away or when
  `reduced` is true).

## What's new in `0.2.1`

- Fixed double exponential zoom damping when transitioning into `arena` or
  `encounter` framing without snapping, so `camera.zoom` converges cleanly to
  the exact target zoom.
