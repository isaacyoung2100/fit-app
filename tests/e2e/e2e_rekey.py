"""換推播金鑰：舊金鑰訂的會自動換、同一把不動、換不了就回 null"""
from playwright.sync_api import sync_playwright
bad=[]
with sync_playwright() as p:
    b=p.chromium.launch(channel="chrome"); c=b.new_context(); c.add_init_script("localStorage.setItem('fitapp.welcome','off')"); P=c.new_page(); P.goto("http://localhost:8031/"); P.wait_for_timeout(800)
    r=P.evaluate("""(async()=>{const out=[];const run=async(key,fail)=>{const log=[];const reg={pushManager:{getSubscription:async()=>key===undefined?null:({endpoint:'old',options:{applicationServerKey:key&&key.buffer},unsubscribe:async()=>{log.push('un')}}),subscribe:async(o)=>{log.push('sub');if(fail)throw new Error('x');return {endpoint:'new',k:o.applicationServerKey.length}}}};const s=await pushCurrent(reg);return [s&&s.endpoint,log.join()]};
      const old=b64uBytes('BDvnMxu_JBI9IetvuC4HNIas6Iz5oCCQ8C4_TI3VFzndK_q66GxF39rhgAEURJKcw3tuk83etmh8Dvtb93zz2Yk');
      return [await run(old),await run(b64uBytes(VAPID_PUBLIC)),await run(old,true),await run(undefined),b64uBytes(VAPID_PUBLIC).length]})()""")
    want=[["new","un,sub"],["old",""],[None,"un,sub"],[None,""],65]; print("ok" if r==want else "FAIL",r)
