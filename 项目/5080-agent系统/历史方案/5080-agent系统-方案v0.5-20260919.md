# 5080 端 Agent 系统 · 方案 v0.5（日志即思维链·可行性定稿）

> 起草 2026-09-19 · 起草者：渡（DSH desktop 会话）
> 上游：v0.4（思维链优先·接口预留）
> v0.3 → v0.4 → v0.5 的变化：**查明会话日志的完整构成与写入/撤出能力**、**判定"日志即思维链"可行**、**记录三条硬约束**、**结论：不需要重写 agent-loop**
> 状态：待久阳评审，未动手建

---

## 一、会话日志里有什么、从哪来

日志是 `SessionEvent[]`，每条是 `{ type, seq, time, data, ignorable?, surfaceOp?, sourceEventSeqs? }`。

### 1.1 核心 13 种（`dsh-session` 拥有）

| 事件 | 生产者 | 是否上可见面 |
|---|---|---|
| `turn/start` `turn/end` | agent-loop 驱动 | 否（结构） |
| `step/start` `step/end` | agent-loop 驱动 | 否（结构） |
| `user/message` | ① loop（用户提示 / `agent/pre-step` 注入）② 插件 `session.append` ③ 目标轮次延续 | **是** |
| `assistant/chunk` | loop（provider 原始流，token 级） | 否（回放保真） |
| `assistant/message` | loop（组装后的一条） | **是** |
| `tool/call` | loop（模型请求的工具调用，原始 JSON 字符串） | 否 |
| `tool/result` | loop（工具结果） | **是** |
| `todo/write` | todo 工具 | 否 |
| `request/header` | loop（每次请求的生效路由 + 哪些字段是 adapter 默认值） | 否 |
| `request/context` | loop（解析后的路由元数据） | 否 |
| `session/end-seed` | 会话构造器（种子/续跑/fork 的边界） | 否 |

### 1.2 插件贡献的（通过 `SessionEventMap` declaration merging 并入）

`agent/*` `agent-preset/*` `approval/*` `command/*` `compaction/*` `feedback/*` `goal/*` `hook/*` `llm/*` `permission/*` `plan/*` `sandbox/*` `schedule/*` `session/*`（含 `session/title`、`session/end-seed`）`subagent/*` `team/*` `tool/*` `tool-workflow/*` `web/*`

**这就是"日志"的全部。** 关键结论：**扩展日志的事件词汇是官方支持的机制**（compaction 就是这么加的，三件 `compaction/*` 全是 declaration merging）。

---

## 二、三个能力：能删吗？能写吗？能忽略吗？

### 2.1 写入：✅ 能，而且是官方机制

- `session.append(type, data, ...opts)` 是公开 API，**插件可以直接调**（`compaction`、`schedule`、`todo`、`goal` 都这么干）
- `data` 必须无损 JSON（`snapshotJsonValue` 一次通过校验并拷贝）
- **新事件类型**：`SessionEventMap` 是 merge-extensible，插件可以并入自己的类型
- **可见面写法**：只有 `user/message` / `assistant/message` / `tool/result` 三种能带 `surfaceOp`；非此类事件**既不能带 `surfaceOp` 也不能带 `sourceEventSeqs`**（编译器强制）

### 2.2 删除：❌ 不能删，但 ✅ 能"撤出可见面"

**日志物理上不可删。** `Session.append` 只 `push`；持久化后端**没有任何删除 API**（`docs/subsystems/persistence.md`）。compaction 的 README 说得最直白：

> 原始事件仍会记录，但不再出现在派生模型消息中。

**"撤出"= `surfaceOp: { op: 'replace', start, end }`。** 类型定义原文：

> Replaces the surface range from `start` (inclusive) through `end` (inclusive) with this node. Both must exist as surface nodes in the current surface. `start === end` replaces a single node. The node's `sourceEventSeqs` must include every shadowed surface node. **Used by compaction; any surface-replacing producer may use it.**

实证：`compaction-tool-result-pruner` 就是用一个新 `tool/result` 把**单个** `tool/result` 节点换掉（`{op:'replace', start: seq, end: seq}`）——**恰好是我们要的"撤出某一条"**。

所以：

$$\text{撤出} = \text{append 一个 replace 节点（引用被撤出的 seq）} \quad\neq\quad \text{删除}$$

### 2.3 忽略：⚠️ 一半

- **折叠期忽略**：✅ 非 surface-eligible 类型不产生消息（`deriveEventMessage` 的 default 分支返回 null）
- **读取期忽略**：⚠️ 事件 envelope 有 `ignorable?: true`，语义是"**读取器遇到不认识的 type 且没有这个标记时，必须拒绝重建整个会话**"。但 **`Session.append()` 不读也不写这个字段**（`index.ts:627-633` 构造对象时只放 type/seq/time/data/表面元数据）。所以插件通过公开 API 写入的自定义事件**无法标记为 ignorable**——旧运行时读到会拒整条日志。
- **渲染期扩展**：❌ `deriveEventMessage` 的 switch 只看三个 `case`，**没有插件位**。所以自定义事件**不能自己规定如何渲染成消息**。

---

## 三、判定：日志能不能承担思维链的职能？

**能。而且比 v0.4 的独立 jsonl 更贴你的要求。** 但有两条路，代价不同：

### 3.1 路线甲（**推荐**）：思维链 = log-only 事件 + 注入器决定谁上可见面

```
写入：append('chain/entry', { text, tags, dims… })      // 不带 surfaceOp → 永不自动上可见面
撤出：本来就不在面上，不需要撤
组装：注入器按算法选若干条 → append('user/message', { content: 渲染 }, { surfaceOp:'append' })
```

| 优点 | 缺点 |
|---|---|
| 完全控制"哪条进上下文"、位置、条数、顺序 | 旧运行时不能读这条日志（2.3 的 ignorable 缺口） |
| 日志本身就是**持久、可回放、可 fork 继承**的思维链库 | 按标签检索无索引，需扫日志（可用投影 unit 折叠出索引） |
| compaction / fork / 投影 / 前端全部天然兼容 | 标签变更 = 再 append 一条（累积） |
| **不需要任何 replace churn** | |

### 3.2 路线乙：思维链 = `user/message`，靠 `replace` 撤出

不需要新事件类型，但：

- 每条链**自动进请求**，想不让它进就得立刻 replace —— **每写一条链要两个事件，且 replace 会触发 `replaceGeneration++`，失效历史投影缓存**
- 要按算法"重新组装"就要反复 replace 大区间
- **O(n²) 的增长**，且它在语义上持续改写会话可见面（前端转录是 append-origin 事件做的，所以转录不丢——但模型看到的历史会反复变化）

**结论：走甲路。** 乙路只在"想让思维链天然是一种对话消息"时才值得。

### 3.3 于是 v0.4 的"独立 jsonl"改为"日志为源 + 投影为索引"

| 层 | 介质 | 职责 |
|---|---|---|
| **源** | 会话日志里的 `chain/entry` 事件 | 唯一权威；随 fork 继承、随持久化落盘、可回放 |
| **索引** | `sessionProjections` 注册一个 unit 折叠出 `{id → tags, dims, branch}` | 纯 fold、**可重建**；供注入器和 Jev 取候选池 |
| **维度表** | 首条 `chain/dim` 事件（或 `storage-domain` 一个域） | 维度注册 + 已知值；旧链该维度为空值 |
| **配置** | `storage-domain`（web 已有 `storage-json`） | §注入算法 config |

**索引可从日志重建**这一条必须写进设计——否则索引会变成第二个真相源。

---

## 四、三条硬约束（都来自源码，不是猜的）

### 约束一：`replace` 不能重排可见面，只能占位（**最关键**）

`applySurfacePlan` 的实现是：
```ts
state.nodes.splice(plan.startIdx, plan.endIdx - plan.startIdx + 1, plan.seq)
```

**start/end 必须已经存在于当前可见面**，且 `splice` 把新节点**放在被撤出区间的第一个位置**（`startIdx`）。

后果：
- "把某条链挪到别处"在可见面上**做不到**（只能 shadow + 在尾部 append 一个新的）
- "撤出中间一条、保留两边" ✅ 可行（`start===end`）
- "撤出 K 段不连续区间" ✅ 可行（K 次 replace，各自单点或区间）
- "先撤出、之后又想让它回来" ⚠️ 那个位置已不是可见面节点，**不能再 replace**；只能尾部 append

### 约束二：`sourceEventSeqs` 必须覆盖全部被 shadow 的节点

`assertProvenance` 强制：**被 replace 掉的每一个可见面节点，都必须在 `sourceEventSeqs` 里被引用**。写注入器时要显式维护这个引用集，漏一个就抛错。

### 约束三：`deriveEventMessage` 无插件位

它只认 `user/message` / `assistant/message` / `tool/result`，逐字透传、不做任何框饰。注释原文：

> Do NOT re-add per-type framing (e.g. `<context>`) here: framing is caller-owned — a producer bakes it into `content`

**所以渲染形态由注入器在写入时决定**，不能靠"注册一个渲染器"。这反而简单。

---

## 五、结论：要不要重写 agent-loop？

**不需要。** 理由是你要的三件事都落在插件层：

| 你要的 | 实现位置 | 是否改 harness |
|---|---|---|
| 思维链注册为日志 | `session.append('chain/entry', …)` | 否（官方机制） |
| 打标 | 事件 data 里的 tag 结构 + 投影 unit 折叠索引 | 否 |
| 撤出 | `surfaceOp:{op:'replace'}`（或甲路下根本不需要） | 否 |
| 自定义规则组装 | `agent/pre-step` 返回 `decision.messages` | 否 |
| 换掉系统提示 | `system-prompt/assemble` 瀑布 | 否 |
| 工具权限分层 | `ctx.tools.register` 的 disposer + `restrict` | 否 |

**唯一动不了的是"中部历史 = `deriveMessages()`"**——而甲路线让它变得无关紧要：因为思维链**本来就不该自动进历史**，进不进由注入器决定。`deriveMessages()` 只负责"已经进去的那些"，这恰好是对的语义。

---

## 六、需要注意的四个后果

1. **自定义事件与旧运行时**：`chain/entry` 是 required（非 ignorable）⇒ 用我们插件写的会话日志，旧 DSH 读不了。可接受（你自己的环境），但要知道"回退版本 = 旧会话打不开"。
2. **日志会变大**：思维链全文进日志 ⇒ 会话文件增长更快。可用 `compression: 'zstd'`（默认）压住。
3. **标签变更是追加**：改一条链的标签 = 再 append 一条 `chain/entry`（同一 id 覆盖）。投影 unit 做 last-wins 折叠。旧值留在日志里（这正是"可回放"的代价与好处）。
4. **跨会话共享**：日志是 per-session 的。要让思维链跨会话可用，需要一条**跨会话的索引/归档**（可定期从日志导出到 `storage-domain`），或让 agent 的第二实例通过 `seed` 继承。

---

## 七、据此更新的最小集

| 件 | 性质 | 职责 |
|---|---|---|
| `chain-log` | agent 平面插件 | 注册唯一工具；把思维链写成 `chain/entry` 事件；维度注册 |
| `chain-index` | 同上 | `sessionProjections` 注册 unit，折叠 tags/dims 索引（可重建） |
| `chain-inject` | 同上 | `agent/pre-step` 上实现 `algo` 壳（默认 `stack-all`）；§3 的组装接口 |
| `gate` | 同上 | L0→L1 工具解锁（判据见 v0.4 §5.8） |

禁/改清单与 v0.4 §7.4 相同（`agent-instructions` 禁、`system-prompt` 空配置、`agent-presets` default→minimal、`hmr` 禁、`session-query-sqlite` openAt:never）。
