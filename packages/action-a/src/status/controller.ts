import { clamp } from "../core.ts";

export type StatusKind = "snared" | "frozen" | "stunned" | "chilled" | "burned";

export interface StatusInput {
  kind: StatusKind;
  intensity?: number;
  remaining?: number;
  /** 0..1 active struggle impulse when pressing movement/breakout input. */
  struggle?: number;
  /** Elapsed seconds since status broke free (0..0.35 triggers outward breakout shatter). */
  breakoutAge?: number;
}

export interface StatusOutput {
  kind: StatusKind | null;
  freezePose: boolean;
  timeScale: number;
  shiverX: number;
  strugglePull: number;
  torsoCrouch: number;
  headDroop: number;
  dizzyPhase: number;
  breakoutBurst: number;
}

/** Procedural status-ailment, struggle, and breakout posture solver. */
export class StatusController {
  readonly output: StatusOutput = {
    kind: null,
    freezePose: false,
    timeScale: 1,
    shiverX: 0,
    strugglePull: 0,
    torsoCrouch: 0,
    headDroop: 0,
    dizzyPhase: 0,
    breakoutBurst: 0,
  };

  reset() {
    this.output.kind = null;
    this.output.freezePose = false;
    this.output.timeScale = 1;
    this.output.shiverX = 0;
    this.output.strugglePull = 0;
    this.output.torsoCrouch = 0;
    this.output.headDroop = 0;
    this.output.dizzyPhase = 0;
    this.output.breakoutBurst = 0;
  }

  update(
    status: StatusInput | undefined,
    clock: number,
    reduced = false,
  ): StatusOutput {
    const out = this.output;
    const bAge = status?.breakoutAge;
    const breakoutBurst =
      bAge !== undefined && bAge >= 0 && bAge < 0.35
        ? Math.sin(clamp(bAge / 0.35, 0, 1) * Math.PI)
        : 0;
    if (!status) {
      this.reset();
      out.breakoutBurst = breakoutBurst;
      return out;
    }
    const intensity = clamp(status.intensity ?? 1, 0, 1.5);
    const struggle = clamp(status.struggle ?? 0, 0, 1);
    const waveFast = reduced ? 0 : Math.sin(clock * 46);
    const struggleWave = reduced ? 0.5 : Math.sin(clock * 28);

    out.kind = status.kind;
    out.freezePose = status.kind === "frozen";
    out.timeScale =
      status.kind === "frozen" ? 0 : status.kind === "chilled" ? 0.68 : 1;
    out.shiverX =
      status.kind === "chilled"
        ? waveFast * 0.9 * intensity
        : status.kind === "frozen" && struggle > 0.04
          ? waveFast * 1.45 * struggle
          : status.kind === "burned"
            ? waveFast * 0.7 * intensity
            : 0;
    out.strugglePull =
      struggle > 0.04 && (status.kind === "snared" || status.kind === "frozen")
        ? struggleWave * struggle * (status.kind === "frozen" ? 0.25 : 1)
        : 0;
    out.torsoCrouch =
      status.kind === "snared"
        ? 3.2 * intensity
        : status.kind === "stunned"
          ? 2.0 * intensity
          : 0;
    out.headDroop = status.kind === "stunned" ? 0.24 * intensity : 0;
    out.dizzyPhase =
      status.kind === "stunned" && !reduced
        ? Math.sin(clock * 4.5) * 0.14 * intensity
        : 0;
    out.breakoutBurst = breakoutBurst;
    return out;
  }
}
