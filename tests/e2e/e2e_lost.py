import sys; sys.argv=["x","out/lost"]
src=open("e2e_photo.py",encoding="utf-8").read().split("http(\"DELETE\"")[0]
exec(src)
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
fails=[]
def ck(ok,m): print("ok  " if ok else "FAIL",m); ok or fails.append(m)
STATE="(()=>{const k=Object.keys(localStorage).find(x=>x.startsWith('gymlog.v1.u.'));const s=JSON.parse(localStorage[k]);BODY;localStorage[k]=JSON.stringify(s)})()"
N="state.diet.meals.length"
with sync_playwright() as p:
    b=p.chromium.launch(channel="chrome"); ca,A=device(b); sign_up(A,"her@test.dev"); A.wait_for_timeout(1500)
    A.evaluate("state.diet.meals=cleanDiet({meals:[1,2,3,4].map(i=>({id:'m'+i,date:'2026-12-0'+i,meal:'午餐',name:'x'+i,kcal:100,p:1,c:1,f:1}))}).meals; saveState(); true")
    A.wait_for_timeout(4000); ck(A.evaluate(N)==4,"4 meals saved")
    A.reload(); A.wait_for_timeout(3500)
    key="Object.entries(localStorage).find(([k])=>k.startsWith('gymlog.mark.'))[1]"
    ck("since" in A.evaluate(key),"incremental mode on")
    # 本機弄丟兩筆
    A.evaluate("window.cloud.changed=()=>{}"); A.evaluate(STATE.replace("BODY","s.diet.meals=s.diet.meals.slice(0,2)")); A.reload(); A.wait_for_timeout(4500)
    ck(A.evaluate(N)==4,f"lost meals come back ({A.evaluate(N)})")
    cb,B=device(b); sign_up(B,"her@test.dev",up=False); B.wait_for_timeout(3500); ck(B.evaluate(N)==4,f"cloud still has all ({B.evaluate(N)})")
    # 真的刪掉：照樣會刪，另一台也會刪，重開不會復活
    A.evaluate("state.diet.meals=state.diet.meals.filter(m=>m.id!=='m1'); saveState(); true"); A.wait_for_timeout(3500)
    ck(B.evaluate(N)==3,"real delete reaches other device"); A.reload(); B.reload(); A.wait_for_timeout(3500); ck(A.evaluate(N)==3 and B.evaluate(N)==3,"deleted stays deleted")
print("FAILS",fails)
