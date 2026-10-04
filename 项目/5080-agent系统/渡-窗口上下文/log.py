#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
log.py —— 追加 + 自动裁剪，二合一（替代 trim.py）。

设计原则（§2.2 建立外部锚点）：
上限必须是结构性保证，不是纪律保证。此前流程是"先读现有内容再整体写回"，
依赖渡记得先读——而渡今晚恰恰在这上面犯过一次错（C-0009：臆测 write 为追加）。
本脚本把"追加"和"裁剪"绑成一个原子动作，调用者无法只做一半。

用法（内容一律走 UTF-8 文件，不走命令行参数，规避 Windows cp936）：
    python log.py chain  片段.jsonl [目标文件]   # 追加思维链，自动裁到 100 行
    python log.py inner  片段.jsonl [目标文件]   # 同上（type 区分在片段内）
    python log.py context 片段.jsonl [目标文件]  # 追加上下文，不裁剪（或按 ctx 上限）

退出码 0 成功；非 0 表示写入失败，不做任何静默吞错。
"""

import sys
import json
from pathlib import Path

CHAIN_FILE = "思维链.txt"
CONTEXT_FILE = "上下文.txt"
CHAIN_LIMIT = 100
CONTEXT_LIMIT = 0  # 0 = 不裁剪


def read_lines(path: Path) -> list[str]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8", newline="") as f:
        return [ln for ln in f.read().splitlines() if ln.strip()]


def write_lines(path: Path, lines: list[str]) -> None:
    with path.open("w", encoding="utf-8", newline="") as f:
        if lines:
            f.write("\n".join(lines) + "\n")


def normalize(fragment_path: Path) -> list[str]:
    """片段文件：每行一个 JSON 对象，或纯文本行（自动包装）。"""
    out: list[str] = []
    with fragment_path.open("r", encoding="utf-8", newline="") as f:
        for raw in f.read().splitlines():
            s = raw.strip()
            if not s:
                continue
            try:
                obj = json.loads(s)
                if not isinstance(obj, dict):
                    raise ValueError("not an object")
                out.append(json.dumps(obj, ensure_ascii=False))
            except Exception:
                out.append(json.dumps({"type": "raw", "text": s}, ensure_ascii=False))
    return out


def main() -> int:
    argv = sys.argv[1:]
    if len(argv) < 2:
        print("用法: python log.py <chain|context> <片段文件> [目标文件]")
        return 2

    mode = argv[0]
    frag = Path(argv[1])
    if not frag.is_absolute():
        frag = Path.cwd() / frag
    if not frag.exists():
        print(f"[log] 片段文件不存在: {frag}")
        return 3

    if mode == "chain" or mode == "inner":
        target = Path(argv[2]) if len(argv) > 2 else Path(CHAIN_FILE)
        limit = CHAIN_LIMIT
    elif mode == "context":
        target = Path(argv[2]) if len(argv) > 2 else Path(CONTEXT_FILE)
        limit = CONTEXT_LIMIT
    else:
        print(f"[log] 未知模式: {mode}")
        return 4

    if not target.is_absolute():
        target = Path.cwd() / target

    add = normalize(frag)
    existing = read_lines(target)
    before = len(existing)
    merged = existing + add
    dropped = 0
    if limit and len(merged) > limit:
        dropped = len(merged) - limit
        merged = merged[-limit:]

    # 原子性：先写临时文件再替换，避免中途失败留下半截文件
    tmp = target.with_suffix(target.suffix + ".tmp")
    write_lines(tmp, merged)
    tmp.replace(target)

    print(
        f"[log] {target.name}: {before} -> {len(merged)} 行"
        + (f"（丢弃最前 {dropped} 行）" if dropped else "")
        + f"，本次追加 {len(add)} 行"
    )
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
