// アプリの状態と保存

import { openDB, getAll, get, put, del, replaceAll } from './db.js';
import { validEntry, isCat, setAccounts, setCustomCats, DEFAULT_ACCOUNTS, fixedDue } from './model.js';
import { uid } from './util.js';

export const DEFAULT_SHORTCUT = 'おこづかいレシート';
export const DEFAULT_PHOTO_SHORTCUT = 'おこづかい写真';

export const state = {
  db: null,
  settings: null, // 初めて開いたときは null（最初の設定の画面へ）
  learned: {},
  entries: [],
  view: { name: 'home', params: {} },
  draft: null, // レシートの確認中の内容
  lastCat: 'food', // 手で入れるときに最初に選んでおくカテゴリ
};

// 設定の足りないところを埋める（前の版のデータもそのまま使えるように）
function withDefaults(s) {
  const out = {
    shortcutName: DEFAULT_SHORTCUT,
    photoShortcutName: DEFAULT_PHOTO_SHORTCUT,
    theme: 'dark',
    accounts: DEFAULT_ACCOUNTS.map((a) => ({ ...a })),
    customCats: [],
    fixed: [],
    fixedSkip: [],
    noSpend: [],
    receiptQuick: true,
    ...s,
  };
  // 0.5.0 でクレジットカードを足した（前の版で使っていた人にも 1 回だけ足す。消したらそのまま）
  if (!out.cardAdded) {
    if (Array.isArray(out.accounts) && !out.accounts.some((a) => a?.kind === 'card')) {
      const id = out.accounts.some((a) => a?.id === 'card') ? 'card2' : 'card';
      out.accounts = [...out.accounts, { id, name: 'クレジットカード', kind: 'card' }];
    }
    out.cardAdded = true;
  }
  return out;
}

// 置き場所・自分のカテゴリを計算のほうに伝える
export function applyRegistries(s = state.settings) {
  setAccounts(s?.accounts || DEFAULT_ACCOUNTS);
  setCustomCats(s?.customCats || []);
}

export async function load() {
  state.db = await openDB();
  const [settings, learned, entries] = await Promise.all([
    get(state.db, 'meta', 'settings'),
    get(state.db, 'meta', 'learned'),
    getAll(state.db, 'entries'),
  ]);
  state.settings = settings ? withDefaults(settings) : null;
  applyRegistries();
  state.learned = learned && typeof learned === 'object' ? learned : {};
  state.entries = (entries || []).filter(validEntry);
}

export function newSettings(s) {
  return withDefaults(s);
}

export async function saveSettings() {
  applyRegistries();
  await put(state.db, 'meta', state.settings, 'settings');
}

// 毎月の支払いで、日付が来たのにまだ記録していない分を記録する。戻り値：記録した数
export async function runFixed(today) {
  const st = state.settings;
  if (!st?.fixed?.length) return 0;
  const due = fixedDue(st.fixed, state.entries, st.fixedSkip, today);
  for (const e of due) await putEntry(e);
  return due.length;
}

export async function saveLearned() {
  await put(state.db, 'meta', state.learned, 'learned');
}

export async function putEntry(e) {
  const entry = { ...e, id: e.id || uid(), updatedAt: Date.now() };
  if (!entry.createdAt) entry.createdAt = entry.updatedAt;
  if (!validEntry(entry)) throw new Error('記録の形がおかしいので保存できませんでした');
  await put(state.db, 'entries', entry);
  const i = state.entries.findIndex((x) => x.id === entry.id);
  if (i >= 0) state.entries[i] = entry;
  else state.entries.push(entry);
  return entry;
}

export async function deleteEntry(id) {
  const e = state.entries.find((x) => x.id === id);
  await del(state.db, 'entries', id);
  state.entries = state.entries.filter((x) => x.id !== id);
  // 毎月の支払いで作った記録を消したら、もう作り直さない
  if (e?.source === 'fixed' && state.settings) {
    state.settings.fixedSkip = [...new Set([...(state.settings.fixedSkip || []), id])].slice(-500);
    await saveSettings();
  }
}

// ---- バックアップ ----

export function exportData() {
  return {
    app: 'okozukai',
    format: 1,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    learned: state.learned,
    entries: state.entries,
  };
}

export function checkBackup(data) {
  if (!data || data.app !== 'okozukai' || data.format !== 1) return 'FINVAULT のバックアップではないようです';
  const s = data.settings;
  if (!s || !Number.isInteger(s.payday) || s.payday < 1 || s.payday > 31) return '設定が読めません';
  if (!Array.isArray(s.allowanceHistory) || !s.allowanceHistory.every((h) => Number.isInteger(h.amount) && /^\d{4}-\d{2}-\d{2}$/.test(h.from))) return 'お小遣いの額が読めません';
  // バックアップの中の「自分のカテゴリ」で確かめる（終わったら今のものに戻す）
  setCustomCats(s.customCats || []);
  try {
    if (!Array.isArray(data.entries) || !data.entries.every(validEntry)) return '記録の中に読めないものがあります';
    if (data.learned && (typeof data.learned !== 'object' || !Object.values(data.learned).every(isCat))) return '覚えたカテゴリが読めません';
    return '';
  } finally {
    applyRegistries();
  }
}

export async function importData(data) {
  const err = checkBackup(data);
  if (err) throw new Error(err);
  const settings = withDefaults(data.settings);
  const learned = data.learned || {};
  await replaceAll(state.db, { entries: data.entries, meta: { settings, learned } });
  state.settings = settings;
  applyRegistries();
  state.learned = learned;
  state.entries = [...data.entries];
}

export async function wipe() {
  await replaceAll(state.db, { entries: [], meta: {} });
  state.settings = null;
  applyRegistries();
  state.learned = {};
  state.entries = [];
}
