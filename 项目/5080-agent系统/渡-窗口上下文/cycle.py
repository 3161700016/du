#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
cycle.py —— 渡的第一个可执行认知动作：introspect（轨迹自省）。

不是"关于反思的说明"，是对 思维链.txt 真的跑一次统计。
输入：思维链.txt（JSONL，type=inner|chain，含 turn/id/ts）
输出：轨迹报告（stdout）+ 报告落盘 _introspect_report.txt

设计约束（沿用今晚的教训）：
  - 只读输入，不修改 思维链.txt（可回滚/可重复执行，§2.3）
  - 输出与输入分离，报告是"审查结果"，原文归档保留（对 GPT reflect 不可逆的修正）
  - 无外部依赖，只用标准库
"""

import sys
import json
import re
from pathlib import Path
from collections import Counter, defaultdict

CHAIN = "思维链.txt"
REPORT = "_introspect_report.txt"
MODEL = "deepseek-v4-flash"


def load(path: Path):
    rows, bad = [], []
    if not path.exists():
        return rows, bad
    with path.open("r", encoding="utf-8", newline="") as f:
        for i, ln in enumerate(f, 1):
            s = ln.strip()
            if not s:
                continue
            try:
                o = json.loads(s)
                if isinstance(o, dict):
                    rows.append(o)
                else:
                    bad.append((i, "not an object"))
            except Exception as e:
                bad.append((i, str(e)))
    return rows, bad


def main() -> int:
    path = Path(CHAIN)
    if not path.is_absolute():
        path = Path.cwd() / path
    rows, bad = load(path)

    kinds = Counter(r.get("type", "?") for r in rows)
    turns = Counter(r.get("turn", "?") for r in rows)
    ids = [r.get("id") for r in rows]
    dup = [k for k, v in Counter(ids).items() if v > 1]

    # 每轮内容量（字符数）
    per_turn_chars = defaultdict(int)
    per_turn_kind = defaultdict(Counter)
    for r in rows:
        t = r.get("turn", "?")
        per_turn_chars[t] += len(r.get("text", ""))
        per_turn_kind[t][r.get("type", "?")] += 1

    # 时间跨度
    ts = sorted(r.get("ts", "") for r in rows if r.get("ts"))
    span = f"{ts[0]} -> {ts[-1]}" if ts else "(无时间戳)"

    # 错误/教训类关键词命中（把"我记得反思过"变成"我能指出哪几行"）
    marks = {"错误": [], "教训": [], "待": [], "风险": [], "未解决": []}
    for r in rows:
        txt = r.get("text", "")
        for k in marks:
            if k in txt:
                marks[k].append(r.get("id"))

    lines = []
    A = lines.append
    A("=" * 62)
    A(f"introspect 轨迹报告  |  模型: {MODEL}")
    A(f"生成时间: {__import__('datetime').datetime.now().isoformat(timespec='seconds')}")
    A("=" * 62)
    A("")
    A(f"【样本】总行数 {len(rows)}  |  inner {kinds.get('inner',0)}  |  chain {kinds.get('chain',0)}")
    A(f"        时间跨度 {span}")
    A(f"        覆盖轮次 {sorted(t for t in turns if isinstance(t, int))}")
    A(f"        解析失败行 {len(bad)}" + (f" -> {bad}" if bad else ""))
    A("")
    A("【每轮轨迹】")
    A(f"  {'turn':>4}  {'行数':>4}  {'字符':>6}  构成")
    for t in sorted(per_turn_kind, key=lambda x: (not isinstance(x, int), x)):
        comp = " + ".join(f"{k}×{v}" for k, v in per_turn_kind[t].items())
        A(f"  {str(t):>4}  {sum(per_turn_kind[t].values()):>4}  {per_turn_chars[t]:>6}  {comp}")
    A("")
    A("【ID 完整性】")
    if dup:
        A(f"  ✗ 重复 ID {len(dup)} 个: {dup}")
        for d in dup:
            A(f"      {d}: 出现于 turn {[r.get('turn') for r in rows if r.get('id')==d]}")
    else:
        A("  ✓ 无重复")
    A("")
    A("【关键词命中（教训的可检索化）】")
    for k, v in marks.items():
        A(f"  {k}: {len(v)} 处" + (f"  {v[:12]}" if v else ""))
    A("")
    A("【结论区】")
    A("  — 由渡在窗口层书写，脚本不代拟。见 _introspect_report.txt 的同名节。")
    A("")
    report = "\n".join(lines)
    print(report)

    (Path.cwd() / REPORT).write_text(report + "\n", encoding="utf-8")
    print(f"[cycle] 报告已落盘: {REPORT}（输入未被修改）")
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
