"""練完的紀錄在另一台裝置看不看得到：練完就關掉、斷線後恢復、開兩個分頁斷線後恢復；以前漏掉的更新後會補回來"""
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
TRAIN = """(()=>{ startSession(state.program.days[0].id); state.active.items.forEach(i=>i.sets.forEach(s=>{s.w=s.w||20;s.done=true}));
  const id=state.active.id; finishSession(); if($('#modal').open) $('#modal').close(); return id })()"""
has = lambda P, i: P.evaluate("i=>state.sessions.some(s=>s.id===i)", i)
cloud = lambda u, i: any(s["id"] == i for s in remote_docs(u, "sessions"))
MARK = "Object.entries(localStorage).some(([k,v])=>k.startsWith('gymlog.mark.')&&!!JSON.parse(v).since)"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ca, A = device(b); sign_up(A, "ann@test.dev"); u, _ = uid_of("ann@test.dev")
    first = A.evaluate(TRAIN); check(wait(lambda: cloud(u, first)), "練完：傳上雲端")
    cb, B = device(b); sign_up(B, "ann@test.dev", up=False); check(wait(lambda: has(B, first)), "另一台看得到")
    B.reload(); check(wait(lambda: B.evaluate(MARK)), "另一台：改成只抓有變動的"); B.wait_for_timeout(1500)

    i = A.evaluate(TRAIN); check(wait(lambda: has(B, i)), "兩台都開著：馬上看得到")
    i = A.evaluate(TRAIN); A.wait_for_timeout(400); A.goto(URL + "manifest.webmanifest")  # 離開 App
    check(wait(lambda: cloud(u, i), 5), "練完 0.4 秒就關掉：已經傳上雲端")
    A.goto(URL); A.wait_for_selector("#cloud-status[data-s=synced]", state="attached", timeout=20000) if A.query_selector("#cloud-status") else A.wait_for_timeout(3000)

    # 以前的問題：先單獨斷線幾次，再開第二個分頁斷線，第二個分頁會漏掉，還把漏掉的版本存回去
    for n in range(3):
        cb.set_offline(True); B.wait_for_timeout(1500)
        i = A.evaluate(TRAIN); wait(lambda: cloud(u, i)); cb.set_offline(False)
        check(wait(lambda: has(B, i), 40), f"另一台斷線後恢復 {n + 1}")
    B2 = cb.new_page(); B2.goto(URL); B2.wait_for_timeout(4000)
    for n in range(3):
        j = A.evaluate(TRAIN); check(wait(lambda: has(B, j) and has(B2, j)), f"兩個分頁都看得到 {n + 1}")
        cb.set_offline(True); B.wait_for_timeout(1500); i = A.evaluate(TRAIN); wait(lambda: cloud(u, i)); cb.set_offline(False)
        check(wait(lambda: has(B, i) and has(B2, i), 40), f"兩個分頁、斷線後恢復 {n + 1}")
    # 斷線時在別台刪掉的，恢復後兩個分頁都要跟著刪
    cb.set_offline(True); B.wait_for_timeout(1500)
    A.evaluate("i=>{state.sessions=state.sessions.filter(s=>s.id!==i);saveState()}", i); wait(lambda: not cloud(u, i)); cb.set_offline(False)
    check(wait(lambda: not has(B, i) and not has(B2, i), 40), "兩個分頁：斷線時別台刪掉的也跟著刪"); B2.close()

    # 已經漏掉的裝置（舊版存的樣子）：更新後第一次打開就補回來，雲端不會被刪；真的刪掉的不會復活
    B.evaluate("window.cloud.changed=()=>{}")
    B.evaluate("""i=>{ for (const k of Object.keys(localStorage)) {
      if (k.startsWith('gymlog.v1.u.')) { const s=JSON.parse(localStorage[k]); s.sessions=s.sessions.filter(x=>x.id!==i); localStorage[k]=JSON.stringify(s); }
      if (k.startsWith('gymlog.sync.')) { const s=JSON.parse(localStorage[k]); delete s['s/'+i]; localStorage[k]=JSON.stringify(s); }
      if (k.startsWith('gymlog.mark.')) { const m=JSON.parse(localStorage[k]); delete m.fullAt; m.since=Math.max(...Object.values(m.since)); localStorage[k]=JSON.stringify(m); } } }""", first)
    B.reload(); check(not has(B, first), "（模擬舊版漏掉一筆）")
    check(wait(lambda: has(B, first)), "以前漏掉的：更新後補回來"); B.wait_for_timeout(2500)
    check(cloud(u, first) and not cloud(u, i) and not has(B, i), "雲端的還在，刪掉的沒有復活")
    # 每天都開的人也要定期整包對一次：看上次整包重讀的時間，不是上次使用的時間
    FULL_AT = "(()=>{const k=Object.keys(localStorage).find(x=>x.startsWith('gymlog.mark.'));const m=JSON.parse(localStorage[k]);SET;return m.fullAt})()"
    t0 = B.evaluate(FULL_AT.replace("SET", "0")); B.reload(); B.wait_for_timeout(3000)
    check(t0 > 0 and B.evaluate(FULL_AT.replace("SET", "0")) == t0, "平常打開：只抓有變動的，不整包重讀")
    B.evaluate("window.cloud.changed=()=>{}"); B.evaluate(FULL_AT.replace("SET", "m.fullAt-=31*864e5;localStorage[k]=JSON.stringify(m)")); B.reload()
    check(wait(lambda: B.evaluate(FULL_AT.replace("SET", "0")) > t0), "超過 30 天：整包重讀一次"); B.wait_for_timeout(1500)
    n = B.evaluate("state.sessions.length"); B.reload(); B.wait_for_timeout(3000)
    check(B.evaluate("state.sessions.length") == n == len(remote_docs(u, "sessions")) == A.evaluate("state.sessions.length"), f"兩台和雲端筆數一樣 {n}")
    # 改一筆剛傳上去的：寫入完成那一瞬間它會從查詢結果消失一下，不能當成刪除（2026-12-17 練完點心情，整筆被刪）
    check(A.evaluate(MARK), "（這台是只抓有變動的）"); A.reload(); A.wait_for_timeout(2500)
    tomb = lambda k: any(k in d.get("ids", {}) for d in remote_docs(u, "data"))
    lost = []
    for d1 in (100, 600, 1600, 2500):
        for d2 in (0, 500, 1250):
            i = A.evaluate(TRAIN.replace("if($('#modal').open) $('#modal').close();", "")); A.wait_for_timeout(d1)
            A.evaluate("document.querySelectorAll('#modal [data-action=mood]')[0].click()")
            if d2: A.wait_for_timeout(d2); A.evaluate("document.querySelectorAll('#modal [data-action=mood]')[2].click()")
            want = 2 if d2 else 0
            wait(lambda: any(s["id"] == i and s["mood"] == want for s in remote_docs(u, "sessions")), 8); A.wait_for_timeout(1500); A.evaluate("$('#modal').close()")
            if not (cloud(u, i) and has(A, i) and has(B, i)) or tomb(f"s/{i}"): lost.append((d1, d2, cloud(u, i), has(A, i), has(B, i)))
    check(not lost, f"練完點心情：12 種時間差都還在 {lost}")
    meal = "i=>state.diet.meals.find(m=>m.id===i)?.kcal"
    A.evaluate("state.diet.meals=cleanDiet({meals:[{id:'mEdit',date:'2026-12-01',meal:'午餐',name:'x',kcal:100,p:1,c:1,f:1}]}).meals; saveState()"); wait(lambda: B.evaluate(meal, "mEdit") == 100)
    for k in range(5): A.evaluate("k=>{state.diet.meals.find(m=>m.id==='mEdit').kcal=k;saveState()}", 200 + k); A.wait_for_timeout(1700)
    check(wait(lambda: A.evaluate(meal, "mEdit") == B.evaluate(meal, "mEdit") == 204) and not tomb("m/mEdit"), "連續改一筆飲食：兩台都是最新的，沒有被刪")
    A.evaluate("state.diet.meals=state.diet.meals.filter(m=>m.id!=='mEdit');saveState()")
    check(wait(lambda: B.evaluate(meal, "mEdit") is None) and tomb("m/mEdit"), "真的刪除：另一台也會刪"); A.reload(); B.reload(); B.wait_for_timeout(3000)
    check(A.evaluate(meal, "mEdit") is None and B.evaluate(meal, "mEdit") is None, "重開後不會復活")
    b.close()
print("errors", errors, "FAILS", fails)
