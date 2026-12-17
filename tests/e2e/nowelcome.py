"""import 這個檔，之後開的每個瀏覽器分頁都先關掉第一次開啟的歡迎導覽（不然會擋住按鈕）"""
from playwright.sync_api import Browser

_orig = Browser.new_context


def _new_context(self, *a, **k):
    c = _orig(self, *a, **k)
    c.add_init_script("try{localStorage.setItem('fitapp.welcome','off')}catch(e){}")
    return c


Browser.new_context = _new_context
