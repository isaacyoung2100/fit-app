/* =========================================================
 * 電腦版：寬螢幕把一頁的內容分成兩欄（選單移到左邊是 style.css 做的）
 * 各頁照常畫成一長條（手機版就是這樣），畫完再由 render() 呼叫 deskLayout() 搬進兩欄，手機完全不受影響
 * ========================================================= */
const deskMq = matchMedia('(min-width: 1080px) and (min-height: 480px)');
// 電腦寬度（≥900px，選單在左邊）介面文字不放 emoji，比較有質感；手機照舊，輸出的文字跟以前一字不差
const deskWideMq = matchMedia('(min-width: 900px) and (min-height: 480px)');
const emo = (e) => (deskWideMq.matches ? '' : e);
// 留在最上面、橫跨兩欄的：切換列、日期、打招呼、數字摘要
const DESK_FULL = '.data-seg, .diet-nav, .hello, .mascot-banner, .data-say, .grp-tabs, .chips-wrap, .an-weeks, .an-stats, .ov-vs, .back-link, .plan-wrap';
// 指定右欄從哪一塊開始；沒指定的頁面照高度對半分
const DESK_SPLIT = {
  diet: (b) => b.matches('.title-row'),
  train: (b) => b.matches('.section-title'),
  hist: (b) => b.matches('.section-title') && !b.nextElementSibling.querySelector('.heat, .heat-wrap, [class*="heat"]'),
  ex: (b) => b.matches('.section-title'),
  friend: (b) => b.matches('.frd-seg'), // 切換鈕跟它的內容放同一欄
};

function deskPage() {
  if (tab === 'train') return state.active ? '' : 'train';
  if (tab === 'data') return dataView === 'train' ? 'hist' : dataView === 'diet' ? 'dstat' : dataView === 'body' ? 'body' : progressEx && progressEx !== AN ? 'ex' : 'exov';
  if (tab === 'me') return planEditing ? '' : meView === 'plan' ? 'plan' : 'me';
  if (tab === 'friends') return frView ? 'friend' : '';
  return tab;
}

// 標題和它下面的內容算一塊，不會被拆到兩欄
function deskBlocks(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (last && last[0].matches('.section-title')) { if (!n.matches('.section-title')) { last.push(n); continue; } }
    out.push([n]);
  }
  return out;
}
function deskHalf(blocks) { // 由上往下切一刀，讓兩欄差不多高（閱讀順序不變）
  const h = blocks.map((b) => b[b.length - 1].offsetTop + b[b.length - 1].offsetHeight - b[0].offsetTop + 12);
  const all = h.reduce((a, x) => a + x, 0);
  let left = 0, best = 1, diff = Infinity;
  for (let i = 1; i < blocks.length; i++) {
    left += h[i - 1];
    if (Math.max(left, all - left) < diff) { diff = Math.max(left, all - left); best = i; }
  }
  return best;
}
function deskColumns(parent, left, right) {
  const box = document.createElement('div');
  box.className = `desk-cols desk-${deskPage()}`;
  for (const list of [left, right]) {
    const col = document.createElement('div');
    col.className = 'desk-col';
    col.append(...list);
    box.append(col);
  }
  parent.append(box);
}

function deskLayout() {
  const view = $('#view'), page = deskPage();
  document.body.classList.toggle('desk-one', !page); // 專心做一件事的畫面：單欄置中
  if (!deskMq.matches || !page) return;
  if (page === 'dstat') { // 整頁是一張大卡：圖表放左邊，數字和體重放右邊
    const card = $('.overview', view);
    const right = [$('.ov-stats', card), $('.w-trend', card)];
    deskColumns(card, [...card.children].slice(1).filter((n) => !right.includes(n)), right);
    return;
  }
  const rest = [...view.children].filter((n) => !n.matches(DESK_FULL) && !(page === 'hist' && n.matches('.stats')));
  if (rest.length < 2) return;
  const split = DESK_SPLIT[page];
  let blocks = deskBlocks(rest);
  let at = split ? blocks.findIndex((b) => split(b[0])) : deskHalf(blocks);
  if (at < 1) at = deskHalf(blocks);
  if (at < 1 || at >= blocks.length) return;
  deskColumns(view, blocks.slice(0, at).flat(), blocks.slice(at).flat());
}

// 拉寬、拉窄視窗跨過界線：重畫（正在打字或開著視窗時等下一次）
deskMq.addEventListener('change', () => {
  const a = document.activeElement;
  if ($('#modal').open || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  render();
});
deskWideMq.addEventListener('change', () => {
  const a = document.activeElement;
  if ($('#modal').open || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  render();
});
