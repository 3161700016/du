# -*- coding: utf-8 -*-
"""读桌面那份 session.jsonl 的关键片段：GUI 端点、预设、报错、结尾那段答复"""
import json, io, sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
P = r"C:\Users\31617\Desktop\session.jsonl"

rows = []
for line in open(P, encoding="utf-8", errors="replace"):
    line = line.strip()
    if not line:
        continue
    try:
        rows.append(json.loads(line))
    except Exception:
        pass

# 1) system 里关于 GUI 端点、preset 的句子
print("=== system prompt 中提到 GUI / preset / mode 的句子 ===")
for r in rows:
    if r.get("type") == "request/header":
        s = (r.get("data", {}).get("header", {}) or {}).get("system") or ""
        for sent in s.replace("\n", " ").split(". "):
            low = sent.lower()
            if any(k in low for k in ("gui", "preset", "http://", "mode", "notebook", "registry")):
                t = sent.strip()
                if t:
                    print("  ·", t[:220])

# 2) 结尾那条长答复（找 preset/mode/notebook 的判断）
print("\n=== 最后几条 assistant 正文中的关键段（含 preset/notebook/registry）===")
for r in rows:
    if r.get("type") != "assistant/message":
        continue
    blocks = ((r.get("data") or {}).get("message") or {}).get("content") or []
    txt = "\n".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text")
    if not txt or len(txt) < 200:
        continue
    for para in txt.split("\n"):
        low = para.lower()
        if any(k in low for k in ("preset", "预设", "notebook", "笔记本", "registry", "模式", "3080", "19387")):
            p = para.strip()
            if p and len(p) > 4:
                print("  ·", p[:260])

# 3) 报错类事件
print("\n=== 错误 / 异常 ===")
for r in rows:
    t = r.get("type") or ""
    if "error" in t or t in ("llm/retry", "llm/retry-started"):
        print("  %-24s %s" % (t, json.dumps(r.get("data"), ensure_ascii=False)[:220]))
for r in rows:
    if r.get("type") == "tool/result":
        d = r.get("data") or {}
        if d.get("error"):
            print("  tool/result seq=%s error=%s" % (r.get("seq"), json.dumps(d.get("error"), ensure_ascii=False)[:200]))

# 4) 会话最后若干行的事件类型（看它怎么结束的）
print("\n=== 最后 12 行事件类型 ===")
for r in rows[-12:]:
    print("  seq=%-5s %s" % (r.get("seq"), r.get("type")))
