# 5080 端 Agent 系统 · 方案 v0.6（重写 agent loop·注册制上下文）

> 起草 2026-09-19 · 起草者：渡（DSH desktop 会话）
> 上游：v0.5（日志即思维链·可行性）
> 核心原则（久阳，不可动摇）：**凡是 agent 不能管理、不能打标的内容，一律禁止无条件进入上下文。**
> 具体化：**事件保存所有必要记录，但与上下文分离。agent 可以调取事件记录看上一轮工具结果，或把事件里的必要内容注册为思维链；但没有"主动注册"这个动作的，统统不许自动拼回上下文。**
> 状态：待久阳评审，未动手建

---

## 零、一句话

**默认循环的错不在"拼得不好"，在"拼"这件事本身是自动的。** 我们替换掉那个自动拼装，改成：**上下文 = 一张由 agent 显式维护的注册表**，日志全量保存、但只有被注册的事件才进请求。

---

## 一、原则的形式化（这是全部设计的判据）

```
请求体 = system_prompt（可接管） + 工具 schema（可接管） + 上下文册（**唯一来源：显式注册**）

上下文册 : [entry]
entry    = { source: EventSeq | ChainId, render, state: active|removed, addedAtTurn, note }
```

**判定一个实现是否合格，只看一条**：把日志喂进去，请求体里出现的每一个 token 是否都能追溯到某一次**显式的注册动作**？追溯不到 ⇒ 不合格。

推论（直接否定了默认循环）：

| 默认循环的行为 | 判定 |
|---|---|
| `deriveMessages()` 把整个日志投影成历史 | ❌ 自动拼装，无注册动作 |
| `agent/pre-step` 注入的上下文 | ❌ 系统无条件追加 |
| `systemPrompt.context()` 动态上下文 | ❌ 自动注入 |
| `agent-instructions` 的 AGENTS.md 基线 | ❌ 自动注入 |
| 工具结果自动以 `tool/result` 上可见面 | ❌ 自动拼回 |

**这五条全部要在新循环里删掉。** 这不是"配置关掉"，是没有这段代码。

---

## 二、我们要重写的到底是哪一层（**关键：不是重写 25KB**）

`AgentLoop` 是"具体循环 + 具体工具调度"。其中大部分是**编排**，不是循环逻辑，而且多数能力**已经在服务里**：

| 能力 | 归属 | 新循环 |
|---|---|---|
| agent 注册表 / initiator / create·resume 事务 | `dsh-agent` | **复用** |
| 会话日志 / surface / fork / 持久化 | `dsh-session` + `*-persistence-jsonl` | **复用** |
| provider 调用、adapter 默认值、请求头记录 | `dsh-llm`（`prepareCall`/`stream`） | **复用** |
| **工具流水线**（`tools/pre-execute`→`execute`→`post-execute`→`result`，含 sandbox/审批/guard/呈现） | `dsh-tools` 的 `ctx.tools.execute()` | **复用（服务调用，不是 loop 代码）** |
| system prompt 组装 / 工具 schema | `dsh-system-prompt` 的 `assemble()` | **复用** |
| scope / 并发调度 | `dsh-scope` | **复用** |
| **消息选择的决策** | agent-loop 里硬编码 `deriveMessages()` | **← 只重写这里** |
| turn/step 生命周期、inbox、取消、事件发射 | agent-loop | **重写（但形态照抄）** |

所以工作量集中在三块：**① 上下文册与消息装配 ② turn/step/inbox 驱动 ③ 工具调用派发与记账**。③ 只是"逐个调 `ctx.tools.execute()` + 写 `tool/call`/`tool/result` 事件"，不含策略。

---

## 三、新循环的架构

### 3.1 插件的形状（与 `AgentLoop` 同形，drop-in）

```js
// dsh-agent-loop-registry（我们的）
export const name = 'agent-loop-registry'
export const inject = ['agents','sessions','llm','tools','systemPrompt']
export function apply(ctx, config) {
  const factory = new RegistryLoop(ctx, config)   // implements AgentFactory
  ctx.effect(() => ctx.agents.setFactory(factory))
}
```

- `dsh-agent`（注册表）**保留**
- `dsh-agent-loop`（默认循环）**禁用**
- `setFactory` 是单槽（第二个注册 throw），所以是干净的替换
- agent 平面的一切（preset、工具、prompt section）**完全不变**

### 3.2 一个 turn 的流程（对照默认循环标出差异）

```
claim inbox（next-step + 轮次边界的 next-turn）
  ↓
★ 装配请求（唯一被替换的一步）
   system  = ctx.systemPrompt.assemble(assembleContextFor(agent, signal))   ← 复用；但默认不注册 section
   tools   = assembly.tools                                                  ← 复用
   messages= buildMessages(contextBook)     ★★ 不是 deriveMessages() ★★
  ↓
append('request/header', …)                    ← 复用（可重建性要求）
  ↓
dispatch 'agent/request' waterfall → ctx.llm.prepareCall → stream          ← 复用
  ↓
assistant/message 落日志（surfaceOp: 'append'）  ← 落日志！但**不等于进上下文**
  ↓
若 assistant 请求了工具调用：
   append('tool/call')
   ctx.tools.execute(...)  ← 复用完整流水线
   append('tool/result')   ← 落日志
   ★ 工具调用与结果是否进下一轮上下文，由上下文册决定，不由这里决定
  ↓
dispatch 'agent/turn-stopping' → 关闭 turn
```

### 3.3 `buildMessages()` —— 整个重写的核心（约 100 行）

```
buildMessages(book):
  out = []
  for entry of book.active():          // 按 addedAtTurn, 册内序号
     event = session.events[entry.source]
     switch event.type:
       'user/message'      → out.push(event.data)                    // 逐字
       'assistant/message' → out.push(...)                           // 需满足 tool_call 配对校验
       'tool/result'       → out.push(...)                           // 需紧随其 tool_call
       'chain/entry'       → out.push(render(entry.render, event.data))
  return out
```

**默认空册。** 一个全新会话第一轮的消息列表**只含本轮 user prompt**（那是"用户说话"这个动作本身，等同于一次注册）。

---

## 四、上下文册（ContextBook）

### 4.1 存储：日志事件 + 可重建索引

| 事件 | 载荷 | 作用 |
|---|---|---|
| `context/upsert` | `{ id, source: {seq} \| {chain}, render, note? }` | 注册 / 更新一条 |
| `context/remove` | `{ id, reason? }` | 撤出 |
| `context/reorder` | `{ ids }` | 重排（可选，第一版不要） |

- 都是 **log-only**（非 surface-eligible 类型 ⇒ 不产生消息 ⇒ 天然不进上下文，满足原则）
- 折叠索引：`sessionProjections` 注册一个 unit，last-wins 折叠出当前册；**可从日志完全重建**（resume / fork 天然生效）
- 册的条目引用**日志 seq**，不复制内容 ⇒ 事件与上下文分离，正是你要的语义

> ⚠️ **代价（必须知道）**：`Session.append()` 不写 `ignorable` 字段（v0.5 §2.3），所以这些自定义事件在**旧版本 DSH 里读不了**。你自己的环境可接受；回退版本 = 旧会话打不开。

### 4.2 为什么用"册"而不是"每次请求现算"

- **可重建**：请求体是日志的纯函数 ⇒ 满足 DSH 的"model-visible ⟺ logged"硬规则（否则 `dsh-agent-loop/invariant` 那条会不成立）
- **可回放**：fork 继承册，子会话与父会话的上下文差异完全可解释
- **可审计**：每个 token 都能追到一次 upsert 动作 —— 这正是你的原则

---

## 五、思维链与事件的关系（**你要求的分离**）

```
事件（日志）        ← 全量、无条件保存。工具结果、assistant 回复、注入、一切
   │
   ├─ ① 直接注册：context_upsert({source:{seq: 123}})          → 这条事件进上下文
   │
   └─ ② 提炼注册：chain_register({text, tags, fromSeq: 123})
                        ↓ 产生 chain/entry 事件（日志，带标签）
                  context_upsert({source:{chain: 'c-7'}})       → 这条链进上下文

没有 ① 或 ② ⇒ **永远不进上下文**，但永远查得到。
```

agent 调取历史：一个**只读**工具 `events_read({range|query})` → 返回日志片段**作为工具结果**（它本身也要被注册才进下一轮上下文，遵守同一原则）。

**思维链因此是"上下文条的来源之一"，而不是唯一来源。** 标签只长在链上；事件本身不打标。

---

## 六、工具面（新循环必须自带的）

| 工具 | 作用 | 备注 |
|---|---|---|
| `context_upsert` | 注册/更新上下文条 | **这是唯一让内容进上下文的通道** |
| `context_remove` | 撤出 | 册的 state 翻转，不动日志 |
| `context_list` | 看当前册 | 自读数 |
| `chain_register` | 把内容注册为思维链（带标签维度） | 写 `chain/entry` 事件 |
| `chain_tag` | 改标签（含注册新维度） | 追加事件，last-wins |
| `events_read` | 读日志片段（工具结果、回复…） | **只读**，不自动进上下文 |
| `set_loop_algo` | 改上下文选择算法 / 改循环自身的配置 | **L1 权限，见 §8** |

**第一版只要前四个**（`context_upsert`/`context_remove`/`chain_register`/`events_read`）。

---

## 七、兼容边界（"不破坏默认框架"的兑现方式）

| 兼容面 | 是否保住 | 怎么做 |
|---|---|---|
| 会话日志格式 | ✅ | 只用标准事件 + 自定义 log-only 事件 |
| 持久化 / resume | ✅ | 标准事件落盘；册由日志折叠重建 |
| fork | ✅ | `sessions.fork` 的 seed 是日志前缀，册随 seed 继承 |
| 前端转录 / UI | ✅ | UI 读 surface 的 append-origin 事件，日志照写 |
| 工具流水线 / sandbox / 审批 | ✅ | 全走 `ctx.tools.execute()` |
| 子 agent / workflow / jobs | ✅ | 它们走 `ctx.agents.create()`，对新工厂透明 |
| API gateway / Remote | ✅ | 不碰 |
| `dsh-agent-loop/invariant` | ❌ **必须禁用** | 它按 `deriveMessages()` 校验请求边界，与新算法冲突。**这恰好证明请求边界确实变了** |
| `compaction*` | ❌ 禁用（web 已禁） | 上下文已最小化，不需要 |
| `session-title*` | ⚠️ 建议禁用 | 它按可发送面推导；不禁也能跑，但语义不匹配 |
| `agent-instructions` | ❌ 禁用 | 自动注入，违反原则 |
| `system-prompt` | ⚠️ 保留服务、**persona 置空、不注册 section** | 服务不能删（loop 的 inject 里有它） |

---

## 八、权限分层（你的"先想清楚再动手"）

| 层 | 内容 | 解锁判据 |
|---|---|---|
| **L0** | `context_*` + `chain_register` + `events_read` | 无条件（否则无法产生任何东西） |
| **L1** | `set_loop_algo` + 其他一切 | L0→L1：连续 N 条带 `意图` 标签的合规链；L1 维持：每个 tool_call 被先于它的意图链覆盖，违反则回收 |

⚠️ v0.4 §5.8 的死锁提醒仍然成立：L1 判据不能一开始就要求"覆盖 tool_call"（L0 阶段没有别的 tool_call）。

---

## 九、实施顺序

| 阶段 | 交付 | 验收（可观测） |
|---|---|---|
| **P0** | 只做 `buildMessages(空册)` + 最小 turn/step + LLM 调用；**第一条消息列表只有本轮 user prompt** | 新建会话问一句，模型答得出，且**日志里能看到完整过程、请求体里只有那一句** |
| **P1** | `context_upsert` / `context_remove` / `context_list` + 册索引 | agent 自己把上一轮工具结果注册回来，下一轮它真的看见了 |
| **P2** | `chain_register` + `chain/entry` 事件 + 标签维度 + 空值语义 | 注册新维度后旧链不报错、该维度为空 |
| **P3** | `events_read`（只读日志） | agent 能查"上一轮那个工具结果是什么"，但**不查就不会进上下文** |
| **P4** | `gate`：L0→L1 解锁与维持 | 连续合规链后才出现 `set_loop_algo` |
| **P5** | 工具调用派发（`ctx.tools.execute` + `tool/call`/`tool/result` 事件 + 并发/取消） | 给 agent 真工具后整个回路成立 |
| **P6** | Jev / 自定义 `algo`（册的选择算法） | 册的默认算法仍是"顺序叠加已注册条目" |

> **P5 可以推迟**：P0–P4 全程可以**零执行类工具**，只有册与链。这正好是你的"最小测试版"。

---

## 十、真实成本与风险（不粉饰）

**成本**

1. **turn/step/inbox/取消/事件发射要重写**（照抄形态，但代码量实在）。这是最大的一块，也是最容易出竞态的一块。
2. **`assistant/message` + `tool/result` 的配对校验要自己保证**：provider 对 assistant 消息里的 tool_call 与随后的 tool_result 有配对要求；册允许单独注册一条结果，**实现时要自动带上它的前驱 assistant 消息**（可作为册的隐式闭包规则，写进 §3.3）。
3. **`request/header` 必须照写**（路由 + adapter 默认值标记），否则 adapter 默认值机制和可重建性都断。
4. **`agent-loop/invariant` 必须禁用**——这是"我们的请求边界合法地不同于 `deriveMessages()`"的官方口径。

**风险**

1. **Cordis 服务时序**：`setFactory` 单槽 + 根组兄弟行并发启动（`du-base` v1.0.2 的教训）⇒ 我们插件的 `inject` 必须写全五个。
2. **`ctx.tools.execute()` 的完整契约**（`exec.signal` 可被 wrapper 替换、`additionalContexts` 的延迟投递、`concludesTurn`）要在实现时逐个核对，不能只按签名调用。
3. **UI 的转录**依赖 surface 的 append-origin 事件——我们照写标准事件，所以应该无缝，但**需要实测**（尤其"模型看到的比用户看到的少很多"这种情况，前端有没有基于 surface 的假设）。
4. **一旦自定义事件进日志，旧版本 DSH 读不了**（§4.1 的代价）。

---

## 十一、未验证项

| 项 | 状态 |
|---|---|
| `ctx.tools.execute()` 的完整契约细节（signal 替换、additionalContexts、concludesTurn） | 待精读 `packages/core/tools/src/index.ts` |
| `ctx.llm.prepareCall` 与 `request/header` 的确切配合 | 待精读 |
| 前端 UI 在"surface 与日志一致、但请求远小于 surface"时的表现 | 待实测 |
| `sessionProjections` 折叠自定义事件的边界（异步？纯同步要求） | 已见"所有 unit 必须同步"的要求，需实测我们的折叠 |
| 自定义 log-only 事件在 resume 后的重建 | 待实测 |
