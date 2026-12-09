// クレジットカードのアプリの「ご利用明細」（スクリーンショット）から読んだ文字を、記録の候補にする
//
// 1 件はおおよそ次の形：
//   店の名前「QP セブン-イレブン」（右に予約番号などがつくことも）
//   利用日「2026/11/28 1回払い」／金額「¥898」（日付の行と同じ行になることも、前になることも）
//   「金額調整あり」などのしるし
// 利用日の行を目印に区切る。店の名前は、その前にある名前らしい行のうち最後のもの（上のほうの見出しをよけるため）。
// 金額は 日付の行 → 日付の後ろ → 名前の後ろ の順に探し、なければ残った金額を上から順に当てはめる。

import { normalizeLines } from './receipt.js';

const DATE_FULL = /(20\d{2})\s*[/.年-]\s*(\d{1,2})\s*[/.月-]\s*(\d{1,2})\s*日?/;
const DATE_MD = /^(\d{1,2})\s*(?:\/|月)\s*(\d{1,2})\s*日?(?![\d:])/;
const AMOUNT = /([-−]?)\s*[¥￥]\s*([-−]?)\s*(\d{1,3}(?:,\d{3})+|\d{1,8})(?![\d,])|([-−]?)(\d{1,3}(?:,\d{3})+|\d{1,8})\s*円/;
const PAYWAY = /(\d+\s*回払い?|リボ(払い)?|分割(払い)?|ボーナス(一括|払い)?|2回払い)/g;
const BADGE = /^(金額調整あり|調整あり|確定|未確定|速報|速報分|確定分|取消|取り消し|返品|ご利用分|利用日|ご利用日|ご利用先|利用者|本人|家族|明細|ご利用明細|i|ⓘ|!|！|>|›)$/;
const RECEIPT = /(小計|お預|お釣|釣銭|領収|税込|内税|外税|消費税|対象|点数|レジ)/;

const pad = (n) => String(n).padStart(2, '0');
const hasLetters = (s) => (s.match(/[A-Za-z぀-ヿ㐀-鿿]/g) || []).length >= 2;

function dateOf(line, today) {
  let m = line.match(DATE_FULL);
  if (m) return { date: `${m[1]}-${pad(m[2])}-${pad(m[3])}`, rest: line.replace(DATE_FULL, ' ') };
  m = line.match(DATE_MD);
  if (!m || +m[1] < 1 || +m[1] > 12 || +m[2] < 1 || +m[2] > 31) return null;
  // 年がないとき：今日より後になるなら去年
  let y = +today.slice(0, 4);
  if (`${y}-${pad(m[1])}-${pad(m[2])}` > today) y -= 1;
  return { date: `${y}-${pad(m[1])}-${pad(m[2])}`, rest: line.replace(DATE_MD, ' ') };
}

function amountOf(s) {
  const m = s.match(AMOUNT);
  if (!m) return null;
  const neg = !!(m[1] || m[2] || m[4]);
  const n = parseInt((m[3] || m[5]).replace(/,/g, ''), 10);
  if (!Number.isInteger(n) || n <= 0) return null;
  return { amount: n, neg, rest: s.replace(AMOUNT, ' ').trim() };
}

// 店の名前をきれいにする（QUICPay・iD の印、利用国、予約番号などをとる）
export function cleanCardStore(s) {
  return String(s || '')
    .replace(PAYWAY, ' ')
    .replace(/^(QP|ＱＰ|iD|ID|Visa\s*タッチ|VISA\s*タッチ|タッチ決済|Apple\s*Pay)\s+/i, '')
    .replace(/\s*(\/\s*)?利用国\s*[A-Z]{2,3}\s*$/, '')
    .replace(/\s+\d{4,}\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 40);
}

// 利用日の行（時刻つき・有効期限などはのぞく）
const isAnchor = (l, today) => !!dateOf(l, today) && !/\d{1,2}:\d{2}/.test(l) && !/期限|有効|発行|まで|迄/.test(l);

const isName = (l) => hasLetters(l.replace(PAYWAY, '')) && !BADGE.test(l) && !/^利用国/.test(l);

// カードの明細らしいか（利用日が 2 つ以上。レシートの言葉があるときは 3 つ以上）
export function looksLikeCardHistory(text, today = '2100-01-01') {
  const lines = normalizeLines(text);
  const dates = lines.filter((l) => isAnchor(l, today)).length;
  const pays = lines.filter((l) => /回払い|リボ|分割/.test(l)).length;
  // レシートの言葉・「品名 ¥160」のような行が 2 つ以上 → レシートかも
  const itemLines = lines.filter((l) => !dateOf(l, today) && amountOf(l) && hasLetters(amountOf(l).rest)).length;
  const receipt = lines.some((l) => RECEIPT.test(l)) || itemLines >= 2;
  if (receipt) return dates >= 3;
  return dates >= 2 || (dates === 1 && pays >= 1);
}

// 戻り値：{ items: [{ kind: 'pay' | 'refund' | 'charge', date, time: '', store, amount }] }
export function parseCardHistory(text, { today } = {}) {
  const lines = normalizeLines(text);
  const t = today || '2100-01-01';
  const at = [];
  lines.forEach((l, i) => isAnchor(l, t) && at.push(i));
  if (!at.length) return null;

  const items = [];
  const orphans = [];
  let from = 0;
  for (let k = 0; k < at.length; k++) {
    const i = at[k];
    const next = k + 1 < at.length ? at[k + 1] : lines.length;
    const d = dateOf(lines[i], t);
    const it = { kind: 'pay', date: d.date, time: '', store: '', amount: null, neg: false, src: '' };
    const take = (a, src) => {
      if (!a) return false;
      if (it.amount == null) Object.assign(it, { amount: a.amount, neg: a.neg, src });
      else orphans.push(a.amount);
      return true;
    };

    // 日付の行（「2026/11/29 1回払い ¥1,110」のように金額が同じ行のことも）
    take(amountOf(d.rest), 'date');
    // 後ろ：金額・しるしの行が続くあいだ
    let end = i + 1;
    while (end < next && !isName(lines[end])) {
      if (!it.amount) take(amountOf(lines[end]), 'post');
      else if (amountOf(lines[end])) break; // 次の件の金額（名前より先に読まれたとき）
      end++;
    }
    // 前：名前と金額
    const pre = lines.slice(from, i);
    let last = -1;
    pre.forEach((l, j) => {
      if (isName(l.replace(AMOUNT, ' '))) last = j;
    });
    if (last >= 0) it.store = cleanCardStore(pre[last].replace(AMOUNT, ' '));
    const prev = items[items.length - 1];
    pre.forEach((l, j) => {
      const a = amountOf(l);
      if (!a) return;
      if (j < last) {
        // 名前より前の金額は、金額のなかった前の件のもの（上の見出しの合計などは捨てる）
        if (prev && prev.amount == null) Object.assign(prev, { amount: a.amount, neg: a.neg });
      } else if (it.amount == null) Object.assign(it, { amount: a.amount, neg: a.neg });
    });
    if (it.neg || /取消|取り消し|返品|返金/.test(`${lines.slice(i, end).join(' ')}`)) it.kind = 'refund';
    if (/チャージ/.test(it.store)) it.kind = 'charge';
    items.push(it);
    from = end;
  }
  for (const l of lines.slice(from)) {
    const a = amountOf(l);
    if (a) orphans.push(a.amount);
  }
  // 右の列（金額）が最後にまとめて読まれたとき：最後の件が取った金額は、その列の先頭
  const missing = items.filter((x) => x.amount == null);
  const lastIt = items[items.length - 1];
  if (missing.length && lastIt.src === 'post' && orphans.length >= missing.length) {
    orphans.unshift(lastIt.amount);
    lastIt.amount = null;
  }
  for (const it of items) {
    if (it.amount != null) continue;
    if (!orphans.length) break;
    it.amount = orphans.shift();
  }
  return {
    items: items.filter((x) => x.amount != null).map(({ neg, src, ...x }) => x),
  };
}
