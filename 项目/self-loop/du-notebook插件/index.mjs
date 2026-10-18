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
import { fileURLToPath } from 'node:url'

export const name = 'du-notebook'
// 硬依赖全部声明（du-base v1.0.2 的教训：根组兄弟行并发启动，apply 期 ctx.get 的服务必须写进 inject）
export const inject = ['tools', 'systemPrompt', 'sessions']

/** 工作区（与 du-base 保持一致）。实例文件不放这里，放进会话的工作目录。 */
const DU_ROOT = 'C:\\Users\\31617\\Desktop\\渡'
const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_SOUL = path.join(PLUGIN_DIR, 'default-soul.txt')
const DEFAULT_LAYERS = path.join(PLUGIN_DIR, 'default-layers.json')

export function apply(ctx, config = {}) {
  const mode = config.mode ?? 'book'
  const injectLimit = config.injectLimit ?? 0
  const labelStyle = config.labelStyle ?? 'header'
  const sinkAt = config.sinkAt ?? 30
  const cap = config.cap ?? 50
  ctx.logger?.info?.(`[du-notebook] apply 收到 config=${JSON.stringify(config)} ⇒ mode=${mode}`)

  const pad = (n) => String(n).padStart(2, '0')
  const localISO = (d) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  const bootAt = new Date()

  // ════════════════════════════════════════════════════════════════
  // 第一件：笔记本（侧车存储；JSONL 追加为源，内存折叠为用）
  // ════════════════════════════════════════════════════════════════
  const books = new Map()

  function locate(session) {
    const raw = session?.header?.cwd
    const cwd = (typeof raw === 'string' && path.isAbsolute(raw))
      ? path.resolve(raw)
      : path.join(DU_ROOT, '项目', 'self-loop', '_no-cwd')
    return {
      cwd,
      soul: path.join(cwd, 'soul.txt'),
      dir: path.join(cwd, 'self-loop'),
      tape: path.join(cwd, 'self-loop', 'tape.jsonl'),
      layers: path.join(cwd, 'self-loop', 'layers.json'),
      cache: path.join(cwd, 'self-loop', 'cache'),
      manifest: path.join(cwd, 'self-loop', 'instance.json'),
    }
  }

  function ensureInstance(loc) {
    fs.mkdirSync(loc.dir, { recursive: true })
    if (!fs.existsSync(loc.soul)) {
      const template = fs.existsSync(DEFAULT_SOUL)
        ? fs.readFileSync(DEFAULT_SOUL, 'utf8')
        : '（default-soul.txt 缺失。这是本目录的 Soul，第0层。）\n'
      const preface = [
        '本文件是这个工作目录的 Soul（第0层）。',
        '同一目录里新开的笔记本会话共用它，也共用 self-loop/tape.jsonl。',
        '改这个文件就是改底层；下一轮投影才换上新内容。文件写入仍走原来的确认，不改 system prompt。',
        '下面是建档时从插件默认模板写入的文本。',
        '',
        '',
      ].join('\n')
      fs.writeFileSync(loc.soul, preface + template, 'utf8')
    }
    if (!fs.existsSync(loc.tape)) {
      fs.writeFileSync(loc.tape, '', 'utf8')
      seedStarterRules(loc)
    }
    if (!fs.existsSync(loc.layers)) {
      const raw = fs.existsSync(DEFAULT_LAYERS)
        ? fs.readFileSync(DEFAULT_LAYERS, 'utf8')
        : JSON.stringify({ sinkAt: 30, cap: 50, layers: [{ id: 'L3', sink: 'never', types: ['*'] }] }, null, 2)
      fs.writeFileSync(loc.layers, raw.endsWith('\n') ? raw : raw + '\n', 'utf8')
    }
    fs.mkdirSync(loc.cache, { recursive: true })
    const cacheReadme = path.join(loc.cache, 'README.txt')
    if (!fs.existsSync(cacheReadme)) {
      fs.writeFileSync(cacheReadme, [
        '缓存层。把多轮都要看见的纯文本放在这里。',
        '文件名必须以数字编号开头，例如 001-说明.md、002-协议.txt、010-表.csv。',
        '允许后缀：txt md markdown jsonl csv json tsv log yml yaml。',
        '按编号从小到大注入，排在 Soul 之后、笔记本之前。',
        '不占 50 条，不自动压缩。拿走文件就是卸载。',
        '本说明没有编号，不会被注入。',
        '',
      ].join('\n'), 'utf8')
    }
    if (!fs.existsSync(loc.manifest)) {
      fs.writeFileSync(loc.manifest, JSON.stringify({
        createdAt: localISO(new Date()),
        soul: 'soul.txt',
        tape: 'self-loop/tape.jsonl',
        layers: 'self-loop/layers.json',
        cache: 'self-loop/cache/',
        note: '笔记本是录音带的折叠，不另存一份。缓存文件按编号排在 Soul 之后。',
      }, null, 2) + '\n', 'utf8')
    }
  }

  function seedStarterRules(loc) {
    const starters = [
      ['说', '要跨轮留下的答复，先用这个类型登记，再原样输出。没登记的话，下一轮看不见自己说过什么，也不知道漏了哪句。'],
      ['判断', '只写已经站住、能独立读懂的结论。不复述任务，不写「继续推进」。'],
      ['坑', '写错在哪、当时为什么没看见、下次怎么认。没写进链的错误，下一轮不在视野里：你会再犯，并且不知道自己犯过。'],
      ['纪律', '以后每次都照做的规矩。做完的计划要补结果或撤掉。不要把这份 Soul 再抄进笔记本，它每轮都在。'],
    ]
    const lines = starters.map(([verb, text], index) => JSON.stringify({
      kind: 'add',
      id: `c-${String(index + 1).padStart(4, '0')}`,
      seq: index,
      text,
      labels: { 类型: '元规则', 动词: verb, 层级: '第一层' },
      edges: {},
      model: 'template',
      auto: { at: localISO(new Date()), model: 'template', by: 'system', once: false },
      state: 'active',
      history: [],
    })).join('\n') + '\n'
    fs.appendFileSync(loc.tape, lines, 'utf8')
  }

  function loadBook(session) {
    const loc = locate(session)
    ensureInstance(loc)
    const hit = books.get(loc.tape)
    if (hit) return hit
    const nb = { chains: new Map(), nextSeq: 0, loc }
    const f = loc.tape
    try {
      if (fs.existsSync(f)) {
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
          if (!line.trim()) continue
          let rec
          try { rec = JSON.parse(line) } catch { continue }   // 坏行不丢全库
          if (rec.kind === 'add') {
            nb.chains.set(rec.id, {
              id: rec.id, seq: rec.seq, text: rec.text ?? '', labels: rec.labels ?? {},
              edges: rec.edges ?? {}, auto: rec.auto ?? {}, model: rec.model ?? rec.auto?.model,
              state: rec.state ?? 'active',
              history: rec.history ?? [],
            })
            nb.nextSeq = Math.max(nb.nextSeq, (Number(rec.seq) || 0) + 1)
          } else if (rec.kind === 'update' && nb.chains.has(rec.id)) {
            const c = nb.chains.get(rec.id)
            if (rec.text !== undefined) c.text = rec.text
            if (rec.labels) c.labels = { ...c.labels, ...rec.labels }
            if (rec.edges) c.edges = { ...c.edges, ...rec.edges }
            if (rec.auto) c.auto = rec.auto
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
    books.set(loc.tape, nb)
    return nb
  }

  function appendRec(nb, rec) {
    try {
      ensureInstance(nb.loc)
      fs.appendFileSync(nb.loc.tape, JSON.stringify(rec) + '\n', 'utf8')
    } catch (e) {
      ctx.logger?.warn?.(`[du-notebook] 写入失败：${e}`)
    }
  }

  function readSoul(session) {
    const loc = locate(session)
    ensureInstance(loc)
    try { return fs.readFileSync(loc.soul, 'utf8') } catch { return '' }
  }

  const CACHE_EXT = new Set(['txt', 'md', 'markdown', 'jsonl', 'csv', 'json', 'tsv', 'log', 'yml', 'yaml'])
  const CACHE_NAME = /^(\d+)(?:[-_.].*)?\.([a-z0-9]+)$/i
  const CACHE_MAX_CHARS = 100000

  function readCache(session) {
    const loc = locate(session)
    ensureInstance(loc)
    let names = []
    try { names = fs.readdirSync(loc.cache) } catch { names = [] }
    const accepted = []
    const skipped = []
    for (const name of names) {
      if (name === 'README.txt') continue
      const full = path.join(loc.cache, name)
      let stat
      try { stat = fs.statSync(full) } catch { continue }
      if (!stat.isFile()) continue
      const match = CACHE_NAME.exec(name)
      const ext = match ? match[2].toLowerCase() : ''
      if (!match || !CACHE_EXT.has(ext)) {
        skipped.push(`${name}（文件名须为 001-标题.md 这类编号）`)
        continue
      }
      let raw
      try { raw = fs.readFileSync(full) } catch {
        skipped.push(`${name}（读失败）`)
        continue
      }
      if (raw.includes(0)) {
        skipped.push(`${name}（不是纯文本）`)
        continue
      }
      const text = raw.toString('utf8').replace(/\s+$/, '')
      if (text.length > CACHE_MAX_CHARS) {
        skipped.push(`${name}（超过 10 万字，未注入）`)
        continue
      }
      accepted.push({ n: Number(match[1]), name, text })
    }
    accepted.sort((a, b) => a.n - b.n || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return { dir: loc.cache, accepted, skipped }
  }

  function cacheMessage(pack) {
    if (!pack.accepted.length) {
      return [
        '【缓存层 · 空 · 不滚动】',
        `目录：${pack.dir}`,
        '把纯文本放进来才会注入。文件名必须以数字编号开头，例如 001-说明.md、002-协议.txt。',
        '只接受 txt、md、jsonl、csv、json、tsv、log、yml、yaml。按编号升序，排在 Soul 之后、笔记本之前。',
        '不占 50 条，不自动压缩。装卸只能手动增删文件。',
      ].join('\n')
    }
    const parts = [
      `【缓存层 · ${pack.accepted.length} 个文件 · 不滚动】`,
      `目录：${pack.dir}`,
      '按编号升序。此层在 Soul 之后、笔记本之前，不占 50 条，不自动压缩。',
    ]
    for (const file of pack.accepted) {
      parts.push('', `【${String(file.n).padStart(3, '0')} · ${file.name}】`, file.text)
    }
    return parts.join('\n')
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
   *   [第0层] 工作目录 soul.txt。同一目录的会话共用，不进编号。
   *   [第三层] 普通思维链，按编号升序。超过 sinkAt 时，元规则从这里拿出去沉底。
   *   [第一层 · 沉底] 历史摘要始终在底部；元规则在条数超过 sinkAt 后也沉底，并标层级。
   *   [本轮工作现场] 本 turn 的 user/assistant/tool 交换（逐字）
   *   [系统尾条] 一条真正的思维链：占连续编号，本轮更新正文，下轮撤出视野，编号不回收。
   */
  function project(session) {
    settle(session)
    const out = []
    const soulText = readSoul(session).replace(/\s+$/, '')
    out.push({
      role: 'user',
      content: [{ type: 'text', text: `【Soul · 第0层 · ${locate(session).soul}】\n${soulText}` }],
    })
    const cache = readCache(session)
    out.push({ role: 'user', content: [{ type: 'text', text: cacheMessage(cache) }] })
    const nb = loadBook(session)
    const rules = readLayers(session)
    const content = [...nb.chains.values()].filter(c => c.state === 'active' && !isOnceSystem(c)).sort(bySeq)
    const placed = content.map(c => ({ chain: c, layer: layerOf(rules, c) }))
    const over = content.length > rules.sinkAt
    const sunk = new Map()
    let rolling = []
    for (const item of placed) {
      const sinks = item.layer.sink === 'always' || (item.layer.sink === 'over' && over)
      if (!sinks) rolling.push(item.chain)
      else {
        if (!sunk.has(item.layer.id)) sunk.set(item.layer.id, [])
        sunk.get(item.layer.id).push(item.chain)
      }
    }
    if (injectLimit > 0) rolling = rolling.slice(-injectLimit)
    const rollingLayer = rules.layers.find(layer => layer.sink === 'never')
    const lines = []
    if (rolling.length) lines.push(...rolling.map(c => renderChain(c, over ? rollingLayer?.id : null)))
    const sunkLayers = rules.layers.filter(layer => layer.sink !== 'never')
    for (const layer of [...sunkLayers].reverse()) {
      const items = sunk.get(layer.id)
      if (!items?.length) continue
      lines.push(`【沉底 · ${layer.id}${layer.sink === 'over' ? ` · 超过 ${rules.sinkAt} 条` : ''}】`)
      lines.push(...items.map(c => renderChain(c, layer.id)))
    }
    const compressible = placed.filter(item => item.layer.sink === 'never').map(item => item.chain)
    const protectedCount = content.length - compressible.length
    if (!lines.length) {
      out.push({
        role: 'user',
        content: [{ type: 'text', text: '【笔记本 · 空的】你还没有往笔记本里写过任何东西。本轮之后你将看不到任何历史，除非你把它写进笔记本。' }],
      })
    } else {
      out.push({
        role: 'user',
        content: [{ type: 'text', text: `【笔记本 · 你自己写下的条目，共 ${content.length} 条】\n${lines.join('\n')}` }],
      })
    }

    const windowMsgs = currentTurnWindow(session)
    if (windowMsgs.length) out.push(...windowMsgs)
    else out.push(...currentInputs(session))

    const sys = ensureSystem(session, out, { working: compressible, sunk: protectedCount, rules, skipped: cache.skipped })
    if (sys) out.push({ role: 'user', content: [{ type: 'text', text: sys.text }] })
    return out
  }

  const bySeq = (a, b) => a.seq - b.seq
  const chainType = (c) => c?.labels?.类型 ?? c?.labels?.type
  const isOnceSystem = (c) => chainType(c) === '系统' && c?.auto?.once === true
  const FALLBACK_LAYERS = [
    { id: 'L1', sink: 'always', types: ['历史摘要'] },
    { id: 'L2', sink: 'over', types: ['元规则'] },
    { id: 'L3', sink: 'never', types: ['*'] },
  ]

  function readLayers(session) {
    const loc = locate(session)
    ensureInstance(loc)
    try {
      const raw = JSON.parse(fs.readFileSync(loc.layers, 'utf8'))
      const layers = Array.isArray(raw.layers)
        ? raw.layers.filter(layer => layer && typeof layer.id === 'string' && Array.isArray(layer.types))
        : []
      if (!layers.length) throw new Error('layers 为空')
      const sinkAtFile = Number(raw.sinkAt)
      const capFile = Number(raw.cap)
      return {
        sinkAt: sinkAtFile > 0 ? sinkAtFile : sinkAt,
        cap: capFile > 0 ? capFile : cap,
        layers,
        path: loc.layers,
      }
    } catch (e) {
      ctx.logger?.warn?.(`[du-notebook] layers.json 读不了，用内置默认：${e}`)
      return { sinkAt, cap, layers: FALLBACK_LAYERS, path: locate(session).layers }
    }
  }

  function layerOf(rules, chain) {
    const kind = chainType(chain)
    for (const layer of rules.layers) {
      if (layer.types.includes(kind) || layer.types.includes('*')) return layer
    }
    return { id: 'L3', sink: 'never', types: ['*'] }
  }
  const STRUCTURAL = new Set(['元规则', '历史摘要', '系统'])

  function turnOf(session) {
    const evs = session?.events ?? []
    for (let i = evs.length - 1; i >= 0; i--) {
      if (evs[i]?.type === 'turn/start') return evs[i]?.data?.turn ?? 0
    }
    return 0
  }

  function titleOf(c) {
    const line = String(c?.text || '').split('\n')[0].trim()
    return line.length > 40 ? line.slice(0, 40) + '…' : line
  }

  function allocate(nb) {
    const seq = nb.nextSeq++
    return { seq, id: `c-${String(seq + 1).padStart(4, '0')}` }
  }

  function putChain(nb, chain) {
    nb.chains.set(chain.id, chain)
    appendRec(nb, { kind: 'add', ...chain })
    return chain
  }

  function patchChain(nb, chain, patch, reason) {
    if (patch.text !== undefined) chain.text = patch.text
    if (patch.labels) chain.labels = { ...chain.labels, ...patch.labels }
    if (patch.auto) chain.auto = { ...chain.auto, ...patch.auto }
    if (patch.state) chain.state = patch.state
    chain.history.push({ at: localISO(new Date()), event: 'update', reason })
    appendRec(nb, {
      kind: 'update', id: chain.id, at: localISO(new Date()), reason,
      ...(patch.text !== undefined ? { text: chain.text } : {}),
      ...(patch.labels ? { labels: chain.labels } : {}),
      ...(patch.auto ? { auto: chain.auto } : {}),
      ...(patch.state ? { state: chain.state } : {}),
    })
  }

  function removeChain(nb, chain, reason) {
    chain.state = 'removed'
    chain.history.push({ at: localISO(new Date()), event: 'remove', reason })
    appendRec(nb, { kind: 'remove', id: chain.id, at: localISO(new Date()), reason })
  }

  function coveredBy(chain, id) {
    const listed = chain.labels?.覆盖
    if (Array.isArray(listed) && listed.map(String).includes(String(id))) return true
    return String(chain.text || '').includes(String(id))
  }

  function compressWarned(nb, warning, turn, model) {
    const ids = Array.isArray(warning.auto?.compress) ? warning.auto.compress : []
    const still = ids.filter(id => nb.chains.get(id)?.state === 'active')
    if (!still.length) return
    const later = [...nb.chains.values()].filter(c =>
      c.state === 'active' && chainType(c) === '历史摘要' && c.seq > warning.seq)
    const uncovered = still.filter(id => !later.some(c => coveredBy(c, id)))
    if (uncovered.length) {
      const { seq, id } = allocate(nb)
      putChain(nb, {
        id, seq,
        text: uncovered.map(cid => `${cid} ${titleOf(nb.chains.get(cid))}`).join('\n'),
        labels: { 类型: '历史摘要', 层级: '第一层', 覆盖: uncovered },
        edges: {},
        model,
        auto: { at: localISO(new Date()), turn, model, by: 'system', once: false },
        state: 'active',
        history: [],
      })
    }
    const summaryId = [...nb.chains.values()].filter(c => chainType(c) === '历史摘要').sort(bySeq).at(-1)?.id
    for (const id of still) {
      const c = nb.chains.get(id)
      if (c?.state === 'active') removeChain(nb, c, `压缩进 ${summaryId || '历史摘要'}`)
    }
  }

  function settle(session) {
    const nb = loadBook(session)
    const turn = turnOf(session)
    const sid = String(session.id)
    for (const c of [...nb.chains.values()]) {
      if (c.state !== 'active' || !isOnceSystem(c)) continue
      if (c.auto?.session && c.auto.session !== sid) continue
      if (c.auto?.turn === turn && c.auto?.session === sid) continue
      compressWarned(nb, c, turn, modelOf(session))
      removeChain(nb, c, '一次性系统条，下轮撤出视野，编号不回收')
    }
  }

  function overflowOf(working, sunkCount, limit) {
    const room = Math.max(0, limit - sunkCount - 1)
    if (working.length <= room) return []
    return [...working].sort(bySeq).slice(0, working.length - room)
  }

  function visibleChars(message) {
    let n = 0
    const walk = (node) => {
      if (node == null) return
      if (typeof node === 'string') { n += node.length; return }
      if (Array.isArray(node)) { for (const item of node) walk(item); return }
      if (typeof node === 'object') {
        if (typeof node.text === 'string') n += node.text.length
        else if (node.content != null) walk(node.content)
      }
    }
    walk(message?.content)
    return n
  }

  function contextWindowOf(session) {
    const evs = session?.events ?? []
    for (let i = evs.length - 1; i >= 0; i--) {
      if (evs[i]?.type !== 'request/context') continue
      const window = evs[i].data?.contextWindow
      if (typeof window === 'number') return window
    }
    return undefined
  }

  function modelOf(session) {
    try {
      const header = session.requestHeader?.()
      if (header?.config) return `${header.config.provider}/${header.config.model}`
    } catch { /* 保持 unknown */ }
    return 'unknown'
  }

  function systemText(session, prior, chain, groups, overflow) {
    let chars = 0
    for (const message of prior) chars += visibleChars(message)
    const window = contextWindowOf(session)
    const hints = Array.isArray(config.systemHints)
      ? config.systemHints.filter(item => typeof item === 'string' && item.trim())
      : []
    const lines = [
      '【系统 · 标签:系统 · 不滚动 · 本轮一次性】',
      `编号：${chain.id}。本条占连续编号；下轮撤出视野，编号不回收。`,
      `时间：${localISO(new Date())}（本进程启动于 ${localISO(bootAt)}）`,
      `模型：${modelOf(session)}`,
      `截至本条之前：${prior.length} 条消息，${chars} 字符（可见文本，不是分词器 token）。`,
    ]
    if (window) lines.push(`上下文窗口：${window}（request/context 的声明值；与上面的字符数不是同一单位）。`)
    const rules = groups.rules
    lines.push(`笔记本：在用 ${groups.working.length + groups.sunk} 条（滚动 ${groups.working.length} / 沉底 ${groups.sunk}）。沉底线 ${rules.sinkAt}，上限 ${rules.cap}。`)
    lines.push(`排序文件：${rules.path}`)
    if (groups.working.length + groups.sunk > rules.sinkAt) {
      lines.push('已过沉底线。哪一类沉到哪一层，以 layers.json 为准，不是写在条目上的「层级」标签。')
    }
    if (overflow.length) {
      lines.push('下一轮将把这些第三层思维链压成一条标签为「历史摘要」的系统思维链，沉入底部。摘要只留题目和编号。')
      lines.push('你要是想自己写这则摘要：本轮 chain_write 一条，labels 用 {类型:"历史摘要", 层级:"第一层", 覆盖:[这些编号]}，正文只写每条的题目。你不写，下一轮由系统只保留题目和编号。')
      for (const item of overflow) lines.push(`- ${item.id} ${titleOf(item)}`)
    }
    if (hints.length) {
      lines.push('扩展提示：')
      for (const hint of hints) lines.push(`- ${hint.trim()}`)
    }
    if (groups.skipped?.length) {
      lines.push('缓存文件夹里这些文件没有注入：')
      for (const item of groups.skipped) lines.push(`- ${item}`)
    }
    return lines.join('\n')
  }

  function ensureSystem(session, prior, groups) {
    const sid = String(session.id)
    const nb = loadBook(session)
    const turn = turnOf(session)
    const model = modelOf(session)
    const mine = (c) => isOnceSystem(c) && c.auto?.turn === turn && c.auto?.session === sid
    let chain = [...nb.chains.values()].find(c => c.state === 'active' && mine(c))
    if (!chain && [...nb.chains.values()].some(c => c.state === 'removed' && mine(c))) return null
    if (!chain) {
      const { seq, id } = allocate(nb)
      chain = putChain(nb, {
        id, seq, text: '…',
        labels: { 类型: '系统', 层级: '事实' },
        edges: {},
        model,
        auto: { at: localISO(new Date()), turn, model, by: 'system', once: true, session: sid, compress: [] },
        state: 'active',
        history: [],
      })
    }
    const overflow = overflowOf(groups.working, groups.sunk, groups.rules.cap)
    const text = systemText(session, prior, chain, groups, overflow)
    const compress = overflow.map(c => c.id)
    const sameText = chain.text === text
    const sameList = JSON.stringify(chain.auto?.compress ?? []) === JSON.stringify(compress)
    if (!sameText || !sameList) {
      patchChain(nb, chain, {
        text,
        auto: { ...chain.auto, model, compress, session: sid },
      }, '本轮系统条刷新')
    }
    return chain
  }

  /** 渲染一条链：inline 标签头 + 正文。layer 只在沉底时补上，不改存储。 */
  function renderChain(c, layer) {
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
    if (layer && !c.labels?.层级) head += ` 层级:${layer}`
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
      '把你的思考写进笔记本（思维链）。这是唯一让内容留到下一轮的通道。'
      + '动词标签（类型）必须先有一条元规则：labels={类型:"元规则", 动词:"说", 层级:"第一层"}，正文写这个动词干什么。'
      + '上下文里没有对应元规则时，这个类型会被拒绝。元规则、历史摘要、系统三种类型除外。'
      + '记判断与结论，不要记任务描述。',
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
        rejected: arr(obj({ verb: { type: 'string' }, reason: { type: 'string' } })),
      }, ['written', 'ids', 'total']),
      render: (_a, v) => textBlock(
        `已写入 ${v?.written ?? 0} 条：${(v?.ids ?? []).join(', ')}（笔记本共 ${v?.total ?? 0} 条）`
        + ((v?.rejected ?? []).length ? `\n拒绝 ${v.rejected.length} 条：` + v.rejected.map(r => `${r.verb} ${r.reason}`).join('；') : ''),
      ),
    },
    async execute(args) {
      const session = currentAgent()?.session
      const nb = loadBook(session)
      const turn = currentTurn()
      const model = modelOf(session)
      const entries = Array.isArray(args?.entries) ? args.entries : []
      const ids = []
      const rejected = []
      const metaVerbOf = (labels) => labels?.动词 ?? labels?.verb
      for (const e of entries) {
        if (!e || typeof e.text !== 'string' || !e.text.trim()) continue
        const labels = (e.labels && typeof e.labels === 'object') ? { ...e.labels } : {}
        const kind = labels.类型 ?? labels.type
        if (kind === '元规则' && !metaVerbOf(labels)) {
          rejected.push({ verb: '元规则', reason: '元规则必须带「动词」字段，写明它约束的是哪个动词' })
          continue
        }
        if (kind && !STRUCTURAL.has(kind)) {
          const covered = [...nb.chains.values()].some(c =>
            c.state === 'active' && chainType(c) === '元规则' && metaVerbOf(c.labels) === kind)
          if (!covered) {
            rejected.push({ verb: kind, reason: `上下文里没有动词「${kind}」的元规则，禁止注册。先写 类型=元规则、动词=${kind}。` })
            continue
          }
        }
        if ((kind === '元规则' || kind === '历史摘要') && !labels.层级) labels.层级 = '第一层'
        const { seq, id } = allocate(nb)
        putChain(nb, {
          id, seq, text: e.text, labels,
          edges: {
            ...(Array.isArray(e.up_from) && e.up_from.length ? { up_from: e.up_from } : {}),
            ...(Array.isArray(e.down_from) && e.down_from.length ? { down_from: e.down_from } : {}),
          },
          model,
          auto: { at: localISO(new Date()), turn, model, by: 'agent', once: false },
          state: e.hide === true ? 'hidden' : 'active',
          history: [],
        })
        ids.push(id)
      }
      return { written: ids.length, ids, rejected, total: [...nb.chains.values()].filter(c => c.state !== 'removed').length }
    },
  })

  ctx.tools.register({
    name: 'chain_drop',
    description: '撤出一条思维链。任何条目都可以撤，包括元规则、历史摘要和本轮系统条。撤出后不再进入视野，录音带里还在。本轮系统条撤了就不再补，下一轮仍会有一条新的。',
    parameters: obj({
      ids: arr({ type: 'string' }),
      reason: str('为什么撤（写给以后的自己看）。'),
    }, ['ids']),
    output: {
      schema: obj({ dropped: arr({ type: 'string' }), remaining: { type: 'integer' } }, ['dropped', 'remaining']),
      render: (_a, v) => textBlock(`已撤出 ${(v?.dropped ?? []).length} 条；笔记本剩 ${v?.remaining ?? 0} 条在用。`),
    },
    async execute(args) {
      const nb = loadBook(currentAgent()?.session)
      const dropped = []
      for (const id of (Array.isArray(args?.ids) ? args.ids : [])) {
        const c = nb.chains.get(String(id))
        if (!c || c.state === 'removed') continue
        removeChain(nb, c, args?.reason)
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
      const nb = loadBook(currentAgent()?.session)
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
    '【Soul · 第0层】',
    '  工作目录里的 soul.txt 拼在上下文最前面。同一目录新开的会话共用这一份，也共用 self-loop/tape.jsonl（录音带）。',
    '  目录里没有 soul.txt 时，用插件自带的 default-soul.txt 创建。改 Soul 就是改这个文件，不改 system prompt。',
    '',
    '【缓存层】',
    '  self-loop/cache/ 里、文件名以数字编号开头的纯文本，按编号排在 Soul 之后、笔记本之前。',
    '  不滚动，不占 50 条。放进文件夹就是装上，拿走就是卸下。改内容或改编号会使前缀缓存从该文件起失效。',
    '',
    '【你每一轮看到什么】',
    '  ① 笔记本。排序不写死：看工作目录 self-loop/layers.json。',
    '     默认 L1（始终沉底）= 历史摘要，L2（超过 sinkAt 才沉底）= 元规则，其余 L3 按编号滚动。',
    '     你要让「纪律」也沉底，就把这个类型写进 L2 的 types。文件比系统默认优先。',
    '     up_from / down_from 是单条边上的引用，不参与排序，也不在这份配置里。',
    '  ② 本轮的工作现场 —— 本轮你说的话、工具和结果，都在这里。',
    '  ③ 末尾一条【系统】。它自己也是思维链，占连续编号。本轮一次性：下轮撤出视野，编号不回收。',
    '     它报告模型和截至此的上下文体积。超过 50 条时，它点名下一轮要压成「历史摘要」的链。',
    '',
    '【给系统加规矩】',
    '  不改插件、不换会话。chain_write 一条普通思维链，类型仍是动词，labels 加 来源:"系统"。',
    '  它按编号追加，跟滚动层一起走。下一轮就在笔记本里。要永久钉住才改 soul.txt 或缓存层。',
    '',
    '【动词先有元规则】',
    '  思维是动词。要启用一个类型（说、判断、结论……），必须先有一条',
    '  labels={类型:"元规则", 动词:"这个名字", 层级:"第一层"}，正文写这个动词干什么。',
    '  上下文里没有这条元规则，chain_write 会拒绝这个类型。',
    '  元规则、历史摘要、系统，这三种不是动词，可以直接写。',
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

  ctx.logger?.info?.(`[du-notebook] 已装载：mode=${mode} 实例落在会话工作目录的 soul.txt 与 self-loop/`)
}
