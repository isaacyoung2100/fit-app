"""電腦版登入後：好友頁的頁首（加好友、好友人數）、我的焦點卡跟著帳號更新"""
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ca, A = device(b); A.set_viewport_size({"width": 1280, "height": 800}); A.wait_for_timeout(300)
    cb, B = device(b)
    sign_up(A, "dana@test.dev"); sign_up(B, "eli@test.dev")
    # 我的：焦點卡顯示帳號，沒有登入按鈕
    check(wait(lambda: "dana@test.dev" in A.inner_text("#dk-prof-id")), "我的焦點卡顯示登入的帳號")
    check(A.locator(".dk-prof [data-action=dk-signin]").count() == 0, "登入後焦點卡沒有登入按鈕")
    # 好友：頁首的加好友，原本的按鈕藏起來
    A.click("[data-tab=friends]"); A.wait_for_timeout(300)
    check(A.locator(".dk-head [data-action=fr-add-open]").is_visible() and not A.locator(".fr-add-btn").is_visible(), "好友頁首有加好友，原本的按鈕藏起來")
    check("還沒有好友" in A.inner_text(".dk-head"), "頁首寫還沒有好友")
    B.click("[data-tab=friends]")
    assert wait(lambda: B.evaluate("window.cloud.social.get() && window.cloud.social.get().code")), "no code"
    kb = B.evaluate("window.cloud.social.get().code")
    A.click(".dk-head [data-action=fr-add-open]"); A.fill("#fr-code", kb); A.click("#modal [data-action=fr-add]")
    B.click("[data-tab=friends]"); check(wait(lambda: "想加你好友" in B.inner_text("#view")), "對方收到邀請"); B.click("[data-action=fr-accept]")
    check(wait(lambda: A.locator(".fr-row-btn").count() == 1), "電腦上看到好友")
    A.click("[data-tab=diet]"); A.click("[data-tab=friends]"); A.wait_for_timeout(300)
    check("1 位好友" in A.inner_text(".dk-head"), f"頁首寫好友人數 {A.inner_text('.dk-head')!r}")
    A.screenshot(path=str(OUT / "desk_friends.png"))
    A.click(".fr-row-btn"); A.wait_for_timeout(300)
    check(A.locator(".dk-head").count() == 0 and A.locator(".topbar").is_visible(), "點進好友：用原本的頁首")
    A.screenshot(path=str(OUT / "desk_friend_detail.png"))
print("errors", errors, "FAILS", fails)
