// グラフ
// ・予算メーター（使った割合と、今日が期間のどこか。ペースより先に使った分は赤）
// ・カテゴリ別の横棒（多い順・1色）
// ・日ごとの使った額（縦棒）と 1日の目安（点線）
// ・期間ごとの使った額（縦棒）と予算（点線）
// ・お金の合計の移り変わり（線）
// どのグラフも、指で触るとその数字が出る。「表で見る」で同じ数字を表でも見られる

import { esc, yen, yenShort, md, mdw, clamp } from './util.js';
import { catName } from './model.js';
import { icon } from './ui.js';

const STATUS = {
  good: { label: 'ペースどおり', ic: 'check' },
  warn: { label: 'ペース速め', ic: 'alert' },
  over: { label: '予算オーバー', ic: 'x' },
};

// ---- 予算メーター ----
export function meterHtml(s) {
  const used = s.budget > 0 ? clamp(s.spent / s.budget, 0, 1) : s.spent > 0 ? 1 : 0;
  const pctUsed = Math.round(Math.min(s.spentFrac, 9.99) * 100);
  const pctTime = Math.round(s.elapsedFrac * 100);
  const st = STATUS[s.status];
  const label = `予算の${pctUsed}%を使いました${s.current ? `。期間の${pctTime}%が過ぎています` : ''}`;
  // ペース速め：今日の線より先に使った分を赤で見せる
  const ahead = s.status === 'warn' ? clamp(used - s.elapsedFrac, 0, 1) : 0;
  const base = ahead ? used - ahead : used;
  return `
    <div class="meter st-${s.status}" role="img" aria-label="${esc(label)}">
      <div class="meter-fill" style="width:${(base * 100).toFixed(1)}%"></div>
      ${ahead ? `<div class="meter-ahead" style="left:${(base * 100).toFixed(1)}%;width:${(ahead * 100).toFixed(1)}%"></div>` : ''}
      ${s.current ? `<div class="meter-today" style="left:${(s.elapsedFrac * 100).toFixed(1)}%"></div>` : ''}
    </div>
    <div class="meter-legend">
      <span>使った <b>${yen(s.spent)}</b>（${pctUsed}%）</span>
      ${s.current ? `<span class="muted"><span class="today-key"></span>今日 ${pctTime}%</span>` : ''}
    </div>
    ${s.current || s.status === 'over' ? `<div class="status st-${s.status}">${icon(st.ic, 'ic st-ic')}<span>${st.label}</span></div>` : ''}`;
}

// ---- カテゴリ別 ----
export function catBarsHtml(byCat, startSpent = 0) {
  const rows = byCat.filter((x) => x.amount > 0);
  const note = startSpent > 0 ? `<div class="muted tiny">ほかに、使い始める前に使った分 ${yen(startSpent)}</div>` : '';
  if (!rows.length) return `<div class="muted small">まだ支出はありません</div>${note}`;
  const max = rows[0].amount;
  const total = rows.reduce((s, x) => s + x.amount, 0);
  return `<div class="catbars">${rows
    .map((x) => {
      const share = Math.round((x.amount / total) * 100);
      return `<button type="button" class="catrow" data-act="catDetail" data-cat="${esc(x.id)}" aria-label="${esc(catName(x.id))} ${yen(x.amount)}（${share}%）">
        <span class="catname">${esc(catName(x.id))}</span>
        <span class="catbar-area"><span class="catbar" style="--w:${(x.amount / max).toFixed(4)}"></span><span class="catamt">${yen(x.amount)}</span></span>
      </button>`;
    })
    .join('')}</div>${note}`;
}

// ---- 共通 ----

function niceStep(span, count = 4) {
  const raw = span / count;
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

// 上だけ角を丸めた棒（下は 0 の線にそろえる）
function barPath(x, y, w, base) {
  const h = base - y;
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x.toFixed(1)},${base.toFixed(1)}V${(y + r).toFixed(1)}Q${x.toFixed(1)},${y.toFixed(1)} ${(x + r).toFixed(1)},${y.toFixed(1)}H${(x + w - r).toFixed(1)}Q${(x + w).toFixed(1)},${y.toFixed(1)} ${(x + w).toFixed(1)},${(y + r).toFixed(1)}V${base.toFixed(1)}Z`;
}

function yAxis(g, { lo, hi, step, x1, x2, y, zeroIsAxis = true }) {
  let out = g;
  for (let v = lo; v <= hi + 1e-6; v += step) {
    out += `<line class="${v === 0 && zeroIsAxis ? 'axis' : 'grid'}" x1="${x1}" x2="${x2}" y1="${y(v)}" y2="${y(v)}"/>`;
    out += `<text class="tick" x="${x1 - 6}" y="${y(v) + 4}" text-anchor="end">${esc(yenShort(v))}</text>`;
  }
  return out;
}

// 指で触ったところの数字を出す
// pick(k) → { head, rows: [{ key, value, label }] }、mark(k) で印を動かす、clear() で消す
function bindHover(el, { W, count, xOf, pick, mark, clear }) {
  const svg = el.querySelector('svg');
  const tip = el.querySelector('.tip');
  if (!count) return;
  let cur = -1;
  const show = (k) => {
    k = clamp(k, 0, count - 1);
    cur = k;
    mark(k);
    const { head, rows } = pick(k);
    tip.replaceChildren();
    const h = document.createElement('div');
    h.className = 'tip-h';
    h.textContent = head;
    tip.append(h);
    for (const r of rows) {
      const line = document.createElement('div');
      line.className = 'tip-r';
      const kk = document.createElement('span');
      kk.className = `key ${r.key || 'k-none'}`;
      const v = document.createElement('b');
      v.textContent = r.value;
      const l = document.createElement('span');
      l.className = 'muted';
      l.textContent = r.label;
      line.append(kk, v, l);
      tip.append(line);
    }
    tip.classList.remove('hidden');
    const tw = tip.offsetWidth;
    const scale = el.clientWidth / W;
    tip.style.left = `${clamp(xOf(k) * scale - tw / 2, 0, el.clientWidth - tw)}px`;
  };
  const hide = () => {
    cur = -1;
    clear();
    tip.classList.add('hidden');
  };
  const fromEvent = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let k = 1; k < count; k++) if (Math.abs(xOf(k) - px) < Math.abs(xOf(best) - px)) best = k;
    return best;
  };
  svg.addEventListener('pointerdown', (ev) => show(fromEvent(ev)));
  svg.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'mouse' || ev.buttons) show(fromEvent(ev));
  });
  svg.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse') hide();
  });
  svg.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowRight') show(cur < 0 ? count - 1 : cur + 1);
    else if (ev.key === 'ArrowLeft') show(cur < 0 ? count - 1 : cur - 1);
    else if (ev.key === 'Escape') hide();
    else return;
    ev.preventDefault();
  });
  svg.addEventListener('blur', hide);
  document.addEventListener('pointerdown', function out(ev) {
    if (!document.body.contains(el)) {
      document.removeEventListener('pointerdown', out);
      return;
    }
    if (!el.contains(ev.target)) hide();
  });
}

const frame = (W, H, label, g) =>
  `<svg class="viz" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" tabindex="0" role="img" aria-label="${esc(label)}">${g}</svg><div class="tip hidden" role="status"></div>`;

// ---- 日ごとの使った額 ----

export function drawDaily(el, s) {
  const W = Math.max(260, Math.floor(el.clientWidth));
  const H = 170;
  const m = { l: 44, r: 10, t: 22, b: 24 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const days = s.period.days;
  const guide = s.budget > 0 ? Math.round(s.budget / days) : 0;
  const top = Math.max(guide, ...s.daily.map((d) => d.day), 500);
  const step = niceStep(top);
  const ymax = Math.ceil((top * 1.08) / step) * step;
  const bw = pw / days;
  const w = Math.max(2, bw - 2); // 棒と棒のあいだは 2px
  const xOf = (k) => m.l + bw * k + bw / 2;
  const y = (v) => m.t + ph - (ph * Math.max(0, v)) / ymax;
  const base = y(0);

  let g = yAxis('', { lo: 0, hi: ymax, step, x1: m.l, x2: W - m.r, y });
  g += `<text class="tick" x="${m.l}" y="${H - 6}" text-anchor="start">${esc(md(s.period.start))}</text>`;
  g += `<text class="tick" x="${W - m.r}" y="${H - 6}" text-anchor="end">${esc(md(s.period.end))}</text>`;
  g += `<rect class="sel hidden" y="${m.t}" width="${bw}" height="${ph}"/>`;
  let maxK = -1;
  s.daily.forEach((d, k) => {
    if (d.day > 0) g += `<path class="bar" d="${barPath(m.l + bw * k + (bw - w) / 2, y(d.day), w, base)}"/>`;
    if (d.day > 0 && (maxK < 0 || d.day > s.daily[maxK].day)) maxK = k;
  });
  if (guide > 0) {
    g += `<line class="pace" x1="${m.l}" x2="${W - m.r}" y1="${y(guide)}" y2="${y(guide)}"/>`;
    g += `<text class="pace-l" x="${W - m.r}" y="${y(guide) - 6}" text-anchor="end">1日の目安 ${esc(yen(guide))}</text>`;
  }
  // いちばん多かった日だけ金額を出す（目安の文字と重なるときは出さない）
  if (maxK >= 0) {
    const lx = clamp(xOf(maxK), m.l + 24, W - m.r - 24);
    const ly = y(s.daily[maxK].day) - 6;
    const clash = guide > 0 && Math.abs(ly - (y(guide) - 6)) < 14 && lx > W - m.r - 120;
    if (!clash) g += `<text class="end-l" x="${lx}" y="${Math.max(ly, 12)}" text-anchor="middle">${esc(yen(s.daily[maxK].day))}</text>`;
  }
  el.innerHTML = frame(W, H, '日ごとの使った額と、1日の目安。指で触るとその日の金額が出ます', g);
  const sel = el.querySelector('.sel');
  bindHover(el, {
    W,
    count: s.daily.length,
    xOf,
    pick: (k) => ({
      head: mdw(s.daily[k].date),
      rows: [{ key: 'k-bar', value: yen(s.daily[k].day), label: 'その日' }, ...(guide ? [{ key: 'k-pace', value: yen(guide), label: '1日の目安' }] : [])],
    }),
    mark: (k) => {
      sel.setAttribute('x', m.l + bw * k);
      sel.classList.remove('hidden');
    },
    clear: () => sel.classList.add('hidden'),
  });
}

// 表で見る（日ごと）
export function dailyTable(s) {
  if (!s.daily.length) return '';
  const rows = s.daily
    .filter((d) => d.day !== 0)
    .map((d) => `<tr><td>${esc(mdw(d.date))}</td><td class="num">${yen(d.day)}</td><td class="num">${yen(d.cum)}</td></tr>`)
    .join('');
  return `<details class="tbl"><summary>表で見る</summary>
    <table><thead><tr><th>日付</th><th class="num">その日</th><th class="num">累計</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="3" class="muted">まだ支出はありません</td></tr>'}</tbody></table></details>`;
}

// ---- 期間ごとの使った額 ----

export function drawMonthly(el, rows) {
  const W = Math.max(260, Math.floor(el.clientWidth));
  const H = 180;
  const m = { l: 44, r: 10, t: 22, b: 26 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const n = rows.length;
  const top = Math.max(...rows.map((r) => Math.max(r.spent, r.budget)), 1000);
  const step = niceStep(top);
  const ymax = Math.ceil((top * 1.05) / step) * step;
  const band = pw / Math.max(n, 1);
  const w = Math.min(36, band * 0.55);
  const xOf = (k) => m.l + band * k + band / 2;
  const y = (v) => m.t + ph - (ph * Math.max(0, v)) / ymax;
  const base = y(0);

  let g = yAxis('', { lo: 0, hi: ymax, step, x1: m.l, x2: W - m.r, y });
  g += `<rect class="sel hidden" y="${m.t}" width="${band}" height="${ph}"/>`;
  rows.forEach((r, k) => {
    g += `<path class="bar" d="${barPath(xOf(k) - w / 2, y(r.spent), w, base)}"/>`;
    if (r.budget > 0) g += `<line class="pace" x1="${xOf(k) - band * 0.4}" x2="${xOf(k) + band * 0.4}" y1="${y(r.budget)}" y2="${y(r.budget)}"/>`;
    g += `<text class="tick" x="${xOf(k)}" y="${H - 8}" text-anchor="middle">${r.current ? '今' : esc(md(r.period.start))}</text>`;
  });
  const last = rows[n - 1];
  if (last) g += `<text class="end-l" x="${clamp(xOf(n - 1), m.l + 30, W - m.r - 30)}" y="${Math.max(y(Math.max(last.spent, last.budget)) - 8, 12)}" text-anchor="middle">${esc(yen(last.spent))}${last.current ? '（途中）' : ''}</text>`;
  el.innerHTML = frame(W, H, '期間ごとの使った額と予算。指で触るとその期間の金額が出ます', g);
  const sel = el.querySelector('.sel');
  bindHover(el, {
    W,
    count: n,
    xOf,
    pick: (k) => {
      const r = rows[k];
      return {
        head: `${md(r.period.start)}〜${md(r.period.end)}${r.current ? '（今の期間）' : ''}`,
        rows: [
          { key: 'k-bar', value: yen(r.spent), label: '使った' },
          { key: 'k-pace', value: yen(r.budget), label: '予算' },
          { key: 'k-none', value: yen(r.remaining), label: r.current ? '残り' : '余り' },
        ],
      };
    },
    mark: (k) => {
      sel.setAttribute('x', m.l + band * k);
      sel.classList.remove('hidden');
    },
    clear: () => sel.classList.add('hidden'),
  });
}

export function monthlyTable(rows) {
  return `<details class="tbl"><summary>表で見る</summary>
    <table><thead><tr><th>期間</th><th class="num">使った</th><th class="num">予算</th></tr></thead>
    <tbody>${[...rows]
      .reverse()
      .map((r) => `<tr><td>${esc(md(r.period.start))}〜${esc(md(r.period.end))}${r.current ? '<span class="muted tiny">（今）</span>' : ''}</td><td class="num">${yen(r.spent)}</td><td class="num">${yen(r.budget)}</td></tr>`)
      .join('')}</tbody></table></details>`;
}

// ---- お金の合計の移り変わり ----

export function drawMoney(el, series) {
  const W = Math.max(260, Math.floor(el.clientWidth));
  const H = 170;
  const m = { l: 50, r: 14, t: 22, b: 24 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const n = series.length;
  const vals = series.map((p) => p.total);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < 1000) {
    lo -= 500;
    hi += 500;
  }
  const step = niceStep(hi - lo, 3);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const xOf = (k) => m.l + (n > 1 ? (pw * k) / (n - 1) : pw / 2);
  const y = (v) => m.t + ph - (ph * (v - lo)) / (hi - lo);

  let g = yAxis('', { lo, hi, step, x1: m.l, x2: W - m.r, y, zeroIsAxis: lo === 0 });
  g += `<text class="tick" x="${m.l}" y="${H - 6}" text-anchor="start">${esc(md(series[0].date))}</text>`;
  g += `<text class="tick" x="${W - m.r}" y="${H - 6}" text-anchor="end">${esc(md(series[n - 1].date))}</text>`;
  const line = series.map((p, k) => `${k ? 'L' : 'M'}${xOf(k).toFixed(1)},${y(p.total).toFixed(1)}`).join('');
  g += `<path class="line" d="${line}"/>`;
  const last = series[n - 1];
  g += `<circle class="dot" cx="${xOf(n - 1)}" cy="${y(last.total)}" r="4"/>`;
  // 合計の文字は、線とかさならないよう、文字の幅にある線の上（入らなければ下）に置く
  const span = series.map((p, k) => [xOf(k), y(p.total)]).filter(([x]) => x >= xOf(n - 1) - 8 - 74);
  const top = Math.min(...span.map((q) => q[1]));
  const bottom = Math.max(...span.map((q) => q[1]));
  const ly = top - 8 >= 12 ? top - 8 : bottom + 16 <= m.t + ph - 2 ? bottom + 16 : y(last.total) - 8;
  g += `<text class="end-l" x="${xOf(n - 1) - 8}" y="${ly.toFixed(1)}" text-anchor="end">${esc(yen(last.total))}</text>`;
  g += `<line class="cross hidden" y1="${m.t}" y2="${m.t + ph}"/><circle class="cross-dot hidden" r="4"/>`;
  el.innerHTML = frame(W, H, 'お金の合計の移り変わり。指でなぞるとその日の合計が出ます', g);
  const cross = el.querySelector('.cross');
  const dot = el.querySelector('.cross-dot');
  bindHover(el, {
    W,
    count: n,
    xOf,
    pick: (k) => ({ head: mdw(series[k].date), rows: [{ key: 'k-line', value: yen(series[k].total), label: '合計' }] }),
    mark: (k) => {
      cross.setAttribute('x1', xOf(k));
      cross.setAttribute('x2', xOf(k));
      dot.setAttribute('cx', xOf(k));
      dot.setAttribute('cy', y(series[k].total));
      cross.classList.remove('hidden');
      dot.classList.remove('hidden');
    },
    clear: () => {
      cross.classList.add('hidden');
      dot.classList.add('hidden');
    },
  });
}

// 表で見る（7日ごとと、最後の日）
export function moneyTable(series) {
  const rows = series.filter((p, i) => i === series.length - 1 || (series.length - 1 - i) % 7 === 0);
  return `<details class="tbl"><summary>表で見る</summary>
    <table><thead><tr><th>日付</th><th class="num">合計</th></tr></thead>
    <tbody>${rows
      .reverse()
      .map((p) => `<tr><td>${esc(mdw(p.date))}</td><td class="num">${yen(p.total)}</td></tr>`)
      .join('')}</tbody></table></details>`;
}
