// extras.js — Planner, Solve Board, Brain Battle, AI Classroom
import * as cfg from './config.js';
import { QBANK } from './questions.js';
import { addCard } from './study.js';
let C, mounted = null, cleanups = [];
export const EXTRA_VIEWS = ['planner','board','quiz','support'];
const E = s => C.esc(s ?? '');
const $ = (s, r = document) => r.querySelector(s);
const pad = n => String(n).padStart(2,'0');
const isoLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const sleepers = new Set();
let OUT = null;

const CSS = `
.x-wrap{max-width:980px;margin:0 auto}#xBody{zoom:var(--xf,1)}.x-sz{display:flex;gap:6px;justify-content:flex-end;align-items:center;max-width:980px;margin:0 auto 8px;font-size:13px;color:var(--ink-faint)}.x-sz button{border:2px solid var(--hair-strong);background:var(--paper-raised);color:var(--ink);border-radius:10px;padding:4px 10px;font-weight:700;cursor:pointer}.x-sz button.on{background:var(--indigo);color:#fff;border-color:var(--indigo)}.cl-note{font-size:12.5px;color:var(--ink-faint);margin:8px 0 0}.x-h{font-family:var(--font-display);font-size:28px;margin:0 0 4px}.x-sub{color:var(--ink-soft);margin:0 0 18px}
.x-grid{display:grid;grid-template-columns:1fr;gap:14px}@media(min-width:760px){.x-grid{grid-template-columns:1.1fr 1fr}}
.x-box{border-radius:20px;padding:14px 16px;color:#2B2A4C}.x-box h3{margin:0 0 8px;font-family:var(--font-display);text-align:center;font-size:19px}
.x-box input[type=text],.x-box textarea{width:100%;border:0;border-bottom:1.5px solid rgba(43,42,76,.35);background:transparent;padding:7px 2px;font:inherit;font-size:15px;color:#2B2A4C;outline:none;margin:0}
.x-box textarea{min-height:90px;resize:vertical;border:1.5px solid rgba(43,42,76,.25);border-radius:12px;padding:8px}
.pl-todo{background:#DEDEE2}.pl-pri{background:#E8756E}.pl-imp{background:#EDA19C}.pl-note{background:#F0B8B3}.pl-meal{background:#F1CFC8}
.pl-row{display:flex;align-items:center;gap:8px}.pl-row input[type=checkbox]{width:20px;height:20px;flex-shrink:0}.pl-row .done{text-decoration:line-through;opacity:.55}
.pl-x{border:0;background:none;font-size:18px;color:#6b2a2a;cursor:pointer}
.pl-days{display:flex;gap:14px;font-weight:800;align-items:center;flex-wrap:wrap}.pl-days span{display:flex;flex-direction:column;align-items:center;gap:3px;color:var(--ink-faint)}.pl-days i{width:10px;height:10px;border-radius:50%;background:var(--hair-strong)}.pl-days .on{color:var(--indigo)}.pl-days .on i{background:var(--amber);box-shadow:0 0 0 3px var(--amber-soft)}
.tt-scroll{overflow-x:auto;margin-top:8px}.tt{border-collapse:collapse;min-width:720px;width:100%}.tt th{background:var(--indigo);color:#fff;padding:8px;font-size:13px}.tt td{border:1.5px solid var(--hair-strong);padding:0;background:var(--paper-raised)}.tt input{width:100%;border:0;background:transparent;padding:10px 6px;font:inherit;font-size:14px;color:var(--ink);outline:none;min-width:70px}.tt td:first-child input{font-weight:800;text-align:center}
.x-btns{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
.tb{position:fixed;inset:0;z-index:3000;background:#fff;display:flex;flex-direction:column;color:#1a1a2e;touch-action:none}
.tb-top{display:flex;gap:8px;padding:10px;border-bottom:2px solid #e3e3ee;background:#fffdf5}.tb-top textarea{flex:1;font:inherit;font-size:20px;font-weight:700;border:2px dashed #cfcfe0;border-radius:12px;padding:8px 12px;resize:none;height:76px;outline:none;color:#1a1a2e;background:#fff}
.tb-bar{display:flex;gap:6px;padding:8px 10px;flex-wrap:wrap;align-items:center;border-bottom:1px solid #e3e3ee;background:#f6f6fb}
.tb-bar button{border:2px solid #d5d5e6;background:#fff;border-radius:10px;padding:7px 12px;font-weight:700;font-size:14px;cursor:pointer;color:#1a1a2e}.tb-bar button.on{border-color:#5B4BDB;background:#E4E0FF}
.tb-dot{width:28px;height:28px;border-radius:50%!important;padding:0!important}
.tb-wrap{flex:1;position:relative;min-height:0;background-color:#fff;background-image:repeating-linear-gradient(transparent 0 35px,#dfe6f5 35px 36px)}.tb-wrap canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair}
.qb{background:linear-gradient(160deg,#0f1a5c,#1b2a8f 55%,#3b1d86);border-radius:24px;padding:20px;color:#fff;box-shadow:var(--shadow)}
.qb-q{background:rgba(255,255,255,.08);border:2px solid rgba(255,255,255,.3);border-radius:16px;padding:18px;text-align:center;font-size:clamp(18px,3.4vw,26px);font-weight:800;margin:10px 0 14px}
.qb-opts{display:grid;grid-template-columns:1fr;gap:10px}@media(min-width:640px){.qb-opts{grid-template-columns:1fr 1fr}}
.qb-o{border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.07);color:#fff;border-radius:999px;padding:13px 18px;font:inherit;font-weight:700;font-size:16px;text-align:left;cursor:pointer}.qb-o:disabled{cursor:default}.qb-o.sel{background:#FFB020;color:#2a1d00;border-color:#FFB020}.qb-o.ok{background:#22A06B;border-color:#22A06B}.qb-o.no{background:#E8554A;border-color:#E8554A}
.qb-t{height:8px;background:rgba(255,255,255,.2);border-radius:9px;overflow:hidden}.qb-t b{display:block;height:100%;background:#FFB020;width:100%}
.qb-lb{width:100%;border-collapse:collapse}.qb-lb td,.qb-lb th{padding:9px 8px;text-align:left;border-bottom:1px solid rgba(255,255,255,.18);font-size:15px}.qb-lb .me{background:rgba(255,176,32,.2)}
.qb select.x-in option{color:#111}.qb .x-in{width:100%;padding:11px 14px;border-radius:12px;border:2px solid rgba(255,255,255,.3);background:rgba(255,255,255,.08);color:#fff;font:inherit;margin:6px 0}
.cl-chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}.cl-chip{border:2px solid var(--hair-strong);background:var(--paper-raised);color:var(--ink);border-radius:999px;padding:8px 14px;font:inherit;font-weight:700;cursor:pointer}.cl-chip.on{background:var(--indigo);color:#fff;border-color:var(--indigo)}
.cl-board{background:#12433a;border:10px solid #7a5230;border-radius:16px;color:#f4f7ee;padding:18px;min-height:220px;font-size:18px;line-height:1.7;font-family:var(--font-display);overflow-wrap:anywhere}
.cl-chat{margin-top:12px;display:flex;gap:8px}.cl-chat textarea{flex:1;border:2px solid var(--hair-strong);border-radius:14px;padding:10px 12px;font:inherit;font-size:16px;background:var(--paper-raised);color:var(--ink);resize:none;outline:none}
`;

export function initExtras(ctx){
  C = ctx;
  try{ const z = localStorage.getItem('ten_xf'); if (z) document.documentElement.style.setProperty('--xf', z); }catch(e){}
  if (!$('#ten-extras-css')){ const s = document.createElement('style'); s.id = 'ten-extras-css'; s.textContent = CSS; document.head.appendChild(s); }
}
function runCleanups(){ cleanups.splice(0).forEach(f => { try{ f(); }catch(e){} }); sleepers.clear(); }
export function extraCleanup(next){ if (mounted && mounted !== next){ runCleanups(); mounted = null; } }
export function renderExtra(v, el){
  if (mounted === v && el.childElementCount) return; // token refresh / theme change should not reset a running game
  runCleanups(); mounted = v; OUT = el;
  const cz = (() => { try{ return localStorage.getItem('ten_xf') || '1'; }catch(e){ return '1'; } })();
  el.innerHTML = `<div class="x-sz">Text size: ${[['0.9','A−'],['1','A'],['1.15','A+'],['1.3','A++']].map(z => `<button data-z="${z[0]}" class="${z[0] === cz ? 'on' : ''}">${z[1]}</button>`).join('')}</div><div id="xBody"></div>`;
  el.querySelectorAll('[data-z]').forEach(b => b.onclick = () => { try{ localStorage.setItem('ten_xf', b.dataset.z); }catch(e){} document.documentElement.style.setProperty('--xf', b.dataset.z); el.querySelectorAll('[data-z]').forEach(x => x.classList.toggle('on', x === b)); });
  ({ planner:renderPlanner, board:renderBoardHome, quiz:renderQuiz, classroom:renderClassroom, support:renderSupport })[v]($('#xBody', el));
}
export function decorateHome(el){
  if (!el || el.querySelector('#xTools')) return;
  const sh = el.querySelectorAll('.section-head')[0]; if (!sh) return;
  const d = document.createElement('div'); d.id = 'xTools'; d.className = 'grid-4';
  d.innerHTML = [['support','💬','Support','Help & contact host'],['quiz','🏆','Brain Battle','Compete & win'],['board','✏️','Solve Board','Full screen pen'],['planner','📅','My Planner','Daily & timetable']]
    .map(t => `<div class="tile subject-card" data-x="${t[0]}"><div class="tile-icon" style="font-size:22px">${t[1]}</div><div class="subject-info"><p class="tile-name">${t[2]}</p><p class="tile-meta">${t[3]}</p></div></div>`).join('');
  d.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => C.go(b.dataset.x)));
  sh.before(d);
}

/* ================= PLANNER ================= */
const PK = 'ten_planner_v1';
const ld = () => { try{ return JSON.parse(localStorage.getItem(PK)) || {}; }catch(e){ return {}; } };
const sv = d => { try{ localStorage.setItem(PK, JSON.stringify(d)); }catch(e){ C.toast('Could not save: browser storage is turned off.'); } };
function renderPlanner(el){
  const db = ld(); let date = isoLocal();
  const dk = 'ten_diary_' + (C.state.session?.user?.id || 'guest');
  let diary = {}; try{ diary = JSON.parse(localStorage.getItem(dk)) || {}; }catch(e){}
  let key = null, salt = null, saving = Promise.resolve();
  const b64 = u => { let t = ''; new Uint8Array(u).forEach(c => t += String.fromCharCode(c)); return btoa(t); };
  const un = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  const makeKey = async (pw, sl) => crypto.subtle.deriveKey({ name:'PBKDF2', salt:sl, iterations:200000, hash:'SHA-256' },
    await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']), { name:'AES-GCM', length:256 }, false, ['encrypt','decrypt']);
  const locked = () => !!diary.enc && !key;
  const saveDiary = () => {
    const snap = JSON.stringify(diary), k = key, sl = salt;
    saving = saving.then(async () => {
      let out = snap;
      if (k){ const iv = crypto.getRandomValues(new Uint8Array(12)); out = JSON.stringify({ salt:b64(sl), iv:b64(iv), enc:b64(await crypto.subtle.encrypt({ name:'AES-GCM', iv }, k, new TextEncoder().encode(snap))) }); }
      localStorage.setItem(dk, out);
    }).catch(() => C.toast('Could not save the diary.'));
    return saving;
  };
  // purane "8:00" / "1:00" jaise time ko time picker ke format mein
  const hm = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); if (!m) return ''; const h = +m[1] < 6 ? +m[1] + 12 : +m[1]; return String(h).padStart(2, '0') + ':' + m[2]; };
  const blank = () => ({ slots:[], todo:[], pri:['','',''], imp:['','',''], note:'', meals:['','',''] });
  const day = () => Object.assign(blank(), db.days?.[date] || {});
  const put = f => { db.days = db.days || {}; const d = day(); f(d); db.days[date] = d; sv(db); };
  db.tt = db.tt || { rows: ['8:00','9:00','10:00','11:00','12:00','1:00'].map(t => ({ t, c: Array(7).fill('') })) };
  const lines = (k, arr, ph) => arr.map((v, i) => `<input type="text" data-k="${k}" data-i="${i}" value="${E(v)}" placeholder="${ph}">`).join('');
  const draw = () => {
    const d = day(), wd = new Date(date + 'T00:00:00').getDay();
    el.innerHTML = `<div class="x-wrap"><h1 class="x-h">📅 My Planner</h1><p class="x-sub">Plan your day and build your weekly timetable here.</p>
    <div class="pl-days">${'SMTWTFS'.split('').map((c, i) => `<span class="${i === wd ? 'on' : ''}">${c}<i></i></span>`).join('')}<label style="margin-left:auto;font-weight:700">Date: <input id="plDate" type="date" value="${date}" style="border:2px solid var(--hair-strong);border-radius:10px;padding:6px;background:var(--paper-raised);color:var(--ink);font:inherit"></label></div>
    <div class="x-grid" style="margin-top:14px"><div class="x-box pl-todo"><h3>TO DO</h3>
      ${d.todo.map((t, i) => `<div class="pl-row"><input type="checkbox" data-done="${i}" ${t.d ? 'checked' : ''}><input type="text" class="${t.d ? 'done' : ''}" data-todo="${i}" value="${E(t.t)}"><button class="pl-x" data-del="${i}" aria-label="Remove">×</button></div>`).join('')}
      <div class="pl-row"><input type="text" id="plNew" placeholder="+ Add a task and press Enter"></div></div>
    <div style="display:grid;gap:14px"><div class="x-box pl-pri"><h3>PRIORITY</h3>${lines('pri', d.pri, '')}</div><div class="x-box pl-imp"><h3>IMPORTANT</h3>${lines('imp', d.imp, '')}</div>
      <div class="x-box pl-note"><h3>Note</h3><textarea id="plNote">${E(d.note)}</textarea></div>
      <div class="x-box pl-meal"><h3>Mindful meals</h3>${['Breakfast','Lunch','Dinner'].map((m, i) => `<input type="text" data-k="meals" data-i="${i}" value="${E(d.meals[i])}" placeholder="${m}">`).join('')}</div></div></div>
    <h2 class="x-h" style="margin-top:28px;font-size:22px">⏰ Today’s Timetable</h2>
     ${d.slots.map((r, i) => `<div style="display:flex;gap:8px;align-items:flex-start;margin-bottom:8px;"><input type="time" data-st="${i}" value="${E(r.t)}" style="width:125px;flex:none;"><textarea data-sp="${i}" rows="2" placeholder="• What to do" style="flex:1;min-width:0;">${E(r.p)}</textarea><button class="pl-x" data-sd="${i}">✕</button></div>`).join('')}
     <div class="x-btns"><button class="btn btn-secondary btn-sm" id="slAdd">+ Add time</button></div>
     <h2 class="x-h" style="margin-top:28px;font-size:22px"><svg width="30" height="36" viewBox="18 0 100 126" style="vertical-align:-7px;margin-right:8px" aria-hidden="true"><rect x="18" width="100" height="126" rx="14" fill="#FFB020"/><rect x="18" width="18" height="126" rx="7" fill="#E08A00"/><circle cx="62" cy="52" r="8" fill="#2B2250"/><circle cx="96" cy="52" r="8" fill="#2B2250"/><path d="M60 76Q79 98 98 76" fill="none" stroke="#2B2250" stroke-width="7" stroke-linecap="round"/></svg>My Diary</h2>
     <div class="diary"><div class="diary-page"><h3>Dear Diary · ${E(date)}</h3>
     ${locked() ? `<input type="password" id="dPw" placeholder="Diary password" autocomplete="off"><div class="x-btns"><button class="btn btn-primary btn-sm" id="dOpen">🔓 Open</button></div>` : `
     <textarea id="diaryText" rows="8" placeholder="How was your day?" style="width:100%;">${E(diary[date] || '')}</textarea>
     <div class="x-btns">${Object.keys(diary).filter(k => diary[k].trim()).sort().reverse().slice(0, 10).map(k => `<button class="btn btn-secondary btn-sm" data-dd="${E(k)}">${E(k)}</button>`).join('')}</div>
     ${key ? '<div class="x-btns"><button class="btn btn-secondary btn-sm" id="dLock">🔒 Lock</button></div>' : `<input type="password" id="dNew" placeholder="New password (at least 4 characters)" autocomplete="new-password"><input type="password" id="dNew2" placeholder="Repeat password" autocomplete="new-password"><p class="x-sub">If you forget the password, the diary cannot be recovered.</p><div class="x-btns"><button class="btn btn-secondary btn-sm" id="dSet">🔒 Set password</button></div>`}`}</div></div>
     <h2 class="x-h" style="margin-top:28px;font-size:22px">🗓️ Weekly Timetable</h2><div class="tt-scroll"><table class="tt"><tr><th>Time</th>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x => `<th>${x}</th>`).join('')}</tr>
      ${db.tt.rows.map((r, ri) => `<tr><td><input type="time" data-tt="${ri}" data-c="t" value="${E(hm(r.t))}"></td>${r.c.map((c, ci) => `<td><textarea data-tt="${ri}" data-c="${ci}" rows="2" style="min-width:90px;">${E(c)}</textarea></td>`).join('')}</tr>`).join('')}</table></div>
    <div class="x-btns"><button class="btn btn-secondary btn-sm" id="ttAdd">+ Row</button><button class="btn btn-secondary btn-sm" id="ttDel">− Row</button></div>
     <h2 class="x-h" style="margin-top:28px;font-size:22px">💾 Backup</h2><p class="x-sub">Keep a copy of your diary and planner in a file.</p>
     <div class="x-btns"><button class="btn btn-secondary btn-sm" id="bkDown">⬇️ Backup download</button><label class="btn btn-secondary btn-sm">⬆️ Restore backup<input type="file" id="bkUp" accept=".json" hidden></label></div></div>`;
    $('#plDate', el).onchange = e => { if (e.target.value){ date = e.target.value; draw(); } };
    el.querySelectorAll('[data-k]').forEach(i => i.oninput = () => put(d => d[i.dataset.k][+i.dataset.i] = i.value));
    $('#plNote', el).oninput = e => put(d => d.note = e.target.value);
    el.querySelectorAll('[data-todo]').forEach(i => i.oninput = () => put(d => d.todo[+i.dataset.todo].t = i.value));
    el.querySelectorAll('[data-done]').forEach(i => i.onchange = () => { put(d => d.todo[+i.dataset.done].d = i.checked); draw(); });
    el.querySelectorAll('[data-del]').forEach(i => i.onclick = () => { put(d => d.todo.splice(+i.dataset.del, 1)); draw(); });
    $('#plNew', el).onkeydown = e => { if (e.key === 'Enter' && e.target.value.trim()){ const v = e.target.value.trim(); put(d => d.todo.push({ t:v, d:false })); draw(); $('#plNew', el).focus(); } };
    el.querySelectorAll('[data-tt]').forEach(i => i.oninput = () => { const r = db.tt.rows[+i.dataset.tt]; if (i.dataset.c === 't') r.t = i.value; else r.c[+i.dataset.c] = i.value; sv(db); });
    el.querySelectorAll('[data-st]').forEach(i => i.onchange = () => put(d => d.slots[+i.dataset.st].t = i.value));
    el.querySelectorAll('[data-sp]').forEach(i => {
      i.onfocus = () => { if (!i.value) i.value = '• '; };
      i.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); i.setRangeText('\n• ', i.selectionStart, i.selectionEnd, 'end'); i.oninput(); } };
      i.oninput = () => put(d => d.slots[+i.dataset.sp].p = i.value);
    });
    el.querySelectorAll('[data-sd]').forEach(b => b.onclick = () => { put(d => d.slots.splice(+b.dataset.sd, 1)); draw(); });
    $('#slAdd', el).onclick = () => { put(d => d.slots.push({ t:'', p:'' })); draw(); };
    const dt = $('#diaryText', el); if (dt) dt.oninput = () => { diary[date] = dt.value; saveDiary(); };
    const open = $('#dOpen', el); if (open) open.onclick = async () => {
      try{
        const sl = un(diary.salt), k = await makeKey($('#dPw', el).value, sl);
        const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:un(diary.iv) }, k, un(diary.enc));
        diary = JSON.parse(new TextDecoder().decode(plain)); key = k; salt = sl; draw();
      }catch(e){ C.toast('Wrong password.'); }
    };
    const set = $('#dSet', el); if (set) set.onclick = async () => {
      const p = $('#dNew', el).value;
      if (p.length < 4 || p !== $('#dNew2', el).value) return C.toast('Both passwords must match and have at least 4 characters.');
      salt = crypto.getRandomValues(new Uint8Array(16)); key = await makeKey(p, salt); await saveDiary(); draw();
    };
    const lock = $('#dLock', el); if (lock) lock.onclick = async () => {
      await saving; try{ diary = JSON.parse(localStorage.getItem(dk)) || {}; }catch(e){} key = null; draw();
    };
    el.querySelectorAll('[data-dd]').forEach(b => b.onclick = () => { date = b.dataset.dd; draw(); });
    $('#bkDown', el).onclick = async () => {
      await saving;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ app:'ten-backup', planner:localStorage.getItem(PK), diary:localStorage.getItem(dk) })], { type:'application/json' }));
      a.download = 'meri-diary-' + isoLocal() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    $('#bkUp', el).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try{
        const b = JSON.parse(await f.text());
        if (b.app !== 'ten-backup') throw new Error();
        [b.planner, b.diary].forEach(x => x && JSON.parse(x));
        if (!confirm('Your current diary and planner will be replaced by the backup. Continue?')) return;
        await saving;
        if (b.planner) localStorage.setItem(PK, b.planner);
        if (b.diary) localStorage.setItem(dk, b.diary);
        renderPlanner(el); C.toast('Backup restored.');
      }catch(err){ C.toast('This is not a valid backup file.'); }
    };
    $('#ttAdd', el).onclick = () => { db.tt.rows.push({ t:'', c:Array(7).fill('') }); sv(db); draw(); };
    $('#ttDel', el).onclick = () => { if (db.tt.rows.length > 1){ db.tt.rows.pop(); sv(db); draw(); } };
  };
  draw();
}

/* ================= FULL-SCREEN SOLVE BOARD ================= */
function renderBoardHome(el){
  el.innerHTML = `<div class="x-wrap"><h1 class="x-h">✏️ Solve Board</h1><p class="x-sub">Type any question, then solve it with a pen on a full-screen board, just like a test paper.</p>
  <textarea id="bq" rows="3" placeholder="Type your question here. Example: Solve 3x + 7 = 22" style="width:100%;border:2px solid var(--hair-strong);border-radius:16px;padding:14px;font:inherit;font-size:18px;background:var(--paper-raised);color:var(--ink)"></textarea>
  <div class="x-btns"><button class="btn btn-primary" id="bgo">Open full-screen board</button></div></div>`;
  $('#bgo', el).onclick = () => openBoard({ question: $('#bq', el).value });
}
export function openBoard(opts = {}){
  if ($('#tenBoard')) return;
  const o = document.createElement('div'); o.id = 'tenBoard'; o.className = 'tb';
  const COL = ['#1a1a2e','#d62828','#1d4ed8','#15803d'];
  o.innerHTML = `<div class="tb-top"><textarea id="tbQ" placeholder="Type the question here...">${E(opts.question)}</textarea><button class="btn btn-secondary" id="tbX" aria-label="Close">✕ Close</button></div>
  <div class="tb-bar"><button data-t="pen" class="on">🖊️ Pen</button><button data-t="eraser">🧽 Eraser</button>${COL.map((c, i) => `<button class="tb-dot ${i ? '' : 'on'}" data-c="${c}" style="background:${c}" aria-label="Colour"></button>`).join('')}<button data-s="2">Thin</button><button data-s="4" class="on">Medium</button><button data-s="8">Thick</button><button id="tbU">↶ Undo</button><button id="tbC">🗑️ Clear</button><button id="tbS">💾 Save</button></div>
  <div class="tb-wrap"><canvas></canvas></div>`;
  document.body.appendChild(o);
  document.body.style.overflow = 'hidden';
  try{ o.requestFullscreen?.().catch(() => {}); }catch(e){}
  const cv = $('canvas', o), ctx = cv.getContext('2d'), wrap = $('.tb-wrap', o);
  let strokes = [], cur = null, tool = 'pen', color = COL[0], size = 4;
  const seg = (s, a, b) => { ctx.globalCompositeOperation = s.e ? 'destination-out' : 'source-over'; ctx.strokeStyle = s.c; ctx.lineWidth = s.e ? s.w * 5 : s.w; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
  const redraw = () => { ctx.clearRect(0, 0, cv.width, cv.height); strokes.forEach(s => { if (s.p.length === 1) seg(s, s.p[0], [s.p[0][0] + .01, s.p[0][1]]); for (let i = 1; i < s.p.length; i++) seg(s, s.p[i-1], s.p[i]); }); };
  const fit = () => { const r = wrap.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); redraw(); };
  const pt = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); cur = { c:color, w:size, e:tool === 'eraser', p:[pt(e)] }; strokes.push(cur); seg(cur, cur.p[0], [cur.p[0][0] + .01, cur.p[0][1]]); });
  cv.addEventListener('pointermove', e => { if (!cur) return; e.preventDefault(); const p = pt(e); seg(cur, cur.p[cur.p.length - 1], p); cur.p.push(p); });
  const up = () => { cur = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  const onResize = () => fit(); window.addEventListener('resize', onResize);
  const close = () => { window.removeEventListener('resize', onResize); document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); o.remove(); };
  const onKey = e => { if (e.key === 'Escape' && !document.fullscreenElement) close(); }; document.addEventListener('keydown', onKey);
  $('#tbX', o).onclick = close;
  o.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tool = b.dataset.t; o.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b)); });
  o.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { color = b.dataset.c; tool = 'pen'; o.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === b)); o.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x.dataset.t === 'pen')); });
  o.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { size = +b.dataset.s; o.querySelectorAll('[data-s]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#tbU', o).onclick = () => { strokes.pop(); redraw(); };
  $('#tbC', o).onclick = () => { if (!strokes.length || confirm('Clear the whole board?')){ strokes = []; redraw(); } };
  $('#tbS', o).onclick = () => { const t = document.createElement('canvas'); t.width = cv.width; t.height = cv.height; const c = t.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, t.width, t.height); c.drawImage(cv, 0, 0); const a = document.createElement('a'); a.download = 'solve-board.png'; a.href = t.toDataURL('image/png'); a.click(); };
  requestAnimationFrame(fit);
}

/* ================= BRAIN BATTLE ================= */
const SAMPLE = [
  ['Which is the capital city of India?','Mumbai','New Delhi','Kolkata','Chennai',2],
  ['What is 7 × 8?','54','56','64','48',2],
  ['Which process do plants use to make their own food?','Photosynthesis','Evaporation','Digestion','Melting',1],
  ['In which direction does the Sun rise?','West','North','East','South',3],
  ['What is the chemical formula of water?','CO2','H2O','O2','NaCl',2],
  ['How many months are there in a year?','10','11','12','13',3],
  ['Which is the largest planet in our solar system?','Earth','Mars','Saturn','Jupiter',4],
  ['What is the sum of the angles of a triangle?','90°','180°','270°','360°',2]];
const QL = [['junior','Class 6–8'],['middle','Class 9–10'],['senior','Class 11–12'],['exam','SSC / Competitive']];
const QS = [['all','All subjects'],['maths','Maths'],['science','Science'],['english','English'],['gk','GK & Social Science'],['reasoning','Reasoning']];
function buildQs(level, subject, n = 8){
  const a = QBANK.filter(r => (level === 'all' || r[0] === level) && (subject === 'all' || r[1] === subject));
  for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n).map(r => {
    const o = [r[3], r[4], r[5], r[6]].map((t, i) => ({ t, c: i === 0 }));
    for (let i = 3; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
    return [r[2], o[0].t, o[1].t, o[2].t, o[3].t, o.findIndex(x => x.c) + 1];
  });
}
function parseQs(txt){
  const out = [];
  for (const ln of (txt || '').split('\n')){
    const p = ln.split('|').map(s => s.trim()); if (p.length < 6) continue;
    const a = parseInt(p[5], 10); if (!(a >= 1 && a <= 4) || p.slice(0, 5).some(x => !x)) continue;
    out.push([p[0], p[1], p[2], p[3], p[4], a]);
  }
  return out;
}
function renderQuiz(el){
  const uid = C.state.session?.user?.id || ('g' + Math.random().toString(36).slice(2, 8));
  const myName = C.state.profile?.name || C.state.profile?.username || 'Student';
  const SECS = 20;
  let qLv = 'all', qSb = 'all';
  const pick = () => { let r = buildQs(qLv, qSb); if (!r.length) r = buildQs(qLv, 'all'); return r.length ? r : SAMPLE; };
  const so = (list, cur) => list.map(x => `<option value="${x[0]}" ${x[0] === cur ? 'selected' : ''}>${x[1]}</option>`).join('');
  let ch = null, host = false, qs = [], players = {}, phase = 'lobby', cur = null, answers = {}, score = {}, marks = {}, names = {}, myChoice = null, reveal = null, tmr = null, alive = true, skip = null, t0 = 0, code = '';
  cleanups.push(() => { alive = false; clearInterval(tmr); if (skip) skip(); if (ch){ try{ C.supabase.removeChannel(ch); }catch(e){} ch = null; } });
  const send = m => { if (ch) ch.send({ type:'broadcast', event:'m', payload:m }); handle(m); };
  const sleep = ms => new Promise(r => { const t = setTimeout(r, ms); skip = () => { clearTimeout(t); skip = null; r(); }; });
  function handle(m){
    if (!alive) return;
    if (m.t === 'q'){ cur = m; phase = 'q'; myChoice = null; reveal = null; answers[m.i] = answers[m.i] || {}; t0 = Date.now(); clearInterval(tmr); tmr = setInterval(tick, 200); draw(); }
    else if (m.t === 'ans'){ answers[m.i] = answers[m.i] || {}; names[m.u] = m.n; if (!answers[m.i][m.u]){ answers[m.i][m.u] = { c:m.c, ms:m.ms }; } if (host && cur && cur.i === m.i && Object.keys(answers[m.i]).length >= Math.max(1, Object.keys(players).length) && skip) skip(); if (phase === 'q') draw(); }
    else if (m.t === 'reveal'){ clearInterval(tmr); phase = 'r'; reveal = m;
      if (cur && cur.i === m.i && myChoice !== m.a) addCard(cur.q, cur.o[m.a]); const ids = new Set([...Object.keys(players), ...Object.keys(answers[m.i] || {})]);
      ids.forEach(u => { const a = answers[m.i]?.[u]; marks[u] = marks[u] || []; score[u] = score[u] || 0; const ok = !!a && a.c === m.a; marks[u][m.i] = a ? ok : null; if (ok) score[u] += 100 + Math.max(0, 50 - Math.floor(a.ms / (SECS * 1000) * 50)); }); draw(); }
    else if (m.t === 'end'){ phase = 'end'; draw(); }
  }
  function tick(){ const f = $('#qbT b', el); if (!f) return; const left = Math.max(0, 1 - (Date.now() - t0) / (SECS * 1000)); f.style.width = (left * 100) + '%'; }
  async function run(){
    for (let i = 0; i < qs.length && alive; i++){
      const q = qs[i]; send({ t:'q', i, n:qs.length, q:q[0], o:[q[1], q[2], q[3], q[4]] });
      await sleep(SECS * 1000 + 300); if (!alive) return; send({ t:'reveal', i, a:q[5] - 1 });
      await sleep(5000);
    }
    if (alive) send({ t:'end' });
  }
  const medal = r => ['🥇','🥈','🥉'][r] || (r + 1);
  function board(){
    const ids = Object.keys(score).sort((a, b) => score[b] - score[a]);
    return `<h2 style="text-align:center;margin:4px 0 12px">🏆 Final Ranking</h2><div style="overflow-x:auto"><table class="qb-lb"><tr><th>Rank</th><th>Name</th><th>Score</th><th>Right / Wrong</th></tr>${ids.map((u, r) => `<tr class="${u === uid ? 'me' : ''}"><td>${medal(r)}</td><td>${E(names[u] || (u === uid ? myName : 'Student'))}</td><td>${score[u]}</td><td>${(marks[u] || []).map(x => x === null ? '➖' : x ? '✅' : '❌').join(' ')}</td></tr>`).join('')}</table></div><div class="x-btns" style="justify-content:center"><button class="btn btn-primary" id="qAgain">Back</button></div>`;
  }
  function draw(){
    const L = lobbyHTML();
    if (phase === 'lobby'){ el.innerHTML = `<div class="x-wrap"><h1 class="x-h">🏆 Brain Battle</h1><p class="x-sub">Practise alone, or create a room and compete with friends.</p><div class="qb">${L}</div></div>`; bindLobby(); return; }
    let body = '';
    if (phase === 'q' || phase === 'r'){
      const cnt = Object.keys(answers[cur.i] || {}).length;
      body = `<div style="display:flex;justify-content:space-between;font-weight:700"><span>Question ${cur.i + 1}/${cur.n}</span><span>${cnt} answered</span></div>${phase === 'q' ? '<div class="qb-t" id="qbT"><b></b></div>' : ''}<div class="qb-q">${E(cur.q)}</div>
      <div class="qb-opts">${cur.o.map((t, i) => { let c = ''; if (phase === 'r') c = i === reveal.a ? 'ok' : (i === myChoice ? 'no' : ''); else if (i === myChoice) c = 'sel'; return `<button class="qb-o ${c}" data-o="${i}" ${(myChoice !== null || phase === 'r') ? 'disabled' : ''}>${'ABCD'[i]}. ${E(t)}</button>`; }).join('')}</div>
      <div class="x-btns" style="justify-content:center"><button class="btn btn-ghost-light btn-sm" id="qSolve">✏️ Solve on board</button></div>
      ${phase === 'r' ? `<p style="text-align:center;font-weight:800">${marks[uid]?.[cur.i] ? '✅ Correct!' : (myChoice === null ? '⏰ Time is up' : '❌ Wrong answer')}</p>` : ''}`;
    } else body = board();
    el.innerHTML = `<div class="x-wrap"><div class="qb">${body}</div></div>`;
    el.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { if (myChoice !== null || phase !== 'q') return; myChoice = +b.dataset.o; send({ t:'ans', i:cur.i, u:uid, n:myName, c:myChoice, ms:Date.now() - t0 }); });
    $('#qSolve', el)?.addEventListener('click', () => openBoard({ question: cur.q + '   ' + cur.o.map((t, i) => 'ABCD'[i] + ') ' + t).join('   ') }));
    $('#qAgain', el)?.addEventListener('click', () => { runCleanups(); mounted = null; renderExtra('quiz', OUT); });
    if (phase === 'q') tick();
  }
  function lobbyHTML(){
    if (!ch) return `<b>Choose a subject</b><select class="x-in" id="qSub">${so(QS, qSb)}</select><button class="btn btn-primary" id="qSolo" style="width:100%;justify-content:center;margin-bottom:10px">▶ Practise alone (8 questions)</button><hr style="border:0;border-top:1px solid rgba(255,255,255,.2);margin:14px 0"><b>Create a room (host)</b><input class="x-in" id="qCode" placeholder="Room code, e.g. MATH1" maxlength="10"><textarea class="x-in" id="qCustom" rows="3" placeholder="Your own questions (optional), one per line: Question | A | B | C | D | correct option number (1-4)"></textarea><div class="x-btns"><button class="btn btn-primary" id="qHost">Create room</button><button class="btn btn-ghost-light" id="qJoin">Join room</button></div>`;
    const list = Object.values(players).map(p => `<li>${E(p)}</li>`).join('');
    return `<b>Room: ${E(code)}</b><p>${Object.keys(players).length} joined:</p><ul>${list}</ul>${host ? `<button class="btn btn-primary" id="qStart">▶ Start quiz</button>` : '<p>Waiting for the host to start…</p>'}<button class="btn btn-ghost-light btn-sm" id="qLeave" style="margin-top:8px">Leave</button>`;
  }
  function bindLobby(){
    $('#qLvl', el)?.addEventListener('change', e => { qLv = e.target.value; });
    $('#qSub', el)?.addEventListener('change', e => { qSb = e.target.value; });
    $('#qSolo', el)?.addEventListener('click', () => { host = true; qs = pick(); players = { [uid]: myName }; names[uid] = myName; run(); });
    const open = isHost => {
      const c = ($('#qCode', el).value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length < 3){ C.toast('Room code must be at least 3 characters.'); return; }
      code = c; host = isHost;
      if (isHost){ const custom = parseQs($('#qCustom', el).value); qs = custom.length ? custom : pick(); }
      ch = C.supabase.channel('quiz-' + c, { config:{ broadcast:{ self:false }, presence:{ key:uid } } });
      ch.on('broadcast', { event:'m' }, ({ payload }) => handle(payload))
        .on('presence', { event:'sync' }, () => { const st = ch.presenceState(); players = {}; Object.keys(st).forEach(k => players[k] = st[k][0]?.name || 'Student'); Object.assign(names, players); if (phase === 'lobby') draw(); })
        .subscribe(async s => { if (s === 'SUBSCRIBED'){ await ch.track({ name:myName }); draw(); } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT'){ C.toast('Could not connect to the room. Please try again.'); } });
      draw();
    };
    $('#qHost', el)?.addEventListener('click', () => open(true));
    $('#qJoin', el)?.addEventListener('click', () => open(false));
    $('#qStart', el)?.addEventListener('click', () => { if (Object.keys(players).length < 1) return; run(); });
    $('#qLeave', el)?.addEventListener('click', () => { runCleanups(); mounted = null; renderExtra('quiz', OUT); });
  }
  draw();
}

/* ================= EXACT CALCULATOR (no AI, always correct) ================= */
export function tryCalc(q){
  let t = String(q).trim().toLowerCase().replace(/[=?]+$/, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/^(what is|calculate|solve)\s+/, '');
  const m = t.match(/^(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)$/);
  if (m){ const r = +m[1] * +m[2] / 100; return `${m[1]}% of ${m[2]} = ${+r.toFixed(8)}`; }
  if (!/^[\d\s+\-*/^().]+$/.test(t) || !/\d\s*[-+*/^]/.test(t) || t.length > 80) return null;
  const tok = t.match(/\d+(?:\.\d+)?|[-+*/^()]/g) || []; let p = 0, bad = false;
  const peek = () => tok[p], next = () => tok[p++];
  function prim(){ const x = next(); if (x === '('){ const v = add(); if (next() !== ')') bad = true; return v; } if (x === '-') return -prim(); if (x === undefined || isNaN(+x)){ bad = true; return 0; } return +x; }
  function pow(){ const b = prim(); if (peek() === '^'){ next(); return Math.pow(b, pow()); } return b; }
  function mul(){ let v = pow(); while (peek() === '*' || peek() === '/'){ const o = next(), r = pow(); if (o === '/' && r === 0) bad = true; v = o === '*' ? v * r : v / r; } return v; }
  function add(){ let v = mul(); while (peek() === '+' || peek() === '-'){ const o = next(), r = mul(); v = o === '+' ? v + r : v - r; } return v; }
  const v = add(); if (bad || p !== tok.length || !isFinite(v)) return null;
  return `${t.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ')} = ${+v.toFixed(8)}`;
}

async function aiHeaders(){
  const { data } = await C.supabase.auth.getSession();
  if (!data.session) throw new Error('Log in to use the AI teacher.');
  return { 'Content-Type':'application/json', Authorization:'Bearer ' + data.session.access_token };
}
export async function askAI({ bot, subject, chapter, calc, messages, said }){
  // Hindi (Devanagari) mein likha to Hindi jawab, English ya Hinglish mein to English
  const last = messages[messages.length - 1];
  const lang = /[\u0900-\u097F]/.test(said || last.content) ? 'Reply only in Hindi, in Devanagari script.' : 'Reply only in English, even if the message is in Hinglish.';
  messages = [...messages.slice(0, -1), { ...last, content: `(${lang})\n${last.content}` }];
  const endpoint = cfg.AI_ENDPOINT; if (!endpoint) throw new Error('The AI teacher is not set up yet (AI_ENDPOINT in config.js).');
  const r = await fetch(endpoint, { method:'POST', headers:await aiHeaders(), body:JSON.stringify({ bot, subject, chapter, calc, messages }) }).catch(() => { throw new Error('Could not reach the AI server. Please try again later.'); });
  const d = await r.json().catch(() => ({})); if (!r.ok || !d.reply) throw new Error(d.error || 'The teacher could not answer right now.');
  return d.reply;
}

/* ================= SUPPORT (students write, hosts reply) ================= */
async function renderSupport(el){
  const sb = C.supabase, me = C.state.session?.user?.id, admin = C.state.profile?.role === 'admin';
  const st = { rows:[], names:{}, f:'open', err:'' };
  async function load(){
    const { data, error } = await sb.from('support_tickets').select('*').order('created_at', { ascending:false }).limit(100);
    if (error){ st.err = /does not exist|schema cache/i.test(error.message) ? 'Support is not set up yet. The host must run support.sql in Supabase.' : error.message; st.rows = []; return; }
    st.err = ''; st.rows = data || [];
    const ids = [...new Set(st.rows.map(r => r.user_id))];
    if (admin && ids.length){ const { data:p } = await sb.from('profiles').select('id,name,username').in('id', ids); (p || []).forEach(x => { st.names[x.id] = x.name || x.username || 'Student'; }); }
  }
  const inp = 'width:100%;border:2px solid var(--hair-strong);border-radius:12px;padding:10px;font:inherit;background:var(--paper-raised);color:var(--ink);margin-bottom:8px';
  const draw = () => {
    const rows = admin ? st.rows.filter(r => st.f === 'all' || r.status !== 'solved') : st.rows.filter(r => r.user_id === me);
    el.innerHTML = `<div class="x-wrap"><h1 class="x-h">💬 Support</h1><p class="x-sub">${admin ? 'Host inbox: every student message arrives here.' : 'Have a problem, want to report something, or talk to the host? Write here.'}</p>
    ${cfg.SUPPORT_EMAIL ? `<p class="x-sub" style="margin-top:-8px">Prefer email? Write to <a href="mailto:${E(cfg.SUPPORT_EMAIL)}?subject=${encodeURIComponent('The Extreme Notebook: need help')}" style="color:var(--indigo);font-weight:700">${E(cfg.SUPPORT_EMAIL)}</a></p>` : ''}
    ${st.err ? `<div class="x-box pl-imp" style="margin-bottom:12px">${E(st.err)}</div>` : ''}
    ${admin ? `<div class="x-btns"><button class="btn btn-sm ${st.f === 'open' ? 'btn-primary' : 'btn-secondary'}" data-f="open">Open</button><button class="btn btn-sm ${st.f === 'all' ? 'btn-primary' : 'btn-secondary'}" data-f="all">All</button></div>`
    : `<div class="x-box pl-note" style="margin-bottom:14px"><h3>New message</h3><select id="spT" style="${inp}"><option>Problem with the site</option><option>Report a person</option><option>I want to talk to the host</option><option>Feedback or idea</option></select><textarea id="spM" maxlength="1500" style="${inp};min-height:90px" placeholder="Write your message..."></textarea><button class="btn btn-primary" id="spSend">Send</button></div>`}
    <div style="display:grid;gap:12px">${rows.map(r => `<div class="x-box pl-todo" style="text-align:left"><div style="font-size:12.5px;opacity:.75">${admin ? '<b>' + E(st.names[r.user_id] || 'Student') + '</b> · ' : ''}${E(r.topic)} · ${E(when(r.created_at))} · <b>${E(r.status)}</b></div><p style="margin:6px 0;white-space:pre-wrap">${E(r.message)}</p>
      ${r.admin_reply ? `<div style="background:#fff8;border-radius:10px;padding:8px;margin-top:6px"><b>Host reply:</b><br>${E(r.admin_reply).replace(/\n/g, '<br>')}</div>` : ''}
      ${admin ? `<textarea data-rt="${r.id}" style="${inp};margin-top:8px;min-height:60px" placeholder="Write a reply...">${E(r.admin_reply || '')}</textarea><div class="x-btns"><button class="btn btn-primary btn-sm" data-rs="${r.id}">Send reply</button><button class="btn btn-secondary btn-sm" data-sv="${r.id}">Mark solved</button></div>` : ''}</div>`).join('') || '<p class="x-sub">Nothing here yet.</p>'}</div></div>`;
    el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { st.f = b.dataset.f; draw(); });
    $('#spSend', el)?.addEventListener('click', async () => {
      const m = $('#spM', el).value.trim(); if (!m){ C.toast('Please write a message first.'); return; }
      const { error } = await sb.from('support_tickets').insert({ user_id:me, topic:$('#spT', el).value, message:m.slice(0, 1500) });
      if (error){ C.toast('Could not send: ' + error.message); return; } C.toast('Sent! The host will reply here.'); await load(); draw();
    });
    el.querySelectorAll('[data-rs]').forEach(b => b.onclick = async () => {
      const t = $(`[data-rt="${b.dataset.rs}"]`, el).value.trim(); if (!t) return;
      const { error } = await sb.from('support_tickets').update({ admin_reply:t.slice(0, 1500), status:'answered', replied_by:me, replied_at:new Date().toISOString() }).eq('id', b.dataset.rs);
      if (error){ C.toast(error.message); return; } C.toast('Reply sent.'); await load(); draw();
    });
    el.querySelectorAll('[data-sv]').forEach(b => b.onclick = async () => {
      const { error } = await sb.from('support_tickets').update({ status:'solved' }).eq('id', b.dataset.sv);
      if (error){ C.toast(error.message); return; } await load(); draw();
    });
  };
  const when = t => new Date(t).toLocaleString();
  el.innerHTML = '<div class="x-wrap"><p class="x-sub">Loading…</p></div>'; await load(); if (mounted === 'support') draw();
}

/* ================= AI CLASSROOM (old page, no longer in the menu) ================= */
export const LEVELS = [['junior','Class 6–8'],['middle','Class 9–10'],['senior','Class 11–12'],['exam','SSC / Competitive']];
export const TEACHERS = [
  { id:'maths', n:'Aryabhatta Sir', s:'Maths', e:'➗' }, { id:'science', n:'Marie Ma\'am', s:'Science', e:'🔬' },
  { id:'english', n:'Shakespeare Sir', s:'English', e:'📖' }, { id:'hindi', n:'Premchand Sir', s:'Hindi', e:'✍️' },
  { id:'sst', n:'Ahilya Ma\'am', s:'Social Science', e:'🌏' }, { id:'gk', n:'Kalam Sir', s:'GK & Reasoning', e:'🧠' }];
function renderClassroom(el){
  const hist = {}; let tid = 'maths', busy = false; let lvl = (() => { try{ return localStorage.getItem('ten_lvl'); }catch(e){ return null; } })() || 'middle';
  const fmt = t => E(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  const draw = () => {
    const T = TEACHERS.find(t => t.id === tid), h = hist[tid] = hist[tid] || [], last = [...h].reverse().find(m => m.role === 'assistant');
    el.innerHTML = `<div class="x-wrap"><h1 class="x-h">🤖 AI Classroom</h1><p class="x-sub">An AI teacher for every subject. Ask a question and they will explain it on the board.</p>
    <div class="cl-chips">${TEACHERS.map(t => `<button class="cl-chip ${t.id === tid ? 'on' : ''}" data-t="${t.id}">${t.e} ${E(t.n)} (${E(t.s)})</button>`).join('')}</div>
    <div class="cl-chips">${LEVELS.map(l => `<button class="cl-chip ${l[0] === lvl ? 'on' : ''}" data-l="${l[0]}">${l[1]}</button>`).join('')}</div>
    <div class="cl-board" id="clB">${busy ? `${E(T.n)} is writing…` : last ? fmt(last.content) : `${T.e} Hello! I am ${E(T.n)}, your ${E(T.s)} teacher.<br>Type your question below.`}</div>
    <div class="cl-chat"><textarea id="clIn" rows="2" placeholder="Ask a ${E(T.s)} question…"></textarea><button class="btn btn-primary" id="clGo" ${busy ? 'disabled' : ''}>Ask</button></div>
    <p class="cl-note">AI can make mistakes. Check important answers with your textbook or teacher. Plain calculations are computed exactly by the calculator.</p>
    <div class="x-btns"><button class="btn btn-secondary btn-sm" id="clBoard">✏️ Solve on board</button></div></div>`;
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tid = b.dataset.t; draw(); });
    el.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { lvl = b.dataset.l; try{ localStorage.setItem('ten_lvl', lvl); }catch(e){} draw(); });
    $('#clGo', el).onclick = ask; $('#clIn', el).onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); ask(); } };
    $('#clBoard', el).onclick = () => { const q = [...h].reverse().find(m => m.role === 'user'); openBoard({ question: q ? q.content : '' }); };
  };
  async function ask(){
    const inp = $('#clIn', el), q = inp.value.trim().slice(0, 1500); if (!q || busy) return;
    const endpoint = cfg.AI_ENDPOINT; const h = hist[tid]; const mine = tid;
    const calc = tryCalc(q);
    if (!endpoint && calc){ h.push({ role:'user', content:q }, { role:'assistant', content:'🧮 Exact result: ' + calc }); draw(); return; }
    if (!endpoint){ C.toast('The AI teacher is not set up yet. Add AI_ENDPOINT in config.js.'); return; }
    h.push({ role:'user', content:q }); busy = true; draw();
    try{
      const r = await fetch(endpoint, { method:'POST', headers:await aiHeaders(), body:JSON.stringify({ teacher:mine, level:lvl, calc, messages:h.slice(-10) }) });
      const d = await r.json(); if (!r.ok || !d.reply) throw new Error(d.error || 'The teacher could not answer right now.');
      hist[mine].push({ role:'assistant', content:(calc ? '🧮 Exact result: ' + calc + '\n\n' : '') + d.reply });
    }catch(e){ h.pop(); C.toast(e.message || 'Something went wrong. Please try again.'); }
    busy = false; if (mounted === 'classroom') draw();
  }
  draw();
}
