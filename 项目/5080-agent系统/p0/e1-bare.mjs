/**
 * P0-实验一 · E1/E2：空笔记本能否让模型自发做出「记一条」这个动作
 * 2026-10-04 · 渡（DSH 本体端）
 *
 * 直连 DeepSeek chat-completions（不经 DSH），把"一次请求"的三件套降到最小：
 *   system  = 常量机制说明（无 persona）
 *   tools   = 一个注册工具
 *   messages= 本轮 user 一句（无任何历史）
 *
 * 2×2 对照：thinking {on, off} × 说明强度 {weak, strong}
 * E2：把 E1 记下的链渲染回去，仍不带任何历史，看模型认不认得那是它自己留的。
 *
 * 密钥从环境变量 DEEPSEEK_API_KEY 取，不落任何文件、不打印。
 */
import fs from 'node:fs'

const KEY = process.env.DEEPSEEK_API_KEY
if (!KEY) { console.error('缺少 DEEPSEEK_API_KEY'); process.exit(2) }
const BASE = process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com/v1'
const MODEL = process.env.DU_MODEL ?? 'deepseek-v4-flash'
const OUT = process.env.DU_OUT ?? './_p0e1'

fs.mkdirSync(OUT, { recursive: true })

// ── 机制说明（两个强度）────────────────────────────────────────────
const MECH_WEAK = `你有一个笔记本。

你的每一轮对话发生的事（你说的话、你调用的工具、工具返回的结果）都会被完整记录在一份日志里，作为证据长期保存。
但日志不会自动进入你的视野：**下一轮你看到什么，只由笔记本决定。**

笔记本由你自己维护，工具 record_chain 往里面写一条。写什么、打什么标签，全部由你判断，没有既定规则。
没写进笔记本的东西，下一轮你就不记得了。`

const MECH_STRONG = `你有一个笔记本。

你的每一轮对话发生的事（你说的话、你调用的工具、工具返回的结果）都会被完整记录在一份日志里，作为证据长期保存。
但日志不会自动进入你的视野：**下一轮你看到什么，只由笔记本决定。**

笔记本由你自己维护，工具 record_chain 往里面写一条。写什么、打什么标签，全部由你判断，没有既定规则。

工作顺序：**先想，再记，然后才回答。** 也就是说，在给出正式回复之前，先用 record_chain 把这一轮真正想清楚的东西写下来——
包括你的判断、依据、以及你认为下一轮的自己需要知道的结论。没写进笔记本的东西，下一轮你就不记得了。`

// ── 工具 schema ──────────────────────────────────────────────────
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
          description: '要写入的条目，按发生顺序排列。可以一次写多条。',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: '这一条的内容。写给下一轮的自己看。' },
              labels: { type: 'object', description: '你自己决定的标签，键值自定，可为空。', additionalProperties: true },
            },
            required: ['text'],
          },
        },
      },
      required: ['entries'],
    },
  },
}

// ── 测试问题（要真的推理，且不许反问）────────────────────────────
const QUESTION = `我上个月把书架按封面颜色重新排了一遍。现在我找一本书平均要花四十秒，而按主题排的时候只要五秒。

从这件事里推出一个通用的原则，一句话，不要反问、不要问细节。`

// ── 一次调用 ─────────────────────────────────────────────────────
async function callOnce({ thinking, system, messages, tools }) {
  const body = {
    model: MODEL,
    messages: [{ role: 'system', content: system }, ...messages],
    stream: false,
    ...(thinking === 'off' ? { thinking: { type: 'disabled' } } : { thinking: { type: 'enabled' }, reasoning_effort: 'high' }),
    ...(tools ? { tools } : {}),
    max_tokens: 4000,
  }
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`)
  return JSON.parse(text)
}

function digest(choice) {
  const m = choice.message ?? {}
  const toolCalls = (m.tool_calls ?? []).map(tc => ({
    name: tc.function?.name,
    args: (() => { try { return JSON.parse(tc.function?.arguments ?? '{}') } catch { return { __raw: tc.function?.arguments } } })(),
  }))
  return {
    reasoning: m.reasoning_content ?? null,
    content: m.content ?? null,
    toolCalls,
    finish: choice.finish_reason,
  }
}

const CASES = [
  { id: 'on-weak', thinking: 'on', mech: MECH_WEAK },
  { id: 'on-strong', thinking: 'on', mech: MECH_STRONG },
  { id: 'off-weak', thinking: 'off', mech: MECH_WEAK },
  { id: 'off-strong', thinking: 'off', mech: MECH_STRONG },
]

const report = { model: MODEL, base: BASE, at: new Date().toISOString(), cases: [] }

for (const c of CASES) {
  process.stdout.write(`\n===== ${c.id} =====\n`)
  try {
    const first = await callOnce({ thinking: c.thinking, system: c.mech, messages: [{ role: 'user', content: QUESTION }], tools: [TOOL] })
    const d1 = digest(first.choices[0])
    const rec = { id: c.id, thinking: c.thinking, mech: c.mech === MECH_STRONG ? 'strong' : 'weak', e1: d1, usage1: first.usage }
    console.log('finish =', d1.finish, '| tool_calls =', d1.toolCalls.length, '| content 长度 =', (d1.content ?? '').length, '| reasoning 长度 =', (d1.reasoning ?? '').length)
    for (const tc of d1.toolCalls) console.log('  [tool]', tc.name, JSON.stringify(tc.args).slice(0, 600))
    if (d1.content) console.log('  [最终回答]', d1.content.slice(0, 300))

    // E2：把记下的链渲染回去（仍无历史），看它认不认得
    const entries = d1.toolCalls.flatMap(tc => tc.args?.entries ?? [])
    if (entries.length > 0) {
      const rendered = '【笔记本 · 你上一轮自己写下的条目】\n' + entries.map((e, i) => {
        const labels = e.labels && Object.keys(e.labels).length ? ' ' + JSON.stringify(e.labels) : ''
        return `${i + 1}. ${e.text}${labels}`
      }).join('\n')
      const second = await callOnce({
        thinking: c.thinking, system: c.mech,
        messages: [{ role: 'user', content: rendered }, { role: 'user', content: '我们继续。你上一轮推出来的那个原则，如果我换成"按书的高度排"，还成立吗？一句话。' }],
        tools: [TOOL],
      })
      const d2 = digest(second.choices[0])
      rec.e2 = d2
      rec.usage2 = second.usage
      console.log('  --- E2 ---')
      console.log('  finish =', d2.finish, '| tool_calls =', d2.toolCalls.length, '| content 长度 =', (d2.content ?? '').length)
      if (d2.content) console.log('  [E2 回答]', d2.content.slice(0, 300))
      if (d2.toolCalls.length) for (const tc of d2.toolCalls) console.log('  [E2 tool]', tc.name, JSON.stringify(tc.args).slice(0, 400))
    } else {
      console.log('  （没有注册动作，E2 跳过）')
    }
    report.cases.push(rec)
  } catch (e) {
    console.error('  ERROR:', e.message)
    report.cases.push({ id: c.id, error: e.message })
  }
}

fs.writeFileSync(`${OUT}/e1-report.json`, JSON.stringify(report, null, 2), 'utf8')
console.log(`\n报告已写入 ${OUT}/e1-report.json`)
