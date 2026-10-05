# -*- coding: utf-8 -*-
"""5080-agent系统 · 素材导出（2026-10-04 由渡建立）
把 du_mem.db / du_v2.db / session.v4.jsonl 导出为可读文本，供本会话与后续会话复盘。
用法：python 导出.py
"""
import json, sqlite3, os, sys, io

BASE = r"C:\Users\31617\Desktop\渡\项目\5080-agent系统"
DB   = os.path.join(BASE, "数据库日志")
OUT  = os.path.join(BASE, "逐轮导出")
os.makedirs(OUT, exist_ok=True)

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")


def dump_db(path, tag, order="id"):
    lines = []
    if not os.path.exists(path):
        lines.append("（文件不存在：%s）" % path)
        return "\n".join(lines)
    con = sqlite3.connect("file:%s?mode=ro" % path.replace("\\", "/"), uri=True)
    con.row_factory = sqlite3.Row
    cur = con.cursor()
    tables = [r[0] for r in cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    lines.append("# %s\n" % path)
    lines.append("表：%s\n" % ", ".join(tables))
    for t in tables:
        try:
            rows = cur.execute("SELECT * FROM [%s] ORDER BY %s" % (t, order)).fetchall()
        except Exception as e:
            lines.append("## %s —— 读取失败：%s\n" % (t, e)); continue
        lines.append("\n" + "=" * 70)
        lines.append("## 表 %s（%d 行）" % (t, len(rows)))
        lines.append("=" * 70)
        for r in rows:
            d = dict(r)
            head = "  ".join("%s=%s" % (k, v) for k, v in d.items()
                             if k not in ("text", "soul", "note", "reply_text", "user_text") and v not in (None, ""))
            lines.append("\n--- [%s] %s" % (t, head))
            for k in ("user_text", "reply_text", "text", "soul", "note"):
                if k in d and d[k]:
                    lines.append("  <%s> %s" % (k, str(d[k])))
    con.close()
    return "\n".join(lines)


def dump_session(path):
    users, turns, assistants = [], [], []
    with open(path, encoding="utf-8") as f:
        for line in f:
            try:
                o = json.loads(line)
            except Exception:
                continue
            t = o.get("type")
            if t == "user/message":
                users.append((o.get("seq"), o.get("time"), o.get("data")))
            elif t == "turn/start":
                turns.append((o.get("seq"), o.get("time"), o.get("data")))
            elif t == "assistant/message":
                assistants.append((o.get("seq"), o.get("time"), o.get("data")))

    def flat(c, always=False):
        """content 既可能是字符串，也可能是 {text:...} / content block 数组。"""
        if c is None:
            return ""
        if isinstance(c, str):
            return c
        if isinstance(c, dict):
            d = c.get("data") if "data" in c and isinstance(c.get("data"), dict) else c
            if isinstance(d.get("text"), str):
                return d["text"]
            if isinstance(d.get("content"), (str, list)):
                return flat(d["content"], always)
            return json.dumps(c, ensure_ascii=False)
        if isinstance(c, list):
            out = []
            for b in c:
                if isinstance(b, str):
                    out.append(b)
                elif isinstance(b, dict):
                    if isinstance(b.get("text"), str):
                        tag = b.get("type")
                        if tag == "reasoning":
                            out.append("[reasoning] " + b["text"][:2500] if b["text"] else "")
                        else:
                            out.append(b["text"])
                    elif isinstance(b.get("content"), (str, list, dict)):
                        out.append(flat(b["content"], always))
                    elif b.get("type") in ("tool-call", "tool_call") or b.get("toolName") or b.get("name"):
                        out.append("[tool-call %s %s]" % (b.get("toolName") or b.get("name"),
                                                          json.dumps(b.get("input") or b.get("args") or {}, ensure_ascii=False)[:120]))
                    else:
                        out.append(json.dumps(b, ensure_ascii=False))
                else:
                    out.append(str(b))
            return "\n".join(out)
        return str(c)

    L = ["# %s" % path, "", "## user/message（久阳输入，%d 条）" % len(users)]
    for s, tm, d in users:
        L.append("\n--- seq=%s ---" % s)
        L.append(flat((d or {}).get("content")))
    L.append("\n\n## turn/start（%d 条）" % len(turns))
    for s, tm, d in turns:
        L.append("- seq=%s time=%s data=%s" % (s, tm, json.dumps(d, ensure_ascii=False)[:200]))
    L.append("\n\n## assistant/message（%d 条；reasoning 前 2500 字 + text 前 6000 字；跳过全空的工具轮）" % len(assistants))
    for s, tm, d in assistants:
        msg = (d or {}).get("message") or {}
        blocks = msg.get("content") or (d or {}).get("content")
        body = flat(blocks)
        if not body.strip():
            continue
        L.append("\n--- seq=%s ---" % s)
        L.append(body[:8500])
    return "\n".join(L)

jobs = [
    (os.path.join(DB, "du_mem.db"), "du_mem.txt", None),
    (os.path.join(DB, "du_v2.db"), "du_v2.txt", None),
]
for p, name, _ in jobs:
    txt = dump_db(p, name)
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        f.write(txt)
    print("写出 %s（%d 字符）" % (name, len(txt)))

p = os.path.join(DB, "session.v4-nonDu-agent.jsonl")
if os.path.exists(p):
    txt = dump_session(p)
    with open(os.path.join(OUT, "session.v4-摘要.txt"), "w", encoding="utf-8") as f:
        f.write(txt)
    print("写出 session.v4-摘要.txt（%d 字符）" % len(txt))
