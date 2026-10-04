# -*- coding: utf-8 -*-
"""P0 实验启动器：从 DSH 凭据里取 key（只在内存与子进程环境里传递，不落盘、不打印），
然后拉起 node 跑实验。
用法：python run.py e1-bare.mjs
"""
import os, re, sys, subprocess, pathlib, io

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

CRED = pathlib.Path(os.environ["USERPROFILE"]) / ".dsh" / ".credentials.yaml"
NODE = pathlib.Path(os.environ["USERPROFILE"]) / ".dsh" / "dsh-runtimes" / "dsh-primary-runtime" / "dependencies" / "node" / "bin" / "node.exe"
if not NODE.exists():
    NODE = pathlib.Path("node")

def read_key(name: str) -> str | None:
    if not CRED.exists():
        return None
    txt = CRED.read_text(encoding="utf-8", errors="replace")
    # refs: 段里的 "  NAME: value" 形式
    m = re.search(r"^\s{2}%s:\s*(\S+)\s*$" % re.escape(name), txt, re.M)
    return m.group(1) if m else None

key = read_key("DEEPSEEK_API_KEY")
if not key:
    print("未能在凭据文件中找到 DEEPSEEK_API_KEY")
    sys.exit(2)
print("凭据已载入（长度 %d，不打印内容）" % len(key))

script = sys.argv[1] if len(sys.argv) > 1 else "e1-bare.mjs"
here = pathlib.Path(__file__).parent

env = dict(os.environ)
env["DEEPSEEK_API_KEY"] = key
env["DU_OUT"] = str(here / "_out")
env.setdefault("DU_MODEL", "deepseek-v4-flash")

print("node =", NODE)
print("script =", script)
r = subprocess.run([str(NODE), str(here / script)], cwd=str(here), env=env)
print("exit =", r.returncode)
