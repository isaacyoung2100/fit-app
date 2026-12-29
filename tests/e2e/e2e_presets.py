"""起始課表：練多久＋幾天 → 推薦的分法、可以換；每種組合的份量都合理；已經在用的人也能換一份"""
from common import *  # noqa: F401,F403
CHECK = """(() => { const bad = []; let n = 0; const big = { '胸肌': 0, '背部': 0, '臀腿': 0 };
  for (const [lv] of LEVELS) for (const d of [2, 3, 4, 5, 6]) for (const k of presetSplits(d, lv)) { n++; const p = presetProgram(d, k, lv), tag = `${lv}/${d}/${k}`;
    if (!p || p.days.length > d || p.days.length < 2) { bad.push(tag + ' days'); continue; }
    if (new Set(p.days.map((x) => x.id)).size !== p.days.length || new Set(p.days.map((x) => x.name)).size !== p.days.length) bad.push(tag + ' same day twice');
    if (!isPreset(p)) bad.push(tag + ' not recognised'); const q = structuredClone(p); q.days[0].items[0][1]++; if (isPreset(q)) bad.push(tag + ' edited still preset');
    const wk = { ...big };
    for (const x of p.days) { const ids = x.items.map((i) => i[0]); const sets = x.items.reduce((a, i) => a + i[1], 0);
      if (new Set(ids).size !== ids.length) bad.push(tag + ' ' + x.id + ' exercise twice'); if (x.items.length < 3 || x.items.length > 7) bad.push(tag + ' ' + x.id + ' ' + x.items.length + ' exercises');
      if (sets < 9 || sets > (lv === 'new' ? 15 : lv === 'mid' ? 19 : 24)) bad.push(tag + ' ' + x.id + ' ' + sets + ' sets');
      for (const [id, s] of x.items) { const e = p.exercises[id]; if (!e || !e.name || !e.muscle || e.group === '其他' || !exSub(e)) bad.push(tag + ' ' + id); else if (e.group in wk) wk[e.group] += s * d / p.days.length; } }
    const lo = lv === 'new' ? 5 : lv === 'mid' ? 7 : 8; for (const [g, v] of Object.entries(wk)) if (v < lo) bad.push(`${tag} ${g} ${v}/week`);
    if (lv === 'new' && ['squat', 'bench', 'bb-rdl', 'pull-up', 'bb-row'].some((id) => p.exercises[id])) bad.push(tag + ' barbell for beginners'); }
  return [n, bad]; })()"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(w=390, h=844, lang="zh-TW", raw=True):
        c = b.new_context(viewport={"width": w, "height": h}, locale=lang, device_scale_factor=2); c.add_init_script(EMU.replace("localStorage.setItem('fitapp.welcome','off');", "") if raw else EMU)
        P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); P.wait_for_function("typeof presetProgram==='function' && document.querySelector('#view')"); return c, P
    c, P = dev(); n, bad = P.evaluate(CHECK); check(n >= 30 and not bad, f"{n} combinations are sane {bad[:8]}")
    # 第一次設定：一頁兩題，預設新手 3 天
    P.locator("[data-action=wl-start]").first.click(); t = P.inner_text("#setup"); check("重訓練多久了" in t and "一週想練幾天" in t and "在哪" not in t, "two questions, no place question")
    check(P.locator(".su-seg .on").all_inner_texts()[1] == "3" and P.locator(".su-seg .on").first.inner_text().startswith("新手"), "defaults"); P.screenshot(path=OUT / "pr_days.png", full_page=True)
    P.click("[data-action=su-set][data-v='6']"); check("2～4 天就很夠" in P.inner_text(".su-tip"), "gentle note for beginners picking 6 days")
    P.click("[data-action=su-set][data-v=pro]"); check(P.inner_text(".su-tip") == "", "no note for experienced")
    P.click("[data-action=su-set][data-v='5']"); P.click("[data-action=su-next]"); P.click("[data-action=su-pick][data-k=diet][data-v='0']")
    t = P.inner_text("#setup"); check("推拉腿＋上下肢 5 日" in t and "槓鈴臥推" not in t and "五分化" not in t, "recommended split, others hidden"); P.locator(".su-days summary").first.click(); check("槓鈴臥推 4×6" in P.inner_text("#setup"), "tap a day to see its exercises"); P.screenshot(path=OUT / "pr_done.png", full_page=True)
    P.click("[data-action=su-more]"); t = P.inner_text("#setup"); check(P.locator(".su-sum .su-choice").count() == 3 and "推薦" in P.locator(".su-sum .su-choice").first.inner_text() and "一天專心練一個" in t, "three splits with one-line explanations"); P.screenshot(path=OUT / "pr_more.png", full_page=True)
    P.click("[data-action=su-pick][data-v=ul]"); t = P.inner_text("#setup"); check("上下肢二分化 4 日" in t and "4 天輪流練，一週練 5 次" in t, "switched, explains the rotation"); P.screenshot(path=OUT / "pr_ul.png", full_page=True)
    P.click("[data-action=su-finish]"); P.wait_for_timeout(300); s = P.evaluate("[prog().id, prog().days.length, perWeek()]"); check(s == ["fit-ul-4-pro", 4, 5], f"applied with a weekly goal of 5 {s}"); P.screenshot(path=OUT / "pr_train.png")
    c.close()
    # 四分化：一週 4 天的中手、老手才有；改回新手就換回推薦的
    c, P = dev(); P.locator("[data-action=wl-start]").first.click(); check(P.evaluate("LEVELS.map(([l]) => presetSplits(4, l).includes('four'))") == [False, True, True], "four-day split is not offered to beginners")
    P.click("[data-action=su-set][data-v=pro]"); P.click("[data-action=su-set][data-v='4']"); P.click("[data-action=su-next]"); P.click("[data-action=su-pick][data-k=diet][data-v='0']"); check("上下肢二分化 4 日" in P.inner_text("#setup"), "still recommends upper / lower")
    P.click("[data-action=su-more]"); check(P.locator(".su-sum .su-choice").count() == 3 and "四分化" in P.inner_text(".su-sum"), "three choices for 4 days"); P.screenshot(path=OUT / "pr_four_more.png", full_page=True)
    P.click("[data-action=su-pick][data-v=four]"); t = P.inner_text("#setup"); check(P.locator(".su-days strong").all_inner_texts() == ["胸", "背", "腿", "肩"] and "輪流練" not in t, "chest, back, legs, shoulders"); P.locator(".su-days summary").first.click(); P.screenshot(path=OUT / "pr_four.png", full_page=True)
    P.click("[data-action=su-back]"); P.click("[data-action=su-back]"); P.click("[data-action=su-set][data-v=new]"); P.click("[data-action=su-next]"); P.click("[data-action=su-pick][data-k=diet][data-v='0']"); check("上下肢二分化 4 日" in P.inner_text("#setup"), "back to beginner: recommended split again")
    P.click("[data-action=su-back]"); P.click("[data-action=su-back]"); P.click("[data-action=su-set][data-v=mid]"); P.click("[data-action=su-next]"); P.click("[data-action=su-pick][data-k=diet][data-v='0']")
    if P.locator("[data-action=su-pick][data-v=four]").count() == 0 and "四分化" not in P.inner_text("#setup"): P.click("[data-action=su-more]")
    if P.locator("[data-action=su-pick][data-v=four]").count(): P.click("[data-action=su-pick][data-v=four]")
    P.click("[data-action=su-finish]"); P.wait_for_timeout(300); s = P.evaluate("[prog().id, prog().title, prog().days.length, perWeek(), isPreset(prog())]"); check(s == ["fit-four-4-mid", "四分化", 4, 4, True], f"applied {s}"); P.screenshot(path=OUT / "pr_four_train.png"); c.close()
    # 我有自己的課表 → 上一步 → 改成配一份
    c, P = dev(); P.locator("[data-action=wl-start]").first.click(); P.click("[data-action=su-pick][data-v=own]"); P.click("[data-action=su-back]"); check(P.locator(".su-seg .on").count() == 2, "back from own program"); P.click("[data-action=su-next]"); P.click("[data-action=su-pick][data-k=diet][data-v='0']"); P.click("[data-action=su-finish]"); check(P.evaluate("prog().id") == "fit-full-3", "default beginner program"); c.close()
    # 已經在用的人：封存 → 幫我配一份新的
    c, P = dev(raw=False); P.evaluate("(() => { const p = prog(), d = p.days[0]; state.sessions = [{ id: 's1', dayId: d.id, dayName: d.name, programId: p.id, unit: 'kg', startedAt: Date.now() - 864e5, endedAt: Date.now() - 86e6, note: '', mood: null, items: d.items.map(([id, n, r]) => ({ exId: id, target: r, sets: [{ w: 40, r }] })) }]; saveState(); tab = 'me'; meView = 'plan'; render(); })()")
    old = P.evaluate("prog().title"); P.click("[data-action=arch-hub]"); P.click("#modal [data-action=plan-pick]"); check(P.is_visible("#setup") and P.locator(".su-own").count() == 0, "opens the same two questions")
    P.click("[data-action=su-skip]"); check(P.evaluate("prog().title") == old and P.is_visible(".tabbar"), "cancel changes nothing")
    P.click("[data-action=plan-edit]"); P.click("#view [data-action=plan-pick]"); P.click("[data-action=su-set][data-v=mid]"); P.click("[data-action=su-set][data-v='4']"); P.click("[data-action=su-next]"); t = P.inner_text("#setup"); check(old in t and "紀錄都會留著" in t and "kcal" not in t, "says what happens to the old one"); P.screenshot(path=OUT / "pr_switch.png", full_page=True)
    P.click("[data-action=su-finish]"); P.wait_for_timeout(300); r = P.evaluate("[prog().title, prog().days.length, state.archived.map((x) => x.title), state.sessions.length, perWeek(), exById(state.sessions[0].items[0].exId).name]"); check(r[0] == "上下肢二分化 4 日" and r[1] == 4 and r[2] == [old] and r[3] == 1 and r[4] == 4 and r[5] == "腿推機", f"switched, old one archived, record kept {r}")
    w = P.evaluate("(() => { const d = prog().days.find((x) => x.items.some(([id]) => id === 'leg-press')); startSession(d.id); return state.active.items.find((x) => x.exId === 'leg-press').sets[0].w; })()"); check(w == 40, f"last weight carries over to the same exercise {w}"); c.close()
    # 小螢幕、英文
    for w, lang in ((320, "zh-TW"), (320, "en-US"), (1280, "zh-TW")):
        c, P = dev(w, 640 if w < 400 else 800, lang); P.locator("[data-action=wl-start] >> visible=true").first.click(); P.click("[data-action=su-set][data-v=pro]"); P.screenshot(path=OUT / f"pr_{w}_{lang[:2]}_1.png", full_page=True)
        ok = lambda: P.evaluate("document.documentElement.scrollWidth <= innerWidth && ![...document.querySelectorAll('#setup button, #setup li, #setup b, #setup small')].some((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline'; })")
        check(ok(), f"{w} {lang} page 1 fits"); P.click("[data-action=su-next]"); P.click("[data-action=su-pick][data-k=diet][data-v='0']"); P.screenshot(path=OUT / f"pr_{w}_{lang[:2]}_2.png", full_page=True); check(ok(), f"{w} {lang} page 2 fits"); c.close()
print("errors", errors, "FAILS", fails)
