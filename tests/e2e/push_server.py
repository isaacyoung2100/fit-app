"""本機跑 ai/app.py 測推播：送出去改成寫進 push_calls.log；休息最多等 3 秒；讀 Firestore 模擬器"""
import os, sys, json
os.environ["FIREBASE_AUTH_EMULATOR_HOST"] = "127.0.0.1:9099"
os.environ["FIRESTORE_EMULATOR_HOST"] = "127.0.0.1:8089"
os.environ["FIREBASE_PROJECT"] = "demo-gymlog"
os.environ["VAPID_PRIVATE_KEY"] = "test"
os.environ["ALLOWED_EMAILS"] = "me@test.dev"
os.environ["REST_MAX_WAIT"] = "3"
sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[2] / "ai"))
import app as server
def fake_send(sub, payload, topic='rest'):
    open("push_calls.log", "a", encoding="utf-8").write(json.dumps({"endpoint": sub.endpoint, "topic": topic, **payload}, ensure_ascii=False) + "\n")
    return 201
server.send_push = fake_send
import uvicorn
uvicorn.run(server.app, host="127.0.0.1", port=8791, log_level="warning")
