param(
  [string]$OutDir = "C:\Users\31617\Desktop\渡\项目\版心\案例\01-黄金时代\素材"
)
$b = 'D:\qwen-image'
$py = "$b\.venv\Scripts\python.exe"
$log = "$b\server_stdout.log"

# 1) start server if needed
$listen = Get-NetTCPConnection -LocalPort 8188 -State Listen -ErrorAction SilentlyContinue
if (-not $listen) {
  Start-Process -FilePath $py -ArgumentList @("comfyui\main.py", "--listen", "127.0.0.1", "--port", "8188") `
    -WorkingDirectory $b -RedirectStandardOutput $log -RedirectStandardError "$b\server_stderr.log" -WindowStyle Hidden | Out-Null
  $ok = $false
  for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Seconds 2; try { Invoke-RestMethod 'http://127.0.0.1:8188/system_stats' -TimeoutSec 3 | Out-Null; $ok = $true; break } catch {} }
  if (-not $ok) { Write-Output "SERVER FAILED"; exit 1 }
}
Write-Output "server ready"

$jobs = @(
  @{ name = "A_branch";
     prompt = "海报素材，纯黑背景：一截金色梅花枝从画面右上角斜伸进来，细枝、零星花朵与花蕾，金箔／金属颗粒质感，暗部纯黑，无文字，无边框，高对比，写实";
     w = 1024; h = 1024 },
  @{ name = "B_nib";
     prompt = "竖向海报素材，纯黑背景：一枚巨大的金色钢笔尖，笔尖朝上、笔身向下逐渐展开，表面是密集的金箔颗粒质感，边缘锐利，居中，无文字，无签名，无边框，高对比";
     w = 1024; h = 1408 },
  @{ name = "C_figure";
     prompt = "纯黑背景，一个站立的人形剪影，全身，背对镜头，姿态安静，边缘干净，纯黑剪影无内部细节，无文字，无边框";
     w = 768; h = 1024 }
)

$results = @()
foreach ($j in $jobs) {
  $before = @(Get-ChildItem "$b\comfyui\output" -File -Filter "qwen21_*.png" | Select-Object -Expand Name)
  & $py "$b\gen.py" --prompt $j.prompt --width $j.w --height $j.h --steps 8 2>&1 | Out-Null
  $after = @(Get-ChildItem "$b\comfyui\output" -File -Filter "qwen21_*.png" | Select-Object -Expand Name)
  $new = $after | Where-Object { $before -notcontains $_ }
  if ($new) {
    $src = Join-Path "$b\comfyui\output" $new[0]
    $dst = Join-Path $OutDir ("{0}.png" -f $j.name)
    Copy-Item $src $dst -Force
    Write-Output "OK $($j.name) -> $dst"
    $results += $dst
  } else { Write-Output "FAIL $($j.name)" }
}

# 3) stop server to free VRAM
$listen = Get-NetTCPConnection -LocalPort 8188 -State Listen -ErrorAction SilentlyContinue
if ($listen) { Stop-Process -Id $listen.OwningProcess -Force; Write-Output "server stopped" }
Write-Output "done"
