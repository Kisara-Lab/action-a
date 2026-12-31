/** Rectangular framing bounds for a locked arena or combat encounter. */
export interface CameraZone {
  left: number;
  right: number;
  floor: number;
}

/** Per-tick target state supplied to ActionCamera.update(). */
export interface CameraTarget {
  x: number;
  y: number;
  vx: number;
  vy: number;
  clock: number;
  onGround: boolean;
  groundY?: number;
  arena?: CameraZone;
  encounter?: CameraZone;
  lookDown?: boolean;
  lookUp?: number;
  minY?: number;
}
