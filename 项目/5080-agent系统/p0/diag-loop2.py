# -*- coding: utf-8 -*-
"""看死循环的关键：skill 结果的形态 + 尾部 assistant 正文 + 投影里到底有什么"""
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

by_seq = {r.get("seq"): r for r in rows if r.get("seq") is not None}

def textof(d):
    c = (d or {}).get("content")
    if isinstance(c, str):
        return c
    out = []
    for b in (c or []):
        if isinstance(b, dict):
            out.append(b.get("text") or b.get("content") or "")
        else:
            out.append(str(b))
    return "\n".join(x for x in out if isinstance(x, str))

# 1) 头两次 skill 调用的结果（看它长什么样、有没有把已加载状态写进请求）
print("=== 前两次 skill 调用与其结果 ===")
shown = 0
for r in rows:
    if r.get("type") == "tool/call" and (r.get("data") or {}).get("name") == "skill":
        s = r.get("seq")
        print("\n--- tool/call seq=%s args=%s" % (s, str((r.get("data") or {}).get("arguments"))[:120]))
        res = by_seq.get(s + 1) or by_seq.get(s + 2)
        if res and res.get("type") == "tool/result":
            t = textof(res.get("data") or {})
            print("    结果长度 = %d 字；前 400 字：" % len(t))
            print("    " + t[:400].replace("\n", "\n    "))
        shown += 1
        if shown >= 2:
            break

# 2) 尾部：连续 skill 调用之间的 assistant 正文（看它的理由是不是在循环）
print("\n\n=== 尾部 8 个 assistant 正文（含 skill 调用）===")
tail = [r for r in rows if r.get("type") == "assistant/message"][-8:]
for r in tail:
    blocks = ((r.get("data") or {}).get("message") or {}).get("content") or []
    txt = " ".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text").strip()
    tools = [(b.get("name"), str(b.get("arguments"))[:80]) for b in blocks
             if isinstance(b, dict) and b.get("type") == "tool-call"]
    print("\n--- seq=%s ---" % r.get("seq"))
    if txt:
        print("  正文:", txt[:400].replace("\n", " "))
    for n, a in tools:
        print("  调用:", n, a)

# 3) chain_write 写了什么（笔记本内容）
print("\n\n=== chain_write 的入参（笔记本内容）===")
for r in rows:
    if r.get("type") == "tool/call" and (r.get("data") or {}).get("name") == "chain_write":
        print("  seq=%s %s" % (r.get("seq"), str((r.get("data") or {}).get("arguments"))[:400]))

# 4) chain_list 的结果（笔记本里有什么）
print("\n\n=== chain_list 首次结果 ===")
for r in rows:
    if r.get("type") == "tool/call" and (r.get("data") or {}).get("name") == "chain_list":
        res = by_seq.get((r.get("seq") or 0) + 1)
        if res and res.get("type") == "tool/result":
            print("  " + textof(res.get("data") or {})[:500])
            break
