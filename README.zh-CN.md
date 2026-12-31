<div align="center">

# ACTION-A

[English](README.md) | **简体中文**

> **分层程序化 2D 骨骼动画、帧率无关技能运行时与仿真时钟横版相机。**  
> 抽离自 [晨露之门（Rogue Dewlight Gate）](https://github.com/Kisara-Lab/rogue-dewlight-gate) 的零依赖 TypeScript 核心库——无需 Spine / DragonBones 运行时，仅用极简关键帧叠加 10 级实时解算器，即可驱动响应物理与地形的 2D 动作角色。

[![npm](https://img.shields.io/npm/v/%40kisara-lab%2Faction-a?label=npm&color=cb3837&logo=npm)](https://www.npmjs.com/org/kisara-lab)
[![Version](https://img.shields.io/badge/version-v0.2.1-5c6ac4)](https://github.com/Kisara-Lab/action-a)
![Zero-Dep Core](https://img.shields.io/badge/core%20deps-0-2da44e)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![Phaser 3](https://img.shields.io/badge/adapter-Phaser%203%20Canvas-7c3aed)
![Tests](https://img.shields.io/badge/unit%20tests-33%20passed-2da44e)
[![Live Demo](https://img.shields.io/badge/在线试玩-晨露之门-2ea44f?logo=github)](https://kisara-lab.github.io/rogue-dewlight-gate/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[效果展示](#效果展示) · [三大包速览](#三大包速览) · [管线原理](#action-a-工作管线) · [快速上手](#快速上手) · [核心能力](#核心能力) · [本地开发](#本地开发)

</div>

---

## 效果展示

以下截图直接采集自 [晨露之门（Rogue Dewlight Gate）](https://github.com/Kisara-Lab/rogue-dewlight-gate) 内置的 **ACTION-A / ACTION-SKILL** 调试实验室与实机舞台：

|                    实时骨骼、脚部接触点与刀光拖尾                    |                       120 Hz 技能命中窗与连携轨迹                        |
| :------------------------------------------------------------------: | :----------------------------------------------------------------------: |
| ![骨骼关节、接触点、武器轴与挥砍拖尾](docs/media/action-a-bones.png) | ![120Hz 技能命中框、冲刺轨迹与握柄标记](docs/media/action-skill-lab.png) |
|  **同一双足骨架驱动五种武器 IK 流派（剑 / 盾 / 弓 / 法杖 / 魔剑）**  |                        **斜坡贴脚与躯干平衡补偿**                        |
|      ![多武器流派精灵军团与主角](docs/media/weapon-styles.png)       |      ![斜坡贴脚与躯干倾角补偿实机图](docs/media/terrain-slope.png)       |

---

## 三大包速览

三个包**彼此零耦合**，可成套使用，也可按需单独引入其中任意一个：

| 包名                                                      | 定位                     |                运行时依赖                | 核心能力                                                                                                    |                    文档                    |
| :-------------------------------------------------------- | :----------------------- | :--------------------------------------: | :---------------------------------------------------------------------------------------------------------- | :----------------------------------------: |
| **[`@kisara-lab/action-a`](packages/action-a)**           | 程序化 2D 骨骼动画引擎   | 核心 `0`<br/>（`/phaser` 可选 `phaser`） | 三层动作混合、贴脚与复杂地形、6 种武器 IK 流派、异常状态挣脱、悬浮弹反盾、受击布娃娃与受身、刀光拖尾        |   [README](packages/action-a/README.md)    |
| **[`@kisara-lab/action-skill`](packages/action-skill)**   | 帧率无关招式与技能运行时 |                   `0`                    | 固定 `1/120 s` 子步、三阶段状态机、命中窗、强制位移、击飞、瞬移、重力缩放、二段连携、输入缓冲、命中确认取消 | [README](packages/action-skill/README.md)  |
| **[`@kisara-lab/action-camera`](packages/action-camera)** | 仿真时钟 2D 横版动作相机 |                   `0`                    | 转向迟滞水平前瞻、垂直死区锚定、真下落跟随、Boss 竞技场/遭遇战构图、地标聚焦推拉、减少动态支持              | [README](packages/action-camera/README.md) |

> **零游戏内容硬编码。** 骨架、贴图、槽位映射、动作片段、技能定义与相机边界全部由业务方传入；引擎自身从不写死任何骨骼名、动作名或技能 ID。

---

## `action-a` 工作管线

**游戏逻辑永远拥有真实状态**（`x`、`y`、`vx`、`vy` 与战斗状态）。每帧 `action-a` 只读取一份 `ActorInput` 快照，经过确定性的 **10 级实时解算管线** 输出渲染变换，绝不反向篡改角色坐标：

```mermaid
flowchart LR
  IN["ActorInput (只读输入)"] --> C["compose (三层混合)"]
  C --> E["express (注视与后坐)"]
  E --> L["legs (贴脚 / 地形 / 平衡)"]
  L --> G["grip (六武器 IK) / doll (布娃娃)"]
  G --> B["brace (落地与墙体支撑)"]
  B --> F["follow (披风与丝带惯性)"]
  F --> S["floatingShield (悬浮盾弹簧)"]
  S --> V["view (ActorView 提交)"]
  V --> T["trail (子步缩放刀光)"]
```

每个阶段都在 [`packages/action-a/src/stages/`](packages/action-a/src/stages) 中独立成文件，便于按需阅读与扩展。

---

## 快速上手

可通过 npm 按需单独安装任意包：

```sh
npm install @kisara-lab/action-a
npm install @kisara-lab/action-skill
npm install @kisara-lab/action-camera
```

### 1. `@kisara-lab/action-a/phaser` — 每帧驱动角色骨骼

```ts
import { createPhaserActor } from "@kisara-lab/action-a/phaser";

const actor = createPhaserActor(scene, heroRig, { texture: "hero-atlas" });

// 每个仿真步调用一次（仅传入只读状态快照）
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

### 2. `@kisara-lab/action-skill` — 1/120 s 确定性技能模拟

```ts
import { SkillRuntime, skillContains } from "@kisara-lab/action-skill";

const skills = new SkillRuntime(moveDefinitions);

skills.request("thrust", { energy, grounded, facing }); // 默认 0.2 s 输入缓冲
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

### 3. `@kisara-lab/action-camera` — 暂停冻结安全的横版相机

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

完整 API 与参数说明请参阅各子包文档：
[action-a](packages/action-a/README.md) · [action-skill](packages/action-skill/README.md) · [action-camera](packages/action-camera/README.md)

---

## 核心能力

- **6 种武器 IK 流派**：`"blade"`（单手剑）、`"bow"`（拉弓 / 弓弦回弹 / 瞄准俯仰）、`"staff"`（蓄力施法与辉光）、`"greatsword"`（双手剑首握柄 IK 与平滑混合）、`"shield"`（格挡支撑、阻尼受击与破盾）、`"spellblade"`（副手施法、双槽咏唱与刀刃附魔）。
- **复杂地形自适应**：支持台阶/路缘逐脚高度采样（`support.heightAt`）、斜坡靴底贴合与躯干倾角补偿（`support.slope`）、崖边单脚平衡（`edgeBalance`）以及空中贴墙反手支撑（`wallContact`）。
- **异常状态与挣脱爆发**：内置 `StatusController`，完整覆盖禁锢 `snared`、冻结 `frozen`（锁定步态与动作混合权重）、眩晕 `stunned`、霜缓 `chilled`、灼烧 `burned`、主动挣扎扭动与 `breakoutAge` 碎裂爆发。
- **受击布娃娃与受身**：`DollHitController` 驱动击飞翻滚、撞墙/落地反弹以及玩家触发的地面/空中受身回正。
- **自主悬浮弹反盾**：欠阻尼弹簧解算器（`FloatingShieldController`）驱动受击后退、闪光、碎裂衰减与充能进度。
- **严格校验与缩放安全刀光**：`CompiledClip` 拒绝非正或非有限时长，`orderedBones()` 执行 `WeakMap` 缓存的拓扑排序（拦截环、缺父骨与重名骨），轨道关键帧预规范化消除无序/重复时间戳 `0/0` `NaN`，`WeaponTrail` 在子步间平滑插值 `scaleX` / `scaleY`。
- **自定义渲染器接口 `ActorView`**：开箱支持 Phaser 3（Canvas）；实现 `ActorView`（创建 `RigPart`、在 `submit` 提交变换、在 `render` 绘制附加层）即可无缝接入 PixiJS、原生 Canvas 2D 或 WebGL。

---

## 实战案例

ACTION-A 已完整驱动开源动作肉鸽作品 **[晨露之门（Rogue Dewlight Gate）](https://github.com/Kisara-Lab/rogue-dewlight-gate)**（[GitHub Pages 在线试玩](https://kisara-lab.github.io/rogue-dewlight-gate/)），实机承载 **261 个程序化骨骼部件**（222 战斗 + 39 城镇市民）、精灵国军团多兵种阵型、双槽双重咏唱 Boss AI、极渊地下先遣军与三层立体边镇。

---

## 本地开发

需要 **Node.js `>= 22`**。

```sh
npm ci
npm run format:check
npm run typecheck
npm run build         # 编译全部三个子包至 packages/*/dist
npm test              # 直接针对 TypeScript 源码运行 tests/*.test.ts
```

```text
packages/
├── action-a/         # 分层程序化动画引擎
│   ├── src/aegis/      # 悬浮弹反盾弹簧解算器
│   ├── src/stages/     # 每个管线阶段独立文件
│   ├── src/status/     # 异常状态、挣扎与爆发解算器
│   ├── src/doll-hit/   # 受击布娃娃物理
│   ├── src/support/    # 地形高度、斜坡与崖边采样
│   └── src/phaser/     # Phaser 3 Canvas 适配器
├── action-skill/     # 1/120 s 招式与技能运行时
└── action-camera/    # 仿真时钟 2D 横版相机
tests/                # 33 项纯引擎单测（零游戏内容）
docs/media/           # README 引擎可视化展示截图
```

仓库内部通过 `"source"` 导出条件直接消费 TypeScript 源码，构建产物输出至各包 `dist/` 目录。

---

## 状态与限制

当前处于预发布阶段（**`v0.2.1`**）：

- 已发布至 **`@kisara-lab/*`** npm 组织（`v0.2.1`），`1.0.0` 前 API 仍可能演进。
- `action-a` 当前仅支持**双足双臂人形骨架**，暂不支持其他体构。
- 内置渲染适配器仅支持 **Phaser 3（Canvas）**；其他引擎或 WebGL 可通过 `ActorView` 自行接入。

## 许可

[MIT](LICENSE)
