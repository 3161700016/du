# -*- coding: utf-8 -*-
"""解 C:\\Users\\31617\\Desktop\\session.jsonl（久阳 22:16 那份）"""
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
    except Exception as e:
        rows.append({"type": "__PARSE_ERR__", "raw": line[:200], "err": str(e)})

print("总行数 =", len(rows))

# 1) 会话头
for r in rows:
    if r.get("type") == "session":
        print("\n=== session 头 ===")
        for k, v in r.items():
            if k != "type":
                print("  %s = %s" % (k, v))

# 2) permissions / approval / sandbox
print("\n=== 策略类事件 ===")
for r in rows:
    if r.get("type") in ("permission/preset", "approval/policy", "sandbox/mode", "model/selection", "session/end-seed"):
        print("  %-22s %s" % (r.get("type"), json.dumps(r.get("data"), ensure_ascii=False)[:200]))

# 3) request/header：看 system 与 tools 的实际内容（关键！）
for r in rows:
    if r.get("type") == "request/header":
        h = r.get("data", {}).get("header", {}) or {}
        print("\n=== request/header ===")
        print("  config =", json.dumps(h.get("config"), ensure_ascii=False)[:300])
        sysmsg = h.get("system")
        print("  system 存在 =", sysmsg is not None, "| 长度 =", len(sysmsg) if isinstance(sysmsg, str) else "n/a")
        if isinstance(sysmsg, str):
            print("  --- system 前 800 字 ---")
            print(sysmsg[:800])
        tools = h.get("tools") or []
        names = [t.get("function", {}).get("name") if isinstance(t, dict) else None for t in tools]
        print("  tools 数 =", len(tools), "→", ", ".join(str(n) for n in names))

# 4) 两条 user/message
print("\n=== user/message ===")
for r in rows:
    if r.get("type") == "user/message":
        c = r.get("data", {}).get("content")
        txt = c if isinstance(c, str) else "\n".join(b.get("text", "") if isinstance(b, dict) else str(b) for b in (c or []))
        print("  --- seq=%s ---" % r.get("seq"))
        print("  " + txt[:1200].replace("\n", "\n  "))

# 5) 工具调用（看渡调了什么）
print("\n=== tool/call ===")
for r in rows:
    if r.get("type") == "tool/call":
        d = r.get("data") or {}
        print("  seq=%-4s %-22s %s" % (r.get("seq"), d.get("name"), str(d.get("arguments"))[:220]))

# 6) 工具结果（看有没有报错）
print("\n=== tool/result（每条前 260 字）===")
for r in rows:
    if r.get("type") == "tool/result":
        d = r.get("data") or {}
        msg = d.get("message") or {}
        c = msg.get("content")
        txt = ""
        if isinstance(c, list) and c:
            first = c[0]
            txt = first.get("content") if isinstance(first, dict) else str(first)
        elif isinstance(c, str):
            txt = c
        err = d.get("error")
        print("  seq=%-4s err=%s | %s" % (r.get("seq"), err, str(txt)[:260].replace("\n", " ")))

# 7) assistant 正文（每条前 400 字）
print("\n=== assistant/message ===")
for r in rows:
    if r.get("type") == "assistant/message":
        msg = (r.get("data") or {}).get("message") or {}
        blocks = msg.get("content") or []
        parts = []
        for b in blocks:
            if not isinstance(b, dict):
                continue
            if b.get("type") == "text":
                parts.append(b.get("text", ""))
            elif b.get("type") == "tool-call":
                parts.append("[tool-call %s]" % b.get("name"))
            elif b.get("type") == "reasoning":
                parts.append("[CoT %d 字]" % len(b.get("text") or ""))
        print("  --- seq=%s ---" % r.get("seq"))
        print("  " + " ".join(parts)[:700])

# 8) 解析失败的行
bad = [r for r in rows if r.get("type") == "__PARSE_ERR__"]
if bad:
    print("\n=== 无法解析的行（%d）===" % len(bad))
    for r in bad[:5]:
        print("  ", r["err"], "|", r["raw"][:120])
