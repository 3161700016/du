# -*- coding: utf-8 -*-
"""诊断 session.jsonl 是否死循环"""
import json, io, sys, collections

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

print("可解析行数 =", len(rows))

# 头
for r in rows:
    if r.get("type") == "session":
        print("session:", json.dumps({k: v for k, v in r.items() if k != "type"}, ensure_ascii=False))

# 三条 user message
print("\n=== user/message ===")
for r in rows:
    if r.get("type") == "user/message":
        c = (r.get("data") or {}).get("content")
        txt = c if isinstance(c, str) else "\n".join(
            (b.get("text") or "") if isinstance(b, dict) else str(b) for b in (c or []))
        print("--- seq=%s ---" % r.get("seq"))
        print(txt[:600])

# turn/step 统计
turns = [r for r in rows if r.get("type") == "turn/start"]
steps = [r for r in rows if r.get("type") == "step/start"]
print("\n=== 规模 ===")
print("  turn =", len(turns), "| step =", len(steps))
t0 = rows[0].get("time")
t1 = rows[-1].get("time")
print("  首行 time=%s 末行 time=%s" % (t0, t1))

# 工具调用统计
print("\n=== 工具调用次数排行 ===")
calls = [r for r in rows if r.get("type") == "tool/call"]
cnt = collections.Counter((r.get("data") or {}).get("name") for r in calls)
for name, n in cnt.most_common(15):
    print("  %-24s %d" % (name, n))

# 重复调用检测：同 (name, arguments) 出现次数
print("\n=== 重复最多的调用（前 12）===")
keys = collections.Counter()
sample = {}
for r in calls:
    d = r.get("data") or {}
    k = (d.get("name"), str(d.get("arguments"))[:300])
    keys[k] += 1
    sample.setdefault(k, r.get("seq"))
for (name, args), n in keys.most_common(12):
    print("  x%-4d seq首见=%-6s %-16s %s" % (n, sample[(name, args)], name, args[:150]))

# 工具结果里有没有错误 / 空
print("\n=== tool/result 里的异常信号 ===")
errs = 0
for r in rows:
    if r.get("type") != "tool/result":
        continue
    d = r.get("data") or {}
    if d.get("error"):
        errs += 1
        if errs <= 5:
            print("  seq=%s error=%s" % (r.get("seq"), json.dumps(d.get("error"), ensure_ascii=False)[:200]))
print("  带 error 的结果数 =", errs)

# assistant 正文：看它是不是在自言自语循环
print("\n=== assistant 正文（前 15 条非空）===")
shown = 0
for r in rows:
    if r.get("type") != "assistant/message":
        continue
    blocks = ((r.get("data") or {}).get("message") or {}).get("content") or []
    txt = " ".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text").strip()
    tools = [b.get("name") for b in blocks if isinstance(b, dict) and b.get("type") == "tool-call"]
    if not txt and not tools:
        continue
    if txt:
        shown += 1
        if shown <= 15:
            print("  seq=%-6s [%s] %s" % (r.get("seq"), ",".join(str(t) for t in tools), txt[:200]))
print("  （共 %d 条带正文的 assistant 消息）" % shown)

# 尾部 20 步的快照
print("\n=== 最后 20 个 step 的工具名序列 ===")
seq_names = []
for r in rows:
    if r.get("type") == "tool/call":
        seq_names.append((r.get("seq"), (r.get("data") or {}).get("name")))
for s, n in seq_names[-20:]:
    print("  seq=%-6s %s" % (s, n))
