// 画面で共通の部品

import { esc, yen, mdw } from '../util.js';
import { catName, mainCats, acctName, acctOf, accounts } from '../model.js';
import { icon } from '../ui.js';

export function hdr(title, back = 'back', right = '') {
  return `<header class="hdr">
    <button type="button" class="back" data-act="${back}">${icon('chevL')}<span>戻る</span></button>
    <div class="hdr-title">${esc(title)}</div>
    <div class="hdr-right">${right}</div>
  </header>`;
}

export function entryTitle(e) {
  if (e.type === 'transfer') return `${acctName(e.from)} → ${acctName(e.to)}`;
  if (e.store) return e.store;
  if (e.memo) return e.memo;
  return e.type === 'income' ? '臨時収入' : catName(e.cat);
}

export function entryRow(e, { date = true } = {}) {
  const d = date ? `${esc(mdw(e.date))}・` : '';
  if (e.type === 'transfer') {
    return `<button type="button" class="erow" data-act="openEntry" data-id="${esc(e.id)}">
    <span class="erow-main"><span class="erow-t">${esc(entryTitle(e))}</span><span class="erow-s">${d}お金を移した${e.memo ? `・${esc(e.memo)}` : ''}</span></span>
    <span class="erow-amt mv">${yen(e.amount)}</span>
  </button>`;
  }
  const income = e.type === 'income';
  const adj = e.source === 'adjust' || e.source === 'start';
  const sub = e.source === 'start' ? '残高合わせ'
    : adj ? (income ? '記録より多かった' : '記録より少なかった')
    : income ? '収入' : mainCats(e).map(catName).join('・');
  const where = acctOf(e) !== 'wallet' ? `${acctName(acctOf(e))}・` : '';
  const n = Array.isArray(e.items) && e.items.length > 1 ? `・${e.items.length}品` : '';
  return `<button type="button" class="erow" data-act="openEntry" data-id="${esc(e.id)}">
    <span class="erow-main"><span class="erow-t">${esc(entryTitle(e))}</span><span class="erow-s">${d}${esc(where)}${esc(sub)}${n}</span></span>
    <span class="erow-amt ${income ? 'inc' : ''}">${income ? '+' : ''}${yen(e.amount)}</span>
  </button>`;
}

// お金の置き場所を選ぶボタンの並び
// pay：払うとき（貯金はのぞく。選んでいれば出す）／ all：ぜんぶ
export function acctSeg(name, sel, mode = 'all', act = 'pickAcct') {
  const list = accounts().filter((a) => mode === 'all' || a.kind !== 'savings' || a.id === sel);
  return `<div class="acctgrid" role="radiogroup">${list
    .map((a) => `<button type="button" role="radio" aria-checked="${a.id === sel}" class="catpill ${a.id === sel ? 'on' : ''}" data-act="${act}" data-name="${esc(name)}" data-v="${esc(a.id)}">${esc(a.name)}</button>`)
    .join('')}</div>`;
}

// seg の印を付けかえる（入力中の値を消さないように、描き直さない）
export function markSeg(btn) {
  btn.parentElement?.querySelectorAll('button').forEach((b) => {
    const on = b === btn;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
  });
}

// カテゴリを選ぶボタンの並び
export function catGrid(list, selected, act = 'pickCat') {
  return `<div class="catgrid">${list
    .map((c) => `<button type="button" class="catpill ${c.id === selected ? 'on' : ''}" data-act="${act}" data-cat="${esc(c.id)}">${esc(c.name)}</button>`)
    .join('')}</div>`;
}
