// ホーム：今の期間の残り・1日あたり・グラフ・最近の記録

import { state } from '../store.js';
import { periodOf, summarize, balances } from '../model.js';
import { esc, yen, md, todayYmd } from '../util.js';
import { meterHtml, catBarsHtml, drawCumulative, cumulativeTable } from '../charts.js';
import { icon } from '../ui.js';
import { entryRow } from './common.js';

export function currentSummary() {
  const today = todayYmd();
  const p = periodOf(today, state.settings.payday);
  return summarize(state.entries, state.settings, p, today);
}

export function render() {
  const s = currentSummary();
  const p = s.period;
  // 予算の内訳（引くものは − で）
  let formula = `お小遣い ${yen(s.allowance)}`;
  if (s.carry) formula += s.carry > 0 ? ` ＋ 繰り越し ${yen(s.carry)}` : ` − 繰り越し ${yen(-s.carry)}`;
  if (s.income) formula += ` ＋ 臨時収入 ${yen(s.income)}`;
  if (s.moveIn) formula += ` ＋ 財布に入れた ${yen(s.moveIn)}`;
  if (s.moveOut) formula += ` − 財布から出した ${yen(s.moveOut)}`;
  const recent = [...s.entries].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)).slice(0, 5);
  const none = !state.entries.length;

  return `
  <header class="top">
    <div class="app-name">FINVAULT</div>
    <div class="muted small">${esc(md(p.start))}〜${esc(md(p.end))}・あと${s.daysLeft}日</div>
  </header>

  <section class="card hero-card">
    <div class="lbl">今の残り</div>
    <div class="hero ${s.remaining < 0 ? 'neg' : ''}">${yen(s.remaining)}</div>
    <div class="perday">1日あたり <b>${yen(s.perDay)}</b> 使えます</div>
    <div class="muted small">今日をふくめて、あと${s.daysLeft}日</div>
    ${meterHtml(s)}
    <div class="muted tiny">予算 ${yen(s.budget)} ＝ ${esc(formula)}</div>
  </section>

  <div class="quick">
    <button type="button" class="btn" data-act="runShortcut">${icon('camera')}<span>レシート</span></button>
    <button type="button" class="btn2 solid" data-act="openManual">${icon('pen')}<span>手で入れる</span></button>
  </div>

  ${none ? `<div class="hint">はじめの一歩：レシートを撮るか、「手で入れる」で金額だけ入れてみてください。数日サボっても大丈夫。あとでまとめて撮るか、「記録する」→「残高合わせ」で取り戻せます。</div>` : ''}

  ${moneyCard()}

  <section class="card">
    <div class="card-h"><span>カテゴリ別</span><span class="muted tiny">押すと中身</span></div>
    ${catBarsHtml(s.byCat, s.startSpent)}
  </section>

  <section class="card">
    <div class="card-h"><span>使ったお金の累計</span><span class="legend"><span class="key k-line"></span>使った <span class="key k-pace"></span>予算ペース</span></div>
    <div class="chart" data-chart="cum"></div>
    ${cumulativeTable(s)}
  </section>

  <section class="stack">
    <div class="sec"><span>最近の記録</span>${recent.length ? '<button type="button" class="linkbtn" data-act="goHistory">すべて見る</button>' : ''}</div>
    ${recent.length ? `<div class="list">${recent.map((e) => entryRow(e)).join('')}</div>` : '<div class="empty small">この期間の記録はまだありません</div>'}
  </section>`;
}

// お金の全体：財布・口座・貯金と合計
function moneyCard() {
  if (!state.settings.acctSetup) {
    return `<section class="card">
    <div class="card-h"><span>お金の全体</span></div>
    <div class="muted small">口座と貯金の金額も入れておくと、財布（お小遣い）と合わせて全部のお金がここでわかります。</div>
    <button type="button" class="btn3" data-act="openAdjust">口座と貯金の金額を入れる</button>
  </section>`;
  }
  const b = balances(state.entries, state.settings, todayYmd());
  const row = (label, v, cls = '') => `<div class="money-row ${cls}"><span>${label}</span><b class="${v < 0 ? 'neg' : ''}">${yen(v)}</b></div>`;
  return `<section class="card">
    <div class="card-h"><span>お金の全体</span><button type="button" class="linkbtn" data-act="openAdjust">残高を合わせる</button></div>
    <div class="money">
      ${row('財布 <span class="muted tiny">お小遣い</span>', b.wallet)}
      ${row('口座', b.bank)}
      ${row('貯金', b.savings)}
      ${row('合計', b.total, 'total')}
    </div>
    <button type="button" class="btn3" data-act="openMove">${icon('swap')}<span>お金を移す（貯金に回す など）</span></button>
  </section>`;
}

export function mount(root) {
  const el = root.querySelector('[data-chart="cum"]');
  if (el) drawCumulative(el, currentSummary());
}
