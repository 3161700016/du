$ErrorActionPreference = 'Stop'
$root = 'D:\DeepSeekHarness\packages'
$out  = 'C:\Users\31617\Desktop\New folder\_dsh_recon'

function Get-QuotedStrings([string]$s) {
  if (-not $s) { return @() }
  $list = New-Object System.Collections.Generic.List[string]
  foreach ($m in [regex]::Matches($s, "['""]([^'""]+)['""]")) { $list.Add($m.Groups[1].Value) }
  return $list
}

$pkgFiles = Get-ChildItem $root -Recurse -Filter package.json -Depth 4 |
  Where-Object { $_.FullName -notmatch '\\node_modules\\|\\lib\\|\\dist\\|\\tests?\\|\\fixtures\\' } |
  Sort-Object FullName

$packages = New-Object System.Collections.Generic.List[object]
$records  = New-Object System.Collections.Generic.List[object]

foreach ($pf in $pkgFiles) {
  $dir = $pf.DirectoryName
  $relDir = $dir.Substring($root.Length + 1)
  $pkg = Get-Content $pf.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
  $srcDir = Join-Path $dir 'src'
  $files = @()
  if (Test-Path $srcDir) {
    $files = Get-ChildItem $srcDir -Recurse -Filter *.ts -File |
      Where-Object { $_.FullName -notmatch '\\tests?\\|\\lib\\|node_modules|\.d\.ts$' }
  }
  $packages.Add([pscustomobject]@{
    dir = $relDir; name = $pkg.name; description = $pkg.description
    srcFiles = $files.Count
  })

  foreach ($f in $files) {
    $c = Get-Content $f.FullName -Raw -Encoding UTF8
    $relFile = $f.FullName.Substring($root.Length + 1)

    $names = @(foreach ($m in [regex]::Matches($c, "export const name\s*=\s*['""]([^'""]+)['""]")) { $m.Groups[1].Value })
    $classes = @(foreach ($m in [regex]::Matches($c, "export class (\w+)\s+extends\s+Service\b")) { $m.Groups[1].Value })
    $serviceKeys = @(foreach ($m in [regex]::Matches($c, "super\(\s*ctx,\s*['""]([^'""]+)['""]")) { $m.Groups[1].Value })
    $provides = @(foreach ($m in [regex]::Matches($c, "provide\(\s*['""]([^'""]+)['""]")) { $m.Groups[1].Value })

    $injStatic = New-Object System.Collections.Generic.List[string]
    foreach ($m in [regex]::Matches($c, "static\s+(?:readonly\s+)?inject\s*=\s*(?:optional\()?\s*(\[[^\]]*\])")) {
      foreach ($s in (Get-QuotedStrings $m.Groups[1].Value)) { $injStatic.Add($s) }
    }
    $injExport = New-Object System.Collections.Generic.List[string]
    foreach ($m in [regex]::Matches($c, "export const inject\s*=\s*(?:optional\()?\s*(\[[^\]]*\])")) {
      foreach ($s in (Get-QuotedStrings $m.Groups[1].Value)) { $injExport.Add($s) }
    }
    $injObj = New-Object System.Collections.Generic.List[string]
    foreach ($m in [regex]::Matches($c, "(?<![A-Za-z0-9_.])inject:\s*(?:optional\()?\s*(\[[^\]]*\])")) {
      foreach ($s in (Get-QuotedStrings $m.Groups[1].Value)) { $injObj.Add($s) }
    }
    $injCall = New-Object System.Collections.Generic.List[string]
    foreach ($m in [regex]::Matches($c, "ctx\.inject\(\s*(?:optional\()?\s*(\[[^\]]*\])")) {
      foreach ($s in (Get-QuotedStrings $m.Groups[1].Value)) { $injCall.Add($s) }
    }
    $injDestructured = New-Object System.Collections.Generic.List[string]
    foreach ($m in [regex]::Matches($c, "inject\(\s*(?:optional\()?\s*(\[[^\]]*\])")) {
      foreach ($s in (Get-QuotedStrings $m.Groups[1].Value)) { $injDestructured.Add($s) }
    }

    # default object literal plugin: export default { name: 'x', inject: [...], apply() {} }
    $defObjName = $null
    $mDef = [regex]::Match($c, "export default \{")
    if ($mDef.Success) {
      $window = $c.Substring($mDef.Index, [Math]::Min(4000, $c.Length - $mDef.Index))
      $mN = [regex]::Match($window, "name:\s*['""]([^'""]+)['""]")
      if ($mN.Success) { $defObjName = $mN.Groups[1].Value }
    }
    $defaultExports = @(foreach ($m in [regex]::Matches($c, "export default (\w+)")) { $m.Groups[1].Value })

    # ctx.get('x') opportunistic lookups
    $gets = @(foreach ($m in [regex]::Matches($c, "\.get\(\s*['""]([^'""]+)['""]\s*\)")) { $m.Groups[1].Value })

    $allInj = @($injStatic + $injExport + $injObj + $injCall + $injDestructured |
      Where-Object { $_ -match '^[A-Za-z_][A-Za-z0-9_.]*$' } | Select-Object -Unique)
    $keep = { param($l) @($l | Where-Object { $_ -match '^[A-Za-z_][A-Za-z0-9_.]*$' } | Select-Object -Unique) }
    $injStatic = & $keep $injStatic; $injExport = & $keep $injExport; $injObj = & $keep $injObj
    $injCall = & $keep $injCall; $injDestructured = & $keep $injDestructured
    if ($names.Count -eq 0 -and $classes.Count -eq 0 -and $serviceKeys.Count -eq 0 -and
        $provides.Count -eq 0 -and $allInj.Count -eq 0 -and -not $defObjName) { continue }

    $kind = 'other'
    $base = $f.Name
    if ($base -eq 'invariant.ts' -or ($names -match '-invariant$')) { $kind = 'invariant-companion' }
    elseif ($classes.Count -gt 0 -or $serviceKeys.Count -gt 0) { $kind = 'service-class' }
    elseif ($names.Count -gt 0 -or $defObjName) { $kind = 'functional' }

    $records.Add([pscustomobject]@{
      pkgDir = $relDir; pkgName = $pkg.name; description = $pkg.description
      file = $relFile; kind = $kind
      names = $names; defObjName = $defObjName; defaultExports = $defaultExports
      classes = $classes; serviceKeys = $serviceKeys; provides = $provides
      injStatic = @($injStatic); injExport = @($injExport); injObj = @($injObj)
      injCall = @($injCall); injDestructured = @($injDestructured)
      allInject = $allInj; gets = $gets
    })
  }
}

# ---- popularity count over all inject forms -------------------------------
$pop = @{}
foreach ($r in $records) {
  foreach ($k in $r.allInject) {
    if (-not $pop.ContainsKey($k)) { $pop[$k] = 0 }
    $pop[$k]++
  }
}

# ---- provider map: service key -> packages (multi; test doubles excluded) -
$provider = @{}
foreach ($r in $records) {
  if ($r.pkgDir -match 'test-support') { continue }
  foreach ($k in ($r.serviceKeys + $r.provides)) {
    if (-not $k) { continue }
    if (-not $provider.ContainsKey($k)) { $provider[$k] = New-Object System.Collections.Generic.List[string] }
    if (-not $provider[$k].Contains($r.pkgDir)) { $provider[$k].Add($r.pkgDir) }
  }
}

# ---- package-level dependency graph & cycles -----------------------------
$pkgInjects = @{}
foreach ($r in $records) {
  if (-not $pkgInjects.ContainsKey($r.pkgDir)) { $pkgInjects[$r.pkgDir] = New-Object System.Collections.Generic.List[string] }
  foreach ($k in $r.allInject) { $pkgInjects[$r.pkgDir].Add($k) }
}
$edges = @{}
foreach ($p in $pkgInjects.Keys) {
  $targets = New-Object System.Collections.Generic.HashSet[string]
  foreach ($k in $pkgInjects[$p]) {
    if ($provider.ContainsKey($k)) {
      foreach ($t in $provider[$k]) {
        if ($t -ne $p) { [void]$targets.Add($t) }
      }
    }
  }
  $edges[$p] = $targets
}
# DFS cycle detection
$cycles = New-Object System.Collections.Generic.List[object]
$state = @{}   # 0 unvisited 1 in-stack 2 done
$stack = New-Object System.Collections.Generic.List[string]
function Visit($node) {
  $state[$node] = 1
  $stack.Add($node)
  if ($edges.ContainsKey($node)) {
    foreach ($nxt in $edges[$node]) {
      if (-not $state.ContainsKey($nxt) -or $state[$nxt] -eq 0) { Visit $nxt }
      elseif ($state[$nxt] -eq 1) {
        $idx = $stack.IndexOf($nxt)
        $cyc = @($stack.GetRange($idx, $stack.Count - $idx)) + @($nxt)
        $script:cycles.Add(($cyc -join ' -> '))
      }
    }
  }
  $stack.RemoveAt($stack.Count - 1)
  $state[$node] = 2
}
foreach ($p in @($pkgInjects.Keys)) {
  if (-not $state.ContainsKey($p) -or $state[$p] -eq 0) { Visit $p }
}

# ---- unknown inject targets (no provider found in packages/) -------------
$unknown = @{}
foreach ($r in $records) {
  foreach ($k in $r.allInject) {
    if (-not $provider.ContainsKey($k)) {
      if (-not $unknown.ContainsKey($k)) { $unknown[$k] = New-Object System.Collections.Generic.List[string] }
      $unknown[$k].Add($r.pkgDir)
    }
  }
}

# ---- bundle patch composition maps --------------------------------------
$patchFiles = Get-ChildItem $root -Recurse -Filter 'cordis.patch.yml' | Where-Object { $_.FullName -notmatch 'node_modules' }
$patchMap = New-Object System.Collections.Generic.List[object]
foreach ($pf in $patchFiles) {
  $bundle = $pf.Directory.Name
  $txt = Get-Content $pf.FullName -Raw
  foreach ($m in [regex]::Matches($txt, "id:\s*(\S+)\s*\r?\n\s*name:\s*['""]?([^'""\r\n]+?)['""]?\s*\r?\n")) {
    $patchMap.Add([pscustomobject]@{ bundle = $bundle; id = $m.Groups[1].Value; name = $m.Groups[2].Value })
  }
}

# ---- JSON out ------------------------------------------------------------
$result = [pscustomobject]@{
  packages = $packages
  records = $records
  popularity = $pop
  providers = $provider
  cycles = @($cycles | Select-Object -Unique)
  unknownInjectTargets = $unknown
  patchMap = $patchMap
}
$result | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $out 'extract.json') -Encoding UTF8

# ---- console summary ----------------------------------------------------
"packages: $($packages.Count)"
"plugin records: $($records.Count)"
"records by kind: " + (($records | Group-Object kind | ForEach-Object { "$($_.Name)=$($_.Count)" }) -join ', ')
"unique inject targets: $($pop.Keys.Count)"
"providers: $($provider.Keys.Count)"
"cycles: $($cycles.Count)"
"unknown inject targets: $($unknown.Keys.Count)"
"patch rows: $($patchMap.Count)"
"--- TOP 30 injected ---"
$pop.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 30 | ForEach-Object { "$($_.Value)`t$($_.Key)" }
"--- cycles ---"
$cycles | Select-Object -Unique
"--- unknown targets (top 30) ---"
$unknown.GetEnumerator() | Sort-Object { $_.Value.Count } -Descending | Select-Object -First 30 | ForEach-Object { "$($_.Value.Count)`t$($_.Key)" }
