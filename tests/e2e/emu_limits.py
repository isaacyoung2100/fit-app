import os, sys, json, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
os.environ.update(FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099", FIRESTORE_EMULATOR_HOST="127.0.0.1:8089", FIREBASE_PROJECT="demo-gymlog", VAPID_PRIVATE_KEY="test-secret", PER_USER="30", DAILY_LIMIT="50")
sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[2] / "ai"))
import app as s
if sys.argv[1]=="hash": print(s.limit_hash()); sys.exit()
fails=[]
def check(ok,m): print("ok  " if ok else "FAIL", m); ok or fails.append(m)
def restart(): s.used.clear(); s.refunded.clear(); s.today.update(date="",count=0)
D=s.today_tw(); T=f"{int(time.time())%100000}"
def n(who):
    try: return int(s.limit_call(f"/limits/{s.limit_key()}/days/{D}_{who}")["fields"]["n"]["integerValue"])
    except urllib.error.HTTPError: return 0
check(s.limit_saved(),"can reach db through the secret path")
A,B,C="a"+T,"b"+T,"c"+T
# old day
s.limit_add("2026-01-01","old",1); g0=n("all")
def call(u):
    r=s.allow(u)
    return r
with ThreadPoolExecutor(20) as ex: r=list(ex.map(call,[A]*60))
check(sum(r)==30 and n(A)==30,f"60 at once -> {sum(r)} allowed, db {n(A)}")
restart(); check([s.allow(A) for _ in range(3)]==[False]*3 and n(A)==30,"restart does not reset the user")
with ThreadPoolExecutor(20) as ex: r=list(ex.map(call,[B]*30))
check(sum(r)==20 and n("all")==50,f"site cap: {sum(r)} more allowed, all {n('all')}")
restart(); check(not s.allow(C),"site cap survives restart")
s.refund(C); check(n("all")==50,"nothing to refund")
time.sleep(1); ids=[d["name"].rsplit("/",1)[1] for d in s.limit_call(f"/limits/{s.limit_key()}/days?pageSize=100")["documents"]]
check("2026-01-01_old" not in ids and f"{D}_all" in ids,"old days cleaned up")
# 使用者竄改
j=lambda u,b,h={},m=None: json.load(urllib.request.urlopen(urllib.request.Request(u,data=json.dumps(b).encode() if b is not None else None,headers={"Content-Type":"application/json",**h},method=m)))
tok=j("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x",{"email":f"evil{T}@test.dev","password":"pw123456","returnSecureToken":True})["idToken"]
base="http://127.0.0.1:8089/v1/projects/demo-gymlog/databases/(default)/documents"
def code(u,b=None,m=None):
    try: j(base+u,b,{"Authorization":"Bearer "+tok},m); return 200
    except urllib.error.HTTPError as e: return e.code
for k in ("x",s.limit_hash()):
    check(code(f"/limits/{k}/days/{D}_all")==403,"user cannot read"); check(code(f"/limits/{k}/days/{D}_all",{"fields":{"n":{"integerValue":"0"}}},"PATCH")==403,"user cannot write")
    check(code(f"/limits/{k}/days")==403,"user cannot list days")
check(code("/limits")==403,"user cannot list keys")
check(code(":listCollectionIds",{})!=200,"user cannot list collections")
check(code(":runQuery",{"structuredQuery":{"from":[{"collectionId":"days","allDescendants":True}]}})==403,"no collection-group query")
print("FAILS",fails)
