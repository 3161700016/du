// profile 配置静态校验（YAML + JSON + 安装落点）
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const roots = ['D:\\DeepSeekHarness\\apps\\cli\\node_modules', 'D:\\DeepSeekHarness\\node_modules', 'D:\\DeepSeekHarness\\packages\\bundle\\web-app\\node_modules']
let yaml = null
for (const r of roots) {
  try { yaml = createRequire(path.join(r, 'x.js'))('js-yaml'); break } catch { /* next */ }
}
const PROFILE = path.join(process.env.USERPROFILE, '.dsh', 'profiles', 'desktop')

if (yaml) {
  let raw = fs.readFileSync(path.join(PROFILE, 'cordis.patch.yml'), 'utf8')
  raw = raw.replace(/!!js[^\n]*/g, 'placeholder')
  try {
    const doc = yaml.load(raw)
    const ids = (doc || []).map(e => e.insert ? 'insert:[' + e.insert.map(r => r.id).join('+') + ']' : e.id)
    console.log('YAML OK，条目数 =', doc.length)
    console.log('id 序列：', ids.join(' | '))
    const nb = (doc || []).find(e => e.id === 'du-notebook')
    console.log('du-notebook 行 =', JSON.stringify(nb))
  } catch (e) { console.log('YAML 解析失败：', e.message) }
} else {
  console.log('未找到 js-yaml，跳过 YAML 校验')
}

const pkg = JSON.parse(fs.readFileSync(path.join(PROFILE, 'package.json'), 'utf8'))
console.log('package.json OK，依赖 =', Object.keys(pkg.dependencies))
console.log('du-notebook 入口存在 =', fs.existsSync(path.join(PROFILE, 'node_modules', 'du-notebook', 'index.mjs')))
console.log('du-base 入口存在 =', fs.existsSync(path.join(PROFILE, 'node_modules', 'du-base', 'index.js')))
