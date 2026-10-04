/**
 * 用 DSH 自己的 discoverPresets 扫根，看 notebook 到底是"好的"还是 broken / 压根没扫到。
 * 关键：必须用 DSH 加载器的 YAML 方言（带 !!js 的那个 schema），普通 js-yaml 会误判。
 */
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const DSH = 'D:\\DeepSeekHarness'
const HOME = process.env.USERPROFILE

// 从 DSH 仓的 .pnpm 里解析出构建产物（lib/index.js）
const candidates = [
  path.join(DSH, 'node_modules', '@deepseek-ai', 'dsh-agent-presets'),
  path.join(DSH, 'packages', 'preset', 'agent-presets'),
  path.join(DSH, 'packages', 'bundle', 'web-app', 'node_modules', '@deepseek-ai', 'dsh-agent-presets'),
  path.join(DSH, 'apps', 'cli', 'node_modules', '@deepseek-ai', 'dsh-agent-presets'),
]
let mod = null, used = null
for (const c of candidates) {
  try {
    if (!fs.existsSync(c)) continue
    const req = createRequire(path.join(c, 'package.json'))
    mod = req(c)
    used = c
    break
  } catch (e) { console.error('  resolve 失败', c, e.message) }
}
if (!mod) { console.error('解析不到 dsh-agent-presets'); process.exit(2) }
console.log('用到的包：', used)
console.log('导出：', Object.keys(mod).slice(0, 12).join(', '))

const { discoverPresets, scanRoot } = mod
if (typeof discoverPresets !== 'function') { console.error('没有 discoverPresets 导出'); process.exit(2) }

const userRoot = path.join(HOME, '.dsh', '.agent-presets')
const shipped = path.join(DSH, 'apps', 'cli', 'config', 'agent-presets')

console.log('\n=== 单扫用户根 ===', userRoot, fs.existsSync(userRoot))
try {
  const rows = await scanRoot({ path: userRoot, trust: 'user' })
  for (const r of rows) {
    console.log('  id=%-12s name=%-14s order=%-4s broken=%s', r.id, r.name ?? '(无)', r.order ?? '-', r.broken ?? '（无 → 可挂载）')
  }
} catch (e) { console.log('  scanRoot 抛错：', e.message) }

console.log('\n=== 单扫系统根 ===', shipped, fs.existsSync(shipped))
try {
  const rows = await scanRoot({ path: shipped, trust: 'system' })
  for (const r of rows) console.log('  id=%-12s name=%-14s broken=%s', r.id, r.name ?? '(无)', r.broken ?? '（无）')
} catch (e) { console.log('  scanRoot 抛错：', e.message) }

console.log('\n=== 两根合起来（= 宿主看到的名册）===')
try {
  const all = await discoverPresets([
    { path: shipped, trust: 'system' },
    { path: userRoot, trust: 'user' },
  ])
  for (const r of all) console.log('  id=%-12s trust=%-7s name=%-14s broken=%s', r.id, r.trust, r.name ?? '(无)', r.broken ?? '（无）')
  console.log('\n总行数 =', all.length)
} catch (e) { console.log('  discoverPresets 抛错：', e.message) }
