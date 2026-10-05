# DeepSeek Harness：一次模型请求的提示词/上下文拼装（agent-loop 数据流侦察）

> 侦察时间：2026-09-30 14:13 (+08:00)。只读仓库 `D:\DeepSeekHarness`，未做任何修改。
> 路径均相对 `D:\DeepSeekHarness\`（下文用 `<repo>\` 缩写）。所有行号以本次读取为准。

---

## 0. 一句话总览

每一轮 step 的请求 = **system**（`systemPrompt.assemble()` 渲染出的 sections）+ **tools**（`systemPrompt.tools()` 收集的 schema）+ **messages**（`session.deriveMessages()`，即 session 事件日志的 surface 投影）。请求 messages 与日志派生结果**强制相等**（请求重构不变式），所以"决定下一轮上下文放什么"实际等价于"在请求前往 session 日志/surface 里写什么"。

核心调用链（`<repo>\packages\core\agent-loop\src\agent.ts`）：

```
turn()  →  preStep()  →  step()
  preStep: inbox.claim → systemPrompt.assemble(assembleContextFor)     (agent.ts:229-230)
           → renderContextSections/joinContextSections → runtimeContext.project(...)  (agent.ts:232-233)
           → 'agent/pre-step' waterfall 决定 enter/reject                (agent.ts:234-242)
  turn():  decision.messages 逐条 session.append('user/message', {surfaceOp:'append'}) (agent.ts:282-284)
  step():  renderPrompt(assembly) → system                              (agent.ts:337)
           → buildRequest(..., this.session.deriveMessages(), ...)       (agent.ts:340-341)
           → 'agent/request' waterfall → llm.prepareCall → request/header 事件 (agent.ts:457-502)
           → 流式回放 assistant/chunk、assistant/message                    (agent.ts:348-409)
           → executeToolCalls → tool/call、tool/result 事件                 (agent.ts:412-418)
```

---

## A. messages 从哪来：session 事件日志 → 消息投影

### A.1 请求里的 messages 是日志的纯派生

- `step()` 发请求时传入的消息就是 `this.session.deriveMessages()`：
  `<repo>\packages\core\agent-loop\src\agent.ts:340-342`（`buildRequest(turn, step, assembly.tools, system, this.session.deriveMessages(), signal)`）。
- **没有第二份消息缓冲**。请求重构不变式强制 `request.messages` 与派生结果 JSON 相等：
  `<repo>\packages\core\agent-loop\src\invariant.ts:39-42`（`const expected = session.deriveMessages(); if (JSON.stringify(options.messages) !== JSON.stringify(expected)) fail('... log-reconstruction desync')`），并在 `:35-52` 校验 `request/header` 折叠出的 system/tools 也与请求一致。

### A.2 事件日志 → 派生的两层

1. **surface（有序消息面）**：只有"消息型事件"能进 surface，且必须携带 `surfaceOp` 标记（`append` 或 `replace`）。
   - 事件类型与 surface 资格：`<repo>\packages\core\session\src\types.ts:257-301`（`user/message`、`assistant/message`、`tool/call`、`tool/result` 等）、`:347-349`（SurfaceEventType）；`tool/call` 是 log-only，不派生消息（`types.ts:278-283`）。
   - surface 折叠规则：`<repo>\packages\core\session\src\surface.ts:184-259`（校验）、`:331-361`（append/replace 提交）；`replace` 会把被遮蔽节点从派生历史中删除（`<repo>\packages\core\session\src\index.ts:710-715` 的注释："a compaction `replace` deletes the shadowed nodes from the derivation"）。
2. **逐节点投影**：`deriveEventMessage()` 是"THE per-node projection rule"：
   `<repo>\packages\core\session\src\surface.ts:83-113` —— `user/message` 原样透传（`:96-98`，明确禁止再包 `<context>` 信封，framing 由生产者烘进 content）、`assistant/message`（空 content 返回 null，`:99-105`）、`tool/result` 返回其 `message`（`:106-108`）、其余（turn/step 边界、chunk、request/header）返回 null。
   `Session.deriveMessages()` 把它折在 surface 节点上并缓存（每节点投影一次，`replace` 后按 `replaceGeneration` 重建）：
   `<repo>\packages\core\session\src\index.ts:726-747`、缓存字段 `:701-706`。

### A.3 消息是怎么进日志的

- 用户输入/注入上下文先入 **inbox**（`<repo>\packages\core\agent\src\inbox.ts:25-96`，目标 `next-turn` / `next-step`），在 pre-step 被 `claim`（`agent.ts:229`），随后在 step 开始时逐条落盘为 `user/message` surface 事件：`agent.ts:282-284`（`session.append('user/message', message, { surfaceOp: 'append' })`）。
- 工具结果：`tool-calls.ts` 的 `appendToolCall`/`appendToolResult` 落 `tool/call` 与 `tool/result` 事件（`<repo>\packages\core\agent-loop\src\tool-calls.ts:262-288`），`tool/result` 用 `sourceEventSeqs: [callSeq]` 关联调用。
- assistant 消息：`assistant/chunk` 流水 + 汇总后的 `assistant/message`（`agent.ts:348-409`）。

### A.4 `runtime-context.ts` 的 `project(...)` 语义

`projection.project(current, sections)`（问题里的 `project('next', sections)`；签名见 `<repo>\packages\core\agent-loop\src\runtime-context.ts:64-75`）= **"把下一拍的动态运行时上下文投影成一条 durable 的 user 角色快照消息，仅在内容与上次保留的快照不同（或上次快照被 surface 替换删除）时才产生候选"**：

- 输入：`current` = 本次装配的全部 dynamic context 拼接文本（`joinContextSections`，前缀 "Current runtime context. This snapshot supersedes earlier runtime-context snapshots."，`<repo>\packages\core\system-prompt\src\index.ts:236-240`）；`sections` = 带名字的分节（供 UI 归因）。
- 输出：`UserMessage | undefined`（undefined = 无需更新）。来源标记 `{kind:'plugin', plugin:'@deepseek-ai/dsh-system-prompt', form:'snapshot', sections}`（`runtime-context.ts:68-74`）。
- retained 状态机（`runtime-context.ts:25-56`）：重启后从日志恢复（找最后一条仍可见的自有快照 `:36-44`）；新快照提交后更新；若该快照被 `replace` 型 surface 事件遮蔽（如 compaction）则置 null，下次重新发射（`loop.spec.ts:413-446` 验证"compaction 吃掉快照后重发"）；全部 context 清空时发射固定清除标记 `'Current runtime context: none...'`（`runtime-context.ts:13`，`loop.spec.ts:397-408`）。
- 该候选消息由 `preStep` 附加在 claimed 消息尾部：`agent.ts:232-238`（`[...claimed, context]`），随其余 `user/message` 一起落盘 → 下一轮 `deriveMessages()` 自然包含它。

---

## B. system-prompt 的 section / context 两个 API

### B.1 语义区别（`<repo>\packages\core\system-prompt\src\index.ts`）

| | `section()`（PromptSection，`:52-75`） | `context()`（PromptContext，`:77-85`） |
|---|---|---|
| 落点 | **system 提示正文**（`request.system`） | **动态运行时上下文快照**，以 **user 角色消息**进历史（经 A.4 的 RuntimeContextProjection），不进 system |
| 渲染 | `renderPrompt()` 按 order 升序拼接 + `{{variable}}` 插值（`:212-217`） | `renderContextSections()`/`joinContextSections()`（`:224-255`），拼成 "Current runtime context…" 快照 |
| 特性 | 支持 `complete: true` 独占整个 system prompt（`:73-74`，装配后强制恢复为唯一 section `:505-541`） | 空文本不贡献（`:254`）；`suppressRuntimeContext()` 可整体压制（`:415-421`，`:470-471`） |
| 重名 | 同层重复注册抛错，scoped 同名 shadow 全局（`:316-325`、`:484-485`） | 同上 |

两个 API 都注册进 `ScopedLayers`（agent 作用域可覆盖全局），每次注册发 `system-prompt/change`。装配入口 `assemble()`（`:467-542`）：变量求值 → sections/contexts 解析 → tool schemas 收集排序（`orderTools`，配置 `toolOrder` `:164-178`）→ 跑 **`system-prompt/assemble` waterfall**（`:532-535`，可整体改写/短路，见 `loop.spec.ts:341-355` 无 system 逃生阀）。另有 `variable()`（`:446-455`）与 `tools()`（`:430-436`）注册器。

### B.2 谁在注册（仓库 src 中全部调用方）

**`section()`（静态/半静态指导文本，约定 order：-100 harness 身份、0 persona、100–199 工具指导）：**

| 注册方 | name / order | 证据 |
|---|---|---|
| system-prompt 自身（config） | `harness:identity` -100、`deployment:persona` 0 | `system-prompt\src\index.ts:357-369` |
| boot\app-boot | harness 源码区段 -99 | `app-boot\src\index.ts:818-825` |
| bundle\web-app | `app:web-surface` -98 | `web-app\src\index.ts:237-241` |
| preset\persona | `deployment:persona`（覆盖） | `persona\src\index.ts:61` |
| plan\plan-mode | `plan:policy` 50 | `plan-mode\src\index.ts:243` |
| experimental\tool-agent-team | `team:policy` 60 | `tool-agent-team\src\index.ts:164` |
| context\file-reference-local | `context:file-reference` 99（仅当 read 工具可见） | `file-reference-local\src\index.ts:69-75` |
| fs\tool-fs | `tool:read` 100 / `tool:write` 101 / `tool:edit` 102 | `read.ts:70`、`write.ts:63`、`edit.ts:77` |
| fs\tool-fs-search | `tool:glob` 103 / `tool:grep` 104 | `glob.ts:301`、`grep.ts:276` |
| shell\tool-bash / tool-pwsh | `tool:bash` 105 / `tool:pwsh` 105 | `tool-bash\src\index.ts:236`、`tool-pwsh\src\index.ts:245` |
| jobs\tool-jobs | `tool:jobs` 106 | `tool-jobs\src\index.ts:263` |
| terminal\tool-terminal | `tool:pty` 106 | `tool-terminal\src\index.ts:156` |
| web\tool-web | `tool:web_search` 110 / `tool:web_fetch` 111 | `search.ts:316`、`fetch.ts:430` |
| lsp\tool-lsp | `tool:lsp` 112 | `tool-lsp\src\index.ts:104` |
| session-query\tool-session-query | `tool:session-query` 113 | `tool-session-query\src\index.ts:60` |
| goal\tool-goal | `tool:goal` 114 | `tool-goal\src\index.ts:189` |
| extensions\tool-cordis | `tool:cordis` 115 | `tool-cordis\src\index.ts:36` |
| workflow\tool-workflow / tool-ralph | 115 / 116 | `tool-workflow\src\index.ts:212`、`tool-ralph\src\index.ts:407` |
| subagent\tool-subagent / tool-subagent-report | `tool:<name>` / `tool:report` | `tool-subagent\src\index.ts:468`、`tool-subagent-report\src\index.ts:54` |
| subagent\subagent-in-process-driver | `tool:<structured-output>` 190 | `structured.ts:99` |
| client\ui-deliverables | `ui:deliverable-file-references` 190 | `ui-deliverables\src\index.ts:23` |
| core\tools（code 模式） | `tools:code-only`（COLLAPSE_SECTION_ORDER）、`tools:sdk` 150 | `core\tools\src\index.ts:832-836`、`:855-892`、`:968-969` |
| subagent\subagent（子 agent persona） | `deployment:persona` 0 | `child-agent.ts:170-172` |

**`context()`（动态运行时上下文，进 user 角色快照）：**

| 注册方 | name / order | 证据 |
|---|---|---|
| sandbox\sandbox-policy | `sandbox:policy` 110 | `sandbox-policy\src\index.ts:112-120` |
| interaction\user-approval | `approval:policy` 115 | `user-approval\src\index.ts:204-212` |
| subagent\subagent（子 agent） | `subagent:delegation` 120 | `child-agent.ts:169` |
| （测试/示例）loop.spec、system-prompt.spec、persona.spec、agent-spine-demo 等 | `policy` 等 | 如 `core\agent-loop\tests\loop.spec.ts:367` |

**`variable()`**：agent-loop 注册 `provider`/`model`/`cwd`（`core\agent-loop\src\index.ts:351-353`）；model-selection 在 `system-prompt/assemble` 里改写 `provider`/`model` 变量（`core\agent\src\model-selection.ts:40-53`）。

> 注意：`packages\context\` 下的 agent-instructions、time-context、tmux-context、session-reference **不用** `systemPrompt.context()`，而是走 `agent/pre-step` + 直接落 `user/message`（见 C/E），因为它们的输出需要 durable、可归因、可被 compaction 遮蔽。

---

## C. `agent.inject()` 机制与契约

### C.1 机制

- 定义：`inject(message) = send(message, 'next-step', false)` —— 入队到 **next-step inbox、不唤醒驱动**（`core\agent-loop\src\agent.ts:130-132`；接口契约 `core\agent\src\runtime-types.ts:135-143`）。对比：`steer()` = (`'next-step'`, 唤醒)、`followup()` = (`'next-turn'`, 唤醒)（`agent.ts:122-128`）。
- **user-role 注入**：注入物是一条 `UserMessage`，最终以 `user/message` 事件、`source.kind: 'plugin'` 进入 surface（`core\session\src\types.ts:257-264`："a synthetic `agent.inject()` context (file-change notices, subdir AGENTS.md, skill content, cron notifications, …)"），投影时 **content 原样透传、不加 `<context source=…>` 信封**（`surface.ts:88-98`；`loop.spec.ts:664-667、681-683` 断言请求文本无 `<context source=`）。
- **预步（pre-step）消费**：每 step 由 `inbox.claim(target, turn)` 取批（`agent.ts:229`），经 `agent/pre-step` waterfall 后逐条 `session.append('user/message')` 落盘（`agent.ts:282-284`）。因此"进哪个请求"由**最近的下一次 claim** 决定。

### C.2 行为契约（由 tests 定义）

1. **idle 时 inject 只暂存、不开 turn**：记 `agent/inbox/spliced` 日志事件，随后的唤醒把内容带进请求（`core\agent-loop\tests\loop.spec.ts:640-667`）。
2. **错过即错过**：pre-step 已 claim 的批次之后才 inject，会错过该请求（`runtime-types.ts:139-140`："It may miss a request whose pre-step already claimed its batch"）。
3. **延迟注入（工具执行期间）**：工具体里的 inject 不能拆开 assistant tool-call 与其 tool-result —— 消息停在 next-step 队列，待 `tool/result` 落盘后的下一个 step 边界才进入，且排在结果之后（`loop.spec.ts:686-739`，断言 `result.seq < contexts[0].seq` 且请求中位于 tool-result 之后）。
4. **内容必须 lossless JSON**：`createUserMessage`/注入路径对非 JSON 值同步抛 `'agent context must be losslessly JSON-serializable'`（`loop.spec.ts:741-764`、`tests\agent.spec.ts:96`）。
5. **归因保留**：`source` 原样持久化（`loop.spec.ts:669-684`），供 UI/重放/插件识别（time-context 靠 `source.plugin === name` 找自己的注入，`time-context\src\index.ts:87-96`）。
6. **取消丢弃**：`cancel()` 默认清空 inbox（含未消费的注入），`keepInbox` 例外（`agent.ts:134-140`、`runtime-types.ts:78-84`）。
7. **steering 差异**：steer 唤醒驱动、最近 step 边界消费；pre-step 被 reject 时 steering 停留 inbox 等下次唤醒（`runtime-types.ts:126-133`、`loop.spec.ts:612-638`）。
8. **session-start 播种**：`agent/session-start` 扩展点的官方用途就是 `agent.inject()` 播种模型可见上下文（`runtime-types.ts:206-217`）。

**调用方举例**：hooks-claude-code / hooks-codex（session-start 注入 hook context，`hooks-claude-code\src\index.ts:210,287`、`hooks-codex\src\index.ts:192`）、plan-mode 叙述（`plan-mode\src\index.ts:480`）、user-approval（`user-approval\src\index.ts:230`）、agent-team mailbox（`experimental\agent-team\src\mailbox.ts:252`）、cordis-host-runner（`cordis-host-runner\src\index.ts:1153`）。

---

## D. compaction：怎么工作、何时触发、谁触发

### D.1 能力面（`<repo>\packages\compaction\compaction\src\index.ts`）

`ctx.compaction` 是抽象服务 `CompactionEngine`（`:96-170`），三个入口：
- `compactIfNeeded(agent, 'pressure' | 'context-overflow', signal)`（`:113-117`）——自动策略；
- `compactNow(agent, signal, sourceCommandId?)`（`:139-143`）——显式/空闲压缩（内部 `agent.runMaintenance`）；
- `compactRegion(start, end, agent, signal?)`（`:164-169`）——强制压缩一个 surface 区间（边界必须 tool-call/result 配平，`tool-pairing.ts` 导出 `toolPairingBalancedBefore/After`）。

### D.2 压缩动作本体（compaction-basic）

`<repo>\packages\compaction\compaction-basic\src\region.ts`：
- 先落 `compaction/start` durable 锁（`:189`）→ 调 `summarize()`（唯一子类钩子，`compaction-basic\src\index.ts:236-246`；默认 `summarizeWithLlm` 复用会话自身 system/tools/messages 前缀做一次性 `ctx.llm.stream()`，保 KV cache，`summarizer.ts:111-171`）→ 落 `compaction/summary`（`region.ts:447`）→ 关键一步：**用一条替换 user 消息遮蔽被选区间**：
  `session.append('user/message', checkpointMessage, { surfaceOp: { op: 'replace', start, end } })`（`region.ts:462-463`），source 为 `compactCheckpointSource(compactionId, sourceCommandId)`（`region.ts:359-371`、`compaction\src\checkpoint.ts:33-50`）→ `compaction/end`（`region.ts:215-223`）。
  因为 `deriveMessages()` 服从 surface fold（A.2），被遮蔽节点自动从下一轮请求消失 —— **compaction 不改请求组装代码，只改日志 surface**。
- 区间选择 `selectCompactableRange` 保留最近 `retainTokens` 尾巴、两端配平（`region.ts:95-118`、`:328-332`）。

### D.3 触发时机与触发者（compaction-basic，`auto: true` 时注册，`src\index.ts:129`）

1. **步边界压力（pressure）**：`agent/pre-step` 监听器在每个模型调用前 `compactIfNeeded(agent, 'pressure')`（`src\index.ts:147-165`）。判据：`ctx.tokenMeter.measure(agent.session)` 对 `thresholdTokens = thresholdRatio × contextWindow`（`:293-312`），未超阈值直接返回 null。失败只 warn 不阻塞 turn（`:155-162`）。
2. **上下文溢出恢复（context-overflow）**：`agent/request-error` 监听器在 `failure.code === CONTEXT_WINDOW_EXCEEDED` 时压缩并返回 `{kind:'retry'}` 重试同一 step（`:179-223`），`maxOverflowRetries` 限次，成功 assistant/message 后重置（`:173-177`）。
3. **人类命令 `/compact`**：`command-compact` 注册命令 → `ctx.compaction.compactNow(...)`（`command-compact\src\index.ts:58-78,100-106`）；要求 agent idle（busy/cancelled/changed/summary/commit/persistence 六类失败码，`:23-55`）。
4. **编程强制**：任意代码调 `compactRegion(start, end)`。

### D.4 配套：无模型预剪（compaction-tool-result-pruner）

`ToolResultPruner.pruneSession()`：把超长 `tool/result` 内容用头/尾保留 + `[... tool result middle pruned ...]` 标记截断，然后以 `tool/result` 的 `surfaceOp:{op:'replace',start:seq,end:seq}` 覆盖单节点（`compaction-tool-result-pruner\src\index.ts:136-171`、`config.ts:7`）。compaction-basic 在 pressure/overflow 两路都先跑它再复测（`compaction-basic\src\index.ts:281-312`）。surface 层对 tool/result replace 有严格限制：只能改内容、恰好覆盖一个当前节点（`core\session\src\surface.ts:295-315`）。

**总结**：压缩由"策略插件（compaction-basic 自动）、人类命令（/compact）、或任意代码（compactRegion）"触发；agent-loop 本身完全不知道 compaction 的存在。

---

## E. 「下一轮上下文放什么」的权力在谁手里

**底座是硬拼的，但每个拼接点都留了可编程钩子。** 不可绕过的一条铁律：请求 messages ≡ `session.deriveMessages()`（`invariant.ts:39-42`），所以一切"改上下文"的权力都收窄为"在 step 边界前往 session 日志/surface 写什么"。

可编程点全清单（按数据流顺序）：

1. **system-prompt 注册表**：`section()` / `context()` / `variable()` / `tools()` / `suppressRuntimeContext()`（`system-prompt\src\index.ts:381-455`），scoped shadow（agent/preset 可覆盖全局，`:484-485`），`complete: true` 可独占 system（`:505-541`），config 层面 `persona`/`toolOrder`/`includeRuntimeContext`/`includeHarnessIdentity`（`:186-202`）。
2. **`system-prompt/assemble` waterfall**（`system-prompt\src\index.ts:31-31,532-535`）：权威改写整个 assembly（sections/contexts/tools/variables），可短路成无 system 请求（`loop.spec.ts:341-355`）；model-selection 用它换 provider/model 变量（`model-selection.ts:40-53`）。
3. **`agent/pre-step` waterfall**（`runtime-types.ts:231`）——**最强的"下一轮放什么"钩子**：可 reject 整步、可替换进入本步的 user 消息批。挂载者：time-context（追加时间读数，`time-context\src\index.ts:170-208`）、tmux-context（前置 tmux 状态，`tmux-context\src\index.ts:218-246`）、session-reference（把 @session 提及展开成快照插在引用后，`session-reference\src\index.ts:106-113,124-139`）、agent-instructions（AGENTS.md 基线折叠进批次，`agent-instructions\src\index.ts:322-348`）、compaction-basic（pressure，见 D.3）。
4. **`agent/request` waterfall**（`runtime-types.ts:244`）：替换 provider/model/reasoningEffort/maxTokens 等调用配置（`agent.ts:457-464`、`model-selection.ts:54-70`）；**`agent/request-error`**（`runtime-types.ts:260`）决定 retry（compaction overflow 恢复）；**`agent/turn-stopping`**（`runtime-types.ts:261-278`）可在收尾时 steer 再来一步（/loop 模式，`loop.spec.ts:766-779`）。
5. **运行时注入 API**：`agent.inject()/steer()/followup()`（C）。
6. **工具结果的上下文权**：`ToolExecutionResult.additionalContexts: UserMessage[]` 与 `concludesTurn?: true`（`core\tools\src\index.ts:556-580`）；scheduler 把 additionalContexts 送入 next-step inbox（`tool-calls.ts:156`、`agent.ts:414-417`）；post 策略也能附（`PostToolDecision`，`tools\src\index.ts:597-600`）。工具管线水位线：`tools/execute`（pre/around/post）、`tools/code-dispatch-log`（`tools\src\index.ts:144-189`）。
7. **surface replace**：任何插件可 `session.append(..., {surfaceOp:{op:'replace',start,end}})` 重写历史区间（compaction 的实现方式；tool-result rewrite 的专用限制 `surface.ts:295-315`）。
8. **compaction 策略**：`CompactionEngine` 子类化（trigger 阈值、保留策略、`summarize()` 钩子，`compaction-basic\src\index.ts:99-101,236-246`）、toolResultPruner 配置、per-model policy（`modelPolicies`，`config.ts:82-93`）。
9. **工具可见性**：`tools.register()/restrict()/presentAs()`（`tools\src\index.ts:1037,946-974`）决定模型能看到/调用什么。
10. **设置/配置**：`maxParallelToolCalls`（`agent-loop\src\index.ts:236-252`）、AgentOptions（provider/model/maxTokens）、launcher 身份（`CONFIGURED_AGENT_IDENTITIES_KEY`，`agent-loop\src\index.ts:211`）。

**不在模型手里**：以上全部是宿主/插件侧 API；模型无法直接调用任何"编辑我的上下文"的接口（见 F）。

---

## F. 若想让模型自己增删下一轮上下文：最接近的接口与缺口

### F.1 现有最接近的概念

1. **工具结果的 `additionalContexts`**（`tools\src\index.ts:563,575`；消费链 `tool-calls.ts:156` → `agent.ts:416` `inbox.splice('next-step', ...)`）：模型调用工具 → 工具产出 user 角色上下文 → 下一步进入请求。这是**模型可间接驱动的"增"**，但内容由工具代码构造、只能加不能删、固定进 next-step。
2. **`agent.inject()`**（C）：同样的"增"，但供插件使用；模型没有对应物。
3. **surface `replace`**（`surface.ts:331-361`）：compaction 证明"删/改历史"在架构上是一等操作（`region.ts:462-463`），且 deriveMessages/请求重构自动一致 —— 但只有宿主代码能发起，没有模型可调用的工具面包装（`/compact` 只是人类命令，`command-compact\src\index.ts`）。
4. **`agent/pre-step` 替换批次**：能重写"即将进入的消息"，但同样是宿主钩子，非模型驱动。

### F.2 缺什么

1. **模型面的上下文编辑工具**：一个如 `update_context` / `pin` / `forget` / `compact_memory` 的 ToolDefinition，把增/删/替换映射到 `session.append('user/message', …, {surfaceOp:'append'|'replace'})`。底层 API 全部存在（append/replace、compactRegion、pruner），缺的只是"模型可调用"这层封装 + 输出契约。
2. **来源与信任语义**：`UserMessage.source` 现有 'user' | 'plugin' | 'agent-instructions' | compaction checkpoint 等（`core\session\src\types.ts:257-264`、`compaction\src\checkpoint.ts:45-50`），缺"由模型自编辑"的 source kind 及其审计/回放语义；invariant 侧天然兼容（只要落日志即可）。
3. **配平与安全约束的 API 化**：replace 必须不拆散 assistant tool-call / tool-result 对（`region.ts:328-332`、`tool-pairing.ts`），tool/result 只许改内容（`surface.ts:295-315`）。模型工具需要包一层同样的校验，目前这些是 compaction 内部函数，未作为通用 API 暴露。
4. **预算可见性**：`ctx.tokenMeter.measure()` 与阈值判断是宿主侧（`compaction-basic\src\index.ts:267,304`）；模型看不到"当前上下文占用多少、哪些段可删"。缺一个只读的 context-budget/可压缩区间工具或工具结果字段。
5. **与快照/压缩状态机的协同**：RuntimeContextProjection 只追踪自己的快照（`runtime-context.ts:25-56`），compaction 有 `compaction/start…end` 事务锁（`compaction\src\types.ts:23-71`）；模型编辑若发生在这些事务外，需要定义冲突/失效规则，目前没有面向模型的事务语义。
6. **（可选）预步级自省**：模型不能在 `agent/pre-step` 处观察/否决自己的消息批次；如需"模型批准自己的上下文"，需要新的交互面（现最接近的是 user-approval 的 `ask` 预派发决策，`tools\src\index.ts:588-591`）。

**结论**：架构已把"上下文 = 可重写的历史（append/replace surface 事件）+ 每步装配（systemPrompt + pre-step）"做成可编程缝（compaction 就是通过同一缝实现的），离"模型自管理上下文"只差一个遵守既有配平/归因约束的模型工具面和预算反馈回路。

---

## 附：关键文件索引

| 主题 | 文件 |
|---|---|
| 循环主体 / 请求组装 | `packages\core\agent-loop\src\agent.ts`（preStep :225-243、step :332-420、buildRequest :426-514） |
| 工厂/生命周期 | `packages\core\agent-loop\src\index.ts`（static inject :297、variable 注册 :351-353） |
| 运行时上下文投影 | `packages\core\agent-loop\src\runtime-context.ts`（project :64-75、retained :25-56） |
| 工具调度 | `packages\core\agent-loop\src\tool-calls.ts`（executeToolCalls :59-101、additionalContexts :156） |
| 请求重构不变式 | `packages\core\agent-loop\src\invariant.ts:39-52` |
| 消息派生 | `packages\core\session\src\index.ts:726-747`、`packages\core\session\src\surface.ts:83-113` |
| 事件类型 | `packages\core\session\src\types.ts:240-337` |
| system-prompt 注册/装配 | `packages\core\system-prompt\src\index.ts`（section :381、context :398、assemble :467、render :212-255） |
| Agent 接口/事件契约 | `packages\core\agent\src\runtime-types.ts`（inject :135-143、pre-step :231、request :244） |
| 工具注册/执行 | `packages\core\tools\src\index.ts`（ToolDefinition :222、Result :556-580、wireSchemas :980） |
| compaction 缝 | `packages\compaction\compaction\src\index.ts`（CompactionEngine :96-170） |
| 压缩实现 | `packages\compaction\compaction-basic\src\index.ts`（触发 :137-224、compactIfNeeded :258）、`...\src\region.ts`（replace 落盘 :462-463） |
| 无模型预剪 | `packages\compaction\compaction-tool-result-pruner\src\index.ts:136-171` |
| /compact 命令 | `packages\compaction\command-compact\src\index.ts:58-78` |
| 上下文注入插件 | `packages\context\{agent-instructions,time-context,tmux-context,session-reference,file-reference-local}\src\index.ts` |
