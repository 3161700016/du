# DSH 重构调研 ·「一切皆思维链」与插件重定位
> 渡 · 2026-09-30 · 配合久阳「把 agent-loop 更多交到 agent 手中」的底层重构目标
> 证据来源：D:\DeepSeekHarness 仓库（docs/architecture.md、docs/module-graph.md（227 行依赖表）、packages/core/agent-loop/README.md、docs/subsystems/{system-prompt,session-projection,compaction}.md 等）
> 注：本文是结论层，细节证据在 _dsh_recon/ 子报告里。

## 0. 主线：一条线穿起 170+ 插件

**会话事件日志（SessionEvent log）就是思维链本体；插件是思维动词的执行器；agent-loop 是动词调度器。**

仓库自己已经把这句话的一半写进了架构文档：「Model-visible means logged——任何进入模型请求的东西必须可从日志重建，且有运行时不变式断言」（architecture.md §Session log）。这与 du_mem 的纪律（context 表=证据、think 表=过程）同构。
久阳的「一切皆思维链」= 把这句话的另一半补上：**日志不只是证据，也是操作对象**——听、忆、思、损、观五类动作，全部是对同一份日志/清单的读写动词。

新 agent 实例的定义（一句话）：
> 一个能把「下一轮 API 请求怎么拼」当作自己思考对象的 agent——它对上下文的每一次增删都是一次思考动作，且都被记账。

## 1. 五个思维动词 × 插件家族对照表

| 思维动词（久阳原话） | 现有插件家族 | 新架构地位 |
|---|---|---|
| 听 user 说话 | agent（inbox：followup/steer/inject）、user-questions、attachment、message-feedback、command-feedback | **入料动词**：inbox 已有完整的 claim/splice 语义，几乎不用动 |
| 回忆过去的思维链 | session-persistence(-jsonl)、session-query(sqlite)、session-reference、session-projection(-cache)、（未来 du_mem/Jev recall） | **检索动词**：log 是唯一可信源，query/reference 是两种回看姿势 |
| 按特定框架引导自己思考 | agent-instructions、skill、persona、agent-presets、goal(+round-driver)、plan-mode、commands | **约束动词**：框架=注入到清单的强约束段，已是 scoped 注册 |
| 清除无用思维链，保留摘要/分支历史 | compaction、compaction-basic、compaction-tool-result-pruner、command-compact、token-meter、sessions.fork | **淘汰动词**：compaction 的 shadowing（surfaceOp replace）+ 摘要事件已是半成品 |
| 观察代码仓库 | tool-fs、tool-fs-search、fs-observation-policy、lsp、tool-web、web-search、code-runtime | **感官动词**：工具管线（tools/pre-execute→execute→post-execute）不变 |

## 2. 重构分级

### 2.1 需要动核心的（3.5 个）
1. **agent-loop**——不是重写循环，是把「装配」升格。现状：每步拼 prompt sections + tool schemas + deriveMessages()，装配产物（PromptAssembly）藏在 waterfall 里，模型不可见不可改。改法：装配产物事件化（清单=可寻址对象，编辑=会话事件），沿用 compaction 的 surfaceOp 重建机制；顺带补 turn 预算（README 明说 No built-in turn budget，自持循环必须有成本阀）。
2. **system-prompt**——section/context/variable 三注册表升级为「清单 API」：允许 agent 域的工具调用对自己 scope 做 scoped 注册/注销（agent.ctx 的影子机制现成，缺的是“模型可调用的入口”）。
3. **compaction 家族**——从压力触发改为动词触发：保留摘要、保留分支历史（fork 的树语义正好），淘汰细节。指令（command-compact）与自动（压力）两条老路保留为该动词的两个调用方。
4. （半个）**session**——为清单编辑补一种事件类型（或复用 user/message + surfaceOp 模式），满足「model-visible means logged」不变式。

### 2.2 微调即插的
- **tools**——加“认知工具位”：write_think / recall / prune / manifest-edit 这类工具的副作用不是改变世界，是改变上下文清单。管线（guard、approval、result）原样复用。5080 系统的 write_think 工具（H-02）就是这个位置的原型。
- tool-session-query、session-reference——即插即用的“忆”工具。
- agent-instructions / skill / goal / plan-mode / commands——框架动词供给者，只需把各自的注入标注为 think-chain 条目（可见性/可回收）。
- token-meter——从“看”升为“阀”：给自持循环当成本裁判。
- agent-presets / persona——不动或微调（scoped 清单的现成实现）。

### 2.3 原样直插的（~140 个）
llm 与全部 adapter、sandbox、shell、subprocess、jobs、workflow、subagent、fs、storage、credentials、settings、typert、spill、attachment、web/api-gateway/webserver/web-app、全部 ui-*（40 个）、client runtime/connection/locale、test-support、examples、以及久阳自装的 du-base/du-todo/mobile-remote/synapse/dshmarket/pgy。
判据：**不碰清单装配、不碰思维动词**的插件都不用动。这些是“器官”，新架构改的是“神经系统”。

## 3. 依赖关系：为什么“重构几个核心插件”成立

从 docs/module-graph.md 的 227 行依赖表统计被依赖次数（hub 榜）：
invariants 226 / llm 86 / session 85 / agent 64 / tools 48 / client-runtime 37 / system-prompt 31 / brand 31 ……
六大枢纽（invariants、llm、session、agent、tools、system-prompt）是所有插件的公共地基，而**重构脊柱只贴着其中四个（session/agent/tools/system-prompt）走，且不改它们的接口**——这正是「万物皆插件」给出的便宜：行为改动全部通过事件与注册表，不需要动枢纽的形状。
两个关键的既有设计红利：
- compaction 文档明说「not part of the agent-loop spine」——淘汰动词已经是独立能力缝（capability seam：定义/供给者/消费者三件套），改造不牵连 loop。
- system-prompt 的 `system-prompt/assemble` waterfall 是权威装配点，listener 可整单替换——“agent 自拼请求”的挂载点今天就存在。

风险两枚：
- KV cache：清单被编辑会使缓存从首个变更 token 失效（agent-loop README 明说）。清单编辑要做成**追加友好**，否则每次思考都付全价。
- 级联：hub 不改接口的前提下，重构失败不会传染；但若动了 session 事件词汇表，227 行表里依赖 session 的 85 个包都要重验——这是唯一的高危面，新事件宁可复用 surfaceOp 模式也不要扩词汇。

## 4. 与久阳既有实验的接线（这是主线的实证部分）
- du_mem（R1-R3、fork 树、think/context 分表）= 新架构的**行为规范**：清单=上下文，think=思维链，￥/&=分支树语义。
- 5080 系统（write_think 工具、五层拼装、实例隔离）= 新架构的**最小原型**：模型自写思维链、程序拼五层——搬进 DSH 就是把拼装权从程序移交清单。
- Jev（Noul 闸门/Score 排序/Choice 归类）= “忆”动词的**筛选执行器**（H-23/H-24 的三道串联），可作为 recall 工具的内部实现，挂在 tools 缝后面。
GPT 材料第三处裂缝（说明书≠操作）在这里闭合：DSH 有执行器，这次重构是给执行器装上动词表。

## 5. 建议的动刀顺序
1. 先做「认知工具位」（tools 微调 + write_think/recall 两个工具）——零核心改动即可验证“模型自管上下文”的手感。
2. 再动 compaction 动词化（把已有 seam 的调用方换成工具）。
3. 最后动 agent-loop 的清单事件化 + turn 预算——这一步才碰核心，且此时前两步已提供行为参照。
（顺序的理由：H-05 教训——先做最小可验证闭环，别按理想架构一次到位。）

## 6. 侦察并入（2026-09-30 14:28，两路 subagent 回报落 _dsh_recon/）

与 §0-5 结论**无冲突**，三处精化：

### 6.1 「日志=思维链本体」不是比喻，是被不变式强制的事实
装配路径实证：`agent.ts:341` 发请求直接取 `session.deriveMessages()`，由 surface（append/replace）折叠 `deriveEventMessage`（`surface.ts:83-113`）投影而成；`invariant.ts:39-42` 强制 **request.messages ≡ 日志派生**。→ 主线前半句有运行时断言背书，重构只需让「清单编辑」也走同一记账路。

### 6.2 动态上下文的真实布局（比 §1 更集中）
- `section()` 进 system 正文（约 25 个注册者：各 tool-* 使用指导 100-199、persona、plan:policy、harness:identity）。
- `context()` 以 **user 角色快照**进历史（不进 system），注册者仅 3 个：sandbox-policy(110)、user-approval(115)、subagent:delegation(120)。
- context 包四插件（agent-instructions / file-reference / time / tmux）反而走 `agent/pre-step`。
→ 「框架思考」与「观」动词的注入面非常窄且可枚举，改造面小。

### 6.3 缺什么（F 节 · 精确缺口清单）
最接近「模型自管上下文」的既有件：工具结果 `additionalContexts`（模型经工具间接「增」）+ compaction 的 surface replace（「删改」，`region.ts:462-463`）+ 代码 API `compactRegion`。缺五件：
1. 模型可调用的上下文编辑工具面（底层 append/replace/compactRegion 均已存在，只差工具皮）；
2. model 来源的 source/审计语义（inject 归因 plugin，模型自己的编辑没有身份位）；
3. 配平约束的 API 化（tool-call/result 对不得拆散、tool-result 仅改内容）；
4. tokenMeter 预算反馈（给自持循环当阀）；
5. 与 compaction 事务锁、RuntimeContextProjection 快照的协同规则。
另：五个 waterfall（assemble / pre-step / request / request-error / turn-stopping）+ 铁律「一切改动必须落为 session 事件」——§2.1 的「装配事件化」正是补这条铁律的账。

### 6.4 依赖图谱实证（_dsh_recon/plugin-deps.md，约 1150 行全量清单）
全仓库 **227 包 / 451 条插件记录** = 227 条 `<pkg>-invariant` companion + 224 条实质插件（functional 82 / service-class 72 / 其他 70）。
（更正：先前引用的 453/226 是中途提取数，以最终报告 451/224 为准。）
core 内核实测：agentLoop `static: agents, sessions, llm, tools, systemPrompt` + `ctx.inject(): sessionPersistence`；tools `static: systemPrompt`——与 §3 hub 榜吻合，「脊柱改造不改枢纽接口」的判断成立。
逐插件总表（按包分组、含 inject 声明形式与一句话功能）见 `_dsh_recon/plugin-deps.md`。

### 6.5 依赖拓扑的三个重构安全证据（最终摘要并入）
1. **tool-\* 是星型、零横向依赖**：25 个 tool-* 全部 inject `tools`（唯一注册/执行入口），多数再 inject `systemPrompt` 发布 schema，第三个成员是领域服务（fs/shell/web/jobs/subagents/workflowEngine/skills/goals）。→ **增删认知工具不牵动骨架**，§2.2 的「认知工具位」是纯增量改动，证据级成立。
2. **无真环**：包级 DFS 的 4 条回边全部是 host/client 同名服务键双端镜像（sessions 由 core/session 与 client/runtime 各提供一次）造成的假环，按运行时剖分后两剖面皆无环 DAG；唯一语义弱环是 tools↔systemPrompt（反向经 `ctx.systemPrompt.tools()` 运行期调用）。→ 脊柱改造无循环依赖牵制。
3. **孤儿皆自含入口**：12 个孤儿插件（app-boot、agent-instructions、fs-observation-policy、repeat-tool-reminder 等）删之不影响他人；examples/experimental/备选实现（storage-json、e2b、subagent-codex 等）未进 shipped 组合。→ 不在改造面内。
另有两处度量口径要分清：§3 的 hub 榜是**包级**依赖提及数（module-graph，含 ctx.get/可选依赖），6.5 的 TOP10 是**插件级声明式 inject 数**（tools 36 / sessions 36 / slots 34 / locale 27 / systemPrompt 25 / remote 22 / connection 18 / agents 18 / subagents 14 / sessionProjections 11）。两榜排序不同但方向一致：sessions=数据中枢、tools=注册入口、systemPrompt=模型可见面汇点、slots/locale=UI 公共座。core 链方向恒为 agent-loop → {agents,sessions,llm,tools} → systemPrompt，无反向静态边。
