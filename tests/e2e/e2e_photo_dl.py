from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ca, A = device(b)
    sign_up(A, "her@test.dev")
    add_photo_meal(A, "三明治", 1)
    check(A.locator("#mf-photo-box .photo-dl").count() == 1, "download button on fresh photo")
    A.locator("#mf-photo-box").screenshot(path=OUT / "photo_dl_fresh.png")
    import os
    # 手機：走分享選單（這裡攔下來看傳了什麼檔）
    A.evaluate("window.__shared = null; navigator.canShare = () => true; navigator.share = async (d) => { window.__shared = {n: d.files[0].name, s: d.files[0].size, t: !!d.text}; }; true")
    A.click(".photo-dl"); A.wait_for_timeout(300)
    sh = A.evaluate("window.__shared")
    print("fresh share:", sh, "original", os.path.getsize(IMG))
    check(sh and sh["s"] == os.path.getsize(IMG) and not sh["t"], "fresh photo shares the original file only")
    # 不能分享的瀏覽器：直接下載
    A.evaluate("navigator.canShare = undefined; true")
    check(A.locator("#mf-photo-box img.mf-photo").count() == 1, "form still open after download")
    save_and_dismiss(A)
    A.click(".meal-item >> nth=0")
    A.wait_for_selector("#mf-photo-box img.mf-photo[src^='data:']")
    with A.expect_download() as d:
        A.click(".photo-dl")
    print("saved download:", d.value.suggested_filename, os.path.getsize(d.value.path()))
    check(os.path.getsize(d.value.path()) > 1000, "saved photo downloads")
    A.screenshot(path=OUT / "photo_dl_saved.png")
    # 沒有照片時沒有按鈕
    A.click("[data-action=diet-photo-del]")
    check(A.locator(".photo-dl").count() == 0, "no button without photo")
    b.close()
print("errors:", errors, "FAILS:", fails)
