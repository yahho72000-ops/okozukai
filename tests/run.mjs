// 計算とレシート読み取りのテスト： node tests/run.mjs

import assert from 'node:assert/strict';
import {
  periodOf, summarize, allowanceFor, adjustEntry, topItems, validEntry, catBreakdown, balances, balanceFix, lastPeriodSummary,
  periodHistory, moneySeries, recordDays, streak, lastActive, fixedDue, setCustomCats, isCat, catName, PICKABLE,
} from '../js/model.js';
import { parseReceipt, splitPrice, findDate } from '../js/receipt.js';
import { parsePayPay, looksLikePayPay } from '../js/paypay.js';
import { parseCardHistory, looksLikeCardHistory, cleanCardStore } from '../js/cardhist.js';
import { guessCategory, learn } from '../js/categorize.js';
import { toInt, yen, yenShort } from '../js/util.js';

let pass = 0;
let fail = 0;
function test(name, fn) {
  try {
    fn();
    pass++;
  } catch (e) {
    fail++;
    console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`);
  }
}

// ---- 道具 ----
test('toInt', () => {
  assert.equal(toInt('１，２３４円'), 1234);
  assert.equal(toInt('¥980'), 980);
  assert.ok(Number.isNaN(toInt('abc')));
});
test('yen', () => {
  assert.equal(yen(1234), '¥1,234');
  assert.equal(yen(-500), '−¥500');
  assert.equal(yenShort(20000), '2万');
  assert.equal(yenShort(15000), '1.5万');
  assert.equal(yenShort(5000), '5,000');
});

// ---- 期間 ----
test('25日にもらう', () => {
  assert.deepEqual(periodOf('2026-12-08', 25), { start: '2026-11-25', end: '2026-12-24', days: 30 });
  assert.deepEqual(periodOf('2026-12-25', 25), { start: '2026-12-25', end: '2027-01-24', days: 31 });
  assert.deepEqual(periodOf('2026-12-24', 25), { start: '2026-11-25', end: '2026-12-24', days: 30 });
});
test('月末にもらう', () => {
  assert.deepEqual(periodOf('2026-12-08', 31), { start: '2026-11-30', end: '2026-12-30', days: 31 });
  assert.deepEqual(periodOf('2026-12-31', 31), { start: '2026-12-31', end: '2027-01-30', days: 31 });
  assert.deepEqual(periodOf('2027-02-15', 31), { start: '2027-01-31', end: '2027-02-27', days: 28 });
  assert.deepEqual(periodOf('2027-02-28', 31), { start: '2027-02-28', end: '2027-03-30', days: 31 });
});
test('1日にもらう', () => {
  assert.deepEqual(periodOf('2026-12-08', 1), { start: '2026-12-01', end: '2026-12-31', days: 31 });
});

// ---- まとめ ----
const settings = {
  payday: 25,
  carryover: true,
  startDate: '2026-11-25',
  allowanceHistory: [{ from: '2026-11-25', amount: 30000 }],
};
const entries = [
  { id: 'a', type: 'expense', date: '2026-11-26', amount: 1000, cat: 'food' },
  { id: 'b', type: 'income', date: '2026-12-01', amount: 5000, memo: '臨時収入' },
  {
    id: 'c', type: 'expense', date: '2026-12-08', amount: 500,
    items: [{ name: 'コーヒー', price: 300, cat: 'drink' }, { name: 'チョコ', price: 200, cat: 'snack' }],
  },
  { id: 'd', type: 'expense', date: '2026-12-26', amount: 700, cat: 'hobby' },
];

test('今の期間のまとめ', () => {
  const p = periodOf('2026-12-08', 25);
  const s = summarize(entries, settings, p, '2026-12-08');
  assert.equal(s.allowance, 30000);
  assert.equal(s.carry, 0);
  assert.equal(s.income, 5000);
  assert.equal(s.spent, 1500);
  assert.equal(s.budget, 35000);
  assert.equal(s.remaining, 33500);
  assert.deepEqual(s.byCat.map((x) => [x.id, x.amount]), [['food', 1000], ['drink', 300], ['snack', 200]]);
  assert.equal(s.daysLeft, 17);
  assert.equal(s.perDay, Math.floor(33500 / 17));
  assert.equal(s.elapsedDays, 14);
  assert.equal(s.daily.length, 14);
  assert.equal(s.daily.at(-1).cum, 1500);
  assert.equal(s.status, 'good');
});
test('繰り越し', () => {
  const p = periodOf('2026-12-26', 25);
  const s = summarize(entries, settings, p, '2026-12-26');
  assert.equal(s.carry, 33500);
  assert.equal(s.budget, 63500);
  assert.equal(s.remaining, 62800);
  // 余りは置き場所に残っているので、設定にかかわらず繰り越す（貯金に回すときは「移す」で記録）
  const s2 = summarize(entries, { ...settings, carryover: false }, p, '2026-12-26');
  assert.equal(s2.carry, 33500);
});
test('口座から払った分・お金を移した分', () => {
  const p = periodOf('2026-12-08', 25);
  const es = [
    ...entries,
    { id: 'k1', type: 'expense', date: '2026-12-05', amount: 8000, cat: 'food', acct: 'bank' },
    { id: 'k2', type: 'transfer', date: '2026-12-06', amount: 3000, from: 'wallet', to: 'savings' },
    { id: 'k3', type: 'transfer', date: '2026-12-07', amount: 1000, from: 'bank', to: 'wallet' },
  ];
  const s = summarize(es, settings, p, '2026-12-08');
  // 口座から払った分は、お小遣いの予算・カテゴリ・グラフには入らない
  assert.equal(s.spent, 1500);
  assert.equal(s.otherSpent, 8000);
  assert.deepEqual(s.byCat.map((x) => x.id), ['food', 'drink', 'snack']);
  assert.equal(s.byCat[0].amount, 1000);
  assert.equal(s.daily.at(-1).cum, 1500);
  // 財布から出した分は予算から引き、入れた分は足す
  assert.equal(s.moveOut, 3000);
  assert.equal(s.moveIn, 1000);
  assert.equal(s.budget, 35000 - 3000 + 1000);
  assert.equal(s.remaining, 33500 - 2000);
  // 次の期間への繰り越しも同じ
  const s2 = summarize(es, settings, periodOf('2026-12-26', 25), '2026-12-26');
  assert.equal(s2.carry, 31500);
});
test('置き場所ごとの金額', () => {
  const es = [
    ...entries,
    { id: 'b0', type: 'income', date: '2026-12-01', amount: 200000, acct: 'bank', source: 'start', memo: 'はじめの残高' },
    { id: 's0', type: 'income', date: '2026-12-01', amount: 500000, acct: 'savings', source: 'start', memo: 'はじめの残高' },
    { id: 'p1', type: 'transfer', date: '2026-12-02', amount: 5000, from: 'wallet', to: 'paypay' },
    { id: 'p2', type: 'expense', date: '2026-12-03', amount: 800, cat: 'drink', acct: 'paypay' },
    { id: 'k1', type: 'expense', date: '2026-12-05', amount: 8000, cat: 'food', acct: 'bank' },
    { id: 'k2', type: 'transfer', date: '2026-12-06', amount: 3000, from: 'wallet', to: 'savings' },
    { id: 'k3', type: 'transfer', date: '2026-12-07', amount: 10000, from: 'bank', to: 'savings' },
  ];
  const b = balances(es, settings, '2026-12-08');
  const s = summarize(es, settings, periodOf('2026-12-08', 25), '2026-12-08');
  // 現金とPayPayのあいだのチャージは予算に関係なく、PayPay で払った分は使ったに入る
  assert.equal(s.spent, 1500 + 800);
  assert.equal(b.by.paypay, 5000 - 800);
  assert.equal(b.by.wallet, 30000 + 5000 - 1500 - 5000 - 3000);
  assert.equal(b.pocket, s.remaining);
  assert.equal(b.by.bank, 200000 - 8000 - 10000);
  assert.equal(b.by.savings, 500000 + 3000 + 10000);
  assert.equal(b.total, b.pocket + b.by.bank + b.by.savings);
  // 先の日付の記録はまだ数えない
  assert.equal(balances([...es, { id: 'f', type: 'expense', date: '2026-12-20', amount: 1, cat: 'food', acct: 'bank' }], settings, '2026-12-08').by.bank, b.by.bank);
  // 次の期間：お小遣いが現金に入り、お小遣いの合計は残りと同じ
  const b2 = balances(es, settings, '2026-12-26');
  assert.equal(b2.pocket, summarize(es, settings, periodOf('2026-12-26', 25), '2026-12-26').remaining);
});
test('前の期間のまとめ', () => {
  assert.equal(lastPeriodSummary(entries, settings, '2026-12-08'), null); // 使い始めた期間
  const s = lastPeriodSummary(entries, settings, '2026-12-26');
  assert.equal(s.period.start, '2026-11-25');
  assert.equal(s.remaining, 33500);
  // 余りを貯金に移すと（前の期間の最後の日付）、繰り越しは 0
  const moved = [...entries, { id: 'm', type: 'transfer', date: '2026-12-24', amount: 33500, from: 'wallet', to: 'savings' }];
  assert.equal(lastPeriodSummary(moved, settings, '2026-12-26').remaining, 0);
  assert.equal(summarize(moved, settings, periodOf('2026-12-26', 25), '2026-12-26').carry, 0);
});
test('期間ごとの使った額・お金の合計の移り変わり', () => {
  const h = periodHistory(entries, settings, '2026-12-26');
  assert.deepEqual(h.map((x) => [x.period.start, x.spent, x.current]), [['2026-11-25', 1500, false], ['2026-12-25', 700, true]]);
  const m = moneySeries(entries, settings, '2026-12-26');
  assert.equal(m[0].date, '2026-11-25');
  assert.equal(m.at(-1).date, '2026-12-26');
  assert.equal(m.at(-1).total, 33500 + 30000 - 700);
  assert.equal(moneySeries(entries, settings, '2026-12-26', 10).length, 10);
});
test('残高合わせ：お小遣いの置き場所どうしは移したことにする', () => {
  const out = balanceFix({ wallet: 12000, paypay: 0, bank: 0 }, { wallet: 8000, paypay: 4500, bank: 150000 }, '2026-12-09', { startIds: ['bank'] });
  assert.deepEqual(out.map((e) => [e.type, e.amount, e.from || e.acct || 'wallet', e.to || '', e.source]), [
    ['transfer', 4000, 'wallet', 'paypay', 'adjust'],
    ['income', 500, 'paypay', '', 'adjust'],
    ['income', 150000, 'bank', '', 'start'],
  ]);
  assert.deepEqual(balanceFix({ wallet: 100 }, { wallet: 100 }, '2026-12-09'), []);
});
test('口座の残高合わせ・記録の形', () => {
  assert.deepEqual(adjustEntry(10000, 9000, '2026-12-08', '残高合わせ', 'adjust', 'bank'), { type: 'expense', date: '2026-12-08', amount: 1000, cat: 'unknown', memo: '残高合わせ', source: 'adjust', acct: 'bank' });
  assert.equal(adjustEntry(10000, 12000, '2026-12-08', 'x', 'adjust', 'wallet').acct, undefined);
  assert.equal(validEntry({ id: 'm', type: 'transfer', date: '2026-12-08', amount: 100, from: 'wallet', to: 'savings' }), true);
  assert.equal(validEntry({ id: 'm', type: 'transfer', date: '2026-12-08', amount: 100, from: 'wallet', to: 'wallet' }), false);
  assert.equal(validEntry({ id: 'm', type: 'transfer', date: '2026-12-08', amount: 0, from: 'wallet', to: 'bank' }), false);
  assert.equal(validEntry({ id: 'm', type: 'expense', date: '2026-12-08', amount: 100, cat: 'food', acct: 'Card!' }), false);
  assert.equal(validEntry({ id: 'm', type: 'income', date: '2026-12-08', amount: 30_000_000, acct: 'savings' }), true);
});
test('続けた日数', () => {
  const at = (d) => new Date(`${d}T12:00:00`).getTime();
  const es = [
    { id: 'a', type: 'expense', date: '2026-12-05', amount: 1, cat: 'food', createdAt: at('2026-12-05') },
    { id: 'b', type: 'expense', date: '2026-12-06', amount: 1, cat: 'food', createdAt: at('2026-12-08') },
    { id: 'c', type: 'expense', date: '2026-12-01', amount: 1, cat: 'food', source: 'fixed', createdAt: at('2026-12-04') },
  ];
  const days = recordDays(es, ['2026-12-07']);
  assert.deepEqual(streak(days, '2026-12-08'), { n: 4, today: true });
  assert.deepEqual(streak(days, '2026-12-09'), { n: 4, today: false });
  assert.deepEqual(streak(days, '2026-12-10'), { n: 0, today: false });
  assert.equal(lastActive(es, ['2026-12-07']), '2026-12-08');
});
test('毎月の支払い', () => {
  const fixed = [{ id: 'f1', name: 'スマホ', amount: 3000, day: 31, cat: 'other', acct: 'wallet', from: '2026-11-10' }];
  const due = fixedDue(fixed, [], [], '2027-01-31');
  assert.deepEqual(due.map((e) => [e.id, e.date]), [['fx-f1-2026-11', '2026-11-30'], ['fx-f1-2026-12', '2026-12-31'], ['fx-f1-2027-01', '2027-01-31']]);
  assert.equal(fixedDue(fixed, [due[0]], ['fx-f1-2026-12'], '2027-01-31').length, 1);
  assert.equal(fixedDue([{ ...fixed[0], day: 5 }], [], [], '2026-12-04').length, 0); // 11/5 は登録より前、12/5 はまだ先
  assert.equal(fixedDue([{ ...fixed[0], acct: 'paypay' }], [], [], '2026-11-30')[0].acct, 'paypay');
});
test('自分で足したカテゴリ', () => {
  setCustomCats([{ id: 'ugame', name: 'ゲーム' }, { id: 'BAD', name: 'x' }]);
  assert.ok(isCat('ugame'));
  assert.ok(!isCat('BAD'));
  assert.equal(catName('ugame'), 'ゲーム');
  assert.equal(PICKABLE.at(-2).id, 'ugame'); // 「その他」の前
  assert.ok(validEntry({ id: 'x', type: 'expense', date: '2026-12-08', amount: 1, cat: 'ugame' }));
  setCustomCats([]);
  assert.ok(!isCat('ugame'));
});
test('使い始める前の分はカテゴリ別に出さない', () => {
  const p = periodOf('2026-12-08', 25);
  const es = [...entries, { id: 's', type: 'expense', date: '2026-11-25', amount: 9000, cat: 'unknown', memo: 'はじめる前に使った分', source: 'start' }];
  const s = summarize(es, settings, p, '2026-12-08');
  assert.equal(s.spent, 10500);
  assert.equal(s.startSpent, 9000);
  assert.ok(!s.byCat.some((x) => x.id === 'unknown'));
  assert.equal(s.daily[0].cum, 0); // 日ごとのグラフにも出さない
});
test('使いすぎの判定', () => {
  const p = periodOf('2026-11-26', 25);
  const many = [{ id: 'x', type: 'expense', date: '2026-11-26', amount: 20000, cat: 'hobby' }];
  assert.equal(summarize(many, settings, p, '2026-11-27').status, 'warn');
  const over = [{ id: 'x', type: 'expense', date: '2026-11-26', amount: 31000, cat: 'hobby' }];
  assert.equal(summarize(over, settings, p, '2026-11-27').status, 'over');
});
test('お小遣いの額を途中で変える', () => {
  const st = { ...settings, allowanceHistory: [{ from: '2026-11-25', amount: 30000 }, { from: '2026-12-25', amount: 35000 }] };
  assert.equal(allowanceFor(st, periodOf('2026-12-08', 25)), 30000);
  assert.equal(allowanceFor(st, periodOf('2026-12-30', 25)), 35000);
});
test('残高合わせ', () => {
  assert.deepEqual(adjustEntry(10000, 8000, '2026-12-08'), { type: 'expense', date: '2026-12-08', amount: 2000, cat: 'unknown', memo: '残高合わせ', source: 'adjust' });
  assert.equal(adjustEntry(10000, 12000, '2026-12-08').type, 'income');
  assert.equal(adjustEntry(10000, 12000, '2026-12-08').amount, 2000);
  assert.equal(adjustEntry(5, 5, '2026-12-08'), null);
});
test('よく買ったもの', () => {
  const p = periodOf('2026-12-08', 25);
  const es = [
    { id: '1', type: 'expense', date: '2026-12-01', amount: 300, items: [{ name: 'コーヒー', price: 300, cat: 'drink' }] },
    { id: '2', type: 'expense', date: '2026-12-02', amount: 450, items: [{ name: 'ｺｰﾋｰ', price: 300, cat: 'drink' }, { name: 'パン', price: 150, cat: 'food' }] },
  ];
  const t = topItems(es, p);
  assert.equal(t[0].count, 2);
  assert.equal(t[0].total, 600);
});
test('記録の形のチェック', () => {
  assert.ok(validEntry(entries[2]));
  assert.ok(!validEntry({ ...entries[0], amount: 1.5 }));
  assert.ok(!validEntry({ ...entries[0], cat: 'xxx' }));
  assert.ok(!validEntry({ ...entries[0], type: 'oops' }));
});
test('カテゴリの内訳', () => {
  assert.deepEqual(catBreakdown(entries[0]), [{ cat: 'food', amount: 1000 }]);
  assert.equal(catBreakdown(entries[1]).length, 0);
});

// ---- レシート ----
test('金額の切り出し', () => {
  assert.deepEqual(splitPrice('おにぎり 紅しゃけ ¥160軽'), { name: 'おにぎり 紅しゃけ', price: 160, marked: true });
  assert.deepEqual(splitPrice('¥1,280'), { name: '', price: 1280, marked: true });
  assert.deepEqual(splitPrice('値引 -30'), { name: '値引', price: -30, marked: false });
  assert.deepEqual(splitPrice('¥31)'), { name: '', price: 31, marked: true });
  assert.equal(splitPrice('2026/12/08 12:34'), null);
  assert.equal(splitPrice('2'), null);
});
test('日付', () => {
  assert.equal(findDate(['2026年12月08日(火) 12:34'], '2026-12-08'), '2026-12-08');
  assert.equal(findDate(['26/12/07 19:05'], '2026-12-08'), '2026-12-07');
  assert.equal(findDate(['令和8年12月1日'], '2026-12-08'), '2026-12-01');
  assert.equal(findDate(['2027年1月1日'], '2026-12-08'), null);
});

const A = `セブン-イレブン
渋谷道玄坂店
東京都渋谷区道玄坂1-2-3
電話:03-1234-5678
2026年12月08日(火) 12:34
領収書
おにぎり 紅しゃけ ¥148軽
サントリー 天然水 ¥100軽
ブラックサンダー ¥40軽
小計(税抜8%) ¥288
消費税等(8%) ¥23
合計 ¥311
(税率8%対象 ¥311)
nanaco支払 ¥311
お釣り ¥0
上記正に領収いたしました
※印は軽減税率対象商品です`;

test('レシートA：1行に品名と金額・税抜き', () => {
  const r = parseReceipt(A, { today: '2026-12-08' });
  assert.equal(r.store, 'セブン-イレブン 渋谷道玄坂店');
  assert.equal(r.date, '2026-12-08');
  assert.equal(r.total, 311);
  assert.equal(r.taxExcluded, true);
  assert.deepEqual(r.items.map((x) => x.name), ['おにぎり 紅しゃけ', 'サントリー 天然水', 'ブラックサンダー']);
  assert.equal(r.items.reduce((s, x) => s + x.price, 0), 311);
  assert.deepEqual(r.warnings, []);
});

const B = `ローソン 新宿西口店
2026/12/07(月) 19:05
からあげクン レギュラー
L 午後の紅茶 ミルクティー
合計
(内消費税等
交通系IC
¥260
¥162
¥422
¥31)
¥422`;

test('レシートB：品名と金額が別々の列', () => {
  const r = parseReceipt(B, { today: '2026-12-08' });
  assert.equal(r.store, 'ローソン 新宿西口店');
  assert.equal(r.date, '2026-12-07');
  assert.equal(r.total, 422);
  assert.deepEqual(r.items, [{ name: 'からあげクン レギュラー', price: 260 }, { name: 'L 午後の紅茶 ミルクティー', price: 162 }]);
  assert.deepEqual(r.warnings, []);
});

const C = `スーパーマルエツ
2026年12月6日
牛乳 1000ml 238*
2コ X 単98
もやし 196*
値引 -30
レジ袋 3
合計 ¥407
お預り ¥1,000
お釣 ¥593`;

test('レシートC：数量の行・値引き', () => {
  const r = parseReceipt(C, { today: '2026-12-08' });
  assert.equal(r.store, 'スーパーマルエツ');
  assert.equal(r.total, 407);
  assert.deepEqual(r.items, [{ name: '牛乳 1000ml', price: 238 }, { name: 'もやし', price: 166 }, { name: 'レジ袋', price: 3 }]);
});

const D = `スターバックス コーヒー 渋谷店
2026/12/05 08:12
ドリップコーヒー Short 350円
スコーン 290円
合計 640円
お預り 1,000円
お釣り 360円`;

test('レシートD：円で終わる', () => {
  const r = parseReceipt(D, { today: '2026-12-08' });
  assert.equal(r.store, 'スターバックス コーヒー 渋谷店');
  assert.equal(r.total, 640);
  assert.deepEqual(r.items.map((x) => x.price), [350, 290]);
});

const E = `ファミリーマート
新宿三丁目店
東京都新宿区新宿3-1-1
TEL 03-0000-0000
領収書
2026年12月3日(水) 08:01
レジ1 責No.001
ファミチキ
ブレンドコーヒーM
※印は軽減税率対象商品
合計
(8%対象
(10%対象
交通系IC支払
¥200※
¥180
¥380
¥200)
¥180)
¥380`;

test('レシートE：列が分かれて、数がずれる', () => {
  const r = parseReceipt(E, { today: '2026-12-08' });
  assert.equal(r.store, 'ファミリーマート');
  assert.equal(r.date, '2026-12-03');
  assert.equal(r.total, 380);
  assert.deepEqual(r.items, [{ name: 'ファミチキ', price: 200 }, { name: 'ブレンドコーヒーM', price: 180 }]);
});

test('レシート：合計だけ読めたとき', () => {
  const r = parseReceipt('ドトール\n合計 ¥450', { today: '2026-12-08' });
  assert.equal(r.total, 450);
  assert.equal(r.items.length, 0);
});
test('レシート：合計が合わないと注意', () => {
  const r = parseReceipt('なにか店\nパン ¥150\n合計 ¥400', { today: '2026-12-08' });
  assert.equal(r.total, 400);
  assert.equal(r.warnings.length, 1);
});
test('レシート：ポイントで払った分', () => {
  const r = parseReceipt('ローソン\n2026年12月9日\nからあげクン ¥238\nお茶 ¥150\n合計 ¥388\nポイント利用 -100\nPayPay ¥288', { today: '2026-12-09' });
  assert.equal(r.points, 100);
  assert.equal(r.total, 288);
  assert.deepEqual(r.items.map((x) => x.price), [238, 150, -100]);
  assert.equal(r.items.at(-1).name, 'ポイントで払った分');
  // ためたポイントの行は関係ない
  assert.equal(parseReceipt('ローソン\nお茶 ¥150\n合計 ¥150\n今回ポイント 1P', { today: '2026-12-09' }).points, undefined);
});
test('レシート：空', () => {
  const r = parseReceipt('', {});
  assert.equal(r.items.length, 0);
  assert.equal(r.total, null);
});

// ---- カテゴリ ----
test('カテゴリを当てる', () => {
  assert.equal(guessCategory('サントリー 天然水', 'セブン-イレブン'), 'drink');
  assert.equal(guessCategory('おにぎり 紅しゃけ', ''), 'food');
  assert.equal(guessCategory('ブラックサンダー', ''), 'snack');
  assert.equal(guessCategory('からあげクン レギュラー', 'ローソン'), 'food');
  assert.equal(guessCategory('飲み会', ''), 'alcohol');
  assert.equal(guessCategory('本', ''), 'study');
  assert.notEqual(guessCategory('お茶 2本', ''), 'study');
  assert.equal(guessCategory('L 午後の紅茶 ミルクティー', ''), 'drink');
  assert.equal(guessCategory('スコーン', 'スターバックス コーヒー'), 'drink');
  assert.equal(guessCategory('メロンパン', ''), 'food');
  assert.equal(guessCategory('パンツ', ''), 'fashion');
  assert.equal(guessCategory('生ビール', '鳥貴族'), 'alcohol');
  assert.equal(guessCategory('謎の品', ''), 'other');
});
test('直したカテゴリを覚える', () => {
  const l = learn({}, { store: 'セブン-イレブン', items: [{ name: 'ﾌﾞﾗｯｸｻﾝﾀﾞｰ', price: 40, cat: 'food' }] });
  assert.equal(guessCategory('ブラックサンダー', '', l), 'food');
  assert.equal(guessCategory('謎の品', 'セブン-イレブン', l), 'food');
});

// ---- クレジットカード ----
test('カード：使ったときに予算から引き、口座からの引き落としは予算に入れない', () => {
  const es = [
    ...entries,
    { id: 'b0', type: 'income', date: '2026-12-01', amount: 200000, acct: 'bank', source: 'start', memo: 'はじめの残高' },
    { id: 'c1', type: 'expense', date: '2026-12-02', amount: 5000, cat: 'hobby', acct: 'card' },
    { id: 'c2', type: 'transfer', date: '2026-12-03', amount: 2000, from: 'card', to: 'paypay' }, // PayPayカードからチャージ
  ];
  const s = summarize(es, settings, periodOf('2026-12-08', 25), '2026-12-08');
  assert.equal(s.spent, 1500 + 5000);
  assert.equal(s.moveIn, 0);
  const b = balances(es, settings, '2026-12-08');
  assert.equal(b.by.card, -7000);
  assert.equal(b.by.paypay, 2000);
  assert.equal(b.pocket, s.remaining); // 引き落とし前は、お小遣い 計（カードの未払いをふくむ）＝ 今の残り
  // 口座から引き落とし
  const es2 = [...es, { id: 'c3', type: 'transfer', date: '2026-12-05', amount: 7000, from: 'bank', to: 'card' }];
  const s2 = summarize(es2, settings, periodOf('2026-12-08', 25), '2026-12-08');
  const b2 = balances(es2, settings, '2026-12-08');
  assert.equal(s2.remaining, s.remaining);
  assert.equal(b2.by.card, 0);
  assert.equal(b2.by.bank, 200000 - 7000);
  assert.equal(b2.pocket - s2.remaining, 7000);
  assert.equal(b2.total, b.total);
  // 現金でカード代を払ったときは、お小遣い 計＝今の残りのまま
  const es3 = [...es, { id: 'c4', type: 'transfer', date: '2026-12-05', amount: 7000, from: 'wallet', to: 'card' }];
  const s3 = summarize(es3, settings, periodOf('2026-12-08', 25), '2026-12-08');
  assert.equal(balances(es3, settings, '2026-12-08').pocket, s3.remaining);
  assert.equal(s3.remaining, s.remaining);
});

// ---- PayPay の取引履歴 ----
const PP = `0:32
取引履歴
すべて
PayPay残高
PayPayカード
2026年8月
PayPayポイント
7pt
2026年8月30日 20時20分
付与完了
ザ めしや
1,562円
ザめしや 平城京
2026年8月30日 20時20分
残高
支払い完了
PayPayポイント
7pt
2026年8月30日 17時36分
付与完了
近畿日本鉄道 インターネット
1,540円
予約・発売サービス
2026年8月30日 17時36分
残高
支払い完了
PayPayポイント
7pt
2026年8月29日 17時31分
付与完了`;
const ppWant = (r) => {
  assert.equal(r.points, 3);
  assert.deepEqual(r.items.map((x) => [x.kind, x.date, x.time, x.store, x.amount, x.card]), [
    ['pay', '2026-08-30', '20:20', 'ザ めしや', 1562, false],
    ['pay', '2026-08-30', '17:36', '近畿日本鉄道 インターネット', 1540, false],
  ]);
};
test('PayPay：1行ずつ読んだとき', () => {
  assert.ok(looksLikePayPay(PP));
  ppWant(parsePayPay(PP));
});
test('PayPay：店名と金額が同じ行・空白のちがい', () => {
  const t = PP.replace('ザ めしや\n1,562円', 'ザ めしや 1,562円').replace('近畿日本鉄道 インターネット\n1,540円', '近畿日本鉄道 インターネット 1,540 円').replace(/7pt/g, '7 pt').replace(/日 /g, '日');
  ppWant(parsePayPay(t));
});
test('PayPay：右の列が最後にまとめて出たとき', () => {
  const t = PP.split('\n').filter((l) => !/円$|pt$/.test(l)).join('\n') + '\n7pt\n1,562円\n7pt\n1,540円\n7pt';
  ppWant(parsePayPay(t));
});
test('PayPay：金額が日時より後ろにずれたとき', () => {
  const t = PP.replace('ザ めしや\n1,562円\nザめしや 平城京\n2026年8月30日 20時20分\n残高\n支払い完了', 'ザ めしや\nザめしや 平城京\n2026年8月30日 20時20分\n残高\n支払い完了\n1,562円');
  ppWant(parsePayPay(t));
});
test('PayPay：カード払い・チャージ・受け取り・取り消し', () => {
  const r = parsePayPay(`ローソン
680円
2026年9月1日 8時05分
PayPayカード
支払い完了
チャージ
3,000円
PayPay銀行
2026年9月2日 12時00分
チャージ完了
山田 太郎
1,200円
2026年9月3日 21時10分
受け取り完了
セブン-イレブン
300円
2026年9月4日 9時00分
残高
取り消し済み`);
  assert.deepEqual(r.items.map((x) => [x.kind, x.store, x.amount, x.card]), [
    ['pay', 'ローソン', 680, true],
    ['charge', 'PayPay銀行', 3000, false],
    ['income', '山田 太郎', 1200, false],
  ]);
});
test('PayPay：レシートは PayPay の履歴とまちがえない', () => {
  assert.equal(looksLikePayPay('ローソン\n2026年12月9日 12:30\nおにぎり ¥160\n合計 ¥160\nPayPay ¥160'), false);
});

// ---- カードの明細 ----
const CC = `QP マクドナルドハンナホウライテ
2026/11/29 1回払い
¥1,110
QP セブン-イレブン
2026/11/28 1回払い
¥ 898
QP エネオス エスエス
i
2026/11/26 1回払い
¥7,024
ANTHROPIC* CLAUDE SU利用国USA
2026/11/25 1回払い
¥3,636
QP セブン-イレブン
2026/11/25 1回払い
¥790
楽天トラベル高速バス・バスツア
708966
2026/11/25 1回払い
¥11,000
金額調整あり`;
const ccWant = (r) =>
  assert.deepEqual(r.items.map((x) => [x.kind, x.date, x.store, x.amount]), [
    ['pay', '2026-11-29', 'マクドナルドハンナホウライテ', 1110],
    ['pay', '2026-11-28', 'セブン-イレブン', 898],
    ['pay', '2026-11-26', 'エネオス エスエス', 7024],
    ['pay', '2026-11-25', 'ANTHROPIC* CLAUDE SU', 3636],
    ['pay', '2026-11-25', 'セブン-イレブン', 790],
    ['pay', '2026-11-25', '楽天トラベル高速バス・バスツア', 11000],
  ]);
const ccLines = CC.split('\n');
test('カード明細：1行ずつ読んだとき', () => {
  assert.ok(looksLikeCardHistory(CC, '2026-12-09'));
  assert.equal(looksLikePayPay(CC), false);
  ccWant(parseCardHistory(CC, { today: '2026-12-09' }));
});
test('カード明細：金額が日付の前・同じ行', () => {
  ccWant(parseCardHistory(CC.replace(/(\n2026\/11\/\d+ 1回払い)\n(¥ ?[\d,]+)/g, '\n$2$1'), { today: '2026-12-09' }));
  ccWant(parseCardHistory(CC.replace(/(2026\/11\/\d+ 1回払い)\n(¥ ?[\d,]+)/g, '$1 $2'), { today: '2026-12-09' }));
});
test('カード明細：金額が最後にまとめて', () => {
  const t = ccLines.filter((l) => !/^¥/.test(l)).join('\n') + '\n' + ccLines.filter((l) => /^¥/.test(l)).join('\n');
  ccWant(parseCardHistory(t, { today: '2026-12-09' }));
});
test('カード明細：上の見出し・返品・年なしの日付', () => {
  const r = parseCardHistory(`ご利用明細\n2026年12月お支払い分\n¥23,458\n${CC}\nユニクロ\n2026/11/24 1回払い\n-¥1,990`, { today: '2026-12-09' });
  assert.equal(r.items.length, 7);
  assert.deepEqual(r.items[0].amount, 1110);
  assert.deepEqual([r.items[6].kind, r.items[6].store, r.items[6].amount], ['refund', 'ユニクロ', 1990]);
  const y = parseCardHistory('ローソン\n12/30 1回払い\n¥500\nスタバ\n1/2\n¥600', { today: '2027-01-05' });
  assert.deepEqual(y.items.map((x) => x.date), ['2026-12-30', '2027-01-02']);
});
test('カード明細：店の名前をきれいに', () => {
  assert.equal(cleanCardStore('QP セブン-イレブン'), 'セブン-イレブン');
  assert.equal(cleanCardStore('iD ローソン'), 'ローソン');
  assert.equal(cleanCardStore('ANTHROPIC* CLAUDE SU利用国USA'), 'ANTHROPIC* CLAUDE SU');
  assert.equal(cleanCardStore('楽天トラベル高速バス・バスツア 708966'), '楽天トラベル高速バス・バスツア');
  assert.equal(guessCategory('エネオス エスエス', 'エネオス エスエス', {}), 'transport');
});
test('カード明細：レシートとまちがえない', () => {
  const receipts = [
    'セブン-イレブン\n2026年12月9日(水) 12:30\nおにぎり ¥160\nお茶 ¥150\n小計 ¥310\n合計 ¥310\nお預り ¥1,000\nお釣 ¥690',
    'ENEOS\n2026/11/26 10:11\nレギュラー 40.2L\n¥7,024\nクレジット 1回払い\n領収書',
    'カフェ\n2026/12/01\nラテ 500円\n合計 500円\n有効期限 2027/12/01',
  ];
  for (const t of receipts) assert.equal(looksLikeCardHistory(t, '2026-12-09'), false, t.split('\n')[0]);
});

console.log(`\n${pass} 件 OK${fail ? ` / ${fail} 件 NG` : ''}`);
process.exit(fail ? 1 : 0);
