import type { MovePose, RigDefinition } from "../definition.ts";
import type { RigPart } from "../part.ts";
import {
  FloatingShieldController,
  type FloatingShieldInput,
  type FloatingShieldOutput,
} from "../aegis/controller.ts";
import { ContactController } from "../contact/controller.ts";
import {
  AnimationLayer,
  type WorldPose,
  type WorldTransform,
} from "../core.ts";
import type { DollHitState } from "../doll-hit/state.ts";
import type { IntentTarget } from "../intent/controller.ts";
import { RecoveryController } from "../recovery/controller.ts";
import {
  StatusController,
  type StatusInput,
  type StatusKind,
} from "../status/controller.ts";

import {
  SupportController,
  type SupportInput,
  type SupportSurface,
} from "../support/controller.ts";

export type {
  FloatingShieldInput,
  FloatingShieldOutput,
  StatusInput,
  StatusKind,
};
export { FloatingShieldController };

/** Off-hand casting IK choreography for dual-action spellblade/hybrid casters. */
export interface OffhandCastInput {
  /** Off-hand casting mode: traces blade sigils, projects forward, or weaves behind. */
  mode: "blade-trace" | "cast-aim" | "dual-weave";
  /** Blend weight 0..1 toward the off-hand IK target. */
  weight: number;
  /** Progress 0..1 along blade-trace/weave oscillation (or aim elevation blend). */
  progress?: number;
  /** Optional aim target in actor-local space (+X forward). */
  target?: Point;
}

/** Dual-channel spellblade ritual & release VFX telemetry. */
export interface DualCastInput {
  /** Primary & secondary spell/enchantment ring colors (0xRRGGBB). */
  colors: [number, number];
  /** Charge intensity 0..1 while channeling. */
  charge: number;
  /** Age in seconds since cast release burst (triggers outward burst VFX). */
  releaseAge?: number;
  /** True right after a chant is interrupted (emits scatter shards). */
  interrupted?: boolean;
  /** Ritual geometry variant: enchant circles sword, dual-spell floats twin planes, hybrid splits blade + hand. */
  variant?: "enchant" | "hybrid" | "spell";
}

/** Everything the game tells an actor each frame. Gameplay state is read-only here. */
export interface ActorInput {
  /** The gameplay move being performed, if any. */
  skillPose?: MovePose;
  intentTarget?: IntentTarget;
  lockedDirection?: number;
  doll?: Readonly<DollHitState>;
  dollFloor?: number;

  hitDirection?: number;
  x: number;
  y: number;
  clock: number;
  instance?: string | number;
  support?: SupportSurface;
  landingSpeed?: number;
  facing: number;
  action: string;
  age: number;
  vx: number;
  vy?: number;
  grounded: boolean;
  reduced?: boolean;
  visible?: boolean;
  /** Whole-body opacity, multiplied into the pose. */
  alpha?: number;
  /** Intentional blink/teleport displacement (>180px) that skips full reset. */
  teleport?: boolean;
  /** Brief white impact flash intensity, 0..1. */
  hitFlash?: number;
  /** Optional 0xRRGGBB silhouette wash for archetype/boss differentiation. */
  tint?: number;
  /** Per-actor scale multipliers (defaults to 1). */
  scaleX?: number;
  scaleY?: number;
  /** Dynamic WeaponTrail ribbon fill and tip-edge colors. */
  trailColor?: number;
  trailEdgeColor?: number;
  /** Weapon aura glow intensity, 0..1 (e.g. Riposte-ready / streak). */
  weaponGlow?: number;
  /** Force afterimage emission even when the action lacks traits.echo. */
  echo?: boolean;
  /** Afterimage tint override (defaults to 0xb9e5d4). */
  echoColor?: number;
  /** Aiming elevation pitch in radians (0 = horizontal forward, negative = up, positive = down). */
  aimPitch?: number;
  /** Live bowstring draw tension 0..1 when rig.weaponStyle === "bow". */
  bowDraw?: number;
  /** Post-release bowstring twang vibration 0..1 when rig.weaponStyle === "bow". */
  bowTwang?: number;
  /** Arcane channeling charge 0..1 when rig.weaponStyle === "staff". */
  castCharge?: number;
  /** Optional 0xRRGGBB tint for mage staff sigil & mana motes. */
  castColor?: number;
  /** Override 0..1 weight for two-handed back-hand pommel IK (greatsword). */
  twoHandBlend?: number;
  /** Heavy shield active guard brace weight 0..1. */
  guardBrace?: number;
  /** Impulse 0..1 delivered onto heavy shield guard spring on block impact. */
  guardImpact?: number;
  /** True while heavy shield guard is shattered / broken. */
  guardBroken?: boolean;
  /** Wall contact for vertical wall-slide bracing & leg contact. */
  wallContact?: { side: -1 | 1; x: number; slideSpeed?: number };
  /** Crowd-control, ailment, struggle pulse & breakout shatter state. */
  status?: StatusInput;
  /** Off-hand casting IK instruction (used when rig.weaponStyle === "spellblade" or armed casters). */
  offhandCast?: OffhandCastInput;
  /** Dual-slot bone-anchored sigil & release burst VFX state. */
  dualCast?: DualCastInput;
  /** Up to 2 enchanted elemental energy strands swirling along the weapon blade (0xRRGGBB). */
  bladeEnchants?: [number?, number?];
  /** Autonomous floating arcane parry shield. */
  floatingShield?: FloatingShieldInput;
}
export interface Point {
  x: number;
  y: number;
}
export interface Mote {
  x: number;
  y: number;
  time: number;
  kind: string;
}

/** The state every pipeline stage shares: the rig, its solved pose in
 *  actor-local space (facing +X), and the frame-to-frame bookkeeping. */
export class ActorState {
  readonly layers: {
    locomotion: AnimationLayer;
    combat: AnimationLayer;
    reaction: AnimationLayer;
  };
  /** Bones that lean with the chest: the torso and all of its descendants. */
  readonly chestBones: string[];
  readonly chestWorld: (WorldTransform | undefined)[] = [];
  readonly supportInputScratch: SupportInput = {
    x: 0,
    y: 0,
    clock: 0,
    vx: 0,
    facing: 1,
    grounded: true,
    action: "idle",
    enabled: true,
    gait: 0,
    turnAt: -999,
    root: { x: 0, y: 0, rotation: 0 },
    feet: [],
    combatWeight: 0,
    combatAge: 0,
  };
  readonly prevSupportInputScratch: SupportInput = {
    x: 0,
    y: 0,
    clock: 0,
    vx: 0,
    facing: 1,
    grounded: true,
    action: "idle",
    enabled: true,
    gait: 0,
    turnAt: -999,
    root: { x: 0, y: 0, rotation: 0 },
    feet: [],
    combatWeight: 0,
    combatAge: 0,
  };
  /** Sprites in draw order; created once by the view, written by the solvers. */
  readonly parts = new Map<string, RigPart>();
  readonly contact = new ContactController();
  readonly support = new SupportController();
  readonly recovery = new RecoveryController();
  readonly status = new StatusController();
  readonly floatingShield = new FloatingShieldController();
  readonly contacts = this.support.contacts;
  readonly hand: Point = { x: 0, y: 0 };
  readonly pelvisOffset: Point = { x: 0, y: 0 };
  world: WorldPose = {};
  feet: Point[] = [];
  knees: Point[] = [];
  hips: Point[] = [];
  motes: Mote[] = [];
  last: ActorInput | null = null;
  gait = 0;
  airWeight = 0;
  armError = 0;
  turnAt = -999;
  startAt = -999;
  landAt = -999;
  landImpact = 0;
  lastCombat: string | undefined;
  combatInstance: string | number | undefined;
  lastReaction = "";
  supportEnabled = true;
  followEnabled = true;
  contactEnabled = true;
  recoveryEnabled = true;
  surfaceSlope = 0;
  edgeBalance = { active: false, side: 1 as -1 | 1, ratio: 0 };
  guardRecoil = 0;
  guardRecoilVel = 0;
  frozenAge: number | undefined = undefined;
  frozenClock: number | undefined = undefined;
  readonly rig: RigDefinition;
  constructor(rig: RigDefinition) {
    this.rig = rig;
    const childrenByParent = new Map<string, string[]>();
    for (const bone of rig.bones) {
      if (!bone.parent) continue;
      let list = childrenByParent.get(bone.parent);
      if (!list) {
        list = [];
        childrenByParent.set(bone.parent, list);
      }
      list.push(bone.name);
    }
    this.chestBones = [rig.slots.chest];
    const visited = new Set<string>(this.chestBones);
    for (let i = 0; i < this.chestBones.length; i++) {
      const children = childrenByParent.get(this.chestBones[i]);
      if (!children) continue;
      for (const child of children) {
        if (!visited.has(child)) {
          visited.add(child);
          this.chestBones.push(child);
        }
      }
    }
    this.layers = {
      locomotion: new AnimationLayer("locomotion", rig.bones),
      combat: new AnimationLayer("combat", rig.bones),
      reaction: new AnimationLayer("reaction", rig.bones),
    };
  }
  fillChestWorld(): readonly (WorldTransform | undefined)[] {
    const n = this.chestBones.length;
    this.chestWorld.length = n;
    for (let i = 0; i < n; i++)
      this.chestWorld[i] = this.world[this.chestBones[i]];
    return this.chestWorld;
  }
  /** Actor-local point to scene coordinates, using the last drawn frame. */
  toWorld(p: Point): Point {
    const a = this.last!;
    return {
      x: a.x + p.x * a.facing * (a.scaleX ?? 1),
      y: a.y + p.y * (a.scaleY ?? 1),
    };
  }
  reset() {
    this.contact.reset();
    this.support.reset();
    this.recovery.reset();
    this.status.reset();
    this.floatingShield.reset();
    Object.values(this.layers).forEach((layer) => layer.reset());
    this.hand.x = this.hand.y = 0;
    this.pelvisOffset.x = this.pelvisOffset.y = 0;
    this.world = {};
    this.chestWorld.length = 0;
    this.feet.length = 0;
    this.knees.length = 0;
    this.hips.length = 0;
    this.motes.length = 0;
    this.last = null;
    this.gait = this.airWeight = this.armError = 0;
    this.turnAt = this.startAt = this.landAt = -999;
    this.landImpact = 0;
    this.lastCombat = undefined;
    this.combatInstance = undefined;
    this.surfaceSlope = 0;
    this.edgeBalance.active = false;
    this.edgeBalance.side = 1;
    this.edgeBalance.ratio = 0;
    this.guardRecoil = 0;
    this.guardRecoilVel = 0;
    this.frozenAge = undefined;
    this.frozenClock = undefined;
  }
}
