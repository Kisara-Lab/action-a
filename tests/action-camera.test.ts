import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionCamera, type CameraTarget } from "@kisara-lab/action-camera";

function makeTarget(overrides: Partial<CameraTarget> = {}): CameraTarget {
  return {
    x: 1000,
    y: 500,
    vx: 0,
    vy: 0,
    clock: 0,
    onGround: true,
    groundY: 500,
    ...overrides,
  };
}

test("simulation clock pause freezes camera state and large jumps snap cleanly", () => {
  const cam = new ActionCamera();
  cam.update(makeTarget({ clock: 0 }), 1280, 720, 1, 5000, 900);
  const first = { x: cam.x, y: cam.y, zoom: cam.zoom };

  // Repeated update at identical clock must change nothing
  cam.update(
    makeTarget({ clock: 0, x: 1080, vx: 300, lookDown: true }),
    1280,
    720,
    1,
    5000,
    900,
  );
  assert.equal(cam.x, first.x);
  assert.equal(cam.y, first.y);
  assert.equal(cam.zoom, first.zoom);

  // Teleport (>550 units) snaps immediately
  cam.update(makeTarget({ clock: 0.05, x: 2500 }), 1280, 720, 1, 5000, 900);
  assert.equal(cam.x, 2500 - 640);
});

test("horizontal look-ahead waits for 70 units of opposite travel before flipping", () => {
  const cam = new ActionCamera();
  cam.update(makeTarget({ clock: 0, x: 1000 }), 1280, 720, 1, 5000, 900);
  for (let i = 1; i <= 30; i++) {
    cam.update(
      makeTarget({ clock: i * 0.05, x: 1000 + i * 10, vx: 200 }),
      1280,
      720,
      1,
      5000,
      900,
    );
  }
  const leadRight = cam.x - (1300 - 640);
  assert.ok(leadRight > 30, `expected positive right lead, got ${leadRight}`);

  // Micro reversal (<70px) should keep looking right
  for (let i = 31; i <= 35; i++) {
    cam.update(
      makeTarget({ clock: i * 0.05, x: 1300 - (i - 30) * 10, vx: -120 }),
      1280,
      720,
      1,
      5000,
      900,
    );
  }
  assert.ok(cam.x - (1250 - 640) > 20);

  // Full reversal (>=70px) flips lead to the left
  for (let i = 36; i <= 75; i++) {
    cam.update(
      makeTarget({ clock: i * 0.05, x: 1250 - (i - 35) * 12, vx: -240 }),
      1280,
      720,
      1,
      5000,
      900,
    );
  }
  const xEnd = 1250 - 40 * 12;
  assert.ok(cam.x - (xEnd - 640) < -20);
});

test("vertical deadzone holds steady on small hops and true falls track downward smoothly", () => {
  const cam = new ActionCamera();
  cam.update(
    makeTarget({ clock: 0, y: 500, groundY: 500 }),
    1280,
    720,
    1,
    5000,
    1600,
  );
  const baseY = cam.y;

  // Small airborne hop within deadzone stays anchored
  for (let i = 1; i <= 10; i++) {
    cam.update(
      makeTarget({
        clock: i * 0.05,
        onGround: false,
        y: 440,
        vy: -120,
      }),
      1280,
      720,
      1,
      5000,
      1600,
    );
  }
  assert.ok(Math.abs(cam.y - baseY) < 1e-6);

  // Fast true fall tracks downward smoothly
  for (let i = 11; i <= 25; i++) {
    cam.update(
      makeTarget({
        clock: i * 0.05,
        onGround: false,
        y: 780 + (i - 10) * 15,
        vy: 680,
      }),
      1280,
      720,
      1,
      5000,
      1600,
    );
  }
  assert.ok(cam.y > baseY + 120);
});

test("arena/encounter zoom, bounds clamping, lookUp/lookDown, and focusOn pull", () => {
  const cam = new ActionCamera();
  cam.update(
    makeTarget({
      clock: 0,
      x: 50,
      arena: { left: 100, right: 1700, floor: 600 },
    }),
    1280,
    720,
    1,
    2000,
    800,
    false,
    0,
  );
  assert.ok(cam.zoom < 1, "expected arena zoom out to fit 1600px arena");
  assert.ok(cam.x >= 0);

  // Reset and verify encounter clamping + minX + floor + 290 clamp
  cam.reset();
  cam.update(
    makeTarget({
      clock: 1,
      x: -200,
      y: 900,
      groundY: 900,
      lookDown: true,
      minY: -120,
    }),
    1280,
    720,
    1,
    1000,
    900,
    true,
    -500,
  );
  assert.ok((cam.x >= -500 && cam.x <= 1000 - 1280) || cam.x === -500);
  assert.ok(cam.y <= 900 + 290 - 720);

  // focusOn gently pulls zoom out & shifts framing when reduced is false
  cam.reset();
  cam.update(makeTarget({ clock: 0, x: 1500 }), 1280, 720, 1, 5000, 1200);
  const restX = cam.x;
  cam.focusOn(1700, 460, 0);
  for (let i = 1; i <= 20; i++) {
    cam.update(
      makeTarget({ clock: i * 0.05, x: 1500 }),
      1280,
      720,
      1,
      5000,
      1200,
    );
  }
  assert.ok(cam.x > restX);
  assert.ok(cam.zoom < 1);
});

test("horizontal smoothing advances consistently across 10Hz and 60Hz updates", () => {
  const runAt = (hz: number) => {
    const cam = new ActionCamera();
    cam.update(
      makeTarget({ clock: 0, x: 1000, vx: 0 }),
      1280,
      720,
      1,
      5000,
      900,
    );
    const total = 1.0;
    const steps = Math.round(total * hz);
    for (let i = 1; i <= steps; i++) {
      const t = i / hz;
      cam.update(
        makeTarget({ clock: t, x: 1000, vx: 200 }),
        1280,
        720,
        1,
        5000,
        900,
      );
    }
    return cam.x - (1000 - 640);
  };
  const lead10 = runAt(10);
  const lead60 = runAt(60);
  assert.ok(
    Math.abs(lead10 - lead60) < 1.5,
    `expected 10Hz (${lead10}) and 60Hz (${lead60}) look-ahead to match`,
  );
});

test("arena and encounter zoom converge to exact target zoom without double damping", () => {
  const width = 1280;
  const height = 720;
  const baseZoom = 1;

  // Arena transition from steady baseZoom = 1 (non-snap)
  const arenaCam = new ActionCamera();
  arenaCam.update(
    makeTarget({ clock: 0, x: 1000 }),
    width,
    height,
    baseZoom,
    5000,
    900,
  );
  const arena = { left: 200, right: 1800, floor: 500 };
  const expectedArenaZoom = Math.min(
    baseZoom,
    width / (arena.right - arena.left + 240),
  );
  for (let i = 1; i <= 120; i++) {
    arenaCam.update(
      makeTarget({ clock: i / 60, x: 1000, arena }),
      width,
      height,
      baseZoom,
      5000,
      900,
    );
  }
  assert.ok(
    Math.abs(arenaCam.zoom - expectedArenaZoom) < 0.001,
    `expected arena zoom ${expectedArenaZoom}, got ${arenaCam.zoom}`,
  );

  // Encounter transition from steady baseZoom = 1 (non-snap)
  const encCam = new ActionCamera();
  encCam.update(
    makeTarget({ clock: 0, x: 1000 }),
    width,
    height,
    baseZoom,
    5000,
    900,
  );
  const encounter = { left: 300, right: 1700, floor: 500 };
  const expectedEncZoom = Math.min(
    baseZoom,
    width / (encounter.right - encounter.left + 160),
  );
  for (let i = 1; i <= 120; i++) {
    encCam.update(
      makeTarget({ clock: i / 60, x: 1000, encounter }),
      width,
      height,
      baseZoom,
      5000,
      900,
    );
  }
  assert.ok(
    Math.abs(encCam.zoom - expectedEncZoom) < 0.001,
    `expected encounter zoom ${expectedEncZoom}, got ${encCam.zoom}`,
  );
});
