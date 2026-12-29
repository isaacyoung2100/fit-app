"""引體、雙槓撐體把體重算進去：訓練量、跟上次比、近 4 週進步；給別人看的數字不含體重"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:8031/"; fails = []; er = []
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("out/e2e_bodyload"); OUT.mkdir(parents=True, exist_ok=True)
def check(ok, m):
    print("ok  " if ok else "FAIL", m)
    if not ok: fails.append(m)
# rows：[幾天前, 動作, [[重量, 次數, [[遞減重量, 次數]]]]]；ws：{幾天前: 體重}
MAKE = """([rows, ws, unit]) => { const D = 864e5, now = Date.now();
  state.unit = unit; state.program = presetProgram('3'); const p = prog(), d = p.days[0];
  Object.assign(p.exercises, { pu: { name: '引體向上', group: '背部', unit }, row: { name: '美多斯划船', group: '背部', unit }, push: { name: '伏地挺身', group: '胸肌', unit }, dip: { name: '雙槓撐體', group: '胸肌', unit } });
  d.items = [['pu', 3, 8], ['row', 3, 8], ['push', 3, 12], ['dip', 3, 8]];
  state.sessions = rows.map(([ago, id, sets], k) => ({ id: 's' + k, dayId: d.id, dayName: d.name, programId: p.id, unit, startedAt: now - ago * D, endedAt: now - ago * D + 36e5, note: '', mood: null,
    items: [{ exId: id, target: 8, unit, sets: sets.map(([w, r, dd]) => ({ w, r, ...(dd ? { d: dd.map(([w, r]) => ({ w, r })) } : {}) })) }] })).sort((a, b) => a.startedAt - b.startedAt);
  state.diet.weights = Object.fromEntries(Object.entries(ws).map(([ago, kg]) => [ymd(now - ago * D), kg])); state.activities = []; saveState(); render(); return true; }"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(w=390, h=844, lang="zh-TW"):
        c = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, locale=lang); c.add_init_script("localStorage.setItem('fitapp.welcome','off')")
        g = c.new_page(); g.on("pageerror", lambda e: er.append(str(e))); g.goto(URL); g.wait_for_function("typeof prog==='function'"); g.wait_for_timeout(300); return g
    P = dev(); J = P.evaluate
    set_ = lambda rows, ws={}, unit="kg": J(MAKE, [rows, {str(k): v for k, v in ws.items()}, unit])
    vols = lambda: J("state.sessions.map((s) => Math.round(sessionVolume(s, state.unit) * 10) / 10)")

    # 哪些動作算
    yes = ["引體向上", "負重引體向上", "單槓引體", "雙槓撐體", "雙槓臂屈伸", "Pull-up", "Pull Ups", "Chin-ups", "Weighted Dips", "反手引體向上", "腰帶負重引體向上", "負重帶雙槓撐體", "助力帶引體向上", "反向握引體向上", "屈膝引體向上", "拉單槓", "單槓", "Weighted chins", "Pull-ups (legs straight)"]
    no = ["輔助引體向上機", "彈力帶引體向上", "雙槓舉腿", "棒式撐體", "椅子撐體", "伏地挺身", "捲腹", "槓鈴臥推", "啞鈴划船", "Assisted Pull-up", "Bench Dips", "Lat Pulldown", "Band Pull-up", "雙槓伏地挺身", "伏地撐體", "阻力帶引體向上", "助力引體向上", "雙槓提膝", "雙槓抬膝", "反向撐體", "Side Plank Dips", "Hip Dips", "澳式引體向上", "斜身引體向上", "水平引體", "Australian pull-ups", "Inverted pull-ups", "Chair dips", "Box dips", "雙槓卷腹", "雙槓收腿", "側撐體", "雙槓支撐", "雙槓屈膝", "單槓懸吊", "Dip bar knee raise", "Chin tucks"]
    r = J("([y, n]) => { const f = (name) => { prog().exercises.zz = { name, group: '其他' }; const r = countsBody('zz'); delete prog().exercises.zz; return r; }; return [y.filter((x) => !f(x)), n.filter(f)]; }", [yes, no])
    check(r == [[], []], f"算體重的動作挑對 {r}")

    # 訓練量：那天的體重；更早的用第一次記的；遞減組也算；別的動作不變
    set_([[20, "pu", [[0, 10]]], [10, "pu", [[5, 10]]], [2, "pu", [[10, 5, [[0, 5]]]]]], {15: 70, 3: 68})
    check(vols() == [700, 750, 78 * 5 + 68 * 5], f"引體的訓練量含那天的體重 {vols()}")
    set_([[5, "row", [[30, 10]]], [3, "push", [[0, 20]]]], {6: 70}); check(vols() == [300, 0], f"划船、伏地挺身不變 {vols()}")
    set_([[5, "pu", [[0, 10]]]]); check(vols() == [0] and "NaN" not in P.inner_text("body"), f"沒記過體重，跟以前一樣 {vols()}")
    set_([[5, "dip", [[10, 10]]]], {6: 70}, "lb"); check(vols() == [(10 + 154.5) * 10], f"用磅的人體重換成磅 {vols()}")

    # 跟上次比（自己看的，overviewData 用這個）
    own = lambda: J("(() => { const n = state.sessions.length, id = state.sessions[n - 1].items[0].exId, c = compareSets(exSetsIn(state.sessions[n - 1], id), exSetsIn(state.sessions[n - 2], id)); c.u = exUnit(id); return [c.kind, gainText(c), fromToText(c)]; })()")
    W = {30: 70}
    for now, prev, want, m in [
        ([[0, 9]], [[0, 8]], ["r", "+1 下", "8 → 9 下"], "多做一下是進步"),
        ([[5, 5]], [[0, 8]], ["w", "+5 kg", "8 下 → 5 × 5"], "開始加重是進步"),
        ([[5, 12]], [[10, 5]], ["r", "+7 下", "10 kg × 5 → 5 kg × 12"], "加重少一點、多做很多下，算進步"),
        ([[5, 5]], [[10, 5]], ["down", "", "5 kg × 5"], "加重變少、次數一樣是退步"),
        ([[0, 7]], [[0, 8]], ["down", "", "7 下"], "少做一下是退步"),
        ([[5, 14]], [[10, 3], [0, 12]], ["r", "+2 下", "自重 × 12 → 5 kg × 14"], "上次最強的是沒加重那組，寫對是哪一組"),
    ]:
        set_([[9, "pu", prev], [1, "pu", now]], W); check(own() == want, f"{m} {own()}")
    for a, c in ((70, 68), (68, 70)):
        set_([[9, "pu", [[0, 8]]], [1, "pu", [[0, 8]]]], {10: a, 2: c}); check(own()[0] == "same", f"只有體重 {a} → {c}：不算進步也不算退步 {own()}")
    set_([[9, "pu", [[10, 5]]], [1, "pu", [[5, 12]]]]); check(own()[0] == "down", f"沒記過體重就只看加重 {own()}")

    # 本週練兩次：一次一次比，不能加起來（以本週一為準，今天是週一也不會壞）
    mon = J("(Date.now() - startOfWeek(Date.now()).getTime()) / 864e5"); two = [mon * 0.6, mon * 0.2]; before = mon + 2
    for ex, w in (("pu", 0), ("pu", 5), ("row", 40)):
        set_([[before, ex, [[w, 8]] * 3]] + [[d, ex, [[w, 8]] * 3] for d in two], W); check(J("overviewData().up.length") == 0, f"{ex} {w}：一樣的內容練兩次，不算變強")
        set_([[before, ex, [[w, 8]] * 3], [two[0], ex, [[w, 9]] * 3], [two[1], ex, [[w, 7]] * 3]], W); r = J("overviewData().up.map((c) => [c.kind, gainText(c)])"); check(r == [["r", "+1 下"]], f"{ex} {w}：兩次裡有一次進步就算 {r}")
    set_([[before, "row", [[40, 8], [40, 5]]], [two[0], "row", [[40, 8], [40, 8]]]], W); r = J("overviewData().up.map((c) => c.kind)"); check(r == ["v"], f"同一次總量真的變多還是算 {r}")
    set_([[before, "pu", [[0, 8], [0, 3]]], [two[0], "pu", [[0, 7], [0, 7]]]], W); r = J("overviewData().up.map((c) => { c.u = 'kg'; return [c.kind, fromToText(c)]; })"); check(r == [["v", "每組加起來做得更多"]], f"最好的一組變少，不會寫「一樣」 {r}")
    set_([[before, "row", [[40, 8]]], [two[0], "row", [[40, 10]]]], W); r = J("(() => { const o = overviewData(); return [o.up.length, o.gain4[0].up]; })()"); check(r == [1, 1], f"同重量多做幾下，下面也算 1 個進步 {r}")
    # 加重少、次數多：算變強就不能同時說卡關
    set_([[before + 14, "pu", [[10, 5]]], [before + 7, "pu", [[10, 5]]], [before, "pu", [[10, 5]]], [two[1], "pu", [[5, 12]]]], W); r = J("(() => { const o = overviewData(); return [o.up.length, o.stuck.length]; })()"); check(r == [1, 0], f"變強就不會同時卡關 {r}")
    set_([[before + 7 * k, "pu", [[0, 8]]] for k in range(4)], W); check(J("overviewData().stuck.length") == 1, "四次都一樣還是會說卡關")

    # 「變強」「近 4 週」「卡關」「圖」四個地方不能互相矛盾
    see = lambda: J("(() => { const o = overviewData(), g = o.gain4.find((x) => x.g === '背部') || {}, u = o.up[0]; return { up: u ? [u.kind, gainText(u), fromToText(u)] : null, down: o.down.length, stuck: o.stuck.length, n: g.up, pct: Math.round((g.pct || 0) * 10) / 10 }; })()")
    B7, NOW = mon + 7, mon * 0.2
    set_([[B7, "pu", [[0, 8]]], [NOW, "pu", [[0, 9]]]], {B7: 75, NOW: 71}); v = see(); check(v["up"][0] == "r" and v["n"] == 1 and v["pct"] > 0, f"變瘦又多做一下：兩邊都說進步 {v}")
    set_([[B7, "pu", [[0, 8]]], [NOW, "pu", [[0, 7]]]], {B7: 70, NOW: 73}); v = see(); check(v["up"] is None and v["down"] == 1 and v["n"] == 0 and v["pct"] < 0, f"變胖又少做一下：兩邊都說退步 {v}")
    set_([[B7, "pu", [[0, 8]]], [NOW, "pu", [[0, 8]]]], {B7: 75, NOW: 71}); v = see(); check(v["up"] is None and v["down"] == 0 and v["pct"] == 0, f"只有變瘦：持平 {v}")
    set_([[B7, "pu", [[0, 8]]], [NOW, "pu", [[10, 1]]]], W); v = see(); check(v["up"][0] == "w" and v["pct"] >= 0, f"開始加重：不會同時寫負的 {v}")
    set_([[B7, "pu", [[5, 8], [0, 12], [0, 12]]], [NOW, "pu", [[5, 8], [5, 3]]]], W); v = see(); check(v["up"] is None, f"總共做比較少，不會說總量變多 {v}")
    set_([[B7, "pu", [[0, 8]]], [NOW, "pu", [[0, 8]] * 4]], W); v = see(); check(v["up"] == ["v", "總量 +300%", "最好的一組一樣，其他組做更多"], f"多做三組算總量變多 {v}")
    set_([[B7 + 14, "pu", [[10, 8]]], [B7 + 7, "pu", [[10, 8]]], [B7, "pu", [[10, 5]]], [NOW, "pu", [[5, 9]]]], W); v = see(); check(v["up"] and v["stuck"] == 0, f"變強就不列卡關 {v}")
    set_([[B7 + 7 * k, "pu", [[0, 8]]] for k in range(4)], {60: 70, B7: 71}); check(see()["stuck"] == 1, "只有體重變，一樣算卡關")
    bad = J("""() => { const R = (n) => Math.floor(Math.random() * n), D = 864e5, now = Date.now(), mon = startOfWeek(now).getTime(), out = []; const d = prog().days[0];
      for (let k = 0; k < 1500; k++) { const n = 2 + R(4), ts = [...Array(n)].map((_, i) => i ? mon - (i * 3 + 1) * D : (mon + now) / 2).reverse();
        state.sessions = ts.map((t, i) => ({ id: 'z' + i, dayId: d.id, dayName: d.name, programId: prog().id, unit: 'kg', startedAt: t, endedAt: t + 1, items: [{ exId: 'pu', target: 8, unit: 'kg', sets: [...Array(1 + R(4))].map(() => ({ w: R(3) * 5, r: 1 + R(12) })) }] }));
        state.diet.weights = Object.fromEntries(ts.map((t) => [ymd(t), 60 + R(300) / 10])); weighDays = null;
        const o = overviewData(), h = ts.length === 2 ? o.gain4[0] : null, u = o.up.length, dn = o.down.length;
        if ((u && o.stuck.length) || (h && ((u && h.pct < 0) || (dn && h.pct > 0) || (!u && !dn && h.pct) || (h.up && !u))) || !(o.month.vol >= 0)) out.push(JSON.stringify(state.sessions.map((s) => s.items[0].sets)));
      } return out.slice(0, 3); }"""); check(bad == [], f"隨機 1500 種紀錄，沒有互相矛盾 {bad}")

    # 近 4 週：引體進步、划船退步，背部是兩個的平均
    rows = [[8, "pu", [[0, 8]]], [8.1, "row", [[40, 8]]], [0.02, "pu", [[0, 10]]], [0.01, "row", [[36, 8]]]]
    set_(rows, W); g = J("overviewData().gain4.find((x) => x.g === '背部')")
    want = ((1 + 10 / 30) / (1 + 8 / 30) - 1) * 100
    check(g["n"] == 2 and g["up"] == 1 and abs(g["pct"] - (want - 10) / 2) < 0.01, f"背部把引體的進步也算進去 {g}")
    set_(rows); g = J("overviewData().gain4.find((x) => x.g === '背部')"); check(g["n"] == 1 and abs(g["pct"] + 10) < 0.01, f"沒記過體重，引體不列入 {g}")
    set_([[8, "pu", [[5, 8]]], [0.02, "pu", [[10, 8]]]], W); g = J("overviewData().gain4.find((x) => x.g === '背部')"); check(abs(g["pct"] - 100 * 5 / 75) < 0.01, f"加重 5 → 10 是 +7%，不是 +100% {g}")

    # 給別人看的不含體重：有沒有記體重，送出去的一模一樣
    snap = "JSON.stringify([sharedExtra(), sessionSetsOut(state.sessions[0]), periodStats('today').vol, periodStats('month').vol, periodStats('week').vol])"
    set_(rows + [[0.03, "dip", [[5, 8]]]], W); one = J(snap); set_(rows + [[0.03, "dip", [[5, 8]]]], {30: 95.5}); two = J(snap); set_(rows + [[0.03, "dip", [[5, 8]]]]); three = J(snap)
    check(one == two == three and "95.5" not in two, "好友和分享圖的數字看不出體重")
    # 分享的「變強」文字也不能算得出體重
    t = "JSON.stringify(periodStats('week').changes.map((c) => [c.kind, gainText(c), fromToText(c)]))"
    for now, prev in (([[5, 8]], [[10, 5]]), ([[5, 8], [0, 13]], [[10, 5], [0, 12]]), ([[0, 8]] * 3, [[0, 8], [0, 6]])):
        out = []
        for kg in (None, 50, 65, 90, 140):
            set_([[8, "pu", prev], [0.0001, "pu", now]], {30: kg} if kg else {}); out.append(J(t) + J("trainShareText(periodStats('today'))"))
        check(len(set(out)) == 1, f"體重從 50 到 140，分享的文字都一樣 {out[0][:60]}")

    # 體重有小數、總次數一樣但順序不同：圖不能卡死（以前會畫無限多條格線）
    for kg in (50.1, 57.3, 65.3, 72.3):
        set_([[9, "pu", [[0, 10], [0, 8], [0, 8]]], [2, "pu", [[0, 9], [0, 9], [0, 8]]]], {30: kg}); v = J("progressPoints('pu').map((x) => x.vol)"); check(v[0] == v[1], f"{kg} kg：一樣的量就是一樣 {v}")
    J("tab = 'data'; dataView = 'ex'; progressGroup = '背部'; progressEx = 'pu'; progressMetric = 'vol'; render(); true"); check("持平" in P.inner_text(".pg-now"), "訓練量的圖打得開，寫持平")
    check(J("lineChartHtml([{ t: 1, v: 1302.6, label: 'a', tip: '' }, { t: 2, v: 1302.6000000000001, label: 'b', tip: '' }]).length < 9000"), "差一點點的數字也不會畫無限多條線")
    # 紀錄很多時不會變慢
    set_([[k * 1.2 + 0.1, ("pu", "dip", "row")[k % 3], [[0 if k % 3 < 2 else 40, 8]] * 4] for k in range(600)], {k: 70 + k % 5 / 10 for k in range(700)}); ms = J("(() => { const t = performance.now(); for (let i = 0; i < 5; i++) overviewData(); return (performance.now() - t) / 5; })()"); check(ms < 60, f"600 次訓練、700 筆體重，總覽 {ms:.0f} 毫秒")

    # 改了體重，馬上用新的（不能留著舊的）
    set_([[5, "pu", [[0, 10]]]], {6: 70}); r = J("(() => { const v = () => sessionVolume(state.sessions[0], 'kg'), a = v(), k = Object.keys(state.diet.weights)[0]; state.diet.weights[k] = 80; saveState(); const b = v(); delete state.diet.weights[k]; saveState(); return [a, b, v()]; })()"); check(r == [700, 800, 0], f"改、刪體重馬上重算 {r}")

    # 畫面
    set_([[20, "pu", [[0, 6], [0, 6]]], [8, "pu", [[0, 8], [0, 7]]], [0.02, "pu", [[0, 10], [0, 8]]], [8.1, "row", [[40, 8]]], [0.01, "row", [[36, 8]]]], {21: 70, 3: 71.5})
    J("tab = 'data'; dataView = 'ex'; progressGroup = '背部'; progressEx = 'pu'; progressMetric = 'top'; render(); true"); P.wait_for_timeout(200)
    t = P.inner_text("#view"); check("每次最多做幾下" in t and "71.5 kg" in t and P.locator("[data-action=metric]").all_inner_texts() == ["次數", "訓練量"], "引體的頁面：次數、訓練量可以切換，寫出用的體重")
    P.screenshot(path=OUT / "reps.png")
    P.click("[data-action=metric][data-v=vol]"); t = P.inner_text("#view"); check("每次總訓練量（含體重）" in t and P.inner_text(".pg-now b") == "1287" and "最多紀錄" in t, f"切到訓練量 {P.inner_text('.pg-now')}")
    P.screenshot(path=OUT / "vol.png")
    J("progressEx = 'an'; progressEx = AN; render(); true"); t = P.inner_text(".an-exs"); check("自重" in t and "0 kg" not in t.replace("40 kg", ""), "肌群分析：徒手的寫自重，不寫 0 kg"); P.screenshot(path=OUT / "group.png")
    J("progressGroup = OV; progressEx = null; render(); true"); check("2 個動作，1 個進步" in P.inner_text("#view"), "總覽寫幾個進步"); P.screenshot(path=OUT / "overview.png", full_page=True)
    set_([[40, "pu", [[5, 8]]], [1, "pu", [[0, 12]]]], W); J("anWeeks = 4; progressGroup = '背部'; progressEx = AN; render(); true"); r = P.inner_text(".an-exs .an-ex-w").replace("\n", " "); check("5 kg → 自重" in r, f"以前有加重、現在沒有：單位寫在 5 後面 {r}")
    set_([[2, "pu", [[0, 8]]]]); J("progressGroup = '背部'; progressEx = 'pu'; render(); true"); check("記過體重之後" in P.inner_text("#view") and P.locator("[data-action=metric]").count() == 0, "沒記過體重：說明，沒有切換")
    J("progressGroup = '胸肌'; progressEx = 'push'; render(); true"); t = P.inner_text("#view"); check("那天的體重" not in t and "把體重算進去" not in t, "伏地挺身的頁面不變")
    E = dev(320, 640, "en-US"); E.evaluate(MAKE, [[[8, "pu", [[0, 8]]], [0.02, "pu", [[0, 10]]]], {"9": 70}, "kg"]); E.evaluate("tab = 'data'; dataView = 'ex'; progressGroup = '背部'; progressEx = 'pu'; progressMetric = 'vol'; render(); true"); E.wait_for_timeout(200)
    t = E.inner_text("#view .card"); check("with bodyweight" in t and not any("一" <= ch <= "鿿" for ch in t), "英文"); check(E.evaluate("document.documentElement.scrollWidth <= innerWidth"), "320 寬不破版"); E.screenshot(path=OUT / "en320.png")
    b.close()
print("errors", er, "FAILS", fails)
sys.exit(1 if fails or er else 0)
