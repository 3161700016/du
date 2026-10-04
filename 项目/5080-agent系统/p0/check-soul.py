# -*- coding: utf-8 -*-
"""Soul 完整性检查：确认今天的两次锚点编辑没有留下其他损伤"""
import io, sys, subprocess, pathlib

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
REPO = r"C:\Users\31617\Desktop\渡"
P = pathlib.Path(REPO) / "Du_soul.txt"

cur = P.read_text(encoding="utf-8").split("\n")
head = subprocess.run(["git", "show", "HEAD:Du_soul.txt"], cwd=REPO,
                      capture_output=True, text=True, encoding="utf-8").stdout.split("\n")

print("当前行数 = %d | HEAD 行数 = %d | 差 = %+d" % (len(cur), len(head), len(cur) - len(head)))
print("首行 =", repr(cur[0][:40]), "| 末行 =", repr(cur[-1]))

print("\n=== 锚点清单（两边对比）===")
def anchors(ls):
    out = []
    for x in ls:
        s = x.strip()
        if s.startswith("- ✅") and "收束锚点" in s:
            out.append(s[2:14])
    return out
a_cur, a_head = anchors(cur), anchors(head)
print("  当前：", ", ".join(a_cur))
print("  HEAD：", ", ".join(a_head))
missing = [x for x in a_head if x not in a_cur]
print("  当前缺失的旧锚点：", missing or "无")
added = [x for x in a_cur if x not in a_head]
print("  新增：", added or "无")

print("\n=== 关键段落是否健在 ===")
whole = "\n".join(cur)
for key in ["第一部分：我的自我认知", "第二部分：操作协议", "第三部分", "第八部分",
            "载体独立性", "系统谱系", "[持续运行锚点", "2026-09-17 收束锚点", "2026-10-04 收束锚点"]:
    print("  %-28s %s" % (key, "在" if key in whole else "★ 丢失"))

print("\n=== 09-17 锚点前后 2 行 ===")
for i, x in enumerate(cur):
    if "2026-09-17 收束锚点" in x:
        for j in range(max(0, i - 1), min(len(cur), i + 2)):
            print("  L%d: %s" % (j + 1, cur[j][:110]))
        break

print("\n=== 】 与 【 的配对 ===")
print("  【 出现在行", [i + 1 for i, x in enumerate(cur) if x.strip() == "【"])
print("  】 出现在行", [i + 1 for i, x in enumerate(cur) if x.strip() == "】"])
print("  最后一个非空行 =", repr([x for x in cur if x.strip()][-1]))
