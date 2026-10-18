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
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import * as plugin from '../du-notebook插件/index.mjs'

const req = createRequire(path.join('D:\\DeepSeekHarness', 'apps', 'cli', 'node_modules', 'x.js'))
const { Session, SessionId } = req('@deepseek-ai/dsh-session')

let pass = 0, fail = 0
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗', name, extra ?? '') } }

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'self-loop-'))
const TEST_SID = 'session-loadtest-1'
const nbFile = path.join(ROOT, TEST_SID, 'self-loop', 'tape.jsonl')

const pristineDerive = Session.prototype.deriveMessages
const mkHeader = (id) => ({ version: 0, id, createdAt: Date.now(), cwd: path.join(ROOT, String(id)) })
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
ok(Array.isArray(firstOut) && firstOut.length >= 5, '首轮即走投影（Soul + 缓存层 + 笔记本 + 本轮输入 + 系统尾条）', `len=${firstOut?.length}`)
ok(String(firstOut[0].content[0].text).startsWith('【Soul · 第0层'), '第 1 条 = 工作目录 Soul')
ok(String(firstOut[1].content[0].text).includes('【缓存层 · 空'), '第 2 条 = 空缓存层')
ok(String(firstOut[2].content[0].text).includes('动词:说'), '第 3 条已经有种下的「说」')
ok(fs.existsSync(path.join(ROOT, TEST_SID, 'soul.txt')), '没有 soul.txt 时已按默认模板创建')
ok(fs.existsSync(path.join(ROOT, TEST_SID, 'self-loop', 'layers.json')), '排序配置已落到实例目录')
const cacheDir = path.join(ROOT, TEST_SID, 'self-loop', 'cache')
fs.writeFileSync(path.join(cacheDir, '010-后.csv'), '后\n')
fs.writeFileSync(path.join(cacheDir, '002-先.md'), '先\n')
fs.writeFileSync(path.join(cacheDir, 'notes.txt'), '不该注入\n')
const cachedOut = live.deriveMessages()
const cached = String(cachedOut[1].content[0].text)
const atFirst = cached.indexOf('002-先.md')
const atSecond = cached.indexOf('010-后.csv')
ok(atFirst > 0 && atSecond > atFirst, '缓存文件按编号排序，不按文件名字母', `${atFirst} ${atSecond}`)
ok(!cached.includes('不该注入'), '没编号的文件不进缓存层')
ok(firstOut.some(m => String(m.content?.[0]?.text) === '本轮输入一句'), '本轮输入仍在投影里')
ok(String(firstOut[firstOut.length - 1].content[0].text).includes('【系统 · 标签:系统 · 不滚动'),
  '最后一条 = 系统尾条（不滚动、一次性）', String(firstOut[firstOut.length - 1].content[0].text).slice(0, 40))
ok(String(firstOut[firstOut.length - 1].content[0].text).includes('截至本条之前'), '尾条报告截至此的上下文体积')

console.log('\n[3b] 工具真跑（写入 2 条 → 列表 → 撤出 1 条）')
// 真实循环在写 user/message 之前会先 append('turn/start')（agent.ts:255），turn 元信息由此而来
live.append('turn/start', { turn: 1 })
const w = registered.find(d => d.name === 'chain_write')
const l = registered.find(d => d.name === 'chain_list')
const dr = registered.find(d => d.name === 'chain_drop')
const blocked = await w.execute({ entries: [
  { text: '还没有元规则的联想', labels: { 类型: '联想' } },
] })
ok(blocked?.written === 0 && blocked?.rejected?.[0]?.verb === '联想', '没有元规则时拒绝该动词', JSON.stringify(blocked))
const wr = await w.execute({ entries: [
  { text: '判断：把推断收成可以复用的结论，不把任务描述再抄一遍。', labels: { 类型: '元规则', 动词: '判断' } },
  { text: '结论：把已经站住的判断写成给下一轮的话。', labels: { 类型: '元规则', 动词: '结论' } },
  { text: '自测第一条：任务描述', labels: { 类型: '判断' } },
  { text: '自测第二条：结论（比第一条高）', labels: { 类型: '结论' }, up_from: ['c-0002'] },
] })
const lr = await l.execute({})
const firstContent = lr.items.find(it => it.head.includes('自测第一条'))
const drr = await dr.execute({ ids: [firstContent.id], reason: '自测撤出' })
ok(wr?.written === 4, '元规则与动词一起写入 4 条', JSON.stringify(wr))
ok(lr.items.some(it => it.head.includes('自测第一条')) && lr.items.some(it => it.head.includes('自测第二条')), 'chain_list 看到两条自测')
ok(drr?.dropped?.length === 1, 'chain_drop 撤出 1 条', JSON.stringify(drr))

console.log('\n[4] 侧车落盘形态')
ok(fs.existsSync(nbFile), '侧车 JSONL 落盘', nbFile)
if (fs.existsSync(nbFile)) {
  const lines = fs.readFileSync(nbFile, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const first = lines[0]
  ok(first.kind === 'add' && first.id === 'c-0001' && first.labels?.动词 === '说', '空本子先种下「说」的元规则')
  ok(lines.filter(rec => rec.kind === 'add' && rec.labels?.类型 === '元规则' && rec.model === 'template').length >= 4,
    '起步动词说/判断/坑/纪律已在录音带里')
  const systemRec = lines.find(rec => rec.kind === 'add' && rec.labels?.类型 === '系统')
  ok(systemRec && systemRec.model && systemRec.auto?.model === systemRec.model, '系统条带上产生它的型号', systemRec?.model)
  const adds = lines.filter(rec => rec.kind === 'add')
  const seqs = adds.map(rec => rec.seq)
  ok(seqs.every((seq, i) => seq === i), '编号无条件连续', seqs.join(','))
  console.log('     首行 =', JSON.stringify(first).slice(0, 150))
}

console.log('\n[5] 认领后投影：撤出的那条不在，剩下的在，边可读')
const out = live.deriveMessages()
ok(out.length >= 3, '投影 ≥3 条', `len=${out.length}`)
if (out.length >= 3) {
  const bookMsg = out.find(m => String(m.content?.[0]?.text).includes('笔记本 · 你自己写下的条目'))
  const book = String(bookMsg?.content?.[0]?.text ?? '')
  ok(book.includes('笔记本 · 你自己写下的条目'), '第 1 条 = 笔记本块')
  ok(!book.includes('自测第一条'), '撤出的自测第一条不出现')
  ok(book.includes('自测第二条'), '自测第二条还在')
  ok(book.includes('←c-0002'), '边仍然指向被引用的编号')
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
ok(String(rtOut[0].content[0].text).startsWith('【Soul') && String(rtOut.at(-1).content[0].text).includes('【系统'),
  'Soul 在最前，系统尾条在最后')
console.log('     投影条数 =', rtOut.length, '| 角色序列 =', rtOut.map(m => m.role).join(','))

console.log('\n[7] 超过 30 沉底，超过 50 下一轮压成历史摘要')
const comp = Session.create(SessionId('session-compress'), [], mkHeader(SessionId('session-compress')))
liveAgent.session = comp
comp.append('turn/start', { turn: 1 })
comp.append('user/message', mkUser('压缩测试', 'c-u'), { surfaceOp: 'append' })
comp.deriveMessages()
const many = [{ text: '记：把要留下的判断写成链。', labels: { 类型: '元规则', 动词: '记' } }]
for (let i = 0; i < 49; i++) many.push({ text: `记一条 ${String(i).padStart(2, '0')}`, labels: { 类型: '记' } })
const manyWr = await w.execute({ entries: many })
ok(manyWr.written === 50, '1 条元规则 + 49 条动词', `written=${manyWr.written} rejected=${manyWr.rejected?.length}`)
const warned = comp.deriveMessages()
const tail = String(warned.at(-1).content[0].text)
ok(tail.includes('下一轮将把这些第三层'), '系统尾条点名下一轮要压缩的链')
const named = tail.match(/- (c-\d{4}) /)
ok(named, '点名里有编号', tail.slice(-120))
const sum = await w.execute({ entries: [{
  text: `${named?.[1] ?? 'missing'} 的题目`,
  labels: { 类型: '历史摘要', 层级: '第一层', 覆盖: named ? [named[1]] : [] },
}] })
ok(sum.written === 1, '自己写的历史摘要写入', JSON.stringify(sum))
comp.append('turn/start', { turn: 2 })
const next = comp.deriveMessages()
const compNote = next.find(m => String(m.content?.[0]?.text).includes('笔记本 ·'))
const compBook = String(compNote?.content?.[0]?.text ?? '')
ok(compBook.includes('【沉底 · L2 · 超过 30 条】'), '超过 30 条后元规则按 L2 沉底')
ok(compBook.includes('【沉底 · L1】'), '历史摘要按 L1 始终沉底')
ok(compBook.includes('层级:第一层'), '沉底条目标了层级')
ok(named && !compBook.includes(`[${named[1]}`), '被压缩的原链不再以自己的编号出现', named?.[1])
liveAgent.session = live

console.log('\n[8] 同一工作目录的新会话继承 Soul 和笔记本')
const shared = path.join(ROOT, TEST_SID)
const heir = Session.create(SessionId('session-heir'), [], { version: 0, id: SessionId('session-heir'), createdAt: Date.now(), cwd: shared })
heir.append('turn/start', { turn: 9 })
heir.append('user/message', mkUser('我是后开的会话', 'heir-1'), { surfaceOp: 'append' })
const heirOut = heir.deriveMessages()
ok(String(heirOut[0].content[0].text).includes(path.join(shared, 'soul.txt')), '后开会话拼的是同一份 soul.txt')
ok(JSON.stringify(heirOut).includes('自测第二条'), '后开会话看得到这个目录里已经写下的链')

console.log('\n[9] 实例 layers.json 里的类型优先于默认')
const customDir = path.join(ROOT, 'custom-layers')
fs.mkdirSync(path.join(customDir, 'self-loop'), { recursive: true })
fs.writeFileSync(path.join(customDir, 'self-loop', 'layers.json'), JSON.stringify({
  sinkAt: 30,
  cap: 50,
  layers: [
    { id: 'L1', sink: 'always', types: ['历史摘要', '纪律'] },
    { id: 'L2', sink: 'over', types: ['元规则'] },
    { id: 'L3', sink: 'never', types: ['*'] },
  ],
}, null, 2))
const custom = Session.create(SessionId('session-custom'), [], { version: 0, id: SessionId('session-custom'), createdAt: Date.now(), cwd: customDir })
liveAgent.session = custom
custom.append('turn/start', { turn: 1 })
custom.append('user/message', mkUser('自定义分层', 'cu'), { surfaceOp: 'append' })
custom.deriveMessages()
const customWr = await w.execute({ entries: [
  { text: '纪律：写下来的规矩，条数一多就沉底。', labels: { 类型: '元规则', 动词: '纪律' } },
  { text: '这条纪律应该在 L1。', labels: { 类型: '纪律' } },
] })
ok(customWr.written === 2, '纪律动词在元规则之后可以写', JSON.stringify(customWr))
const customOut = custom.deriveMessages()
const customBook = String(customOut.find(m => String(m.content?.[0]?.text).includes('笔记本 ·'))?.content?.[0]?.text ?? '')
ok(customBook.includes('【沉底 · L1】') && customBook.includes('这条纪律应该在 L1'), '不到 30 条，纪律也按实例配置沉到 L1', customBook.slice(0, 240))
const droppedRule = await dr.execute({ ids: [customWr.ids[0]], reason: '元规则也可以撤' })
ok(droppedRule.dropped?.length === 1, '元规则允许 agent 自己撤出', JSON.stringify(droppedRule))
liveAgent.session = live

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
fs.rmSync(ROOT, { recursive: true, force: true })
Session.prototype.deriveMessages = pristineDerive
process.exit(fail === 0 ? 0 : 1)
