// 記録する：レシート（ショートカット・貼り付け）・手で入れる・臨時収入・お金を移す・残高合わせ

import { state, putEntry, deleteEntry, saveLearned, saveSettings } from '../store.js';
import { PICKABLE, adjustEntry, catName, acctName, acctOf, balances } from '../model.js';
import { parseReceipt } from '../receipt.js';
import { guessCategory, storeCategory, learn } from '../categorize.js';
import { esc, yen, toInt, todayYmd, isYmd } from '../util.js';
import { openSheet, closeSheet, sheetEl, toast, ask, icon } from '../ui.js';
import { catGrid, acctSeg, markSeg } from './common.js';

export function render(params = {}) {
  const waiting = params.waiting;
  return `
  <header class="top"><div class="app-name">記録する</div></header>

  ${waiting ? `<button type="button" class="bigbtn primary" data-act="pasteReceipt">${icon('paste')}<span><b>読み取った文字を貼り付ける</b><span class="small">ショートカットで撮ったら、ここを押す</span></span></button>` : ''}

  <button type="button" class="bigbtn ${waiting ? '' : 'primary'}" data-act="runShortcut">${icon('camera')}<span><b>レシートを撮る</b><span class="small">ショートカットで撮影 → 文字をコピー</span></span></button>
  ${waiting ? '' : `<button type="button" class="bigbtn" data-act="pasteReceipt">${icon('paste')}<span><b>コピーした文字を貼り付ける</b><span class="small">写真アプリの文字認識でコピーしたときも</span></span></button>`}
  <button type="button" class="bigbtn" data-act="openManual">${icon('pen')}<span><b>手で入れる</b><span class="small">自販機・レシートなし・ざっくり金額だけ</span></span></button>

  <div class="grid3">
    <button type="button" class="bigbtn tile" data-act="openIncome">${icon('coin')}<b>臨時収入</b></button>
    <button type="button" class="bigbtn tile" data-act="openMove">${icon('swap')}<b>お金を移す</b></button>
    <button type="button" class="bigbtn tile" data-act="openAdjust">${icon('scale')}<b>残高合わせ</b></button>
  </div>

  <div class="hint">レシートの撮り方は最初にショートカットを1つ作るだけです。<button type="button" class="linkbtn" data-act="goHelp">作り方を見る</button></div>`;
}

// ---- レシート ----

export function startDraftFromText(text) {
  const today = todayYmd();
  const r = parseReceipt(text, { today });
  if (!r.items.length && r.total == null) {
    toast('金額が読み取れませんでした。文字を確かめてください');
    pasteSheet(text);
    return;
  }
  let items = r.items.map((it) => ({ name: it.name, price: it.price, cat: guessCategory(it.name, r.store, state.learned) }));
  if (!items.length) items = [{ name: r.store || '（品目なし）', price: r.total, cat: storeCategory(r.store, state.learned) || 'other' }];
  state.draft = {
    id: null,
    acct: 'wallet',
    store: r.store,
    date: r.date || today,
    items,
    total: r.total ?? items.reduce((s, x) => s + x.price, 0),
    warnings: r.warnings,
    taxExcluded: r.taxExcluded,
    raw: String(text).slice(0, 4000),
  };
  closeSheet();
  addActions.go('receipt');
}

function pasteSheet(text = '') {
  openSheet(`
    <div class="sheet-title">レシートの文字を貼り付け</div>
    <div class="muted small">下の枠を長押しして「ペースト」。読み取りたいレシートの文字だけにしてください。</div>
    <textarea id="f-raw" rows="9" placeholder="ここに貼り付け">${esc(text)}</textarea>
    <button type="button" class="btn" data-act="parsePasted">読み取る</button>
    <button type="button" class="btn2" data-act="closeSheet">やめる</button>`);
}

// ---- 手で入れる・臨時収入・お金を移す・残高合わせ ----

let form = null;

function manualSheet(e = null) {
  const today = todayYmd();
  const cat = e ? e.cat || e.items?.[0]?.cat || 'other' : state.lastCat;
  const acct = e ? acctOf(e) : 'wallet';
  form = { kind: 'manual', id: e?.id || null, createdAt: e?.createdAt, cat, catTouched: !!e, source: e?.source || 'manual', acct };
  openSheet(`
    <div class="sheet-title">${e ? '支出を直す' : '手で入れる'}</div>
    <label class="field"><span class="lbl">金額</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" value="${e ? e.amount : ''}" autocomplete="off"></label>
    <label class="field"><span class="lbl">メモ（店・品名など。なくてもOK）</span><input id="f-memo" type="text" maxlength="40" value="${esc(e?.memo || '')}" autocomplete="off"></label>
    <div class="field"><span class="lbl">カテゴリ</span><div id="f-cats">${catGrid(PICKABLE, cat, 'formCat')}</div></div>
    <div class="field"><span class="lbl">どこから払った？</span>${acctSeg('acct', acct, acct === 'savings' ? ['wallet', 'bank', 'savings'] : ['wallet', 'bank'])}</div>
    <label class="date-row"><span class="lbl">日付</span><input id="f-date" type="date" value="${esc(e?.date || today)}" max="${today}"></label>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveManual">保存</button>
    ${e ? `<button type="button" class="danger" data-act="deleteEntry" data-id="${esc(e.id)}">この記録を消す</button>` : ''}`);
  const el = sheetEl();
  el.querySelector('#f-memo').addEventListener('input', (ev) => {
    if (form.catTouched) return;
    const g = guessCategory(ev.target.value, '', state.learned);
    if (g !== 'other' && g !== form.cat) {
      form.cat = g;
      el.querySelector('#f-cats').innerHTML = catGrid(PICKABLE, g, 'formCat');
    }
  });
  if (!e) el.querySelector('#f-amount').focus();
}

function incomeSheet(e = null) {
  const today = todayYmd();
  const acct = e ? acctOf(e) : 'wallet';
  form = { kind: 'income', id: e?.id || null, createdAt: e?.createdAt, source: e?.source || 'manual', acct };
  openSheet(`
    <div class="sheet-title">${e ? '収入を直す' : '臨時収入'}</div>
    <div class="muted small">お小遣いとは別にもらったお金。財布に入れると、この期間の予算に足されます。</div>
    <label class="field"><span class="lbl">金額</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" value="${e ? e.amount : ''}" autocomplete="off"></label>
    <div class="field"><span class="lbl">どこに入れた？</span>${acctSeg('acct', acct)}</div>
    <label class="field"><span class="lbl">メモ</span><input id="f-memo" type="text" maxlength="40" placeholder="臨時収入" value="${esc(e?.memo || '')}" autocomplete="off"></label>
    <label class="date-row"><span class="lbl">日付</span><input id="f-date" type="date" value="${esc(e?.date || today)}" max="${today}"></label>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveIncome">保存</button>
    ${e ? `<button type="button" class="danger" data-act="deleteEntry" data-id="${esc(e.id)}">この記録を消す</button>` : ''}`);
  if (!e) sheetEl().querySelector('#f-amount').focus();
}

function moveSheet(e = null) {
  const today = todayYmd();
  form = { kind: 'move', id: e?.id || null, createdAt: e?.createdAt, from: e?.from || 'wallet', to: e?.to || 'savings' };
  openSheet(`
    <div class="sheet-title">${e ? '移した記録を直す' : 'お金を移す'}</div>
    <div class="muted small">余ったお小遣いを貯金に回す、口座からおろして財布に入れる、など。使ったお金には数えません。財布から出した分はこの期間の予算から引き、財布に入れた分は足します。</div>
    <div class="field"><span class="lbl">どこから</span>${acctSeg('from', form.from)}</div>
    <div class="field"><span class="lbl">どこへ</span>${acctSeg('to', form.to)}</div>
    <label class="field"><span class="lbl">金額</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" value="${e ? e.amount : ''}" autocomplete="off"></label>
    <label class="field"><span class="lbl">メモ（なくてもOK）</span><input id="f-memo" type="text" maxlength="40" value="${esc(e?.memo || '')}" autocomplete="off"></label>
    <label class="date-row"><span class="lbl">日付</span><input id="f-date" type="date" value="${esc(e?.date || today)}" max="${today}"></label>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveMove">保存</button>
    ${e ? `<button type="button" class="danger" data-act="deleteEntry" data-id="${esc(e.id)}">この記録を消す</button>` : ''}`);
  if (!e) sheetEl().querySelector('#f-amount').focus();
}

// 残高合わせ：財布・口座・貯金の今の金額を入れて、アプリの数字との差を記録する
const ACCT_IDS = ['wallet', 'bank', 'savings'];
const ACCT_LABEL = { wallet: '財布（現金＋電子マネーのお小遣い分）', bank: '口座', savings: '貯金' };

function balancesSheet() {
  const b = balances(state.entries, state.settings, todayYmd());
  const first = !state.settings.acctSetup;
  form = { kind: 'balances', cur: { wallet: b.wallet, bank: b.bank, savings: b.savings }, first };
  const row = (id) => {
    const blank = first && id !== 'wallet';
    return `<label class="field"><span class="lbl">${esc(ACCT_LABEL[id])}</span>
      <input id="f-${id}" data-bal="${id}" class="amount-in" type="text" inputmode="numeric" value="${blank ? '' : form.cur[id]}" placeholder="${blank ? 'わからなければ空でOK' : '0'}" autocomplete="off"></label>
      <div class="adj-preview muted small" id="p-${id}"></div>`;
  };
  openSheet(`
    <div class="sheet-title">${first ? '今のお金を入れる' : '残高を合わせる'}</div>
    <div class="muted small">今の実際の金額を入れてください。アプリの数字と違うところは、その差を「残高合わせ」として記録して合わせます。記録し忘れがあっても大丈夫です。</div>
    ${ACCT_IDS.map(row).join('')}
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveBalances">${first ? '保存' : '合わせる'}</button>`);
  const el = sheetEl();
  el.addEventListener('input', (ev) => {
    const id = ev.target.dataset?.bal;
    if (!id) return;
    const raw = ev.target.value.trim();
    const v = toInt(raw);
    const prev = el.querySelector(`#p-${id}`);
    if (!raw || Number.isNaN(v)) prev.textContent = '';
    else if (form.first && id !== 'wallet' && form.cur[id] === 0) prev.textContent = v ? `はじめの金額 ${yen(v)} として記録します` : '';
    else {
      const d = form.cur[id] - v;
      prev.textContent = d > 0 ? `アプリより ${yen(d)} 少ない → 不明な支出として記録します` : d < 0 ? `アプリより ${yen(-d)} 多い → 収入として記録します` : 'アプリと同じです';
    }
  });
}

const val = (id) => sheetEl()?.querySelector(id)?.value ?? '';
const setErr = (msg) => {
  const el = sheetEl()?.querySelector('#f-err');
  if (el) el.textContent = msg;
};

function readAmountDate() {
  const amount = toInt(val('#f-amount'));
  const date = val('#f-date');
  if (!Number.isInteger(amount) || amount <= 0) return setErr('金額を入れてください'), null;
  if (amount > 10_000_000) return setErr('金額が大きすぎます'), null;
  if (!isYmd(date)) return setErr('日付を入れてください'), null;
  return { amount, date };
}

async function saved(entry, before, msg) {
  closeSheet();
  addActions.rerender();
  toast(msg, {
    undo: async () => {
      if (before) await putEntry(before);
      else await deleteEntry(entry.id);
      addActions.rerender();
    },
  });
}

export const addActions = {
  // main.js が差し込む
  go: () => {},
  rerender: () => {},

  runShortcut() {
    const name = state.settings.shortcutName || 'おこづかいレシート';
    addActions.go('add', { waiting: true });
    location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(name)}`;
    setTimeout(() => {
      if (document.visibilityState === 'visible') toast('ショートカットが開かないときは「作り方を見る」から作ってください', { ms: 5000 });
    }, 2500);
  },
  async pasteReceipt() {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      pasteSheet();
      return;
    }
    if (!text || !text.trim()) {
      toast('コピーした文字がありません');
      pasteSheet();
      return;
    }
    startDraftFromText(text);
  },
  parsePasted() {
    const t = val('#f-raw');
    if (!t.trim()) return;
    startDraftFromText(t);
  },

  openManual: () => manualSheet(),
  openIncome: () => incomeSheet(),
  openMove: () => moveSheet(),
  openAdjust: () => balancesSheet(),
  editManual: (e) => manualSheet(e),
  editIncome: (e) => incomeSheet(e),
  editMove: (e) => moveSheet(e),

  // 財布・口座・貯金のボタン（name が draft ならレシートの確認画面）
  pickAcct(ds, el) {
    if (ds.name === 'draft') {
      if (state.draft) state.draft.acct = ds.v;
    } else if (form) form[ds.name] = ds.v;
    markSeg(el);
  },

  formCat(ds) {
    form.cat = ds.cat;
    form.catTouched = true;
    sheetEl().querySelector('#f-cats').innerHTML = catGrid(PICKABLE, ds.cat, 'formCat');
  },

  async saveManual() {
    const r = readAmountDate();
    if (!r) return;
    const memo = val('#f-memo').trim();
    const before = form.id ? state.entries.find((x) => x.id === form.id) : null;
    const entry = await putEntry({
      id: form.id || undefined,
      createdAt: form.createdAt,
      type: 'expense',
      date: r.date,
      amount: r.amount,
      cat: form.cat,
      ...(memo ? { memo, items: [{ name: memo, price: r.amount, cat: form.cat }] } : {}),
      ...(form.acct !== 'wallet' ? { acct: form.acct } : {}),
      source: form.source,
    });
    state.lastCat = form.cat;
    if (memo) {
      state.learned = learn(state.learned, { items: [{ name: memo, cat: form.cat, price: r.amount }] });
      saveLearned();
    }
    saved(entry, before, `${form.acct !== 'wallet' ? `${acctName(form.acct)}から ` : ''}${catName(form.cat)} ${yen(r.amount)} を記録しました`);
  },

  async saveIncome() {
    const r = readAmountDate();
    if (!r) return;
    const memo = val('#f-memo').trim() || '臨時収入';
    const before = form.id ? state.entries.find((x) => x.id === form.id) : null;
    const entry = await putEntry({
      id: form.id || undefined, createdAt: form.createdAt, type: 'income', date: r.date, amount: r.amount, memo, source: form.source,
      ...(form.acct !== 'wallet' ? { acct: form.acct } : {}),
    });
    saved(entry, before, `${acctName(form.acct)}に ${yen(r.amount)} を記録しました`);
  },

  async saveMove() {
    if (form.from === form.to) return setErr('「どこから」と「どこへ」が同じです');
    const r = readAmountDate();
    if (!r) return;
    const memo = val('#f-memo').trim();
    const before = form.id ? state.entries.find((x) => x.id === form.id) : null;
    const entry = await putEntry({
      id: form.id || undefined, createdAt: form.createdAt, type: 'transfer', date: r.date, amount: r.amount, from: form.from, to: form.to,
      ...(memo ? { memo } : {}), source: 'manual',
    });
    saved(entry, before, `${acctName(form.from)} → ${acctName(form.to)} ${yen(r.amount)} を記録しました`);
  },

  async saveBalances() {
    const vals = {};
    for (const id of ACCT_IDS) {
      const raw = val(`#f-${id}`).trim();
      if (!raw) continue;
      const v = toInt(raw);
      if (!Number.isInteger(v) || v < 0) return setErr(`${acctName(id)}の金額を数字で入れてください`);
      if (v >= 100_000_000) return setErr(`${acctName(id)}の金額が大きすぎます`);
      vals[id] = v;
    }
    const today = todayYmd();
    const added = [];
    for (const [id, v] of Object.entries(vals)) {
      const first = form.first && id !== 'wallet';
      const e = adjustEntry(form.cur[id], v, today, first ? 'はじめの残高' : '残高合わせ', first ? 'start' : 'adjust', id);
      if (e) added.push(await putEntry(e));
    }
    if (!state.settings.acctSetup && (vals.bank != null || vals.savings != null)) {
      state.settings.acctSetup = true;
      await saveSettings();
    }
    closeSheet();
    addActions.rerender();
    if (!added.length) return toast(form.first ? '保存しました' : 'ぴったりでした');
    toast(form.first ? '保存しました' : '残高を合わせました', {
      undo: async () => {
        for (const e of added) await deleteEntry(e.id);
        addActions.rerender();
      },
    });
  },

  async deleteEntry(ds) {
    const e = state.entries.find((x) => x.id === ds.id);
    if (!e) return;
    closeSheet();
    const ok = await ask('この記録を消しますか？', { yes: '消す', danger: true });
    if (!ok) return;
    await deleteEntry(e.id);
    if (state.view.name === 'receipt') {
      state.draft = null;
      addActions.go('history');
    } else addActions.rerender();
    toast('消しました', {
      undo: async () => {
        await putEntry(e);
        addActions.rerender();
      },
    });
  },
};
