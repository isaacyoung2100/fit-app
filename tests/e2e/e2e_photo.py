"""Meal photos: camera/album input → compressed JPEG → IndexedDB on this phone only.
The meal syncs but the photo never goes to the cloud (not to a second phone, not to the admin); remove deletes."""
from common import *  # noqa: F401,F403

http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ca, A = device(b)
    sign_up(A, "her@test.dev")
    her, _ = uid_of("her@test.dev")

    # 1. 拍照按鈕：capture=environment；相簿按鈕：沒有 capture
    A.click("[data-tab=diet]"); A.click("[data-action=diet-add]")
    caps = A.eval_on_selector_all("[data-photo-in]", "els => els.map(e => e.getAttribute('capture'))")
    check(caps == ["environment", None], f"camera + album inputs {caps}")
    A.click("[data-action=close-modal]")

    add_photo_meal(A, "拍照便當", 0)
    src_len = A.eval_on_selector("#mf-photo-box img.mf-photo", "e => e.src.length")
    dims = A.eval_on_selector("#mf-photo-box img.mf-photo", "e => [e.naturalWidth, e.naturalHeight]")
    check(src_len < 280000, f"compressed size {src_len}")
    check(max(dims) == 1024, f"resized to {dims}")
    A.screenshot(path=OUT / "photo_form.png")
    save_and_dismiss(A)
    meal = next(m for m in st_of(A)["diet"]["meals"] if m["name"] == "拍照便當")
    pid = meal.get("pid")
    check(bool(pid) and "photo" not in meal, f"meal stores pid {pid}")
    check(wait(lambda: A.eval_on_selector(".meal-thumb", "e => (e.src || '').startsWith('data:image/jpeg')")), "thumbnail shows")
    A.wait_for_timeout(2000)
    check(pid not in photo_ids(her), "photo stays on this phone (not uploaded)")
    A.screenshot(path=OUT / "photo_list.png")

    # 2. 第二台手機：紀錄會同步，照片不會（照片只存在拍的那支手機）
    cb, B = device(b)
    sign_up(B, "her@test.dev", up=False)
    check(wait(lambda: len(st_of(B)["diet"]["meals"]) == 1), "B pulled meal")
    B.click("[data-tab=diet]")
    B.wait_for_timeout(1500)
    check(not B.evaluate("[...document.querySelectorAll('.meal-thumb')].some(e => (e.src||'').startsWith('data:image/jpeg'))"), "device B has no photo (photos are not synced)")

    # 3. 沒登入時拍 → 登入後也不會上傳
    cc, C = device(b)
    add_photo_meal(C, "離線拍的", 1)
    save_and_dismiss(C)
    pid2 = next(m for m in st_of(C)["diet"]["meals"] if m["name"] == "離線拍的")["pid"]
    sign_up(C, "solo@test.dev")
    solo, _ = uid_of("solo@test.dev")
    C.wait_for_timeout(2000)
    check(pid2 not in photo_ids(solo), "photo taken signed out stays local after sign-in")
    C.click("[data-tab=diet]")
    check(wait(lambda: C.evaluate("[...document.querySelectorAll('.meal-thumb')].some(e => (e.src||'').startsWith('data:image/jpeg'))")), "its thumbnail still shows")

    # 4. 管理者看她的紀錄：看得到餐點，看不到照片
    cd, D = device(b)
    sign_up(D, "admin@test.dev")
    admin, _ = uid_of("admin@test.dev")
    http("POST", f"{AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-gymlog/accounts:update",
         {"localId": admin, "emailVerified": True}, token="owner")
    D.click("[data-action=cloud-out]"); D.click("#modal .btn-primary")
    sign_up(D, "admin@test.dev", up=False)
    D.wait_for_selector("#cloud-view", timeout=15000)
    D.select_option("#cloud-view", her)
    D.wait_for_selector("#viewing", timeout=10000)
    D.click("[data-tab=diet]")
    check(wait(lambda: "拍照便當" in D.inner_text("#view")), "admin sees her meal")
    D.wait_for_timeout(1500)
    check(not D.evaluate("[...document.querySelectorAll('.meal-thumb')].some(e => (e.src||'').startsWith('data:image/jpeg'))"), "admin doesn't get her photo")
    # 陌生人讀不到
    st, r = http("POST", f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key",
                 {"email": "x@test.dev", "password": PW, "returnSecureToken": True})
    code, _ = http("GET", f"{FS}/users/{her}/photos/{pid}", token=r["idToken"])
    check(code == 403, f"stranger can't read her photo ({code})")

    # 5. 換一張再移除
    A.click(".meal-item"); A.wait_for_timeout(500)
    A.locator("[data-photo-in]").nth(1).set_input_files(IMG)
    A.wait_for_selector("#mf-photo-box img.mf-photo[src^='data:image/jpeg']")
    save_and_dismiss(A)
    pid3 = next(m for m in st_of(A)["diet"]["meals"] if m["name"] == "拍照便當")["pid"]
    check(pid3 != pid and pid3 not in photo_ids(her), "replace makes a new local photo")
    A.click(".meal-item"); A.wait_for_timeout(500)
    A.click("[data-action=diet-photo-del]")
    check(A.locator("#mf-photo-box img").count() == 0, "remove hides preview")
    A.click("[data-action=diet-save]")
    meal = next(m for m in st_of(A)["diet"]["meals"] if m["name"] == "拍照便當")
    check("pid" not in meal, "pid removed from meal")
    check(A.locator("#modal[open]").count() == 0, "no share popup when photo removed")
    check(wait(lambda: pid3 not in photo_ids(her)), "cloud photo deleted")
    check(wait(lambda: B.locator(".meal-thumb").count() == 0), "device B thumbnail gone")
    # 拍完馬上按儲存（照片還在壓縮）→ 照片不能漏
    A.click("[data-tab=diet]"); A.click("[data-action=diet-add]")
    A.fill("#mf-name", "急著存"); A.fill("#mf-kcal", "300")
    A.locator("[data-photo-in]").nth(0).set_input_files(IMG)
    A.click("[data-action=diet-save]")
    A.wait_for_selector("#modal .share-preview", timeout=15000)
    quick = next(m for m in st_of(A)["diet"]["meals"] if m["name"] == "急著存")
    check(bool(quick.get("pid")), "photo kept when saving immediately")
    # 分享只帶圖片
    A.evaluate("window.__shared = null; navigator.canShare = () => true; navigator.share = (d) => { window.__shared = { files: d.files.length, type: d.files[0].type, text: d.text || null }; return Promise.resolve(); }; true")
    A.click("[data-action=diet-share-go]"); A.wait_for_timeout(300)
    check(A.evaluate("window.__shared") == {"files": 1, "type": "image/jpeg", "text": None}, f"shares image only {A.evaluate('window.__shared')}")
    # 存完的分享視窗不再有「原始照片存到手機相簿」
    A.click("[data-tab=diet]"); A.click("[data-action=diet-add]")
    A.fill("#mf-name", "存相簿"); A.fill("#mf-kcal", "200")
    A.locator("[data-photo-in]").nth(0).set_input_files(IMG)
    A.click("[data-action=diet-save]")
    A.wait_for_selector("#modal .share-preview", timeout=15000)
    check(A.locator("text=原始照片存到手機相簿").count() == 0, "no save-original button in share popup")
    b.close()

print("errors:", errors, "FAILS:", fails)
