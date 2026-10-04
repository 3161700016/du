/**
 * 针对 22:37 三个 mount 报错的定点核对（不复现整机挂载，只核 schema 层必填项）
 * ① persona：本预设不得再出现该行（其 text 必填）
 * ② tool-fs-search：sampleOverCapGlobResults 必填
 * ③ du-notebook：name 必须是可解析到**文件**的相对路径（相对组合文件目录）
 * 顺带：检查 plugins/ 下有没有孤儿目录（早先的转发方案遗留）
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const HOME = process.env.USERPROFILE
const PRESET = path.join(HOME, '.dsh', '.agent-presets', 'notebook')
const DSH = 'D:\\DeepSeekHarness'

let pass = 0, fail = 0
const ok = (c, n, e) => { if (c) { pass++; console.log('  ✓', n) } else { fail++; console.log('  ✗', n, e ?? '') } }

let yaml = null
for (const r of [path.join(DSH, 'apps', 'cli', 'node_modules'), path.join(DSH, 'node_modules')]) {
  try { yaml = createRequire(path.join(r, 'x.js'))('js-yaml'); break } catch { /* next */ }
}
const doc = yaml.load(fs.readFileSync(path.join(PRESET, 'agent.cordis.yml'), 'utf8').replace(/!!js[^\n]*/g, 'placeholder'))

console.log('\n[①] persona 行（原报错：$.text missing required value）')
ok(!doc.some(r => r.id === 'persona'),
  '预设内没有 persona 行 ⇒ 不会触发 text 必填校验（该行留空即挂载失败）')

console.log('\n[②] tool-fs-search（原报错：$.sampleOverCapGlobResults missing required value）')
const fss = doc.find(r => r.id === 'tool-fs-search')
ok(fss !== undefined, 'tool-fs-search 行还在（我们要这个工具）')
ok(fss?.config?.sampleOverCapGlobResults === false, 'sampleOverCapGlobResults=false（与基础 bundle 一致）', JSON.stringify(fss?.config))
// 对照真实 schema：其余字段都有 default
const schemaSrc = fs.readFileSync(path.join(DSH, 'packages', 'fs', 'tool-fs-search', 'src', 'index.ts'), 'utf8')
const required = [...schemaSrc.matchAll(/^\s{2}(\w+): z\.\w+\(\)\.required\(\),/gm)].map(m => m[1])
ok(required.length === 1 && required[0] === 'sampleOverCapGlobResults',
  '该插件只有 sampleOverCapGlobResults 一个必填项（其余都有 default）', JSON.stringify(required))

console.log('\n[③] du-notebook 入口（原报错：Cannot find module … index.json）')
const nb = doc.find(r => r.id === 'du-notebook')
ok(nb?.name === './plugins/du-notebook/index.mjs', 'name 指到具体 .mjs 文件', String(nb?.name))
const resolved = path.resolve(PRESET, nb.name)
ok(fs.existsSync(resolved) && fs.statSync(resolved).isFile(),
  '按“相对组合文件目录”解析后是个真实**文件**（ESM 只接受文件，不接受目录）', resolved)
ok(fs.realpathSync(resolved).toLowerCase().includes('desktop'),
  '该文件经 junction 落回工作区源码（单一源码）', fs.realpathSync(resolved))
// 模拟 Include 的解析语义：相对 → 组合文件目录
ok(nb.name.startsWith('./'), '用的是相对说明符（Include 按组合目录解析，正是我们要的语义）')

console.log('\n[④] plugins/ 下应只有 du-notebook 一个联接（早先"转发文件"方案已清掉）')
const pluginsDir = path.join(PRESET, 'plugins')
for (const child of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
  const p = path.join(pluginsDir, child.name)
  // ⚠ Dirent.isDirectory() 对 junction 返回 false；要用 statSync（会跟随联接）
  const isDir = fs.statSync(p).isDirectory()
  ok(child.name === 'du-notebook' && isDir, `${child.name} 是预期的目录联接`, p)
}
const entries = fs.readdirSync(pluginsDir)
ok(entries.length === 1, 'plugins/ 下只有一个条目（无遗留）', JSON.stringify(entries))

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
