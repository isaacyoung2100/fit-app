"""統計的數字：訓練紀錄有「已連續幾週達標」；動作進度最上面三格是本月破紀錄、本週變重、本月訓練量（跟上月同期比），不再有本週組數和累計組數"""
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:8031/"; fails = []; er = []
def check(ok, m):
    print("ok  " if ok else "FAIL", m)
    if not ok: fails.append(m)
# times：每一筆的時間（毫秒）和重量
MAKE = """(list)=>{state.program=presetProgram('3');const p=state.program,d=p.days[0],id=d.items[0][0];
state.sessions=list.map(([t,w],k)=>({id:'t'+k,dayId:d.id,dayName:d.name,programId:p.id,unit:'kg',startedAt:t,endedAt:t+36e5,note:'',mood:null,items:[{exId:id,target:10,sets:[{w,r:10},{w,r:10},{w,r:10}]}]})).sort((a,b)=>a.startedAt-b.startedAt);
state.activities=[];saveState();render();return p.days.length}"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-TW"); c.add_init_script("localStorage.setItem('fitapp.welcome','off')")
    P = c.new_page(); P.on("pageerror", lambda e: er.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function'"); P.wait_for_timeout(400)
    J = P.evaluate
    # 固定的日子：2026/6/24（週三）。6/22、6/15、6/8 這三週各 3 次，6/1 那週 2 次；5 月有 2 次（比較輕）
    T = lambda m, d: J(f"new Date(2026,{m - 1},{d},8).getTime()")
    june = [(T(6, d), 22.5) for d in (22, 23, 24, 15, 16, 17, 8, 9, 10, 1, 2)]
    goal = J(MAKE, june + [(T(5, 5), 20), (T(5, 28), 20)])
    now = J("new Date(2026,5,24,12).getTime()")
    check(goal == 3, f"課表一週 {goal} 天")
    check(J("(n)=>weekStreak(n)", now) == 3, f"連續 3 週達標（第 4 週只有 2 次）{J('(n)=>weekStreak(n)', now)}")
    check(J("(n)=>weekStreak(n)", J("new Date(2026,5,30,12).getTime()")) == 3, "新的一週還沒練滿，不會歸零")
    check(J("(n)=>weekStreak(n)", J("new Date(2026,6,8,12).getTime()")) == 0, "中間空了一整週就歸零")
    M = J("(n)=>overviewData(n).month", now)
    check(M["n"] == 11 and M["prs"] == 1, f"本月 11 次、破紀錄 1 個 {M}")
    check(M["vol"] == 11 * 675 and M["lastVol"] == 600, f"本月訓練量，上月只算同一段日子（5/1～5/24）{M}")
    # 用今天當基準：這週和前兩週各 3 次
    mon = J("startOfWeek(Date.now()).getTime()"); D = 864e5
    J(MAKE, [(mon - 7 * D * w + D * i + 8 * 36e5, 20 + (2 - w) * 2.5) for w in range(3) for i in range(3)])
    J("(()=>{dataView='train';setTab('data')})()"); P.wait_for_timeout(300)
    t = P.inner_text(".h-top")
    check("連續 3 週達標" in t and P.inner_text(".h-week b") == "3", f"訓練紀錄最上面：{t!r}")
    v = P.inner_text("#view")
    check("累計組數" not in v and "本週其他運動" not in v, "訓練紀錄沒有累計組數、本週其他運動")
    box = J("(()=>{const e=document.querySelector('details.session').getBoundingClientRect(),t=document.querySelector('.tabbar').getBoundingClientRect();return [Math.round(e.bottom),Math.round(t.top)]})()")
    check(box[0] <= box[1], f"手機不用滑就看得到第一筆紀錄 {box}")
    J("(()=>{dataView='ex';progressGroup=null;progressEx=null;setTab('data')})()"); P.wait_for_timeout(300)
    tiles = J("[...document.querySelectorAll('.ov-stats .stat')].map(e=>e.dataset.ov+':'+e.querySelector('.v').textContent.trim().replace(/\\s+/g,' '))")
    check([x.split(":")[0] for x in tiles] == ["prs", "up", "vol"], f"動作進度三格 {tiles}")
    check(tiles[1].startswith("up:1 "), f"本週變重 1 個動作 {tiles[1]}")
    v = P.inner_text("#view")
    check("跟上週整週比" not in v and "本週訓練量" not in v and "本週訓練" not in P.inner_text(".ov-stats"), "動作進度沒有本週次數、本週訓練量和跟上週比那一行")
    check("本月破紀錄" in v and "本月訓練量" in v, "有本月破紀錄、本月訓練量")
    check(J("document.documentElement.scrollWidth<=innerWidth"), "沒有左右捲動")
    # 只有 1 週達標時不顯示連續幾週
    J(MAKE, [(mon + D * i + 8 * 36e5, 20) for i in range(3)])
    J("(()=>{dataView='train';setTab('data')})()"); P.wait_for_timeout(300)
    check(J("!document.querySelector('.h-week em')"), "只達標 1 週不顯示連續幾週")
    c.close()
    # 電腦版頁首
    c = b.new_context(viewport={"width": 1280, "height": 800}, locale="zh-TW"); c.add_init_script("localStorage.setItem('fitapp.welcome','off')")
    P = c.new_page(); P.on("pageerror", lambda e: er.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function'"); P.wait_for_timeout(400)
    mon = P.evaluate("startOfWeek(Date.now()).getTime()")
    P.evaluate(MAKE, [(mon - 7 * D * w + D * i + 8 * 36e5, 20) for w in range(3) for i in range(3)])
    P.evaluate("(()=>{dataView='train';setTab('data')})()"); P.wait_for_timeout(300)
    h = P.inner_text(".dk-head")
    check("已連續 3 週達標" in h and "本月" in h and "累計" not in h, f"電腦版頁首 {h!r}")
    check(not P.locator(".h-top").is_visible(), "電腦版不重複顯示本週次數那一列")
    c.close()
print("errors", er, "FAILS", fails)
