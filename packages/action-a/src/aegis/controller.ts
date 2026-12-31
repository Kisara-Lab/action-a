import { clamp } from "../core.ts";
import type { ActorInput } from "../stages/state.ts";

/** Game-supplied state for an autonomous floating parry/aegis shield around an actor. */
export interface FloatingShieldInput {
  /** Whether the aegis shield is currently online (capable of deflecting attacks). */
  active: boolean;
  /** Remaining durability charges against skills/heavy blows (e.g. 0..2). */
  charges: number;
  /** Maximum skill/heavy charges before shattering (e.g. 2). */
  maxCharges: number;
  /** Normalized 0..1 recharge progress while recovering after shatter. */
  rechargeProgress?: number;
  /** Timestamp (actor clock) of the most recent parry/deflect block. */
  deflectAt?: number;
  /** World X direction from actor center toward incoming attacker (-1 left, +1 right). */
  deflectSide?: -1 | 1;
  /** Timestamp (actor clock) when the shield shattered after exhausting charges. */
  shatterAt?: number;
  /** Primary arcane shield color (0xRRGGBB). */
  color?: number;
  /** Cracked / low-charge warning tint (0xRRGGBB). */
  crackColor?: number;
}

/** Solved frame-by-frame floating shield transform, spring recoil, flash & shatter output. */
export interface FloatingShieldOutput {
  visible: boolean;
  appear: number;
  recoil: number;
  flash: number;
  shatter: number;
  localX: number;
  localY: number;
  tilt: number;
  charges: number;
  maxCharges: number;
  recharge: number;
}

/** Pure underdamped spring solver for an autonomous floating parry shield. Zero Phaser dependencies. */
export class FloatingShieldController {
  readonly output: FloatingShieldOutput = {
    visible: false,
    appear: 0,
    recoil: 0,
    flash: 0,
    shatter: 0,
    localX: 28,
    localY: -36,
    tilt: 0,
    charges: 0,
    maxCharges: 0,
    recharge: 0,
  };
  private lastDeflectAt = -999;
  private recoil = 0;
  private recoilVel = 0;
  private side = 1;

  reset() {
    this.lastDeflectAt = -999;
    this.recoil = 0;
    this.recoilVel = 0;
    this.side = 1;
    this.output.visible = false;
    this.output.appear = 0;
    this.output.recoil = 0;
    this.output.flash = 0;
    this.output.shatter = 0;
    this.output.localX = 28;
    this.output.localY = -36;
    this.output.tilt = 0;
    this.output.charges = 0;
    this.output.maxCharges = 0;
    this.output.recharge = 0;
  }

  update(input: ActorInput, dt: number): FloatingShieldOutput {
    const fs = input.floatingShield;
    if (!fs) {
      this.reset();
      return this.output;
    }

    if (fs.deflectAt !== undefined && fs.deflectAt !== this.lastDeflectAt) {
      this.lastDeflectAt = fs.deflectAt;
      this.recoil = Math.max(this.recoil, 1);
      this.recoilVel = Math.max(this.recoilVel, 9);
      this.side = fs.deflectSide ?? input.facing;
    } else if (fs.deflectSide !== undefined && fs.deflectAt !== undefined) {
      this.side = fs.deflectSide;
    }

    const step = clamp(dt, 0, 0.05);
    if (step > 0) {
      const accel = -180 * this.recoil - 16 * this.recoilVel;
      this.recoilVel += accel * step;
      this.recoil = clamp(this.recoil + this.recoilVel * step, 0, 1.4);
    }

    const deflectAge =
      fs.deflectAt !== undefined ? input.clock - fs.deflectAt : Infinity;
    const appear =
      deflectAge >= 0 && deflectAge < 0.63
        ? deflectAge <= 0.38
          ? 1
          : clamp(1 - (deflectAge - 0.38) / 0.25, 0, 1)
        : 0;
    const flash =
      deflectAge >= 0 && deflectAge < 0.24
        ? clamp(1 - deflectAge / 0.24, 0, 1)
        : 0;

    const shatterAge =
      fs.shatterAt !== undefined ? input.clock - fs.shatterAt : Infinity;
    const shatter =
      shatterAge >= 0 && shatterAge < 0.45
        ? clamp(1 - shatterAge / 0.45, 0, 1)
        : 0;

    const localSide = this.side * (input.facing || 1) >= 0 ? 1 : -1;
    this.output.visible =
      fs.active ||
      appear > 0.02 ||
      shatter > 0.02 ||
      (fs.rechargeProgress ?? 0) > 0;
    this.output.appear = appear;
    this.output.recoil = this.recoil;
    this.output.flash = flash;
    this.output.shatter = shatter;
    this.output.localX = localSide * (28 - this.recoil * 8);
    this.output.localY = -36;
    this.output.tilt = -localSide * this.recoil * 0.26;
    this.output.charges = fs.charges;
    this.output.maxCharges = fs.maxCharges;
    this.output.recharge = clamp(fs.rechargeProgress ?? 0, 0, 1);
    return this.output;
  }
}
