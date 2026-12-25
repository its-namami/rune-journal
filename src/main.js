import '@fontsource/jetbrains-mono/400.css';
import './style.css';
import MAPPING from './mapping.json';
import { EditorView, keymap, drawSelection, placeholder } from '@codemirror/view';
import { EditorState, Prec } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { livePreview } from './livepreview.js';
import { vim, getCM, Vim } from '@replit/codemirror-vim';
import { get, set } from 'idb-keyval';

// ---------- mapping (single source of truth) ----------
const KEYMAP = new Map(MAPPING.flatMap(m => [m.key, ...(m.alt || [])].map(k => [k, m.rune])));
// multi-codepoint units (rune + diacritic, ᛋᚳ) delete as one glyph
const UNITS = [...new Set(MAPPING.map(m => m.rune))].filter(r => r.length > 1).sort((a, b) => b.length - a.length);
function unitBefore(text) { const u = UNITS.find(u => text.endsWith(u)); return u ? u.length : 0; }
function unitAfter(text) { const u = UNITS.find(u => text.startsWith(u)); return u ? u.length : 0; }
const keysOf = m => [m.key, ...(m.alt || [])].join(' ');
const gridHTML = () => `<div class="grid">${MAPPING.map(m => `
  <div class="cell"><div class="r">${m.rune}</div><div class="k">${keysOf(m)}</div><div class="s">${m.example}</div></div>`).join('')}</div>`;
const settings = JSON.parse(localStorage.getItem('rj-settings') || '{"latin":false}');
const saveSettings = () => localStorage.setItem('rj-settings', JSON.stringify(settings));

/** Returns rune string for a keydown, '' to swallow it, or null to let it through. */
function runeFor(e) {
  if (e.isComposing || e.key === 'Process' || e.keyCode === 229) return null; // IME
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === 'Backspace' || e.key === 'Delete') return e.key;
  if (settings.latin) return null;
  if (e.key.length !== 1) return null;
  if (KEYMAP.has(e.key)) return KEYMAP.get(e.key);
  if (/\p{L}/u.test(e.key)) return ''; // block stray Latin letters
  return null;
}

function runeInput(el) {
  el.addEventListener('keydown', e => {
    const r = runeFor(e);
    if (r === null) return;
    e.preventDefault();
    let s = el.selectionStart, en = el.selectionEnd;
    if (r === 'Backspace' || r === 'Delete') {
      if (s === en) {
        if (r === 'Backspace') s -= unitBefore(el.value.slice(0, s)) || (s ? 1 : 0);
        else en += unitAfter(el.value.slice(en)) || 1;
      }
      el.setRangeText('', Math.max(0, s), Math.min(el.value.length, en), 'end');
    } else if (r) el.setRangeText(r, s, en, 'end');
    el.dispatchEvent(new Event('input'));
  });
}

// ---------- first run & drill (the only Latin/German screens) ----------
const firstRun = document.getElementById('first-run');
const app = document.getElementById('app');
let appStarted = false;

function showFirstRun() {
  firstRun.hidden = false;
  firstRun.innerHTML = `
    <div class="card">
      <p class="psst">psst — das ist mein Runensystem.</p>
      ${gridHTML()}
      <p class="hint">Großbuchstabe = langer oder veränderter Laut. Geschrieben wird nach Aussprache, nicht nach Rechtschreibung. ö ä ü gehen auch als ; ' [</p>
      <div class="btns"><button id="skip">Kenn ich, überspringen</button><button id="drill">Zeig mir eine Übung</button></div>
    </div>`;
  firstRun.querySelector('#skip').onclick = finishFirstRun;
  firstRun.querySelector('#drill').onclick = () => startDrill();
}

let drillKey = null;
function startDrill(stats = { round: 0, right: 0, wrong: 0 }) {
  app.hidden = true;
  firstRun.hidden = false;
  if (!firstRun.querySelector('.card')) firstRun.innerHTML = '<div class="card"></div>';
  const card = firstRun.querySelector('.card');
  const total = 12;
  let n = 0, prompt, last, missed = false;
  if (drillKey) document.removeEventListener('keydown', drillKey);
  const stop = () => { document.removeEventListener('keydown', drillKey); drillKey = null; prompt = null; };
  drillKey = e => {
    if (e.key === 'Escape') { stop(); finishFirstRun(); return; }
    if (e.key.length !== 1 || !prompt) return;
    e.preventDefault();
    const fb = card.querySelector('.drill-fb');
    if (KEYMAP.get(e.key) === prompt.rune) { missed ? stats.wrong++ : stats.right++; next(); }
    else { missed = true; fb.innerHTML = `<span class="rn">${KEYMAP.get(e.key) || '·'}</span> ✗ — Taste: ${keysOf(prompt)}`; }
  };
  const next = () => {
    if (n++ >= total) {
      stop();
      stats.round++;
      card.innerHTML = `<p class="psst">Runde ${stats.round} geschafft — ${stats.right} auf Anhieb richtig, ${stats.wrong} mit Fehler.</p>
        <div class="drill-big">ᚱᚢᚾᛖᚾ</div>
        <div class="btns"><button id="again">Neue Übung</button><button id="more">Weiter üben</button><button id="go">Los schreiben</button></div>`;
      card.querySelector('#again').onclick = () => startDrill();
      card.querySelector('#more').onclick = () => startDrill(stats);
      card.querySelector('#go').onclick = finishFirstRun;
      return;
    }
    missed = false;
    do prompt = MAPPING[Math.floor(Math.random() * MAPPING.length)]; while (prompt === last);
    last = prompt;
    card.innerHTML = `<p class="psst">${stats.round ? `Runde ${stats.round + 1} · ` : ''}${n} / ${total} — drück die Taste für diese Rune</p>
      <div class="drill-big">${prompt.rune}</div>
      <div class="drill-ex">${prompt.example}</div>
      <div class="drill-fb"></div>
      <div class="btns"><button id="skip2">Beenden</button></div>`;
    card.querySelector('#skip2').onclick = () => { stop(); finishFirstRun(); };
  };
  document.addEventListener('keydown', drillKey);
  next();
}

function finishFirstRun() {
  localStorage.setItem('rj-seen', '1');
  firstRun.hidden = true;
  firstRun.innerHTML = '';
  if (appStarted) { app.hidden = false; view.focus(); enterInsert(); } else startApp();
}
// ---------- notes store ----------
let notes = [];
let current = null;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const newNote = (title = 'ᚾᚩᛏᛁᛏᛋ', body = '') => ({ id: uid(), title, body, updated: Date.now() });
let saveTimer;
const persist = () => set('notes', notes);
const scheduleSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 300); };

// ---------- editor ----------
let view;
const runeHandler = Prec.highest(EditorView.domEventHandlers({
  keydown(e, v) {
    const cm = getCM(v);
    if (cm && cm.state.vim && !cm.state.vim.insertMode) return false; // vim normal/visual wins
    const r = runeFor(e);
    if (r === null) return false;
    if (r === 'Backspace' || r === 'Delete') {
      const sel = v.state.selection.main;
      if (!sel.empty) { e.preventDefault(); v.dispatch({ changes: { from: sel.from, to: sel.to }, userEvent: 'delete' }); return true; }
      const back = r === 'Backspace';
      const n = back ? unitBefore(v.state.sliceDoc(Math.max(0, sel.head - 4), sel.head)) : unitAfter(v.state.sliceDoc(sel.head, sel.head + 4));
      if (!n) return false; // normal single-char deletion by CodeMirror
      e.preventDefault();
      v.dispatch({ changes: back ? { from: sel.head - n, to: sel.head } : { from: sel.head, to: sel.head + n }, userEvent: back ? 'delete.backward' : 'delete.forward', scrollIntoView: true });
      return true;
    }
    e.preventDefault();
    if (r) v.dispatch(v.state.replaceSelection(r), { scrollIntoView: true, userEvent: 'input.type' });
    return true;
  }
}));

function makeState(doc) {
  return EditorState.create({
    doc,
    extensions: [
      runeHandler,
      vim(),
      history(),
      drawSelection({ cursorBlinkRate: 0 }),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      markdown({ base: markdownLanguage }),
      livePreview,
      EditorView.lineWrapping,
      placeholder('ᛋᚳᚱᛁ̄ᛒ…'),
      EditorView.updateListener.of(u => {
        if (u.docChanged && current) { current.body = u.state.doc.toString(); current.updated = Date.now(); scheduleSave(); }
      }),
    ],
  });
}

function enterInsert() {
  const cm = getCM(view);
  if (cm && !cm.state.vim?.insertMode) Vim.handleKey(cm, 'i', 'user');
}

// ---------- UI ----------
const $ = id => document.getElementById(id);
const list = $('notes'), title = $('title');

function renderList() {
  notes.sort((a, b) => b.updated - a.updated);
  list.innerHTML = '';
  for (const n of notes) {
    const li = document.createElement('li');
    li.textContent = n.title || '—';
    li.title = n.title;
    if (n === current) li.className = 'active';
    li.onclick = () => select(n);
    list.appendChild(li);
  }
}

function select(n) {
  current = n;
  title.value = n.title;
  view.setState(makeState(n.body));
  const wrap = $('editor-wrap');
  wrap.classList.remove('fade'); void wrap.offsetWidth; wrap.classList.add('fade');
  renderList();
  view.focus();
  enterInsert();
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const safeName = s => (s || 'note').replace(/[\\/:*?"<>|]/g, '_');

async function startApp() {
  appStarted = true;
  app.hidden = false;
  notes = (await get('notes')) || [];
  if (!notes.length) { notes.push(newNote()); persist(); }
  view = new EditorView({ parent: $('editor'), state: makeState('') });
  runeInput(title);
  title.oninput = () => { current.title = title.value; current.updated = Date.now(); scheduleSave(); renderList(); };
  title.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); view.focus(); enterInsert(); } };

  $('btn-new').onclick = () => { const n = newNote(); notes.push(n); persist(); select(n); title.focus(); title.select(); };
  const ref = $('reference'); ref.innerHTML = `<div class="card">${gridHTML()}<div class="btns"><button id="ref-drill">Üben</button></div></div>`;
  $('ref-drill').onclick = e => { e.stopPropagation(); ref.hidden = true; startDrill(); };
  $('btn-ref').onclick = () => { ref.hidden = !ref.hidden; };
  ref.onclick = e => { if (e.target === ref) { ref.hidden = true; view.focus(); } };
  addEventListener('keydown', e => { if (e.key === 'Escape' && !ref.hidden) { ref.hidden = true; view.focus(); } }, true);
  $('btn-settings').onclick = () => { $('settings').hidden = !$('settings').hidden; };
  $('latin-toggle').checked = settings.latin;
  $('latin-toggle').onchange = e => { settings.latin = e.target.checked; saveSettings(); };

  let delArmed = false;
  $('btn-delete').onclick = e => {
    const b = e.currentTarget;
    if (!delArmed) { delArmed = true; b.classList.add('armed'); setTimeout(() => { delArmed = false; b.classList.remove('armed'); }, 2500); return; }
    delArmed = false; b.classList.remove('armed');
    notes = notes.filter(n => n !== current);
    if (!notes.length) notes.push(newNote());
    persist(); select(notes[0]);
  };

  $('btn-export-md').onclick = () => download(safeName(current.title) + '.md', `# ${current.title}\n\n${current.body}`, 'text/markdown');
  $('btn-export-json').onclick = () => download('rune-journal.json',
    JSON.stringify({ app: 'rune-journal', version: 1, exported: new Date().toISOString(), mapping: MAPPING, notes }, null, 2), 'application/json');
  $('btn-import').onclick = () => $('file').click();
  $('file').onchange = async e => {
    let last;
    for (const f of e.target.files) {
      const text = await f.text();
      if (f.name.endsWith('.json')) {
        const data = JSON.parse(text);
        for (const n of data.notes || []) {
          const existing = notes.find(x => x.id === n.id);
          if (existing) Object.assign(existing, n); else notes.push(last = { ...newNote(), ...n });
        }
      } else {
        const m = text.match(/^# (.*)\r?\n\r?\n?/);
        last = newNote(m ? m[1] : f.name.replace(/\.\w+$/, ''), m ? text.slice(m[0].length) : text);
        notes.push(last);
      }
    }
    e.target.value = '';
    await persist();
    select(last || current || notes[0]);
  };

  addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
  addEventListener('pagehide', persist);
  notes.sort((a, b) => b.updated - a.updated);
  select(notes[0]);
}

if (localStorage.getItem('rj-seen')) startApp(); else showFirstRun();
