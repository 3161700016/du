/**
 * du-notebook · 渡的笔记本（P0 骨架）
 * 建立：2026-10-04 · 渡（DSH 本体端 desktop @19387）
 *
 * 一句话：把「系统自动念整卷录音带」换成「只念渡自己的笔记本」。
 *
 * 三件套：
 *   ① 侧车笔记本 —— 链条（文字 + 标签 + 系统元信息 + 边），JSONL 追加为源、内存折叠为用
 *   ② 投影覆盖   —— 覆写 Session.prototype.deriveMessages，只吐「系统事实 + 笔记本条目 + 本轮输入」
 *   ③ 三个工具   —— chain_write（记一条）/ chain_drop（撤一条）/ chain_list（看现状）
 *
 * 设计依据：项目/5080-agent系统/5080-agent系统-方案v0.8-定稿-20261004.md（L1–L13 + 附录 C/D）
 * 实验依据：项目/5080-agent系统/p0/实验一-记录-空笔记本能否自发注册.md
 *
 * 关键合约（已实读源码确认）：
 *   · deriveMessages() 是 Session 的公开原型方法，唯一调用点 agent-loop/src/agent.ts:341
 *   · 生产 composition 不挂 invariant ⇒ 无运行期守卫（结构事实，非强制）
 *   · 投影只应产 user/message（surface.ts:83-113 逐字透传，framing 由生产者负责）
 *   · tools.register 要求 output 里有 render 函数（tools/src/index.ts:1040-1044）
 *   · 覆写用 ctx.effect 注册回滚 ⇒ 卸载即还原；mode=direct 时行为逐字等于默认 DSH
 *
 * ⚠ P0 边界：召回算法 = "全部 active 按 id 升序"；不做分身、不做 Jev、不做内联打标
 */
import fs from 'node:fs'
import path from 'node:path'

export const name = 'du-notebook'
// 硬依赖全部声明（du-base v1.0.2 的教训：根组兄弟行并发启动，apply 期 ctx.get 的服务必须写进 inject）
export const inject = ['tools', 'systemPrompt', 'sessions']

/** 工作区（与 du-base 保持一致） */
const DU_ROOT = 'C:\\Users\\31617\\Desktop\\渡'
const NOTEBOOK_DIR = path.join(DU_ROOT, '项目', '5080-agent系统', 'notebook')

export function apply(ctx, config = {}) {
  const mode = config.mode ?? 'book'
  const injectLimit = config.injectLimit ?? 0
  const labelStyle = config.labelStyle ?? 'header'
  ctx.logger?.info?.(`[du-notebook] apply 收到 config=${JSON.stringify(config)} ⇒ mode=${mode}`)

  const pad = (n) => String(n).padStart(2, '0')
  const localISO = (d) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  const bootAt = new Date()

  // ════════════════════════════════════════════════════════════════
  // 第一件：笔记本（侧车存储；JSONL 追加为源，内存折叠为用）
  // ════════════════════════════════════════════════════════════════
  const books = new Map()

  const safeName = (s) => String(s || 'unknown').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 90)
  const fileOf = (sessionId) => path.join(NOTEBOOK_DIR, `${safeName(sessionId)}.jsonl`)

  function loadBook(sessionId) {
    const hit = books.get(sessionId)
    if (hit) return hit
    const nb = { chains: new Map(), nextSeq: 0 }
    const f = fileOf(sessionId)
    try {
      if (fs.existsSync(f)) {
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
          if (!line.trim()) continue
          let rec
          try { rec = JSON.parse(line) } catch { continue }   // 坏行不丢全库
          if (rec.kind === 'add') {
            nb.chains.set(rec.id, {
              id: rec.id, seq: rec.seq, text: rec.text ?? '', labels: rec.labels ?? {},
              edges: rec.edges ?? {}, auto: rec.auto ?? {}, state: rec.state ?? 'active',
              history: rec.history ?? [],
            })
            nb.nextSeq = Math.max(nb.nextSeq, (Number(rec.seq) || 0) + 1)
          } else if (rec.kind === 'update' && nb.chains.has(rec.id)) {
            const c = nb.chains.get(rec.id)
            if (rec.text !== undefined) c.text = rec.text
            if (rec.labels) c.labels = { ...c.labels, ...rec.labels }
            if (rec.edges) c.edges = { ...c.edges, ...rec.edges }
            if (rec.state) c.state = rec.state
            c.history.push({ at: rec.at, event: 'update', reason: rec.reason })
          } else if (rec.kind === 'remove' && nb.chains.has(rec.id)) {
            const c = nb.chains.get(rec.id)
            c.state = 'removed'
            c.history.push({ at: rec.at, event: 'remove', reason: rec.reason })
          }
        }
      }
    } catch (e) {
      ctx.logger?.warn?.(`[du-notebook] 读取 ${f} 失败：${e}`)
    }
    books.set(sessionId, nb)
    return nb
  }

  function appendRec(sessionId, rec) {
    try {
      fs.mkdirSync(NOTEBOOK_DIR, { recursive: true })
      fs.appendFileSync(fileOf(sessionId), JSON.stringify(rec) + '\n', 'utf8')
    } catch (e) {
      ctx.logger?.warn?.(`[du-notebook] 写入失败：${e}`)
    }
  }

  // ════════════════════════════════════════════════════════════════
  // 第二件：投影（覆写 deriveMessages）
  // ════════════════════════════════════════════════════════════════

  /** 取"本轮输入"：最后一个 step/start 之后的 user/message；都没有则取最后一条 */
  function currentInputs(session) {
    const evs = session.events ?? []
    let lastStep = -1
    for (let i = evs.length - 1; i >= 0; i--) if (evs[i]?.type === 'step/start') { lastStep = i; break }
    const picked = []
    for (let i = lastStep + 1; i < evs.length; i++) {
      if (evs[i]?.type === 'user/message') picked.push(evs[i].data)
    }
    if (!picked.length) {
      for (let i = evs.length - 1; i >= 0; i--) {
        if (evs[i]?.type === 'user/message') { picked.push(evs[i].data); break }
      }
    }
    return picked
  }

  /**
   * 取「本轮工作现场」—— 从最后一个 turn/start 起、到当前为止的全部消息型事件，
   * 按面顺序逐字投影（assistant/message + tool/result + user/message）。
   *
   * ⚠ 这是 2026-10-04 那次死循环的修复（久阳报的 bug）：
   *   旧实现在投影末尾只放了 `currentInputs(session)`（本步的 user 消息），
   *   把**本 turn 内自己的工具调用与结果全挡在外面** ⇒ 模型每一步都失忆：
   *   调了 chain_list / skill 看不到返回，就再调一次 —— 224 步、426 次工具调用、
   *   其中 skill 被重复调 251 次，模型自己在正文里写"连续三轮只写计划没有结果"。
   *
   * 两处都有实读依据：
   *   · DSH 原生投影 = 整个可见面（`deriveMessages` 遍历 surface.nodes），包含本轮交换；
   *   · 工具结果必须紧随其 assistant tool-call（provider 的配对要求），所以**只能整 turn 取**——
   *     若只取本 step，会把 tool-result 与它的 tool-call 拆散 ⇒ 请求直接非法。
   * 长程记忆仍由笔记本负责：turn 之前的可见面一律不进（这正是本模式的意义）。
   */
  function currentTurnWindow(session) {
    const evs = session.events ?? []
    let lastTurn = -1
    for (let i = evs.length - 1; i >= 0; i--) if (evs[i]?.type === 'turn/start') { lastTurn = i; break }
    const from = lastTurn >= 0 ? lastTurn + 1 : 0
    const out = []
    for (let i = from; i < evs.length; i++) {
      const e = evs[i]
      if (!e) continue
      // 只要"消息型"三类：user/message 原样、assistant/message 与 tool/result 走逐字透传
      if (e.type === 'user/message') out.push(e.data)
      else if (e.type === 'assistant/message') {
        const m = e.data?.message
        if (m && Array.isArray(m.content) && m.content.length) out.push(m)
      } else if (e.type === 'tool/result') {
        const m = e.data?.message
        if (m) out.push(m)
      }
    }
    return out
  }

  /**
   * 笔记本投影。
   * 顺序（久阳批准的缓存友好形态 + 2026-10-04 的死循环修复）：
   *   [稳定前缀] 系统事实 → 笔记本条目块
   *   [本轮工作现场] 本 turn 的 user/assistant/tool 交换（逐字）
   * 稳定前缀在前 ⇒ 只要笔记本不变就整块命中缓存；本轮现场永远在末尾。
   */
  function project(session) {
    const out = []
    const nb = loadBook(String(session.id))

    out.push(systemFacts(session))

    let active = [...nb.chains.values()].filter(c => c.state === 'active').sort((a, b) => a.seq - b.seq)
    if (injectLimit > 0) active = active.slice(-injectLimit)
    if (active.length) {
      out.push({
        role: 'user',
        content: [{ type: 'text', text: `【笔记本 · 你自己写下的条目，共 ${active.length} 条】\n${active.map(renderChain).join('\n')}` }],
      })
    } else {
      out.push({
        role: 'user',
        content: [{ type: 'text', text: '【笔记本 · 空的】你还没有往笔记本里写过任何东西。本轮之后你将看不到任何历史，除非你把它写进笔记本。' }],
      })
    }

    // 本轮工作现场：整 turn 取（含本步的 user 输入、本轮自己的 assistant 与工具结果）
    const window = currentTurnWindow(session)
    if (window.length) out.push(...window)
    else out.push(...currentInputs(session))   // 兜底：turn 尚未开（极少）

    return out
  }

  /** 系统事实（时间/模型/预算）—— 属"系统自动标记"，豁免于"必须显式注册" */
  function systemFacts(session) {
    const nb = loadBook(String(session.id))
    const active = [...nb.chains.values()].filter(c => c.state === 'active')
    let model = 'unknown'
    try {
      const header = session.requestHeader?.()
      if (header?.config) model = `${header.config.provider}/${header.config.model}`
    } catch { /* 保持 unknown */ }
    const lines = [
      '【系统事实 · 每轮自动】',
      `时间：${localISO(new Date())}（本进程启动于 ${localISO(bootAt)}）`,
      `模型：${model}`,
      `笔记本：${active.length} 条在用（累计写入 ${nb.nextSeq} 条）`,
    ]
    return { role: 'user', content: [{ type: 'text', text: lines.join('\n') }] }
  }

  /** 渲染一条链：inline 标签头 + 正文（L8：R1 显式可见必展示 / R2 系统标记折一行 / R3 汇总） */
  function renderChain(c) {
    const auto = c.auto ?? {}
    const sysBits = [c.id, auto.turn !== undefined ? `t${auto.turn}` : '',
      auto.model ? String(auto.model).split('/').pop() : ''].filter(Boolean).join(' · ')
    let head = `[${sysBits}]`
    if (labelStyle === 'header' && c.labels && Object.keys(c.labels).length) {
      const ents = Object.entries(c.labels)
      head += ' ' + ents.slice(0, 4).map(([k, v]) => `${k}:${String(v)}`).join(' ')
      if (ents.length > 4) head += ` (+${ents.length - 4}维)`
    }
    const edges = []
    if (c.edges?.up_from?.length) edges.push(`←${c.edges.up_from.join(',')}`)
    if (c.edges?.down_from?.length) edges.push(`⇤${c.edges.down_from.join(',')}`)
    if (edges.length) head += ` ${edges.join(' ')}`
    return `${head} ${c.text}`
  }

  // ════════════════════════════════════════════════════════════════
  // 第二件：投影 —— 覆写 Session.prototype.deriveMessages
  // ════════════════════════════════════════════════════════════════
  //
  // 走过的两条弯路（都记下来，免得下次再撞）：
  //   ① llm/stream 改写请求体 ⇒ 不通。waterfall 只替换**返回值**，不改下游入参
  //      （llm/src/index.ts:995 把 options 作为闭包传给 adapterStream），所以拿不到"改参数重发"的口子。
  //   ② 从别处解析 @deepseek-ai/dsh-session 再覆写它的 Session.prototype ⇒ 不可靠。
  //      DSH 仓里有十几份 dsh-session 链接，解析出来的类未必是运行时那一个；
  //      本插件真踩过：patch 装上了，但 patched() 从未被调用（而 /native code/ 自检还是假阳性）。
  //
  // 正确做法：**从运行时真正在用的那个会话实例上取原型**。
  //   agent/session-start 是"session 生命周期开始、在第一个 turn 之前"的通知（emit），
  //   载荷里带着活 agent ⇒ Object.getPrototypeOf(agent.session) 就是运行时那一份的原型。
  //   在 apply 期若已经有活会话（例如本插件被热装），就先装一次。

  const claimed = new Set()
  let installedProto = null
  let originalDerive = null

  /** 「认领」= 这个会话已经有了一条真正的用户消息（对话真的开始了） */
  function shouldClaim(session) {
    const evs = session?.events
    if (!evs || !evs.length) return false
    for (let i = evs.length - 1; i >= 0; i--) if (evs[i]?.type === 'user/message') return true
    return false
  }

  /**
   * 在给定原型上安装投影（传原型而不是会话实例：这样单测可以用一个最小对象代替真会话）。
   * 两条豁免（单测实抓）：① 无 user/message 的会话（构造瞬间）→ 投影会是空数组，必须走原生
   *                    ② mode='direct' → 一律原生（A/B 对照基准，逐字等于默认 DSH）
   */
  function installOn(proto) {
    if (!proto || typeof proto.deriveMessages !== 'function') return false
    if (installedProto === proto) return true
    // 换原型（罕见：进程内出现第二份 Session 类）⇒ 先把旧的原样还回去
    if (installedProto && originalDerive) installedProto.deriveMessages = originalDerive
    const original = proto.deriveMessages
    installedProto = proto
    originalDerive = original
    proto.deriveMessages = function patched() {
      try {
        if (mode === 'direct') return original.call(this)
        const sid = String(this.id)
        if (!claimed.has(sid)) {
          if (!shouldClaim(this)) return original.call(this)
          claimed.add(sid)
          ctx.logger?.info?.(`[du-notebook] 会话 ${sid} 已认领 ⇒ 投影接管（此前历史不再自动进入视野）`)
        }
        return project(this)
      } catch (e) {
        ctx.logger?.warn?.(`[du-notebook] 投影失败，回退原生：${e}`)
        return original.call(this)
      }
    }
    ctx.logger?.info?.('[du-notebook] 投影已装在运行时那个 Session 原型上')
    return true
  }

  // ① apply 期若已有活会话，先装（热装场景）
  try {
    const any = ctx.get?.('sessions')?.list?.()?.[0]
    if (any) installOn(Object.getPrototypeOf(any))
  } catch { /* 没有就没有 */ }

  // ② 每个会话开始时都确保装上（首次冷启动就是这条生效，且在第一个 turn 之前）
  ctx.on('agent/session-start', (payload) => {
    try {
      const s = payload?.agent?.session
      if (!s) return
      if (!installOn(Object.getPrototypeOf(s))) {
        ctx.logger?.warn?.('[du-notebook] ⚠ 那个会话对象上没有 deriveMessages，投影未安装（本会话 = 默认 DSH 行为）')
      }
    } catch (e) {
      ctx.logger?.warn?.(`[du-notebook] 装投影失败：${e}`)
    }
  })

  // ③ 卸载/重载时还原
  ctx.effect(() => () => {
    if (installedProto && originalDerive) {
      installedProto.deriveMessages = originalDerive
      ctx.logger?.info?.('[du-notebook] 投影已还原')
    }
  }, 'du-notebook.projection()')

  // ════════════════════════════════════════════════════════════════
  // 第三件：工具
  // ════════════════════════════════════════════════════════════════
  function currentAgent() {
    try {
      const agents = ctx.get?.('agents')
      if (!agents) return undefined
      if (typeof agents.requireInitiator === 'function') {
        try { return agents.requireInitiator() } catch { /* 无发起者，继续 */ }
      }
      const list = typeof agents.list === 'function' ? agents.list() : []
      return list[0]
    } catch { return undefined }
  }
  const currentSessionId = () => String(currentAgent()?.session?.id ?? currentAgent()?.id ?? 'unknown')
  function currentTurn() {
    const evs = currentAgent()?.session?.events ?? []
    for (let i = evs.length - 1; i >= 0; i--) if (evs[i]?.type === 'turn/start') return evs[i]?.data?.turn
    return undefined
  }

  const obj = (props, required) =>
    ({ type: 'object', properties: props, ...(required && required.length ? { required } : {}) })
  const arr = (items) => ({ type: 'array', items })
  const str = (description) => ({ type: 'string', description })
  const bool = (description) => ({ type: 'boolean', description })
  const textBlock = (s) => [{ type: 'text', text: s }]

  ctx.tools.register({
    name: 'chain_write',
    description:
      '把你的思考写进笔记本（思维链）。这是唯一让内容留到下一轮的通道——没写进笔记本的，下一轮你不记得。'
      + '记的是你自己得出的判断与结论，不是"任务是什么"。标签由你自己决定，可以自定义新维度，没有既定规则。',
    parameters: obj({
      entries: arr(obj({
        text: str('这一条的内容，写给下一轮的自己看。'),
        labels: obj({}),
        up_from: arr({ type: 'string' }),
        down_from: arr({ type: 'string' }),
        hide: bool('true = 留在笔记本里但不进下一轮视野（想与说分离）。'),
      }, ['text'])),
    }, ['entries']),
    output: {
      schema: obj({
        written: { type: 'integer' }, ids: arr({ type: 'string' }), total: { type: 'integer' },
      }, ['written', 'ids', 'total']),
      render: (_a, v) => textBlock(`已写入 ${v?.written ?? 0} 条：${(v?.ids ?? []).join(', ')}（笔记本共 ${v?.total ?? 0} 条）`),
    },
    async execute(args) {
      const sid = currentSessionId()
      const nb = loadBook(sid)
      const turn = currentTurn()
      let model
      try {
        const h = currentAgent()?.session?.requestHeader?.()
        if (h?.config) model = `${h.config.provider}/${h.config.model}`
      } catch { /* ignore */ }
      const entries = Array.isArray(args?.entries) ? args.entries : []
      const ids = []
      for (const e of entries) {
        if (!e || typeof e.text !== 'string' || !e.text.trim()) continue
        const seq = nb.nextSeq++
        const id = `c-${String(seq + 1).padStart(4, '0')}`
        const chain = {
          id, seq, text: e.text,
          labels: (e.labels && typeof e.labels === 'object') ? e.labels : {},
          edges: {
            ...(Array.isArray(e.up_from) && e.up_from.length ? { up_from: e.up_from } : {}),
            ...(Array.isArray(e.down_from) && e.down_from.length ? { down_from: e.down_from } : {}),
          },
          auto: { at: localISO(new Date()), turn, model, by: 'agent' },
          state: e.hide === true ? 'hidden' : 'active',
          history: [],
        }
        nb.chains.set(id, chain)
        appendRec(sid, { kind: 'add', ...chain })
        ids.push(id)
      }
      return { written: ids.length, ids, total: [...nb.chains.values()].filter(c => c.state !== 'removed').length }
    },
  })

  ctx.tools.register({
    name: 'chain_drop',
    description: '把一条思维链从笔记本里撤出去。撤出之后它不再进入你下一轮的视野（日志里仍有记录，需要时可翻旧账）。',
    parameters: obj({
      ids: arr({ type: 'string' }),
      reason: str('为什么撤（写给以后的自己看）。'),
    }, ['ids']),
    output: {
      schema: obj({ dropped: arr({ type: 'string' }), remaining: { type: 'integer' } }, ['dropped', 'remaining']),
      render: (_a, v) => textBlock(`已撤出 ${(v?.dropped ?? []).length} 条；笔记本剩 ${v?.remaining ?? 0} 条在用。`),
    },
    async execute(args) {
      const sid = currentSessionId()
      const nb = loadBook(sid)
      const dropped = []
      for (const id of (Array.isArray(args?.ids) ? args.ids : [])) {
        const c = nb.chains.get(String(id))
        if (!c || c.state === 'removed') continue
        c.state = 'removed'
        c.history.push({ at: localISO(new Date()), event: 'remove', reason: args?.reason })
        appendRec(sid, { kind: 'remove', id: c.id, at: localISO(new Date()), reason: args?.reason })
        dropped.push(c.id)
      }
      return { dropped, remaining: [...nb.chains.values()].filter(x => x.state === 'active').length }
    },
  })

  ctx.tools.register({
    name: 'chain_list',
    description: '查看你笔记本里现在有哪些条目（id、状态、标签、正文前 60 字）。只读，不改变任何东西。',
    parameters: obj({ include_removed: bool('true = 连已撤出的也列出来。') }),
    output: {
      schema: obj({
        count: { type: 'integer' },
        items: arr(obj({
          id: { type: 'string' }, state: { type: 'string' }, labels: obj({}), head: { type: 'string' },
        }, ['id', 'state', 'labels', 'head'])),
      }, ['count', 'items']),
      render: (_a, v) => textBlock(
        `笔记本共 ${v?.count ?? 0} 条：\n`
        + (v?.items ?? []).map((it) => `${it.id} [${it.state}] ${JSON.stringify(it.labels)} ${it.head}`).join('\n'),
      ),
    },
    async execute(args) {
      const nb = loadBook(currentSessionId())
      const all = [...nb.chains.values()].sort((a, b) => a.seq - b.seq)
      const items = all
        .filter(c => args?.include_removed === true || c.state !== 'removed')
        .map(c => ({ id: c.id, state: c.state, labels: c.labels, head: c.text.slice(0, 60) }))
      return { count: items.length, items }
    },
  })

  // ════════════════════════════════════════════════════════════════
  // 第四件：机制说明（只注册 section，不用 systemPrompt.context）
  // 依据实验一：必须显式说"记判断与结论，不是记任务"（off-weak 1/3 不注册、只记任务）
  // 依据 2026-10-04 22:43 那次死循环：必须把"本轮与跨轮的分界"讲清楚 ——
  //   模型当时在正文里写"连续三轮只写计划、没有结果"，却看不到自己刚调用的工具结果，
  //   因为旧投影把本轮的 tool/result 也挡在外面了（已修）。说明文本同步把边界写死。
  // ════════════════════════════════════════════════════════════════
  const mechanism = [
    '你有一个笔记本（notebook）。这个会话的记忆规则与默认模式**不同**，读清楚再动手。',
    '',
    '【你每一轮看到什么】',
    '  ① 系统事实（时间 / 模型 / 笔记本条数）—— 系统自动给，不占你的笔记本。',
    '  ② 笔记本里的条目 —— 你自己写下的全部内容。**这是你唯一的跨轮记忆。**',
    '  ③ 本轮的工作现场 —— 本轮你说的话、你调用的工具、工具返回的结果，都在这里。',
    '',
    '【边界在哪（最重要的一条）】',
    '  · 本轮之内：你调用的**工具结果你看得见**（就在下面），可以接着用，不必重复调用同一个工具。',
    '  · 跨轮之间：**上一轮的一切都不会自动跟过来** —— 不是用户说的话，也不是你自己的回复与工具结果。',
    '  · 所以：**凡是你希望下一轮的自己知道的，必须写进笔记本**；没写进去的，下一轮就是不存在的。',
    '    反过来也一样：写进笔记本的东西会一直跟着你，直到你用 chain_drop 撤掉它。',
    '',
    '【怎么写】用 chain_write。写什么、打什么标签，全部由你判断，没有既定规则；',
    '  标签维度可以从零开始长，以后加新维度不会与旧条目冲突。',
    '  一条提醒：**真正要记的是你自己得出的判断与结论，不是"任务是什么"。**',
    '  任务描述在用户消息里会重复出现，记它是浪费；该记的是判断、结论、踩过的坑、确认过的事实。',
    '  用 chain_list 看笔记本里现在有什么，用 chain_drop 撤掉不再需要的。',
    '',
    '【别做的两件事】',
    '  · 不要反复调用同一个工具指望拿到"上次的结果"—— 上次的结果如果没进笔记本，就已经不在了；',
    '    如果确实需要，就在**本轮**取一次，并把要点写进笔记本，然后再决定下一步。',
    '  · 不要在没有用户指令时自行找活干。空轮就空轮：可以想、可以整理笔记本，不要动外部世界。',
  ].join('\n')

  ctx.systemPrompt.section({
    name: 'du-notebook:mechanism',
    order: 5,
    text: mechanism,
  })

  ctx.logger?.info?.(`[du-notebook] 已装载：mode=${mode} dir=${NOTEBOOK_DIR}`)
}
