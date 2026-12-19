/* =========================================================
 * 身體組成（InBody 報告）：拍報告 → AI 讀數字 → 自己核對 → 存起來看變化
 * - state.body：{ 'YYYY-MM-DD': { kg, smm, … } }，一天一筆；雲端也是一天一份文件（cloud.js）
 * - 照片只用來讀數字，不存手機也不存雲端（報告上有 ID、常常是電話）
 * ========================================================= */
// [代號, 名稱, 單位, 最小, 最大]
const BODY_MAIN = [['kg', L('體重', 'Weight'), 'kg', 20, 300], ['smm', L('骨骼肌重', 'Skeletal muscle'), 'kg', 5, 100], ['fat', L('體脂肪重', 'Body fat mass'), 'kg', 0.5, 200], ['pbf', L('體脂率', 'Body fat %'), '%', 1, 75]];
const BODY_MORE = [
  ['bmi', 'BMI', '', 8, 80], ['score', L('InBody 評分', 'InBody score'), L('分', 'pts'), 1, 150], ['bmr', L('基礎代謝率', 'Basal metabolic rate'), 'kcal', 500, 5000], ['vfl', L('內臟脂肪級別', 'Visceral fat level'), L('級', 'lvl'), 1, 40],
  ['waist', L('腰圍', 'Waist'), 'cm', 30, 250], ['whr', L('腰臀圍比', 'Waist-hip ratio'), '', 0.4, 2], ['ffm', L('除脂體重', 'Fat-free mass'), 'kg', 10, 200], ['smi', 'SMI', 'kg/m²', 2, 20],
  ['water', L('身體總水重', 'Total body water'), 'kg', 5, 150], ['protein', L('蛋白質重', 'Protein'), 'kg', 1, 50], ['mineral', L('礦物質重', 'Minerals'), 'kg', 0.5, 15],
];
const BODY_PARTS = [['la', L('左手臂', 'Left arm')], ['ra', L('右手臂', 'Right arm')], ['tr', L('軀幹', 'Trunk')], ['ll', L('左腿', 'Left leg')], ['rl', L('右腿', 'Right leg')]];
const BODY_SEG = BODY_PARTS.flatMap(([k, n]) => [[`m${k}`, `${L(`${n}肌肉`, `${n} muscle`)}`, 'kg', 0.2, 80], [`f${k}`, `${L(`${n}脂肪`, `${n} fat`)}`, 'kg', 0.05, 80]]);
const BODY_FIELDS = [...BODY_MAIN, ...BODY_MORE, ...BODY_SEG];
const BODY_MAX = 300;        // 最多留幾筆
const BODY_IMG_MAX = 1100000; // 送去辨識的照片字數上限（報告字小，比餐點照片大）

function cleanBodyRec(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {};
  for (const [k, , , lo, hi] of BODY_FIELDS) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi) out[k] = Math.round(v * 100) / 100;
  }
  return out.kg ? out : null;
}
function cleanBody(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return {};
  const list = Object.entries(b)
    .filter(([k]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && !Number.isNaN(Date.parse(k)))
    .map(([k, r]) => [k, cleanBodyRec(r)]).filter(([, r]) => r)
    .sort(([a], [c]) => a.localeCompare(c)).slice(-BODY_MAX);
  return Object.fromEntries(list);
}
const bodyList = () => Object.entries(state.body).sort(([a], [b]) => a.localeCompare(b));
// 窄的地方（切換鈕、對照表的表頭）用的短名稱
const BODY_SHORT = { kg: L('體重', 'Weight'), smm: L('骨骼肌', 'Muscle'), fat: L('脂肪', 'Fat'), pbf: L('體脂率', 'Fat %') };
const bodyDate = (k) => k.replace(/-/g, '/');
const bodyNum = (v) => String(Math.round(v * 100) / 100);

// 報告上的數字彼此算得出來：對不上就是讀錯了（手寫筆跡蓋到、反光）。回傳 [[要核對的欄位…], 說明]
function bodyIssues(v) {
  const out = [];
  const has = (...ks) => ks.every((k) => v[k] > 0);
  if (has('kg', 'fat', 'pbf')) {
    const p = (v.fat / v.kg) * 100;
    if (Math.abs(p - v.pbf) > 0.6) out.push([['kg', 'fat', 'pbf'], `${L(`體脂肪重 ÷ 體重應該是 ${p.toFixed(1)}%，跟體脂率 ${bodyNum(v.pbf)}% 對不上`, `Body fat mass ÷ weight should be ${p.toFixed(1)}%, but body fat % is ${bodyNum(v.pbf)}%`)}`]);
  }
  if (has('kg', 'fat', 'ffm') && Math.abs(v.kg - v.fat - v.ffm) > 0.35) out.push([['kg', 'fat', 'ffm'], `${L(`體重減體脂肪重應該是 ${(v.kg - v.fat).toFixed(1)} kg，跟除脂體重 ${bodyNum(v.ffm)} kg 對不上`, `Weight minus body fat mass should be ${(v.kg - v.fat).toFixed(1)} kg, but fat-free mass is ${bodyNum(v.ffm)} kg`)}`]);
  if (has('kg', 'fat', 'water', 'protein', 'mineral')) {
    const t = v.fat + v.water + v.protein + v.mineral;
    if (Math.abs(t - v.kg) > 0.5) out.push([['water', 'protein', 'mineral', 'fat'], `${L(`水、蛋白質、礦物質、脂肪加起來是 ${t.toFixed(1)} kg，跟體重 ${bodyNum(v.kg)} kg 對不上`, `Water, protein, minerals and fat add up to ${t.toFixed(1)} kg, but weight is ${bodyNum(v.kg)} kg`)}`]);
  }
  const ffm = has('ffm') ? v.ffm : has('kg', 'fat') ? v.kg - v.fat : 0;
  if (has('smm') && ffm && (v.smm / ffm < 0.45 || v.smm / ffm > 0.66)) out.push([['smm'], `${L(`骨骼肌重 ${bodyNum(v.smm)} kg 看起來不太對`, `Skeletal muscle ${bodyNum(v.smm)} kg doesn't look right`)}`]);
  return out;
}

/* ---------- 貼上文字 → 數字（不用 AI，直接在手機上認名稱和數字；貼上的文字不保存） ---------- */
const BODY_PROMPT = L(`請讀這張 InBody（身體組成）報告，只列出數字，一行一項，格式是「名稱：數字 單位」，不要表格、不要說明。
依序列：測量日期、體重、骨骼肌重、體脂肪重、體脂率、BMI、InBody 評分、基礎代謝率、內臟脂肪級別、腰圍、腰臀圍比、除脂體重、SMI、身體總水重、蛋白質重、礦物質重。
再列各部位的肌肉和脂肪（公斤），例如「左手臂肌肉：2.1 kg」「左手臂脂肪：1.0 kg」，部位有左手臂、右手臂、軀幹、左腿、右腿。
報告上沒有的項目就跳過。不要列出 ID、姓名、電話、身高、年齡。`, `Read this InBody (body composition) report and list only the numbers, one per line, as "Name: number unit". No tables, no explanations.
In this order: Test date, Weight, Skeletal muscle mass, Body fat mass, Percent body fat, BMI, InBody score, Basal metabolic rate, Visceral fat level, Waist circumference, Waist-hip ratio, Fat-free mass, SMI, Total body water, Protein, Minerals.
Then the muscle and fat of each body part in kg, like "Left arm muscle: 2.1 kg" and "Left arm fat: 1.0 kg", for left arm, right arm, trunk, left leg, right leg.
Skip anything not on the report. Do not list the ID, name, phone number, height or age.`);
// 名稱的各種寫法。null 是「長得像但不是」的（目標體重、體重控制…），先認走才不會被當成體重
const BODY_WORDS = [
  [null, '目標體重|理想體重|標準體重|建議體重|適當體重|體重控制|脂肪控制|肌肉控制|target weight|ideal weight|weight control|fat control|muscle control|身高|height|年齡|age\\b|肥胖度|obesity degree|細胞外水分比率?|ecw ?/ ?tbw|細胞[內外]水分?|[ie]cw'],
  ['ffm', '除脂體重|去脂體重|fat[- ]free mass|lean body mass|ffm|lbm'],
  ['kg', '體重|body weight|weight'],
  ['smi', '骨骼肌質量指數|骨骼肌指數|skeletal muscle index|smi'],
  ['smm', '骨骼肌重量?|骨骼肌量|骨骼肌肉量|骨骼肌|skeletal muscle mass|skeletal muscle|smm'],
  ['pbf', '體脂肪?率|體脂肪?百分比|percent body fat|body fat percentage|body fat ?%|pbf'],
  ['vfl', '內臟脂肪(?:級別|等級|指數|水平|程度)?|visceral fat(?: level| area)?|vfl'],
  ['fat', '體脂肪重量?|體脂肪量|體脂肪|脂肪重量?|脂肪量|body fat mass|fat mass|bfm'],
  ['bmi', '身體質量指數|bmi'],
  ['score', 'inbody ?評分|inbody ?分數|inbody ?score|健康評分|身體評分|評分'],
  ['bmr', '基礎代謝率?|basal metabolic rate|bmr'],
  ['whr', '腰臀圍?比|waist[- ](?:to[- ])?hip ratio|whr'],
  ['waist', '腰圍|waist circumference|waist'],
  ['water', '身體總水重|身體總水分|總水分|體水分|total body water|tbw'],
  ['protein', '蛋白質重?|protein'],
  ['mineral', '礦物質重?|無機鹽|minerals?'],
];
const BODY_PART_WORDS = [['la', '左手臂|左上肢|左臂|左手|left arm'], ['ra', '右手臂|右上肢|右臂|右手|right arm'], ['tr', '軀幹|躯幹|trunk'], ['ll', '左腿|左下肢|左腳|left leg'], ['rl', '右腿|右下肢|右腳|right leg']];
const BODY_RANGE = Object.fromEntries(BODY_FIELDS.map(([k, , , lo, hi]) => [k, [lo, hi]]));
function parseBodyText(text) {
  const t = String(text || '').slice(0, 20000).normalize('NFKC').replace(/[*_`#>|]/g, ' ').replace(/kg\s*\/\s*m\s*[2²]/gi, ' ').replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  const out = {}, today = todayKey();
  let date = '';
  const dm = t.match(/(20\d\d)\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (dm) { const d = `${dm[1]}-${pad2(+dm[2])}-${pad2(+dm[3])}`; if (d <= today && !Number.isNaN(Date.parse(d))) date = d; }
  // 一段文字裡第一個落在合理範圍的數字；noPct：後面接 % 的不要（各部位的「98%」是跟標準比，不是公斤）
  const num = (str, k, noPct) => {
    for (const m of str.matchAll(/(\d+(?:[.,]\d+)?)\s*(%?)/g)) {
      const v = parseFloat(m[1].replace(',', '.'));
      if (noPct && m[2]) continue;
      if (v >= BODY_RANGE[k][0] && v <= BODY_RANGE[k][1]) return v;
    }
    return null;
  };
  const put = (k, v) => { if (v != null && out[k] == null) out[k] = v; };
  const find = (line, words) => { // 這一行出現了哪些名稱：長的先認，位置不重疊
    const hits = [];
    for (const [k, re] of words) for (const m of line.matchAll(new RegExp(re, 'gi'))) hits.push({ k, a: m.index, b: m.index + m[0].length });
    hits.sort((x, y) => (y.b - y.a) - (x.b - x.a) || x.a - y.a);
    const keep = [];
    for (const h of hits) if (!keep.some((o) => h.a < o.b && o.a < h.b)) keep.push(h);
    return keep.sort((x, y) => x.a - y.a);
  };
  const KIND = [['m', '肌肉|muscle|lean'], ['f', '脂肪|fat']];
  const lines = t.split(/\n/).map((l) => l.replace(/\(?\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}日?\)?/g, ' '));
  let cols = []; // 各部位那一段的標題說的是肌肉、脂肪，還是兩欄都有
  lines.forEach((line, i) => {
    const parts = find(line, BODY_PART_WORDS);
    if (parts.length) {
      parts.forEach((pt, j) => {
        const seg = line.slice(pt.b, parts[j + 1] ? parts[j + 1].a : undefined);
        const head = line.slice(j ? parts[j - 1].b : 0, pt.a); // 「肌肉 左手臂：2.1」這種寫在前面的
        const kinds = find(seg, KIND);
        if (kinds.length) kinds.forEach((kd, n) => put(kd.k + pt.k, num(seg.slice(kd.b, kinds[n + 1] ? kinds[n + 1].a : undefined), kd.k + pt.k, true)));
        else {
          const hk = find(head, KIND), order = hk.length ? [hk[hk.length - 1].k] : cols;
          const nums = [...seg.matchAll(/(\d+(?:[.,]\d+)?)\s*(%?)/g)].filter((m) => !m[2]).map((m) => parseFloat(m[1].replace(',', '.')));
          order.forEach((kd, n) => { const k = kd + pt.k, v = nums[n]; if (v != null && v >= BODY_RANGE[k][0] && v <= BODY_RANGE[k][1]) put(k, v); });
        }
      });
      return;
    }
    const hits = find(line, BODY_WORDS);
    if (!/\d/.test(line)) { const kd = find(line, KIND); if (kd.length) cols = kd.map((x) => x.k).filter((v, n, a) => a.indexOf(v) === n); }
    hits.forEach((h, j) => {
      if (!h.k) return;
      let v = num(line.slice(h.b, hits[j + 1] ? hits[j + 1].a : undefined), h.k);
      // 名稱一行、數字在下一行
      if (v == null && hits.length === 1 && !/\d/.test(line.slice(h.b)) && lines[i + 1] && /^\s*[:：]?\s*\d/.test(lines[i + 1]) && !find(lines[i + 1], BODY_WORDS).length) v = num(lines[i + 1], h.k);
      put(h.k, v);
    });
  });
  return { v: out, date };
}

/* ---------- 統計 → 身體組成 ---------- */
let bodyMetric = 'smm';
function bodyPickBtns() {
  if (!aiOn()) {
    return `
    <button type="button" class="btn btn-primary btn-block" data-action="body-paste" style="margin-top:10px">${L(`📋 貼上 AI 讀好的文字`, `📋 Paste text from your AI`)}</button>
    <button type="button" class="link-btn small body-manual" data-action="body-new">${L(`自己輸入`, `Enter it myself`)}</button>
    ${!aiUid() ? L('<p class="small muted body-ai-note">登入雲端同步後，可以拍報告讓 AI 讀數字（限開通的帳號）。</p>', '<p class="small muted body-ai-note">Sign in to cloud sync to let AI read the numbers from a photo (invited accounts only).</p>') : ''}`;
  }
  return `
    <div class="mf-photo-btns">
      <label class="btn btn-primary">${L(`📷 拍報告`, `📷 Take a photo`)}<input type="file" accept="image/*" capture="environment" class="vh" data-body-in></label>
      <label class="btn btn-ghost">${L(`🖼️ 相簿`, `🖼️ Photo library`)}<input type="file" accept="image/*" class="vh" data-body-in></label>
    </div>
    <div class="body-alt"><button type="button" class="link-btn small" data-action="body-paste">${L(`貼上文字`, `Paste text`)}</button><button type="button" class="link-btn small" data-action="body-new">${L(`自己輸入`, `Enter it myself`)}</button></div>
    <p class="small muted body-ai-note">${L(`報告照片會送到 Google 的 AI 讀數字，讀完不保存。報告上的 ID 如果是電話，可以先遮住再拍。`, `The photo goes to Google's AI to read the numbers and isn't kept. If the ID on the report is a phone number, cover it before taking the photo.`)}</p>`;
}
// 變化：骨骼肌變多、脂肪變少是好的；體重不分好壞
// 往哪邊是好的：肌肉類變多、脂肪類變少；體重、BMI 不分好壞
const BODY_UP = new Set(['smm', 'score', 'bmr', 'ffm', 'smi', 'water', 'protein', 'mineral', ...BODY_PARTS.map(([k]) => `m${k}`)]);
const BODY_DOWN = new Set(['fat', 'pbf', 'vfl', 'whr', 'waist', ...BODY_PARTS.map(([k]) => `f${k}`)]);
const bodyDiff = (a, b) => { const d = a - b, q = Math.abs(a) < 10 ? 100 : 10; return Math.round(d * q) / q; }; // 小的數字（各部位、腰臀比）看到小數兩位
const bodyTone = (k, d) => (!d ? 'muted' : BODY_UP.has(k) ? (d > 0 ? 'ov-up' : 'ov-down') : BODY_DOWN.has(k) ? (d < 0 ? 'ov-up' : 'ov-down') : 'muted');
function bodyDelta(k, now, prev, flat = true) {
  if (!prev || !(now[k] > 0) || !(prev[k] > 0)) return '';
  const d = bodyDiff(now[k], prev[k]);
  if (!d) return flat ? L('<small class="muted">持平</small>', '<small class="muted">No change</small>') : '';
  return `<small class="${bodyTone(k, d)}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}</small>`;
}
function bodyHtml() {
  const list = bodyList();
  if (!list.length) {
    return `<div class="card body-empty"><b>${L(`還沒有身體組成紀錄`, `No body composition records yet`)}</b>
      <p class="small muted">${aiOn() ? L(`拍一張 InBody 報告，AI 會讀出體重、骨骼肌、體脂率這些數字，你核對過再存。量幾次之後就看得到變化。`, `Take a photo of an InBody report and AI reads weight, skeletal muscle, body fat % and more. Check them before saving. After a few scans you'll see how things change.`) : L(`把 InBody 報告拍給你常用的 AI 讀，再把它列出的數字整段貼上來，核對過就能存。量幾次之後就看得到變化。`, `Have the AI you use read your InBody report, then paste its list of numbers here. Check them and save. After a few scans you'll see how things change.`)}</p>
      ${bodyPickBtns()}</div>`;
  }
  const [date, now] = list[list.length - 1];
  const [prevDate, prev] = list.length > 1 ? list[list.length - 2] : [null, null];
  const tiles = BODY_MAIN.map(([k, name, unit]) => `
    <div class="stat"><div class="v num">${now[k] ? bodyNum(now[k]) : '–'}<small> ${unit}</small></div><div class="k">${name} ${bodyDelta(k, now, prev)}</div></div>`).join('');
  const metric = BODY_FIELDS.find(([k]) => k === bodyMetric && list.some(([, r]) => r[k])) || BODY_MAIN[1];
  const mk = metric[0], unit = metric[2];
  const series = list.filter(([, r]) => r[mk]).map(([k, r]) => ({ t: dateFromKey(k).getTime(), v: r[mk], tip: `<b>${bodyNum(r[mk])} ${unit}</b>`, label: bodyNum(r[mk]) }));
  // 圖上面的一句話：現在多少、跟第一次比變了多少、最高最低
  let sum = '';
  if (series.length) {
    const has = list.filter(([, r]) => r[mk]), [d0, r0] = has[0], last = has[has.length - 1][1];
    const d = bodyDiff(last[mk], r0[mk]), vals = has.map(([, r]) => r[mk]);
    sum = `<div class="body-sum">
      <div class="body-sum-now"><span>${metric[1]}</span><b class="num">${bodyNum(last[mk])}<small> ${unit}</small></b></div>
      ${has.length > 1 ? `<div class="body-sum-chg"><span>${L(`跟第一次 ${bodyDate(d0)} 比`, `Since ${bodyDate(d0)}`)}</span><b class="num ${bodyTone(mk, d)}">${d ? `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}${unit === '%' ? '' : ' '}${unit}${unit !== '%' && r0[mk] ? `<small>（${d > 0 ? '+' : '−'}${Math.abs(Math.round((d / r0[mk]) * 1000) / 10)}%）</small>` : ''}` : L('持平', 'No change')}</b>
        <small>${L(`${has.length} 次紀錄 · 最高 ${bodyNum(Math.max(...vals))} · 最低 ${bodyNum(Math.min(...vals))}`, `${has.length} records · high ${bodyNum(Math.max(...vals))} · low ${bodyNum(Math.min(...vals))}`)}</small></div>` : ''}
    </div>`;
  }
  const pickBtn = (k, inner, cls = '') => (list.filter(([, r]) => r[k]).length > 1 ? `<button type="button" class="body-pick ${cls}${k === mk ? ' on' : ''}" data-action="body-metric" data-v="${k}" data-jump="1" aria-label="${L(`看 ${BODY_FIELDS.find((f) => f[0] === k)[1]} 的變化圖`, `Chart ${BODY_FIELDS.find((f) => f[0] === k)[1]}`)}">${inner}</button>` : `<span class="body-pick ${cls}">${inner}</span>`);
  const more = BODY_MORE.filter(([k]) => now[k]).map(([k, name, u]) => `<div><span>${name}</span>${bodyDelta(k, now, prev, false)}${pickBtn(k, `<b class="num">${bodyNum(now[k])}<small> ${u}</small></b><i aria-hidden="true">›</i>`)}</div>`).join('');
  const segCell = (k) => (now[k] ? pickBtn(k, `<b class="num">${bodyNum(now[k])}</b>${bodyDelta(k, now, prev, false)}`, 'cell') : '–');
  const seg = BODY_PARTS.filter(([k]) => now[`m${k}`] || now[`f${k}`]).map(([k, name]) => `
    <tr><th scope="row">${name}</th><td>${segCell(`m${k}`)}</td><td>${segCell(`f${k}`)}</td></tr>`).join('');
  const canPick = list.length > 1;
  const cmpCell = (k, r, pr) => `<span class="num">${r[k] ? bodyNum(r[k]) : '–'}${bodyDelta(k, r, pr, false)}</span>`;
  return `
    <div class="card">
      <div class="row"><b>${bodyDate(date)}</b><span class="spacer"></span><button type="button" class="link-btn small" data-action="body-edit" data-date="${date}">${L(`修改`, `Edit`)}</button></div>
      <div class="body-stats">${tiles}</div>
      ${prev ? `<p class="small muted body-vs">${L(`▲▼ 跟上次 ${bodyDate(prevDate)} 比`, `▲▼ vs. last time (${bodyDate(prevDate)})`)}</p>` : ''}
    </div>
    <div class="card body-scan"><b>${L(`新增一份報告`, `Add a report`)}</b>${bodyPickBtns()}</div>
    <div class="section-title">${L(`變化`, `Changes`)}</div>
    <div class="card" id="body-chart">
      <div class="seg body-seg" role="group" aria-label="${L(`看哪個數字`, `Which number`)}">${BODY_MAIN.map(([k, name]) => `<button type="button" class="${k === metric[0] ? 'active' : ''}" aria-pressed="${k === metric[0]}" data-action="body-metric" data-v="${k}">${L(name, BODY_SHORT[k])}</button>`).join('')}</div>
      ${BODY_MAIN.some(([k]) => k === mk) ? '' : `<p class="small body-other-on">${L(`現在看的是：${metric[1]}`, `Now showing: ${metric[1]}`)}</p>`}
      ${sum}
      ${series.length ? lineChartHtml(series, { labels: true }) : L('<p class="chart-empty">還沒有這個數字</p>', '<p class="chart-empty">No data for this one yet</p>')}
      ${series.length === 1 ? L('<p class="small muted body-vs">再量一次就看得到變化</p>', '<p class="small muted body-vs">Measure once more to see a change</p>') : ''}
    </div>
    ${more ? `<div class="section-title">${L(`其他數字`, `Other numbers`)} <small class="an-sub">${prev ? L(`跟上次比${canPick ? ' · 點數字看變化圖' : ''}`, `vs. last time${canPick ? ' · tap a number to chart it' : ''}`) : bodyDate(date)}</small></div><div class="card body-more">${more}</div>` : ''}
    ${seg ? `<div class="section-title">${L(`各部位`, `By body part`)} <small class="an-sub">kg${prev ? L(' · 跟上次比', ' · vs. last time') : ''}</small></div><div class="card"><table class="body-seg-t"><thead><tr><th></th><th>${L(`肌肉`, `Muscle`)}</th><th>${L(`脂肪`, `Fat`)}</th></tr></thead><tbody>${seg}</tbody></table></div>` : ''}
    <div class="section-title">${L(`所有紀錄`, `All records`)}</div>
    <div class="card list-card an-exs body-cmp">
      <div class="body-cmp-h" aria-hidden="true"><span>${L(`日期`, `Date`)}</span>${BODY_MAIN.map(([k, , u]) => `<span>${BODY_SHORT[k]}${BODY_SHORT[k].endsWith('%') ? '' : `<small> ${u}</small>`}</span>`).join('')}</div>
      ${list.slice().reverse().map(([k, r], i, a) => `
      <button type="button" class="an-ex body-cmp-r" data-action="body-edit" data-date="${k}" aria-label="${bodyDate(k)}${L(`，體重 ${bodyNum(r.kg)} kg，點一下修改`, `, weight ${bodyNum(r.kg)} kg, tap to edit`)}">
        <span class="body-cmp-d num">${k.slice(5).replace('-', '/')}<small>${k.slice(0, 4)}</small></span>
        ${BODY_MAIN.map(([f]) => cmpCell(f, r, a[i + 1] && a[i + 1][1])).join('')}
      </button>`).join('')}</div>
    ${list.length > 1 ? `<p class="small muted body-vs">${L(`▲▼ 每一筆都是跟它的前一次比。點一列可以修改。`, `▲▼ compares each record with the one before it. Tap a row to edit.`)}</p>` : ''}`;
}

/* ---------- 核對 / 輸入的視窗 ---------- */
let bodyForm = null; // { old: 修改哪一天, img, busy, msg }
function bodyInput([k, name, unit], v) {
  return `<label class="body-f" data-f="${k}"><span>${name}</span><input class="inp num" type="text" inputmode="decimal" data-body="${k}" value="${v[k] ? bodyNum(v[k]) : ''}" placeholder="–"><i>${unit}</i></label>`;
}
function openBodyForm(f, v = {}) {
  bodyForm = f;
  const date = f.date || todayKey();
  const segOpen = BODY_SEG.some(([k]) => v[k]), moreOpen = BODY_MORE.some(([k]) => v[k]);
  openModal(`
    <div class="row"><h2 style="margin:0">${f.old ? L('修改紀錄', 'Edit record') : f.img ? L('核對報告', 'Check the report') : f.paste ? L('貼上報告', 'Paste a report') : L('輸入報告', 'Enter a report')}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    ${f.img ? `<button type="button" class="body-img" data-action="body-zoom" aria-label="${L(`放大或縮小報告照片`, `Zoom the report photo`)}"><img src="${f.img}" alt="${L(`報告照片`, `Report photo`)}"></button>
      <p class="small muted body-vs">${L(`點照片可以放大。照片只用來讀數字，不會存起來。`, `Tap the photo to zoom. It's only used to read the numbers and isn't saved.`)}</p>` : ''}
    ${f.paste ? `<div class="body-paste">
      <p class="small muted">${L(`把報告照片丟給你常用的 AI（ChatGPT、Gemini、Claude…），請它列出數字，再把整段貼到這裡。`, `Give the report photo to the AI you use (ChatGPT, Gemini, Claude…), ask it to list the numbers, then paste the whole reply here.`)}</p>
      <textarea id="body-text" rows="5" aria-label="${L(`AI 讀好的文字`, `Text from your AI`)}" placeholder="${L(`體重：57.3 kg&#10;骨骼肌重：21.5 kg&#10;體脂率：28.4 %&#10;…`, `Weight: 57.3 kg&#10;Skeletal muscle mass: 21.5 kg&#10;Body fat: 28.4 %&#10;…`)}">${esc(f.text || '')}</textarea>
      <div class="btn-row"><button type="button" class="btn btn-ghost" data-action="body-prompt">${L(`複製 AI 指令`, `Copy AI prompt`)}</button><button type="button" class="btn btn-primary" data-action="body-parse">${L(`讀取並填入`, `Read and fill in`)}</button></div>
    </div>` : ''}
    ${f.busy ? L('<p class="body-busy" role="status">✨ AI 讀報告中，大約 10–30 秒…</p>', '<p class="body-busy" role="status">✨ AI is reading the report, about 10–30 seconds…</p>') : `
    <p class="small body-msg" id="body-msg" role="status">${esc(f.msg || '')}</p>
    <label class="body-f"><span>${L(`測量日期`, `Date measured`)}</span><input class="inp" type="date" id="body-date" value="${date}" max="${todayKey()}"></label>
    <div id="body-dup"></div>
    <div class="body-grid">${BODY_MAIN.map((x) => bodyInput(x, v)).join('')}</div>
    <div id="body-issues" role="status"></div>
    <details class="body-d"${moreOpen ? ' open' : ''}><summary>${L(`其他數字`, `Other numbers`)}</summary><div class="body-grid">${BODY_MORE.map((x) => bodyInput(x, v)).join('')}</div></details>
    <details class="body-d"${segOpen ? ' open' : ''}><summary>${L(`各部位肌肉、脂肪`, `Muscle and fat by body part`)}</summary><div class="body-grid">${BODY_SEG.map((x) => bodyInput(x, v)).join('')}</div></details>
    ${dietOn() ? '<label class="body-w"><input type="checkbox" id="body-weight"><span></span></label>' : ''}
    <div class="btn-row">
      ${f.old ? L('<button type="button" class="btn btn-danger" data-action="body-del">刪除</button>', '<button type="button" class="btn btn-danger" data-action="body-del">Delete</button>') : ''}
      <button type="button" class="btn btn-primary" data-action="body-save" style="flex:2">${L(`儲存`, `Save`)}</button>
    </div>`}`);
  if (!f.busy) { bodyDateChanged(); bodyCheck(); }
}
function bodyValues() {
  const v = {};
  for (const el of $$('#modal [data-body]')) { const n = parseNum(el.value); if (n != null) v[el.dataset.body] = n; }
  return v;
}
// 日期換了：這天有沒有紀錄、體重要不要一起記
function bodyDateChanged() {
  const d = $('#body-date').value;
  const dup = d !== bodyForm.old && state.body[d];
  $('#body-dup').innerHTML = dup ? L('<p class="small body-warn">這天已經有一筆，儲存會取代它</p>', '<p class="small body-warn">There\'s already a record on this day. Saving replaces it</p>') : '';
  const box = $('#body-weight');
  if (!box) return;
  const had = diet().weights[d];
  box.checked = !had;
  box.nextElementSibling.textContent = had ? `${L(`也更新這天的體重（現在記的是 ${fmtW(had)} kg）`, `Also update this day's weight (now ${fmtW(had)} kg)`)}` : L('也記到飲食的體重', 'Also add to weight in Food');
}
function bodyCheck() {
  const v = bodyValues();
  const issues = bodyIssues(v);
  const bad = new Set(issues.flatMap(([ks]) => ks));
  for (const [k, , , lo, hi] of BODY_FIELDS) if (v[k] != null && (v[k] < lo || v[k] > hi)) bad.add(k);
  for (const el of $$('#modal .body-f[data-f]')) el.classList.toggle('bad', bad.has(el.dataset.f));
  $('#body-issues').innerHTML = issues.map(([, t]) => `<p class="small body-warn">${L(`⚠️ ${esc(t)}，請對一下報告`, `⚠️ ${esc(t)}. Please check the report`)}</p>`).join('');
}

/* ---------- 拍照 → AI ---------- */
async function bodyImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    for (const [side, q] of [[2000, 0.85], [2000, 0.7], [1600, 0.7], [1400, 0.55]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', q);
      if (d.length < BODY_IMG_MAX) return d;
    }
    return null;
  } catch (e) { return null; } finally { URL.revokeObjectURL(url); }
}
async function bodyScan(file) {
  if (!aiOn()) {
    toast(!aiUid() ? L('登入雲端同步後才能用 AI 讀報告，也可以自己輸入', 'Sign in to cloud sync to let AI read reports, or enter it yourself') : aiMine() === false ? `${L(`${aiNoAccessMsg}，請按「自己輸入」`, `${aiNoAccessMsg}. Tap Enter it myself`)}` : L('AI 現在連不上，等一下再試，或按「自己輸入」', 'Can\'t reach the AI right now. Try again later or tap Enter it myself'));
    return;
  }
  const img = await bodyImage(file);
  if (!img) { toast(L('這張照片讀不了，換一張試試', 'Can\'t read this photo. Try another one')); return; }
  const f = { img, busy: true };
  openBodyForm(f);
  let v = {}, date = '', msg = '';
  try {
    const token = await window.cloud.idToken();
    if (!token) throw Object.assign(new Error('login'), { status: 401 });
    const res = await aiFetch('/inbody', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ image: img.split(',')[1] }),
    });
    if (!res.ok) throw Object.assign(new Error('ai'), { status: res.status });
    const r = await res.json();
    v = cleanBodyRec({ ...r.v, kg: (r.v && r.v.kg) || 20 }) || {};
    if (!(r.v && r.v.kg)) delete v.kg;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '') && r.date <= todayKey()) date = r.date;
    msg = `${L(`讀到 ${Object.keys(v).length} 個數字，對一下照片再儲存`, `Read ${Object.keys(v).length} numbers. Check them against the photo before saving`)}${date ? '' : L('。日期沒讀到，請自己選', '. No date found, please pick one')}`;
  } catch (e) {
    msg = (e.status === 429 ? L('今天的 AI 次數用完了，明天再試', 'You\'ve used today\'s AI scans. Try again tomorrow')
      : e.status === 401 ? L('登入過期了，到「我的」重新登入', 'You\'ve been signed out. Sign in again under Me')
      : e.status === 403 ? L('這個帳號沒有開通 AI', 'This account doesn\'t have AI')
      : e.status === 422 ? L('這張看不出是 InBody 報告，拍清楚、拍完整一點再試', 'This doesn\'t look like an InBody report. Take a clearer photo of the whole page')
      : !navigator.onLine ? L('沒有網路，等一下再試', 'No internet. Try again later') : L('AI 這次沒讀出來，再拍一次試試', 'The AI couldn\'t read it this time. Take the photo again')) + L('。也可以看著照片自己填', '. You can also type the numbers in from the photo');
  }
  if (bodyForm !== f || !$('#modal').open) return; // 已經關掉了
  openBodyForm({ img, date, msg }, v);
}

document.addEventListener('change', (e) => {
  if (e.target.id === 'body-date') { bodyDateChanged(); return; }
  if (!e.target.matches('[data-body-in]')) return;
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (file) bodyScan(file);
});
document.addEventListener('input', (e) => { if (e.target.matches('[data-body]')) bodyCheck(); });

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action^="body-"]');
  if (!el) return;
  switch (el.dataset.action) {
    case 'body-metric':
      bodyMetric = el.dataset.v;
      render();
      if (el.dataset.jump && $('#body-chart')) $('#body-chart').scrollIntoView({ block: 'center', behavior: 'smooth' });
      break;
    case 'body-new':
      openBodyForm({});
      break;
    case 'body-paste':
      openBodyForm({ paste: true });
      $('#body-text').focus();
      break;
    case 'body-prompt':
      try { await navigator.clipboard.writeText(BODY_PROMPT); toast(L('指令複製好了，連同報告照片一起貼給 AI', 'Prompt copied. Send it to your AI with the report photo')); }
      catch (e) { $('#body-text').value = BODY_PROMPT; toast(L('不能自動複製，指令放在下面的框裡了，自己全選複製', 'Couldn\'t copy automatically. The prompt is in the box below; select all and copy it')); }
      break;
    case 'body-parse': {
      const text = $('#body-text').value, got = parseBodyText(text), n = Object.keys(got.v).length;
      if (!n) { const m = $('#body-msg'); m.textContent = L('讀不到數字。要有「體重：57.3」這樣的名稱和數字，可以按「複製 AI 指令」請 AI 照格式列', 'Couldn\'t find any numbers. It needs lines like "Weight: 57.3". Tap "Copy AI prompt" to get the right format'); m.classList.add('body-warn'); break; }
      // 原本已經填的留著，貼上的蓋過去
      openBodyForm({ ...bodyForm, paste: true, text, date: got.date || $('#body-date').value, msg: `${L(`讀到 ${n} 個數字${got.v.kg ? '' : '，但沒有體重'}，請對一下報告再儲存`, `Found ${n} numbers${got.v.kg ? '' : ', but no weight'}. Check them against the report, then save`)}` }, { ...bodyValues(), ...got.v });
      break;
    }
    case 'body-edit':
      if (state.body[el.dataset.date]) openBodyForm({ old: el.dataset.date, date: el.dataset.date }, state.body[el.dataset.date]);
      break;
    case 'body-zoom':
      el.classList.toggle('zoom');
      break;
    case 'body-save': {
      const d = $('#body-date').value, v = bodyValues();
      const say = (t) => { const m = $('#body-msg'); m.textContent = t; m.classList.add('body-warn'); m.scrollIntoView({ block: 'center' }); };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > todayKey()) { say(L('選一下測量日期', 'Pick the date measured')); return; }
      if (!v.kg) { say(L('至少要有體重', 'Weight is required')); return; }
      const wrong = BODY_FIELDS.find(([k, , , lo, hi]) => v[k] != null && (v[k] < lo || v[k] > hi));
      if (wrong) { say(`${L(`${wrong[1]} ${bodyNum(v[wrong[0]])} 看起來不太對`, `${wrong[1]} ${bodyNum(v[wrong[0]])} doesn't look right`)}`); return; }
      const next = { ...state.body };
      if (bodyForm.old) delete next[bodyForm.old];
      next[d] = v;
      state.body = cleanBody(next);
      if ($('#body-weight') && $('#body-weight').checked) diet().weights[d] = r1(v.kg);
      saveState();
      closeModal();
      render();
      toast(L('身體組成存好了', 'Body composition saved'));
      break;
    }
    case 'body-del': {
      const d = bodyForm.old;
      if (!(await confirmDialog(`${L(`刪除 ${bodyDate(d)} 的身體組成？`, `Delete the body composition from ${bodyDate(d)}?`)}`, L('刪除後無法復原。飲食裡記的體重不會動。', 'This can\'t be undone. Your weight in Food won\'t change.'), L('刪除', 'Delete'), true))) return;
      state.body = { ...state.body };
      delete state.body[d];
      saveState();
      render();
      toast(L('已刪除', 'Deleted'));
      break;
    }
  }
});
