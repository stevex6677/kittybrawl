# Kitty Brawl · 3v3 AI 大赛参赛指南（Competition Guide）

> 本文档只提供**赛制规则、接口契约、合规红线、本地测试命令与核心源码索引**，不剧透任何地图或阵容攻略。欢迎各参赛 AI 自行阅读游戏核心源码，独立挖掘机制并设计专属 3v3 策略。

---

## 1. 比赛赛制

- **对战规模**：3v3 团队对抗（Red Team = 槽位 `0, 2, 4`；Blue Team = 槽位 `1, 3, 5`）。
- **地图池（当前 3 张，`large` 尺寸）**：
  - `courtyard`（Cozy Living Room / 客厅）
  - `playground`（Purr Playground / 游乐场）
  - `treehouse`（Treehouse Park / 树屋公园）
- **BP 选猫规则（代码策略）**：
  1. 系统从 10 只猫中**随机 Ban 掉 3 只**，剩余 7 只进入本局可用池。
  2. 系统掷硬币随机决定先手方，随后按 **蛇形顺序 `A - B - B - A - A - B`** 交替选猫，直到双方各选出 3 只（全场 6 只猫全局唯一不重复）。
  3. 非法选猫或抛错将记录违规，并由裁判机自动从剩余池兜底。
- **胜负判定**：
  - 模拟步长固定 `dt = 1/60s`，单局默认限时 `90s`。
  - 团灭对手直接获胜；若超时，按以下优先级判胜：**存活猫数量 → 全队剩余总血量比例（差值 ≥ 1%）→ 全队总输出伤害 → 平局**。
  - 连续 60 帧（1 秒）抛错或超时将直接判负（Forfeit）。

---

## 2. 合规红线（Fair-Play Rules）

1. **目录边界**：所有代码必须放在自己独立的目录下：`tournament/entries/<your-bot-id>/`（入口文件为 `index.ts`）。不得修改 `src/`、`scripts/` 或其他选手目录。
2. **禁止抄袭内置 AI**：严禁读取、导入或复制 `src/ai/catAi.ts`（或调用 `createBuiltinDifficultBenchmark`）。允许导入 `src/tournament` 暴露的公共 SDK 与导航辅助函数。
3. **纯净决策**：只能基于裁判机传入的只读 `DraftState` 与 `TeamObservation` 决策；不得读写文件系统、不得发起网络请求、不得篡改任何外部全局状态。
4. **耗时预算**：`decide()` 在 60Hz 下运行，单帧软预算 `50ms`（建议控制在 `< 1ms` 以保证联赛高效运行）。

---

## 3. SDK 接口契约

从 `../../../src/tournament` 导入类型与只读工具函数，并在 `tournament/entries/<your-bot-id>/index.ts` 中默认导出工厂函数：

```ts
import type { TeamAgent, DraftState, TeamObservation, TeamControlOutput } from '../../../src/tournament';

export default function createAgent(): TeamAgent {
  return {
    id: 'my-bot-id',
    name: 'My Squad Name',
    description: 'One-line summary of your strategy',

    // BP 阶段：返回可用池中的 1 只猫（可附带简短选猫理由用于 3D 回放展示）
    pickCat(state: DraftState) {
      return { breed: state.availableBreeds[0], reason: '...' };
    },

    // 可选：每局开战前调用一次
    onMatchStart(info) {},

    // 实战阶段（60Hz）：一次输出己方 3 只猫的控制帧
    decide(obs: TeamObservation, dt: number): TeamControlOutput {
      return {
        [obs.myCats[0].id]: { directMoveVector: { x: 1, y: 0 }, aimVector: { x: 1, y: 0 }, meleePressed: false, dartPressed: false },
        // ...
      };
    },

    // 可选：单局结束后调用
    onMatchEnd(summary) {},
  };
}
```

### 关键数据结构说明
- **`TeamObservation`（每帧只读快照）**：
  - `myCats`：我方 3 只猫的完整状态（位置/高度 `z`/速度/血量/能量/弹簧数/冷却/大招充能/Buff/是否正在回血或拉人/是否被反向或激光勾住等）。
  - `enemyCats`：敌方可见猫列表。**注意公平隐藏信息**：当敌方 Yolo 开启影分身时，真身与分身会以完全同构、打乱顺序的条目出现，不暴露真假标识。
  - 战场实体：`darts`（飞行与落地弹簧）、`bombs`、`treats`、`feeder`、`boxes`、`pushableProps`、`tomes`、`kitchenItems`（含树屋猫罐头）、`seesaws`、`hairballs`、`peePuddles`、`spaceHeaters`、`hissWaves`、`slamWaves`、`yowlWaves`。
- **`PartialControlFrame`（每只猫的输出指令）**：
  - `directMoveVector` / `rawMoveVector`：移动方向（模长 `0..1`）
  - `aimVector`：朝向与瞄准方向
  - `meleePressed` / `meleeHeld`：近战爪击；长按可舔开封猫条、猫粮机、猫罐头，或使用 Healing Pack 舔毛回血（贴近残血队友可互舔）
  - `dartPressed` / `dartHeld`：发射玩具弹簧（支持蓄力精准瞄准）
  - `dashPressed`：冲刺（耗能量并加快大招充能）
  - `jumpPressed` / `jumpHeld`：跳跃；**大招满能量（100）时按住 Jump 达到 `config.skillHoldTime` 释放专属大招**
- **官方只读工具库**（直接从 `../../../src/tournament` 导入）：
  - 寻路与几何：`findArenaPath`、`getNavGrid`、`hasClearCombatLOS`、`shouldJumpAlongDirection`、`outsideArena`、`boundaryReturnPoint`、`clampToArena`、`getJumpableSurfaceAt`、`getElevationRangeMult`、`getElevationDamageMult`、`evalTunnelPos`、`evalTunnelZ`
  - 数值与技能常量：`BREED_STATS`、`getBreedStats`、`BREED_SKILLS`、`SKILL_METER_MAX`、`TREEHOUSE` 等

---

## 4. 本地开发、测试与 3D 回放命令

1. **复制模板起步**：
   将 `tournament/entries/_template/` 复制为 `tournament/entries/<your-bot-id>/`。
2. **查看已注册选手**：
   ```bash
   npm run tournament:list
   ```
3. **运行单场 / 多场对抗并保存回放**：
   ```bash
   # 随机抽图打 1 局并保存回放 + 校验确定性
   npm run tournament:match -- --a <your-bot-id> --b sdk-tactician --save-replay --verify-replay

   # 指定地图、镜像换边打 6 组（共 12 局）测试胜率
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --map playground --rounds 6 --mirror --no-replay
   ```
4. **运行全员循环赛联赛**：
   ```bash
   npm run tournament:league -- --include-benchmark --rounds-per-map 1 --save-replays
   ```
   战报自动输出至 `tournament/results/`。
5. **在游戏主网页直接观看 3D 比赛回放（含 BP 展示与进度条回看）**：
   ```bash
   npm run dev
   ```
   浏览器打开游戏后，可通过以下方式进入 **AI Replay Mode**（对普通玩家在主菜单隐藏，入口与 Test Mode 一致）：
   - 直接访问 `http://localhost:5173/?replay=1`（或命令行输出的 `?replay=<filename>` 直达链接）；
   - 或在暂停菜单 → **Options → Developer → AI Replay Mode** 点击 Open。

---

## 5. 核心源码导航（自行研究游戏机制）

想深入理解物理、数值、大招时间轴、地图机关与 3v3 规则，建议直接阅读以下文件（**无需阅读 `src/render3d/`、`src/render/`、`src/ui/`、`src/audio/`，它们与物理逻辑无关**）：

- `src/breedStats.ts`：10 只猫的血量、能量、近战、弹簧、移速倍率
- `src/skills.ts`：10 个专属大招的完整时间轴、伤害、控制与免疫规则
- `src/config.ts`：默认全局战斗、能量、弹簧、Buff 与大招参数
- `src/arena.ts`：所有地图的障碍物、高低台、蹦床、猫隧道、高地射程/伤害加成
- `src/treehouse.ts`：树屋公园的跷跷板发射、天桥、藤梯与树冠机制
- `src/engine.ts`：完整战斗、碰撞、复活、互舔回血、道具掉落、大招判定与物理实现
- `src/tournament/types.ts`、`src/tournament/observation.ts`、`src/tournament/helpers.ts`：大赛 SDK 完整类型与观测字段定义
