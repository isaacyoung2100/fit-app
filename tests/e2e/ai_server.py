"""本機跑 ai/app.py：Gemini 換成假的，登入用 Firebase 模擬器"""
import os, sys, json, time
os.environ["FIREBASE_AUTH_EMULATOR_HOST"] = "127.0.0.1:9099"
os.environ["FIREBASE_PROJECT"] = "demo-gymlog"
os.environ["GEMINI_API_KEY"] = "fake"
os.environ["ALLOWED_EMAILS"] = "her@test.dev,me@test.dev"
sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[2] / "ai"))
import app as server
MODE = {"v": "ok"}
def fake(jpeg, hint, lang="zh"):
    open("ai_calls.log", "a", encoding="utf-8").write(json.dumps({"n": len(jpeg), "hint": hint, "lang": lang, "jpeg": jpeg[:2] == b"\xff\xd8"}, ensure_ascii=False) + "\n")
    mode = open("ai_mode.txt").read().strip() if os.path.exists("ai_mode.txt") else "ok"
    if mode == "quota": raise server.Quota()
    if mode == "slow": time.sleep(2)
    return server.Estimate(name="總匯三明治", note="一份約三片吐司", items=[server.Item(name="吐司 3 片", g=90, kcal=240, p=8, c=44, f=3, s=4), server.Item(name="火腿蛋", g=80, kcal=272.4, p=14.53, c=4, f=22, s=1)])
server.generate = fake
def fake_prog(text, lang="zh"):
    open("ai_calls.log", "a", encoding="utf-8").write(json.dumps({"program": text, "lang": lang}, ensure_ascii=False) + "\n")
    mode = open("ai_mode.txt").read().strip() if os.path.exists("ai_mode.txt") else "ok"
    if mode == "quota": raise server.Quota()
    if mode == "slow": time.sleep(2)
    if mode == "boom": raise RuntimeError("model failed")
    if mode == "empty": return server.ProgramOut(title="", subtitle="", exercises=[], days=[], notes=[])
    E, I = server.ExOut, server.ItemOut
    return server.ProgramOut(title="朋友的課表", subtitle="一週兩練", exercises=[
        E(key="lat-pulldown", name="闊背滑輪下拉", muscle="背闊肌", group="背部", note="", unit=""),
        E(key="bench-press", name="槓鈴臥推", muscle="胸大肌", group="胸大肌", note="3-1-1", unit="", weight=40),
        E(key="lateral-raise", name="側平舉", muscle="中三角肌", group="肩膀", note="", unit="lb", weight=15),
    ], days=[
        server.DayOut(name="上肢推", focus="胸 ＋ 肩", items=[I(key="bench-press", sets=4, reps=8), I(key="lateral-raise", sets=3, reps=15)]),
        server.DayOut(name="上肢拉", focus="背", items=[I(key="lat-pulldown", sets=4, reps=12)]),
    ], notes=[server.NoteOut(title="設計理念", body="先練大肌群")])
server.generate_program = fake_prog
def fake_body(jpeg):
    open("ai_calls.log", "a", encoding="utf-8").write(json.dumps({"body": len(jpeg), "jpeg": jpeg[:2] == b"\xff\xd8"}) + "\n")
    mode = open("ai_mode.txt").read().strip() if os.path.exists("ai_mode.txt") else "ok"
    if mode == "quota": raise server.Quota()
    if mode == "slow": time.sleep(2)
    if mode == "boom": raise RuntimeError("x")
    if mode == "notreport": return server.BodyOut(is_report=False)
    o = dict(is_report=True, date="2026-03-05", kg=70, smm=32.5, fat=12.6, pbf=18, bmi=23, score=78, bmr=1610, vfl=5, whr=0.85, ffm=57.4, water=42.1, protein=11.3, mineral=4.0, mla=3.1, mra=3.2, mtr=25.1, mll=8.9, mrl=8.8, fla=0.6, fra=0.6, ftr=6.7, fll=1.9, frl=1.9)
    if mode == "wrong": o["fat"] = 17.6
    return server.BodyOut(**o)
server.generate_body = fake_body
import uvicorn
uvicorn.run(server.app, host="127.0.0.1", port=8790, log_level="warning")
