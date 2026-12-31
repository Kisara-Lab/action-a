import type { CameraTarget } from "./types.ts";

/** Simulation-clock 2D side-scrolling action camera: pausing (dt = 0) never
 *  advances framing, look-ahead, or focus pulls. Zero external dependencies. */
export class ActionCamera {
  x = 0;
  y = 0;
  zoom = 1;
  private clock = -1;
  private playerX = 0;
  private playerY = 0;
  private anchorY = 0;
  private lead = 0;
  private leadDir = 0;
  private turnOriginX = 0;
  private viewport = "";
  private focus: { x: number; y: number; born: number } | null = null;
  private peek = 0;
  private liftY = 0;
  private minYLimit = -120;

  /** Trigger a smooth 3-second framing pull toward a landmark or event. */
  focusOn(x: number, y: number, clock: number): void {
    this.focus = { x, y, born: clock };
  }

  /** Clear accumulated smoothing state so the next update snaps cleanly. */
  reset(): void {
    this.clock = -1;
    this.anchorY = 0;
    this.focus = null;
    this.lead = 0;
    this.leadDir = 0;
    this.turnOriginX = 0;
    this.peek = 0;
    this.liftY = 0;
    this.minYLimit = -120;
  }

  /** Advance camera framing for the current simulation tick. */
  update(
    target: CameraTarget,
    width: number,
    height: number,
    baseZoom: number,
    worldWidth: number,
    floor: number,
    reduced = false,
    minX = 0,
  ): this {
    const dt = Math.min(0.05, Math.max(0, target.clock - this.clock));
    const viewport = `${width}/${height}/${baseZoom}`;
    const snap =
      this.viewport !== viewport ||
      this.clock < 0 ||
      target.clock < this.clock ||
      Math.hypot(target.x - this.playerX, target.y - this.playerY) > 550;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);

    if (
      this.focus &&
      (target.clock < this.focus.born ||
        Math.abs(target.x - this.focus.x) > 320)
    )
      this.focus = null;
    const age = this.focus ? target.clock - this.focus.born : -1;
    const ceremony =
      !reduced && age >= 0 && age < 3
        ? Math.min(1, age / 0.6) * Math.min(1, (3 - age) / 0.8)
        : 0;
    const targetZoom =
      baseZoom * (reduced ? 1 : ceremony > 0 ? 1 - ceremony * 0.065 : 1);
    this.zoom = snap
      ? targetZoom
      : this.zoom + (targetZoom - this.zoom) * ease(5);

    if (target.arena) {
      const arenaZoom = Math.min(
        baseZoom,
        width / (target.arena.right - target.arena.left + 240),
      );
      this.zoom = snap
        ? arenaZoom
        : this.zoom + (arenaZoom - this.zoom) * ease(5);
    } else if (target.encounter) {
      const encZoom = Math.min(
        baseZoom,
        width / (target.encounter.right - target.encounter.left + 160),
      );
      this.zoom = snap ? encZoom : this.zoom + (encZoom - this.zoom) * ease(5);
    }

    const w = width / this.zoom;
    const h = height / this.zoom;

    if (snap) {
      this.leadDir = 0;
      this.turnOriginX = target.x;
      this.lead = 0;
      this.peek = 0;
      this.anchorY = target.groundY ?? target.y;
    } else if (Math.abs(target.vx) > 30) {
      const moveDir = Math.sign(target.vx);
      if (this.leadDir === 0 || moveDir === this.leadDir) {
        this.leadDir = moveDir;
        this.turnOriginX = target.x;
      } else if (Math.abs(target.x - this.turnOriginX) >= 70) {
        this.leadDir = moveDir;
        this.turnOriginX = target.x;
      }
    }

    const desiredLead = this.leadDir * Math.min(w * 0.085, 85);
    this.lead = snap ? 0 : this.lead + (desiredLead - this.lead) * ease(2.2);
    this.peek = snap
      ? 0
      : this.peek + ((target.lookDown ? 95 : 0) - this.peek) * ease(6);
    const targetLift =
      target.arena || target.encounter ? 0 : (target.lookUp ?? 0);
    const targetMinY =
      target.arena || target.encounter ? -120 : (target.minY ?? -120);
    this.liftY = snap
      ? targetLift
      : this.liftY + (targetLift - this.liftY) * ease(3.2);
    this.minYLimit = snap
      ? targetMinY
      : this.minYLimit + (targetMinY - this.minYLimit) * ease(4.5);

    let tx = target.x - w * 0.5 + this.lead;

    if (target.onGround && !snap) {
      const gY = target.groundY ?? target.y;
      const gScreen = gY - this.y;
      if (
        Math.abs(gY - this.anchorY) > 105 ||
        gScreen < h * 0.34 ||
        gScreen > h * 0.77
      )
        this.anchorY = gY;
    }

    let ty = this.anchorY - h * 0.64;
    if (target.onGround && !target.arena && !target.encounter) ty += this.peek;
    if (!target.arena && !target.encounter) ty -= this.liftY;

    const trueFall =
      !target.onGround &&
      !target.arena &&
      !target.encounter &&
      target.y > this.anchorY + 110 &&
      target.vy > 520;
    if (!target.onGround && !target.arena && !target.encounter) {
      const airUpper = h * 0.22;
      const airLower = h * 0.78;
      if (trueFall) ty = Math.max(ty, target.y - h * 0.48);
      if (target.y - this.y < airUpper) ty = Math.min(ty, target.y - airUpper);
      if (target.y - this.y > airLower) ty = Math.max(ty, target.y - airLower);
    }

    if (this.focus && ceremony > 0) {
      tx += (this.focus.x - w * 0.5 - tx) * ceremony * 0.65;
      ty += (this.focus.y - h * 0.72 - ty) * ceremony;
    }

    if (target.arena) {
      tx = (target.arena.left + target.arena.right) / 2 - w / 2;
      ty = target.arena.floor - h * 0.66;
    } else if (target.encounter) {
      const encMinX = target.encounter.left - 80;
      const encMaxX = target.encounter.right + 80 - w;
      tx =
        encMinX >= encMaxX
          ? (target.encounter.left + target.encounter.right) / 2 - w / 2
          : Math.max(encMinX, Math.min(encMaxX, tx));
      ty = target.encounter.floor - h * 0.65;
    }

    this.x = snap ? tx : this.x + (tx - this.x) * ease(reduced ? 14 : 7);
    if (snap) {
      this.y = ty;
    } else {
      const vRate = reduced ? 14 : trueFall ? 5.5 : 3.2;
      let dy = (ty - this.y) * ease(vRate);
      if (!reduced && dt > 0) {
        const nextY = this.y + dy;
        const emergency =
          target.y - nextY < h * 0.14 || target.y - nextY > h * 0.84;
        if (!emergency) {
          const maxStep = (trueFall ? 760 : 420) * dt;
          dy = Math.max(-maxStep, Math.min(maxStep, dy));
        }
      }
      this.y += dy;
    }

    this.x = Math.max(minX, Math.min(Math.max(minX, worldWidth - w), this.x));
    this.y = Math.max(
      this.minYLimit,
      Math.min(Math.max(this.minYLimit, floor + 290 - h), this.y),
    );
    this.clock = target.clock;
    this.viewport = viewport;
    this.playerX = target.x;
    this.playerY = target.y;
    return this;
  }
}
