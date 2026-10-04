$ErrorActionPreference = 'Stop'
$out = 'C:\Users\31617\Desktop\New folder\_dsh_recon'
$data = Get-Content (Join-Path $out 'extract.json') -Raw -Encoding UTF8 | ConvertFrom-Json

$packages = $data.packages
$records  = $data.records
$provider = @{}
foreach ($p in $data.providers.PSObject.Properties) { $provider[$p.Name] = $p.Value }
$unknownH = @{}
foreach ($p in $data.unknownInjectTargets.PSObject.Properties) { $unknownH[$p.Name] = $p.Value }
$patchMap = $data.patchMap

# ---- helpers -------------------------------------------------------------
function Esc([string]$s) { if (-not $s) { return '' } ($s -replace '\|', '\|') -replace '\r?\n', ' ' }
function Short([string]$s, [int]$n = 160) {
  if (-not $s) { return '' }
  $t = $s -replace '\r?\n', ' '
  if ($t.Length -gt $n) { return $t.Substring(0, $n) + '…' }
  return $t
}
function InjectText($r) {
  $parts = New-Object System.Collections.Generic.List[string]
  if ($r.injStatic.Count) { $parts.Add('static: ' + (($r.injStatic | Select-Object -Unique) -join ', ')) }
  if ($r.injExport.Count) { $parts.Add('export const: ' + (($r.injExport | Select-Object -Unique) -join ', ')) }
  if ($r.injObj.Count) { $parts.Add('inject: ' + (($r.injObj | Select-Object -Unique) -join ', ')) }
  if ($r.injCall.Count) { $parts.Add('ctx.inject(): ' + (($r.injCall | Select-Object -Unique) -join ', ')) }
  if ($r.injDestructured.Count -and -not $r.injCall.Count) { $parts.Add('inject(): ' + (($r.injDestructured | Select-Object -Unique) -join ', ')) }
  if ($parts.Count -eq 0) { return '—' }
  return ($parts -join '; ')
}
function PluginName($r, $pkgDir) {
  $ids = @($patchMap | Where-Object { $_.name -eq $r.pkgName -or $_.name.StartsWith($r.pkgName + '/') } | ForEach-Object { $_.id } | Select-Object -Unique)
  $bits = New-Object System.Collections.Generic.List[string]
  $primary = $null
  if ($r.names.Count) { $primary = ($r.names -join ', ') }
  elseif ($r.defObjName) { $primary = $r.defObjName }
  elseif ($r.serviceKeys.Count) { $primary = ($r.serviceKeys -join ', ') }
  elseif ($r.classes.Count) { $primary = ($r.classes -join ', ') }
  elseif ($ids.Count) { $primary = ($ids -join ', ') }
  if (-not $primary) {
    $base = ($pkgDir -split '\\')[-1]
    $primary = $base + '（无 name/服务键导出，文件: ' + ($r.file -split '\\')[-1] + '）'
  }
  if ($primary) { $bits.Add($primary) }
  $extra = @()
  if ($ids.Count) { $extra += ('组合id: ' + ($ids -join '/')) }
  if ($r.serviceKeys.Count) { $extra += ('服务键: ' + ($r.serviceKeys -join '/')) }
  if ($r.provides.Count) { $extra += ('provide: ' + ($r.provides -join '/')) }
  if ($r.classes.Count -and -not $r.serviceKeys.Count) { $extra += ('类: ' + ($r.classes -join '/')) }
  $outName = ($bits -join ' ')
  if ($extra.Count) { $outName = $outName + '（' + ($extra -join '；') + '）' }
  return $outName
}
function Get-Domain([string]$pkgDir, $names) {
  $top = ($pkgDir -split '\\')[0]
  $n = (@($names) -join ' ').ToLower()
  if ($top -eq 'client') { return 'client-ui-*' }
  if ($n -match '(^|,\s*)tool-' -or $n -match '^tool-') { return 'tool-*' }
  switch ($top) {
    'core' { return 'core' }
    'context' { return 'context' }
    'compaction' { return 'compaction' }
    'session' { return 'session' }
    'session-query' { return 'session' }
    'llm' { return 'llm' }
    'sandbox' { return 'sandbox' }
    'e2b' { return 'sandbox' }
    'fs' { return 'sandbox' }
    'subagent' { return 'subagent' }
    'workflow' { return 'workflow' }
    'goal' { return 'goal' }
    'skill' { return 'skill' }
    'storage' { return 'storage' }
    'web' { return 'web' }
    default { return 'other' }
  }
}

$domainOrder = @('core','context','session','llm','compaction','tool-*','sandbox','subagent','workflow','goal','skill','storage','web','client-ui-*','other')
$domainTitle = @{
  'core' = 'core（内核：agent / loop / session / tools / system-prompt / scope）'
  'context' = 'context（上下文注入：instructions / file-reference / time / tmux）'
  'session' = 'session（会话域：session-query / 标题 / 投影 / 持久化 / 遥测）'
  'llm' = 'llm（模型适配与重试 / token 计量）'
  'compaction' = 'compaction（上下文压缩）'
  'tool-*' = 'tool-*（工具插件族）'
  'sandbox' = 'sandbox / fs / e2b（文件系统与沙箱边界）'
  'subagent' = 'subagent（子代理驱动与工具）'
  'workflow' = 'workflow（工作流执行与工具）'
  'goal' = 'goal（同会话目标）'
  'skill' = 'skill（技能系统）'
  'storage' = 'storage（键值/域存储）'
  'web' = 'web（搜索/抓取提供方与工具）'
  'client-ui-*' = 'client-ui-*（Web 客户端 UI 插件）'
  'other' = '其他（boot / bundle / host / shell / interaction / credentials / acp / mcp / guard / jobs / extensions / preset / util / workspace / experimental / examples …）'
}

# ---- classify records ----------------------------------------------------
$domainNote = @{
  'core' = 'core 依赖链：`agent-loop` 是核心汇点（static inject `agents, sessions, llm, tools, systemPrompt`，运行期 `ctx.inject([''sessionPersistence''])`）；`tools`（ToolRuntime）静态注入 `systemPrompt`，把工具 schema 喂进系统提示词；`agents`、`sessions` 各自只有一个运行期 `typert` 依赖；`systemPrompt` 与 `agent-default-model` 是零依赖底座。即业务方向恒为：agent-loop → {agents, sessions, llm, tools} → systemPrompt，无反向静态边。'
  'context' = '上下文提供方全是「挂到 agents/systemPrompt 上的叶子」：`agent-instructions` 零依赖，`time-context`/`tmux-context` 只 inject `agents`（注册每步上下文），`file-reference-local` 注入 `agents` + 运行期 `systemPrompt/tools`，`session-reference` 注入 `sessionQuery`。'
  'session' = '会话域以 `core/session` 的 `sessions` 为地基：持久化后端（jsonl/sqlite）静态注入 `sessions`；投影链 `sessionProjections` → `sessionProjectionCache`（→ `storageDomain`）；标题链 `sessionTitle` ← `session-title-*-llm`（注入 `sessionTitle, llm, sessions`）；`sessionQuery` 注入 `sessions` + 运行期 `sessionPersistence`。'
  'llm' = '`llm` 是接口层（零依赖），`llm-deepseek`/`llm-pi-ai` 注入 `llm` 注册适配路由，`llm-retry` 只 inject `agents`，`tokenMeter` 运行期读 `sessionProjections`——全部单向下行。'
  'compaction' = '`compaction` 抽象 seam 零依赖；`compaction-basic` 注入 `llm, tokenMeter, sessions` 做摘要压缩；`toolResultPruner` 只依赖 `tokenMeter`；`command-compact` 经 `commands` + `compaction` 挂 slash 命令。'
  'tool-*' = 'tool-* 与 `tools` 的关系：每个 tool-* 插件 `export const inject = [''tools'', …]` —— `tools`（`core/tools` 的 ToolRuntime）是**唯一的工具注册/执行入口**，tool-* 在 apply 时 `ctx.tools.register(...)` 上架工具；第二固定成员是 `systemPrompt`（发布工具 schema 进系统提示词；`tool-str-replace-editor`/`tool-todo` 等少数不挂）；第三个成员是各自领域服务（`fs`/`shell`/`web`/`jobs`/`subagents`/`workflowEngine`/`skills`/`goals`…）。tool-* 之间**没有任何横向依赖**，全部是星型挂在 `tools` 上的叶子，因此增删工具插件不会牵动骨架。'
  'sandbox' = '边界三层：能力服务（`fs`/`subprocess`/`sandbox`/`e2b`）、策略层（`sandbox-policy`、`fs-observation-policy`）、实现后端（`fs-local`/`fs-sandbox`/`fs-e2b`/`subprocess-e2b`）。`fs-sandbox` 是随 bundle 常挂的文件效果边界。'
  'subagent' = '`subagents`（subagent 域服务）是中枢，驱动实现（spawn-in-process / fork-in-process / dsh-sdk / acp / codex / claude-code）向它注册 provider；`tool-subagent*` 全部只 inject `tools, subagents`（+ `systemPrompt`）。'
  'workflow' = '`workflowEngine` 中枢 + `workflow-worker-thread` 实现 + `tool-workflow`/`tool-ralph` 两个模型面工具（都 inject `tools, workflowEngine, systemPrompt`）。'
  'goal' = '`goals` 域服务 + `goal-round-driver`（回合驱动）+ `command-goal`（slash）+ `tool-goal`（模型面，inject `agents, goals, tools, systemPrompt`）。'
  'skill' = '`skills` 域服务 + `skill-filesystem` 等来源 + `tool-skill`（inject `agents, tools, skills`）。'
  'storage' = '`storage` 抽象 + `storage-json`/`storage-sqlite` 后端 + `storage-domain`（域数据层，被 `sessionProjectionCache` 消费）。'
  'web' = '`web` 能力 seam（选择 searchProvider）+ 搜索提供方（`web-search-deepseek`/`-exa`/`-perplexity`）+ `web-fetch-http` + `tool-web`（inject `tools, web, systemPrompt`）。'
  'client-ui-*' = 'ui-* 的共同依赖：42 个 ui-* 记录的 inject **交集为空**（没有任何一个服务被全部 ui 插件依赖），但高度趋同——`slots`（30）、`locale`（25）、`sessions`（18）、`remote`（17）、`connection`（14）是五强，其后是 `settingsScope`（7）、`workspaces`（6）、`inputTriggers`（5）、`conversationEvents`（5）、`commandUi`（3）。模式：UI 插件只依赖「槽位 + 文案 + 会话镜像 + RPC 远端」四类公共座，其余一律走 `slots` 动态插槽互不感知，因此 ui-* 之间几乎零横向依赖。'
  'other' = '其余为装配/宿主/交互/凭据等支撑域：boot（app-boot、cmdline）、bundle（base/headless/web-app，纯 cordis.patch.yml 组合层）、host（webserver、apiproxy、plugin-inventory、directory-picker）、shell（shell/shell-env）、interaction（commands、user-approval、user-questions、permission-presets、tool-ask-user）、credentials、acp、mcp、guard（repeat-tool-reminder、timeout-policy）、jobs、extensions（cordis 双端 runner、tool-cordis）、preset（persona、agent-presets）、util、workspace、spill、terminal、lsp、plan、settings、typert、code-runtime、attachment、feedback、identity、schedule、typert、experimental、examples、test-support。'
}
$primary = @($records | Where-Object { $_.kind -ne 'invariant-companion' })
$invariants = @($records | Where-Object { $_.kind -eq 'invariant-companion' })

foreach ($r in $primary) {
  $r | Add-Member -NotePropertyName domain -NotePropertyValue (Get-Domain $r.pkgDir $r.names) -Force
}

# popularity without invariant-companion sources
$pop2 = @{}
$popSources = @{}
foreach ($r in $records) {
  if ($r.kind -eq 'invariant-companion') { continue }
  foreach ($k in $r.allInject) {
    if (-not $pop2.ContainsKey($k)) { $pop2[$k] = 0 }
    $pop2[$k]++
    if (-not $popSources.ContainsKey($k)) { $popSources[$k] = New-Object System.Collections.Generic.List[string] }
    $src = ($r.names + $r.serviceKeys) -join '/'
    if (-not $src) { $src = $r.pkgDir }
    $popSources[$k].Add($src)
  }
}

# dependents count: how many distinct packages inject a key this package provides
$dependents = @{}
foreach ($r in $primary) {
  foreach ($k in ($r.serviceKeys + $r.provides)) {
    if (-not $k) { continue }
    if (-not $dependents.ContainsKey($k)) { $dependents[$k] = New-Object System.Collections.Generic.HashSet[string] }
    foreach ($s in $records) {
      if ($s.pkgDir -eq $r.pkgDir) { continue }
      if ($s.allInject -contains $k) { [void]$dependents[$k].Add($s.pkgDir) }
    }
  }
}

# ---- markdown -----------------------------------------------------------
$md = New-Object System.Collections.Generic.List[string]
$md.Add('# DeepSeek Harness 插件清单与依赖关系图')
$md.Add('')
$md.Add('> 生成时间：2026-09-30 14:13 (+08:00) · 数据来源：`D:\DeepSeekHarness\packages\**\src\**\*.ts`（忽略 lib/node_modules/tests）+ 各包 `package.json` + `bundle/*/cordis.patch.yml`')
$md.Add('> 提取口径：`export class X extends Service` + `static inject`、`export const name/inject`、默认导出对象 `{ name, inject, apply }`、`ctx.inject([...])`、`ctx.provide(''k'')`、`super(ctx, ''key'')`。')
$kindCounts = ($primary | Group-Object kind | Sort-Object Name | ForEach-Object { "$($_.Name) $($_.Count)" }) -join ' / '
$md.Add(('> 全仓库共 **' + $packages.Count + ' 个包**、**' + $records.Count + ' 条插件记录**：其中 **' + $invariants.Count + ' 条**是每个包固定的 companion 插件 `<pkg>-invariant`（`inject = [''invariants'']`，见附录 A），**' + $primary.Count + ' 条**为实质插件记录（' + $kindCounts + '）。'))
$md.Add('')
$md.Add('## 第一节 · 总表（按包分组）')
$md.Add('')
$md.Add('说明：`inject 依赖` 列区分声明形式（`static:` = Service 静态注入；`export const:` = 函数式插件导出；`inject:` = 对象字面量/插件选项；`ctx.inject():` = 运行期按名注入）。`—` 表示无静态依赖（可能有 `ctx.get(''…'')` 机会式依赖）。')

foreach ($d in $domainOrder) {
  $rows = @($primary | Where-Object { $_.domain -eq $d } | Sort-Object pkgDir, file)
  if ($rows.Count -eq 0) { continue }
  $md.Add('')
  $md.Add('### ' + $domainTitle[$d])
  $md.Add('')
  $md.Add('| 插件名 | 包 | inject 依赖 | 一句话功能 |')
  $md.Add('|---|---|---|---|')
  foreach ($r in $rows) {
    $pkgCell = '`' + $r.pkgDir + '`'
    $name = PluginName $r $r.pkgDir
    $desc = Short $r.description 120
    if (-not $desc) { $desc = '（package.json 无 description）' }
    $md.Add('| ' + (Esc $name) + ' | ' + $pkgCell + ' | ' + (Esc (InjectText $r)) + ' | ' + (Esc $desc) + ' |')
  }
}

# ---- section 2 -----------------------------------------------------------
$md.Add('')
$md.Add('## 第二节 · 被依赖最多的插件 TOP 20（骨架节点）')
$md.Add('')
$md.Add('统计口径：全仓库所有实质插件记录（不含 227 个 `-invariant` companion）中，该服务键/插件名被 `static inject` / `export const inject` / `inject:` / `ctx.inject()` 引用的次数。`invariants` 是 companion 专用（227 次，见附录 A），不参与排名。')
$md.Add('')
$md.Add('| 排名 | 服务键 / 插件名 | 被 inject 次数 | 提供方包 | 提供形式 | 典型注入方 |')
$md.Add('|---|---|---|---|---|---|')
$rank = 0
foreach ($kv in ($pop2.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 20)) {
  $rank++
  $key = $kv.Key
  $provPkg = if ($provider.ContainsKey($key)) { (@($provider[$key]) -join ' / ') } else { '（仓库内无提供方，框架/远端提供）' }
  $provForm = if ($provider.ContainsKey($key)) { 'Service/provide' } else { '—' }
  $srcs = @($popSources[$key] | Select-Object -Unique | Select-Object -First 4) -join ', '
  $md.Add('| ' + $rank + ' | `' + (Esc $key) + '` | ' + $kv.Value + ' | `' + (Esc $provPkg) + '` | ' + $provForm + ' | ' + (Esc $srcs) + ' |')
}
$md.Add('')
$md.Add('**骨架解读**：`sessions` / `tools` / `slots` / `locale` / `systemPrompt` 是五个“万人迷”节点——`sessions`（事件溯源会话库）是几乎所有业务插件的数据中枢，`tools` 是全部 `tool-*` 的注册入口，`systemPrompt` 是模型可见面的汇点，`slots`/`locale`/`connection`/`remote` 则是 UI 插件的四大公共座。`agents`、`subagents`、`llm`、`sessionPersistence`、`sessionProjections` 构成第二梯队。注意 `invariants`（227 次）是每个包 companion 插件对 `runtime-diagnostics/invariants` 的固定注册，属横切设施而非业务骨架。')

# ---- section 3 -----------------------------------------------------------
$md.Add('')
$md.Add('## 第三节 · 按领域分组')
$md.Add('')
$md.Add('每组列出成员（插件名 ← 包），以及组内依赖边（A → B 表示 A 的 inject 中含 B 提供的服务键）。')
foreach ($d in $domainOrder) {
  $rows = @($primary | Where-Object { $_.domain -eq $d } | Sort-Object pkgDir, file)
  if ($rows.Count -eq 0) { continue }
  $md.Add('')
  $md.Add('### ' + $domainTitle[$d] + '（' + $rows.Count + '）')
  $md.Add('')
  foreach ($r in $rows) {
    $nm = ($r.names + $r.serviceKeys + $r.provides) -join '/'
    if (-not $nm) { $nm = [System.IO.Path]::GetFileNameWithoutExtension(($r.file -split '\\')[-1]) }
    $dep = @($r.allInject | Where-Object { $_ -ne 'invariants' } | Select-Object -Unique) -join ', '
    if ($dep) { $md.Add('- `' + (Esc $nm) + '` ← `' + $r.pkgDir + '` → deps: ' + $dep) }
    else { $md.Add('- `' + (Esc $nm) + '` ← `' + $r.pkgDir + '` → deps: 无（叶子插件）') }
  }
  # intra-group edges
  $edgesIntra = New-Object System.Collections.Generic.List[string]
  $keysByPkg = @{}
  foreach ($r in $rows) {
    if (-not $keysByPkg.ContainsKey($r.pkgDir)) { $keysByPkg[$r.pkgDir] = New-Object System.Collections.Generic.HashSet[string] }
    foreach ($k in ($r.serviceKeys + $r.provides + $r.names)) { if ($k) { [void]$keysByPkg[$r.pkgDir].Add($k) } }
  }
  foreach ($r in $rows) {
    foreach ($dep2 in $r.allInject) {
      if ($dep2 -eq 'invariants') { continue }
      foreach ($p2 in $keysByPkg.Keys) {
        if ($p2 -eq $r.pkgDir) { continue }
        if ($keysByPkg[$p2].Contains($dep2)) {
          $edgesIntra.Add('`' + $r.pkgDir + '` → `' + $p2 + '`（via ' + $dep2 + '）')
        }
      }
    }
  }
  if ($edgesIntra.Count) {
    $md.Add('')
    $md.Add('组内依赖：')
    foreach ($e in ($edgesIntra | Select-Object -Unique | Sort-Object)) { $md.Add('- ' + $e) }
  }
  if ($domainNote.ContainsKey($d)) {
    $md.Add('')
    $md.Add('> ' + $domainNote[$d])
  }
}

# ---- section 4 -----------------------------------------------------------
$md.Add('')
$md.Add('## 第四节 · 可疑的循环依赖与孤儿插件')
$md.Add('')
$md.Add('### 4.1 循环依赖')
$md.Add('')
$md.Add('包级依赖图（节点=包，边=「A 的 inject 命中 B 提供的服务键」）用 DFS 全遍历检测。在把**同名服务键的多提供方**都展开为边之后，报出以下回边：')
$md.Add('')
if ($data.cycles.Count -eq 0) {
  $md.Add('（无回边）')
} else {
  foreach ($c in $data.cycles) { $md.Add('- `' + $c + '`') }
}
$md.Add('')
$md.Add('**逐条核实后，全部是 host/client 双端镜像造成的假环，不是真实循环依赖**：')
$md.Add('')
$md.Add('- `sessions` 这个服务键有**两个提供方**：`core\session`（host 侧事件溯源会话库，`super(ctx, ''sessions'')`）和 `client\runtime\src\client\sessions\service.ts`（浏览器侧镜像服务）。同理 `connection` 在 `client\connection` 的 host 端与 client 端各有一个 `src/index.ts` 提供一次，`slots`/`workspaces`/`conversationEvents`/`conversationViews` 均由 `client\runtime` 的浏览器半边提供。')
$md.Add('- `host\apiproxy`（remote RPC 网关）静态注入 `sessions`、`sessionQuery`、`tools`；`client\connection` 注入 `apiProxy`；`client\runtime` 注入 `connection`。把 host 剖面（`core/session`、`core/tools`、`session-query/session-query`、`host/apiproxy`）与 browser 剖面（`client/runtime`、`client/connection`）分开看，两个剖面各自都是无环 DAG，回边只在“同名键被两个剖面各提供一次”被错误缝合时才出现。')
$md.Add('- 这也正是仓库里 `cordis-host-runner` / `cordis-client-runner` 注释所说的「两个半边在各自程序里编译、`Context` 合并的是不同服务键」的设计：静态提取无法区分半边，是提取方法的局限而非代码的环。')
$md.Add('')
$md.Add('需要留意的“弱耦合环”风险点（非硬环，但方向上互相可达）：')
$md.Add('- `tools` ↔ `systemPrompt`：`ToolRuntime` 静态注入 `systemPrompt`（把工具 schema 喂给系统提示词），而 README 声明 `SystemPrompt` 反向通过 `ctx.systemPrompt.tools()` 消费工具目录——第二跳走的是运行期方法调用而非 inject，静态图上看是单向边，但语义上互相感知，改动任意一侧都要回归另一侧。')
$md.Add('- `slots` / `locale` / `theme` 等 UI 插槽服务被 `ui-*` 大量 inject，同时槽位的“返回插件”又反向注入 `slots`（`ui-slots` 动态键机制）——动态键 `surface.*` 让静态提取无法闭合，属设计上的运行期环。')
$md.Add('')
$md.Add('### 4.2 孤儿插件（没人 inject 它，也不 inject 核心）')
$md.Add('')
$orphans = New-Object System.Collections.Generic.List[string]
foreach ($r in $primary) {
  $keys = @($r.serviceKeys + $r.provides | Where-Object { $_ } | Select-Object -Unique)
  $deps = @($r.allInject | Where-Object { $_ -ne 'invariants' } | Select-Object -Unique)
  if ($deps.Count -eq 0) {
    $nobody = $true
    foreach ($k in $keys) {
      if ($dependents.ContainsKey($k) -and $dependents[$k].Count -gt 0) { $nobody = $false }
    }
    if ($keys.Count -eq 0) { $nobody = $true }
    if ($nobody) { $orphans.Add('| ' + (Esc (PluginName $r $r.pkgDir)) + ' | `' + $r.pkgDir + '` | ' + (Esc (Short $r.description 90)) + ' |') }
  }
}
$md.Add('判定标准：不含任何实质 inject（`invariants` 不计），且其提供的服务键/插件名没有任何其他包 inject。这些是“自含入口型”插件（工具/命令/启动器），不构成骨架风险，但没有下游消费者意味着删掉它们不影响任何别的插件：')
$md.Add('')
$md.Add('| 插件名 | 包 | 功能 |')
$md.Add('|---|---|---|')
foreach ($o in $orphans) { $md.Add($o) }
$md.Add('')
$md.Add('### 4.3 组合孤儿（源码存在但没有被任何 cordis.patch.yml 装配）')
$md.Add('')
$md.Add('以下包含实验/示例/备选实现，未进入 shipped 组合：')
$md.Add('')
$md.Add('- `examples/*`（acp-demo、agent-spine-demo、jsonrpc-demo）——示例插件，按需手载。')
$md.Add('- `experimental/*`（agent-team、tool-agent-team）——实验域，未进 base/web-app 组合。')
$md.Add('- 各种“备选实现”：`storage-json` vs `storage-sqlite`、`session-persistence-jsonl` vs `session-persistence-sqlite`、`session-query-sqlite`（默认 `openAt: never`）、`web-search-exa`/`web-search-perplexity`/`web-fetch-http`、`e2b/*`、`subagent-codex`/`subagent-claude-code`/`subagent-acp`/`subagent-dsh-sdk`（自带 cordis.patch.yml 供特定 profile 叠加）、`tool-bash-persistent`/`tool-pwsh-persistent`、`skill-badge`（patch 中 `disabled: true`）。')
$md.Add('')
$md.Add('### 4.4 无仓库内提供方的注入目标（框架/远端服务）')
$md.Add('')
foreach ($kv in ($unknownH.GetEnumerator() | Where-Object { $_.Key -match '^[A-Za-z_][A-Za-z0-9_.]*$' } | Sort-Object { $_.Value.Count } -Descending | Select-Object -First 20)) {
  $md.Add('- `' + $kv.Key + '` × ' + $kv.Value.Count + '（注入方：' + ((@($kv.Value | Select-Object -Unique | Select-Object -First 3)) -join ', ') + '）')
}

# ---- appendix A ---------------------------------------------------------
$md.Add('')
$md.Add('## 附录 A · companion invariant 插件（227 个）')
$md.Add('')
$md.Add('每个包都带一个 `src/invariant.ts` 伴随插件：`export const name = ''<pkg>-invariant''`、`export const inject = [''invariants'']`、`apply(ctx)` 向 `invariants` 注册该包的不变量断言。它们是全仓库唯一的 `invariants` 消费者（227 次），也是每个包的“契约自检”入口。清单：')
$md.Add('')
foreach ($grp in ($invariants | Group-Object { ($_.pkgDir -split '\\')[0] } | Sort-Object Name)) {
  $md.Add('- **' + $grp.Name + '**（' + $grp.Count + '）：' + ((@($grp.Group | Sort-Object pkgDir | ForEach-Object { ($_.names -join ', ') })) -join '、'))
}

# ---- appendix B: bundle composition ------------------------------------
$md.Add('')
$md.Add('## 附录 B · bundle 组合表（cordis.patch.yml：id → npm 包）')
$md.Add('')
foreach ($b in ($patchMap | Group-Object bundle | Sort-Object Name)) {
  $md.Add('### bundle/' + $b.Name)
  $md.Add('')
  $md.Add('| 组合 id | npm 包 |')
  $md.Add('|---|---|')
  foreach ($row in ($b.Group | Sort-Object id)) { $md.Add('| `' + $row.id + '` | `' + $row.name + '` |') }
  $md.Add('')
}

$md -join "`n" | Set-Content (Join-Path $out 'plugin-deps.md') -Encoding UTF8

# ---- diagnostics --------------------------------------------------------
'=== ui-* 共同依赖（client\ui-* 包的 inject 交集） ==='
$uiRecs = @($primary | Where-Object { $_.pkgDir -match '^client\\ui-' })
$common = $null
foreach ($r in $uiRecs) {
  $set = @($r.allInject | Where-Object { $_ -ne 'invariants' } | Select-Object -Unique)
  if ($null -eq $common) { $common = $set } else { $common = @($common | Where-Object { $set -contains $_ }) }
}
$common -join ', '
'ui 记录数: ' + $uiRecs.Count
''
'=== ui-* 高频依赖（前 12） ==='
$uip = @{}
foreach ($r in $uiRecs) { foreach ($k in ($r.allInject | Where-Object { $_ -ne 'invariants' } | Select-Object -Unique)) { if (-not $uip.ContainsKey($k)) { $uip[$k] = 0 }; $uip[$k]++ } }
$uip.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 12 | ForEach-Object { "$($_.Value)`t$($_.Key)" }
''
'=== tool-* 插件的 inject ==='
foreach ($r in ($primary | Where-Object { ($_.names -join ' ') -match 'tool-' -or $_.pkgDir -match '\\tool-' } | Sort-Object pkgDir)) {
  "$($r.pkgDir)`t$(($_.names + $_.serviceKeys) -join '/')`t$((@($r.allInject | Select-Object -Unique)) -join ', ')"
}
''
'=== core 域记录 ==='
foreach ($r in ($primary | Where-Object { $_.pkgDir -match '^core\\' } | Sort-Object pkgDir)) {
  "$($r.pkgDir)`t$(($_.names + $_.serviceKeys) -join '/')`t$((@($r.allInject | Select-Object -Unique)) -join ', ')"
}
''
'=== service-class 服务键 -> 包 ==='
$provider.GetEnumerator() | Sort-Object Key | ForEach-Object { "$($_.Key)`t$($_.Value)" }
''
'=== TOP20（不含 companion） ==='
$pop2.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 20 | ForEach-Object { "$($_.Value)`t$($_.Key)" }
''
'draft written: ' + (Join-Path $out 'plugin-deps.md')
