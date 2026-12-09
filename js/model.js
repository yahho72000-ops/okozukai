// お小遣いの計算（画面に関係しない部分）
//
// ・「期間」＝ お小遣いをもらう日から、次にもらう日の前の日まで
// ・お金の置き場所は「お小遣い」（現金・電子マネー）と、それ以外（口座・貯金）に分かれる
// ・予算 ＝ その期間のお小遣い ＋ 前の期間からの繰り越し ＋ 収入 ＋ お小遣いの置き場所に入れた分 − 出した分
//   予算・カテゴリ別・グラフは、お小遣いの置き場所の出入りだけで数える
// ・お小遣いは、期間のはじめに「現金」（id: wallet）に入る
// ・記録は 3 種類：支出（expense）・収入（income）・お金を移す（transfer）
//   支出と収入は acct（なければ wallet）、移すは from → to
//   source：receipt（レシート）・manual（手入力）・fixed（毎月の支払い）・start（はじめの残高）・adjust（残高合わせ）

import { addDays, diffDays, parseYmd, ymd, isYmd } from './util.js';

// ---- カテゴリ（自分で足せる） ----

const BASE_CATS = [
  { id: 'food', name: '食事', note: 'ランチ・弁当・外食' },
  { id: 'drink', name: '飲み物・カフェ', note: 'コーヒー・お茶・ジュース' },
  { id: 'snack', name: 'おやつ', note: 'お菓子・アイス・甘いもの' },
  { id: 'alcohol', name: '飲み会・お酒', note: '' },
  { id: 'hobby', name: '趣味・遊び', note: 'ゲーム・映画・課金' },
  { id: 'study', name: '本・勉強', note: '本・雑誌・文房具' },
  { id: 'daily', name: '日用品', note: '薬・電池・消耗品' },
  { id: 'fashion', name: '服・美容', note: '服・靴・散髪' },
  { id: 'transport', name: '交通', note: 'タクシー・駐車場' },
  { id: 'other', name: 'その他', note: '' },
  { id: 'unknown', name: '使いみち不明', note: '残高合わせで出た差' },
];
export let CATS = BASE_CATS;
let CAT_MAP = new Map(CATS.map((c) => [c.id, c]));
// 選ぶときに出すもの（「使いみち不明」は残高合わせ専用なので出さない）
export let PICKABLE = CATS.filter((c) => c.id !== 'unknown');

export const isCustomCatId = (id) => typeof id === 'string' && /^u[a-z0-9]{1,16}$/.test(id);

// 自分で足したカテゴリを入れる（「その他」の前に並べる）
export function setCustomCats(list) {
  const custom = (Array.isArray(list) ? list : [])
    .filter((c) => c && isCustomCatId(c.id) && typeof c.name === 'string' && c.name.trim())
    .map((c) => ({ id: c.id, name: c.name.trim().slice(0, 12), note: '', custom: true }));
  const i = BASE_CATS.findIndex((c) => c.id === 'other');
  CATS = [...BASE_CATS.slice(0, i), ...custom, ...BASE_CATS.slice(i)];
  CAT_MAP = new Map(CATS.map((c) => [c.id, c]));
  PICKABLE = CATS.filter((c) => c.id !== 'unknown');
}
export const catName = (id) => (CAT_MAP.get(id) || CAT_MAP.get('other')).name;
export const isCat = (id) => CAT_MAP.has(id);

// ---- お金の置き場所 ----

export const KINDS = { pocket: 'お小遣い', card: 'カード', bank: '口座', savings: '貯金' };
export const DEFAULT_ACCOUNTS = [
  { id: 'wallet', name: '現金', kind: 'pocket' },
  { id: 'paypay', name: 'PayPay', kind: 'pocket' },
  { id: 'bank', name: '口座1', kind: 'bank' },
  { id: 'bank2', name: '口座2', kind: 'bank' },
  { id: 'savings', name: '貯金', kind: 'savings' },
  { id: 'card', name: 'クレジットカード', kind: 'card' },
];
export const isAcctId = (id) => typeof id === 'string' && /^[a-z][a-z0-9]{0,23}$/.test(id);

let ACCTS = DEFAULT_ACCOUNTS;
let ACCT_MAP = new Map(ACCTS.map((a) => [a.id, a]));

// 置き場所の一覧を入れる（現金はかならず先頭・お小遣い）
export function setAccounts(list) {
  const seen = new Set();
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || !isAcctId(a.id) || seen.has(a.id) || !KINDS[a.kind] || typeof a.name !== 'string') continue;
    seen.add(a.id);
    out.push({ id: a.id, name: a.name.trim().slice(0, 12) || KINDS[a.kind], kind: a.id === 'wallet' ? 'pocket' : a.kind });
  }
  if (!seen.has('wallet')) out.unshift({ ...DEFAULT_ACCOUNTS[0] });
  else out.unshift(...out.splice(out.findIndex((a) => a.id === 'wallet'), 1));
  ACCTS = out;
  ACCT_MAP = new Map(ACCTS.map((a) => [a.id, a]));
}
export const accounts = () => ACCTS;
export const acctName = (id) => ACCT_MAP.get(id)?.name || '（消した置き場所）';
export const isPocket = (id) => ACCT_MAP.get(id)?.kind === 'pocket';
export const isCard = (id) => ACCT_MAP.get(id)?.kind === 'card';
// お小遣いの予算で数える置き場所：お小遣い（現金・電子マネー）とカード
// カードは使ったときにお小遣いから引き、残高はマイナス（まだ払っていない分）になる。
// 口座からの引き落とし（口座 → カード）は、予算には関係しない
export const inBudget = (id) => isPocket(id) || isCard(id);
export const cardAcct = () => ACCTS.find((a) => a.kind === 'card') || null;
export const acctOf = (e) => e.acct || 'wallet';
// チャージ先（現金でない、お小遣いの置き場所）
export const emoneyPocket = () => ACCTS.find((a) => a.kind === 'pocket' && a.id !== 'wallet') || null;

const isAdj = (e) => e.source === 'adjust' || e.source === 'start';
const pocketEntry = (e) => e.type !== 'transfer' && inBudget(acctOf(e));
const movesIn = (e) => e.type === 'transfer' && isPocket(e.to) && !inBudget(e.from);
const movesOut = (e) => e.type === 'transfer' && isPocket(e.from) && !inBudget(e.to);

// ---- 期間 ----

// その月の「もらう日」（29 以上は月末）
function payDate(y, m, payday) {
  if (payday >= 29) return new Date(y, m + 1, 0);
  return new Date(y, m, payday);
}

export function periodOf(dateStr, payday) {
  const d = parseYmd(dateStr);
  let s = payDate(d.getFullYear(), d.getMonth(), payday);
  if (d < s) s = payDate(d.getFullYear(), d.getMonth() - 1, payday);
  const next = payDate(s.getFullYear(), s.getMonth() + 1, payday);
  const start = ymd(s);
  const end = addDays(ymd(next), -1);
  return { start, end, days: diffDays(start, end) + 1 };
}

export const nextPeriod = (p, payday) => periodOf(addDays(p.end, 1), payday);
export const prevPeriod = (p, payday) => periodOf(addDays(p.start, -1), payday);
export const inPeriod = (dateStr, p) => dateStr >= p.start && dateStr <= p.end;

// その期間のお小遣い（金額を変えたときは、変えた日より後の期間から新しい額）
export function allowanceFor(settings, p) {
  const hist = [...(settings.allowanceHistory || [])].sort((a, b) => (a.from < b.from ? -1 : 1));
  if (!hist.length) return 0;
  let amt = hist[0].amount;
  for (const h of hist) if (h.from <= p.start) amt = h.amount;
  return amt;
}

// ---- 記録 ----

// 支出をカテゴリごとに分ける（品目があれば品目ごと）
export function catBreakdown(e) {
  if (e.type !== 'expense') return [];
  if (Array.isArray(e.items) && e.items.length) {
    const m = new Map();
    for (const it of e.items) m.set(it.cat, (m.get(it.cat) || 0) + it.price);
    return [...m].map(([cat, amount]) => ({ cat, amount }));
  }
  return [{ cat: e.cat || 'other', amount: e.amount }];
}

// その記録の主なカテゴリ（一覧の表示用）
export function mainCats(e) {
  return catBreakdown(e)
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((x) => x.cat);
}

const sumBy = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
const startOf = (settings) => (settings.startDate ? periodOf(settings.startDate, settings.payday).start : null);

function periodTotals(entries, p) {
  const es = entries.filter((e) => inPeriod(e.date, p));
  const pe = es.filter(pocketEntry);
  return {
    es,
    spent: sumBy(pe.filter((e) => e.type === 'expense'), (e) => e.amount),
    income: sumBy(pe.filter((e) => e.type === 'income' && !isAdj(e)), (e) => e.amount),
    adjIn: sumBy(pe.filter((e) => e.type === 'income' && isAdj(e)), (e) => e.amount),
    moveIn: sumBy(es.filter(movesIn), (e) => e.amount),
    moveOut: sumBy(es.filter(movesOut), (e) => e.amount),
  };
}

// 繰り越しを数えない、その期間だけの余り
function leftover(entries, settings, q) {
  const t = periodTotals(entries, q);
  return allowanceFor(settings, q) + t.income + t.adjIn + t.moveIn - t.moveOut - t.spent;
}

// 前の期間からの繰り越し（使い始めた期間から順に足していく）
// 余りはお小遣いの置き場所に残っているので、いつも繰り越す。貯金に回すときは「お金を移す」で記録する
export function carryInto(entries, settings, p) {
  if (!settings.startDate) return 0;
  let q = periodOf(settings.startDate, settings.payday);
  let carry = 0;
  let guard = 0;
  while (q.start < p.start && guard++ < 600) {
    carry += leftover(entries, settings, q);
    q = nextPeriod(q, settings.payday);
  }
  return carry;
}

// 期間のまとめ（ホーム・振り返りで使う）
export function summarize(entries, settings, p, today) {
  const { es, spent, income, adjIn, moveIn, moveOut } = periodTotals(entries, p);
  const allowance = allowanceFor(settings, p);
  const carry = carryInto(entries, settings, p);
  const budget = allowance + carry + income + adjIn + moveIn - moveOut;
  const remaining = budget - spent;
  const pes = es.filter(pocketEntry);
  // お小遣い以外（口座など）から払った分（残高合わせ・毎月の支払いはのぞく）
  const otherSpent = sumBy(es.filter((e) => e.type === 'expense' && !pocketEntry(e) && !isAdj(e)), (e) => e.amount);

  // 使い始める前に使った分（最初の設定で入れたもの）は、何に使ったかわからないのでカテゴリ別には出さない
  const startSpent = sumBy(pes.filter((e) => e.type === 'expense' && e.source === 'start'), (e) => e.amount);
  // 最初の設定で入れた、現金以外のお小遣い（PayPay など）にあった分
  const startIn = sumBy(pes.filter((e) => e.type === 'income' && e.source === 'start'), (e) => e.amount);
  const cat = new Map();
  for (const e of pes) {
    if (e.source === 'start') continue;
    for (const x of catBreakdown(e)) cat.set(x.cat, (cat.get(x.cat) || 0) + x.amount);
  }
  const byCat = [...cat]
    .map(([id, amount]) => ({ id, amount }))
    .filter((x) => x.amount !== 0)
    .sort((a, b) => b.amount - a.amount);

  // 日ごと（今の期間は今日まで）
  const current = today >= p.start && today <= p.end;
  const lastDay = current ? today : today < p.start ? null : p.end;
  const daily = [];
  if (lastDay) {
    const byDay = new Map();
    for (const e of pes) if (e.type === 'expense' && e.source !== 'start') byDay.set(e.date, (byDay.get(e.date) || 0) + e.amount);
    let cum = 0;
    for (let d = p.start; d <= lastDay; d = addDays(d, 1)) {
      const day = byDay.get(d) || 0;
      cum += day;
      daily.push({ date: d, day, cum });
    }
  }

  const elapsedDays = current ? diffDays(p.start, today) + 1 : lastDay ? p.days : 0;
  const daysLeft = current ? diffDays(today, p.end) + 1 : 0; // 今日をふくむ
  const elapsedFrac = elapsedDays / p.days;
  const spentFrac = budget > 0 ? spent / budget : spent > 0 ? Infinity : 0;
  let status = 'good';
  if (remaining < 0) status = 'over';
  else if (current && spentFrac > elapsedFrac + 0.1) status = 'warn';

  return {
    period: p, current, allowance, carry, income, adjIn, moveIn, moveOut, otherSpent, spent, budget, remaining,
    byCat, startSpent, startIn, daily, elapsedDays, daysLeft, elapsedFrac, spentFrac, status,
    perDay: current && daysLeft > 0 ? Math.floor(Math.max(0, remaining) / daysLeft) : 0,
    entries: es,
  };
}

// ---- お金の置き場所ごとの金額 ----

// その日の終わりの金額。お小遣いの置き場所の合計は、今の期間の「残り」と同じになる
export function balancesAt(entries, settings, day) {
  const by = Object.fromEntries(ACCTS.map((a) => [a.id, 0]));
  const add = (id, v) => (by[id] = (by[id] || 0) + v);
  const start = startOf(settings);
  if (start) {
    let q = periodOf(settings.startDate, settings.payday);
    let guard = 0;
    while (q.start <= day && guard++ < 600) {
      add('wallet', allowanceFor(settings, q));
      q = nextPeriod(q, settings.payday);
    }
  }
  // 使い始めた期間より前の日付は、お小遣いの置き場所では数えない（予算と同じ）
  const counts = (id, date) => !inBudget(id) || !start || date >= start;
  for (const e of entries) {
    if (e.date > day) continue;
    if (e.type === 'transfer') {
      if (counts(e.from, e.date)) add(e.from, -e.amount);
      if (counts(e.to, e.date)) add(e.to, e.amount);
    } else {
      const id = acctOf(e);
      if (counts(id, e.date)) add(id, e.type === 'income' ? e.amount : -e.amount);
    }
  }
  let pocket = 0;
  let total = 0;
  for (const [id, v] of Object.entries(by)) {
    total += v;
    if (inBudget(id)) pocket += v;
  }
  return { by, pocket, total };
}
export const balances = (entries, settings, today) => balancesAt(entries, settings, today);

// お金の合計の移り変わり（使い始めた日から、長くても maxDays 日）
export function moneySeries(entries, settings, today, maxDays = 120) {
  if (!settings.startDate) return [];
  let d = settings.startDate;
  const earliest = addDays(today, -(maxDays - 1));
  if (d < earliest) d = earliest;
  const out = [];
  for (let guard = 0; d <= today && guard < maxDays; d = addDays(d, 1), guard++) out.push({ date: d, total: balancesAt(entries, settings, d).total });
  return out;
}

// 期間ごとの使った額（今の期間と、その前 n-1 期間。使い始める前はのぞく）
export function periodHistory(entries, settings, today, n = 6) {
  const start = startOf(settings);
  let p = periodOf(today, settings.payday);
  const out = [];
  for (let i = 0; i < n && (!start || p.start >= start); i++) {
    const s = summarize(entries, settings, p, today);
    out.unshift({ period: p, spent: s.spent - s.startSpent, budget: s.budget, remaining: s.remaining, current: s.current });
    p = prevPeriod(p, settings.payday);
  }
  return out;
}

// 前の期間のまとめ（今の期間のはじめに出す）。使い始めた期間より前なら null
export function lastPeriodSummary(entries, settings, today) {
  const start = startOf(settings);
  const p = prevPeriod(periodOf(today, settings.payday), settings.payday);
  if (!start || p.start < start) return null;
  return summarize(entries, settings, p, today);
}

// ---- 続けた日数 ----

const userMade = (e) => !isAdj(e) && e.source !== 'fixed';

// 記録した日（使った日・記録した日・「使っていない」を押した日）
export function recordDays(entries, noSpend = []) {
  const days = new Set(noSpend);
  for (const e of entries) {
    if (!userMade(e)) continue;
    days.add(e.date);
    if (e.createdAt) days.add(ymd(new Date(e.createdAt)));
  }
  return days;
}

// 今日まで何日続けて記録しているか（今日がまだなら昨日まで）
export function streak(days, today) {
  const done = days.has(today);
  let d = done ? today : addDays(today, -1);
  let n = 0;
  while (days.has(d) && n < 5000) {
    n++;
    d = addDays(d, -1);
  }
  return { n, today: done };
}

// 最後に記録した日（なければ null）
export function lastActive(entries, noSpend = []) {
  let last = null;
  for (const d of noSpend) if (!last || d > last) last = d;
  for (const e of entries) {
    if (!userMade(e) || !e.createdAt) continue;
    const d = ymd(new Date(e.createdAt));
    if (!last || d > last) last = d;
  }
  return last;
}

// ---- 毎月の支払い ----

// { id, name, amount, day（1〜31・31 は月末）, cat, acct, from（この日から） }
export function validFixed(f) {
  return !!f && /^[a-z0-9]{1,16}$/.test(f.id) && typeof f.name === 'string' && f.name.trim().length > 0 && f.name.length <= 30
    && Number.isInteger(f.amount) && f.amount > 0 && f.amount <= 10_000_000
    && Number.isInteger(f.day) && f.day >= 1 && f.day <= 31 && isAcctId(f.acct) && isYmd(f.from);
}

export const fixedEntryId = (f, date) => `fx-${f.id}-${date.slice(0, 7)}`;

// まだ記録していない、今日までの分（消した分は skip に入っていて作り直さない）
export function fixedDue(fixed, entries, skip, today) {
  const have = new Set(entries.map((e) => e.id));
  const skipped = new Set(skip || []);
  const out = [];
  for (const f of fixed || []) {
    if (!validFixed(f)) continue;
    const cat = isCat(f.cat) ? f.cat : 'other';
    const from = parseYmd(f.from);
    let y = from.getFullYear();
    let m = from.getMonth();
    for (let guard = 0; guard < 240; guard++) {
      const last = new Date(y, m + 1, 0).getDate();
      const date = ymd(new Date(y, m, Math.min(f.day, last)));
      if (date > today) break;
      const id = fixedEntryId(f, date);
      if (date >= f.from && !have.has(id) && !skipped.has(id)) {
        out.push({
          id, type: 'expense', date, amount: f.amount, cat, memo: f.name.trim(),
          items: [{ name: f.name.trim(), price: f.amount, cat }],
          ...(f.acct !== 'wallet' ? { acct: f.acct } : {}), source: 'fixed',
        });
      }
      if (++m > 11) {
        m = 0;
        y++;
      }
    }
  }
  return out;
}

// よく買ったもの（品目名ごと：回数と合計）
export function topItems(entries, p, n = 10) {
  const m = new Map();
  for (const e of entries) {
    if (e.type !== 'expense' || !inPeriod(e.date, p) || !Array.isArray(e.items)) continue;
    for (const it of e.items) {
      const key = itemKey(it.name);
      if (!key || FILLER.has(key)) continue;
      const r = m.get(key) || { name: it.name, cat: it.cat, count: 0, total: 0 };
      r.count += 1;
      r.total += it.price;
      m.set(key, r);
    }
  }
  return [...m.values()].filter((r) => r.total > 0).sort((a, b) => b.total - a.total || b.count - a.count).slice(0, n);
}

const FILLER = new Set(['読めなかった分', '（名前なし）', '(名前なし)']);

// 品目名を比べるための形（全角半角・空白・大文字小文字をそろえる）
export const itemKey = (name) => String(name || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();

// 残高合わせ：アプリの金額と、実際の金額の差を記録にする
// 戻り値：入れる記録（差がなければ null）
export function adjustEntry(remaining, actual, date, memo = '残高合わせ', source = 'adjust', acct = 'wallet') {
  const diff = remaining - actual;
  if (diff === 0) return null;
  const where = acct !== 'wallet' ? { acct } : {};
  if (diff > 0) return { type: 'expense', date, amount: diff, cat: 'unknown', memo, source, ...where };
  return { type: 'income', date, amount: -diff, memo, source, ...where };
}

// いくつかの置き場所をまとめて合わせる。cur＝アプリの金額、actual＝入れた金額（入れた分だけ）
// お小遣いの置き場所どうしの差（現金が少なく PayPay が多い など）は、使ったことにせず「移した」にする
export function balanceFix(cur, actual, date, { startIds = [] } = {}) {
  const diffs = Object.keys(actual).map((id) => ({ id, d: actual[id] - (cur[id] || 0) })).filter((x) => x.d !== 0);
  const out = [];
  const plus = diffs.filter((x) => isPocket(x.id) && x.d > 0);
  const minus = diffs.filter((x) => isPocket(x.id) && x.d < 0);
  for (const p of plus) {
    for (const m of minus) {
      const a = Math.min(p.d, -m.d);
      if (a <= 0) continue;
      out.push({ type: 'transfer', date, amount: a, from: m.id, to: p.id, memo: '残高合わせ', source: 'adjust' });
      p.d -= a;
      m.d += a;
    }
  }
  for (const x of diffs) {
    if (x.d === 0) continue;
    const first = startIds.includes(x.id);
    out.push(adjustEntry(0, x.d, date, first ? 'はじめの残高' : '残高合わせ', first ? 'start' : 'adjust', x.id));
  }
  return out;
}

// 記録の形を確かめる（バックアップの読み込み・保存の前）
export function validEntry(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.type !== 'expense' && e.type !== 'income' && e.type !== 'transfer') return false;
  if (typeof e.id !== 'string' || !e.id) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return false;
  if (!Number.isInteger(e.amount) || Math.abs(e.amount) > 100_000_000) return false;
  if (e.type === 'transfer') return isAcctId(e.from) && isAcctId(e.to) && e.from !== e.to && e.amount > 0;
  if (e.acct !== undefined && !isAcctId(e.acct)) return false;
  if (e.items !== undefined) {
    if (!Array.isArray(e.items) || e.items.length > 300) return false;
    for (const it of e.items) {
      if (!it || typeof it.name !== 'string' || !Number.isInteger(it.price) || !isCat(it.cat)) return false;
    }
  }
  if (e.cat !== undefined && !isCat(e.cat)) return false;
  return true;
}
