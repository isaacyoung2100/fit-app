"""定案前總檢查抓到的問題，不要再回來：換動作選錯、同一動作分兩段、直接放棄、換課表蓋掉改過名的動作和單位、確認視窗、徒手 0 kg、好友邀請、iPad 橫放"""
import re
from common import *  # noqa: F401,F403
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
READY = "typeof prog==='function' && typeof presetProgram==='function' && document.querySelector('#view').children.length>0"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(w=390, h=844, lang="zh-TW", js="", **k):
        c = b.new_context(viewport={"width": w, "height": h}, locale=lang, has_touch=True, **k); c.add_init_script(EMU + js)
        P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); P.wait_for_function(READY); return P
    P = dev()
    # 改過名字的起始動作：原本的還選得到，選到的就是那一個
    P.evaluate("""state.program = presetProgram(3, 'full', 'new'); prog().exercises['chest-press'].name = '史密斯臥推'; state.sessions = []; saveState(); startSession('fa'); tab = 'train'; render()""")
    P.click("[data-action=live-pick]:not([data-i])"); P.locator(".pick", has_text="坐姿胸推機").click()
    r = P.evaluate("(() => { const it = state.active.items.at(-1); return [exById(it.exId).name, it.exId !== 'chest-press', exById('chest-press').name]; })()"); check(r == ["坐姿胸推機", True, "史密斯臥推"], f"the picked exercise is the one added {r}")
    # 同一個動作做兩段：上次、進步、比較都算在一起
    r = P.evaluate("""(() => { discardSession(); const t = Date.now() - 864e5, s = (w, n) => Array.from({ length: n }, () => ({ w, r: 8 }));
      state.sessions = [{ id: 'q1', dayId: 'fa', dayName: '全身 A', programId: prog().id, unit: 'kg', startedAt: t, endedAt: t + 3e6, items: [{ exId: 'cable-row', target: 10, sets: s(50, 1) }, { exId: 'crunch', target: 12, sets: [{ w: 0, r: 12 }] }, { exId: 'cable-row', target: 10, sets: s(60, 2) }] }];
      saveState(); return [lastFor('cable-row').sets.map((x) => x.w), progressPoints('cable-row').map((x) => [x.top.w, x.sets.length]), exSetsIn(state.sessions[0], 'cable-row').length, sharedExtra().prog.find((x) => x.n === '滑輪划船').p.map((q) => q[1])]; })()""")
    check(r == [[50, 60, 60], [[60, 3]], 3, [60]], f"an exercise done in two parts counts as one {r}")
    # 沒動過直接回去；打過字、加過組就先問
    P.evaluate("startSession('fa')"); P.click("#si-cancel"); check(P.evaluate("!state.active"), "untouched workout: cancel goes straight back")
    P.evaluate("startSession('fa')"); P.locator(".set input[data-field=w]").first.fill("37.5"); P.click("#si-cancel"); check(P.locator("[data-confirm='1']").count() == 1 and P.evaluate("!!state.active"), "typed something: asks first")
    P.click("[data-confirm='0']"); check(P.evaluate("state.active.items[0].sets[0].w") == 37.5, "and keeps it"); P.evaluate("discardSession(); startSession('fa')")
    P.locator("[data-action=add-set]").first.click(); P.click("#si-cancel"); check(P.locator("[data-confirm='1']").count() == 1, "added a set: asks first"); P.click("[data-confirm='1']"); check(P.evaluate("!state.active"), "discarded")
    # 休息排的推播：重新整理後按略過也會取消
    P.evaluate("startSession('fa'); startRest(90); restPushId = 'push1'; keepRest()"); P.reload(); P.wait_for_function(READY); P.wait_for_function("!!window.cloud")
    r = P.evaluate("(() => { const calls = []; window.cloud = { ...window.cloud, signedIn: () => true, setRest: (v) => { calls.push(v); return Promise.resolve(); } }; const id = restPushId; stopRest(); return [id, calls]; })()"); check(r == ["push1", [""]], f"skip after a reload cancels the notification {r}")
    P.evaluate("discardSession()")
    # 從視窗裡問的確認：點外面、按 Esc 都回到原本的視窗
    P.evaluate("openModal('<h2>編輯</h2><input id=zz>'); document.querySelector('#zz').value = '打到一半'; window.__r = 'wait'; confirmDialog('刪除？', '', '刪除', true).then((v) => window.__r = v); true")
    P.wait_for_timeout(100); P.keyboard.press("Escape"); P.wait_for_timeout(300); check(P.evaluate("[window.__r, document.querySelector('#modal').open, document.querySelector('#zz')?.value]") == [False, True, "打到一半"], "Esc goes back to the form")
    P.evaluate("window.__r = 'wait'; confirmDialog('刪除？', '', '刪除', true).then((v) => window.__r = v); true"); P.wait_for_timeout(100); P.mouse.click(8, 8); P.wait_for_timeout(300)
    check(P.evaluate("[window.__r, document.querySelector('#modal').open, document.querySelector('#zz')?.value]") == [False, True, "打到一半"], "tapping outside goes back too")
    P.evaluate("window.__r = 'wait'; confirmDialog('刪除？', '', '刪除', true).then((v) => window.__r = v); true"); P.click("[data-confirm='1']"); P.wait_for_timeout(200); check(P.evaluate("[window.__r, document.querySelector('#modal').open]") == [True, False], "OK still closes")
    P.evaluate("confirmDialog('一般的問題', '').then((v) => window.__r = v); true"); P.wait_for_timeout(100); P.keyboard.press("Escape"); P.wait_for_timeout(200); check(P.evaluate("[window.__r, document.querySelector('#modal').open]") == [False, False], "a plain question just closes")
    # 換一份起始課表：改過名的動作不被蓋掉、單位和重量照舊、每週目標跟著課表走
    r = P.evaluate("""(() => { const t = Date.now() - 864e5; state.archived = []; delete state.features.goal; state.program = presetProgram(3, 'full', 'new'); const E = prog().exercises;
      E['chest-press'] = { ...E['chest-press'], name: '史密斯臥推', note: '椅子第 5 格', w: 40, wAt: Date.now() }; E['leg-press'] = { ...E['leg-press'], unit: 'lb', w: 210, wAt: Date.now() };
      state.sessions = [{ id: 'q2', dayId: 'fa', dayName: '全身 A', programId: prog().id, unit: 'kg', startedAt: t, endedAt: t + 3e6, items: [{ exId: 'chest-press', target: 10, sets: [{ w: 40, r: 10 }] }, { exId: 'leg-press', unit: 'lb', target: 10, sets: [{ w: 200, r: 10 }] }] }]; saveState();
      setup = { mode: 'plan', step: 'plan', days: 5, level: 'new', split: 'ul' }; applySetup(); const N = prog().exercises, id = prog().days[0].items[0][0], lp = prog().days.flatMap((d) => d.items).map((x) => x[0]).find((x) => N[x].name === '腿推機');
      return [exById('chest-press').name, N[id].name, id !== 'chest-press', !N[id].note && !N[id].w, exUnit(lp), N[lp].w, liveItem(lp, 1, 10, Date.now()).sets[0].w, prog().days.length, perWeek()]; })()""")
    check(r == ["史密斯臥推", "坐姿胸推機", True, True, "lb", 210, 210, 4, 5], f"a new program leaves renamed exercises and lb alone {r}")
    r = P.evaluate("(() => { restoreProgram(state.archived[0].id); return [prog().days.length, perWeek()]; })()"); check(r == [3, 3], f"going back to the old program: goal follows it {r}")
    r = P.evaluate("(() => { state.archived = []; state.program = presetProgram(5, 'ul', 'new'); saveState(); state = loadState(); const w = perWeek(); prog().days.pop(); return [w, cleanProgram({ ...prog(), week: 99 }).week ?? null]; })()"); check(r == [5, None], f"times a week survives a reload, junk dropped {r}")
    # 換過語言的同一個動作還是同一個；沒動過的舊起始課表不會留下來
    r = P.evaluate("(() => { state.program = presetProgram(3, 'full', 'new'); prog().exercises['leg-press'].name = 'Leg press'; return [sameEx('腿推機', 'Leg press'), sameEx('腿推機', '哈克深蹲'), Object.keys(mergeSameName(presetProgram(4, 'ul', 'new'), prog().exercises).exercises).includes('leg-press')]; })()"); check(r == [True, False, True], f"same exercise in both languages {r}")
    r = P.evaluate("""(() => { const D = [['a', '全身 A', '腿 ＋ 胸 ＋ 背', [['leg-press', 3, 10], ['chest-press', 3, 10], ['cable-row', 3, 10], ['crunch', 2, 12]]], ['b', '全身 B', '臀腿 ＋ 背 ＋ 肩', [['rdl', 3, 10], ['lat-pulldown', 3, 10], ['db-shoulder-press', 3, 10], ['db-curl', 2, 12]]], ['c', '全身 C', '臀 ＋ 上胸 ＋ 手臂', [['hip-thrust', 3, 10], ['db-incline-press', 3, 10], ['lateral-raise', 3, 12], ['cable-triceps', 2, 12]]]];
      const mk = () => cleanProgram({ id: 'fit-full-3', title: '全身三日', exercises: Object.fromEntries(D.flatMap((d) => d[3]).map(([id]) => [id, PRESET_EX[id]])), days: D.map(([id, name, focus, items], i) => ({ id, name, focus, items, color: i })) }); const x = mk(), y = mk(); y.days[0].items[0][1] = 4; return [isPreset(x), isPreset(y)]; })()"""); check(r == [True, False], f"old starter program recognised, an edited one kept {r}")
    # 匯入的名字只差大小寫、空白或語言，也沒寫單位：磅照舊
    r = P.evaluate("""['Leg Press', '腿 推機', '腿推機'].map((n) => { state.program = presetProgram(3, 'full', 'new'); Object.assign(prog().exercises['leg-press'], { unit: 'lb', w: 200, wAt: Date.now() });
      planImportDraft = adoptProgram(programFromText(`Day 1\\n${n} 3x10\\n坐姿胸推機 3x10`).program).program; applyPlanImport(); const x = prog().exercises['leg-press']; return [x.unit, x.w]; })"""); check(r == [["lb", 200]] * 3, f"import keeps lb {r}")
    # 加訓練日不會讓每週目標變少；分成兩段的動作破紀錄只列一次
    r = P.evaluate("""(() => { state.program = presetProgram(6, 'ul', 'new'); tab = 'me'; meView = 'plan'; planEditing = true; render(); const out = [perWeek()]; for (let i = 0; i < 2; i++) { document.querySelector('[data-action=day-add]').click(); out.push(perWeek()); } return out; })()"""); check(r == [6, 6, 6], f"adding days never lowers the weekly goal {r}")
    r = P.evaluate("""(() => { state.program = presetProgram(3, 'full', 'new'); const t = Date.now() - 864e5, S = (w) => [{ w, r: 8, done: true }]; state.sessions = [{ id: 'p1', dayId: 'fa', dayName: '全身 A', programId: prog().id, unit: 'kg', startedAt: t, endedAt: t + 3e6, items: [{ exId: 'cable-row', target: 10, sets: S(20) }] }];
      startSession('fa'); state.active.items = [{ exId: 'cable-row', unit: 'kg', target: 10, planned: 1, sets: S(25) }, { exId: 'crunch', unit: 'kg', target: 10, planned: 1, sets: S(0) }, { exId: 'cable-row', unit: 'kg', target: 10, planned: 1, sets: S(25) }]; finishSession(); const n = document.querySelector('#modal').innerText.split('滑輪划船').length - 1; closeModal(); return n; })()"""); check(r == 1, f"a record is listed once {r}")
    # 剛重新打開、還沒登入好就 +30 秒：之前排的通知也會取消
    r = P.evaluate("""(async () => { const calls = []; let on = false; window.cloud = { ...window.cloud, signedIn: () => on, setRest: (v) => { calls.push(v); return Promise.resolve(); } }; startSession('fa'); restPushId = 'old'; startRest(60); on = true; await new Promise((ok) => setTimeout(ok, 1200)); stopRest(); discardSession(); return calls; })()"""); check(r == [""], f"old notification cancelled once signed in {r}")
    ALL = "Object.entries(PRESET_FOR).flatMap(([n, ks]) => ks.flatMap((k) => LEVELS.map(([l]) => presetProgram(+n, k, l))))"; zh = P.evaluate(ALL)
    # 徒手的動作：不寫 0 kg
    r = P.evaluate("""(() => { const D = 864e5, b0 = Date.now(); state.program = presetProgram(3, 'full', 'new'); state.sessions = [22, 17, 12, 8, 1].map((k) => ({ id: 'z' + k, dayId: 'fa', dayName: '全身 A', programId: prog().id, unit: 'kg', startedAt: b0 - k * D, endedAt: b0 - k * D + 3e6, items: [{ exId: 'crunch', target: 12, sets: [{ w: 0, r: 10 }] }, { exId: 'leg-press', target: 10, sets: [{ w: 55, r: 10 }] }] })); saveState();
      tab = 'data'; dataView = 'ex'; render(); return overviewData().stuck.map((x) => x.id); })()"""); check("crunch" in r, f"stuck exercise {r}")
    t = P.inner_text("#view"); z = re.findall(r".*(?<![\d.])0 kg.*", t); check(not z, f"stats never say 0 kg {z}")
    bw = {"prog": [{"n": "引體向上", "g": "背部", "u": "kg", "p": [["2026-12-01", 0, 5], ["2026-12-20", 0, 12]]}], "list": [], "xs": []}
    t = P.evaluate("(sh) => { const d = document.createElement('div'); d.innerHTML = friendProgHtml(sh); return d.textContent.replace(/\\s+/g, ' '); }", bw); check("+7" in t and "5 下 → 現在 12 下" in t and "0 kg" not in t, "friend's bodyweight progress in reps: " + t[:120])
    # 邀請已經送出過：不再問
    r = P.evaluate("""(async () => { localStorage.setItem(FR_INVITE, 'ABCD2345'); inviteAsked = false; const s = { code: 'ZZZZ2222', mineReady: true, links: [{ uid: 'bob', mine: true, ok: false }] };
      window.cloud = { ...window.cloud, social: { ...window.cloud.social, get: () => s, lookup: async () => ({ uid: 'bob', name: '小波' }) } }; await checkInvite(); return [localStorage.getItem(FR_INVITE), document.querySelector('#modal').open, document.querySelector('#toast').textContent]; })()""")
    check(r[0] is None and not r[1] and "等小波接受" in r[2], f"a pending invite isn't asked again {r}")
    # 電腦版飲食：沒記就不寫赤字
    D = dev(1280, 800); D.evaluate("state.features.diet = true; state.diet.meals = []; saveState(); tab = 'diet'; dietDate = null; render()"); t = D.inner_text(".dk-pair"); check("—" in t and "今天" in t and "kcal" not in t.split("7 天平均")[0], "empty day shows a dash: " + t.replace("\n", " "))
    D.click("[data-action=diet-prev]"); check("這天" in D.inner_text(".dk-pair"), "another day isn't called today")
    # 英文：課表名稱不會被切掉、窄手機的運動種類字不重疊
    E = dev(360, 740, "en-US"); t = E.evaluate("Object.entries(PRESET_FOR).flatMap(([n, ks]) => ks.map((k) => presetProgram(+n, k, 'pro').title))"); check(all(x.endswith("days") or "muscle" in x for x in t), f"titles complete {t}")
    r = E.evaluate("(l) => [l.length, l.filter((x) => !isPreset(x)).map((x) => x.id), isPreset({ ...l[0], days: l[0].days.map((d) => ({ ...d, name: '自己取的' })) })]", zh); check(r[0] > 20 and r[1] == [] and not r[2], f"untouched starter programs recognised in the other language {r}")
    for w in (320, 360, 390):
        E.set_viewport_size({"width": w, "height": 740}); E.evaluate("document.documentElement.style.setProperty('--fs', 1.25); openActivityForm()"); E.wait_for_timeout(150)
        over = E.evaluate("[...document.querySelectorAll('.act-types-5 .act-type')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent.trim())"); check(E.locator(".act-types-5").count() == 1 and not over, f"{w}px largest text: names fit {over}"); E.evaluate("closeModal()")
    # iPad 主畫面版橫放：標題在選單下面；直放照舊
    I = dev(1180, 820, js="Object.defineProperty(navigator,'standalone',{get:()=>true});Object.defineProperty(navigator,'platform',{get:()=>'MacIntel'});Object.defineProperty(navigator,'maxTouchPoints',{get:()=>5});", user_agent=UA)
    check(I.evaluate("document.documentElement.classList.contains('frame')"), "iPad home screen uses the frame")
    for t in ("diet", "train", "data", "friends", "me"):
        I.evaluate(f"setTab('{t}')"); I.wait_for_timeout(150); y = I.evaluate("[document.querySelector('.tabbar').getBoundingClientRect().bottom, document.querySelector('#app').getBoundingClientRect().top, document.querySelector('#view h1, #view h2, #view .card')?.getBoundingClientRect().top]"); check(y[0] == y[1] == 64 and y[2] >= 64, f"iPad {t}: starts below the menu {y}")
    I.evaluate("startSession(prog().days[0].id); setTab('train')"); I.wait_for_timeout(200); I.mouse.move(600, 500); I.mouse.wheel(0, 500); I.wait_for_timeout(300); y = I.evaluate("document.querySelector('.topbar').getBoundingClientRect().top"); check(y == 64, f"workout title sticks right below the menu {y}"); I.screenshot(path=OUT / "ipad_live.png")
print("errors", errors, "FAILS", fails)
