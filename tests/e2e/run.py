"""一個指令跑全部的瀏覽器測試：python tests/e2e/run.py [測試名稱 ...]

它會：
1. 建置 dist/（e2e_sync_guard 要用）
2. 開網站（http://localhost:8031，直接讀專案資料夾）和 dist（http://127.0.0.1:8033）
3. 開 Firebase 模擬器（登入 9099、資料庫 8089），規則用 firestore.rules，管理者換成 admin@test.dev
4. 每個測試需要的話，先開假的後端（AI 8790、推播 8791；不會真的呼叫 Gemini 或送推播）
5. 依序跑，最後列出哪些沒過；開過的程式都會關掉

需要：Python 套件 playwright、Pillow、fastapi 等（ai/requirements.txt）、Google Chrome、Node.js、Java 21
"""
import hashlib
import hmac
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = HERE / "out"
EMU = HERE / "emu"
FIREBASE_TOOLS = "firebase-tools@13.35.1"
LIMIT_TEST_KEY = "test-secret"  # emu_limits.py 用的推播私鑰（假的）

# 需要假後端的測試
NEEDS = {
    "ai_server.py": {"e2e_ai", "e2e_aiok", "e2e_body", "e2e_import", "e2e_wake"},
    "push_server.py": {"e2e_auto", "e2e_frpush", "e2e_push", "e2e_push_test"},
}
# 不是 e2e_ 開頭、但也要跑的
EXTRA = {"emu_limits": [sys.executable, "emu_limits.py", "run"]}


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", port)) == 0


def wait_port(port: int, timeout: float) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        if port_open(port):
            return True
        time.sleep(0.5)
    return False


def stop(p: subprocess.Popen):
    if p.poll() is not None:
        return
    if os.name == "nt":  # 模擬器會再開 java，要連子程式一起關
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    else:
        p.terminate()
    try:
        p.wait(10)
    except subprocess.TimeoutExpired:
        p.kill()


def emulator_rules():
    """正式的規則：管理者換成測試帳號、AI 次數那一串換成假鑰匙的指紋"""
    key = hmac.new(LIMIT_TEST_KEY.encode(), b"fit-app limits v1", hashlib.sha256).hexdigest()
    s = (ROOT / "firestore.rules").read_text(encoding="utf-8").replace("__ADMIN_EMAIL__", "admin@test.dev")
    s = re.sub(r"hashing\.sha256\(k\)\.toHexString\(\)\.lower\(\) == '[0-9a-f]{64}'",
               f"hashing.sha256(k).toHexString().lower() == '{hashlib.sha256(key.encode()).hexdigest()}'", s)
    EMU.mkdir(exist_ok=True)
    (EMU / "firestore.rules").write_text(s, encoding="utf-8")
    (EMU / "firebase.json").write_text(
        '{ "firestore": { "rules": "firestore.rules" },\n'
        '  "emulators": { "auth": { "port": 9099 }, "firestore": { "port": 8089 }, "ui": { "enabled": false }, "singleProjectMode": true } }\n',
        encoding="utf-8")


def passed(code: int, text: str) -> bool:
    if code != 0 or "Traceback" in text or re.search(r"^FAIL\b", text, re.M):
        return False
    m = re.findall(r"FAILS:? (\[.*\])", text)
    return not m or m[-1] == "[]"


def main():
    names = sys.argv[1:] or sorted([p.stem for p in HERE.glob("e2e_*.py")] + list(EXTRA))
    OUT.mkdir(exist_ok=True)
    procs = []
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    try:
        subprocess.run([sys.executable, str(ROOT / "build.py")], check=True, capture_output=True)
        for port, folder in ((8031, ROOT), (8033, ROOT / "dist")):
            if port_open(port):
                print(f"port {port} is already in use: using what's there")
                continue
            bind = ["--bind", "127.0.0.1"] if port == 8033 else []
            procs.append(subprocess.Popen([sys.executable, "-m", "http.server", str(port), *bind, "--directory", str(folder)],
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        emulator_rules()
        fresh = False
        if not port_open(8089):
            npx = "npx.cmd" if os.name == "nt" else "npx"
            log = open(OUT / "emulator.log", "w", encoding="utf-8")
            fresh = True
            procs.append(subprocess.Popen([npx, "-y", FIREBASE_TOOLS, "emulators:start", "--project", "demo-gymlog", "--only", "auth,firestore"],
                                          cwd=EMU, stdout=log, stderr=subprocess.STDOUT))
        # 模擬器開機時會先試著佔一下連接埠再放掉，光看埠有沒有開會太早開始；等它自己說好了
        end = time.time() + 180
        while fresh and "All emulators ready" not in (OUT / "emulator.log").read_text(encoding="utf-8", errors="replace") and time.time() < end:
            time.sleep(0.5)
        if not (wait_port(8089, 180) and wait_port(9099, 30) and wait_port(8031, 10)):
            sys.exit("emulators or web server did not start; see tests/e2e/out/emulator.log")

        results = []
        for name in names:
            server = next((s for s, ts in NEEDS.items() if name in ts), None)
            sp = None
            if server:
                port = 8790 if server == "ai_server.py" else 8791
                sp = subprocess.Popen([sys.executable, server], cwd=HERE, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                wait_port(port, 20)
            cmd = EXTRA.get(name) or [sys.executable, f"{name}.py", str(OUT / name)]
            t = time.time()
            try:
                r = subprocess.run(cmd, cwd=HERE, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=400)
                code, text = r.returncode, r.stdout + r.stderr
            except subprocess.TimeoutExpired as e:
                code, text = -1, f"TIMEOUT\n{e.stdout or ''}"
            finally:
                if sp:
                    stop(sp)
            (OUT / f"{name}.log").write_text(text, encoding="utf-8")
            ok = passed(code, text)
            results.append((name, ok))
            print(f"{'ok  ' if ok else 'FAIL'} {name} ({time.time() - t:.0f}s)", flush=True)
        bad = [n for n, ok in results if not ok]
        print(f"\n{len(results) - len(bad)}/{len(results)} passed" + (f"; failed: {' '.join(bad)} (logs in tests/e2e/out/)" if bad else ""))
        sys.exit(1 if bad else 0)
    finally:
        for p in reversed(procs):
            stop(p)


if __name__ == "__main__":
    main()
