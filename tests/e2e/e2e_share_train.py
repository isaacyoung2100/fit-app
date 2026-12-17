"""分享訓練成果：今天 / 昨天 / 本週 / 本月，各主題的圖"""
import nowelcome  # noqa: F401
import base64
from common import *  # noqa: F401,F403
SEED = """(() => { const p = prog(); const D = 864e5; const t0 = new Date(); t0.setHours(12,0,0,0); const base = t0.getTime();
  const mk = (k, di, add) => { const d = p.days[di]; return { id: 's' + k, dayId: d.id, dayName: d.name, programId: p.id, unit: 'kg', startedAt: base - k * D, endedAt: base - k * D + 42 * 6e4, note: '', mood: null,
    items: d.items.map(([id, n, r], i) => ({ exId: id, target: r, sets: Array.from({ length: n }, () => ({ w: 20 + i * 7.5 + add, r })) })) }; };
  state.sessions = [mk(40, 0, 0), mk(39, 1, 0), mk(9, 2, 1), mk(8, 0, 2), mk(2, 1, 2), mk(1, 2, 2), mk(0, 0, 4)].sort((a, b) => a.startedAt - b.startedAt);
  const last = state.sessions[state.sessions.length - 1]; last.items[0].sets[2].d = [{ w: 12, r: 8 }];
  state.activities = [{ id: 'a1', type: 'swim', date: ymd(base - D), min: 40, level: 1, dist: 1000, at: 1 }, { id: 'a2', type: 'run', date: ymd(base), min: 25, level: 1, dist: 4, at: 2 }];
  saveState(); tab = 'data'; dataView = 'train'; render(); return true; })()"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for th in ("dark", "light", "cute"):
        c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        # 模擬手機可以分享檔案
        c.add_init_script("navigator.canShare = () => true; window.__shared = []; navigator.share = async (d) => { window.__shared.push({ n: d.files && d.files[0].name, size: d.files && d.files[0].size, text: d.text }); };")
        P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
        P.goto(URL); P.evaluate(f"localStorage.clear(); localStorage.setItem('fitapp.theme', '{th}')"); P.reload(); P.wait_for_timeout(400)
        P.evaluate(SEED); P.wait_for_timeout(200)
        P.click(".share-open"); P.wait_for_selector(".share-preview")
        check(P.inner_text(".share-seg .active") == "今天", f"{th}: opens on 今天")
        for per in ("today", "yesterday", "week", "month"):
            P.click(f".share-seg [data-v={per}]"); P.wait_for_selector(f".share-seg .active[data-v={per}]"); P.wait_for_timeout(300)
            d = P.evaluate("fetch(document.querySelector('.share-preview').src).then(r => r.blob()).then(b => new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); }))")
            (OUT / f"share_{th}_{per}.jpg").write_bytes(base64.b64decode(d.split(",")[1]))
        P.screenshot(path=OUT / f"share_modal_{th}.png")
        S = P.evaluate("(() => { const s = periodStats('week'), t = periodStats('today'); return { n: s.sessions.length, sets: s.sets, want: state.sessions.filter(x => x.startedAt >= startOfWeek(Date.now())).reduce((n, x) => n + sessionSetCount(x), 0), prs: t.prs.length }; })()")
        check(S["sets"] == S["want"] and S["prs"] > 0, f"{th}: stats {S}")
        P.click("[data-action=diet-share-go]"); P.wait_for_timeout(200)
        sh = P.evaluate("window.__shared")
        check(len(sh) == 1 and sh[0]["n"].startswith("FitApp_訓練_") and sh[0]["size"] > 20000, f"{th}: shares an image {sh}")
        # 單次紀錄的「分享」
        P.evaluate("closeModal(); document.querySelectorAll('details.session').forEach(d => d.open = true); true")
        P.locator("details.session [data-action=train-share]").last.click(); P.wait_for_selector(".share-preview")
        check(P.locator(".share-seg:not(.share-mode) .active").count() == 0, f"{th}: old session shares its own day")
        h0 = P.inner_text("#modal"); P.click(".share-mode button >> nth=1"); P.wait_for_timeout(1200); check(P.evaluate("shareAll") is True and P.locator(".share-seg:not(.share-mode) .active").count() == 0 and P.locator(".share-preview").count() == 1, f"{th}: toggle keeps the old day"); P.evaluate("shareAll = false")
        print(P.evaluate("shareText") if th == "dark" else "")
        # 沒練的期間
        P.evaluate("closeModal(); state.sessions = state.sessions.slice(0, 2); state.activities = []; saveState(); render(); true")
        P.click(".share-open"); P.wait_for_timeout(300)
        check("還沒有訓練紀錄" in P.inner_text("#modal"), f"{th}: empty period message")
        c.close()
    # 練完的視窗有分享
    c = b.new_context(viewport={"width": 390, "height": 844}); P = c.new_page(); P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(300)
    P.evaluate(SEED); P.evaluate("showSummary(state.sessions[state.sessions.length-1], []); true")
    P.click("#modal [data-action=train-share]"); P.wait_for_selector(".share-preview"); check(True, "summary → share")
print("errors", errors, "FAILS", fails)
