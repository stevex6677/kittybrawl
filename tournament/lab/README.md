# 平衡性实验室（tournament/lab）

用来回答这类问题：**改了某条规则之后，强队会怎么打？比赛好不好看？**

它会批量模拟 3v3 对局（多线程，默认约 1 秒跑 60 局），统计胜率和观赏性指标，
还能拿旧版本的游戏做对照，或者自动搜索当前规则下的最优打法。

> 这是游戏设计工具，不是参赛选手的工具。按照 `COMPETITION_GUIDE.md`，参赛 Bot 不得读取、导入或运行这里的代码。

## 快速上手

```bash
# 对比规则改动：main 分支的游戏上的冲脸打法 vs 当前代码上的地图控制打法，再加上两者在当前代码上对打的胜率
npm run tournament:lab -- show rush@main feast feast,rush

# 两个 Bot 对打，每张图 A 方的胜率
npm run tournament:lab -- duel feast builtin-difficult

# 试数值：同一个打法，盲盒增益 8 秒 vs 6 秒（不改代码）
npm run tournament:lab -- show feast feast+tomeBuffDuration=6

# 所有场景统一改设置，只看两张图，每张 20 局
npm run tournament:lab -- show rush feast --set energyDrainMinutes=1 --maps kitchen,bedroom --games 20

# 自动搜索当前规则下的最优打法，并保存下来以后当 Bot 用
npm run tournament:lab -- search --vs rush,feast --out tournament/lab/strategies/my-best.json
npm run tournament:lab -- duel tournament/lab/strategies/my-best.json feast
```

`npm run tournament:lab -- --help` 显示全部参数。

## 场景写法（show）

| 写法 | 含义 |
|---|---|
| `feast` | 镜像局：feast 对 feast，看这种打法打出来的比赛是什么样 |
| `feast,rush` | feast 对 rush，`A win` 列是 feast 的胜率（双方换边各打一局，抵消阵容和出生点的运气） |
| `rush@HEAD`、`rush@main`、`rush@472760a` | 在某个 git 版本的游戏上跑。**只换游戏本身**（`src/` 和 `config/`），Bot 和统计代码总是用当前工作区的，所以能直接对比“同一个打法在新旧规则下”的区别。注意 `@HEAD` 是最后一次提交，不含未提交的改动 |
| `feast+tomeBuffDuration=6` | 只对这个场景改游戏设置，可以连写多个 `+key=value` |

可以组合：`feast,rush@main+tomeDropChancePct=75`。

设置名就是 `src/core/types.ts` 里 `GameConfig` 的字段，写错会直接报错。
`--set` 对所有场景生效，场景里的 `+` 设置会覆盖它。
写在 `src/core/` 代码里的常量（比如 `src/core/constants.ts` 里的吃饱阈值、复活时间）不能这样改；要改就直接改代码，然后用 `@<旧版本>` 对比。

## Bot

| 名字 | 说明 |
|---|---|
| `rush` | 冲脸打法：直接冲过去扔弹簧、贴脸打，完全不管地图（等同于 2026-12-20 联赛最强的 `ds`） |
| `feast` | 针对现行规则调好的“地图控制”打法：开箱、吃猫条、捡道具、救队友，战斗部分和 rush 完全一样 |
| `builtin-difficult` | 游戏内置的困难 AI |
| `_template`、`<bot-id>`、`<bot-id>/sparring/<name>` | `tournament/entries/` 下的参赛 Bot |
| `xxx.json` | `search --out` 保存的打法 |

`rush`、`feast` 和 JSON 打法都是 `strategyBot.ts` 里同一个参数化 Bot，只是参数不同（参数含义见 `Strategy` 接口的注释）。
战斗微操来自 `brawlCore.ts`，所以它们之间的差别**只在于选择做什么**，而不是谁打得更好。

## 表格指标

| 列 | 含义 |
|---|---|
| `A win` | A 方得分（赢 1、平 0.5），只有 `A,B` 场景有 |
| `dur(med)` | 对局时长中位数 |
| `actions` | 每局地图互动次数：开箱 + 撞落摆件 + 进食 + 捡道具 + 治疗 + 复活 |
| `boxes` | 每局打开的盲盒数 |
| `earlyMeals` | 开局 10 秒内的进食次数 |
| `ults` | 每局放出的大招数 |
| `one-ball` | 所有活着的猫挤成一团的时间占比（越低越不像“一团乱战”） |
| `melee dmg` | 近战造成的伤害占比 |
| `lead chg` | 每局血量领先方易手的次数 |
| `comeback` | 先倒一只猫的一方最后赢的比例 |

用 `--cols` 自选列，例如 `--cols win,dur,revives,wellFedShare,dmg.ranged,act.eat`：

- `metrics.ts` 里 `SpectacleMetrics` 的任何数值字段都能用，比如 `firstHitSec`、`skirmishes`、`suspense`、`mapCoverage`、`hungryShare`、`zoomiesShare`、`kos`、`revives`、`meals`、`feederMeals`、`items`。
- `dmg.<melee|ranged|ult|item|world>` 是各类伤害占比。
- `act.<melee|ranged|ult|eat|heal|revive|item|travel>` 是猫在做各件事的时间占比。
- 另外还有 `games`、`firstHit`、`timeouts` 三列。

`--json 文件` 会把所有数字连同每一局的明细写出来，方便再做分析。

## 搜索最优打法（search）

`search` 做的是“双重预言机”（double oracle）：

1. 从 `--vs` 给的初始 Bot（默认 `rush`）出发。
2. 用交叉熵法找出最能打赢当前均衡组合的参数（最佳应对）。
3. 把它加入池子，重新算均衡，重复 `--rounds` 轮。
4. 最后输出胜率矩阵、均衡组合（强队实际会用哪些打法、各占多少），以及按均衡组合打出来的比赛长什么样。

默认参数下每轮约 1.7 万局，6 张图 3 轮大约 15 分钟（视机器而定）。
先用 `--maps living-room,kitchen --rounds 1 --generations 3` 之类的小预算试水。

`--out` 保存搜到的、均衡权重最高的打法。如果均衡里起作用的其实是初始 Bot（比如 `feast` 占 100%），说明没找到更好的，命令会提示。
想把新打法变成正式的 `feast`，就把 JSON 里的数字抄进 `strategyBot.ts` 的 `FEAST`。

## 保存回放

`--replays N` 把每个场景每张图的前 N 局存进 `tournament/replays/`，然后 `npm run dev` 打开 `/?replay=<文件名>` 观看。

注意：

- 只保存当前工作区版本的场景（回放器跑的是当前代码）。
- 约 2.5% 的回放在浏览器里结局会不同：Node 和 Chrome 的三角函数最后一位有差异。挑回放给人看之前，先在浏览器里确认最终血量一致。

## 注意事项

- **阵容是随机的**，不走 BP：每局随机分给双方各 3 只猫（换边的两局阵容相同）。所以这里测的是打法，不是选猫。
- **地图**：默认用 6 张联赛地图，`--maps` 可以指定任意地图 id。
- **种子固定**：同样的命令跑出同样的结果，`--seed` 换一批局。
- **游戏设置的来源**：和正式比赛一样，用 `src/core/config.ts` 里的 `DEFAULT_CONFIG`；`@<版本>` 用那个版本的 `DEFAULT_CONFIG`。`config/settings.json` 只影响平时游戏（游戏里调设置会写进这里），和 `DEFAULT_CONFIG` 不一致时 `tournament:match` / `tournament:league` 会警告。
- **新规则的兼容**：如果新规则加了 Bot 需要知道的常量，在 `rules.ts` 里读取并给旧版本一个默认值，这样 `@旧版本` 仍然能跑。实验室代码通过 `src/engine.ts` 等旧路径的转发文件导入，也是为了兼容重构前的版本。
- **内置 AI**：`builtin-difficult` 的随机数由比赛种子决定，同样的命令跑出同样的结果。

## 改代码前后的逐帧回归校验

重构或任何“不该改变比赛结果”的改动，用回放逐帧确认确实没变：

```bash
# 1. 改动前：录一批回放（可以用 show ... --replays N），挪到仓库外的目录，然后记录基准
npm run verify:replays -- --record /tmp/my-baseline

# 2. 每次改动后：逐帧对比，报出第一处不同
npm run verify:replays -- --verify /tmp/my-baseline
```

如果改动本来就会改变比赛结果，别忘了把 `src/core/constants.ts` 里的 `RULES_VERSION` 加 1。

## 文件

| 文件 | 作用 |
|---|---|
| `cli.mjs` | 命令行入口 |
| `pool.mjs` | 打包（esbuild，可打包任意 git 版本）、多线程调度、`duel` / `mirror` 对局与汇总 |
| `search.mjs` | 最佳应对搜索、纳什均衡、均衡对局 |
| `sim.ts` | 在 worker 里跑一局并收集指标 |
| `metrics.ts` | 观赏性指标（每帧观察引擎状态，不改游戏代码） |
| `strategyBot.ts` | 参数化打法 Bot，以及 `RUSH`、`FEAST` 两套参数 |
| `brawlCore.ts`、`draft.ts` | 共用的战斗微操与选猫（源自 `ds`） |
| `rules.ts` | Bot 和指标用到的引擎常量（带旧版本兼容） |

`tournament/entries/_lab/{rush,feast}.ts` 把这两套打法包装成参赛 Bot（`_` 开头，联赛不会自动收录），
可以用 `npm run tournament:match -- --a _lab/feast --b _lab/rush` 跑单局并保存回放。
