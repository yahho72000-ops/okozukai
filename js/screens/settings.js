// 設定・最初の設定・ショートカットの作り方

import { state, saveSettings, putEntry, exportData, importData, wipe, saveLearned, runFixed, newSettings, applyRegistries, DEFAULT_SHORTCUT, DEFAULT_PHOTO_SHORTCUT } from '../store.js';
import {
  periodOf, nextPeriod, allowanceFor, summarize, adjustEntry, accounts, acctName, KINDS, DEFAULT_ACCOUNTS, CATS, PICKABLE, catName, isPocket, validFixed,
} from '../model.js';
import { esc, yen, toInt, todayYmd, md, uid } from '../util.js';
import { toast, ask, openSheet, closeSheet, sheetEl, icon } from '../ui.js';
import { hdr, catGrid, acctSeg, markSeg } from './common.js';
import { VERSION } from '../version.js';

const paydayOptions = (sel) =>
  [...Array(28)].map((_, i) => `<option value="${i + 1}" ${sel === i + 1 ? 'selected' : ''}>毎月 ${i + 1} 日</option>`).join('') +
  `<option value="31" ${sel >= 29 ? 'selected' : ''}>毎月 月末</option>`;

const seg = (name, items, sel) =>
  `<div class="seg" role="radiogroup">${items
    .map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === sel}" class="${v === sel ? 'on' : ''}" data-act="setSeg" data-name="${name}" data-v="${v}">${esc(l)}</button>`)
    .join('')}</div>`;

// ---- 最初の設定 ----

let setupForm = { carryover: 'yes' };

export function renderSetup() {
  return `
  <div class="brand-hdr"><div class="brand">FINVAULT</div><div class="muted small">レシートを撮るだけ。サボっても取り戻せる。</div></div>
  <section class="card stack">
    <label class="field"><span class="lbl">毎月のお小遣い</span><input id="s-amount" class="amount-in" type="text" inputmode="numeric" placeholder="30000" autocomplete="off"></label>
    <label class="field"><span class="lbl">もらう日</span><select id="s-payday">${paydayOptions(25)}</select></label>
    <div class="field"><span class="lbl">余ったお小遣いは</span>${seg('carryover', [['yes', '次の期間に繰り越す'], ['no', '貯金に回す']], setupForm.carryover)}</div>
    <div class="sec"><span>今のお金（わからなければ空でOK）</span></div>
    ${DEFAULT_ACCOUNTS.filter((a) => a.kind !== 'card').map((a) => `<label class="field"><span class="lbl">${esc(a.name)}${a.kind === 'pocket' ? '<span class="muted tiny">（お小遣い）</span>' : ''}</span><input id="s-${a.id}" class="amount-in" type="text" inputmode="numeric" placeholder="空でOK" autocomplete="off"></label>`).join('')}
    <div class="muted small">名前（口座1 など）は、あとで設定から変えられます。</div>
    <div class="err" id="s-err"></div>
    <button type="button" class="btn" data-act="finishSetup">はじめる</button>
  </section>
  <div class="hint">データはこの iPhone の中にだけ保存されます。ネットには送りません。</div>`;
}

// ---- 設定 ----

export function renderSettings() {
  const st = state.settings;
  const today = todayYmd();
  const p = periodOf(today, st.payday);
  const nowAmt = allowanceFor(st, p);
  const nextAmt = allowanceFor(st, nextPeriod(p, st.payday));
  return `
  <header class="top"><div class="app-name">設定</div></header>

  <div class="sec"><span>お小遣い</span></div>
  <section class="card stack">
    <label class="field"><span class="lbl">毎月のお小遣い</span><input id="st-amount" class="amount-in" type="text" inputmode="numeric" value="${nextAmt}" autocomplete="off"></label>
    <div class="field"><span class="lbl">変えるときは、いつから？</span>${seg('from', [['now', `今の期間から（${md(p.start)}〜）`], ['next', '次の期間から']], settingsFrom)}</div>
    ${nowAmt !== nextAmt ? `<div class="muted small">今の期間は ${yen(nowAmt)}、次の期間から ${yen(nextAmt)} です。</div>` : ''}
    <label class="field"><span class="lbl">もらう日</span><select id="st-payday">${paydayOptions(st.payday)}</select></label>
    <div class="err" id="st-err"></div>
    <button type="button" class="btn3" data-act="saveAllowance">お小遣いの設定を保存</button>
    <div class="field"><span class="lbl">余ったお小遣いは</span>${seg('carry', [['yes', '次の期間に繰り越す'], ['no', '貯金に回す']], st.carryover ? 'yes' : 'no')}</div>
    <div class="muted small">「貯金に回す」にすると、期間が終わったときにホームで余りを貯金に回すか聞きます。回さなかった分は繰り越します。</div>
  </section>

  <div class="sec"><span>お金の置き場所</span><button type="button" class="linkbtn" data-act="acctNew">＋ 足す</button></div>
  <div class="list">${accounts()
    .map((a) => `<button type="button" class="erow" data-act="acctEdit" data-id="${esc(a.id)}"><span class="erow-main"><span class="erow-t">${esc(a.name)}</span><span class="erow-s">${esc(KINDS[a.kind])}${a.id === 'wallet' ? '・毎月のお小遣いはここに入ります' : ''}</span></span>${icon('chevR')}</button>`)
    .join('')}</div>
  <div class="muted small">「お小遣い」の置き場所（現金・電子マネー）の出入りだけを、予算やグラフで数えます。</div>

  <div class="sec"><span>毎月の支払い</span><button type="button" class="linkbtn" data-act="fixedNew">＋ 足す</button></div>
  ${(st.fixed || []).length
    ? `<div class="list">${st.fixed
      .map((f) => `<button type="button" class="erow" data-act="fixedEdit" data-id="${esc(f.id)}"><span class="erow-main"><span class="erow-t">${esc(f.name)}</span><span class="erow-s">毎月${f.day >= 29 ? '月末' : `${f.day}日`}・${esc(catName(f.cat))}・${esc(acctName(f.acct))}</span></span><span class="erow-amt">${yen(f.amount)}</span></button>`)
      .join('')}</div>`
    : '<div class="hint">サブスクやスマホ代など、毎月決まって出ていくお金を入れておくと、その日になったら自動で記録します。</div>'}

  <div class="sec"><span>カテゴリ</span></div>
  <section class="card stack">
    <div class="muted small">最初からあるカテゴリに、自分のカテゴリを足せます。</div>
    ${CATS.filter((c) => c.custom).length ? `<div class="chips">${CATS.filter((c) => c.custom).map((c) => `<span class="chip">${esc(c.name)}<button type="button" data-act="catDel" data-id="${esc(c.id)}" aria-label="${esc(c.name)}を消す">${icon('x')}</button></span>`).join('')}</div>` : ''}
    <div class="row-add"><input id="st-cat" type="text" maxlength="12" placeholder="例：ゲーム" autocomplete="off"><button type="button" class="btn3" data-act="catAdd">足す</button></div>
    <div class="err" id="cat-err"></div>
  </section>

  <div class="sec"><span>レシート</span></div>
  <section class="card stack">
    <label class="field"><span class="lbl">レシートを撮るショートカットの名前</span><input id="st-sc" type="text" value="${esc(st.shortcutName || DEFAULT_SHORTCUT)}" maxlength="40" autocomplete="off"></label>
    <label class="field"><span class="lbl">スクショを読むショートカットの名前（PayPay・カードの履歴）</span><input id="st-psc" type="text" value="${esc(st.photoShortcutName || DEFAULT_PHOTO_SHORTCUT)}" maxlength="40" autocomplete="off"></label>
    <div class="grid2"><button type="button" class="btn3" data-act="saveShortcut">名前を保存</button><button type="button" class="btn3" data-act="goHelp">作り方を見る</button></div>
    <div class="field"><span class="lbl">読み取ったあと</span>${seg('quick', [['yes', '合計が合えばすぐ保存'], ['no', '毎回確かめる']], st.receiptQuick === false ? 'no' : 'yes')}</div>
    <div class="muted small">すぐ保存しても、記録したあとに出る「直す」や履歴から直せます。合計が合わないときは、いつも確かめる画面が出ます。</div>
  </section>

  <div class="sec"><span>通知</span></div>
  <section class="card stack">
    <div class="muted small">毎晩「今日の分を記録しよう」と知らせることができます。iPhone のショートカットで1回だけ設定します（無料）。</div>
    <button type="button" class="btn3" data-act="goHelpNotice">${icon('bell')}<span>設定のしかたを見る</span></button>
  </section>

  <div class="sec"><span>見た目</span></div>
  ${seg('theme', [['dark', '黒'], ['light', '白'], ['auto', 'iPhone に合わせる']], st.theme || 'dark')}

  <div class="sec"><span>バックアップ</span></div>
  <section class="card stack">
    <div class="muted small">データはこの iPhone の中だけにあります。機種変更や、もしものときのために、ときどき書き出して「ファイル」アプリに保存しておくと安心です。${st.lastBackup ? `<br>前回：${esc(st.lastBackup)}` : ''}</div>
    <div class="grid2"><button type="button" class="btn3" data-act="exportBackup">書き出す</button><button type="button" class="btn3" data-act="importBackup">読み込む</button></div>
    <input id="st-file" type="file" accept="application/json,.json" class="hidden">
  </section>

  <div class="sec"><span>データ</span></div>
  <section class="card stack">
    <button type="button" class="btn2" data-act="forgetLearned">覚えたカテゴリを忘れる</button>
    <button type="button" class="danger" data-act="wipeAll">すべてのデータを消す</button>
  </section>
  <div class="center muted tiny">FINVAULT ${esc(VERSION)}</div>`;
}

let settingsFrom = 'now';

// ---- ショートカットの作り方 ----

export function renderHelp() {
  const name = state.settings?.shortcutName || DEFAULT_SHORTCUT;
  const photo = state.settings?.photoShortcutName || DEFAULT_PHOTO_SHORTCUT;
  return `
  ${hdr('使い方', 'back')}
  <section class="card stack">
    <div class="card-h"><span>はじめに1回だけ：ショートカットを作る</span></div>
    <div class="muted small">iPhone の中で文字を読み取ります。お金はかからず、ネットにも送りません。</div>
    <ol class="steps">
      <li>「ショートカット」アプリを開いて、右上の <b>＋</b><br><span class="muted small">設定アプリの中にある「ショートカット」とは別物です。ホーム画面を下にスワイプして「ショートカット」で検索すると出てきます（消していたら App Store から無料で入れ直せます）</span></li>
      <li>「アクションを追加」で <b>写真を撮る</b> を検索して追加</li>
      <li>続けて <b>画像からテキストを抽出</b> を追加</li>
      <li>続けて <b>クリップボードにコピー</b> を追加</li>
      <li>上の名前を <b>${esc(name)}</b> にして「完了」</li>
    </ol>
    <div class="muted small">名前が違うと、このアプリから呼び出せません（名前は設定で変えられます）。</div>
  </section>
  <section class="card stack">
    <div class="card-h"><span>毎回の流れ</span></div>
    <ol class="steps">
      <li>このアプリの <b>レシート</b> を押す → カメラが開く</li>
      <li>レシートを撮る（文字がまっすぐ、全体が入るように）</li>
      <li>このアプリに戻って <b>読み取った文字を貼り付ける</b> → 「ペースト」</li>
      <li>合計が合っていれば、そのまま記録されます（合わないときは確かめる画面が出ます）</li>
    </ol>
    <div class="muted small">読み間違いやカテゴリを直すと、次からは同じ品目・同じ店でそのカテゴリを使います。</div>
  </section>
  <section class="card stack">
    <div class="card-h"><span>もっと楽にする（お好みで）</span></div>
    <ul class="steps">
      <li><b>背面タップ</b>：設定 → アクセシビリティ → タッチ → 背面タップ → ダブルタップ → 「${esc(name)}」。iPhone の背中を2回たたくだけで撮影できます。</li>
      <li><b>前に撮った写真</b>：写真アプリでレシートの写真を開き、右下の文字認識ボタン → 文字を長押し → すべてを選択 → コピー。このアプリで「コピーした文字を貼り付ける」。</li>
      <li><b>レシートがないとき</b>：「手で入れる」で金額だけ。メモに品名を書くと、カテゴリを覚えます。</li>
    </ul>
  </section>
  <section class="card stack" id="help-photo">
    <div class="card-h"><span>PayPay・カードの履歴から入れる</span></div>
    <div class="muted small">PayPay の「取引履歴」や、カードのアプリの「ご利用明細」のスクリーンショットから、取引をまとめて記録します。スクショを選ぶショートカットを1つ作っておくと楽です。</div>
    <ol class="steps">
      <li>「ショートカット」アプリで右上の <b>＋</b></li>
      <li>「アクションを追加」で <b>写真を選択</b> を追加し、右の「＞」を開いて <b>複数を選択</b> をオンにする</li>
      <li>続けて <b>画像からテキストを抽出</b> を追加</li>
      <li>続けて <b>テキストを結合</b> を追加し、区切りを <b>改行</b> にする</li>
      <li>続けて <b>クリップボードにコピー</b> を追加</li>
      <li>名前を <b>${esc(photo)}</b> にして「完了」</li>
    </ol>
    <div class="muted small">使うときは「記録する」→「PayPay・カードの履歴から入れる」→「スクショを選んで読み取る」→ スクショを選ぶ → このアプリに戻って「読み取った文字を貼り付ける」。<br>ショートカットを作らなくても、写真アプリでスクショを開いて右下の文字認識ボタン →「すべてをコピー」→「コピーした文字を貼り付ける」でも入れられます。</div>
    <div class="muted small">PayPay は「残高」で払ったものを PayPay、「PayPayカード」で払ったものをカードから払ったことにします。カードの明細はカードから払ったことにします。前に入れたものは「記録ずみ」になるので、同じ画面を何度読んでも二重になりません。レシートなどで記録したものと同じ日・同じ金額のものは、最初からチェックを外しておきます。</div>
  </section>
  <section class="card stack">
    <div class="card-h"><span>クレジットカード</span></div>
    <div class="muted small">カードで払ったときは「どこから払った？」でカードを選びます。使った分はそのときお小遣いから引くので、「今の残り」はすぐ減ります。口座から代金が引き落とされたら、「記録する」→ <b>カードの引き落とし</b> で入れてください（予算は変わりません）。<br>口座から払った分、手元の現金などは「今の残り」より多くなります。</div>
  </section>
  <section class="card stack" id="help-notice">
    <div class="card-h"><span>毎晩の通知（20時など）</span></div>
    <div class="muted small">ショートカットの「オートメーション」で、決まった時刻に通知を出します。1回設定すれば毎日届きます。</div>
    <ol class="steps">
      <li>「ショートカット」アプリを開いて、下の <b>オートメーション</b></li>
      <li>右上の <b>＋</b> →「個人用オートメーションを作成」と出たらそれを押す</li>
      <li><b>時刻</b> を選んで、<b>20:00</b>・<b>毎日</b> にする</li>
      <li><b>すぐに実行</b> を選んで「次へ」（「確認」だと毎回聞かれます）</li>
      <li>「新規の空のショートカット」→「アクションを追加」で <b>通知を表示</b> を検索して追加</li>
      <li>文字を <b>今日の分を FINVAULT に記録しよう</b> などにして「完了」</li>
    </ol>
    <div class="muted small">通知を押すとショートカットアプリが開きます。そのままホーム画面の FINVAULT を開いてください。使わなかった日は、ホームの「今日は使っていない」を押せば、つづけた日数が途切れません。</div>
  </section>
  <section class="card stack">
    <div class="card-h"><span>数日サボったら</span></div>
    <div class="muted small">たまったレシートを1枚ずつ撮ればOK（日付はレシートから読みます）。レシートを捨ててしまったら、「記録する」→「残高合わせ」で今の金額を入れれば、差を「使いみち不明」として記録して元どおりになります。</div>
  </section>`;
}

// ---- 動き ----

const v = (id) => document.getElementById(id)?.value ?? '';
const err = (id, msg) => {
  const el = document.getElementById(id);
  if (el) el.textContent = msg;
};

// ---- 小窓（置き場所・毎月の支払い） ----

let editing = null;
const sheetVal = (sel) => sheetEl()?.querySelector(sel)?.value ?? '';
const sheetErr = (msg) => {
  const el = sheetEl()?.querySelector('.err');
  if (el) el.textContent = msg;
};

const CARD_NOTE = '「カード」は、使った分をそのときお小遣いから引きます。口座からの引き落としは予算に入れません。';

function acctSheet(a) {
  editing = { id: a?.id || null, kind: a?.kind || 'bank' };
  openSheet(`
    <div class="sheet-title">${a ? '置き場所を直す' : '置き場所を足す'}</div>
    <label class="field"><span class="lbl">名前</span><input id="a-name" type="text" maxlength="12" value="${esc(a?.name || '')}" placeholder="例：ゆうちょ・楽天Edy" autocomplete="off"></label>
    ${a
      ? `<div class="muted small">種類：${esc(KINDS[a.kind])}${a.id === 'wallet' ? '（お小遣いは毎期間ここに入ります）' : ''}</div>${a.kind === 'card' ? `<div class="muted small">${CARD_NOTE}</div>` : ''}`
      : `<div class="field"><span class="lbl">種類</span>${seg('akind', [['pocket', 'お小遣い'], ['card', 'カード'], ['bank', '口座'], ['savings', '貯金']], 'bank')}</div>
         <div class="muted small">「お小遣い」（現金・電子マネー）は、ここでの出入りを予算で数えます。<br>${CARD_NOTE}</div>`}
    <div class="err"></div>
    <button type="button" class="btn sheet-save" data-act="acctSave">保存</button>
    ${a && a.id !== 'wallet' ? '<button type="button" class="danger" data-act="acctDel">この置き場所を消す</button>' : ''}`);
  if (!a) sheetEl().querySelector('#a-name').focus();
}

const dayOptions = (sel) =>
  [...Array(28)].map((_, i) => `<option value="${i + 1}" ${sel === i + 1 ? 'selected' : ''}>毎月 ${i + 1} 日</option>`).join('') +
  `<option value="31" ${sel >= 29 ? 'selected' : ''}>毎月 月末</option>`;

function fixedSheet(f) {
  const pay = accounts().find((a) => a.id === state.settings.lastPay && a.kind !== 'savings')?.id || 'wallet';
  editing = { id: f?.id || null, cat: f?.cat || 'other', acct: f?.acct || pay, from: f?.from, startThis: true };
  openSheet(`
    <div class="sheet-title">${f ? '毎月の支払いを直す' : '毎月の支払いを足す'}</div>
    <label class="field"><span class="lbl">名前</span><input id="fx-name" type="text" maxlength="30" value="${esc(f?.name || '')}" placeholder="例：スマホ代・動画サブスク" autocomplete="off"></label>
    <label class="field"><span class="lbl">金額</span><input id="fx-amount" class="amount-in" type="text" inputmode="numeric" value="${f ? f.amount : ''}" placeholder="0" autocomplete="off"></label>
    <label class="field"><span class="lbl">払う日</span><select id="fx-day">${dayOptions(f?.day || 1)}</select></label>
    <div class="field"><span class="lbl">カテゴリ</span><div id="fx-cats">${catGrid(PICKABLE, editing.cat, 'fixedCat')}</div></div>
    <div class="field"><span class="lbl">どこから払う？</span>${acctSeg('fixed', editing.acct, 'pay', 'fixedAcct')}</div>
    ${f ? '<div class="muted small">直した内容は、これから記録する分から使います。</div>' : `<div class="field"><span class="lbl">いつの分から記録する？</span>${seg('fxstart', [['this', '今月の分から'], ['next', '来月の分から']], 'this')}</div>
      <div class="muted small">「今月の分から」で払う日がもう過ぎていれば、すぐに今月の分を記録します。</div>`}
    <div class="err"></div>
    <button type="button" class="btn sheet-save" data-act="fixedSave">保存</button>
    ${f ? '<button type="button" class="danger" data-act="fixedDel">この支払いをやめる</button>' : ''}`);
}

export const settingsActions = {
  go: () => {},
  rerender: () => {},
  applyTheme: () => {},

  setSeg(ds) {
    if (ds.name === 'carryover') setupForm.carryover = ds.v;
    else if (ds.name === 'from') settingsFrom = ds.v;
    else if (ds.name === 'carry') {
      state.settings.carryover = ds.v === 'yes';
      saveSettings();
      toast(ds.v === 'yes' ? '余りを次の期間に繰り越します' : '期間が終わったら、余りを貯金に回すか聞きます');
    } else if (ds.name === 'quick') {
      state.settings.receiptQuick = ds.v === 'yes';
      saveSettings();
    } else if (ds.name === 'akind') {
      if (editing) editing.kind = ds.v;
    } else if (ds.name === 'fxstart') {
      if (editing) editing.startThis = ds.v === 'this';
    } else if (ds.name === 'theme') {
      state.settings.theme = ds.v;
      saveSettings();
      settingsActions.applyTheme();
    }
    // 押したボタンだけ印を付けかえる（入力中の値を消さないように）
    const group = document.querySelector(`[data-name="${ds.name}"]`)?.parentElement;
    group?.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.v === ds.v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on);
    });
  },

  async finishSetup() {
    const amount = toInt(v('s-amount'));
    if (!Number.isInteger(amount) || amount <= 0) return err('s-err', '毎月のお小遣いを入れてください');
    const payday = parseInt(v('s-payday'), 10);
    const vals = {};
    for (const a of DEFAULT_ACCOUNTS) {
      const raw = v(`s-${a.id}`).trim();
      if (!raw) continue;
      const n = toInt(raw);
      if (!Number.isInteger(n) || n < 0 || n >= 100_000_000) return err('s-err', `${a.name}の金額は数字で入れてください（わからなければ空でOK）`);
      vals[a.id] = n;
    }
    const today = todayYmd();
    const p = periodOf(today, payday);
    state.settings = newSettings({
      payday,
      carryover: setupForm.carryover === 'yes',
      startDate: today,
      allowanceHistory: [{ from: p.start, amount }],
      acctSetup: Object.keys(vals).some((id) => id !== 'wallet'),
    });
    await saveSettings();
    // 現金：お小遣いが入った額との差（期間のはじめの日付で）
    if (vals.wallet != null) {
      const e = adjustEntry(amount, vals.wallet, p.start, vals.wallet < amount ? 'はじめる前に使った分' : 'はじめの残高合わせ', 'start');
      if (e) await putEntry(e);
    }
    // ほかの置き場所：はじめの残高（お小遣いの置き場所は期間のはじめ、それ以外は今日の日付で）
    for (const [id, n] of Object.entries(vals)) {
      if (id === 'wallet' || !n) continue;
      await putEntry(adjustEntry(0, n, isPocket(id) ? p.start : today, 'はじめの残高', 'start', id));
    }
    settingsActions.go('home');
    toast('はじめましょう。まずはレシートを1枚どうぞ');
  },

  async saveAllowance() {
    const st = state.settings;
    const amount = toInt(v('st-amount'));
    if (!Number.isInteger(amount) || amount <= 0) return err('st-err', '金額を入れてください');
    const payday = parseInt(v('st-payday'), 10);
    const today = todayYmd();
    if (payday !== st.payday) {
      const ok = await ask('もらう日を変えますか？', { body: '期間の区切りが変わるので、これまでの期間の集計も新しい区切りで計算し直します。', yes: '変える' });
      if (!ok) return;
      st.payday = payday;
    }
    const p = periodOf(today, st.payday);
    const from = settingsFrom === 'next' ? nextPeriod(p, st.payday).start : p.start;
    const hist = (st.allowanceHistory || []).filter((h) => h.from < from);
    hist.push({ from, amount });
    if (!hist.some((h) => h.from <= p.start)) hist.unshift({ from: p.start, amount: allowanceFor(st, p) || amount });
    st.allowanceHistory = hist;
    await saveSettings();
    settingsActions.rerender();
    toast('保存しました');
  },

  async saveShortcut() {
    const name = v('st-sc').trim();
    const photo = v('st-psc').trim();
    if (!name || !photo) return;
    state.settings.shortcutName = name;
    state.settings.photoShortcutName = photo;
    await saveSettings();
    toast('保存しました');
  },

  async exportBackup() {
    const data = exportData();
    const name = `finvault-${todayYmd()}.json`;
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const file = new File([blob], name, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'FINVAULT のバックアップ' });
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }
    } catch (e) {
      if (e?.name === 'AbortError') return;
      toast('書き出せませんでした');
      return;
    }
    state.settings.lastBackup = new Date().toLocaleDateString('ja-JP');
    state.settings.lastBackupAt = todayYmd();
    await saveSettings();
    settingsActions.rerender();
  },

  importBackup() {
    const inp = document.getElementById('st-file');
    inp.value = '';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      inp.value = '';
      if (!f) return;
      let data;
      try {
        data = JSON.parse(await f.text());
      } catch {
        toast('ファイルが読めませんでした');
        return;
      }
      const ok = await ask('バックアップを読み込みますか？', { body: `今のデータは消えて、バックアップの中身（記録 ${Array.isArray(data?.entries) ? data.entries.length : '?'} 件）に入れ替わります。`, yes: '読み込む', danger: true });
      if (!ok) return;
      try {
        await importData(data);
      } catch (e) {
        toast(e.message || '読み込めませんでした');
        return;
      }
      settingsActions.applyTheme();
      settingsActions.go('home');
      toast('読み込みました');
    };
    inp.click();
  },

  async forgetLearned() {
    const ok = await ask('覚えたカテゴリを忘れますか？', { body: '品目や店ごとに覚えたカテゴリが消えて、最初の当て方に戻ります。記録は消えません。', yes: '忘れる' });
    if (!ok) return;
    state.learned = {};
    await saveLearned();
    toast('忘れました');
  },

  goHelpNotice() {
    settingsActions.go('help');
    setTimeout(() => document.getElementById('help-notice')?.scrollIntoView({ block: 'start' }), 60);
  },
  goHelpPhoto() {
    settingsActions.go('help');
    setTimeout(() => document.getElementById('help-photo')?.scrollIntoView({ block: 'start' }), 60);
  },

  // ---- お金の置き場所 ----
  acctNew: () => acctSheet(null),
  acctEdit(ds) {
    const a = accounts().find((x) => x.id === ds.id);
    if (a) acctSheet(a);
  },
  async acctSave() {
    const name = sheetVal('#a-name').trim().slice(0, 12);
    if (!name) return sheetErr('名前を入れてください');
    const st = state.settings;
    const list = (st.accounts || DEFAULT_ACCOUNTS).map((a) => ({ ...a }));
    if (editing.id) {
      const a = list.find((x) => x.id === editing.id);
      if (a) a.name = name;
    } else {
      if (list.length >= 12) return sheetErr('これ以上は足せません');
      list.push({ id: `a${uid().slice(0, 10)}`, name, kind: editing.kind || 'bank' });
    }
    st.accounts = list;
    await saveSettings();
    closeSheet();
    settingsActions.rerender();
    toast('保存しました');
  },
  async acctDel() {
    const id = editing.id;
    const used = state.entries.some((e) => e.acct === id || e.from === id || e.to === id) || (state.settings.fixed || []).some((f) => f.acct === id);
    if (used) return sheetErr('この置き場所を使った記録や毎月の支払いがあるので消せません。名前を変えて使ってください。');
    closeSheet();
    const ok = await ask(`「${acctName(id)}」を消しますか？`, { yes: '消す', danger: true });
    if (!ok) return;
    state.settings.accounts = (state.settings.accounts || DEFAULT_ACCOUNTS).filter((a) => a.id !== id);
    if (state.settings.lastPay === id) delete state.settings.lastPay;
    await saveSettings();
    settingsActions.rerender();
    toast('消しました');
  },

  // ---- 毎月の支払い ----
  fixedNew: () => fixedSheet(null),
  fixedEdit(ds) {
    const f = (state.settings.fixed || []).find((x) => x.id === ds.id);
    if (f) fixedSheet(f);
  },
  fixedCat(ds) {
    editing.cat = ds.cat;
    sheetEl().querySelector('#fx-cats').innerHTML = catGrid(PICKABLE, ds.cat, 'fixedCat');
  },
  fixedAcct(ds, el) {
    editing.acct = ds.v;
    markSeg(el);
  },
  async fixedSave() {
    const name = sheetVal('#fx-name').trim().slice(0, 30);
    const amount = toInt(sheetVal('#fx-amount'));
    const day = parseInt(sheetVal('#fx-day'), 10);
    if (!name) return sheetErr('名前を入れてください');
    if (!Number.isInteger(amount) || amount <= 0) return sheetErr('金額を入れてください');
    const st = state.settings;
    const today = todayYmd();
    let from = editing.from;
    if (!editing.id) {
      // 今月の分から → 今月の 1 日から／来月の分から → 来月の 1 日から
      const d = new Date();
      const n = editing.startThis ? d : new Date(d.getFullYear(), d.getMonth() + 1, 1);
      from = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`;
    }
    const f = { id: editing.id || uid().slice(0, 12), name, amount, day, cat: editing.cat, acct: editing.acct, from };
    if (!validFixed(f)) return sheetErr('入れた内容を確かめてください');
    const list = (st.fixed || []).filter((x) => x.id !== f.id);
    list.push(f);
    st.fixed = list;
    await saveSettings();
    closeSheet();
    const added = await runFixed(today);
    settingsActions.rerender();
    toast(added ? `保存して、${added} 件記録しました` : '保存しました。日付が来たら自動で記録します');
  },
  async fixedDel() {
    const f = (state.settings.fixed || []).find((x) => x.id === editing.id);
    closeSheet();
    if (!f) return;
    const ok = await ask(`「${f.name}」をやめますか？`, { body: 'これから先は自動で記録しません。これまでの記録は残ります。', yes: 'やめる', danger: true });
    if (!ok) return;
    state.settings.fixed = state.settings.fixed.filter((x) => x.id !== f.id);
    await saveSettings();
    settingsActions.rerender();
    toast('やめました');
  },

  // ---- 自分のカテゴリ ----
  async catAdd() {
    const inp = document.getElementById('st-cat');
    const name = (inp?.value || '').trim().slice(0, 12);
    if (!name) return err('cat-err', '名前を入れてください');
    if (CATS.some((c) => c.name === name)) return err('cat-err', '同じ名前のカテゴリがあります');
    const st = state.settings;
    if ((st.customCats || []).length >= 20) return err('cat-err', 'これ以上は足せません');
    st.customCats = [...(st.customCats || []), { id: `u${uid().slice(0, 10)}`, name }];
    await saveSettings();
    settingsActions.rerender();
    toast(`「${name}」を足しました`);
  },
  async catDel(ds) {
    const id = ds.id;
    const name = catName(id);
    const uses = state.entries.filter((e) => e.cat === id || (e.items || []).some((it) => it.cat === id));
    const ok = await ask(`「${name}」を消しますか？`, { body: uses.length ? `このカテゴリの記録 ${uses.length} 件は「その他」になります。` : '', yes: '消す', danger: true });
    if (!ok) return;
    for (const e of uses) {
      await putEntry({
        ...e,
        ...(e.cat === id ? { cat: 'other' } : {}),
        ...(e.items ? { items: e.items.map((it) => (it.cat === id ? { ...it, cat: 'other' } : it)) } : {}),
      });
    }
    const st = state.settings;
    st.fixed = (st.fixed || []).map((f) => (f.cat === id ? { ...f, cat: 'other' } : f));
    for (const [k, c] of Object.entries(state.learned)) if (c === id) delete state.learned[k];
    await saveLearned();
    st.customCats = (st.customCats || []).filter((c) => c.id !== id);
    if (state.lastCat === id) state.lastCat = 'food';
    await saveSettings();
    settingsActions.rerender();
    toast('消しました');
  },

  async wipeAll() {
    const ok = await ask('すべてのデータを消しますか？', { body: '記録・設定・覚えたカテゴリがすべて消えます。元に戻せません。', yes: 'すべて消す', danger: true });
    if (!ok) return;
    await wipe();
    setupForm = { carryover: 'yes' };
    settingsActions.go('setup');
  },
};
