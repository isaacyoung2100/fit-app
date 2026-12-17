/* =========================================================
 * 語言：中文 / English
 * - 預設跟著手機或瀏覽器的語言：中文就顯示中文，其他語言顯示英文
 * - 我的 → 外觀可以切換，記在 localStorage fitapp.lang，切換後重新載入
 * - 畫面上的文字一律寫成 L('中文', 'English')，兩種語言放在一起，改一處就看得到另一個
 * - 存進紀錄的分類（肌群、餐別這些）維持中文，只在顯示時翻譯（groupName、mealName）
 * ========================================================= */
const LANG_KEY = 'fitapp.lang';
const LANG = (() => {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v === 'zh' || v === 'en') return v;
  } catch (e) { /* 無痕模式 */ }
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'zh'];
  return /^zh/i.test(langs[0]) ? 'zh' : 'en';
})();
const EN = LANG === 'en';
const L = (zh, en) => (EN && en != null ? en : zh);
document.documentElement.lang = EN ? 'en' : 'zh-Hant';

function setLang(v) {
  try { localStorage.setItem(LANG_KEY, v); } catch (e) { /* 存不了就只換這次 */ }
  location.reload();
}

// 英文的複數：plural(3, 'set') → '3 sets'
const plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;

// 存在紀錄裡的中文分類 → 顯示用的名字
const GROUP_EN = { 胸肌: 'Chest', 背部: 'Back', 肩膀: 'Shoulders', 二頭肌: 'Biceps', 三頭肌: 'Triceps', 臀腿: 'Glutes & legs', 核心: 'Core', 其他: 'Other' };
const groupName = (g) => (EN && GROUP_EN[g]) || g;
// 細分部位（動作的 sub）：一樣存中文
const SUB_EN = {
  上胸: 'Upper chest', 中胸: 'Mid chest', 下胸: 'Lower chest',
  背闊肌: 'Lats', 中背: 'Mid back', 上斜方: 'Upper traps', 下背: 'Lower back',
  前三角: 'Front delts', 中三角: 'Side delts', 後三角: 'Rear delts',
  長頭: 'Long head', 短頭: 'Short head', 肱肌: 'Brachialis', 外側頭: 'Lateral head', 內側頭: 'Medial head',
  股四頭: 'Quads', 腿後: 'Hamstrings', 臀部: 'Glutes', 內收: 'Adductors', 小腿: 'Calves',
  腹直肌: 'Abs', 腹斜肌: 'Obliques', 深層核心: 'Deep core', 未細分: 'Unspecified',
};
const subName = (n) => (EN && SUB_EN[n]) || n;
const MEAL_EN = { 早餐: 'Breakfast', 午餐: 'Lunch', 晚餐: 'Dinner', 點心: 'Snack', 宵夜: 'Late-night snack' };
const mealName = (m) => (EN && MEAL_EN[m]) || m;
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// index.html 寫死的文字：英文寫在 data-en（純文字）、data-en-html、data-en-alt、data-en-aria、data-en-href、data-en-src
// 這支程式在 body 最後面才載入，上面的畫面都已經在了
(function translateStatic() {
  if (!EN) return;
  document.querySelectorAll('[data-en]').forEach((el) => {
    const v = el.dataset.en;
    if (!el.children.length) { el.textContent = v; return; }
    // 有圖示的按鈕（底下的分頁）：只換最後一段文字
    const texts = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (texts.length) texts[texts.length - 1].textContent = v;
  });
  document.querySelectorAll('[data-en-html]').forEach((el) => { el.innerHTML = el.dataset.enHtml; });
  document.querySelectorAll('[data-en-alt]').forEach((el) => { el.alt = el.dataset.enAlt; });
  document.querySelectorAll('[data-en-aria]').forEach((el) => el.setAttribute('aria-label', el.dataset.enAria));
  document.querySelectorAll('[data-en-src]').forEach((el) => el.setAttribute('src', el.dataset.enSrc));
  document.querySelectorAll('[data-en-href]').forEach((el) => el.setAttribute('href', el.dataset.enHref));
})();
