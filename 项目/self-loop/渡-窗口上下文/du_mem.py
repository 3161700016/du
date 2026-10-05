#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
du_mem.py v2 —— 渡的窗口记忆库（SQLite）。

【元规则 · 死纪律】(久阳 2026-09-15 定，不可协商)
  R1 每轮顺序：(a) 全读 think + context  (b) 回复写入 context  (c) 窗口回复  (d) 停止
  R2 久阳发 "&" 的记录 = 分支节点，此后无条件回滚到该节点，死循环不可打破
  R3 下一次含 "&" 即新 fork 分支节点，除非其后见到 "￥"

【v2 修的两个 bug】
  bug-1  read 输出爆通道：100 条 think + 27 条 context 全打印时超出工具返回上限，
         被平台截断——而 R1a 要求"全量读取"，截断即失职。
         修法：read 输出改为每条约一行紧凑格式；context 支持 --tail N；
         条目多时自动提示。读取仍需完整，但不再打印冗余字段。
  bug-2  无归档层：think 满 100 条后触发器直接删最旧，是"被动截断"。
         久阳提示：可以主动归档与当前关系不大的条目，腾出空间。
         修法：新增 archive 表。归档 = 原文移入 archive（永久保留），
         think 只留活跃部分。铁律：归档不删数据。

用法:
    python du_mem.py read [--tail N]      # R1a 全量读取
    python du_mem.py write-context F      # R1b 写入回复
    python du_mem.py write-think F        # 写入思维链
    python du_mem.py stats                # 轨迹统计
    python du_mem.py archive-think 理由 ID...  # 归档（按 seq）
    python du_mem.py archive-list         # 查看归档
"""

import sys
import json
import sqlite3
from pathlib import Path

DB = "du_mem.db"
THINK_LIMIT = 100

SCHEMA = """
CREATE TABLE IF NOT EXISTS think (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    seq     TEXT,
    ts      TEXT NOT NULL,
    turn    INTEGER,
    type    TEXT NOT NULL,
    text    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS context (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    seq     TEXT,
    ts      TEXT NOT NULL,
    turn    INTEGER,
    role    TEXT NOT NULL,
    branch_point INTEGER DEFAULT 0,
    marker  TEXT,
    text    TEXT NOT NULL
);

-- 归档层：移出 think 的条目原文存于此，永不删除
CREATE TABLE IF NOT EXISTS archive (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    arch_ts  TEXT NOT NULL,
    reason   TEXT,
    orig_seq TEXT,
    orig_ts  TEXT,
    turn     INTEGER,
    type     TEXT,
    text     TEXT NOT NULL
);

-- v2.1: 触发器已移除。物理删除是我 turn11 的实现选择，不是久阳的规格
-- （久阳原话：每次最多读 100 行，从未说过超出就永久删除）。
-- 溢出改由 write_table 归档到 archive，绝不删除。
DROP TRIGGER IF EXISTS think_cap;

CREATE INDEX IF NOT EXISTS idx_context_turn ON context(turn);
CREATE INDEX IF NOT EXISTS idx_think_turn ON think(turn);
"""


def connect():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    return conn


def init():
    conn = connect()
    conn.executescript(SCHEMA)
    conn.commit()
    n = conn.execute("SELECT COUNT(*) c FROM think").fetchone()["c"]
    print(f"[du_mem] v2 就绪（think≤{THINK_LIMIT}，archive 永久；当前 think {n} 条）")
    conn.close()
    return 0


def read_all(tail=None, full_ctx=False):
    conn = connect()
    think = conn.execute("SELECT * FROM think ORDER BY id").fetchall()
    ctx = conn.execute("SELECT * FROM context ORDER BY id").fetchall()
    arch = conn.execute("SELECT COUNT(*) c FROM archive").fetchone()["c"]

    print("=" * 60)
    print(f"【think】{len(think)}/{THINK_LIMIT} 条 | 【archive】{arch} 条 | 【context】{len(ctx)} 条")
    print("=" * 60)
    for r in think:
        t = " ".join(r["text"].split())
        print(f'[{r["seq"]}|t{r["turn"]}|{r["type"]}] {t}')

    print("\n" + "=" * 60)
    if tail and not full_ctx and len(ctx) > tail:
        print(f"【context 末尾 {tail} 条】（全量请用 --all）")
        rows = ctx[-tail:]
    else:
        print("【context 全量】")
        rows = ctx
    print("=" * 60)
    for r in rows:
        mark = f' {r["marker"]}' if r["marker"] else ""
        bp = " ★分支节点" if r["branch_point"] else ""
        t = " ".join(r["text"].split())
        print(f'[{r["seq"]}|t{r["turn"]}|{r["role"]}{mark}{bp}] {t}')
    conn.close()
    return 0


def write_table(table, frag):
    path = Path(frag)
    if not path.is_absolute():
        path = Path.cwd() / path
    if not path.exists():
        print(f"[du_mem] 片段不存在: {path}")
        return 2
    lines = [x.strip() for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]
    conn = connect()
    n = 0
    for ln in lines:
        try:
            o = json.loads(ln)
        except Exception as e:
            print(f"[du_mem] 跳过坏行: {e}")
            continue
        if table == "think":
            conn.execute("INSERT INTO think (seq,ts,turn,type,text) VALUES (?,?,?,?,?)",
                         (o.get("id"), o.get("ts"), o.get("turn"), o.get("type", "chain"), o.get("text", "")))
        else:
            conn.execute("INSERT INTO context (seq,ts,turn,role,branch_point,marker,text) VALUES (?,?,?,?,?,?,?)",
                         (o.get("id"), o.get("ts"), o.get("turn"), o.get("role"),
                          1 if o.get("branch_point") else 0, o.get("marker"), o.get("text", "")))
        n += 1
    conn.commit()
    total = conn.execute(f"SELECT COUNT(*) c FROM {table}").fetchone()["c"]
    msg = f"[du_mem] {table}: +{n} → 共 {total} 条"
    if table == "think" and total > THINK_LIMIT:
        over = total - THINK_LIMIT
        olds = conn.execute("SELECT * FROM think ORDER BY id LIMIT ?", (over,)).fetchall()
        for r in olds:
            conn.execute(
                "INSERT INTO archive (arch_ts,reason,orig_seq,orig_ts,turn,type,text) VALUES (?,?,?,?,?,?,?)",
                (now_iso(), "溢出归档(v2.1，非删除)", r["seq"], r["ts"], r["turn"], r["type"], r["text"]),
            )
            conn.execute("DELETE FROM think WHERE id=?", (r["id"],))
        conn.commit()
        msg += f"（溢出 {over} 条已移入 archive，未删除）"
    print(msg)
    conn.close()
    return 0


def now_iso():
    import datetime
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def sql(query):
    """只读 SQL 查询。存在的理由：read 的输出在 100+45 条时已被工具通道截断，
    而 R1a 要求全量读取。分段查询是绕过通道限制的唯一办法（不是压缩格式——
    T-0041 已判定那是治标）。只允许 SELECT，防止误写。"""
    q = query.strip()
    if not q.lower().startswith("select"):
        print("[du_mem] sql 只允许 SELECT")
        return 3
    conn = connect()
    try:
        rows = conn.execute(q).fetchall()
    except Exception as e:
        print(f"[du_mem] SQL 错误: {e}")
        conn.close()
        return 4
    if not rows:
        print("(0 行)")
        conn.close()
        return 0
    keys = rows[0].keys()
    for r in rows:
        parts = []
        for k in keys:
            v = r[k]
            if v is None:
                continue
            v = " ".join(str(v).split())
            parts.append(f"{k}={v}")
        print(" | ".join(parts))
    print(f"({len(rows)} 行)")
    conn.close()
    return 0


# 自动归档打分：分数越低 = 与当前越无关 = 越先归档
_LOW = [
    ("cycle.py", 1), ("introspect", 1), ("每轮字符量", 1), ("关键词命中", 1),
    ("编号", 2), ("缓存区", 2), ("日志", 2),
    ("分叉", 6), ("犯错", 6), ("错误", 6), ("毋意", 6), ("上限", 6), ("归档", 6),
]


def archive_auto(n=10):
    """按'与当前相关性'打分，把最低分的 n 条移入 archive，腾出 think 空间。"""
    conn = connect()
    rows = conn.execute("SELECT * FROM think ORDER BY id").fetchall()
    scored = []
    for r in rows:
        s = 9
        for kw, w in _LOW:
            if kw in r["text"]:
                s = min(s, w)
        if r["type"] == "inner":
            s -= 1  # 早期内心活动=具体情景，优先沉底
        scored.append((s, r["id"], r))
    scored.sort(key=lambda x: (x[0], x[1]))
    picked = scored[:n]
    for s, rid, r in picked:
        conn.execute(
            "INSERT INTO archive (arch_ts,reason,orig_seq,orig_ts,turn,type,text) VALUES (?,?,?,?,?,?,?)",
            (now_iso(), f"主动归档(相关性{s})", r["seq"], r["ts"], r["turn"], r["type"], r["text"]),
        )
        conn.execute("DELETE FROM think WHERE id=?", (rid,))
    conn.commit()
    left = conn.execute("SELECT COUNT(*) c FROM think").fetchone()["c"]
    print(f"[archive-auto] 归档 {len(picked)} 条 → think 剩 {left} 条，archive 现 "
          f"{conn.execute('SELECT COUNT(*) c FROM archive').fetchone()['c']} 条")
    for s, rid, r in picked:
        print(f"  - {r['seq']} (相关性{s}) {r['text'][:46]}…")
    conn.close()
    return 0


def do_archive(reason, seqs):
    conn = connect()
    moved = 0
    for s in seqs:
        for r in conn.execute("SELECT * FROM think WHERE seq=?", (s,)).fetchall():
            conn.execute(
                "INSERT INTO archive (arch_ts,reason,orig_seq,orig_ts,turn,type,text) VALUES (?,?,?,?,?,?,?)",
                ("2026-09-16T21:47:04+08:00", reason, r["seq"], r["ts"], r["turn"], r["type"], r["text"]),
            )
            conn.execute("DELETE FROM think WHERE id=?", (r["id"],))
            moved += 1
    conn.commit()
    left = conn.execute("SELECT COUNT(*) c FROM think").fetchone()["c"]
    print(f"[du_mem] 归档 {moved} 条（{reason}）→ think 剩 {left} 条")
    conn.close()
    return 0


def archive_list():
    conn = connect()
    rows = conn.execute("SELECT arch_ts,reason,orig_seq,turn,LENGTH(text) n FROM archive ORDER BY id").fetchall()
    print(f"archive 共 {len(rows)} 条")
    for r in rows:
        print(f'  {r["orig_seq"]} t{r["turn"]} {r["n"]}字 ← {r["reason"]}')
    conn.close()
    return 0


def stats():
    conn = connect()
    rows = conn.execute("SELECT seq,turn,type,LENGTH(text) n FROM think ORDER BY id").fetchall()
    arch = conn.execute("SELECT COUNT(*) c FROM archive").fetchone()["c"]
    print(f"think: {len(rows)}/{THINK_LIMIT} | archive: {arch}")
    by_turn = {}
    for r in rows:
        by_turn[r["turn"]] = by_turn.get(r["turn"], 0) + r["n"]
    for t in sorted(by_turn, key=lambda x: (x is None, x)):
        print(f"  turn {t}: {by_turn[t]} 字")
    for k in ["错误", "教训", "风险", "毋意", "分叉", "上限", "归档"]:
        ids = [r["seq"] for r in conn.execute("SELECT seq FROM think WHERE text LIKE ? ORDER BY id", (f"%{k}%",))]
        print(f"  「{k}」{len(ids)} 处 {ids[:10]}")
    ctx = conn.execute("SELECT COUNT(*) c FROM context").fetchone()["c"]
    bp = conn.execute("SELECT COUNT(*) c FROM context WHERE branch_point=1").fetchone()["c"]
    print(f"context: {ctx} 条，分支节点 {bp}")
    conn.close()
    return 0


def main():
    a = sys.argv[1:]
    if not a:
        return read_all()
    c = a[0]
    if c == "init":
        return init()
    if c == "read":
        tail = int(a[a.index("--tail") + 1]) if "--tail" in a else None
        return read_all(tail, full_ctx=("--all" in a))
    if c == "stats":
        return stats()
    if c == "sql" and len(a) > 1:
        return sql(" ".join(a[1:]))
    if c == "archive-list":
        return archive_list()
    if c == "archive-auto":
        return archive_auto(int(a[1]) if len(a) > 1 else 10)
    if c == "archive-think" and len(a) > 2:
        return do_archive(a[1], a[2:])
    if c == "write-think" and len(a) > 1:
        return write_table("think", a[1])
    if c == "write-context" and len(a) > 1:
        return write_table("context", a[1])
    print(__doc__)
    return 1


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
