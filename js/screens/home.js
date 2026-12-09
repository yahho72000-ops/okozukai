// ホーム：続けた日数・お知らせ・今の期間の残り・お金の全体・カテゴリ別・日ごとのグラフ・最近の記録

import { state, saveSettings } from '../store.js';
import { periodOf, summarize, balances, accounts, recordDays, streak, lastActive, lastPeriodSummary, catName } from '../model.js';
import { esc, yen, md, todayYmd, diffDays, addDays } from '../util.js';
import { meterHtml, catBarsHtml, drawDaily, dailyTable } from '../charts.js';
import { icon, toast } from '../ui.js';
import { entryRow } from './common.js';

export function currentSummary() {
  const today = todayYmd();
  const p = periodOf(today, state.settings.payday);
  return summarize(state.entries, state.settings, p, today);
}

// 続けた日数
function streakRow(today) {
  const st = streak(recordDays(state.entries, state.settings.noSpend), today);
  const left = st.n > 0 ? `${icon('flame', 'ic streak-ic')}<span><b>${st.n}</b>日つづけて記録中</span>` : `${icon('flame', 'ic streak-ic off')}<span class="muted">毎日つけると日数が出ます</span>`;
  const right = st.today ? `<span class="muted small">${icon('check', 'ic tiny-ic')}今日の分OK</span>` : '<button type="button" class="mini" data-act="noSpendToday">今日は使っていない</button>';
  return `<div class="streak">${left}${right}</div>`;
}

// お知らせ（サボったあと・バックアップ・前の期間のまとめ）
function notices(today, s) {
  const st = state.settings;
  const out = [];

  // 3日以上記録がない → 残高合わせをすすめる
  const last = lastActive(state.entries, st.noSpend);
  if (last && diffDays(last, today) >= 3) {
    out.push(`<section class="card notice">
      <div class="card-h"><span>${diffDays(last, today)}日ぶりですね</span></div>
      <div class="muted small">あいだの分は、思い出せるものだけ入れればOK。全部入れなくても、今の金額を入れれば残高を合わせられます。</div>
      <button type="button" class="btn3" data-act="openAdjust">${icon('scale')}<span>今の金額で残高を合わせる</span></button>
    </section>`);
  }

  // 前の期間のまとめ（今の期間がはじまって 7 日まで）
  const prev = lastPeriodSummary(state.entries, st, today);
  if (prev && diffDays(s.period.start, today) < 7 && st.summarySeen !== prev.period.start) {
    const top = prev.byCat.filter((x) => x.amount > 0).slice(0, 3);
    const sav = accounts().find((a) => a.kind === 'savings');
    const canSave = !st.carryover && sav && prev.remaining > 0;
    out.push(`<section class="card notice">
      <div class="card-h"><span>前の期間のまとめ</span><span class="muted tiny">${esc(md(prev.period.start))}〜${esc(md(prev.period.end))}</span></div>
      <div class="kpis">
        <div><div class="lbl">使った</div><div class="kpi">${yen(prev.spent)}</div></div>
        <div><div class="lbl">予算</div><div class="kpi">${yen(prev.budget)}</div></div>
        <div><div class="lbl">余り</div><div class="kpi ${prev.remaining < 0 ? 'neg' : ''}">${yen(prev.remaining)}</div></div>
      </div>
      ${top.length ? `<div class="muted small">多かったのは ${top.map((x) => `${esc(catName(x.id))} ${yen(x.amount)}`).join('、')}</div>` : ''}
      ${canSave ? `<button type="button" class="btn" data-act="openSaveLeftover" data-amount="${prev.remaining}" data-date="${esc(prev.period.end)}">余りの ${yen(prev.remaining)} を${esc(sav.name)}に回す</button>` : ''}
      <button type="button" class="btn2" data-act="dismissSummary" data-v="${esc(prev.period.start)}">閉じる</button>
    </section>`);
  }

  // バックアップ（30 日ごと）
  const base = String(st.lastBackupAt || st.startDate || '').slice(0, 10);
  if (state.entries.length && base && diffDays(base, today) >= 30 && !(st.backupSnooze && st.backupSnooze > today)) {
    out.push(`<section class="card notice">
      <div class="card-h"><span>${st.lastBackupAt ? '前のバックアップから1か月たちました' : 'バックアップをとっておきましょう'}</span></div>
      <div class="muted small">データはこの iPhone の中だけにあります。書き出して「ファイル」アプリに保存しておくと、機種変更やもしものときも安心です。</div>
      <div class="grid2"><button type="button" class="btn3" data-act="exportBackup">書き出す</button><button type="button" class="btn2" data-act="snoozeBackup">あとで</button></div>
    </section>`);
  }
  return out.join('');
}

// お金の全体：置き場所ごとと合計
function moneyCard(today, s) {
  if (!state.settings.acctSetup) {
    return `<section class="card">
    <div class="card-h"><span>お金の全体</span></div>
    <div class="muted small">現金・電子マネー・口座・貯金の今の金額を入れておくと、全部のお金がここでわかります。</div>
    <button type="button" class="btn3" data-act="openAdjust">今の金額を入れる</button>
  </section>`;
  }
  const b = balances(state.entries, state.settings, today);
  const row = (label, v, cls = '', plain = false) => `<div class="money-row ${cls}"><span>${label}</span><b class="${v < 0 && !plain ? 'neg' : ''}">${yen(v)}</b></div>`;
  // カード：まだ払っていない分をマイナスで（使ったことのあるカードだけ）
  const used = new Set(state.entries.flatMap((e) => (e.type === 'transfer' ? [e.from, e.to] : [e.acct])));
  const cards = accounts().filter((a) => a.kind === 'card' && (used.has(a.id) || b.by[a.id]));
  const pockets = [...accounts().filter((a) => a.kind === 'pocket'), ...cards];
  const others = accounts().filter((a) => a.kind === 'bank' || a.kind === 'savings');
  const cardRow = (a) => row(`${esc(a.name)}<span class="muted tiny">（未払い）</span>`, b.by[a.id] || 0, 'sub', true);
  // カード代を口座から払うと、手元のお小遣いは「今の残り」よりその分多くなる
  const gap = cards.length ? b.pocket - s.remaining : 0;
  return `<section class="card">
    <div class="card-h"><span>お金の全体</span><button type="button" class="linkbtn" data-act="openAdjust">残高を合わせる</button></div>
    <div class="money">
      ${pockets.map((a) => (a.kind === 'card' ? cardRow(a) : row(esc(a.name), b.by[a.id] || 0, 'sub'))).join('')}
      ${pockets.length > 1 ? row('お小遣い 計', b.pocket, 'subtotal') : ''}
      ${gap > 0 ? `<div class="muted tiny money-note">お小遣い 計が「今の残り」より ${yen(gap)} 多いのは、カード代を口座から払ったぶんです。</div>` : ''}
      ${others.map((a) => row(esc(a.name), b.by[a.id] || 0)).join('')}
      ${row('合計', b.total, 'total')}
    </div>
  </section>`;
}

export function render() {
  const today = todayYmd();
  const s = currentSummary();
  const p = s.period;
  // 予算の内訳（引くものは − で）
  let formula = `お小遣い ${yen(s.allowance)}`;
  if (s.carry) formula += s.carry > 0 ? ` ＋ 繰り越し ${yen(s.carry)}` : ` − 繰り越し ${yen(-s.carry)}`;
  if (s.income) formula += ` ＋ 臨時収入 ${yen(s.income)}`;
  if (s.startIn) formula += ` ＋ はじめにあった分 ${yen(s.startIn)}`;
  if (s.adjIn - s.startIn) formula += ` ＋ 残高合わせ ${yen(s.adjIn - s.startIn)}`;
  if (s.moveIn) formula += ` ＋ 口座などから入れた ${yen(s.moveIn)}`;
  if (s.moveOut) formula += ` − 貯金などに移した ${yen(s.moveOut)}`;
  const recent = [...s.entries].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)).slice(0, 5);
  const none = !state.entries.some((e) => e.source !== 'start');

  return `
  <header class="top">
    <div class="app-name">FINVAULT</div>
    <div class="muted small">${esc(md(p.start))}〜${esc(md(p.end))}・あと${s.daysLeft}日</div>
  </header>

  ${streakRow(today)}
  ${notices(today, s)}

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

  ${none ? `<div class="hint">はじめの一歩：レシートを撮るか、「手で入れる」で金額だけ入れてみてください。数日サボっても大丈夫。あとでまとめて撮るか、「残高合わせ」で取り戻せます。</div>` : ''}

  ${moneyCard(today, s)}

  <section class="card">
    <div class="card-h"><span>カテゴリ別</span><span class="muted tiny">押すと中身</span></div>
    ${catBarsHtml(s.byCat, s.startSpent)}
  </section>

  <section class="card">
    <div class="card-h"><span>日ごとの使った額</span><span class="legend"><span class="key k-bar"></span>その日 <span class="key k-pace"></span>1日の目安</span></div>
    <div class="chart" data-chart="daily"></div>
    ${dailyTable(s)}
  </section>

  <section class="stack">
    <div class="sec"><span>最近の記録</span>${recent.length ? '<button type="button" class="linkbtn" data-act="goHistory">すべて見る</button>' : ''}</div>
    ${recent.length ? `<div class="list">${recent.map((e) => entryRow(e)).join('')}</div>` : '<div class="empty small">この期間の記録はまだありません</div>'}
  </section>`;
}

export function mount(root) {
  const el = root.querySelector('[data-chart="daily"]');
  if (el) drawDaily(el, currentSummary());
}

export const homeActions = {
  go: () => {},
  rerender: () => {},

  async noSpendToday() {
    const today = todayYmd();
    const st = state.settings;
    const cutoff = addDays(today, -400);
    st.noSpend = [...new Set([...(st.noSpend || []).filter((d) => d >= cutoff), today])];
    await saveSettings();
    homeActions.rerender();
    toast('今日は使っていない、で記録しました', {
      undo: async () => {
        st.noSpend = st.noSpend.filter((d) => d !== today);
        await saveSettings();
        homeActions.rerender();
      },
    });
  },
  async dismissSummary(ds) {
    state.settings.summarySeen = ds.v;
    await saveSettings();
    homeActions.rerender();
  },
  async snoozeBackup() {
    state.settings.backupSnooze = addDays(todayYmd(), 7);
    await saveSettings();
    homeActions.rerender();
    toast('1週間後にまたお知らせします');
  },
};
