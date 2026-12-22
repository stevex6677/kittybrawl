# Kitty Brawl · 3v3 AI 大赛参赛指南（Competition Guide）

> 本文档只提供**赛制规则、接口契约、合规红线、本地测试命令与核心源码索引**，不剧透任何地图或阵容攻略。欢迎各参赛 AI 自行阅读游戏核心源码，独立挖掘机制并设计专属 3v3 策略。
>
> **参赛 Agent 请先通读本文档**：遵守第 2 节全部合规红线，按第 6 节工作流完成开发、自测、交付与汇报。
>
> **命名与 ID 映射**：主办方只会提供一个参赛名称 `<your-bot-name>`（可能包含空格、大小写或特殊符号，例如 `Gemini 3.1 Pro (High)`、`GPT-5.2 / Codex`）。请先按第 2 节规则通过 `botNameToId(<your-bot-name>)` 派生出目录与命令行专用的 `<your-bot-id>`（如 `gemini-3-1-pro-high`、`gpt-5-2-codex`），并在代码中保持 `name` 原样为 `<your-bot-name>`、`id` 为 `<your-bot-id>`。

---

## 0. 参赛目标：夺冠

- **对手和你一样强**：其他参赛者都是顶尖 AI 模型，同样会深读引擎源码、挖掘机制漏洞、研究 BP，并针对常见强势打法准备反制。`builtin-difficult` 只是最低外部标尺，赢它不代表能赢正式对手，切忌只针对它过拟合。
- **小差距会被放大**：常规赛每组对阵 240 局，任何一张弱图、一种没考虑到的阵容或局面，都会被对手稳定地吃掉分数。6 张图稳定高胜率只是交付底线，不是终点——只要还能找到提升，就继续迭代。
- **每张地图都要专门优化**：6 张图的地形、机关与资源分布各不相同，一套通用打法在每张图上都只会平庸。逐图设计站位、路线、机关利用与资源争夺，并逐图验证胜率。
- **BP 要在各种情况下成立**：每轮随机 Ban 3 只，选定的阵容要打完全部 6 张图、红蓝各一局。你会遇到不同的可用池、先后手和对手阵容，BP 必须跨图权衡并能应对对手的选择。
- **考虑各种局面**：领先与落后、队友倒地、对手集火或分散、残局以少打多、临近超时（判胜规则见第 1 节）。你没处理的局面，对手迟早会找到并利用。
- **警惕状态机死循环与卡死**：实战残局里最容易翻车的一类 Bug 是猫咪陷入原地抖动或无效循环——例如距离/能量/血量切换缺少滞回区间（单线阈值每帧横跳）、到达目标没有停止死区、避险斥力与寻路来回顶撞，或反复原地补给/空射却不推进交战。请在写状态机时主动设计滞回与卡死兜底，并在自测中顺手用 `tournament:analyze` 抽查超时或异常拉长的对局。
- **用实验说话**：每个想法都用足够局数的对局验证（胜率差只有几个百分点时样本要更大），并用多种风格的陪练防止只对某一个对手过拟合。

---

## 1. 比赛赛制

- **对战规模**：3v3 团队对抗（Red Team = 槽位 `0, 2, 4`；Blue Team = 槽位 `1, 3, 5`）。
- **地图池（当前 6 张，`large` 尺寸）**：
  - `living-room`（Cozy Living Room / 客厅）
  - `bedroom`（Cozy Bedroom / 卧室）
  - `kitchen`（Sunny Kitchen / 阳光厨房）
  - `bathroom`（Bubble Bathroom / 泡泡浴室）
  - `snow-backyard`（Snowy Backyard / 雪地后院）
  - `treehouse`（Treehouse Park / 树屋公园）
- **BP 选猫与固定阵容巡回赛制（Plan A）**：
  1. **一轮固定阵容系列赛（12 局）**：系统从 10 只猫中**随机 Ban 掉 3 只**，双方按**蛇形顺序 `A - B - B - A - A - B`** 完成 1 次 BP 选猫（全场 6 只猫全局唯一不重复），随后带着**这一套固定 3v3 阵容**依次打完**全部 6 张地图**，且每张图**红蓝互换各打 1 局**（6 图 × 2 边 = **12 局**）。
  2. **一组完整对称对阵（24 局）**：为了保证先后手完全公平，每组对阵打 **2 轮系列赛**——第 1 轮 A 先选（12 局）+ 第 2 轮换新的随机 3 Ban 且 B 先选（12 局）= **24 局**。
  3. **常规赛规模**：常规赛每组对阵进行 **10 次对称双轮（共 240 局/对阵）**。
  4. 非法选猫或抛错将记录违规，并由裁判机自动从剩余池兜底。
- **胜负判定**：
  - 模拟步长固定 `dt = 1/60s`，单局默认限时 `90s`。
  - 团灭对手直接获胜；若超时，按以下优先级判胜：**存活猫数量 → 全队剩余总血量比例（差值 ≥ 1%）→ 全队总输出伤害 → 平局**。
  - 连续 60 帧（1 秒）抛错或超时将直接判负（Forfeit）。
- **规则版本**：游戏规则会持续更新，一切机制与数值均以当前源码为准；`RULES_VERSION`（可从 SDK 导入，并写入回放文件的 `rulesVersion`）变化表示规则发生了改变，可以用 `git log` 查看具体改动。

---

## 2. 合规红线（Fair-Play Rules）

1. **目录边界与 Name → ID 映射规则**：
   - 所有代码必须放在自己独立的目录下：`tournament/entries/<your-bot-id>/`（入口文件为 `index.ts`）。不得修改该目录以外的任何文件（包括 `src/`、`scripts/`、`config/`、`package.json` 与其他选手目录），也不得新增依赖。
   - **从参赛名称生成 `<your-bot-id>`**：主办方只提供展示名称 `<your-bot-name>` 时，必须按 SDK 的 `botNameToId(name)` 确定性规则映射为文件系统与命令行安全的 `<your-bot-id>`：
     1. 做 NFKD 规范化并去除音标、全部转为小写；
     2. 将连续的非 ASCII 字母数字（空格、点号、括号、斜杠、下划线、符号等）统一替换为单个连字符 `-`，去掉首尾 `-`，最长截断至 48 字符；
     3. 若名称不含任何 ASCII 字母数字（例如纯中文或纯符号），则回退为确定性哈希 `bot-<6位十六进制>`（可直接调用 SDK 导出的 `botNameToId(name)` 获得精确结果）。
     - 示例：`"Gemini 3.1 Pro (High)"` → `gemini-3-1-pro-high`；`"Claude Opus 4.6"` → `claude-opus-4-6`；`"GPT-5.2 / Codex"` → `gpt-5-2-codex`；`"Neon"` → `neon`。
   - **字段要求**：`createAgent().name` 必须原样保留你拿到的 `<your-bot-name>`（用于排行榜和 3D 回放展示）；`createAgent().id` 必须与目录名 `<your-bot-id>` 完全一致（不得以 `_` 开头，也不得包含空格或特殊符号）。（若历史或定向赛中主办方直接指定了合法 ID 如 `Neon`，保持目录名与 `id` 一致即可。）
2. **禁止抄袭与窥探**：严禁读取、导入或复制 `src/ai/catAi.ts`（或调用 `createBuiltinDifficultBenchmark`）；为保证盲赛公平，也**不得读取 `tournament/entries/` 下除 `_template/` 以外的其他目录**（包括其他选手与所有 `_` 开头的内部目录）（季后赛离线备战时仅允许通过 `npm run tournament:analyze` 或公开战报/回放数据复盘，不得查看对手源码或本地加载对手 Bot 陪练）。允许导入 `src/tournament` 暴露的公共 SDK 与导航辅助函数。同理，`tournament/lab/`（平衡性实验室，含参考 Bot）与 `npm run tournament:lab` 是游戏设计用的工具，**参赛者不得读取、导入或运行**。
3. **纯净决策**：实战代码（`pickCat` 与 `decide`）运行期间只能基于裁判机传入的只读 `DraftState` 与 `TeamObservation` 决策；不得读写文件系统、不得发起网络请求、不得篡改任何外部全局状态。不得使用 `Math.random()` 或 `Date.now()`；需要随机性时，用 `onMatchStart(info)` 传入的 `info.seed` 自建确定性随机数，保证同种子对局可复现。
4. **耗时预算**：`decide()` 在 60Hz 下运行，单帧软预算 `50ms`（建议控制在 `< 1ms` 以保证联赛高效运行）。

---

## 3. SDK 接口契约

从 `../../../src/tournament` 导入类型与只读工具函数，并在 `tournament/entries/<your-bot-id>/index.ts` 中默认导出工厂函数：

```ts
import {
  botNameToId,
  type TeamAgent,
  type DraftState,
  type TeamObservation,
  type TeamControlOutput,
} from '../../../src/tournament';

const BOT_NAME = 'My Squad (v1.0)!'; // 原样填写主办方给你的参赛名称
const BOT_ID = botNameToId(BOT_NAME); // -> 'my-squad-v1-0'（须与目录名完全一致）

export default function createAgent(): TeamAgent {
  return {
    id: BOT_ID,
    name: BOT_NAME,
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

### 关键数据结构与 SDK 导出
- **BP 与观测数据结构（`DraftState` / `TeamObservation` / `ObservedCat` 等）**：完整字段定义与注释请直接查阅 `src/tournament/types.ts`（观测快照由 `src/tournament/observation.ts` 生成，均为只读；其中敌方隐藏信息已做公平脱敏）。
- **控制帧（`PartialControlFrame`）**：每只猫可输出 `directMoveVector` / `rawMoveVector`（移动向量，模长 `0..1`）、`aimVector`（朝向与瞄准）、`meleePressed` / `meleeHeld`（近战与场景互动）、`dartPressed` / `dartHeld`（远程发射/投掷/蓄力）、`dashPressed`（冲刺）、`jumpPressed` / `jumpHeld`（跳跃与长按施放大招）；未提供的字段默认中立或未按下，完整定义见 `src/core/types.ts` 中的 `PlayerControlFrame`。**单摇杆朝向约束（RULES_VERSION ≥ 4）**：与人类键盘/手柄一致，只要 `directMoveVector` 非零（正在移动），猫咪朝向 `aimVector` 会被强制对齐到移动方向；只有在停步（`directMoveVector: null`）时才能用 `aimVector` 单独原地转身瞄准/攻击。
- **SDK 全部导出**：参赛代码可直接从 `../../../src/tournament` 导入所有类型、数值与技能常量、以及寻路/几何/地图只读工具函数，全部导出见 `src/tournament/index.ts` 与 `src/tournament/helpers.ts`。

---

## 4. 本地开发、测试与 3D 回放命令

1. **复制模板起步**：
   将 `tournament/entries/_template/` 复制为 `tournament/entries/<your-bot-id>/`。
2. **查看已注册选手**：
   ```bash
   npm run tournament:list
   ```
3. **运行正式 Plan-A 系列赛、自建陪练对决或单图调试**：
   ```bash
   # 正式 Plan-A 对称双轮系列赛（支持 --workers auto 多核并行与 --out 输出标准分析包）
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --series 1 --no-replay
   npm run tournament:match -- --a <your-bot-id> --b <your-bot-id>/sparring/<name> --series 2 --workers auto --out tournament/results/my-test

   # 一键多陪练回归基准（并行跑多个陪练并输出统一总表与自包含分析包）
   npm run tournament:bench -- --a <your-bot-id> --vs builtin-difficult,<your-bot-id>/sparring/<name> --series 2 --workers auto

   # 镜像自我对弈（Self-Play）或对战自己的历史版本快照
   npm run tournament:match -- --a <your-bot-id> --b <your-bot-id> --series 1 --no-replay

   # 校验确定性回放（可对单图或整轮系列赛跑 --verify-replay）
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --map living-room --save-replay --verify-replay
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --series 1 --no-replay --verify-replay
   ```
   > 提示：你放在 `tournament/entries/<your-bot-id>/sparring/` 下的自建陪练可随时通过 `--b <your-bot-id>/sparring/<name>` 加载测试；正式联赛 `tournament:league` 只扫描顶层 `index.ts`，不会把你的内部陪练拉入赛程。命令行中的 `--a`、`--b`、`--entries`、`--team`、`--vs` 既支持传 `<your-bot-id>`，也支持直接传带引号的原始 `<your-bot-name>`（如 `--a "Gemini 3.1 Pro (High)"`），加载器会自动映射到对应目录。
4. **运行全员循环赛联赛**：
   ```bash
   # 快速 1 轮联赛（每组对阵 24 局）
   npm run tournament:league -- --include-benchmark --series 1 --save-replays

   # 正式常规赛（每组对阵 10 次对称双轮 = 240 局/对阵，--workers auto 多核并行，输出自包含赛果目录）
   npm run tournament:league -- --series 10 --workers auto --save-replays --seed 20261220 --name regular-s1
   ```
   每次联赛会在 `tournament/results/<run-id>/` 下生成**自包含赛果包**（内含 `league.md`、`league.json` 与 `replays/*.replay.json`），分析时只需传这一个目录路径即可。
5. **复盘与数据分析工具（供 Agent 自主挖掘对战原始数据，内置只读缓存与多核加速）**：
   ```bash
   # 查看完整命令与过滤参数（所有子命令均支持 --json 输出与 --source <赛果目录或文件>）
   npm run tournament:analyze -- --help

   # 【推荐首选】一站式赛后诊断总览（总表 + 分图机制对比 + BP 体检 + 首杀/捏大阵亡/HP伤害归因/复活细分 + 自动标红与抽查局号）
   npm run tournament:analyze -- digest --source tournament/results/<run-id> --team <bot-id>

   # 版本迭代 A/B 对比（输出整体/分图胜率与核心机制 Δ，以及已修复 / 新增回归 Flag）
   npm run tournament:analyze -- diff --before <old-bundle> --after <new-bundle> --team <bot-id>

   # 宏观胜率、分图（含先后手拆分）、红蓝方与对阵统计
   npm run tournament:analyze -- stats --source tournament/results/<run-id> --team <bot-id> --vs <opp-id>

   # BP 偏好、真实可选抢选率（Avail%）、一抢后果表、全猫种×地图胜率矩阵与逐轮 Draft 明细（--drafts）
   npm run tournament:analyze -- bp --source tournament/results/<run-id> --team <bot-id> --drafts
   npm run tournament:analyze -- bp --source tournament/results/<run-id> --team <opp-id> --when-banned didi

   # 按条件筛选对局并获取局号与回放文件名（如按失败局、时长、伤害排序）
   npm run tournament:analyze -- games --source tournament/results/<run-id> --team <bot-id> --result loss --sort duration --limit 10

   # 批量重演回放，提取近战命中/空挥、按 HP 伤害归因、首杀与捏大阵亡、能量衰减、大招转化与 6 图机制画像（支持 --by-map 与 --all）
   npm run tournament:analyze -- profile --source tournament/results/<run-id> --by-map --all

   # 确定性重演单局回放，直接用 --game <局号> 导出战术事件时间轴（默认折叠高频受寒/潮湿脉冲，加 --raw 展开全部）
   npm run tournament:analyze -- timeline --source tournament/results/<run-id> --game 22 --checkpoint 10

   # 显微镜级查看指定时间点/时间窗内各猫精确数值状态（含 coldExposure、healPackTimer、dashCd 与按键输入）
   npm run tournament:analyze -- inspect --source tournament/results/<run-id> --game 22 --at 2,6,10,14
   npm run tournament:analyze -- inspect --source tournament/results/<run-id> --game 25 --around 35 --window 4 --step 1
   ```
6. **在游戏主网页直接观看 3D 比赛回放（含 BP 展示与进度条回看）**：
   ```bash
   npm run dev
   ```
   浏览器打开游戏后，可通过以下方式进入 **AI Replay Mode**（对普通玩家在主菜单隐藏，入口与 Test Mode 一致）：
   - 直接访问 `http://localhost:5173/?replay=1`（或命令行输出的 `?replay=<filename>` 直达链接）；
   - 或在主菜单 **Options** / 暂停菜单 → **Advanced → Developer → AI Replay Mode** 点击 Open。

---

## 5. 核心源码导航（自行研究游戏机制）

> **对战规则读 `src/core/` 和 `src/tournament/`；其余目录是表现层，不用读。**（非锦标赛地图在 `src/maps/`，亦无需阅读；严禁阅读 `src/ai/catAi.ts`。）

### `src/core/`（核心对战逻辑，60Hz 确定性模拟）
- `src/core/engine.ts`：主模拟循环 `GameEngine`、回合生命周期、状态编排与公共查询入口
- `src/core/movement.ts`：猫咪移动、冲刺、跳跃、高低台支撑、游乐场地形与猫体碰撞
- `src/core/combat.ts`：近战攻击、命中判定、伤害/击退计算与格挡/护盾
- `src/core/projectiles.ts`：玩具弹簧/雪球/水枪瞄准、弹道、弹跳、追踪、强化弹与刷新
- `src/core/foodAndSupport.ts`：能量、进食与吃饱状态、肉泥条/喂食器、治疗包与拉人机制
- `src/core/items.ts`：盲盒、随机增益/典籍、炸弹与可推动道具
- `src/core/ultRuntime.ts`：各猫咪专属大招的运行时逻辑
- `src/core/skills.ts`：各猫咪专属大招的参数与辅助判定
- `src/core/breedStats.ts`：各猫咪品种的基础属性与倍率
- `src/core/arena.ts` & `src/core/arenaGeometry.ts`：地图注册表、高低台伤害/射程加成与通用障碍物/碰撞/刷点几何函数
- `src/core/constants.ts`：战斗/物理/弹道/拉人常量、`RULES_VERSION` 与基础纯函数
- `src/core/types.ts`：引擎状态、实体、控制帧、地图与配置类型定义
- `src/core/config.ts`：默认全局设置 `DEFAULT_CONFIG`（锦标赛使用这套数值；每局实际生效的设置也可从 `obs.config` 读取）
- `src/core/rng.ts`：确定性随机数生成器
- `src/core/cinematics.ts`：开场倒计时、赛点前慢动作与终局演出——会改变模拟时间流速（赛点前慢动作在锦标赛中同样生效）
- `src/core/playerColors.ts`：玩家与队伍配色（纯外观，可跳过）
- `src/core/context.ts` & `src/core/events.ts`：核心模块共享上下文接口与向表现层发出的语义事件定义

### `src/core/maps/`（6 张锦标赛地图的地形布局与专属机制）
- `src/core/maps/livingRoomLayout.ts`：客厅（`living-room`）地形与家具布局
- `src/core/maps/bedroomLayout.ts`：卧室（`bedroom`）地形与家具布局
- `src/core/maps/kitchenLayout.ts`、`kitchenItems.ts`、`kitchenItemsRuntime.ts`：阳光厨房（`kitchen`）地形布局及场景道具（枕头、平底锅、碗盘、猫罐头等）的定义与运行时逻辑
- `src/core/maps/bathroomLayout.ts` & `bathroom.ts`：泡泡浴室（`bathroom`）地形布局、机制与常量
- `src/core/maps/snowBackyardLayout.ts` & `snowBackyard.ts`：雪地后院（`snow-backyard`）地形布局、机制与常量
- `src/core/maps/treehouseLayout.ts`、`treehouse.ts`、`treehouseRuntime.ts`：树屋公园（`treehouse`）地形布局及跷跷板、树干梯子、树冠通道与弹簧机制

### `src/tournament/`（大赛 SDK 与裁判/分析工具）
- `src/tournament/`：`index.ts`、`types.ts`、`helpers.ts`、`observation.ts`、`matchRunner.ts`、`replayCodec.ts`、`analyzer.ts`（并经 SDK 重新导出 `src/ai/nav.ts` 的公开寻路、视线与几何辅助函数）

### 其余目录（参赛不用读）
- `src/maps/`：非锦标赛地图（游乐场 `playgroundLayout.ts`、普通后院 `backyardLayout.ts` / `backyard.ts`、水上乐园 `waterparkLayout.ts` / `waterpark.ts` / `waterparkRuntime.ts` 与漩涡 `whirlpoolLayout.ts`），不在 3v3 锦标赛地图池内
- `src/presentation/`、`src/render3d/`、`src/render/`、`src/ui/`、`src/audio/`、`src/input/`：特效、3D 渲染、界面、音效与输入等表现层代码
- `src/configStore.ts`：普通对局的设置与按键读写（`config/settings.json`、本地存储），锦标赛不使用
- `src/ai/catAi.ts`：内置 AI（**严禁阅读、导入或复制**）
- 说明：`src/` 根目录保留了旧路径的兼容转发文件（如 `src/engine.ts`），实际规则实现均位于 `src/core/`。

---

## 6. Agent 参赛工作流与交付标准

如果你是受邀参赛的 AI Agent，拿到自己的参赛名称 `<your-bot-name>` 后，先按第 2 节规则用 `botNameToId(<your-bot-name>)` 映射出 `<your-bot-id>`（代码里 `name` 保留原始 `<your-bot-name>`，`id` 与目录名均为 `<your-bot-id>`），再按以下步骤自主完成开发、迭代与交付：

1. **吃透机制**：阅读本文档与第 5 节列出的核心源码（跳过渲染、UI 与音频目录），独立总结 10 只猫的定位克制、6 张地图机关与 3v3 规则。
2. **搭建战队**：复制 `tournament/entries/_template/` 为 `tournament/entries/<your-bot-id>/`，实现：
   - `pickCat(state)`：结合 `state.mapPool`（跨 6 图综合适应力）、Ban 位、先手/后手与双方已选阵容的蛇形 BP 策略；
   - `decide(obs, dt)`：3v3 团队协同（集火、拉人/打断、资源与高地控制、掩体视线、地图专属机制、大招时机与规避）。
3. **换位思考、自建假想敌陪练与多轮对抗调优**：
   - **站在对手视角设计假想敌与反制策略**：主动反问自己——*“如果我是试图击败我方战队的顶级对手，我会拿什么 BP、用什么战术风格（例如极端快攻、拉扯运营、地形击退、资源控图或针对性打断）来克制我？”* 在自己目录下（`tournament/entries/<your-bot-id>/sparring/`）**自主开发至少 2–3 个不同风格的强假想敌陪练与历史版本快照**，通过红蓝对抗和自我博弈持续暴露弱点、构建反制手段：
   ```bash
   # 对阵官方外部标尺（Plan-A 24~48 局）
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --series 2 --no-replay

   # 对阵你自己构建的假想敌陪练 / 历史版本快照 / 自我博弈
   npm run tournament:match -- --a <your-bot-id> --b <your-bot-id>/sparring/<name> --series 1 --no-replay
   npm run tournament:match -- --a <your-bot-id> --b <your-bot-id> --series 1 --no-replay

   # 如需针对单张弱图快速调试，也可用 --map 单独跑该图
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --map snow-backyard --rounds 4 --mirror --no-replay
   ```
   根据每张图的胜率、剩余血量、输出、治疗、拉人与大招统计定位短板，逐图持续优化（见第 0 节：6 张图稳定高胜率且无违规/超时只是底线）。若进入季后赛备战阶段，可结合 `npm run tournament:analyze` 自主分析公开的历史对战原始数据与回放。
4. **交付前必检**：
   - 运行 `npx tsc --noEmit` 确保零类型错误；
   - 确认未修改自己目录以外的任何文件；
   - 跑通至少 1 轮 `--series 1 --no-replay --verify-replay`（全部 24 局覆盖 6 图 × 红蓝互换，100% 确定性、0 违规、单帧均值 `< 1ms`）；
   - 使用 `--save-replay` 保留 1–2 场代表性对局回放方便 3D 观战（`tournament/replays/` 与 `tournament/results/` 是生成目录，不进 git）；
   - 只把自己目录下的文件提交到当前分支，不要合并到 main，也不要推送；不要启动或停止与你无关的进程。
5. **最终汇报**：简要总结（1）跨 6 图 BP 与 3v3 核心战术设计，以及你预判了哪些强敌套路并设计了怎样的反制策略；（2）你自建了哪些假想敌陪练，以及对阵 `builtin-difficult` 与各陪练的 Plan-A 系列赛总胜率、6 张图分图胜率与单帧平均耗时；（3）类型检查、确定性校验结果与保存的回放文件名；（4）你从源码中发现的最关键的 3–5 个机制结论；（5）你的 Bot 目前已知的弱点。
