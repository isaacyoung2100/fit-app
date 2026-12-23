"""Fit App「AI 估算」的後端（FastAPI，用 Dockerfile 跑在 Render；設定在根目錄的 render.yaml）

手機上的 Fit App 拍完餐點按「✨ AI 估算」，會把壓縮過的照片送到這裡；
這裡確認是登入 Fit App 的人，再用藏起來的金鑰請 Gemini 估熱量和三大營養素，
整理成數字送回去。照片不保存，也不寫進紀錄檔。

「身體組成」也走這裡（POST /inbody）：讀 InBody 報告照片上的數字，照片一樣不保存。

「匯入課表」也走這裡：使用者貼上任何格式的課表文字，請 Gemini 整理成 App 的課表格式。

休息提醒的推播也走這裡（POST /rest）：iPhone 把切到背景的 App 暫停，App 自己沒辦法在休息結束時跳通知，
所以打勾時把「幾秒後提醒」送來，這裡等到時間再用 Web Push 送通知。

好友貼貼紙、戳一下的通知（POST /friend/seal、/friend/nudge）：收的人把推播訂閱交給這裡加密，
加密後的字串放在給好友看的摘要裡（好友拿得到字串，但看不到真正的推播網址）。
好友貼貼紙時把字串送回來，這裡解開、確認兩個人真的是好友，再送固定的幾句話（不能自己打字）。

金鑰只放在部署平台的 Environment Variables（GEMINI_API_KEY、VAPID_PRIVATE_KEY），不進 GitHub、不進網頁。
"""

import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import threading
import time
from collections import defaultdict
from contextlib import contextmanager
from urllib.parse import quote, urlparse
from urllib.request import Request, urlopen

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

# ---------- 設定（都可以用部署平台的 Environment Variables 改） ----------

API_KEY = os.environ.get("GEMINI_API_KEY", "")
# 依序試：前一個額度用完或不能用就換下一個。免費方案能用的模型會變，必要時在 Variables 改 MODELS
MODELS = [m.strip() for m in os.environ.get("MODELS", "gemini-flash-latest,gemini-flash-lite-latest").split(",") if m.strip()]
FIREBASE_PROJECT = os.environ.get("FIREBASE_PROJECT", "fit-app-58275")
ALLOWED_ORIGINS = os.environ.get(
    "ALLOWED_ORIGINS",
    "https://fit-app-58275.web.app,https://fit-app-58275.firebaseapp.com,http://localhost:8031,http://127.0.0.1:8031",
).split(",")
# 只讓名單上的帳號用（Fit App 開放註冊，不能「登入就給用」）。沒設名單 = 誰都不能用
# ALLOWED_EMAILS：登入 Fit App 用的 email，逗號分隔；填 * 就是登入 Fit App 的人都可以
# ALLOWED_UIDS：Firebase 的 uid，逗號分隔
def parse_emails(text: str) -> set[str]:
    """名單是手動貼的：逗號、全形逗號、分號、空白、換行都可以分隔，多包的引號拿掉；不是 email 的不算"""
    items = (e.strip("\"'<>「」").lower() for e in re.split(r"[\s,，、;；]+", text))
    return {e for e in items if e == "*" or re.fullmatch(r"[^@]+@[^@]+\.[^@]+", e)}


ALLOWED_EMAILS = parse_emails(os.environ.get("ALLOWED_EMAILS", ""))
ALLOWED_UIDS = {u.strip() for u in os.environ.get("ALLOWED_UIDS", "").split(",") if u.strip()}
PER_USER = int(os.environ.get("PER_USER", "30"))         # 每個帳號每天最多幾次
DAILY_LIMIT = int(os.environ.get("DAILY_LIMIT", "200"))  # 全站每天最多幾次
AI_USER_PENDING = int(os.environ.get("AI_USER_PENDING", "2"))  # 每個帳號同時最多處理幾個 AI
AI_MAX_PENDING = int(os.environ.get("AI_MAX_PENDING", "20"))   # 全站同時最多幾個（後端一共約 40 條線，留一半給通知）
TIMEOUT = float(os.environ.get("TIMEOUT", "25"))
PROGRAM_TIMEOUT = float(os.environ.get("PROGRAM_TIMEOUT", "90"))  # 整理課表輸出比較長，多等一點
# 本機測試用 Firebase 模擬器時，它發的登入憑證沒有簽章；正式環境不要設這個
EMULATOR = bool(os.environ.get("FIREBASE_AUTH_EMULATOR_HOST"))

# 休息提醒推播：私密金鑰只放後端環境變數；公開的那把也寫在 App 裡
VAPID_PRIVATE = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
VAPID_SUB = os.environ.get("VAPID_SUB", "https://fit-app-58275.web.app")  # 推播服務要的聯絡方式：網址或 mailto
REST_MAX_WAIT = float(os.environ.get("REST_MAX_WAIT", "600"))  # 一個請求最多等這麼久（App 最長的休息是 5 分鐘；Render 一個請求可以等到 100 分鐘）
REST_PER_USER = int(os.environ.get("REST_PER_USER", "400"))     # 每個帳號每天最多幾次
REST_DAILY_LIMIT = int(os.environ.get("REST_DAILY_LIMIT", "3000"))  # 全站每天最多幾次
REST_MAX_PENDING = int(os.environ.get("REST_MAX_PENDING", "200"))   # 同時在等的最多幾個（全站）
REST_USER_PENDING = int(os.environ.get("REST_USER_PENDING", "5"))   # 同時在等的最多幾個（每個帳號）
REST_TITLE = {"zh": "休息結束，該上了！", "en": "Rest's over. Time for the next set!"}
FIRESTORE = os.environ.get("FIRESTORE_EMULATOR_HOST", "")
FRIEND_PER_USER = int(os.environ.get("FRIEND_PER_USER", "100"))         # 好友通知：每個帳號每天最多送幾次
FRIEND_DAILY_LIMIT = int(os.environ.get("FRIEND_DAILY_LIMIT", "3000"))  # 全站每天最多幾次
PUSH_HOSTS = ("push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com")

PHOTO_MAX = 400_000  # base64 字數；App 送來的照片壓到 28 萬字以內


class EstimateIn(BaseModel):
    image: str = Field(max_length=PHOTO_MAX)  # JPEG 的 base64（不含 data: 開頭）
    hint: str = Field("", max_length=40)      # 使用者已經填的餐點名稱
    lang: str = Field("zh", pattern=r"^(zh|en)$")  # App 的語言：zh 或 en


class Item(BaseModel):
    name: str = Field(description="這一樣東西（用指定的語言），例如：冰淇淋 1 球、粉圓、黑糖糖水")
    g: float = Field(description="估計重量 g（飲料、湯用 ml）")
    kcal: float = Field(description="這一樣的熱量 kcal")
    p: float = Field(description="蛋白質 g")
    c: float = Field(description="碳水 g")
    f: float = Field(description="脂肪 g")
    s: float = Field(description="其中的糖 g（含在碳水裡；加的糖、糖漿、煉乳、甜點的糖都算）")
    label: bool = Field(default=False, description="這一樣的數字是照照片裡的營養標示抄的才填 true；用估的填 false")


class Estimate(BaseModel):
    items: list[Item] = Field(description="照片裡每一樣分開估，配料、醬料、湯汁、糖水、飲料都要列")
    name: str = Field(description="餐點名稱，用指定的語言，簡短（中文 15 字內、英文 6 個字內）")
    note: str = Field(description="一句話說明份量的判斷，用指定的語言")


# ---------- 匯入課表 ----------

GROUPS = ["胸肌", "背部", "肩膀", "二頭肌", "三頭肌", "臀腿", "核心", "其他"]
TEXT_MAX = 8000


class ProgramIn(BaseModel):
    text: str = Field(max_length=TEXT_MAX)
    lang: str = Field("zh", pattern=r"^(zh|en)$")  # App 的語言：zh 或 en


class ExOut(BaseModel):
    key: str = Field(description="動作代號：英文小寫加連字號，例如 lat-pulldown、db-incline-press")
    name: str = Field(description="動作名稱，用指定的語言，照原文的叫法")
    muscle: str = Field(description="主要肌肉，用指定的語言，簡短，盡量寫到部位，例如 胸大肌上束、背闊肌、中三角肌、二頭肌長頭")
    group: str = Field(description="肌群分類，只能是這幾個中文字之一（英文版也一樣填中文）：" + "、".join(GROUPS))
    note: str = Field(description="這個動作的備註，照原文寫：插銷或座椅格數、動作要點、單邊、節奏等，100 字內；沒有就空字串")
    unit: str = Field(description="原文這個動作的重量明確用磅（lb、磅）才填 lb，其他一律填 kg")
    weight: float = Field(default=0, description="原文寫的這個動作目前用的重量，只填數字（單位看 unit）；寫了好幾個就填最重的；沒寫就填 0")


class DropOut(BaseModel):
    reps: int = Field(description="遞減那一段的次數")
    weight: float = Field(default=0, description="遞減那一段的重量，只填數字；沒寫就填 0")


class ItemOut(BaseModel):
    key: str = Field(description="對應 exercises 裡的 key")
    sets: int = Field(description="組數")
    reps: int = Field(description="目標次數；寫範圍（8-12）就填較大的數字")
    drops: list[DropOut] = Field(default_factory=list, description="遞減組：每組做完不休息、降重再做的那幾段，照順序；例如「6*8+2*10」是 reps 8、weight 6，drops 一段 reps 10、weight 2；沒有就空陣列")
    superset_next: bool = Field(default=False, description="這個動作跟同一天的下一個動作做超級組（輪流做、中間不休息）才填 true")


class DayOut(BaseModel):
    name: str = Field(description="這天的名稱，10 字內，照原文，例如 推1、上肢、Day A")
    focus: str = Field(description="這天練的部位，15 字內，例如 胸 ＋ 肩 ＋ 三頭")
    items: list[ItemOut]


class NoteOut(BaseModel):
    title: str
    body: str


class ProgramOut(BaseModel):
    title: str = Field(description="課表名稱，20 字內")
    subtitle: str = Field(description="一句話摘要，例如 一週四練 · 每次 12 組")
    exercises: list[ExOut]
    days: list[DayOut]
    notes: list[NoteOut] = Field(description="原文裡的設計理念、動作要點、目前用的重量等說明，照原文整理成幾段")


PROGRAM_PROMPT = """把下面使用者貼上的健身課表整理成指定的格式。
- 每個訓練日一個 day，照原文順序；同一個動作出現在不同天要用同一個 key
- 次數寫範圍就填較大的數字，範圍、節奏、單邊、插銷或座椅格數、這個動作的要點等寫進該動作的 note（不要丟掉）；整份課表的說明寫進 notes
- 遞減組（例如「6*8+2*10」：6 公斤 8 下，不休息降到 2 公斤再做 10 下）：reps、weight 填第一段，後面幾段填進 drops，組數照原文
- 超級組（兩三個動作輪流做、中間不休息）：照順序排在一起，除了最後一個，其他都填 superset_next
- 每個動作目前用的重量填進 weight；原文的設計理念、組數說明整理進 notes（屬於單一動作的要點放那個動作的 note），不要丟掉
- 不要自己新增原文沒有的訓練日；原文有寫動作就照原文的動作，不要多加
- 原文只寫肌群和組數、沒寫動作（例如「胸大肌上束5組、前三角肌3組」）：每個肌群挑一個健身房常見的動作，組數照原文，次數填 10，note 寫「AI 挑的動作」
{lang}
使用者貼上的課表：
"""


LANG_LINE = {
    "zh": "- 除了動作代號和 group，全部用繁體中文",
    "en": "- Write every name, muscle, focus, title, subtitle, note and notes in English (translate if the original is in another language). key stays lowercase English; group must still be one of the Chinese values listed",
}
FALLBACK = {
    "zh": {"ex": "未命名動作", "day": "第 {} 天", "title": "我的課表", "friend": "好友"},
    "en": {"ex": "Untitled exercise", "day": "Day {}", "title": "My program", "friend": "Friend"},
}


def slug(v: str) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9-]", "-", (v or "").lower())).strip("-")[:40]


def item_opts(it: ItemOut) -> list:
    """遞減、超級組：放在第 4 格，沒有就不放"""
    drop = [{"r": int(d.reps), **({"w": round(d.weight, 2)} if 0 < (d.weight or 0) <= 1000 else {})}
            for d in it.drops if 1 <= (d.reps or 0) <= 50][:3]
    o = {**({"drop": drop} if drop else {}), **({"ss": True} if it.superset_next else {})}
    return [o] if o else []


def tidy_program(out: ProgramOut, lang: str = "zh") -> dict:
    """整理成 App 的課表格式（App 會再檢查一次）"""
    fb = FALLBACK[lang]
    clip = lambda v, n: str(v or "").strip()[:n]
    clamp = lambda v, lo, hi, d: max(lo, min(hi, int(v))) if isinstance(v, (int, float)) and v else d
    exercises, keymap = {}, {}
    for i, ex in enumerate(out.exercises):
        key = slug(ex.key) or f"ex-{i + 1}"
        base, n = key, 2
        while key in exercises:
            key, n = f"{base[:36]}-{n}", n + 1
        keymap.setdefault(ex.key, key)
        exercises[key] = {
            "name": clip(ex.name, 40) or fb["ex"],
            "muscle": clip(ex.muscle, 20),
            "group": ex.group if ex.group in GROUPS else "其他",
            **({"note": clip(ex.note, 200)} if clip(ex.note, 200) else {}),
            "unit": "lb" if (ex.unit or "").strip().lower() == "lb" else "kg",  # 沒寫就是公斤
            **({"w": round(ex.weight, 2)} if 0 < (ex.weight or 0) <= 1000 else {}),
        }
    days = []
    for i, d in enumerate(out.days[:7]):
        items = [[keymap[it.key], clamp(it.sets, 1, 10, 3), clamp(it.reps, 1, 50, 10), *item_opts(it)]
                 for it in d.items if it.key in keymap][:15]
        if items and len(items[-1]) > 3 and items[-1][3].pop("ss", None) and not items[-1][3]:
            items[-1].pop()  # 最後一個動作不能再接下一個做超級組
        if items:
            days.append({"id": f"d{i + 1}", "color": len(days) % 6, "name": clip(d.name, 20) or fb["day"].format(i + 1),
                         "focus": clip(d.focus, 30), "items": items})
    return {
        "title": clip(out.title, 40) or fb["title"],
        "subtitle": clip(out.subtitle, 80),
        "exercises": exercises,
        "days": days,
        "notes": [{"title": clip(n.title, 30), "body": clip(n.body, 2000)} for n in out.notes[:10] if n.title or n.body],
    }


PROMPT = """你是台灣的營養師。估算照片中「這一份」食物（整張照片看到的全部，飲料也算）的熱量、三大營養素和糖。
先看照片裡有沒有包裝上的「營養標示」表格。有而且數字看得清楚的食品，照下面做，不要自己估：
- 抄「每份」那一欄，再乘以「本包裝含幾份」，算出吃完整包的量；使用者有說吃多少就照他說的。不要抄成「每 100 公克」或「每 100 毫升」那一欄；只有每 100 公克的話，用總重量換算。
- 熱量、蛋白質、脂肪、碳水化合物、糖都照標示，熱量不用跟營養素對齊（有膳食纖維時本來就對不上）。脂肪是總脂肪，不是飽和脂肪；鈉不用管。
- 這一樣的 label 填 true，note 寫「照包裝標示」和幾份。
- 標示模糊、被遮住或反光，有數字看不清楚，就用估的，label 填 false，note 請使用者重拍標示。
照片裡同時有標示和其他食物，標示的照抄，其他的用估的。
包裝正面印的熱量看得清楚，就照那個熱量，其他營養素配合它估，label 填 false。

沒有營養標示的食物這樣估：
1. 把看得到的每一樣分開列在 items：主食、每一種配料、醬料、湯汁或糖水、飲料。甜點和飲料特別注意糖漿、煉乳、奶精、冰淇淋、餅乾這些高熱量的東西，一樣都不要漏。
2. 依碗盤、餐具的大小判斷每一樣的重量，再用台灣常見做法估這一樣的熱量和營養素。寧可照實際偏多估，不要保守。
3. 每一樣的熱量要跟營養素對得上（約等於 蛋白質×4 + 碳水×4 + 脂肪×9）。
看不清楚就用最常見的情況，不要拒答。
"""


# ---------- 讀 InBody 報告 ----------

BODY_PHOTO_MAX = 1_200_000  # 報告的字小，照片比餐點大
REQUEST_MAX = BODY_PHOTO_MAX + 100_000  # 整個請求最多幾個位元組
BODY_TIMEOUT = float(os.environ.get("BODY_TIMEOUT", "45"))


class BodyIn(BaseModel):
    image: str = Field(max_length=BODY_PHOTO_MAX)  # JPEG 的 base64


def _n(desc: str):
    return Field(default=0, description=desc + "；沒有或看不清楚填 0")


class BodyOut(BaseModel):
    is_report: bool = Field(description="照片是 InBody 或類似的身體組成分析報告才填 true")
    date: str = Field(default="", description="檢測日期，格式 YYYY-MM-DD；沒有就空字串")
    kg: float = _n("體重 kg")
    smm: float = _n("骨骼肌重 SMM kg")
    fat: float = _n("體脂肪重 kg")
    pbf: float = _n("體脂肪率 PBF %")
    bmi: float = _n("身體質量指數 BMI")
    score: float = _n("InBody 評分（幾分）")
    bmr: float = _n("基礎代謝率 kcal")
    vfl: float = _n("內臟脂肪級別")
    waist: float = _n("腰圍 cm")
    whr: float = _n("腰臀圍比")
    ffm: float = _n("除脂體重 kg")
    smi: float = _n("SMI kg/m²")
    water: float = _n("身體總水重 kg")
    protein: float = _n("蛋白質重 kg")
    mineral: float = _n("礦物質重 kg")
    mla: float = _n("部位別肌肉：左手臂 kg（不是 %）")
    mra: float = _n("部位別肌肉：右手臂 kg")
    mtr: float = _n("部位別肌肉：軀幹 kg")
    mll: float = _n("部位別肌肉：左腿 kg")
    mrl: float = _n("部位別肌肉：右腿 kg")
    fla: float = _n("部位別脂肪：左手臂 kg（不是 %）")
    fra: float = _n("部位別脂肪：右手臂 kg")
    ftr: float = _n("部位別脂肪：軀幹 kg")
    fll: float = _n("部位別脂肪：左腿 kg")
    frl: float = _n("部位別脂肪：右腿 kg")


BODY_PROMPT = """這是一張身體組成分析報告（通常是 InBody）的照片。把報告上印刷的測量結果抄進指定的欄位。
- 只抄印刷的數字，一個字都不要猜、不要自己算。報告上可能有教練手寫的字、圈圈、箭頭和目標數字，全部忽略
- 括號裡的是標準範圍（例如 30.0~36.7），長條圖上的刻度也不是測量結果，不要抄
- 同一個數字常常印在好幾個地方（例如骨骼肌重在「肌肉脂肪分析」和「研究參數」都有）：一個地方被筆跡蓋住就看另一個地方，並互相核對小數點
- 部位別分析抄 kg，不要抄 %；左右照報告上標的「左」「右」
- 歷程紀錄有好幾次時，只抄這次（最新）的
- 看不清楚或報告沒有的填 0
- 不要輸出姓名、ID、電話"""

# 合理範圍（跟 App 的 body.js 一樣）；超出就當沒讀到
BODY_RANGE = {
    "kg": (20, 300), "smm": (5, 100), "fat": (0.5, 200), "pbf": (1, 75), "bmi": (8, 80), "score": (1, 150),
    "bmr": (500, 5000), "vfl": (1, 40), "waist": (30, 250), "whr": (0.4, 2), "ffm": (10, 200), "smi": (2, 20),
    "water": (5, 150), "protein": (1, 50), "mineral": (0.5, 15),
    **{f"m{k}": (0.2, 80) for k in ("la", "ra", "tr", "ll", "rl")},
    **{f"f{k}": (0.05, 80) for k in ("la", "ra", "tr", "ll", "rl")},
}


def tidy_body(out: BodyOut) -> dict:
    v = {}
    for k, (lo, hi) in BODY_RANGE.items():
        x = float(getattr(out, k) or 0)
        if lo <= x <= hi:
            v[k] = round(x, 2)
    date = (out.date or "").strip()
    try:
        time.strptime(date, "%Y-%m-%d")
    except ValueError:
        date = ""
    return {"date": date, "v": v}


# ---------- 休眠後剛醒來 ----------
# 免費主機閒置 15 分鐘會休眠，醒來約一分鐘；這段時間送來的請求會等到醒了才進得來

STARTED = time.time()
JUST_WOKE = 180  # 啟動後這幾秒內收到的請求，可能在門外等過


def waited(ts: float) -> float:
    """請求在門外等了幾秒：ts 是手機送出的時間（毫秒）。主機醒著時一律 0，手機時鐘不準才不會影響提醒"""
    now = time.time()
    if not ts or now - STARTED > JUST_WOKE:
        return 0.0
    return max(0.0, min(now - ts / 1000, float(JUST_WOKE)))


def warm():
    """先載入比較慢的套件，第一個人按 AI 才不用多等"""
    try:
        import google.auth.transport.requests  # noqa: F401
        from google.oauth2 import id_token  # noqa: F401
        import pywebpush  # noqa: F401
        from google import genai  # noqa: F401
    except Exception as e:
        print("warm failed:", type(e).__name__)


if os.environ.get("WARM") == "1":
    threading.Thread(target=warm, daemon=True).start()


# ---------- 確認是登入 Fit App 的人 ----------

def verify_token(authorization: str) -> tuple[str, str, str]:
    """登入 Fit App 的 Firebase 帳號（不看名單）：回傳 uid、email、token"""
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
    return claims["sub"], str(claims.get("email") or "").lower(), token


def verify_user(authorization: str) -> str:
    uid, email, _ = verify_token(authorization)
    # Firebase 一個 email 只能註冊一個帳號，名單上的人註冊過，別人就冒用不了
    if "*" in ALLOWED_EMAILS:
        return uid
    if uid not in ALLOWED_UIDS and not (email and email in ALLOWED_EMAILS):
        raise HTTPException(403, "not allowed")
    return uid


# ---------- 防止被刷：每個帳號、全站每天的 AI 次數 ----------
# 次數存在 Firestore 的 limits/{鑰匙}/days/{日期}_{uid} 和 {日期}_all，後端重新啟動也不會歸零。
# 鑰匙由推播私鑰算出來，只有後端知道；firestore.rules 只放它的 SHA-256，所以使用者讀不到也改不了。
# 資料庫連不上（或規則還沒發布）時只看記憶體的次數，重新啟動會歸零

used: dict[str, int] = defaultdict(int)
refunded: dict[str, int] = defaultdict(int)
REFUND_MAX = 3  # 每個帳號每天最多退回幾次，免得故意弄壞的內容可以一直呼叫
today = {"date": "", "count": 0}
busy: dict[str, int] = defaultdict(int)  # 每個帳號正在處理幾個
limit_lock = threading.Lock()
limit_db = {"ok": False, "at": 0.0}  # 最近一次有沒有存進資料庫


def today_tw() -> str:
    return time.strftime("%Y-%m-%d", time.gmtime(time.time() + 8 * 3600))  # 台灣時間半夜 12 點重新算


def limit_key() -> str:
    return hmac.new(VAPID_PRIVATE.encode(), b"fit-app limits v1", hashlib.sha256).hexdigest() if VAPID_PRIVATE else ""


def limit_hash() -> str:
    """firestore.rules 裡要填的那一串；公開沒關係，推不回鑰匙"""
    return hashlib.sha256(limit_key().encode()).hexdigest() if VAPID_PRIVATE else ""


def limit_call(path: str, body: dict | None = None) -> dict:
    """呼叫 Firestore REST。錯誤訊息不能印出來：網址裡有鑰匙"""
    base = f"http://{FIRESTORE}" if FIRESTORE else "https://firestore.googleapis.com"
    req = Request(f"{base}/v1/projects/{FIREBASE_PROJECT}/databases/(default)/documents{path}",
                  data=json.dumps(body).encode() if body is not None else None, headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=5) as r:
        return json.load(r)


def limit_doc(doc: str) -> str:
    return f"projects/{FIREBASE_PROJECT}/databases/(default)/documents/limits/{limit_key()}/days/{doc}"


def limit_add(date: str, uid: str, by: int) -> tuple[int, int] | None:
    """這個帳號和全站的次數一起加 by（不可分割，同時很多個也不會算錯），回傳加完的次數；存不了回傳 None"""
    if not VAPID_PRIVATE:
        return None
    writes = [{"update": {"name": limit_doc(f"{date}_{who}"), "fields": {}}, "updateMask": {"fieldPaths": []},
               "updateTransforms": [{"fieldPath": "n", "increment": {"integerValue": str(by)}}]} for who in (uid, "all")]
    try:
        res = limit_call(":commit", {"writes": writes})["writeResults"]
        mine, everyone = (int(r["transformResults"][0]["integerValue"]) for r in res)
        limit_db.update(ok=True, at=time.time())
        return mine, everyone
    except Exception as e:
        limit_db.update(ok=False, at=time.time())
        print(f"[limit] not saved: {type(e).__name__} {getattr(e, 'code', '')}", flush=True)
        return None


def limit_saved() -> bool:
    """次數現在存不存得進資料庫。不行的話最多每分鐘再試一次"""
    if not limit_db["ok"] and VAPID_PRIVATE and time.time() - limit_db["at"] > 60:
        limit_db["at"] = time.time()
        try:
            limit_call(f"/limits/{limit_key()}/days?pageSize=1")
            limit_db["ok"] = True
        except Exception:
            pass
    return limit_db["ok"]


def limit_clean(date: str):
    """每天第一次用的時候，把以前的次數刪掉"""
    try:
        for _ in range(20):
            docs = limit_call(f"/limits/{limit_key()}/days?pageSize=200").get("documents", [])
            old = [d["name"] for d in docs if d["name"].rsplit("/", 1)[1][:10] < date]
            if not old:
                return
            limit_call(":commit", {"writes": [{"delete": n} for n in old]})
    except Exception:
        pass


def allow(uid: str) -> bool:
    date = today_tw()
    with limit_lock:
        if today["date"] != date:
            today.update(date=date, count=0)
            used.clear()
            refunded.clear()
        # 記憶體裡就知道滿了：直接擋，不用花資料庫的額度
        if used[uid] >= PER_USER or today["count"] >= DAILY_LIMIT:
            return False
        used[uid] += 1
        today["count"] += 1
    saved = limit_add(date, uid, 1)
    if saved is None:
        return True
    mine, everyone = saved
    over = mine > PER_USER or everyone > DAILY_LIMIT
    if over:
        limit_add(date, uid, -1)
        mine, everyone = mine - 1, everyone - 1
    elif everyone == 1:
        threading.Thread(target=limit_clean, args=(date,), daemon=True).start()
    with limit_lock:
        if today["date"] == date:
            used[uid] = max(used[uid] - over, mine)
            today["count"] = max(today["count"] - over, everyone)
    return not over


def refund(uid: str):
    """AI 出錯不算次數（每天最多退 REFUND_MAX 次）"""
    with limit_lock:
        if refunded[uid] >= REFUND_MAX or used[uid] <= 0:
            return
        refunded[uid] += 1
        used[uid] -= 1
        today["count"] = max(0, today["count"] - 1)
        date = today["date"]
    limit_add(date, uid, -1)


@contextmanager
def ai_turn(uid: str):
    """用一次 AI：先佔位（同時太多就請他等一下）、算次數；出錯退回次數"""
    with limit_lock:
        if busy[uid] >= AI_USER_PENDING or sum(busy.values()) >= AI_MAX_PENDING:
            raise HTTPException(503, "busy")
        busy[uid] += 1
    try:
        if not allow(uid):
            raise HTTPException(429, "daily limit")
        try:
            yield
        except Quota:
            raise HTTPException(429, "quota")
        except Exception:
            refund(uid)
            raise HTTPException(503, "ai failed")
    finally:
        with limit_lock:
            busy[uid] -= 1
            if busy[uid] <= 0:
                busy.pop(uid, None)


# ---------- 呼叫 Gemini（測試時換成假的） ----------

class Quota(Exception):
    """所有模型的免費額度都用完了"""


_client = None


def ask(contents, schema, max_tokens: int, timeout: float):
    """依序試 MODELS，回傳照 schema 整理好的結果"""
    global _client
    from google import genai
    from google.genai import errors, types

    if _client is None:
        # 指定 v1beta：新版套件預設用 v1，那裡沒有 -latest 的模型別名
        _client = genai.Client(api_key=API_KEY, http_options=types.HttpOptions(
            api_version="v1beta", timeout=int(TIMEOUT * 1000)))
    if callable(contents):
        contents = contents(types)
    quota, last = False, None
    for model in MODELS:
        try:
            res = _client.models.generate_content(
                model=model,
                contents=contents,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=schema,
                    temperature=0.2,
                    max_output_tokens=max_tokens,
                    http_options=types.HttpOptions(timeout=int(timeout * 1000)),
                ),
            )
            return schema.model_validate_json(res.text)
        except errors.APIError as e:
            # 額度用完、這個模型不能用、Google 忙線：換下一個模型
            if e.code == 429:
                quota = True
            elif e.code not in (404, 500, 503, 504):
                raise
            last = e
        except Exception as e:
            # 逾時、輸出太長被截斷、回來的不是完整的 JSON：也換下一個模型再試
            last = e
        print(f"[ai] {model} failed: {last!r}"[:300], flush=True)  # 只記錯誤，不記使用者的內容
    if quota:
        raise Quota()
    raise RuntimeError(f"no model worked: {last!r}"[:300])


MEAL_LANG = {
    "zh": "name、note 和每一樣的 name 都用繁體中文。",
    "en": "Write name, note and every item name in English.",
}


def generate(jpeg: bytes, hint: str, lang: str = "zh") -> Estimate:
    text = PROMPT + MEAL_LANG[lang] + (f"\n使用者說這是：{hint}（如果有說吃多少，例如半碗、一半，每一樣都照那個份量估）" if hint else "")
    return ask(lambda types: [types.Part.from_bytes(data=jpeg, mime_type="image/jpeg"), text],
               Estimate, 4096, TIMEOUT)


def generate_body(jpeg: bytes) -> BodyOut:
    return ask(lambda types: [types.Part.from_bytes(data=jpeg, mime_type="image/jpeg"), BODY_PROMPT],
               BodyOut, 8192, BODY_TIMEOUT)


def generate_program(text: str, lang: str = "zh") -> ProgramOut:
    # 輸出上限放寬：會思考的模型，思考也算在輸出裡，太少會被截斷成不完整的 JSON
    return ask([PROGRAM_PROMPT.format(lang=LANG_LINE[lang]) + text], ProgramOut, 32768, PROGRAM_TIMEOUT)


def tidy(out: Estimate, lang: str = "zh") -> dict:
    """把每一樣加起來；備註列出每一樣，讓人看得出是怎麼算的"""
    num = lambda x, top: max(0.0, min(top, float(x or 0)))
    items = [i for i in out.items[:20] if (i.name or "").strip()]
    tot = {k: sum(num(getattr(i, k), 5000) for i in items) for k in ("kcal", "p", "c", "f", "s")}
    # 用估的：熱量跟營養素對不上時，用營養素換算的（比較不會漏）。照標示抄的就是準的，不改
    guess = {k: sum(num(getattr(i, k), 5000) for i in items if not i.label) for k in ("kcal", "p", "c", "f")}
    est = guess["p"] * 4 + guess["c"] * 4 + guess["f"] * 9
    kcal = tot["kcal"] - guess["kcal"] + max(guess["kcal"], est)
    sep, bar = ("、", "｜") if lang == "zh" else (", ", " | ")
    parts = sep.join(f"{i.name.strip()[:16 if lang == 'zh' else 28]} {round(num(i.kcal, 5000))}" for i in items)
    note = ((out.note or "").strip()[:80 if lang == "zh" else 160] + (bar if out.note and parts else "") + parts)[:300]
    return {
        "name": (out.name or "").strip()[:40],
        "kcal": round(min(kcal, 9999)),
        "p": round(min(tot["p"], 999), 1),
        "c": round(min(tot["c"], 999), 1),
        "f": round(min(tot["f"], 999), 1),
        "s": round(min(tot["s"], tot["c"], 999), 1),
        "note": note,
        "label": bool(items) and all(i.label for i in items),  # 全部照包裝標示抄的
    }


# ---------- API ----------

app = FastAPI(title="fit-app AI estimate", docs_url=None, redoc_url=None)


class BodyLimit:
    """上傳的內容太大就不收，不然幾個很大的請求就會把記憶體用完（登入檢查是在收完之後才做）"""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        size = dict(scope["headers"]).get(b"content-length", b"0")
        if not size.isdigit() or int(size) > REQUEST_MAX:
            return await JSONResponse({"detail": "too large"}, 413)(scope, receive, send)
        got = 0

        async def limited():
            nonlocal got
            msg = await receive()
            got += len(msg.get("body", b""))
            if got > REQUEST_MAX:  # 沒說多大、分段送的
                raise HTTPException(413, "too large")
            return msg
        await self.app(scope, limited, send)


app.add_middleware(BodyLimit)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
)


def vapid_public() -> str:
    """推播私鑰對應的公開金鑰：要跟 App 的 VAPID_PUBLIC 一樣，不一樣就是貼錯了。格式不對回傳空字串"""
    if not VAPID_PRIVATE:
        return ""
    try:
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        from py_vapid import Vapid
        raw = Vapid.from_raw(VAPID_PRIVATE.encode()).public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        return base64.urlsafe_b64encode(raw).decode().rstrip("=")
    except Exception:
        return ""


@app.get("/health")
def health():
    # App 打開時會先問這裡：ai 是 true 才顯示「AI 估算」按鈕；push 是 true 才能開背景的休息提醒
    return {"ok": True, "ai": bool(API_KEY and (ALLOWED_EMAILS or ALLOWED_UIDS)), "push": bool(VAPID_PRIVATE), "key": vapid_public(),
            # saved：AI 次數有存進資料庫；limits：firestore.rules 裡要填的那一串
            "saved": limit_saved(), "limits": limit_hash()}


# ---------- 休息提醒推播 ----------

class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class PushSub(BaseModel):
    endpoint: str = Field(max_length=1000)
    keys: PushKeys


class RestIn(BaseModel):
    sub: PushSub
    id: str = Field(min_length=1, max_length=40)  # 這次休息的代號；App 跳過休息就把代號清掉，這裡就不送
    delay: float = Field(ge=0, le=600)            # 幾秒後提醒
    body: str = Field("", max_length=120)  # 下一組是什麼
    ts: float = Field(0, ge=0)                    # 手機送出的時間（毫秒）：主機剛醒來時扣掉等的時間
    lang: str = Field("zh", pattern=r"^(zh|en)$")  # App 的語言：zh 或 en


rest_used: dict[str, int] = defaultdict(int)
rest_day = {"date": "", "count": 0}
rest_pending = {"n": 0}
rest_waiting: dict[str, int] = defaultdict(int)  # 每個帳號同時在等幾個


def rest_allow(uid: str) -> bool:
    date = time.strftime("%Y-%m-%d", time.gmtime())
    if rest_day["date"] != date:
        rest_day.update(date=date, count=0)
        rest_used.clear()
    if rest_used[uid] >= REST_PER_USER or rest_day["count"] >= REST_DAILY_LIMIT or rest_pending["n"] >= REST_MAX_PENDING \
            or rest_waiting[uid] >= REST_USER_PENDING:
        return False
    rest_used[uid] += 1
    rest_day["count"] += 1
    # 檢查完馬上佔位，中間不能有 await，不然同時送很多個會一起通過。用完要呼叫 rest_release
    rest_pending["n"] += 1
    rest_waiting[uid] += 1
    return True


def rest_release(uid: str):
    rest_pending["n"] -= 1
    rest_waiting[uid] -= 1
    if rest_waiting[uid] <= 0:
        rest_waiting.pop(uid, None)


def bearer(authorization: str) -> str:
    return authorization[7:].strip() if authorization.lower().startswith("bearer ") else ""


@app.post("/ai/check")
def ai_check(authorization: str = Header("")):
    """App 登入後先問：這個帳號能不能用 AI（名單上才可以）。不能用的人 App 就不顯示 AI 按鈕"""
    verify_user(authorization)
    return {"ok": True}


@app.post("/rest/check")
def rest_check(authorization: str = Header("")):
    """App 打開開關時先問：這個帳號能不能用推播（登入就可以，有次數上限）"""
    verify_token(authorization)
    if not VAPID_PRIVATE:
        raise HTTPException(503, "push not configured")
    return {"ok": True}


def push_host_ok(endpoint: str) -> bool:
    u = urlparse(endpoint)
    host = (u.hostname or "").lower()
    return u.scheme == "https" and any(host == h or host.endswith("." + h) for h in PUSH_HOSTS)


def current_rest(uid: str, token: str) -> str | None:
    """App 現在的休息代號（存在 Firestore users/{uid} 的 rest）；讀不到回傳 None"""
    base = f"http://{FIRESTORE}" if FIRESTORE else "https://firestore.googleapis.com"
    url = f"{base}/v1/projects/{FIREBASE_PROJECT}/databases/(default)/documents/users/{quote(uid)}?mask.fieldPaths=rest"
    try:
        with urlopen(Request(url, headers={"Authorization": f"Bearer {token}"}), timeout=8) as r:
            doc = json.load(r)
        return doc.get("fields", {}).get("rest", {}).get("stringValue", "")
    except Exception:
        return None


def rest_log(uid: str, token: str, step: str, rid: str, status: int = 0):
    """把這次推播走到哪一步記在 users/{uid} 的 restLog，App 的「測試通知」讀來顯示（寫不進去就算了）。
    只記測試的那幾次：平常每組都記的話，人多會把資料庫的免費額度用完"""
    if not rid.startswith("test-"):
        return
    base = f"http://{FIRESTORE}" if FIRESTORE else "https://firestore.googleapis.com"
    url = f"{base}/v1/projects/{FIREBASE_PROJECT}/databases/(default)/documents/users/{quote(uid)}?updateMask.fieldPaths=restLog"
    v = json.dumps({"step": step, "id": rid, "status": status, "at": int(time.time() * 1000)})
    body = json.dumps({"fields": {"restLog": {"stringValue": v}}}).encode()
    try:
        req = Request(url, data=body, method="PATCH", headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        with urlopen(req, timeout=8):
            pass
    except Exception:
        pass


def send_push(sub: PushSub, payload: dict, topic: str = "rest") -> int:
    """送出去；回傳推播服務的狀態碼（訂閱失效是 404 / 410）"""
    from pywebpush import WebPushException, webpush
    from py_vapid import Vapid
    try:
        r = webpush(
            subscription_info=sub.model_dump(),
            data=json.dumps(payload, ensure_ascii=False),
            vapid_private_key=Vapid.from_raw(VAPID_PRIVATE.encode()),
            vapid_claims={"sub": VAPID_SUB},
            ttl=60,
            headers={"Urgency": "high", "Topic": topic},
            timeout=10,
        )
        return r.status_code
    except WebPushException as e:
        return e.response.status_code if e.response is not None else 502


@app.post("/rest")
async def rest_push(body: RestIn, authorization: str = Header("")):
    # 登入就能用：只能推給推播服務、標題固定、每人和全站都有上限。驗證會連網，不能卡住其他人在等的提醒
    uid, _, token = await asyncio.to_thread(verify_token, authorization)
    if not VAPID_PRIVATE:
        raise HTTPException(503, "push not configured")
    if not push_host_ok(body.sub.endpoint):
        raise HTTPException(422, "bad endpoint")
    if not rest_allow(uid):
        raise HTTPException(429, "limit")
    try:
        delay = max(0.0, body.delay - waited(body.ts))
        await asyncio.to_thread(rest_log, uid, token, "waiting", body.id)
        # 等到休息結束（App 切到背景也沒關係，這裡照樣在等）
        await asyncio.sleep(min(delay, REST_MAX_WAIT))
    finally:
        rest_release(uid)
    now = await asyncio.to_thread(current_rest, uid, token)
    if now is not None and now != body.id:
        await asyncio.to_thread(rest_log, uid, token, "cancelled", body.id)
        return {"sent": False, "reason": "cancelled"}
    status = await asyncio.to_thread(send_push, body.sub, {"title": REST_TITLE[body.lang], "body": body.body, "id": body.id})
    await asyncio.to_thread(rest_log, uid, token, "sent" if 200 <= status < 300 else "rejected", body.id, status)
    if status in (404, 410):
        raise HTTPException(410, "subscription gone")
    return {"sent": 200 <= status < 300, "status": status}


# ---------- 好友的貼紙、戳一下 ----------
# 跟 App 的 STICKERS 一樣；只能送這幾句
FRIEND_STICKERS = {
    "strong": "💪 太強了", "fire": "🔥 好猛", "clap": "👏 拍拍手", "proud": "🥹 以你為榮", "king": "👑 健身之王", "love": "❤️ 愛你",
    "turtle": "🐢 就這？", "lazy": "😴 又偷懶", "leg": "🦵 腿呢？", "chicken": "🍗 練完吃雞排？", "watch": "👀 我在看喔", "go": "🏃 快去練！",
    "target": "🎯 目標呢？", "promise": "🤥 說好的呢？",
}
FRIEND_STICKERS_EN = {
    "strong": "💪 So strong", "fire": "🔥 Beast", "clap": "👏 Applause", "proud": "🥹 So proud", "king": "👑 Gym king", "love": "❤️ Love you",
    "turtle": "🐢 That's it?", "lazy": "😴 Slacking again", "leg": "🦵 Skipped leg day?", "chicken": "🍗 Fried chicken after?", "watch": "👀 I'm watching", "go": "🏃 Go train!",
    "target": "🎯 What about your goal?", "promise": "🤥 You promised!",
}
UID_RE = r"^[A-Za-z0-9_-]{1,128}$"


class SealIn(BaseModel):
    sub: PushSub
    lang: str = Field("zh", pattern=r"^(zh|en)$")  # App 的語言：zh 或 en  # 收的人的語言：好友通知用這個語言寫


class NudgeIn(BaseModel):
    to: str = Field(pattern=UID_RE)
    seal: str = Field(min_length=20, max_length=4000)
    s: str = Field(max_length=20)
    k: str = Field(pattern=r"^(\d{4}-\d{2}-\d{2}|n\d{1,15}|[pg]\d{4}-\d{2}-\d{2})$")


friend_used: dict[str, int] = defaultdict(int)
friend_day = {"date": "", "count": 0}


def friend_allow(uid: str) -> bool:
    date = time.strftime("%Y-%m-%d", time.gmtime())
    if friend_day["date"] != date:
        friend_day.update(date=date, count=0)
        friend_used.clear()
    if friend_used[uid] >= FRIEND_PER_USER or friend_day["count"] >= FRIEND_DAILY_LIMIT:
        return False
    friend_used[uid] += 1
    friend_day["count"] += 1
    return True


def seal_key() -> bytes:
    # 從推播私鑰衍生，不用另外設金鑰；換掉私鑰的話，大家重開一次通知就好
    return hmac.new(VAPID_PRIVATE.encode(), b"fit-app friend push v1", hashlib.sha256).digest()


def seal(uid: str, sub: PushSub, lang: str = "zh") -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    nonce = os.urandom(12)
    data = json.dumps({"u": uid, "s": sub.model_dump(), **({"l": lang} if lang != "zh" else {})}, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(nonce + AESGCM(seal_key()).encrypt(nonce, data, b"friend")).decode().rstrip("=")


def unseal(text: str) -> tuple[str, PushSub, str] | None:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    try:
        raw = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
        d = json.loads(AESGCM(seal_key()).decrypt(raw[:12], raw[12:], b"friend"))
        return str(d["u"]), PushSub(**d["s"]), "en" if d.get("l") == "en" else "zh"  # 以前的字串沒有語言：中文
    except Exception:
        return None


def friend_name(me: str, other: str, token: str) -> str | None:
    """用送的人自己的登入讀好友關係 links/{a_b}：是好友就回傳送的人在那裡的名字（沒取名是空字串），不是回傳 None"""
    lid = "_".join(sorted([me, other]))
    base = f"http://{FIRESTORE}" if FIRESTORE else "https://firestore.googleapis.com"
    url = f"{base}/v1/projects/{FIREBASE_PROJECT}/databases/(default)/documents/links/{quote(lid)}"
    try:
        with urlopen(Request(url, headers={"Authorization": f"Bearer {token}"}), timeout=8) as r:
            f = json.load(r).get("fields", {})
    except Exception:
        return None
    members = [v.get("stringValue") for v in f.get("members", {}).get("arrayValue", {}).get("values", [])]
    if f.get("ok", {}).get("booleanValue") is not True or sorted(members) != sorted([me, other]):
        return None
    name = f.get("names", {}).get("mapValue", {}).get("fields", {}).get(me, {}).get("stringValue", "")
    return name.strip()[:20]


def nudge_text(k: str, s: str, lang: str = "zh") -> str:
    if lang == "en":
        label = FRIEND_STICKERS_EN[s]
        if k.startswith("p"):
            return f"poked you: {label}"
        if k.startswith("g"):
            return f"left {label} on your weekly goal"
        if k.startswith("n"):
            return f"left {label} on your note"
        return f"left {label} on your {int(k[5:7])}/{int(k[8:10])} workout"
    if k.startswith("p"):
        return f"戳了你一下：{FRIEND_STICKERS[s]}"
    if k.startswith("g"):
        return f"在你的每週目標貼了 {FRIEND_STICKERS[s]}"
    if k.startswith("n"):
        return f"在你的便利貼貼了 {FRIEND_STICKERS[s]}"
    return f"在你 {int(k[5:7])}/{int(k[8:10])} 的訓練貼了 {FRIEND_STICKERS[s]}"


@app.post("/friend/seal")
def friend_seal(body: SealIn, authorization: str = Header("")):
    """收的人打開「好友通知」：把推播訂閱加密起來交回去（只有這裡解得開）"""
    uid, _, _ = verify_token(authorization)  # 好友通知不用在名單上：送之前會確認是好友，而且很便宜
    if not VAPID_PRIVATE:
        raise HTTPException(503, "push not configured")
    if not push_host_ok(body.sub.endpoint):
        raise HTTPException(422, "bad endpoint")
    return {"seal": seal(uid, body.sub, body.lang)}


@app.post("/friend/nudge")
def friend_nudge(body: NudgeIn, authorization: str = Header("")):
    uid, _, token = verify_token(authorization)
    if not VAPID_PRIVATE:
        raise HTTPException(503, "push not configured")
    if body.s not in FRIEND_STICKERS or body.to == uid:
        raise HTTPException(422, "bad sticker")
    opened = unseal(body.seal)
    if not opened or opened[0] != body.to or not push_host_ok(opened[1].endpoint):
        raise HTTPException(422, "bad seal")
    name = friend_name(uid, body.to, token)
    if name is None:
        raise HTTPException(403, "not friends")
    if not friend_allow(uid):
        raise HTTPException(429, "limit")
    lang = opened[2]
    status = send_push(opened[1], {"title": name or FALLBACK[lang]["friend"], "body": nudge_text(body.k, body.s, lang), "tag": "friend", "url": "./#friends"}, "friend")
    return {"sent": 200 <= status < 300, "gone": status in (404, 410)}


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
    with ai_turn(uid):
        out = generate(jpeg, body.hint.strip(), body.lang)
    return tidy(out, body.lang)


@app.post("/inbody")
def inbody(body: BodyIn, authorization: str = Header("")):
    """InBody 報告的照片 → 數字。照片不保存、不寫進紀錄檔"""
    uid = verify_user(authorization)
    if not API_KEY or not (ALLOWED_EMAILS or ALLOWED_UIDS):
        raise HTTPException(503, "ai not configured")
    try:
        jpeg = base64.b64decode(body.image, validate=True)
    except Exception:
        raise HTTPException(422, "bad image")
    if not jpeg.startswith(b"\xff\xd8"):
        raise HTTPException(422, "bad image")
    with ai_turn(uid):
        out = generate_body(jpeg)
    res = tidy_body(out)
    if not out.is_report or not res["v"]:
        raise HTTPException(422, "not a report")
    return res


@app.post("/program")
def program(body: ProgramIn, authorization: str = Header("")):
    uid = verify_user(authorization)
    if not API_KEY or not (ALLOWED_EMAILS or ALLOWED_UIDS):
        raise HTTPException(503, "ai not configured")
    text = body.text.strip()
    if len(text) < 10:
        raise HTTPException(422, "too short")
    with ai_turn(uid):
        out = tidy_program(generate_program(text, body.lang), body.lang)
    if not out["days"]:
        raise HTTPException(422, "no program")
    return out
