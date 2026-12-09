// PayPay の取引履歴・カードの明細から読み取ったものを確かめて、まとめて記録する

import { state, putEntry, saveLearned } from '../store.js';
import { PICKABLE, catName, acctName, accounts, emoneyPocket, periodOf, itemKey } from '../model.js';
import { guessCategory, learn } from '../categorize.js';
import { esc, yen, mdw, todayYmd } from '../util.js';
import { openSheet, closeSheet, toast, icon } from '../ui.js';
import { hdr, catGrid } from './common.js';

const LABEL = { paypay: 'PayPayの履歴', card: 'カードの明細' };

// PayPay の置き場所（名前に PayPay とつくお小遣い → なければ最初の電子マネー → 現金）
export function paypayAcct() {
  const list = accounts();
  return (
    list.find((a) => a.kind === 'pocket' && /paypay/i.test(a.name))?.id ||
    list.find((a) => a.id === 'paypay' && a.kind === 'pocket')?.id ||
    emoneyPocket()?.id ||
    'wallet'
  );
}
const cards = () => accounts().filter((a) => a.kind === 'card');
const bankAcct = () => accounts().find((a) => a.kind === 'bank')?.id || 'wallet';

// 読み取った結果 → 画面の行
// 記録ずみ・同じ日と金額の記録がある・使い始める前 は、最初からチェックを外す。
// 同じ読み取りの中で重なったもの（スクショが重なっていたとき）は出さない
export function makeRows(parsed, { entries, settings, learned, today, source = 'paypay', card = cards()[0]?.id || null }) {
  const pp = paypayAcct();
  const start = settings.startDate ? periodOf(settings.startDate, settings.payday).start : null;
  const seen = new Set();
  const rows = [];
  for (const x of parsed.items) {
    const key =
      source === 'card'
        ? `cc:${x.date.replace(/-/g, '')}:${x.amount}:${x.kind}:${itemKey(x.store).slice(0, 20)}`
        : `pp:${x.date.replace(/-/g, '')}${x.time.replace(':', '')}:${x.amount}:${x.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const row = { key, kind: x.kind, date: x.date, time: x.time || '', store: x.store, amount: x.amount, on: true, note: '' };
    if (x.kind === 'pay') {
      row.acct = source === 'card' ? card : x.card && card ? card : pp;
      row.cat = guessCategory(x.store, x.store, learned);
    } else if (x.kind === 'charge') {
      row.to = pp;
      if (source === 'card') row.from = card;
      else row.from = /ATM|セブン銀行|ローソン銀行|現金/.test(x.store) ? 'wallet' : /カード|クレジット/.test(`${x.store}${x.method || ''}`) && card ? card : bankAcct();
      if (row.from === row.to) row.from = 'wallet';
    } else row.acct = source === 'card' ? card : pp; // 受け取り・返金（カードは返品・取り消し）

    const type = x.kind === 'charge' ? 'transfer' : x.kind === 'pay' ? 'expense' : 'income';
    if (entries.some((e) => e.ext === key)) Object.assign(row, { on: false, done: true, note: '記録ずみです' });
    else if (entries.some((e) => e.type === type && e.date === x.date && e.amount === x.amount)) Object.assign(row, { on: false, note: '同じ日・同じ金額の記録があります' });
    else if (start && x.date < start) Object.assign(row, { on: false, note: '使い始める前の日付です' });
    else if (x.date > today) Object.assign(row, { on: false, note: '日付が今日より後です' });
    rows.push(row);
  }
  return rows;
}

// 貼り付けた文字から、この画面をはじめる
export function startImport(parsed, source = 'paypay') {
  const card = cards()[0]?.id || null;
  state.imp = {
    source,
    card,
    parsed,
    rows: makeRows(parsed, { entries: state.entries, settings: state.settings, learned: state.learned, today: todayYmd(), source, card }),
    points: parsed.points || 0,
  };
}

const title = (r) =>
  r.kind === 'charge' ? `${acctName(r.to)}にチャージ` : r.kind === 'pay' ? r.store || '（店名なし）' : r.store || '受け取り';
const kindLabel = { charge: 'チャージ', income: '受け取り', refund: '返品・取り消し' };

function row(r, i) {
  const where = r.kind === 'charge' ? `${acctName(r.from)}から` : acctName(r.acct);
  const plus = r.kind === 'income' || r.kind === 'refund';
  const right =
    r.kind === 'pay'
      ? `<button type="button" class="catchip c-${esc(r.cat)}" data-act="impCat" data-i="${i}" ${r.done ? 'disabled' : ''}>${esc(catName(r.cat))}</button>`
      : `<span class="muted tiny">${kindLabel[r.kind]}</span>`;
  return `<div class="pprow ${r.on ? '' : 'off'}">
    <button type="button" class="ppcheck ${r.on ? 'on' : ''}" role="checkbox" aria-checked="${r.on}" aria-label="${esc(title(r))}を記録する" data-act="impToggle" data-i="${i}" ${r.done ? 'disabled' : ''}>${r.on ? icon('check') : ''}</button>
    <div class="pp-main">
      <div class="pp-t">${esc(title(r))}</div>
      <div class="pp-s">${esc(mdw(r.date))}${r.time ? ` ${esc(r.time)}` : ''}・${esc(where)}</div>
      ${r.note ? `<div class="pp-note">${esc(r.note)}</div>` : ''}
    </div>
    <div class="pp-r"><b class="${plus ? 'inc' : ''}">${plus ? '+' : ''}${yen(r.amount)}</b>${right}</div>
  </div>`;
}

export function render() {
  const d = state.imp;
  if (!d) return `${hdr('履歴から入れる', 'goAdd')}<div class="empty">読み取った内容がありません</div>`;
  const label = LABEL[d.source];
  const cs = cards();
  const noCard = d.source === 'card' && !d.card;
  const on = noCard ? [] : d.rows.filter((r) => r.on);
  const total = on.reduce((s, r) => s + (r.kind === 'pay' ? r.amount : 0), 0);
  return `
  ${hdr(label, 'impCancel')}
  <div class="muted small pp-lead">${d.rows.length ? `${d.rows.length} 件を読み取りました。記録しないものはチェックを外してください。カテゴリは押すと変えられます（同じ店はまとめて変わります）。` : '記録できるものが見つかりませんでした。'}</div>
  ${noCard ? `<div class="alert"><div class="alert-title">置き場所にカードがありません</div><div class="alert-text">設定 →「お金の置き場所」→「＋ 足す」で、種類「カード」を足してください。</div></div>` : ''}
  ${d.source === 'card' && cs.length > 1 ? `<div class="field"><span class="lbl">どのカード？</span><div class="acctgrid">${cs
    .map((a) => `<button type="button" class="catpill ${a.id === d.card ? 'on' : ''}" data-act="impCard" data-v="${esc(a.id)}">${esc(a.name)}</button>`)
    .join('')}</div></div>` : ''}
  ${d.points ? `<div class="hint">ポイントの付与（${d.points} 件）は記録しません。</div>` : ''}
  <div class="pplist">${d.rows.map(row).join('')}</div>
  <div class="hint">${
    d.source === 'card'
      ? 'カードで払ったものとして記録します（使った分はお小遣いから引きます）。口座からの引き落としは、あとで「カードの引き落とし」で入れてください。'
      : `「残高」で払ったものは ${esc(acctName(paypayAcct()))}、「PayPayカード」で払ったものは ${esc(acctName(cs[0]?.id || paypayAcct()))} から払ったことにします。`
  }</div>
  <div class="bottom-space"></div>
  <button type="button" class="btn fixed-bottom" data-act="impSave" ${on.length ? '' : 'disabled'}>${on.length ? `${on.length} 件を記録${total ? `（使った額 ${yen(total)}）` : ''}` : '記録するものがありません'}</button>`;
}

let pickFor = null;

export const importActions = {
  go: () => {},
  rerender: () => {},

  impToggle(ds) {
    const r = state.imp?.rows[+ds.i];
    if (!r || r.done) return;
    r.on = !r.on;
    importActions.rerender();
  },
  impCat(ds) {
    const r = state.imp?.rows[+ds.i];
    if (!r) return;
    pickFor = +ds.i;
    openSheet(`<div class="sheet-title">「${esc(r.store || '（店名なし）')}」のカテゴリ</div>${catGrid(PICKABLE, r.cat, 'impSetCat')}
      <button type="button" class="btn2" data-act="closeSheet">やめる</button>`);
  },
  impSetCat(ds) {
    const d = state.imp;
    const r = d?.rows[pickFor];
    if (r) {
      // 同じ店の、ほかの行も同じカテゴリに
      const k = itemKey(r.store);
      for (const x of d.rows) if (x.kind === 'pay' && !x.done && (x === r || (k && itemKey(x.store) === k))) x.cat = ds.cat;
    }
    closeSheet();
    importActions.rerender();
  },
  impCard(ds) {
    const d = state.imp;
    if (!d) return;
    const keep = new Map(d.rows.map((r) => [r.key, { on: r.on, cat: r.cat }]));
    d.card = ds.v;
    d.rows = makeRows(d.parsed, { entries: state.entries, settings: state.settings, learned: state.learned, today: todayYmd(), source: d.source, card: d.card });
    for (const r of d.rows) if (keep.has(r.key) && !r.done) Object.assign(r, keep.get(r.key));
    importActions.rerender();
  },
  impCancel() {
    state.imp = null;
    importActions.go('add');
  },
  async impSave() {
    const d = state.imp;
    if (!d || (d.source === 'card' && !d.card)) return;
    const rows = d.rows.filter((r) => r.on && !r.done);
    if (!rows.length) return;
    let learned = state.learned;
    const src = d.source === 'card' ? 'card' : 'paypay';
    for (const r of rows) {
      const base = { date: r.date, amount: r.amount, source: src, ext: r.key };
      const acct = r.acct && r.acct !== 'wallet' ? { acct: r.acct } : {};
      if (r.kind === 'charge') await putEntry({ ...base, type: 'transfer', from: r.from, to: r.to, memo: 'チャージ' });
      else if (r.kind === 'income') await putEntry({ ...base, type: 'income', memo: r.store || '受け取り', ...acct });
      else if (r.kind === 'refund') await putEntry({ ...base, type: 'income', memo: `${r.store || ''} 返品`.trim(), ...acct });
      else {
        await putEntry({ ...base, type: 'expense', cat: r.cat, ...(r.store ? { store: r.store } : {}), ...acct });
        if (r.store) learned = learn(learned, { store: r.store, cat: r.cat });
      }
    }
    state.learned = learned;
    saveLearned();
    state.imp = null;
    importActions.go('home');
    toast(`${LABEL[d.source]}から ${rows.length} 件を記録しました`);
  },
};
