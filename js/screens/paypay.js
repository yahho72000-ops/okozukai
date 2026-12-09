// PayPay の取引履歴から読み取ったものを確かめて、まとめて記録する

import { state, putEntry, saveLearned } from '../store.js';
import { PICKABLE, catName, acctName, accounts, cardAcct, emoneyPocket, periodOf } from '../model.js';
import { guessCategory, learn } from '../categorize.js';
import { esc, yen, mdw, todayYmd } from '../util.js';
import { openSheet, closeSheet, toast, icon } from '../ui.js';
import { hdr, catGrid } from './common.js';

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

const bankAcct = () => accounts().find((a) => a.kind === 'bank')?.id || 'wallet';

// 読み取った結果 → 画面の行（記録ずみ・同じ金額の記録がある・使い始める前 は最初からチェックを外す）
export function makeRows(parsed, { entries, settings, learned, today }) {
  const pp = paypayAcct();
  const card = cardAcct()?.id;
  const start = settings.startDate ? periodOf(settings.startDate, settings.payday).start : null;
  return parsed.items.map((x) => {
    const key = `pp:${x.date.replace(/-/g, '')}${x.time.replace(':', '')}:${x.amount}:${x.kind}`;
    const row = { key, kind: x.kind, date: x.date, time: x.time, store: x.store, amount: x.amount, on: true, note: '' };
    if (x.kind === 'pay') {
      row.acct = x.card && card ? card : pp;
      row.cat = guessCategory(x.store, x.store, learned);
    } else if (x.kind === 'charge') {
      row.to = pp;
      row.from = /ATM|セブン銀行|ローソン銀行|イオン銀行ATM|現金/.test(x.store) ? 'wallet' : /カード|クレジット/.test(`${x.store}${x.method}`) && card ? card : bankAcct();
      if (row.from === row.to) row.from = 'wallet';
    } else row.acct = pp;

    const type = x.kind === 'charge' ? 'transfer' : x.kind === 'income' ? 'income' : 'expense';
    if (entries.some((e) => e.ext === key)) {
      row.on = false;
      row.done = true;
      row.note = '記録ずみです';
    } else if (entries.some((e) => e.type === type && e.date === x.date && e.amount === x.amount)) {
      row.on = false;
      row.note = '同じ日・同じ金額の記録があります';
    } else if (start && x.date < start) {
      row.on = false;
      row.note = '使い始める前の日付です';
    } else if (x.date > today) {
      row.on = false;
      row.note = '日付が今日より後です';
    }
    return row;
  });
}

// 貼り付けた文字から、この画面をはじめる
export function startImport(parsed) {
  state.ppImport = {
    rows: makeRows(parsed, { entries: state.entries, settings: state.settings, learned: state.learned, today: todayYmd() }),
    points: parsed.points,
  };
}

const title = (r) =>
  r.kind === 'charge' ? `${acctName(r.to)}にチャージ` : r.kind === 'income' ? `${r.store || '受け取り'}` : r.store || '（店名なし）';

function row(r, i) {
  const where = r.kind === 'charge' ? `${acctName(r.from)}から` : acctName(r.acct);
  const right =
    r.kind === 'pay'
      ? `<button type="button" class="catchip c-${esc(r.cat)}" data-act="ppCat" data-i="${i}" ${r.done ? 'disabled' : ''}>${esc(catName(r.cat))}</button>`
      : `<span class="muted tiny">${r.kind === 'charge' ? 'チャージ' : '受け取り'}</span>`;
  return `<div class="pprow ${r.on ? '' : 'off'}">
    <button type="button" class="ppcheck ${r.on ? 'on' : ''}" role="checkbox" aria-checked="${r.on}" aria-label="${esc(title(r))}を記録する" data-act="ppToggle" data-i="${i}" ${r.done ? 'disabled' : ''}>${r.on ? icon('check') : ''}</button>
    <div class="pp-main">
      <div class="pp-t">${esc(title(r))}</div>
      <div class="pp-s">${esc(mdw(r.date))} ${esc(r.time)}・${esc(where)}</div>
      ${r.note ? `<div class="pp-note">${esc(r.note)}</div>` : ''}
    </div>
    <div class="pp-r"><b class="${r.kind === 'income' ? 'inc' : ''}">${r.kind === 'income' ? '+' : ''}${yen(r.amount)}</b>${right}</div>
  </div>`;
}

export function render() {
  const d = state.ppImport;
  if (!d) return `${hdr('PayPayの履歴', 'goAdd')}<div class="empty">読み取った内容がありません</div>`;
  const on = d.rows.filter((r) => r.on);
  return `
  ${hdr('PayPayの履歴', 'ppCancel')}
  <div class="muted small pp-lead">${d.rows.length ? `${d.rows.length} 件を読み取りました。記録しないものはチェックを外してください。カテゴリは押すと変えられます。` : '記録できる取引が見つかりませんでした。'}</div>
  ${d.points ? `<div class="hint">ポイントの付与（${d.points} 件）は記録しません。</div>` : ''}
  <div class="pplist">${d.rows.map(row).join('')}</div>
  <div class="hint">「残高」で払ったものは ${esc(acctName(paypayAcct()))}、「PayPayカード」で払ったものは ${esc(acctName(cardAcct()?.id || paypayAcct()))} から払ったことにします。</div>
  <div class="bottom-space"></div>
  <button type="button" class="btn fixed-bottom" data-act="ppSave" ${on.length ? '' : 'disabled'}>${on.length ? `${on.length} 件を記録（${yen(on.reduce((s, r) => s + r.amount, 0))}）` : '記録するものがありません'}</button>`;
}

let pickFor = null;

export const paypayActions = {
  go: () => {},
  rerender: () => {},

  ppToggle(ds) {
    const r = state.ppImport?.rows[+ds.i];
    if (!r || r.done) return;
    r.on = !r.on;
    paypayActions.rerender();
  },
  ppCat(ds) {
    const r = state.ppImport?.rows[+ds.i];
    if (!r) return;
    pickFor = +ds.i;
    openSheet(`<div class="sheet-title">「${esc(r.store || '（店名なし）')}」のカテゴリ</div>${catGrid(PICKABLE, r.cat, 'ppSetCat')}
      <button type="button" class="btn2" data-act="closeSheet">やめる</button>`);
  },
  ppSetCat(ds) {
    const r = state.ppImport?.rows[pickFor];
    if (r) Object.assign(r, { cat: ds.cat, on: r.done ? r.on : true });
    closeSheet();
    paypayActions.rerender();
  },
  ppCancel() {
    state.ppImport = null;
    paypayActions.go('add');
  },
  async ppSave() {
    const rows = (state.ppImport?.rows || []).filter((r) => r.on && !r.done);
    if (!rows.length) return;
    let learned = state.learned;
    for (const r of rows) {
      const base = { date: r.date, amount: r.amount, source: 'paypay', ext: r.key };
      if (r.kind === 'charge') await putEntry({ ...base, type: 'transfer', from: r.from, to: r.to, memo: 'チャージ' });
      else if (r.kind === 'income') await putEntry({ ...base, type: 'income', memo: r.store || '受け取り', ...(r.acct !== 'wallet' ? { acct: r.acct } : {}) });
      else {
        await putEntry({ ...base, type: 'expense', cat: r.cat, ...(r.store ? { store: r.store } : {}), ...(r.acct !== 'wallet' ? { acct: r.acct } : {}) });
        if (r.store) learned = learn(learned, { store: r.store, cat: r.cat });
      }
    }
    state.learned = learned;
    saveLearned();
    state.ppImport = null;
    paypayActions.go('home');
    toast(`PayPayの履歴から ${rows.length} 件を記録しました`);
  },
};
