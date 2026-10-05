#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
app.py —— 5080 端 Agent 系统 · 可用的 agent 聊天 v0

依据：5080-agent系统-方案v0.2-20260919.md
三层页面（顶部标签切换）：
  Tab 1 观测层  —— 三层实时注入内容（第三层思维链 / 第二层状态 / 对话进程）
  Tab 2 聊天层  —— 与 DSH GUI 类似；「新会话」→「新 agent 实例」
  Tab 3 分支层  —— 当前 agent 实例的 fork tree（节点 = 一个 user message + 本轮全部思维链 + 回复）

【本版实现范围（砍了什么，明说）】
  做：五层拼接（简化版）/ 真实 API 调用 / 思维链写入 / fork tree 节点记录 / key 本地保存
  不做：Jev 相关性挑选 / 配额分级保留 / 自动 recall 注入 / fork 回滚的完整机制
  原因：先把主干动词链跑通，再迭代。v0.2 §9：验收看「动词跑得顺不顺」。

【五层拼接（简化版）】
  第0层 Soul            —— 手工粘贴/文件载入，极少变（缓存前缀起点）
  第1层 项目文档/中长期  —— 本版留空占位（P0/P1 预留）
  第2层 状态标记        —— layer2 表，只追加
  第3层 动态上下文      —— ① user 消息 ② 工具/系统提示 ③ 最近思维链
                          （顺序按 v0.2 §1.2，本版固定）

用法:
  python app.py               # 默认 5082
  python app.py 5083
  python app.py --mock        # 不调真实 API，用假回复验证全链路
"""

import sys
import json
import time
import sqlite3
import urllib.request
import urllib.error
from pathlib import Path
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
DB = HERE / "du_v2.db"
CFG = HERE / "config.json"
DEFAULT_PORT = 5082

# ---- 模型默认值（对齐 DSH 当前配置；依据 DSH 源码 llm-deepseek）----
# 事实来源：D:\DeepSeekHarness\packages\llm\llm-deepseek\src\
#   index.ts:84   { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', contextWindow: 1_000_000 }
#   adapter.ts:132  DEFAULT_CONTEXT_WINDOW = 1_000_000   ← 即久阳说的 [1M]
#   types.ts:19   thinking?: { type: 'enabled' | 'disabled' }   ← 顶层字段，不在 extra_body
#   serialize.ts:358  thinking 与 reasoning_effort 平铺在请求体顶层
DEFAULT_PROVIDER = {
    "base_url": "https://api.deepseek.com/v1",
    "model": "deepseek-v4-flash",
    "context_window": 1_000_000,   # [1M] 声明
    "thinking": "disabled",        # 关闭思考模式
    "max_tokens": 8192,
    "temperature": 0.7,
}


# ============ 数据库 ============
def db(readonly: bool = False) -> sqlite3.Connection:
    if readonly:
        conn = sqlite3.connect(f"file:{DB.as_posix()}?mode=ro", uri=True)
    else:
        conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    return conn


def ensure_schema() -> None:
    """复用 du_v2.py 的 schema（若库不存在则建），并做实例隔离迁移。"""
    sys.path.insert(0, str(HERE))
    import du_v2
    conn = sqlite3.connect(DB)
    conn.executescript(du_v2.SCHEMA)

    # ---- 实例隔离（09-19）：三张表都加 instance 列 ----
    # ALTER TABLE ADD COLUMN 是安全的：不改动既有数据。
    for tbl in ("think", "layer2", "context"):
        cols = [r[1] for r in conn.execute(f"PRAGMA table_info({tbl})").fetchall()]
        if "instance" not in cols:
            conn.execute(f"ALTER TABLE {tbl} ADD COLUMN instance TEXT")
            print(f"[app] 迁移：{tbl} 新增 instance 列")

    # ---- 实例表：Soul 从全局配置下沉为实例级 ----
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS instance (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        name      TEXT UNIQUE NOT NULL,   -- 实例名（同 node.instance）
        ts        TEXT,
        soul      TEXT DEFAULT '',        -- 该实例的第 0 层
        note      TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS node (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        parent_id INTEGER,
        turn      INTEGER,
        ts        TEXT,
        user_text TEXT,
        reply_text TEXT,
        status    TEXT DEFAULT 'open',
        think_ids TEXT,
        instance  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_node_parent ON node(parent_id);
    CREATE INDEX IF NOT EXISTS idx_node_inst ON node(instance);
    CREATE INDEX IF NOT EXISTS idx_think_inst ON think(instance);
    CREATE INDEX IF NOT EXISTS idx_ctx_inst ON context(instance);
    CREATE INDEX IF NOT EXISTS idx_l2_inst ON layer2(instance);
    """)

    # ---- 回填：既有数据归到 default 实例 ----
    n = conn.execute("SELECT COUNT(*) c FROM think WHERE instance IS NULL").fetchone()[0]
    if n:
        for tbl in ("think", "layer2", "context"):
            conn.execute(f"UPDATE {tbl} SET instance='default' WHERE instance IS NULL")
        conn.execute("UPDATE node SET instance='default' WHERE instance IS NULL")
        cur = conn.execute("SELECT COUNT(*) c FROM node WHERE instance IS NULL").fetchone()[0]
        if cur:
            conn.execute("UPDATE node SET instance='default'")
        print(f"[app] 迁移：回填 {n} 条 think 数据到 default 实例")

    # default 实例必须存在
    row = conn.execute("SELECT id FROM instance WHERE name='default'").fetchone()
    if not row:
        cfg = load_cfg()
        conn.execute("INSERT INTO instance (name, ts, soul, note) VALUES (?,?,?,?)",
                     ("default", time.strftime("%Y-%m-%dT%H:%M:%S+08:00"),
                      cfg.get("soul", ""), "迁移自全局配置"))
    conn.commit()
    conn.close()


# ============ 配置（key 不进日志、不回显）============
def load_cfg() -> dict:
    if CFG.exists():
        try:
            return json.loads(CFG.read_text(encoding="utf-8"))
        except Exception:
            pass
    return dict(DEFAULT_PROVIDER)


def save_cfg(new: dict) -> dict:
    cfg = load_cfg()
    for k in ("base_url", "model", "max_tokens", "temperature", "soul", "api_key",
              "thinking", "context_window"):
        if k in new and new[k] not in (None, ""):
            cfg[k] = new[k]
    CFG.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    return cfg


def mock_active() -> bool:
    """mock 是运行时决定，不是启动参数（09-19 修正）。

    规则：显式 config.mock 优先；否则「无 key 则 mock，有 key 则真实调用」。
    这样前端填完 key 立刻生效，不需要重启进程。
    """
    cfg = load_cfg()
    if "mock" in cfg:
        return bool(cfg["mock"])
    return not bool(cfg.get("api_key"))


# ============ 实例（Soul 实例级）============
def instance_list() -> list[dict]:
    conn = db(readonly=True)
    try:
        rows = [dict(r) for r in conn.execute(
            "SELECT i.*, "
            "(SELECT COUNT(*) FROM think   t WHERE t.instance=i.name) AS think_n, "
            "(SELECT COUNT(*) FROM context c WHERE c.instance=i.name) AS ctx_n, "
            "(SELECT COUNT(*) FROM node    n WHERE n.instance=i.name) AS node_n "
            "FROM instance i ORDER BY i.id").fetchall()]
    finally:
        conn.close()
    for r in rows:
        r["soul_len"] = len(r.get("soul") or "")
        r.pop("soul", None)   # 列表页不传全文，避免状态接口过大
    return rows


def instance_soul(name: str) -> str:
    conn = db(readonly=True)
    try:
        row = conn.execute("SELECT soul FROM instance WHERE name=?", (name,)).fetchone()
        return (row["soul"] or "") if row else ""
    finally:
        conn.close()


def instance_create(name: str, soul: str, note: str = "") -> dict:
    conn = db()
    try:
        row = conn.execute("SELECT id FROM instance WHERE name=?", (name,)).fetchone()
        if row:
            conn.execute("UPDATE instance SET soul=? WHERE name=?", (soul, name))
            conn.commit()
            return {"ok": True, "instance": name, "updated": True}
        conn.execute("INSERT INTO instance (name, ts, soul, note) VALUES (?,?,?,?)",
                     (name, time.strftime("%Y-%m-%dT%H:%M:%S+08:00"), soul, note))
        conn.execute("INSERT INTO layer2 (ts, turn, kind, text, instance) VALUES (?,?,?,?,?)",
                     (time.strftime("%Y-%m-%dT%H:%M:%S+08:00"), 0, "state",
                      f"新 agent 实例已创建: {name}", name))
        conn.commit()
        return {"ok": True, "instance": name, "created": True}
    finally:
        conn.close()


# ============ 工具定义：思维链写入（09-19 一步到位）============
# wire 格式依据 DSH 源码 llm-deepseek/src/types.ts:109
#   WireTool = { type:'function', function:{ name, description, parameters } }
# 语义：模型每轮通过调用此工具，把「一行一条」的思维链写进库——即写 jsonl。
# user 消息仍由程序自动记录；think 从此只由模型自己产生。
THINK_TOOL = {
    "type": "function",
    "function": {
        "name": "write_think",
        "description": (
            "把你想过的东西写进思维链库（每调用一次即写入若干条，一条一行）。"
            "这是你唯一的写入通道，也是你留给下一轮自己的记忆。"
            "回复久阳之前先调用它记录本轮思考；想了但没写下来的，下一轮的你将读不到。"
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "entries": {
                    "type": "array",
                    "description": "本轮要记录的思维链条目，按发生顺序排列。",
                    "items": {
                        "type": "object",
                        "properties": {
                            "type": {
                                "type": "string",
                                "enum": ["normal", "meta_new"],
                                "description": (
                                    "normal = 普通思维链（绝大多数情况）；"
                                    "meta_new = 用于声明一种新的思维链类型及其用法，"
                                    "此时必须同时填 meta_rule 三字段。"
                                ),
                            },
                            "text": {"type": "string", "description": "这一条的内容。"},
                            "digest": {"type": "string", "description": "更短的摘要标题，可选。"},
                            "importance": {
                                "type": "string",
                                "enum": ["high", "mid", "low"],
                                "description": "重要性标注，可选但建议填。",
                            },
                            "level": {"type": "integer", "description": "抽象层级，可选。"},
                            "refs": {
                                "type": "array",
                                "items": {"type": "string"},
                                "description": "显式引用别的思维链编号（如 T-0012），可选。只填你确实引用过的。",
                            },
                            "meta_rule": {
                                "type": "object",
                                "description": "仅 type=meta_new 时填。",
                                "properties": {
                                    "scene": {"type": "string", "description": "使用场景"},
                                    "trigger": {"type": "string", "description": "触发条件"},
                                    "distinct": {"type": "string", "description": "与其他类型的区别"},
                                },
                                "required": ["scene", "trigger", "distinct"],
                            },
                        },
                        "required": ["type", "text"],
                    },
                }
            },
            "required": ["entries"],
        },
    },
}
TOOLS = [THINK_TOOL]
TOOL_ROUND_LIMIT = 5


def execute_write_think(instance: str, turn: int, args: dict) -> tuple[str, int]:
    """执行 write_think。返回 (给模型看的回执, 实际写入条数)。"""
    entries = args.get("entries")
    if not isinstance(entries, list) or not entries:
        return ("错误：entries 必须是非空数组。请重新调用。", 0)
    conn = db()
    written, seqs = 0, []
    try:
        for i, e in enumerate(entries):
            if not isinstance(e, dict) or not e.get("text"):
                continue
            etype = e.get("type") or "normal"
            if etype not in ("normal", "meta_new"):
                etype = "normal"
            meta = e.get("meta_rule")
            meta_json = None
            if etype == "meta_new" and isinstance(meta, dict):
                if all(k in meta for k in ("scene", "trigger", "distinct")):
                    meta_json = json.dumps(meta, ensure_ascii=False)
                else:
                    return ("错误：meta_new 必须带 meta_rule 的 scene/trigger/distinct 三字段。", written)
            refs = e.get("refs")
            refs_json = json.dumps(refs, ensure_ascii=False) if isinstance(refs, list) and refs else None
            seq = f"T-{turn:04d}-{i + 1}"
            seqs.append(seq)
            conn.execute(
                "INSERT INTO think (seq, ts, turn, type, text, digest, importance, level, "
                "rel_refs, meta_rule, source, instance) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                (seq, time.strftime("%Y-%m-%dT%H:%M:%S+08:00"), turn, etype, e["text"],
                 e.get("digest"), e.get("importance"), e.get("level"),
                 refs_json, meta_json, "agent_tool", instance))
            written += 1
        conn.commit()
    finally:
        conn.close()
    if not written:
        return ("错误：没有任何有效条目（每条必须有 type 与 text）。请重新调用。", 0)
    return (f"已写入 {written} 条思维链，编号 {', '.join(seqs)}。", written)


def mask_key(k: str | None) -> str:
    if not k:
        return ""
    return k[:4] + "•" * max(0, len(k) - 8) + k[-4:] if len(k) > 8 else "•" * len(k)


# ============ 上下文组装器（系统核心）============
def branch_path(instance: str, node_id: int | None) -> set[int]:
    """返回从 node_id 回溯到根的祖先节点 id 集合（含自身）。

    节点由 user 消息构成，故该集合即「当前分支理应有历史的那些轮次」。
    node_id 为 None（尚无节点）时返回空集。
    """
    if not node_id:
        return set()
    conn = db(readonly=True)
    try:
        chain, cur = set(), node_id
        for _ in range(1000):          # 防环
            if cur is None or cur in chain:
                break
            row = conn.execute("SELECT parent_id FROM node WHERE id=? AND instance=?",
                               (cur, instance)).fetchone()
            if row is None:
                break
            chain.add(cur)
            cur = row["parent_id"]
        return chain
    finally:
        conn.close()


def build_context(instance: str, user_text: str,
                  current_node_id: int | None = None) -> tuple[list[dict], dict]:
    """五层拼接。所有查询按 instance 隔离。

    【连续性规则 · 久阳 2026-09-19 15:26 修订】
      · user 消息       —— **无视 fork，全局滚动**：所有分支的 user 输入都注入，
                           因为它们同属同一个久阳、同一条时间线。
      · assistant 回复   —— **按分支**：只注入当前分支节点理应拥有的历史回复，
                           不跨分支带别人的回答。
      · 思维链          —— **无视 fork，无条件连续**（readable 的全读）。

    实现方式：先按 context 全量（无视 fork）确定 user 序列与顺序，
    assistant 位置仅在其所属轮次位于当前分支路径上时才放入回复文本；
    其余位置留空 assistant 桩（保持 role 交替不破），把「已问过」与
    「本支我答过什么」两件事分开表达。
    """
    conn = db(readonly=True)
    try:
        l2 = [dict(r) for r in conn.execute(
            "SELECT kind, turn, text FROM layer2 WHERE instance=? ORDER BY id DESC LIMIT 20",
            (instance,)).fetchall()]
        recent_think = [dict(r) for r in conn.execute(
            "SELECT seq, turn, type, text FROM think WHERE instance=? ORDER BY id DESC LIMIT 50",
            (instance,)).fetchall()]
        hist = [dict(r) for r in conn.execute(
            "SELECT id, seq, turn, role, text FROM context WHERE instance=? ORDER BY id",
            (instance,)).fetchall()]
        l2.reverse()
        recent_think.reverse()
    finally:
        conn.close()

    # 当前分支路径（用于判定 assistant 是否属于本支）
    on_branch = branch_path(instance, current_node_id)

    def node_of(row: dict) -> int | None:
        seq = row.get("seq") or ""
        seg = seq.split("-")[1] if "-" in seq else ""
        return int(seg) if seg.isdigit() else None

    msgs: list[dict] = []
    parts: list[str] = []

    # 第0层 Soul —— 实例级，从 instance 表读（不再从全局 config）
    soul = instance_soul(instance)
    base_sys = (
        "你是「渡」。你的行为由以下 Soul 文本约束。输出必须是可被该文本解释的行为。\n\n"
        + (soul if soul else "（本实例未载入 Soul——可在左侧实例列表中编辑）")
        + "\n\n【本轮操作要求】\n"
        "回复之前，先用 write_think 工具把你本轮的思考写进思维链库"
        "（一条一行，按发生顺序）。这是你留给下一轮自己的唯一记忆通道——"
        "想了却没写下来的，下一轮的你将读不到。写完再给出正式回复。"
    )
    parts.append(f"第0层 Soul: {len(soul)} 字符（实例 {instance}）")

    # 第1层 留空占位
    parts.append("第1层 项目文档/中长期: 0 字符（本版留空）")

    # 第2层 状态标记（只追加）
    if l2:
        s2 = "\n".join(f"[{x['kind']}·t{x['turn']}] {x['text']}" for x in l2)
        base_sys += "\n\n【第二层 · 状态标记（只追加，不清理）】\n" + s2
    parts.append(f"第2层 状态标记: {len(l2)} 条")

    msgs.append({"role": "system", "content": base_sys})

    # 第3层 ② 最近思维链（无视 fork）
    if recent_think:
        s3 = "\n".join(f"[{x['seq']}·t{x['turn']}·{x['type']}] {x['text']}" for x in recent_think)
        msgs.append({"role": "system", "content": "【第三层 · 最近思维链】\n" + s3})
    parts.append(f"第3层 思维链: {len(recent_think)} 条（无视 fork，无条件连续）")

    # 第3层 ① 对话史：user 全局 / assistant 按分支
    cfg = load_cfg()
    include_history = bool(cfg.get("inject_history", True))
    n_user = n_asst = n_blank = 0
    if include_history and hist:
        for h in hist:
            txt = h.get("text") or ""
            if not txt:
                continue
            nid = node_of(h)
            # 本轮刚写入的行，稍后由末尾那条单独承载，跳过以免重复
            if h["role"] == "user" and nid is not None and h is hist[-1] and txt == user_text:
                continue
            if h["role"] == "user":
                msgs.append({"role": "user", "content": txt})       # 全局，无条件
                n_user += 1
            else:
                if current_node_id is None or (nid is not None and nid in on_branch):
                    msgs.append({"role": "assistant", "content": txt})
                    n_asst += 1
                else:
                    msgs.append({"role": "assistant",
                                 "content": "（此轮回复不在当前分支上）"})
                    n_blank += 1
        # 清理相邻重复 role，保证严格交替
        dedup: list[dict] = []
        for m in msgs:
            if dedup and dedup[-1]["role"] == m["role"] and m["role"] != "system":
                dedup[-1]["content"] += "\n\n" + m["content"]
            else:
                dedup.append(m)
        msgs = dedup
    parts.append(f"第3层 对话史: user {n_user} 条（全局） / assistant {n_asst} 条（本分支）"
                 + (f" / 占位 {n_blank} 条" if n_blank else "")
                 + ("" if include_history else "（已由配置关闭）"))

    msgs.append({"role": "user", "content": user_text})
    parts.append(f"第3层 本轮 user 消息: {len(user_text)} 字符")

    roles = [m["role"] for m in msgs]
    return msgs, {"layers": parts, "msg_count": len(msgs),
                  "roles": roles, "history_injected": include_history,
                  "user_rows": n_user, "asst_rows": n_asst, "asst_blank": n_blank,
                  "think_rows": len(recent_think),
                  "branch_nodes": sorted(on_branch)}


# ============ LLM 客户端（OpenAI 兼容 + function calling）============
def call_llm(messages: list[dict], tools: list[dict] | None = None) -> tuple[str, list | None, str | None]:
    """单次调用。返回 (正文, tool_calls 或 None, 错误)。"""
    cfg = load_cfg()
    key = cfg.get("api_key")
    if mock_active():
        return (f"【MOCK 回复】我收到了 {len(messages)} 条消息的拼接上下文。"
                f"最后一条 user 消息是：{messages[-1]['content'][:120]}", None, None)
    if not key:
        return "", None, "未配置 API key。请点「配置」填入。"
    body = {
        "model": cfg.get("model", DEFAULT_PROVIDER["model"]),
        "messages": messages,
        "max_tokens": int(cfg.get("max_tokens", DEFAULT_PROVIDER["max_tokens"])),
        "temperature": float(cfg.get("temperature", 0.7)),
    }
    # 思考模式：DSH 的 wire 格式是顶层 thinking 字段（types.ts:19），不在 extra_body
    thinking = cfg.get("thinking", DEFAULT_PROVIDER["thinking"])
    if thinking in ("enabled", "disabled"):
        body["thinking"] = {"type": thinking}
    if tools:
        body["tools"] = tools
    req_body = json.dumps(body).encode("utf-8")
    url = cfg.get("base_url", DEFAULT_PROVIDER["base_url"]).rstrip("/")
    # 用 http.client 而非 urllib.request（09-19 实测）：
    #   urllib 每次耗时约 4.7s（不知在等什么），且偶发在 ~4.6s 被对端重置
    #   http.client 同一请求 0.55s 稳定成功。差 8 倍，且后者不触发重置。
    import http.client
    import ssl as _ssl
    scheme, _, hostpart = url.partition("://")
    host, _, port_s = hostpart.partition("/")
    if ":" in host:
        host, _, p = host.partition(":")
        port = int(p)
    else:
        port = 443 if scheme == "https" else 80
    path = ("/" + port_s if port_s else "") + "/chat/completions"

    last = None
    for attempt in range(3):
        t0 = time.time()
        try:
            if scheme == "https":
                conn = http.client.HTTPSConnection(host, port, timeout=240,
                                                   context=_ssl.create_default_context())
            else:
                conn = http.client.HTTPConnection(host, port, timeout=240)
            conn.request("POST", path, body=req_body,
                         headers={"Content-Type": "application/json",
                                  "Authorization": f"Bearer {key}",
                                  "Content-Length": str(len(req_body))})
            resp = conn.getresponse()
            raw = resp.read().decode("utf-8", "replace")
            conn.close()
            if resp.status != 200:
                return "", None, f"API HTTP {resp.status}: {raw[:400]}"
            data = json.loads(raw)
            msg = data["choices"][0]["message"]
            return (msg.get("content") or ""), msg.get("tool_calls"), None
        except Exception as e:
            last = e
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
                continue
            return "", None, (f"API 调用失败（重试 {attempt + 1} 次后，"
                              f"末次耗时 {time.time()-t0:.1f}s）: {type(e).__name__}: {e}")
    return "", None, f"API 调用失败: {last}"


def run_tool_loop(instance: str, turn: int, messages: list[dict]) -> tuple[str, dict]:
    """工具循环：模型可多轮调用 write_think，最后返回正文。

    循环上限防死循环；参数解析失败作为工具回执回给模型，不崩。
    返回 (最终正文, 调试信息)。
    """
    dbg = {"tool_rounds": 0, "think_written": 0, "tool_names": [], "tool_errors": []}
    for _ in range(TOOL_ROUND_LIMIT):
        content, tool_calls, err = call_llm(messages, tools=TOOLS)
        if err:
            return "", {**dbg, "error": err}
        if not tool_calls:
            return content, dbg

        dbg["tool_rounds"] += 1
        # 纯工具调用轮：content 必须是空字符串，不能是 null（serialize.ts:215）
        messages.append({"role": "assistant", "content": content or "", "tool_calls": tool_calls})
        for tc in tool_calls:
            fn = (tc.get("function") or {})
            name = fn.get("name")
            dbg["tool_names"].append(name)
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except Exception as ex:
                result = f"错误：arguments 不是合法 JSON（{ex}）。请重新调用。"
                dbg["tool_errors"].append("bad_json")
            else:
                if name == "write_think":
                    result, n = execute_write_think(instance, turn, args)
                    dbg["think_written"] += n
                else:
                    result = f"错误：没有名为 {name} 的工具。"
                    dbg["tool_errors"].append("unknown_tool")
            messages.append({"role": "tool", "tool_call_id": tc.get("id"), "content": result})

    # 达到轮次上限仍未产出正文：再要一次纯文本
    content, _, err2 = call_llm(messages + [{
        "role": "user",
        "content": "已达工具调用轮次上限。请直接用文字回复，不要再调用工具。"}])
    return (content or ""), {**dbg, "hit_round_limit": True, "error": err2}


# ============ 状态快照 ============
def state(instance: str) -> dict:
    if not DB.exists():
        return {"error": "数据库不存在", "think": [], "layer2": [], "context": [], "nodes": []}
    conn = db(readonly=True)
    try:
        think = [dict(r) for r in conn.execute(
            "SELECT * FROM think WHERE instance=? ORDER BY id DESC LIMIT 100", (instance,))]
        layer2 = [dict(r) for r in conn.execute(
            "SELECT * FROM layer2 WHERE instance=? ORDER BY id DESC LIMIT 200", (instance,))]
        context = [dict(r) for r in conn.execute(
            "SELECT * FROM context WHERE instance=? ORDER BY id DESC LIMIT 100", (instance,))]
        nodes = [dict(r) for r in conn.execute(
            "SELECT * FROM node WHERE instance=? ORDER BY id", (instance,)).fetchall()]
        types = [dict(r) for r in conn.execute(
            "SELECT type, COUNT(*) c FROM think WHERE instance=? GROUP BY type", (instance,))]
    finally:
        conn.close()
    cfg = load_cfg()
    return {
        "instance": instance, "think": think, "layer2": layer2, "context": context,
        "nodes": nodes, "instances": instance_list(),
        "stats": {"think": len(think), "layer2": len(layer2),
                  "context": len(context), "nodes": len(nodes), "types": types},
        "config": {"base_url": cfg.get("base_url"), "model": cfg.get("model"),
                   "api_key_masked": mask_key(cfg.get("api_key")),
                   "has_key": bool(cfg.get("api_key")),
                   "soul_len": len(instance_soul(instance)),
                   "thinking": cfg.get("thinking", DEFAULT_PROVIDER["thinking"]),
                   "context_window": cfg.get("context_window", DEFAULT_PROVIDER["context_window"])},
        "mock": mock_active(),
    }


# ============ 一轮对话 ============
def chat(instance: str, user_text: str, preview_only: bool = False,
         parent_hint: int | None = None) -> dict:
    """parent_hint = 前端在分支树上选中的节点 id；None/0 表示沿用最新节点。

    【bug 修复 2026-09-19】预览（preview_only）曾与真实轮次共用代码路径，
    在 early-return 之前就已写入 node / context 并吃掉一个轮次号，导致：
      · 每点一次「预览」就永久留下一个 reply 为空的 open 节点
      · context 表里多出一条 role=user 的占位文本，与真实 user 消息无法区分
      · turn 计数器被推高，思维链编号出现空号（test 实例的 T-0002/T-0003 即此）
    现在预览是**纯读操作**：解析父节点与轮次后直接返回，不写任何一行。
    """
    # ---- 阶段一：只读解析（预览与真实轮次共用，均不写）----
    conn = db(readonly=True)
    try:
        if parent_hint:
            row = conn.execute("SELECT id FROM node WHERE id=? AND instance=?",
                               (parent_hint, instance)).fetchone()
            if row is None:
                return {"error": f"指定分支节点 #{parent_hint} 不存在"}
            parent_id = row["id"]
        else:
            parent = conn.execute(
                "SELECT id FROM node WHERE instance=? AND status='closed' ORDER BY id DESC LIMIT 1",
                (instance,)).fetchone()
            parent_id = parent["id"] if parent else None
        turn = (conn.execute("SELECT COALESCE(MAX(turn),0)+1 t FROM node WHERE instance=?",
                             (instance,)).fetchone()["t"])
    finally:
        conn.close()

    # ---- 预览：纯读，且与实际请求同一条拼装路径 ----
    # 先拼上下文（此刻本轮消息尚未落库，故对话史不含本轮，与 preview 完全一致）
    # current_node_id=parent_id：本轮将接在 parent_id 之后，
    # 故「本分支历史」= parent_id 回溯到根的路径。
    messages, dbg = build_context(instance, user_text, current_node_id=parent_id)
    dbg.update({"preview": bool(preview_only), "wrote": not preview_only,
                "parent_id": parent_id, "turn": turn})
    if preview_only:
        dbg["node_id"] = None
        return {"preview": True, "turn": turn, "parent_id": parent_id,
                "node_id": None, "context_preview": messages, "debug": dbg}

    # ---- 阶段二：真实轮次才写 ----
    ts = time.strftime("%Y-%m-%dT%H:%M:%S+08:00")
    conn = db()
    try:
        cur = conn.execute(
            "INSERT INTO node (parent_id, turn, ts, user_text, status, instance) "
            "VALUES (?,?,?,?,'open',?)", (parent_id, turn, ts, user_text, instance))
        node_id = cur.lastrowid
        conn.execute(
            "INSERT INTO context (seq, ts, turn, role, text, instance) VALUES (?,?,?,?,?,?)",
            (f"U-{node_id:04d}", ts, turn, "user", user_text, instance))
        conn.commit()
    finally:
        conn.close()

    dbg["node_id"] = node_id

    # think 不再由程序代写——模型通过 write_think 工具自己写（09-19）
    reply, tdbg = run_tool_loop(instance, turn, messages)
    dbg.update(tdbg)
    ts2 = time.strftime("%Y-%m-%dT%H:%M:%S+08:00")
    err = tdbg.get("error")

    conn = db()
    try:
        if err:
            conn.execute("UPDATE node SET status='closed', reply_text=? WHERE id=?",
                         (f"[错误] {err}", node_id))
            conn.commit()
            return {"node_id": node_id, "turn": turn, "reply": "", "error": err, "debug": dbg}

        conn.execute(
            "INSERT INTO context (seq, ts, turn, role, text, instance) VALUES (?,?,?,?,?,?)",
            (f"D-{node_id:04d}", ts2, turn, "du", reply, instance))
        conn.execute("UPDATE node SET status='closed', reply_text=? WHERE id=?", (reply, node_id))
        conn.commit()
    finally:
        conn.close()
    return {"node_id": node_id, "turn": turn, "reply": reply, "error": None, "debug": dbg}


def new_instance(name: str, soul: str = "") -> dict:
    """『新 agent 实例』：建实例并把 Soul 绑到该实例（实例级隔离）。"""
    return instance_create(name, soul)


# ============ 页面 ============
PAGE = r"""<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<title>渡 · 5080 Agent</title><style>
:root{--bg:#ffffff;--panel:#f7f8fa;--line:#e3e6ea;--line2:#eef0f3;--fg:#1f2328;
--dim:#6b7280;--accent:#2b6cf6;--accent-soft:#eaf1ff;--warn:#b45309;--ok:#15803d;
--bub-user:#2b6cf6;--bub-du:#f4f5f7;}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);
font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif;
height:100vh;display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:6px;padding:10px 18px;border-bottom:1px solid var(--line);
background:#fff;flex-wrap:wrap}
h1{font-size:15px;margin:0 14px 0 0;font-weight:600;letter-spacing:.01em}
.tab{padding:6px 15px;border:none;background:transparent;color:var(--dim);border-radius:8px;
cursor:pointer;font-size:13.5px;transition:background .12s}
.tab:hover{background:var(--panel)}
.tab.on{background:var(--accent-soft);color:var(--accent);font-weight:600}
.spacer{flex:1}
.pill{font-size:11.5px;color:var(--dim);border:1px solid var(--line);padding:3px 10px;
border-radius:12px;background:#fff}
.pill.ok{color:var(--ok);border-color:#bbf7d0;background:#f0fdf4}
.pill.warn{color:var(--warn);border-color:#fed7aa;background:#fffbeb}
main{flex:1;overflow:hidden;position:relative}
.view{position:absolute;inset:0;overflow-y:auto;padding:16px;display:none}
.view.on{display:block}
.grid{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:14px;height:100%}
.col{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 14px;
overflow-y:auto}
.col h2{font-size:11.5px;color:var(--dim);letter-spacing:.06em;margin:0 0 10px;font-weight:600}
.item{border-left:2px solid var(--line);padding:6px 0 6px 10px;margin-bottom:8px;font-size:13px}
.item:hover{border-left-color:var(--accent)}
.meta{font-size:11px;color:var(--dim);margin-bottom:3px;display:flex;gap:7px;flex-wrap:wrap}
.txt{white-space:pre-wrap;word-break:break-word}
.tag{font-size:10px;padding:1px 7px;border-radius:9px;border:1px solid var(--line);
color:var(--dim);background:#fff}
.tag.normal{border-color:#c7d9fb;color:#2b6cf6;background:#eaf1ff}
.tag.meta_new{border-color:#fed7aa;color:var(--warn);background:#fffbeb}
.tag.user{border-color:#bbf7d0;color:var(--ok);background:#f0fdf4}
.tag.du{border-color:#ddd6fe;color:#6d28d9;background:#f5f3ff}
.empty{color:var(--dim);font-size:12.5px;font-style:italic}
/* 聊天层：左侧实例栏 + 右侧对话 */
#chatWrap{display:grid;grid-template-columns:230px 1fr;gap:20px;height:100%;
max-width:1100px;margin:0 auto}
#side{display:flex;flex-direction:column;gap:10px;overflow-y:auto;padding-right:4px}
#sideNew{width:100%;background:var(--accent);color:#fff;border:none;border-radius:10px;
padding:11px 12px;font-size:13.5px;font-weight:600;cursor:pointer}
#sideNew:hover{background:#1f5be0}
#sideList{display:flex;flex-direction:column;gap:4px}
.inst{padding:9px 11px;border-radius:9px;cursor:pointer;border:1px solid transparent;
transition:background .12s}
.inst:hover{background:var(--panel)}
.inst.on{background:var(--accent-soft);border-color:#c7d9fb}
.inst .nm{font-size:13.5px;font-weight:600;display:flex;justify-content:space-between;
align-items:center;gap:6px}
.inst .st{font-size:11px;color:var(--dim);margin-top:3px}
.inst .edit{font-size:11px;color:var(--accent);cursor:pointer;opacity:0;transition:opacity .12s}
.inst:hover .edit{opacity:1}
#chatMain{display:flex;flex-direction:column;height:100%;min-width:0}
#branchHint{margin-bottom:10px;padding:8px 12px;border-radius:9px;font-size:12.5px;
background:#fffbeb;border:1px solid #fed7aa;color:#b45309;display:flex;
justify-content:space-between;align-items:center;gap:10px}
#branchHint b{font-weight:600}
#branchHint .x{cursor:pointer;text-decoration:underline;font-size:12px}
#msgs{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:16px;padding:6px 0 16px}
.msg{display:flex;flex-direction:column;gap:5px}
.msg .who{font-size:11.5px;color:var(--dim);font-weight:600}
.msg.user{align-items:flex-end}
.msg.user .bub{background:var(--bub-user);color:#fff;border-radius:14px 14px 4px 14px}
.msg.du .bub{background:var(--bub-du);border-radius:14px 14px 14px 4px}
.bub{padding:10px 14px;white-space:pre-wrap;word-break:break-word;font-size:14px;
max-width:88%;line-height:1.62}
.msg.du .bub{max-width:100%}
#composer{display:flex;gap:9px;padding-top:12px;border-top:1px solid var(--line);align-items:flex-end}
textarea{flex:1;background:#fff;border:1px solid var(--line);border-radius:12px;color:var(--fg);
padding:11px 13px;font:inherit;resize:none;height:56px;outline:none;transition:border .12s}
textarea:focus{border-color:var(--accent)}
button.go{background:var(--accent);color:#fff;border:none;border-radius:12px;padding:0 22px;
height:56px;font-weight:600;cursor:pointer;font-size:14px}
button.go:hover{background:#1f5be0}button.go:disabled{opacity:.45;cursor:default}
button.sec{background:#fff;border:1px solid var(--line);color:var(--fg);border-radius:10px;
padding:8px 14px;cursor:pointer;font-size:13px;height:56px}
button.sec:hover{background:var(--panel)}
/* fork tree */
#tree{font-family:Consolas,"Cascadia Mono",monospace;font-size:13px;line-height:1.95}
.node{display:flex;gap:9px;align-items:baseline;padding:4px 8px;border-radius:7px;cursor:pointer;
transition:background .12s}
.node:hover{background:var(--accent-soft)}
.node.sel{background:var(--accent-soft);box-shadow:inset 0 0 0 1px #c7d9fb}
.node .dot{color:#c3c8d0;font-size:11px}
.node.sel .dot{color:var(--accent)}
.node .txt2{color:var(--fg);font-weight:600}
.node .sub{color:var(--dim);font-size:11.5px;font-family:inherit}
.node .badge{font-size:10px;padding:1px 6px;border-radius:8px;background:var(--accent);
color:#fff;margin-left:4px}
dialog{background:#fff;color:var(--fg);border:1px solid var(--line);border-radius:14px;
padding:22px;width:560px;max-width:92vw;box-shadow:0 18px 50px #0002}
dialog::backdrop{background:#0f111533}
input,select{width:100%;background:#fff;border:1px solid var(--line);border-radius:9px;
color:var(--fg);padding:9px 11px;font:inherit;margin:5px 0 12px;outline:none}
input:focus,textarea:focus{border-color:var(--accent)}
label{font-size:12.5px;color:var(--dim);font-weight:600}
pre{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px;
overflow-x:auto;font-size:12px;max-height:340px;line-height:1.55}
h3{margin:0 0 14px;font-size:15px}
</style></head><body>
<header>
  <h1>渡 · 5080 Agent</h1>
  <button class="tab on" data-v="obs">观测</button>
  <button class="tab" data-v="chat">聊天</button>
  <button class="tab" data-v="tree">分支树</button>
  <div class="spacer"></div>
  <span class="pill" id="pInst">实例 —</span>
  <span class="pill" id="pKey">key 未配置</span>
  <span class="pill" id="pMock" style="display:none">MOCK</span>
</header>
<main>
  <!-- 观测层 -->
  <div class="view on" id="v-obs"><div class="grid">
    <div class="col"><h2>第三层 · 思维链（滚动 100）</h2><div id="obs-think"></div></div>
    <div class="col"><h2>第二层 · 状态标记（只追加）</h2><div id="obs-l2"></div></div>
    <div class="col"><h2>对话进程 · user / 说</h2><div id="obs-ctx"></div></div>
  </div></div>
  <!-- 聊天层 -->
  <div class="view" id="v-chat"><div id="chatWrap">
    <div id="side">
      <button id="sideNew">+ 新 agent 实例</button>
      <div id="sideList"></div>
    </div>
    <div id="chatMain">
      <div id="branchHint" style="display:none"></div>
      <div id="msgs"></div>
      <div id="composer">
        <textarea id="inp" placeholder="输入消息…（Enter 发送，Shift+Enter 换行）"></textarea>
        <button class="go" id="send">发送</button>
        <button class="sec" id="cfgBtn">配置</button>
      </div>
    </div>
  </div></div>
  <!-- 分支层 -->
  <div class="view" id="v-tree">
    <div class="col" style="height:100%">
      <h2>当前 agent 实例 · fork tree（节点 = 一个问答来回）</h2>
      <div id="tree"></div>
      <div style="margin-top:16px;border-top:1px solid var(--line);padding-top:14px">
        <h2 style="margin-bottom:8px">下一轮实际请求预览 · 实时 · 完整</h2>
        <div id="prevMeta" class="sub" style="font-size:12px;color:var(--dim)"></div>
        <div id="prevLayers" style="font-size:12px;margin:8px 0;color:var(--dim)"></div>
        <div id="prevMsgs"></div>
      </div>
    </div>
  </div>
</main>
<dialog id="dlg"><h3>配置</h3>
  <label>Base URL</label><input id="cUrl">
  <label>Model</label><input id="cModel">
  <label>思考模式</label>
  <select id="cThink"><option value="disabled">关闭（disabled）</option>
    <option value="enabled">开启（enabled）</option></select>
  <label>上下文窗口声明（[1M] = 1000000）</label><input id="cCtx" type="number">
  <label>API Key（仅存本地，不回显完整值）</label><input id="cKey" type="password" placeholder="sk-...">
  <div style="margin-top:16px;display:flex;gap:9px;justify-content:flex-end">
    <button class="sec" id="dlgCancel" style="height:auto;padding:9px 18px">取消</button>
    <button class="go" id="dlgSave" style="height:auto;padding:9px 22px">保存</button>
  </div>
</dialog>

<!-- 新建 / 编辑实例：Soul 在此粘贴 -->
<dialog id="ndlg"><h3 id="nTitle">新建 agent 实例</h3>
  <label>实例名称</label><input id="nName" placeholder="例如 du-2">
  <label>Soul 文本（第 0 层 · 该实例专用）</label>
  <textarea id="nSoul" style="height:240px;background:#fff;border:1px solid var(--line);
  border-radius:9px;color:var(--fg);padding:11px;width:100%;font:inherit;resize:vertical"
  placeholder="把 Soul 全文粘贴到这里…"></textarea>
  <div style="margin-top:16px;display:flex;gap:9px;justify-content:flex-end">
    <button class="sec" id="nCancel" style="height:auto;padding:9px 18px">取消</button>
    <button class="go" id="nSave" style="height:auto;padding:9px 22px">创建</button>
  </div>
</dialog>
<script>
const $=s=>document.querySelector(s);
const esc=s=>(s??"").toString().replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
let INSTANCE = localStorage.getItem("du_instance") || "default";
let SEL_NODE = null;      // 选中的分支节点（null = 跟随最新）
const PREVIEW_TEXT = "（下一轮你会在此输入的消息）";   // 预览占位，不落库
let ST = null;

document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{
  document.querySelectorAll(".tab").forEach(x=>x.classList.remove("on"));
  document.querySelectorAll(".view").forEach(x=>x.classList.remove("on"));
  b.classList.add("on"); $("#v-"+b.dataset.v).classList.add("on");
  if(b.dataset.v==="tree") refreshPreview();   // 切到分支页立即算一次
});

function item(meta,tag,cls,text){return `<div class="item"><div class="meta">${meta}
 ${tag?`<span class="tag ${cls||''}">${esc(tag)}</span>`:""}</div><div class="txt">${esc(text)}</div></div>`;}

// 从选中节点回溯到根的路径 → 决定聊天层显示哪些轮次
function visibleNodeIds(nodes){
  if(SEL_NODE===null) return null;               // null = 全部（跟随最新）
  const byId={}; nodes.forEach(n=>byId[n.id]=n);
  const chain=[]; let cur=byId[SEL_NODE];
  while(cur){ chain.push(cur.id); cur = cur.parent_id ? byId[cur.parent_id] : null; }
  return chain;
}

async function refresh(){
  const d = await (await fetch("/api/state?instance="+encodeURIComponent(INSTANCE))).json();
  ST = d;
  if(d.error){$("#pInst").textContent="错误: "+d.error;return;}
  $("#pInst").textContent = "实例 " + d.instance;

  // ---- 左侧实例栏 ----
  $("#sideList").innerHTML = (d.instances||[]).map(i=>
    `<div class="inst ${i.name===d.instance?'on':''}" data-n="${esc(i.name)}">
       <div class="nm"><span>${esc(i.name)}</span>
         <span class="edit" data-edit="${esc(i.name)}">Soul</span></div>
       <div class="st">${i.think_n} 链 · ${i.node_n} 节点 · Soul ${i.soul_len}</div>
     </div>`).join("") || `<div class="empty">还没有实例</div>`;
  document.querySelectorAll(".inst").forEach(el=>el.onclick=e=>{
    if(e.target.dataset.edit){ openInst(e.target.dataset.edit); return; }
    INSTANCE = el.dataset.n; localStorage.setItem("du_instance", INSTANCE);
    SEL_NODE = null; refresh();
  });
  $("#pKey").textContent = d.config.has_key
    ? ("key "+d.config.api_key_masked+" · "+d.config.model+" · 思考"+(d.config.thinking==="disabled"?"关":"开"))
    : "key 未配置（切 MOCK）";
  $("#pKey").className = "pill " + (d.config.has_key?"ok":"warn");
  $("#pMock").style.display = d.mock ? "" : "none";

  $("#obs-think").innerHTML = d.think.length ? d.think.map(x=>
    item(`${esc(x.seq||"")} · t${x.turn??"-"} · ${esc((x.ts||"").slice(11,19))}`,x.type,x.type,x.text)).join("")
    : `<div class="empty">空。发起一轮对话后这里会实时长出内容。</div>`;
  $("#obs-l2").innerHTML = d.layer2.length ? d.layer2.map(x=>
    item(`${esc(x.kind)} · t${x.turn??"-"} · ref=${x.ref_id??"-"}`,"","",x.text)).join("")
    : `<div class="empty">空。它只追加、永不清理。</div>`;
  $("#obs-ctx").innerHTML = d.context.length ? d.context.map(x=>
    item(`#${x.id} · t${x.turn??"-"} · ${esc((x.ts||"").slice(11,19))}`,
    (x.marker?x.marker+" ":"")+(x.role||""), x.role, x.text)).join("")
    : `<div class="empty">空。</div>`;

  // ---- 聊天：按选中分支过滤 ----
  const vis = visibleNodeIds(d.nodes);
  const msgs = d.context.slice().reverse().filter(x=>{
    if(vis===null) return true;
    const m = /^([UD])-(\d+)$/.exec(x.seq||"");
    return m ? vis.includes(parseInt(m[2],10)) : false;
  });
  $("#msgs").innerHTML = msgs.map(x=>
    `<div class="msg ${x.role==='user'?'user':'du'}">
       <div class="who">${x.role==='user'?'你':'渡'}</div>
       <div class="bub">${esc(x.text)}</div></div>`).join("")
    || `<div class="empty">还没有对话。点「配置」填 key 与 Soul，然后开始。</div>`;
  $("#msgs").scrollTop = $("#msgs").scrollHeight;

  // ---- fork tree：可点击选择分支 ----
  const byParent={}; d.nodes.forEach(n=>{(byParent[n.parent_id??"root"] ||= []).push(n)});
  const newest = d.nodes.length? d.nodes[d.nodes.length-1].id : null;
  const active = SEL_NODE===null ? newest : SEL_NODE;
  let out="";
  (function walk(pid,depth){
    (byParent[pid]||[]).forEach(n=>{
      const sel = n.id===active;
      out += `<div class="node ${sel?'sel':''}" data-id="${n.id}">
        <span style="color:var(--line)">${"│&nbsp;&nbsp;".repeat(depth)}</span>
        <span class="dot">●</span>
        <span class="txt2">#${n.id}</span>
        <span class="sub">t${n.turn} · ${esc((n.user_text||"").slice(0,58))}</span>
        ${n.id===newest?'<span class="badge">最新</span>':''}</div>`;
      walk(n.id,depth+1);
    });
  })("root",0);
  $("#tree").innerHTML = (out || `<div class="empty">还没有节点。每发一条消息，这里长出一次分叉。</div>`)
    + (SEL_NODE!==null ? `<div style="margin-top:12px;display:flex;gap:8px;align-items:center">
        <span class="sub" style="font-size:12px">已选中 <b>#${SEL_NODE}</b>，下一条消息将从该节点分叉</span>
        <button class="sec" id="clearSel" style="height:auto;padding:5px 12px">取消选择</button></div>` : "");
  document.querySelectorAll(".node").forEach(el=>el.onclick=()=>{
    SEL_NODE = parseInt(el.dataset.id,10); refresh();
  });
  const cs=$("#clearSel"); if(cs) cs.onclick=()=>{SEL_NODE=null; refresh();};

  // 聊天页可见的分叉提示：选定分支后必须一眼可见，否则消息为何不接在最新节点上无从判断
  const bh = $("#branchHint");
  if(SEL_NODE!==null){
    bh.style.display="";
    bh.innerHTML = `<span>下一条消息将从节点 <b>#${SEL_NODE}</b> 分叉（不是接在最新节点上）</span>
                    <span class="x" id="bhClear">取消选择</span>`;
    $("#bhClear").onclick=()=>{SEL_NODE=null; refresh();};
  } else {
    bh.style.display="none"; bh.innerHTML="";
  }

  // 实时预览：随当前分支与思维链状态自动重算
  if($("#v-tree").classList.contains("on")) refreshPreview();
}

// ---- 新建 / 编辑实例 ----
function openNew(){
  $("#nTitle").textContent = "新建 agent 实例";
  $("#nName").value = "inst-" + Date.now().toString().slice(-6);
  $("#nName").disabled = false;
  $("#nSoul").value = "";
  $("#nSave").textContent = "创建";
  $("#ndlg").showModal();
}
async function openInst(name){
  const d = await (await fetch("/api/instance-soul",{method:"POST",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({instance:name})})).json();
  $("#nTitle").textContent = "编辑实例：" + name;
  $("#nName").value = name;
  $("#nName").disabled = true;
  $("#nSoul").value = d.soul || "";
  $("#nSave").textContent = "保存";
  $("#ndlg").showModal();
}
$("#sideNew").onclick = openNew;
$("#nCancel").onclick = ()=>$("#ndlg").close();
$("#nSave").onclick = async ()=>{
  const name = $("#nName").value.trim();
  if(!name){ alert("请填实例名"); return; }
  await fetch("/api/new-instance",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({instance:name, soul:$("#nSoul").value})});
  $("#ndlg").close();
  INSTANCE = name; localStorage.setItem("du_instance", name); SEL_NODE = null;
  refresh();
};

$("#send").onclick = async ()=>{
  const t=$("#inp").value.trim(); if(!t) return;
  $("#inp").value=""; $("#send").disabled=true;
  const d=await (await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({instance:INSTANCE,text:t,parent_id:SEL_NODE})})).json();
  $("#send").disabled=false;
  if(d.error) alert("错误："+d.error); else if(d.debug) SEL_NODE=null;
  refresh();
};
$("#inp").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("#send").click();}};

$("#newInst") && ($("#newInst").onclick=openNew);

$("#cfgBtn").onclick=async()=>{
  const d=await (await fetch("/api/config")).json();
  $("#cUrl").value=d.base_url||""; $("#cModel").value=d.model||"";
  $("#cThink").value=d.thinking||"disabled";
  $("#cCtx").value=d.context_window||1000000;
  $("#cKey").value=""; $("#cKey").placeholder=d.has_key?("已保存 "+d.api_key_masked+"（留空则不修改）"):"sk-...";
  $("#dlg").showModal();
};
$("#dlgCancel").onclick=()=>$("#dlg").close();
$("#dlgSave").onclick=async()=>{
  await fetch("/api/config",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({base_url:$("#cUrl").value,model:$("#cModel").value,
      thinking:$("#cThink").value,context_window:parseInt($("#cCtx").value,10)||1000000,
      api_key:$("#cKey").value})});
  $("#dlg").close(); refresh();
};

$("#prevBtn") && ($("#prevBtn").onclick=()=>refreshPreview());

// 实时预览：跟随当前选中分支自动重算，完整显示，不截断
async function refreshPreview(){
  const d = await (await fetch("/api/preview",{method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({instance:INSTANCE, text: PREVIEW_TEXT, parent_id: SEL_NODE})})).json();
  if(d.error){ $("#prevMeta").textContent = "预览失败：" + d.error; return; }
  const g = d.debug || {};
  $("#prevMeta").innerHTML =
    `本轮将作为节点 <b>#${d.parent_id ?? "（根）"}</b> 的子节点 · 轮次 t${d.turn} · `
    + `共 <b>${g.msg_count}</b> 条消息 · 已落盘：${g.wrote ? "是" : "否（预览不写）"}`;
  $("#prevLayers").innerHTML = (g.layers||[]).map(x=>`· ${esc(x)}`).join("<br>")
    + `<br>· role 序列：${esc((g.roles||[]).join(" → "))}`;
  $("#prevMsgs").innerHTML = (d.context_preview||[]).map((m,i)=>
    `<div class="item"><div class="meta"><span class="tag ${m.role==='assistant'?'du':(m.role==='system'?'meta_new':'user')}">`
    + `${i} · ${esc(m.role)}</span><span>${(m.content||"").length} 字符</span></div>`
    + `<div class="txt">${esc(m.content)}</div></div>`).join("");
}

refresh(); setInterval(refresh,3000);
</script></body></html>"""


class H(BaseHTTPRequestHandler):
    def _j(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/":
            b = PAGE.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)
        elif u.path == "/api/state":
            inst = (u.query.split("instance=")[1] if "instance=" in u.query else "default")
            self._j(200, state(inst))
        elif u.path == "/api/config":
            c = load_cfg()
            self._j(200, {"base_url": c.get("base_url"), "model": c.get("model"),
                          "has_key": bool(c.get("api_key")),
                          "api_key_masked": mask_key(c.get("api_key")),
                          "thinking": c.get("thinking", DEFAULT_PROVIDER["thinking"]),
                          "context_window": c.get("context_window", DEFAULT_PROVIDER["context_window"]),
                          "soul": c.get("soul", "")})
        else:
            self.send_response(404); self.end_headers()

    def do_POST(self):
        p = urlparse(self.path).path
        b = self._body()
        try:
            if p == "/api/chat":
                self._j(200, chat(b.get("instance", "default"), b.get("text", ""),
                                  parent_hint=b.get("parent_id")))
            elif p == "/api/preview":
                self._j(200, chat(b.get("instance", "default"), b.get("text", ""),
                                  preview_only=True, parent_hint=b.get("parent_id")))
            elif p == "/api/new-instance":
                self._j(200, new_instance(b.get("instance", "default"), b.get("soul", "")))
            elif p == "/api/instance-soul":
                self._j(200, {"instance": b.get("instance"), "soul": instance_soul(b.get("instance", "default"))})
            elif p == "/api/instance-update":
                self._j(200, instance_create(b.get("instance", ""), b.get("soul", "")))
            elif p == "/api/config":
                save_cfg(b)
                self._j(200, {"ok": True})
            else:
                self.send_response(404); self.end_headers()
        except Exception as e:
            self._j(500, {"error": f"{type(e).__name__}: {e}"})

    def log_message(self, *a):
        pass


def main() -> int:
    port = DEFAULT_PORT
    for a in sys.argv[1:]:
        if a.isdigit():
            port = int(a)
    ensure_schema()
    print(f"[app] 5080 Agent 已启动: http://127.0.0.1:{port}")
    print(f"[app] 库: {DB.name} | 配置: {CFG.name} | mock={mock_active()}")
    HTTPServer(("127.0.0.1", port), H).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
