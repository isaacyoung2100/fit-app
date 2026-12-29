"""產生 foods.js（內建食物表）。

資料：衛生福利部食品藥物管理署「食品營養成分資料集」，政府資料開放授權條款第 1 版（要標示來源）。
https://data.gov.tw/dataset/8543
清單、份量、可以點選的配料在 tools/foods/*.txt（格式看 tools/foods/README.txt）；
用到的官方數字存在 foods_src.json（從官方 CSV 挑出來的，不用每次下載）。

  python tools/build_foods.py                    產生 foods.js
  python tools/build_foods.py --src 官方.csv.zip  清單用到新的編號時，先從官方檔更新 foods_src.json
"""
import csv, io, json, re, sys, zipfile
from pathlib import Path

T = Path(__file__).resolve().parent
KEYS = {"修正熱量": "kcal", "粗蛋白": "p", "總碳水化合物": "c", "粗脂肪": "f", "糖質總量": "s"}
# 官方沒驗糖、但碳水幾乎都是糖的（飲料、水果、糖、番茄醬和烤肉醬這類）；其他沒驗糖的當 0
ALL_SUGAR = {"O0600101", "O0703301", "P1002501", "P1300301", "Q2100501", "D3300101", "O0702801", "D0430101", "D0600101", "L0400101", "N0600101",
             "P0600901", "P1001501", "P1002301", "P1003401", "P1003501", "P1100101", "Q6400301"}
# 官方沒驗糖、只有一部分是糖的：每 100 克估幾克（照包裝標示和同類食物）
SOME_SUGAR = {"P0700701": 10, "P0800301": 20, "P1002601": 30, "E7500201": 4.2, "D3100401": 45, "R8100901": 30, "Q6800201": 40}
PIECE = re.compile(r"\s*(=[\d.,]+|[A-Z]\d{5,7}):([\d.]+)\s*")


def lines():
    for f in sorted((T / "foods").glob("[0-9]*.txt")):
        for n, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            if line.strip() and not line.startswith("#"):
                yield f"{f.name}:{n}", [v.strip() for v in line.split("|")]


def options():
    """{組名: {en, one, items: [[中文, 英文, 內容], …]}}"""
    out, cur = {}, None
    for at, x in lines():
        if x[0].startswith("%"):
            assert len(x) == 3 and x[2] in ("單選", "複選") and x[0][1:] not in out, at
            cur = out[x[0][1:]] = {"en": x[1], "one": x[2] == "單選", "items": []}
        elif x[0].startswith("@"):
            assert len(x) == 3 and x[0][1:] not in [i[0] for i in cur["items"]], at
            cur["items"].append([x[0][1:], x[1], x[2]])
    return out


def rows():
    return [(at, x) for at, x in lines() if x[0][0] not in "%@"]


def load_source(path):
    specs = [x[6] for _, x in rows() if len(x) > 6] + [i[2] for g in options().values() for i in g["items"]]
    need, out = {i for s in specs if not s.startswith("=") or ":" in s for i in re.findall(r"[A-Z]\d{5,7}", s)}, {}
    with zipfile.ZipFile(path) as z, z.open(z.namelist()[0]) as f:
        for r in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            i, k = r["整合編號"].strip(), KEYS.get(r["分析項"].strip())
            if i in need and k:
                x = out.setdefault(i, {"name": r["樣品名稱"].strip()})
                try:
                    x[k] = float(r["每100克含量"])
                except ValueError:
                    pass
    assert need == set(out), f"官方檔裡沒有：{need - set(out)}"
    (T / "foods_src.json").write_text(json.dumps(dict(sorted(out.items())), ensure_ascii=False, indent=0) + "\n", encoding="utf-8")


def five(s):
    v = [float(a) for a in s.split(",")]
    assert len(v) == 5, f"要五個數字：{s}"
    return v


def per_unit(spec, g, src):
    """一單位的 [大卡, 蛋白質, 碳水, 脂肪, 糖]"""
    def val(i):
        if i.startswith("="):
            return five(i[1:])
        x = src[i]
        return [x.get("kcal", 0), x.get("p", 0), x.get("c", 0), x.get("f", 0), min(x.get("s", x.get("c", 0) if i in ALL_SUGAR else SOME_SUGAR.get(i, 0)), x.get("c", 0))]
    if spec == "-":
        return [0.0] * 5
    if spec.startswith("=="):
        return five(re.sub(r"-$", "0", spec[2:]))
    if ":" in spec:
        parts = [PIECE.fullmatch(p) for p in spec.split("+")]
        assert all(parts), f"內容寫錯：{spec}"
        return [sum(val(m[1])[k] * float(m[2]) / 100 for m in parts) for k in range(5)]
    if spec.startswith("="):
        return [v * g / 100 for v in five(spec[1:])]
    i, _, y = spec.partition("/")
    return [v / float(y or 1) * g / 100 for v in val(i)]


def rnd(v):
    return [int(a) if a == int(a) else a for a in (round(b, 2) for b in v)]


def build(src=None):
    src = src or json.loads((T / "foods_src.json").read_text(encoding="utf-8"))
    opt = options()
    keys = list(opt)
    vals = {k: [rnd(per_unit(i[2], 0, src)) for i in g["items"]] for k, g in opt.items()}
    out, seen = [], {}
    for at, x in rows():
        try:
            assert len(x) in (7, 8, 9), "欄位數不對"
            zh, en, alias, u, ue, g, spec = x[:7]
            g = float(g)
            for name in (zh, en.lower()):
                assert name and name not in seen, f"名稱重複（{seen.get(name)}）：{name}"
                seen[name] = at
            assert not re.search(r"[、，,+＋]", zh + en), "名稱不能有頓號、逗號、加號（餐點名稱用它們分開好幾樣）"
            assert len(zh) <= 24 and len(en) <= 48 and u and ue, "名稱太長，或少了單位"
            one = spec == "-" or spec.startswith("==") or ":" in spec
            assert g > 0 or one, "單一食物要寫一單位幾克"
            v, extra = rnd(per_unit(spec, g, src)), []
            if len(x) > 8 and x[8]:  # 可以點選的：數字 = 本體 + 預設勾的；另外附上本體和預設，畫面上可以改
                pick = []
                for part in x[8].split(";"):
                    k, _, names = (s.strip() for s in part.partition("="))
                    items = [i[0] for i in opt[k]["items"]]
                    on = [items.index(s.strip()) for s in names.split(",") if s.strip()]
                    assert not opt[k]["one"] or len(on) == 1, f"「{k}」是單選，要剛好一個預設"
                    pick.append([keys.index(k), on])
                extra = [[v, pick]]
                v = rnd(v[j] + sum(vals[keys[k]][i][j] for k, on in pick for i in on) for j in range(5))
            n = float(x[7]) if len(x) > 7 and x[7] else 1
            assert n > 0 and v[4] <= v[2] + 0.11 and all(a >= 0 for a in v), f"數字不對：{v}"
            if spec.startswith("==") and spec.endswith("-"):
                v[4] = None  # 店家沒公布糖：畫面會說，不當成 0
            out.append([zh, en, alias, u, ue, *rnd([g, n]), *v, *extra])
        except (AssertionError, KeyError, ValueError) as e:
            raise SystemExit(f"{at}  {'|'.join(x)}\n  → {type(e).__name__} {e}")
    return out, [[k, g["en"], int(g["one"]), [[i[0], i[1], *v] for i, v in zip(g["items"], vals[k])]] for k, g in opt.items()]


def main():
    if sys.argv[1:2] == ["--src"]:
        load_source(sys.argv[2])
    out, opt = build()
    js = lambda r: json.dumps(r, ensure_ascii=False, separators=(",", ":"))
    body = lambda a: ",\n".join("  " + js(r) for r in a)
    (T.parent / "foods.js").write_text(f"""// 內建食物表。這個檔是產生的，不要直接改：改 tools/foods/*.txt，再跑 python tools/build_foods.py
// 資料：衛生福利部食品藥物管理署「食品營養成分資料集」（政府資料開放授權條款第 1 版）
// [中文, 英文, 別名, 單位, 英文單位, 一單位幾克（0 = 一道菜）, 預設幾單位, 一單位的：大卡, 蛋白質, 碳水, 脂肪, 糖（null = 店家沒公布）,
//   能點選的才有：[本體的五個數字, [[第幾組, [預設哪幾樣]], …]]]
const FOODS = [
{body(out)},
];
// 點選用的組：[中文, 英文, 單選 1 / 複選 0, [[中文, 英文, 大卡, 蛋白質, 碳水, 脂肪, 糖], …]]
const FOOD_OPTS = [
{body(opt)},
];
""", encoding="utf-8", newline="\n")
    return out


if __name__ == "__main__":
    print(len(main()), "foods")
