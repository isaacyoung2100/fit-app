"""後端的檢查：cd ai && pytest test_app.py（不會真的呼叫 Gemini 或 Google）"""

import asyncio
import base64
import json
import time
from collections import defaultdict
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import app as server

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 100).decode()
GOOD = server.Estimate(name="總匯三明治", note="一份約三片吐司", items=[
    server.Item(name="吐司 3 片", g=90, kcal=240, p=8, c=44, f=3, s=4),
    server.Item(name="火腿蛋", g=80, kcal=272.44, p=14.53, c=4, f=22, s=1),
])
AUTH = {"Authorization": "Bearer good"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(server, "API_KEY", "test")
    monkeypatch.setattr(server, "ALLOWED_UIDS", {"u1"})
    monkeypatch.setattr(server, "ALLOWED_EMAILS", set())
    server.used.clear()
    server.today.update(date="", count=0)
    seen = []

    def fake_gen(jpeg, hint, lang="zh"):
        seen.append((jpeg, hint, lang))
        return GOOD

    def fake_user(authorization):
        if authorization != "Bearer good":
            raise HTTPException(401, "login required")
        if server.ALLOWED_UIDS and "u1" not in server.ALLOWED_UIDS:
            raise HTTPException(403, "not allowed")
        return "u1"

    monkeypatch.setattr(server, "generate", fake_gen)
    monkeypatch.setattr(server, "verify_user", fake_user)
    c = TestClient(server.app)
    c.seen = seen
    return c


def test_estimate_ok(client):
    r = client.post("/estimate", json={"image": JPEG, "hint": " 早餐 "}, headers=AUTH)
    assert r.status_code == 200
    assert r.json() == {"name": "總匯三明治", "kcal": 512, "p": 22.5, "c": 48.0, "f": 25.0, "s": 5.0, "note": "一份約三片吐司｜吐司 3 片 240、火腿蛋 272", "label": False}
    assert client.seen[-1][1] == "早餐" and client.seen[-1][0].startswith(b"\xff\xd8")


def test_health(client, monkeypatch):
    assert {k: v for k, v in client.get("/health").json().items() if k not in ("key", "saved", "limits")} == {"ok": True, "ai": True, "push": False}
    monkeypatch.setattr(server, "API_KEY", "")
    assert client.get("/health").json()["ai"] is False
    monkeypatch.setattr(server, "API_KEY", "test")
    monkeypatch.setattr(server, "ALLOWED_UIDS", set())
    assert client.get("/health").json()["ai"] is False  # 沒設名單：不開放


def test_login_required(client):
    assert client.post("/estimate", json={"image": JPEG}).status_code == 401
    assert client.post("/estimate", json={"image": JPEG}, headers={"Authorization": "Bearer bad"}).status_code == 401


def test_bad_input(client):
    assert client.post("/estimate", json={"image": "not base64!!"}, headers=AUTH).status_code == 422
    png = base64.b64encode(b"\x89PNG....").decode()
    assert client.post("/estimate", json={"image": png}, headers=AUTH).status_code == 422
    assert client.post("/estimate", json={"image": "A" * (server.PHOTO_MAX + 4)}, headers=AUTH).status_code == 422
    assert client.post("/estimate", json={"image": JPEG, "hint": "字" * 41}, headers=AUTH).status_code == 422


def test_no_key(client, monkeypatch):
    monkeypatch.setattr(server, "API_KEY", "")
    assert client.post("/estimate", json={"image": JPEG}, headers=AUTH).status_code == 503


def test_per_user_limit(client, monkeypatch):
    monkeypatch.setattr(server, "PER_USER", 3)
    codes = [client.post("/estimate", json={"image": JPEG}, headers=AUTH).status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]


def test_allowed_uids(client, monkeypatch):
    monkeypatch.setattr(server, "ALLOWED_UIDS", {"someone-else"})
    assert client.post("/estimate", json={"image": JPEG}, headers=AUTH).status_code == 403


def test_quota_and_failure(client, monkeypatch):
    def quota(jpeg, hint, lang="zh"):
        raise server.Quota()

    def boom(jpeg, hint, lang="zh"):
        raise RuntimeError("x")

    monkeypatch.setattr(server, "generate", quota)
    assert client.post("/estimate", json={"image": JPEG}, headers=AUTH).status_code == 429
    monkeypatch.setattr(server, "generate", boom)
    assert client.post("/estimate", json={"image": JPEG}, headers=AUTH).status_code == 503


def test_cors_only_app_origin(client):
    pre = lambda origin: client.options("/estimate", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type"})
    assert pre("https://fit-app-58275.web.app").headers.get("access-control-allow-origin") == "https://fit-app-58275.web.app"
    assert pre("https://fit-app-58275.firebaseapp.com").headers.get("access-control-allow-origin") == "https://fit-app-58275.firebaseapp.com"
    assert "access-control-allow-origin" not in pre("https://isaacyoung2100.github.io").headers
    assert "access-control-allow-origin" not in pre("https://evil.example").headers


def test_real_verifier_rejects_forged_token(monkeypatch):
    # 沒有 Google 簽章的憑證（例如自己捏造的）一定被擋
    monkeypatch.setattr(server, "EMULATOR", False)
    import google.oauth2.id_token as idt

    def fake_verify(token, request, audience=None):
        raise ValueError("Could not verify token signature.")

    monkeypatch.setattr(idt, "verify_firebase_token", fake_verify)
    with pytest.raises(HTTPException) as e:
        server.verify_user("Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.")
    assert e.value.status_code == 401


def test_allowlist_fails_closed(monkeypatch):
    # 名單是空的：任何登入的帳號都不能用
    monkeypatch.setattr(server, "EMULATOR", False)
    monkeypatch.setattr(server, "ALLOWED_UIDS", set())
    monkeypatch.setattr(server, "ALLOWED_EMAILS", set())
    import google.oauth2.id_token as idt

    proj = server.FIREBASE_PROJECT
    base = {"aud": proj, "iss": f"https://securetoken.google.com/{proj}"}
    monkeypatch.setattr(idt, "verify_firebase_token", lambda *a, **k: {**base, "sub": "stranger", "email": "x@evil.dev"})
    with pytest.raises(HTTPException) as e:
        server.verify_user("Bearer x")
    assert e.value.status_code == 403
    # email 在名單上（不分大小寫）才放行；陌生人還是擋
    monkeypatch.setattr(server, "ALLOWED_EMAILS", {"her@example.com"})
    monkeypatch.setattr(idt, "verify_firebase_token", lambda *a, **k: {**base, "sub": "u9", "email": "Her@Example.com"})
    assert server.verify_user("Bearer x") == "u9"
    monkeypatch.setattr(idt, "verify_firebase_token", lambda *a, **k: {**base, "sub": "stranger", "email": "x@evil.dev"})
    with pytest.raises(HTTPException):
        server.verify_user("Bearer x")


def test_star_allows_any_signed_in(monkeypatch):
    monkeypatch.setattr(server, "EMULATOR", False)
    monkeypatch.setattr(server, "ALLOWED_UIDS", set())
    monkeypatch.setattr(server, "ALLOWED_EMAILS", {"*"})
    import google.oauth2.id_token as idt

    proj = server.FIREBASE_PROJECT
    claims = {"aud": proj, "iss": f"https://securetoken.google.com/{proj}", "sub": "anyone"}
    monkeypatch.setattr(idt, "verify_firebase_token", lambda *a, **k: claims)
    assert server.verify_user("Bearer x") == "anyone"
    # 還是要真的登入
    monkeypatch.setattr(idt, "verify_firebase_token", lambda *a, **k: {**claims, "aud": "other"})
    with pytest.raises(HTTPException):
        server.verify_user("Bearer x")


def test_real_verifier_checks_project(monkeypatch):
    monkeypatch.setattr(server, "EMULATOR", False)
    monkeypatch.setattr(server, "ALLOWED_UIDS", {"u1"})
    import google.oauth2.id_token as idt

    claims = {"aud": "other-project", "iss": "https://securetoken.google.com/other-project", "sub": "u1"}
    monkeypatch.setattr(idt, "verify_firebase_token", lambda *a, **k: claims)
    with pytest.raises(HTTPException):
        server.verify_user("Bearer x")
    ok = {"aud": server.FIREBASE_PROJECT, "iss": f"https://securetoken.google.com/{server.FIREBASE_PROJECT}", "sub": "u1"}
    monkeypatch.setattr(idt, "verify_firebase_token", lambda *a, **k: ok)
    assert server.verify_user("Bearer x") == "u1"


def test_generate_falls_back_on_quota(monkeypatch):
    # 第一個模型額度用完 → 換第二個；全部用完 → Quota
    from google.genai import errors

    calls = []

    class Models:
        def generate_content(self, model, contents, config):
            calls.append(model)
            if model == "m1" or fail_all:
                raise errors.APIError(429, {"error": {"code": 429, "message": "quota", "status": "RESOURCE_EXHAUSTED"}})
            return type("R", (), {"text": GOOD.model_dump_json()})()

    monkeypatch.setattr(server, "_client", type("C", (), {"models": Models()})())
    monkeypatch.setattr(server, "MODELS", ["m1", "m2"])
    fail_all = False
    assert server.generate(b"\xff\xd8", "").name == "總匯三明治"
    assert calls == ["m1", "m2"]
    fail_all = True
    with pytest.raises(server.Quota):
        server.generate(b"\xff\xd8", "")


# ---------- 匯入課表 ----------

PROG = server.ProgramOut(
    title="推拉二分化", subtitle="一週四練",
    exercises=[
        server.ExOut(key="Lat Pulldown", name="闊背下拉", muscle="背闊肌", group="背部", note="", unit="kg", weight=42.5),
        server.ExOut(key="lat-pulldown", name="闊背下拉（窄握）", muscle="背闊肌", group="背部", note="窄握", unit=""),
        server.ExOut(key="側平舉", name="側平舉", muscle="中三角肌", group="肩", note="12-15 次 單邊慢放下", unit="lb", weight=5000),
    ],
    days=[
        server.DayOut(name="拉1", focus="背 ＋ 二頭", items=[
            server.ItemOut(key="Lat Pulldown", sets=4, reps=12),
            server.ItemOut(key="lat-pulldown", sets=99, reps=0),
            server.ItemOut(key="不存在", sets=3, reps=10)]),
        server.DayOut(name="空的", focus="", items=[]),
        server.DayOut(name="推1", focus="肩", items=[server.ItemOut(key="側平舉", sets=3, reps=15)]),
    ],
    notes=[server.NoteOut(title="設計理念", body="先練大肌群"), server.NoteOut(title="", body="")],
)


@pytest.fixture
def prog_client(client, monkeypatch):
    texts = []

    def fake_prog(text, lang="zh"):
        texts.append(text)
        client.langs.append(lang)
        return PROG

    client.langs = []
    monkeypatch.setattr(server, "generate_program", fake_prog)
    client.texts = texts
    return client


def test_program_ok(prog_client):
    r = prog_client.post("/program", json={"text": "  推1：側平舉 3x15\n拉1：闊背下拉 4x12  "}, headers=AUTH)
    assert r.status_code == 200
    p = r.json()
    assert prog_client.texts[-1].startswith("推1：") and prog_client.texts[-1].endswith("4x12")
    assert list(p["exercises"]) == ["lat-pulldown", "lat-pulldown-2", "ex-3"]
    assert p["exercises"]["lat-pulldown"] == {"name": "闊背下拉", "muscle": "背闊肌", "group": "背部", "unit": "kg", "w": 42.5}
    assert p["exercises"]["ex-3"]["group"] == "其他" and p["exercises"]["ex-3"]["unit"] == "lb"
    assert p["exercises"]["lat-pulldown-2"]["unit"] == "kg"  # 沒寫單位：公斤
    assert p["exercises"]["ex-3"]["note"] == "12-15 次 單邊慢放下"
    # 不存在的動作丟掉、組數次數夾在範圍內、沒有動作的天丟掉
    assert [d["name"] for d in p["days"]] == ["拉1", "推1"]
    assert p["days"][0]["items"] == [["lat-pulldown", 4, 12], ["lat-pulldown-2", 10, 10]]
    assert p["days"][1] == {"id": "d3", "color": 1, "name": "推1", "focus": "肩", "items": [["ex-3", 3, 15]]}
    assert p["notes"] == [{"title": "設計理念", "body": "先練大肌群"}]


def test_program_checks(prog_client, monkeypatch):
    assert prog_client.post("/program", json={"text": "x" * 20}).status_code == 401
    assert prog_client.post("/program", json={"text": "短"}, headers=AUTH).status_code == 422
    assert prog_client.post("/program", json={"text": "字" * (server.TEXT_MAX + 1)}, headers=AUTH).status_code == 422
    monkeypatch.setattr(server, "generate_program", lambda t, lang="zh": server.ProgramOut(title="", subtitle="", exercises=[], days=[], notes=[]))
    assert prog_client.post("/program", json={"text": "這不是課表，是一段很長的閒聊"}, headers=AUTH).status_code == 422

    def quota(t, lang="zh"):
        raise server.Quota()

    monkeypatch.setattr(server, "generate_program", quota)
    assert prog_client.post("/program", json={"text": "推1 臥推 3x10 ok"}, headers=AUTH).status_code == 429
    monkeypatch.setattr(server, "PER_USER", 0)
    assert prog_client.post("/program", json={"text": "推1 臥推 3x10 ok"}, headers=AUTH).status_code == 429


def test_generate_program_uses_schema(monkeypatch):
    seen = {}

    class Models:
        def generate_content(self, model, contents, config):
            seen.update(contents=contents, schema=config.response_schema, timeout=config.http_options.timeout)
            return type("R", (), {"text": PROG.model_dump_json()})()

    monkeypatch.setattr(server, "_client", type("C", (), {"models": Models()})())
    assert server.generate_program("推1 臥推").title == "推拉二分化"
    assert seen["schema"] is server.ProgramOut and seen["contents"][0].endswith("推1 臥推")
    assert seen["timeout"] == int(server.PROGRAM_TIMEOUT * 1000)


def test_generate_falls_back_on_bad_output(monkeypatch):
    # 逾時、輸出被截斷（不完整的 JSON）、沒有內容：都換下一個模型
    calls = []
    bad = {"m1": "timeout", "m2": '{"title": "推拉', "m3": None}

    class Models:
        def generate_content(self, model, contents, config):
            calls.append(model)
            if bad.get(model) == "timeout":
                raise TimeoutError("read timed out")
            if model in bad:
                return type("R", (), {"text": bad[model]})()
            return type("R", (), {"text": PROG.model_dump_json()})()

    monkeypatch.setattr(server, "_client", type("C", (), {"models": Models()})())
    monkeypatch.setattr(server, "MODELS", ["m1", "m2", "m3", "m4"])
    assert server.generate_program("推1：臥推 4x8").title == "推拉二分化"
    assert calls == ["m1", "m2", "m3", "m4"]
    # 全部都不行 → 錯誤（/program 回 503）
    monkeypatch.setattr(server, "MODELS", ["m1", "m2"])
    with pytest.raises(RuntimeError):
        server.generate_program("推1：臥推 4x8")


def test_failure_does_not_use_up_quota(prog_client, monkeypatch):
    monkeypatch.setattr(server, "PER_USER", 2)
    def boom(text, lang="zh"):
        raise RuntimeError("x")
    monkeypatch.setattr(server, "generate_program", boom)
    body = {"text": "推1：臥推 4x8、肩推 3x10"}
    # 前 3 次出錯會退回，之後就照算：2 + 3 = 5 次之後用完
    codes = [prog_client.post("/program", json=body, headers=AUTH).status_code for _ in range(6)]
    assert codes == [503] * 5 + [429]


def test_program_prompt_handles_muscle_only_lists():
    assert "只寫肌群和組數" in server.PROGRAM_PROMPT


def test_program_keeps_weights():
    out = server.tidy_program(PROG)
    ex = {e["name"]: e for e in out["exercises"].values()}
    assert ex["闊背下拉"]["w"] == 42.5
    assert "w" not in ex["闊背下拉（窄握）"]  # 沒寫重量
    assert "w" not in ex["側平舉"]  # 不合理的重量不要


def test_program_drops_and_supersets():
    out = server.ProgramOut(
        title="t", subtitle="",
        exercises=[server.ExOut(key=k, name=k, muscle="", group="肩膀", note="", unit="kg") for k in ("a", "b", "c")],
        days=[server.DayOut(name="推1", focus="", items=[
            server.ItemOut(key="a", sets=2, reps=8, drops=[server.DropOut(reps=10, weight=2), server.DropOut(reps=0, weight=1)]),
            server.ItemOut(key="b", sets=3, reps=10, superset_next=True),
            server.ItemOut(key="c", sets=3, reps=12, superset_next=True),  # 最後一個：拿掉
        ])], notes=[])
    items = server.tidy_program(out)["days"][0]["items"]
    assert items == [["a", 2, 8, {"drop": [{"r": 10, "w": 2}]}], ["b", 3, 10, {"ss": True}], ["c", 3, 12]]


# ---------- 休息提醒推播 ----------

SUB = {"endpoint": "https://web.push.apple.com/QGuQyavXutnMH", "keys": {"p256dh": "BPk", "auth": "a1"}}


@pytest.fixture
def push(client, monkeypatch):
    monkeypatch.setattr(server, "VAPID_PRIVATE", "test")
    monkeypatch.setattr(server, "REST_MAX_WAIT", 0.05)

    def fake_token(authorization):
        if not server.bearer(authorization):
            raise HTTPException(401, "login required")
        return "u1", "", server.bearer(authorization)
    monkeypatch.setattr(server, "verify_token", fake_token)
    server.rest_waiting.clear()
    server.rest_used.clear()
    server.rest_day.update(date="", count=0)
    server.rest_pending["n"] = 0
    state = {"rest": "r1", "status": 201, "sent": [], "token": None}

    def fake_rest(uid, token):
        state["token"] = (uid, token)
        return state["rest"]

    def fake_send(sub, payload):
        state["sent"].append((sub.endpoint, payload))
        return state["status"]

    monkeypatch.setattr(server, "current_rest", fake_rest)
    monkeypatch.setattr(server, "send_push", fake_send)
    state["log"] = []
    monkeypatch.setattr(server, "rest_log", lambda uid, token, step, rid, status=0: state["log"].append((step, rid, status)))
    client.push = state
    return client


def test_rest_push_sent(push):
    r = push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 90, "body": "下一組：臥推 60kg × 8", "title": "隨便亂寫"}, headers=AUTH)
    assert r.status_code == 200 and r.json()["sent"] is True
    assert push.push["sent"] == [(SUB["endpoint"], {"title": "休息結束，該上了！", "body": "下一組：臥推 60kg × 8", "id": "r1"})]
    assert push.push["token"] == ("u1", "good")  # 用這個人自己的登入讀他的休息代號
    assert push.get("/health").json()["push"] is True
    assert server.rest_pending["n"] == 0  # 等完有放掉
    assert push.push["log"] == [("waiting", "r1", 0), ("sent", "r1", 201)]


def test_rest_push_cancelled(push):
    push.push["rest"] = ""  # App 跳過休息了
    r = push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 60}, headers=AUTH)
    assert r.json() == {"sent": False, "reason": "cancelled"} and push.push["sent"] == []
    assert push.push["log"][-1] == ("cancelled", "r1", 0)
    push.push["rest"] = "r2"  # 已經開始下一次休息
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 60}, headers=AUTH).json()["sent"] is False


def test_rest_push_unknown_state_still_sends(push):
    push.push["rest"] = None  # 讀不到 Firestore：寧可多送一次
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 60}, headers=AUTH).json()["sent"] is True


def test_rest_push_guards(push, monkeypatch):
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 60}).status_code == 401
    bad = {**SUB, "endpoint": "https://evil.example.com/push.apple.com"}
    assert push.post("/rest", json={"sub": bad, "id": "r1", "delay": 60}, headers=AUTH).status_code == 422
    assert push.post("/rest", json={"sub": {**SUB, "endpoint": "http://web.push.apple.com/x"}, "id": "r1", "delay": 60}, headers=AUTH).status_code == 422
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 9999}, headers=AUTH).status_code == 422
    push.push["status"] = 410
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 1}, headers=AUTH).status_code == 410
    monkeypatch.setattr(server, "REST_PER_USER", 0)
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 1}, headers=AUTH).status_code == 429
    monkeypatch.setattr(server, "REST_PER_USER", 400)
    monkeypatch.setattr(server, "REST_DAILY_LIMIT", 0)
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 1}, headers=AUTH).status_code == 429  # 全站上限
    monkeypatch.setattr(server, "REST_DAILY_LIMIT", 3000)
    server.rest_pending["n"] = server.REST_MAX_PENDING
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 1}, headers=AUTH).status_code == 429  # 同時在等太多
    server.rest_pending["n"] = 0
    server.rest_waiting["u1"] = server.REST_USER_PENDING
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 1}, headers=AUTH).status_code == 429  # 同一個人同時在等太多
    server.rest_waiting.clear()
    # 休息提醒登入就能用，不看 AI 名單
    push.push["status"] = 201
    monkeypatch.setattr(server, "ALLOWED_UIDS", {"someone-else"})
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 1}, headers=AUTH).status_code == 200
    assert not server.rest_waiting
    assert push.post("/rest/check", headers=AUTH).json() == {"ok": True}
    assert push.post("/rest/check").status_code == 401
    monkeypatch.setattr(server, "VAPID_PRIVATE", "")
    assert push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 1}, headers=AUTH).status_code == 503


def test_push_hosts():
    ok = ["https://web.push.apple.com/x", "https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x"]
    assert all(server.push_host_ok(u) for u in ok)
    assert not any(server.push_host_ok(u) for u in ["https://apple.com.evil.io/x", "https://localhost/x", "https://169.254.169.254/"])


def test_send_push_real_encryption(monkeypatch):
    """真的加密一次（不連網）：金鑰格式、payload 能被 pywebpush 處理"""
    import base64 as b
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    enc = lambda x: b.urlsafe_b64encode(x).rstrip(b"=").decode()
    vapid = ec.generate_private_key(ec.SECP256R1())
    ua = ec.generate_private_key(ec.SECP256R1())
    monkeypatch.setattr(server, "VAPID_PRIVATE", enc(vapid.private_numbers().private_value.to_bytes(32, "big")))
    sub = server.PushSub(endpoint="https://web.push.apple.com/abc", keys=server.PushKeys(
        p256dh=enc(ua.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)),
        auth=enc(b"0123456789abcdef")))
    seen = {}

    class R:
        status_code = 201
        text = ""
        headers = {}

    def fake_post(url, data=None, headers=None, timeout=None, **kw):
        seen.update(url=url, headers=headers, n=len(data))
        return R()

    import requests
    monkeypatch.setattr(requests, "post", fake_post)
    assert server.send_push(sub, {"title": "休息結束", "body": "x", "id": "r1"}) == 201
    assert seen["url"] == "https://web.push.apple.com/abc"
    assert seen["headers"]["Authorization"].startswith("vapid t=") and seen["headers"]["Urgency"] == "high"
    assert seen["n"] > 0


# ---------- 好友的貼紙通知 ----------

@pytest.fixture
def friend(client, monkeypatch):
    monkeypatch.setattr(server, "VAPID_PRIVATE", "test-key")
    server.friend_used.clear()
    server.friend_day.update(date="", count=0)
    state = {"sent": [], "status": 201, "friends": {("u1", "u2"): "小明"}, "asked": []}

    def fake_token(authorization):
        tok = authorization[7:] if authorization.startswith("Bearer ") else ""
        if tok not in ("good", "u2tok", "u3tok"):
            raise HTTPException(401, "login required")
        return {"good": "u1", "u2tok": "u2", "u3tok": "u3"}[tok], "", tok

    def fake_name(me, other, token):
        state["asked"].append((me, other, token))
        return state["friends"].get((me, other)) or state["friends"].get((other, me)) and None

    def fake_send(sub, payload, topic="rest"):
        state["sent"].append((sub.endpoint, payload, topic))
        return state["status"]

    monkeypatch.setattr(server, "verify_token", fake_token)
    monkeypatch.setattr(server, "friend_name", fake_name)
    monkeypatch.setattr(server, "send_push", fake_send)
    client.friend = state
    return client


def seal_of(c, tok):
    r = c.post("/friend/seal", json={"sub": SUB}, headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 200
    return r.json()["seal"]


def test_friend_seal_hides_the_endpoint(friend):
    s = seal_of(friend, "u2tok")
    assert "push.apple.com" not in s and "QGuQ" not in s
    assert server.unseal(s)[0] == "u2" and server.unseal(s)[1].endpoint == SUB["endpoint"]
    assert seal_of(friend, "u2tok") != s  # 每次都不一樣


def test_friend_nudge_sent(friend):
    s = seal_of(friend, "u2tok")
    r = friend.post("/friend/nudge", json={"to": "u2", "seal": s, "s": "turtle", "k": "2026-12-13"}, headers=AUTH)
    assert r.json() == {"sent": True, "gone": False}
    assert friend.friend["sent"] == [(SUB["endpoint"], {"title": "小明", "body": "在你 12/13 的訓練貼了 🐢 就這？", "tag": "friend", "url": "./#friends"}, "friend")]
    assert friend.friend["asked"][-1] == ("u1", "u2", "good")  # 用送的人自己的登入確認是好友
    friend.post("/friend/nudge", json={"to": "u2", "seal": s, "s": "go", "k": "p2026-12-13"}, headers=AUTH)
    friend.post("/friend/nudge", json={"to": "u2", "seal": s, "s": "love", "k": "n1797000000000"}, headers=AUTH)
    assert [x[1]["body"] for x in friend.friend["sent"][1:]] == ["戳了你一下：🏃 快去練！", "在你的便利貼貼了 ❤️ 愛你"]
    # 每週目標：沒達標被吐槽
    friend.post("/friend/nudge", json={"to": "u2", "seal": s, "s": "target", "k": "g2026-12-07"}, headers=AUTH)
    assert friend.friend["sent"][-1][1]["body"] == "在你的每週目標貼了 🎯 目標呢？"


def test_friend_nudge_guards(friend, monkeypatch):
    s = seal_of(friend, "u2tok")
    post = lambda body, tok="good": friend.post("/friend/nudge", json=body, headers={"Authorization": f"Bearer {tok}"})
    ok = {"to": "u2", "seal": s, "s": "turtle", "k": "p2026-12-13"}
    assert friend.post("/friend/nudge", json=ok).status_code == 401
    assert post({**ok, "s": "hello"}).status_code == 422            # 不能自己打字
    assert post({**ok, "k": "<b>"}).status_code == 422
    assert post({**ok, "to": "u3"}).status_code == 422              # 字串是 u2 的，不能拿去送別人
    assert post({**ok, "seal": s[:-4] + "AAAA"}).status_code == 422  # 被改過
    assert post({**ok, "to": "u1", "seal": seal_of(friend, "good")}).status_code == 422  # 送給自己
    assert post({**ok, "to": "u2"}, "u3tok").status_code == 403      # u3 不是 u2 的好友
    assert friend.friend["sent"] == []
    friend.friend["status"] = 410
    assert post(ok).json() == {"sent": False, "gone": True}
    monkeypatch.setattr(server, "FRIEND_PER_USER", 1)
    assert post(ok).status_code == 429
    monkeypatch.setattr(server, "VAPID_PRIVATE", "")
    assert post(ok).status_code == 503
    assert friend.post("/friend/seal", json={"sub": {**SUB, "endpoint": "https://evil.example.com/x"}}, headers=AUTH).status_code == 503


def test_friend_seal_bad_endpoint(friend):
    r = friend.post("/friend/seal", json={"sub": {**SUB, "endpoint": "https://evil.example.com/push.apple.com"}}, headers=AUTH)
    assert r.status_code == 422


def test_friend_seal_needs_server_key(friend, monkeypatch):
    s = seal_of(friend, "u2tok")
    monkeypatch.setattr(server, "VAPID_PRIVATE", "other-key")
    assert server.unseal(s) is None  # 別的金鑰解不開


def test_tidy_adds_items_and_fixes_low_kcal():
    # 冰淇淋豆花：模型寫的熱量比營養素換算的少，用換算的；糖不會比碳水多
    out = server.Estimate(name="打鐵豆花", note="一碗", items=[
        server.Item(name="豆花", g=150, kcal=80, p=6, c=6, f=3, s=0),
        server.Item(name="黑糖糖水", g=80, kcal=150, p=0, c=38, f=0, s=38),
        server.Item(name="冰淇淋 1 球", g=70, kcal=100, p=3, c=17, f=8, s=15),
        server.Item(name="", g=0, kcal=999, p=0, c=0, f=0, s=0),
    ])
    r = server.tidy(out)
    assert r["kcal"] == round(max(330, 9 * 4 + 61 * 4 + 11 * 9))
    assert r["c"] == 61 and r["s"] == 53 and r["s"] <= r["c"]
    assert "冰淇淋 1 球 100" in r["note"] and "999" not in r["note"]


# ---------- 讀 InBody 報告 ----------

BODY = server.BodyOut(is_report=True, date="2026-03-05", kg=70, smm=32.5, fat=12.6, pbf=18, bmi=23, score=78, bmr=1610,
                      vfl=5, whr=0.85, ffm=57.4, mla=3.12, fla=0.6, waist=8000)


def test_inbody_ok(client, monkeypatch):
    monkeypatch.setattr(server, "generate_body", lambda jpeg: BODY)
    r = client.post("/inbody", json={"image": JPEG}, headers=AUTH)
    assert r.status_code == 200
    out = r.json()
    assert out["date"] == "2026-03-05"
    assert out["v"]["kg"] == 70 and out["v"]["smm"] == 32.5 and out["v"]["mla"] == 3.12
    assert "waist" not in out["v"]  # 超出合理範圍：當沒讀到
    assert "smi" not in out["v"]  # 0 = 沒有


def test_inbody_bad_date(client, monkeypatch):
    monkeypatch.setattr(server, "generate_body", lambda jpeg: BODY.model_copy(update={"date": "2026-13-40"}))
    assert client.post("/inbody", json={"image": JPEG}, headers=AUTH).json()["date"] == ""


def test_inbody_errors(client, monkeypatch):
    monkeypatch.setattr(server, "generate_body", lambda jpeg: BODY)
    assert client.post("/inbody", json={"image": JPEG}).status_code == 401
    assert client.post("/inbody", json={"image": base64.b64encode(b"not a jpeg").decode()}, headers=AUTH).status_code == 422
    assert client.post("/inbody", json={"image": "A" * (server.BODY_PHOTO_MAX + 1)}, headers=AUTH).status_code == 422
    monkeypatch.setattr(server, "generate_body", lambda jpeg: BODY.model_copy(update={"is_report": False}))
    assert client.post("/inbody", json={"image": JPEG}, headers=AUTH).status_code == 422

    def boom(jpeg):
        raise RuntimeError("x")

    def quota(jpeg):
        raise server.Quota()

    n = server.today["count"]
    monkeypatch.setattr(server, "generate_body", boom)
    assert client.post("/inbody", json={"image": JPEG}, headers=AUTH).status_code == 503
    assert server.today["count"] == n  # 失敗不扣次數
    monkeypatch.setattr(server, "generate_body", quota)
    assert client.post("/inbody", json={"image": JPEG}, headers=AUTH).status_code == 429


# ---------- 免費主機休眠後醒來 ----------

def test_rest_counts_time_spent_waking(push, monkeypatch):
    """主機剛醒：請求在門外等了 40 秒，90 秒的休息只剩 50 秒"""
    slept = []

    async def fake_sleep(s):
        slept.append(s)
    # 只換後端用的那個，測試框架自己也會用 asyncio.sleep
    monkeypatch.setattr(server, "asyncio", SimpleNamespace(sleep=fake_sleep, to_thread=asyncio.to_thread))
    monkeypatch.setattr(server, "REST_MAX_WAIT", 285)
    now = time.time()
    body = {"sub": SUB, "id": "r1", "delay": 90, "ts": (now - 40) * 1000}
    monkeypatch.setattr(server, "STARTED", now - 5)
    assert push.post("/rest", json=body, headers=AUTH).json()["sent"] is True
    assert 48 < slept[-1] <= 50
    push.post("/rest", json={**body, "delay": 30}, headers=AUTH)
    assert slept[-1] == 0  # 等太久、休息已經結束：馬上提醒
    push.post("/rest", json={**body, "ts": (now + 600) * 1000}, headers=AUTH)
    assert slept[-1] == 90  # 手機時鐘快了：不會變長
    monkeypatch.setattr(server, "STARTED", now - 3600)
    push.post("/rest", json=body, headers=AUTH)
    assert slept[-1] == 90  # 主機一直醒著：手機時鐘慢了也不影響


def test_parse_emails_forgiving():
    p = server.parse_emails
    assert p("A@x.com, b@y.tw") == {"a@x.com", "b@y.tw"}
    assert p('"a@x.com"，b@y.tw\n c@z.io;') == {"a@x.com", "b@y.tw", "c@z.io"}
    assert p("ALLOWED_EMAILS") == set() and p("") == set()  # 貼成名稱：當作沒設定，誰都不能用
    assert p("*") == {"*"}


def test_health_shows_public_key(client, monkeypatch):
    from cryptography.hazmat.primitives import serialization as S
    from cryptography.hazmat.primitives.asymmetric import ec
    enc = lambda x: base64.urlsafe_b64encode(x).rstrip(b"=").decode()
    k = ec.generate_private_key(ec.SECP256R1())
    private = enc(k.private_numbers().private_value.to_bytes(32, "big"))
    monkeypatch.setattr(server, "VAPID_PRIVATE", private)
    h = client.get("/health").json()
    assert h["key"] == enc(k.public_key().public_bytes(S.Encoding.X962, S.PublicFormat.UncompressedPoint))
    assert private not in json.dumps(h)
    monkeypatch.setattr(server, "VAPID_PRIVATE", "VAPID_PRIVATE_KEY")
    assert client.get("/health").json()["key"] == ""


def test_rest_pending_cap_holds_under_burst(push, monkeypatch):
    """同一個人同時送 20 個：紀錄寫得慢也只有 REST_USER_PENDING 個排得進去，結束後名額都還回來"""
    monkeypatch.setattr(server, "REST_MAX_WAIT", 0.3)
    monkeypatch.setattr(server, "rest_log", lambda *a, **k: time.sleep(0.05))

    async def one():
        try:
            await server.rest_push(server.RestIn(sub=SUB, id="r1", delay=60), authorization="Bearer good")
            return 200
        except HTTPException as e:
            return e.status_code

    async def burst():
        return await asyncio.gather(*(one() for _ in range(20)))
    codes = asyncio.run(burst())
    assert codes.count(200) == server.REST_USER_PENDING and codes.count(429) == 20 - server.REST_USER_PENDING
    assert server.rest_pending["n"] == 0 and not server.rest_waiting
    # 中途出錯也要還名額
    def boom(*a, **k):
        raise RuntimeError("x")
    monkeypatch.setattr(server, "rest_log", boom)
    with pytest.raises(RuntimeError):
        asyncio.run(server.rest_push(server.RestIn(sub=SUB, id="r1", delay=1), authorization="Bearer good"))
    assert server.rest_pending["n"] == 0 and not server.rest_waiting


def test_tidy_keeps_label_numbers():
    """照營養標示抄的熱量不能被營養素換算改掉（高纖食品本來就對不上）；用估的照樣修正"""
    soy = server.Item(name="高纖豆漿", g=450, kcal=140, p=15, c=20, f=5, s=3, label=True)  # 換算是 185
    r = server.tidy(server.Estimate(name="豆漿", note="照包裝標示，1 份", items=[soy]))
    assert (r["kcal"], r["p"], r["c"], r["f"], r["label"]) == (140, 15, 20, 5, True)
    egg = server.Item(name="蛋", g=50, kcal=10, p=7, c=0, f=5, s=0)  # 換算是 73
    r = server.tidy(server.Estimate(name="早餐", note="", items=[soy, egg]))
    assert r["kcal"] == 213 and r["label"] is False


def test_prompt_prefers_nutrition_label():
    assert "營養標示" in server.PROMPT and "每 100 公克" in server.PROMPT and "本包裝含幾份" in server.PROMPT


# ---------- AI 次數存進資料庫 ----------

@pytest.fixture
def db(client, monkeypatch):
    """假的資料庫：只有 limit_add 會動到；清空記憶體 = 後端重新啟動"""
    n = defaultdict(int)

    def add(date, uid, by):
        n[uid] += by
        n["all"] += by
        return n[uid], n["all"]
    monkeypatch.setattr(server, "limit_add", add)
    monkeypatch.setattr(server, "limit_clean", lambda date: None)

    def restart():
        server.used.clear()
        server.refunded.clear()
        server.today.update(date="", count=0)
    restart()
    client.n, client.restart = n, restart
    client.ask = lambda: client.post("/estimate", json={"image": JPEG}, headers=AUTH).status_code
    return client


def test_limit_survives_restart(db, monkeypatch):
    monkeypatch.setattr(server, "PER_USER", 3)
    assert [db.ask() for _ in range(3)] == [200] * 3
    db.restart()
    assert [db.ask() for _ in range(5)] == [429] * 5
    assert db.n["u1"] == 3 and db.n["all"] == 3  # 被擋的不算進去，不會害別人沒得用


def test_site_limit_survives_restart(db, monkeypatch):
    monkeypatch.setattr(server, "DAILY_LIMIT", 10)
    db.n.update({"someone": 9, "all": 9})
    assert [db.ask() for _ in range(3)] == [200, 429, 429]
    assert db.n["all"] == 10


def test_refund_goes_to_db(db, monkeypatch):
    def boom(jpeg, hint, lang="zh"):
        raise RuntimeError("x")
    monkeypatch.setattr(server, "generate", boom)
    assert [db.ask() for _ in range(5)] == [503] * 5
    assert db.n["u1"] == 5 - server.REFUND_MAX == db.n["all"]
    assert not server.busy


def test_db_down_still_limits_in_memory(db, monkeypatch):
    monkeypatch.setattr(server, "limit_add", lambda *a: None)
    monkeypatch.setattr(server, "PER_USER", 2)
    assert [db.ask() for _ in range(3)] == [200, 200, 429]


def test_one_user_cannot_hog_ai(db, monkeypatch):
    server.busy["u1"] = server.AI_USER_PENDING
    assert db.ask() == 503 and db.n["all"] == 0  # 太忙：不算次數
    server.busy.clear()
    server.busy.update({f"x{i}": 1 for i in range(server.AI_MAX_PENDING)})
    assert db.ask() == 503
    server.busy.clear()
    assert db.ask() == 200 and not server.busy


def test_body_too_large(client):
    big = b"x" * (server.REQUEST_MAX + 1)
    r = client.post("/estimate", content=big, headers={**AUTH, "Content-Type": "application/json", "Origin": "https://fit-app-58275.web.app"})
    assert r.status_code == 413 and r.headers["access-control-allow-origin"]
    # 分段送、不說多大也擋
    r = client.post("/estimate", content=(b"x" * 100_000 for _ in range(20)), headers={**AUTH, "Content-Type": "application/json"})
    assert r.status_code in (400, 413)


def test_limit_key_never_public(client, monkeypatch, capsys):
    monkeypatch.setattr(server, "VAPID_PRIVATE", "secret")
    monkeypatch.setitem(server.limit_db, "ok", True)
    h = client.get("/health").json()
    assert h["saved"] is True and len(h["limits"]) == 64
    assert server.limit_key() not in json.dumps(h) and h["limits"] != server.limit_key()

    def fail(req, timeout):
        raise OSError(req.full_url)
    monkeypatch.setattr(server, "urlopen", fail)
    assert server.limit_add("2026-01-01", "u1", 1) is None
    assert server.limit_key() not in capsys.readouterr().out  # 紀錄檔裡也沒有


def test_rest_log_only_for_test_button(monkeypatch):
    hit = []
    monkeypatch.setattr(server, "urlopen", lambda *a, **k: hit.append(1) or (_ for _ in ()).throw(OSError()))
    server.rest_log("u1", "t", "waiting", "abc")
    assert not hit
    server.rest_log("u1", "t", "waiting", "test-abc")
    assert hit


def test_longest_rest_is_on_time(push, monkeypatch):
    """App 最長的休息 5 分鐘要等滿，不能像在 Vercel 時提早 15 秒"""
    slept = []

    async def fake_sleep(s):
        slept.append(s)
    monkeypatch.setattr(server, "asyncio", SimpleNamespace(sleep=fake_sleep, to_thread=asyncio.to_thread))
    # 測試環境把 REST_MAX_WAIT 調短了，所以看程式裡寫的預設值
    import inspect, re
    default = float(re.search(r'"REST_MAX_WAIT", "([\d.]+)"', inspect.getsource(server)).group(1))
    assert default >= 300
    monkeypatch.setattr(server, "REST_MAX_WAIT", default)
    push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 300}, headers=AUTH)
    assert slept[-1] == 300


def test_ai_check_follows_allowlist(client, monkeypatch):
    assert client.post("/ai/check", headers=AUTH).json() == {"ok": True}
    assert client.post("/ai/check").status_code == 401
    monkeypatch.setattr(server, "ALLOWED_UIDS", {"someone-else"})
    assert client.post("/ai/check", headers=AUTH).status_code == 403


# ---------- 英文版 ----------

def test_estimate_english(client):
    r = client.post("/estimate", json={"image": JPEG, "hint": "", "lang": "en"}, headers=AUTH)
    assert r.status_code == 200 and client.seen[-1][2] == "en"
    assert ", " in r.json()["note"] and " | " in r.json()["note"]  # 英文用英文的標點
    assert client.post("/estimate", json={"image": JPEG, "lang": "fr"}, headers=AUTH).status_code == 422


def test_meal_prompt_language(monkeypatch):
    seen = {}
    monkeypatch.setattr(server, "ask", lambda parts, *a: seen.update(text=parts(type("T", (), {"Part": type("P", (), {"from_bytes": staticmethod(lambda **k: None)})}))[1]))
    server.generate(b"\xff\xd8", "", "en")
    assert "in English" in seen["text"]
    server.generate(b"\xff\xd8", "")
    assert "繁體中文" in seen["text"] and "English" not in seen["text"]


def test_program_english(prog_client, monkeypatch):
    r = prog_client.post("/program", json={"text": "Push 1: lateral raise 3x15", "lang": "en"}, headers=AUTH)
    assert r.status_code == 200 and prog_client.langs[-1] == "en"
    empty = server.ProgramOut(title="", subtitle="", notes=[], exercises=[server.ExOut(key="a", name="", muscle="", group="背部", note="", unit="kg")],
                              days=[server.DayOut(name="", focus="", items=[server.ItemOut(key="a", sets=3, reps=10)])])
    en = server.tidy_program(empty, "en")
    assert en["title"] == "My program" and en["days"][0]["name"] == "Day 1" and en["exercises"]["a"]["name"] == "Untitled exercise"
    assert en["exercises"]["a"]["group"] == "背部"  # 肌群一律存中文的代號
    zh = server.tidy_program(empty)
    assert zh["title"] == "我的課表" and zh["days"][0]["name"] == "第 1 天"


def test_program_prompt_language():
    assert "in English" in server.PROGRAM_PROMPT.format(lang=server.LANG_LINE["en"])
    assert "繁體中文" in server.PROGRAM_PROMPT.format(lang=server.LANG_LINE["zh"])


def test_rest_push_english(push):
    r = push.post("/rest", json={"sub": SUB, "id": "r1", "delay": 1, "body": "Next set: Bench press", "lang": "en"}, headers=AUTH)
    assert r.status_code == 200
    assert push.push["sent"][-1][1]["title"] == "Rest's over. Time for the next set!"


def test_friend_nudge_english(friend):
    r = friend.post("/friend/seal", json={"sub": SUB, "lang": "en"}, headers={"Authorization": "Bearer u2tok"})
    s = r.json()["seal"]
    assert server.unseal(s)[2] == "en" and server.unseal(seal_of(friend, "u2tok"))[2] == "zh"
    friend.post("/friend/nudge", json={"to": "u2", "seal": s, "s": "turtle", "k": "2026-12-13"}, headers=AUTH)
    friend.post("/friend/nudge", json={"to": "u2", "seal": s, "s": "go", "k": "p2026-12-13"}, headers=AUTH)
    friend.post("/friend/nudge", json={"to": "u2", "seal": s, "s": "love", "k": "n1797000000000"}, headers=AUTH)
    assert [x[1]["body"] for x in friend.friend["sent"]] == [
        "left 🐢 That's it? on your 12/13 workout", "poked you: 🏃 Go train!", "left ❤️ Love you on your note"]
    assert set(server.FRIEND_STICKERS_EN) == set(server.FRIEND_STICKERS)


def test_friend_without_name(friend, monkeypatch):
    monkeypatch.setattr(server, "friend_name", lambda me, other, token: "")
    s = seal_of(friend, "u2tok")
    friend.post("/friend/nudge", json={"to": "u2", "seal": s, "s": "go", "k": "p2026-12-13"}, headers=AUTH)
    assert friend.friend["sent"][-1][1]["title"] == "好友"
