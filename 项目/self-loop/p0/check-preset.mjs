/**
 * 预设「渡·笔记本」静态校验
 * ① 转发入口可 import 且 name/inject/apply 三件齐（loader 的命名导出契约）
 * ② 转发入口指向的确实是工作区那一份（单一源码）
 * ③ agent.cordis.yml 可被 js-yaml 解析，且顶层行 id/name 符合预期
 * ④ preset.yml 可解析出 name/description/order
 * ⑤ du-notebook 已不在 desktop profile 里（避免双挂载）
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const HOME = process.env.USERPROFILE
const PRESET = path.join(HOME, '.dsh', '.agent-presets', 'notebook')
const ENTRY = path.join(PRESET, 'plugins', 'du-notebook', 'index.mjs')
const SRC = 'C:\\Users\\31617\\Desktop\\渡\\项目\\self-loop\\du-notebook插件\\index.mjs'

let pass = 0, fail = 0
const ok = (c, n, e) => { if (c) { pass++; console.log('  ✓', n) } else { fail++; console.log('  ✗', n, e ?? '') } }

console.log('\n[1] 插件入口（loader 契约）')
const mod = await import(pathToFileURL(ENTRY).href)
ok(mod.name === 'du-notebook', 'name 导出 = du-notebook', String(mod.name))
ok(Array.isArray(mod.inject) && mod.inject.length >= 3, 'inject 是数组且非空', JSON.stringify(mod.inject))
ok(typeof mod.apply === 'function', 'apply 是函数')

console.log('\n[2] 单一源码（联接，不是复制）')
const st = fs.lstatSync(path.dirname(ENTRY))
ok(st.isSymbolicLink() || fs.realpathSync(path.dirname(ENTRY)).toLowerCase().includes('desktop'),
  '预设入口是链接/指向工作区（不是独立副本）', String(fs.realpathSync(path.dirname(ENTRY))))
const srcTxt = fs.readFileSync(SRC, 'utf8')
ok(/export const name = 'du-notebook'/.test(srcTxt), '工作区源码是真身（有 name 导出）')
// 关键：入口侧不能存在第二份实现（避免漂移）
const entryTxt = fs.readFileSync(ENTRY, 'utf8')
ok(entryTxt === srcTxt, '入口读到的内容与工作区源码**逐字相同**（确为同一份）',
  `entry=${entryTxt.length}B src=${srcTxt.length}B`)

console.log('\n[3] agent.cordis.yml 可解析 + 顶层行')
let yaml = null
for (const r of ['D:\\DeepSeekHarness\\apps\\cli\\node_modules', 'D:\\DeepSeekHarness\\node_modules']) {
  try { yaml = createRequire(path.join(r, 'x.js'))('js-yaml'); break } catch { /* next */ }
}
if (!yaml) { console.log('  (未找到 js-yaml，跳过 YAML 校验)') } else {
  let raw = fs.readFileSync(path.join(PRESET, 'agent.cordis.yml'), 'utf8')
  raw = raw.replace(/!!js[^\n]*/g, 'placeholder')
  try {
    const doc = yaml.load(raw)
    const rows = (doc || []).map(r => r.id + (r.group ? '(group)' : ' → ' + String(r.name)))
    ok(Array.isArray(doc) && doc.length >= 5, 'YAML 解析成功，顶层行数 ≥5', `实际 ${doc?.length}`)
    console.log('     ' + rows.join('\n     '))
    const nb = (doc || []).find(r => r.id === 'du-notebook')
    ok(nb?.name === './plugins/du-notebook/index.mjs',
      'du-notebook 行写到具体文件（ESM 不接受目录导入 —— 22:37 实测踩过）', JSON.stringify(nb?.name))
    ok(nb?.config?.mode === 'book', 'mode=book')
    ok(!(doc || []).some(r => r.id === 'persona'),
      'persona 行未挂载（其 text 必填；留空会让整个预设 mount 失败 —— 22:37 实测）')
    ok(!(doc || []).some(r => r.id === 'agent-instructions'), 'agent-instructions 未挂载（符合 v0.8 L3/L4）')
    const fss = (doc || []).find(r => r.id === 'tool-fs-search')
    ok(fss?.config?.sampleOverCapGlobResults === false,
      'tool-fs-search 的必填项 sampleOverCapGlobResults 已给（22:37 实测踩过）', JSON.stringify(fss?.config))
    // 名字对还不够：入口文件必须真实可达（junction 没断）
    const entryAbs = path.join(PRESET, 'plugins', 'du-notebook', 'index.mjs')
    ok(fs.existsSync(entryAbs), '预设内入口文件真实可达（junction 未断）', entryAbs)
    // 与 schema 对照：本预设里凡带 config 的行，其必填项都给了（只查我们已知的三处）
    const persona2 = (doc || []).find(r => r.id === 'persona')
    ok(persona2 === undefined, '不会出现“persona 行存在但 text 缺失”的形态')
  } catch (e) { ok(false, 'YAML 解析失败', e.message) }

  const pmeta = yaml.load(fs.readFileSync(path.join(PRESET, 'preset.yml'), 'utf8'))
  ok(pmeta?.name === '渡·self-loop' && typeof pmeta?.description === 'string', 'preset.yml 有 name + description', JSON.stringify(pmeta?.name))
  ok(typeof pmeta?.order === 'number', 'preset.yml 有 order（排序用）')
}

console.log('\n[4] 不与 profile 双挂载')
const profPkg = JSON.parse(fs.readFileSync(path.join(HOME, '.dsh', 'profiles', 'desktop', 'package.json'), 'utf8'))
ok(!('du-notebook' in (profPkg.dependencies ?? {})), 'desktop profile 依赖里没有 du-notebook')
ok(!fs.existsSync(path.join(HOME, '.dsh', 'profiles', 'desktop', 'node_modules', 'du-notebook')), 'profile node_modules 里也没有残留副本')
const patch = fs.readFileSync(path.join(HOME, '.dsh', 'profiles', 'desktop', 'cordis.patch.yml'), 'utf8')
ok(/id: du-notebook\n\s+name: du-notebook\n\s+disabled: true/.test(patch), 'profile patch 里那一行已 disabled（留作回退开关）')

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
