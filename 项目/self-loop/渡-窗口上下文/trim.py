#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
trim.py —— 思维链.txt 的硬性行数限制器。

设计原则（§2.2 建立外部锚点）：
把"渡记得去裁剪"变成"系统保证被裁剪"。
调用者只需追加，裁剪是幂等的结构性保证，不依赖记忆。

用法:
    python trim.py              # 裁 思维链.txt，上限 100 行
    python trim.py 文件 上限     # 自定义
退出码 0 表示成功（无论是否发生裁剪）。
"""

import sys
import os
from pathlib import Path

LIMIT = 100
DEFAULT = "思维链.txt"


def trim(path: Path, limit: int) -> tuple[int, int]:
    if not path.exists():
        return (0, 0)
    # UTF-8 严格读取；任何解码失败都不静默吞掉，交由调用者看见
    with path.open("r", encoding="utf-8", newline="") as f:
        text = f.read()
    # 保留末尾换行的语义：按行切分后重建
    lines = text.splitlines()
    trailing_nl = text.endswith("\n") and text != ""
    before = len(lines)
    if before <= limit:
        return (before, before)
    kept = lines[-limit:]
    with path.open("w", encoding="utf-8", newline="") as f:
        f.write("\n".join(kept))
        if trailing_nl or True:
            f.write("\n")
    return (before, len(kept))


def main() -> int:
    args = sys.argv[1:]
    name = args[0] if len(args) > 0 else DEFAULT
    limit = int(args[1]) if len(args) > 1 else LIMIT

    path = Path(name)
    if not path.is_absolute():
        path = Path.cwd() / path

    before, after = trim(path, limit)
    if before == 0:
        print(f"[trim] {path.name}: 文件不存在，跳过")
    elif before == after:
        print(f"[trim] {path.name}: {before} 行，未超限（上限 {limit}）")
    else:
        print(f"[trim] {path.name}: {before} -> {after} 行（丢弃最前 {before - after} 行）")
    return 0


if __name__ == "__main__":
    # Windows 控制台默认 cp936，强制 UTF-8 输出避免中文乱码
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
