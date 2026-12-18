"""瀏覽器測試共用的東西：網址、Firebase 模擬器、開一支手機、註冊登入、讀雲端資料。

每個測試 `from common import *`，由 run.py 依序執行（它會先開好網站、模擬器和假的後端）。
"""
import json
import random
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright  # noqa: F401  測試會用到

ROOT = Path(__file__).resolve().parents[2]  # fit-app/
HERE = Path(__file__).resolve().parent
URL = "http://localhost:8031/"
AUTH = "http://127.0.0.1:9099"
FS = "http://127.0.0.1:8089/v1/projects/demo-gymlog/databases/(default)/documents"
# 截圖放的地方：run.py 會傳 out/<測試名稱>
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "out" / Path(sys.argv[0]).stem
OUT.mkdir(parents=True, exist_ok=True)
EMU = ("localStorage.setItem('fitapp.welcome','off');" "window.FIREBASE_EMULATOR = {config: {apiKey: 'demo-key', projectId: 'demo-gymlog', authDomain: 'localhost'},"
       " auth: '127.0.0.1:9099', firestore: '127.0.0.1:8089'};")
PW = "test-pass-123"

# 「我的」大部分區塊預設收起來；測試要直接點裡面的按鈕，所以每個瀏覽器都設成全部展開
from playwright.sync_api import Browser as _Browser
_new_context = _Browser.new_context
def _me_open(self, *a, **k):
    c = _new_context(self, *a, **k)
    c.add_init_script("try{sessionStorage.setItem('fitapp.meopen','all')}catch(e){}")
    return c
_Browser.new_context = _me_open
fails, errors = [], []
now = int(time.time() * 1000)


def make_food_jpg(path: Path):
    """測試用的「餐點照片」：一張彩色橢圓的圖，不是真的照片"""
    from PIL import Image, ImageDraw
    rnd = random.Random(7)
    im = Image.new("RGB", (1600, 1200), (205, 160, 110))
    d = ImageDraw.Draw(im)
    for _ in range(400):
        x, y, w, h = rnd.randint(0, 1600), rnd.randint(0, 1200), rnd.randint(20, 120), rnd.randint(20, 120)
        d.ellipse((x, y, x + w, y + h), fill=tuple(rnd.randint(0, 255) for _ in range(3)))
    im.save(path, quality=90)


IMG_PATH = HERE / "food.jpg"
if not IMG_PATH.exists():
    make_food_jpg(IMG_PATH)
IMG = str(IMG_PATH)


def check(cond, msg):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def http(method, url, body=None, token=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, {}


def uid_of(email):
    st, r = http("POST", f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",
                 {"email": email, "password": PW, "returnSecureToken": True})
    return r.get("localId"), r.get("idToken")


def remote_docs(uid, col):
    st, r = http("GET", f"{FS}/users/{uid}/{col}?pageSize=500", token="owner")
    return [json.loads(d["fields"]["v"]["stringValue"]) for d in r.get("documents", [])]


def wait(cond, timeout=15):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.3)
    return False


def st_of(page):
    return page.evaluate("JSON.parse(JSON.stringify(state))")


def device(b, seed=None):
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    ctx.add_init_script(EMU)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.evaluate("localStorage.clear()")
    if seed:
        page.evaluate("s => localStorage.setItem('gymlog.v1', JSON.stringify(s))", seed)
    page.reload()
    return ctx, page


def sign_up(page, email, up=True):
    page.click("[data-tab=me]")
    try:
        # 雲端同步的程式從 Google 的網站下載（平常 0.3 秒），網路卡的時候會慢很多
        page.wait_for_selector("[data-action=cloud-email]", timeout=30000)
    except Exception:
        # 留下當時的畫面和帳號卡片的字，才查得出是下載慢、下載失敗還是別的問題
        page.screenshot(path=OUT / f"sign_up_stuck_{email.split('@')[0]}.png")
        print("sign_up stuck:", page.evaluate("(document.querySelector('#cloud-card') || document.body).innerText.slice(0, 200)"))
        raise
    page.click("[data-action=cloud-email]")
    page.fill("#ce-email", email)
    page.fill("#ce-pass", PW)
    page.click("[data-action=cloud-email-up]" if up else "[data-action=cloud-email-in]")
    page.wait_for_selector("#cloud-status[data-s=synced]", timeout=20000)


def add_meal(page, name, kcal):
    page.click("[data-tab=diet]")
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", name)
    page.fill("#mf-kcal", str(kcal))
    page.click("[data-action=diet-save]")


def photo_ids(uid):
    st, r = http("GET", f"{FS}/users/{uid}/photos?pageSize=50", token="owner")
    return {d["name"].split("/")[-1]: len(d["fields"]["v"]["stringValue"]) for d in r.get("documents", [])}


def save_and_dismiss(page):
    page.click("[data-action=diet-save]")
    page.wait_for_selector("#modal .share-preview", timeout=15000)
    check(page.inner_text("#modal h2").startswith("已儲存"), "share pops after saving photo")
    page.click("#modal .btn-ghost[data-action=close-modal]")
    page.wait_for_timeout(200)


def add_photo_meal(page, name, which=0):
    page.click("[data-tab=diet]")
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", name)
    page.fill("#mf-kcal", "500")
    page.locator("[data-photo-in]").nth(which).set_input_files(IMG)
    page.wait_for_selector("#mf-photo-box img.mf-photo[src^='data:image/jpeg']", timeout=10000)
