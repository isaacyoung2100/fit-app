"""不能弄丟的：沒登入時記的東西，登入後要在；登入不能蓋掉帳號原本的；舊分頁 / 離線的裝置不能清掉別台進行中的訓練。
python e2e_sync_keep.py <輸出資料夾> [guest,new,stale,two]"""
from common import *  # noqa: F401,F403
PARTS = (sys.argv[2] if len(sys.argv) > 2 else "guest,new,stale,two").split(",")
if len(sys.argv) <= 2:
    http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
    http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
T = str(int(time.time()))[-5:]  # 單獨重跑某一段時，帳號不會撞名
TRAIN = """(()=>{ startSession(state.program.days[0].id); state.active.items.forEach(i=>i.sets.forEach(s=>{s.w=s.w||20;s.done=true}));
  const id=state.active.id; finishSession(); if($('#modal').open) $('#modal').close(); return id })()"""
START = "(n=>{startSession(state.program.days[0].id);state.active.items.forEach(i=>i.sets.forEach((s,k)=>{s.w=20;s.done=k<n}));saveState();render();return state.active.id})"
OUT_ = """async()=>{const v='https://www.gstatic.com/firebasejs/13.4.0/',m=await import(v+'firebase-auth.js'),a=await import(v+'firebase-app.js');await m.signOut(m.getAuth(a.getApp()))}"""
has = lambda P, i: P.evaluate("i=>state.sessions.some(s=>s.id===i)", i)
act = lambda P: P.evaluate("state.active&&state.active.id")
done = lambda P: P.evaluate("state.active?state.active.items.reduce((n,i)=>n+i.sets.filter(s=>s.done).length,0):0")
data = lambda u, k: next((d[k] for d in remote_docs(u, "data") if k in d), None)
cloud = lambda u, i: next((s for s in remote_docs(u, "sessions") if s["id"] == i), None)
def cact(u): a = data(u, "active"); return a and a["id"]
def sign_out(P): wait(lambda: P.evaluate("!!window.cloud&&window.cloud.signedIn()")); P.evaluate(OUT_); check(wait(lambda: P.evaluate("window.cloud.signedOut()&&storeKey==='gymlog.v1'")), "（登出）"); P.wait_for_timeout(300)
def sign_in(P, em): P.evaluate("closeModal&&$('#modal').open&&closeModal()"); P.evaluate("sessionStorage.setItem('fitapp.meopen','all')"); sign_up(P, em, up=False)
def settle(P): P.reload(); P.wait_for_timeout(2500)
GUEST = """(()=>{ state.diet.meals.push(...cleanDiet({meals:[{id:'gm1',date:'2026-12-02',meal:'午餐',name:'沒登入的便當',kcal:700,p:30,c:80,f:20}]}).meals);
  state.diet.weights['2026-12-02']=61.5; state.body=cleanBody({...state.body,'2026-12-02':{kg:61.5}});
  state.activities=cleanActivities([...(state.activities||[]),{id:'ga1',date:'2026-12-02',type:'swim',min:30,level:1}]); saveState(); })()"""
OWNP = """(()=>{ archiveProgram(); const p=structuredClone(state.program); p.id='mine1'; p.title='我自己的課表'; p.days=p.days.slice(0,2); p.days[0].name='自訂A'; state.program=cleanProgram(p);
  state.diet.settings.types.rest.kcal=1777; state.diet.weights['2026-12-01']=60; saveState(); render() })()"""

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")

    if "guest" in PARTS:  # 這支手機登入過，登出後又練了幾次，再登入回同一個帳號
        em = f"keep1{T}@test.dev"; ca, A = device(b); sign_up(A, em); u, _ = uid_of(em)
        A.evaluate(OWNP); x = A.evaluate(TRAIN); check(wait(lambda: cloud(u, x) and data(u, "program")["id"] == "mine1"), "帳號裡有自己的課表和一次訓練")
        settle(A); sign_out(A); check(not has(A, x), "（登出後看不到帳號的紀錄）")
        z = A.evaluate(TRAIN); A.evaluate(GUEST); w = A.evaluate(START, 1)
        # 沒登入時自己加的動作：紀錄要看得出名字
        c = A.evaluate("""(()=>{const s=state.sessions[0],o=state.active,i='gx';state.program.exercises.zzz={name:'沒登入加的動作',muscle:'',group:'其他'};
          state.sessions.push({...structuredClone(s),id:i,startedAt:s.startedAt-864e5,endedAt:s.startedAt-864e5+9e5,items:[{exId:'zzz',target:10,sets:[{w:10,r:10}]}]});saveState();return i})()""")
        sign_in(A, em)
        check(wait(lambda: has(A, z) and has(A, c) and has(A, x)), "沒登入時練的：登入後看得到，原本的也在")
        check(wait(lambda: cloud(u, z) and cloud(u, c)), "也傳上雲端")
        check(A.evaluate("state.diet.meals.some(m=>m.id==='gm1')&&state.diet.weights['2026-12-02']===61.5&&!!state.body['2026-12-02']&&state.activities.some(a=>a.id==='ga1')"), "飲食、體重、身體組成、其他運動也在")
        check(act(A) == w and done(A) > 0, "練到一半的也接得回來"); check(wait(lambda: cact(u) == w), "練到一半的也傳上雲端")
        check(A.evaluate("state.program.id==='mine1'&&state.program.days[0].name==='自訂A'&&state.diet.settings.types.rest.kcal===1777&&state.diet.weights['2026-12-01']===60"), "帳號原本的課表、飲食目標、體重沒被改")
        check(A.evaluate("exById('zzz').name") == "沒登入加的動作", "沒登入時加的動作：名字還在")
        check(A.evaluate("localStorage['gymlog.v1']==null"), "搬完就不留在沒登入的那一份"); n = A.evaluate("[state.sessions.length,state.archived.length]")
        cb, B = device(b); sign_up(B, em, up=False); check(wait(lambda: has(B, z) and has(B, x) and act(B) == w), "另一台也看得到"); check(B.evaluate("exById('zzz').name") == "沒登入加的動作", "另一台：動作名字也在"); cb.close()
        settle(A); sign_out(A); sign_in(A, em); A.wait_for_timeout(2500)
        check(A.evaluate("[state.sessions.length,state.archived.length]") == n and act(A) == w, f"再登出登入一次：沒有重複 {n}")
        A.evaluate("localStorage['gymlog.v1']='{\\\"version\\\":1,\\\"sessions\\\":5}'"); settle(A); A.evaluate("discardSession()"); z = A.evaluate(TRAIN); check(wait(lambda: cloud(u, z) and cact(u) is None), "沒登入的那份壞掉：帳號照常同步"); ca.close()

    if "new" in PARTS:  # 帳號本來就有東西；新手機先試練過才登入
        em = f"keep2{T}@test.dev"; ca, A = device(b); sign_up(A, em); u, _ = uid_of(em)
        A.evaluate(OWNP); x = A.evaluate(TRAIN); w = A.evaluate(START, 1); A.evaluate("state.restSec=120;saveState()")
        check(wait(lambda: cact(u) == w and data(u, "list") is not None and any(d.get("restSec") == 120 for d in remote_docs(u, "data"))), "手機正在練")
        arch = A.evaluate("state.archived.map(a=>a.id)"); cc, C = device(b)
        C.evaluate("leaveWelcome&&leaveWelcome()"); z = C.evaluate(TRAIN); C.evaluate(GUEST)
        C.evaluate("state.program.exercises[state.program.days[0].items[0][0]].w=33;saveState()")  # 改過重量：課表不再是引導給的那份
        sign_in(C, em); check(wait(lambda: has(C, z) and has(C, x)), "新手機：自己試練的和帳號原本的都在"); check(wait(lambda: cloud(u, z)), "試練的傳上雲端"); C.wait_for_timeout(2500)
        check(act(A) == w and done(A) > 0 and act(C) == w and cact(u) == w, "手機練到一半的沒有被清掉")
        ok = "state.program.id==='mine1'&&state.program.title==='我自己的課表'&&state.restSec===120&&state.diet.settings.types.rest.kcal===1777&&state.diet.weights['2026-12-01']===60"
        check(C.evaluate(ok) and A.evaluate(ok), "帳號的課表、設定沒有被新手機蓋掉")
        check(all(P.evaluate("a=>a.every(i=>state.archived.some(x=>x.id===i))", arch) for P in (A, C)), "以前的課表還在")
        check(C.evaluate("state.diet.weights['2026-12-02']") == 61.5 and wait(lambda: A.evaluate("state.diet.weights['2026-12-02']===61.5&&state.activities.some(a=>a.id==='ga1')")), "試練時記的體重、運動也進帳號"); cc.close(); ca.close()
        # 全新帳號：沒登入時的東西原封不動帶過去（含課表、目標、練到一半的）
        em = f"keep3{T}@test.dev"; cd, D = device(b); D.evaluate("leaveWelcome&&leaveWelcome()"); D.evaluate(OWNP); z = D.evaluate(TRAIN); D.evaluate(GUEST); w = D.evaluate(START, 2)
        pick = "JSON.stringify([state.program,state.archived,state.sessions,state.diet,state.activities,state.body,state.restSec,state.active.id])"; before = D.evaluate(pick)
        sign_up(D, em); u, _ = uid_of(em); check(wait(lambda: cloud(u, z) and cact(u) == w), "全新帳號：都傳上雲端"); D.wait_for_timeout(1500)
        check(D.evaluate(pick) == before, "全新帳號：和登入前一模一樣"); settle(D); check(D.evaluate(pick) == before, "重開後也一樣"); cd.close()

    if "stale" in PARTS:
        em = f"keep4{T}@test.dev"; ca, A = device(b); sign_up(A, em); u, _ = uid_of(em); x = A.evaluate(TRAIN); wait(lambda: cloud(u, x)); settle(A)
        cb, B = device(b); sign_up(B, em, up=False); wait(lambda: has(B, x)); settle(B)
        # 本機存的是舊的樣子（以為沒有在練）：重開不能把手機的清掉
        w = A.evaluate(START, 1); check(wait(lambda: act(B) == w), "電腦看得到手機正在練"); B.wait_for_timeout(1500)
        B.evaluate("window.cloud.changed=()=>{};const k=storeKey,s=JSON.parse(localStorage[k]);s.active=null;localStorage[k]=JSON.stringify(s)"); B.reload(); B.wait_for_timeout(5000)
        check(act(A) == w and cact(u) == w and wait(lambda: act(B) == w), "電腦存的是舊的：重開後手機練到一半的還在")
        # 真的放棄 / 完成：兩邊都要收掉，不能復活
        B.evaluate("discardSession()"); check(wait(lambda: act(A) is None and cact(u) is None), "在電腦放棄：手機也收掉"); settle(A); settle(B); check(act(A) is None and act(B) is None, "重開不會復活")
        w = A.evaluate(START, 1); wait(lambda: act(B) == w); B.evaluate("finishSession();$('#modal').open&&$('#modal').close()")
        check(wait(lambda: act(A) is None and has(A, w) and cloud(u, w)), "在電腦完成：手機收掉、紀錄在")
        w = A.evaluate(START, 1); wait(lambda: act(B) == w); ca.set_offline(True); A.evaluate("finishSession();$('#modal').open&&$('#modal').close()"); A.evaluate("i=>{state.sessions=state.sessions.filter(s=>s.id!==i);saveState()}", w); A.wait_for_timeout(1500); ca.set_offline(False)
        check(wait(lambda: act(B) is None and cact(u) is None, 30) and act(A) is None, "離線完成又刪掉：不會復活")
        # 兩個分頁：後面那個卡住（背景分頁會被瀏覽器凍結），醒來馬上存了一次舊的樣子；這時再開一個新分頁
        B2 = cb.new_page(); B2.goto(URL); B2.wait_for_timeout(3000);
        B2.evaluate("setTimeout(()=>{const e=Date.now()+24000;while(Date.now()<e);sessionStorage.old=JSON.stringify([state.active&&state.active.id,state.sessions.length]);saveState();while(Date.now()<e+9000);},50)")
        t0 = time.time(); w = A.evaluate(START, 1); check(wait(lambda: act(B) == w, 12), "前面的分頁看得到"); A.evaluate("state.active.items.forEach(i=>i.sets.forEach(s=>s.done=true));saveState()"); full = done(A)
        check(wait(lambda: done(B) == full, 12), "前面的分頁：組數也跟著"); A.evaluate("i=>{state.sessions.find(s=>s.id===i).note='改過的備註';state.restSec=150;saveState()}", x)
        note = lambda P: P.evaluate("i=>state.sessions.find(s=>s.id===i).note", x); check(wait(lambda: note(B) == "改過的備註", 12) and time.time() - t0 < 23, "前面的分頁：改過的備註也收到")
        time.sleep(max(0, 25.5 - (time.time() - t0))); B3 = cb.new_page(); B3.goto(URL); B3.wait_for_timeout(9000); print("   卡住的分頁醒來時看到", B2.evaluate("sessionStorage.old"), "手機", w)
        check(act(A) == w and done(A) == full and cact(u) == w and act(B3) == w and done(B3) == full and act(B2) == w, "卡住的分頁醒來：手機練到一半的和組數都在")
        check(note(A) == note(B2) == note(B3) == cloud(u, x)["note"] == "改過的備註" and A.evaluate("state.restSec") == 150 == B2.evaluate("state.restSec"), "別台改過的備註、設定沒有被舊的蓋回去"); cb.close(); ca.close()

    if "two" in PARTS:
        em = f"keep5{T}@test.dev"; ca, A = device(b); sign_up(A, em); u, _ = uid_of(em); x = A.evaluate(TRAIN); wait(lambda: cloud(u, x)); settle(A)
        cb, B = device(b); sign_up(B, em, up=False); wait(lambda: has(B, x)); settle(B)
        # 電腦離線時把舊的那次收掉；手機早就放棄那次、開始練新的
        o = A.evaluate(START, 1); wait(lambda: act(B) == o); cb.set_offline(True); B.wait_for_timeout(800); B.evaluate("discardSession()"); A.evaluate("discardSession()"); w = A.evaluate(START, 1); wait(lambda: cact(u) == w); A.wait_for_timeout(1000)
        cb.set_offline(False); check(wait(lambda: act(B) == w, 30), "電腦連回來：看到手機新開始的"); A.wait_for_timeout(2500); check(act(A) == w and cact(u) == w, "手機新開始的沒有被清掉")
        A.evaluate("discardSession()"); wait(lambda: act(B) is None)
        # 兩台各自開始一次（其中一台離線）：先開始的存成紀錄，後開始的繼續，組數都不會不見
        for late in ("線上的那台", "離線的那台"):
            cb.set_offline(True); B.wait_for_timeout(800); first, second = (B, A) if late == "線上的那台" else (A, B)
            i = first.evaluate(START, 2); n = done(first); first.wait_for_timeout(1200); j = second.evaluate(START, 1); wait(lambda: cact(u) in (i, j)); A.wait_for_timeout(1500); cb.set_offline(False)
            check(wait(lambda: act(A) == j and act(B) == j, 30), f"各自開始（{late}比較晚）：兩台都接著晚開始的")
            s = wait(lambda: cloud(u, i)) and cloud(u, i); check(s and sum(len(t["sets"]) for t in s["items"]) == n and wait(lambda: has(A, i) and has(B, i)), "早開始的存成紀錄，組數都在")  # 雲端有了之後，另一台約晚 0.1 秒收到
            A.evaluate("discardSession()"); check(wait(lambda: act(A) is None and act(B) is None), "放棄後兩台都收掉")
        cb.close(); ca.close()
    b.close()
print("errors", errors, "FAILS", fails)
