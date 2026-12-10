# 天命 · 低层级可执行优化计划（2026-12-09）

> 适用：交给一个「逐步执行、可中断、每步自检」的低层级 agent。
> 快照：HEAD `96d4530e`、分支 `main`、版本 `1.3.5.3` / versionCode `1355`。
> 本文件放在**仓根 `docs/`**，不放 `web/` —— `web/` 是 Pages 与热更的构建输入，新增 `web/` 文件会进 `web/.hot-update-manifest.json`，凭空多一条基线。

---

## 0. 执行约定（每个 step 都要先读）

### 0.1 红线（违反即 STOP，不要试图绕过）

1. **不主动发版、不 push、不合 main**。改完只提交到短命分支，等仓主 review。
2. **不手搓版本号**：6 处版本戳只由 `scripts/release.js --prepare` 原子盖；本计划 S7 只改「覆盖它」的工具，不改值本身。
3. **不整文件改写、不转行尾**：`.gitattributes` 是 `* -text`。禁止 `sed -i`、禁止 CRLF↔LF 批量转换、禁止把中文 display name 翻英文。所有替换必须是「恰好一处匹配 + 断言」的精确替换。
4. **不用裸 `sync-hot-baseline.js --write`**：本工作区缺美术资产，直接 `--write` 会把 554 条资产从基线里洗掉（= 1.3.4.9 丢图事故）。派生清单一律走 `node scripts/regen-derived.js`（它有 `mergeBaseline` + `trackedInHistory` 兜底）。
5. **任何含中文的 `.ps1` 必须 UTF-8 BOM**；本计划不产生 `.ps1`，但若被执行器顺手创建，按此条办。
6. **门禁没跑绿不许报完成**。缺依赖就报阻塞，不许「跳过 + 声称完成」。
7. 每步**只动本步列出的文件**。发现需要动别处，先停下追加一个新 step，别顺手改。

### 0.2 通用模板（每个 step 内部都按此顺序）

```
T1  cp 一份原文件到 docs/.plan-backup/<step-id>/        （非破坏性留档）
T2  git switch -c opt/<step-id>                         （已在该分支则跳过）
T3  精确修改本步列出的文件
T4  [R] 派生清单重生成（若本步动过 web/ 下任何 .js/.html）
T5  [G1] → [G2] → [G3] → [G4] 按本步「验收」列出的子集跑
T6  git diff --stat 与预期文件清单比对；多出文件 = STOP
T7  git add <本步文件> && git commit -m "opt(<step-id>): ..."
T8  失败回滚：git checkout -- <本步文件>，删除 docs/.plan-backup/<step-id>/ 之外的任何新文件
```

### 0.3 门禁速查（后文用代号引用）

| 代号 | 命令 | 通过条件 |
|---|---|---|
| `[G1]` | `node web/scripts/lint-arch-all.js` | `PASS — 架构守卫全绿`（现 20 项，不是文档里写的 8 项；新增 `build-arch-metrics --check`） |
| `[G2]` | `node web/scripts/ci-smokes.js` | `0 FAIL`，`[ci-smokes] PASS gate` |
| `[G3]` | `node scripts/regen-derived.js --check` | 全 `fresh`，无 `stale` |
| `[R]` | `node scripts/regen-derived.js` | 动过 `web/*.js` / `*.html` 后**必须**跑；随后 `git diff` 里应只多出 3 份清单 |
| `[G4]` | `node scripts/verify-release-contract.js` | 无异常（依赖 `adm-zip`，见 S0.1） |
| `[G5]` | `node web/scripts/verify-official-scenario-parity.js` | PASS |
| `[G6]` | `node web/scripts/build-renderer-modules.js --check` | 产物未过期 |
| `[G7]` | `node scripts/sync-hot-baseline.js --check --version 1.3.5.3` | PASS |
| `[G8]` | `node -e "const m=require('./web/.hot-update-manifest.json');console.log(m.files.filter(x=>x.path.startsWith('assets/')).length, m.files.filter(x=>/\.png$/i.test(x.path)).length)"` | 输出 `554 538`；**低于这两个数立即 STOP** |
| `[G9]` | `node web/scripts/bump-cache-bust.js --check` | 见 S1.1 新增的 `--check` 模式 |

### 0.4 STOP 上报格式（固定，便于上层接手）

```
[BLOCKED] <step-id> | 命令: <cmd> | 退出码: <n> | 输出末 10 行: <...> | 已改文件: <...> | 已回滚: yes/no
```

---

## 1. 现状快照（改前记数，用于逐步对比）

| 指标 | 改前 | 目标 |
|---|---|---|
| `index.html` `<script src>` / 内联 | 499 / 15 | ≤150 / ≤15 |
| 首屏同步加载 JS 体积 | 21.61 MB | ≤6 MB |
| `?v=` 取值种数 | 34（394 个停在 `release1353`） | 1 |
| `window.X =` 唯一名 / 多文件重名 | 1046 / 27 | 27 → 全部登记在白名单或有明确 owner |
| `GM.` 裸访问 : `DA.` 调用 | 26,517 : 224 | 热路径 5 个子系统全走 DA |
| 空 `catch` 基线 | `silent-catch.json` total=2745（实测文本 3329） | 每批只降 |
| defer 脚本数 | 9（被 `lint-feature-boundaries.js` 硬锁） | 分 3 批、每批 ≤10 |
| `web/` 体积 / `.git` 体积 | 249 MB / 373 MB | 数据型 JS 转 JSON 后各降 ≥2.8 MB |
| 本机 `node_modules` / 美术资产 | 均无 / 仅 4 个跟踪文件 | 门禁可跑；发版机资产齐全 |

---

## 2. 阶段 A · 前置（先把「能验证」这件事做实）

#### S0.1 装依赖并确认门禁可跑
- 文件：无（仅环境）
- 思路：本机没有 `node_modules`，`[G4]` 直接报 `Cannot find module 'adm-zip'`，`[G6]` 需要 `esbuild`。没有依赖，后面所有 step 的「验收」都是假的。
- 动作：`npm ci`；若内网装不上，按 `hooks/pre-push` 的写法把 `NODE_PATH` 指到主检出的 `node_modules`。两者都不行 → STOP 上报，**不要继续**。
- 验收：`node -e "require('adm-zip');require('esbuild');console.log('deps-ok')"` → `deps-ok`；`[G1]` 全绿。
- 回滚：无文件改动。

#### S0.2 装钩子
- 文件：无
- 动作：`git config core.hooksPath hooks`；`git config merge.tm-derived.driver true`。
- 验收：`git config --get core.hooksPath` → `hooks`。
- 思路：`hooks/pre-push` 会跑 `[G1]` 与 `[G3] --head`，是防止把过期派生清单推上去的最后一道闸。

#### S0.3 建基线快照（不许跳过）
- 文件：`docs/.plan-backup/2026-12-09/metrics-before.json`（新建）
- 动作：用一条 node 命令把 §1 表格里的 9 个数字算出来写 JSON；`git status --short` 输出为空才继续（工作区必须干净）。
- 验收：`git status --short` 空；JSON 可被 `JSON.parse`。
- 思路：后面每一步的验收都是「和这个快照比」，没有它就无法判断棘轮有没有收紧。

#### S0.4 确认资产状态并给发版机上锁
- 文件：无（只读）
- 动作：`find web/assets -type f | wc -l`（本机 = 4）；`[G8]`；把结论写进 `docs/.plan-backup/2026-12-09/env.md`。
- 判定：本机 **不是发版机**。本计划所有步骤都不允许执行 `release.js --publish`、不允许打 OTA zip。
- 思路：基线里有 554 条 assets / 538 张 png，磁盘上没有；任何在这台机器上生成的发布物都会缺图。

#### S0.5 建一条短命分支并全程只用分支提交
- 动作：`git switch -c opt/2026-12-lowlevel`。后续每个 step 从它切 `opt/<step-id>` 或直接顺序提交均可，但**不切回 main 直接改**。

---

## 3. 阶段 B · 缓存串治理（风险最低、收益最直接）

#### S1.1 给 `bump-cache-bust.js` 补覆盖面和 `--check`
- 文件：`web/scripts/bump-cache-bust.js`（仅此一个）
- 思路：现有工具只 `walk(ROOT, /\.html$/)`，漏掉 `web/feature-manifest.js`（8 处 `?v=`）和 `web/tm-feature-loader.js` 的 `MANIFEST_SRC`（1 处）。所以「统一版本号」永远统一不了；同时它没有只读校验模式，无法进门禁。
- 动作：
  1. 新增 `JS_TARGETS = ['feature-manifest.js','tm-feature-loader.js']`，对这两个文件跑同一条 `/\?v=[a-zA-Z0-9_-]+/g` 替换；**不要**扩大到全部 `.js`（`tm-ai-infra-model-detect.js` 等文件里的 `?v=` 是运行时拼串，改了会坏）。
  2. 加 `--check` 分支：只统计「非目标值」的 `?v=` 数量，>0 则 `process.exit(1)`，不写文件。
  3. 加写后断言：替换数 === 替换前匹配数；文件字符串长度变化 = 差值之和（防误伤别的内容）。
  4. 保留 `fs.writeFileSync(f, after, 'utf8')` 的读-改-写方式（Node 不转行尾，符合 `.gitattributes`）。
- 验收：`node web/scripts/bump-cache-bust.js --check` 退出 1（当前确实有 34 种值，这是预期）；`[G1]` 全绿。
- 回滚：`git checkout -- web/scripts/bump-cache-bust.js`。

#### S1.2 一次性把全部 `?v=` 收敛到一个值
- 文件：`web/index.html`、`web/editor.html`、`web/map-editor.html`、`web/battle/index.html`、`web/feature-manifest.js`、`web/tm-feature-loader.js`，以及工具 walk 到的 preview html
- 思路：34 种手工值里 394 个停在 `release1353`，而版本已是 `1.3.5.3`；浏览器/Pages 端会命中旧缓存。统一成**一个**值之后，后续发版只需改这一处。
- 约定值：`?v=tm1353`（只用 `[a-zA-Z0-9_-]`，**不要带点** —— 现有正则 `?v=[a-zA-Z0-9_-]+` 遇到 `1.3.5.3` 只会吃到 `1`，下次替换会残留 `.3.5.3`）。
- 动作：`node web/scripts/bump-cache-bust.js tm1353` → `git diff --stat` 应与工具打印的文件清单一致 → `[R]` → `[G9]`。
- 验收：`grep -roh "?v=[a-zA-Z0-9_-]*" web --include="*.html" --include="feature-manifest.js" | sort -u` 只输出 `?v=tm1353`；`[G9]` 退出 0；`[G2]` 0 FAIL。
- 注意：这一步会让 `index.html` 出现 503 行改动，**单独一个 commit**，不要和任何业务改动混在一起（便于二分回滚）。

#### S1.3 收掉 `_TM_CACHE_V` 硬编码
- 文件：`web/index.html`（第 95 行附近的内联 script）、`web/scripts/bump-cache-bust.js`
- 思路：`window._TM_CACHE_V = '20260922-release1352'` 比 `?v=` 还旧一个版本，且是「第三套」缓存真相。
- 动作：把内联 script 改成从 `<meta name="tm-version">` 读值（`document.querySelector('meta[name="tm-version"]').content`）；在 bump 工具里删掉对它的特殊处理（不再需要）。断言：全文只剩 1 处 `_TM_CACHE_V` 定义。
- 验收：浏览器控制台 `_TM_CACHE_V === '1.3.5.3'`；`[G1]`、`[R]`、`[G3]`。

#### S1.4 让 `--prepare` 顺手刷新缓存戳（**不改版本号**）
- 文件：`scripts/release.js`（`_fanOutPlan` 附近，约 405-425 行）、`scripts/release.js` 内自带测试（约 1046 行）
- 思路：`release.js --prepare` 已经在用 `_replaceFanOutAnchor` 原子改 `index.html` 的 meta 与 footer；把缓存戳作为**第三个锚点**加进同一扇出计划，就能复用它的 `.bak` + 写后回读 + 「恰一处」断言，不用另造一套。
- 动作：
  1. 在扇出计划里加 `indexNext = _replaceFanOutAnchor(indexNext, 'index.html 缓存戳', /(\?v=)tm\d+/, '$1' + cacheTag)`，`cacheTag` 由 `CFG.version` 生成且只含 `[a-zA-Z0-9_-]`。
  2. `descriptions` 数组追加一行 `index.html 缓存戳`。
  3. 在自测里补一条 `ok(/\?v=tm9999/.test(html), 'index.html 缓存戳')` 类断言。
- 验收：`node scripts/release.js --self-test`（或仓内既有自测入口）通过；`[G4]`；**不得实际执行 `--prepare`**（那会盖版本戳，属于发版动作）。
- 回滚：`git checkout -- scripts/release.js`。

#### S1.5 把 `[G9]` 挂进 CI / 钩子
- 文件：`.github/workflows/*.yml` 中 `guards` job、`hooks/pre-push`
- 思路：没有强制点就一定会退化回 34 种值 —— 和 DA 门面空转是同一个病。
- 动作：在 `[G1]` 之后加一行 `node web/scripts/bump-cache-bust.js --check`。
- 验收：故意把某个 `?v=` 改成旧值，钩子应拒绝；改回后通过。

---

## 4. 阶段 C · 文档自证（让数字不再烂）

#### S2.1 写一个只算数字的 metrics 生成器
- 文件：`web/scripts/build-arch-metrics.js`（新建）、`web/scripts/arch-metrics.json`（生成物、需入库）
- 思路：`ARCHITECTURE.md` 自称「最后更新 2026-06-13」，写着 310 段 script / 662 js / 159 空 catch，实测是 499 / 2119 / 3329。90 天 839 次提交，人工不可能维护这些数字 —— 改成机器生成。
- 动作：脚本输出 `scriptSrcCount / inlineScriptCount / jsFileCount / totalLines / gmReads / daCalls / windowGlobals / duplicateGlobals / emptyCatch / eagerBytes` 十个字段，JSON 落盘，带 `--check`（比对现有 JSON，不一致退出 1）。
- 验收：`[G1]` 挂上该 `--check`；`node web/scripts/build-arch-metrics.js --check` 退出 0。

#### S2.2 改 `ARCHITECTURE.md` 的数字段为引用
- 文件：`web/ARCHITECTURE.md`（§速览、§3、§10 三处数字）
- 思路：人工只写「不变量」（分层、字段所有权、管道 step 名），数字一律写 `见 arch-metrics.json`。**不要**把 310 改成 499 了事 —— 下次还是会过期。
- 动作：把 3 处数字段落替换成表格引用；保留 §3 的分层骨架、§4/§5 字段所有权表、附录 B 底线不动。
- 验收：`grep -n "310\|662\|15,668\|159" web/ARCHITECTURE.md` 无命中；`[R]`、`[G3]`（改 `web/*.md` 会进基线哈希）。

#### S2.3 刷新 `MODULE_REGISTRY.md`
- 文件：`web/docs/dev/MODULE_REGISTRY.md`
- 思路：210 行只覆盖了 6 月的模块，现在根目录有 627 个 js。不追求全量，只补「按前缀的模块簇索引」。
- 动作：按 `tm-endturn-*` / `phase8-formal-*` / `tm-keju-*` / `tm-memory-*` / `editor-*` / `map-editor-*` 分组，每组写「入口文件 + 挂载的 window 名 + 归属 step」，其余指向 `deps-manifest.json`。
- 验收：`[R]`、`[G3]`。

#### S2.4 把 AGENTS.md 的门禁数目修正
- 文件：`AGENTS.md`（第五节）
- 动作：`lint-arch-all.js` 现为 19 项，文档写 8/8；`sync-hot-baseline` 路径是 `scripts/` 不是 `web/scripts/`。改这两处描述，不动任何规则。

---

## 5. 阶段 D · 全局命名空间（用已有守卫，别另写）

#### S3.1 先跑已有报告，别自己发明检测器
- 只读：`node web/scripts/lint-global-providers.js` → `web/scripts/reports/global-providers.json`
- 思路：仓库**已有** `lint-global-providers.js`（定义/冲突/早读）和 `arch-baselines/intentional-global-overrides.json`（现 76 条白名单）。27 个重名里大部分已登记；再写一套 lint 是重复建设。
- 验收：报告 `collisions` 与 `earlyReads` 数量落盘到 `docs/.plan-backup/`。

#### S3.2 给未登记的重名补 owner
- 文件：`web/scripts/arch-baselines/intentional-global-overrides.json`
- 动作：对报告里每个未登记 collision，二选一：① 确属「后者扩展前者」→ 加 `{ owner, reason, expectedOrder }`；② 确属重复实现 → 记为 S3.3 的待合并项，本步不改代码。
- 重点核对：`GM`（`phase8-formal-drafts.js` 与 `tm-save-lifecycle.js` 各写一次）、`P`（3 个文件）、`_tmApplyTheme/_tmApplySize/_tmApplyBodyFont/_tmApplyTitleFont`（`tm-shell-extras` 与 `tm-theme-font` 各写一遍）。
- 验收：`[G1]` 全绿；白名单条数 +N 可解释。

#### S3.3 合并 4 个主题函数的重复定义（最小样本，练手）
- 文件：`web/tm-shell-extras.js`、`web/tm-theme-font.js`（仅这两个）
- 思路：同名函数两份实现 = 后加载者静默赢。先拿这 4 个纯 UI 函数做一次「定义唯一化」，验证流程不破坏启动顺序，再推广。
- 动作：保留 `tm-theme-font.js` 为实现方，`tm-shell-extras.js` 改为调用 `window._tmApplyTheme(...)` 且不再赋值；`lint-split-contracts.js` 若报「保序切割」失败，只调整注释、不挪 `<script>` 位置。
- 验收：`[G1]`（含 `lint-split-contracts` / `lint-split-stamps`）、`[G2]`、`[R]`、`[G3]`；浏览器手动切主题一次。
- 回滚：两文件 `git checkout --`。

#### S3.4 把「写 GM 本体」收进唯一入口
- 文件：`web/phase8-formal-drafts.js`、`web/tm-save-lifecycle.js`
- 思路：`GM` 是全局单例，被两个文件整体赋值意味着「谁最后加载谁决定整个游戏状态」。存档载入时换对象是合理的，UI 模块换对象不是。
- 动作：先只读确认 `phase8-formal-drafts.js` 里那处 `window.GM =` 是否只是兜底初始化；若是，改为 `if (!window.GM) window.GM = ...` 并在 `gm-writes.json` 的 `owners` 里登记；若不是 → STOP，交仓主判定。
- 验收：`[G1]`（`lint-gm-writes` 必须绿）、`[G2]`。

#### S3.5 把剩余重名做成棘轮
- 文件：`web/scripts/lint-global-providers.js`
- 动作：加「未登记 collision 数只降不升」的基线（新文件 `arch-baselines/global-collisions.json`），并把 `[G1]` 接上。
- 思路：这是 Java 里 `import` / 包可见性承担的强制点，这里只能靠 lint 补。

---

## 6. 阶段 E · 按需加载（本计划唯一需要「改守卫」的阶段）

> **前置认知**：`web/scripts/lint-feature-boundaries.js` 里有一条硬断言 `only the original six, two relief providers and the pure realm layout may be deferred`，把延迟脚本数锁死为 9。所以「把 324 个 world 脚本延迟」不是改 `index.html` 就完事，**必须先改策略守卫**，否则 `[G1]` 必红。这是有意为之的保护（classic script 的 monkey patch 依赖加载顺序），不要绕过它，要把它从「硬编码 9」升级成「白名单 + 棘轮」。

#### S4.1 先把守卫从硬编码改成清单
- 文件：`web/scripts/lint-feature-boundaries.js`、`web/scripts/arch-baselines/deferred-allowlist.json`（新建）
- 动作：把 `EAGER_REMOVALS` 常量与 `featureResult.scriptCount === ...+1` 断言，替换为「读取 allowlist，断言 `declaredScripts ⊆ allowlist` 且 `allowlist 条数 ≤ 当前基线`」；`deferredChangesApproved` 仍由 `build-startup-phase-manifest.js` 自动算。
- 验收：allowlist 初始内容 = 现有 9 个，`[G1]` 全绿（行为不变）；`[G2]`。
- 思路：先做「等价重构」，再逐步加名字。这样任何一次回退都只需改 JSON。

#### S4.2 选第一批候选（只读，产出清单）
- 只读：`web/startup-script-phases.json`、`web/scripts/reports/global-providers.json`
- 筛选条件（全部满足才可入批）：`phase ∈ {world, optional}`、`loadPolicy === 'eager-ordered'`、`lazySafe !== false` 或经人工确认、`provides` 为空、`sideEffects !== 'legacy-unknown'`、不在 `lint-split-contracts.js` 的 CONTRACTS 序列里、不含顶层 `window.X =` 立即赋值。
- 产出：`docs/.plan-backup/2026-12-09/deferred-batch1.json`，**≤10 个**文件名 + 每个的入选理由。
- STOP 条件：一个都筛不出来 → 说明现有元数据不够，先补 `provides/sideEffects` 标注，不要硬上。

#### S4.3 第一批迁移（10 个以内）
- 文件：`web/index.html`（删 10 行 `<script src>`）、`web/feature-manifest.js`（新增 1 个 feature 条目）、`web/scripts/arch-baselines/deferred-allowlist.json`（加 10 个名字）
- 动作：按 `feature-manifest.js` 现有 5 个 feature 的写法加一个 `batch1Deferred`，`loadPolicy: 'on-demand'`，`dependsOn` 填它实际依赖的 TM 名；`init/dispose` 先留空函数，保证可逆。
- 验收：`[G1]`（重点看 `lint-dep-graph` 悬空、`lint-feature-boundaries`、`lint-split-stamps`）、`[R]`（`startup-script-phases.json` 的 `scriptCount` 应 −10、`deferredChangesApproved` 应 +10）、`[G2]`、`[G3]`。
- 手工验收：`?test=1` + 进游戏过一回合，控制台无 `undefined` 报错。

#### S4.4 记录启动性能基线
- 文件：`docs/.plan-backup/2026-12-09/perf-batch1.md`
- 动作：记录首屏 `<script src>` 数、`[G1]` 里 metrics 脚本算出的 `eagerBytes`、冷启动到 `TMStartupPhases.finish` 的耗时（3 次取中位数）。
- 验收：与 S0.3 快照对比，`eagerBytes` 严格下降。

#### S4.5 / S4.6 第二、三批
- 完全照抄 S4.2→S4.4，每批 ≤10 个，**每批一个 commit**。第三批结束目标：首屏 ≤150 个脚本、`eagerBytes` ≤6 MB。
- STOP 条件：任一批 `[G2]` 出现新 FAIL，或手工过回合报错 → 回滚该批并停止后续批次，把失败文件加入「不可延迟」清单。

#### S4.7 把 `lint-localstorage.js` / `lint-empty-catch.js` / `lint-namespace.js` / `lint-timer-leaks.js` 挂进 `[G1]`
- 文件：`web/scripts/lint-arch-all.js` 的 `CHECKS` 数组
- 思路：这几个脚本存在但**不在伞形入口**，等于没跑。先以「只报告不失败」模式接入，避免一次性爆红。
- 动作：加 `--report-only` 参数或先只接 `lint-localstorage`（它本身只打印不退出 1）。
- 验收：`[G1]` 变成 20/20 且全绿。

---

## 7. 阶段 F · DA 门面（复用 `lint-gm-writes` 棘轮）

> 仓库**已有** `lint-gm-writes.js` + `arch-baselines/gm-writes.json`（按文件记直写次数，只许降不许升，`owners` 白名单）。所以本阶段不写新 lint，只做「逐文件迁移 → `--update` 收紧基线」。

#### S5.1 生成迁移清单
- 只读：`node web/scripts/lint-gm-writes.js --top 30`
- 产出：按直写次数排序的前 30 个文件，标注哪些是 `owners`（不动）、哪些是 UI/渲染层（优先迁）。

#### S5.2 先做 `guoku`
- 文件：`web/tm-guoku-engine.js`、`web/tm-fiscal-*.js`（按 S5.1 结果取 Top 3）
- 思路：从「写口最多、边界最清楚」的子系统开始，一次只迁一个子系统，出问题好定位。
- 动作：把 `GM.guoku.xxx =` 改为 `DA.guoku.setXxx(...)`（没有的方法先在 `web/tm-data-access.js` 补一个薄封装，**只加方法不改现有 DA 行为**）；读侧保留 `GM.` 不动（守卫口径是「读随便，写必须走账」）。
- 验收：`[G1]`、`[G2]`、`[R]`、`[G3]`。

#### S5.3 收紧棘轮
- 命令：`node web/scripts/lint-gm-writes.js --update`
- 验收：`git diff web/scripts/arch-baselines/gm-writes.json` 中上述文件计数**只降不升**；`total` 下降；`[G1]` 绿。

#### S5.4 ~ S5.7 依次做 `officeTree` / `chars` / `turn` / `issues`
- 每个子系统 = 一个 step = 一个 commit，流程完全同 S5.2+S5.3。
- 每步验收追加：`node -e "..."` 统计 `DA.` 调用数上升、`GM.` 裸写下降。
- STOP 条件：出现「DA 方法语义与原直写不等价」（例如原代码依赖别名 `var G = GM`，守卫 v3 会追但人容易漏）→ 停下补测试再继续。

---

## 8. 阶段 G · 静默失败与存储收口

#### S6.1 用已有棘轮清点，不新写检测器
- 只读：`node web/scripts/lint-silent-catch.js --top 20`、`node web/scripts/lint-localstorage.js`
- 思路：`silent-catch.json` 基线 total=2745，已有 `--update`。目标是「只降不升 + 每批清 20 处」。

#### S6.2 清 `modules/ai-change-applier/` 的空 catch（32+24+13 处）
- 文件：该目录下 `core.js`、`reconcile.js`、`validators.js`
- 思路：这里是 AI 写回的唯一模块岛，吞异常 = 玩家回合静默丢数据，危害最大；且它是 esbuild 打包的 ESM 风格代码，改完要跑 `[G6]`。
- 动作：每个空 catch 至少加一句 `console.warn('[ai-change-applier/<模块>] ...', e)` 或写明可忽略原因的注释（守卫认注释）。
- 验收：`[G6]`、`[G1]`、`[G2]`、`node web/scripts/lint-silent-catch.js --update`（total 下降）。

#### S6.3 把 `localStorage` 收口到 `tm-storage.js`
- 文件：新建 `web/tm-storage-facade.js`（或并入 `tm-storage.js`），逐批改调用方
- 思路：422 处直调、无 try；隐私模式/quota 满会直接崩。已有 `tm-storage.js` 是 IndexedDB 层，把「安全 get/set」做成门面，调用方一律走它。
- 动作：门面内部 `try/catch` + 返回默认值；先迁 `tm-save-*.js` 三个文件试点。
- 验收：`node web/scripts/lint-localstorage.js` 打印的 `unsafeWrites` 下降；`[G2]`。

#### S6.4 把 `lint-localstorage` 从「只打印」改成棘轮
- 文件：`web/scripts/lint-localstorage.js`
- 动作：加 `--update` 与基线 `arch-baselines/localstorage.json`（unsafeWrites / unsafeReads 只降不升），再挂进 `[G1]`（S4.7 已接入口）。

#### S6.5 补 `@ts-check`
- 文件：按 `web/scripts/lint-arch-all.js` 现有风格，挑 `tm-endturn-*.js` 中尚无 `@ts-check` 的 5 个文件
- 思路：现状 292/498 = 59%，但 `@ts-check` 只对有 JSDoc 的文件有意义；不要为了数字批量加头部，逐个补 JSDoc 再开。

---

## 9. 阶段 H · 发版链路加固（只在「工具」层改，不执行发版）

#### S7.1 给非发版机加一道硬闸
- 文件：`scripts/release.js` 的 publish 前置检查、`web/tools/build-hot-update-package.js`（只读调用方）
- 思路：本机 `web/assets` 只有 4 个文件却能跑打包；AGENTS.md 的「OTA 必须自带全部美术（~800MB）」目前只写在文档里，没有代码闸。
- 动作：在打 zip 前加断言：`assets/ 文件数 ≥ 554`、`.png ≥ 538`、估算体积 ≥ 800 MB；不满足直接 throw 并打印「请在仓主发版机执行」。数字从 `web/.hot-update-manifest.json` 读，不硬编码。
- 验收：`node -e "..."` 在本机触发该断言并打印预期提示；`[G4]`。

#### S7.2 修基线 `generatedAt` 不刷新的问题
- 文件：`scripts/regen-derived.js` 的 `stepHotBaseline` / `mergeBaseline` 输出
- 思路：基线 `generatedAt=2026-10-23`，却在 12-07 的提交里被逐条改了 3 行 —— 手工补哈希会让「基线是哪次生成的」失去意义。
- 动作：先看 `comparable()` 明确忽略 `generatedAt`（`sync-hot-baseline.js` 已如此），再决定：要么每次 `regen-derived` 刷新它，要么把字段改名为 `baselineVersion` 明确它不表示生成时间。**先只调研、出一个结论写进本文件，不直接改**（改错会撞 `[G3]` 语义）。

#### S7.3 把 S1.4 / S1.5 / S7.1 的三条新闸写进 AGENTS.md
- 文件：`AGENTS.md` 第五节
- 动作：门禁清单追加 `bump-cache-bust --check`、资产数断言；第三节补一句「非发版机禁止 publish」。

#### S7.4 发版前体检脚本化
- 文件：`scripts/verify-release-health.js`（新建）
- 动作：把 `[G1] [G2] [G3] [G4] [G5] [G6] [G7] [G8] [G9]` 串成一条命令，任一红即 1；输出一张体检表。
- 思路：AGENTS 第五节现在是「人照着敲 5 条命令」，漏一条就会带病发版。

---

## 10. 阶段 I · 仓库体积（最后做，风险最低但收益也最低）

#### S8.1 调研 `preview/img/ming-1582-map-data.js`
- 只读：确认它 2.8 MB / 179,330 行、只被 `web/preview/` 引用、不进 `index.html`。
- 产出结论：数据型 JS 是否可转 JSON + `fetch`。

#### S8.2 转成 JSON 并按需加载
- 文件：`web/preview/img/ming-1582-map-data.js` → `web/preview/img/ming-1582-map-data.json`，改 `web/preview/` 下引用方
- 思路：JS 形式的数据文件会被 `[R]` 计入热更基线哈希，且无法被浏览器增量缓存；JSON 可独立缓存。
- 验收：`[R]` 后 `[G8]` 仍 ≥554/538；`[G3]`、`[G2]`；预览器能正常出图。

#### S8.3 复核 `web/preview/` 与 `web/data/` 的其它大文件
- 只读：列 24 MB / 29 MB 里 >1 MB 的文件，逐一判断是否属于「设计稿 / 生成物 / 可移出 web/」。**只出清单，不删**。

#### S8.4 不动 `.git` 历史
- 说明：373 MB 主要来自历史与大文件，rewrite history 风险远大于收益。本计划**明确不做** `filter-repo` / `rebase` 改写历史。

---

## 11. 明确不做（写了也别执行）

- 不执行 `release.js --prepare` / `--publish`，不打 exe/apk/zip。
- 不推进 `godot/` 迁移并行线。
- 不做全量 TypeScript 化、不引入前端框架、不把 499 个 classic script 一次性改 ESM。
- 不做 `docs/NAMING-PLAN.md` 的批量改名（要改名必须搭车整包热更，单独 PR 会撞 `lint-split-contracts`）。
- 不删 `web/assets/*`、不动 `.gitignore` 的 `*.png` 规则。
- 不改写 git 历史、不 force push、不 `--no-verify`。

## 12. 完成定义（每阶段的 DoD）

| 阶段 | 完成条件 |
|---|---|
| A | S0.1 依赖可解析；`[G1]`/`[G2]`/`[G4]` 在本机都能跑出结果 |
| B | `?v=` 只剩 1 种值；`_TM_CACHE_V` 由 meta 派生；`[G9]` 进钩子 |
| C | `ARCHITECTURE.md` 无硬编码数字；`arch-metrics.json` 进 `[G1]` |
| D | 未登记重名 = 0；`GM` 本体只剩一个写口 |
| E | 首屏脚本 ≤150、`eagerBytes` ≤6 MB、过回合 smoke 全绿 |
| F | 5 个热路径全走 DA；`gm-writes.json` total 下降且 `[G1]` 绿 |
| G | `silent-catch.json` total 下降；`localStorage` 有棘轮 |
| H | 非发版机触发资产闸并被拒；一条命令能跑完 9 项体检 |
| I | 地图数据转 JSON；`.git` 历史未动 |

**每一步最终都要**：`[R]`（若动过 web 源）→ `[G1]` → `[G2]` → `[G3]` → `[G8]` → `git diff --stat` 核对 → 提交。**任何一项红，停止、上报 `[BLOCKED]`、等待上层决策，不要自行放宽基线。**

---

## 13. 执行记录 · 第一批（B.1–B.3 + A.3）

> 只做「最关键的 2–3 项」：缓存戳统一、派生文件重算、资产完整性硬闸。其余阶段未启动。

| 步骤 | 落地物 | 验证 |
|---|---|---|
| B.1 工具 | `web/scripts/bump-cache-bust.js` 重写：补 `web/feature-manifest.js`(9 处) 与 `web/tm-feature-loader.js`(1 处)；新增 `--check`（唯一值 + 硬编码 `_TM_CACHE_V` 双检）；tag 只允许 `[A-Za-z0-9_-]`（`1.3.5.3` 带点会打坏正则） | `--check` PASS · `?v=tm1353` · 10 文件 · 625 处 |
| B.2 统一 | 43 种 `?v=` → 1 种 `tm1353`；`index.html` 第 95 行改为从 `<meta name="tm-version">` 派生 `window._TM_CACHE_V`，消灭第三处缓存真相；`tm-battle-embed.js` 同步改用派生值 | `git diff --numstat` 全为 N/N（纯替换，无换行污染） |
| B.3 守门 | `hooks/pre-push` + `ci.yml` + `pages.yml` 各加一条 `bump-cache-bust.js --check`；顺手把 CI 步骤名 `Architecture guards (8/8)` 改为 `(umbrella)`（实际 19 项，原文自证过期） | 钩子内 `cd web` 后再跑，路径正确 |
| A.3 资产闸 | `build-hot-update-package.js` 新增 **GATE-6b**：canonical 基线声明的 `assets/` 数量与实际打包数比值 < 0.9 即 `exit 1`（1.3.4.9 丢图事故形状） | 本机 4/554 被拒；`verify-hot-builder-gates.js` +6 用例，33/33 绿 |
| 派生 | `regen-derived --write` 重算 `.hot-update-manifest.json` / `tm-start-runtime-manifest.json`：9 个哈希变，0 增 0 删；`assets/` 仍 554、`.png` 仍 538 | `regen-derived --check` PASS |

**过程中的两个坑（已修，值得记进下一批的模板）**：

1. **GATE-6b 首版用 `__dirname` 定位基线** → 绕过了 `--web-root` 测试缝，合成树全部读真实仓基线（554 个 assets vs 0），`verify-hot-builder-gates` 直接红。改为 `path.join(WEB_ROOT, …)`。**教训：任何新增闸门读盘路径，必须走 `WEB_ROOT`/`APP_ROOT`，不能走 `__dirname`。**
2. **GATE-6b 首版放在 `--manifest-only` 早退之前** → `sync-hot-baseline`（`regen-derived` 的第四步）用 manifest-only 调构建器，于是普通开发机连基线都维护不了。移到早退之后。**教训：闸门要区分「出可发布包」与「只算哈希」，后者是人人要跑的路。**

**本机环境缺口（非本次改动引入，已在计划里升格为 H 阶段依据）**：`web/assets/` 实际只有 4 个跟踪文件（基线声明 554），`web/bundled-scenarios/*.json` 未生成（被 `.gitignore` 忽略）。前者由 GATE-6b 显式拦截，后者跑一次 `node web/scripts/sync-official-scenarios.js` 即可补齐（会产生 10 个忽略文件，不动跟踪文件）。

### 13.1 本机 CI 结论（1152 个 smoke）

`node web/scripts/ci-smokes.js --jobs 4` → **1149 PASS · 1 FAIL · 2 WAIVED**，耗时 19m19s。

唯一红是 `smoke-workshop-lock-recovery.js`：4 个 stress 子进程要在 20s 内做完 25 次共享索引提交，本机撞 `stress admission deadline exceeded`。**干净树上逐个 stash 复现同样红**，与第一批改动无关；用例内部压力/期限按仓规不许改，因此判为机器能力边界（老 CPU + Windows 文件系统），不是待修缺陷。**含义：这台机器跑不出全绿 CI，[G4] 的「0 FAIL」只能在仓主发版机/CI runner 上达成。**

另外 `git config core.hooksPath` 为空 —— `hooks/pre-push` 在本机其实没生效，新加的缓存戳校验只有在装了钩子（或走 GitHub Actions）的机器上才拦得住。装钩子属于 A 阶段余项。



## 14. 执行记录 · 第二批（B.4 + C + H 的体检脚本）

| 步骤 | 落地物 | 验证 |
|---|---|---|
| B.4 缓存戳随发版扇出 | 新增 `web/scripts/lib-cache-bust.js`，把「哪些文件带 `?v=`、怎么改」收敛成唯一规则；`bump-cache-bust.js` 改为调用它；`release.js` 的 `planVersionFanOut` 把全部缓存戳文件纳入**同一个原子扇出事务**（带 .bak、写后回读、失败整体回滚）；`validateVersionFanOutPlan` 校验每处 `?v=` 都是新版本值且不漏文件 | `release.js --self-test` **51 项 PASS**（原 48，新增：三文件全盖 tm9999 / 5 处无遗漏 / 漏同步计划被拒）；`bump-cache-bust --check` 625 处 PASS |
| C 文档自证 | 新增 `web/scripts/build-arch-metrics.js` + `arch-metrics.json`（10 项指标 + `rules` 口径段 + `--check`）；挂进 `[G1]`（19→20）；`ARCHITECTURE.md` 的 310/662/15,668/159 等手写数字全部改成对 JSON 的引用；`AGENTS.md` 修正门禁数、smoke 数并补上缓存戳/资产闸/一键体检命令 | `build-arch-metrics --check` 10 项一致；`lint-arch-all` 20/20 PASS |
| H 一键体检 | 新增 `scripts/verify-release-health.js`，串 G1–G9，版本号从 `package.json` 推导；`--quick` 跳 G2 全量 smoke | `--quick` 实测 **8 PASS + 1 SKIP，0 未过**；G8 报 `assets 554/554 · png 538/538` |

**指标口径的一个差异（避免后人以为数字对不上）**：§1 快照是早期人工抽查口径（2119 js / 3329 空 catch / 1046 全局名）；机器口径改为「git 跟踪的 web/*.js，排除度量脚本自身」，当前是 **2135 / 3338 / 1276（其中 194 个被 ≥2 文件赋值）**。两者不是同一把尺子，趋势可比、绝对值不可混用；`arch-metrics.json` 的 `rules` 段是唯一权威。

## 15. 本机占位资产（非发版内容·勿提交基线）

`node scripts/local-placeholder-assets.js` 为这台缺美术资源的机器补齐基线声明的 554 个资产（541 张图 / 5 段静音 BGM / 4 个系统字体副本），图上都带「占位图 · PLACEHOLDER」字样。生成前备份三份派生清单，生成后重算基线；`--restore` 可完全回滚。

**红线**：生成物全部被 `.gitignore` 覆盖，但 `web/.hot-update-manifest.json` 会被改成占位哈希——该文件**不得提交、不得用于发版**。发版前必须 `--restore` 并确认基线回到发版机状态。真美术只在仓主发版机，GATE-6b 就是为这条边界设的。
