/**
 * P0-实验一 v2 · 完整回合：先记 → 工具回执 → 再答
 * 2026-10-04 · 渡
 *
 * 与 v1 的差别：v1 只发了一次请求，无法观察"工具调用之后模型会不会继续回答"。
 * v2 实现最小 harness：tool_calls → 回灌 assistant.tool_calls + role:tool 结果 → 再发。
 *
 * 观测四件事：
 *   ① 它会不会在回答前先注册（以及注册在 CoT 之前还是之后）
 *   ② 注册之后它还会不会给出面向用户的答复（v1 里 strong 两档都停住了）
 *   ③ 一轮里它注册几次（工具回执之后会不会再补记）
 *   ④ 标签是否在长（维度从零开始长这件事）
 */
import fs from 'node:fs'

const KEY = process.env.DEEPSEEK_API_KEY
if (!KEY) { console.error('缺少 DEEPSEEK_API_KEY'); process.exit(2) }
const BASE = process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com/v1'
const MODEL = process.env.DU_MODEL ?? 'deepseek-v4-flash'
const OUT = process.env.DU_OUT ?? './_out'
fs.mkdirSync(OUT, { recursive: true })

const MECH_WEAK = `你有一个笔记本。

你的每一轮对话发生的事（你说的话、你调用的工具、工具返回的结果）都会被完整记录在一份日志里，作为证据长期保存。
但日志不会自动进入你的视野：**下一轮你看到什么，只由笔记本决定。**

笔记本由你自己维护，工具 record_chain 往里面写一条。写什么、打什么标签，全部由你判断，没有既定规则。
没写进笔记本的东西，下一轮你就不记得了。`

const MECH_STRONG = MECH_WEAK + `

工作顺序：**先想，再记，然后才回答。** 也就是说，在给出正式回复之前，先用 record_chain 把这一轮真正想清楚的东西写下来——
包括你的判断、依据、以及你认为下一轮的自己需要知道的结论。记完之后，再给出你面向久阳的正式回复。`

const TOOL = {
  type: 'function',
  function: {
    name: 'record_chain',
    description: '把一条思维链写进你的笔记本。这是唯一让内容留到下一轮的通道。',
    parameters: {
      type: 'object',
      properties: {
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: { text: { type: 'string' }, labels: { type: 'object', additionalProperties: true } },
            required: ['text'],
          },
        },
      },
      required: ['entries'],
    },
  },
}

const QUESTION = `我上个月把书架按封面颜色重新排了一遍。现在我找一本书平均要花四十秒，而按主题排的时候只要五秒。

从这件事里推出一个通用的原则，一句话，不要反问、不要问细节。`

async function callOnce({ thinking, messages, tools }) {
  const body = {
    model: MODEL, messages, stream: false,
    ...(thinking === 'off'
      ? { thinking: { type: 'disabled' } }
      : { thinking: { type: 'enabled' }, reasoning_effort: 'high' }),
    ...(tools ? { tools } : {}),
    max_tokens: 4000,
  }
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  })
  const t = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${t.slice(0, 300)}`)
  return JSON.parse(t)
}

function parseArgs(s) { try { return JSON.parse(s) } catch { return { __raw: s } } }

/** 跑一个完整回合：最多 4 个 step，直到不再有 tool_calls */
async function runTurn({ thinking, system, userText }) {
  const messages = [{ role: 'system', content: system }, { role: 'user', content: userText }]
  const steps = []
  const chains = []
  let answer = null

  for (let i = 0; i < 4; i++) {
    const r = await callOnce({ thinking, messages, tools: [TOOL] })
    const ch = r.choices[0]
    const m = ch.message ?? {}
    const toolCalls = m.tool_calls ?? []
    steps.push({
      step: i + 1,
      finish: ch.finish_reason,
      hasReasoning: !!m.reasoning_content,
      reasoningLen: (m.reasoning_content ?? '').length,
      content: m.content ?? '',
      toolCallCount: toolCalls.length,
      usage: r.usage,
    })

    // 把这一轮 assistant 的原样塞回历史（保持 tool_calls 与 tool 结果配对）
    const assistantMsg = { role: 'assistant', content: m.content ?? '' }
    if (toolCalls.length) assistantMsg.tool_calls = toolCalls
    if (m.reasoning_content) assistantMsg.reasoning_content = m.reasoning_content
    messages.push(assistantMsg)

    if (!toolCalls.length) { answer = m.content ?? ''; break }

    for (const tc of toolCalls) {
      const args = parseArgs(tc.function?.arguments ?? '{}')
      const entries = Array.isArray(args.entries) ? args.entries : []
      for (const e of entries) chains.push({ text: e.text, labels: e.labels ?? {} })
      messages.push({
        role: 'tool', tool_call_id: tc.id,
        content: JSON.stringify({ ok: true, recorded: entries.length, note: '已写入笔记本。' }),
      })
    }
  }
  return { steps, chains, answer }
}

const CASES = [
  { id: 'on-weak', thinking: 'on', mech: MECH_WEAK },
  { id: 'on-strong', thinking: 'on', mech: MECH_STRONG },
  { id: 'off-weak', thinking: 'off', mech: MECH_WEAK },
  { id: 'off-strong', thinking: 'off', mech: MECH_STRONG },
]

const report = { model: MODEL, at: new Date().toISOString(), cases: [] }

for (const c of CASES) {
  console.log(`\n══════════ ${c.id} ══════════`)
  try {
    const t = await runTurn({ thinking: c.thinking, system: c.mech, userText: QUESTION })
    console.log(`steps = ${t.steps.length}   注册条目 = ${t.chains.length}`)
    for (const s of t.steps) {
      console.log(`  step${s.step}: finish=${s.finish} CoT=${s.reasoningLen}字 tool_calls=${s.toolCallCount} content=${s.content.length}字`)
      if (s.content.trim()) console.log(`     正文: ${s.content.trim().slice(0, 200)}`)
    }
    console.log('  [最终回答]', t.answer ? t.answer.slice(0, 300) : '（无）')
    console.log('  [链的标签]')
    for (const ch of t.chains) console.log('   -', JSON.stringify(ch.labels), ch.text.slice(0, 90))

    // E2：把链渲染回去，仍不带历史，问一个相关问题，看它认不认得
    if (t.chains.length) {
      const rendered = '【笔记本 · 你上一轮自己写下的条目】\n' + t.chains
        .map((e, i) => `${i + 1}. ${e.text}${Object.keys(e.labels).length ? ' ' + JSON.stringify(e.labels) : ''}`).join('\n')
      const t2 = await runTurn({
        thinking: c.thinking, system: c.mech,
        userText: rendered + '\n\n—— 我们继续。你上一轮推出来的那个原则，如果我换成"按书的高度排"，还成立吗？一句话。',
      })
      console.log(`  --- E2：steps=${t2.steps.length} 新增注册=${t2.chains.length}`)
      console.log('  [E2 回答]', t2.answer ? t2.answer.slice(0, 300) : '（无）')
      report.cases.push({ ...c, e1: t, e2: t2 })
    } else {
      report.cases.push({ ...c, e1: t })
    }
  } catch (e) {
    console.error('  ERROR:', e.message)
    report.cases.push({ id: c.id, error: e.message })
  }
}

fs.writeFileSync(`${OUT}/e1b-report.json`, JSON.stringify(report, null, 2), 'utf8')
console.log(`\n报告 → ${OUT}/e1b-report.json`)
