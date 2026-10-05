#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
viewer.py —— 5080 端 Agent 系统 · 前端观测器 v0（P3 的先行件）

依据：项目/渡的大脑/5080-agent系统-方案v0.2-20260919.md §9
      「验收判据不是记得多准，是动词跑得顺不顺」

【为什么先做观测器而不是控制器】
v0.2 §9 说验收看动词。但动词要能被看见，否则「跑得顺不顺」只能是主观判断。
本文件先解决「看得见」：把 du_v2.db 的三层结构可视化，
让 渡 与 久阳 能肉眼确认数据是否真的在流动。
注入（P3）、fork 切换、手动 recall 属于控制器，是第二步。

【设计约束】
  1. 零依赖：只用 Python 标准库（http.server + sqlite3 + json）。
  2. 只读：对数据库只执行 SELECT，不提供任何写端点。
  3. 单文件：一个文件即可跑，便于迭代与迁移。
  4. 隔离：只读 du_v2.db（新系统），绝不触碰 du_mem.db（活体库）。

用法:
  python viewer.py             # 默认 5082 端口
  python viewer.py 5083        # 自定义端口
"""

import sys
import json
import sqlite3
from pathlib import Path
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

HERE = Path(__file__).resolve().parent
DB = HERE / "du_v2.db"
DEFAULT_PORT = 5082


def q(sql: str, args: tuple = ()) -> list[dict]:
    """只读查询。用只读模式打开，从物理上杜绝误写。"""
    uri = f"file:{DB.as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    try:
        return [dict(r) for r in conn.execute(sql, args).fetchall()]
    finally:
        conn.close()


def api_state() -> dict:
    """三层的整体状态，供前端首屏使用。"""
    if not DB.exists():
        return {"error": f"数据库不存在: {DB.name}", "think": [], "layer2": [], "context": []}
    think = q("SELECT * FROM think ORDER BY id DESC LIMIT 100")
    layer2 = q("SELECT * FROM layer2 ORDER BY id DESC LIMIT 200")
    context = q("SELECT * FROM context ORDER BY id DESC LIMIT 100")
    types = q("SELECT type, COUNT(*) c FROM think GROUP BY type")
    kinds = q("SELECT kind, COUNT(*) c FROM layer2 GROUP BY kind")
    return {
        "db": DB.name,
        "think": think,
        "layer2": layer2,
        "context": context,
        "stats": {
            "think": len(think),
            "layer2": len(layer2),
            "context": len(context),
            "types": types,
            "kinds": kinds,
        },
    }


PAGE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>渡 · 5080 Agent 观测器 v0</title>
<style>
  :root { --bg:#0f1115; --panel:#171a21; --line:#262b36; --fg:#dfe3ea;
          --dim:#8b93a3; --accent:#6ea8fe; --warn:#f2b955; --ok:#7ddc8a; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--fg);
         font:14px/1.55 "Segoe UI","Microsoft YaHei",system-ui,sans-serif; }
  header { padding:14px 20px; border-bottom:1px solid var(--line);
           display:flex; align-items:baseline; gap:16px; flex-wrap:wrap; }
  h1 { font-size:16px; margin:0; font-weight:600; }
  .stats { color:var(--dim); font-size:12px; display:flex; gap:14px; flex-wrap:wrap; }
  .stats b { color:var(--fg); font-weight:600; }
  main { display:grid; grid-template-columns:1.5fr 1fr 1fr; gap:1px;
         background:var(--line); min-height:calc(100vh - 55px); }
  section { background:var(--bg); padding:12px 14px; overflow-y:auto;
            max-height:calc(100vh - 55px); }
  section > h2 { font-size:12px; color:var(--dim); text-transform:uppercase;
                 letter-spacing:.08em; margin:0 0 10px; font-weight:600; }
  .item { border-left:2px solid var(--line); padding:6px 0 6px 10px;
          margin-bottom:8px; font-size:13px; }
  .item:hover { border-left-color:var(--accent); }
  .meta { font-size:11px; color:var(--dim); margin-bottom:2px;
          display:flex; gap:8px; flex-wrap:wrap; }
  .txt { white-space:pre-wrap; word-break:break-word; }
  .tag { font-size:10px; padding:1px 6px; border-radius:9px;
         border:1px solid var(--line); color:var(--dim); }
  .tag.normal { border-color:#33415c; color:#7fa6e8; }
  .tag.meta_new { border-color:#5c4a2e; color:var(--warn); }
  .tag.user { border-color:#2e4a3a; color:var(--ok); }
  .tag.du { border-color:#3a3350; color:#b39ddb; }
  .tag.branch { border-color:#5c2e2e; color:#f28b82; }
  .empty { color:var(--dim); font-size:12px; font-style:italic; }
</style>
</head>
<body>
<header>
  <h1>渡 · 5080 Agent 观测器 <span style="color:var(--dim);font-weight:400">v0</span></h1>
  <div class="stats" id="stats"></div>
</header>
<main>
  <section><h2>第三层 · 思维链（滚动 100）</h2><div id="think"></div></section>
  <section><h2>第二层 · 状态标记（只追加）</h2><div id="layer2"></div></section>
  <section><h2>对话进程 · user / 说</h2><div id="context"></div></section>
</main>
<script>
const esc = s => (s ?? "").toString()
  .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

function item(meta, tag, tagCls, text) {
  return `<div class="item"><div class="meta">${meta}
    ${tag ? `<span class="tag ${tagCls||''}">${esc(tag)}</span>` : ""}</div>
    <div class="txt">${esc(text)}</div></div>`;
}

async function load() {
  const r = await fetch("/api/state");
  const d = await r.json();
  if (d.error) {
    document.getElementById("stats").innerHTML = `<span style="color:var(--warn)">${esc(d.error)}</span>`;
    return;
  }
  const s = d.stats;
  document.getElementById("stats").innerHTML =
    `DB <b>${esc(d.db)}</b> &nbsp; think <b>${s.think}</b> &nbsp;` +
    ` layer2 <b>${s.layer2}</b> &nbsp; context <b>${s.context}</b> &nbsp;` +
    ` 类型 ${s.types.map(t=>`${esc(t.type)}:${t.c}`).join(" / ") || "—"}`;

  const th = document.getElementById("think");
  th.innerHTML = d.think.length ? d.think.map(x =>
    item(`${esc(x.seq||"")} · t${x.turn??"-"} · ${esc((x.ts||"").slice(11,19))}`,
         x.type, x.type, x.text)).join("")
    : `<div class="empty">空。P3 注入器接入后，这里会实时长出内容。</div>`;

  const l2 = document.getElementById("layer2");
  l2.innerHTML = d.layer2.length ? d.layer2.map(x =>
    item(`${esc(x.kind)} · t${x.turn??"-"} · ref=${x.ref_id??"-"}`, null, null, x.text)).join("")
    : `<div class="empty">空。它只追加、永不清理——第一层记忆的物理位置。</div>`;

  const cx = document.getElementById("context");
  cx.innerHTML = d.context.length ? d.context.map(x =>
    item(`#${x.id} · t${x.turn??"-"} · ${esc((x.ts||"").slice(11,19))}`,
         (x.marker ? x.marker+" " : "") + (x.role||""),
         x.branch_point ? "branch" : x.role, x.text)).join("")
    : `<div class="empty">空。新实例默认清空历史，与当前实例互不影响。</div>`;
}
load();
setInterval(load, 3000);
</script>
</body>
</html>"""


class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: bytes, ctype: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/state":
            try:
                data = api_state()
                self._send(200, json.dumps(data, ensure_ascii=False).encode("utf-8"),
                           "application/json; charset=utf-8")
            except Exception as e:
                self._send(500, json.dumps({"error": str(e)}, ensure_ascii=False).encode("utf-8"),
                           "application/json; charset=utf-8")
        elif path in ("/", "/index.html"):
            self._send(200, PAGE.encode("utf-8"), "text/html; charset=utf-8")
        else:
            self._send(404, b"not found", "text/plain; charset=utf-8")

    def log_message(self, fmt, *args) -> None:
        # 静默：观测器只读，日志噪声无价值
        pass


def main() -> int:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    srv = HTTPServer(("127.0.0.1", port), Handler)
    print(f"[viewer] 观测器已启动: http://127.0.0.1:{port}")
    print(f"[viewer] 数据库: {DB}  (只读模式)")
    print("[viewer] Ctrl+C 停止")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n[viewer] 已停止")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
