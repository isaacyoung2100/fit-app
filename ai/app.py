"""Fit App「AI 估算」的後端（FastAPI，部署在 Vercel）

手機上的 Fit App 拍完餐點按「✨ AI 估算」，會把壓縮過的照片送到這裡；
這裡確認是登入 Fit App 的人，再用藏起來的金鑰請 Gemini 估熱量和三大營養素，
整理成數字送回去。照片不保存，也不寫進紀錄檔。

金鑰只放在 Vercel 的 Environment Variables（GEMINI_API_KEY），不進 GitHub、不進網頁。
"""

import base64
import os
import time
from collections import defaultdict

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# ---------- 設定（都可以用 Vercel 的 Environment Variables 改） ----------

API_KEY = os.environ.get("GEMINI_API_KEY", "")
# 依序試：前一個額度用完或不能用就換下一個。免費方案能用的模型會變，必要時在 Variables 改 MODELS
MODELS = [m.strip() for m in os.environ.get("MODELS", "gemini-flash-latest,gemini-flash-lite-latest").split(",") if m.strip()]
FIREBASE_PROJECT = os.environ.get("FIREBASE_PROJECT", "fit-app-58275")
ALLOWED_ORIGINS = os.environ.get(
    "ALLOWED_ORIGINS",
    "https://isaacyoung2100.github.io,http://localhost:8031,http://127.0.0.1:8031",
).split(",")
# 只讓名單上的帳號用（Fit App 開放註冊，不能「登入就給用」）。沒設名單 = 誰都不能用
# ALLOWED_EMAILS：登入 Fit App 用的 email，逗號分隔；填 * 就是登入 Fit App 的人都可以
# ALLOWED_UIDS：Firebase 的 uid，逗號分隔
ALLOWED_EMAILS = {e.strip().lower() for e in os.environ.get("ALLOWED_EMAILS", "").split(",") if e.strip()}
ALLOWED_UIDS = {u.strip() for u in os.environ.get("ALLOWED_UIDS", "").split(",") if u.strip()}
PER_USER = int(os.environ.get("PER_USER", "30"))         # 每個帳號每天最多幾次
DAILY_LIMIT = int(os.environ.get("DAILY_LIMIT", "200"))  # 全站每天最多幾次
TIMEOUT = float(os.environ.get("TIMEOUT", "25"))
# 本機測試用 Firebase 模擬器時，它發的登入憑證沒有簽章；Vercel 上不要設這個
EMULATOR = bool(os.environ.get("FIREBASE_AUTH_EMULATOR_HOST"))

PHOTO_MAX = 400_000  # base64 字數；App 送來的照片壓到 28 萬字以內


class EstimateIn(BaseModel):
    image: str = Field(max_length=PHOTO_MAX)  # JPEG 的 base64（不含 data: 開頭）
    hint: str = Field("", max_length=40)      # 使用者已經填的餐點名稱


class Estimate(BaseModel):
    name: str = Field(description="餐點名稱，繁體中文，15 字內")
    kcal: float = Field(description="總熱量 kcal")
    p: float = Field(description="蛋白質 g")
    c: float = Field(description="碳水化合物 g")
    f: float = Field(description="脂肪 g")
    note: str = Field(description="一句話說明看到什麼、估了多少份量，繁體中文")


PROMPT = """你是台灣的營養師。估算照片中「這一份」食物（整張照片看到的全部，飲料也算）的熱量和三大營養素。
依台灣常見份量與做法估計，看不清楚就用最常見的情況，不要拒答。"""


# ---------- 確認是登入 Fit App 的人 ----------

def verify_user(authorization: str) -> str:
    token = authorization[7:].strip() if authorization.lower().startswith("bearer ") else ""
    if not token:
        raise HTTPException(401, "login required")
    try:
        if EMULATOR:
            from google.auth import jwt
            claims = jwt.decode(token, verify=False)
        else:
            import google.auth.transport.requests
            from google.oauth2 import id_token
            claims = id_token.verify_firebase_token(
                token, google.auth.transport.requests.Request(), audience=FIREBASE_PROJECT)
    except Exception:
        raise HTTPException(401, "login required")
    if not claims or claims.get("aud") != FIREBASE_PROJECT or \
            claims.get("iss") != f"https://securetoken.google.com/{FIREBASE_PROJECT}" or not claims.get("sub"):
        raise HTTPException(401, "login required")
    uid = claims["sub"]
    email = str(claims.get("email") or "").lower()
    # Firebase 一個 email 只能註冊一個帳號，名單上的人註冊過，別人就冒用不了
    if "*" in ALLOWED_EMAILS:
        return uid
    if uid not in ALLOWED_UIDS and not (email and email in ALLOWED_EMAILS):
        raise HTTPException(403, "not allowed")
    return uid


# ---------- 防止被刷：每個帳號、全站每天的次數（Vercel 開好幾份程式時是大約的） ----------

used: dict[str, int] = defaultdict(int)
today = {"date": "", "count": 0}


def allow(uid: str) -> bool:
    date = time.strftime("%Y-%m-%d", time.gmtime())
    if today["date"] != date:
        today.update(date=date, count=0)
        used.clear()
    if used[uid] >= PER_USER or today["count"] >= DAILY_LIMIT:
        return False
    used[uid] += 1
    today["count"] += 1
    return True


# ---------- 呼叫 Gemini（測試時換成假的） ----------

class Quota(Exception):
    """所有模型的免費額度都用完了"""


_client = None


def generate(jpeg: bytes, hint: str) -> Estimate:
    global _client
    from google import genai
    from google.genai import errors, types

    if _client is None:
        # 指定 v1beta：新版套件預設用 v1，那裡沒有 -latest 的模型別名
        _client = genai.Client(api_key=API_KEY, http_options=types.HttpOptions(
            api_version="v1beta", timeout=int(TIMEOUT * 1000)))
    text = PROMPT + (f"\n使用者說這是：{hint}" if hint else "")
    quota = False
    for model in MODELS:
        try:
            res = _client.models.generate_content(
                model=model,
                contents=[types.Part.from_bytes(data=jpeg, mime_type="image/jpeg"), text],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=Estimate,
                    temperature=0.2,
                    max_output_tokens=1024,
                ),
            )
            return Estimate.model_validate_json(res.text)
        except errors.APIError as e:
            # 額度用完、這個模型不能用、Google 忙線：換下一個模型
            if e.code == 429:
                quota = True
            if e.code not in (429, 404, 500, 503):
                raise
    if quota:
        raise Quota()
    raise RuntimeError("no model worked")


def tidy(out: Estimate) -> dict:
    num = lambda x, top: max(0.0, min(top, round(float(x or 0), 1)))
    return {
        "name": (out.name or "").strip()[:40],
        "kcal": round(num(out.kcal, 9999)),
        "p": num(out.p, 999),
        "c": num(out.c, 999),
        "f": num(out.f, 999),
        "note": (out.note or "").strip()[:200],
    }


# ---------- API ----------

app = FastAPI(title="fit-app AI estimate", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.get("/health")
def health():
    # App 打開時會先問這裡：ai 是 true 才顯示「AI 估算」按鈕
    return {"ok": True, "ai": bool(API_KEY and (ALLOWED_EMAILS or ALLOWED_UIDS))}


@app.post("/estimate")
def estimate(body: EstimateIn, authorization: str = Header("")):
    uid = verify_user(authorization)
    if not API_KEY or not (ALLOWED_EMAILS or ALLOWED_UIDS):
        raise HTTPException(503, "ai not configured")
    try:
        jpeg = base64.b64decode(body.image, validate=True)
    except Exception:
        raise HTTPException(422, "bad image")
    if not jpeg.startswith(b"\xff\xd8"):
        raise HTTPException(422, "bad image")
    if not allow(uid):
        raise HTTPException(429, "daily limit")
    try:
        out = generate(jpeg, body.hint.strip())
    except Quota:
        raise HTTPException(429, "quota")
    except Exception:
        raise HTTPException(503, "ai failed")
    return tidy(out)
