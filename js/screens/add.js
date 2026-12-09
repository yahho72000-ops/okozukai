// 記録する：レシート（ショートカット・貼り付け）・手で入れる・臨時収入・チャージ・お金を移す・残高合わせ

import { state, putEntry, deleteEntry, saveLearned, saveSettings, DEFAULT_PHOTO_SHORTCUT } from '../store.js';
import { PICKABLE, catName, acctName, acctOf, accounts, balances, balanceFix, emoneyPocket, cardAcct } from '../model.js';
import { parseReceipt } from '../receipt.js';
import { guessCategory, storeCategory, learn } from '../categorize.js';
import { esc, yen, toInt, todayYmd, isYmd } from '../util.js';
import { openSheet, closeSheet, sheetEl, toast, ask, icon } from '../ui.js';
import { catGrid, acctSeg, markSeg } from './common.js';
import { storeDraft, editReceipt } from './receipt.js';
import { looksLikePayPay, parsePayPay } from '../paypay.js';
import { startImport } from './import.js';
import { looksLikeCardHistory, parseCardHistory } from '../cardhist.js';

// 払うときに最初に選んでおく置き場所（前に使ったもの。なければ電子マネー）
function defaultPay() {
  const last = state.settings.lastPay;
  const a = accounts().find((x) => x.id === last && x.kind !== 'savings');
  return a ? a.id : emoneyPocket()?.id || 'wallet';
}
function rememberPay(acct) {
  if (state.settings.lastPay === acct) return;
  state.settings.lastPay = acct;
  saveSettings();
}
const savingsAcct = () => accounts().find((a) => a.kind === 'savings')?.id || null;

export function render(params = {}) {
  const waiting = params.waiting;
  const em = emoneyPocket();
  const card = cardAcct();
  return `
  <header class="top"><div class="app-name">記録する</div></header>

  ${waiting ? `<button type="button" class="bigbtn primary" data-act="pasteReceipt">${icon('paste')}<span><b>読み取った文字を貼り付ける</b><span class="small">ショートカットで読み取ったら、ここを押す</span></span></button>` : ''}

  <button type="button" class="bigbtn ${waiting ? '' : 'primary'}" data-act="runShortcut">${icon('camera')}<span><b>レシートを撮る</b><span class="small">ショートカットで撮影 → 文字をコピー</span></span></button>
  ${waiting ? '' : `<button type="button" class="bigbtn" data-act="pasteReceipt">${icon('paste')}<span><b>コピーした文字を貼り付ける</b><span class="small">写真アプリの文字認識でコピーしたときも</span></span></button>`}
  <button type="button" class="bigbtn" data-act="openManual">${icon('pen')}<span><b>手で入れる</b><span class="small">レシートなし・ネットで買った・ざっくり金額だけ</span></span></button>
  <button type="button" class="bigbtn" data-act="openHistoryHelp">${icon('list')}<span><b>PayPay・カードの履歴から入れる</b><span class="small">履歴のスクショから、まとめて記録</span></span></button>

  <div class="grid2">
    <button type="button" class="bigbtn tile" data-act="openIncome">${icon('coin')}<b>臨時収入</b></button>
    ${em ? `<button type="button" class="bigbtn tile" data-act="openCharge">${icon('card')}<b>${esc(em.name)}にチャージ</b></button>` : ''}
    ${card ? `<button type="button" class="bigbtn tile" data-act="openCardBill">${icon('card')}<b>カードの引き落とし</b></button>` : ''}
    <button type="button" class="bigbtn tile" data-act="openMove">${icon('swap')}<b>お金を移す</b></button>
    <button type="button" class="bigbtn tile" data-act="openAdjust">${icon('scale')}<b>残高合わせ</b></button>
  </div>

  <div class="hint">レシートの撮り方は最初にショートカットを1つ作るだけです。<button type="button" class="linkbtn" data-act="goHelp">作り方を見る</button></div>`;
}

// ---- レシート ----

export async function startDraftFromText(text) {
  const today = todayYmd();
  // PayPay の取引履歴・カードの明細なら、まとめて入れる画面へ
  if (looksLikePayPay(text)) {
    const pp = parsePayPay(text);
    if (pp && (pp.items.length || pp.points)) {
      closeSheet();
      startImport(pp, 'paypay');
      addActions.go('import');
      return;
    }
  }
  if (looksLikeCardHistory(text, today)) {
    const cc = parseCardHistory(text, { today });
    if (cc && cc.items.length) {
      closeSheet();
      startImport(cc, 'card');
      addActions.go('import');
      return;
    }
  }
  const r = parseReceipt(text, { today });
  if (!r.items.length && r.total == null) {
    toast('金額が読み取れませんでした。文字を確かめてください');
    pasteSheet(text);
    return;
  }
  let items = r.items.map((it) => ({ name: it.name, price: it.price, cat: guessCategory(it.name, r.store, state.learned), points: it.points }));
  // ポイントで払った分は、いちばん高い品目と同じカテゴリから引く
  const top = items.filter((it) => !it.points).reduce((a, b) => (!a || b.price > a.price ? b : a), null);
  for (const it of items) if (it.points) it.cat = top?.cat || 'other';
  items = items.map(({ points, ...it }) => it);
  if (!items.length) items = [{ name: r.store || '（品目なし）', price: r.total, cat: storeCategory(r.store, state.learned) || 'other' }];
  const draft = {
    id: null,
    acct: defaultPay(),
    store: r.store,
    date: r.date || today,
    items,
    total: r.total ?? items.reduce((s, x) => s + x.price, 0),
    warnings: r.warnings,
    taxExcluded: r.taxExcluded,
    raw: String(text).slice(0, 4000),
  };
  closeSheet();

  // 合計が合っていれば、確かめずにすぐ保存（設定で変えられる）
  const sum = items.reduce((s, x) => s + x.price, 0);
  const quick = state.settings.receiptQuick !== false && r.total != null && sum === r.total && sum > 0 && items.every((x) => Number.isInteger(x.price));
  if (quick) {
    const { entry } = await storeDraft(draft);
    addActions.go('home');
    toast(`${entry.store ? `${entry.store} ` : ''}${yen(entry.amount)}（${acctName(acctOf(entry))}）を記録しました`, {
      action: {
        label: '直す',
        fn: () => {
          const e = state.entries.find((x) => x.id === entry.id);
          if (!e) return;
          editReceipt(e);
          addActions.go('receipt');
        },
      },
    });
    return;
  }
  state.draft = draft;
  addActions.go('receipt');
}

function pasteSheet(text = '') {
  openSheet(`
    <div class="sheet-title">文字を貼り付け</div>
    <div class="muted small">下の枠を長押しして「ペースト」。レシートか、PayPay の取引履歴の文字を入れてください。</div>
    <textarea id="f-raw" rows="9" placeholder="ここに貼り付け">${esc(text)}</textarea>
    <button type="button" class="btn" data-act="parsePasted">読み取る</button>
    <button type="button" class="btn2" data-act="closeSheet">やめる</button>`);
}

// ---- 手で入れる・臨時収入・お金を移す・残高合わせ ----

let form = null;

// 直すときに、ここでは変えないもの（PayPay の履歴から入れたときの店名・目印）を残す
const keep = (b) => ({ ...(b?.store ? { store: b.store } : {}), ...(b?.ext ? { ext: b.ext } : {}) });

const delBtn = (e) => (e ? `<button type="button" class="danger" data-act="deleteEntry" data-id="${esc(e.id)}">この記録を消す</button>` : '');

function manualSheet(e = null) {
  const today = todayYmd();
  const cat = e ? e.cat || e.items?.[0]?.cat || 'other' : state.lastCat;
  const acct = e ? acctOf(e) : defaultPay();
  form = { kind: 'manual', id: e?.id || null, createdAt: e?.createdAt, cat, catTouched: !!e, source: e?.source || 'manual', acct };
  openSheet(`
    <div class="sheet-title">${e ? '支出を直す' : '手で入れる'}</div>
    <label class="field"><span class="lbl">金額</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" value="${e ? e.amount : ''}" autocomplete="off"></label>
    <div class="field"><span class="lbl">カテゴリ</span><div id="f-cats">${catGrid(PICKABLE, cat, 'formCat')}</div></div>
    <div class="field"><span class="lbl">どこから払った？</span>${acctSeg('acct', acct, 'pay')}</div>
    <label class="field"><span class="lbl">メモ（なくてもOK）</span><input id="f-memo" type="text" maxlength="40" value="${esc(e?.memo || '')}" placeholder="店・品名など" autocomplete="off"></label>
    <label class="date-row"><span class="lbl">日付</span><input id="f-date" type="date" value="${esc(e?.date || today)}" max="${today}"></label>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveManual">保存</button>
    ${delBtn(e)}`);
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
    <div class="muted small">お小遣いとは別にもらったお金。現金や電子マネーに入れると、この期間の予算に足されます。</div>
    <label class="field"><span class="lbl">金額</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" value="${e ? e.amount : ''}" autocomplete="off"></label>
    <div class="field"><span class="lbl">どこに入れた？</span>${acctSeg('acct', acct, 'all')}</div>
    <label class="field"><span class="lbl">メモ</span><input id="f-memo" type="text" maxlength="40" placeholder="臨時収入" value="${esc(e?.memo || '')}" autocomplete="off"></label>
    <label class="date-row"><span class="lbl">日付</span><input id="f-date" type="date" value="${esc(e?.date || today)}" max="${today}"></label>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveIncome">保存</button>
    ${delBtn(e)}`);
  if (!e) sheetEl().querySelector('#f-amount').focus();
}

// preset：{ title, from, to, amount, date, memo, note }
function moveSheet(e = null, preset = {}) {
  const today = todayYmd();
  const from = e?.from || preset.from || 'wallet';
  const to = e?.to || preset.to || savingsAcct() || accounts().find((a) => a.id !== from)?.id;
  form = { kind: 'move', id: e?.id || null, createdAt: e?.createdAt, from, to, source: e?.source || 'manual', bill: !!preset.bill };
  const amount = e ? e.amount : preset.amount || '';
  openSheet(`
    <div class="sheet-title">${esc(e ? '移した記録を直す' : preset.title || 'お金を移す')}</div>
    <div class="muted small">${esc(preset.note || 'チャージ・貯金に回す・口座からおろす など。使ったお金には数えません。お小遣い（現金・電子マネー）から出した分はこの期間の予算から引き、入れた分は足します。カードの代金を払うのは予算に関係しません。')}</div>
    <div class="field"><span class="lbl">どこから</span>${acctSeg('from', from, 'all')}</div>
    <div class="field"><span class="lbl">どこへ</span>${acctSeg('to', to, 'all')}</div>
    <label class="field"><span class="lbl">金額</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" value="${amount}" autocomplete="off"></label>
    <label class="field"><span class="lbl">メモ（なくてもOK）</span><input id="f-memo" type="text" maxlength="40" value="${esc(e?.memo || preset.memo || '')}" autocomplete="off"></label>
    <label class="date-row"><span class="lbl">日付</span><input id="f-date" type="date" value="${esc(e?.date || preset.date || today)}" max="${today}"></label>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveMove">保存</button>
    ${delBtn(e)}`);
  if (!e && !amount) sheetEl().querySelector('#f-amount').focus();
}

// 残高合わせ：置き場所ごとの今の金額を入れて、アプリの数字との差を記録する
function balancesSheet() {
  const b = balances(state.entries, state.settings, todayYmd());
  const first = !state.settings.acctSetup;
  const used = new Set();
  for (const e of state.entries) {
    if (e.type === 'transfer') used.add(e.from).add(e.to);
    else used.add(acctOf(e));
  }
  // まだ一度も記録していない置き場所は「はじめの残高」として入れる
  const fresh = accounts().filter((a) => a.id !== 'wallet' && a.kind !== 'card' && !used.has(a.id)).map((a) => a.id);
  form = { kind: 'balances', cur: { ...b.by }, fresh };
  const row = (a) => {
    const blank = (first || fresh.includes(a.id)) && a.id !== 'wallet';
    return `<label class="field"><span class="lbl">${esc(a.name)}${a.kind === 'pocket' ? '<span class="muted tiny">（お小遣い）</span>' : ''}</span>
      <input id="f-${esc(a.id)}" data-bal="${esc(a.id)}" class="amount-in" type="text" inputmode="numeric" value="${blank ? '' : form.cur[a.id] || 0}" placeholder="${blank ? 'わからなければ空でOK' : '0'}" autocomplete="off"></label>
      <div class="adj-preview muted small" id="p-${esc(a.id)}"></div>`;
  };
  openSheet(`
    <div class="sheet-title">${first ? '今のお金を入れる' : '残高を合わせる'}</div>
    <div class="muted small">それぞれの今の実際の金額を入れてください。アプリの数字と違うところは、差を記録して合わせます。現金と電子マネーのあいだの差は「移した」として記録するので、使ったお金は増えません。</div>
    ${accounts().filter((a) => a.kind !== 'card').map(row).join('')}
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveBalances">${first ? '保存' : '合わせる'}</button>`);
  const el = sheetEl();
  el.addEventListener('input', (ev) => {
    const id = ev.target.dataset?.bal;
    if (!id) return;
    const raw = ev.target.value.trim();
    const v = toInt(raw);
    const prev = el.querySelector(`#p-${CSS.escape(id)}`);
    const cur = form.cur[id] || 0;
    if (!raw || Number.isNaN(v)) prev.textContent = '';
    else if (form.fresh.includes(id) && cur === 0) prev.textContent = v ? `はじめの金額 ${yen(v)} として入れます` : '';
    else prev.textContent = v < cur ? `アプリより ${yen(cur - v)} 少ない` : v > cur ? `アプリより ${yen(v - cur)} 多い` : 'アプリと同じです';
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
    await startDraftFromText(text);
  },
  async parsePasted() {
    const t = val('#f-raw');
    if (!t.trim()) return;
    await startDraftFromText(t);
  },

  openManual: () => manualSheet(),
  openIncome: () => incomeSheet(),
  openMove: () => moveSheet(),
  openCharge() {
    const em = emoneyPocket();
    if (!em) return moveSheet();
    moveSheet(null, {
      title: `${em.name}にチャージ`,
      from: 'wallet',
      to: em.id,
      note: `現金や口座から${em.name}に入れた金額を入れてください。現金からのチャージは予算に関係ありません。口座からのチャージは、お小遣いに足したことになります。`,
    });
  },
  // カードの代金が口座から引き落とされたとき
  openCardBill() {
    const card = cardAcct();
    if (!card) return moveSheet();
    const b = balances(state.entries, state.settings, todayYmd());
    const unpaid = Math.max(0, -(b.by[card.id] || 0));
    const from = accounts().find((a) => a.id === state.settings.lastBillFrom && a.id !== card.id)?.id || accounts().find((a) => a.kind === 'bank')?.id || 'wallet';
    moveSheet(null, {
      title: 'カードの引き落とし',
      from,
      to: card.id,
      amount: unpaid || '',
      memo: 'カード代',
      bill: true,
      note: `カードで使った分は、使ったときにお小遣いから引いてあるので、口座からの引き落としは予算に関係ありません。${unpaid ? `まだ払っていない分は ${yen(unpaid)} です。` : ''}`,
    });
  },
  // PayPay の取引履歴・カードの明細のスクショから入れる
  openHistoryHelp() {
    const name = state.settings.photoShortcutName || DEFAULT_PHOTO_SHORTCUT;
    openSheet(`
      <div class="sheet-title">PayPay・カードの履歴から入れる</div>
      <div class="muted small">PayPay の「取引履歴」や、カードのアプリの「ご利用明細」をスクリーンショットしておきます。写っている取引をまとめて読み取ります（何枚でも、重なっていても大丈夫です）。</div>
      <button type="button" class="btn" data-act="runPhotoShortcut">${icon('camera')}<span>スクショを選んで読み取る</span></button>
      <div class="muted tiny">ショートカット「${esc(name)}」を使います。<button type="button" class="linkbtn" data-act="goHelpPhoto">作り方を見る</button></div>
      <div class="sec"><span>ショートカットを使わないとき</span></div>
      <ol class="steps small">
        <li>写真アプリでスクショを開き、右下の文字認識ボタン（四角の中に線）を押す</li>
        <li>「すべてをコピー」を押して、下のボタンを押す</li>
      </ol>
      <button type="button" class="btn3" data-act="pasteReceipt">${icon('paste')}<span>コピーした文字を貼り付ける</span></button>
      <div class="muted tiny">前に入れたものは「記録ずみ」になるので、同じ画面をもう一度読んでも二重になりません。</div>`);
  },
  runPhotoShortcut() {
    const name = state.settings.photoShortcutName || DEFAULT_PHOTO_SHORTCUT;
    addActions.go('add', { waiting: true });
    location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(name)}`;
    setTimeout(() => {
      if (document.visibilityState === 'visible') toast('ショートカットが開かないときは「作り方を見る」から作ってください', { ms: 5000 });
    }, 2500);
  },
  // 前の期間の余りを貯金に回す（ホームのまとめから）
  openSaveLeftover(ds) {
    moveSheet(null, {
      title: '余りを貯金に回す',
      from: 'wallet',
      to: savingsAcct(),
      amount: Number(ds.amount) || '',
      date: ds.date,
      memo: '余りを貯金に',
      note: '前の期間の最後の日付で記録します。現金以外から回すときは「どこから」を変えてください。',
    });
  },
  openAdjust: () => balancesSheet(),
  editManual: (e) => manualSheet(e),
  editIncome: (e) => incomeSheet(e),
  editMove: (e) => moveSheet(e),

  // 置き場所のボタン（name が draft ならレシートの確認画面）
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
      ...keep(before),
      source: form.source,
    });
    state.lastCat = form.cat;
    rememberPay(form.acct);
    if (memo) {
      state.learned = learn(state.learned, { items: [{ name: memo, cat: form.cat, price: r.amount }] });
      saveLearned();
    }
    saved(entry, before, `${catName(form.cat)} ${yen(r.amount)}（${acctName(form.acct)}）を記録しました`);
  },

  async saveIncome() {
    const r = readAmountDate();
    if (!r) return;
    const memo = val('#f-memo').trim() || '臨時収入';
    const before = form.id ? state.entries.find((x) => x.id === form.id) : null;
    const entry = await putEntry({
      id: form.id || undefined, createdAt: form.createdAt, type: 'income', date: r.date, amount: r.amount, memo, source: form.source,
      ...(form.acct !== 'wallet' ? { acct: form.acct } : {}),
      ...keep(before),
    });
    saved(entry, before, `${acctName(form.acct)}に ${yen(r.amount)} を記録しました`);
  },

  async saveMove() {
    if (!form.to || form.from === form.to) return setErr('「どこから」と「どこへ」を別々にしてください');
    const r = readAmountDate();
    if (!r) return;
    const memo = val('#f-memo').trim();
    const before = form.id ? state.entries.find((x) => x.id === form.id) : null;
    const entry = await putEntry({
      id: form.id || undefined, createdAt: form.createdAt, type: 'transfer', date: r.date, amount: r.amount, from: form.from, to: form.to,
      ...(memo ? { memo } : {}), source: form.source, ...keep(before),
    });
    if (form.bill && state.settings.lastBillFrom !== form.from) {
      state.settings.lastBillFrom = form.from;
      saveSettings();
    }
    saved(entry, before, `${acctName(form.from)} → ${acctName(form.to)} ${yen(r.amount)} を記録しました`);
  },

  async saveBalances() {
    const actual = {};
    for (const a of accounts()) {
      const raw = val(`#f-${CSS.escape(a.id)}`).trim();
      if (!raw) continue;
      const v = toInt(raw);
      if (!Number.isInteger(v) || v < 0) return setErr(`${a.name}の金額を数字で入れてください`);
      if (v >= 100_000_000) return setErr(`${a.name}の金額が大きすぎます`);
      actual[a.id] = v;
    }
    const first = !state.settings.acctSetup;
    const list = balanceFix(form.cur, actual, todayYmd(), { startIds: form.fresh });
    const added = [];
    for (const e of list) added.push(await putEntry(e));
    if (first && Object.keys(actual).some((id) => id !== 'wallet')) {
      state.settings.acctSetup = true;
      await saveSettings();
    }
    closeSheet();
    addActions.rerender();
    if (!added.length) return toast(first ? '保存しました' : 'ぴったりでした');
    toast(first ? '保存しました' : '残高を合わせました', {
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
    const body = e.source === 'fixed' ? '毎月の支払いの記録です。消した月の分は、もう自動では作りません。' : '';
    const ok = await ask('この記録を消しますか？', { body, yes: '消す', danger: true });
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
