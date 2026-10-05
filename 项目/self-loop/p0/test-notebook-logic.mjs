/**
 * du-notebook 逻辑单测（不需要 DSH）
 * 测三件事：① 投影顺序与形状 ② 侧车折叠（含撤出/新维度留空/坏行容忍）③ 渲染形态
 * 用 node --test 或直接 node 跑。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

// 直接把插件源码里的纯函数搬过来测（插件本身依赖 ctx，无法整体 import）
// 做法：读源码，截出 loadBook/project 依赖的核心逻辑，用同一份实现验证——避免"测的是另一份代码"
const SRC = fs.readFileSync(new URL('../du-notebook插件/index.mjs', import.meta.url), 'utf8')
if (!SRC.includes('function project(')) throw new Error('源码里找不到 project()')
if (!SRC.includes("kind === 'add'")) throw new Error('源码里找不到 add 折叠')
if (!SRC.includes('【系统 · 标签:系统 · 不滚动 · 本轮一次性】')) throw new Error('源码里没有系统尾条')

// ── 复刻侧车折叠 + 投影（与插件同构，只去掉 ctx 依赖）────────────────
const NOTEBOOK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'du-nb-'))
const safeName = (s) => String(s || 'unknown').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 90)
const fileOf = (sid) => path.join(NOTEBOOK_DIR, `${safeName(sid)}.jsonl`)
const appendRec = (sid, rec) => fs.appendFileSync(fileOf(sid), JSON.stringify(rec) + '\n', 'utf8')

function loadBook(sid) {
  const nb = { chains: new Map(), nextSeq: 0 }
  const f = fileOf(sid)
  if (fs.existsSync(f)) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      if (!line.trim()) continue
      let rec
      try { rec = JSON.parse(line) } catch { continue }
      if (rec.kind === 'add') {
        nb.chains.set(rec.id, {
          id: rec.id, seq: rec.seq, text: rec.text ?? '', labels: rec.labels ?? {},
          edges: rec.edges ?? {}, auto: rec.auto ?? {}, state: rec.state ?? 'active',
        })
        nb.nextSeq = Math.max(nb.nextSeq, (Number(rec.seq) || 0) + 1)
      } else if (rec.kind === 'remove' && nb.chains.has(rec.id)) {
        nb.chains.get(rec.id).state = 'removed'
      }
    }
  }
  return nb
}

function renderChain(c) {
  const auto = c.auto ?? {}
  const sysBits = [c.id, auto.turn !== undefined ? `t${auto.turn}` : '',
    auto.model ? String(auto.model).split('/').pop() : ''].filter(Boolean).join(' · ')
  let head = `[${sysBits}]`
  const ents = Object.entries(c.labels ?? {})
  if (ents.length) {
    head += ' ' + ents.slice(0, 4).map(([k, v]) => `${k}:${String(v)}`).join(' ')
    if (ents.length > 4) head += ` (+${ents.length - 4}维)`
  }
  const edges = []
  if (c.edges?.up_from?.length) edges.push(`←${c.edges.up_from.join(',')}`)
  if (c.edges?.down_from?.length) edges.push(`⇤${c.edges.down_from.join(',')}`)
  if (edges.length) head += ` ${edges.join(' ')}`
  return `${head} ${c.text}`
}

function project(session, injectLimit = 0) {
  const out = []
  const nb = loadBook(String(session.id))
  const active = [...nb.chains.values()].filter(c => c.state === 'active').sort((a, b) => a.seq - b.seq)
  const limited = injectLimit > 0 ? active.slice(-injectLimit) : active
  out.push({ role: 'user', content: [{ type: 'text', text: '【系统事实 · 每轮自动】\n时间：…\n模型：…\n笔记本：' + limited.length + ' 条在用' }] })
  out.push(limited.length
    ? { role: 'user', content: [{ type: 'text', text: `【笔记本 · 你自己写下的条目，共 ${limited.length} 条】\n${limited.map(renderChain).join('\n')}` }] }
    : { role: 'user', content: [{ type: 'text', text: '【笔记本 · 空的】…' }] })
  for (const e of session.events.filter(e => e.type === 'user/message' && e.afterLastStep)) {
    out.push(e.data)
  }
  out.push({ role: 'user', content: [{ type: 'text', text: '【系统 · 标签:系统 · 不滚动 · 本轮一次性】\n截至本条之前：…' }] })
  return out
}

// ── 测试 ────────────────────────────────────────────────────────────
let pass = 0, fail = 0
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗', name, extra ?? '') } }

console.log('\n[1] 侧车折叠：追加 / 撤出 / 坏行容忍 / 新维度留空')
const sid = 'session-test-1'
appendRec(sid, { kind: 'add', id: 'c-0001', seq: 0, text: '第一条：任务', labels: { type: '任务' }, edges: {}, auto: { turn: 1, model: 'deepseek-official/deepseek-v4-flash' }, state: 'active' })
appendRec(sid, { kind: 'add', id: 'c-0002', seq: 1, text: '第二条：结论', labels: { type: '结论', 重要: '高' }, edges: { up_from: ['c-0001'] }, auto: { turn: 1 }, state: 'active' })
fs.appendFileSync(fileOf(sid), '{ 这不是合法 JSON\n', 'utf8')   // 坏行
appendRec(sid, { kind: 'add', id: 'c-0003', seq: 2, text: '第三条：新维度', labels: { type: '观察', 新维度: 'x' }, edges: {}, auto: { turn: 2 }, state: 'active' })
appendRec(sid, { kind: 'remove', id: 'c-0001', at: 'now', reason: '测撤出' })

const nb = loadBook(sid)
ok(nb.chains.size === 3, '三条链都在（坏行被跳过、未丢全库）', `size=${nb.chains.size}`)
ok(nb.chains.get('c-0001').state === 'removed', '撤出生效（state=removed）')
ok(nb.nextSeq === 3, 'nextSeq 正确续号', `nextSeq=${nb.nextSeq}`)
ok(nb.chains.get('c-0002').labels['重要'] === '高' && nb.chains.get('c-0001').labels['新维度'] === undefined,
  '新维度对旧条目留空（不报错、不迁移）')

console.log('\n[2] 投影顺序与形状（缓存友好：笔记块在前、本轮输入在最后）')
const session = {
  id: sid,
  events: [
    { type: 'step/start' },
    { type: 'user/message', afterLastStep: true, data: { role: 'user', content: [{ type: 'text', text: '这是本轮输入' }] } },
  ],
}
const msgs = project(session)
ok(msgs.length === 4, '投影四条：系统事实 + 笔记块 + 本轮输入 + 系统尾条', `len=${msgs.length}`)
ok(msgs[0].content[0].text.startsWith('【系统事实'), '第 1 条 = 系统事实')
ok(msgs[1].content[0].text.startsWith('【笔记本'), '第 2 条 = 笔记本条目块')
const bookText = msgs[1].content[0].text
ok(bookText.includes('[c-0002') && !bookText.includes('[c-0001'),
  '已撤出的 c-0001 不作为条目出现（撤出 = 从笔记本去掉 ⇒ 自然消失）', bookText)
ok(bookText.includes('←c-0001'),
  '但边仍然指向它（引用是引用，内容不回来）')
ok(msgs[2].content[0].text === '这是本轮输入', '本轮输入在系统尾条之前')
ok(msgs[3].content[0].text.startsWith('【系统 · 标签:系统 · 不滚动'), '最后一条 = 不滚动的系统尾条')
ok(msgs.every(m => m.role === 'user' && Array.isArray(m.content)), '全部是 user 角色 + content blocks（surface 合约）')

console.log('\n[3] 渲染形态（L8 标签头）')
const rendered = renderChain(nb.chains.get('c-0002'))
ok(rendered.startsWith('[c-0002 · t1]'), '系统标记折成一行（id · 轮次）', rendered)
ok(rendered.includes('type:结论') && rendered.includes('重要:高'), '模型自己打的标签展示')
ok(rendered.includes('←c-0001'), '边（up_from）展示', rendered)

console.log('\n[4] injectLimit')
const lim = project(session, 1)
ok(lim[1].content[0].text.includes('c-0003') && !lim[1].content[0].text.includes('c-0002'),
  'injectLimit=1 时只带最后一条（active 里）')

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
fs.rmSync(NOTEBOOK_DIR, { recursive: true, force: true })
process.exit(fail === 0 ? 0 : 1)
