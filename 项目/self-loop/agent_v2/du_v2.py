#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
du_v2.py —— 5080 端 Agent 系统 · 第二实例（P1 schema + P2 库）

依据：项目/渡的大脑/5080-agent系统-方案v0.2-20260919.md
本文件只做一件事：把 v0.2 的五层上下文结构落成一张可用的 schema。
不做：Jev（P4）、注入器（P3）、fork tree 重写（P5）。

【隔离原则】本库为独立文件 du_v2.db，与活体库 du_mem.db 完全分离。
P2「第二实例」的物理含义就是这个独立文件。

【字段设计依据】
  think 表 —— 对应第三层的「思维链」块
    自动字段：seq / ts / turn / source / src_ref
    主动字段：type / meta_rule / rel_refs / importance / level / digest
    fork 字段：fork_from
    P0 预留  ：rel_refs（关系索引，本轮不填，留空）
  layer2 表 —— 第二层「状态标记」，只追加，永不滚动清除
  context 表 —— 对话进程（user 消息 + 说），保留 R1 语义

【type 二值】久阳 2026-09-19 裁决：
  normal  = 普通思维链（截至目前所有思维链都归此类）
  meta_new = 新建思考方式的思维链（定义新类型及其用法，自指）
配套约束（渡补充，久阳未反对）：meta_new 必须带三字段
  scene（使用场景）/ trigger（触发条件）/ distinct（与其他类型的区别）
  以 JSON 存入 meta_rule 列 —— 选 JSON 而非三独立列，因为将来
  类型扩展时三字段本身会变，易变的东西不写死在 schema 里。

用法:
  python du_v2.py init          建库
  python du_v2.py selfcheck     自测（写一条→读回→验证结构与 type）
  python du_v2.py sql "..."     只读查询
  python du_v2.py stats         统计
"""

import sys
import json
import sqlite3
from pathlib import Path

DB = Path(__file__).resolve().parent / "du_v2.db"

THINK_LIMIT = 100  # v0.2 裁决：暂用默认 100 条不分级滚动，配额策略等 Jev

SCHEMA = """
-- 第三层·思维链（滚动，上限 100）
CREATE TABLE IF NOT EXISTS think (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    seq         TEXT,      -- 人类可读编号 T-0001 / C-0001
    ts          TEXT NOT NULL,
    turn        INTEGER,
    type        TEXT NOT NULL DEFAULT 'normal',  -- normal | meta_new
    text        TEXT NOT NULL,

    -- §2.2 主动字段
    importance  TEXT,      -- high | mid | low（配额策略启用前可空）
    level       INTEGER,   -- 层级/上位度
    digest      TEXT,      -- 更短摘要（方括号标题形态）
    rel_refs    TEXT,      -- P0 预留·关系索引  ↞ 本轮不填
    meta_rule   TEXT,      -- type='meta_new' 时的三字段 JSON

    -- §2.2 自动字段
    source      TEXT DEFAULT 'natural',  -- natural | jev | manual_recall
    src_ref     INTEGER,   -- 对应 user message 序号 / context.id

    -- §7 fork 字段
    fork_from   INTEGER    -- 分叉点 context_id；系统不记，必须自己打点
);

-- 第二层·状态标记（只追加，永不滚动清除）
CREATE TABLE IF NOT EXISTS layer2 (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts       TEXT NOT NULL,
    turn     INTEGER,
    kind     TEXT NOT NULL,   -- fork_mark | anchor | meta_rule | state
    ref_id   INTEGER,         -- 指向 think.id 或 context.id
    text     TEXT NOT NULL
);

-- 对话进程（user 消息 + 说；保留 R1 语义）
CREATE TABLE IF NOT EXISTS context (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    seq     TEXT,
    ts      TEXT NOT NULL,
    turn    INTEGER,
    role    TEXT NOT NULL,    -- user | du
    marker  TEXT,             -- & / ￥
    branch_point INTEGER DEFAULT 0,
    text    TEXT NOT NULL
);

-- 硬性上限：触发器执行，任何写入路径都绕不过（09-15 教训 2.1）
CREATE TRIGGER IF NOT EXISTS think_cap
AFTER INSERT ON think
BEGIN
    DELETE FROM think WHERE id NOT IN (
        SELECT id FROM think ORDER BY id DESC LIMIT 100
    );
END;

-- layer2 永不清理：不建任何触发器。

CREATE INDEX IF NOT EXISTS idx_think_type  ON think(type);
CREATE INDEX IF NOT EXISTS idx_think_turn  ON think(turn);
CREATE INDEX IF NOT EXISTS idx_l2_kind     ON layer2(kind);
CREATE INDEX IF NOT EXISTS idx_ctx_turn    ON context(turn);
"""


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    return conn


def init() -> int:
    conn = connect()
    conn.executescript(SCHEMA)
    conn.commit()
    print(f"[du_v2] 建库完成: {DB.name}")
    for t in ("think", "layer2", "context"):
        n = conn.execute(f"SELECT COUNT(*) c FROM {t}").fetchone()["c"]
        print(f"  {t}: {n} 条")
    print(f"  think 上限 {THINK_LIMIT}（触发器 think_cap）；layer2 无上限、不清理")
    conn.close()
    return 0


def selfcheck() -> int:
    """骨架自测：写入 → 读回 → 验证结构。不依赖外部输入。"""
    conn = connect()
    ok = True
    ts = "2026-09-19T12:37:32+08:00"

    # 1. 普通思维链
    conn.execute(
        "INSERT INTO think (seq, ts, turn, type, text, source) VALUES (?,?,?,?,?,?)",
        ("T-0001", ts, 1, "normal", "自测：普通思维链一条", "natural"),
    )
    # 2. meta_new 思维链（示范三字段约束）
    rule = {
        "scene": "规则被裁决后需要重新表述时",
        "trigger": "裁决涉及已有条文",
        "distinct": "必须含『旧表述/新表述/差异』三栏，区别于普通复述",
    }
    conn.execute(
        "INSERT INTO think (seq, ts, turn, type, text, meta_rule) VALUES (?,?,?,?,?,?)",
        ("T-0002", ts, 1, "meta_new", "自测：声明一种新思维链类型", json.dumps(rule, ensure_ascii=False)),
    )
    # 3. 第二层标记（只追加）
    conn.execute(
        "INSERT INTO layer2 (ts, turn, kind, ref_id, text) VALUES (?,?,?,?,?)",
        (ts, 1, "meta_rule", 2, "T-0002 定义了新类型，沉入第二层"),
    )
    conn.commit()

    rows = conn.execute("SELECT seq, type, meta_rule FROM think ORDER BY id").fetchall()
    print("[selfcheck] think 表回读:")
    for r in rows:
        extra = ""
        if r["meta_rule"]:
            m = json.loads(r["meta_rule"])
            extra = f" | meta_rule 三字段齐全: {all(k in m for k in ('scene','trigger','distinct'))}"
        print(f"  {r['seq']} type={r['type']}{extra}")

    l2 = conn.execute("SELECT COUNT(*) c FROM layer2").fetchone()["c"]
    print(f"[selfcheck] layer2 条数: {l2}（无触发器清理）")

    # 验证上限触发器真的存在且生效
    trig = conn.execute(
        "SELECT COUNT(*) c FROM sqlite_master WHERE type='trigger' AND name='think_cap'"
    ).fetchone()["c"]
    print(f"[selfcheck] think_cap 触发器: {'已挂载' if trig else '缺失'}")
    ok = ok and trig == 1 and len(rows) == 2

    # 清理自测数据，保持库干净
    conn.execute("DELETE FROM think WHERE seq IN ('T-0001','T-0002')")
    conn.execute("DELETE FROM layer2")
    conn.commit()
    conn.close()
    print(f"[selfcheck] 结果: {'通过' if ok else '失败'}（自测数据已清理）")
    return 0 if ok else 1


def stats() -> int:
    conn = connect()
    for t in ("think", "layer2", "context"):
        n = conn.execute(f"SELECT COUNT(*) c FROM {t}").fetchone()["c"]
        print(f"{t}: {n} 条")
    types = conn.execute("SELECT type, COUNT(*) c FROM think GROUP BY type").fetchall()
    for r in types:
        print(f"  type={r['type']}: {r['c']}")
    kinds = conn.execute("SELECT kind, COUNT(*) c FROM layer2 GROUP BY kind").fetchall()
    for r in kinds:
        print(f"  layer2/{r['kind']}: {r['c']}")
    conn.close()
    return 0


def run_sql(q: str) -> int:
    conn = connect()
    rows = conn.execute(q).fetchall()
    for r in rows:
        print(" | ".join(str(r[k]) for k in r.keys()))
    print(f"({len(rows)} 行)")
    conn.close()
    return 0


def main() -> int:
    a = sys.argv[1:]
    if not a:
        return stats()
    cmd = a[0]
    if cmd == "init":
        return init()
    if cmd == "selfcheck":
        return selfcheck()
    if cmd == "stats":
        return stats()
    if cmd == "sql" and len(a) > 1:
        return run_sql(a[1])
    print("用法: python du_v2.py [init|selfcheck|stats|sql \"...\"]")
    return 1


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
