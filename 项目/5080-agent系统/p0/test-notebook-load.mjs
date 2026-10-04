/**
 * du-notebook 装载自测 v3（mock ctx + 真实 Session 实例，不需要重启 DSH）
 *
 * v2 的教训：mock 里的假会话挂在一个"假原型"上，补丁自然打在假原型上，
 * 而测试却去查真 Session.prototype ⇒ 假阴性。**mock 必须用运行时真对象**（真 Session 实例）。
 *
 * 验：① apply 不抛、注册面完整
 *     ② 投影真的装在真 Session.prototype 上（从活会话原型取）
 *     ③ 未认领 ⇒ 走原生；认领后 ⇒ 走笔记本投影，顺序 = 系统事实 → 笔记块 → 本轮输入
 *     ④ 三个工具真跑（写入/列表/撤出），侧车 JSONL 形态正确
 *     ⑤ 撤出真的从投影里消失
 *     ⑥ mode=direct 原样调用被保存的原生实现（A/B 对照基准）
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import * as plugin from '../du-notebook插件/index.mjs'

const req = createRequire(path.join('D:\\DeepSeekHarness', 'apps', 'cli', 'node_modules', 'x.js'))
const { Session, SessionId } = req('@deepseek-ai/dsh-session')

let pass = 0, fail = 0
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗', name, extra ?? '') } }

const NB_DIR = 'C:\\Users\\31617\\Desktop\\渡\\项目\\5080-agent系统\\notebook'
const TEST_SID = 'session-loadtest-1'
const nbFile = path.join(NB_DIR, `${TEST_SID}.jsonl`)
fs.rmSync(nbFile, { force: true })

const pristineDerive = Session.prototype.deriveMessages
const mkHeader = (id) => ({ version: 0, id, createdAt: Date.now(), cwd: 'C:\\x' })
const mkUser = (text, id) => ({ role: 'user', id, content: [{ type: 'text', text }] })

// ── 真会话 + mock ctx ───────────────────────────────────────────────
const live = Session.create(SessionId(TEST_SID), [], mkHeader(SessionId(TEST_SID)))
const liveAgent = { id: 'a1', session: live }

const registered = [], sections = [], listeners = new Map(), warnings = []
const ctx = {
  logger: { info: () => {}, warn: (m) => warnings.push(String(m)) },
  get: (n) => ({
    sessions: { list: () => [live], get: () => live },
    agents: { requireInitiator: () => liveAgent, list: () => [liveAgent] },
  })[n],
  tools: { register: (def) => { registered.push(def); return () => {} } },
  systemPrompt: { section: (s) => { sections.push(s); return () => {} } },
  effect: () => () => {},
  on: (name, fn) => { listeners.set(name, fn); return () => {} },
  inject: () => () => {},
}

console.log('\n[1] apply 不抛 + 注册面完整（装载时有活会话 ⇒ 立即装）')
let threw = null
try { plugin.apply(ctx, { mode: 'book' }) } catch (e) { threw = e }
ok(!threw, 'apply 未抛异常', threw?.message)
ok(plugin.name === 'du-notebook', 'name 导出正确')
ok(Array.isArray(plugin.inject) && ['tools', 'systemPrompt'].every(s => plugin.inject.includes(s)),
  'inject 含 tools/systemPrompt（并发启动下必须写全）', JSON.stringify(plugin.inject))
ok(registered.length === 3, '注册了 3 个工具', registered.map(d => d.name).join(','))
ok(registered.every(d => typeof d.output?.render === 'function'), '每个工具都有 output.render（register 硬要求）')
ok(sections.length === 1 && sections[0].order === 5 && sections[0].text.includes('判断与结论'),
  '机制说明 section（order=5，含实验一关键句）')
ok(typeof listeners.get('agent/session-start') === 'function', '监听了 agent/session-start')

console.log('\n[2] 投影装在真 Session.prototype 上')
ok(Session.prototype.deriveMessages !== pristineDerive, '真原型已被替换（从活会话原型取，不是瞎解析的类）')
ok(warnings.length === 0, '无告警', warnings.join(' | '))

console.log('\n[3] 未认领 ⇒ 走原生（空会话 + 1 条输入）')
live.append('user/message', { role: 'user', id: 'm1', content: [{ type: 'text', text: '本轮输入一句' }] }, { surfaceOp: 'append' })
const firstOut = live.deriveMessages()
ok(Array.isArray(firstOut) && firstOut.length >= 3, '首轮即走投影（系统事实 + 空册提示 + 本轮输入）', `len=${firstOut?.length}`)
ok(firstOut && String(firstOut[0].content[0].text).includes('系统事实'), '第 1 条 = 系统事实')
ok(firstOut && String(firstOut[1].content[0].text).includes('笔记本 · 空的'), '第 2 条 = 空册提示', String(firstOut?.[1]?.content?.[0]?.text ?? '').slice(0, 40))
ok(firstOut && String(firstOut[firstOut.length - 1].content[0].text) === '本轮输入一句', '最后一条 = 本轮输入')

console.log('\n[3b] 工具真跑（写入 2 条 → 列表 → 撤出 1 条）')
// 真实循环在写 user/message 之前会先 append('turn/start')（agent.ts:255），turn 元信息由此而来
live.append('turn/start', { turn: 1 })
const w = registered.find(d => d.name === 'chain_write')
const l = registered.find(d => d.name === 'chain_list')
const dr = registered.find(d => d.name === 'chain_drop')
const wr = await w.execute({ entries: [
  { text: '自测第一条：任务描述', labels: { type: '任务' } },
  { text: '自测第二条：结论（比第一条高）', labels: { type: '结论' }, up_from: ['c-0001'] },
] })
const lr = await l.execute({})
const drr = await dr.execute({ ids: [lr.items[0].id], reason: '自测撤出' })
ok(wr?.written === 2, 'chain_write 写入 2 条', JSON.stringify(wr))
ok(lr?.count === 2, 'chain_list 看到 2 条')
ok(drr?.dropped?.length === 1 && drr.remaining === 1, 'chain_drop 撤出 1 条、剩 1 条', JSON.stringify(drr))

console.log('\n[4] 侧车落盘形态')
ok(fs.existsSync(nbFile), '侧车 JSONL 落盘', nbFile)
if (fs.existsSync(nbFile)) {
  const lines = fs.readFileSync(nbFile, 'utf8').trim().split('\n')
  ok(lines.length === 3, '三行（2 add + 1 remove）', `实际 ${lines.length}`)
  const first = JSON.parse(lines[0])
  ok(first.kind === 'add' && first.id === 'c-0001' && first.seq === 0, '首行 = add c-0001 seq0')
  ok(first.auto && typeof first.auto.at === 'string' && first.auto.turn !== undefined,
    '系统自动元信息在（时间 + 轮次）', JSON.stringify(first.auto))
  console.log('     首行 =', lines[0].slice(0, 150))
}

console.log('\n[5] 认领后投影：撤出的那条不在，剩下的在，边可读')
const out = live.deriveMessages()
ok(out.length >= 3, '投影 ≥3 条', `len=${out.length}`)
if (out.length >= 3) {
  const book = String(out[1].content[0].text)
  ok(book.includes('笔记本 · 你自己写下的条目'), '第 2 条 = 笔记本块')
  ok(!book.includes('[c-0001'), '撤出的 c-0001 不作为条目出现')
  ok(book.includes('[c-0002'), 'c-0002 在笔记块里')
  ok(book.includes('←c-0001'), '边仍然指向 c-0001（引用是引用，内容不回来）')
  ok(out.every(m => m.role === 'user' && Array.isArray(m.content)), '全部 user + content blocks（surface 合约）')
  console.log('     笔记块 =', book.split('\n').slice(1).join(' / ').slice(0, 160))
}

// ══════════════════════════════════════════════════════════════════════════
// [5b] 回归：2026-10-04 死循环的根因 —— 本 turn 的 assistant / tool/result
//      必须进投影，否则模型每一步都看不见自己的产出 ⇒ 无限重调工具。
//      实测现场：224 步 / 426 次工具调用 / skill 被重复调 251 次，
//      模型自己在正文里写"连续三轮只写计划、没有结果"。
// ══════════════════════════════════════════════════════════════════════════
console.log('\n[5b] 回归：本 turn 的工作现场（死循环根因）')
const rt = Session.create(SessionId('session-regress-turn'), [], mkHeader(SessionId('session-regress-turn')))
rt.append('turn/start', { turn: 1 })
rt.append('user/message', mkUser('第一轮的输入', 'r-m1'), { surfaceOp: 'append' })
rt.append('assistant/message', {
  turn: 1, step: 1,
  message: {
    role: 'assistant', id: 'r-a1',
    content: [{ type: 'tool-call', id: 'call-1', name: 'chain_list', arguments: '{}' }],
  },
}, { surfaceOp: 'append' })
rt.append('tool/call', { turn: 1, step: 1, callId: 'call-1', name: 'chain_list', arguments: '{}' })
const callSeq = rt.events[rt.events.length - 1].seq
rt.append('tool/result', {
  turn: 1, step: 1,
  message: {
    role: 'user', id: 'r-tr1',
    content: [{ type: 'tool-result', toolCallId: 'call-1', content: [{ type: 'text', text: '笔记本共 2 条：c-0001 …' }], isError: false }],
  },
}, { surfaceOp: 'append', sourceEventSeqs: [callSeq] })

const rtOut = rt.deriveMessages()
const flat = JSON.stringify(rtOut)
ok(rtOut.some(m => m.role === 'assistant'), '本 turn 的 assistant 消息在投影里（工具调用配对的必需一半）')
ok(flat.includes('tool-result'), '本 turn 的 tool/result 在投影里（模型能看见自己刚拿到的结果）')
ok(flat.includes('第一轮的输入'), '本 turn 的 user 输入也在')
const assistantIdx = rtOut.findIndex(m => m.role === 'assistant')
const resultIdx = rtOut.findIndex(m => JSON.stringify(m).includes('tool-result'))
ok(assistantIdx >= 0 && resultIdx > assistantIdx,
  'tool/result 紧随其 assistant tool-call 之后（provider 配对顺序）', `assistant@${assistantIdx} result@${resultIdx}`)
ok(String(rtOut[0].content[0].text).includes('系统事实') && String(rtOut[1].content[0].text).includes('笔记本'),
  '稳定前缀仍在前（系统事实 → 笔记本块）⇒ 缓存友好顺序未被破坏')
console.log('     投影条数 =', rtOut.length, '| 角色序列 =', rtOut.map(m => m.role).join(','))

console.log('\n[6] mode=direct 基准：原样调用被保存的原生实现')
const listeners2 = new Map()
const real2 = Session.create(SessionId('session-loadtest-direct'), [], mkHeader(SessionId('session-loadtest-direct')))
// 把原型恢复成原生，再让 direct 模式把它保存下来（模拟干净启动）
Session.prototype.deriveMessages = pristineDerive
const ctx2 = {
  logger: { info: () => {}, warn: () => {} },
  get: (n) => ({ sessions: { list: () => [real2], get: () => real2 }, agents: { requireInitiator: () => ({ session: real2 }), list: () => [{ session: real2 }] } })[n],
  tools: { register: () => () => {} },
  systemPrompt: { section: () => () => {} },
  effect: () => () => {},
  on: (name, fn) => { listeners2.set(name, fn); return () => {} },
  inject: () => () => {},
}
plugin.apply(ctx2, { mode: 'direct' })
real2.append('user/message', { role: 'user', id: 'm2', content: [{ type: 'text', text: '原生一句' }] }, { surfaceOp: 'append' })
const directOut = real2.deriveMessages()
ok(directOut.length === 1 && String(directOut[0].content[0].text) === '原生一句',
  'direct 模式逐字等于原生（A/B 对照基准成立）', JSON.stringify(directOut).slice(0, 120))

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
if (warnings.length) console.log('警告：', warnings.join(' | '))
fs.rmSync(nbFile, { force: true })
Session.prototype.deriveMessages = pristineDerive
process.exit(fail === 0 ? 0 : 1)
