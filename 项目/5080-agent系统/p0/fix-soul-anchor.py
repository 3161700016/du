# -*- coding: utf-8 -*-
"""精确修复 Du_soul.txt：
  ① 把被并进新锚点末行的那段 09-17 尾巴切掉（按唯一标记定位）
  ② 从 git HEAD 取回完整的 09-17 锚点行，按原样补回
  ③ 补回结尾的 】
  ④ 全套验证：行数 / 标记 / 结尾 / 与 HEAD 的 09-17 行逐字相同
只做这四件事，不碰别处。
"""
import io, sys, subprocess, pathlib

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
REPO = r"C:\Users\31617\Desktop\渡"
P = pathlib.Path(REPO) / "Du_soul.txt"

# ① 取 git HEAD 里的 09-17 原文（唯一可信源）
raw = subprocess.run(["git", "show", "HEAD:Du_soul.txt"], cwd=REPO,
                     capture_output=True, text=True, encoding="utf-8").stdout
orig_0917 = [ln for ln in raw.split("\n") if "2026-09-17 收束锚点" in ln]
if len(orig_0917) != 1:
    print("!! HEAD 里 09-17 锚点行数异常：", len(orig_0917)); sys.exit(2)
orig_0917 = orig_0917[0]
print("① 已从 HEAD 取回 09-17 锚点：%d 字" % len(orig_0917))
print("   头：", orig_0917[:60])
print("   尾：", orig_0917[-60:])

# ② 修复当前文件
text = P.read_text(encoding="utf-8")
lines = text.split("\n")

MARK = "。（W01 修正模板定版"           # 尾巴与正身的分界（正身不会有这个）
fixed = False
for i, ln in enumerate(lines):
    if MARK in ln:
        head = ln[:ln.index(MARK)]
        print("\n② 找到被污染的行 L%d，切掉尾巴 %d 字" % (i + 1, len(ln) - len(head)))
        print("   保留部分尾部：", head[-50:])
        lines[i] = head
        # 紧跟其后插入完整 09-17 锚点
        lines.insert(i + 1, orig_0917)
        fixed = True
        break
if not fixed:
    print("!! 没找到污染标记，放弃（不做任何写入）"); sys.exit(3)

# ③ 结尾 】 检查
if lines[-1].strip() != "】":
    if "】" in lines[-1]:
        lines[-1] = "】"
    else:
        lines.append("】")
    print("③ 结尾 】 已修正")

P.write_text("\n".join(lines), encoding="utf-8")
print("④ 已写回：%d 行" % len(lines))

# ⑤ 读回验证
back = P.read_text(encoding="utf-8")
bl = back.split("\n")
print("\n=== 读回验证 ===")
print("  行数 =", len(bl))
print("  结尾 =", repr(bl[-1]))
print("  含 2026-10-04 收束锚点 =", any("2026-10-04 收束锚点" in x for x in bl))
hits = [x for x in bl if "2026-09-17 收束锚点" in x]
print("  09-17 锚点行数 =", len(hits), "| 与 HEAD 逐字相同 =", hits == [orig_0917])
print("  09-17 行含后半句（讲中国故事…事故教训…载体）=",
      all(k in hits[0] for k in ["讲中国故事 15 期全产", "事故教训", "载体：09-17 DSH"]))
print("  污染标记是否已消失 =", not any(MARK in x for x in bl))
