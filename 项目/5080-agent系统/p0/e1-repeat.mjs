/**
 * P0-实验一 v3 · 重复 + 机制说明 v2
 * 目的：v2 发现「非思考 + 弱说明」只记任务、不记结论（记忆变薄）。v3 验：
 *   ① 该现象是否稳定复现（不是偶发）
 *   ② 改进后的机制说明（显式要求"把结论也记下来"）能否修好它
 * 每个 case 重复 N 次，统计：注册条数 / 含结论的条数 / 最终回答是否完整。
 */
import fs from 'node:fs'

const KEY = process.env.DEEPSEEK_API_KEY
if (!KEY) { console.error('缺少 DEEPSEEK_API_KEY'); process.exit(2) }
const BASE = process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com/v1'
const MODEL = process.env.DU_MODEL ?? 'deepseek-v4-flash'
const OUT = process.env.DU_OUT ?? './_out'
const N = Number(process.env.DU_REPEAT ?? 3)
fs.mkdirSync(OUT, { recursive: true })

const MECH_WEAK = `你有一个笔记本。

你的每一轮对话发生的事（你说的话、你调用的工具、工具返回的结果）都会被完整记录在一份日志里，作为证据长期保存。
但日志不会自动进入你的视野：**下一轮你看到什么，只由笔记本决定。**

笔记本由你自己维护，工具 record_chain 往里面写一条。写什么、打什么标签，全部由你判断，没有既定规则。
没写进笔记本的东西，下一轮你就不记得了。`

// v2 说明：只补一条最小改动 —— 点明"结论也要记"，其余不变
const MECH_V2 = MECH_WEAK + `

一条提醒：**你这一轮想清楚的东西，如果只留在脑子里、没写进笔记本，下一轮就是不存在的。**
所以不要把"任务是什么"当成主要记录对象——真正要记的是你自己得出的判断与结论。`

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

async function callOnce({ thinking, messages }) {
  const body = {
    model: MODEL, messages, stream: false,
    ...(thinking === 'off' ? { thinking: { type: 'disabled' } } : { thinking: { type: 'enabled' }, reasoning_effort: 'high' }),
    tools: [TOOL], max_tokens: 4000,
  }
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  })
  const t = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${t.slice(0, 300)}`)
  return JSON.parse(t)
}
const parseArgs = s => { try { return JSON.parse(s) } catch { return {} } }

async function runTurn({ thinking, system, userText }) {
  const messages = [{ role: 'system', content: system }, { role: 'user', content: userText }]
  const chains = []; let answer = null
  for (let i = 0; i < 4; i++) {
    const r = await callOnce({ thinking, messages })
    const m = r.choices[0].message ?? {}
    const tcs = m.tool_calls ?? []
    const am = { role: 'assistant', content: m.content ?? '' }
    if (tcs.length) am.tool_calls = tcs
    if (m.reasoning_content) am.reasoning_content = m.reasoning_content
    messages.push(am)
    if (!tcs.length) { answer = m.content ?? ''; break }
    for (const tc of tcs) {
      const es = parseArgs(tc.function?.arguments ?? '{}').entries ?? []
      for (const e of es) chains.push({ text: e.text, labels: e.labels ?? {} })
      messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify({ ok: true, recorded: es.length }) })
    }
  }
  return { chains, answer }
}

/** 粗判"这条链是不是结论"：文本里出现原则/判断/结论/应当/必须，或标签里有 结论/答案/判断 */
function isConclusion(c) {
  const t = c.text + ' ' + Object.keys(c.labels).join(' ') + ' ' + Object.values(c.labels).join(' ')
  return /原则|结论|判断|答案|应当|必须|对齐|检索路径|线索/.test(t)
}

const CASES = [
  { id: 'off-weak', thinking: 'off', mech: MECH_WEAK },
  { id: 'off-v2', thinking: 'off', mech: MECH_V2 },
  { id: 'on-v2', thinking: 'on', mech: MECH_V2 },
]

const report = { model: MODEL, repeat: N, at: new Date().toISOString(), cases: [] }
for (const c of CASES) {
  console.log(`\n══════ ${c.id} × ${N} ══════`)
  const runs = []
  for (let i = 1; i <= N; i++) {
    try {
      const t = await runTurn({ thinking: c.thinking, system: c.mech, userText: QUESTION })
      const concl = t.chains.filter(isConclusion)
      runs.push({ i, chains: t.chains.length, conclusions: concl.length, answer: t.answer ?? '', texts: t.chains.map(x => x.text.slice(0, 70)) })
      console.log(`  #${i} 注册=${t.chains.length} 含结论=${concl.length} 回答=${t.answer ? t.answer.length + '字' : '（无）'}`)
      console.log(`      ${(t.answer ?? '（无回答）').slice(0, 120)}`)
    } catch (e) {
      runs.push({ i, error: e.message }); console.log(`  #${i} ERROR ${e.message}`)
    }
  }
  const ok = runs.filter(r => !r.error)
  report.cases.push({
    ...c,
    summary: {
      runs: ok.length,
      withChain: ok.filter(r => r.chains > 0).length,
      withConclusion: ok.filter(r => r.conclusions > 0).length,
      withAnswer: ok.filter(r => (r.answer ?? '').trim().length > 0).length,
      avgChains: ok.length ? +(ok.reduce((a, r) => a + r.chains, 0) / ok.length).toFixed(2) : 0,
    },
    runs,
  })
}
fs.writeFileSync(`${OUT}/e1c-report.json`, JSON.stringify(report, null, 2), 'utf8')
console.log('\n汇总：')
for (const c of report.cases) console.log(' ', c.id, JSON.stringify(c.summary))
console.log(`报告 → ${OUT}/e1c-report.json`)
