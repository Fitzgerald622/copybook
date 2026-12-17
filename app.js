/* Copybook — English for Russian speakers (adapted from Тетрадь). Part 1: flashcards. Part 2: case trainer. Part 3: verbs. Part 4: graded reading. Part 5: listening. Part 6: the daily session. */
{
'use strict';

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const DAY = 864e5, MIN = 6e4, ROLL = 4; // a study day starts at 4 am
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plain = s => String(s ?? '').replace(/́/g, '').replace(/\*/g, '');
const fold = s => plain(s).toLowerCase().replace(/ё/g, 'е');
const rich = s => esc(s).replace(/\*([^*]+)\*/g, '<mark>$1</mark>');
const ruSpans = s => esc(s).replace(/(?<![&#\w])([A-Za-z][A-Za-z'’]*(?:[ -][A-Za-z][A-Za-z'’]*)*)/g, '<span class="ru" lang="en">$1</span>');
const noteHTML = s => ruSpans(String(s).replace(/\r\n?/g, '\n').trim()).replace(/\n/g, '<br>');
const pad = n => String(n).padStart(2, '0');
const ru3 = (n, one, few, lots) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? lots : b === 1 ? one : b >= 2 && b <= 4 ? few : lots; };
const shifted = ts => new Date(ts - ROLL * 36e5);
const dayKey = (ts = Date.now()) => { const d = shifted(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayStart = (ts = Date.now()) => { const d = shifted(ts); d.setHours(0, 0, 0, 0); return d.getTime() + ROLL * 36e5; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const clone = o => JSON.parse(JSON.stringify(o));
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const stressify = s => String(s).replace(/([аеёиоуыэюяАЕЁИОУЫЭЮЯ])['’`]/g, '$1́');
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

let toastT;
function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3800);
}

/* ---------- stress marks: hidden unless switched on in Options ---------- */
const ACUTE = /\u0301/g;
const stressKept = n => !!(n.parentElement && n.parentElement.closest('[data-stress],textarea')); // text being edited or copied keeps its marks
function unstressNode(n) { const v = n.nodeValue; if (v && v.indexOf('\u0301') >= 0 && !stressKept(n)) n.nodeValue = v.replace(ACUTE, ''); }
function unstressTree(root) {
  if (root.nodeType === 3) { unstressNode(root); return; }
  if (root.nodeType !== 1) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) unstressNode(n);
}
const stressStatic = [];   // the page's own text, kept so that the marks can come back
let stressObs = null;
function keepStaticStress() {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.indexOf('\u0301') >= 0) stressStatic.push([n, n.nodeValue]);
}
function applyStress(redraw) {
  const on = !!S.prefs.stress;
  document.documentElement.classList.toggle('nostress', !on);
  if (!on && !stressObs) {
    stressObs = new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') unstressNode(m.target); else m.addedNodes.forEach(unstressTree); } });
    stressObs.observe(document.body, { childList: true, subtree: true, characterData: true });
    unstressTree(document.body);
  } else if (on && stressObs) {
    stressObs.disconnect(); stressObs = null;
    for (const [n, v] of stressStatic) if (n.isConnected) n.nodeValue = v;
    if (redraw) redrawAll();
  }
}
function redrawAll() { // draw every view again from its data
  if (S.ready) { renderStudy(); renderList(); }
  CASES.render(); VB.render(); LIS.render(); RD.redraw(); TH.redraw();
  refreshView();
}

/* ---------- state ---------- */
const DEF = { stress: true, newPerDay: 20, retention: 0.9, autoWord: true, autoEx: false, rate: 0.9, voice: '', resetAt: 0, caseRound: 20, caseAudio: true, caseFocus: 'mix', caseResetAt: 0, verbFocus: 'mix', verbResetAt: 0, listenFocus: 'mix', listenResetAt: 0, listenAuto: true, t: 0 };
const S = { deck: [], byId: new Map(), cards: {}, months: {}, mine: {}, cst: {}, clog: {}, rst: {}, vadd: {}, prefs: { ...DEF }, uid: null, dev: null, ready: false };
const LS = 'tetrad-en.v1';
let lsOK = true;

function loadLocal() {
  try {
    const o = JSON.parse(localStorage.getItem(LS) || 'null');
    if (o && o.v === 1) {
      S.uid = o.uid || null; S.dev = o.dev || null;
      S.cards = o.cards || {}; S.months = o.months || {}; S.mine = o.mine || {}; S.cst = o.cst || {}; S.clog = o.clog || {}; S.rst = o.rst || {}; S.vadd = o.vadd || {};
      S.prefs = { ...DEF, ...(o.prefs || {}) };
      for (const rel of o.pending || []) sync.q.add(rel);
    }
  } catch { lsOK = false; }
  if (!S.dev) S.dev = 'd' + rid();
}
let saveT;
function saveLocal() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { localStorage.setItem(LS, JSON.stringify({ v: 1, uid: S.uid, dev: S.dev, cards: S.cards, months: S.months, mine: S.mine, cst: S.cst, clog: S.clog, rst: S.rst, vadd: S.vadd, prefs: S.prefs, pending: [...sync.q] })); }
    catch { lsOK = false; }
    FS.soon();
  }, 200);
}
const prog = id => { const p = S.cards[id]; return p && (p.t || 0) >= (S.prefs.resetAt || 0) ? p : null; };
const isNew = p => !p || p.st === 'new' || !p.st;
const isLeech = c => !!(c.leech || (prog(c.id)?.lapses >= 4));

/* ---------- FSRS-4.5 scheduler ---------- */
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const FCT = 19 / 81, DECAY = -0.5, MAXIVL = 3650;
const retrievability = (t, s) => Math.pow(1 + FCT * t / s, DECAY);
const rawIvl = (s, r) => clamp(Math.round(s / FCT * (Math.pow(r, 1 / DECAY) - 1)), 1, MAXIVL);
const d0 = g => clamp(W[4] - (g - 3) * W[5], 1, 10);
const nextD = (d, g) => clamp(W[7] * d0(4) + (1 - W[7]) * (d - W[6] * (g - 3)), 1, 10);
const sRecall = (d, s, r, g) => s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
const sForget = (d, s, r) => Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
const retFor = (c, p) => (c.leech || (p && p.lapses >= 4)) ? Math.min(0.97, S.prefs.retention + 0.05) : S.prefs.retention;
function fuzz(d, seed) {
  if (d < 3) return d;
  const span = Math.max(1, Math.round(d * 0.05));
  return d + (hash(seed) % (2 * span + 1)) - span;
}
function schedule(p, g, now, ret) {
  const n = { ...(p || {}), reps: ((p && p.reps) || 0) + 1, last: now, t: now, lapses: (p && p.lapses) || 0 };
  let ivl = 0;
  if (isNew(p) || !p.s) {                              // first time seen
    n.s = W[g - 1]; n.d = d0(g);
    n.st = g === 1 ? 'learn' : 'review';
    if (g > 1) ivl = rawIvl(n.s, ret);
  } else if (p.st === 'learn' || p.st === 'relearn') { // seen again in the same session after Again
    n.st = g === 1 ? p.st : 'review';
    if (g > 1) ivl = g === 2 ? 1 : rawIvl(p.s * (g === 4 ? 1.5 : 1), ret);
  } else {                                             // scheduled review
    const r = retrievability(Math.max(0, (now - (p.last || now)) / DAY), p.s);
    n.d = nextD(p.d, g);
    if (g === 1) { n.s = sForget(p.d, p.s, r); n.st = 'relearn'; n.lapses++; }
    else { n.s = sRecall(p.d, p.s, r, g); n.st = 'review'; ivl = rawIvl(n.s, ret); }
  }
  if (n.st === 'review') n.ivl = ivl; else { n.ivl = 0; n.due = now + MIN; }
  n.h = (((p && p.h) || '') + g).slice(-12);
  return n;
}
function outcomes(c, p, now) {
  const ret = retFor(c, p);
  const o = [1, 2, 3, 4].map(g => schedule(p, g, now, ret));
  const r = o.slice(1);
  if (r.every(x => x.st === 'review')) {
    let [h, g, e] = r.map((x, k) => fuzz(x.ivl, c.id + ':' + x.reps + ':' + k));
    h = Math.min(h, g); g = Math.max(g, h + 1); e = Math.max(e, g + 1);
    [h, g, e].forEach((d, k) => { r[k].ivl = clamp(d, 1, MAXIVL); });
  }
  for (const x of o) if (x.st === 'review') x.due = dayStart(now) + x.ivl * DAY;
  return o;
}
const fmtIvl = x => x.st !== 'review' ? '1 мин' : x.ivl < 31 ? `${x.ivl} дн.` : x.ivl < 365 ? `${+(x.ivl / 30.4).toFixed(1)} мес.` : `${+(x.ivl / 365).toFixed(1)} г.`;

/* ---------- activity stats (one document per month per device) ---------- */
function bumpDay(delta, sign) {
  const now = Date.now(), key = dayKey(now), mk = key.slice(0, 7) + '~' + S.dev, dd = key.slice(8);
  const m = S.months[mk] || (S.months[mk] = { m: key.slice(0, 7), dev: S.dev, days: {}, t: 0 });
  const x = m.days[dd] || (m.days[dd] = { n: 0, nw: 0, rv: 0, rok: 0, ms: 0, cn: 0, cok: 0, cms: 0, vn: 0, vok: 0, vms: 0, rdn: 0, rdq: 0, rdok: 0, rdms: 0, rdlk: 0, rdadd: 0, ln: 0, lok: 0, lms: 0 });
  for (const k in delta) x[k] = Math.max(0, (x[k] || 0) + sign * delta[k]);
  let l = 0, ms = 0;
  for (const c of S.deck) { const p = prog(c.id); if (p && !isNew(p) && p.st === 'review') { l++; if ((p.s || 0) >= 21) ms++; } }
  x.L = l; x.M = ms;
  m.t = now; saveLocal(); daysDirty(mk);
  DY.tick();
}
function dayTotals() { // dayKey -> summed stats over every device
  const out = {};
  for (const m of Object.values(S.months)) {
    if (!m || !m.days || !m.m) continue;
    for (const [dd, x] of Object.entries(m.days)) {
      const k = m.m + '-' + dd, o = out[k] || (out[k] = { n: 0, nw: 0, rv: 0, rok: 0, ms: 0, cn: 0, cok: 0, cms: 0, vn: 0, vok: 0, vms: 0, rdn: 0, rdq: 0, rdok: 0, rdms: 0, rdlk: 0, rdadd: 0, ln: 0, lok: 0, lms: 0 });
      for (const f in o) if (f !== 'L' && f !== 'M') o[f] += +x[f] || 0;
      if (typeof x.L === 'number') { o.L = Math.max(o.L ?? 0, x.L); o.M = Math.max(o.M ?? 0, +x.M || 0); }
    }
  }
  return out;
}
const newToday = () => (dayTotals()[dayKey()] || {}).nw || 0;

/* ---------- sync: Claude account storage, with a local copy ---------- */
const sync = { db: null, base: '', q: new Set(), busy: false, live: false, ro: false, retry: 0, state: 'connecting' };
const SYNC_TEXT = { connecting: 'Подключение…', synced: 'Синхронизировано', saving: 'Сохранение…', offline: 'Нет связи, сохранено здесь', local: 'Только на этом устройстве', here: 'Сохранено на этом компьютере' };
function setSync(st) {
  sync.state = st;
  const shown = window.__STANDALONE__ && st === 'local' ? 'here' : st;   // the stand-alone copy has no account by design
  const el = $('#sync'); el.dataset.s = shown; $('span', el).textContent = SYNC_TEXT[shown];
  el.title = shown === 'here' ? 'Прогресс хранится в этом браузере на этом компьютере: время от времени сохраняйте резервную копию в Настройках' : st === 'synced' ? 'Прогресс сохраняется в вашем аккаунте Claude' : st === 'local' ? 'Нет связи с аккаунтом Claude: прогресс хранится в этом браузере' : '';
  renderSyncNote();
}
function dataFor(rel) {
  if (rel === 'prefs') return S.prefs;
  const [kind, id] = rel.split('/');
  return kind === 'cards' ? S.cards[id] : kind === 'days' ? S.months[id] : kind === 'mine' ? S.mine[id] : kind === 'cst' ? S.cst[id] : kind === 'clog' ? S.clog[id] : kind === 'rst' ? S.rst[id] : kind === 'vadd' ? S.vadd[id] : undefined;
}
let flushT;
function enqueue(rel, delay = 0) {
  sync.q.add(rel); saveLocal();
  clearTimeout(flushT); flushT = setTimeout(flush, delay);
}
const dayTimers = {};
function daysDirty(mk) { clearTimeout(dayTimers[mk]); dayTimers[mk] = setTimeout(() => enqueue('days/' + mk), 4000); }
async function flush() {
  if (sync.busy || !sync.db || sync.ro || !sync.live) return;
  sync.busy = true; if (sync.q.size) setSync('saving');
  try {
    while (sync.q.size) {
      const rel = sync.q.values().next().value;
      sync.q.delete(rel);
      const data = dataFor(rel);
      try {
        const ref = sync.db.doc(rel === 'prefs' ? sync.base : `${sync.base}/${rel}`);
        if (data === undefined || data === null) await ref.delete(); else await ref.set(clone(data));
        sync.retry = 0;
        if (rel.startsWith('clog/')) pruneLog(rel.slice(5));
      } catch (e) {
        sync.q.add(rel);
        const code = e && e.code;
        if (['invalid_argument', 'not_granted', 'capability_disabled', 'capability_removed', 'transform_error', 'revoked'].includes(code)) {
          sync.ro = true; setSync('local'); toast('Здесь прогресс нельзя сохранить в аккаунт, поэтому он хранится в этом браузере.'); break;
        }
        if (code === 'quota_exceeded') { toast('Место для сохранения прогресса закончилось. Скажите об этом Claude, чтобы навести порядок.'); break; }
        sync.retry = Math.min(sync.retry + 1, 6); setSync('offline');
        setTimeout(flush, 1000 * 2 ** sync.retry + Math.random() * 700);
        break;
      }
    }
  } finally {
    sync.busy = false; saveLocal();
    if (!sync.q.size && !sync.ro && sync.live) setSync('synced');
  }
}
async function connect() {
  const cl = window.claude;
  if (!cl || typeof cl.use !== 'function') { setSync('local'); markReady(); return; }
  const give = setTimeout(() => { if (sync.state === 'connecting') { setSync('local'); markReady(); } }, 12000);
  let user = null, db = null, uid = null;
  try { [user, db] = await Promise.all([cl.use('user'), cl.use('db')]); } catch { /* absent */ }
  try { uid = user ? await user.id() : null; } catch { uid = null; }
  clearTimeout(give);
  if (!db || !uid) { setSync('local'); markReady(); return; }
  if (S.uid && S.uid !== uid) { S.cards = {}; S.months = {}; S.mine = {}; S.cst = {}; S.clog = {}; S.rst = {}; S.vadd = {}; S.prefs = { ...DEF }; sync.q.clear(); rebuildDeck(); }
  S.uid = uid; sync.db = db; sync.base = `data/users/${uid}/app`; saveLocal();
  subscribe();
}
function subscribe() {
  const db = sync.db, base = sync.base;
  let first = true;
  const timer = setTimeout(() => { if (first) { setSync('offline'); markReady(); } }, 10000);
  const fail = e => {
    clearTimeout(timer); markReady();
    if (e && e.code === 'resource_exhausted') toast('Синхронизация занята; ваш прогресс в безопасности в этом браузере.');
    setSync(sync.ro ? 'local' : 'offline');
  };
  try {
    db.doc(base).onSnapshot(snap => {
      if (snap.exists) mergePrefs(snap.data());
      else if (!snap.metadata.fromCache && S.prefs.t) enqueue('prefs');
    }, fail);
    db.collection(base + '/cards').onSnapshot(snap => {
      merge(snap, S.cards, 'cards');
      if (!snap.metadata.fromCache && first) {
        first = false; clearTimeout(timer); sync.live = true;
        pushMissing(snap, S.cards, 'cards');
        setSync(sync.q.size ? 'saving' : 'synced'); flush(); markReady();
      }
    }, fail);
    db.collection(base + '/days').onSnapshot(snap => {
      merge(snap, S.months, 'days', id => !id.endsWith('~' + S.dev));
      if (!snap.metadata.fromCache) pushMissing(snap, S.months, 'days', id => id.endsWith('~' + S.dev));
    }, fail);
    db.collection(base + '/mine').onSnapshot(snap => {
      merge(snap, S.mine, 'mine', () => true, true);
      if (!snap.metadata.fromCache) pushMissing(snap, S.mine, 'mine');
    }, fail);
    db.collection(base + '/cst').onSnapshot(snap => {
      merge(snap, S.cst, 'cst');
      if (!snap.metadata.fromCache) pushMissing(snap, S.cst, 'cst');
    }, fail);
    db.collection(base + '/rst').onSnapshot(snap => {
      merge(snap, S.rst, 'rst');
      if (!snap.metadata.fromCache) pushMissing(snap, S.rst, 'rst');
    }, fail);
    db.collection(base + '/vadd').onSnapshot(snap => {   // verbs from the reading texts added to the Verbs tab
      merge(snap, S.vadd, 'vadd');
      if (!snap.metadata.fromCache) pushMissing(snap, S.vadd, 'vadd');
    }, fail);
    // the answer ledger (clog) is write-only from here: each device writes its own weekly documents
  } catch (e) { fail(e); }
}
function merge(snap, target, kind, accept = () => true, allowRemove = false) {
  let changed = false;
  for (const ch of snap.docChanges()) {
    const id = ch.doc.id, rel = kind + '/' + id;
    if (!accept(id)) continue;
    if (ch.type === 'removed') {
      if (allowRemove && !snap.metadata.fromCache && !sync.q.has(rel) && target[id]) { delete target[id]; changed = true; }
      continue;
    }
    const rd = ch.doc.data();
    if (!rd || typeof rd !== 'object') continue;
    const ld = target[id], rt = +rd.t || 0, lt = ld ? +ld.t || 0 : -1;
    if (rt > lt) { target[id] = clone(rd); changed = true; }
    else if (lt > rt && !sync.q.has(rel)) enqueue(rel);
  }
  if (changed) { saveLocal(); remoteChanged(kind); }
}
function pushMissing(snap, target, kind, accept = () => true) {
  const have = new Set(snap.docs.map(d => d.id));
  for (const id of Object.keys(target)) if (accept(id) && !have.has(id) && target[id] && target[id].t) sync.q.add(kind + '/' + id);
  if (sync.q.size) enqueue([...sync.q][0]);
}
function mergePrefs(rd) {
  if (!rd || typeof rd !== 'object') return;
  const rt = +rd.t || 0, lt = +S.prefs.t || 0;
  if (rt > lt) {
    S.prefs = { ...DEF, ...rd }; saveLocal(); renderOptions(); speech.pick(); applyStress(true);
    remoteChanged('prefs');
  } else if (lt > rt) enqueue('prefs');
}
function remoteChanged(kind) {
  if (kind === 'mine') rebuildDeck();
  if (kind === 'rst' || kind === 'mine') RD.remote();
  DY.tick();
  if (kind === 'vadd') { if (S.ready) { VB.soft(); RD.remote(); if (view === 'verbs') VB.render(); } return; }
  if (kind === 'rst' || !S.ready) return;
  if (kind === 'cst' || kind === 'prefs') { CASES.soft(); VB.soft(); LIS.soft(); } // untouched rounds: rebuild them from the merged state
  if (kind === 'cst') { refreshView(); return; }
  if (ses.answered === 0 && !ses.revealed) startSession(); // nothing answered yet here: rebuild from the merged state
  else if (kind === 'cards' || kind === 'mine') {          // mid-session: drop cards another device has already dealt with
    const now = Date.now();
    ses.q = ses.q.filter(id => { const p = prog(id); return S.byId.has(id) && !(p && p.st === 'review' && p.due > now) && !(p && p.susp); });
    renderCounts();
  }
  refreshView();
}
function markReady() {
  if (S.ready || !S.deckLoaded) return;
  S.ready = true; startSession(); route();
  RD.upgradeSoon();
  FS.init();
}

/* ---------- speech: the browser's Russian voice, Claude's voice as a fallback ---------- */
const speech = {
  ss: window.speechSynthesis || null, voices: [], all: 0, voice: null, tts: undefined, btn: null, tok: 0, reading: null, lineCb: null, lineHooked: false,
  init() {
    if (!this.ss) { renderVoices(); return; }
    const load = () => {
      let vs = []; try { vs = this.ss.getVoices() || []; } catch { vs = []; }
      this.all = vs.length;
      this.voices = vs.filter(v => /^en([-_]|$)/i.test(v.lang || ''));
      this.pick(); renderVoices();
    };
    load();
    try { this.ss.addEventListener('voiceschanged', load); } catch { this.ss.onvoiceschanged = load; }
  },
  pick() {
    const want = S.prefs.voice, vs = this.voices;
    const score = v => (/natural|online|premium|enhanced|neural/i.test(v.name) ? 4 : 0) + (/^en[-_](gb|ie)/i.test(v.lang || '') ? 3 : 0) + (/google|daniel|serena|kate|libby|sonia|ryan|hazel|susan|george|emily/i.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
    this.voice = vs.find(v => v.voiceURI === want) || [...vs].sort((a, b) => score(b) - score(a))[0] || null;
  },
  async claudeVoice() {
    if (this.tts !== undefined) return this.tts;
    try { this.tts = window.claude && window.claude.use ? await window.claude.use('tts') : null; } catch { this.tts = null; }
    return this.tts;
  },
  mark(btn, on) { if (btn) btn.classList.toggle('on', on); },
  interrupt() { // whatever starts now replaces a reading in progress
    this.tok++;
    const r = this.reading; this.reading = null;
    if (r) r.done(false);
  },
  stop() {
    this.interrupt();
    try { if (this.ss) this.ss.cancel(); } catch { /* ignore */ }
    try { if (this.tts && this.tts.stop) this.tts.stop(); } catch { /* ignore */ }
    if (this.btn) { this.mark(this.btn, false); this.btn = null; }
  },
  async read(texts, from, onLine, onDone) { // sentence after sentence; onLine(i) as each starts, onDone(finished)
    const busy = !!(this.ss && (this.ss.speaking || this.ss.pending));
    this.stop();
    const tok = this.tok, live = () => this.tok === tok, list = texts.slice(from).map(t => plain(t).trim());
    let ended = false;
    const R = { done: full => { if (ended) return; ended = true; if (this.reading === R) this.reading = null; onDone(full); } };
    this.reading = R;
    if (!list.length) { R.done(true); return; }
    if (this.ss && (this.voice || this.all === 0)) {
      const speakAll = () => { if (!live()) return; try {
        list.forEach((t, k) => {
          const u = new SpeechSynthesisUtterance(t);
          if (this.voice) { u.voice = this.voice; u.lang = this.voice.lang.replace('_', '-'); } else u.lang = 'en-GB';
          u.rate = clamp(+S.prefs.rate || 0.9, 0.5, 1.5);
          u.onstart = () => { if (live()) onLine(from + k); };
          u.onend = () => { if (live() && k === list.length - 1) R.done(true); };
          u.onerror = e => {
            if (!live() || /interrupted|canceled/.test((e && e.error) || '')) return;
            this.tok++; try { this.ss.cancel(); } catch { /* ignore */ }
            R.done(false); toast('Чтение остановилось: у голоса этого устройства возникла ошибка.');
          };
          this.ss.speak(u);
        });
      } catch { R.done(false); } };
      if (busy) setTimeout(speakAll, 80); else speakAll();  // a cancel right before speak can swallow the first sentence
      return;
    }
    const tts = await this.claudeVoice();
    if (!live()) return;
    if (!tts) { R.done(false); toast('На этом устройстве нет английского голоса. Добавьте его в настройках языка или речи вашей системы.'); return; }
    if (!this.lineHooked && typeof tts.onLine === 'function') { this.lineHooked = true; try { tts.onLine(ev => { if (this.lineCb) this.lineCb(ev); }); } catch { /* ignore */ } }
    this.lineCb = ev => { if (live() && ev && ev.id != null && /^\d+$/.test(String(ev.id))) onLine(+ev.id); };
    const rate = clamp(+S.prefs.rate || 0.9, 0.7, 1.5);
    try {
      onLine(from);
      await tts.speak(list.map((t, k) => ({ text: t, id: String(from + k), language: 'en', rate })));
      if (live()) R.done(true);
    } catch (e) {
      if (!live()) return;
      if (e && e.code === 'not_granted') toast('Голос Claude отключён для этой страницы.');
      R.done(false);
    }
  },
  async say(text, btn, o = {}) {
    const t = plain(text).trim(); if (!t) return;
    const slow = o.slow ? 0.7 : 1;
    this.interrupt();
    if (this.btn) this.mark(this.btn, false);
    this.btn = btn || null;
    const useBrowser = this.ss && (this.voice || this.all === 0);
    if (useBrowser) {
      try {
        this.ss.cancel();
        const u = new SpeechSynthesisUtterance(t);
        if (this.voice) { u.voice = this.voice; u.lang = this.voice.lang.replace('_', '-'); } else u.lang = 'en-GB';
        u.rate = clamp((+S.prefs.rate || 0.9) * slow, 0.5, 1.5);
        u.onstart = () => this.mark(btn, true);
        u.onend = () => this.mark(btn, false);
        u.onerror = e => {
          this.mark(btn, false);
          if (e && /unavailable|not-supported/.test(e.error || '')) { this.all = 1; this.voice = null; this.say(text, btn, o); }
        };
        this.ss.speak(u); return;
      } catch { /* fall through to Claude's voice */ }
    }
    const tts = await this.claudeVoice();
    if (!tts) { toast('На этом устройстве нет английского голоса. Добавьте его в настройках языка или речи вашей системы.'); return; }
    try { this.mark(btn, true); await tts.speak(t, { language: 'en', rate: clamp((+S.prefs.rate || 0.9) * slow, 0.7, 1.5) }); }
    catch (e) { if (e && e.code === 'not_granted') toast('Голос Claude отключён для этой страницы.'); }
    finally { this.mark(btn, false); }
  }
};
const SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18.3 6.5a8 8 0 0 1 0 11"/></svg>';

/* ---------- deck ---------- */
let anki = [];
async function loadDeck() {
  const res = await fetch('decks/anki.json');
  if (!res.ok) throw new Error('deck ' + res.status);
  const arr = await res.json();
  anki = arr.filter(c => c && typeof c.id === 'string' && typeof c.ru === 'string');
  S.deckLoaded = true; rebuildDeck();
}
function rebuildDeck() {
  const mine = Object.values(S.mine).filter(c => c && typeof c.ru === 'string' && c.id).map((c, i) => ({
    id: String(c.id), deck: c.from === 'reading' ? 'reading' : 'mine', ru: String(c.ru), en: String(c.en || ''), pos: String(c.pos || ''), ex: String(c.ex || ''), exEn: String(c.exEn || ''),
    note: String(c.note || ''), src: String(c.ru), ord: 1e6 + (+c.created || i), user: true,
    ...(c.g ? { g: String(c.g) } : {}), ...(c.asp ? { asp: String(c.asp) } : {}), ...(c.pair ? { pair: String(c.pair) } : {})
  }));
  S.deck = [...anki, ...mine];
  S.byId = new Map(S.deck.map(c => [c.id, c]));
}
const GEN = { m: 'мужской род', f: 'женский род', n: 'средний род', pl: 'мн. число' };
const POSN = { adj: 'прилагательное', adv: 'наречие', conj: 'союз', particle: 'частица', prep: 'предлог', pron: 'местоимение', phrase: 'выражение', interj: 'междометие', noun: 'существительное', verb: 'глагол', other: 'служебное слово', name: 'имя собственное', num: 'числительное' };
function gramHTML(c) {
  const p = [];
  if (c.pos) p.push(POSN[c.pos] || c.pos);
  let h = esc(p.filter(Boolean).join(' · '));
  if (c.pair) h += ` · формы: ${c.pair.split('/').map(x => `<span class="ru">${esc(x)}</span>`).join(' / ')}`;
  return h;
}

/* ---------- study session ---------- */
const ses = { q: [], cur: null, revealed: false, shownAt: 0, extra: 0, undo: [], answered: 0, ok: 0, day: '' };
function buildQueue() {
  const now = Date.now(), due = [], learn = [], fresh = [];
  for (const c of S.deck) {
    const p = prog(c.id);
    if (p && p.susp) continue;
    if (isNew(p)) fresh.push(c);
    else if (p.st === 'learn' || p.st === 'relearn') learn.push(c);
    else if (p.due <= now) due.push(c);
  }
  const R = c => { const p = prog(c.id); return retrievability(Math.max(0, (now - p.last) / DAY), p.s || 1); };
  due.sort((a, b) => (isLeech(b) - isLeech(a)) || (R(a) - R(b)));
  const rank = c => isLeech(c) ? 0 : c.user ? 1 : 2;
  fresh.sort((a, b) => (rank(a) - rank(b)) || (a.ord - b.ord));
  const nw = fresh.slice(0, Math.max(0, S.prefs.newPerDay + ses.extra - newToday()));
  const q = learn.map(c => c.id);
  let i = 0, j = 0;
  while (i < due.length || j < nw.length) {
    for (let k = 0; k < 3 && i < due.length; k++) q.push(due[i++].id);
    if (j < nw.length) q.push(nw[j++].id);
  }
  return q;
}
function startSession() {
  if (ses.day && ses.day !== dayKey()) ses.extra = 0;
  ses.q = buildQueue(); ses.day = dayKey(); ses.cur = null; ses.revealed = false;
  nextCard(false);
}
function nextCard(spoken = true) {
  ses.cur = ses.q.shift() || null; ses.revealed = false; ses.shownAt = Date.now();
  renderStudy();
  const c = ses.cur && S.byId.get(ses.cur);
  if (c && spoken && S.prefs.autoWord && (navigator.userActivation ? navigator.userActivation.hasBeenActive : true)) speech.say(c.ru, $('#say-word'));
}
function reveal() {
  if (!ses.cur || ses.revealed) return;
  ses.revealed = true; renderStudy();
  const c = S.byId.get(ses.cur);
  if (c && S.prefs.autoEx && c.ex) speech.say(c.ex, $('#say-ex'));
}
function answer(g) {
  if (!ses.cur || !ses.revealed) return;
  const id = ses.cur, c = S.byId.get(id), p = prog(id), now = Date.now();
  if (!c) { nextCard(); return; }
  const n = outcomes(c, p, now)[g - 1];
  const wasReview = !!(p && p.st === 'review');
  const delta = { n: 1, nw: isNew(p) ? 1 : 0, rv: wasReview ? 1 : 0, rok: wasReview && g > 1 ? 1 : 0, ms: clamp(now - ses.shownAt, 0, 60000) };
  ses.undo.push({ id, prev: p ? clone(p) : null, q: [...ses.q], delta, ok: g > 1 });
  if (ses.undo.length > 40) ses.undo.shift();
  S.cards[id] = n; enqueue('cards/' + id);
  bumpDay(delta, 1);
  ses.answered++; if (g > 1) ses.ok++;
  if (n.st !== 'review') ses.q.splice(Math.min(3, ses.q.length), 0, id);
  nextCard();
}
function undo() {
  const u = ses.undo.pop(); if (!u) return;
  const now = Date.now();
  S.cards[u.id] = u.prev ? { ...u.prev, t: now } : { st: 'new', t: now };
  enqueue('cards/' + u.id);
  bumpDay(u.delta, -1);
  ses.answered = Math.max(0, ses.answered - 1); if (u.ok) ses.ok = Math.max(0, ses.ok - 1);
  ses.q = u.q; ses.cur = u.id; ses.revealed = false; ses.shownAt = now;
  renderStudy(); toast('Последний ответ отменён');
}
function renderCounts() {
  let nw = 0, lr = 0, du = 0;
  for (const id of [ses.cur, ...ses.q]) {
    if (!id) continue;
    const p = prog(id);
    if (isNew(p)) nw++; else if (p.st === 'review') du++; else lr++;
  }
  $('#n-new').textContent = nw; $('#n-learn').textContent = lr; $('#n-due').textContent = du;
}
function renderStudy() {
  if (!S.ready) return;
  DY.tick();
  $('#loading').hidden = true;
  const id = ses.cur, c = id && S.byId.get(id);
  $('#study').hidden = !c; $('#done').hidden = !!c;
  $('#undo').hidden = $('#undo2').hidden = !ses.undo.length;
  if (!c) { renderDone(); return; }
  renderCounts();
  const p = prog(id);
  $('#c-state').textContent = isNew(p) ? 'Новое' : p.st === 'review' ? 'Повторение' : 'Изучается';
  $('#c-leech').hidden = !isLeech(c);
  $('#c-word').textContent = c.ru;
  $('#ctx').innerHTML = rich(c.ex); $('#ctx-row').hidden = true;
  $('#ctx-btn').hidden = !c.ex || ses.revealed;
  $('#front-extra').hidden = ses.revealed;
  $('#c-en').textContent = c.en;
  $('#c-gram').innerHTML = gramHTML(c); $('#c-gram').hidden = !$('#c-gram').innerHTML;
  $('#c-lemma').hidden = !c.lemma;
  if (c.lemma) $('#c-lemma').innerHTML = `Словарная форма: <span class="ru">${esc(c.lemma)}</span>`;
  $('#c-exbox').hidden = !c.ex;
  $('#c-ex').innerHTML = rich(c.ex); $('#c-exen').textContent = c.exEn || '';
  $('#c-note').innerHTML = c.note ? noteHTML(c.note) : ''; $('#c-note').hidden = !c.note;
  const a = $('#answer'); a.hidden = !ses.revealed; a.classList.toggle('show', ses.revealed);
  $('#show').hidden = ses.revealed; $('#grades').hidden = !ses.revealed;
  if (ses.revealed) outcomes(c, p, Date.now()).forEach((x, k) => { $('#i' + (k + 1)).textContent = fmtIvl(x); });
}
function renderDone() {
  const now = Date.now(), t0 = dayStart(now);
  let tomorrow = 0, freshLeft = 0;
  for (const c of S.deck) {
    const p = prog(c.id);
    if (p && p.susp) continue;
    if (isNew(p)) freshLeft++;
    else if (p.st === 'review' && p.due >= t0 + DAY && p.due < t0 + 2 * DAY) tomorrow++;
  }
  const tot = dayTotals()[dayKey()] || { n: 0 };
  $('#done-line').textContent = tot.n ? `Сегодня вы ответили на ${tot.n} ${ru3(tot.n, 'карточку', 'карточки', 'карточек')}. Больше ничего повторять не нужно.` : 'Сейчас повторять нечего.';
  $('#done-next').textContent = `Завтра к повторению: ${tomorrow} · новых слов осталось: ${freshLeft}`;
  $('#more-new').hidden = !freshLeft;
  const lab = DY.nextFor('flashcards'), day = $('#done-day');   // during today's session, the next step comes first
  day.hidden = !lab; if (lab) day.textContent = lab;
  $('#more-new').classList.toggle('primary', !lab);
}
function dueTomorrow() {
  const t0 = dayStart(); let n = 0;
  for (const c of S.deck) { const p = prog(c.id); if (p && !p.susp && p.st === 'review' && p.due >= t0 + DAY && p.due < t0 + 2 * DAY) n++; }
  return n;
}

/* ---------- cards list ---------- */
let filter = 'all', listLimit = 150;
function statusOf(c, now) {
  const p = prog(c.id);
  if (p && p.susp) return ['Отложено', ''];
  if (isNew(p)) return ['Новое', ''];
  if (p.st !== 'review') return ['Изучается', 'due'];
  if (p.due <= now) return ['Пора повторить', 'due'];
  const d = Math.round((p.due - dayStart(now)) / DAY);
  return [d <= 1 ? 'Завтра' : d < 31 ? `Через ${d} дн.` : d < 365 ? `Через ${Math.round(d / 30.4)} мес.` : `Через ${+(d / 365).toFixed(1)} г.`, ''];
}
function renderList() {
  const q = fold($('#q').value.trim()), qe = $('#q').value.trim().toLowerCase(), now = Date.now();
  const rows = S.deck.filter(c => {
    const p = prog(c.id);
    if (filter === 'due' && !(p && !p.susp && !isNew(p) && (p.st !== 'review' || p.due <= now))) return false;
    if (filter === 'new' && !(isNew(p) && !(p && p.susp))) return false;
    if (filter === 'learned' && !(p && p.st === 'review')) return false;
    if (filter === 'leech' && !isLeech(c)) return false;
    if (filter === 'susp' && !(p && p.susp)) return false;
    if (q && !(fold(c.ru).includes(q) || fold(c.lemma || '').includes(q) || fold(c.src || '').includes(q) || c.en.toLowerCase().includes(qe))) return false;
    return true;
  });
  $('#list-meta').textContent = `${rows.length} из ${S.deck.length} ${ru3(S.deck.length, 'слова', 'слов', 'слов')}` + (rows.length > listLimit ? ` · показаны первые ${listLimit}` : '');
  $('#list').innerHTML = rows.slice(0, listLimit).map(c => {
    const [st, cls] = statusOf(c, now);
    return `<li data-id="${esc(c.id)}"><button class="row" aria-expanded="false"><span class="rw ru">${esc(c.ru)}</span><span class="re">${esc(c.en)}</span><span class="rs ${cls}${isLeech(c) ? ' lc' : ''}">${isLeech(c) ? 'Трудное · ' : ''}${esc(st)}</span></button></li>`;
  }).join('') + (rows.length > listLimit ? `<li><button class="row" id="list-more"><span class="re" style="grid-column:1/-1;text-align:center">Показать все (${rows.length})</span></button></li>` : '');
}
function detailHTML(c) {
  const p = prog(c.id);
  const facts = [];
  if (p && !isNew(p)) {
    facts.push(`Повторений: ${p.reps || 0}`);
    if (p.lapses) facts.push(`забыто: ${p.lapses} раз`);
    if (p.st === 'review') facts.push(`следующий интервал ${fmtIvl(p)}`);
  }
  return `<div class="more">
    <p class="gram" style="margin-top:10px">${gramHTML(c)}</p>
    ${c.lemma ? `<p class="gram">Словарная форма: <span class="ru">${esc(c.lemma)}</span></p>` : ''}
    ${c.ex ? `<p class="ex ru" style="margin-top:8px">${rich(c.ex)}</p><p class="muted" style="margin:2px 0 0">${esc(c.exEn)}</p>` : ''}
    ${c.note ? `<p class="note">${noteHTML(c.note)}</p>` : ''}
    ${facts.length ? `<p class="muted" style="font-size:13px;margin:10px 0 0">${esc(facts.join(' · '))}</p>` : ''}
    <div class="btns">
      <button class="btn" data-act="say">Слушать слово</button>
      ${c.ex ? '<button class="btn" data-act="sayex">Слушать предложение</button>' : ''}
      <button class="btn" data-act="susp">${p && p.susp ? 'Вернуть' : 'Отложить'}</button>
      ${p && !isNew(p) ? '<button class="btn" data-act="reset">Сбросить прогресс</button>' : ''}
      ${c.user ? '<button class="btn" data-act="edit">Изменить</button><button class="btn danger" data-act="del">Удалить</button>' : ''}
    </div></div>`;
}
function cardAction(act, c, li) {
  const now = Date.now(), p = prog(c.id);
  if (act === 'say') speech.say(c.ru, null);
  else if (act === 'sayex') speech.say(c.ex, null);
  else if (act === 'susp') {
    const n = p ? { ...p, t: now } : { st: 'new', t: now };
    if (n.susp) delete n.susp; else n.susp = 1;
    S.cards[c.id] = n; enqueue('cards/' + c.id);
    toast(n.susp ? 'Отложено: карточка не появится, пока вы её не вернёте' : 'Снова в очереди на изучение');
    afterCardEdit(li, c);
  } else if (act === 'reset') {
    confirmDlg('Сбросить карточку?', `<p><span class="ru">${esc(c.ru)}</span> снова станет новым словом.</p>`, 'Сбросить', () => {
      S.cards[c.id] = { st: 'new', t: Date.now() }; enqueue('cards/' + c.id); afterCardEdit(li, c);
    });
  } else if (act === 'edit') wordDialog(S.mine[c.id]);
  else if (act === 'del') {
    confirmDlg('Удалить слово?', `<p><span class="ru">${esc(c.ru)}</span> и его прогресс будут удалены.</p>`, 'Удалить', () => {
      delete S.mine[c.id]; enqueue('mine/' + c.id); rebuildDeck(); ses.q = ses.q.filter(x => x !== c.id); renderList();
    }, true);
  }
}
function afterCardEdit(li, c) {
  ses.q = ses.q.filter(x => x !== c.id);
  if (ses.answered === 0 && !ses.revealed) startSession();
  renderList();
  const nli = $(`#list li[data-id="${CSS.escape(c.id)}"]`);
  if (nli) openRow(nli);
}
function openRow(li) {
  const c = S.byId.get(li.dataset.id); if (!c) return;
  const btn = $('.row', li), open = btn.getAttribute('aria-expanded') === 'true';
  $('.more', li)?.remove();
  btn.setAttribute('aria-expanded', String(!open));
  if (!open) li.insertAdjacentHTML('beforeend', detailHTML(c));
}

/* ---------- add / edit your own words ---------- */
function wordDialog(existing) {
  const w = existing || { pos: 'noun' };
  const po = { noun: 'Существительное', verb: 'Глагол', adj: 'Прилагательное', adv: 'Наречие', phrase: 'Выражение', other: 'Другое' };
  if (w.pos && !po[w.pos]) { const n = POSN[w.pos] || w.pos; po[w.pos] = n[0].toUpperCase() + n.slice(1); }
  const posOpts = Object.entries(po).map(([k, v]) => `<option value="${esc(k)}"${w.pos === k ? ' selected' : ''}>${esc(v)}</option>`).join('');
  openDlg(`<h2>${existing ? 'Изменить слово' : 'Добавить слово'}</h2>
    <label for="w-ru">Английское слово</label><input type="text" id="w-ru" class="ru-input" autocomplete="off" lang="en" value="${esc(w.ru || '')}">
    <p class="preview ru" id="w-prev" hidden></p>
    <label for="w-en">Перевод на русский</label><input type="text" id="w-en" autocomplete="off" value="${esc(w.en || '')}">
    <label for="w-pos">Часть речи</label><select id="w-pos">${posOpts}</select>
    <label for="w-ex">Пример (необязательно)</label><input type="text" id="w-ex" class="ru-input" lang="en" autocomplete="off" value="${esc(w.ex || '')}">
    <p class="help">Возьмите слово в звёздочки, чтобы выделить его: I drink *milk*.</p>
    <label for="w-exen">Перевод примера</label><input type="text" id="w-exen" autocomplete="off" value="${esc(w.exEn || '')}">
    <label for="w-note">Заметка (необязательно)</label><textarea id="w-note" class="note-input" rows="4" autocomplete="off">${esc(w.note || '')}</textarea>
    <div class="acts"><button class="btn" data-close>Отмена</button><button class="btn primary" id="w-save">${existing ? 'Сохранить' : 'Добавить'}</button></div>`);
  const prev = () => { $('#w-prev').textContent = stressify($('#w-ru').value); };
  $('#w-ru').addEventListener('input', prev); prev();
  $('#w-save').addEventListener('click', () => {
    const ru = stressify($('#w-ru').value.trim()), en = $('#w-en').value.trim();
    if (!ru || !en) { toast('Заполните английское слово и его перевод.'); return; }
    const now = Date.now(), id = existing ? existing.id : 'u' + rid(), pos = $('#w-pos').value;
    const keep = existing ? { ...existing } : {};
    if (existing && existing.pos !== pos) { delete keep.g; delete keep.asp; delete keep.pair; }
    S.mine[id] = { ...keep, id, ru, en, pos, ex: stressify($('#w-ex').value.trim()), exEn: $('#w-exen').value.trim(), note: $('#w-note').value.replace(/\r\n?/g, '\n').trim(), created: existing ? existing.created : now, t: now };
    enqueue('mine/' + id); rebuildDeck(); closeDlg(); renderList();
    if (!existing && ses.answered === 0 && !ses.revealed) startSession();
    toast(existing ? 'Сохранено' : 'Добавлено в ваш словарь');
  });
  setTimeout(() => $('#w-ru')?.focus(), 30);
}

/* ---------- drills: gap sentences with four options (cases and verbs) ---------- */
const CN = { nom: 'Nominative', gen: 'Genitive', dat: 'Dative', acc: 'Accusative', ins: 'Instrumental', prep: 'Prepositional' };
const CASE_ORDER = ['nom', 'gen', 'dat', 'acc', 'ins', 'prep'];
const caseOf = c => c === 'loc' ? 'prep' : c;   // the -у́ locative counts as prepositional
const CIVL = [1, 3, 7, 16, 35, 80];             // days until a sentence answered right comes back
function labText(l) {
  const fixed = { 'prep-e': 'the ordinary prepositional ending -е', 'no-n': 'the form without н', alt: 'a tempting wrong form' };
  if (fixed[l]) return fixed[l];
  const [c, n] = l.split('.');
  if (!CN[c]) return 'another form';
  return `the ${CN[c].toLowerCase()}${n ? (n === 'pl' ? ' plural' : ' singular') : ''}`;
}
function caseTitle(it) {
  if (it.c === 'loc') return ['Prepositional', 'with the ending -у́'];
  return [CN[it.c], it.n === 'pl' ? 'plural' : 'singular'];
}
function patName(p) {
  if (p === 'loc') return 'Prepositional with -у́ (в лесу́, на полу́)';
  if (p === 'num') return 'Numbers and quantities';
  if (p === 'place') return 'Place names: в, из and на (in, from, to)';
  if (p.startsWith('pp.')) return `Personal pronouns, ${CN[p.slice(3)].toLowerCase()}`;
  const [c, n, g, a] = p.split('.');
  let t = `${CN[c]} ${n === 'pl' ? 'plural' : 'singular'}`;
  if (g === 'anim' || a === 'anim') t += n === 'pl' ? ', animate' : ', animate masculine';
  else if (GEN[g]) t += ', ' + GEN[g];
  return t;
}
const VHEAD = { be: 'Глагол to be', art: 'Артикли', pres: 'Present Simple', cont: 'Present Continuous', past: 'Past Simple', fut: 'Будущее время', perf: 'Present Perfect', ques: 'Вопросы и отрицания', prep: 'Предлоги', modal: 'Модальные глаголы' };
const VHEAD_ORDER = ['be', 'art', 'pres', 'cont', 'past', 'fut', 'perf', 'ques', 'prep', 'modal'];
const VPAT = {
  'be.form': 'Формы am, is, are', 'be.past': 'Was и were',
  'art.a': 'Артикль a / an', 'art.the': 'Артикль the', 'art.zero': 'Когда артикль не нужен',
  'pres.s': 'Окончание -s: he works', 'pres.do': 'Do и does в вопросах и отрицаниях',
  'cont.form': 'Форма be + -ing', 'cont.vs': 'Present Continuous или Present Simple',
  'past.reg': 'Правильные глаголы: -ed', 'past.irr': 'Неправильные глаголы (went, saw, bought)', 'past.did': 'Did в вопросах и отрицаниях',
  'fut.will': 'Will', 'fut.going': 'Going to', 'fut.if': 'После if и when: настоящее время',
  'perf.form': 'Форма have + третья форма', 'perf.since': 'For и since', 'perf.vs': 'Present Perfect или Past Simple',
  'ques.order': 'Порядок слов в вопросе', 'ques.neg': 'Одно отрицание, а не два',
  'prep.time': 'Предлоги времени: in, on, at', 'prep.place': 'Предлоги места: in, on, at',
  'modal.can': 'Can', 'modal.must': 'Must и have to', 'modal.should': 'Should'
};
const VCAT = { tense: 'не то время', pers: 'не то лицо или число', form: 'неверная форма', aux: 'не тот вспомогательный глагол', art: 'не тот артикль', order: 'не тот порядок слов', prep: 'не тот предлог', neg: 'лишнее или не то отрицание', mod: 'не тот модальный глагол' };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* the answer ledger: every answer, one document per ISO week per device */
function weekKey(ts) {
  const d = shifted(ts); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));           // Thursday of this week
  const y = d.getFullYear(), w1 = new Date(y, 0, 4); w1.setHours(12, 0, 0, 0);
  const wk = 1 + Math.round(((d - w1) / DAY - 3 + (w1.getDay() + 6) % 7) / 7);
  return `${y}-W${pad(wk)}`;
}
const logTimers = {};
function logDirty(k) { clearTimeout(logTimers[k]); logTimers[k] = setTimeout(() => { delete logTimers[k]; enqueue('clog/' + k); }, 5000); }
function logPush(entry) {
  const key = weekKey(entry[0]) + '~' + S.dev;
  const L = S.clog[key] || (S.clog[key] = { w: key.split('~')[0], dev: S.dev, a: [], t: 0 });
  L.a.push(entry); L.t = Date.now(); saveLocal(); logDirty(key);
  return key;
}
function logPop(key, entry) {
  const L = S.clog[key]; if (!L) return;
  const i = L.a.findIndex(x => x[0] === entry[0] && x[1] === entry[1]);
  if (i >= 0) { L.a.splice(i, 1); L.t = Date.now(); saveLocal(); logDirty(key); }
}
function pruneLog(key) { // once a past week is safely in the account, drop the local copy
  const L = S.clog[key];
  if (L && L.w < weekKey(Date.now() - 21 * DAY) && !sync.q.has('clog/' + key) && !logTimers[key]) { delete S.clog[key]; saveLocal(); }
}

function makeDrill(cfg) {
  const el = id => $('#' + cfg.P + '-' + id);
  const D = { items: [], byId: new Map(), loaded: false, failed: false };
  const cp = id => { const p = S.cst[id]; return p && (p.t || 0) >= (S.prefs[cfg.resetPref] || 0) && p.n ? p : null; };
  const stateOf = id => { const p = cp(id); return !p ? 'Новое' : p.h.endsWith('0') ? 'Ошибка в прошлый раз' : 'Уже встречалось'; };
  const focusOk = f => !!cfg.focus[f];
  const pool = f => D.items.filter(it => (!cfg.usable || cfg.usable(it)) && (f === 'mix' || cfg.inFocus(it, f)));
  const rnd = { q: [], i: 0, cur: null, opts: [], answered: false, choice: -1, n: 0, ok: 0, misses: [], undo: [], extra: 0, done: false, focus: 'mix', shownAt: 0, state: '', dn: 0, dday: '' };
  // weak spots: recent answers, the latest counting most
  function recent(items) {
    let miss = 0, all = 0;
    for (const it of items) {
      const p = cp(it.id); if (!p || !p.h) continue;
      for (let k = 0; k < p.h.length; k++) { const w = Math.pow(0.85, p.h.length - 1 - k); all += w; if (p.h[k] === '0') miss += w; }
    }
    return { miss, all };
  }
  const weakness = items => { const r = recent(items); return (r.miss + 1) / (r.all + 3); };
  async function load() {
    try {
      const res = await fetch(cfg.file);
      if (!res.ok) throw new Error(cfg.file + ' ' + res.status);
      const raw = await res.json();
      let arr = cfg.parse ? cfg.parse(raw) : raw;
      if (cfg.more) { try { arr = arr.concat(await cfg.more()); } catch { /* the extra items are optional */ } }
      D.items = arr.filter(x => x && typeof x.id === 'string' && typeof x.ans === 'string' && Array.isArray(x.opts));
      D.byId = new Map(D.items.map(x => [x.id, x]));
      D.loaded = true;
    } catch { D.failed = true; }
    refreshView();
  }
  function buildRound(focus, size = 0) {
    const now = Date.now(), N = size || clamp(+S.prefs.caseRound || 20, 5, 50), its = pool(focus);
    const ready = it => { const p = cp(it.id); return !p || (p.due || 0) <= now; };
    const picked = new Set(), q = [];
    // sentences missed last time come back first, up to a third of the round
    const retry = its.filter(it => { const p = cp(it.id); return p && p.h.endsWith('0') && (p.due || 0) <= now; })
      .sort((a, b) => cp(a.id).due - cp(b.id).due).slice(0, Math.round(N * 0.3));
    for (const it of retry) { q.push(it.id); picked.add(it.id); }
    // the rest: pick a kind of sentence, the weaker the likelier, then a sentence of that kind
    const byPat = new Map();
    for (const it of its) (byPat.get(it.pat) || byPat.set(it.pat, []).get(it.pat)).push(it);
    const wt = new Map([...byPat].map(([p, list]) => [p, 0.3 + 2 * weakness(list)]));
    while (q.length < N) {
      let relaxed = false;
      let pats = [...byPat.keys()].filter(p => byPat.get(p).some(it => !picked.has(it.id) && ready(it)));
      if (!pats.length) { relaxed = true; pats = [...byPat.keys()].filter(p => byPat.get(p).some(it => !picked.has(it.id))); }
      if (!pats.length) break;
      let r = Math.random() * pats.reduce((t, p) => t + wt.get(p), 0), pat = pats[pats.length - 1];
      for (const p of pats) { r -= wt.get(p); if (r <= 0) { pat = p; break; } }
      let cand = byPat.get(pat).filter(it => !picked.has(it.id) && (relaxed || ready(it)));
      if (relaxed) cand = cand.sort((a, b) => (cp(a.id)?.last || 0) - (cp(b.id)?.last || 0)).slice(0, 3);
      const it = cand[Math.floor(Math.random() * cand.length)];
      q.push(it.id); picked.add(it.id);
    }
    return shuffle(q);
  }
  function followUp(it) { // after a miss: another sentence of the same kind, a little later in the round
    const now = Date.now(), inRound = new Set(rnd.q);
    const cand = pool(rnd.focus).filter(x => x.pat === it.pat && !inRound.has(x.id));
    if (!cand.length) return null;
    const fresh = cand.filter(x => { const p = cp(x.id); return !p || (p.due || 0) <= now; });
    const list = fresh.length ? fresh : cand;
    return list[Math.floor(Math.random() * list.length)].id;
  }
  function start(dn = 0) { // dn: a short round for today's session, every kind mixed, weakest first
    rnd.dn = dn; rnd.dday = dn ? dayKey() : '';
    rnd.focus = dn ? 'mix' : focusOk(S.prefs[cfg.focusPref]) ? S.prefs[cfg.focusPref] : 'mix';
    rnd.q = buildRound(rnd.focus, dn); rnd.i = 0; rnd.n = 0; rnd.ok = 0; rnd.misses = []; rnd.undo = []; rnd.extra = 0; rnd.done = false;
    show();
  }
  function show() {
    rnd.cur = rnd.q[rnd.i] || null; rnd.answered = false; rnd.choice = -1; rnd.shownAt = Date.now();
    const it = rnd.cur && D.byId.get(rnd.cur);
    rnd.done = !it; rnd.state = it ? stateOf(it.id) : '';
    rnd.opts = it ? shuffle([{ t: it.ans, ok: true, lab: 'ok' }, ...it.opts.map(o => ({ t: o[0], ok: false, lab: o[1], desc: o[2] || '' }))]) : [];
    render();
  }
  const sentenceOf = (it, inner) => esc(it.pre) + inner + esc(it.post);
  const fullSentence = it => cfg.full ? cfg.full(it) : it.pre + it.ans + it.post;
  function answer(k) {
    if (!rnd.cur || rnd.answered) return;
    const it = D.byId.get(rnd.cur), o = rnd.opts[k];
    if (!it || !o) return;
    const now = Date.now(), ok = o.ok, ms = clamp(now - rnd.shownAt, 0, 120000);
    const p = cp(it.id), prev = S.cst[it.id] ? clone(S.cst[it.id]) : null;
    const n = { n: ((p && p.n) || 0) + 1, ok: ((p && p.ok) || 0) + (ok ? 1 : 0), ms: ((p && p.ms) || 0) + ms, last: now, t: now };
    n.h = (((p && p.h) || '') + (ok ? '1' : '0')).slice(-12);
    n.s = ok ? ((p && p.s) || 0) + 1 : 0;
    n.due = ok ? dayStart(now) + CIVL[Math.min(n.s, CIVL.length) - 1] * DAY : now + 10 * MIN;
    n.w = { ...((p && p.w) || {}) };
    if (!ok) n.w[o.lab] = (n.w[o.lab] || 0) + 1;
    S.cst[it.id] = n; enqueue('cst/' + it.id);
    const entry = [now, it.id, ok ? 'ok' : o.lab, ms];
    const wk = logPush(entry);
    bumpDay({ [cfg.day[0]]: 1, [cfg.day[1]]: ok ? 1 : 0, [cfg.day[2]]: ms }, 1);
    rnd.answered = true; rnd.choice = k; rnd.n++;
    if (ok) rnd.ok++; else rnd.misses.push(it.id);
    let added = null;
    if (!ok && rnd.extra < (rnd.dn ? 2 : 5)) { added = followUp(it); if (added) { rnd.q.splice(Math.min(rnd.i + 3, rnd.q.length), 0, added); rnd.extra++; } }
    rnd.undo.push({ id: it.id, prev, entry, wk, ok, added, opts: rnd.opts, i: rnd.i });
    if (rnd.undo.length > 40) rnd.undo.shift();
    render();
    const why = el('why');
    if (why && window.innerWidth < 700) why.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el('next')?.focus({ preventScroll: true });
    if (cfg.sayAfter ? cfg.sayAfter(it) : S.prefs.caseAudio) speech.say(fullSentence(it), el('say'));
  }
  function next() {
    if (!rnd.answered) return;
    rnd.i++; show();
    if (window.innerWidth < 700) window.scrollTo({ top: 0 });
  }
  function undo() {
    const u = rnd.undo.pop(); if (!u) return;
    const now = Date.now();
    S.cst[u.id] = u.prev && (u.prev.t || 0) >= (S.prefs[cfg.resetPref] || 0) ? { ...u.prev, t: now } : { t: now };
    enqueue('cst/' + u.id);
    logPop(u.wk, u.entry);
    bumpDay({ [cfg.day[0]]: 1, [cfg.day[1]]: u.ok ? 1 : 0, [cfg.day[2]]: u.entry[3] }, -1);
    rnd.n = Math.max(0, rnd.n - 1);
    if (u.ok) rnd.ok = Math.max(0, rnd.ok - 1);
    else { const j = rnd.misses.lastIndexOf(u.id); if (j >= 0) rnd.misses.splice(j, 1); }
    if (u.added) { const j = rnd.q.indexOf(u.added, u.i + 1); if (j > u.i) { rnd.q.splice(j, 1); rnd.extra = Math.max(0, rnd.extra - 1); } }
    rnd.i = u.i; rnd.cur = u.id; rnd.opts = u.opts; rnd.answered = false; rnd.choice = -1; rnd.done = false; rnd.shownAt = now; rnd.state = stateOf(u.id);
    render(); toast('Последний ответ отменён');
  }
  function key(e) {
    const k = e.key;
    if (rnd.done) { if ((k === 'u' || k === 'U') && rnd.undo.length) undo(); return; }
    if (cfg.key && cfg.key(e, D.byId.get(rnd.cur))) return;
    if (/^[1-4]$/.test(k)) { if (!rnd.answered && +k <= rnd.opts.length) { e.preventDefault(); answer(+k - 1); } }
    else if (k === ' ' || k === 'Enter') {
      if (!rnd.answered) return;                            // a focused option button handles its own key
      if (e.target.closest('a,button') && e.target !== el('next') && k === 'Enter') return;
      if (e.target === el('next')) return;                  // the button's own click moves on
      e.preventDefault(); next();
    }
    else if ((k === 's' || k === 'S') && rnd.answered) { const it = D.byId.get(rnd.cur); if (it) speech.say(fullSentence(it), el('say')); }
    else if (k === 'u' || k === 'U') undo();
  }
  function render() {
    const loading = el('loading');
    if (D.failed) { loading.hidden = false; loading.textContent = 'Не удалось загрузить предложения. Перезагрузите страницу.'; el('main').hidden = true; el('done').hidden = true; return; }
    if (!D.loaded || !S.ready) return;
    loading.hidden = true;
    if (!rnd.q.length && !rnd.done) { start(rnd.dn); return; }
    DY.tick();
    el('focus').value = rnd.focus;
    if (cfg.onRender) cfg.onRender(rnd.focus);
    if (rnd.done) { el('main').hidden = true; renderDone(); return; }
    el('main').hidden = false; el('done').hidden = true;
    const it = D.byId.get(rnd.cur); if (!it) return;
    const total = rnd.q.length;
    el('prog').innerHTML = `Вопрос <b>${rnd.i + 1}</b> из ${total} · верно: <b>${rnd.ok}</b>`;
    el('bar').style.width = `${Math.round(100 * (rnd.i + (rnd.answered ? 1 : 0)) / total)}%`;
    el('tag').textContent = cfg.tag ? cfg.tag(it) : cfg.focus[rnd.focus];
    el('state').textContent = rnd.state || stateOf(it.id);
    el('undo').hidden = !rnd.undo.length;
    if (cfg.prompt) el('sent').innerHTML = cfg.prompt(it, rnd.answered);
    else if (!rnd.answered) {
      const h = cfg.hint(it);
      el('sent').innerHTML = sentenceOf(it, `<span class="gap" role="img" aria-label="gap">&nbsp;</span>${h ? ` <span class="base${h.en ? ' en' : ''}"${h.en ? ' lang="ru"' : ' lang="en"'}>(${esc(h.text)})</span>` : ''}`);
    } else {
      el('sent').innerHTML = sentenceOf(it, `<mark class="right">${esc(it.ans)}</mark>`);
    }
    if (cfg.help) el('help').textContent = cfg.help(it);
    el('help').hidden = rnd.answered;
    const lang = cfg.optLang ? cfg.optLang(it) : 'ru';
    el('opts').classList.toggle('long', !!(cfg.longOpts && cfg.longOpts(it)));
    el('opts').innerHTML = rnd.opts.map((o, k) => {
      let cls = '';
      if (rnd.answered) cls = o.ok ? 'right' : k === rnd.choice ? 'wrong' : 'dim';
      const mark = rnd.answered && o.ok ? '✓' : rnd.answered && k === rnd.choice ? '✗' : String(k + 1);
      return `<button class="opt4 ${cls}" data-k="${k}"${rnd.answered ? ' disabled' : ''}><span class="k" aria-hidden="true">${mark}</span><span class="${lang}" lang="${lang === 'ru' ? 'en' : 'ru'}">${esc(o.t)}</span></button>`;
    }).join('');
    const why = el('why');
    why.hidden = !rnd.answered; why.classList.toggle('show', rnd.answered);
    el('actions').hidden = !rnd.answered;
    if (!rnd.answered) {
      why.innerHTML = '';
      const pk = rnd.i + ':' + rnd.cur;   // play a new question once, when it is first on screen
      if (cfg.autoPlay && cfg.autoPlay() && view === cfg.view && rnd.playedKey !== pk) { rnd.playedKey = pk; cfg.play(it); }
      return;
    }
    const chosen = rnd.opts[rnd.choice], right = chosen && chosen.ok;
    if (cfg.whyHTML) {
      why.innerHTML = cfg.whyHTML(it, chosen, right);
      el('say')?.addEventListener('click', () => speech.say(fullSentence(it), el('say')));
      return;
    }
    const [cname, sub] = cfg.title(it), extra = cfg.extra(it);
    why.innerHTML = `
      <p class="verdict${right ? '' : ' no'}">${right ? '✓ Верно!' : `✗ Не совсем. <small>Вы выбрали: ${ruSpans(cfg.chose(chosen))}.</small>`}</p>
      <p class="cname"><b>${esc(cname)}</b> · ${ruSpans(sub)}</p>
      <p class="whytext">${ruSpans(it.why)}</p>
      ${extra ? `<p class="chg">${ruSpans(extra)}</p>` : ''}
      ${cfg.whyLink ? `<p class="th-whylink"><a href="#theory/${cfg.whyLink(it)}">Почему? Прочитать правило ›</a></p>` : ''}
      <div class="example"><p class="ex ru">${sentenceOf(it, `<mark>${esc(it.ans)}</mark>`)}</p><button class="say small" id="${cfg.P}-say" aria-label="Слушать предложение (S)" title="Слушать предложение (S)">${SPEAKER}</button><p class="ex-en">${esc(it.en)}</p></div>`;
    el('say').addEventListener('click', () => speech.say(fullSentence(it), el('say')));
  }
  function renderDone() {
    const box = el('done'); box.hidden = false;
    if (!rnd.n && cfg.emptyHTML && !pool(rnd.focus).length) { box.innerHTML = cfg.emptyHTML(rnd.focus); if (cfg.bindEmpty) cfg.bindEmpty(box); return; }
    const dayNext = DY.nextFor(cfg.view);
    const weak = weakSpots(1)[0];
    const misses = [...new Set(rnd.misses)].map(id => D.byId.get(id)).filter(Boolean);
    box.innerHTML = `
      <p class="big">Готово!</p>
      <p>${rnd.n ? `Верно ${rnd.ok} из ${rnd.n}` : 'Раунд завершён'}${rnd.n ? ` (${Math.round(100 * rnd.ok / rnd.n)}%)` : ''}.</p>
      ${weak ? `<p class="muted">Самое слабое место сейчас: ${ruSpans(weak.name)}. Такие вопросы будут встречаться чаще.</p>` : ''}
      ${misses.length ? `<ul class="misses">${misses.map(it => { if (cfg.missHTML) return cfg.missHTML(it); const [c, s2] = cfg.title(it); return `<li><span class="ru">${sentenceOf(it, `<mark>${esc(it.ans)}</mark>`)}</span><small>${esc(c)} · ${ruSpans(s2)}</small></li>`; }).join('')}</ul>` : ''}
      <div class="row-btns">
        ${dayNext ? `<button class="btn primary" data-daynext>${esc(dayNext)}</button>` : ''}
        <button class="btn${dayNext ? '' : ' primary'}" id="${cfg.P}-again">Ещё раунд</button>
        <a class="btn" href="#progress">Мой прогресс</a>
        ${rnd.undo.length ? `<button class="btn" id="${cfg.P}-undo2">Отменить последний ответ</button>` : ''}
      </div>`;
    el('again').addEventListener('click', () => { start(); window.scrollTo({ top: 0 }); });
    el('undo2')?.addEventListener('click', undo);
  }
  function weakSpots(limit = 5) {
    const byPat = new Map();
    for (const it of D.items) (byPat.get(it.pat) || byPat.set(it.pat, []).get(it.pat)).push(it);
    const out = [];
    for (const [pat, its] of byPat) {
      let r = 0, a = 0;
      for (const it of its) { const p = cp(it.id); if (p && p.h) for (const ch of p.h) { a++; if (ch === '1') r++; } }
      if (a >= 4 && r / a < 0.85) out.push({ pat, name: cfg.patName(pat), r, a, acc: r / a });
    }
    return out.sort((x, y) => x.acc - y.acc || y.a - x.a).slice(0, limit);
  }
  function soft() { if (!rnd.n && !rnd.answered) { rnd.q = []; rnd.done = false; } }  // untouched round: rebuild it from the merged state
  function hard() { rnd.q = []; rnd.done = false; rnd.dn = 0; }
  function daily(n) { // today's session asks for n more questions; a short round already under way today is kept
    if (rnd.dn && rnd.dday === dayKey() && rnd.q.length && !rnd.done) return;
    rnd.dn = clamp(n, 1, 50); rnd.q = []; rnd.done = false;
  }
  function bindUI() {
    el('opts').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b && !b.disabled) answer(+b.dataset.k); });
    el('next').addEventListener('click', next);
    el('undo').addEventListener('click', undo);
    el('focus').addEventListener('change', e => { setPref(cfg.focusPref, focusOk(e.target.value) ? e.target.value : 'mix'); start(); });
  }
  function practise(f) { setPref(cfg.focusPref, focusOk(f) ? f : 'mix'); hard(); }
  return { cfg, D, rnd, cp, load, render, key, start, soft, hard, daily, bindUI, weakSpots, practise, pool };
}

const CASES = makeDrill({
  P: 'k', file: 'decks/cases.json', focusPref: 'caseFocus', resetPref: 'caseResetAt', day: ['cn', 'cok', 'cms'], view: 'cases',
  focus: { mix: 'All cases', nom: 'Nominative', gen: 'Genitive', dat: 'Dative', acc: 'Accusative', ins: 'Instrumental', prep: 'Prepositional', num: 'Numbers and quantities', pron: 'Personal pronouns', place: 'Place names: в, из, на' },
  inFocus: (it, f) => f === 'num' ? it.pat === 'num' : f === 'pron' ? it.pat.startsWith('pp.') : f === 'place' ? it.pat === 'place' : caseOf(it.c) === f,
  hint: it => ({ text: it.base, en: false }),
  title: caseTitle,
  extra: it => it.c !== 'nom' && it.chg ? it.chg : '',
  chose: o => o.desc || labText(o.lab),
  whyLink: theoryHref,
  patName
});
/* verbs from the reading texts: every verb form in a story is a gap sentence, practised once the verb is added */
const VR = { verbs: {}, byLem: new Map(), loaded: false };
const vrOn = vid => !!(S.vadd[vid] && S.vadd[vid].on);
const vrAdded = () => Object.keys(VR.verbs).filter(vrOn);
function vrSet(vids, on) {
  const now = Date.now(); let n = 0;
  for (const vid of vids) { if (!VR.verbs[vid] || vrOn(vid) === !!on) continue; S.vadd[vid] = { id: vid, on: on ? 1 : 0, t: now }; sync.q.add('vadd/' + vid); n++; }
  if (n) { enqueue([...sync.q][0]); VB.soft(); }
  return n;
}
const vrOfLex = L => L && /^verb/.test(L[1] || '') ? VR.byLem.get(L[0] + '\t' + L[1]) || VR.byLem.get(L[0]) || null : null; // lemma alone when only one verb has it
const VB = makeDrill({
  P: 'g', file: 'decks/verbs.json', focusPref: 'verbFocus', resetPref: 'verbResetAt', day: ['vn', 'vok', 'vms'], view: 'verbs',
  focus: { mix: 'Вся грамматика', be: 'Глагол to be', art: 'Артикли', pres: 'Present Simple', cont: 'Present Continuous', past: 'Past Simple', fut: 'Будущее время', perf: 'Present Perfect', ques: 'Вопросы и отрицания', prep: 'Предлоги', modal: 'Модальные глаголы' },
  inFocus: (it, f) => it.k === f,
  usable: it => it.k !== 'rd' || vrOn(it.lem),
  more: async () => {
    const res = await fetch('decks/vread.json'); if (!res.ok) return [];
    const o = await res.json();
    VR.verbs = o.verbs || {}; VR.byLem = new Map(Object.entries(VR.verbs).map(([id, v]) => [v[0] + '\t' + v[1], id]));
    const nl = new Map(); for (const [id, v] of Object.entries(VR.verbs)) nl.set(v[0], nl.has(v[0]) ? null : id);
    for (const [l, id] of nl) if (id) VR.byLem.set(l, id);
    VR.loaded = true;
    setTimeout(() => RD.remote(), 0);
    return (o.items || []).map(it => ({ ...it, hint: it.hint }));
  },
  onRender: f => {
    const box = $('#g-rdnote'); if (!box) return;
    const n = vrAdded().length, all = Object.keys(VR.verbs).length;
    box.hidden = f !== 'rd' || !n;
    if (!box.hidden) box.innerHTML = '';
  },
  emptyHTML: f => {
    const read = RD.readIds(), fromRead = vrFromTexts(read).filter(v => !vrOn(v)), all = Object.keys(VR.verbs).length;
    return `<p class="big">Грамматика</p>
      <p>Здесь пока нечего тренировать.</p>
      <div class="row-btns"><a class="btn" href="#theory">Открыть теорию</a></div>`;
  },
  bindEmpty: box => {
    box.querySelector('[data-vr-read]')?.addEventListener('click', () => { const n = vrSet(vrFromTexts(RD.readIds()), true); VB.start(); });
    box.querySelector('[data-vr-all]')?.addEventListener('click', () => { vrSet(Object.keys(VR.verbs), true); VB.start(); });
  },
  hint: it => it.hint ? { text: it.hint, en: !!it.hen } : null,
  title: it => [VHEAD[it.k] || 'Грамматика', String(it.ad || '')],
  tag: it => VB.cfg.focus[VB.rnd.focus] || 'Грамматика',
  extra: it => it.tbl || '',
  chose: o => o.desc ? o.desc : `${o.t} — ${VCAT[o.lab] || 'другая форма'}`,
  whyLink: verbTheoryHref,
  patName: p => VPAT[p] || p
});

/* listening: hear a sentence, then choose; built from the reading texts */
function vrFromTexts(ids) { // the verbs (with practice sentences) in the given texts
  const want = new Set(ids), out = new Set();
  for (const it of VB.D.items) if (it.k === 'rd' && want.has(it.rd)) out.add(it.lem);
  return [...out];
}
const LKIND = { w: 'Поймай слово', d: 'Какое предложение?', m: 'Что это значит?' };
const LPAT = { 'w.noun': 'Существительные на слух', 'w.verb': 'Глаголы на слух', 'w.adj': 'Прилагательные на слух', 'w.art': 'Артикли на слух', d: 'Какое предложение прозвучало', m: 'Смысл предложения' };
const LCASE = { nom: 'nominative', gen: 'genitive', dat: 'dative', acc: 'accusative', inst: 'instrumental', prep: 'prepositional' };
const LPERS = { sg1: 'я', sg2: 'ты', sg3: 'он/она', pl1: 'мы', pl2: 'вы', pl3: 'они' };
const LGEN = { m: 'masculine', f: 'feminine', n: 'neuter', pl: 'plural' };
function lDesc(code, asp) { // the deck already says, in Russian, what a wrong option is
  return String(code || '') || 'другая форма';
  const c = String(code || '');
  if (c.startsWith('end:')) return `the ending -${c.slice(4)}`;
  const parts = c.split('|');
  if (/^(pres|past)\./.test(parts[0])) {
    return parts.map(x => { const [t, y] = x.split('.'); return t === 'past' ? `the past, ${LGEN[y] || y}` : `the ${asp === 'pf' ? 'future' : 'present'}, ${LPERS[y] || y} form`; }).join(' or ');
  }
  const by = { sg: [], pl: [] };
  for (const x of parts) { const [cs, n] = x.split('.'); if (by[n] && LCASE[cs]) by[n].push(LCASE[cs]); }
  return ['sg', 'pl'].filter(n => by[n].length).map(n => `the ${by[n].join('/')} ${n === 'sg' ? 'singular' : 'plural'}`).join(' or ') || 'another form';
}
const lowerFirst = t => /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
function lPlay(slow) {
  const it = LIS.D.byId.get(LIS.rnd.cur); if (!it) return;
  speech.say(it.ru, slow ? $('#l-slow') : $('#l-play'), { slow });
}
const LIS = makeDrill({
  P: 'l', file: 'decks/listening.json', focusPref: 'listenFocus', resetPref: 'listenResetAt', day: ['ln', 'lok', 'lms'], view: 'listening',
  focus: { mix: 'Всё аудирование', w: 'Поймай слово', d: 'Какое предложение?', m: 'Что это значит?' },
  tag: it => LKIND[it.k],
  inFocus: (it, f) => it.k === f,
  parse: J => {
    const T = (J && J.s) || {}, out = [];
    for (const r of (J && J.w) || []) {
      const [sid, ti, a, b, ans, opts, gram, kind] = r, x = T[sid];
      if (!x || !Array.isArray(opts) || typeof ans !== 'string') continue;
      const [wk, asp] = String(kind || '').split('.');
      out.push({ id: `lw.${sid}.${ti}`, k: 'w', pat: 'w.' + wk, wk, ru: x[0], en: x[1], lvl: x[2], pre: x[0].slice(0, a), ans, post: x[0].slice(b),
        opts: opts.map(o => [String(o[0]), String(o[1]), lDesc(o[1], asp)]), why: String(gram || '') });
    }
    for (const [k, list] of [['d', (J && J.d) || []], ['m', (J && J.m) || []]]) {
      for (const [sid, oth] of list) {
        const x = T[sid]; if (!x || !Array.isArray(oth) || oth.some(y => !T[y])) continue;
        out.push({ id: `l${k}.${sid}`, k, pat: k, ru: x[0], en: x[1], lvl: x[2], pre: '', post: '', ans: k === 'm' ? x[1] : x[0],
          opts: oth.map(y => k === 'm' ? [T[y][1], 'm', 'смысл другого предложения'] : [T[y][0], 'd', 'другое предложение из того же текста']) });
      }
    }
    return out;
  },
  hint: () => null,
  title: it => [LKIND[it.k], it.k === 'w' ? ({ noun: 'существительное', verb: 'глагол', adj: 'прилагательное', art: 'артикль' }[it.wk] || '') : it.lvl],
  extra: () => '',
  chose: o => o.desc || 'другой вариант',
  patName: p => LPAT[p] || p,
  full: it => it.ru,
  sayAfter: () => false,
  autoPlay: () => S.prefs.listenAuto !== false,
  play: it => speech.say(it.ru, $('#l-play')),
  prompt: (it, done) => {
    if (it.k === 'w') return done ? `${esc(it.pre)}<mark class="right">${esc(it.ans)}</mark>${esc(it.post)}` : `${esc(it.pre)}<span class="gap" role="img" aria-label="gap">&nbsp;</span>${esc(it.post)}`;
    return done ? esc(it.ru) : '<span class="l-hush">Слушайте…</span>';
  },
  help: it => it.k === 'w' ? 'Послушайте и выберите слово, которое звучит на месте пропуска.' : it.k === 'd' ? 'Послушайте и выберите предложение, которое прозвучало.' : 'Послушайте и выберите, что значит предложение.',
  optLang: it => it.k === 'm' ? 'en' : 'ru',
  longOpts: it => it.k !== 'w',
  key: (e, it) => {
    if (!it || e.repeat) return false;
    if (e.key === 'r' || e.key === 'R') { e.preventDefault(); lPlay(false); return true; }
    if (e.key === 's' || e.key === 'S') { e.preventDefault(); lPlay(true); return true; }
    return false;
  },
  whyHTML: (it, chosen, right) => {
    const what = !chosen ? '' : it.k === 'w' ? `<span class="ru" lang="en">${esc(chosen.t)}</span>, ${esc(chosen.desc)}` : esc(chosen.desc);
    const verdict = `<p class="verdict${right ? '' : ' no'}">${right ? '✓ Верно!' : `✗ Не совсем. <small>Вы выбрали: ${what}.</small>`}</p>`;
    const heard = it.k === 'w' ? `<p class="cname"><b>Прозвучало:</b> <span class="ru" lang="en">${esc(it.ans)}</span></p>${it.why ? `<p class="whytext">${ruSpans(it.why)}</p>` : ''}` : '';
    const ex = it.k === 'w' ? `${esc(it.pre)}<mark>${esc(it.ans)}</mark>${esc(it.post)}` : esc(it.ru);
    return `${verdict}${heard}<div class="example"><p class="ex ru">${ex}</p><button class="say small" id="l-say" aria-label="Слушать предложение (R)" title="Слушать предложение (R)">${SPEAKER}</button><p class="ex-en">${esc(it.en)}</p></div>`;
  },
  missHTML: it => `<li><span class="ru">${it.k === 'w' ? `${esc(it.pre)}<mark>${esc(it.ans)}</mark>${esc(it.post)}` : esc(it.ru)}</span><small>${esc(LKIND[it.k])} · ${esc(it.en)}</small></li>`
});

/* progress panels for the drills */
function accCell(x, label, exists) {
  if (!x || !x.a) return `<td><span class="muted" style="font-size:13px">${exists ? 'Ещё не было' : '–'}</span></td>`;
  const pct = Math.round(100 * x.r / x.a), weak = x.a >= 5 && pct < 70;
  const t = `${label}: верно ${x.r} из ${x.a} последних ответов`;
  return `<td title="${esc(t)}"><div class="ccell" role="img" aria-label="${esc(t)}"><span class="pct">${pct}%</span><span class="meter"><i style="width:${pct}%"></i></span><small>${x.n} ${ru3(x.n, 'ответ', 'ответа', 'ответов')}${weak ? ' · <span class="weak">слабое место</span>' : ''}</small></div></td>`;
}
function drillStats(dr, cellKey, mixKey) {
  const cells = {}, mix = {};
  let total = 0;
  for (const it of dr.D.items) {
    const p = dr.cp(it.id); if (!p) continue;
    const key = cellKey(it), c = cells[key] || (cells[key] = { n: 0, r: 0, a: 0 });
    c.n += p.n; total += p.n;
    for (const ch of p.h || '') { c.a++; if (ch === '1') c.r++; }
    for (const [lab, k] of Object.entries(p.w || {})) { const mk = mixKey(it) + '>' + lab; mix[mk] = (mix[mk] || 0) + k; }
  }
  return { cells, mix, total };
}
function drillSub(total, f, noun) {
  const tot = dayTotals(), now = Date.now();
  let c7 = 0, k7 = 0;
  for (let i = 0; i < 7; i++) { const x = tot[dayKey(now - i * DAY)]; if (x) { c7 += x[f[0]] || 0; k7 += x[f[1]] || 0; } }
  return total
    ? `Всего ${total} ${ru3(total, 'ответ', 'ответа', 'ответов')}${c7 ? ` · верно ${Math.round(100 * k7 / c7)}% за последние 7 дней` : ''}. Точность ниже считается по последним ответам на каждое предложение.`
    : `Пока нет ответов (${noun === 'grammar' ? 'грамматика' : noun === 'listening' ? 'аудирование' : noun}). Здесь появится точность по каждому разделу.`;
}
function renderCaseProgress() {
  const panel = $('#p-cases-panel');
  if (!CASES.D.loaded) { panel.hidden = true; return; }
  panel.hidden = false;
  const { cells, mix, total } = drillStats(CASES, it => caseOf(it.c) + '.' + it.n, it => it.c === 'loc' ? 'loc' : caseOf(it.c) + '.' + it.n);
  $('#p-cases-sub').textContent = drillSub(total, ['cn', 'cok'], 'case');
  const cell = (c, n) => accCell(cells[c + '.' + n], `${CN[c]} ${n === 'pl' ? 'plural' : 'singular'}`, CASES.D.items.some(it => caseOf(it.c) === c && it.n === n));
  $('#p-cases tbody').innerHTML = CASE_ORDER.map(c => `<tr><td>${CN[c]}<br><a href="#cases" data-focus="${c}">Practise</a></td>${cell(c, 'sg')}${cell(c, 'pl')}</tr>`).join('');
  const ws = CASES.weakSpots(5);
  $('#p-weak').innerHTML = ws.length ? ws.map(w => `<li>${ruSpans(w.name)} <span class="muted">· верно ${w.r} из ${w.a}</span></li>`).join('')
    : '<li class="muted">Пока ничего не выделяется. Слабые места появятся после нескольких ответов каждого вида.</li>';
  const mixes = Object.entries(mix).sort((a, b) => b[1] - a[1]).slice(0, 5);
  $('#p-mix').innerHTML = mixes.length ? mixes.map(([k, v]) => {
    const [cell2, lab] = k.split('>'), [c, n] = cell2.split('.');
    const name = c === 'loc' ? 'Prepositional with -у́' : `${CN[c]} ${n === 'pl' ? 'plural' : 'singular'}`;
    return `<li>${ruSpans(name)}: you chose ${ruSpans(labText(lab))} <span class="muted">· ${v}×</span></li>`;
  }).join('') : '<li class="muted">Пока никаких путаниц.</li>';
}
function renderListenProgress() {
  const panel = $('#p-listen-panel');
  if (!LIS.D.loaded) { panel.hidden = true; return; }
  panel.hidden = false;
  const { cells, total } = drillStats(LIS, it => it.k, it => it.pat);
  $('#p-listen-sub').textContent = drillSub(total, ['ln', 'lok'], 'listening');
  $('#p-listen tbody').innerHTML = ['w', 'd', 'm'].map(k => `<tr><td>${LKIND[k]}<br><a href="#listening" data-focus="${k}">Тренировать</a></td>${accCell(cells[k], LKIND[k], LIS.D.items.some(it => it.k === k))}</tr>`).join('');
  const ws = LIS.weakSpots(5);
  $('#p-lweak').innerHTML = ws.length ? ws.map(w => `<li>${ruSpans(w.name)} <span class="muted">· верно ${w.r} из ${w.a}</span></li>`).join('')
    : '<li class="muted">Пока ничего не выделяется. Слабые места появятся после нескольких ответов каждого вида.</li>';
}
function renderVerbProgress() {
  const panel = $('#p-verbs-panel');
  if (!VB.D.loaded) { panel.hidden = true; return; }
  panel.hidden = false;
  const { cells, mix, total } = drillStats(VB, it => it.k, it => it.pat);
  $('#p-verbs-sub').textContent = drillSub(total, ['vn', 'vok'], 'grammar');
  $('#p-verbs tbody').innerHTML = VHEAD_ORDER.map(k => `<tr><td>${VHEAD[k]}<br><a href="#verbs" data-focus="${k}">Тренировать</a></td>${accCell(cells[k], VHEAD[k], VB.D.items.some(it => it.k === k))}</tr>`).join('');
  const ws = VB.weakSpots(5);
  $('#p-vweak').innerHTML = ws.length ? ws.map(w => `<li>${ruSpans(w.name)} <span class="muted">· верно ${w.r} из ${w.a}</span></li>`).join('')
    : '<li class="muted">Пока ничего не выделяется. Слабые места появятся после нескольких ответов каждого вида.</li>';
  const mixes = Object.entries(mix).sort((a, b) => b[1] - a[1]).slice(0, 5);
  $('#p-vmix').innerHTML = mixes.length ? mixes.map(([k, v]) => {
    const [pat, lab] = k.split('>');
    return `<li>${ruSpans(VPAT[pat] || pat)}: ${esc(VCAT[lab] || 'другая форма')} <span class="muted">· ${v}×</span></li>`;
  }).join('') : '<li class="muted">Пока никаких путаниц.</li>';
}

/* ---------- reading: graded texts, tap a word, audio and questions ---------- */
const RLEVELS = [['A1', 'Совсем короткие тексты в настоящем времени: читаются быстро и легко.'], ['A2', 'Короткие истории в прошедшем и будущем времени, с повседневными словами.'], ['B1', 'Небольшие тексты на знакомые темы.'], ['B1+', 'Тексты подлиннее, с более разнообразной грамматикой.'], ['B2', 'Богаче словарь, длиннее предложения, больше отвлечённых мыслей.'], ['B2+', 'Ступенька выше: длинные истории на уже знакомых словах.'], ['C1', 'Продвинутые тексты: сложные предложения и богатый словарь.'], ['C2', 'Тексты почти как для носителей: история, наука, литература.']];
const POETS = { pushkin: '1799–1837', lermontov: '1814–1841', tyutchev: '1803–1873', fet: '1820–1892', blok: '1880–1921', yesenin: '1895–1925', tsvetaeva: '1892–1941' };
const PDIFF = { easy: 'Легче', medium: 'Средне', hard: 'Сложнее' };
const PREGION = [ // [key, title, description, map]
  ['old', 'Старая Россия', 'Москва, Петербург и старинные города вокруг них.', 'ru'],
  ['volga', 'Волга и юг', 'Города на великой реке, Уфа у Урала и юг от Ростова до Сочи.', 'ru'],
  ['nw', 'Север и запад', 'От Калининграда на Балтике до Пскова, Карелии, Архангельска и Мурманска за Полярным кругом.', 'ru'],
  ['sib', 'Урал и Западная Сибирь', 'Пермь у Урала, старый Тобольск и Омск на Иртыше.', 'ru'],
  ['trans', 'Через Сибирь на поезде', 'Путевой дневник в пяти частях, от Урала до Тихого океана. Лучше читать по порядку.', 'ru'],
  ['far', 'Дальний Восток', 'Самый холодный город на Земле, Хабаровск на Амуре и вулканы Камчатки.', 'ru'],
  ['ie_east', 'Дублин и восток', 'Столица, средневековый Килкенни, викингский Уотерфорд и королевское графство Мит.', 'ie'],
  ['ie_south', 'Юг', 'Корк, Лимерик на Шанноне и Килларни среди озёр и гор Керри.', 'ie'],
  ['ie_west', 'Запад', 'Голуэй, Аранские острова, скалы и музыка графства Клэр.', 'ie'],
  ['ie_north', 'Север', 'Белфаст и Дерри в Северной Ирландии.', 'ie'],
  ['eu_west', 'Западная Европа', 'Британия, Франция и страны Бенилюкса: Нидерланды, Бельгия и Люксембург.', 'eur'],
  ['eu_south', 'Юг', 'Испания, Португалия, Италия и остров Мальта.', 'eur'],
  ['eu_central', 'Центральная Европа', 'От Германии и Альп до Польши, Чехии, Словакии и Венгрии.', 'eur'],
  ['eu_north', 'Север и Прибалтика', 'Скандинавия, Финляндия, Исландия и три прибалтийские страны.', 'eur'],
  ['eu_se', 'Балканы и юго-восток', 'Греция, Кипр, Хорватия, Сербия, Румыния и Болгария.', 'eur'],
  ['silk_east', 'Китай', 'От древней столицы Сиань вдоль Хуанхэ и вокруг пустыни Такла-Макан до Кашгара.', 'silk'],
  ['silk_mid', 'Средняя Азия', 'Через горы в Ферганскую долину, к великим Самарканду и Бухаре, Хиве и Мерву.', 'silk'],
  ['silk_west', 'Персия, Месопотамия и Анатолия', 'От Нишапура Омара Хайяма до Багдада и Алеппо, через Турцию к Константинополю и Чёрному морю.', 'silk'],
  ['rail_west', 'От Москвы до Урала', 'Лиза садится в поезд «Россия» и знакомится с попутчиками: Владимир, Нижний Новгород, Киров и Пермь.', 'train'],
  ['rail_urals', 'В Азию', 'Мимо столба на границе Европы и Азии в Екатеринбург, потом Тюмень и Омск на Иртыше.', 'train'],
  ['rail_sib', 'Сибирь и Байкал', 'Новосибирск на Оби, Красноярск на Енисее, Иркутск и Слюдянка на берегу Байкала.', 'train'],
  ['rail_east', 'К Тихому океану', 'Улан-Удэ, Чита, Биробиджан и Хабаровск на Амуре, до конца пути во Владивостоке.', 'train']];
const PSETS = [['ru', 'Россия'], ['ie', 'Ирландия'], ['eur', 'Европа'], ['silk', 'Шёлковый путь'], ['train', 'На поезде']];
const PNOUN = { ru: 'город', ie: 'место', eur: 'страна', silk: 'город', train: 'остановка' };
const PNEXT = { ru: 'город', ie: 'место', eur: 'страна', silk: 'остановка', train: 'остановка' };
const PSERIES = { ru: ['Транссибирский дневник', 'часть', 5], silk: ['Шёлковый путь', 'остановка', 22], train: ['На поезде до Владивостока', 'остановка', 17] }; // a numbered journey: [name, word, parts]
const placeSet = x => x && PSETS.some(([k]) => k !== 'ru' && k === x.map) ? x.map : 'ru';
const seriesCard = x => { const S = x.trans && PSERIES[placeSet(x)]; return S ? `${S[0]}, ${S[1]} ${x.trans} из ${S[2]}` : ''; };
const seriesChip = x => { const S = x.trans && PSERIES[placeSet(x)]; return S ? `${S[0]} · ${S[1] === 'часть' ? '' : S[1] + ' '}${x.trans} из ${S[2]}` : ''; };
const PLABEL = { spb: 'St Petersburg', novgorod: 'Novgorod', nnov: 'Nizhny Novgorod', kamchatka: 'Petropavlovsk', rostov: 'Rostov-on-Don', aran: 'Aran Islands', clare: 'Clare', meath: 'Meath' };
// where each city's label sits: [whole map, European map, whole map on a phone, around Moscow, European map on a phone if not the same] (r, l, t, b; '' for none)
const PPOS = {
  moscow: ['l', 'l', 'b', 'l'], spb: ['r', 'r', 'r'], novgorod: ['', 'r', ''], russa: ['', 'l', ''], suzdal: ['', 'r', '', 'r'], yaroslavl: ['', 'r', '', 'l'], tula: ['', 'l', ''], kazan: ['r', 'r', ''], nnov: ['', 'r', ''],
  volgograd: ['t', 'r', ''], sochi: ['r', 'r', 'r'], murmansk: ['r', 'l', 'r'], kaliningrad: ['t', 'b', ''], ufa: ['b', 'b', ''], yekat: ['', 't', ''], novosib: ['b', '', 'b'], krasnoyarsk: ['t', '', 't'], irkutsk: ['r', '', 'r'],
  vladivostok: ['l', '', 'l'], yakutsk: ['b', '', 'b'], kamchatka: ['l', '', 'l'],
  pskov: ['', 'l', ''], petrozavodsk: ['', 'r', '', '', ''], arkhangelsk: ['', 'r', '', '', 't'], smolensk: ['', 'l', ''], vladimir: ['', '', '', 'l'], samara: ['', 'r', ''], astrakhan: ['', 'r', ''], rostov: ['', 'r', ''],
  perm: ['', 'l', ''], tobolsk: ['r', '', ''], omsk: ['l', '', ''], khabarovsk: ['l', '', ''],
  dublin: ['r'], cork: ['r'], galway: ['t'], limerick: ['r'], kilkenny: ['r'], waterford: ['r'], killarney: ['b'], aran: ['r'], clare: ['r'], meath: ['l'], belfast: ['l'], derry: ['r'],
  // Europe: [map, -, phone]
  iceland: ['r', '', 'r'], norway: ['l', '', 'l'], sweden: ['r', '', 'r'], finland: ['r', '', 'r'], denmark: ['l', '', ''], estonia: ['r', '', ''], latvia: ['r', '', ''], lithuania: ['r', '', ''],
  uk: ['l', '', 't'], netherlands: ['t', '', ''], belgium: ['l', '', ''], luxembourg: ['b', '', ''], france: ['l', '', 'l'], germany: ['t', '', ''], poland: ['r', '', 'r'], czechia: ['t', '', ''],
  slovakia: ['r', '', ''], austria: ['l', '', ''], hungary: ['r', '', ''], switzerland: ['b', '', ''], spain: ['r', '', 'r'], portugal: ['q', '', ''], italy: ['r', '', 'r'], malta: ['r', '', ''],
  croatia: ['b', '', ''], serbia: ['r', '', ''], romania: ['r', '', 'r'], bulgaria: ['r', '', ''], greece: ['r', '', 'r'], cyprus: ['l', '', 'l'] };
const PVIEW = { all: [0, 0, 1000, 561], eu: [0, 88, 300, 310], mos: [120, 218, 50, 36] };
const PZOOM = [['all', 'Вся Россия'], ['eu', 'Европейская часть'], ['mos', 'Вокруг Москвы']];
const PZOOMS = { ru: PZOOM, silk: [['silk', 'Весь путь'], ['sw', 'Запад'], ['sc', 'Средняя Азия']], train: [['train', 'Вся линия'], ['rw', 'Запад'], ['rb', 'Байкал'], ['re', 'Дальний Восток']] };
// Silk Road and railway label sides per view: { stop: { view: [wide screen, phone] } } (r, l, t, b, q; '' for none)
const SPOS = { aleppo: { silk: ['r', ''], sw: ['r', 'r'] }, baghdad: { silk: ['r', 'l'], sw: ['r', 'r'] }, samarkand: { silk: ['b', ''], sc: ['r', 'r'] }, bursa: { silk: ['l', ''], sw: ['r', 'r'] }, tabriz: { silk: ['r', 'r'], sw: ['r', 'r'] }, merv: { silk: ['l', ''], sc: ['r', 'r'] }, khiva: { silk: ['r', ''], sc: ['r', 'r'] }, lanzhou: { silk: ['l', 't'] }, turpan: { silk: ['r', 't'] }, tashkent: { silk: ['t', 't'], sc: ['r', 't'] }, osh: { silk: ['b', ''], sc: ['r', 'r'] }, bukhara: { silk: ['l', ''], sc: ['r', 'l'] }, antioch: { silk: ['l', ''], sw: ['l', 'l'] }, trabzon: { silk: ['r', 'r'], sw: ['r', 'r'] }, rey: { silk: ['r', 'b'], sw: ['r', 'r'] }, konya: { silk: ['r', 'l'], sw: ['r', 'r'] }, xian: { silk: ['r', 'b'] }, nishapur: { silk: ['b', ''], sc: ['r', 'r'] }, kashgar: { silk: ['r', 'b'], sc: ['r', 'r'] }, dunhuang: { silk: ['r', 'b'] }, istanbul: { silk: ['r', 't'], sw: ['r', 'l'] }, kokand: { silk: ['', ''], sc: ['l', 'l'] },
  rmoscow: { train: ['t', ''], rw: ['r', 't'] }, rvladimir: { train: ['', ''], rw: ['r', 'r'] }, rnnov: { train: ['b', ''], rw: ['r', 'b'] }, rkirov: { train: ['r', 'r'], rw: ['r', 'r'] }, rperm: { train: ['r', ''], rw: ['r', 'r'] }, ryekat: { train: ['l', ''], rw: ['r', 'r'] }, rtyumen: { train: ['r', 'r'], rw: ['r', 'b'] }, romsk: { train: ['r', 'l'] }, rnovosib: { train: ['b', 'b'] }, rkrasnoyarsk: { train: ['r', ''], rb: ['r', 'r'] }, rirkutsk: { train: ['l', 't'], rb: ['r', 'l'] }, rslyudyanka: { train: ['b', 'b'], rb: ['r', 'r'] }, rulanude: { train: ['r', ''], rb: ['r', 'r'] }, rchita: { train: ['r', 'r'], rb: ['r', 'r'] }, rbirobidzhan: { train: ['l', ''], re: ['r', 'r'] }, rkhabarovsk: { train: ['r', 't'], re: ['r', 't'] }, rvladivostok: { train: ['l', ''], re: ['r', 'r'] } };
const RTOPIC = { everyday: 'Повседневная жизнь', travel: 'Путешествия', work: 'Работа', history: 'История', culture: 'Русская культура', ireland: 'Ирландия', writers: 'Писатели', science: 'Наука', stories: 'Истории', places: 'Места' };
const RLET = ['A', 'B', 'C', 'D'];
const NOADD = /^(имя|фамилия|отчество|имя собственное|число|окончание|русское слово)$/;
function lexCard(L) { // a reading word's label -> the fields a flashcard uses
  const lab = String(L[1] || ''), o = {};
  const RUP = [[/^существительное/, 'noun'], [/^(фразовый )?глагол|вспомогательный|модальный/, 'verb'], [/^прилагательное/, 'adj'], [/^наречие/, 'adv'], [/местоимение/, 'pron'], [/^предлог/, 'prep'], [/^союз/, 'conj'], [/^частица|артикль/, 'particle'], [/^числительное/, 'num'], [/^междометие/, 'interj']];
  for (const [re, p] of RUP) if (re.test(lab)) { o.pos = / /.test(L[0]) && p !== 'verb' ? 'phrase' : p; return o; }
  if (/^noun/.test(lab)) {
    o.pos = 'noun';
    const g = /plural only/.test(lab) ? 'pl' : /masculine or feminine/.test(lab) ? '' : /masculine/.test(lab) ? 'm' : /feminine/.test(lab) ? 'f' : /neuter/.test(lab) ? 'n' : '';
    if (g) o.g = g;
  } else if (/^verb of motion/.test(lab)) { o.pos = 'verb'; o.asp = 'impf'; }
  else if (/^verb/.test(lab)) {
    o.pos = 'verb';
    if (/imperfective and perfective|perfective and imperfective/.test(lab)) o.asp = 'both';
    else if (/^verb, perfective/.test(lab)) o.asp = 'pf'; else if (/^verb, imperfective/.test(lab)) o.asp = 'impf';
    const m = lab.match(/\((?:impf|pf): ([^)]+)\)/); if (m) o.pair = m[1];
  }
  else if (/^(adjective|possessive)/.test(lab)) o.pos = 'adj';
  else if (/^(adverb|predicative)/.test(lab)) o.pos = 'adv';
  else if (/^(pronoun|pointing word)/.test(lab)) o.pos = 'pron';
  else if (lab === 'preposition') o.pos = 'prep';
  else if (lab === 'conjunction') o.pos = 'conj';
  else if (lab === 'particle') o.pos = 'particle';
  else if (lab === 'expression' || / /.test(L[0])) o.pos = 'phrase';
  else o.pos = lab || 'other';
  return o;
}
const RD = (() => {
  const st = {
    idx: [], poems: [], places: [], says: [], map: null, mapZ: 'all', mapZBy: {}, mapSet: 'ru', city: null, cityBy: {}, lib: 'stories', byId: new Map(), loaded: false, failed: false, texts: new Map(),
    cur: null, T: null, err: null, inView: false, fromLib: false, libY: 0, toLibY: false,
    sel: null, shown: new Set(), qen: new Set(), enAll: false, order: [], qAt: 0, io: null,
    play: null, playFrom: 0, added: new Map(), addLog: new Map(), act: { on: false, last: 0, acc: 0 }, pingT: 0
  };
  const rs = id => { const r = S.rst[id]; return r && typeof r === 'object' ? r : null; };
  const nq = T => T.q.length;
  const answers = (T, r) => (r && Array.isArray(r.a) && r.a.length === nq(T)) ? r.a : new Array(nq(T)).fill(null);
  const isRead = x => !!(rs(x.id) || {}).d;
  const smooth = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  /* per-text state, one document per text: opened, words looked up, answers, time spent */
  const timers = {};
  function edit(id, fn) {
    const cur = S.rst[id] ? clone(S.rst[id]) : {};
    fn(cur); cur.id = id; cur.t = Date.now(); S.rst[id] = cur; saveLocal();
    clearTimeout(timers[id]); timers[id] = setTimeout(() => { delete timers[id]; enqueue('rst/' + id); }, 1500);
  }
  function flushTimers() { for (const id of Object.keys(timers)) { clearTimeout(timers[id]); delete timers[id]; sync.q.add('rst/' + id); } }

  async function load() {
    try {
      fetch('decks/roots.json').then(r => r.ok ? r.json() : null).then(o => { if (o && typeof o === 'object') st.roots = o; }).catch(() => {});
      const mp = fetch('decks/reading/map.json').then(r => r.ok ? r.json() : null).catch(() => null);
      const res = await fetch('decks/reading/index.json');
      if (!res.ok) throw new Error('reading ' + res.status);
      const arr = await res.json();
      st.idx = arr.filter(x => x && /^r\d+$/.test(x.id) && typeof x.ru === 'string');
      st.poems = arr.filter(x => x && /^p\d+$/.test(x.id) && typeof x.ru === 'string' && Array.isArray(x.name));
      st.places = arr.filter(x => x && /^c\d+$/.test(x.id) && typeof x.ru === 'string' && Array.isArray(x.name) && Array.isArray(x.forms) && x.forms.length === 3);
      st.says = arr.filter(x => x && /^s\d+$/.test(x.id) && typeof x.ru === 'string' && x.kind === 'say');
      st.byId = new Map([...st.idx, ...st.poems, ...st.places, ...st.says].map(x => [x.id, x]));
      const M = await mp; if (M && typeof M.land === 'string' && M.xy && typeof M.xy === 'object') { for (const k of ['ie', 'eur', 'silk', 'train']) if (!(M[k] && typeof M[k].land === 'string' && M[k].xy && typeof M[k].xy === 'object')) delete M[k]; st.map = M; }
      st.loaded = true;
    } catch { st.failed = true; }
    if (view === 'reading') render();
    else if (view === 'progress' && S.ready) progress();
    else if (view === 'today') DY.render();
  }

  /* time spent reading: counted between interactions, at most two minutes per gap */
  function actStart() { st.act = { on: true, last: Date.now(), acc: 0 }; }
  function actPing() {
    const a = st.act; if (!a.on) return;
    const now = Date.now(); a.acc += Math.min(now - a.last, 120000); a.last = now;
    if (a.acc >= 60000) actFlush(false);
  }
  function actFlush(stop) {
    const a = st.act; if (!a.on) return;
    const now = Date.now(); a.acc += Math.min(now - a.last, 120000); a.last = now;
    if (stop) a.on = false;
    const ms = Math.round(a.acc), id = st.cur; a.acc = 0;
    if (ms < 1000 || !id) return;
    bumpDay({ rdms: ms }, 1);
    edit(id, x => { x.ms = (x.ms || 0) + ms; });
  }

  /* routing: #reading is the library, #reading/poems the poems, #reading/places the map, #reading/sayings the sayings,
     #reading/r09 a text, #reading/p03 a poem, #reading/c14 a city, #reading/s02 a theme of sayings */
  const isPoem = x => !!x && /^p\d+$/.test(typeof x === 'string' ? x : x.id);
  const isPlace = x => !!x && /^c\d+$/.test(typeof x === 'string' ? x : x.id);
  const isSay = x => !!x && /^s\d+$/.test(typeof x === 'string' ? x : x.id);
  function go(sub) {
    const want = sub && /^[rpcs]\d+$/.test(sub) ? sub : null;
    st.lib = want ? (isPoem(want) ? 'poems' : isPlace(want) ? 'places' : isSay(want) ? 'sayings' : 'stories') : ['poems', 'places', 'sayings'].includes(sub) ? sub : 'stories';
    if (want && isPlace(want)) { st.city = want; const w = st.byId.get(want); if (w) { st.mapSet = placeSet(w); st.cityBy[st.mapSet] = want; } }
    if (want === st.cur && st.inView) return;
    if (st.inView && st.cur === null && want) st.libY = window.scrollY;
    st.fromLib = st.inView && st.cur === null && !!want;
    if (st.cur && (st.cur !== want || !st.inView)) leaveText();
    const reopen = !!want && (want !== st.cur || !st.T);
    st.cur = want; st.inView = true;
    if (reopen) openText(want);
    else if (!want) st.toLibY = true;
  }
  function leave() { if (st.cur) leaveText(); st.inView = false; }
  function redraw() { // after the stress-mark setting changes
    const txt = $('#r-text');
    if (view !== 'reading' || !st.T || txt.dataset.id !== st.T.id) { txt.dataset.id = ''; return; }
    const h = $('.rd-title', txt); if (h) h.textContent = st.T.ru;
    rerenderBody(); renderQs(); if (st.sel) openSheet();
  }
  async function getText(id) {
    const have = st.texts.get(id); if (have) return have;
    try {
      const res = await fetch(`decks/reading/${id}.json`);
      if (!res.ok) throw new Error(String(res.status));
      const T = await res.json();
      if (!T || !Array.isArray(T.s) || !Array.isArray(T.p) || !Array.isArray(T.q) || !Array.isArray(T.lex)) throw new Error('bad text');
      st.texts.set(id, T); return T;
    } catch { return null; }
  }
  async function openText(id) {
    st.T = null; st.err = null; st.sel = null; st.shown = new Set(); st.qen = new Set(); st.added = new Map(); st.play = null; st.playFrom = 0; st.qAt = 0;
    $('#r-text').dataset.id = '';
    let T = st.texts.get(id);
    if (!T) {
      render();
      T = await getText(id);
      if (!T) { if (st.cur === id) { st.err = id; if (view === 'reading') render(); } return; }
    }
    if (st.cur !== id || !st.inView) return;
    st.T = T;
    st.order = T.q.map(q => shuffle(q.o.map((_, k) => k)));
    const now = Date.now();
    edit(id, r => { r.o = r.o || now; r.l = now; r.n = (r.n || 0) + 1; });
    logPush([now, id, 'open', 0]);
    actStart();
    if (view === 'reading') { render(); window.scrollTo(0, 0); }
  }
  function leaveText() {
    if (st.play) speech.stop();
    closeSheet();
    actFlush(true);
    if (st.io) { st.io.disconnect(); st.io = null; }
    st.T = null;
    const t = $('#r-text'); t.dataset.id = ''; t.innerHTML = ''; t.removeAttribute('data-stress');
  }

  function render() {
    const lib = $('#r-lib'), txt = $('#r-text'), ld = $('#r-loading');
    if (st.failed) { ld.hidden = false; ld.textContent = 'Не удалось загрузить тексты. Перезагрузите страницу.'; lib.hidden = true; txt.hidden = true; return; }
    if (!st.loaded) { ld.hidden = false; lib.hidden = true; txt.hidden = true; return; }
    if (!st.cur) {
      ld.hidden = true; txt.hidden = true; lib.hidden = false; renderLib();
      if (st.toLibY) { st.toLibY = false; window.scrollTo(0, st.libY || 0); }
      return;
    }
    lib.hidden = true;
    if (st.err === st.cur) {
      ld.hidden = false; txt.hidden = true;
      ld.innerHTML = 'Не удалось открыть текст. Проверьте соединение и <button class="link" id="r-reload">попробуйте снова</button>.';
      return;
    }
    if (!st.T) { ld.hidden = false; ld.textContent = 'Открываю текст…'; txt.hidden = true; return; }
    ld.hidden = true; txt.hidden = false;
    if (txt.dataset.id !== st.T.id) renderText(); else { renderQs(); if (st.sel) openSheet(); }
  }

  /* the library */
  function comprehension(keep = () => true, arr = st.idx) {
    let r = 0, a = 0;
    for (const x of arr) {
      if (!keep(x)) continue;
      const f = (rs(x.id) || {}).f;
      if (Array.isArray(f)) for (const v of f) if (v === 0 || v === 1) { a++; if (v === 1) r++; }
    }
    return { r, a };
  }
  const fromReading = () => Object.values(S.mine).filter(w => w && w.from === 'reading');
  function firstScore(x) { const f = (rs(x.id) || {}).f; return Array.isArray(f) ? [f.filter(v => v === 1).length, f.length] : [0, x.nq || 5]; }
  function textStatus(x) {
    const r = rs(x.id);
    if (!r || !r.o) return ['Новый', '', ''];
    if (r.d) { const [ok, n] = firstScore(x); return [`✓ Прочитан · ${ok}/${n}`, 'ok', `Прочитан. С первого раза верно ${ok} из ${n}.`]; }
    const a = Array.isArray(r.a) ? r.a.filter(v => v != null).length : 0;
    return [a ? `Начат · ${a}/${x.nq || 5}` : 'Начат', 'go', a ? `Отвечено на ${a} из ${x.nq || 5} вопросов` : 'Открыт, вопросы ещё без ответа'];
  }
  function upNext() {
    const started = st.idx.filter(x => { const r = rs(x.id); return r && r.o && !r.d; }).sort((a, b) => (rs(b.id).l || 0) - (rs(a.id).l || 0))[0];
    if (started) return { x: started, cont: true };
    const fresh = st.idx.find(x => !isRead(x));
    return fresh ? { x: fresh, cont: false } : null;
  }
  function pick() { // today's text: one already started, else the next new one, else the one read longest ago
    if (!st.loaded) return null;
    const u = upNext();
    if (u) { const r = rs(u.x.id), n = Array.isArray(r && r.a) ? r.a.filter(v => v != null).length : 0; return { x: u.x, cont: u.cont, again: false, answered: n, nq: u.x.nq || 5 }; }
    const old = st.idx.slice().sort((a, b) => ((rs(a.id) || {}).l || 0) - ((rs(b.id) || {}).l || 0))[0];
    return old ? { x: old, cont: false, again: true, answered: 0, nq: old.nq || 5 } : null;
  }
  function finishedToday() { // texts finished for the first time today, the latest first
    const t0 = dayStart();
    return st.idx.filter(x => ((rs(x.id) || {}).d || 0) >= t0).sort((a, b) => rs(b.id).d - rs(a.id).d).map(x => ({ x, s: firstScore(x) }));
  }
  function nextAfter(id) { // the next unread text at this level or above; a lower level only when nothing else is left
    if (isPoem(id) || isSay(id)) { const P = isSay(id) ? st.says : st.poems, j = P.findIndex(x => x.id === id); return [...P.slice(j + 1), ...P.slice(0, Math.max(0, j))].find(x => !isRead(x)) || null; }
    if (isPlace(id)) { // the next city in the list; on the train, the next stop first
      const P = placeOrder(placeSet(st.byId.get(id))), j = P.findIndex(x => x.id === id), me = P[j], left = [...P.slice(j + 1), ...P.slice(0, Math.max(0, j))].filter(x => !isRead(x));
      return (me && me.trans ? left.find(x => x.trans > me.trans) : null) || left[0] || null;
    }
    const i = st.idx.findIndex(x => x.id === id), rank = x => RLEVELS.findIndex(l => l[0] === (x && x.lvl));
    const left = [...st.idx.slice(i + 1), ...st.idx.slice(0, Math.max(0, i))].filter(x => !isRead(x));
    const r0 = rank(st.idx[i]);
    return left.find(x => rank(x) >= r0) || left.reduce((b, x) => !b || rank(x) > rank(b) ? x : b, null);
  }
  const metaLine = x => `${esc(RTOPIC[x.topic] || x.topic)} · ${x.words} ${ru3(x.words, 'слово', 'слова', 'слов')} · около ${x.min} мин`;
  const shelves = () => `<nav class="seg p-seg rd-seg" aria-label="Полки">${[['stories', '#reading', 'Истории', 1], ['poems', '#reading/poems', 'Стихи', st.poems.length], ['places', '#reading/places', 'Места', st.places.length], ['sayings', '#reading/sayings', 'Поговорки', st.says.length]]
    .filter(z => z[3]).map(([k, h, t]) => `<a href="${h}" aria-current="${st.lib === k ? 'page' : 'false'}">${t}</a>`).join('')}</nav>`;
  const poemMeta = x => `${esc(x.name[1])} · ${x.year} · ${x.lines} lines · <span class="pm-df pm-${esc(x.diff)}">${esc(PDIFF[x.diff] || x.diff)}</span>`;
  function renderPoems() {
    const P = st.poems, N = P.length, read = P.filter(isRead).length, c = comprehension(isPoem, P);
    const up = P.filter(x => { const r = rs(x.id); return r && r.o && !r.d; }).sort((a, b) => (rs(b.id).l || 0) - (rs(a.id).l || 0))[0] || P.find(x => !isRead(x));
    const poets = []; for (const x of P) { let g = poets.find(g => g.k === x.poet); if (!g) poets.push(g = { k: x.poet, name: x.name, its: [] }); g.its.push(x); }
    $('#r-lib').innerHTML = `
      <h2 class="title">Чтение</h2>${shelves()}
      <p class="muted rd-intro">${N} classic Russian poems, from Pushkin to Tsvetaeva. Poets choose every word, so these are harder than the stories, but you can tap any word, show the English under each line, and read the notes on old words and unusual word order. Stress marks are always shown in poems.</p>
      <p class="rd-sum"><span>прочитано <b>${read}</b> из ${N}</span>${c.a ? `<span><b>${Math.round(100 * c.r / c.a)}%</b> ответов верны с первого раза</span>` : ''}</p>
      ${up ? `<a class="panel rd-next" href="#reading/${esc(up.id)}">
          <span class="rd-nl">${(rs(up.id) || {}).o ? 'Continue reading' : 'Up next'}</span>
          <span class="rd-nt ru">${esc(up.ru)}</span>
          <span class="rd-ne">${esc(up.en)} · ${poemMeta(up)}</span>
          <span class="btn primary rd-nb">${(rs(up.id) || {}).o ? 'Continue' : 'Read the poem'}</span></a>`
        : `<p class="panel rd-all">You have read all ${N} poems. Open any of them to read it again.</p>`}
      ${poets.map(g => `<section class="rd-lvl pm-poet" aria-label="${esc(g.name[1])}">
          <div class="rd-lvl-h"><h3 class="ru" lang="ru" data-stress>${esc(g.name[0])}</h3><span class="muted">${esc(g.name[1])}${POETS[g.k] ? ` · ${esc(POETS[g.k])}` : ''}</span><span class="rd-lvl-n">${g.its.filter(isRead).length} of ${g.its.length} read</span></div>
          <ul class="list">${g.its.map(x => {
            const [s, cls, title] = textStatus(x);
            return `<li><a class="row rd-row" href="#reading/${esc(x.id)}"><span class="rd-rt"><span class="rw ru" data-stress>${esc(x.ru)}</span><span class="re">${esc(x.en)}</span><span class="rd-rm">${x.year} · ${x.lines} lines · <span class="pm-df pm-${esc(x.diff)}">${esc(PDIFF[x.diff] || x.diff)}</span></span></span><span class="rd-st ${cls}"${title ? ` title="${esc(title)}"` : ''}>${esc(s)}</span></a></li>`;
          }).join('')}</ul></section>`).join('')}`;
  }
  /* places: the map of Russia, a card for the chosen city, and the cities by region */
  const placeOrder = (set = st.mapSet) => PREGION.filter(g => g[3] === set).flatMap(([k]) => st.places.filter(x => x.region === k && placeSet(x) === set).sort((a, b) => (a.trans || 0) - (b.trans || 0) || a.id.localeCompare(b.id)));
  const pinName = x => PLABEL[x.city] || x.name[0];
  const zoomOf = () => {
    if (st.mapSet === 'ru') return PVIEW[st.mapZ] ? st.mapZ : 'all';
    const Z = PZOOMS[st.mapSet]; if (!Z) return st.mapSet;
    const z = st.mapZBy[st.mapSet]; return Z.some(([k]) => k === z) ? z : Z[0][0];
  };
  function mapHead() {
    const z = zoomOf(), Z = PZOOMS[st.mapSet];
    return `<div class="pl-mh">${!Z ? '' : `<div class="seg pl-z" role="group" aria-label="Вид карты">${Z.map(([k, t]) => `<button data-mapz="${k}" aria-pressed="${z === k}">${t}</button>`).join('')}</div>`}
      <span class="muted pl-key"><i class="pl-k read"></i>прочитано<i class="pl-k"></i>ещё не прочитано</span></div>`;
  }
  function mapHTML() {
    const ie = st.mapSet !== 'ru', M = ie ? st.map && st.map[st.mapSet] : st.map; if (!M) return '';
    const z = zoomOf(), [vx, vy, vw, vh] = !ie ? PVIEW[z] : M.views && M.views[z] || [0, 0, M.w, M.h], k = { all: 0, eu: 1, mos: 3 }[z] || 0, sel = ['eur', 'silk', 'sw', 'sc', 'train', 'rw', 'rb', 're'].includes(z);
    const pins = st.places.filter(x => placeSet(x) === st.mapSet).map(x => {
      const p = M.xy[x.city]; if (!Array.isArray(p)) return '';
      const [px, py] = p; if (px < vx || px > vx + vw || py < vy || py > vy + vh) return '';
      const L = st.mapSet === 'silk' || st.mapSet === 'train' ? [((SPOS[x.city] || {})[z] || ['r'])[0], '', ((SPOS[x.city] || {})[z] || [])[1]] : PPOS[x.city] || ['r', 'r', ''];
      const side = L[k] || '', ms = z === 'all' || sel ? L[2] || '' : z === 'eu' && L[4] !== undefined ? L[4] : side, r = rs(x.id), cls = isRead(x) ? ' read' : r && r.o ? ' started' : '';
      return `<button class="pl-pin${cls}${st.city === x.id ? ' on' : ''}" data-city="${esc(x.id)}" style="left:${(100 * (px - vx) / vw).toFixed(2)}%;top:${(100 * (py - vy) / vh).toFixed(2)}%" aria-label="${esc(x.name[1])}${isRead(x) ? ', прочитано' : ''}" aria-pressed="${st.city === x.id}" title="${esc(x.name[1])}"><i></i>${side || ms ? `<span class="pl-lb pl-${side || 'x'} m-${ms || 'x'} ru" lang="en">${esc(pinName(x))}</span>` : ''}</button>`;
    }).join('');
    const hint = z === 'silk' ? 'Остановки в Средней Азии и на западе стоят тесно: выберите вид поближе, чтобы увидеть все названия.' : z === 'train' ? 'Некоторые станции стоят тесно: выберите вид поближе, чтобы увидеть все названия.' : z === 'eur' ? 'На маленьком экране подписаны только крупные страны: нажмите на точку, чтобы узнать страну.' : ie ? '' : z === 'all' ? 'Города к западу от Урала стоят тесно: выберите «Европейская часть», чтобы увидеть все названия.' : z === 'eu' ? 'Суздаль и Владимир всего в 30 км друг от друга: выберите «Вокруг Москвы», чтобы их различить.' : '';
    return `<div class="pl-map pl-${z}${sel ? ' pl-sel' : ''}"><svg class="pl-svg" viewBox="${vx} ${vy} ${vw} ${vh}" aria-hidden="true" focusable="false">
        ${M.hl ? `<path class="pl-off" d="${M.land}"/><path class="pl-coast" d="${M.hl}"/><path class="pl-land" d="${M.hl}"/><path class="pl-border" d="${M.hl}"/>` : `<path class="pl-coast" d="${M.land}"/><path class="pl-land" d="${M.land}"/>`}${M.lakes ? `<path class="pl-lake" d="${M.lakes}"/>` : ''}${M.rail ? `<path class="pl-rail" d="${M.rail}"/>` : ''}
      </svg>${pins}</div>${hint ? `<p class="muted pl-hint${z === 'eur' ? ' pl-ph' : ''}">${hint}</p>` : ''}`;
  }
  function cityCard(x) {
    const r = rs(x.id), [s, cls] = textStatus(x), reg = PREGION.find(g => g[0] === x.region);
    const F = [['где?', x.forms[0]], ['откуда?', x.forms[1]], ['куда?', x.forms[2]]];
    return `<section class="panel pl-card" aria-label="${esc(x.name[1])}">
      <div class="pl-ch"><h3 class="ru" lang="en">${esc(x.name[0])}</h3><button class="say small" data-say-place="${esc(x.name[0])}" aria-label="Произнести название" title="Произнести название">${SPEAKER}</button><span class="pl-en">${esc(x.name[1])}</span></div>
      <p class="muted pl-cm">${x.trans ? seriesCard(x) : reg ? esc(reg[1]) : ''} · население ${esc(x.pop || '')} · ${esc(x.lvl)} · ${x.words} ${ru3(x.words, 'слово', 'слова', 'слов')}</p>
      <table class="pl-forms"><tbody>${F.map(([h, f]) => `<tr><th scope="row">${h}</th><td class="ru" lang="en">${esc(f)}</td><td><button class="say small" data-say-place="${esc(f)}" aria-label="Произнести: ${esc(f)}" title="Произнести">${SPEAKER}</button></td></tr>`).join('')}</tbody></table>
      <div class="pl-cb"><span class="rd-st ${cls}">${esc(s)}</span><a class="btn primary" href="#reading/${esc(x.id)}">${r && r.d ? 'Прочитать снова' : r && r.o ? 'Продолжить чтение' : 'Читать: ' + PNOUN[placeSet(x)]}</a></div>
    </section>`;
  }
  function pickCity(id) {
    const x = st.byId.get(id); if (!x || !isPlace(x)) return;
    st.city = id; st.cityBy[placeSet(x)] = id;
    if (placeSet(x) !== st.mapSet) { st.mapSet = placeSet(x); renderPlaces(); return; }
    $$('.pl-pin').forEach(b => { const on = b.dataset.city === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const box = $('#pl-card'); if (box) box.innerHTML = cityCard(x);
  }
  function renderPlaces() {
    if (!PSETS.some(([k]) => k === st.mapSet)) st.mapSet = 'ru';
    const sets = PSETS.filter(([k]) => st.places.some(x => placeSet(x) === k)), ie = st.mapSet !== 'ru';
    const P = st.places.filter(x => placeSet(x) === st.mapSet), N = P.length, read = P.filter(isRead).length, c = comprehension(isPlace, P), O = placeOrder();
    if (!st.city || !st.byId.has(st.city) || placeSet(st.byId.get(st.city)) !== st.mapSet) st.city = st.cityBy[st.mapSet] || null; // the last city picked on this map
    if (!st.city || !st.byId.has(st.city) || placeSet(st.byId.get(st.city)) !== st.mapSet) {
      const started = P.filter(x => { const r = rs(x.id); return r && r.o && !r.d; }).sort((a, b) => (rs(b.id).l || 0) - (rs(a.id).l || 0))[0];
      st.city = (started || O.find(x => !isRead(x)) || O[0] || {}).id || null;
    }
    const cur = st.byId.get(st.city), hasMap = ie ? !!(st.map && st.map[st.mapSet]) : !!st.map;
    if (ie && cur && PZOOMS[st.mapSet] && hasMap) { // the picked stop is outside the close view: show the whole map
      const M = st.map[st.mapSet], v = M.views && M.views[zoomOf()], p = M.xy[cur.city];
      if (v && p && (p[0] < v[0] || p[0] > v[0] + v[2] || p[1] < v[1] || p[1] > v[1] + v[3])) st.mapZBy[st.mapSet] = PZOOMS[st.mapSet][0][0];
    }
    const intro = st.mapSet === 'train'
      ? `На поезде до Владивостока: история в ${N} остановках, рассказанная в поезде «Россия» от Москвы до Тихого океана, на английском уровня A2 и B1. Лиза едет к бабушке со строгой, но доброй проводницей и попутчиками, которые садятся и выходят, так что читайте по порядку. Нажмите на станцию, чтобы увидеть, как сказать «в», «из» и «в (куда)» по-английски. Названия городов в английском не меняются: <span class="ru" lang="en">in Kazan, from Kazan, to Kazan</span>.`
      : st.mapSet === 'silk'
      ? `Шёлковый путь в ${N} остановках, от Сианя в Китае до Константинополя, на английском уровня A2 и B1. Читайте по порядку, как караван, или в любом порядке. Нажмите на остановку, чтобы увидеть, как сказать «в», «из» и «куда» по-английски: <span class="ru" lang="en">in, from, to</span>, а название остаётся тем же.`
      : st.mapSet === 'eur'
      ? `${N} ${ru3(N, 'страна', 'страны', 'стран')} Европы, от Исландии до Кипра, на английском уровня A2 и B1. Нажмите на страну, чтобы увидеть, как сказать «в», «из» и «куда». Обратите внимание на артикль: обычно его нет (<span class="ru" lang="en">in Spain, in France</span>), но <span class="ru" lang="en">the Netherlands</span> и <span class="ru" lang="en">the United Kingdom</span> пишутся с <span class="ru" lang="en">the</span>.`
      : ie
      ? `${N} ${ru3(N, 'место', 'места', 'мест')} по всему острову Ирландия, на севере и на юге, на английском от A2 до B1+. Нажмите на место, чтобы увидеть <span class="ru" lang="en">in, from, to</span>. С островами говорят <span class="ru" lang="en">on</span>: <span class="ru" lang="en">on the Aran Islands</span>.`
      : `${N} ${ru3(N, 'город', 'города', 'городов')} России, о каждом свой текст, на английском от A2 до B1+. Нажмите на город, чтобы увидеть, как сказать «в», «из» и «куда» по-английски: в отличие от русского, название не меняется, меняется только предлог.`;
    $('#r-lib').innerHTML = `
      <h2 class="title">Чтение</h2>${shelves()}
      ${sets.length > 1 ? `<div class="seg pl-set" role="group" aria-label="Карта">${sets.map(([k, t]) => `<button data-mapset="${k}" aria-pressed="${st.mapSet === k}">${t}</button>`).join('')}</div>` : ''}
      <p class="muted rd-intro">${intro}</p>
      <p class="rd-sum"><span>прочитано <b>${read}</b> из ${N}</span>${c.a ? `<span><b>${Math.round(100 * c.r / c.a)}%</b> ответов верны с первого раза</span>` : ''}</p>
      ${hasMap ? `<div class="panel pl-mapbox${ie ? ` pl-${st.mapSet}box` : ''}" id="pl-mapbox">${mapHead()}${mapHTML()}</div>` : ''}
      <div id="pl-card">${cur ? cityCard(cur) : ''}</div>
      ${PREGION.filter(g => g[3] === st.mapSet).map(([k, t, d]) => {
        const its = O.filter(x => x.region === k); if (!its.length) return '';
        return `<section class="rd-lvl" aria-label="${esc(t)}">
          <div class="rd-lvl-h"><h3>${esc(t)}</h3><span class="muted">${esc(d)}</span><span class="rd-lvl-n">прочитано ${its.filter(isRead).length} из ${its.length}</span></div>
          <ul class="list">${its.map(x => {
            const [s, cls, title] = textStatus(x);
            return `<li><a class="row rd-row" href="#reading/${esc(x.id)}"><span class="rd-rt"><span class="rw ru" lang="en">${x.trans ? `${x.trans}. ` : ''}${esc(x.ru)}</span><span class="re">${esc(x.en)}</span><span class="rd-rm">${esc(x.lvl)} · ${x.words} ${ru3(x.words, 'слово', 'слова', 'слов')} · около ${x.min} мин</span></span><span class="rd-st ${cls}"${title ? ` title="${esc(title)}"` : ''}>${esc(s)}</span></a></li>`;
          }).join('')}</ul></section>`;
      }).join('')}`;
  }
  /* sayings: themes of proverbs and idioms, each with a "finish the saying" quiz */
  const SKIND = [['proverbs', 'Proverbs', 'Folk wisdom in a sentence: what Russians say when something goes wrong, or right.'], ['idioms', 'Idioms', 'Fixed expressions whose meaning is not the sum of their words.']];
  function renderSayings() {
    const P = st.says, N = P.length, read = P.filter(isRead).length, c = comprehension(isSay, P), n = P.reduce((a, x) => a + (x.n || 0), 0);
    const up = P.filter(x => { const r = rs(x.id); return r && r.o && !r.d; }).sort((a, b) => (rs(b.id).l || 0) - (rs(a.id).l || 0))[0] || P.find(x => !isRead(x));
    $('#r-lib').innerHTML = `
      <h2 class="title">Чтение</h2>${shelves()}
      <p class="muted rd-intro">${n} Russian proverbs and idioms in ${N} themes. Each one comes with its word-for-word meaning, what it really means, the nearest English saying and an example in use. Tap any word to look it up or add it to your words, and finish each theme with a quick “finish the saying” quiz. Stress marks are always shown.</p>
      <p class="rd-sum"><span><b>${read}</b> of ${N} themes done</span>${c.a ? `<span><b>${Math.round(100 * c.r / c.a)}%</b> of sayings finished right first time</span>` : ''}</p>
      ${up ? `<a class="panel rd-next" href="#reading/${esc(up.id)}">
          <span class="rd-nl">${(rs(up.id) || {}).o ? 'Continue' : 'Up next'}</span>
          <span class="rd-nt ru" data-stress>${esc(up.ru)}</span>
          <span class="rd-ne">${esc(up.en)} · ${up.n} ${up.sk === 'idioms' ? 'idioms' : 'proverbs'}</span>
          <span class="btn primary rd-nb">${(rs(up.id) || {}).o ? 'Continue' : 'Open the theme'}</span></a>`
        : `<p class="panel rd-all">You have finished all ${N} themes. Open any of them to go over the sayings again.</p>`}
      ${SKIND.map(([k, t, d]) => {
        const its = P.filter(x => x.sk === k); if (!its.length) return '';
        return `<section class="rd-lvl" aria-label="${esc(t)}">
          <div class="rd-lvl-h"><h3>${esc(t)}</h3><span class="muted">${esc(d)}</span><span class="rd-lvl-n">${its.filter(isRead).length} of ${its.length} done</span></div>
          <ul class="list">${its.map(x => {
            const [s, cls, title] = textStatus(x);
            return `<li><a class="row rd-row" href="#reading/${esc(x.id)}"><span class="rd-rt"><span class="rw ru" lang="ru" data-stress>${esc(x.ru)}</span><span class="re">${esc(x.en)}</span><span class="rd-rm">${x.n} ${k === 'idioms' ? 'idioms' : 'proverbs'} · about ${x.min} min</span></span><span class="rd-st ${cls}"${title ? ` title="${esc(title)}"` : ''}>${esc(s)}</span></a></li>`;
          }).join('')}</ul></section>`;
      }).join('')}`;
  }
  function renderLib() {
    if (st.lib === 'poems') { renderPoems(); return; }
    if (st.lib === 'places') { renderPlaces(); return; }
    if (st.lib === 'sayings') { renderSayings(); return; }
    const N = st.idx.length, read = st.idx.filter(isRead).length, added = fromReading().length, c = comprehension(), up = upNext();
    $('#r-lib').innerHTML = `
      <h2 class="title">Чтение</h2>${st.poems.length || st.places.length || st.says.length ? shelves() : ''}
      <p class="muted rd-intro">${N} текстов на английском от A1 до C2, в конце каждого вопросы. Нажмите на любое слово, чтобы увидеть его словарную форму, перевод и грамматику. Перевод всего предложения тоже под рукой.</p>
      <p class="rd-sum"><span>прочитано <b>${read}</b> из ${N}</span><span>в словарь добавлено слов: <b>${added}</b></span>${c.a ? `<span><b>${Math.round(100 * c.r / c.a)}%</b> ответов верны с первого раза</span>` : ''}</p>
      ${up ? `<a class="panel rd-next" href="#reading/${esc(up.x.id)}">
          <span class="rd-nl">${up.cont ? 'Продолжить чтение' : 'Следующий текст'}</span>
          <span class="rd-nt ru">${esc(up.x.ru)}</span>
          <span class="rd-ne">${esc(up.x.en)} · ${esc(up.x.lvl)} · ${metaLine(up.x)}</span>
          <span class="btn primary rd-nb">${up.cont ? 'Продолжить' : 'Начать читать'}</span></a>`
        : `<p class="panel rd-all">Вы прочитали все ${N} текстов. Откройте любой, чтобы перечитать его или ещё раз ответить на вопросы.</p>`}
      ${RLEVELS.map(([lv, desc]) => {
        const its = st.idx.filter(x => x.lvl === lv); if (!its.length) return '';
        return `<section class="rd-lvl" aria-label="Уровень ${esc(lv)}">
          <div class="rd-lvl-h"><h3>${esc(lv)}</h3><span class="muted">${esc(desc)}</span><span class="rd-lvl-n">прочитано ${its.filter(isRead).length} из ${its.length}</span></div>
          <ul class="list">${its.map(x => {
            const [s, cls, title] = textStatus(x);
            return `<li><a class="row rd-row" href="#reading/${esc(x.id)}"><span class="rd-rt"><span class="rw ru" lang="en">${esc(x.ru)}</span><span class="re">${esc(x.en)}</span><span class="rd-rm">${metaLine(x)}</span></span><span class="rd-st ${cls}"${title ? ` title="${esc(title)}"` : ''}>${esc(s)}</span></a></li>`;
          }).join('')}</ul></section>`;
      }).join('')}`;
  }

  /* the reader */
  function sentHTML(si, lk) {
    const s = st.T.s[si]; let h = '', pos = 0;
    s.w.forEach((w, i) => {
      h += esc(s.ru.slice(pos, w[0]));
      h += `<span class="w${lk.has(w[2]) ? ' lk' : ''}" data-i="${i}" data-k="${w[2]}">${esc(s.ru.slice(w[0], w[1]))}</span>`;
      pos = w[1];
    });
    return `<span class="sn" id="r-s${si}" data-s="${si}">${h}${esc(s.ru.slice(pos))}</span>`;
  }
  function bodyHTML() {
    const T = st.T, lk = new Set((rs(T.id) || {}).lk || []);
    if (isSay(T) && Array.isArray(T.say)) return T.say.filter(z => Array.isArray(z) && T.s[z[0]] && T.s[z[1]]).map(([si, xi, mean, eq], k) => `<section class="sy-card" aria-label="Saying ${k + 1}">
        <p class="sy-say">${sentHTML(si, lk)}<button class="say small pm-say" data-say-s="${si}" aria-label="Play the saying" title="Play the saying">${SPEAKER}</button></p>
        <p class="sy-lit" lang="en"><span class="sy-k">Word for word</span> ${esc(T.s[si].en)}</p>
        <p class="sy-mean" lang="en"><span class="sy-k">Meaning</span> ${ruSpans(mean)}</p>
        ${eq ? `<p class="sy-eq" lang="en"><span class="sy-k">In English</span> ${ruSpans(eq)}</p>` : ''}
        <div class="sy-ex"><span class="sy-k">Example</span><p class="sy-exl">${sentHTML(xi, lk)}<button class="say small pm-say" data-say-s="${xi}" aria-label="Play the example" title="Play the example">${SPEAKER}</button></p>
        ${st.enAll ? `<p class="sy-en" lang="en">${esc(T.s[xi].en)}</p>` : ''}</div></section>`).join('');
    if (isPoem(T)) return T.p.map(ids => `<div class="pm-st">${ids.map(si => `<p class="pm-l">${sentHTML(si, lk)}<button class="say small pm-say" data-say-s="${si}" aria-label="Play line ${si + 1}" title="Play line ${si + 1}">${SPEAKER}</button></p>`
      + (st.enAll ? `<p class="pm-en" lang="en">${esc(T.s[si].en)}</p>` : '')).join('')}</div>`).join('');
    return T.p.map(ids => `<p class="rd-p">${ids.map(si => sentHTML(si, lk)).join(' ')}</p>`
      + (st.enAll ? `<p class="rd-en" lang="ru">${ids.map(si => esc(T.s[si].en)).join(' ')}</p>` : '')).join('');
  }
  function poemExtras(T) {
    const notes = Array.isArray(T.notes) ? T.notes.filter(n => Array.isArray(n) && T.s[n[0]]) : [], about = Array.isArray(T.about) ? T.about : [];
    return (notes.length ? `<section class="pm-notes" aria-label="Notes on the lines"><h2 class="pm-h">Notes on the lines</h2><ul>${notes.map(([si, txt]) =>
        `<li><button class="link pm-ln" data-goto="${si}">Line ${si + 1}</button> <span>${ruSpans(txt)}</span></li>`).join('')}</ul></section>` : '')
      + (about.length ? `<section class="pm-about" aria-label="About the poem"><h2 class="pm-h">About the poem</h2>${about.map(a => `<p>${ruSpans(a)}</p>`).join('')}</section>` : '');
  }
  function renderText() {
    const T = st.T, x = st.byId.get(T.id) || { words: '', min: 2, topic: T.topic }, txt = $('#r-text'), poem = isPoem(T), place = isPlace(T), say = isSay(T), M = T.meta || {};
    txt.dataset.id = T.id;
    txt.toggleAttribute('data-stress', poem || say);   // poems and sayings always keep their stress marks
    const nsay = Array.isArray(T.say) ? T.say.length : 0;
    const meta = say
      ? `<span class="chip">${M.kind === 'idioms' ? 'Idioms' : 'Proverbs'}</span><span class="chip state">Sayings</span><span class="muted">${nsay} ${M.kind === 'idioms' ? 'idioms' : 'proverbs'} · about ${x.min} min</span>`
      : poem
      ? `<span class="chip">Poem</span><span class="chip state">${esc((M.name || [])[1] || T.topic)}</span><span class="muted">${esc(String(M.year || ''))} · ${T.s.length} lines · <span class="pm-df pm-${esc(M.diff || '')}">${esc(PDIFF[M.diff] || '')}</span></span>`
      : `<span class="chip">${esc(T.lvl)}</span><span class="chip state">${place ? (M.trans ? seriesChip(M) : 'Места') : esc(RTOPIC[T.topic] || T.topic)}</span><span class="muted">${x.words} ${ru3(x.words, 'слово', 'слова', 'слов')} · около ${x.min} мин</span>`;
    txt.innerHTML = `
      <div class="rd-bar">
        <a class="link rd-back" href="${poem ? '#reading/poems' : place ? '#reading/places' : say ? '#reading/sayings' : '#reading'}" id="r-back">${poem ? '‹ Все стихи' : place ? '‹ Карта' : say ? '‹ Все поговорки' : '‹ Все тексты'}</a>
        <span class="spacer"></span>
        <button class="btn" id="r-listen" aria-pressed="false" title="Прочитать текст вслух, предложение за предложением">${SPEAKER}<span>Слушать</span></button>
        <button class="btn" id="r-en" aria-pressed="${st.enAll}" title="Показать перевод под каждым абзацем">Перевод</button>
      </div>
      <article class="rd-leaf${poem ? ' pm-leaf' : ''}${say ? ' sy-leaf' : ''}">
        <p class="rd-meta">${meta}</p>
        <h1 class="rd-title ru" lang="en">${esc(T.ru)}</h1>
        <p class="rd-sub">${poem && M.name ? `<span class="ru" lang="ru">${esc(M.name[0])}</span> · ` : ''}${esc(T.en)}</p>
        ${place && Array.isArray(M.forms) ? `<p class="pl-fl"><span class="muted">где · откуда · куда:</span> <span class="ru" lang="en">${M.forms.map(esc).join(' · ')}</span></p>` : ''}
        <div class="rd-text ru${poem ? ' pm-body' : ''}${say ? ' sy-body' : ''}" id="r-body" lang="en" tabindex="0" aria-label="Текст. Нажмите Enter, а затем стрелки, чтобы смотреть слова по одному.">${bodyHTML()}</div>
        <p class="rd-help muted">Нажмите на слово, чтобы увидеть перевод и грамматику. Нажмите между словами, чтобы увидеть перевод всего предложения.</p>
        <p class="rd-verbs muted" id="r-verbs" hidden></p>
        ${poem ? poemExtras(T) : ''}
      </article>
      <section class="rd-qs" id="r-qs" aria-label="Вопросы"></section>
      <aside class="sheet" id="r-sheet" hidden aria-label="О слове"></aside>`;
    renderQs(); listenBtn(); verbsLine();
    if (st.io) st.io.disconnect();
    if ('IntersectionObserver' in window) {
      st.io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !st.qAt) st.qAt = Date.now(); }, { threshold: 0.05 });
      st.io.observe($('#r-qs'));
    }
  }
  function rerenderBody() { // keep the first visible sentence where it is
    const body = $('#r-body'); if (!body) return;
    const top = ($('.top')?.offsetHeight || 0);
    const anchor = $$('.sn', body).find(el => el.getBoundingClientRect().bottom > top + 4);
    const before = anchor ? anchor.getBoundingClientRect().top : 0;
    body.innerHTML = bodyHTML(); markSel(); if (st.play) markPlay(st.play.i, true);
    if (anchor) { const a2 = $('#' + anchor.id); if (a2) window.scrollBy(0, a2.getBoundingClientRect().top - before); }
  }

  /* questions */
  function renderQs() {
    const T = st.T, box = $('#r-qs'); if (!T || !box) return;
    const r = rs(T.id), a = answers(T, r), n = nq(T), done = a.filter(x => x != null).length, ok = a.filter(x => x === 0).length;
    box.innerHTML = `
      <h2 class="rd-qh">Вопросы</h2>
      <p class="muted rd-qsub">${done === n ? `Верно ${ok} из ${n}.` : `${n} ${ru3(n, 'вопрос', 'вопроса', 'вопросов')} по-английски о тексте${done ? ` · отвечено: ${done}` : ''}.`}</p>
      <ol class="rd-ql">${T.q.map((q, qi) => qHTML(q, qi, a[qi])).join('')}</ol>
      ${done === n ? doneHTML(ok, n, r) : ''}`;
  }
  function qHTML(q, qi, ans) {
    const answered = ans != null, order = st.order[qi] || q.o.map((_, k) => k);
    const opts = order.map((oi, k) => {
      const cls = !answered ? '' : oi === 0 ? 'right' : oi === ans ? 'wrong' : 'dim';
      const mk = answered && oi === 0 ? '✓' : answered && oi === ans ? '✗' : RLET[k];
      return `<button class="opt4 ${cls}" data-q="${qi}" data-o="${oi}"${answered ? ' disabled' : ''}><span class="k" aria-hidden="true">${mk}</span><span class="ru" lang="en">${esc(q.o[oi])}</span></button>`;
    }).join('');
    return `<li class="rq" id="r-q${qi}">
      <p class="rq-q"><span class="rq-n">${qi + 1}.</span> <span class="ru" lang="en">${esc(q.q)}</span></p>
      ${st.qen.has(qi) ? `<p class="rq-en">${esc(q.qen)}</p>` : `<button class="link rq-enb" data-qen="${qi}">Показать вопрос по-русски</button>`}
      <div class="opts4 rq-opts" role="group" aria-label="Ответы на вопрос ${qi + 1}">${opts}</div>
      ${answered ? whyHTML(q, ans) : ''}</li>`;
  }
  function whyHTML(q, ans) {
    const T = st.T, ok = ans === 0, ev = (q.s || []).filter(si => T.s[si]);
    return `<div class="why">
      <p class="verdict${ok ? '' : ' no'}">${ok ? '✓ Верно!' : `✗ Не совсем. <small>Правильный ответ: <span class="ru" lang="en">${esc(q.o[0])}</span></small>`}</p>
      <p class="whytext">${ruSpans(q.why)}</p>
      ${ev.map(si => `<div class="example rq-ev"><p class="ex ru" lang="en">${esc(T.s[si].ru)}</p><button class="say small" data-say-s="${si}" aria-label="Слушать предложение" title="Слушать предложение">${SPEAKER}</button><p class="ex-en">${esc(T.s[si].en)}</p></div>`).join('')}
      ${ev.length ? `<button class="link" data-goto="${ev[0]}">Найти в тексте</button>` : ''}
    </div>`;
  }
  function doneHTML(ok, n, r) {
    const dayNext = DY.nextFor('reading');
    const nx = nextAfter(st.T.id), first = r && Array.isArray(r.f) ? r.f.filter(v => v === 1).length : ok;
    return `<div class="rd-done">
      <p class="big">Готово!</p>
      <p>Верно ${ok} из ${n}${r && r.k > 1 ? ` в этот раз, ${first} из ${n} с первого раза` : ''}.</p>
      <div class="row-btns">
        ${dayNext ? `<button class="btn primary" data-daynext>${esc(dayNext)}</button>` : ''}
        ${nx ? `<a class="btn${dayNext ? '' : ' primary'}" href="#reading/${esc(nx.id)}">${isPlace(nx) ? 'Дальше' : 'Следующий текст'}:&nbsp;<span class="ru" lang="en">${esc(nx.ru)}</span></a>` : ''}
        <button class="btn" id="r-again">Ответить на вопросы ещё раз</button>
        ${isPlace(st.T) ? '<a class="btn" href="#reading/places">Карта</a>' : '<a class="btn" href="#reading">Все тексты</a>'}
      </div></div>`;
  }
  function answer(qi, oi) {
    const T = st.T; if (!T || !T.q[qi]) return;
    if (answers(T, rs(T.id))[qi] != null) return;
    const now = Date.now(), ok = oi === 0, ms = clamp(now - (st.qAt || now), 0, 120000);
    st.qAt = now;
    let finished = false;
    edit(T.id, x => {
      const n = nq(T);
      x.a = answers(T, x).slice(); x.a[qi] = oi;
      x.f = Array.isArray(x.f) && x.f.length === n ? x.f.slice() : new Array(n).fill(null);
      if (x.f[qi] == null) x.f[qi] = ok ? 1 : 0;
      if (x.a.every(v => v != null)) { x.k = (x.k || 0) + 1; if (!x.d) { x.d = now; finished = true; } }
    });
    logPush([now, `${T.id}.q${qi}`, ok ? 'ok' : 'o' + oi, ms]);
    bumpDay(finished ? { rdq: 1, rdok: ok ? 1 : 0, rdn: 1 } : { rdq: 1, rdok: ok ? 1 : 0 }, 1);
    if (finished) logPush([now, T.id, 'read', Math.round(((rs(T.id) || {}).ms || 0) + st.act.acc)]);
    actPing(); renderQs();
    const a = answers(T, rs(T.id)), nxt = a.findIndex(v => v == null);
    if (nxt >= 0) $(`#r-q${nxt} .opt4`)?.focus({ preventScroll: true });
    else { const d = $('.rd-done'); if (d) { d.scrollIntoView({ block: 'nearest', behavior: smooth() }); $('.rd-done .btn')?.focus({ preventScroll: true }); } }
  }
  function retry() {
    const T = st.T; if (!T) return;
    edit(T.id, x => { x.a = new Array(nq(T)).fill(null); });
    st.order = T.q.map(q => shuffle(q.o.map((_, k) => k)));
    st.qAt = Date.now();
    logPush([Date.now(), T.id, 'retry', 0]);
    renderQs(); $('#r-qs').scrollIntoView({ block: 'start', behavior: smooth() });
  }

  /* tapping words: the sheet */
  const sheetH = () => { const sh = $('#r-sheet'); return sh && !sh.hidden ? sh.offsetHeight : 0; };
  function group(si, ti, T = st.T) { // the words of a fixed expression are looked up together
    const s = T.s[si], w = s.w, k = w[ti][2], L = T.lex[k];
    let a = ti, b = ti;
    if (L && / /.test(L[0])) {
      const gap = (x, y) => /^\s*$/.test(s.ru.slice(w[x][1], w[y][0]));
      while (a > 0 && w[a - 1][2] === k && gap(a - 1, a)) a--;
      while (b < w.length - 1 && w[b + 1][2] === k && gap(b, b + 1)) b++;
    }
    return [a, b];
  }
  function findCard(lemma) { const f = fold(lemma); return S.deck.find(c => fold(c.ru) === f) || null; }
  function select(si, ti, log = true) {
    const T = st.T; if (!T || !T.s[si]) return;
    if (ti >= 0) ti = group(si, ti)[0];
    st.sel = { s: si, i: ti };
    markSel(); openSheet(); listenBtn();
    if (log) {
      const now = Date.now();
      if (ti >= 0) {
        const k = T.s[si].w[ti][2];
        logPush([now, `${T.id}.s${si}.w${ti}`, 'look', 0]); bumpDay({ rdlk: 1 }, 1);
        if (!((rs(T.id) || {}).lk || []).includes(k)) edit(T.id, x => { x.lk = [...new Set([...(x.lk || []), k])]; });
      } else logPush([now, `${T.id}.s${si}`, 'sentence', 0]);
    }
    actPing();
    keepVisible(ti >= 0 ? $(`#r-s${si} .w[data-i="${ti}"]`) : $('#r-s' + si));
  }
  function markSel() {
    const body = $('#r-body'); if (!body) return;
    $$('.sel', body).forEach(x => x.classList.remove('sel'));
    if (!st.sel) return;
    const sn = $('#r-s' + st.sel.s); if (!sn) return;
    sn.classList.add('sel');
    if (st.sel.i >= 0) {
      const [a, b] = group(st.sel.s, st.sel.i), k = st.T.s[st.sel.s].w[st.sel.i][2];
      for (let x = a; x <= b; x++) $(`.w[data-i="${x}"]`, sn)?.classList.add('sel');
      $$(`.w[data-k="${k}"]`, body).forEach(x => x.classList.add('lk'));
    }
  }
  function keepVisible(el) {
    if (!el) return;
    const r = el.getBoundingClientRect(), top = ($('.top')?.offsetHeight || 0) + 8, bottom = window.innerHeight - sheetH() - 12;
    if (r.bottom > bottom) window.scrollBy({ top: r.bottom - bottom + 28, behavior: smooth() });
    else if (r.top < top) window.scrollBy({ top: r.top - top - 28, behavior: smooth() });
  }
  function addHTML(L) {
    if (NOADD.test(L[1])) return '';
    const mid = st.added.get(L[0]);
    if (mid && S.mine[mid]) return `<p class="sh-ok">✓ Добавлено в словарь <button class="link" id="sh-undo">Отменить</button></p>`;
    const c = findCard(L[0]);
    if (c) return `<p class="sh-ok">✓ Уже есть в словаре <span class="muted">(${esc(c.en)})</span> <button class="link" id="sh-add">Всё равно добавить</button></p>`;
    return `<div class="sh-add"><button class="btn primary" id="sh-add">+ В словарь<kbd>A</kbd></button></div>`;
  }
  function verbHTML(L) {
    return '';
    const vid = vrOfLex(L); if (!vid) return '';
    if (vrOn(vid)) return `<p class="sh-ok sh-vb">✓ In your Verbs practice <button class="link" id="sh-vdel">Remove</button></p>`;
    return `<div class="sh-add sh-vb"><button class="btn" id="sh-vadd">+ Add to Verbs<kbd>V</kbd></button></div>`;
  }
  function textVerbs(T) { const out = new Set(); for (const L of T.lex) { const v = vrOfLex(L); if (v) out.add(v); } return [...out]; }
  function verbsLine() {
    const box = $('#r-verbs'), T = st.T; if (!box || !T) return;
    const vs = textVerbs(T), on = vs.filter(vrOn).length, n = vs.length;
    box.hidden = !n; if (!n) return;
    box.innerHTML = on === n ? ''
      : '';
  }
  function vrToggle(on) {
    const L = st.sel && st.sel.i >= 0 ? st.T.lex[st.T.s[st.sel.s].w[st.sel.i][2]] : null, vid = vrOfLex(L); if (!vid) return;
    vrSet([vid], on); toast(on ? `${L[0]} added to Verbs` : `${L[0]} taken out of Verbs`);
    openSheet(); verbsLine();
  }
  function rootHTML(L) {
    const R = st.roots && L && L[0] ? st.roots[fold(L[0])] : null;
    return Array.isArray(R) && /^rt-[a-z]+$/.test(R[0]) ? `<p class="sh-root"><a href="#theory/${R[0]}">Корень <span class="ru" lang="en">${esc(R[1])}</span>: ${esc(String(R[2]).toLowerCase())} ›</a></p>` : '';
  }
  function sheetHTML() {
    const T = st.T, { s: si, i: ti } = st.sel, s = T.s[si];
    const nav = `<div class="sh-nav"><button id="sh-prev" aria-label="Предыдущее слово" title="Предыдущее слово (←)">‹</button><button id="sh-next" aria-label="Следующее слово" title="Следующее слово (→)">›</button><button id="sh-x" aria-label="Закрыть" title="Закрыть (Esc)">×</button></div>`;
    let head, word = '';
    if (ti >= 0) {
      const w = s.w[ti], L = T.lex[w[2]] || ['', '', '', 'other'], g = T.gram[w[3]] || '';
      const [a, b] = group(si, ti), form = s.ru.slice(s.w[a][0], s.w[b][1]);
      head = `<div class="sh-top"><p class="sh-lemma"><span class="ru" lang="en">${esc(L[0])}</span><button class="say small" id="sh-say" aria-label="Слушать слово" title="Слушать слово (R)">${SPEAKER}</button></p>${nav}</div>`;
      word = `<p class="sh-lab">${ruSpans(L[1])}</p>
        ${L[2] ? `<p class="sh-gloss">${ruSpans(L[2])}</p>` : ''}
        ${fold(form) !== fold(L[0]) ? `<p class="sh-form">В тексте: <span class="ru" lang="en">${esc(form)}</span></p>` : ''}
        ${g ? `<p class="sh-gram">${ruSpans(g)}</p>` : ''}
        ${L[4] ? `<p class="sh-note">${noteHTML(L[4])}</p>` : ''}
        ${rootHTML(L)}${addHTML(L)}${verbHTML(L)}`;
    } else head = `<div class="sh-top"><p class="sh-lemma"><span class="sh-sn">Предложение ${si + 1} из ${T.s.length}</span></p>${nav}</div>`;
    const en = st.shown.has(si);
    return `${head}${word}
      <div class="sh-sent${ti < 0 ? ' only' : ''}">
        <div class="sh-row"><button class="btn" id="sh-play" title="Слушать предложение (S)">${SPEAKER}<span>Слушать предложение</span></button><button class="btn" id="sh-en" aria-expanded="${en}" title="${en ? 'Скрыть' : 'Показать'} перевод (E)">${en ? 'Скрыть перевод' : 'Показать перевод'}</button></div>
        ${en ? `<p class="sh-en" lang="ru">${esc(s.en)}</p>` : ''}
      </div>`;
  }
  function openSheet() {
    const sh = $('#r-sheet'); if (!sh || !st.sel) return;
    const was = !sh.hidden;
    sh.innerHTML = sheetHTML(); sh.hidden = false;
    if (!was) { sh.classList.remove('show'); void sh.offsetWidth; sh.classList.add('show'); }
    $('#v-reading').style.paddingBottom = sh.offsetHeight + 'px';
  }
  function closeSheet() {
    st.sel = null; markSel();
    const sh = $('#r-sheet'); if (sh) { sh.hidden = true; sh.innerHTML = ''; }
    $('#v-reading').style.paddingBottom = '';
    listenBtn();
  }
  function step(dir) {
    const T = st.T; if (!T) return;
    if (!st.sel) { select(0, 0); return; }
    let si = st.sel.s, ti = st.sel.i;
    if (ti >= 0) { const [a, b] = group(si, ti); ti = dir > 0 ? b + 1 : a - 1; } else ti = dir > 0 ? 0 : -1;
    for (;;) {
      if (ti >= T.s[si].w.length) { if (++si >= T.s.length) return; ti = 0; continue; }
      if (ti < 0) { if (--si < 0) return; ti = T.s[si].w.length - 1; continue; }
      break;
    }
    select(si, ti);
  }
  function noteFor(T, si, ti) { // the word's own note and forms, then how it appears in this text
    const s = T.s[si], w = s.w[ti], L = T.lex[w[2]] || [], [a, b] = group(si, ti, T);
    const form = s.ru.slice(s.w[a][0], s.w[b][1]);
    const lines = [];
    const motion = /^verb of motion/.test(L[1] || '') ? L[1][0].toUpperCase() + L[1].slice(1) + '.' : '';
    const own = String(L[4] || '').trim();
    if (motion) lines.push(motion);
    if (own) lines.push(...own.split('\n'));
    let g = String(T.gram[w[3]] || '').split(' · ').map(x => x.trim()).filter(Boolean).join('; ');
    if (/^[A-Z][a-z]/.test(g)) g = g[0].toLowerCase() + g.slice(1);
    const where = `Из текста «${T.ru}».`;
    if (g) lines.push(`В тексте: ${form} — ${g}${/[.!?…]$/.test(g) ? '' : '.'} ${where}`);
    else if (fold(form) !== fold(L[0] || '')) lines.push(`В тексте: ${form}. ${where}`);
    else lines.push(where);
    return lines.join('\n');
  }
  function locate(T, c) { // the sentence and word a card was taken from
    const f = fold(c.ru || ''), ex = String(c.ex || ''), m = ex.match(/\*([^*]+)\*/), sent = fold(ex.replace(/\*/g, '')), form = m ? fold(m[1]) : '';
    let best = null;
    for (let si = 0; si < T.s.length; si++) {
      const s = T.s[si];
      for (let ti = 0; ti < s.w.length; ti++) {
        const L = T.lex[s.w[ti][2]]; if (!L || fold(L[0]) !== f) continue;
        const [a, b] = group(si, ti, T);
        if (a !== ti) continue;
        const score = (fold(s.ru) === sent ? 2 : 0) + (fold(s.ru.slice(s.w[a][0], s.w[b][1])) === form ? 1 : 0);
        if (!best || score > best.score) best = { s: si, i: ti, score };
        if (score === 3) return best;
      }
    }
    return best;
  }
  const OLDNOTE = /^Из текста «[^»\n]*»\.$/;
  let upBusy = false, upT = 0;
  function upgradeSoon() { clearTimeout(upT); upT = setTimeout(upgrade, 1500); }
  async function upgrade() { // words taken from a text before the notes existed get theirs now
    if (upBusy || !S.ready) return;
    const old = () => Object.values(S.mine).filter(c => c && c.from === 'reading' && /^r\d+$/.test(String(c.rd || '')) && OLDNOTE.test(String(c.note || '')));
    const ids = [...new Set(old().map(c => c.rd))];
    if (!ids.length) return;
    upBusy = true; let n = 0;
    try {
      for (const rd of ids) {
        const T = await getText(rd); if (!T) continue;
        for (const c of old()) {
          if (c.rd !== rd) continue;
          const at = locate(T, c); if (!at) continue;
          const note = noteFor(T, at.s, at.i); if (!note || note === c.note) continue;
          S.mine[c.id] = { ...c, note, t: Date.now() }; sync.q.add('mine/' + c.id); n++;
        }
      }
    } finally { upBusy = false; }
    if (!n) return;
    enqueue([...sync.q][0]); rebuildDeck();
    if (view === 'flashcards' && !ses.revealed) renderStudy();
    else if (view === 'flashcards' && S.byId.has(ses.cur)) $('#c-note').innerHTML = noteHTML(S.byId.get(ses.cur).note || '');
    if (view === 'list') renderList();
  }
  function addWord() {
    const T = st.T, sel = st.sel; if (!T || !sel || sel.i < 0) return;
    const s = T.s[sel.s], [a, b] = group(sel.s, sel.i), L = T.lex[s.w[sel.i][2]];
    if (!L || NOADD.test(L[1])) return;
    const now = Date.now(), id = 'u' + rid();
    const ex = s.ru.slice(0, s.w[a][0]) + '*' + s.ru.slice(s.w[a][0], s.w[b][1]) + '*' + s.ru.slice(s.w[b][1]);
    S.mine[id] = { id, ru: L[0], en: L[2] || '', ...lexCard(L), ex, exEn: s.en, note: noteFor(T, sel.s, a), from: 'reading', rd: T.id, created: now, t: now };
    enqueue('mine/' + id); rebuildDeck();
    if (ses.answered === 0 && !ses.revealed) startSession();
    st.added.set(L[0], id);
    const entry = [now, `${T.id}.s${sel.s}.w${sel.i}`, 'add', 0];
    st.addLog.set(id, { entry, wk: logPush(entry) });
    bumpDay({ rdadd: 1 }, 1);
    openSheet(); actPing();
    toast('Добавлено в словарь: ' + L[0]);
  }
  function undoAdd() {
    const T = st.T, sel = st.sel; if (!T || !sel || sel.i < 0) return;
    const L = T.lex[T.s[sel.s].w[sel.i][2]], id = L && st.added.get(L[0]);
    if (!id || !S.mine[id]) return;
    delete S.mine[id]; enqueue('mine/' + id); rebuildDeck();
    ses.q = ses.q.filter(x => x !== id);
    if (ses.answered === 0 && !ses.revealed) startSession();
    st.added.delete(L[0]);
    const lg = st.addLog.get(id); if (lg) { logPop(lg.wk, lg.entry); st.addLog.delete(id); }
    bumpDay({ rdadd: 1 }, -1);
    openSheet(); toast('Убрано из словаря');
  }
  function playSentence(si = st.sel && st.sel.s, btn = $('#sh-play')) {
    const T = st.T; if (!T || si == null || !T.s[si]) return;
    speech.say(T.s[si].ru, btn);
    logPush([Date.now(), `${T.id}.s${si}`, 'play', 0]); actPing();
  }
  function playWord() {
    const T = st.T, sel = st.sel; if (!T || !sel || sel.i < 0) return;
    const L = T.lex[T.s[sel.s].w[sel.i][2]]; if (L) speech.say(L[0], $('#sh-say'));
  }
  function toggleEn() {
    const sel = st.sel; if (!sel) return;
    if (st.shown.has(sel.s)) st.shown.delete(sel.s);
    else { st.shown.add(sel.s); logPush([Date.now(), `${st.T.id}.s${sel.s}`, 'en', 0]); }
    openSheet(); actPing();
    keepVisible(sel.i >= 0 ? $(`#r-s${sel.s} .w[data-i="${sel.i}"]`) : $('#r-s' + sel.s));
  }

  /* listening to the whole text */
  function listenBtn() {
    const b = $('#r-listen'); if (!b) return;
    b.setAttribute('aria-pressed', String(!!st.play));
    $('span', b).textContent = st.play ? 'Пауза' : st.sel ? 'Слушать отсюда' : st.playFrom ? 'Продолжить' : 'Слушать';
  }
  function markPlay(i, quiet) {
    $$('#r-body .sn.on').forEach(x => x.classList.remove('on'));
    if (i < 0) return;
    const el = $('#r-s' + i); if (!el) return;
    el.classList.add('on');
    if (quiet) return;
    const r = el.getBoundingClientRect(), top = ($('.top')?.offsetHeight || 0) + 8, bottom = window.innerHeight - sheetH() - 8;
    if (r.top < top || r.bottom > bottom) window.scrollBy({ top: r.top - top - Math.max(24, (bottom - top - r.height) / 3), behavior: smooth() });
  }
  function listen() {
    const T = st.T; if (!T) return;
    if (st.play) { speech.stop(); return; }
    const from = st.sel ? st.sel.s : st.playFrom < T.s.length ? st.playFrom : 0;
    st.play = { i: from }; listenBtn();
    logPush([Date.now(), `${T.id}.s${from}`, 'listen', 0]);
    speech.read(T.s.map(s => s.ru), from, i => { if (!st.play) return; st.play.i = i; markPlay(i); actPing(); }, full => {
      const at = st.play ? st.play.i : 0;
      st.play = null; st.playFrom = full ? 0 : at; markPlay(-1); listenBtn();
    });
  }
  function toggleEnAll() {
    st.enAll = !st.enAll;
    const b = $('#r-en'); if (b) b.setAttribute('aria-pressed', String(st.enAll));
    if (st.enAll && st.T) logPush([Date.now(), st.T.id, 'en-all', 0]);
    rerenderBody(); actPing();
  }

  function onClick(e) {
    const t = e.target;
    if (t.closest('#r-reload')) { if (st.cur) openText(st.cur); return; }
    if (!st.cur) {
      const pin = t.closest('[data-city]'); if (pin) { pickCity(pin.dataset.city); return; }
      const mz = t.closest('[data-mapz]');
      if (mz) { const v = mz.dataset.mapz; if (st.mapSet === 'ru') st.mapZ = PVIEW[v] ? v : 'all'; else if ((PZOOMS[st.mapSet] || []).some(([k]) => k === v)) st.mapZBy[st.mapSet] = v; const box = $('#pl-mapbox'); if (box) box.innerHTML = mapHead() + mapHTML(); return; }
      const ms = t.closest('[data-mapset]'); if (ms) { st.mapSet = PSETS.some(([k]) => k === ms.dataset.mapset) ? ms.dataset.mapset : 'ru'; renderPlaces(); return; }
      const sp = t.closest('[data-say-place]'); if (sp) { speech.say(sp.dataset.sayPlace, sp); return; }
      if (t.closest('[data-cases-place]')) { CASES.practise('place'); return; }
    }
    if (!st.T) return;
    const sheet = t.closest('#r-sheet');
    if (sheet) {
      if (t.closest('#sh-x')) closeSheet();
      else if (t.closest('#sh-prev')) step(-1);
      else if (t.closest('#sh-next')) step(1);
      else if (t.closest('#sh-say')) playWord();
      else if (t.closest('#sh-play')) playSentence();
      else if (t.closest('#sh-en')) toggleEn();
      else if (t.closest('#sh-add')) addWord();
      else if (t.closest('#sh-undo')) undoAdd();
      else if (t.closest('#sh-vadd')) vrToggle(true);
      else if (t.closest('#sh-vdel')) vrToggle(false);
      return;
    }
    if (t.closest('[data-vr-text]')) return;
    if (t.closest('[data-vr-go]')) return;
    const w = t.closest('#r-body .w');
    if (w) {
      const si = +w.closest('.sn').dataset.s, ti = +w.dataset.i;
      const cur = st.sel && st.sel.s === si && st.sel.i >= 0 ? group(si, st.sel.i) : null;
      if (cur && ti >= cur[0] && ti <= cur[1]) closeSheet(); else select(si, ti);
      return;
    }
    const sn = t.closest('#r-body .sn') || (!t.closest('button') && t.closest('#r-body .pm-l')?.querySelector('.sn'));
    if (sn) { const si = +sn.dataset.s; if (st.sel && st.sel.s === si && st.sel.i < 0) closeSheet(); else select(si, -1); return; }
    if (t.closest('#r-back')) { if (st.fromLib) { e.preventDefault(); history.back(); } return; }
    if (t.closest('#r-listen')) { listen(); return; }
    if (t.closest('#r-en')) { toggleEnAll(); return; }
    const o = t.closest('.rq-opts [data-o]');
    if (o && !o.disabled) { answer(+o.dataset.q, +o.dataset.o); return; }
    const qe = t.closest('[data-qen]');
    if (qe) { const qi = +qe.dataset.qen; st.qen.add(qi); logPush([Date.now(), `${st.T.id}.q${qi}`, 'q-en', 0]); renderQs(); $(`#r-q${qi} .opt4`)?.focus({ preventScroll: true }); return; }
    const sp = t.closest('[data-say-s]');
    if (sp) { playSentence(+sp.dataset.sayS, sp); return; }
    const gt = t.closest('[data-goto]');
    if (gt) {
      const el = $('#r-s' + gt.dataset.goto); if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: smooth() });
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      return;
    }
    if (t.closest('#r-again')) { retry(); return; }
    if (st.sel && !t.closest('button,a,.rd-qs')) closeSheet();
  }
  function key(e) {
    if (!st.T) return;
    const k = e.key, body = $('#r-body'), onBody = document.activeElement === body;
    if (k === 'Escape') { if (st.sel) { e.preventDefault(); closeSheet(); } return; }
    if ((k === 'ArrowRight' || k === 'ArrowLeft') && (st.sel || onBody)) { e.preventDefault(); step(k === 'ArrowRight' ? 1 : -1); return; }
    if (k === 'Enter' && onBody && !st.sel) { e.preventDefault(); select(0, 0); return; }
    if (!st.sel || e.target.closest('button,a') && k === 'Enter') return;
    if (k === 's' || k === 'S') { e.preventDefault(); playSentence(); }
    else if (k === 'e' || k === 'E') { e.preventDefault(); toggleEn(); }
    else if (k === 'r' || k === 'R') { e.preventDefault(); playWord(); }
    else if ((k === 'a' || k === 'A') && st.sel.i >= 0) {
      e.preventDefault();
      const L = st.T.lex[st.T.s[st.sel.s].w[st.sel.i][2]];
      if (L && !st.added.get(L[0]) && !findCard(L[0])) addWord();
    }
    else if ((k === 'v' || k === 'V') && st.sel.i >= 0) {
      const vid = vrOfLex(st.T.lex[st.T.s[st.sel.s].w[st.sel.i][2]]);
      if (vid && !vrOn(vid)) { e.preventDefault(); vrToggle(true); }
    }
  }
  function onScroll() {
    if (!st.T || view !== 'reading') return;
    const now = Date.now(); if (now - st.pingT > 4000) { st.pingT = now; actPing(); }
  }
  function onHide() { actFlush(true); flushTimers(); }
  function onShow() { if (st.T && view === 'reading' && !st.act.on) actStart(); }
  function remote() {
    upgradeSoon();
    if (view === 'reading') {
      if (!st.cur && st.loaded) renderLib();
      else if (st.T) { renderQs(); verbsLine(); if (st.sel) openSheet(); }
    } else if (view === 'progress' && S.ready) progress();
  }
  const readIds = () => st.idx.filter(isRead).map(x => x.id);

  /* the reading panel in Progress */
  function progress() {
    const sub = $('#p-read-sub'); if (!sub) return;
    const N = st.idx.length, read = st.idx.filter(isRead), c = comprehension(), mine = fromReading().sort((a, b) => (b.created || 0) - (a.created || 0));
    const tot = dayTotals(), now = Date.now(); let ms7 = 0;
    for (let i = 0; i < 7; i++) { const x = tot[dayKey(now - i * DAY)]; if (x) ms7 += x.rdms || 0; }
    const any = read.length || c.a || mine.length || ms7;
    sub.textContent = !st.loaded ? (st.failed ? 'Не удалось загрузить тексты.' : 'Загружаю тексты…')
      : any ? `Прочитано текстов: ${read.length} из ${N} · добавлено в словарь: ${mine.length}${c.a ? ` · ${Math.round(100 * c.r / c.a)}% ответов верны с первого раза` : ''}${ms7 >= MIN ? ` · ${Math.round(ms7 / MIN)} мин чтения за последние 7 дней` : ''}.`
        : 'Пока ни одного прочитанного текста. Здесь появится, что вы прочитали и насколько хорошо поняли.';
    const P = st.poems, pr = P.filter(isRead).length, pc = comprehension(isPoem, P);
    if (P.length && (pr || pc.a)) sub.textContent += ` Poems: ${pr} of ${P.length} read.`;
    const C = st.places, cr = C.filter(isRead).length, plc = comprehension(isPlace, C);
    if (C.length && (cr || plc.a)) sub.textContent += ` Места: прочитано ${cr} из ${C.length}.`;
    const Y = st.says, yr = Y.filter(isRead).length, yc = comprehension(isSay, Y);
    if (Y.length && (yr || yc.a)) sub.textContent += ` Sayings: ${yr} of ${Y.length} themes done.`;
    $('#p-read tbody').innerHTML = [...RLEVELS, ...(P.length ? [['Poems']] : []), ...(C.length ? [['Места']] : []), ...(Y.length ? [['Sayings']] : [])].map(([lv]) => {
      const poems = lv === 'Poems', places = lv === 'Места', says = lv === 'Sayings', its = poems ? P : places ? C : says ? Y : st.idx.filter(x => x.lvl === lv); if (!its.length) return '';
      const nr = its.filter(isRead).length, cc = poems ? pc : places ? plc : says ? yc : comprehension(x => x.lvl === lv), pr = Math.round(100 * nr / its.length);
      const t1 = `${lv}: прочитано ${nr} из ${its.length}`;
      const readCell = `<td title="${esc(t1)}"><div class="ccell" role="img" aria-label="${esc(t1)}"><span class="pct">${nr}/${its.length}</span><span class="meter"><i style="width:${pr}%"></i></span></div></td>`;
      let accTd = '<td><span class="muted" style="font-size:13px">Пока нет ответов</span></td>';
      if (cc.a) {
        const pct = Math.round(100 * cc.r / cc.a), t2 = `${lv}: с первого раза верно ${cc.r} из ${cc.a}`;
        accTd = `<td title="${esc(t2)}"><div class="ccell" role="img" aria-label="${esc(t2)}"><span class="pct">${pct}%</span><span class="meter"><i style="width:${pct}%"></i></span><small>верно ${cc.r} из ${cc.a}</small></div></td>`;
      }
      return `<tr><td>${esc(lv)}</td>${readCell}${accTd}</tr>`;
    }).join('');
    const fmt = ts => shifted(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    const recent = [...st.idx, ...P, ...C, ...Y].filter(x => (rs(x.id) || {}).l).sort((a, b) => rs(b.id).l - rs(a.id).l).slice(0, 5);
    $('#p-rrecent').innerHTML = recent.length ? recent.map(x => {
      const r = rs(x.id), [ok, n] = firstScore(x);
      return `<li><a href="#reading/${esc(x.id)}" class="ru" lang="en">${esc(x.ru)}</a> <span class="muted">· ${isPlace(x) ? `место, ${esc(x.lvl)}` : esc(x.lvl)} · ${r.d ? `прочитан ${esc(fmt(r.d))} · с первого раза ${ok} из ${n}` : `открыт ${esc(fmt(r.l))}, не дочитан`}</span></li>`;
    }).join('') : '<li class="muted">Пока ничего. Откройте текст во вкладке «Чтение».</li>';
    $('#p-rwords').innerHTML = mine.length ? mine.slice(0, 6).map(w => `<li><span class="ru" lang="en">${esc(w.ru)}</span> <span class="muted">· ${esc(w.en)}</span></li>`).join('')
      + (mine.length > 6 ? `<li><a href="#words">Все слова в словаре</a></li>` : '')
      : '<li class="muted">Пока нет. Во время чтения нажмите на слово, а потом «В словарь».</li>';
  }

  return { st, load, go, leave, render, redraw, key, onClick, onScroll, onHide, onShow, remote, progress, flushTimers, upgradeSoon, pick, finishedToday, readIds };
})();

/* ---------- today: the daily session, one step after another ---------- */
const DY = (() => {
  const GOAL = { cases: 0, verbs: 8, listen: 10, reread: 5 };
  const STEPS = ['cards', 'drills', 'listen', 'read'];
  const NAME = { cards: 'Карточки', drills: 'Грамматика', listen: 'Аудирование', read: 'Чтение' };
  const OF_VIEW = { flashcards: 'cards', cases: 'drills', verbs: 'drills', listening: 'listen', reading: 'read' };
  const FIN = { flashcards: '#done', cases: '#k-done', verbs: '#g-done', listening: '#l-done' };   // finish screens that carry their own Next
  const KEY = 'tetrad-en.day';
  let onKey = '';
  try { onKey = sessionStorage.getItem(KEY) || ''; } catch { onKey = ''; }
  const isOn = () => !!onKey && onKey === dayKey();      // the session lasts for this visit and this study day
  function setOn(v) {
    onKey = v ? dayKey() : '';
    try { if (v) sessionStorage.setItem(KEY, onKey); else sessionStorage.removeItem(KEY); } catch { /* kept for this visit only */ }
  }
  const RUW = { card: ['карточка', 'карточки', 'карточек'], review: ['повторение', 'повторения', 'повторений'], 'new word': ['новое слово', 'новых слова', 'новых слов'], question: ['вопрос', 'вопроса', 'вопросов'], 'more text': ['текст', 'текста', 'текстов'], minute: ['минута', 'минуты', 'минут'] };
  const many = (n, one) => `${n} ${RUW[one] ? ru3(n, ...RUW[one]) : one}`;
  const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
  const mins = ms => Math.max(1, Math.round(ms / MIN));
  const andList = xs => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' и ' + xs[xs.length - 1];
  function pace(tot, nf, mf, def) { // the learner's own time per answer over the last week, or a fair guess
    let n = 0, ms = 0; const now = Date.now();
    for (let i = 0; i < 7; i++) {
      const x = tot[dayKey(now - i * DAY)]; if (!x) continue;
      nf.forEach((f, k) => { n += +x[f] || 0; ms += +x[mf[k]] || 0; });
    }
    return n >= 10 ? clamp(ms / n, def / 3, def * 3) : def;
  }
  function cardQueue() { // the flashcards still waiting today
    if (!S.ready) return [];
    if (ses.day === dayKey()) return [ses.cur, ...ses.q].filter(Boolean);
    return buildQueue();
  }
  function status() {
    const tot = dayTotals(), t = tot[dayKey()] || {}, g = f => +t[f] || 0;
    const q = cardQueue();
    let nw = 0, rv = 0, lr = 0;
    for (const id of q) { const p = prog(id); if (isNew(p)) nw++; else if (p.st === 'review') rv++; else lr++; }
    const cards = { k: 'cards', n: g('n'), left: q.length, nw, rv, lr, rvd: g('rv'), rok: g('rok'), ms: g('ms') };
    cards.done = S.ready && !q.length;
    cards.frac = cards.done ? 1 : cards.n / (cards.n + cards.left);
    cards.est = (rv + 1.5 * lr + 2 * nw) * pace(tot, ['n'], ['ms'], 9000);   // new words take longer and come back once or twice
    const cn = g('cn'), vn = g('vn');
    const drills = { k: 'drills', cn, vn, ok: g('cok') + g('vok'), ms: g('cms') + g('vms') };
    drills.done = cn >= GOAL.cases && vn >= GOAL.verbs;
    drills.frac = (Math.min(cn, GOAL.cases) + Math.min(vn, GOAL.verbs)) / (GOAL.cases + GOAL.verbs);
    drills.est = (Math.max(0, GOAL.cases - cn) + Math.max(0, GOAL.verbs - vn)) * pace(tot, ['cn', 'vn'], ['cms', 'vms'], 20000);
    const ln = g('ln');
    const listen = { k: 'listen', n: ln, ok: g('lok'), ms: g('lms') };
    listen.done = ln >= GOAL.listen;
    listen.frac = Math.min(ln, GOAL.listen) / GOAL.listen;
    listen.est = Math.max(0, GOAL.listen - ln) * pace(tot, ['ln'], ['lms'], 20000);
    const fin = RD.finishedToday(), pk = RD.pick();
    const read = { k: 'read', fin, pick: pk, q: g('rdq'), ms: g('rdms') };
    read.done = g('rdn') > 0 || fin.length > 0 || (!!pk && pk.again && read.q >= GOAL.reread);
    read.frac = read.done ? 1 : pk && pk.cont ? 0.1 + 0.8 * pk.answered / pk.nq : 0;
    read.est = read.done ? 0 : (((pk && pk.x.min) || 3) + 3) * MIN;   // reading, then five questions
    const steps = [cards, drills, listen, read];
    return { tot, t, steps, by: { cards, drills, listen, read }, open: steps.find(x => !x.done) || null,
      frac: steps.reduce((s, x) => s + x.frac, 0) / steps.length, doneN: steps.filter(x => x.done).length };
  }
  function partDone(s, v) { // the part of today's session that this view is for
    if (v === 'cases') return s.by.drills.cn >= GOAL.cases;
    if (v === 'verbs') return s.by.drills.vn >= GOAL.verbs;
    const k = OF_VIEW[v]; return !!k && s.by[k].done;
  }
  function nextLabel(s = status()) {
    const o = s.open;
    if (!o) return 'Завершить сегодняшнее занятие →';
    const what = o.k === 'cards' ? 'карточки' : o.k === 'drills' ? 'грамматика' : o.k === 'listen' ? 'аудирование' : 'чтение';
    return `Дальше: ${what} →`;
  }
  function nextFor(v) { // the label for a Next button on this view's finish screen, once its part of the day is done
    if (!isOn()) return '';
    const s = status(); return partDone(s, v) ? nextLabel(s) : '';
  }
  function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
  function launch(k, s = status()) {
    const x = s.by[k]; if (!x) return;
    if (s.open) setOn(true);
    if (k === 'cards') go('#flashcards');
    else if (k === 'drills') {
      if (x.done) go('#verbs');
      else { VB.daily(GOAL.verbs - x.vn); go('#verbs'); }
    } else if (k === 'listen') { if (!x.done) LIS.daily(GOAL.listen - x.n); go('#listening'); }
    else if (k === 'read') go(x.done || !x.pick ? '#reading' : '#reading/' + x.pick.x.id);
    window.scrollTo({ top: 0 });
  }
  function next() {
    const s = status();
    if (s.open) { launch(s.open.k, s); return; }
    setOn(false); go('#today'); window.scrollTo({ top: 0 });
  }
  function detail(x) { // [what the step holds, html; its time]
    const tm = x.done ? (x.ms >= 30000 ? `Готово · ${mins(x.ms)} мин` : 'Готово') : `около ${mins(x.est)} мин`;
    if (x.k === 'cards') {
      if (!x.left) return [x.n ? `Ответов: ${x.n}${x.rvd ? ` · вспомнили ${pct(x.rok, x.rvd)}% повторений` : ''}` : 'Сегодня повторять нечего. Добавляйте слова из текстов, и они появятся здесь.', tm];
      if (x.n) return [`Ответов: ${x.n} · осталось ${x.left}`, tm];
      return ['Ждут: ' + andList([x.rv && many(x.rv, 'review'), x.nw && many(x.nw, 'new word'), x.lr && `ещё изучаются: ${x.lr}`].filter(Boolean)), tm];
    }
    if (x.k === 'drills') {
      if (x.done) return [`${many(x.cn + x.vn, 'question')} · верно ${pct(x.ok, x.cn + x.vn)}%`, tm];
      if (x.cn || x.vn) return [`${Math.min(x.vn, GOAL.verbs)} из ${GOAL.verbs}`, tm];
      const weak = [VB].map(d => d.D.loaded && d.weakSpots(1)[0]).filter(Boolean).map(w => ruSpans(w.name));
      return [`${many(GOAL.verbs, 'question')} по грамматике, с упором на слабые места${weak.length ? `. Самое слабое сейчас: ${andList(weak)}` : ''}`, tm];
    }
    if (x.k === 'listen') {
      if (x.done) return [`${many(x.n, 'question')} · верно ${pct(x.ok, x.n)}%`, tm];
      if (x.n) return [`${x.n} из ${GOAL.listen} · верно ${x.ok}`, tm];
      return [`${many(GOAL.listen, 'question')}: поймай слово, какое предложение прозвучало, что оно значит`, tm];
    }
    const t = y => `<span class="ru" lang="en">${esc(y.ru)}</span>`;
    if (x.done) {
      const f = x.fin[0];
      if (!f) return [`Отвечено: ${many(x.q, 'question')}`, tm];
      return [`${t(f.x)} · с первого раза ${f.s[0]} из ${f.s[1]}${x.fin.length > 1 ? ` · и ещё ${many(x.fin.length - 1, 'more text')}` : ''}`, tm];
    }
    const p = x.pick;
    if (!p) return ['Один текст из вкладки «Чтение»', tm];
    if (p.again) return [`Вы прочитали все тексты. Перечитайте один: ${t(p.x)}`, tm];
    if (p.cont) return [`Дочитать ${t(p.x)}${p.answered ? ` · отвечено ${p.answered} из ${p.nq}` : ''}`, tm];
    return [`${t(p.x)} · ${esc(p.x.lvl)} · ${p.x.words} ${ru3(p.x.words, 'слово', 'слова', 'слов')}`, tm];
  }
  function hello() {
    const h = new Date().getHours();
    return h >= 4 && h < 12 ? 'Good morning!' : h >= 12 && h < 17 ? 'Good afternoon!' : 'Good evening!';
  }
  function render() {
    const ld = $('#t-loading'), main = $('#t-main');
    if (!S.ready) { ld.hidden = false; main.hidden = true; return; }
    if (dayKey() !== ses.day && !ses.revealed) { ses.extra = 0; startSession(); }   // a new study day began while the page was open
    ld.hidden = true; main.hidden = false;
    const s = status(), now = Date.now(), t = s.t, g = f => +t[f] || 0;
    const spent = g('ms') + g('cms') + g('vms') + g('lms') + g('rdms'), left = s.steps.reduce((a, x) => a + (x.done ? 0 : x.est), 0);
    const date = shifted(now).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#t-hello').textContent = hello();
    $('#t-sub').textContent = !s.open ? `${date} · сегодня ${many(mins(spent), 'minute')}`
      : spent >= 30000 ? `${date} · уже ${mins(spent)} мин, осталось около ${mins(left)}` : `${date} · около ${many(mins(left), 'minute')}`;
    $('#t-bar').style.width = `${Math.round(100 * s.frac)}%`;
    $('#t-pct').textContent = `Готово шагов: ${s.doneN} из ${STEPS.length}`;
    const started = g('n') + g('cn') + g('vn') + g('ln') + g('rdq') > 0 || g('rdms') >= 1000, btn = $('#t-start');
    btn.hidden = !s.open;
    if (s.open) btn.textContent = started ? `Продолжить: ${NAME[s.open.k].toLowerCase()}` : 'Начать сегодняшнее занятие';
    $('#t-steps').innerHTML = s.steps.map((x, i) => {
      const [d, tm] = detail(x);
      return `<li class="t-step${x.done ? ' t-done' : ''}${x === s.open ? ' t-cur' : ''}">
        <button class="t-row" data-go="${x.k}">
          <span class="t-n" aria-hidden="true">${x.done ? '✓' : i + 1}</span>
          <span class="t-body"><span class="t-h"><b>${NAME[x.k]}</b><span class="t-min">${tm}</span></span><span class="t-d">${d}</span>${x.done ? '' : `<span class="meter t-sm" aria-hidden="true"><i style="width:${Math.round(100 * x.frac)}%"></i></span>`}</span>
          <span class="t-chev" aria-hidden="true">›</span>
        </button></li>`;
    }).join('');
    const fin = $('#t-fin');
    fin.hidden = !!s.open;
    if (!s.open) {
      const qs = g('cn') + g('vn') + g('ln') + g('rdq'), ok = g('cok') + g('vok') + g('lok') + g('rdok'), all = g('n') + qs;
      const streak = streakDays(s.tot, now), tmr = dueTomorrow(), nx = RD.pick();
      fin.innerHTML = `
        <p class="big ru" lang="en">Well done!</p>
        <p>Хорошо поработали! Сегодняшнее занятие окончено.</p>
        <div class="t-sum">
          <div class="mini"><b>${mins(spent)}</b><span>${ru3(mins(spent), 'минута', 'минуты', 'минут')} сегодня</span></div>
          <div class="mini hot"><b>${streak}</b><span>${ru3(streak, 'день', 'дня', 'дней')} подряд</span></div>
          <div class="mini"><b>${all}</b><span>${ru3(all, 'ответ', 'ответа', 'ответов')} сегодня</span></div>
          <div class="mini"><b>${qs ? pct(ok, qs) + '%' : '–'}</b><span>верных ответов</span></div>
        </div>
        <p class="muted">Завтра: ${tmr ? `к повторению ${many(tmr, 'review')}` : 'повторений пока нет'}${nx && !nx.again ? `, а следующий текст — <span class="ru" lang="en">${esc(nx.x.ru)}</span>` : ''}.</p>
        <div class="row-btns"><a class="btn primary" href="#progress">Мой прогресс</a>${nx && !nx.again ? `<a class="btn" href="#reading/${esc(nx.x.id)}">Прочитать ещё текст</a>` : ''}</div>`;
    }
  }
  function bar() { // the slim bar above each step while the session is on
    const b = $('#daybar'); if (!b) return;
    const k = OF_VIEW[view];
    if (!k || !isOn() || !S.ready) { b.hidden = true; return; }
    const s = status(), x = s.by[k], i = STEPS.indexOf(k);
    const part = k === 'cards' ? (x.left ? `ответов ${x.n}, осталось ${x.left}` : `ответов ${x.n}`)
      : k === 'drills' ? `${Math.min(x.vn, GOAL.verbs)} из ${GOAL.verbs}`
      : k === 'listen' ? `${Math.min(x.n, GOAL.listen)} из ${GOAL.listen}`
      : x.done ? 'готово' : x.pick && x.pick.answered ? `вопросов ${x.pick.answered} из ${x.pick.nq}` : 'один текст';
    b.hidden = false;
    $('#db-s').innerHTML = `<b>Шаг ${i + 1} из ${STEPS.length}</b><span class="db-x"> · ${esc(NAME[k])}: ${esc(part)}</span>`;
    $('#db-bar').style.width = `${Math.round(100 * s.frac)}%`;
    const fin = FIN[view] && $(FIN[view]), own = !!fin && !fin.hidden;
    const nb = $('#db-next'), show = partDone(s, view) && !own;
    nb.hidden = !show; if (show) nb.textContent = nextLabel(s);
  }
  let queued = false;
  function tick() { // after any answer: keep the bar and the Today page in step
    if (queued) return; queued = true;
    queueMicrotask(() => { queued = false; if (!S.ready) return; if (view === 'today') render(); else bar(); });
  }
  return { get on() { return isOn(); }, render, bar, tick, next, launch, nextLabel, nextFor };
})();

/* ---------- progress ---------- */
function streakDays(tot = dayTotals(), now = Date.now()) { // days in a row with some practice, today included once it has any
  let streak = 0;
  for (let i = 0; i < 4000; i++) {
    const x = tot[dayKey(now - i * DAY)] || {};
    if ((x.n || 0) + (x.cn || 0) + (x.vn || 0) + (x.ln || 0) + (x.rdq || 0) + (x.rdlk || 0) + (x.rdadd || 0) > 0 || (x.rdms || 0) >= MIN) streak++; else if (i > 0) break;
  }
  return streak;
}
function renderProgress() {
  const now = Date.now(), tot = dayTotals(), today = dayKey(now);
  const streak = streakDays(tot, now);
  let learned = 0, mature = 0, leeches = 0, rv = 0, rok = 0;
  const r = { n: 0, nw: 0, lr: 0, ld: 0, lc: 0, su: 0 };
  for (const c of S.deck) {
    const p = prog(c.id);
    r.n++; if (p && p.susp) r.su++;
    if (isNew(p)) r.nw++; else if (p.st === 'review') { r.ld++; learned++; if ((p.s || 0) >= 21) mature++; } else r.lr++;
    if (isLeech(c)) { r.lc++; leeches++; }
  }
  for (let i = 0; i < 30; i++) { const x = tot[dayKey(now - i * DAY)]; if (x) { rv += x.rv; rok += x.rok; } }
  const t0d = tot[today] || {}, td = { n: (t0d.n || 0) + (t0d.cn || 0) + (t0d.vn || 0) + (t0d.ln || 0) + (t0d.rdq || 0), ms: (t0d.ms || 0) + (t0d.cms || 0) + (t0d.vms || 0) + (t0d.lms || 0) + (t0d.rdms || 0) };
  $('#p-title').textContent = streak ? `${streak} ${ru3(streak, 'день', 'дня', 'дней')} подряд` : 'Прогресс';
  $('#p-stats').innerHTML = [
    [streak, `${ru3(streak, 'день', 'дня', 'дней')} подряд`, 'hot'],
    [td.n, `${ru3(td.n, 'ответ', 'ответа', 'ответов')} сегодня${td.ms ? ` · ${Math.max(1, Math.round(td.ms / MIN))} мин` : ''}`],
    [learned, `${ru3(learned, 'слово выучено', 'слова выучено', 'слов выучено')} · прочно: ${mature} (3+ недели)`],
    [rv ? Math.round(100 * rok / rv) + '%' : '–', 'вспомнили при повторении, 30 дней']
  ].map(([b, s, cls]) => `<div class="stat ${cls || ''}"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
  const act = []; let mx = 1;
  for (let i = 29; i >= 0; i--) {
    const ts = now - i * DAY, x = tot[dayKey(ts)] || {}, f = x.n || 0, c = x.cn || 0, v = x.vn || 0, r = x.rdq || 0, l = x.ln || 0;
    act.push({ ts, f, c, v, r, l, n: f + c + v + r + l }); mx = Math.max(mx, f + c + v + r + l);
  }
  const dfmt = ts => shifted(ts).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
  $('#p-act').innerHTML = act.map((d, i) => `<div class="${d.n ? '' : 'z'}${i === 29 ? ' today' : ''}" style="height:${Math.max(2, 100 * d.n / mx)}%" title="${esc(dfmt(d.ts))}: карточки ${d.f}, грамматика ${d.v}, чтение ${d.r}, аудирование ${d.l}"></div>`).join('');
  $('#p-act-t tbody').innerHTML = act.slice().reverse().filter(d => d.n).map(d => `<tr><td>${esc(dfmt(d.ts))}</td><td>${d.f}</td><td>${d.v}</td><td>${d.r}</td><td>${d.l}</td></tr>`).join('') || '<tr><td colspan="5">За последние 30 дней ответов пока нет.</td></tr>';
  const t0 = dayStart(now), fc = new Array(7).fill(0);
  for (const c of S.deck) {
    const p = prog(c.id);
    if (!p || p.susp || isNew(p)) continue;
    const d = p.st === 'review' ? Math.floor((p.due - t0) / DAY) : 0;
    if (d < 7) fc[Math.max(0, d)]++;
  }
  const fm = Math.max(1, ...fc);
  $('#p-fc').innerHTML = fc.map((n, i) => `<div class="${n ? '' : 'z'}${i === 0 ? ' today' : ''}" style="height:${Math.max(2, 100 * n / fm)}%" title="к повторению: ${n}"></div>`).join('');
  const names = ['Сег.', 'Завтра'];
  $('#p-fc-axis').innerHTML = fc.map((n, i) => `<span>${i < 2 ? names[i] : new Date(t0 + i * DAY + 12 * 36e5).toLocaleDateString('ru-RU', { weekday: 'short' })}<br><b>${n}</b></span>`).join('');
  $('#p-words').innerHTML = [[r.n, 'слов'], [r.nw, 'новых'], [r.lr, 'изучаются'], [r.ld, 'выучено'], [r.lc, 'трудных']]
    .map(([b, t]) => `<div class="mini"><b>${b}</b><span>${t}</span></div>`).join('');
  $('#p-cases-panel').hidden = true; renderVerbProgress(); renderListenProgress(); RD.progress();
  CH.render();
}

/* ---------- progress over time: the charts page ---------- */
const CH = (() => {
  let range = 84, sub = 'sum', remote = null, asked = false, rT = 0;
  const AREAS = [['fc', 'Повторение карточек', 'rv', 'rok', '#flashcards'], ['verbs', 'Грамматика', 'vn', 'vok', '#verbs'], ['listen', 'Аудирование', 'ln', 'lok', '#listening'], ['read', 'Вопросы к текстам', 'rdq', 'rdok', '#reading']];
  const answersOf = x => (x.n || 0) + (x.cn || 0) + (x.vn || 0) + (x.ln || 0) + (x.rdq || 0);
  const practised = x => answersOf(x) + (x.rdlk || 0) + (x.rdadd || 0) > 0 || (x.rdms || 0) >= MIN;
  const fmt = (ts, o) => shifted(ts).toLocaleDateString('ru-RU', o);
  const dLong = ts => fmt(ts, { weekday: 'short', day: 'numeric', month: 'short' });
  const dShort = ts => fmt(ts, { day: 'numeric', month: 'short' });
  const pct = (k, n) => n ? Math.round(100 * k / n) : null;
  const PLW = { answer: ['ответ', 'ответа', 'ответов'], minute: ['минута', 'минуты', 'минут'], day: ['день', 'дня', 'дней'], word: ['слово', 'слова', 'слов'], week: ['неделя', 'недели', 'недель'], question: ['вопрос', 'вопроса', 'вопросов'] };
  const plural = (n, w) => `${n} ${PLW[w] ? ru3(n, ...PLW[w]) : w}`;
  const visible = () => view === 'progress' && sub === 'charts';
  const tip = () => $('#ch-tip');

  /* the days in the chosen range, oldest first, starting on a Monday */
  function days(tot) {
    const now = Date.now(), t0 = dayStart(now) + 12 * 36e5;   // midday keeps day sums clear of clock changes
    let n = range;
    if (!range) {
      let first = dayKey(now);
      for (const k in tot) if (k < first && practised(tot[k])) first = k;
      n = 28; while (n < 4000 && dayKey(t0 - (n - 1) * DAY) > first) n++;
    }
    const startDow = (shifted(t0 - (n - 1) * DAY).getDay() + 6) % 7; n += startDow;
    const out = [];
    for (let i = n - 1; i >= 0; i--) { const ts = t0 - i * DAY, key = dayKey(ts); out.push({ ts, key, dow: (shifted(ts).getDay() + 6) % 7, x: tot[key] || {} }); }
    return out;
  }
  function buckets(ds) { // weeks; months when the range runs past half a year
    const monthly = ds.length > 26 * 7, out = [];
    for (const d of ds) {
      const k = monthly ? d.key.slice(0, 7) : null;
      const last = out[out.length - 1];
      if (!last || (monthly ? last.k !== k : d.dow === 0)) out.push({ k, ts: d.ts, days: [d] }); else last.days.push(d);
    }
    for (const b of out) {
      b.short = monthly ? fmt(b.ts, { month: 'short' }) : dShort(b.ts);
      b.long = monthly ? fmt(b.ts, { month: 'long', year: 'numeric' }) : `Неделя с ${dShort(b.ts)}`;
    }
    return { list: out, monthly };
  }

  /* the answer ledger: this device's copy, plus older weeks from the account */
  function fetchRemote() {
    if (asked || !sync.db || !sync.base) return;
    asked = true;
    let late = false; const t = setTimeout(() => { late = true; asked = false; }, 10000);
    Promise.resolve().then(() => sync.db.collection(sync.base + '/clog').get()).then(snap => {
      if (late) return; clearTimeout(t);
      remote = {};
      for (const d of snap.docs) { const v = d.data(); if (v && Array.isArray(v.a)) remote[d.id] = v; }
      if (visible()) render();
    }).catch(() => { clearTimeout(t); asked = false; });
  }
  function ledger() {
    const all = { ...(remote || {}) };
    for (const [id, L] of Object.entries(S.clog)) if (L && Array.isArray(L.a) && (!all[id] || L.a.length >= all[id].a.length)) all[id] = L;
    return Object.values(all);
  }

  /* tooltip: shared by every chart */
  function tipAt(html, x, y) {
    const el = tip(); if (!el) return;
    el.innerHTML = html; el.hidden = false;
    const r = el.getBoundingClientRect();
    let L = x + 14, T = y + 14;
    if (L + r.width > innerWidth - 8) L = x - r.width - 14;
    if (T + r.height > innerHeight - 8) T = y - r.height - 14;
    el.style.left = Math.max(8, L) + 'px'; el.style.top = Math.max(8, T) + 'px';
  }
  const tipOff = () => { const el = tip(); if (el) el.hidden = true; };

  /* a line chart in SVG; the crosshair snaps to the nearest point */
  function lineChart(host, o) {
    const W = Math.max(240, host.clientWidth || 600), H = o.h, P = o.pad;
    const iw = W - P.l - P.r, ih = H - P.t - P.b, n = o.n;
    const X = i => P.l + (n === 1 ? iw / 2 : iw * i / (n - 1)), Y = v => P.t + ih - ih * v / o.yMax;
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">`;
    for (const t of o.yTicks) s += `<line class="gl" x1="${P.l}" x2="${W - P.r}" y1="${Y(t) + .5}" y2="${Y(t) + .5}"/><text class="yt" x="${P.l - 6}" y="${Y(t) + 4}" text-anchor="end">${esc(o.yFmt(t))}</text>`;
    const xl = typeof o.xLabels === 'function' ? o.xLabels(Math.max(2, Math.floor(iw / 76))) : o.xLabels;
    for (const [i, t] of xl) s += `<text class="xt" x="${X(i)}" y="${H - 6}" text-anchor="${i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}">${esc(t)}</text>`;
    for (const se of o.series) {
      let d = '', pen = false;
      se.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; });
      if (d) s += `<path class="ln ${se.cls}" d="${d}"/>`;
      if (o.dots) se.vals.forEach((v, i) => { if (v != null) s += `<circle class="dt ${se.cls}" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="4"/>`; });
      else { // isolated points would be invisible as a line: give them a dot, and always mark the end
        se.vals.forEach((v, i) => { if (v != null && se.vals[i - 1] == null && se.vals[i + 1] == null) s += `<circle class="dt ${se.cls}" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="4"/>`; });
        const li = se.vals.length - 1; if (se.vals[li] != null) s += `<circle class="dt ${se.cls}" cx="${X(li).toFixed(1)}" cy="${Y(se.vals[li]).toFixed(1)}" r="4"/>`;
      }
      if (se.end) { const li = se.vals.length - 1, v = se.vals[li]; if (v != null) s += `<text class="ev" x="${X(li) + 8}" y="${Y(v) + 4 + (se.endDy || 0)}">${esc(se.end)}</text>`; }
    }
    s += `<line class="xh" x1="0" x2="0" y1="${P.t}" y2="${P.t + ih}" visibility="hidden"/></svg>`;
    host.innerHTML = s;
    const svg = host.firstChild, xh = svg.querySelector('.xh');
    let cur = -1;
    const showAt = (i, cx, cy) => {
      cur = i; const x = X(i);
      xh.setAttribute('x1', x); xh.setAttribute('x2', x); xh.setAttribute('visibility', 'visible');
      tipAt(o.readout(i), cx, cy);
    };
    const hide = () => { cur = -1; xh.setAttribute('visibility', 'hidden'); tipOff(); };
    svg.addEventListener('pointermove', e => {
      const r = svg.getBoundingClientRect(), px = e.clientX - r.left;
      const i = n === 1 ? 0 : clamp(Math.round((px - P.l) / iw * (n - 1)), 0, n - 1);
      showAt(i, e.clientX, e.clientY);
    });
    svg.addEventListener('pointerleave', hide);
    svg.setAttribute('tabindex', '0');
    svg.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const i = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : clamp((cur < 0 ? n - 1 : cur) + (e.key === 'ArrowLeft' ? -1 : 1), 0, n - 1);
      const r = svg.getBoundingClientRect(); showAt(i, r.left + X(i), r.top + P.t);
    });
    svg.addEventListener('focus', () => { const r = svg.getBoundingClientRect(), i = cur < 0 ? n - 1 : cur; showAt(i, r.left + X(i), r.top + P.t); });
    svg.addEventListener('blur', hide);
  }
  const xLabelsFor = (list, lab, max) => { // first, last and a few between, never crowded
    const n = list.length, out = [[0, lab(list[0])]];
    if (n > 1) { const step = Math.max(1, Math.ceil((n - 1) / (max - 1))); for (let i = step; i <= n - 1 - step * 0.7; i += step) out.push([i, lab(list[i])]); out.push([n - 1, lab(list[n - 1])]); }
    return out;
  };

  /* 1. streak calendar */
  function renderStreak(tot, ds) {
    const now = Date.now(), today = dayKey(now), cur = streakDays(tot, now);
    let best = 0, run = 0;
    const keys = Object.keys(tot).filter(k => practised(tot[k])).sort();
    if (keys.length) { // every day from the first practice to today
      let ts = dayStart(now) + 12 * 36e5, k = dayKey(ts); const seq = [];
      while (k >= keys[0] && seq.length < 4000) { seq.push(k); ts -= DAY; k = dayKey(ts); }
      for (const d of seq.reverse()) { if (tot[d] && practised(tot[d])) { run++; best = Math.max(best, run); } else run = 0; }
    }
    const inRange = ds.filter(d => d.key <= today && d.key >= (range ? dayKey(dayStart(now) + 12 * 36e5 - (range - 1) * DAY) : '0'));
    const did = inRange.filter(d => practised(d.x)).length;
    $('#ch-streak-stats').innerHTML = [[cur, ru3(cur, 'день подряд', 'дня подряд', 'дней подряд')], [best, 'самая длинная серия'], [`${did} из ${inRange.length}`, 'дней с занятиями за период']]
      .map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
    const bin = x => { const a = answersOf(x); return !practised(x) ? 0 : a >= 80 ? 4 : a >= 40 ? 3 : a >= 15 ? 2 : 1; };
    let cells = '', months = '', lastM = '', w = -1;
    for (const d of ds) {
      if (d.dow === 0 || w < 0) {
        w++; const m = d.key.slice(0, 7);
        months += `<span>${m !== lastM ? esc(fmt(d.ts, { month: 'short' })) : ''}</span>`; lastM = m;
      }
      if (d.key > today) continue;
      cells += `<i class="b${bin(d.x)}${d.key === today ? ' today' : ''}" style="grid-row:${d.dow + 1};grid-column:${w + 1}" data-k="${d.key}"></i>`;
    }
    $('#ch-cal').innerHTML = cells; $('#ch-cal').style.gridTemplateColumns = `repeat(${w + 1},14px)`;
    $('#ch-cal-m').innerHTML = months;
    const wrap = $('#ch-cal-wrap'); wrap.scrollLeft = wrap.scrollWidth;
    renderStreak.byKey = new Map(ds.map(d => [d.key, d]));
    $('#ch-streak-t tbody').innerHTML = inRange.slice().reverse().filter(d => practised(d.x)).map(d => `<tr><td>${esc(dLong(d.ts))}</td><td>${answersOf(d.x)}</td><td>${Math.round(((d.x.ms || 0) + (d.x.cms || 0) + (d.x.vms || 0) + (d.x.lms || 0) + (d.x.rdms || 0)) / MIN)}</td></tr>`).join('') || '<tr><td colspan="3">За этот период занятий пока не было.</td></tr>';
  }
  function calTip(e) {
    const c = e.target.closest('#ch-cal i'); if (!c) { tipOff(); return; }
    const d = renderStreak.byKey && renderStreak.byKey.get(c.dataset.k); if (!d) return;
    const a = answersOf(d.x), m = Math.round(((d.x.ms || 0) + (d.x.cms || 0) + (d.x.vms || 0) + (d.x.lms || 0) + (d.x.rdms || 0)) / MIN);
    tipAt(`<b>${a ? plural(a, 'answer') : practised(d.x) ? 'Чтение' : 'Без занятий'}</b>${m ? ` · ${m} мин` : ''}<br>${esc(dLong(d.ts))}`, e.clientX, e.clientY);
  }

  /* 2. words learned */
  function renderWords(tot, ds) {
    const today = dayKey();
    let all = 0; for (const k in tot) if (k < ds[0].key) all += tot[k].nw || 0;   // words started before the range
    const started = [], learned = [], solid = []; let L = null, M = null, first = null;
    for (const k of Object.keys(tot).sort()) if (k < ds[0].key && typeof tot[k].L === 'number') { L = tot[k].L; M = tot[k].M; }
    const shown = ds.filter(d => d.key <= today);
    for (const d of shown) {
      all += d.x.nw || 0; started.push(all);
      if (typeof d.x.L === 'number') { L = d.x.L; M = d.x.M; if (!first) first = d.ts; }
      learned.push(L); solid.push(M);
    }
    // today: the live count, so the line always ends at the number on the Summary page
    let lNow = 0, mNow = 0;
    for (const c of S.deck) { const p = prog(c.id); if (p && !isNew(p) && p.st === 'review') { lNow++; if ((p.s || 0) >= 21) mNow++; } }
    learned[learned.length - 1] = lNow; solid[solid.length - 1] = mNow;
    let since = null;
    for (const k of Object.keys(tot).sort()) if (typeof tot[k].L === 'number') { since = k; break; }
    const sinceTs = since ? dayStart(Date.parse(since + 'T12:00:00')) : dayStart();
    $('#ch-words-sub').textContent = `Слово считается выученным, когда интервалы повторения становятся длинными. Выученные слова считаются с ${dShort(sinceTs + 12 * 36e5)}, когда появился этот график; начатые слова — с первого дня.`;
    const host = $('#ch-words'), yMaxRaw = Math.max(5, ...started, ...learned.filter(v => v != null));
    const stepY = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find(s => yMaxRaw / s <= 4) || 1000, yMax = Math.ceil(yMaxRaw / stepY) * stepY;
    const yTicks = []; for (let t = 0; t <= yMax; t += stepY) yTicks.push(t);
    const eS = started[started.length - 1], eL = lNow, close = Math.abs(eS - eL) / yMax * 140 < 14;
    lineChart(host, {
      n: shown.length, h: 200, pad: { l: 40, r: 44, t: 12, b: 26 }, yMax, yTicks, yFmt: t => t.toLocaleString(), label: `Выученные и начатые слова, ${plural(shown.length, 'day')}`,
      xLabels: max => xLabelsFor(shown, d => dShort(d.ts), max),
      series: [{ vals: started, cls: 'ctx', end: close ? null : String(eS) }, { vals: learned, cls: 'main', end: String(eL) }],
      readout: i => `выучено: <b>${learned[i] == null ? '–' : learned[i]}</b><br>начато: <b>${started[i]}</b><br>${esc(dLong(shown[i].ts))}`
    });
    const weeks = buckets(shown).list;
    $('#ch-words-t tbody').innerHTML = weeks.slice().reverse().map(b => { const i = shown.indexOf(b.days[b.days.length - 1]); return `<tr><td>${esc(b.long)}</td><td>${started[i]}</td><td>${learned[i] == null ? '–' : learned[i]}</td><td>${solid[i] == null ? '–' : solid[i]}</td></tr>`; }).join('');
  }

  /* 3. accuracy by area, one small chart each */
  function renderAreas(ds) {
    const { list, monthly } = buckets(ds.filter(d => d.key <= dayKey()));
    const rows = AREAS.map(([id, name, fn, fk, href]) => {
      const vals = [], ns = [], ks = []; let N = 0, K = 0;
      for (const b of list) { let n = 0, k = 0; for (const d of b.days) { n += d.x[fn] || 0; k += d.x[fk] || 0; } ns.push(n); ks.push(k); vals.push(n ? 100 * k / n : null); N += n; K += k; }
      return { id, name, href, vals, ns, ks, N, K };
    });
    const ok = rows.filter(r => r.N >= 10), weak = ok.length >= 2 ? ok.reduce((a, b) => (b.K / b.N < a.K / a.N ? b : a)) : null;
    $('#ch-areas-sub').textContent = `Доля верных ответов за каждый ${monthly ? 'месяц' : 'неделю'}. Карточка считается вспомненной, если нажата любая кнопка, кроме «Снова».`;
    const host = $('#ch-areas');
    host.innerHTML = rows.map(r => `<div class="smc${r === weak ? ' weak' : ''}"><h4>${esc(r.name)}${r === weak ? ' <span class="chip leech">Слабее всего</span>' : ''}</h4><p class="v">${r.N ? `<b>${pct(r.K, r.N)}%</b> верно · ${plural(r.N, 'answer')}` : `За этот период ответов нет. <a href="${r.href}">Заниматься</a>`}</p><div class="smv" data-a="${r.id}"></div></div>`).join('');
    for (const r of rows) {
      if (!r.N) continue;
      lineChart(host.querySelector(`[data-a="${r.id}"]`), {
        n: list.length, h: 112, pad: { l: 38, r: 12, t: 8, b: 24 }, yMax: 100, yTicks: [0, 50, 100], yFmt: t => t + '%', dots: true, label: `${r.name}: доля верных ответов по ${monthly ? 'месяцам' : 'неделям'}`,
        xLabels: list.length > 1 ? [[0, list[0].short], [list.length - 1, list[list.length - 1].short]] : [[0, list[0].short]],
        series: [{ vals: r.vals, cls: 'main' }],
        readout: i => r.ns[i] ? `<b>${pct(r.ks[i], r.ns[i])}%</b> верно<br>${r.ks[i]} из ${r.ns[i]} · ${esc(list[i].long)}` : `<b>Нет ответов</b><br>${esc(list[i].long)}`
      });
    }
    $('#ch-areas-t thead').innerHTML = `<tr><th>${monthly ? 'Месяц' : 'Неделя'}</th>${rows.map(r => `<th>${esc(r.name)}</th>`).join('')}</tr>`;
    $('#ch-areas-t tbody').innerHTML = list.map((b, i) => `<tr><td>${esc(b.long)}</td>${rows.map(r => `<td>${r.ns[i] ? `${pct(r.ks[i], r.ns[i])}% <span class="muted">(${r.ns[i]})</span>` : '–'}</td>`).join('')}</tr>`).reverse().join('');
  }

  /* 4. cases, week by week */
  function renderCases(ds) {
    const host = $('#ch-cases'), note = $('#ch-cases-note');
    if (!CASES.D.loaded) { host.innerHTML = ''; note.textContent = 'Loading the case sentences…'; return; }
    const shown = ds.filter(d => d.key <= dayKey()), { list, monthly } = buckets(shown);
    const idx = new Map(); list.forEach((b, i) => b.days.forEach(d => idx.set(d.key, i)));
    const grid = {}; for (const c of CASE_ORDER) grid[c] = list.map(() => ({ n: 0, k: 0 }));
    const recent = {}; for (const c of CASE_ORDER) recent[c] = { n: 0, k: 0 };
    const cut = dayKey(dayStart() + 12 * 36e5 - 27 * DAY);
    for (const L of ledger()) for (const e of L.a) {
      if (!Array.isArray(e)) continue;
      const it = CASES.D.byId.get(e[1]); if (!it) continue;
      const k = dayKey(e[0]), c = caseOf(it.c), ok = e[2] === 'ok' ? 1 : 0;
      if (k >= cut) { recent[c].n++; recent[c].k += ok; }
      const i = idx.get(k); if (i == null) continue;
      grid[c][i].n++; grid[c][i].k += ok;
    }
    const cls = p => p < 50 ? 'h1' : p < 70 ? 'h2' : p < 85 ? 'h3' : p < 95 ? 'h4' : 'h5';
    host.innerHTML = `<caption class="sr">Share of case answers right, by case and ${monthly ? 'month' : 'week'}</caption><thead><tr><th scope="col"><span class="sr">Case</span></th>${list.map(b => `<th scope="col">${esc(b.short)}</th>`).join('')}</tr></thead><tbody>`
      + CASE_ORDER.map(c => `<tr><th scope="row">${esc(CN[c])}</th>${grid[c].map((g, i) => {
        if (!g.n) return `<td data-c="${c}" data-i="${i}"><span class="sr">no answers</span></td>`;
        if (g.n < 3) return `<td class="few" data-c="${c}" data-i="${i}">·<span class="sr">${g.k} of ${g.n}</span></td>`;
        const p = pct(g.k, g.n); return `<td class="${cls(p)}" data-c="${c}" data-i="${i}">${p}<span class="sr">% right</span></td>`;
      }).join('')}</tr>`).join('') + '</tbody>';
    renderCases.data = { grid, list };
    const wrap = $('#ch-cases-wrap'); wrap.scrollLeft = wrap.scrollWidth;
    const cand = CASE_ORDER.filter(c => recent[c].n >= 5);
    if (!cand.length) { note.innerHTML = 'Your weakest case will show here after a few rounds in Cases. <a href="#cases">Practise cases</a>'; return; }
    const w = cand.reduce((a, b) => (recent[b].k / recent[b].n < recent[a].k / recent[a].n ? b : a));
    note.innerHTML = `Weakest over the last 4 weeks: <b>${esc(CN[w])}</b>, ${recent[w].k} of ${recent[w].n} right (${pct(recent[w].k, recent[w].n)}%). <a href="#cases" data-chfocus="${w}">Practise the ${esc(CN[w].toLowerCase())}</a>`;
  }
  function caseTip(e) {
    const td = e.target.closest('#ch-cases td'); if (!td || !renderCases.data) { tipOff(); return; }
    const { grid, list } = renderCases.data, g = grid[td.dataset.c][+td.dataset.i], b = list[+td.dataset.i];
    tipAt(g.n ? `<b>${pct(g.k, g.n)}%</b> right<br>${esc(CN[td.dataset.c])} · ${g.k} of ${g.n}<br>${esc(b.long)}` : `<b>No answers</b><br>${esc(CN[td.dataset.c])} · ${esc(b.long)}`, e.clientX, e.clientY);
  }

  function render() {
    if (!visible() || !S.ready) return;
    fetchRemote();
    const tot = dayTotals(), ds = days(tot);
    $$('#ch-range button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.r === range)));
    renderStreak(tot, ds); renderWords(tot, ds); renderAreas(ds);
  }
  function setSub(s) {
    sub = s === 'charts' ? 'charts' : 'sum';
    $('#p-sum').hidden = sub !== 'sum'; $('#p-charts').hidden = sub !== 'charts';
    $$('#p-seg a').forEach(a => a.setAttribute('aria-current', a.dataset.pv === sub ? 'page' : 'false'));
    tipOff();
  }
  function bindUI() {
    $('#ch-range').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) { range = +b.dataset.r; render(); } });
    const cal = $('#ch-cal'); cal.addEventListener('pointermove', calTip); cal.addEventListener('pointerleave', tipOff);
    const hm = $('#ch-cases'); if (hm) hm.addEventListener('pointermove', caseTip); if (hm) hm.addEventListener('pointerleave', tipOff);
    $('#ch-cases-note')?.addEventListener('click', e => { const a = e.target.closest('[data-chfocus]'); if (a) CASES.practise(a.dataset.chfocus); });
    window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { if (visible()) render(); }, 150); });
    window.addEventListener('scroll', tipOff, { passive: true });
  }
  return { render, setSub, bindUI, get sub() { return sub; } };
})();

/* ---------- options ---------- */
function renderOptions() {
  if (!$('#o-new')) return;
  if ($('#o-stress')) $('#o-stress').checked = !!S.prefs.stress;
  $('#o-new').value = S.prefs.newPerDay;
  $('#o-ret').value = String(S.prefs.retention);
  $('#o-aw').checked = !!S.prefs.autoWord; $('#o-ae').checked = !!S.prefs.autoEx;
  $('#o-rate').value = S.prefs.rate; $('#o-rate-v').textContent = `${Math.round(S.prefs.rate * 100)}% от обычной`;
  $('#o-round').value = String([10, 20, 30].includes(+S.prefs.caseRound) ? +S.prefs.caseRound : 20);
  $('#o-ka').checked = !!S.prefs.caseAudio;
  $('#o-la').checked = S.prefs.listenAuto !== false;
  renderVoices(); renderSyncNote();
}
function renderVoices() {
  const sel = $('#o-voice'); if (!sel) return;
  const vs = speech.voices;
  sel.innerHTML = `<option value="">Автоматически</option>` + vs.map(v => `<option value="${esc(v.voiceURI)}">${esc(v.name)}</option>`).join('');
  sel.value = vs.some(v => v.voiceURI === S.prefs.voice) ? S.prefs.voice : '';
  $('#o-voice-note').textContent = vs.length ? `Английских голосов на этом устройстве: ${vs.length}. Сейчас звучит: ${speech.voice ? speech.voice.name : 'голос по умолчанию'}.`
    : window.__STANDALONE__ ? 'Английский голос на этом устройстве не найден. В Windows его можно добавить: Параметры › Время и язык › Речь › Добавить голоса › English (United Kingdom), затем перезапустите браузер. В Chrome и Edge английские голоса также доступны, пока есть интернет.'
    : speech.ss ? 'Английский голос на этом устройстве не найден; где возможно, звучит голос Claude.' : 'Этот браузер не умеет говорить; где возможно, звучит голос Claude.';
}
function renderSyncNote() {
  const el = $('#o-sync'); if (!el) return;
  el.textContent = {
    synced: 'Подключено: прогресс сохраняется в вашей учётной записи Claude и совпадает на всех устройствах.',
    saving: 'Подключено: сохраняю последние ответы в учётной записи Claude.',
    connecting: 'Подключаюсь к учётной записи Claude…',
    offline: `Учётная запись Claude сейчас недоступна. Ответы хранятся в этом браузере${sync.q.size ? ` (ждут: ${sync.q.size})` : ''} и сохранятся, когда связь вернётся.`,
    local: window.__STANDALONE__ ? (lsOK ? 'Эта копия работает сама по себе, без учётной записи: прогресс хранится в этом браузере на этом компьютере. Время от времени сохраняйте резервную копию в файл.' : 'Этот браузер не сохраняет данные: прогресс пропадёт, когда вы закроете страницу. Попробуйте Chrome или Edge.')
      : lsOK ? 'Нет подключения к учётной записи Claude (вы вошли?), поэтому прогресс хранится только в этом браузере.' : 'Нет подключения, и этот браузер не сохраняет данные: прогресс пропадёт, когда вы закроете страницу.'
  }[sync.state];
}
let prefT;
function setPref(k, v) {
  S.prefs[k] = v; S.prefs.t = Date.now(); saveLocal();
  clearTimeout(prefT); prefT = setTimeout(() => enqueue('prefs'), 800);
}

/* ---------- dialogs ---------- */
let lastFocus = null;
function openDlg(html) {
  closeDlg(); lastFocus = document.activeElement;
  const s = document.createElement('div'); s.className = 'scrim'; s.id = 'scrim';
  s.innerHTML = `<div class="dlg" role="dialog" aria-modal="true">${html}</div>`;
  s.addEventListener('click', e => { if (e.target === s || e.target.closest('[data-close]')) closeDlg(); });
  document.body.append(s);
}
function closeDlg() { const s = $('#scrim'); if (s) { s.remove(); if (lastFocus && lastFocus.focus) lastFocus.focus(); } }
function confirmDlg(title, body, okLabel, fn, danger) {
  openDlg(`<h2>${esc(title)}</h2>${body}<div class="acts"><button class="btn" data-close>Отмена</button><button class="btn ${danger ? 'danger' : 'primary'}" id="dlg-ok">${esc(okLabel)}</button></div>`);
  $('#dlg-ok').addEventListener('click', () => { closeDlg(); fn(); });
  setTimeout(() => $('#dlg-ok')?.focus(), 30);
}

/* ---------- backups: everything, to copy or save as a file, and to bring back ---------- */
function backupText() {
  return JSON.stringify({ app: 'tetrad-en', v: 1, at: new Date().toISOString(), cards: S.cards, months: S.months, mine: S.mine, cst: S.cst, clog: S.clog, rst: S.rst, vadd: S.vadd, prefs: S.prefs });
}
function restoreFrom(o, quiet = false) {
  if (!o || o.app !== 'tetrad-en' || typeof o.cards !== 'object') { if (!quiet) toast('Это не похоже на резервную копию из этого приложения.'); return -1; }
  const now = Date.now(); let n = 0;
  for (const [id, p] of Object.entries(o.cards || {})) {
    if (!p || typeof p !== 'object' || !/^[\w.~:@+-]{1,80}$/.test(id)) continue;
    const cur = prog(id);
    if (!cur || (+p.t || 0) > (+cur.t || 0)) { S.cards[id] = { ...p, t: now }; sync.q.add('cards/' + id); n++; }
  }
  for (const [id, w] of Object.entries(o.mine || {})) {
    if (!w || typeof w.ru !== 'string' || S.mine[id] || !/^[\w.~:@+-]{1,80}$/.test(id)) continue;
    S.mine[id] = { ...w, id, t: now }; sync.q.add('mine/' + id); n++;
  }
  for (const [id, p] of Object.entries(o.cst || {})) {
    if (!p || typeof p !== 'object' || !/^[\w.~:@+-]{1,80}$/.test(id)) continue;
    const cur = S.cst[id];
    if (!cur || (+p.t || 0) > (+cur.t || 0)) { S.cst[id] = { ...p, t: Math.max(now, +p.t || 0) }; sync.q.add('cst/' + id); n++; }
  }
  for (const [id, p] of Object.entries(o.rst || {})) {
    if (!p || typeof p !== 'object' || !/^[rpcs]\d{1,3}$/.test(id)) continue;
    const cur = S.rst[id];
    if (!cur || (+p.t || 0) > (+cur.t || 0)) { S.rst[id] = { ...p, id, t: Math.max(now, +p.t || 0) }; sync.q.add('rst/' + id); n++; }
  }
  for (const [id, p] of Object.entries(o.vadd || {})) {
    if (!p || typeof p !== 'object' || !/^v_[\w]{1,78}$/.test(id)) continue;
    const cur = S.vadd[id];
    if (!cur || (+p.t || 0) > (+cur.t || 0)) { S.vadd[id] = { id, on: p.on ? 1 : 0, t: Math.max(now, +p.t || 0) }; sync.q.add('vadd/' + id); n++; }
  }
  for (const [id, L] of Object.entries(o.clog || {})) {
    if (!L || !Array.isArray(L.a) || !/^[\w.~:@+-]{1,80}$/.test(id)) continue;
    if (!S.clog[id] || S.clog[id].a.length < L.a.length) { S.clog[id] = { ...L, t: now }; sync.q.add('clog/' + id); }
  }
  for (const [mk, m] of Object.entries(o.months || {})) {   // days practised: the streak and the activity chart
    if (!m || typeof m !== 'object' || !m.days || !/^\d{4}-\d{2}~[\w-]{1,40}$/.test(mk)) continue;
    const cur = S.months[mk];
    if (!cur || (+m.t || 0) > (+cur.t || 0)) { S.months[mk] = clone(m); sync.q.add('days/' + mk); n++; }
  }
  if (o.prefs && typeof o.prefs === 'object' && (+o.prefs.t || 0) > (+S.prefs.t || 0)) {
    S.prefs = { ...DEF, ...o.prefs, t: now }; sync.q.add('prefs'); renderOptions(); speech.pick(); applyStress(true);
  }
  saveLocal();
  if (quiet && !n) return 0;
  enqueue([...sync.q][0] || 'prefs'); rebuildDeck(); if (!quiet) closeDlg(); startSession(); VB.hard(); LIS.hard(); RD.remote(); refreshView(); DY.tick();
  if (!quiet) toast(`Восстановлено записей: ${n}`);
  return n;
}

/* ---------- stand-alone copy: progress kept in a file on this computer ---------- */
const FS = (() => {
  const ok = !!window.__STANDALONE__ && typeof window.showSaveFilePicker === 'function' && 'indexedDB' in window;
  let handle = null, state = ok ? 'none' : 'off', last = 0, timer = 0, busy = false, again = false, later = false;
  // state: off (not offered) · none (no file chosen yet) · ask (needs one click to carry on) · on · error
  function idb(mode, fn) {
    return new Promise((res, rej) => {
      const r = indexedDB.open('tetrad-en', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onerror = () => rej(r.error);
      r.onsuccess = () => {
        const db = r.result, tx = db.transaction('kv', mode), q = fn(tx.objectStore('kv'));
        tx.oncomplete = () => { db.close(); res(q && q.result); };
        tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); };
      };
    });
  }
  async function init() {
    if (!ok) return;
    try { handle = (await idb('readonly', st => st.get('file'))) || null; } catch { handle = null; }
    if (!handle) { state = 'none'; show(); return; }
    let p = 'prompt';
    try { p = await handle.queryPermission({ mode: 'readwrite' }); } catch { p = 'prompt'; }
    if (p === 'granted') await attach(); else { state = 'ask'; show(); }
  }
  async function attach() { // take anything newer from the file, then keep the file up to date
    try {
      const txt = await (await handle.getFile()).text();
      let o = null; try { o = txt.trim() ? JSON.parse(txt) : null; } catch { o = null; }
      if (o && o.app === 'tetrad-en') { const n = restoreFrom(o, true); if (n > 0) toast('Файл прогресса прочитан'); }
      state = 'on'; show(); await write();
    } catch { state = 'error'; show(); }
  }
  async function choose() { // asks where to save; an existing progress file is read first, never wiped
    let h;
    try { h = await window.showSaveFilePicker({ suggestedName: 'copybook-progress.json', types: [{ description: 'Прогресс Copybook', accept: { 'application/json': ['.json'] } }] }); }
    catch { return; }   // cancelled
    handle = h;
    try { await idb('readwrite', st => st.put(h, 'file')); } catch { /* chosen for this visit only */ }
    await attach();
    if (state === 'on') toast(`Прогресс сохраняется в ${handle.name}`);
  }
  async function useExisting() { // an existing progress file: opened, never emptied
    let h;
    try { [h] = await window.showOpenFilePicker({ multiple: false, types: [{ description: 'Прогресс Copybook', accept: { 'application/json': ['.json'] } }] }); }
    catch { return; }   // cancelled
    handle = h;
    try { await idb('readwrite', st => st.put(h, 'file')); } catch { /* chosen for this visit only */ }
    let p = 'prompt';
    try { p = await h.requestPermission({ mode: 'readwrite' }); } catch { p = 'prompt'; }
    if (p === 'granted') { await attach(); if (state === 'on') toast(`Прогресс сохраняется в ${h.name}`); return; }
    try {   // reading is allowed already: bring the progress in now, saving needs one more click
      const o = JSON.parse(await (await h.getFile()).text());
      if (o && o.app === 'tetrad-en') restoreFrom(o, true);
    } catch { /* unreadable: nothing to bring in */ }
    state = 'ask'; show();
  }
  async function resume() {
    try { if (await handle.requestPermission({ mode: 'readwrite' }) === 'granted') { await attach(); return; } } catch { /* fall through */ }
    show();
  }
  function soon() { if (state === 'on') { clearTimeout(timer); timer = setTimeout(write, 1200); } }
  function now() { if (state === 'on') { clearTimeout(timer); write(); } }
  async function write() {
    if (state !== 'on' || !handle) return;
    if (busy) { again = true; return; }
    busy = true;
    try { const w = await handle.createWritable(); await w.write(backupText()); await w.close(); last = Date.now(); }
    catch { state = 'error'; }
    busy = false; show();
    if (again && state === 'on') { again = false; write(); }
  }
  function show() {
    if (!ok) return;
    const bar = $('#fsbar'), name = handle ? handle.name : 'copybook-progress.json';
    SYNC_TEXT.here = state === 'on' ? 'Сохранено в файл' : 'Сохранено в браузере';
    if (sync.state === 'local') setSync('local');
    const msg = {
      none: ['Храните прогресс в файле на этом компьютере. Если файл прогресса уже есть (copybook-progress.json), нажмите «Мой файл прогресса» и выберите его. Иначе выберите, где сохранить новый: подойдёт папка с приложением. Дальше приложение само сохраняет туда всё, пока вы занимаетесь.', 'Выбрать, куда сохранять'],
      ask: [`Нажмите кнопку, чтобы продолжить сохранять прогресс в файл ${name}. Браузер спрашивает об этом при каждом запуске; если он предложит «Разрешать всегда», выберите это.`, 'Продолжить сохранение'],
      error: [`Не удалось сохранить файл прогресса ${name}: возможно, его переместили или удалили. Пока прогресс в безопасности в этом браузере. Выберите файл снова или новое место.`, 'Выбрать файл']
    }[state];
    bar.hidden = !msg || state === 'none' || (later && state !== 'error');   // progress saves itself in the browser; the file is optional, from Options
    if (msg) { $('#fs-msg').textContent = msg[0]; $('#fs-go').textContent = msg[1]; }
    $('#fs-use').hidden = state === 'ask' || typeof window.showOpenFilePicker !== 'function';
    $('#fs-go').classList.toggle('primary', state !== 'none');
    const note = $('#o-fsnote'), pick = $('#o-fspick');
    note.hidden = pick.hidden = false;
    note.textContent = state === 'on' ? `Прогресс сохраняется в файл ${name} на этом компьютере${last ? `; последнее сохранение в ${new Date(last).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : ''}.`
      : state === 'ask' ? `Сейчас не сохраняется в ${name}: нажмите «Продолжить сохранение» вверху страницы.` : state === 'error' ? `Не удалось сохранить в ${name}.` : 'Прогресс сохраняется автоматически в этом браузере. Если хотите хранить его ещё и в файле (например, для переноса на другой компьютер), нажмите «Выбрать, куда сохранять».';
    pick.textContent = state === 'none' ? 'Выбрать, куда сохранять' : 'Выбрать другой файл';
  }
  function go() { if (state === 'ask') resume(); else choose(); }
  function hide() { later = true; show(); }
  return { init, soon, now, go, choose, useExisting, hide, get state() { return state; } };
})();

/* ---------- theory: reading pages on the cases ---------- */
function theoryHref(it) { // the page and section of the Theory tab that explains a case question
  const c = it.c, k = String(it.tr || '').split(' ')[0];
  if (c === 'loc') return 'prep/loc';
  if (c === 'prep') return /^prep (в|во|на)$/.test(it.tr || '') ? 'prep/vna' : 'prep/uses';
  if (k === 'num' || k === 'qty') return 'gen/num';
  if (k === 'prep') return c + '/preps';
  if ((k === 'verb' || k === 'adj' || k === 'comp') && c !== 'nom') return c + '/verbs';
  if (c === 'acc' && k === 'obj' && it.anim) return 'acc/anim';
  return (CN[c] ? c : 'overview') + '/uses';
}
const VTH = { 'be.form': 'be/forms', 'be.past': 'be/past', 'art.a': 'art/a', 'art.the': 'art/the', 'art.zero': 'art/zero', 'pres.s': 'pres/s', 'pres.do': 'pres/neg',
  'cont.form': 'cont/form', 'cont.vs': 'cont/vs', 'past.reg': 'past/form', 'past.irr': 'irr/list', 'past.did': 'past/neg', 'fut.will': 'fut/will', 'fut.going': 'fut/going', 'fut.if': 'fut/if',
  'perf.form': 'perf/form', 'perf.since': 'perf/use', 'perf.vs': 'perf/vs', 'ques.order': 'ques/inv', 'ques.neg': 'ques/double', 'prep.time': 'preps/time', 'prep.place': 'preps/place',
  'modal.can': 'modal/can', 'modal.must': 'modal/must', 'modal.should': 'modal/should' };
function verbTheoryHref(it) { return VTH[it.pat] || 'tenses/why'; }
const TH = (() => {
  let D = null, loading = null, cur = 'be', want = null, shown = '';
  function load() {
    if (!loading) loading = fetch('decks/theory.json').then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then(o => { D = o; return o; });
    return loading;
  }
  function go(page, sec) { cur = page || 'be'; want = sec || null; }
  function render() {
    if (!D) {
      load().then(() => { if (view === 'theory') render(); }, () => { $('#th-loading').textContent = 'Не удалось открыть страницы теории. Попробуйте ещё раз.'; loading = null; });
      return;
    }
    $('#th-loading').hidden = true; $('#th-main').hidden = false;
    const all = D.pages, p = all.find(x => x.id === cur) || all[0], ps = all.filter(x => x.grp === p.grp), i = ps.indexOf(p);
    const GRP = [['basics', 'Основы', 'be'], ['tenses', 'Времена', 'tenses'], ['sent', 'Предложение', 'order'], ['sound', 'Произношение', 'sounds']];
    $('#th-grp').innerHTML = GRP.map(([g, name, first]) => `<a href="#theory/${first}" aria-current="${g === p.grp ? 'page' : 'false'}">${name}</a>`).join('');
    $('#th-pages').classList.toggle('many', ps.length > 12);
    $('#th-pages').innerHTML = ps.map(x => `<a href="#theory/${x.id}" aria-current="${x.id === p.id ? 'page' : 'false'}"><span>${esc(x.name)}</span>${x.q ? `<small class="ru" lang="en">${esc(x.q)}</small>` : ''}</a>`).join('');
    const prev = ps[i - 1], next = ps[i + 1];
    $('#th-page').innerHTML = `<header class="th-head"><h2>${esc(p.name)} <span class="ru" lang="en">${esc(p.ru)}</span></h2>${p.q ? `<p class="th-q ru" lang="en">${esc(p.q)}</p>` : ''}<p class="th-sum">${ruSpans(p.sum)}</p></header>${p.html}
      <nav class="th-pager">${prev ? `<a href="#theory/${prev.id}">‹ ${esc(prev.name)}</a>` : '<span></span>'}${next ? `<a href="#theory/${next.id}">${esc(next.name)} ›</a>` : '<span></span>'}</nav>`;
    $$('.th-say', $('#th-page')).forEach(b => { b.innerHTML = SPEAKER; b.title = 'Слушать'; });
    const key = p.id + '/' + (want || '');
    if (key !== shown) {
      const t = want && document.getElementById('th-' + p.id + '-' + want);
      if (t) t.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
      shown = key;
    }
  }
  function redraw() { if (D) render(); }
  function bindUI() {
    $('#th-page').addEventListener('click', e => {
      const sb = e.target.closest('.th-say'); if (sb) { speech.say(sb.dataset.say, sb); return; }
      const pr = e.target.closest('[data-practise]'); if (pr) (pr.dataset.drill === 'verbs' ? VB : CASES).practise(pr.dataset.practise);
    });
  }
  return { load, go, render, redraw, bindUI };
})();

/* ---------- routing ---------- */
const VIEWS = ['today', 'flashcards', 'theory', 'verbs', 'reading', 'listening', 'words', 'progress', 'options'];
const ALIAS = { study: 'flashcards', cards: 'words' };
let view = 'today';
function route() {
  const [raw, sub, sub2] = location.hash.slice(1).split('/'), h = ALIAS[raw] || raw, prev = view;
  view = VIEWS.includes(h) ? h : 'today';
  for (const v of VIEWS) $('#v-' + v).hidden = v !== view;
  $$('.tabs a').forEach(a => a.setAttribute('aria-current', a.dataset.v === view ? 'page' : 'false'));
  tabInView();
  if (prev === 'reading' && view !== 'reading') RD.leave();
  if (prev === 'listening' && view !== 'listening') speech.stop();
  if (view === 'reading') RD.go(sub || null);
  if (view === 'theory') TH.go(sub, sub2);
  if (view === 'progress') CH.setSub(sub);
  if (view === 'flashcards' && S.ready && dayKey() !== ses.day && ses.answered === 0) startSession();
  refreshView();
  DY.bar();
}
function tabInView() { // on a narrow screen the tabs scroll sideways: keep the current one in sight
  const nav = $('.tabs'), a = $('.tabs a[aria-current=page]');
  if (nav && a && nav.scrollWidth > nav.clientWidth + 1) {
    const nr = nav.getBoundingClientRect(), ar = a.getBoundingClientRect();
    if (ar.left < nr.left + 4) nav.scrollLeft += ar.left - nr.left - 24;
    else if (ar.right > nr.right - 4) nav.scrollLeft += ar.right - nr.right + 24;
  }
  tabFade();
}
function tabFade() {
  const nav = $('.tabs'); if (!nav) return;
  const over = nav.scrollWidth > nav.clientWidth + 1;
  nav.classList.toggle('fl', over && nav.scrollLeft > 2);
  nav.classList.toggle('fr', over && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2);
}
function refreshView() {
  if (view === 'today') { DY.render(); return; }
  if (view === 'cases') { CASES.render(); return; }
  if (view === 'theory') { TH.render(); return; }
  if (view === 'reading') { RD.render(); return; }
  if (view === 'verbs') { VB.render(); return; }
  if (view === 'listening') { LIS.render(); return; }
  if (!S.ready) return;
  if (view === 'flashcards') renderStudy();
  else if (view === 'words') renderList();
  else if (view === 'progress') renderProgress();
  else if (view === 'options') renderOptions();
}

/* ---------- events ---------- */
function bind() {
  $('#say-word').innerHTML = SPEAKER; $('#say-ex').innerHTML = SPEAKER; $('#say-ctx').innerHTML = SPEAKER;
  $('#say-word').addEventListener('click', () => { const c = S.byId.get(ses.cur); if (c) speech.say(c.ru, $('#say-word')); });
  $('#say-ex').addEventListener('click', () => { const c = S.byId.get(ses.cur); if (c) speech.say(c.ex, $('#say-ex')); });
  $('#show').addEventListener('click', reveal);
  $('#ctx-btn').addEventListener('click', () => { $('#ctx-row').hidden = false; $('#ctx-btn').hidden = true; });
  $('#say-ctx').addEventListener('click', () => { const c = S.byId.get(ses.cur); if (c && c.ex) speech.say(c.ex, $('#say-ctx')); });
  $('#grades').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) answer(+b.dataset.g); });
  $('#undo').addEventListener('click', undo); $('#undo2').addEventListener('click', undo);
  $('#more-new').addEventListener('click', () => { ses.extra = Math.max(ses.extra, newToday() - S.prefs.newPerDay) + 10; startSession(); });   // 10 beyond what was already learned today, even after a reload
  // today's session
  $('#t-start').addEventListener('click', () => DY.next());
  $('#t-steps').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) DY.launch(b.dataset.go); });
  document.addEventListener('click', e => { const b = e.target.closest('[data-daynext]'); if (b) { e.preventDefault(); DY.next(); } });
  // cases and verbs
  CASES.bindUI(); VB.bindUI(); LIS.bindUI(); CH.bindUI(); TH.bindUI();
  $('#l-play').innerHTML = SPEAKER + '<span>Слушать</span>';
  $('#l-slow').innerHTML = SPEAKER + '<span>Медленнее</span>';
  $('#l-play').addEventListener('click', () => lPlay(false));
  $('#l-slow').addEventListener('click', () => lPlay(true));
  $('#p-listen').addEventListener('click', e => { const a = e.target.closest('[data-focus]'); if (a) LIS.practise(a.dataset.focus); });
  $('#p-cases')?.addEventListener('click', e => { const a = e.target.closest('[data-focus]'); if (a) CASES.practise(a.dataset.focus); });
  $('#p-verbs').addEventListener('click', e => { const a = e.target.closest('[data-focus]'); if (a) VB.practise(a.dataset.focus); });
  
  // reading
  $('#v-reading').addEventListener('click', e => RD.onClick(e));
  window.addEventListener('scroll', () => RD.onScroll(), { passive: true });
  $('.tabs').addEventListener('scroll', tabFade, { passive: true });
  window.addEventListener('resize', tabInView);
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', e => {
    if ($('#scrim')) { if (e.key === 'Escape') closeDlg(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input,textarea,select')) return;
    const k = e.key;
    if (view === 'cases') { CASES.key(e); return; }
    if (view === 'verbs') { VB.key(e); return; }
    if (view === 'listening') { LIS.key(e); return; }
    if (view === 'reading') { RD.key(e); return; }
    if (view !== 'flashcards') return;
    if (k === ' ' || k === 'Enter') { if (e.target.closest('button,a') && k === 'Enter') return; e.preventDefault(); ses.revealed ? answer(3) : reveal(); }
    else if (/^[1-4]$/.test(k) && ses.revealed) answer(+k);
    else if (k === 'r' || k === 'R') { const c = S.byId.get(ses.cur); if (c) speech.say(c.ru, $('#say-word')); }
    else if ((k === 's' || k === 'S') && ses.revealed) { const c = S.byId.get(ses.cur); if (c && c.ex) speech.say(c.ex, $('#say-ex')); }
    else if ((k === 's' || k === 'S') && !$('#ctx-row').hidden) { const c = S.byId.get(ses.cur); if (c && c.ex) speech.say(c.ex, $('#say-ctx')); }
    else if (k === 'u' || k === 'U') undo();
  });
  // cards list
  let qT; $('#q').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(() => { listLimit = 150; renderList(); }, 120); });
  $('#filt').addEventListener('click', e => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    filter = b.dataset.f; $$('#filt button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); listLimit = 150; renderList();
  });
  $('#list').addEventListener('click', e => {
    if (e.target.closest('#list-more')) { listLimit = 1e9; renderList(); return; }
    const li = e.target.closest('li[data-id]'); if (!li) return;
    const actBtn = e.target.closest('[data-act]');
    if (actBtn) { const c = S.byId.get(li.dataset.id); if (c) cardAction(actBtn.dataset.act, c, li); return; }
    if (e.target.closest('.row')) openRow(li);
  });
  $('#add').addEventListener('click', () => wordDialog(null));
  // options
  
  $('#o-new').addEventListener('change', e => { const v = clamp(Math.round(+e.target.value || 0), 0, 200); e.target.value = v; setPref('newPerDay', v); if (ses.answered === 0) startSession(); });
  $('#o-ret').addEventListener('change', e => setPref('retention', clamp(+e.target.value, 0.8, 0.97)));
  $('#o-aw').addEventListener('change', e => setPref('autoWord', e.target.checked));
  $('#o-ae').addEventListener('change', e => setPref('autoEx', e.target.checked));
  $('#o-rate').addEventListener('input', e => { setPref('rate', +e.target.value); $('#o-rate-v').textContent = `${Math.round(S.prefs.rate * 100)}% от обычной`; });
  $('#o-voice').addEventListener('change', e => { setPref('voice', e.target.value); speech.pick(); renderVoices(); });
  $('#o-round').addEventListener('change', e => { setPref('caseRound', clamp(+e.target.value || 20, 5, 50)); CASES.soft(); VB.soft(); LIS.soft(); });
  
  $('#o-la').addEventListener('change', e => setPref('listenAuto', e.target.checked));
  $('#o-lreset').addEventListener('click', () => confirmDlg('Сбросить статистику аудирования?', '<p>Тренажёр аудирования начнёт заново на всех устройствах: все предложения снова новые, слабые места забыты. Запись всех ваших ответов сохраняется.</p>', 'Сбросить', () => {
    setPref('listenResetAt', Date.now()); LIS.hard(); toast('Статистика аудирования сброшена');
  }, true));
    $('#o-vreset').addEventListener('click', () => confirmDlg('Сбросить статистику грамматики?', '<p>Тренажёр грамматики начнёт заново на всех устройствах: все предложения снова новые, слабые места забыты. Запись всех ваших ответов сохраняется.</p>', 'Сбросить', () => {
    setPref('verbResetAt', Date.now()); VB.hard(); toast('Статистика грамматики сброшена');
  }, true));
  $('#o-test').addEventListener('click', () => speech.say('Hello! Let’s practise a little English today.', $('#o-test')));
  $('#o-copy').addEventListener('click', async () => {
    const data = backupText();
    try { await navigator.clipboard.writeText(data); toast('Копия скопирована. Вставьте её в заметку или файл, чтобы сохранить.'); }
    catch {
      openDlg(`<h2>Ваша резервная копия</h2><p class="help">Выделите весь этот текст и сохраните его в надёжном месте.</p><textarea id="bk" readonly>${esc(data)}</textarea><div class="acts"><button class="btn primary" data-close>Готово</button></div>`);
      setTimeout(() => $('#bk')?.select(), 30);
    }
  });
  $('#o-restore').addEventListener('click', () => {
    openDlg(`<h2>Восстановить из копии</h2><p class="help">Вставьте резервную копию из этого приложения. Для каждой карточки побеждает более свежий прогресс, так что ничего нового не потеряется.</p><textarea id="rs" placeholder="Вставьте копию сюда"></textarea><div class="acts"><button class="btn" data-close>Отмена</button><button class="btn primary" id="rs-ok">Восстановить</button></div>`);
    $('#rs-ok').addEventListener('click', () => {
      let o; try { o = JSON.parse($('#rs').value); } catch { o = null; }
      restoreFrom(o);
    });
  });
  $('#o-save').addEventListener('click', () => {
    const blob = new Blob([backupText()], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `copybook-backup-${dayKey()}.json`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Копия сохранена в папку «Загрузки»');
  });
  $('#o-open').addEventListener('click', () => $('#o-file').click());
  $('#fs-go').addEventListener('click', () => FS.go());
  $('#fs-later').addEventListener('click', () => FS.hide());
  $('#fs-use').addEventListener('click', () => FS.useExisting());
  $('#o-fspick').addEventListener('click', () => FS.choose());
  $('#o-file').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    let o; try { o = JSON.parse(await f.text()); } catch { o = null; }
    restoreFrom(o);
  });
  $('#o-reset').addEventListener('click', () => confirmDlg('Сбросить прогресс карточек?', '<p>Все карточки снова станут новыми на всех устройствах. История занятий, серия дней, статистика и ваши слова сохраняются.</p>', 'Сбросить карточки', () => {
    setPref('resetAt', Date.now()); ses.undo = []; ses.extra = 0; startSession(); refreshView(); toast('Все карточки снова новые');
  }, true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      RD.onHide(); FS.now();
      for (const mk of Object.keys(dayTimers)) { clearTimeout(dayTimers[mk]); delete dayTimers[mk]; sync.q.add('days/' + mk); }
      for (const k of Object.keys(logTimers)) { clearTimeout(logTimers[k]); delete logTimers[k]; sync.q.add('clog/' + k); }
      if (sync.q.size) flush();
    } else {
      RD.onShow();
      if (S.ready && view === 'flashcards' && dayKey() !== ses.day && !ses.revealed) { ses.extra = 0; startSession(); }
      if (S.ready) { if (view === 'today') DY.render(); else DY.bar(); }
    }
  });
  window.addEventListener('online', () => flush());
}

/* ---------- start ---------- */
keepStaticStress();
loadLocal();
applyStress(false);
bind();
renderOptions();
speech.init();
route();
VB.load(); LIS.load(); RD.load();
loadDeck().then(() => {
  if (sync.live || sync.state === 'local' || sync.state === 'offline') markReady();
  else setTimeout(markReady, 2500);
}).catch(() => { $('#loading').textContent = 'Не удалось загрузить список слов. Обновите страницу.'; });
connect();
}
