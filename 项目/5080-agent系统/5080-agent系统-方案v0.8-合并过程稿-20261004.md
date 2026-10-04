# 5080 Agent 系统 · 方案 v0.8（合并版：注册册 × 标签体系）

> 起草 2026-10-04 · 起草者：渡（DSH 本体端 desktop @19387）
> 上游：v0.3（思维链优先·标签体系）· v0.5（日志即思维链·判定不需重写 loop）· v0.6（注册制上下文）
> v0.7（诊断版）回答了"为什么卡住"；本文做你要的两件事：**合并 v0.3 与 v0.6**，以及**附上对 v0.7 自我驳斥**。
> 状态：待久阳评审，未动手建。源码事实均为 2026-10-04 实读，行号以本次读为准。

---

## 零、先说合并的结论（一句话）

**v0.3 的标签体系与 v0.6 的注册册不是两个方案，是同一个方案的两半——
缺的那一半，是"标签能否进入模型看得见的那一层"。**

v0.6 的 `buildMessages()` 只吐**事件内容的逐字切片**，标签完全不参与渲染，于是 v0.3 辛苦长出来的
类型 / 重要性 / 长期性 / 引用关系，在请求体里一个字都看不见。合并的关键动作只有一条：

> **注册条目 = (来源切片) + (标签集)，且渲染时标签必须可显式进入请求（否则它就只是宿主侧的筛选器，
> 而不是"agent 能看见自己脑子里的分类"）。**

合并后的单一对象（下称**册条**，book entry）长这样：

```jsonc
{
  "id": "b-0042",
  "created": { "turn": 17, "step": 2, "by": "agent" },   // by: agent | user | system
  "source": { "seq": 128, "blocks": [0, 2] },             // 切片（见 §2.2）；或 { "chain": "c-7" } 为创作条目
  "render": {                                             // 渲染形态
    "mode": "excerpt | full | digest-only",
    "labelStyle": "inline | header | none"                // 标签是否随条目进请求，见 §4 开放问题 2
  },
  "labels": { "type": "元思考", "importance": "high", "longterm": true },
  "note": "为什么留它（给下一轮的自己看）",
  "state": "active | removed",
  "history": [ { "at": ["turn",17], "event": "upsert|relabel|remove", "reason": "..." } ]
}
```

三条硬约束（继承 v0.5/v0.6，未改）：
1. 册条**不复制内容**，只引用日志 seq（或创作条目的 chain id）⇒ 事件与上下文分离。
2. 册本身是 **log-only 事件**（`context/upsert` / `context/relabel` / `context/remove`）折叠出来的投影 ⇒ 可重建、可 fork 继承。
3. **默认空册**：新建会话第一轮，模型只看得见本轮 user 消息（那是"用户说话"这个动作本身）。

### 0.1 "空册"的精确含义（2026-10-04 久阳当场校正，写进方案开头，此后不再反复）

**空册管辖的只有 `messages` 这一列，不是"什么都不给"。** 一次请求只有三部分：

| 部分 | 内容 | 谁定 | 属不属于"上下文" |
|---|---|---|---|
| `system` | **常量机制说明**（册怎么运作、有哪些工具、默认态是什么） | 久阳写死、逐轮不变 | **不是** —— 它是**接口** |
| `tools` | 工具 schema（`context_upsert` / `context_relabel` / `context_remove` / `events_read` …） | 同上 | **不是** —— 它是**手** |
| `messages` | 本轮 user 消息 + 已被显式注册的条目 | agent 每轮的注册动作 | **是** |

久阳原话（2026-10-04）：「肯定不会完全空册，我当然会给必要的提示词让 agent 知道这套系统怎么运作。」

于是原则的可执行形式是：

> **凡逐轮变化的内容，都必须能追溯到一次显式注册动作；
> 常量接口（机制说明 + 工具 schema）不在此列。**

这条一次性解决了 v0.3→v0.6 那一串反复（"system prompt 要不要删光"）：
技术侧 v0.4 §五-矛盾四 已答（`dsh-system-prompt` 是服务、`agent-loop` 静态注入它，删行 ⇒ loop 永久 pending；
只能 `persona: ''` + `includeHarnessIdentity: false` + `includeRuntimeContext: false` + 不注册任何 section）；
语义侧由本节答（机制说明是骨架，不是内容）。


---

## 一、合并对照表（v0.3 的每一件，落到哪里）

| v0.3 的件 | 在 v0.8 的落点 | 变了吗 |
|---|---|---|
| 思维链 = agent 自主暴露的 jsonl 条目 | 册条的一种来源：`source.chain`（**创作**条目） | 保留，且与"切片"并列 |
| 粒度 = 一个内容块（reasoning / text / 注入块） | `source.blocks`（切片）——**这是新增的一半**：大多数思维链**不需要重写**，它已经在日志里 | **新增**（v0.3 要求誊写，v0.6 要求引用整条 seq，都不对） |
| 主动字段：tags / summary / links | `labels` / `note` / `links` | 保留 |
| 自动字段：id / seq / time / block_index / kind / source / ref_user_seq / ref_tool | 由册条自动补（宿主侧） | 保留 |
| 维度注册表 + 值域生长 + **空值语义**（旧链该维度默认为空） | `dimensions` 投影（log-only 事件折叠）；渲染时空值维度**不出现**，不报错、不迁移 | 保留（v0.6 丢了，捡回来） |
| 双打标通道：内联 `【类型·重要性·摘要】` + `tag` 工具 | 内联通道**可保留**；但必须先验（见 §5 开放问题 3）。工具通道 = `context_relabel` | 保留，降级为"待验" |
| 打标纪律属于 agent（不在插件里硬编码分类学） | 保留：插件只给工具 + 机制说明，不给分类学 | 保留 |
| 内联标记不污染可见输出 | **仍然未验**（v0.3 的唯一硬赌注，至今无人验过） | **悬置**（见 §5 开放问题 3） |
| 来源标 `source`：自然滚动 / Jev 注入 / 主动召回 / 系统注入 | 册条的 `created.by` + `source.kind` | 保留 |
| `stale` 标（源事件被压缩/replace 后指针仍在，内容已快照） | 册条需带 `stale` + 快照回退 | 保留（**v0.6 未处理**，见 §2.3） |
| 标签召回 + 配额优先队列（重要:中:普通 = 1:2:3） | `algo`（宿主侧选择算法）的默认实现 | 保留为 v1，不在 v0 |
| fork tree 为底层要素 · 节点=一次观察分支 · 回滚五步 · 收尾模板 | **仍未落**（见 §5 开放问题 4） | 悬置 |
| Jev = 候选池里的相关性挑选器（两段式预取） | `algo: 'jev'`，跑在 `agent/turn-stopping` 预取、pre-step 同步取用 | 保留 |
| jsonl 为源 + 可重建结构化索引 | **改为**日志为源 + 投影折叠（v0.5 的判定）+ 可选落盘索引（派生物） | **改**（v0.5 已论证：会话日志是官方可扩展的事件词汇，且随 fork/持久化天然继承） |
| "不使用会话日志存思维链"（v0.4 §八 明确写了） | **v0.5 已推翻此条**（审计确认）；v0.8 沿用推翻后的结论 | 已翻 |

---

## 二、v0.6 的六项缺口，逐条落到 v0.8 的哪一块

（缺口清单出自 `dsh侦察-20260930/context-assembly.md §F.2`）

| 缺口 | v0.8 的处置 |
|---|---|
| 1. 模型可调用的上下文编辑工具面 | **Z 面**（模型侧工具）：`context_upsert` / `context_relabel` / `context_remove` / `context_list` / `events_read`。底层 append/replace 已存在，只差工具皮 |
| 2. model 来源的 source/审计语义 | 册条 `created.by='agent'`；日志事件带 source 标记。**invariant 天然兼容**（只要落日志） |
| 3. 配平与安全约束 API 化 | **新增约束**（本次实读）：见 §3 |
| 4. 预算可见性（模型看不到占用/可删段） | 一个只读工具 `book_budget`（返回当前册的 token 估算与条目清单），v1 |
| 5. 与 compaction / RuntimeContext 快照的协同 | **新增**：`stale` 标 + 快照回退（§2.3）；compaction 事务锁期间禁止册操作，v1 |
| 6. 预步级自省（模型看不到/不能否决自己的消息批） | 不承诺。若需要，最接近的是 user-approval 的 ask 预派发决策 |

### 2.3 一个必须补的洞：`stale` 与快照回退

`compactRegion` 或任何 replace 都会**遮蔽**册条引用的源事件；此时 `deriveMessages()` 里那条节点不在了。
v0.6 没有处理这个。v0.8 的规则：

- 册条在创建时**同时记下渲染文本的快照**（便宜，只有被注册的条目才存）
- 每次装配前检查 `source.seq` 是否**仍是当前可见面节点**；不是 ⇒ `stale = true`，用快照渲染，并可在条目里注记"（原节点已被压缩）"
- **不允许**册条引用一个从未存在过的 seq（`assertProvenance` 会拦，我们不能绕过它）

---

## 三、"撤出"到底能做到什么程度（本次实读，定了三条硬边界）

你要的是"能把已经在我上下文里的东西撤出去"。我把源码读到了具体规则，**结论：能做，但有三条限制，且都不是能力缺口，是形态约束。**

| 事实 | 位置 | 后果 |
|---|---|---|
| `replace` 的 start/end **必须都是当前存活的面节点**，且把新节点放在区间首位 | `surface.ts:337-347`、`applySurfacePlan`(`:362-`) | 撤出 = **覆盖**，不是删除。撤出后想让它回来 ⇒ 只能在尾部重新 append |
| 被 replace 的**每一个**节点都必须在 `sourceEventSeqs` 里被引用 | `assertProvenance` `surface.ts:239-242` | 写注入器/撤出器时要显式维护引用集，漏一个抛错 |
| **`tool/result` 的 replace 只能改内容**（必须恰好覆盖一个当前 tool/result 节点） | `assertToolResultRewrite` `surface.ts:293-318` | **工具结果不能被"换成别的消息"**——要撤出只能**把它改写成极短占位**（如 `[已撤出]`）。也就是说：工具结果的撤出 = 截断，不是消除 |

**另一个节点类型反而更自由**：`surfaceOpOf` 只校验"事件的 type 是否有 surface 资格"，不要求替换者的 type 与被替换者相同
（`surface.ts:184-208`）。所以一条 `user/message` 可以覆盖一个 `assistant/message`（含其 tool-call）**及其后续 tool/result 的整个区间**——
这是"原子撤出 unit"的可行形态：`{assistant/message + 其后所有 tool/result}` → 一条 `user/message` 占位。

于是"撤出"的三种语义必须分开命名（否则又会说不清）：

| 名字 | 含义 | 手段 | 代价 |
|---|---|---|---|
| **遮蔽** | 从模型可见面移除，日志保留，UI 转录仍显示 | `replace` 覆盖 | 每撤一次 +1 事件（**不是**每轮重拼，所以没有 O(n²)） |
| **截断** | 内容变短但仍在面上 | `replace` 同类型改内容 | 同上；**tool/result 唯一可行的"撤出"形态** |
| **删除** | 物理消失 | **DSH 不支持**（不可删） | — |

> **修正 v0.6 的一个暗示**：v0.6 §十 把"replace churn"列为风险，隐含"重新组装会不断 replace"。
> 实读后我认为**不必如此**：册是持久的，撤出是**一次性动作**（撤了就一直撤），
> 每轮不需要重新 replace 任何东西。**只有当册的算法每轮重算全集时才会 churn——而那是算法选择，不是架构强制。**
> 这条把"撤出"从"每轮重写历史"降级为"偶尔写一条 tombstone"。

---

## 四、新循环的最小形态（合并后）

```
每个 step：
  claimed  = inbox.claim(target, turn)                 ← 复用
  book     = fold(context/* events) → 册              ← 我们的投影
  visible  = book.active()                             ← 唯一决定"模型看得见什么"的地方
  messages = [ claimed..., render(visible)... ]        ★ 唯一被替换的一步
  system   = 常量机制说明（不是人格、不是内容）          ← 见 §6 第 1 条争议点
  tools    = 注册的工具 schema                          ← 复用
  → request/header → llm → assistant/message 落日志（但不自动进册）
  → tool/call → ctx.tools.execute → tool/result 落日志（但不自动进册）
```

**三条实现路径（v0.7 §3.3 的更新版；⚠ 2026-10-04 当晚源码复核后**重写**，见 §3.4）**

| 路径 | 做法 | 代价 | 前提 |
|---|---|---|---|
| 甲·插件 | 册走 log-only 事件；pre-step 只做注入；**不撤出已上可见面的内容** | 小 | 放弃"撤出" |
| **乙·薄委托** | ~~包装工厂只换 session 子类~~ **❌ 不成立**（§3.4） | — | — |
| 丙·全重写 | v0.6 §三 原样 | 大 | 无 |

**你选了"要撤出" ⇒ 甲出局。** 乙被源码否掉，所以现在只剩丙与下面 §3.5 的两条新路。

### 3.4 ⚠ 复核结论（2026-10-04 夜）：乙路不成立，且我此前一条判断是错的

**（a）乙路（换 session 子类）被否 —— 三重锁**
- `SessionStore.prepare()` 末行硬编码 `return Session.create(...)` / `Session.fromRestore(...)`（`session/src/index.ts:863-889`），返回裸 `Session`，无覆盖槽
- `Session` 的构造是 **private**（`:499`），只有 `create`(`:482`)/`fromRestore`(`:495`) 两个静态入口，且它们返回基类实例 ⇒ **TS 层面写不出子类**（`super()` 没有可达目标）
- `ctx.sessions` 单 provider（`service.ts:57` → `reflect.ts:289-291` 第二个 provider 直接 throw；且 `reflect.set` 只允许原 fiber 覆写 `:254-262`）
- 唯一口子是 `enter(session)` / `announce(session)`（public，`attachments` 是模块私有 `WeakMap<Session,…>`，按对象 key ⇒ 子类实例可作 key）——**但 `AgentLoop` 永远用自己造的那个对象去调它**（`agent-loop/src/index.ts:549, 558`），轮不到我们
- `CreateAgentOptions` 里**没有**传 session 的字段（`agent/src/index.ts:100-133`）
- ⚠ 真正的拦点：`AgentLoop.prepare/setupAndPublish/resumeWith` 全是 **private**（`:459/:625/:662`），`PreparedAgent.publish` 也在 private 链上 ⇒ **包装工厂想复用编排，只能调 public 的 `create/createAgent/resume`，而它们都自己造 session**

**（b）我此前（v0.7 §六-6.5）说"硬不变式把上下文管理与日志写入焊死"—— 措辞过强，需修正**
`agent-loop-invariant` 与 `session-invariant` **是独立 companion 插件，而在本 checkout 的生产 composition 里根本没有被加载**
（`packages/bundle/base/cordis.patch.yml` 451 行内 grep `invariant` = 零命中；它们只在测试宿主里挂：`scripts/test-invariants.ts:46`、`workflow-worker-thread/tests/integration.spec.ts:18-23`）。

⇒ 准确的表述是：**"请求 ≡ deriveMessages()"是结构事实，不是运行时守卫。**
`agent.ts:341` 就是直接取那个方法——**没有任何东西会在运行期拦住你**，你只是要改变那个方法的输出。
这对设计是**好消息**（实施风险比 v0.6 估的低），但**不改变**"投影是唯一入口"这个结构结论。

**（c）真正的新墙：自定义事件的**读侧**白名单**
- `Session.append()` 侧**不查任何事件类型表**（`surface.ts:185-208` 只区分"是否 surface 资格"）⇒ 写进去毫无阻力
- 但**持久化读侧**有一张**生成**的白名单 `KNOWN_SESSION_EVENT_TYPES`（`session/src/known-event-types.ts:19-68`，48 个类型，**全是仓内 `SessionEventMap` 成员**），
  不在其中且不带 `ignorable: true` 的事件会让 `load/resume` 抛 `SessionFormatUnsupportedError`（`session-persistence/src/coordinator.ts:1061-1065`）
- **而 `Session.append` 不写 `ignorable`**（信封只有 type/seq/time/data/±surfaceOp/±sourceEventSeqs，`session/src/index.ts:627-633`）⇒ 插件**无法**自证"可忽略"
- 文件自述：*"Downstream (out-of-repo) plugin events are outside this list by construction; a registration surface for them is deferred until such a consumer exists."*
⇒ **结论：`context/*` 这类自定义事件若写进会话日志，会话之后 resume 会打不开——除非改 DSH 源码。** v0.5/v0.6 都规划了这条路（v0.5 §6-1 把它列为"可接受，但要知道回退版本=旧会话打不开"，其实比那更硬：**不是回退才打不开，是本版本自己也可能打不开**，取决于读取时机与插件是否先挂）。

### 3.5 由此长出的两条新路（取代乙路）

| 路径 | 做法 | 要不要改 DSH 源码 | 代价 |
|---|---|---|---|
| **丙′·册走侧车** | 会话日志**完全不碰**（保持 DSH 标准事件词汇，无 catalog 问题）；册存在**侧车**（`ctx.storage` / `storageDomain`，按 sessionId 分键）+ 内存投影；`deriveMessages()` 由**原型覆写**接入 | **不要** | 中；fork 继承需显式复制侧车 |
| **丙″·改 checkout** | 把 `context/upsert` 等并入 `SessionEventMap`，重跑 `pnpm run gen-persistence-catalog`（脚本在 `scripts/gen-persistence-catalog.ts`，已有 `verify-persistence-catalog` 做 doc-sync 校验）⇒ 册成为**一等日志事件**，天然随 fork/持久化/回放继承 | **要**（forever 维护一份树差） | 中+长期维护 |

**丙′ 的一个意外好处**：侧车按 sessionId/instanceId 建档 ⇒ **"实例级册 + 分支指针"可以住在侧车里，不需要动 DSH 的持久化层** ——
这正好是 §5 开放问题 1（跨 fork 全局面）的那个"要动持久化层"的担心，**在侧车方案里自动消失**。

**路径选择的判据（沿用 v0.8 §六-6.4 的"语义只有一个家"）**：丙′ 让**册的语义只有一个家**（我们的侧车），日志侧零重复；
丙″ 让**日志的语义只有一个家**（DSH 原生），册侧零旁路。**两者都合格，取舍在于"你愿意维护多大的树差"。**

### 3.5.1 ⚠ v0.8 定稿路径：丙′ 的精确形态（2026-10-04 夜，推翻"换子类"与"靠 replace 撤出"两个早期设想）

**动作 = 覆写 `Session.prototype.deriveMessages` 一个方法（约 15 行），不需要子类、不需要 replace、不需要改 DSH 源码。**

```
立项前提（已实读确认）：
  · Session 构造 private + prepare() 硬编码 Session.create ⇒ 子类路线在 TS 层被否（§3.4a）
  · 但 deriveMessages() 是普通原型方法，唯一调用点 agent.ts:341 ⇒ 原型覆写即全量接管
  · 生产 composition 不挂任何 invariant（§3.4b）⇒ 无运行期守卫阻拦
  · Profile patch 明确支持 `!!js` 表达式（desktop/cordis.patch.yml 头部注释原文：
    "a top-level YAML array of loader patch entries … `!!js` expressions allowed"）
    ⇒ 覆写动作可以在**你自己的 profile patch** 里做，不算改 DSH 源码

形态：
  const orig = Session.prototype.deriveMessages
  Session.prototype.deriveMessages = function () {
    const book = books.get(this.id)          // 侧车：按 sessionId 取册
    if (book === undefined) return orig.call(this)   // ← 没登记的会话，行为完全不变（可回滚、可 A/B）
    return book.project(this)                // 只吐「本轮 user 消息 + 已注册条目」
  }

"撤出"的重新定义（**比 §三的 replace 路线干净得多**）：
  撤出 = 从册里去掉那条 ⇒ 下一次投影里它自然不在。
  ⇒ **不需要发 replace tombstone，不碰 surface，日志保持 DSH 原样语义（= 转录/持久化/fork 全都天然正确）。**
  连"工具结果撤不掉（只能截断）"这条限制都不再相关——那是"走 replace"才有的问题。

两条前提未验（P0 必须验）：
  ① 覆写后的投影仍须与 `request/header` 折叠保持一致（无 invariant 守卫，但**若将来挂了 invariant 会炸** ⇒ 我们要么也照写 header，要么明确记录"本 profile 不得挂 invariant"）
  ② fork / resume 时侧车册的继承（fork 的 seed 是日志前缀 ⇒ 册不随 seed 走 ⇒ 必须显式按 parentSession 复制）
```

### 3.6 其余复核要点（影响实现的硬事实）

| 事实 | 含义 |
|---|---|
| `agent/pre-step` 的 `PreStepDecision` **只有 `kind`/`messages` 两个字段**（`runtime-types.ts:52-55`） | 机制说明**不能**在此注；system/tools 在 waterfall **之前**已冻结（`agent.ts:230, 242`）⇒ 机制说明只能走 `system-prompt.section()` |
| pre-step 位于 `turn/start`(`:255`)**之后**、`step/start`(`:279`)**之前** | 此处 append `assistant/message`/`tool/result` 会被 `session-invariant` 拒（无 open step）；`user/message` 与自定义事件无约束 |
| replace 的 `start`/`end` **必须是当前存活面节点**，`sourceEventSeqs` **必须覆盖全部被遮蔽节点** | "撤出" = 覆盖；撤了想回来只能尾部重加 |
| `tool/result` 的 replace **只能改内容、恰好一个当前节点**（`surface.ts:293-318`） | 工具结果的撤出只能是**截断**，不能换成别的消息 |
| 替换者类型**不需要**与被替换者相同（`surface.ts:184-208`） | 一条 `user/message` 可覆盖 `assistant/message` + 其后全部 `tool/result` 的**整个区间** ⇒ 原子撤出单元 |
| `assistant/message` 作 replace 载体时，`session-invariant` 仍要求它指向**当前打开的 step**（`session/src/invariant.ts:118-121` 未豁免）；`tool/result` 的 replace 被豁免（`:130-135`） | 这解释了 compaction 为何用 `user/message` 当 checkpoint ⇒ **我们的占位符也用 `user/message`** |
| `ctx.tokenMeter.measure(session, requestHeader?)` public、深冻结（`token-meter/src/index.ts:116-147`） | §2 缺口 4（预算可见性）可做 |
| `sessionProjections` 的 fold unit：**全同步、纯函数、state 必须 plain JSON、`stateVersion` 非负整数、未命中必须返回同一引用**（`session-projection/src/index.ts:36-82`） | 册的折叠投影可以走它（若册在日志里）；册在侧车时不需要 |
| 只 disable `agent-instructions` + `persona`、保留 `system-prompt` **可行且无人报错**（两者都不 provide 服务、无人 inject） | v0.4 §七-7.4 的禁清单成立；但 `minimal` preset 依赖 `persona` 的 `complete:true` 独占整段 system prompt，disable 会改变它 |



---

## 五、合并后新增的四个开放问题（我不替你答）

1. **跨 fork 的全局面放在哪？** 你在 09-19 turn 56 定过一条口径：*user 消息无视 fork 全局滚动；assistant 历史只按当前分支*。
   v0.8 的册是 per-session（fork 继承前缀），**这条口径没有任何一版落实过**。
   它需要"实例级册 + 分支标签"，而"实例"这个概念在 DSH 里不存在（只有 session 树）。
   ⇒ **要么**接受"册随分支"，**要么**在册条上加 `branch` 维度、并让实例级投影跨 session 汇总（要动持久化层）。
   **这是全案最大的一块未决，比"撤出"更根本。**
2. **标签进不进请求？** 若进（`labelStyle: header`），模型读到自己过去的分类，能形成"我知道我怎么想过"的元结构，但多花 token 且可能干扰生成；
   若不进（`none`），标签只是宿主筛选器，"打标"对模型而言是隐形的（它打了标却看不见自己打的标）。
   你在 du_mem 里已经有一版答案（`[T-xxxx·tN·type]` 前缀是**进去的**）。要不要沿用？
3. **内联打标通道还验不验？** v0.3 押的赌注（`reasoning` 里的 `【…】` 能被解析、不污染可见输出、能随历史回传）**至今未被任何版本验证**。
   在 v0.8 里它不是必需项（标签可以纯走工具通道），但若成立，标签成本会低很多。
4. **fork tree / 观察分支 / 回滚五步**（v0.2 §7、v0.3 §七）在 v0.8 里**整体缺席**。
   它不依赖册，可以并行；但"节点 = 一次观察分支""fork 分身替代 subagent"是你的核心构想之一，
   不落它的话这套系统只做了"上下文管理"，没做"分支作为一等公民"。

---

## 六、附：驳 v0.7（你点的第二件事）

我把 v0.7 当别人的方案来挑，逐条给证据。**有一条是真的错，两条是过度归因，一条是选错了对手。**

### 6.1 真错：我把"不重写"的代价说轻了（§一-7 与 §四 都受影响）

v0.7 §一-7 说"不重写也能满足原则"。**这话有漏洞**：v0.5 路线下，loop 仍然会把自己的 assistant 回复
无条件 append 可见面（`agent.ts:358-367`），tool/result 也一样（`tool-calls.ts:281-288`）。
所以 v0.5 路线的真实形态不是"未经注册的不进请求"，而是：
**"未经注册的不进请求，除了系统本来就写在日志里的那些"**。

更准确的说法是：**v0.5 与 v0.6 的差别不是"能否撤出"，而是"默认状态是连续还是隔离"**——
- v0.5 默认：模型天然看得见上一轮的自己（对话在默认状态下连续）
- v0.6 默认：模型看不见任何东西，除非被册登记（对话在默认状态下隔离，"连续"变成一个需要主动做的动作）

**这个区分比"撤出"更精确，而且它对体验的影响比撤出大得多。** 我原来用"撤出"当岔路口，**是把分歧点选错了一层**：
真正的分歧是**默认态**。撤出只是默认态为"隔离"时的一个附带能力。

### 6.2 过度归因之一：我把"原则没定层"当成了病根

v0.7 §2.1 说判据没指定作用层。事实没错，但**这可能不是病根，而是症状**。
你每次重述原则时，**读者（另一个渡）都在试图让它更严格**——因为方案文档是写给"评审者"看的，
而"更严格"是唯一一种无法被反驳的改进方向。**病根可能是评审姿态本身，不是原则的措辞。**
证据：v0.3→v0.6 每一版都在开头写"上游：vX"，每一版都比上一版更严，而**每一版都没跑过一行代码**。
一个从未跑过的东西，任何"更严格"的重述都是零成本的 —— 这是文档驱动的设计在第 5 版必然出现的行为。

⇒ **如果我这条对，那么加判据、钉作用层都不够；必须让下一版的第一件事是跑，而不是写。**

### 6.3 过度归因之二：我说"你在誊写自己的思考"——部分对

v0.7 §2.2 的批评（注册引用 seq ⇒ agent 要写两遍）**对你 09-19 的原始意图其实不成立**：
你当时的原话是"agent 可以把自己所有的输出注册成思维链，**思维链的内容由 agent 自己写**"——
**你明确要的是"写一遍"，因为你要的不是日志切片，是 agent 自己蒸馏过的版本**
（"有用的信息产生的内部信念更新，而非信息本身"，du_mem U-0029）。

所以正确的表述是：**两种东西都存在，而且都需要**——
- **切片**（引用日志已有内容）：成本为零，保真，用于"我上一步的工具结果是什么"这类
- **创作**（agent 自己写一条）：成本一次生成，是压缩与提炼，用于"我从这一堆里 get 到了什么"

v0.6 只给了后者（`chain_register`）却用引用 seq 实现前者，两个都不在位。**我把"两个都要"错说成了"只要前者"。**

### 6.4 选错了对手：我把"复杂度"当风险，其实风险是"语义重复"

v0.7 §三 花了很多字证明"只需换投影、不必重写循环"，把工程量当成了主要风险。
但丙路（全重写）的真正问题不是"最容易出竞态的 turn/step/inbox"（那句是 v0.6 自己说的），
而是：**重写之后，同一个语义有两份实现**（DSH 的与我们的），
一旦 DSH 升级，两边会静默漂移，而"模型看到的历史"这种东西漂移起来**不会报错，只会悄悄变得不一样**。
⇒ 所以路径选择的第一判据不该是"多少行"，该是"**哪个能让语义只有一个家**"。
按这条：**甲 > 乙 > 丙**（甲零重复但要放弃撤出；乙一份重复但可审计；丙重复最多）。

### 6.5 仍然站得住的（我没能驳倒的）

- 判据必须换（§六三条），因为"自洽性只能被否证"这一条是形式事实。
- 硬不变式把 context 管理与日志写入焊在一起（`invariant.ts:39-42` + `agent.ts:341`）——这是实读，驳不动。
- 先跑空册实验（§五 E1-E3）：**驳它需要先跑它，这本身就是它该先跑的理由。**
- 默认空册、册可从日志重建、render 由生产者烘进 content（三者都是 DSH 的既有约束推出来的）。

---

## 七、下一步（按你在 §六 的裁决重排）

1. **不写下一版方案**，先跑 E1/E2/E3（半天）
2. 同时核乙路可行性（我已发出去核）：`ctx.sessions.prepare` 能否注入自定义 session 实例
3. **只在你回答了 §5 开放问题 1（跨 fork 全局面）之后**，才继续 v0.9——因为它是唯一会改变数据结构的一条
4. v0.9 的形态建议：不是再写一份完整方案，而是**一份能跑的 P0 + 一份"待验清单"**

---

## 附：本文引用的源码事实（2026-10-04 实读）

| 事实 | 位置 |
|---|---|
| surface 资格与 replace 校验（不要求替换者类型相同） | `packages/core/session/src/surface.ts:184-208` |
| `sourceEventSeqs` 必须覆盖全部被遮蔽节点 | `surface.ts:239-242` |
| replace 区间必须都是当前存活面节点 | `surface.ts:337-347`、`applySurfacePlan` `:362-` |
| tool/result replace **只能改内容、恰好一个节点** | `surface.ts:293-318` |
| 投影 = 逐面节点 `deriveEventMessage`，带 `replaceGeneration` 缓存 | `packages/core/session/src/index.ts:726-747` |
| 请求 messages 取 `deriveMessages()`（无钩子） | `packages/core/agent-loop/src/agent.ts:341` |
| 请求重构不变式（逐字相等） | `packages/core/agent-loop/src/invariant.ts:39-52` |
| assistant / tool-result **无条件** append | `agent.ts:358-367` / `tool-calls.ts:281-288` |
| `AgentFactory` 接口（createAgent / resume） | `packages/core/agent/src/index.ts:183-214` |
| 默认 loop 自注册为工厂 | `packages/core/agent-loop/src/index.ts:350` |
| 九项缺口与可编程点全清单 | `dsh侦察-20260930/context-assembly.md` §E/§F |
