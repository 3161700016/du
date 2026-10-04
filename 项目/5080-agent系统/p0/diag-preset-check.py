# -*- coding: utf-8 -*-
"""判定：那场死循环里 du-notebook 到底装上没有（看机制说明在不在 system prompt 里）"""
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

print("=== request/header 事件数 ===")
n = sum(1 for r in rows if r.get("type") == "request/header")
print("  ", n)

for r in rows:
    if r.get("type") != "request/header":
        continue
    h = (r.get("data") or {}).get("header") or {}
    s = h.get("system") or ""
    print("\n=== 第一条 request/header（seq=%s）===" % r.get("seq"))
    print("  system 长度 =", len(s))
    print("  含【你每一轮看到什么】 =", "你每一轮看到什么" in s)
    print("  含【边界在哪】        =", "边界在哪" in s)
    print("  含 chain_write       =", "chain_write" in s)
    print("  含 notebook          =", "notebook" in s)
    print("  --- system 前 1200 字 ---")
    print(s[:1200])
    break

# 顺带：这份 request/header 的 tools 名单（原始结构）
for r in rows:
    if r.get("type") == "request/header":
        tools = ((r.get("data") or {}).get("header") or {}).get("tools") or []
        names = []
        for t in tools:
            if isinstance(t, dict):
                names.append((t.get("function") or {}).get("name") or t.get("name") or str(list(t.keys())))
        print("\n=== tools（%d）===" % len(tools))
        print("  " + ", ".join(str(x) for x in names))
        break
