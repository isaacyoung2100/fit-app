"""把 index.html + style.css + program.js + diet.js + app.js 打包成單一檔案 dist/index.html。

打包後的檔案可以直接丟到 GitHub Pages / Netlify / Cloudflare Pages，
或用手機瀏覽器打開後「加入主畫面」當 App 用。
"""
from hashlib import sha1
from pathlib import Path
from shutil import copyfile
import time

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
# 跟 index.html 一起放上去的檔案（PWA：主畫面圖示、離線快取）
STATIC = ["manifest.webmanifest", "sw.js", "icon-192.png", "icon-512.png", "apple-touch-icon.png",
          "privacy.html", "terms.html", "delete-account.html", "foods.js",
          "social-card.png"]  # social-card.png：貼連結時顯示的圖
# 主畫面圖示的其他顏色（我的 → 外觀）
STATIC += [f"icons/{p.name}" for p in sorted((ROOT / "icons").glob("*.png"))]
STATIC += [f"mascots/{p.name}" for p in sorted((ROOT / "mascots").iterdir()) if p.suffix in (".png", ".svg")]  # 可愛動物主題的 Mimi、Lulu
STATIC += [f"landing/{p.name}" for p in sorted((ROOT / "landing").glob("*.webp"))]  # 介紹頁的畫面


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def inline_script(src: str) -> str:
    # 避免 JS 內容裡的 </script> 提早結束標籤
    return "<script>\n" + read(src).replace("</script", "<\\/script") + "\n</script>"


def build() -> Path:
    html = read("index.html")
    replacements = {
        '<link rel="stylesheet" href="style.css">': "<style>\n" + read("style.css") + "\n</style>",
        '<script src="i18n.js"></script>': inline_script("i18n.js"),
        '<script src="program.js"></script>': inline_script("program.js"),
        '<script src="diet.js"></script>': inline_script("diet.js"),
        '<script src="body.js"></script>': inline_script("body.js"),
        '<script src="social.js"></script>': inline_script("social.js"),
        '<script src="desk.js"></script>': inline_script("desk.js"),
        '<script src="app.js"></script>': inline_script("app.js"),
        '<script src="welcome.js"></script>': inline_script("welcome.js"),
        '<script src="cloud.js"></script>': inline_script("cloud.js"),
    }
    for old, new in replacements.items():
        if old not in html:
            raise ValueError(f"index.html 找不到：{old}")
        html = html.replace(old, new)

    # 食物表太大，不塞進頁面，另外載入（diet.js loadFoods）；網址帶內容的代號，換了內容手機才會重抓
    if html.count("foods.js?v=dev") != 1:
        raise ValueError("diet.js 找不到 foods.js?v=dev")
    html = html.replace("foods.js?v=dev", "foods.js?v=" + sha1((ROOT / "foods.js").read_bytes()).hexdigest()[:10])

    # 版本代號：開著的舊分頁比對到不一樣就自動重新整理（見 app.js checkUpdate）
    html = html.replace('content="__BUILD__"', f'content="{int(time.time())}"')

    DIST.mkdir(exist_ok=True)
    out = DIST / "index.html"
    out.write_text(html, encoding="utf-8")
    for name in STATIC:
        (DIST / name).parent.mkdir(exist_ok=True)
        copyfile(ROOT / name, DIST / name)
    return out


if __name__ == "__main__":
    path = build()
    print(f"built {path} ({path.stat().st_size / 1024:.1f} KB)")
