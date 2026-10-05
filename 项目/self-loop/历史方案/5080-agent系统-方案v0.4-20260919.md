# 5080 端 Agent 系统 · 方案 v0.4（思维链优先·接口预留定稿）

> 起草 2026-09-19 · 起草者：渡（DSH desktop 会话）
> 上游：v0.3（思维链优先）、v0.2（五层结构）、v0.1（架构与分阶段）
> v0.3 → v0.4 的变化：**"思维链"定义改正（不是 CoT/reasoning）**、**明确请求体的可定制边界**、**上下文拼装决策点定为 agent/pre-step**、**默认拼法只预留"顺序叠加"**、**删去 agent-instructions 与 persona**、**新增"与 DSH 的矛盾点"专章**
> 状态：待久阳评审，未动手建

---

## 零、一句话

做一个东西：**agent 把自己所有输出注册成思维链（jsonl 条目）**，标签由 agent 主动打、系统自动补；再由**一个可替换的拼装决策点**决定下一轮把哪些思维链注入回去。默认拼法只有一种：顺序叠加。

---

## 一、思维链是什么（先划清边界）

**思维链 = agent 自主暴露的一条 jsonl 条目，可直接作为记忆或动态上下文使用。**

### 1.1 它不是这几样东西（必须一直分清）

| 不是 | 为什么 |
|---|---|
| **CoT / reasoning / 思考内容** | 那是模型**内部**推理，是否产生取决于思考模式开不开。**思维链与思考模式无关**——开 off 也照样有思维链 |
| **对话消息 / assistant 回复** | 回复是给人看的；思维链是给**下一轮的自己**看的，可以不等同于回复 |
| **会话日志** | 日志是"发生了什么"的客观记录，思维链是 agent **主动写的**主观条目 |
| **系统注入的上下文** | 注入是围绕它的机制之一，不是它本身 |

**推论（本条决定了最小版的形态）**：思维链是**主动产出物**，所以它必须经由一次**工具调用**写入。**"零工具"在这套设定下不成立**；最小版的正确形态是**权限分层的最底层**：

```
第 0 层（必须给）：注册思维链 —— 唯一的基础权限
第 1 层（按纪律解锁）：其余一切工具
```

推理的开与关，都不影响这条路径——因为写入路径完全不经模型推理，只经一次工具调用。

### 1.2 最小版的权限分层（不是"不给工具"）

| 层 | 内容 | 解锁条件（判据可换，机制不变） |
|---|---|---|
| L0 | 注册思维链 | 无条件 |
| L1 | 其他工具 | 网关判据：**每个 tool_call 必须被一条先于它、且带 `意图` 标签、且对象=该工具名的思维链覆盖** |

> ⚠️ 时序（源码已确认）：`agent/pre-step` 跑的时候本步的工具 schema **已经组装完**。所以 L1 的解锁**最快只能在下一轮**生效，不可能同轮解封。

---

## 二、请求体的可定制边界（**v0.4 最重要的一节**）

每次模型请求由三部分构成，**能改的只有头尾**：

| 部分 | 谁产出 | 插件能否替换 |
|---|---|---|
| **头部**：system prompt 文本 | `ctx.systemPrompt.assemble()` | ✅ **可整体接管**——`system-prompt/assemble` 是瀑布，返回的 assembly 即权威 |
| **头部**：工具 schema 列表 | `assembly.tools` | ✅ 可接管（同一个瀑布）＋ `ctx.tools.register/restrict` |
| **中部**：对话历史 | **`session.deriveMessages()`** | ❌ **不可替换**。硬编码在 `ReactLoopAgent.step()` 的请求装配里 |
| **尾部**：本步注入的消息 | `agent/pre-step` 返回的 `decision.messages` | ✅ **可任意决定**：条数、顺序、内容 |

### 2.1 中部为什么动不了

`deriveMessages()` 是**会话日志的投影**（"日志里有什么就发什么"），并且：

- loop 与 `dsh-agent-loop/invariant`、HTTP/持久化回放、前端转录**都以它为准**，改它在语义上是改会话本身
- 请求体是**深冻结**的，`llm/stream` 监听器只能读不能改
- 想缩短它，唯一手段是 **compaction 的 surface `replace`**（改的是日志面，不是请求）

### 2.2 于是"我决定下一轮怎么拼"实际能决定的是什么

| 想做 | 能否 | 怎么做 |
|---|---|---|
| 换掉整个系统提示词（含人格、纪律） | ✅ | `system-prompt/assemble` 瀑布返回自己的 assembly；或 `persona` 置空 + 不注册任何 section |
| 决定这轮注入哪几条思维链、什么顺序 | ✅ | `agent/pre-step` 返回 `{kind:'enter', messages}` |
| 决定工具表（给不给、给哪些） | ✅ | `tools.register/restrict` + 同一瀑布改 `assembly.tools` |
| **这轮只发最近 3 条而不发完整历史** | ❌ 不能直接做 | 只能靠 compaction 重写日志面。**这是一条真实的架构限制，不是接口没留** |
| 注入的内容"用完即弃"、不留历史 | ❌ 不能 | 注入即 `session.append('user/message')`，**永久留在历史里，之后每轮重发** |

### 2.3 与 systemPrompt.context 的分工（两条注入通道，语义不同）

| | `agent/pre-step` 注入 | `systemPrompt.context()` |
|---|---|---|
| 落点 | 历史**尾部**，一条 `user/message` | 也是历史尾部，但由 loop 内部投影 |
| 去重 | **无**——每次都追加 | **有**——值与上次相同则不追加；值不变就不重复 |
| 语义 | "这轮我额外喂你这些" | "当前运行时事实" |
| 适用 | 思维链注入（要每轮明确可见） | 时间、缓存断点、占用等**事实**（要防重复） |

**默认拼法用前者。**

---

## 三、拼装决策点：接口预留（v0.4 的核心交付物）

### 3.1 决策点在哪

**`agent/pre-step` 瀑布**。同形范本：`dsh-time-context` / du-clock——都是 `async (payload, next) => { const d = await next(); return {kind:'enter', messages:[...d.messages, 注入] } }`。

### 3.2 预留的接口契约

```
注入器接口（算法在此之外，插件只提供壳）
────────────────────────────────────────
输入  agent           —— 可读 session（已提交的全部日志）、本轮 turn/step
      claimed[]       —— 本轮已声明的消息
      cursor          —— 上次注入到哪（每条链是否已注入过）
      store           —— 思维链库（只读）
      config          —— 见下
输出  Pick[]          —— 选中的思维链条目（id + 渲染顺序）
      由壳负责：渲染成 user 消息、追加到 next() 的决定之后
────────────────────────────────────────
```

`config` 预留项（**全部可热改**，默认值即"最小可用"）：

| 键 | 默认 | 说明 |
|---|---|---|
| `algo` | `'stack-all'` | 算法选择器。`'stack-all'` = 顺序叠加；其他值留给之后写 |
| `stack-all.limit` | `0`（不限） | 叠加条数上限；**建议实测后改成有限值**（见 §五 矛盾三） |
| `stack-all.since` | `'lastInjected'` | 从上次注入之后开始，还是每轮全量 |
| `inject.placement` | `'after-claimed'` | 注入位置：本轮声明消息之后 |
| `inject.render` | `'raw'` | 渲染形态：原文 / 摘要 / 标签行+摘要 |
| `tagFilter` | `null` | 只注入含指定标签的链（如 `{longterm:true}`）；null = 不过滤 |
| `wander_rate` | `0` | 杂念通道：与相关性通道**分开**的独立参数（v0.2 §4.3 保留） |
| `enabled` | `true` | 总开关（供"我和 agent 随时改"） |

### 3.3 谁可以改这个算法

| 主体 | 通道 | 状态 |
|---|---|---|
| **久阳** | 编辑 config（cordis.yml / settings）→ 热改或重启 | 接口预留即可 |
| **agent** | 一次工具调用写 config（`set_inject_algo`） | **需要 L1 权限**——即 agent 得先证明它会"先想清楚再动手"才能改自己的拼法。这是自洽的，但要你知道 |
| **Jev** | 不写算法，只**替换 `algo` 的实现**：`algo: 'jev'`，由 Jev 返回候选选择 | 见 §六 |

### 3.4 关键工程约束（必须提前知道）

**`agent/pre-step` 里同步等一次 Jev 的 LLM 调用 = 每轮多一次往返延迟。**
所以接口从一开始就要写成**两段式**：

1. **异步预取**：在 `agent/turn-stopping`（上一轮收尾时）或上一轮 pre-step 的尾部，就发起 Jev 调用
2. **同步取用**：这一轮 pre-step 只读已经算好的结果；没算好就退化为默认拼法

**否则 Jev 一接上，每轮都会卡。**

---

## 四、默认拼法：顺序叠加（唯一预留）

```
algo = 'stack-all'
  → 取 session 里本轮之前、尚未注入过的思维链
  → 按 id（= 写入顺序）升序
  → 全部渲染为 user 消息，追加在本轮声明消息之后
```

只预留这一种。其他算法（按标签、按重要性配额、Jev 挑选）**不实现，只留 `algo` 分支**。

> ⚠️ 用户已定：默认就是"所有思维链按顺序叠加"。这条我按原意写，但数学后果写在 §五 矛盾三里，请一并过目。

---

## 五、与 DSH 各插件的矛盾点（**逐条摊开**）

### 矛盾一（**最硬**）：历史不可重拼

- **你的设想**："我与 agent 都可以随时决定下一轮的上下文怎么拼"
- **DSH 事实**：中部历史 = `deriveMessages()`，loop 硬编码，无插件位；唯一缩短手段是 compaction 改写日志面
- **后果**：我们能决定的是**头（系统提示）+ 尾（注入）**，不是"一份全新的消息列表"
- **三条出路**（需你选）：
  1. **接受**：只在头尾做文章；历史靠 compaction 在压力下自然收缩
  2. **借 compaction 主动重写**：需要注入时主动触发一次 surface replace，把不想要的链移出可见面——**代价是这会改会话历史与前端转录的呈现**
  3. **另立 agent 循环**：自己实现 `Agent` 接口 + `ctx.agents.register()`（DSH 明确支持"Replace the loop by implementing Agent and registering via ctx.agents.register()"）——**代价巨大**，等于自建 harness，且要自己实现 turn/step/工具调度

### 矛盾二：注入即永久，没有"用完即弃"

- **你的设想（v0.2 §六）**："事实信息末尾注入，用完即弃"
- **DSH 事实**：`decision.messages` 的每一条都被 `session.append('user/message')`，之后每轮都随 `deriveMessages()` 重发
- **后果**：注入的思维链会**永久累积**，token 成本是二次的
- **解法**：这正是 `systemPrompt.context()` 存在的理由——它**值不变就不重复追加**。所以建议：
  - **每轮变化的事实** → `systemPrompt.context()`（自动去重）
  - **思维链注入** → `agent/pre-step`（明确、可控，但接受累积）
  - 两者都要在 compaction 压力下被自然消化

### 矛盾三：默认拼法的数学后果

- "所有思维链按顺序叠加"，第 n 轮注入 n 条 ⇒ 第 n 轮请求里至少 n 条思维链，且**之后每轮全量重发** ⇒ 总 token 是 O(n²)
- **你的选择我尊重**，但建议把 `stack-all.limit` 的**默认值定为有限**（例如 5），或者默认 `since: 'lastInjected'`（只注入新增的）——后者几乎零成本且行为等价于"顺序叠加"
- 这条只影响默认值，不影响算法本身

### 矛盾四：`system-prompt` 不能删

- **你的指令**："systemprompt 也可以删去（或者默认传入空值就行）"
- **事实**：`dsh-system-prompt` 是**服务**（`ctx.systemPrompt`），`agent-loop` 把它写在 `static inject = ['agents','sessions','llm','tools','systemPrompt']` 里。删掉行 ⇒ loop 永久 pending，**整个 agent 起不来**
- **正确做法**（也就是你说的"默认传入空值"）：
  ```yaml
  - id: system-prompt
    config:
      includeHarnessIdentity: false   # 去掉那句固定的 harness 身份
      includeRuntimeContext: false    # 不评估动态 context 供给者
      persona: ''                     # 人格留空
  ```
  并且**不注册任何 section / context**。这样交付给模型的系统提示词就是空的（或只有你自己后来注册的东西）
- 注意：那三行 `provider/model/cwd` prompt 变量由 **agent-loop 自己注册**（`index.ts:351-353`），不在 system-prompt 行里；不注册 section 就不会被引用

### 矛盾五：`agent-instructions` 禁掉之后的一个副作用

- 它同时是**唯一**会把 `AGENTS.md`/`CLAUDE.md` 带进上下文的机制
- 禁掉它 = **工作区里写任何 `AGENTS.md` 都不会被读到**（你要求如此，只是要你知道"以后想让 agent 读工作区说明"要换通道：`systemPrompt.section()` 或我们自己的注入器）
- 另外它之前有个真实作用：**成功 read/write/edit 后动态发现子目录指令**——禁掉后这条也没了（无工具时本来就无关）

### 矛盾六：`agent/pre-step` 每步都会跑

- 一轮里可能有多个 step（工具调用后继续）。若不加条件，**同一条思维链会在同一轮内被注入多次**
- 接口必须带 **`cursor`**：注入器自己记住"这条链已注入到哪个 turn/step"，否则默认拼法在第一步就会重复

### 矛盾七：`agent/pre-step` 拿不到"压缩后还剩什么"

- 注入器读 `agent.session.events` 是**完整日志**，包含已被 compaction shadow 的部分
- 所以它可能重复注入"其实已经不在可见历史里"的链，或漏判"其实还在"
- **解法**：注入器读 `agent.session.surface.nodes`（可见面）而不是 `events`（全量）。这条要写进接口

### 矛盾八：工具权限的解锁需要"读上一轮"，而上一轮的产物是工具调用

- L1 判据要求检查"每个 tool_call 是否被意图链覆盖"，但 L0 阶段 agent 手上**只有注册思维链一个工具**
- 后果：L1 判据在 L0 阶段**永远不满足**（因为没有别的 tool_call 可覆盖）⇒ 死锁
- **解法**：判据必须分两段——L0→L1 的解锁条件**不是**"覆盖 tool_call"，而是"**产出了 N 条符合纪律的思维链**"（例如连续 3 条带 `意图` 标签）；L1 之后的**维持**条件才是"每次 tool_call 被覆盖，否则回收"

---

## 六、Jev 的位置（不变，只是接口化）

Jev = **候选池里的相关性挑选器**（v0.2 §4 全部保留）：

```
system: 固定角色说明 + 关系索引（静态 → 缓存长期命中）
user:   { context_digest, candidates[], top_k }
输出:   { recall: [node_id...], confidence, none }
```

在 v0.4 里它的身份是 **`algo` 的一个实现**：`algo: 'jev'`。所以：

- 时间与价值决定**谁进候选池**；相关性决定**谁进上下文**（v0.2 §4.4）
- 杂念通道 `wander_rate` 与召回通道**参数独立**（v0.2 §4.3）
- 它跑在 §3.4 的两段式预取里，不阻塞主请求

---

## 七、最小保留集（据此更新）

### 7.1 必留（运行体）

`timer` `llm` `session` `session-persistence-jsonl` `agent` `agent-loop` `tools` `system-prompt`（空配置）`credentials` `settings` `llm-deepseek`(或 `llm-pi-ai`) `agent-default-model` `user-questions`

### 7.2 必留（GUI，你要"看着它想"）

`typert*` `api-gateway` `web-startup` `webserver` `web-runtime` `modules` `connection` `api-remotes` `client-runtime` `ui-theme` `ui-layout` `ui-renderer` `ui-sidebar` `ui-settings*` `ui-conversation` `ui-attachment` `ui-model-selection` `ui-permission` `ui-agent-preset` `workspace` `session-projection*` `session-log-download` `directory-picker` `agent-presets` `storage` `storage-json` `storage-domain`

### 7.3 必须（我们的东西）

| id | 性质 | 作用 |
|---|---|---|
| `chain-store` | agent 平面插件 | 注册**唯一工具**（写思维链）；维护 JSONL + `dimensions.jsonl`；把拼装接口暴露给 config |
| `chain-inject` | agent 平面插件 | `agent/pre-step` 上实现 §3.2 的壳；`algo` 可换；默认 `stack-all` |
| `gate` | agent 平面插件 | L0→L1 的工具解锁与维持（§五 矛盾八 的两段判据） |

### 7.4 必须禁 / 必须改

| 行 | 动作 |
|---|---|
| `agent-instructions` | **保持 disabled**（web 已禁）；工作区不要放 `AGENTS.md` |
| `system-prompt` | 保留行，**`persona: ''` + `includeHarnessIdentity: false` + `includeRuntimeContext: false`** |
| `agent-presets` | `default` → `minimal` |
| `hmr` | 保持 disabled（web 已禁） |
| `session-query-sqlite` | 保持 `openAt: never` |

---

## 八、存储

| 层 | 介质 | 职责 |
|---|---|---|
| **源** | `chains/YYYY-MM.jsonl` | 思维链全量，追加，唯一权威 |
| **维度表** | `dimensions.jsonl` | 维度注册 + 已知值；**新维度注册后旧链默认空值** |
| **索引** | SQLite 或进程内 Map | 按 session/标签/时间检索，供 `algo` 快速取候选池。**必须可随时删除并从 jsonl 重放恢复** |
| **配置** | `inject.config.json` | §3.2 的 `config`；久阳与 agent 都可写；热读 |

**不使用会话日志存思维链**（理由：会与 reasoning 混淆 / compaction 会改写它 / 索引会绑死会话结构）。

---

## 九、执行顺序

| 阶段 | 交付 | 验收 |
|---|---|---|
| **P0** | `chain-store` 只做一件事：**注册唯一工具 + 写一条 jsonl** | agent 能写出一条链；审批不弹（宿主动作不需要审批）；jsonl 形态正确 |
| **P1** | 标签：维度注册表 + 主动打标（工具参数）+ 空值语义 | 注册新维度后旧链不报错、该维度为空 |
| **P2** | `chain-inject`：`algo='stack-all'` + `cursor` 防重 + surface 读取 | 注入的链出现在下一轮请求里；同一轮内不重复 |
| **P3** | `gate`：L0→L1 解锁 + 维持 + 回收 | 连续 N 条合规链后才出现第二个工具；违反则回收 |
| **P4** | `algo` 外置：`tagFilter` / `limit` / `wander_rate` | 改 config 即改注入结果，无需重启 |
| **P5** | Jev：两段式预取 + `algo='jev'` | 每轮延迟不增加 |

---

## 十、未验证项

| 项 | 状态 |
|---|---|
| 非思考模式下 `reasoningEffort: 'off'` 的具体表现（deepseek 与 pi-ai 两条路由） | 未核，但对思维链本身无影响 |
| `agent/session.events` vs `surface.nodes` 在压缩后的差异实测 | 待实测（矛盾七） |
| 工具 disposer 动态开关在 GUI 上的呈现（工具列表变化是否即时刷新） | 未验 |
| `system-prompt/assemble` 返回空 sections 时请求体的实际形态 | 待实测 |
| Jev 候选池在真实规模下的召回手感 | 只能跑起来才知道 |
