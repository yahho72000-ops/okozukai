// PayPay の「取引履歴」の画面（スクリーンショット）から読んだ文字を、記録の候補にする
//
// 1 件はおおよそ次の形で、「2026年8月30日 20時20分」の行がかならず 1 つある：
//   店の名前（2 行になることも）／金額「1,562円」（ポイントは「7pt」）／支店名
//   日時／払い方「残高」「PayPayカード」など／「支払い完了」「付与完了」など
// 文字の読み取りでは、金額が店の名前と同じ行になったり、右の列だけ最後にまとめて出たりするので、
// 日時の行を目印に区切り、金額が見つからなければ残った金額を上から順に当てはめる。

import { normalizeLines } from './receipt.js';

const DT = /(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*時\s*(\d{1,2})\s*分/;
const YEN = /^(?:(.*?[^\d,\s+\-−¥￥])\s*)?([+\-−]?\s*[¥￥]?\s*(?:\d{1,3}(?:,\d{3})+|\d{1,9}))\s*円$/;
const PT = /^[+]?\s*\d[\d,]*\s*(?:pt|PT|Pt|P|ポイント)$/;
const STATUS = /^(支払い|支払|付与|獲得|チャージ|送金|送った|受け取り|受取|受け取った|返金|取り消し|取消|キャンセル|出金|入金)\s*(完了|済み|済|しました)?$/;
const METHOD = /^(残高|PayPay\s*残高|PayPay\s*マネー(ライト)?|マネー(ライト)?|ポイント|PayPay\s*カード.*|クレジット(カード)?|.*あと払い|銀行口座|ATM|PayPay\s*ポイント運用)$/;
const NOISE = /^(取引履歴|すべて|PayPay\s*残高|PayPay\s*カード|PayPay\s*ポイント|PayPay\s*マネー|絞り込み|検索|\d{4}\s*年\s*\d{1,2}\s*月|\d{1,2}:\d{2}|[\d%]{1,4}|LTE|4G|5G|Wi-?Fi|く|<|‹)$/;

// PayPay の履歴らしいか（日時の行と「〜完了」の行があるか）
export function looksLikePayPay(text) {
  const lines = normalizeLines(text);
  const dts = lines.filter((l) => DT.test(l)).length;
  const st = lines.filter((l) => STATUS.test(l)).length;
  return dts >= 1 && (st >= 1 || lines.some((l) => /取引履歴/.test(l)));
}

const yenOf = (s) => {
  const m = s.match(YEN);
  if (!m) return null;
  const n = parseInt(m[2].replace(/[^\d]/g, ''), 10);
  return Number.isInteger(n) && n > 0 && n < 10_000_000 ? { amount: n, rest: (m[1] || '').trim() } : null;
};

const pad = (n) => String(n).padStart(2, '0');

// 戻り値：{ items: [{ kind, date, time, store, amount, method, status }], points: 付与の件数 }
// kind：pay（払った）／ charge（チャージ）／ income（受け取り・返金）／ skip（ポイント・取り消しなど）
export function parsePayPay(text) {
  const lines = normalizeLines(text);
  const at = [];
  lines.forEach((l, i) => DT.test(l) && at.push(i));
  if (!at.length) return null;

  // 日時の行ごとに、前（名前・金額）と後ろ（払い方・状態）を集める
  const blocks = [];
  let from = 0;
  for (let k = 0; k < at.length; k++) {
    const i = at[k];
    const next = k + 1 < at.length ? at[k + 1] : lines.length;
    // 後ろ：状態の行まで（なければ、払い方・金額の行が続くあいだ）
    let end = i + 1;
    let stat = -1;
    for (let j = i + 1; j < next; j++) {
      if (STATUS.test(lines[j])) {
        stat = j;
        break;
      }
    }
    if (stat >= 0) end = stat + 1;
    else while (end < next && (METHOD.test(lines[end]) || yenOf(lines[end]) || PT.test(lines[end]))) end++;
    blocks.push({ pre: lines.slice(from, i), dt: lines[i], post: lines.slice(i + 1, end) });
    from = end;
  }
  const tail = lines.slice(from);

  const items = [];
  const orphans = []; // どの件にも入らなかった金額（右の列が最後にまとめて出たとき）
  for (const b of blocks) {
    const m = b.dt.match(DT);
    const date = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    const time = `${pad(m[4])}:${pad(m[5])}`;
    const it = { kind: 'pay', date, time, store: '', names: [], amount: null, points: false, method: '', status: '' };
    // 名前・金額は日時より前、払い方・状態は後ろにある（前にある「PayPay残高」などは上の絞り込みボタン）
    const before = b.dt.replace(DT, '').trim(); // 日時と同じ行に、前の文字がついていることも
    const amountOf = (l) => {
      if (PT.test(l)) {
        if (it.amount == null) it.points = true;
        return true;
      }
      const y = yenOf(l);
      if (!y) return false;
      if (it.amount == null) it.amount = y.amount;
      else orphans.push(y.amount);
      if (y.rest && !NOISE.test(y.rest)) it.names.push(y.rest);
      return true;
    };
    const prev = items[items.length - 1];
    for (const l of [...b.pre, ...(before ? [before] : [])]) {
      // 名前より前の金額は、金額のなかった前の件のもの（金額の行が少し下にずれて読まれたとき）
      const y0 = !it.names.length && prev && prev.amount == null && prev.kind !== 'points' && !prev.points ? yenOf(l) : null;
      if (y0 && !y0.rest) {
        prev.amount = y0.amount;
        continue;
      }
      if (amountOf(l)) continue;
      if (/^PayPay\s*ポイント$/.test(l)) {
        it.names.push(l);
        continue;
      }
      if (STATUS.test(l) || METHOD.test(l) || NOISE.test(l) || /^\d+$/.test(l)) continue;
      it.names.push(l);
    }
    for (const l of b.post) {
      if (STATUS.test(l)) it.status = l;
      else if (METHOD.test(l)) it.method = it.method ? `${it.method}・${l}` : l;
      else amountOf(l);
    }
    it.store = (it.names[0] || '').slice(0, 40);
    const st = it.status;
    if (/付与|獲得/.test(st) || (it.points && it.amount == null) || /^PayPay\s*ポイント$/.test(it.store)) it.kind = 'points';
    else if (/取り消し|取消|キャンセル/.test(st)) it.kind = 'skip';
    else if (/チャージ|入金/.test(st) || /チャージ/.test(it.store)) it.kind = 'charge';
    else if (/受け取|受取|返金/.test(st)) it.kind = 'income';
    else if (/出金/.test(st)) it.kind = 'skip';
    else if (/送金|送った/.test(st)) it.kind = 'pay';
    items.push(it);
  }
  for (const l of tail) {
    const y = yenOf(l);
    if (y) orphans.push(y.amount);
  }
  // 金額のない件に、残った金額を上から順に
  for (const it of items) {
    if (it.amount != null || it.kind === 'points') continue;
    if (!orphans.length) break;
    it.amount = orphans.shift();
  }

  const points = items.filter((x) => x.kind === 'points').length;
  return {
    items: items
      .filter((x) => x.kind !== 'points' && x.kind !== 'skip' && x.amount != null)
      .map(({ names, points: _p, ...x }) => ({ ...x, card: /カード|クレジット|あと払い/.test(x.method) })),
    points,
  };
}
