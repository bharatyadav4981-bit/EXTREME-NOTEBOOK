import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, PAYMENT_LINK } from './config.js';
import * as CFG from './config.js';
import { initExtras, renderExtra, extraCleanup, decorateHome, EXTRA_VIEWS, askAI, tryCalc } from './extras.js';
import { initStudy, openCoach, makeCards, addCard, addRevisionBanner, focusTimer, addVoiceTyping } from './study.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const configured = !SUPABASE_URL.includes('YOUR-PROJECT');

// SECURITY/RELIABILITY (#9): centralized helper so every important mutation
// checks the client exists and actually inspects { data, error } instead of
// assuming success. Wrap any Supabase call with this and it throws a clear,
// user-facing error instead of quietly doing nothing or crashing later with
// a confusing "cannot read property of undefined".
function assertSupabase(result, fallbackMessage){
  if (!supabase) throw new Error('Not connected to the database — refresh the page and try again.');
  if (result && result.error) throw new Error(result.error.message || fallbackMessage || 'That action failed.');
  return result?.data;
}

/* ============ ICONS ============ */
const ICONS = {
  home:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5 12 3l9 6.5"/><path d="M5 10v10h14V10"/></svg>',
  study:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.5C10.5 5 8 4.3 4.5 4.5v13c3.5-.2 6 .5 7.5 2 1.5-1.5 4-2.2 7.5-2v-13C16 4.3 13.5 5 12 6.5Z"/><path d="M12 6.5v13"/></svg>',
  notes:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h7M9 16h7M9 8.5h3"/></svg>',
  doubts:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17h.01"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.9.4-1.5 1-1.5 2.2"/><circle cx="12" cy="12" r="9.5"/></svg>',
  live:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v11H8l-4 4z"/></svg>',
  lock:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/></svg>',
  bookmark:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
  dashboard:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
  profile:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6"/></svg>',
  admin:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/></svg>',
  bell:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6Z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  sun:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M4.2 4.2l1.5 1.5M18.3 18.3l1.5 1.5M2.5 12h2M19.5 12h2M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5"/></svg>',
  moon:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/></svg>',
  star:'<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2.5l2.9 6.3 6.9.7-5.2 4.7 1.5 6.8L12 17.6l-6.1 3.4 1.5-6.8-5.2-4.7 6.9-.7z"/></svg>',
  starBig:'<svg width="42" height="42" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2.5l2.9 6.3 6.9.7-5.2 4.7 1.5 6.8L12 17.6l-6.1 3.4 1.5-6.8-5.2-4.7 6.9-.7z"/></svg>',
  back:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  send:'<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M3 11.5 21 3l-6 18-4-7.5-8-2z"/></svg>',
  stop:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  search:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  chev:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  heart:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7-4.4-9.5-8.8C1 8 2.5 4.5 6 4c2-.3 4 1 6 3.5C14 5 16 3.7 18 4c3.5.5 5 4 3.5 7.2C19 15.6 12 20 12 20Z"/></svg>',
  reply:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 10 4 15l5 5"/><path d="M4 15h10a6 6 0 0 0 6-6V6"/></svg>',
  flag:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3v18"/><path d="M5 4h13l-3 4 3 4H5"/></svg>',
  plus:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  logo:'<svg width="28" height="28" viewBox="0 0 40 40" fill="none"><rect x="6" y="4" width="24" height="32" rx="4" fill="var(--indigo)"/><rect x="6" y="4" width="24" height="32" rx="4" stroke="var(--amber)" stroke-width="1.4"/><path d="M12 4v32" stroke="rgba(232,152,31,0.7)" stroke-width="1.6"/><path d="M17 13h9M17 19h9M17 25h6" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/><path d="M30 8 34 4v6l-4 2Z" fill="var(--amber)"/></svg>',
  crown:'<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M3 8l4 3 5-6 5 6 4-3-2 11H5z"/></svg>',
  plane:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4 3 11.2l6.5 2.3M21 4l-3.5 16-8-6.5M21 4 9.5 13.5"/></svg>',
  clipboard:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="12" height="16" rx="2"/><path d="M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1"/><path d="m9 12 2 2 4-4"/></svg>',
  timer:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/></svg>',
  rooms:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6"/><circle cx="18" cy="9" r="2.3"/><path d="M15.5 14c2.8.3 5 2.3 5 5.5"/></svg>',
  music:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
  x:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  palette:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.4-.3-.4-.5-.9-.5-1.4 0-1.1.9-2 2-2h2.3A4.2 4.2 0 0 0 21.5 11 9.9 9.9 0 0 0 12 2Z"/><circle cx="7.5" cy="10.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="16.5" cy="10.5" r="1.2" fill="currentColor" stroke="none"/></svg>',
  debate:'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 10h.01M12 10h.01M16 10h.01"/><path d="M4 6h16v9H9l-4 4v-4H4z"/></svg>',
  teacher:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c0 1.5 2.5 3 6 3s6-1.5 6-3v-5"/></svg>',
  hand:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11 11V4a1.5 1.5 0 0 1 3 0v7"/><path d="M14 11V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M17 8.5a1.5 1.5 0 0 1 3 0V14c0 4-2.5 7-7 7s-6-2-7.5-4.5L4 13c-.7-1 .3-2.3 1.5-1.8L8 12"/></svg>',
  medal:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="15" r="6"/><path d="m9 10-3-7M15 10l3-7M9 3h6"/></svg>',
  poll:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M12 20V4M20 20v-7"/></svg>',
};
// har icon ko naam wali class, taaki CSS se rang aur animation mile
for (const k in ICONS) ICONS[k] = ICONS[k].replace('<svg', `<svg class="ic ic-${k}"`);

function esc(s){ return String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function initialsOf(name){ return (name||'?').trim().split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase(); }
function avatarInner(p){
  if (p?.avatar_url) return `<img src="${esc(p.avatar_url)}" alt="" style="width:100%;height:100%;object-fit:cover;">`;
  return initialsOf(p?.name || p?.username);
}
function roleBadge(p){
  if (p?.role === 'admin') return ` <span title="Host" style="color:var(--amber);font-weight:700;">✦</span>`;
  if (p?.role === 'premium') return ` <span title="Premium" style="color:var(--amber);font-weight:700;">✧</span>`;
  return '';
}
// Resize images before upload — this is the main "speed" fix: raw phone photos can be
// 5-10MB, which makes every avatar across the app slow to load. We shrink to a small,
// fast-loading JPEG on the user's device before it ever reaches storage.
function resizeImage(file, maxSize = 480, quality = 0.82){
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = e => { img.src = e.target.result; };
    reader.onerror = reject;
    img.onload = () => {
      let { width, height } = img;
      if (width > height && width > maxSize){ height = Math.round(height * (maxSize / width)); width = maxSize; }
      else if (height > maxSize){ width = Math.round(width * (maxSize / height)); height = maxSize; }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not process image')), 'image/jpeg', quality);
    };
    img.onerror = reject;
    reader.readAsDataURL(file);
  });
}
async function uploadAvatar(file){
  const blob = await resizeImage(file);
  const path = `avatars/${state.session.user.id}-${Date.now()}.jpg`;
  const { error } = await supabase.storage.from('attachments').upload(path, blob, { upsert:true, cacheControl:'3600', contentType:'image/jpeg' });
  if (error) throw error;
  const { data } = supabase.storage.from('attachments').getPublicUrl(path);
  return data.publicUrl;
}
function fmtTime(ts){ const d = new Date(ts); return d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}); }
function fmtRelative(ts){
  const s = (Date.now() - new Date(ts).getTime())/1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s/60)+' min ago';
  if (s < 86400) return Math.floor(s/3600)+' hr ago';
  return Math.floor(s/86400)+' d ago';
}
function fmtDateDivider(ts){
  const d = new Date(ts), today = new Date();
  const yest = new Date(); yest.setDate(today.getDate()-1);
  const sameDay = (a,b)=>a.toDateString()===b.toDateString();
  if (sameDay(d,today)) return 'Today';
  if (sameDay(d,yest)) return 'Yesterday';
  return d.toLocaleDateString([], { day:'numeric', month:'short', year: d.getFullYear()!==today.getFullYear() ? 'numeric' : undefined });
}
// Shared renderer for live chat + study room chat (both carry a `profiles`
// join). Adds day dividers and a "Sending…" state for optimistic messages
// that haven't been confirmed by the server yet.
function chatBubblesHTML(messages, myId, { idKey, canDelete = false }){
  let html = '', lastDate = null;
  messages.forEach(m=>{
    const day = new Date(m.created_at).toDateString();
    if (day !== lastDate){
      html += `<div class="date-divider"><span>${fmtDateDivider(m.created_at)}</span></div>`;
      lastDate = day;
    }
    const self = !m.ai_name && m[idKey] === myId;
    const bot = m.ai_name && BUILTIN_TEACHERS.find(t => m.ai_name.split(' ')[0] === t.name.split(' ')[0]);
    const name = m.ai_name ? '🤖 ' + (bot ? bot.name : m.ai_name.replace(/\s*(AI )?Teacher$/i, '')) : m.profiles?.name || m.profiles?.username || 'Someone';
    html += `<div class="bubble-row ${self?'self':''} ${m.pending?'pending':''}">
      <div class="avatar sm" ${self?'':`data-viewprofile="${m[idKey]}" style="cursor:pointer;background:none;"`} style="${self?'background:var(--amber);color:#241C05;':'cursor:pointer;'}">${avatarInner(m.profiles)}</div>
      <div>${!self?`<p class="bubble-name" data-viewprofile="${m[idKey]}" style="cursor:pointer;">${esc(name)}${m.ai_name ? '' : roleBadge(m.profiles)}</p>`:''}<div class="bubble">${linkifyMessage(m.content)}<span class="bubble-time">${m.pending?'Sending…':fmtTime(m.created_at)}</span>${canDelete && !m.pending && !String(m.id).startsWith('temp-') ? `<button class="msg-del" data-delmsg="${esc(String(m.id))}" title="Delete message">🗑</button>` : ''}</div></div>
    </div>`;
  });
  return html;
}
// ---- Moderation: host / teacher / admin kisi bhi chat message ko delete kar sakte hain ----
async function deleteChatMessage(table, msg){
  const { data, error } = await supabase.from(table).delete().eq('id', msg.id).select('id');
  if (error) throw error;
  if (!data || !data.length) throw new Error('DELETE_BLOCKED');   // RLS ne rok diya (delete policy nahi hai)
  // Message ke saath uski uploaded photo/video bhi hata do (storage ka space bachta hai). Sirf chat ki files, kuch aur nahi.
  const re = /storage\/v1\/object\/public\/attachments\/([^\s?]+)/g, paths = []; let m;
  while ((m = re.exec(msg.content || ''))){
    const path = decodeURIComponent(m[1]);
    if (path.startsWith('chat-media/') || path.startsWith('room-files/')) paths.push(path);
  }
  if (paths.length){ try{ await supabase.storage.from('attachments').remove(paths); }catch(e){ console.error('[deleteChatMessage] storage remove failed:', e); } }
}
function bindDeleteButtons(wrap, list, table, redraw){
  wrap.querySelectorAll('[data-delmsg]').forEach(b => b.addEventListener('click', async () => {
    const msg = list.find(m => String(m.id) === b.dataset.delmsg); if (!msg) return;
    if (!confirm('Delete this message for everyone?')) return;
    try{
      await deleteChatMessage(table, msg);
      const i = list.findIndex(m => m.id === msg.id); if (i > -1) list.splice(i, 1);
      const top = wrap.scrollTop; redraw(); wrap.scrollTop = top;
    }catch(err){
      toast(err.message === 'DELETE_BLOCKED' ? 'You cannot delete this message.' : (err.message || 'Could not delete the message.'));
    }
  }));
}
function removeMessageLive(list, id, wrapId, redraw){
  const i = list.findIndex(m => m.id === id); if (i < 0) return;
  list.splice(i, 1);
  const wrap = document.getElementById(wrapId); const top = wrap ? wrap.scrollTop : 0;
  redraw(); if (wrap) wrap.scrollTop = top;
}
// Sirf apne storage ("attachments" bucket) ki image/video/audio chat mein seedha dikhti hai;
// kisi aur site ka link sirf link hi rehta hai (taaki koi bahar ka content ya tracking pixel load na ho).
const MEDIA_EXT = { img: ['jpg','jpeg','png','webp','gif'], vid: ['mp4','webm','mov','m4v'], aud: ['mp3','m4a','wav','ogg','aac'] };
function isSafeUrl(url){
  try{
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  }catch(e){ return false; }
}

function linkifyMessage(content){
  const escaped = esc(content);
  const ownPrefix = SUPABASE_URL + '/storage/v1/object/public/attachments/';
  return escaped.replace(/(https?:\/\/[^\s]+)/g, url => {
    if (!isSafeUrl(url)) return esc(url);
    const ext = url.split('?')[0].split('.').pop().toLowerCase();
    if (url.startsWith(ownPrefix)){
      if (MEDIA_EXT.img.includes(ext)) return `<a href="${url}" target="_blank" rel="noopener noreferrer"><img class="chat-media" src="${url}" loading="lazy" alt="attachment"></a>`;
      if (MEDIA_EXT.vid.includes(ext)) return `<video class="chat-media" src="${url}" controls preload="metadata" playsinline></video><a href="${url}" target="_blank" rel="noopener noreferrer" class="rd-file-link">⬇ Open video</a>`;
      if (MEDIA_EXT.aud.includes(ext)) return `<audio class="chat-audio" src="${url}" controls preload="none"></audio>`;
    }
    return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="rd-file-link">🔗 Open attachment</a>`;
  });
}
(function injectChatMediaStyles(){
  const st = document.createElement('style');
  st.textContent = '.chat-media{display:block;max-width:100%;max-height:320px;border-radius:10px;margin-top:6px;background:#000;object-fit:contain;} img.chat-media{cursor:zoom-in;} .chat-audio{display:block;width:100%;max-width:260px;margin-top:6px;} .msg-del{margin-left:8px;background:none;border:0;cursor:pointer;opacity:.5;font-size:12px;padding:0;} .msg-del:hover{opacity:1;}';
  document.head.appendChild(st);
})();
async function sha256(str){
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,'0')).join('');
}

/* ============ STATE ============ */
const state = {
  theme: localStorage.getItem('ten_theme') || 'light',
  view: 'home',
  chatTab: 'doubts',
  session: null,
  profile: null,
  subjects: [],
  subject: null,
  notes: [],
  myNotes: [],
  tests: [],
  activeTest: null,
  rooms: [],
  activeRoomId: null,
  roomMessages: [],
  roomChannel: null,
  roomAccessRequests: [],
  nowPlaying: null,
  nowPlayingChannel: null,
  noise: { ctx:null, source:null, gain:null, playing:false, type:'white' },
  call: { active:false, roomId:null, roomType:null, jitsi:null, fullscreen:false },
  roomTab: 'notes',
  whiteboard: { color:'#33E0FF', size:3, erasing:false },
  whiteboardChannel: null,
  notesChannel: null,
  tasksChannel: null,
  boardChannel: null,
  roomTasks: [],
  discussionRooms: [],
  activeDiscussionRoomId: null,
  discussionTab: 'discussion',
  discussionMessages: [],
  discussionChannel: null,
  discussionActiveTopic: null,
  discussionRounds: [],
  discussionActiveRound: null,
  discussionAnswers: [],
  discussionPolls: [],
  discussionLeaderboard: [],
  discussionHandQueue: [],
  roomMembersFull: [],
  bookmarkIds: new Set(),
  openNote: null,
  questions: [],
  liveMessages: [],
  conversations: [],
  openConvoId: null,
  threadMessages: [],
  privateHidden: false,
  privateLocked: false,
  pinInput: '',
  pinMode: null, // 'set' | 'unlock'
  stopConfirm: null,
  reports: [],
  liveChannel: null,
  threadChannel: null,
  loading: true,
};

function toast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(()=>t.classList.remove('show'), 2400);
}
function openModal(html){
  document.getElementById('modalRoot').innerHTML = `<div class="modal-overlay" id="ov">${html}</div>`;
  document.getElementById('ov').addEventListener('click', e=>{ if(e.target.id==='ov') closeModal(); });
}
function closeModal(){ document.getElementById('modalRoot').innerHTML = ''; }

/* ============ AUTH ============ */
async function refreshSession(){
  const { data } = await supabase.auth.getSession();
  state.session = data.session;
  if (state.session){
    const { data: prof } = await supabase.from('profiles').select('*').eq('id', state.session.user.id).single();
    state.profile = prof;
    state.privateHidden = prof?.settings?.private_hidden || false;
  } else {
    state.profile = null;
  }
}

async function signUp(email, password, username, name){
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: { data: { username, name } }
  });
  if (error) throw error;
  return data;
}
async function signIn(email, password){
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}
async function signOut(){
  await supabase.auth.signOut();
}
async function sendPasswordReset(email){
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.href });
  if (error) throw error;
}
async function updatePassword(newPassword){
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

/* ============ DATA LAYER ============ */
async function generateRoomCode(){
  const { data: taken } = await supabase.from('study_room_vip_codes').select('code');
  const reserved = new Set((taken||[]).map(v=>v.code));
  for (let attempt=0; attempt<8; attempt++){
    const code = String(Math.floor(100000 + Math.random()*900000));
    if (reserved.has(code)) continue;
    const { data } = await supabase.from('study_rooms').select('id').eq('room_code', code).maybeSingle();
    if (!data) return code;
  }
  return String(Date.now()).slice(-6);
}
async function fetchAvailableRoomCodes(){
  const { data } = await supabase.from('study_room_vip_codes').select('*').is('claimed_by', null).order('is_admin_reserved', { ascending:false }).order('code');
  return data || [];
}
// VIP numbers an admin has assigned to the current user (after payment) that
// aren't already in use as a room number.
async function fetchMyAssignedRoomCodes(){
  if (!state.session) return [];
  const { data: mine } = await supabase.from('study_room_vip_codes').select('*').eq('claimed_by', state.session.user.id).order('code');
  if (!mine?.length) return [];
  const { data: used } = await supabase.from('study_rooms').select('room_code').in('room_code', mine.map(c=>c.code));
  const usedSet = new Set((used||[]).map(r=>r.room_code));
  return mine.filter(c=>!usedSet.has(c.code));
}
async function createStudyRoom(name, isPremium, price, vipCode){
  const isAdmin = state.profile?.role === 'admin';
  // Admins can create a room free or VIP, however they like. Anyone else
  // creating their own room must attach a monthly price — they can still
  // invite specific friends in for free afterwards from "Manage room", but
  // a stranger joining by code has to request access (and, in effect, pay).
  const premium = isAdmin ? !!isPremium : true;
  const finalPrice = isAdmin ? (premium ? Math.max(0, Number(price) || 0) : 0) : Math.max(1, Number(price) || 0);

  let code;
  if (vipCode){
    const { data: codeRow } = await supabase.from('study_room_vip_codes').select('*').eq('code', vipCode).maybeSingle();
    if (!codeRow) throw new Error('That room number is not available');
    if (codeRow.is_admin_reserved && !isAdmin) throw new Error('That number is reserved for the host/admin');
    if (codeRow.claimed_by === state.session.user.id){
      // Already assigned to this user (by an admin after payment) — nothing to claim.
    } else if (codeRow.is_admin_reserved){
      await supabase.from('study_room_vip_codes').update({ claimed_by: state.session.user.id, claimed_at: new Date().toISOString() }).eq('code', vipCode);
    } else {
      if (codeRow.claimed_by) throw new Error('That number was just taken — pick another');
      if (!isAdmin && Number(codeRow.price) > 0){
        throw new Error(`${vipCode} is a paid VIP number (₹${codeRow.price} one-time). Once your payment is confirmed, an admin will assign it to your account and it'll show up as yours here. Until then, pick a random number.`);
      }
      const { data: claimed, error: claimErr } = await supabase.from('study_room_vip_codes')
        .update({ claimed_by: state.session.user.id, claimed_at: new Date().toISOString() })
        .eq('code', vipCode).is('claimed_by', null).select();
      if (claimErr) throw claimErr;
      if (!claimed || !claimed.length) throw new Error('That number was just taken — pick another');
    }
    code = vipCode;
  } else {
    code = await generateRoomCode();
  }

  const { data, error } = await supabase.from('study_rooms').insert({ room_code: code, name, created_by: state.session.user.id, is_premium: premium, price: finalPrice }).select().single();
  if (error) throw error;
  if (vipCode) await supabase.from('study_room_vip_codes').update({ room_id: data.id }).eq('code', vipCode);
  await supabase.from('study_room_members').insert({ room_id: data.id, user_id: state.session.user.id });
  return data;
}
async function loadMyRooms(){
  if (!state.session){ state.rooms = []; return; }
  const { data: memberships } = await supabase.from('study_room_members').select('room_id').eq('user_id', state.session.user.id);
  const ids = (memberships||[]).map(m=>m.room_id);
  if (!ids.length){ state.rooms = []; return; }
  const { data } = await supabase.from('study_rooms').select('*').in('id', ids).order('created_at', { ascending:false });
  state.rooms = data || [];
}
// Host/admin always join their own (or any) room for free. Everyone else
// needs an approved (and unexpired) access request before they can join a
// VIP room — price is monthly and is just informational here since there's
// no backend to charge a recurring amount; the host approves once payment
// is settled outside the app, and the approval carries a 30-day expiry.
async function joinRoomByCode(code){
  const { data: room } = await supabase.from('study_rooms').select('*').eq('room_code', code.trim()).maybeSingle();
  if (!room) throw new Error('No room found with that code');
  const isAdmin = state.profile.role === 'admin';
  const isHost = room.created_by === state.session.user.id;
  if (!isAdmin && !isHost){
    const { data: ban } = await supabase.from('study_room_bans').select('*').eq('room_id', room.id).eq('user_id', state.session.user.id).maybeSingle();
    if (ban) throw new Error('You were removed from this room by the host and can no longer rejoin.');
    if (room.locked) throw new Error('This room is locked by the host right now — ask them to open it.');
  }
  if (room.is_premium && !isAdmin && !isHost){
    const { data: access } = await supabase.from('study_room_access_requests').select('*').eq('room_id', room.id).eq('user_id', state.session.user.id).maybeSingle();
    if (access?.status === 'pending'){
      const err = new Error('Your access request is still waiting on the host.');
      err.pending = true;
      throw err;
    }
    const expired = access?.expires_at && new Date(access.expires_at) < new Date();
    if (access?.status !== 'approved' || expired){
      const err = new Error(`This is a VIP room${room.price>0?` (₹${room.price}/month)`:''}. ${expired ? 'Your subscription has expired — ask the host to renew you.' : 'Ask the host to approve your access.'}`);
      err.needsAccess = true;
      err.room = room;
      throw err;
    }
  }
  const { error } = await supabase.from('study_room_members').upsert({ room_id: room.id, user_id: state.session.user.id });
  if (error) throw error;
  return room;
}
async function requestRoomAccess(roomId){
  const { error } = await supabase.from('study_room_access_requests').upsert({ room_id: roomId, user_id: state.session.user.id, status:'pending', resolved_at: null }, { onConflict:'room_id,user_id' });
  if (error) throw error;
}
async function loadRoomAccessRequests(roomId){
  const { data } = await supabase.from('study_room_access_requests').select('*, profiles(username,name,avatar_url)').eq('room_id', roomId).eq('status','pending').order('created_at', { ascending:true });
  state.roomAccessRequests = data || [];
}
// NOTE (#1): despite the old name, this reads subscription/approval status
// from study_room_access_requests — it is NOT the actual member list. The
// real, current member list always comes from loadAllRoomMembers(), which
// reads study_room_members. This is only used to show subscription expiry
// ("Xd left" / "Renew") in the Manage Room modal.
async function loadRoomSubscriptions(roomId){
  const { data } = await supabase.from('study_room_access_requests').select('*, profiles(username,name,avatar_url)').eq('room_id', roomId).eq('status','approved').order('resolved_at', { ascending:false });
  return data || [];
}
async function resolveRoomAccessRequest(request, approve){
  const expiresAt = approve ? new Date(Date.now() + 30*24*60*60*1000).toISOString() : null;
  assertSupabase(await supabase.from('study_room_access_requests').update({ status: approve?'approved':'rejected', resolved_at: new Date().toISOString(), expires_at: expiresAt }).eq('id', request.id), 'Could not update that request');
  if (approve){
    assertSupabase(await supabase.from('study_room_members').upsert({ room_id: request.room_id, user_id: request.user_id }), 'Could not add them to the room');
  }
}
async function renewRoomAccess(requestId){
  assertSupabase(await supabase.from('study_room_access_requests').update({ expires_at: new Date(Date.now() + 30*24*60*60*1000).toISOString() }).eq('id', requestId), 'Could not renew access');
}
async function updateRoomSettings(roomId, { isPremium, price, pinnedMessage }){
  assertSupabase(await supabase.from('study_rooms').update({ is_premium: !!isPremium, price: isPremium ? Math.max(0, Number(price)||0) : 0, pinned_message: pinnedMessage || null }).eq('id', roomId), 'Only admins can set a price');
}

/* ---- Member management: co-host, remove, block, lock room ---- */
async function loadAllRoomMembers(roomId){
  const { data } = await supabase.from('study_room_members').select('*, profiles(username,name,avatar_url,role)').eq('room_id', roomId).order('joined_at');
  return data || [];
}
async function setCoHost(roomId, userId, value){
  const data = assertSupabase(await supabase.from('study_room_members').update({ co_host: value }).eq('room_id', roomId).eq('user_id', userId).select(), 'Could not update co-host');
  // With row-level security on, a blocked update returns no error and no
  // rows — which is exactly the silent failure this used to have. Surface
  // it instead of pretending it worked.
  if (!data || !data.length) throw new Error('Could not update co-host — make sure the latest schema.sql has been run (co-host RLS policy).');
}
async function removeMember(roomId, userId){
  assertSupabase(await supabase.from('study_room_members').delete().eq('room_id', roomId).eq('user_id', userId), 'Could not remove that member');
}
async function banMember(roomId, userId){
  // upsert instead of insert: banning someone already on the ban list (e.g.
  // clicking twice, or a stale UI) must not throw a duplicate-key error.
  assertSupabase(await supabase.from('study_room_bans').upsert({ room_id: roomId, user_id: userId }), 'Could not block that member');
  await removeMember(roomId, userId);
}
async function unbanMember(roomId, userId){
  assertSupabase(await supabase.from('study_room_bans').delete().eq('room_id', roomId).eq('user_id', userId), 'Could not unblock that member');
}
// Fire-and-forget notification helper — failing to notify someone should
// never block the actual action (appointing a teacher, scoring an answer,
// etc.), so callers just call this without awaiting/catching it themselves.
async function createNotification(userId, type, content){
  try{
    await supabase.from('notifications').insert({ user_id: userId, created_by: state.session.user.id, type, content });
  }catch(e){ console.error('[notify] failed to create notification:', e); }
}
async function loadRoomBans(roomId){
  const { data } = await supabase.from('study_room_bans').select('*, profiles(username,name,avatar_url)').eq('room_id', roomId).order('banned_at', { ascending:false });
  return data || [];
}
async function toggleRoomLock(roomId, locked){
  assertSupabase(await supabase.from('study_rooms').update({ locked }).eq('id', roomId), 'Could not update the room lock');
}

/* ---- Voice room: audio-only, peer-to-peer (WebRTC) + hand raise ----
   Study room aur Discussion room dono isi ka use karte hain (startCall / endCall / renderCallStrip).
   - Koi paid server nahi: awaaz seedha bacchon ke browsers ke beech jaati hai (WebRTC mesh).
   - Signaling + "who is in the room / raised hands" Supabase Realtime channel se (koi table nahi chahiye).
   - Host / Teacher / Admin seedhe bolte hain. Baaki sab listener hote hain, hand raise karte hain,
     host "Allow" dabata hai to wo speaker ban jaata hai. Max 6 speakers ek saath.
   - Agar room mein koi host/teacher maujood nahi hai to hand raise karte hi seat khali hone par bolne milta hai. */
const VOICE_MAX_SPEAKERS = 6;
const VOICE_STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
let voice = null;        // chalta hua voice session (null = voice mein nahi ho)
let voicePanel = null;   // { el, room, roomType } — jo panel abhi screen par hai
let voiceStylesDone = false;

function voiceIce(){
  // Optional: config.js mein  export const TURN_SERVERS = [{ urls:'turn:...', username:'..', credential:'..' }];
  const extra = Array.isArray(CFG.TURN_SERVERS) ? CFG.TURN_SERVERS : [];
  return { iceServers: [...VOICE_STUN, ...extra] };
}
function voiceRoomOf(){ return voice?.room || voicePanel?.room || null; }
function voiceIsHostUid(uid){
  const r = voiceRoomOf(); if (!uid || !r) return false;
  if (uid === r.created_by || uid === r.host_id || uid === r.teacher_id) return true;
  if (voice && uid === voice.myId) return state.profile?.role === 'admin';
  return !!voice?.peers.get(uid)?.admin;
}
function voiceRoleLabel(uid){
  const r = voiceRoomOf();
  if (r && uid === r.teacher_id) return 'Teacher';
  return 'Host';
}
function voiceMyPresence(){
  const p = state.profile || {};
  return { uid: voice.myId, name: p.name || p.username || 'Student', avatar_url: p.avatar_url || null,
    speaker: voice.speaker, hand: voice.hand, muted: voice.muted, admin: p.role === 'admin', spot: voice.spot || null };
}
async function voiceTrack(){
  if (!voice) return;
  try{ await voice.channel.track(voiceMyPresence()); }catch(e){ console.warn('[voice] presence update failed', e); }
}
function voiceSpeakerCount(v){ return [...v.peers.values()].filter(p => p.speaker).length; }
function voiceAudioBin(){
  let b = document.getElementById('voiceAudioBin');
  if (!b){ b = document.createElement('div'); b.id = 'voiceAudioBin'; b.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;overflow:hidden;'; document.body.appendChild(b); }
  return b;
}
function voiceDbHand(v, raised){
  // Discussion room mein teacher ki purani "hand queue" bhi sync rahe
  if (v.roomType !== 'discussion') return;
  try{ toggleRaiseHand(v.roomId, raised).catch(e=>{ console.error('[voiceDbHand] toggleRaiseHand failed:', e); }); }catch(e){ console.error('[voiceDbHand] toggleRaiseHand failed:', e); }
}

/* ---------- presence / signaling ---------- */
function voiceOnSync(v){
  if (voice !== v) return;
  const st = v.channel.presenceState();
  const next = new Map();
  for (const [key, metas] of Object.entries(st)){
    const m = metas[metas.length - 1]; if (!m) continue;
    next.set(m.uid || key, m);
  }
  if (voiceIsHostUid(v.myId)){
    next.forEach((m, uid) => {
      if (uid !== v.myId && m.hand && !m.speaker && !v.peers.get(uid)?.hand) toast('✋ ' + (m.name || 'Someone') + ' raised a hand');
    });
  }
  v.peers = next;
  voiceSyncConnections(v);
  voiceNotify();
}
function voiceSend(v, to, kind, data){
  try{ v.channel.send({ type: 'broadcast', event: 'sig', payload: { from: v.myId, to, kind, data } }); }catch(e){ console.error('[voiceSend] broadcast sig failed:', e); }
}
function voiceCtl(v, to, type, extra = {}){
  try{ v.channel.send({ type: 'broadcast', event: 'ctl', payload: { from: v.myId, to, type, ...extra } }); }catch(e){ console.error('[voiceCtl] broadcast ctl failed:', e); }
}

/* ---------- peer connections (mesh) ---------- */
function voiceWantPeer(v, uid){
  if (uid === v.myId) return false;
  const p = v.peers.get(uid); if (!p) return false;
  return v.speaker || !!p.speaker;   // listener-listener ke beech connection nahi banta
}
function voiceSyncConnections(v){
  let later = false;
  for (const [uid, e] of [...v.pcs]){
    if (voiceWantPeer(v, uid)) continue;
    if (Date.now() - e.born < 5000){ later = true; continue; }  // presence abhi sync ho rahi ho sakti hai
    voiceClosePc(v, uid);
  }
  if (later) setTimeout(() => { if (voice === v) voiceSyncConnections(v); }, 5200);
  v.peers.forEach((p, uid) => {
    if (!voiceWantPeer(v, uid) || v.pcs.has(uid)) return;
    if (v.myId < uid) voiceCall(v, uid);   // chhota id offer banata hai, doosra answer deta hai
  });
}
document.addEventListener('pointerdown', () => document.querySelectorAll('audio').forEach(a => { if (a.srcObject && a.paused) a.play().catch(()=>{}); }));
function voiceMakePc(v, uid){
  const pc = new RTCPeerConnection(voiceIce());
  const entry = { pc, tr: null, pending: [], audio: null, born: Date.now() };
  v.pcs.set(uid, entry);
  pc.onicecandidate = e => { if (e.candidate) voiceSend(v, uid, 'cand', e.candidate.toJSON ? e.candidate.toJSON() : e.candidate); };
  pc.ontrack = e => {
    const stream = e.streams[0] || new MediaStream([e.track]);
    if (!entry.audio){
      entry.audio = document.createElement('audio');
      entry.audio.autoplay = true; entry.audio.playsInline = true;
      voiceAudioBin().appendChild(entry.audio);
    }
    entry.audio.srcObject = stream;
    entry.audio.play?.().catch(()=>{});
    voiceWatchLevel(v, uid, stream);
  };
  pc.onconnectionstatechange = () => {
    if (voice !== v || v.pcs.get(uid) !== entry) return;
    if (pc.connectionState === 'failed'){
      voiceClosePc(v, uid);
      setTimeout(() => { if (voice === v) voiceSyncConnections(v); }, 1500);
    }
  };
  return entry;
}
async function voiceCall(v, uid){
  const entry = voiceMakePc(v, uid);
  try{
    entry.tr = entry.pc.addTransceiver('audio', { direction: 'sendrecv' });
    if (v.localTrack) await entry.tr.sender.replaceTrack(v.localTrack);
    const offer = await entry.pc.createOffer();
    await entry.pc.setLocalDescription(offer);
    voiceSend(v, uid, 'offer', { type: offer.type, sdp: offer.sdp });
  }catch(err){ console.warn('[voice] offer failed', err); voiceClosePc(v, uid); }
}
async function voiceFlush(v, uid){
  const e = v.pcs.get(uid); if (!e) return;
  const list = [...e.pending, ...(v.early[uid] || [])];
  e.pending = []; delete v.early[uid];
  for (const c of list){ try{ await e.pc.addIceCandidate(c); }catch(_){ console.warn('[voiceFlush] addIceCandidate failed'); } }
}
async function voiceOnSig(v, m){
  if (voice !== v || !m || m.to !== v.myId) return;
  const from = m.from;
  try{
    if (m.kind === 'offer'){
      voiceClosePc(v, from);
      const entry = voiceMakePc(v, from);
      await entry.pc.setRemoteDescription(m.data);
      entry.tr = entry.pc.getTransceivers()[0];
      entry.tr.direction = 'sendrecv';
      if (v.localTrack) await entry.tr.sender.replaceTrack(v.localTrack);
      const answer = await entry.pc.createAnswer();
      await entry.pc.setLocalDescription(answer);
      voiceSend(v, from, 'answer', { type: answer.type, sdp: answer.sdp });
      await voiceFlush(v, from);
    } else if (m.kind === 'answer'){
      const e = v.pcs.get(from); if (!e) return;
      await e.pc.setRemoteDescription(m.data);
      await voiceFlush(v, from);
    } else if (m.kind === 'cand'){
      const e = v.pcs.get(from);
      if (e && e.pc.remoteDescription) await e.pc.addIceCandidate(m.data).catch(()=>{});
      else if (e) e.pending.push(m.data);
      else (v.early[from] = v.early[from] || []).push(m.data);
    }
  }catch(err){ console.warn('[voice] signal failed', err); }
}
function voiceClosePc(v, uid){
  const e = v.pcs.get(uid); if (!e) return;
  v.pcs.delete(uid);
  try{ e.pc.ontrack = e.pc.onicecandidate = e.pc.onconnectionstatechange = null; e.pc.close(); }catch(_){}
  if (e.audio){ try{ e.audio.srcObject = null; e.audio.remove(); }catch(_){} }
  v.levels.delete(uid);
}

/* ---------- "kaun bol raha hai" ring ---------- */
function voiceWatchLevel(v, uid, stream){
  try{
    if (!v.actx) v.actx = new (window.AudioContext || window.webkitAudioContext)();
    v.actx.resume?.();
    const src = v.actx.createMediaStreamSource(stream);
    const an = v.actx.createAnalyser(); an.fftSize = 512;
    src.connect(an);
    v.levels.set(uid, { an, buf: new Uint8Array(an.fftSize) });
  }catch(e){}
}
function voiceLevelTick(v){
  const tm = document.getElementById('vcSpotTimer');
  if (tm){
    const end = +tm.dataset.end || 0;
    if (!end) tm.textContent = '';
    else { const left = Math.max(0, Math.round((end - Date.now()) / 1000)); tm.textContent = left ? '⏱ ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : '⏰ Time up'; }
  }
  v.levels.forEach((l, uid) => {
    l.an.getByteTimeDomainData(l.buf);
    let max = 0; for (const x of l.buf){ const d = Math.abs(x - 128); if (d > max) max = d; }
    const on = max > 6 && !(uid === v.myId && v.muted);
    const el = document.querySelector('[data-vuid="' + uid + '"]');
    if (el) el.classList.toggle('vc-speaking', on);
  });
}

/* ---------- speaker / hand raise ---------- */
async function voiceBecomeSpeaker(v, opts = {}){
  if (voice !== v || v.speaker) return true;
  if (!navigator.mediaDevices?.getUserMedia){ toast('This browser does not support the microphone.'); return false; }
  let stream;
  try{
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
  }catch(err){
    toast('Microphone permission denied. Allow it in browser settings.');
    v.hand = false; voiceDbHand(v, false); voiceTrack(); voiceNotify();
    return false;
  }
  if (voice !== v){ stream.getTracks().forEach(t => t.stop()); return false; }
  v.localStream = stream; v.localTrack = stream.getAudioTracks()[0];
  v.speaker = true; v.hand = false; v.muted = !!opts.startMuted;
  v.localTrack.enabled = !v.muted;
  for (const e of v.pcs.values()){ try{ await e.tr?.sender.replaceTrack(v.localTrack); }catch(_){} }
  voiceWatchLevel(v, v.myId, stream);
  voiceDbHand(v, false);
  await voiceTrack();
  voiceSyncConnections(v);
  voiceNotify();
  toast(v.muted ? '🎤 You are a speaker. Tap Unmute to talk.' : '🎤 You can speak now');
  return true;
}
async function voiceStopSpeaking(v){
  if (voice !== v || !v.speaker) return;
  v.speaker = false; v.muted = false;
  for (const e of v.pcs.values()){ try{ await e.tr?.sender.replaceTrack(null); }catch(_){} }
  v.levels.delete(v.myId);
  v.localStream?.getTracks().forEach(t => t.stop());
  v.localStream = null; v.localTrack = null;
  await voiceTrack();
  voiceSyncConnections(v);
  voiceNotify();
}
async function voiceToggleMute(v){
  if (voice !== v || !v.speaker || !v.localTrack) return;
  v.muted = !v.muted; v.localTrack.enabled = !v.muted;
  await voiceTrack(); voiceNotify();
}
async function voiceToggleHand(v){
  if (voice !== v) return;
  if (v.speaker){ if (!voiceIsHostUid(v.myId)) await voiceStopSpeaking(v); return; }   // speaker: "Step down"
  if (v.hand){ v.hand = false; voiceDbHand(v, false); await voiceTrack(); voiceNotify(); return; }
  const hostHere = [...v.peers.keys()].some(uid => uid !== v.myId && voiceIsHostUid(uid));
  if (!hostHere){
    if (voiceSpeakerCount(v) >= VOICE_MAX_SPEAKERS){ toast('There are already 6 speakers. Please wait.'); return; }
    await voiceBecomeSpeaker(v);
    return;
  }
  v.hand = true; voiceDbHand(v, true);
  await voiceTrack(); voiceNotify();
  toast('✋ Hand raised');
}
function voiceAllow(v, uid){
  if (voiceSpeakerCount(v) >= VOICE_MAX_SPEAKERS){ toast('There are already 6 speakers. Move one to listeners first.'); return; }
  voiceCtl(v, uid, 'grant');
}
function voiceOnCtl(v, m){
  if (voice !== v || !m || m.to !== v.myId || !voiceIsHostUid(m.from)) return;
  if (m.type === 'grant'){ if (!v.speaker) voiceBecomeSpeaker(v); }
  else if (m.type === 'revoke'){
    if (v.hand){ v.hand = false; voiceDbHand(v, false); voiceTrack(); }
    if (v.speaker && !voiceIsHostUid(v.myId)){ voiceStopSpeaking(v); toast('The host moved you to listeners'); }
    else voiceNotify();
  }
  else if (m.type === 'result'){
    v.result = { stars: Math.max(0, Math.min(5, parseInt(m.stars, 10) || 0)) };
    toast(v.result.stars ? '⭐ Teacher rating: ' + v.result.stars + '/5' : 'Your turn is complete');
    voiceNotify();
  }
}

/* ---------- join / leave ---------- */
async function startCall(roomId, room, roomType = 'study'){
  if (!state.session){ toast('Log in to use the voice room.'); return; }
  if (!window.RTCPeerConnection){ toast('This browser does not support voice calls.'); return; }
  if (voice){
    if (voice.roomId === roomId && voice.roomType === roomType){ voiceNotify(); return; }
    endCall();
  }
  const myId = state.session.user.id;
  const v = voice = {
    roomId, roomType, room, myId, channel: null,
    peers: new Map(), pcs: new Map(), early: {}, levels: new Map(),
    speaker: false, hand: false, muted: false, localStream: null, localTrack: null, actx: null, levelTimer: null,
    spot: null, result: null
  };
  state.call.active = true; state.call.roomId = roomId; state.call.roomType = roomType;
  v.channel = supabase.channel('voice-' + roomType + '-' + roomId, { config: { presence: { key: myId }, broadcast: { self: false } } });
  v.channel
    .on('presence', { event: 'sync' }, () => voiceOnSync(v))
    .on('broadcast', { event: 'sig' }, ({ payload }) => voiceOnSig(v, payload))
    .on('broadcast', { event: 'ctl' }, ({ payload }) => voiceOnCtl(v, payload))
    .subscribe(async status => {
      if (voice !== v) return;
      if (status === 'SUBSCRIBED'){
        await voiceTrack();
        if (voiceIsHostUid(myId)) await voiceBecomeSpeaker(v, { startMuted: true });  // host/teacher seedha speaker, par mic muted se shuru
        voiceNotify();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT'){
        toast('Could not connect to the voice room. Check your internet and try again.');
        if (voice === v) endCall();
      }
    });
  v.levelTimer = setInterval(() => { if (voice === v) voiceLevelTick(v); }, 250);
  voiceNotify();
}
function endCall(){
  const v = voice; voice = null;
  state.call.active = false; state.call.roomId = null; state.call.roomType = null;
  if (v){
    clearInterval(v.levelTimer);
    for (const uid of [...v.pcs.keys()]) voiceClosePc(v, uid);
    v.localStream?.getTracks().forEach(t => t.stop());
    try{ v.actx?.close(); }catch(e){}
    try{ supabase.removeChannel(v.channel); }catch(e){}
    if (v.hand) voiceDbHand(v, false);
  }
  voiceNotify();
}

/* ---------- Oral test / Interview / Revise (host ek student ko sawal deta hai) ---------- */
const VOICE_SPOT_LABEL = { oral: '🗣️ Oral test', interview: '🎤 Interview', revise: '🔁 Revise topic' };
async function voiceStartSpot(v, o){
  if (voice !== v || !voiceIsHostUid(v.myId)) return;
  if (!o.uid){ toast('Select a student first.'); return; }
  if (!String(o.text || '').trim()){ toast('Type a question or topic.'); return; }
  const p = v.peers.get(o.uid);
  if (!p){ toast('This student is not in the voice room.'); return; }
  v.spot = { uid: o.uid, name: p.name || 'Student', text: String(o.text).trim().slice(0, 400), mode: VOICE_SPOT_LABEL[o.mode] ? o.mode : 'oral', endsAt: o.secs ? Date.now() + o.secs * 1000 : 0 };
  v.result = null;
  if (!p.speaker) voiceAllow(v, o.uid);   // student ko bolne ki permission (6 ki limit ke andar)
  await voiceTrack();
  voiceNotify();
}
function voiceFinishSpot(v, stars){
  const sp = v.spot; if (!sp) return;
  v.spot = null;
  voiceCtl(v, sp.uid, 'result', { stars: stars || 0 });
  voiceCtl(v, sp.uid, 'revoke');
  voiceTrack();
  voiceNotify();
}
function dSpotRender(){
  const el = document.getElementById('dSpotBanner'); if (!el) return;
  const v = (voice && voice.roomType === 'discussion') ? voice : null;
  if (!v){ el.innerHTML = ''; return; }
  voiceInjectStyles();
  const iAmHost = voiceIsHostUid(v.myId);
  let spot = null;
  if (iAmHost) spot = v.spot;
  else for (const [uid, p] of v.peers){ if (p.spot && voiceIsHostUid(uid)){ spot = p.spot; break; } }
  let html = '';
  if (spot){
    const mine = spot.uid === v.myId;
    html += `<div class="vc-spot ${mine ? 'vc-spot-me' : ''}">
      <div class="vc-spot-top"><b>${VOICE_SPOT_LABEL[spot.mode] || '🎯 Turn'}</b> · ${esc(spot.name)}${mine ? ' — <b>your turn! 🎤</b>' : ''} <span id="vcSpotTimer" data-end="${+spot.endsAt || 0}"></span></div>
      <div class="vc-spot-q">${esc(spot.text)}</div>
      ${iAmHost ? `<div class="vc-spot-act">Rate and finish: ${[1,2,3,4,5].map(n => `<button class="vc-star" data-stars="${n}">⭐${n}</button>`).join('')} <button class="vc-star" data-stars="0">End without rating</button></div>` : ''}
    </div>`;
  }
  if (v.result){
    html += `<div class="vc-spot vc-spot-me"><div class="vc-spot-top"><b>${v.result.stars ? '⭐ Teacher feedback: ' + v.result.stars + '/5' : '✅ Your turn is complete hua'}</b> <button class="vc-star" data-dismiss="1">✕</button></div></div>`;
  }
  el.innerHTML = html;
  el.querySelectorAll('[data-stars]').forEach(b => b.addEventListener('click', () => voiceFinishSpot(v, parseInt(b.dataset.stars, 10) || 0)));
  el.querySelector('[data-dismiss]')?.addEventListener('click', () => { v.result = null; dSpotRender(); });
}

/* ---------- Discussion room whiteboard (sirf host/teacher likhta hai, baaki live dekhte hain) ----------
   Koi table nahi: strokes Supabase Realtime broadcast se jaate hain. Board save nahi hota — room chhodne par mit jaata hai. */
let dboard = null;
const DBOARD_COLORS = ['#33E0FF', '#B084F7', '#FF5D8F', '#FFD36B', '#5BFFA8', '#FFFFFF'];
function dboardIsAuthor(d, m){
  const r = d.room;
  return !!m && (m.from === r.host_id || m.from === r.teacher_id || m.from === r.created_by || m.adm === true);
}
function dboardClean(st){
  const c = /^#[0-9a-fA-F]{3,8}$/.test(st.c) ? st.c : '#FFFFFF';
  const sz = Math.max(1, Math.min(40, +st.s || 3));
  const p = Array.isArray(st.p) ? st.p.filter(q => Array.isArray(q) && isFinite(q[0]) && isFinite(q[1])).map(q => [Math.max(0, Math.min(1, +q[0])), Math.max(0, Math.min(1, +q[1]))]) : [];
  return { id: String(st.id || '').slice(0, 40), c, s: sz, e: !!st.e, p };
}
function dboardSend(d, event, payload){
  try{ d.channel.send({ type: 'broadcast', event, payload: { ...payload, from: d.myId, adm: state.profile?.role === 'admin' } }); }catch(e){}
}
function dboardDraw(d, st, from){
  const ctx = d.ctx; if (!ctx || !st.p.length) return;
  const W = d.canvas.width, H = d.canvas.height;
  ctx.save();
  ctx.globalCompositeOperation = st.e ? 'destination-out' : 'source-over';
  ctx.strokeStyle = st.c; ctx.fillStyle = st.c; ctx.lineWidth = st.e ? st.s * 4 : st.s; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const p = st.p;
  if (p.length === 1){ ctx.beginPath(); ctx.arc(p[0][0] * W, p[0][1] * H, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); }
  else {
    const start = Math.max(from - 1, 0);
    ctx.beginPath(); ctx.moveTo(p[start][0] * W, p[start][1] * H);
    for (let i = start + 1; i < p.length; i++) ctx.lineTo(p[i][0] * W, p[i][1] * H);
    ctx.stroke();
  }
  ctx.restore();
}
function dboardRedraw(d){
  if (!d.ctx) return;
  d.ctx.clearRect(0, 0, d.canvas.width, d.canvas.height);
  d.strokes.forEach(st => dboardDraw(d, st, 0));
}
function dboardOnSeg(d, m){
  if (dboard !== d || !dboardIsAuthor(d, m) || !Array.isArray(m.p)) return;
  let st = d.byId.get(m.id);
  if (!st){
    st = dboardClean({ id: m.id, c: m.c, s: m.s, e: m.e, p: [] });
    d.byId.set(st.id, st); d.strokes.push(st);
    if (d.strokes.length > 4000){ const old = d.strokes.shift(); d.byId.delete(old.id); dboardRedraw(d); }
  }
  const add = dboardClean({ ...m, id: st.id }).p;
  const from = st.p.length; st.p.push(...add);
  dboardDraw(d, st, from);
}
function dboardOnClear(d, m){
  if (dboard !== d || !dboardIsAuthor(d, m)) return;
  d.strokes = []; d.byId = new Map(); dboardRedraw(d);
}
function dboardPackFull(d){
  const out = []; let size = 0;
  for (let i = d.strokes.length - 1; i >= 0; i--){
    size += JSON.stringify(d.strokes[i]).length;
    if (size > 180000) break;       // Realtime message size limit ke andar
    out.unshift(d.strokes[i]);
  }
  return out;
}
function dboardOnReq(d, m){
  if (dboard !== d || !m || m.from === d.myId || !d.strokes.length) return;
  const iAmAuthor = dboardIsAuthor(d, { from: d.myId, adm: state.profile?.role === 'admin' });
  const send = () => dboardSend(d, 'full', { strokes: dboardPackFull(d) });
  if (iAmAuthor) send();
  else setTimeout(() => { if (dboard === d && !d.sawFull && d.strokes.length) send(); }, 1500);   // host na ho to doosre bacche board bhej dete hain
}
function dboardOnFull(d, m){
  if (dboard !== d || !m) return;
  d.sawFull = true;
  if (d.strokes.length || !Array.isArray(m.strokes)) return;
  d.strokes = m.strokes.slice(-4000).map(dboardClean).filter(st => st.p.length);
  d.byId = new Map(d.strokes.map(st => [st.id, st]));
  dboardRedraw(d);
}
function dboardClose(){
  if (!dboard) return;
  try{ supabase.removeChannel(dboard.channel); }catch(e){ console.error('[dboardClose] removeChannel failed:', e); }
  dboard = null;
}
function dboardEnsure(room){
  if (dboard && dboard.roomId === room.id) return dboard;
  dboardClose();
  const d = dboard = { roomId: room.id, room, myId: state.session.user.id, channel: null, strokes: [], byId: new Map(), canvas: null, ctx: null, sawFull: false, tool: { color: DBOARD_COLORS[0], size: 3, eraser: false } };
  d.channel = supabase.channel('dboard-' + room.id, { config: { broadcast: { self: false } } });
  d.channel
    .on('broadcast', { event: 'seg' }, ({ payload }) => dboardOnSeg(d, payload))
    .on('broadcast', { event: 'clear' }, ({ payload }) => dboardOnClear(d, payload))
    .on('broadcast', { event: 'req' }, ({ payload }) => dboardOnReq(d, payload))
    .on('broadcast', { event: 'full' }, ({ payload }) => dboardOnFull(d, payload))
    .subscribe(status => { if (status === 'SUBSCRIBED' && dboard === d) dboardSend(d, 'req', {}); });
  return d;
}
function dboardBindDraw(d){
  const cv = d.canvas; let cur = null, pending = [], timer = null;
  const pt = e => { const r = cv.getBoundingClientRect(); const f = v => Math.min(1, Math.max(0, +v.toFixed(4))); return [f((e.clientX - r.left) / r.width), f((e.clientY - r.top) / r.height)]; };
  const flush = () => { if (!cur || !pending.length) return; dboardSend(d, 'seg', { id: cur.id, c: cur.c, s: cur.s, e: cur.e, p: pending }); pending = []; };
  cv.addEventListener('pointerdown', e => {
    e.preventDefault(); try{ cv.setPointerCapture(e.pointerId); }catch(_){}
    const t = d.tool;
    cur = { id: d.myId.slice(0, 8) + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), c: t.color, s: t.size, e: t.eraser, p: [] };
    d.strokes.push(cur); d.byId.set(cur.id, cur);
    const p = pt(e); cur.p.push(p); pending.push(p);
    dboardDraw(d, cur, 0);
    timer = setInterval(flush, 70);
  });
  cv.addEventListener('pointermove', e => {
    if (!cur) return;
    const p = pt(e), from = cur.p.length; cur.p.push(p); pending.push(p);
    dboardDraw(d, cur, from);
  });
  const end = () => { if (!cur) return; flush(); clearInterval(timer); cur = null; };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
}
function renderBoardTab(body, room, perms){
  const d = dboardEnsure(room);
  const can = !!perms.canModerate;
  body.innerHTML = `
    <div class="rd-panel">
      ${can ? `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        ${DBOARD_COLORS.map(c => `<button data-bcolor="${c}" title="${c}" style="width:26px;height:26px;border-radius:50%;border:2px solid ${c === d.tool.color && !d.tool.eraser ? '#fff' : 'transparent'};background:${c};cursor:pointer;"></button>`).join('')}
        <input type="range" id="dbSize" min="1" max="12" value="${d.tool.size}" style="width:90px;">
        <button class="rd-btn btn-sm ${d.tool.eraser ? 'active' : ''}" id="dbEraser">Eraser</button>
        <button class="rd-btn btn-sm" id="dbClear" style="color:#FF5D8F;">Clear board</button>
      </div>` : `<p class="rd-sub" style="margin:0 0 8px;">👀 The teacher is writing on the board.</p>`}
      <canvas id="dbCanvas" width="960" height="540" style="width:100%;aspect-ratio:16/9;background:#0b1020;border:1px solid var(--rd-border);border-radius:12px;touch-action:none;display:block;${can ? 'cursor:crosshair;' : ''}"></canvas>
    </div>`;
  d.canvas = body.querySelector('#dbCanvas'); d.ctx = d.canvas.getContext('2d');
  dboardRedraw(d);
  if (!can) return;
  dboardBindDraw(d);
  body.querySelectorAll('[data-bcolor]').forEach(b => b.addEventListener('click', () => { d.tool.color = b.dataset.bcolor; d.tool.eraser = false; renderBoardTab(body, room, perms); }));
  body.querySelector('#dbSize').addEventListener('input', e => { d.tool.size = +e.target.value; });
  body.querySelector('#dbEraser').addEventListener('click', () => { d.tool.eraser = !d.tool.eraser; renderBoardTab(body, room, perms); });
  body.querySelector('#dbClear').addEventListener('click', () => {
    d.strokes = []; d.byId = new Map(); dboardRedraw(d); dboardSend(d, 'clear', {});
  });
}

/* ---------- UI ---------- */
function voiceNotify(){
  if (voicePanel && voicePanel.el && voicePanel.el.isConnected) voiceRenderBody();
  try{ dSpotRender(); }catch(e){}
}
function voiceInjectStyles(){
  if (voiceStylesDone) return; voiceStylesDone = true;
  const s = document.createElement('style');
  s.textContent = `
  .vc-body{display:flex;flex-direction:column;gap:10px;padding-top:8px;max-height:360px;overflow-y:auto;}
  .vc-empty{display:grid;place-items:center;text-align:center;gap:6px;padding:20px 10px;color:var(--rd-muted,#8B93B8);font-size:13px;line-height:1.55;}
  .vc-empty b{font-size:26px;font-weight:400;}
  .vc-stats{font-size:11.5px;color:var(--rd-muted,#8B93B8);}
  .vc-sec{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--rd-muted,#8B93B8);margin:2px 0 4px;}
  .vc-list{display:flex;flex-direction:column;gap:5px;}
  .vc-row{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:10px;border:1px solid var(--rd-border,rgba(120,150,255,.18));background:rgba(255,255,255,.03);transition:box-shadow .15s,border-color .15s;}
  .vc-row.vc-speaking{border-color:#34d399;box-shadow:0 0 0 2px rgba(52,211,153,.35);}
  .vc-av{width:28px;height:28px;border-radius:50%;overflow:hidden;display:grid;place-items:center;font-size:11px;font-weight:700;background:rgba(124,92,255,.4);color:#fff;flex:none;}
  .vc-name{flex:1;min-width:0;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--rd-text,inherit);}
  .vc-badge{font-size:10px;color:var(--amber,#E8981F);font-weight:700;margin-left:4px;}
  .vc-mini{border:1px solid var(--rd-border,rgba(255,255,255,.2));background:transparent;color:inherit;border-radius:8px;padding:3px 8px;font-size:11px;cursor:pointer;flex:none;}
  .vc-mini-ok{background:#16a34a;border-color:#16a34a;color:#fff;}
  .vc-listeners{font-size:12px;line-height:1.7;color:var(--rd-muted,#8B93B8);}
  .vc-controls{display:flex;gap:8px;flex-wrap:wrap;}
  .vc-spot-form{border:1px solid var(--rd-border,rgba(120,150,255,.18));border-radius:10px;padding:8px 10px;}
  .vc-spot-form summary{cursor:pointer;font-size:12.5px;font-weight:600;color:var(--rd-text,inherit);}
  .vc-form{display:flex;flex-direction:column;gap:7px;margin-top:8px;}
  .vc-form select,.vc-form textarea{background:rgba(255,255,255,.06);border:1px solid var(--rd-border,rgba(120,150,255,.18));color:var(--rd-text,inherit);border-radius:8px;padding:7px 9px;font-size:12.5px;font-family:inherit;}
  .vc-spot{margin:10px 0;padding:12px 14px;border-radius:14px;border:1px solid #FFD36B;background:rgba(255,211,107,.08);color:var(--rd-text,inherit);}
  .vc-spot-me{border-color:#34d399;background:rgba(52,211,153,.12);}
  .vc-spot-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:13px;}
  .vc-spot-q{margin-top:6px;font-size:14px;line-height:1.5;font-weight:600;}
  .vc-spot-act{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:10px;font-size:12px;color:var(--rd-muted,#8B93B8);}
  .vc-star{border:1px solid var(--rd-border,rgba(255,255,255,.2));background:transparent;color:inherit;border-radius:8px;padding:3px 9px;font-size:12px;cursor:pointer;}
  `;
  document.head.appendChild(s);
}
function voiceRenderBody(){
  const P = voicePanel; if (!P || !P.el) return;
  const body = P.el.querySelector('#vcBody'); if (!body) return;
  const startBtn = P.el.querySelector('#startCallBtn');
  const leaveBtn = P.el.querySelector('#leaveCallBtn');
  const v = (voice && voice.roomId === P.room.id && voice.roomType === P.roomType) ? voice : null;
  if (startBtn) startBtn.style.display = v ? 'none' : 'inline-flex';
  if (leaveBtn) leaveBtn.style.display = v ? 'inline-flex' : 'none';
  if (!v){
    body.innerHTML = `<div class="vc-empty"><b>🎙️</b><span>Join the voice room.<br>Raise your hand ✋ to speak.</span></div>`;
    return;
  }
  const me = v.myId;
  const all = new Map(v.peers); all.set(me, voiceMyPresence());
  const people = [...all.entries()].map(([uid, p]) => ({ ...p, uid }));
  const iAmHost = voiceIsHostUid(me);
  const speakers = people.filter(p => p.speaker);
  const hands = people.filter(p => p.hand && !p.speaker);
  const listeners = people.filter(p => !p.speaker && !p.hand);
  const row = (p, actions) => `
    <div class="vc-row" data-vuid="${esc(p.uid)}">
      <span class="vc-av">${avatarInner({ avatar_url: p.avatar_url, name: p.name })}</span>
      <span class="vc-name">${esc(p.name || 'Student')}${p.uid === me ? ' (you)' : ''}${voiceIsHostUid(p.uid) ? ` <span class="vc-badge">✦ ${voiceRoleLabel(p.uid)}</span>` : ''}${p.speaker && p.muted ? ' 🔇' : ''}</span>
      ${actions || ''}
    </div>`;
  const speakerRows = speakers.map(p => row(p, (iAmHost && p.uid !== me && !voiceIsHostUid(p.uid)) ? `<button class="vc-mini" data-act="revoke" data-uid="${esc(p.uid)}">Make listener</button>` : '')).join('');
  const handRows = hands.map(p => row(p, iAmHost ? `<button class="vc-mini vc-mini-ok" data-act="allow" data-uid="${esc(p.uid)}">Allow</button>` : '<span title="Hand raised">✋</span>')).join('');
  const hostHere = people.some(p => voiceIsHostUid(p.uid));
  const prev = {
    open: body.querySelector('.vc-spot-form')?.open, mode: body.querySelector('#vcSpotMode')?.value,
    student: body.querySelector('#vcSpotStudent')?.value, text: body.querySelector('#vcSpotText')?.value, time: body.querySelector('#vcSpotTime')?.value
  };
  const studentOpts = people.filter(p => p.uid !== me && !voiceIsHostUid(p.uid)).map(p => `<option value="${esc(p.uid)}">${esc(p.name || 'Student')}</option>`).join('');
  const spotForm = (iAmHost && P.roomType === 'discussion' && !v.spot) ? `
    <details class="vc-spot-form">
      <summary>🎯 Oral test / Interview / Revision</summary>
      <div class="vc-form">
        <select id="vcSpotMode"><option value="oral">🗣️ Oral test</option><option value="interview">🎤 Interview</option><option value="revise">🔁 Revise topic</option></select>
        <select id="vcSpotStudent"><option value="">Select a student</option>${studentOpts}</select>
        <textarea id="vcSpotText" rows="2" maxlength="400" placeholder="Type a question or topic"></textarea>
        <select id="vcSpotTime"><option value="0">No timer</option><option value="60">1 min</option><option value="120">2 min</option><option value="180">3 min</option><option value="300">5 min</option></select>
        <button class="rd-btn rd-btn-primary btn-sm" id="vcSpotStart">▶ Start</button>
      </div>
    </details>` : '';
  body.innerHTML = `
    <div class="vc-stats">Speakers ${speakers.length}/${VOICE_MAX_SPEAKERS} · ✋ ${hands.length} · Listeners ${listeners.length}${hostHere ? '' : ' · You can speak after raising your hand'}</div>
    <div class="vc-controls">
      ${v.speaker ? `<button class="rd-btn btn-sm ${v.muted ? '' : 'rd-btn-primary'}" id="vcMute">${v.muted ? '🔇 Unmute' : '🎤 Mute'}</button>` : ''}
      ${iAmHost ? '' : `<button class="rd-btn btn-sm ${v.hand ? 'rd-btn-primary' : ''}" id="vcHand">${v.speaker ? '⬇️ Step down' : (v.hand ? '✋ Lower hand' : '✋ Raise hand')}</button>`}
    </div>
    <div><p class="vc-sec">Speakers</p><div class="vc-list">${speakerRows || '<span class="vc-listeners">No speakers yet.</span>'}</div></div>
    ${hands.length ? `<div class="vc-hands"><p class="vc-sec">✋ Hand raised</p><div class="vc-list">${handRows}</div></div>` : ''}
    ${spotForm}
    ${listeners.length ? `<div><p class="vc-sec">Listeners</p><div class="vc-listeners">${listeners.map(p => esc(p.name || 'Student') + (p.uid === me ? ' (you)' : '')).join(' · ')}</div></div>` : ''}
  `;
  if (prev.open) { const d = body.querySelector('.vc-spot-form'); if (d) d.open = true; }
  if (prev.mode) body.querySelector('#vcSpotMode').value = prev.mode;
  if (prev.student && body.querySelector('#vcSpotStudent')) body.querySelector('#vcSpotStudent').value = prev.student;
  if (prev.text && body.querySelector('#vcSpotText')) body.querySelector('#vcSpotText').value = prev.text;
  if (prev.time && body.querySelector('#vcSpotTime')) body.querySelector('#vcSpotTime').value = prev.time;
  body.querySelector('#vcSpotStart')?.addEventListener('click', () => voiceStartSpot(v, {
    uid: body.querySelector('#vcSpotStudent').value, text: body.querySelector('#vcSpotText').value,
    mode: body.querySelector('#vcSpotMode').value, secs: parseInt(body.querySelector('#vcSpotTime').value, 10) || 0
  }));
  body.querySelector('#vcMute')?.addEventListener('click', () => voiceToggleMute(v));
  body.querySelector('#vcHand')?.addEventListener('click', () => voiceToggleHand(v));
  body.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.act === 'allow') voiceAllow(v, b.dataset.uid);
    else if (b.dataset.act === 'revoke') voiceCtl(v, b.dataset.uid, 'revoke');
  }));
}


async function loadWhiteboardStrokes(roomId){
  const { data } = await supabase.from('study_room_whiteboard_strokes').select('*').eq('room_id', roomId).order('created_at');
  return data || [];
}
async function addWhiteboardStroke(roomId, points, color, size){
  const { error } = await supabase.from('study_room_whiteboard_strokes').insert({ room_id: roomId, points, color, size, created_by: state.session.user.id });
  if (error) throw error;
}
async function clearWhiteboardDB(roomId){
  await supabase.from('study_room_whiteboard_strokes').delete().eq('room_id', roomId);
}
function drawStrokeOnCanvas(canvas, stroke){
  if (!canvas || !stroke.points || stroke.points.length < 2) return;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = stroke.color; ctx.lineWidth = stroke.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x * canvas.width, stroke.points[0].y * canvas.height);
  for (let i=1;i<stroke.points.length;i++) ctx.lineTo(stroke.points[i].x * canvas.width, stroke.points[i].y * canvas.height);
  ctx.stroke();
}
function subscribeWhiteboard(roomId, canvas){
  if (state.whiteboardChannel) supabase.removeChannel(state.whiteboardChannel);
  state.whiteboardChannel = supabase.channel('wb-'+roomId)
    .on('postgres_changes', { event:'INSERT', schema:'public', table:'study_room_whiteboard_strokes', filter:`room_id=eq.${roomId}` }, payload => {
      if (payload.new.created_by === state.session.user.id) return;
      drawStrokeOnCanvas(document.getElementById('whiteboardCanvas'), payload.new);
    })
    .on('broadcast', { event:'wb-clear' }, async () => {
      // Anyone on the channel can send a broadcast, so don't trust it blindly —
      // redraw from the database, which only board controllers can clear.
      const c = document.getElementById('whiteboardCanvas');
      if (!c) return;
      const strokes = await loadWhiteboardStrokes(roomId);
      c.getContext('2d').clearRect(0,0,c.width,c.height);
      strokes.forEach(s=>drawStrokeOnCanvas(c, s));
    })
    .subscribe();
}
function setupWhiteboardCanvas(canvas, roomId){
  let drawing = false, points = [];
  function relPos(e){
    const rect = canvas.getBoundingClientRect();
    const t = e.touches ? e.touches[0] : e;
    return { x: (t.clientX - rect.left) / rect.width, y: (t.clientY - rect.top) / rect.height };
  }
  function currentColor(){ return state.whiteboard.erasing ? '#0B0F1A' : state.whiteboard.color; }
  function currentSize(){ return state.whiteboard.erasing ? state.whiteboard.size * 6 : state.whiteboard.size; }
  function start(e){ drawing = true; points = [relPos(e)]; e.preventDefault(); }
  function move(e){
    if (!drawing) return;
    const p = relPos(e);
    drawStrokeOnCanvas(canvas, { points:[points[points.length-1], p], color: currentColor(), size: currentSize() });
    points.push(p);
    e.preventDefault();
  }
  async function end(){
    if (!drawing) return;
    drawing = false;
    if (points.length > 1){
      // Intentionally best-effort: a dropped stroke mid-drawing is a minor,
      // self-correcting visual sync gap (not a critical mutation like a
      // score or a payment), and toasting on every failed segment during
      // rapid drawing would be constant noise. Left silent on purpose.
      try{ await addWhiteboardStroke(roomId, points, currentColor(), currentSize()); }catch(e){}
    }
    points = [];
  }
  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  if (canvas._wbMouseUp) window.removeEventListener('mouseup', canvas._wbMouseUp);
  canvas._wbMouseUp = end;
  window.addEventListener('mouseup', end);
  canvas.addEventListener('touchstart', start, { passive:false });
  canvas.addEventListener('touchmove', move, { passive:false });
  canvas.addEventListener('touchend', end);
  canvas.addEventListener('touchcancel', end);
}
async function clearWhiteboard(roomId){
  await clearWhiteboardDB(roomId);
  state.whiteboardChannel?.send({ type:'broadcast', event:'wb-clear', payload:{} });
  const c = document.getElementById('whiteboardCanvas');
  if (c) c.getContext('2d').clearRect(0,0,c.width,c.height);
}

/* ---- Shared notes scratchpad ---- */
async function loadRoomNotesText(roomId){
  const { data } = await supabase.from('study_room_notes').select('*').eq('room_id', roomId).maybeSingle();
  return data?.content || '';
}
let notesSaveTimer = null;
async function saveRoomNotesText(roomId, content){
  await supabase.from('study_room_notes').upsert({ room_id: roomId, content, updated_by: state.session.user.id, updated_at: new Date().toISOString() });
}
function subscribeRoomNotes(roomId, textarea){
  if (state.notesChannel) supabase.removeChannel(state.notesChannel);
  state.notesChannel = supabase.channel('notes-'+roomId)
    .on('postgres_changes', { event:'*', schema:'public', table:'study_room_notes', filter:`room_id=eq.${roomId}` }, payload => {
      if (payload.new?.updated_by === state.session.user.id) return;
      if (document.activeElement !== textarea) textarea.value = payload.new?.content || '';
    })
    .subscribe();
}

/* ---- Shared tasks checklist ---- */
async function loadRoomTasks(roomId){
  const { data } = await supabase.from('study_room_tasks').select('*').eq('room_id', roomId).order('created_at');
  return data || [];
}
async function addRoomTask(roomId, content){
  const { error } = await supabase.from('study_room_tasks').insert({ room_id: roomId, content, created_by: state.session.user.id });
  if (error) throw error;
}
async function toggleRoomTask(taskId, isDone){
  await supabase.from('study_room_tasks').update({ is_done: isDone }).eq('id', taskId);
}
async function deleteRoomTask(taskId){
  await supabase.from('study_room_tasks').delete().eq('id', taskId);
}
function subscribeRoomTasks(roomId, onChange){
  if (state.tasksChannel) supabase.removeChannel(state.tasksChannel);
  state.tasksChannel = supabase.channel('tasks-'+roomId)
    .on('postgres_changes', { event:'*', schema:'public', table:'study_room_tasks', filter:`room_id=eq.${roomId}` }, async () => {
      state.roomTasks = await loadRoomTasks(roomId);
      onChange();
    })
    .subscribe();
}

/* ---- Digital board: host / teacher / admin drive it, students follow ---- */
const BOARD_TABS = ['whiteboard','notes','music','tasks','teacher'];
function canControlBoard(room){
  const me = state.session?.user?.id;
  return state.profile?.role === 'admin' || room.created_by === me || (!!room.teacher_id && room.teacher_id === me);
}
async function loadRoomBoard(roomId){
  const { data } = await supabase.from('study_room_board').select('*').eq('room_id', roomId).maybeSingle();
  return data || null;
}
async function setRoomBoardTab(roomId, tab){
  const { error } = await supabase.from('study_room_board').upsert({ room_id: roomId, active_tab: tab, updated_by: state.session.user.id, updated_at: new Date().toISOString() });
  if (error) throw error;
}
function subscribeRoomBoard(roomId, onTab){
  if (state.boardChannel) supabase.removeChannel(state.boardChannel);
  state.boardChannel = supabase.channel('board-'+roomId)
    .on('postgres_changes', { event:'*', schema:'public', table:'study_room_board', filter:`room_id=eq.${roomId}` }, payload => {
      const tab = payload.new?.active_tab;
      if (BOARD_TABS.includes(tab) && tab !== state.roomTab) onTab(tab);
    })
    .subscribe();
}

async function loadRoomMessages(roomId){
  const { data } = await supabase.from('study_room_messages').select('*, profiles(username,name,avatar_url,role)').eq('room_id', roomId).order('created_at', { ascending:true }).limit(100);
  state.roomMessages = data || [];
}
async function sendRoomMessage(roomId, content){
  const { data, error } = await supabase.from('study_room_messages').insert({ room_id: roomId, sender_id: state.session.user.id, content }).select('*, profiles(username,name,avatar_url,role)').single();
  if (error) throw error;
  return data;
}
function subscribeRoomChannel(roomId){
  if (state.roomChannel) supabase.removeChannel(state.roomChannel);
  state.roomChannel = supabase.channel('room-'+roomId)
    .on('postgres_changes', { event:'INSERT', schema:'public', table:'study_room_messages', filter:`room_id=eq.${roomId}` }, async payload => {
      if (state.roomMessages.some(m=>m.id===payload.new.id)) return; // already added optimistically
      const { data: prof } = await supabase.from('profiles').select('username,name,avatar_url,role').eq('id', payload.new.sender_id).single();
      state.roomMessages.push({ ...payload.new, profiles: prof });
      if (state.view === 'rooms' && state.activeRoomId === roomId) drawRoomMessages();
    })
    .on('postgres_changes', { event:'DELETE', schema:'public', table:'study_room_messages' }, payload => {
      if (payload.old?.id && state.view === 'rooms' && state.activeRoomId === roomId) removeMessageLive(state.roomMessages, payload.old.id, 'roomMessages', drawRoomMessages);
    })
    .subscribe();
}

/* -- room jukebox: any member can queue a YouTube song for the whole room -- */
function extractYouTubeId(url){
  const m = String(url||'').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
async function fetchYouTubeTitle(videoId){
  try{
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v='+videoId)}&format=json`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.title || null;
  }catch{ return null; }
}
async function setNowPlaying(roomId, url){
  const videoId = extractYouTubeId(url);
  if (!videoId) throw new Error('Paste a valid YouTube song link');
  const title = (await fetchYouTubeTitle(videoId)) || 'Shared song';
  const { error } = await supabase.from('study_room_now_playing')
    .upsert({ room_id: roomId, video_id: videoId, title, started_at: new Date().toISOString(), set_by: state.session.user.id, updated_at: new Date().toISOString() });
  if (error) throw error;
}
async function loadNowPlaying(roomId){
  const { data } = await supabase.from('study_room_now_playing').select('*, profiles(username,name)').eq('room_id', roomId).maybeSingle();
  state.nowPlaying = data || null;
}
function subscribeNowPlaying(roomId){
  if (state.nowPlayingChannel) supabase.removeChannel(state.nowPlayingChannel);
  state.nowPlayingChannel = supabase.channel('nowplaying-'+roomId)
    .on('postgres_changes', { event:'*', schema:'public', table:'study_room_now_playing', filter:`room_id=eq.${roomId}` }, async payload => {
      if (!payload.new){ state.nowPlaying = null; }
      else {
        const { data: prof } = payload.new.set_by ? await supabase.from('profiles').select('username,name').eq('id', payload.new.set_by).single() : { data:null };
        state.nowPlaying = { ...payload.new, profiles: prof };
      }
      if (state.view === 'rooms' && state.activeRoomId === roomId) drawNowPlaying();
    })
    .subscribe();
}

async function loadTests(){
  const { data } = await supabase.from('tests').select('*, subjects(name), test_questions(count)').order('created_at', { ascending:false });
  state.tests = (data || []).map(t => ({ ...t, questionCount: t.test_questions?.[0]?.count || 0 }));
}
async function createTest({ title, subjectId, isLive }){
  const { data, error } = await supabase.from('tests').insert({ title, subject_id: subjectId || null, is_live: isLive, created_by: state.session.user.id }).select().single();
  if (error) throw error;
  return data;
}
async function deleteTest(testId){
  const { error } = await supabase.from('tests').delete().eq('id', testId);
  if (error) throw error;
}
async function addTestQuestion(testId, { question, options, correctIndex }){
  const { error } = await supabase.from('test_questions').insert({ test_id: testId, question, options, correct_index: correctIndex });
  if (error) throw error;
}
async function fetchTestQuestions(testId){
  const { data } = await supabase.from('test_questions').select('*').eq('test_id', testId).order('created_at');
  return data || [];
}
async function submitTestAttempt(testId, answers){
  // The server now recomputes score/total itself (see verify_test_attempt_score
  // trigger in schema.sql) — whatever we send for score/total is ignored and
  // overwritten, so we don't even bother computing it client-side anymore.
  // We ask for the row back so the UI shows the *verified* score, not a
  // client-guessed one.
  const { data, error } = await supabase.from('test_attempts')
    .insert({ test_id: testId, user_id: state.session.user.id, answers })
    .select()
    .single();
  if (error) throw error;
  return data;
}

async function loadSubjects(){
  const { data } = await supabase.from('subjects').select('*, topics(*)').order('id');
  state.subjects = data || [];
}

async function loadNotes(){
  const { data } = await supabase.from('notes').select('*, subjects(name,class_level,edition), topics(name,position)').eq('is_public', true).order('created_at', { ascending:false });
  // Admin ke apne notes pehle (naye upar), uske baad NCERT chapter notes class/subject/chapter ke order mein
  const all = data || [];
  state.notes = [...all.filter(n => !n.chapter_key), ...all.filter(n => n.chapter_key).sort((a, b) => a.chapter_key.localeCompare(b.chapter_key))];
  if (state.session){
    const { data: bms } = await supabase.from('bookmarks').select('note_id').eq('user_id', state.session.user.id);
    state.bookmarkIds = new Set((bms||[]).map(b=>b.note_id));
  }
}
async function loadMyNotes(){
  if (!state.session) { state.myNotes = []; return; }
  const { data } = await supabase.from('notes').select('*, subjects(name), topics(name)').eq('author_id', state.session.user.id).eq('is_public', false).order('created_at', { ascending:false });
  state.myNotes = data || [];
}
async function createNote({title, excerpt, content, subjectId, topicId, tags, isPremium, fileUrl}){
  const { error } = await supabase.from('notes').insert({
    author_id: state.session.user.id, title, excerpt, content,
    subject_id: subjectId || null, topic_id: topicId || null, tags: tags || [],
    is_public: true, is_premium: !!isPremium, file_url: fileUrl || null
  });
  if (error) throw error;
}
async function deleteNote(noteId){
  const { error } = await supabase.from('notes').delete().eq('id', noteId);
  if (error) throw error;
}
// SECURITY/UX (#10): reject unsupported file types and oversized files
// client-side before ever uploading them. This is a first line of defense
// for a better error message — the real security boundary is still the
// storage bucket's own policies (see schema.sql), since client-side checks
// alone can always be bypassed by a determined user calling the API directly.
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
function validateUpload(file, allowedExtensions){
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!allowedExtensions.includes(ext)){
    throw new Error(`That file type isn't supported. Allowed: ${allowedExtensions.join(', ').toUpperCase()}`);
  }
  if (file.size > MAX_UPLOAD_BYTES){
    throw new Error('That file is too large — the maximum size is 20 MB.');
  }
}
async function uploadNoteFile(file){
  validateUpload(file, ['pdf','png','jpg','jpeg','webp']);
  const ext = (file.name.split('.').pop() || 'pdf').toLowerCase();
  const path = `notes/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;
  const { error } = await supabase.storage.from('attachments').upload(path, file, { upsert:true });
  if (error) throw error;
  const { data } = supabase.storage.from('attachments').getPublicUrl(path);
  return data.publicUrl;
}
async function createPersonalNote({title, excerpt, content, subjectId, tags}){
  const { error } = await supabase.from('notes').insert({
    author_id: state.session.user.id, title, excerpt, content,
    subject_id: subjectId || null, tags: tags || [],
    is_public: false
  });
  if (error) throw error;
}
async function toggleBookmark(noteId){
  if (state.bookmarkIds.has(noteId)){
    await supabase.from('bookmarks').delete().eq('user_id', state.session.user.id).eq('note_id', noteId);
    state.bookmarkIds.delete(noteId);
  } else {
    await supabase.from('bookmarks').insert({ user_id: state.session.user.id, note_id: noteId });
    state.bookmarkIds.add(noteId);
  }
}

async function loadQuestions(){
  const { data: qs } = await supabase.from('questions').select('*, profiles(username,name,avatar_url,role), subjects(name)').order('created_at', { ascending:false }).limit(50);
  const ids = (qs||[]).map(q=>q.id);
  let answersByQ = {}, likesByQ = {};
  if (ids.length){
    const { data: ans } = await supabase.from('answers').select('*, profiles(username,name,avatar_url,role)').in('question_id', ids).order('created_at');
    (ans||[]).forEach(a=>{ (answersByQ[a.question_id] ||= []).push(a); });
    const { data: likes } = await supabase.from('question_likes').select('*').in('question_id', ids);
    (likes||[]).forEach(l=>{ (likesByQ[l.question_id] ||= []).push(l.user_id); });
  }
  state.questions = (qs||[]).map(q=>({ ...q, answers: answersByQ[q.id]||[], likeUserIds: likesByQ[q.id]||[] }));
}
async function postQuestion(content, subjectId){
  const { error } = await supabase.from('questions').insert({ author_id: state.session.user.id, content, subject_id: subjectId || null });
  if (error) throw error;
}
async function postAnswer(questionId, content){
  const { error } = await supabase.from('answers').insert({ question_id: questionId, author_id: state.session.user.id, content });
  if (error) throw error;
}
async function toggleLike(questionId, liked){
  if (liked){
    await supabase.from('question_likes').delete().eq('question_id', questionId).eq('user_id', state.session.user.id);
  } else {
    await supabase.from('question_likes').insert({ question_id: questionId, user_id: state.session.user.id });
  }
}
async function fileReport(targetType, targetId, reason){
  const { error } = await supabase.from('reports').insert({ reporter_id: state.session.user.id, target_type: targetType, target_id: String(targetId), reason: reason || 'reported from app' });
  if (error) throw error;
}

/* -- live chat -- */
async function loadLiveMessages(){
  const { data } = await supabase.from('live_messages').select('*, profiles(username,name,avatar_url,role)').order('created_at', { ascending:true }).limit(60);
  state.liveMessages = data || [];
}
async function sendLiveMessage(content){
  const { data, error } = await supabase.from('live_messages').insert({ user_id: state.session.user.id, content }).select('*, profiles(username,name,avatar_url,role)').single();
  if (error) throw error;
  return data;
}
function subscribeLive(){
  if (state.liveChannel) supabase.removeChannel(state.liveChannel);
  state.liveChannel = supabase.channel('live-room')
    .on('postgres_changes', { event:'INSERT', schema:'public', table:'live_messages' }, async payload => {
      if (state.liveMessages.some(m=>m.id===payload.new.id)) return; // already shown optimistically
      const { data: prof } = await supabase.from('profiles').select('username,name,avatar_url,role').eq('id', payload.new.user_id).single();
      state.liveMessages.push({ ...payload.new, profiles: prof });
      if (state.view === 'live') drawLiveMessages();
    })
    .subscribe();
}

/* -- private chat -- */
async function loadConversations(){
  const uid = state.session.user.id;
  const { data: convos } = await supabase.from('conversations').select('*').or(`user_a.eq.${uid},user_b.eq.${uid}`);
  const otherIds = [...new Set((convos||[]).map(c => c.user_a===uid ? c.user_b : c.user_a))];
  let profs = [];
  if (otherIds.length){
    const { data } = await supabase.from('profiles').select('id,username,name,avatar_url,role').in('id', otherIds);
    profs = data || [];
  }
  const enriched = [];
  for (const c of (convos||[])){
    const otherId = c.user_a===uid ? c.user_b : c.user_a;
    const other = profs.find(p=>p.id===otherId) || { username:'unknown', name:'Unknown user' };
    const { data: lastMsgs } = await supabase.from('private_messages').select('*').eq('conversation_id', c.id).order('created_at', { ascending:false }).limit(1);
    enriched.push({ ...c, other, last: lastMsgs?.[0] || null });
  }
  enriched.sort((a,b)=> new Date(b.last?.created_at || b.created_at) - new Date(a.last?.created_at || a.created_at));
  state.conversations = enriched;
}
async function sendFriendRequest(toId){
  const { error } = await supabase.from('friend_requests').insert({ from_id: state.session.user.id, to_id: toId, status:'pending' });
  if (error) throw error;
}
async function respondFriendRequest(requestId, accept){
  await supabase.from('friend_requests').update({ status: accept?'accepted':'rejected', resolved_at: new Date().toISOString() }).eq('id', requestId);
}
async function loadIncomingFriendRequests(){
  if (!state.session) return [];
  const { data } = await supabase.from('friend_requests').select('*, profiles!friend_requests_from_id_fkey(username,name,avatar_url)').eq('to_id', state.session.user.id).eq('status','pending').order('created_at',{ ascending:false });
  return data || [];
}
// Messaging someone new now goes through a friend request first (like a
// social app) — once accepted, the private conversation opens as normal.
async function startConversationWithUsername(username){
  const { data: target } = await supabase.from('profiles').select('id,username,name,avatar_url,role').eq('username', username).single();
  if (!target) throw new Error('No user found with that username');
  if (target.id === state.session.user.id) throw new Error("You can't message yourself");
  const myId = state.session.user.id;
  const isAdmin = state.profile.role === 'admin';

  if (!isAdmin){
    const { data: existingReq } = await supabase.from('friend_requests').select('*')
      .or(`and(from_id.eq.${myId},to_id.eq.${target.id}),and(from_id.eq.${target.id},to_id.eq.${myId})`)
      .maybeSingle();

    if (!existingReq){
      await sendFriendRequest(target.id);
      const err = new Error(`Friend request sent to ${target.name||target.username}. You'll be able to chat once they accept.`);
      err.friendRequestSent = true;
      throw err;
    }
    if (existingReq.status === 'pending'){
      if (existingReq.from_id === target.id){
        await respondFriendRequest(existingReq.id, true);
      } else {
        const err = new Error('Friend request already sent — waiting for them to accept.');
        err.friendRequestPending = true;
        throw err;
      }
    } else if (existingReq.status === 'rejected'){
      await supabase.from('friend_requests').delete().eq('id', existingReq.id);
      await sendFriendRequest(target.id);
      const err = new Error(`Friend request sent to ${target.name||target.username}.`);
      err.friendRequestSent = true;
      throw err;
    }
  }

  const [a,b] = [myId, target.id].sort();
  const { data: existing } = await supabase.from('conversations').select('*').eq('user_a', a).eq('user_b', b).maybeSingle();
  if (existing) return existing.id;
  const { data: created, error } = await supabase.from('conversations').insert({ user_a:a, user_b:b }).select().single();
  if (error) throw error;
  return created.id;
}
async function loadThreadMessages(conversationId){
  const { data } = await supabase.from('private_messages').select('*').eq('conversation_id', conversationId).order('created_at', { ascending:true });
  state.threadMessages = data || [];
}
async function sendPrivateMessage(conversationId, content){
  const { data, error } = await supabase.from('private_messages').insert({ conversation_id: conversationId, sender_id: state.session.user.id, content }).select().single();
  if (error) throw error;
  return data;
}
function subscribeThread(conversationId){
  if (state.threadChannel) supabase.removeChannel(state.threadChannel);
  state.threadChannel = supabase.channel('conv-'+conversationId)
    .on('postgres_changes', { event:'INSERT', schema:'public', table:'private_messages', filter:`conversation_id=eq.${conversationId}` }, payload => {
      if (state.threadMessages.some(m=>m.id===payload.new.id)) return; // already shown optimistically
      state.threadMessages.push(payload.new);
      if (state.view === 'private' && state.openConvoId === conversationId) drawThreadMessages();
    })
    .subscribe();
}
async function clearConversation(conversationId){
  await supabase.from('private_messages').delete().eq('conversation_id', conversationId);
}

/* -- star hide / pin lock --
   SECURITY NOTE (#18): this PIN is a local "re-enter to unhide" UX gate on
   an already-authenticated session/device, not a network security boundary
   — the actual access control for private messages is enforced by Supabase
   RLS (participants-only), verified in schema.sql. Because of that, an
   unsalted SHA-256 of a 4-digit PIN is an acceptable trade-off here: even a
   full hash collision attempt gains an attacker nothing beyond what they'd
   already see on an unlocked device, since it never gates a database call. */
async function setPrivateHidden(hidden){
  state.privateHidden = hidden;
  const { error } = await supabase.from('profiles').update({ settings: { ...(state.profile.settings||{}), private_hidden: hidden } }).eq('id', state.session.user.id);
  if (error){ state.privateHidden = !hidden; throw error; } // restore prior state on failure (#24)
}
async function setPin(pin){
  const hash = await sha256(pin);
  const { error } = await supabase.from('profile_pins').upsert({ user_id: state.session.user.id, pin_hash: hash });
  if (error) throw error;
}
async function loadPin(){
  const { data, error } = await supabase.from('profile_pins').select('pin_hash').eq('user_id', state.session.user.id).maybeSingle();
  if (error) throw error;
  return data?.pin_hash || null;
}
async function verifyPin(pin){
  const hash = await sha256(pin);
  return hash === await loadPin();
}

/* -- admin -- */
async function loadReports(){
  const { data } = await supabase.from('reports').select('*').order('created_at', { ascending:false });
  state.reports = data || [];
}
async function resolveReport(id){
  await supabase.from('reports').update({ resolved:true }).eq('id', id);
}
async function banUser(userId, ban){
  await supabase.from('profiles').update({ is_banned: ban }).eq('id', userId);
}

/* ============ NAV ============ */
const SIDE_LINKS = [
  { id:'home', label:'Home', icon:'home' },
  { id:'study', label:'Study', icon:'study' },
  { id:'notes', label:'Notes', icon:'notes' },
  { id:'test', label:'Test', icon:'clipboard' },
  { id:'livetest', label:'Live Test', icon:'timer' },
  { id:'rooms', label:'Study Rooms', icon:'rooms' },
  { id:'discussion', label:'Discussion Rooms', icon:'debate' },
  { id:'quiz', label:'Brain Battle', icon:'debate' },
  { id:'board', label:'Solve Board', icon:'clipboard' },
  { id:'planner', label:'My Planner', icon:'notes' },
  { id:'support', label:'Support', icon:'notes' },
  { id:'doubts', label:'Public chat', icon:'doubts' },
  { id:'live', label:'Live chat', icon:'live' },
  { id:'private', label:'Chats', icon:'plane' },
  { id:'bookmarks', label:'Bookmarks', icon:'bookmark' },
  { id:'dashboard', label:'Dashboard', icon:'dashboard' },
];
const BOTTOM_LINKS = [
  { id:'home', label:'Home', icon:'home' },
  { id:'study', label:'Study', icon:'study' },
  { id:'notes', label:'Notes', icon:'notes' },
  { id:'chat', label:'Chat', icon:'doubts' },
  { id:'profile', label:'Profile', icon:'profile' },
];

/* ============ BACK BUTTON: app ke andar ek-ek step peeche ============
   Pehle har screen ek hi page thi, isliye Back dabate hi site band ho jaati thi.
   Ab har naya screen (tab, class, subject, note, chat, room) browser history mein judta hai. */
let navRestoring = false, navDepth = 0;
const navKey = x => JSON.stringify([x.v, x.subject, x.studyClass, x.openNote, x.openConvoId, x.room, x.drm, x.chatTab, x.noteCls, x.noteSid]);
function navSnapshot(){
  return { __ten:true, v:state.view, subject:state.subject || null, studyClass:state.studyClass || null, openNote:state.openNote || null, noteCls:state.noteCls || null, noteSid:state.noteSid || null,
           openConvoId:state.openConvoId || null, room:!!state.activeRoomId, drm:!!state.activeDiscussionRoomId, chatTab:state.chatTab || null, d:0 };
}
function navPush(){
  if (navRestoring) return;
  try{
    const snap = navSnapshot(), cur = history.state;
    if (!cur || !cur.__ten){ navDepth = 0; history.replaceState(snap, '', '#' + snap.v); return; }
    if (navKey(cur) === navKey(snap)) return;
    snap.d = (cur.d || 0) + 1; navDepth = snap.d;
    history.pushState(snap, '', '#' + snap.v);
  }catch(e){}
}
function navBack(fallback){ if (navDepth > 0) history.back(); else fallback(); }
function leaveDiscussionLocal(){
  if (state.discussionChannel){ try{ supabase.removeChannel(state.discussionChannel); }catch(e){ console.error('[leaveDiscussionLocal] removeChannel failed:', e); } state.discussionChannel = null; }
  if (state.call.active) endCall();
  dboardClose();
  state.activeDiscussionRoomId = null;
}
window.addEventListener('popstate', async e => {
  const t = e.state; if (!t || !t.__ten) return;
  navDepth = t.d || 0; navRestoring = true;
  try{
    if (state.activeRoomId && !(t.v === 'rooms' && t.room)){ cleanupRoomSession(); state.activeRoomId = null; }
    if (state.activeDiscussionRoomId && !(t.v === 'discussion' && t.drm)) leaveDiscussionLocal();
    state.view = t.v; state.subject = t.subject; state.studyClass = t.studyClass; state.openNote = t.openNote; state.noteCls = t.noteCls; state.noteSid = t.noteSid; state.openConvoId = t.openConvoId;
    if (t.chatTab) state.chatTab = t.chatTab;
    document.querySelectorAll('.modal-backdrop,.modal-overlay').forEach(m => { try{ closeModal(); }catch(_){} });
    await renderRoute();
  } finally { navRestoring = false; }
});

async function go(view, opts = {}){
  if (['doubts','live','private'].includes(view)) state.chatTab = view;
  state.view = view;
  if (!opts.keep){      // keep:true = pehle se set kiya hua note / subject / chat band mat karo
    state.subject = null;
    state.openNote = null;
    state.noteCls = null;
    state.noteSid = null;
    state.openConvoId = null;
  }
  window.scrollTo({ top:0, behavior:'instant' });
  await renderRoute();
}
function toggleTheme(){
  state.theme = state.theme==='light' ? 'dark' : 'light';
  localStorage.setItem('ten_theme', state.theme);
  document.documentElement.setAttribute('data-theme', state.theme);
  renderChrome();
}

/* ============ CHROME (sidebar / topbar / bottom nav) ============ */
function renderChrome(){
  const sb = document.getElementById('sidebar');
  const isAdmin = state.profile?.role === 'admin';
  sb.innerHTML = `
    <div class="brand">${ICONS.logo}<div class="brand-name">The Extreme<br>Notebook<small>STUDY · ASK · CONNECT</small></div></div>
    ${SIDE_LINKS.map(l=>`<button class="side-link ${state.view===l.id?'active':''}" data-nav="${l.id}">${ICONS[l.icon]}${l.label}</button>`).join('')}
    <div class="side-divider"></div>
    <button class="side-link ${state.view==='profile'?'active':''}" data-nav="profile">${ICONS.profile}Profile</button>
    ${isAdmin ? `<button class="side-link ${state.view==='admin'?'active':''}" data-nav="admin">${ICONS.admin}Admin</button>` : ''}
    <div class="side-foot">
      <button class="side-link" id="themeToggleDesktop">${state.theme==='light'?ICONS.moon:ICONS.sun}${state.theme==='light'?'Dark mode':'Light mode'}</button>
      <button class="side-link" id="logoutDesktop">Log out</button>
    </div>
  `;
  sb.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.nav)));
  document.getElementById('themeToggleDesktop').addEventListener('click', toggleTheme);
  document.getElementById('logoutDesktop').addEventListener('click', async ()=>{ await signOut(); });

  document.getElementById('topbarBrand').innerHTML = `${ICONS.logo}<span>Extreme Notebook</span>`;
  const bell = document.getElementById('bellMobile');
  bell.innerHTML = ICONS.bell + '<span class="badge-dot"></span>';
  bell.onclick = ()=> toast('Notifications coming from the notifications table');
  const themeBtn = document.getElementById('themeToggleMobile');
  themeBtn.innerHTML = state.theme==='light' ? ICONS.moon : ICONS.sun;
  themeBtn.onclick = toggleTheme;

  const bn = document.getElementById('bottomNav');
  bn.innerHTML = BOTTOM_LINKS.map(l=>{
    const active = l.id==='chat' ? ['doubts','live','private'].includes(state.view) : state.view===l.id;
    return `<button class="bn-item ${active?'active':''}" data-nav="${l.id}">${ICONS[l.icon]}${l.label}</button>`;
  }).join('');
  bn.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{
    go(b.dataset.nav==='chat' ? state.chatTab : b.dataset.nav);
  }));

}

/* ============ VIEWS ============ */
// ---- Notes: formatted body, mind map, PDF ----
const MM_COLORS = ['#2F7DF6','#E8981F','#16A34A','#D946EF','#EF4444','#0EA5A4'];
const MM_CSS = '.mm{display:flex;align-items:center;gap:22px;margin:14px 0}'
 + '.mm-root{flex:none;max-width:170px;text-align:center;padding:18px 16px;border-radius:50%/42%;background:linear-gradient(135deg,#6D5BFF,#33C3FF);color:#fff;font-weight:700;font-size:15px;line-height:1.25;box-shadow:0 6px 18px rgba(80,90,255,.35)}'
 + '.mm-branches{display:flex;flex-direction:column;gap:12px;border-left:3px solid #c9d1ff;padding-left:18px}'
 + '.mm-branch{display:flex;align-items:center;gap:12px;position:relative}'
 + '.mm-branch::before{content:"";position:absolute;left:-18px;top:50%;width:18px;height:3px;background:#c9d1ff}'
 + '.mm-b{flex:none;min-width:120px;max-width:170px;padding:8px 12px;border-radius:12px;background:var(--c);color:#fff;font-weight:700;font-size:13px;text-align:center}'
 + '.mm-leaves{list-style:none;margin:0;padding:0 0 0 12px;display:flex;flex-direction:column;gap:5px;border-left:2px solid var(--c)}'
 + '.mm-leaves li{font-size:12.5px;line-height:1.35;padding:4px 9px;border-radius:8px;background:rgba(127,127,127,.12);border:1px solid var(--c)}'
 + '@media(max-width:640px){.mm{flex-direction:column;align-items:stretch}.mm-root{align-self:center;max-width:none}.mm-branch{flex-direction:column;align-items:flex-start}.mm-leaves{padding-left:10px}}';
(function injectNoteStyles(){
  const st = document.createElement('style');
  st.textContent = MM_CSS + '.reader-page h4.note-h{margin:18px 0 6px;font-size:15px}.reader-page ul.note-ul{margin:4px 0 10px 18px;padding:0;line-height:1.6}'
    + '.note-fig{margin:14px 0;text-align:center}.note-fig img{max-width:100%;height:auto;border-radius:12px;border:1px solid rgba(127,127,127,.3);background:#fff}.note-fig figcaption{font-size:12px;opacity:.75;margin-top:4px}'
    + '.mm-block[data-mode=map] .mm-list{display:none}.mm-block[data-mode=list] .mm-map{display:none}.mm-map{overflow-x:auto;border-radius:12px;border:1px solid rgba(127,127,127,.3);background:#fff}.mm-map svg{display:block;min-width:900px;width:100%;height:auto}'
    + '.mm-toggle{display:flex;gap:8px;margin:6px 0 10px}.mm-toggle button{border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;border-radius:999px;padding:5px 12px;font-size:12px;cursor:pointer}'
    + '.mm-block[data-mode=map] .mm-toggle [data-mm=map],.mm-block[data-mode=list] .mm-toggle [data-mm=list]{background:#2F7DF6;color:#fff;border-color:#2F7DF6}';
  document.head.appendChild(st);
})();
function mmWrapText(str, max){
  const words = String(str).split(/\s+/), lines = []; let cur = '';
  for (const w of words){ if (cur && (cur + ' ' + w).length > max){ lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}
function mmSvgText(x, y, lines, size, fill, weight){
  const lh = size + 3, y0 = y - (lines.length - 1) * lh / 2 + size * 0.35;
  return lines.map((l, i) => `<text x="${x}" y="${(y0 + i * lh).toFixed(1)}" font-size="${size}" text-anchor="middle" fill="${fill}" font-weight="${weight}">${esc(l)}</text>`).join('');
}
// Asli mind-map diagram: beech mein chapter, dono taraf branches, har branch ke points
function mindmapSVG(mm){
  const B = mm.branches, SLOT = 48, LW = 250, BW = 170, GAP = 60, W = 1280, cx = W / 2;
  const right = [], left = [];
  B.forEach((b, i) => (i % 2 === 0 ? right : left).push({ b, i }));
  const slots = arr => arr.reduce((t, x) => t + Math.max(1, (x.b.c || []).length), 0);
  const H = Math.max(slots(right), slots(left), 4) * SLOT + 70, cy = H / 2;
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial,Helvetica,sans-serif"><defs><linearGradient id="mmg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6D5BFF"/><stop offset="1" stop-color="#33C3FF"/></linearGradient></defs><rect width="${W}" height="${H}" rx="16" fill="#ffffff"/>`;
  const place = (arr, dir) => {
    let y = (H - slots(arr) * SLOT) / 2;
    arr.forEach(({ b, i }) => {
      const n = Math.max(1, (b.c || []).length), h = n * SLOT, by = y + h / 2, col = MM_COLORS[i % MM_COLORS.length];
      const bx0 = cx + dir * 130, bx1 = bx0 + dir * BW, lx0 = bx1 + dir * GAP, lx1 = lx0 + dir * LW;
      out += `<path d="M${cx + dir * 92},${cy} C${cx + dir * 125},${cy} ${bx0 - dir * 30},${by} ${bx0},${by}" stroke="${col}" stroke-width="4" fill="none"/>`;
      out += `<rect x="${Math.min(bx0, bx1)}" y="${by - 21}" width="${BW}" height="42" rx="12" fill="${col}"/>` + mmSvgText((bx0 + bx1) / 2, by, mmWrapText(b.t, 20).slice(0, 2), 14, '#fff', 'bold');
      (b.c || []).forEach((lf, j) => {
        const ly = y + j * SLOT + SLOT / 2;
        out += `<path d="M${bx1},${by} C${bx1 + dir * 30},${by} ${lx0 - dir * 30},${ly} ${lx0},${ly}" stroke="${col}" stroke-width="2.2" fill="none"/>`;
        out += `<rect x="${Math.min(lx0, lx1)}" y="${ly - 18}" width="${LW}" height="36" rx="9" fill="#fff" stroke="${col}" stroke-width="1.6"/>` + mmSvgText((lx0 + lx1) / 2, ly, mmWrapText(lf, 36).slice(0, 2), 12.5, '#1b2240', 'normal');
      });
      y += h;
    });
  };
  place(right, 1); place(left, -1);
  out += `<ellipse cx="${cx}" cy="${cy}" rx="98" ry="50" fill="url(#mmg)"/>` + mmSvgText(cx, cy, mmWrapText(mm.center || '', 16), 15, '#fff', 'bold');
  return out + '</svg>';
}
function mindmapBlock(mm){
  if (!mm || !Array.isArray(mm.branches) || !mm.branches.length) return '';
  return `<div class="mm-block" data-mode="${window.innerWidth >= 700 ? 'map' : 'list'}">
    <div class="mm-toggle"><button data-mm="map">🕸 Map view</button><button data-mm="list">📋 List view</button></div>
    <div class="mm-map">${mindmapSVG(mm)}</div><div class="mm-list">${mindmapHTML(mm)}</div></div>`;
}
function bindMindmaps(root){
  root.querySelectorAll('.mm-toggle button').forEach(b => b.addEventListener('click', () => { b.closest('.mm-block').dataset.mode = b.dataset.mm; }));
}
function diagramsHTML(list){
  if (!Array.isArray(list) || !list.length) return '';
  return list.filter(d => d && String(d.svg).startsWith('<svg')).map(d =>
    `<figure class="note-fig"><img alt="${esc(d.t || 'diagram')}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.svg)}"><figcaption>${esc(d.t || '')}</figcaption></figure>`).join('');
}
function noteBodyHTML(text){
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  let html = '', inList = false;
  for (const raw of String(text || '').split('\n')){
    const l = raw.trimEnd();
    if (l.startsWith('- ')){ if (!inList){ html += '<ul class="note-ul">'; inList = true; } html += '<li>' + inline(l.slice(2)) + '</li>'; continue; }
    if (inList){ html += '</ul>'; inList = false; }
    if (l.startsWith('## ')) html += '<h4 class="note-h">' + inline(l.slice(3)) + '</h4>';
    else if (l.trim()) html += '<p>' + inline(l) + '</p>';
  }
  return html + (inList ? '</ul>' : '');
}
function mindmapHTML(mm){
  if (!mm || !Array.isArray(mm.branches) || !mm.branches.length) return '';
  return `<div class="mm"><div class="mm-root">${esc(mm.center || '')}</div><div class="mm-branches">${mm.branches.map((b, i) =>
    `<div class="mm-branch" style="--c:${MM_COLORS[i % MM_COLORS.length]}"><div class="mm-b">${esc(b.t)}</div><ul class="mm-leaves">${(b.c || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}</div></div>`;
}
function printNotePdf(n){   // naye tab mein khulta hai -> Print -> "Save as PDF"
  const w = window.open('', '_blank');
  if (!w){ toast('Popup blocked. Allow popups in your browser.'); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(n.title)}</title><style>
    body{font-family:Arial,Helvetica,sans-serif;max-width:800px;margin:24px auto;padding:0 18px;color:#111;line-height:1.55}
    h1{font-size:22px;margin:0 0 4px}.meta{color:#555;font-size:13px;margin-bottom:14px}
    h4.note-h{margin:16px 0 6px;color:#1d4ed8;font-size:15px}ul.note-ul{margin:4px 0 8px 18px;padding:0}p{margin:6px 0}
    ${MM_CSS}.mm-root,.mm-b{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .foot{margin-top:22px;border-top:1px solid #ddd;padding-top:8px;color:#777;font-size:11px}
    .note-fig{margin:12px 0;text-align:center;page-break-inside:avoid}.note-fig img{max-width:100%}.note-fig figcaption{font-size:11px;color:#666}svg{max-width:100%;height:auto}
  </style></head><body><h1>${esc(n.title)}</h1>
  <div class="meta">${esc(n.subjects?.name || '')}</div>
  ${n.excerpt ? `<p><em>${esc(n.excerpt)}</em></p>` : ''}${noteBodyHTML(n.content)}
  ${n.diagrams && n.diagrams.length ? `<h4 class="note-h">Diagrams</h4>${diagramsHTML(n.diagrams)}` : ''}
  ${n.mindmap ? `<h4 class="note-h">Mind map</h4><div style="page-break-inside:avoid">${mindmapSVG(n.mindmap)}</div>` : ''}
  <div class="foot">The Extreme Notebook · Study notes</div></body></html>`);
  w.document.close(); w.focus();
  setTimeout(() => { try{ w.print(); }catch(e){} }, 400);
}
function noteCardHTML(n){
  const bookmarked = state.bookmarkIds.has(n.id);
  const isAdmin = state.profile?.role === 'admin';
  return `<div class="card note-card" data-note="${n.id}">
    <div class="note-tags">${(n.tags||[]).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}${n.is_premium?'<span class="tag" style="background:var(--amber-soft);color:#7A5410;">Premium</span>':''}${n.file_url?'<span class="tag">📎 File</span>':''}${n.mindmap?'<span class="tag">🧠 Mind map</span>':''}${n.diagrams&&n.diagrams.length?'<span class="tag">📊 Diagram</span>':''}<span class="tag" style="background:var(--hair);color:var(--ink-soft);">${esc(n.subjects?.name||'General')}</span></div>
    <p class="note-title">${esc(n.title)}</p>
    <p class="note-excerpt">${esc(n.excerpt||'')}</p>
    <div class="note-foot">
      <span>${esc(n.topics?.name||'')}</span>
      <div class="note-actions">
        <button class="icon-btn small" data-bookmark="${n.id}" aria-label="Bookmark" style="${bookmarked?'color:var(--amber);border-color:var(--amber);':''}">${ICONS.bookmark}</button>
        ${isAdmin && n.is_public ? `<button class="icon-btn small danger" data-delete-note="${n.id}" aria-label="Delete">${ICONS.stop}</button>` : ''}
      </div>
    </div>
  </div>`;
}
function bindNoteCards(scope){
  scope.querySelectorAll('[data-note]').forEach(c=>c.addEventListener('click', e=>{
    if (e.target.closest('[data-bookmark]') || e.target.closest('[data-delete-note]')) return;
    state.openNote = c.dataset.note; go('notes', { keep:true });
  }));
  scope.querySelectorAll('[data-delete-note]').forEach(b=>b.addEventListener('click', async e=>{
    e.stopPropagation();
    if (!confirm('Delete this note for everyone? This cannot be undone.')) return;
    await deleteNote(b.dataset.deleteNote);
    await loadNotes();
    renderRoute();
    toast('Note deleted');
  }));
  scope.querySelectorAll('[data-bookmark]').forEach(b=>b.addEventListener('click', async e=>{
    e.stopPropagation();
    if (!requireAuth()) return;
    await toggleBookmark(b.dataset.bookmark);
    toast(state.bookmarkIds.has(b.dataset.bookmark) ? 'Note bookmarked' : 'Bookmark removed');
    renderRoute();
  }));
}

function questionCardHTML(q){
  const liked = state.session && q.likeUserIds.includes(state.session.user.id);
  return `<div class="card q-card" data-q="${q.id}">
    <div class="q-head"><div class="avatar" data-viewprofile="${q.author_id}" style="cursor:pointer;overflow:hidden;">${avatarInner(q.profiles)}</div>
      <div><p class="q-user" data-viewprofile="${q.author_id}" style="cursor:pointer;">${esc(q.profiles?.name||q.profiles?.username||'Unknown')}${roleBadge(q.profiles)}</p><p class="q-meta">${esc(q.subjects?.name||'General')} · ${fmtRelative(q.created_at)}</p></div>
    </div>
    <p class="q-text">${esc(q.content)}</p>
    <div class="q-foot">
      <button data-like="${q.id}" class="${liked?'liked':''}">${ICONS.heart} ${q.likeUserIds.length}</button>
      <button data-toggle-answers="${q.id}">${ICONS.reply} ${q.answers.length} ${q.answers.length===1?'answer':'answers'}</button>
      <button data-report="question:${q.id}">${ICONS.flag} Report</button>
    </div>
    <div id="answers-${q.id}">
      ${q.answers.map(a=>`
        <div class="answer">
          <div class="answer-head"><div class="avatar sm" data-viewprofile="${a.author_id}" style="cursor:pointer;overflow:hidden;">${avatarInner(a.profiles)}</div><span class="answer-user" data-viewprofile="${a.author_id}" style="cursor:pointer;">${esc(a.profiles?.name||a.profiles?.username)}${roleBadge(a.profiles)}</span>${a.is_helpful?'<span class="helpful-badge">Helpful</span>':''}</div>
          <p style="margin:0 0 0 36px;color:var(--ink-soft);">${esc(a.content)}</p>
        </div>`).join('')}
      <div style="display:flex;gap:8px;padding:10px 0 0 0;">
        <input type="text" placeholder="Write an answer..." data-answer-input="${q.id}" style="flex:1;border:1px solid var(--hair-strong);border-radius:9px;padding:8px 10px;font-size:13px;background:var(--paper);color:var(--ink);">
        <button class="btn btn-secondary btn-sm" data-answer-send="${q.id}">Reply</button>
      </div>
    </div>
  </div>`;
}
function bindQuestionCards(scope){
  scope.querySelectorAll('[data-viewprofile]').forEach(el=>el.addEventListener('click', e=>{
    e.stopPropagation();
    openUserProfileModal(el.dataset.viewprofile);
  }));
  scope.querySelectorAll('[data-like]').forEach(b=>b.addEventListener('click', async ()=>{
    if (!requireAuth()) return;
    const q = state.questions.find(x=>x.id===b.dataset.like);
    const liked = q.likeUserIds.includes(state.session.user.id);
    // Update locally first for instant feedback, sync to the server in the background.
    if (liked) q.likeUserIds = q.likeUserIds.filter(id=>id!==state.session.user.id);
    else q.likeUserIds = [...q.likeUserIds, state.session.user.id];
    renderRoute();
    toggleLike(q.id, liked).catch(()=>{ toast('Could not save like, try again'); });
  }));
  scope.querySelectorAll('[data-report]').forEach(b=>b.addEventListener('click', async ()=>{
    if (!requireAuth()) return;
    const [type,id] = b.dataset.report.split(':');
    await fileReport(type, id, 'flagged from public chat');
    toast('Reported to moderators');
  }));
  scope.querySelectorAll('[data-answer-send]').forEach(b=>b.addEventListener('click', async ()=>{
    if (!requireAuth()) return;
    const input = scope.querySelector(`[data-answer-input="${b.dataset.answerSend}"]`);
    const val = input.value.trim();
    if (!val) { toast('Write an answer first'); return; }
    input.value = '';
    const q = state.questions.find(x=>x.id===b.dataset.answerSend);
    // Show it instantly using the current user's own profile, then confirm with the server.
    q.answers.push({ question_id: q.id, author_id: state.session.user.id, content: val, is_helpful:false, created_at: new Date().toISOString(), profiles: { username: state.profile.username, name: state.profile.name } });
    renderRoute();
    postAnswer(q.id, val).catch(()=>{ toast('Could not send answer, try again'); });
  }));
}

async function renderHome(){
  const el = document.getElementById('view-home');
  el.innerHTML = `
    <div class="hero">
      <div class="hero-inner">
        <p class="hero-eyebrow">The Extreme Notebook</p>
        <h1>Your knowledge.<br>Your notebook.<br>Your community.</h1>
        <p>Study subject-wise or exam-wise, keep notes in one place, ask doubts in public, and message the community — all from a single notebook.</p>
        <div class="hero-ctas">
          <button class="btn btn-primary" data-nav="study">${ICONS.study} Start studying</button>
          <button class="btn btn-ghost-light" data-nav="doubts">${ICONS.doubts} Join community</button>
        </div>
      </div>
    </div>
    <div class="grid-4" style="margin-bottom:20px;">
      <div class="tile subject-card" data-nav="test"><div class="tile-icon" style="background:var(--paper);font-size:20px;">${ICONS.clipboard}</div><div class="subject-info"><p class="tile-name">Test</p><p class="tile-meta">Practice</p></div></div>
      <div class="tile subject-card" data-nav="livetest"><div class="tile-icon" style="background:var(--paper);font-size:20px;">${ICONS.timer}</div><div class="subject-info"><p class="tile-name">Live Test</p><p class="tile-meta">Hosted by admin</p></div></div>
      <div class="tile subject-card" data-nav="rooms"><div class="tile-icon" style="background:var(--paper);font-size:20px;">${ICONS.rooms}</div><div class="subject-info"><p class="tile-name">Study Rooms</p><p class="tile-meta">Study with friends</p></div></div>
      <div class="tile subject-card" data-nav="discussion"><div class="tile-icon" style="background:var(--paper);font-size:20px;">${ICONS.debate}</div><div class="subject-info"><p class="tile-name">Discussion Rooms</p><p class="tile-meta">Debate &amp; compete</p></div></div>
    </div>
    <div class="section-head"><h2>Subjects</h2><a href="#" data-nav="study">View all</a></div>
    <div class="grid-4" id="homeSubjects"></div>
    <div class="section-head"><h2>Recent notes</h2><a href="#" data-nav="notes">View all</a></div>
    <div id="homeNotes"></div>
    <div class="section-head"><h2>Latest doubts</h2><a href="#" data-nav="doubts">View all</a></div>
    <div id="homeDoubts"></div>
  `;
  el.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.nav)));
  el.querySelector('#homeSubjects').innerHTML = state.subjects.slice(0,4).map(s=>`
    <div class="tile subject-card" data-subj="${s.id}" data-ic="${s.icon || '📘'}">
      <div class="tile-icon" style="background:var(--paper);font-size:20px;">${s.icon||'📘'}</div>
      <div class="subject-info"><p class="tile-name">${esc(s.name)}</p><p class="tile-meta">${(s.topics||[]).length} topics</p></div>
    </div>`).join('') || `<div class="empty"><p>No subjects yet — an admin can add some from Supabase.</p></div>`;
  el.querySelectorAll('[data-subj]').forEach(c=>c.addEventListener('click',()=>{ state.subject=c.dataset.subj; go('study', { keep:true }); }));
  el.querySelector('#homeNotes').innerHTML = state.notes.slice(0,2).map(noteCardHTML).join('') || `<div class="empty"><p>No notes yet.</p></div>`;
  bindNoteCards(el.querySelector('#homeNotes'));
  el.querySelector('#homeDoubts').innerHTML = state.questions.slice(0,1).map(questionCardHTML).join('') || `<div class="empty"><p>No doubts yet.</p></div>`;
  bindQuestionCards(el.querySelector('#homeDoubts'));
}

// ---- Study: Class -> Subject -> Chapters (NCERT syllabus) ----
const STUDY_CLASSES = ['LKG','UKG','1','2','3','4','5','6','7','8','9','10','11','12'];
const studyClassLabel = c => (c === 'LKG' || c === 'UKG') ? c : 'Class ' + c;
const studyShortName = sub => String(sub.name).replace(/^Class \S+ · /, '').replace(/ \((Old|New)\)$/, '');
const STUDY_EDITION_LABEL = { new: '🆕 New syllabus · new books', old: '📚 Old syllabus · old books' };
function renderStudy(){ renderStudyInner(); navPush(); }
function renderStudyInner(){
  const el = document.getElementById('view-study');
  const subs = state.subjects || [];
  const sortTopics = list => [...(list || [])].sort((x, y) => (x.position ?? 99999) - (y.position ?? 99999) || x.id - y.id);

  // 3) Chapters
  if (state.subject){
    const sub = subs.find(x => String(x.id) === String(state.subject));
    if (!sub){ state.subject = null; return renderStudy(); }
    const cl = sub.class_level;
    const noteFor = t => (state.notes || []).find(n => n.topic_id === t.id);
    const rows = sortTopics(sub.topics).map(t => {
      const nn = noteFor(t);
      return `<div class="topic-row" data-chnote="${nn ? nn.id : ''}" style="cursor:pointer;"><div><p class="topic-name">${t.position ? t.position + '. ' : ''}${esc(t.name)}</p></div>
        ${nn ? `<span class="tag">📝 Notes · 🧠 Map${nn.diagrams && nn.diagrams.length ? ' · 📊' : ''}</span>` : '<span class="topic-meta" style="opacity:.6;font-size:12px;">Soon</span>'}<span class="chev">${ICONS.chev}</span></div>`;
    }).join('');
    el.innerHTML = `
      <div class="crumb"><button id="stBack0">Study</button>${cl ? ` / <button id="stBack1">${esc(studyClassLabel(cl))}</button>` : ''} / <span>${esc(studyShortName(sub))}</span></div>
      <div class="section-head"><h2>${sub.icon || ''} ${esc(studyShortName(sub))}</h2></div>
      ${sub.book ? `<p class="tile-meta" style="margin:-6px 0 12px;">📖 ${esc(sub.book)}${sub.board ? ' · ' + esc(sub.board) : ''}${sub.edition ? ' · ' + (sub.edition === 'new' ? 'New syllabus' : 'Old syllabus') : ''}</p>` : ''}
      <div class="card" style="padding:6px 16px;">${rows || '<p class="topic-meta" style="padding:14px 0;">No chapters added yet.</p>'}</div>`;
    el.querySelectorAll('[data-chnote]').forEach(r => r.addEventListener('click', () => {
      if (r.dataset.chnote){ state.openNote = r.dataset.chnote; go('notes', { keep:true }); }
      else toast('Notes for this chapter are coming soon 📚');
    }));
    el.querySelector('#stBack0').addEventListener('click', () => { state.subject = null; state.studyClass = null; renderStudy(); });
    el.querySelector('#stBack1')?.addEventListener('click', () => { state.subject = null; state.studyClass = cl; if (sub.edition) state.studyEdition = sub.edition; renderStudy(); });
    return;
  }

  const classesPresent = STUDY_CLASSES.filter(c => subs.some(x => x.class_level === c));
  const others = subs.filter(x => !x.class_level);

  // Koi class set nahi hai (purana data) -> pehle jaisi simple list
  if (!classesPresent.length) state.studyClass = '__other';

  // 2) Subjects of one class
  if (state.studyClass){
    const isOther = state.studyClass === '__other';
    const all = isOther ? others : subs.filter(x => x.class_level === state.studyClass);
    const editions = [...new Set(all.map(x => x.edition).filter(Boolean))];
    if (editions.length > 1 && !editions.includes(state.studyEdition)) state.studyEdition = editions.includes('new') ? 'new' : editions[0];
    const list = editions.length > 1 ? all.filter(x => !x.edition || x.edition === state.studyEdition) : all;
    el.innerHTML = `
      ${classesPresent.length ? `<div class="crumb"><button id="stBack0">Study</button> / <span>${isOther ? 'Other' : esc(studyClassLabel(state.studyClass))}</span></div>` : ''}
      <div class="section-head"><h2>${isOther ? (classesPresent.length ? 'Other subjects' : 'Study') : esc(studyClassLabel(state.studyClass))}</h2></div>
      ${editions.length > 1 ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:-4px 0 14px;">${['new','old'].filter(e => editions.includes(e)).map(e => `<button class="btn ${state.studyEdition === e ? 'btn-primary' : 'btn-secondary'} btn-sm" data-edition="${e}">${STUDY_EDITION_LABEL[e]}</button>`).join('')}</div>` : ''}
      <div id="subjList"></div>`;
    el.querySelectorAll('[data-edition]').forEach(b => b.addEventListener('click', () => { state.studyEdition = b.dataset.edition; renderStudy(); }));
    el.querySelector('#subjList').innerHTML = list.map(x => `
      <div class="card subject-card" data-subj="${x.id}" data-ic="${x.icon || '📘'}">
        <div class="tile-icon" style="background:var(--paper);font-size:20px;">${x.icon || '📘'}</div>
        <div class="subject-info"><p class="tile-name">${esc(isOther ? x.name : studyShortName(x))}</p><p class="tile-meta">${x.book ? esc(x.book) + ' · ' : ''}${(x.topics || []).length} chapters</p></div>
        <span class="chev">${ICONS.chev}</span>
      </div>`).join('') || `<div class="empty"><p>No subjects yet.</p></div>`;
    el.querySelector('#stBack0')?.addEventListener('click', () => { state.studyClass = null; renderStudy(); });
    el.querySelectorAll('[data-subj]').forEach(c => c.addEventListener('click', () => { state.subject = c.dataset.subj; renderStudy(); }));
    return;
  }

  // 1) Class picker
  el.innerHTML = `
    <div class="section-head"><h2>Study</h2></div>
    <p class="tile-meta" style="margin:-6px 0 12px;">Choose your class</p>
    <div id="classGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px;"></div>`;
  const tiles = classesPresent.map(c => {
    const n = subs.filter(x => x.class_level === c).length;
    return `<div class="card" data-cls="${c}" style="cursor:pointer;text-align:center;padding:16px 8px;"><p class="tile-name" style="font-size:17px;">${esc(studyClassLabel(c))}</p><p class="tile-meta">${n} subject${n > 1 ? 's' : ''}</p></div>`;
  });
  if (others.length) tiles.push(`<div class="card" data-cls="__other" style="cursor:pointer;text-align:center;padding:16px 8px;"><p class="tile-name" style="font-size:17px;">Other</p><p class="tile-meta">${others.length} subject${others.length > 1 ? 's' : ''}</p></div>`);
  el.querySelector('#classGrid').innerHTML = tiles.join('');
  el.querySelectorAll('[data-cls]').forEach(c => c.addEventListener('click', () => { state.studyClass = c.dataset.cls; renderStudy(); }));
}

function renderNotes(){ renderNotesInner(); navPush(); }
function renderNotesInner(){
  const el = document.getElementById('view-notes');
  const all = state.notes || [];
  const clsOf = n => n.subjects?.class_level || '__other';
  const sidOf = n => String(n.subject_id || 'none');
  const clsName = c => c === '__other' ? 'Other' : studyClassLabel(c);
  const subName = n => n.subjects?.name ? studyShortName(n.subjects) : 'General';
  const open = state.openNote ? all.concat(state.myNotes || []).find(x => x.id === state.openNote) : null;
  if (state.openNote && !open) state.openNote = null;
  if (open){ state.noteCls = clsOf(open); state.noteSid = sidOf(open); }
  const crumb = `<div class="crumb"><button data-go="root">Notes</button>${state.noteCls ? ` / <button data-go="cls">${esc(clsName(state.noteCls))}</button>` : ''}</div>`;
  const bindCrumb = () => el.querySelectorAll('[data-go]').forEach(x => x.addEventListener('click', () => {
    state.openNote = null; state.noteSid = null; if (x.dataset.go === 'root') state.noteCls = null; renderNotes();
  }));
  const tile = (attr, val, title, sub) => `<div class="card" ${attr}="${esc(val)}" style="cursor:pointer;text-align:center;padding:16px 8px;"><p class="tile-name">${esc(title)}</p><p class="tile-meta">${esc(sub)}</p></div>`;
  const grid = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;';

  // 1) Class
  if (!state.noteCls){
    const classes = [...STUDY_CLASSES, '__other'].filter(c => all.some(n => clsOf(n) === c));
    el.innerHTML = `
      <div class="section-head"><h2>Notes</h2>${state.profile?.role==='admin'?`<a href="#" id="newNoteLink">+ New note</a>`:''}</div>
      <div class="search-bar">${ICONS.search}<input placeholder="Search chapter" id="noteSearch"></div>
      <p class="tile-meta" id="noteHint" style="margin:0 0 10px;">Choose your class</p>
      <div id="noteGrid" style="${grid}">${classes.map(c => tile('data-ncls', c, clsName(c), all.filter(n => clsOf(n) === c).length + ' notes')).join('')}</div>
      <div id="notesList"></div>
      ${classes.length ? '' : '<div class="empty"><p>No notes loaded.</p><button class="btn btn-secondary btn-sm" id="noteReload">Reload</button></div>'}`;
    el.querySelector('#newNoteLink')?.addEventListener('click', openNewNoteModal);
    el.querySelector('#noteReload')?.addEventListener('click', async () => { await loadNotes(); renderNotes(); });
    el.querySelectorAll('[data-ncls]').forEach(c => c.addEventListener('click', () => { state.noteCls = c.dataset.ncls; try{ if (parseInt(state.noteCls, 10)) localStorage.setItem('ten_class', state.noteCls); }catch(e){} renderNotes(); }));
    el.querySelector('#noteSearch').addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase(), list = el.querySelector('#notesList');
      el.querySelector('#noteGrid').style.display = el.querySelector('#noteHint').style.display = q ? 'none' : '';
      list.innerHTML = q ? (all.filter(n => (n.title + ' ' + (n.subjects?.name || '') + ' ' + (n.topics?.name || '')).toLowerCase().includes(q)).slice(0, 40).map(noteCardHTML).join('') || '<div class="empty"><p>No notes match your search.</p></div>') : '';
      bindNoteCards(list);
    });
    return;
  }
  const inClass = all.filter(n => clsOf(n) === state.noteCls);

  // 2) Book
  if (!state.noteSid){
    const ids = [...new Set(inClass.map(sidOf))];
    el.innerHTML = `${crumb}<div class="section-head"><h2>Books</h2></div><div style="${grid}">${ids.map(id => {
      const list = inClass.filter(n => sidOf(n) === id), sub = state.subjects.find(x => String(x.id) === id);
      return tile('data-nsid', id, subName(list[0]), (sub?.book ? sub.book + ' · ' : '') + list.length + ' notes');
    }).join('')}</div>`;
    bindCrumb();
    el.querySelectorAll('[data-nsid]').forEach(c => c.addEventListener('click', () => { state.noteSid = c.dataset.nsid; renderNotes(); }));
    return;
  }

  // 3) Chapters (left) + reading (right)
  const chapters = inClass.filter(n => sidOf(n) === state.noteSid).sort((x, y) => (x.topics?.position || 999) - (y.topics?.position || 999));
  if (open && !chapters.some(n => n.id === open.id)) chapters.push(open);
  const mode = state.noteMode || 'notes';
  const modes = n => [['notes','📝 Notes'], n.mindmap && ['map','🧠 Mind map'], n.diagrams?.length && ['diag','📊 Diagrams']].filter(Boolean);
  const canRead = open && (!open.is_premium || ['premium','admin'].includes(state.profile?.role));
  const cur = open && modes(open).some(m => m[0] === mode) ? mode : 'notes';
  let reader = '<div class="empty"><p>Choose Notes or Mind map under a chapter.</p></div>';
  if (open) reader = !canRead
    ? '<div class="hidden-panel"><h3>Premium note</h3><p>Upgrade to premium to read this note.</p><button class="btn btn-primary btn-sm" id="unlockBtn">Upgrade</button></div>'
    : `<div class="reader-page"><h3>${esc(open.title)}</h3>${
        cur === 'map' ? mindmapBlock(open.mindmap) : cur === 'diag' ? diagramsHTML(open.diagrams)
        : `<p><em>${esc(open.excerpt || '')}</em></p>${open.content ? noteBodyHTML(open.content) : '<p>No further content added for this note yet.</p>'}${open.file_url ? `<a href="${esc(open.file_url)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">📎 Open attached file</a>` : ''}`
      }</div>
      <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;">
        <button class="btn btn-secondary btn-sm" data-bookmark="${open.id}">${state.bookmarkIds.has(open.id)?'Bookmarked':'Bookmark'}</button>
        <button class="btn btn-primary btn-sm" id="noteDlPdf">📄 Download PDF</button>
        <button class="btn btn-secondary btn-sm" id="noteExplain">🗣️ Mujhe samjhao</button>
        <button class="btn btn-secondary btn-sm" id="noteCards">🃏 5 revision cards</button>
        ${state.profile?.role === 'admin' && open.is_public ? `<button class="btn btn-danger btn-sm" data-delete-note="${open.id}">Delete</button>` : ''}
      </div>`;
  el.innerHTML = `${crumb}<div class="section-head"><h2>${chapters[0] ? esc(subName(chapters[0])) : 'Chapters'}</h2></div>
    <div class="nb-split">
      <div class="nb-list">${chapters.map(n => `<div class="nb-ch ${open?.id === n.id ? 'on' : ''}">
        <p class="topic-name">${n.topics?.position ? n.topics.position + '. ' : ''}${esc(n.topics?.name || n.title)}</p>
        ${modes(n).map(([m, label]) => `<button class="nb-opt ${open?.id === n.id && cur === m ? 'on' : ''}" data-open="${n.id}" data-mode="${m}">${label}</button>`).join('')}
      </div>`).join('') || '<p class="topic-meta">No chapters yet.</p>'}</div>
      <div class="nb-read" id="nbRead">${reader}</div>
    </div>`;
  bindCrumb();
  el.querySelectorAll('[data-open]').forEach(x => x.addEventListener('click', () => {
    state.openNote = x.dataset.open; state.noteMode = x.dataset.mode;
    const top = el.querySelector('.nb-list').scrollTop;
    renderNotes();
    el.querySelector('.nb-list').scrollTop = top;
    if (window.innerWidth < 900) el.querySelector('#nbRead').scrollIntoView();
  }));
  bindMindmaps(el);
  bindNoteCards(el.querySelector('#nbRead'));
  el.querySelector('#noteDlPdf')?.addEventListener('click', () => printNotePdf(open));
  el.querySelector('#noteExplain')?.addEventListener('click', () => openCoach({ topic: open.title, context: open.content || '', mode: 'explain' }));
  el.querySelector('#noteCards')?.addEventListener('click', () => makeCards(open));
  el.querySelector('#unlockBtn')?.addEventListener('click', openUpgradeModal);
}

function openNewNoteModal(){
  if (!requireAuth()) return;
  if (state.profile?.role !== 'admin'){ toast('Only admins can create notes'); return; }
  openModal(`
    <div class="modal">
      <h3>Create a note</h3>
      <label>Title</label><input id="mTitle" placeholder="e.g. Newton's Three Laws">
      <label>Subject</label>
      <select id="mSubject">${state.subjects.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <label>Short summary</label><textarea id="mExcerpt" rows="2" placeholder="One or two sentences"></textarea>
      <label>Full content</label><textarea id="mContent" rows="4" placeholder="Write your notes here"></textarea>
      <label>Attach a file (PDF or image, optional)</label><input type="file" id="mFile" accept=".pdf,image/*">
      <label style="display:flex;align-items:center;gap:8px;margin-top:4px;"><input type="checkbox" id="mPremium" style="width:auto;margin:0;"> Mark as Premium (only paid users can read it)</label>
      <div id="noteUploadStatus" style="font-size:12px;color:var(--ink-faint);margin:8px 0;"></div>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelNote">Cancel</button>
        <button class="btn btn-primary" id="saveNote">Save note</button>
      </div>
    </div>
  `);
  document.getElementById('cancelNote').addEventListener('click', closeModal);
  document.getElementById('saveNote').addEventListener('click', async ()=>{
    const title = document.getElementById('mTitle').value.trim();
    if (!title){ toast('Give your note a title'); return; }
    const saveBtn = document.getElementById('saveNote');
    saveBtn.disabled = true; saveBtn.textContent = 'Saving...';
    try{
      let fileUrl = null;
      const file = document.getElementById('mFile').files[0];
      if (file){
        document.getElementById('noteUploadStatus').textContent = 'Uploading file...';
        fileUrl = await uploadNoteFile(file);
      }
      await createNote({
        title,
        excerpt: document.getElementById('mExcerpt').value.trim(),
        content: document.getElementById('mContent').value.trim(),
        subjectId: document.getElementById('mSubject').value,
        isPremium: document.getElementById('mPremium').checked,
        fileUrl,
      });
      closeModal();
      toast('Note created');
      await loadNotes();
      go('notes');
    }catch(err){
      saveBtn.disabled = false; saveBtn.textContent = 'Save note';
      toast(err.message || 'Could not save note — make sure the "attachments" storage bucket exists');
    }
  });
}

function chatTabsHTML(){
  const tabs = [{id:'doubts',label:'Public'},{id:'live',label:'Live'},{id:'private',label:'Chats'}];
  return `<div class="chat-tabs">${tabs.map(t=>`<button class="chat-tab ${state.chatTab===t.id?'active':''}" data-tab="${t.id}">${t.label}</button>`).join('')}</div>`;
}
function bindChatTabs(scope){ scope.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.tab))); }

function renderDoubts(){
  const el = document.getElementById('view-doubts');
  const isAdmin = state.profile?.role === 'admin';
  el.innerHTML = `
    ${chatTabsHTML()}
    <div class="private-toolbar">
      <p class="hint">${state.questions.length} open doubts from the community</p>
      <button class="icon-btn" id="doubtAppearanceBtn" title="Chat appearance">${ICONS.palette}</button>
    </div>
    <div id="qList" class="chat-appearance-scope"></div>
    <div class="composer">
      <select id="askSubject" style="border:none;background:var(--paper);border-radius:9px;font-size:12.5px;padding:6px;">${state.subjects.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <textarea rows="1" id="askInput" placeholder="Ask your doubt..."></textarea>
      <button class="send-btn" id="askSend">${ICONS.send}</button>
    </div>
  `;
  bindChatTabs(el);
  loadAppSetting('doubt_chat_appearance').then(v => applyChatAppearanceTo(el.querySelector('#qList'), v));
  el.querySelector('#doubtAppearanceBtn').addEventListener('click', async ()=>{
    const current = await loadAppSetting('doubt_chat_appearance');
    openChatAppearanceModal({
      title: 'Doubt Chat appearance',
      lockNote: 'Only host can change theme',
      canEdit: isAdmin,
      current,
      onSave: async (value)=>{ await saveAppSetting('doubt_chat_appearance', value); applyChatAppearanceTo(el.querySelector('#qList'), value); }
    });
  });
  el.querySelector('#qList').innerHTML += state.questions.length ? state.questions.map(questionCardHTML).join('') : `<div class="empty"><p>No doubts yet. Be the first to ask one.</p></div>`;
  bindQuestionCards(el.querySelector('#qList'));
  el.querySelector('#askSend').addEventListener('click', async ()=>{
    if (!requireAuth()) return;
    const input = el.querySelector('#askInput');
    const val = input.value.trim();
    if (!val){ toast('Write your question first'); return; }
    const subjectId = el.querySelector('#askSubject').value;
    input.value = '';
    const subj = state.subjects.find(s=>String(s.id)===String(subjectId));
    state.questions.unshift({ id:'temp-'+Date.now(), author_id: state.session.user.id, content: val, created_at: new Date().toISOString(), profiles:{ username: state.profile.username, name: state.profile.name }, subjects: subj ? { name: subj.name } : null, answers:[], likeUserIds:[] });
    renderRoute();
    postQuestion(val, subjectId).then(async ()=>{ await loadQuestions(); if (state.view==='doubts'||state.view==='home'||state.view==='dashboard') renderRoute(); }).catch(()=>{ toast('Could not post question, try again'); });
  });
}

async function renderLive(){
  const el = document.getElementById('view-live');
  const isAdmin = state.profile?.role === 'admin';
  el.innerHTML = `
    ${chatTabsHTML()}
    <div class="thread-header">
      <div class="avatar" style="background:var(--green);">SR</div>
      <div class="info"><p class="name">Study room · Everyone</p><p class="status">Live · realtime</p></div>
      <button class="icon-btn" id="liveAppearanceBtn" title="Chat appearance">${ICONS.palette}</button>
      ${isAdmin ? `<button class="icon-btn danger" id="clearLiveBtn" aria-label="Clear all live chat messages">${ICONS.stop}</button>` : ''}
    </div>
    <div id="liveMessages" class="chat-appearance-scope"></div>
    <div class="composer">
      <textarea rows="1" id="liveInput" placeholder="${state.session? 'Message the room...' : 'Log in to send a message'}" ${state.session?'':'disabled'}></textarea>
      <button class="send-btn" id="liveSend">${ICONS.send}</button>
    </div>
  `;
  bindChatTabs(el);
  drawLiveMessages();
  loadAppSetting('live_chat_appearance').then(v => applyChatAppearanceTo(el.querySelector('#liveMessages'), v));
  el.querySelector('#liveAppearanceBtn').addEventListener('click', async ()=>{
    const current = await loadAppSetting('live_chat_appearance');
    openChatAppearanceModal({
      title: 'Live Chat appearance',
      lockNote: 'Only host can change theme',
      canEdit: isAdmin,
      current,
      onSave: async (value)=>{ await saveAppSetting('live_chat_appearance', value); applyChatAppearanceTo(el.querySelector('#liveMessages'), value); }
    });
  });
  el.querySelector('#clearLiveBtn')?.addEventListener('click', ()=>{
    openModal(`
      <div class="modal">
        <h3>Clear all live chat messages?</h3>
        <p>This deletes every message in Live chat for everyone. This action cannot be undone.</p>
        <div class="modal-actions"><button class="btn btn-secondary" id="cancelClearLive">Cancel</button><button class="btn btn-danger" id="confirmClearLive">Delete all</button></div>
      </div>
    `);
    document.getElementById('cancelClearLive').addEventListener('click', closeModal);
    document.getElementById('confirmClearLive').addEventListener('click', async ()=>{
      await supabase.from('live_messages').delete().not('id','is', null);
      state.liveMessages = [];
      closeModal();
      toast('Live chat cleared');
      renderRoute();
    });
  });
  el.querySelector('#liveSend').addEventListener('click', async ()=>{
    if (!requireAuth()) return;
    const inp = el.querySelector('#liveInput');
    const val = inp.value.trim();
    if (!val) return;
    inp.value = '';
    // Optimistic UI: show the message immediately, don't wait for the network
    // round-trip or the realtime event — this is what removes the "reload to
    // see your own message" delay.
    const tempId = 'temp-'+Date.now();
    const temp = { id: tempId, user_id: state.session.user.id, content: val, created_at: new Date().toISOString(), profiles: state.profile, pending: true };
    state.liveMessages.push(temp);
    drawLiveMessages();
    try{
      const real = await sendLiveMessage(val);
      const i = state.liveMessages.findIndex(m=>m.id===tempId);
      if (i>-1) state.liveMessages[i] = real;
      drawLiveMessages();
    }catch(err){
      state.liveMessages = state.liveMessages.filter(m=>m.id!==tempId);
      drawLiveMessages();
      inp.value = val;
      toast('Message failed to send — try again');
    }
  });
}
function drawLiveMessages(){
  const wrap = document.getElementById('liveMessages');
  if (!wrap) return;
  if (state.liveMessages.length===0){ wrap.innerHTML = `<div class="empty"><p>No messages yet. Say hello!</p></div>`; return; }
  const myId = state.session?.user?.id;
  wrap.innerHTML = chatBubblesHTML(state.liveMessages, myId, { idKey:'user_id' });
  wrap.querySelectorAll('[data-viewprofile]').forEach(el=>el.addEventListener('click',()=>openUserProfileModal(el.dataset.viewprofile)));
  wrap.scrollTop = wrap.scrollHeight;
}

/* ---- private chat ---- */
async function renderPrivate(){
  const el = document.getElementById('view-private');
  if (!state.session){
    el.innerHTML = `${chatTabsHTML()}<div class="empty"><p>Log in to use chats.</p></div>`;
    bindChatTabs(el);
    return;
  }
  if (state.privateLocked){ renderPinScreen(el); return; }
  if (state.openConvoId){ await renderThread(el); return; }

  el.innerHTML = `
    ${chatTabsHTML()}
    <div class="private-toolbar">
      <p class="hint">${state.privateHidden ? 'No conversations yet. Tap + to start one.' : 'Just between you two'}</p>
      <div style="display:flex;gap:8px;">
        ${state.privateHidden ? '' : `<button class="icon-btn" id="newConvoBtn" aria-label="New chat">${ICONS.plus}</button>
        <button class="icon-btn" id="lockToggle" aria-label="Lock chats">${ICONS.lock}</button>`}
        <button class="star-btn ${state.privateHidden?'hidden-state':''}" id="starBtn" aria-label="Star">${ICONS.star}</button>
      </div>
    </div>
    <div id="privateBody"></div>
  `;
  bindChatTabs(el);
  const body = el.querySelector('#privateBody');
  if (!state.privateHidden){
    const incoming = await loadIncomingFriendRequests();
    if (incoming.length){
      const banner = document.createElement('div');
      banner.className = 'card';
      banner.innerHTML = `
        <p style="font-size:12.5px;font-weight:600;margin:0 0 8px;">Friend requests</p>
        ${incoming.map(r=>`
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--hair);">
            <span style="font-size:13px;">${esc(r.profiles?.name || r.profiles?.username || 'Someone')}</span>
            <span style="display:flex;gap:6px;">
              <button class="btn btn-secondary btn-sm" data-decline-fr="${r.id}">Decline</button>
              <button class="btn btn-primary btn-sm" data-accept-fr="${r.id}">Accept</button>
            </span>
          </div>`).join('')}
      `;
      body.before(banner);
      banner.querySelectorAll('[data-accept-fr]').forEach(b=>b.addEventListener('click', async ()=>{
        await respondFriendRequest(b.dataset.acceptFr, true);
        toast('Friend request accepted — you can chat now');
        renderRoute();
      }));
      banner.querySelectorAll('[data-decline-fr]').forEach(b=>b.addEventListener('click', async ()=>{
        await respondFriendRequest(b.dataset.declineFr, false);
        renderRoute();
      }));
    }
  }
  if (state.privateHidden){
    // Deliberately indistinguishable from a genuinely empty inbox — no hint that anything is hidden.
    body.innerHTML = `<div class="empty"><p>No conversations yet. Tap + to start one.</p></div>`;
  } else {
    body.innerHTML = state.conversations.length ? state.conversations.map(c=>`
      <div class="convo-row" data-convo="${c.id}">
        <div class="avatar-wrap"><div class="avatar" style="overflow:hidden;">${avatarInner(c.other)}</div></div>
        <div class="convo-body">
          <div class="convo-name-row"><span class="convo-name">${esc(c.other.name||c.other.username)}${roleBadge(c.other)}</span><span class="convo-time">${c.last?fmtRelative(c.last.created_at):''}</span></div>
          <p class="convo-last">${esc(c.last?.content || 'No messages yet')}</p>
        </div>
      </div>`).join('') : `<div class="empty"><p>No conversations yet. Tap + to start one.</p></div>`;
    body.querySelectorAll('[data-convo]').forEach(row=>row.addEventListener('click', async ()=>{
      state.openConvoId = row.dataset.convo;
      await loadThreadMessages(state.openConvoId);
      subscribeThread(state.openConvoId);
      renderRoute();
    }));
  }
  el.querySelector('#newConvoBtn')?.addEventListener('click', openNewConvoModal);
  el.querySelector('#lockToggle')?.addEventListener('click', async ()=>{
    try{ state.pinMode = (await loadPin()) ? 'unlock' : 'set'; }
    catch(e){ return toast('Could not open the PIN lock. Please try again.'); }
    state.privateLocked = true;
    state.pinInput = '';
    renderRoute();
  });

  // Star tap pattern: double-tap hides, triple-tap (within the same burst) unhides.
  // No toast, no label, no hint anywhere — this is intentionally silent.
  let tapTimes = [];
  el.querySelector('#starBtn').addEventListener('click', async ()=>{
    const now = Date.now();
    tapTimes = tapTimes.filter(t => now - t < 700);
    tapTimes.push(now);
    if (tapTimes.length === 2 && !state.privateHidden){
      try{ await setPrivateHidden(true); }catch(e){ /* stays silent by design; state already reverted internally */ }
      tapTimes = [];
      renderRoute();
    } else if (tapTimes.length === 3 && state.privateHidden){
      try{ await setPrivateHidden(false); }catch(e){ /* stays silent by design; state already reverted internally */ }
      tapTimes = [];
      renderRoute();
    } else if (tapTimes.length >= 3){
      tapTimes = [];
    }
  });
}
function openNewConvoModal(){
  openModal(`
    <div class="modal">
      <h3>Start a chat</h3>
      <label>Their username</label><input id="mUsername" placeholder="e.g. priya_s">
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelConvo">Cancel</button>
        <button class="btn btn-primary" id="startConvo">Start chat</button>
      </div>
    </div>
  `);
  document.getElementById('cancelConvo').addEventListener('click', closeModal);
  document.getElementById('startConvo').addEventListener('click', async ()=>{
    const username = document.getElementById('mUsername').value.trim();
    if (!username) return;
    try{
      const convoId = await startConversationWithUsername(username);
      closeModal();
      await loadConversations();
      state.openConvoId = convoId;
      await loadThreadMessages(convoId);
      subscribeThread(convoId);
      renderRoute();
    }catch(err){ toast(err.message); }
  });
}
async function renderThread(el){
  const c = state.conversations.find(x=>x.id===state.openConvoId);
  if (!c){ state.openConvoId = null; return renderPrivate(); }
  const myId = state.session.user.id;
  const isAdmin = state.profile?.role === 'admin';
  const myRooms = state.rooms.filter(r => isAdmin || r.created_by === myId);
  el.innerHTML = `
    <div class="thread-header">
      <button class="back" id="backToConvos">${ICONS.back}</button>
      <div class="avatar-wrap" data-viewprofile="${c.other.id}" style="cursor:pointer;"><div class="avatar sm" style="overflow:hidden;">${avatarInner(c.other)}</div></div>
      <div class="info" data-viewprofile="${c.other.id}" style="cursor:pointer;"><p class="name">${esc(c.other.name||c.other.username)}${roleBadge(c.other)}</p></div>
      <div class="thread-actions">
        <button class="icon-btn small" id="privAppearanceBtn" aria-label="Chat appearance">${ICONS.palette}</button>
        ${myRooms.length ? `<button class="icon-btn small" id="inviteToRoomBtn" aria-label="Invite to a study room">${ICONS.rooms}</button>` : ''}
        <button class="icon-btn small danger" id="stopPrivate" aria-label="Delete conversation">${ICONS.stop}</button>
      </div>
    </div>
    <div id="threadMessages" class="chat-appearance-scope"></div>
    <div class="composer">
      <textarea rows="1" id="privInput" placeholder="Message ${esc((c.other.name||c.other.username).split(' ')[0])}..."></textarea>
      <button class="send-btn" id="privSend">${ICONS.send}</button>
    </div>
  `;
  drawThreadMessages();
  loadConversationAppearance(c.id).then(v => applyChatAppearanceTo(el.querySelector('#threadMessages'), v));
  el.querySelector('#privAppearanceBtn').addEventListener('click', async ()=>{
    const current = await loadConversationAppearance(c.id);
    openChatAppearanceModal({
      title: `Chat with ${c.other.name||c.other.username}`,
      lockNote: 'Both of you can customize this chat',
      canEdit: true,
      current,
      onSave: async (value)=>{ await saveConversationAppearance(c.id, value); applyChatAppearanceTo(el.querySelector('#threadMessages'), value); }
    });
  });
  el.querySelector('#backToConvos').addEventListener('click', ()=>navBack(()=>{ state.openConvoId=null; renderRoute(); }));
  el.querySelectorAll('[data-viewprofile]').forEach(node=>node.addEventListener('click', ()=>openUserProfileModal(c.other.id)));
  el.querySelector('#inviteToRoomBtn')?.addEventListener('click', ()=>{
    openModal(`
      <div class="modal">
        <h3>Invite ${esc(c.other.name||c.other.username)} to a room</h3>
        <p>Pick one of your study rooms — they'll be added for free right away.</p>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${myRooms.map(r=>`<button class="btn btn-secondary" data-invite-room="${r.id}" style="justify-content:space-between;">${esc(r.name)} <span style="color:var(--ink-faint);">#${r.room_code}</span></button>`).join('')}
        </div>
        <div class="modal-actions"><button class="btn btn-secondary" id="cancelInviteRoom" style="width:100%;justify-content:center;">Close</button></div>
      </div>
    `);
    document.getElementById('cancelInviteRoom').addEventListener('click', closeModal);
    document.querySelectorAll('[data-invite-room]').forEach(b=>b.addEventListener('click', async ()=>{
      try{ await inviteUserToRoom(b.dataset.inviteRoom, c.other.username); toast('Invited to the room for free'); closeModal(); }
      catch(err){ toast(err.message); }
    }));
  });
  el.querySelector('#stopPrivate').addEventListener('click', ()=>{ state.stopConfirm = { type:'private', convoId:c.id }; renderStopModal(); });
  el.querySelector('#privSend').addEventListener('click', async ()=>{
    const inp = el.querySelector('#privInput');
    const val = inp.value.trim();
    if (!val) return;
    inp.value = '';
    const tempId = 'temp-'+Date.now();
    const temp = { id: tempId, conversation_id: c.id, sender_id: state.session.user.id, content: val, created_at: new Date().toISOString(), pending: true };
    state.threadMessages.push(temp);
    drawThreadMessages();
    try{
      const real = await sendPrivateMessage(c.id, val);
      const i = state.threadMessages.findIndex(m=>m.id===tempId);
      if (i>-1) state.threadMessages[i] = real;
      drawThreadMessages();
      loadConversations(); // refresh the "last message" preview in the inbox list
    }catch(err){
      state.threadMessages = state.threadMessages.filter(m=>m.id!==tempId);
      drawThreadMessages();
      inp.value = val;
      toast('Message failed to send — try again');
    }
  });
}
function drawThreadMessages(){
  const wrap = document.getElementById('threadMessages');
  if (!wrap) return;
  if (state.threadMessages.length===0){ wrap.innerHTML = `<div class="empty"><p>Conversation cleared.</p></div>`; return; }
  const myId = state.session.user.id;
  let html = '', lastDate = null;
  state.threadMessages.forEach(m=>{
    const day = new Date(m.created_at).toDateString();
    if (day !== lastDate){ html += `<div class="date-divider"><span>${fmtDateDivider(m.created_at)}</span></div>`; lastDate = day; }
    html += `<div class="bubble-row ${m.sender_id===myId?'self':''} ${m.pending?'pending':''}"><div class="bubble">${esc(m.content)}<span class="bubble-time">${m.pending?'Sending…':fmtTime(m.created_at)}</span></div></div>`;
  });
  wrap.innerHTML = html;
  wrap.scrollTop = wrap.scrollHeight;
}
function renderPinScreen(el){
  const isSet = state.pinMode === 'set';
  el.innerHTML = `
    <div class="lock-screen">
      <div class="lock-icon">${ICONS.lock.replace('width="19" height="19"','width="40" height="40"')}</div>
      <h3 style="font-family:var(--font-display);font-size:18px;margin:0 0 6px;">${isSet ? 'Set a PIN to lock this' : 'Enter your PIN'}</h3>
      <p style="font-size:13px;color:var(--ink-soft);margin:0 0 6px;">${isSet ? 'Choose a 4-digit PIN. You will need it to reopen this.' : 'Enter your 4-digit PIN to continue.'}</p>
      <div class="pin-dots">${[0,1,2,3].map(i=>`<div class="pin-dot ${state.pinInput.length>i?'filled':''}"></div>`).join('')}</div>
      <div class="pin-error" id="pinError"></div>
      <div class="keypad">
        ${[1,2,3,4,5,6,7,8,9].map(n=>`<button class="key" data-key="${n}">${n}</button>`).join('')}
        <button class="key" data-key="clear">Clear</button><button class="key" data-key="0">0</button><button class="key" data-key="back">⌫</button>
      </div>
      <button class="btn btn-secondary btn-sm" id="skipLock" style="margin-top:16px;">Cancel</button>
    </div>
  `;
  document.getElementById('skipLock').addEventListener('click', ()=>{ state.privateLocked=false; renderRoute(); });
  el.querySelectorAll('[data-key]').forEach(k=>k.addEventListener('click', async ()=>{
    const key = k.dataset.key;
    if (key==='clear') state.pinInput = '';
    else if (key==='back') state.pinInput = state.pinInput.slice(0,-1);
    else if (state.pinInput.length<4) state.pinInput += key;
    if (state.pinInput.length===4){
      if (isSet){
        try{
          await setPin(state.pinInput);
          state.privateLocked = false;
          toast('PIN set. Chats are now lockable.');
          renderRoute();
        }catch(err){
          document.getElementById('pinError').textContent = err.message || 'Could not save PIN — try again.';
          setTimeout(()=>{ state.pinInput=''; renderPinScreen(el); }, 800);
        }
        return;
      } else {
        const ok = await verifyPin(state.pinInput);
        if (ok){ state.privateLocked = false; renderRoute(); return; }
        document.getElementById('pinError').textContent = 'Incorrect PIN, try again.';
        setTimeout(()=>{ state.pinInput=''; renderPinScreen(el); }, 500);
        return;
      }
    }
    renderPinScreen(el);
  }));
}
function renderStopModal(){
  const { type, convoId } = state.stopConfirm;
  openModal(`
    <div class="modal">
      <h3>Delete this conversation?</h3>
      <p>Are you sure you want to delete this conversation? This action cannot be undone. Only this conversation will be removed — public and live chats are not affected.</p>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelStop">Cancel</button>
        <button class="btn btn-danger" id="confirmStop">Delete</button>
      </div>
    </div>
  `);
  document.getElementById('cancelStop').addEventListener('click', closeModal);
  document.getElementById('confirmStop').addEventListener('click', async ()=>{
    await clearConversation(convoId);
    state.threadMessages = [];
    closeModal();
    toast('Conversation deleted');
    renderRoute();
  });
}

function renderDashboard(){
  const el = document.getElementById('view-dashboard');
  const myQ = state.questions.filter(q=>q.author_id===state.session?.user?.id).length;
  const myA = state.questions.reduce((n,q)=> n + q.answers.filter(a=>a.author_id===state.session?.user?.id).length, 0);
  const myNotes = state.myNotes.length + state.notes.filter(n=>n.author_id===state.session?.user?.id).length;
  el.innerHTML = `
    <div class="section-head"><h2>Welcome back, ${esc(state.profile?.name || 'there')}</h2></div>
    <div class="stat-grid">
      <div class="stat-card"><p class="stat-num">${myQ}</p><p class="stat-label">Questions asked</p></div>
      <div class="stat-card"><p class="stat-num">${myA}</p><p class="stat-label">Answers given</p></div>
      <div class="stat-card"><p class="stat-num">${myNotes}</p><p class="stat-label">Notes created</p></div>
      <div class="stat-card"><p class="stat-num">${state.bookmarkIds.size}</p><p class="stat-label">Bookmarks</p></div>
    </div>
    <div class="section-head"><h2>Recent doubts</h2></div>
    <div id="dashDoubts"></div>
  `;
  el.querySelector('#dashDoubts').innerHTML = state.questions.slice(0,2).map(questionCardHTML).join('') || `<div class="empty"><p>Nothing yet — ask your first question.</p></div>`;
  bindQuestionCards(el.querySelector('#dashDoubts'));
}

async function openUserProfileModal(userId){
  if (!userId) return;
  openModal(`<div class="modal"><p style="text-align:center;color:var(--ink-faint);font-size:13px;">Loading profile...</p></div>`);
  const { data: p } = await supabase.from('profiles').select('*').eq('id', userId).single();
  if (!p){ closeModal(); toast('Could not load that profile'); return; }
  const isMe = state.session && state.session.user.id === userId;
  openModal(`
    <div class="modal">
      <div class="profile-head" style="margin-bottom:14px;">
        <div class="avatar" style="width:52px;height:52px;font-size:18px;overflow:hidden;">${avatarInner(p)}</div>
        <div><h2 style="font-size:17px;">${esc(p.name||p.username)} ${p.role==='premium'?'<span class="tag" style="background:var(--amber-soft);color:#7A5410;">Premium</span>':''}${p.role==='admin'?'<span class="tag" style="background:var(--green-soft);color:var(--green);">Admin</span>':''}</h2>
        <p>@${esc(p.username)} ${p.education?'· '+esc(p.education):''}</p></div>
      </div>
      <p style="font-size:13.5px;color:var(--ink-soft);line-height:1.6;">${esc(p.bio || 'No bio added yet.')}</p>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="closeProfileModal">Close</button>
        ${isMe ? '' : `<button class="btn btn-primary" id="messageFromProfile">Message</button>`}
      </div>
    </div>
  `);
  document.getElementById('closeProfileModal').addEventListener('click', closeModal);
  document.getElementById('messageFromProfile')?.addEventListener('click', async ()=>{
    if (!requireAuth()) return;
    closeModal();
    try{
      const convoId = await startConversationWithUsername(p.username);
      await loadConversations();
      state.openConvoId = convoId;
      await loadThreadMessages(convoId);
      subscribeThread(convoId);
      go('private', { keep:true });
    }catch(err){ toast(err.message); }
  });
}

async function renderProfile(){
  const el = document.getElementById('view-profile');
  if (!state.session){ return renderAuthGate(el); }
  const p = state.profile;
  const achievements = await loadMyAchievements();
  const medalCounts = {};
  achievements.forEach(a=>{ medalCounts[a.medal_level] = (medalCounts[a.medal_level]||0)+1; });
  const totalPoints = achievements.reduce((sum,a)=>sum+(a.score||0),0);
  el.innerHTML = `
    <div class="section-head"><h2>Profile</h2></div>
    <div class="profile-head">
      <div class="avatar" style="overflow:hidden;">${avatarInner(p)}</div>
      <div><h2>${esc(p.name||p.username)} ${p.role==='premium'?'<span class="tag" style="background:var(--amber-soft);color:#7A5410;">Premium</span>':''}</h2>
      <p>@${esc(p.username)} ${p.education?'· '+esc(p.education):''}</p></div>
    </div>
    <div class="card"><p style="font-size:13.5px;line-height:1.6;color:var(--ink-soft);margin:0;">${esc(p.bio || 'No bio yet — tap Edit profile to add one.')}</p></div>

    <div class="section-head"><h2>My Achievements</h2></div>
    <div class="stat-grid">
      <div class="stat-card"><p class="stat-num">${achievements.length}</p><p class="stat-label">Total medals</p></div>
      <div class="stat-card"><p class="stat-num">${totalPoints}</p><p class="stat-label">Discussion points</p></div>
      <div class="stat-card"><p class="stat-num">${medalCounts.gold||0}</p><p class="stat-label">Gold medals</p></div>
      <div class="stat-card"><p class="stat-num">${medalCounts.champion||0}</p><p class="stat-label">Champion wins</p></div>
    </div>
    <div id="achievementsList">${achievements.length ? achievements.slice(0,8).map(a=>`
      <div class="card" style="display:flex;align-items:center;gap:10px;">
        <span style="font-size:24px;">${MEDAL_EMOJI[a.medal_level]||'🏅'}</span>
        <div style="flex:1;min-width:0;"><p style="font-weight:600;font-size:13.5px;margin:0;">${AWARD_LABELS[a.award_type]?.label||a.award_type}</p><p style="font-size:11.5px;color:var(--ink-faint);margin:0;">${esc(a.topic_title||a.room_code||'')} · ${a.score} pts</p></div>
      </div>`).join('') : `<div class="empty"><p>No medals yet — join a Discussion Room to start earning them.</p></div>`}</div>

    <div class="section-head"><h2>My notes</h2><a href="#" id="newPersonalNoteLink">+ New note</a></div>
    <p style="font-size:12px;color:var(--ink-faint);margin:-10px 0 12px;">Personal notes only you can see. Share them into Live chat or a chat with a friend.</p>
    <div id="myNotesList"></div>

    <div class="section-head"><h2>Account</h2></div>
    <div class="card" style="padding:4px 16px;">
      <div class="topic-row" id="editProfileRow" style="cursor:pointer;"><span class="topic-name">Edit profile</span><span class="chev">${ICONS.chev}</span></div>
      <div class="topic-row" id="changePwRow" style="cursor:pointer;"><span class="topic-name">Change password</span><span class="chev">${ICONS.chev}</span></div>
      <div class="topic-row" id="upgradeRow" style="cursor:pointer;"><span class="topic-name">Subscription &amp; billing</span><span class="chev">${ICONS.chev}</span></div>
      <div class="topic-row" id="appearanceRow" style="cursor:pointer;"><span class="topic-name">Fonts &amp; chat theme</span><span class="chev">${ICONS.chev}</span></div>
      <a class="topic-row" href="mailto:theextremenotebookofficial@gmail.com" style="cursor:pointer;text-decoration:none;"><span class="topic-name">Contact support</span><span class="chev">${ICONS.chev}</span></a>
      <div class="topic-row" id="logoutRow" style="cursor:pointer;"><span class="topic-name" style="color:var(--red);">Log out</span><span class="chev">${ICONS.chev}</span></div>
    </div>
  `;
  el.querySelector('#editProfileRow').addEventListener('click', openEditProfileModal);
  el.querySelector('#changePwRow').addEventListener('click', openChangePasswordModal);
  el.querySelector('#upgradeRow').addEventListener('click', openUpgradeModal);
  el.querySelector('#appearanceRow').addEventListener('click', openAppearanceModal);
  el.querySelector('#logoutRow').addEventListener('click', async ()=>{ await signOut(); });
  el.querySelector('#newPersonalNoteLink').addEventListener('click', e=>{ e.preventDefault(); openNewPersonalNoteModal(); });

  const listEl = el.querySelector('#myNotesList');
  listEl.innerHTML = state.myNotes.length ? state.myNotes.map(n=>`
    <div class="card">
      <p class="note-title">${esc(n.title)}</p>
      <p class="note-excerpt">${esc(n.excerpt||'')}</p>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <button class="btn btn-secondary btn-sm" data-share="${n.id}">Share</button>
      </div>
    </div>`).join('') : `<div class="empty"><p>No personal notes yet. Tap + New note to create one.</p></div>`;
  listEl.querySelectorAll('[data-share]').forEach(b=>b.addEventListener('click', ()=>{
    const note = state.myNotes.find(x=>x.id===b.dataset.share);
    openShareNoteModal(note);
  }));
}
function openNewPersonalNoteModal(){
  if (!requireAuth()) return;
  openModal(`
    <div class="modal">
      <h3>New personal note</h3>
      <p>Only you can see this. You can share it into Live chat or a chat later.</p>
      <label>Title</label><input id="mpTitle" placeholder="e.g. My exam revision points">
      <label>Subject</label>
      <select id="mpSubject"><option value="">General</option>${state.subjects.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <label>Short summary</label><textarea id="mpExcerpt" rows="2"></textarea>
      <label>Full content</label><textarea id="mpContent" rows="4"></textarea>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelPNote">Cancel</button>
        <button class="btn btn-primary" id="savePNote">Save</button>
      </div>
    </div>
  `);
  document.getElementById('cancelPNote').addEventListener('click', closeModal);
  document.getElementById('savePNote').addEventListener('click', async ()=>{
    const title = document.getElementById('mpTitle').value.trim();
    if (!title){ toast('Give your note a title'); return; }
    await createPersonalNote({
      title,
      excerpt: document.getElementById('mpExcerpt').value.trim(),
      content: document.getElementById('mpContent').value.trim(),
      subjectId: document.getElementById('mpSubject').value || null,
    });
    closeModal();
    toast('Note saved to your profile');
    await loadMyNotes();
    renderRoute();
  });
}
function openShareNoteModal(note){
  openModal(`
    <div class="modal">
      <h3>Share "${esc(note.title)}"</h3>
      <p>Choose where to share this note.</p>
      <div class="modal-actions" style="flex-direction:column;">
        <button class="btn btn-secondary" id="shareToLive" style="width:100%;justify-content:center;margin-bottom:8px;">Share to Live chat</button>
        <label>Or send to a username</label>
        <input id="shareUsername" placeholder="e.g. priya_s" style="margin-bottom:12px;">
        <button class="btn btn-primary" id="shareToUser" style="width:100%;justify-content:center;">Send</button>
      </div>
    </div>
  `);
  const text = `📝 Shared a note: ${note.title}\n${note.excerpt || ''}`.trim();
  document.getElementById('shareToLive').addEventListener('click', async ()=>{
    try{ await sendLiveMessage(text); closeModal(); toast('Shared to Live chat'); }
    catch(err){ toast('Could not share'); }
  });
  document.getElementById('shareToUser').addEventListener('click', async ()=>{
    const username = document.getElementById('shareUsername').value.trim();
    if (!username) return;
    try{
      const convoId = await startConversationWithUsername(username);
      await sendPrivateMessage(convoId, text);
      closeModal();
      toast('Note shared');
    }catch(err){ toast(err.message); }
  });
}
function openEditProfileModal(){
  const p = state.profile;
  openModal(`
    <div class="modal">
      <h3>Edit profile</h3>
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;">
        <div class="avatar" id="avatarPreview" style="width:56px;height:56px;font-size:19px;overflow:hidden;">${avatarInner(p)}</div>
        <div>
          <label style="margin-bottom:4px;">Profile photo</label>
          <input type="file" id="mAvatarFile" accept="image/*">
        </div>
      </div>
      <label>Name</label><input id="mName" value="${esc(p.name||'')}">
      <label>Education / class</label><input id="mEducation" value="${esc(p.education||'')}">
      <label>Bio</label><textarea id="mBio" rows="3">${esc(p.bio||'')}</textarea>
      <div id="avatarStatus" style="font-size:12px;color:var(--ink-faint);margin:-6px 0 12px;"></div>
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelEdit">Cancel</button><button class="btn btn-primary" id="saveEdit">Save</button></div>
    </div>
  `);
  document.getElementById('cancelEdit').addEventListener('click', closeModal);
  document.getElementById('mAvatarFile').addEventListener('change', e=>{
    const file = e.target.files[0];
    if (!file) return;
    document.getElementById('avatarPreview').innerHTML = `<img src="${URL.createObjectURL(file)}" style="width:100%;height:100%;object-fit:cover;">`;
  });
  document.getElementById('saveEdit').addEventListener('click', async ()=>{
    const saveBtn = document.getElementById('saveEdit');
    saveBtn.textContent = 'Saving...'; saveBtn.disabled = true;
    const updates = { name: document.getElementById('mName').value.trim(), education: document.getElementById('mEducation').value.trim(), bio: document.getElementById('mBio').value.trim() };
    const file = document.getElementById('mAvatarFile').files[0];
    try{
      if (file){
        document.getElementById('avatarStatus').textContent = 'Uploading photo...';
        updates.avatar_url = await uploadAvatar(file);
      }
      await supabase.from('profiles').update(updates).eq('id', state.session.user.id);
      Object.assign(state.profile, updates);
      closeModal(); toast('Profile updated'); renderRoute();
    } catch(err){
      saveBtn.textContent = 'Save'; saveBtn.disabled = false;
      document.getElementById('avatarStatus').textContent = '';
      toast('Could not upload photo — make sure the "attachments" storage bucket exists (see SETUP_GUIDE.md)');
    }
  });
}
function openChangePasswordModal(){
  openModal(`
    <div class="modal">
      <h3>Change password</h3>
      <label>New password</label><input id="mNewPw" type="password" placeholder="At least 6 characters">
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelPw">Cancel</button><button class="btn btn-primary" id="savePw">Update</button></div>
    </div>
  `);
  document.getElementById('cancelPw').addEventListener('click', closeModal);
  document.getElementById('savePw').addEventListener('click', async ()=>{
    const pw = document.getElementById('mNewPw').value;
    if (pw.length < 6){ toast('Password must be at least 6 characters'); return; }
    try{ await updatePassword(pw); closeModal(); toast('Password updated'); }
    catch(err){ toast(err.message); }
  });
}
const FONT_OPTIONS = {
  classic: { label:'Classic (Fraunces + Inter)', display:"'Fraunces', Georgia, serif", sans:"'Inter', sans-serif" },
  clean: { label:'Clean Sans', display:"'Inter', sans-serif", sans:"'Inter', sans-serif" },
  storybook: { label:'Storybook Serif', display:"Georgia, 'Times New Roman', serif", sans:"Georgia, serif" },
  rounded: { label:'Rounded', display:"'Trebuchet MS', sans-serif", sans:"'Trebuchet MS', sans-serif" },
};
const CHAT_THEMES = {
  default: { label:'Default Indigo', bubble:'#332E7C' },
  ocean: { label:'Ocean', bubble:'#1D6FA5' },
  forest: { label:'Forest', bubble:'#2C8F63' },
  sunset: { label:'Sunset', bubble:'#C6493F' },
  grape: { label:'Grape', bubble:'#7A3E9D' },
};
function applyAppearance(){
  const s = state.profile?.settings || {};
  const font = FONT_OPTIONS[s.font] || FONT_OPTIONS.classic;
  const theme = CHAT_THEMES[s.chatTheme] || CHAT_THEMES.default;
  document.documentElement.style.setProperty('--font-display', font.display);
  document.documentElement.style.setProperty('--font-sans', font.sans);
  document.documentElement.style.setProperty('--indigo', theme.bubble);
}
function openAppearanceModal(){
  const s = state.profile?.settings || {};
  openModal(`
    <div class="modal">
      <h3>Fonts &amp; chat theme</h3>
      <label>Font style</label>
      <select id="mFont">${Object.entries(FONT_OPTIONS).map(([k,v])=>`<option value="${k}" ${s.font===k?'selected':''}>${v.label}</option>`).join('')}</select>
      <label>Chat bubble theme</label>
      <select id="mTheme">${Object.entries(CHAT_THEMES).map(([k,v])=>`<option value="${k}" ${s.chatTheme===k?'selected':''}>${v.label}</option>`).join('')}</select>
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelAppearance">Cancel</button><button class="btn btn-primary" id="saveAppearance">Save</button></div>
    </div>
  `);
  document.getElementById('cancelAppearance').addEventListener('click', closeModal);
  document.getElementById('saveAppearance').addEventListener('click', async ()=>{
    const newSettings = { ...(state.profile.settings||{}), font: document.getElementById('mFont').value, chatTheme: document.getElementById('mTheme').value };
    await supabase.from('profiles').update({ settings: newSettings }).eq('id', state.session.user.id);
    state.profile.settings = newSettings;
    applyAppearance();
    closeModal();
    toast('Appearance updated');
  });
}
/* ============ CHAT APPEARANCE (per-surface: Live / Doubt / Private) ============
   Live Chat & Doubt (Public) Chat: ONE shared look for everyone in that
   chat, editable only by admins ("host-controlled" per the design spec).
   Private Chat: one shared look per conversation, editable by EITHER
   participant — saving updates it for both people in that chat. */
const CHAT_THEME_PRESETS = {
  midnight: { label:'Midnight', accent:'#4C6FFF', bg:'#0B1020' },
  ocean:    { label:'Ocean',    accent:'#1EA7C9', bg:'#0A1E26' },
  aurora:   { label:'Aurora',   accent:'#2FD5A4', bg:'#0B1F1A' },
  lavender: { label:'Lavender', accent:'#9B7BE0', bg:'#1A1630' },
  sunset:   { label:'Sunset',   accent:'#F0765A', bg:'#241212' },
  forest:   { label:'Forest',   accent:'#3FAF7C', bg:'#0F1F16' },
  rose:     { label:'Rose',     accent:'#E85D8A', bg:'#230F17' },
  galaxy:   { label:'Galaxy',   accent:'#8B5CF6', bg:'#120B26' },
  minimal:  { label:'Minimal',  accent:'#5A5A72', bg:'#F2F3F8' },
  darkpremium: { label:'Dark Premium', accent:'#D4AF6A', bg:'#0A0A0A' },
};
const CHAT_FONT_PRESETS = {
  modernsans: { label:'Modern Sans', stack:"'Inter', sans-serif" },
  cleanrounded: { label:'Clean Rounded', stack:"'Trebuchet MS', 'Segoe UI Rounded', sans-serif" },
  elegant: { label:'Elegant', stack:"Georgia, 'Times New Roman', serif" },
  friendly: { label:'Friendly', stack:"'Comic Sans MS', 'Segoe UI', sans-serif" },
  study: { label:'Study', stack:"'Fraunces', Georgia, serif" },
  classic: { label:'Classic', stack:"'Times New Roman', serif" },
};
const CHAT_BUBBLE_STYLES = {
  modern: { label:'Modern', radius:'16px' },
  compact: { label:'Compact', radius:'8px' },
  soft: { label:'Soft', radius:'22px' },
};
const CHAT_DENSITIES = {
  comfortable: { label:'Comfortable', gap:'12px' },
  compact: { label:'Compact', gap:'6px' },
  spacious: { label:'Spacious', gap:'18px' },
};
const DEFAULT_CHAT_APPEARANCE = { theme:'midnight', font:'modernsans', bubble:'modern', density:'comfortable' };

async function loadAppSetting(key){
  const { data } = await supabase.from('app_settings').select('value').eq('key', key).maybeSingle();
  return data?.value || null;
}
async function saveAppSetting(key, value){
  const { error } = await supabase.from('app_settings').upsert({ key, value, updated_by: state.session.user.id, updated_at: new Date().toISOString() });
  if (error) throw error;
}
async function loadConversationAppearance(conversationId){
  const { data } = await supabase.from('conversation_appearance').select('value').eq('conversation_id', conversationId).maybeSingle();
  return data?.value || null;
}
async function saveConversationAppearance(conversationId, value){
  const { error } = await supabase.from('conversation_appearance').upsert({ conversation_id: conversationId, value, updated_by: state.session.user.id, updated_at: new Date().toISOString() });
  if (error) throw error;
}
// Applies a chat-appearance value onto ONE container (not the whole app) via
// scoped CSS variables — the bubble/composer CSS falls back to the normal
// site theme when these aren't set, so this never leaks outside that chat.
function applyChatAppearanceTo(containerEl, value){
  if (!containerEl) return;
  const v = { ...DEFAULT_CHAT_APPEARANCE, ...(value||{}) };
  const theme = CHAT_THEME_PRESETS[v.theme] || CHAT_THEME_PRESETS.midnight;
  const font = CHAT_FONT_PRESETS[v.font] || CHAT_FONT_PRESETS.modernsans;
  const bubble = CHAT_BUBBLE_STYLES[v.bubble] || CHAT_BUBBLE_STYLES.modern;
  const density = CHAT_DENSITIES[v.density] || CHAT_DENSITIES.comfortable;
  containerEl.style.setProperty('--scoped-accent', theme.accent);
  containerEl.style.setProperty('--scoped-chat-bg', theme.bg);
  containerEl.style.setProperty('--scoped-font', font.stack);
  containerEl.style.setProperty('--scoped-bubble-radius', bubble.radius);
  containerEl.style.setProperty('--scoped-msg-gap', density.gap);
  containerEl.classList.add('chat-appearance-scope');
}
function chatAppearanceSwatchesHTML(current){
  return Object.entries(CHAT_THEME_PRESETS).map(([k,v])=>`
    <button type="button" class="ca-swatch ${current===k?'active':''}" data-theme-swatch="${k}" style="background:${v.bg};">
      <span class="ca-swatch-dot" style="background:${v.accent};"></span>
      <span class="ca-swatch-label">${v.label}</span>
    </button>`).join('');
}
// canEdit=false renders the read-only "🔒 Only host can change appearance"
// state from the spec; canEdit=true (private chat, or admin in a
// public/live chat) shows the full editable panel with an Apply button.
function openChatAppearanceModal({ title, lockNote, canEdit, current, onSave }){
  const v = { ...DEFAULT_CHAT_APPEARANCE, ...(current||{}) };
  openModal(`
    <div class="modal" style="max-width:480px;">
      <h3>${esc(title)}</h3>
      ${!canEdit ? `<p style="display:flex;align-items:center;gap:6px;background:var(--paper);border:1px solid var(--hair);border-radius:10px;padding:8px 12px;font-size:12.5px;color:var(--ink-soft);">🔒 ${esc(lockNote||'Only the host can change appearance')}</p>` : `<p style="font-size:12px;color:var(--ink-faint);margin-top:-6px;">${esc(lockNote||'')}</p>`}
      <label style="margin-top:12px;">Theme</label>
      <div class="ca-swatch-grid">${chatAppearanceSwatchesHTML(v.theme)}</div>
      <label style="margin-top:12px;">Font</label>
      <select id="caFont" ${canEdit?'':'disabled'}>${Object.entries(CHAT_FONT_PRESETS).map(([k,f])=>`<option value="${k}" ${v.font===k?'selected':''}>${f.label}</option>`).join('')}</select>
      <label style="margin-top:12px;">Bubble style</label>
      <select id="caBubble" ${canEdit?'':'disabled'}>${Object.entries(CHAT_BUBBLE_STYLES).map(([k,b])=>`<option value="${k}" ${v.bubble===k?'selected':''}>${b.label}</option>`).join('')}</select>
      <label style="margin-top:12px;">Message density</label>
      <select id="caDensity" ${canEdit?'':'disabled'}>${Object.entries(CHAT_DENSITIES).map(([k,d])=>`<option value="${k}" ${v.density===k?'selected':''}>${d.label}</option>`).join('')}</select>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelCa">${canEdit?'Cancel':'Close'}</button>
        ${canEdit ? `<button class="btn btn-primary" id="applyCa">Apply Theme</button>` : ''}
      </div>
    </div>
  `);
  let selectedTheme = v.theme;
  document.getElementById('cancelCa').addEventListener('click', closeModal);
  if (canEdit){
    document.querySelectorAll('[data-theme-swatch]').forEach(b=>b.addEventListener('click', ()=>{
      selectedTheme = b.dataset.themeSwatch;
      document.querySelectorAll('[data-theme-swatch]').forEach(x=>x.classList.remove('active'));
      b.classList.add('active');
    }));
    document.getElementById('applyCa').addEventListener('click', async e=>{
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = 'Saving...';
      const newValue = {
        theme: selectedTheme,
        font: document.getElementById('caFont').value,
        bubble: document.getElementById('caBubble').value,
        density: document.getElementById('caDensity').value,
      };
      try{ await onSave(newValue); closeModal(); toast('Chat appearance updated'); }
      catch(err){ btn.disabled = false; btn.textContent = 'Apply Theme'; toast(err.message || 'Could not save — try again'); }
    });
  }
}

function openUpgradeModal(){
  if (!requireAuth()) return;
  openModal(`
    <div class="modal">
      <h3>Upgrade to premium</h3>
      <p>Unlock premium notes and support the platform.</p>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelUpgrade">Not now</button>
        <button class="btn btn-primary" id="goStripe">${ICONS.crown} Continue to payment</button>
      </div>
    </div>
  `);
  document.getElementById('cancelUpgrade').addEventListener('click', closeModal);
  document.getElementById('goStripe').addEventListener('click', async ()=>{
    if (!PAYMENT_LINK){
      toast('Payments are not set up yet — see SETUP_GUIDE.md, step 8');
      return;
    }
    await supabase.from('subscriptions').insert({ user_id: state.session.user.id, plan:'premium', status:'pending' });
    // client_reference_id is only understood by Stripe Payment Links — most
    // other providers just ignore an unknown query param, so this is safe to
    // leave in either way. It's the one part of this flow that ties the
    // payment back to this specific user without a server.
    const url = `${PAYMENT_LINK}?client_reference_id=${state.session.user.id}`;
    window.open(url, '_blank');
    closeModal();
  });
}

function renderTestList(isLive){
  const el = document.getElementById(isLive ? 'view-livetest' : 'view-test');
  if (state.activeTest && state.activeTest.isLive === isLive){ renderTestTaking(el); return; }
  const isAdmin = state.profile?.role === 'admin';
  const items = state.tests.filter(t => t.is_live === isLive);
  el.innerHTML = `
    <div class="section-head"><h2>${isLive ? 'Live Test' : 'Test'}</h2>${isAdmin ? `<a href="#" id="newTestLink">+ New test</a>` : ''}</div>
    ${isLive ? `<p style="font-size:12px;color:var(--ink-faint);margin:-10px 0 16px;">Tests the host has marked as live.</p>` : ''}
    <div id="testListBody"></div>
  `;
  el.querySelector('#newTestLink')?.addEventListener('click', e=>{ e.preventDefault(); openNewTestModal(isLive); });
  const body = el.querySelector('#testListBody');
  body.innerHTML = items.length ? items.map(t=>`
    <div class="card">
      <p class="note-title">${esc(t.title)}</p>
      <p class="note-excerpt">${esc(t.subjects?.name || 'General')} · ${t.questionCount} question${t.questionCount===1?'':'s'}</p>
      <div style="display:flex;gap:8px;margin-top:10px;">
        ${t.questionCount > 0 ? `<button class="btn btn-primary btn-sm" data-start-test="${t.id}">Start</button>` : `<span style="font-size:12px;color:var(--ink-faint);">No questions added yet</span>`}
        ${isAdmin ? `<button class="btn btn-secondary btn-sm" data-add-q="${t.id}">Add question</button><button class="btn btn-secondary btn-sm" data-del-test="${t.id}" style="color:var(--red);">Delete</button>` : ''}
      </div>
    </div>`).join('') : `<div class="empty"><p>No ${isLive ? 'live tests' : 'tests'} yet.</p></div>`;

  body.querySelectorAll('[data-start-test]').forEach(b=>b.addEventListener('click', async ()=>{
    if (!requireAuth()) return;
    const t = items.find(x=>x.id===b.dataset.startTest);
    const questions = await fetchTestQuestions(t.id);
    state.activeTest = { test:t, questions, answers:{}, isLive };
    renderRoute();
  }));
  body.querySelectorAll('[data-add-q]').forEach(b=>b.addEventListener('click', ()=>openAddQuestionModal(b.dataset.addQ, isLive)));
  body.querySelectorAll('[data-del-test]').forEach(b=>b.addEventListener('click', async ()=>{
    await deleteTest(b.dataset.delTest);
    await loadTests();
    renderRoute();
  }));
}
function openNewTestModal(isLive){
  openModal(`
    <div class="modal">
      <h3>New ${isLive ? 'live test' : 'test'}</h3>
      <label>Title</label><input id="mtTitle" placeholder="e.g. Physics Mock Test 1">
      <label>Subject</label>
      <select id="mtSubject"><option value="">General</option>${state.subjects.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelTest">Cancel</button><button class="btn btn-primary" id="saveTest">Create</button></div>
    </div>
  `);
  document.getElementById('cancelTest').addEventListener('click', closeModal);
  document.getElementById('saveTest').addEventListener('click', async ()=>{
    const title = document.getElementById('mtTitle').value.trim();
    if (!title){ toast('Give the test a title'); return; }
    const t = await createTest({ title, subjectId: document.getElementById('mtSubject').value || null, isLive });
    closeModal();
    toast('Test created — now add questions to it');
    await loadTests();
    renderRoute();
    openAddQuestionModal(t.id, isLive);
  });
}
function openAddQuestionModal(testId, isLive){
  openModal(`
    <div class="modal">
      <h3>Add a question</h3>
      <label>Question</label><textarea id="mqQuestion" rows="2"></textarea>
      <label>Option A</label><input id="mqA">
      <label>Option B</label><input id="mqB">
      <label>Option C</label><input id="mqC">
      <label>Option D</label><input id="mqD">
      <label>Correct option</label>
      <select id="mqCorrect"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select>
      <div class="modal-actions">
        <button class="btn btn-secondary" id="cancelQ">Done</button>
        <button class="btn btn-primary" id="saveQ">Add &amp; add another</button>
      </div>
    </div>
  `);
  document.getElementById('cancelQ').addEventListener('click', async ()=>{ closeModal(); await loadTests(); renderRoute(); });
  document.getElementById('saveQ').addEventListener('click', async ()=>{
    const question = document.getElementById('mqQuestion').value.trim();
    const options = ['mqA','mqB','mqC','mqD'].map(id=>document.getElementById(id).value.trim());
    if (!question || options.some(o=>!o)){ toast('Fill in the question and all 4 options'); return; }
    await addTestQuestion(testId, { question, options, correctIndex: Number(document.getElementById('mqCorrect').value) });
    toast('Question added');
    openAddQuestionModal(testId, isLive);
  });
}
function renderTestTaking(el){
  const { test, questions, answers } = state.activeTest;
  el.innerHTML = `
    <div class="crumb"><button id="backFromTest">${state.activeTest.isLive ? 'Live Test' : 'Test'}</button> / <span>${esc(test.title)}</span></div>
    <div id="testForm"></div>
    <button class="btn btn-primary" id="submitTest" style="margin-top:10px;">Submit</button>
  `;
  document.getElementById('backFromTest').addEventListener('click', ()=>{ state.activeTest = null; renderRoute(); });
  const form = el.querySelector('#testForm');
  form.innerHTML = questions.map((q,i)=>`
    <div class="card">
      <p style="font-weight:600;font-size:14px;margin:0 0 10px;">${i+1}. ${esc(q.question)}</p>
      ${q.options.map((opt,oi)=>`
        <label style="display:flex;align-items:center;gap:8px;padding:8px 0;font-size:13.5px;cursor:pointer;">
          <input type="radio" name="q-${q.id}" value="${oi}" ${answers[q.id]===oi?'checked':''}>
          ${esc(opt)}
        </label>`).join('')}
    </div>`).join('');
  form.querySelectorAll('input[type="radio"]').forEach(r=>r.addEventListener('change', e=>{
    const qid = e.target.name.replace('q-','');
    state.activeTest.answers[qid] = Number(e.target.value);
  }));
  el.querySelector('#submitTest').addEventListener('click', async ()=>{
    const submitBtn = el.querySelector('#submitTest');
    submitBtn.disabled = true; submitBtn.textContent = 'Submitting...';
    const total = questions.length;
    // We still show a quick local estimate while waiting, but the number
    // that actually gets stored and displayed comes back from the server
    // (see submitTestAttempt) — the database recomputes it independently
    // so a tampered client-side score can never be what's saved.
    try{
      const saved = await submitTestAttempt(test.id, state.activeTest.answers);
      // galat jawab wale sawaal revision mein
      questions.filter(q => state.activeTest.answers[q.id] !== q.correct_index).forEach(q => addCard(q.question, q.options?.[q.correct_index], 1, test.title));
      const wasLive = state.activeTest.isLive;
      state.activeTest = null;
      openModal(`
        <div class="modal">
          <h3>Result</h3>
          <p style="font-size:22px;font-weight:700;color:var(--ink);text-align:center;margin:10px 0;">${saved.score} / ${saved.total}</p>
          <div class="modal-actions"><button class="btn btn-primary" id="closeResult" style="width:100%;justify-content:center;">Done</button></div>
        </div>
      `);
      document.getElementById('closeResult').addEventListener('click', ()=>{ closeModal(); go(wasLive?'livetest':'test'); });
    }catch(err){
      submitBtn.disabled = false; submitBtn.textContent = 'Submit';
      toast(err.message || 'Could not submit your test — try again');
    }
  });
}

/* ---- noise / focus sound generator (Web Audio API — no external files, no copyright issues) ---- */
function ensureNoiseContext(){
  if (!state.noise.ctx) state.noise.ctx = new (window.AudioContext || window.webkitAudioContext)();
  return state.noise.ctx;
}
function makeNoiseBuffer(ctx, type){
  const bufferSize = 2 * ctx.sampleRate;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  if (type === 'brown'){
    let lastOut = 0;
    for (let i=0;i<bufferSize;i++){ const white = Math.random()*2-1; data[i] = (lastOut + 0.02*white) / 1.02; lastOut = data[i]; data[i] *= 3.5; }
  } else if (type === 'pink'){
    let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
    for (let i=0;i<bufferSize;i++){
      const white = Math.random()*2-1;
      b0=0.99886*b0+white*0.0555179; b1=0.99332*b1+white*0.0750759; b2=0.96900*b2+white*0.1538520;
      b3=0.86650*b3+white*0.3104856; b4=0.55000*b4+white*0.5329522; b5=-0.7616*b5-white*0.0168980;
      data[i]=(b0+b1+b2+b3+b4+b5+b6+white*0.5362)*0.11; b6=white*0.115926;
    }
  } else {
    for (let i=0;i<bufferSize;i++) data[i] = Math.random()*2-1;
  }
  return buffer;
}
function playNoise(type){
  stopNoise();
  const ctx = ensureNoiseContext();
  const source = ctx.createBufferSource();
  source.buffer = makeNoiseBuffer(ctx, type);
  source.loop = true;
  const gain = ctx.createGain();
  gain.gain.value = 0.25;
  source.connect(gain).connect(ctx.destination);
  source.start(0);
  state.noise.source = source; state.noise.gain = gain; state.noise.playing = true; state.noise.type = type;
}
function stopNoise(){
  if (state.noise.source){ try{ state.noise.source.stop(); }catch(e){} try{ state.noise.source.disconnect(); }catch(e){} state.noise.source = null; }
  state.noise.playing = false;
}


/* ---- Study Rooms ---- */
/* ============================================================
   DISCUSSION ROOMS — study room + classroom + debate + leaderboard.
   Data layer first (this block), UI further below.
   ============================================================ */
async function generateDiscussionRoomCode(){
  const year = new Date().getFullYear();
  for (let attempt=0; attempt<8; attempt++){
    const seq = String(Math.floor(1 + Math.random()*9998)).padStart(4,'0');
    const code = `DR-${year}-${seq}`;
    const { data } = await supabase.from('discussion_rooms').select('id').eq('room_code', code).maybeSingle();
    if (!data) return code;
  }
  return `DR-${year}-${Date.now().toString().slice(-4)}`;
}
async function createDiscussionRoom(fields){
  const room_code = await generateDiscussionRoomCode();
  const { data, error } = await supabase.from('discussion_rooms').insert({
    room_code, name: fields.name, description: fields.description || null,
    subject_id: fields.subjectId || null, host_id: state.session.user.id,
    max_members: fields.maxMembers || 30, privacy: fields.privacy || 'public',
    scoring_enabled: fields.scoringEnabled !== false, leaderboard_enabled: fields.leaderboardEnabled !== false,
    medals_enabled: fields.medalsEnabled !== false,
  }).select().single();
  if (error) throw error;
  await supabase.from('discussion_room_members').insert({ room_id: data.id, user_id: state.session.user.id });
  return data;
}
async function loadMyDiscussionRooms(){
  if (!state.session){ state.discussionRooms = []; return; }
  const { data: memberships } = await supabase.from('discussion_room_members').select('room_id').eq('user_id', state.session.user.id);
  const memberIds = (memberships||[]).map(m=>m.room_id);
  const { data: publicRooms } = await supabase.from('discussion_rooms').select('*').eq('privacy','public').order('created_at',{ ascending:false }).limit(30);
  const ids = new Set([...(memberIds||[]), ...(publicRooms||[]).map(r=>r.id)]);
  const { data } = await supabase.from('discussion_rooms').select('*').in('id', [...ids]).order('created_at',{ ascending:false });
  state.discussionRooms = data || [];
}
async function joinDiscussionRoomByCode(code){
  const { data: room } = await supabase.from('discussion_rooms').select('*').eq('room_code', code.trim().toUpperCase()).maybeSingle();
  if (!room) throw new Error('No discussion room found with that ID');
  const { error } = await supabase.from('discussion_room_members').upsert({ room_id: room.id, user_id: state.session.user.id });
  if (error) throw error;
  return room;
}
async function loadDiscussionRoomMembers(roomId){
  const { data } = await supabase.from('discussion_room_members').select('*, profiles(username,name,avatar_url,role)').eq('room_id', roomId).order('joined_at');
  return data || [];
}
async function toggleRaiseHand(roomId, raised){
  const { error } = await supabase.from('discussion_room_members').update({ hand_raised: raised, hand_raised_at: raised ? new Date().toISOString() : null }).eq('room_id', roomId).eq('user_id', state.session.user.id);
  if (error) throw error;
}
async function loadHandQueue(roomId){
  const { data } = await supabase.from('discussion_room_members').select('*, profiles(username,name,avatar_url)').eq('room_id', roomId).eq('hand_raised', true).order('hand_raised_at');
  return data || [];
}

/* -- teacher management -- */
async function appointTeacher(roomId, userId){
  const { error } = await supabase.from('discussion_rooms').update({ teacher_id: userId }).eq('id', roomId);
  if (error) throw error;
  // make sure the newly-appointed teacher is also a room member
  await supabase.from('discussion_room_members').upsert({ room_id: roomId, user_id: userId });
  createNotification(userId, 'teacher_appointed', '👨‍🏫 You have been appointed as teacher of a discussion room.');
}
async function removeTeacher(roomId){
  const { error } = await supabase.from('discussion_rooms').update({ teacher_id: null }).eq('id', roomId);
  if (error) throw error;
}
async function searchUsersByName(query){
  if (!query || query.length < 2) return [];
  const { data } = await supabase.from('profiles').select('id,username,name,avatar_url').or(`username.ilike.%${query}%,name.ilike.%${query}%`).limit(8);
  return data || [];
}

/* -- topics -- */
async function createDiscussionTopic(roomId, fields){
  // A new topic replaces the old "active" one so there's always exactly one
  // topic on the board at a time, matching the single big Topic Board in the UI.
  await supabase.from('discussion_topics').update({ is_active:false }).eq('room_id', roomId).eq('is_active', true);
  const { error } = await supabase.from('discussion_topics').insert({
    room_id: roomId, title: fields.title, description: fields.description || null,
    subject_id: fields.subjectId || null, difficulty: fields.difficulty || 'medium',
    discussion_minutes: fields.minutes || 20, image_url: fields.imageUrl || null,
    file_url: fields.fileUrl || null, created_by: state.session.user.id,
  });
  if (error) throw error;
}
async function loadActiveTopic(roomId){
  const { data } = await supabase.from('discussion_topics').select('*').eq('room_id', roomId).eq('is_active', true).order('created_at',{ ascending:false }).limit(1).maybeSingle();
  return data || null;
}

/* -- rounds -- */
const ROUND_TYPE_QUESTIONS = {
  knowledge: 'What do you already know about this topic?',
  thinking: 'What do you think is the biggest problem related to this topic?',
  advice: 'What solution or advice would you give?',
  challenge: 'Harder follow-up — explain your reasoning, not just your answer.',
  final: 'What did you learn from this discussion?',
};
async function createDiscussionRound(roomId, topicId, roundType, customQuestion, timerSeconds){
  const { count } = await supabase.from('discussion_rounds').select('id', { count:'exact', head:true }).eq('room_id', roomId);
  const { data, error } = await supabase.from('discussion_rounds').insert({
    room_id: roomId, topic_id: topicId, round_number: (count||0)+1, round_type: roundType,
    question: customQuestion || ROUND_TYPE_QUESTIONS[roundType] || 'Share your thoughts.',
    timer_seconds: timerSeconds || 60, created_by: state.session.user.id,
  }).select().single();
  if (error) throw error;
  return data;
}
async function startDiscussionRound(roundId, participantId){
  const { error } = await supabase.from('discussion_rounds').update({ status:'active', started_at:new Date().toISOString(), current_participant_id: participantId || null }).eq('id', roundId);
  if (error) throw error;
}
async function selectRoundParticipant(roundId, participantId){
  const { error } = await supabase.from('discussion_rounds').update({ current_participant_id: participantId }).eq('id', roundId);
  if (error) throw error;
  if (participantId) createNotification(participantId, 'your_turn', "✋ It's your turn — you have been selected to answer.");
}
async function endDiscussionRound(roundId){
  const { error } = await supabase.from('discussion_rounds').update({ status:'ended', ended_at:new Date().toISOString() }).eq('id', roundId);
  if (error) throw error;
}
async function loadDiscussionRounds(roomId){
  const { data } = await supabase.from('discussion_rounds').select('*').eq('room_id', roomId).order('round_number');
  return data || [];
}

/* -- answers & scoring -- */
async function submitDiscussionAnswer(roundId, content, timeTakenSeconds){
  const { data, error } = await supabase.from('discussion_answers').insert({
    round_id: roundId, user_id: state.session.user.id, content, time_taken_seconds: timeTakenSeconds || null,
  }).select().single();
  if (error) throw error;
  return data;
}
async function scoreDiscussionAnswer(answerId, scores){
  // Server-side trigger clamps every value to 0-10 (0-20 for bonus) and
  // stamps evaluated_by/at — whatever we send here is a *request*, not the
  // final truth (see protect_discussion_answer_scores in schema.sql).
  const { data, error } = await supabase.from('discussion_answers').update({
    knowledge_score: scores.knowledge, reasoning_score: scores.reasoning, creativity_score: scores.creativity,
    relevance_score: scores.relevance, communication_score: scores.communication, bonus_points: scores.bonus || 0,
    feedback: scores.feedback || null,
  }).eq('id', answerId).select().single();
  if (error) throw error;
  createNotification(data.user_id, 'answer_scored', `🧠 Your answer received ${data.total_score} points.`);
  return data;
}
async function loadAnswersForRound(roundId){
  const { data } = await supabase.from('discussion_answers').select('*, profiles(username,name,avatar_url)').eq('round_id', roundId).order('submitted_at');
  return data || [];
}

/* -- leaderboard (always computed live from real answers, never stored) -- */
async function loadDiscussionLeaderboard(roomId){
  const { data } = await supabase.from('discussion_answers').select('user_id, total_score, content, profiles(username,name,avatar_url), discussion_rounds!inner(room_id)').eq('discussion_rounds.room_id', roomId);
  const byUser = {};
  (data||[]).forEach(a=>{
    const u = byUser[a.user_id] ||= { user_id:a.user_id, profile:a.profiles, total:0, count:0, best:0 };
    u.total += a.total_score || 0; u.count += 1; u.best = Math.max(u.best, a.total_score||0);
  });
  return Object.values(byUser).sort((a,b)=>b.total-a.total);
}

/* -- polls -- */
async function createDiscussionPoll(roomId, question, options){
  const { data: poll, error } = await supabase.from('discussion_polls').insert({ room_id: roomId, question, created_by: state.session.user.id }).select().single();
  if (error) throw error;
  const rows = options.map((label,i)=>({ poll_id: poll.id, label, position:i }));
  const { error: optErr } = await supabase.from('discussion_poll_options').insert(rows);
  if (optErr) throw optErr;
  return poll;
}
async function voteOnPoll(pollId, optionId){
  const { error } = await supabase.from('discussion_poll_votes').upsert({ poll_id: pollId, option_id: optionId, user_id: state.session.user.id });
  if (error) throw error;
}
async function loadActivePolls(roomId){
  const { data: polls } = await supabase.from('discussion_polls').select('*, discussion_poll_options(*)').eq('room_id', roomId).eq('is_active', true).order('created_at',{ ascending:false });
  const withVotes = [];
  for (const poll of (polls||[])){
    const { data: votes } = await supabase.from('discussion_poll_votes').select('option_id, user_id').eq('poll_id', poll.id);
    withVotes.push({ ...poll, votes: votes || [] });
  }
  return withVotes;
}

/* -- discussion chat (same shape as study-room chat) -- */
async function loadDiscussionMessages(roomId){
  const { data } = await supabase.from('discussion_messages').select('*, profiles(username,name,avatar_url,role)').eq('room_id', roomId).order('created_at',{ ascending:true }).limit(150);
  state.discussionMessages = data || [];
}
async function sendDiscussionMessage(roomId, content){
  const { data, error } = await supabase.from('discussion_messages').insert({ room_id: roomId, sender_id: state.session.user.id, content }).select('*, profiles(username,name,avatar_url,role)').single();
  if (error) throw error;
  return data;
}
async function pinDiscussionMessage(messageId, pinned){
  const { error } = await supabase.from('discussion_messages').update({ pinned }).eq('id', messageId);
  if (error) throw error;
}
function subscribeDiscussionChannel(roomId){
  if (state.discussionChannel) supabase.removeChannel(state.discussionChannel);
  state.discussionChannel = supabase.channel('discussion-'+roomId)
    .on('postgres_changes', { event:'INSERT', schema:'public', table:'discussion_messages', filter:`room_id=eq.${roomId}` }, async payload => {
      if (state.discussionMessages.some(m=>m.id===payload.new.id)) return;
      const { data: prof } = await supabase.from('profiles').select('username,name,avatar_url,role').eq('id', payload.new.sender_id).single();
      state.discussionMessages.push({ ...payload.new, profiles: prof });
      if (state.view==='discussion' && state.activeDiscussionRoomId===roomId && state.discussionTab==='discussion') drawDiscussionMessages();
    })
    .on('postgres_changes', { event:'DELETE', schema:'public', table:'discussion_messages' }, payload => {
      if (payload.old?.id && state.view==='discussion' && state.activeDiscussionRoomId===roomId) removeMessageLive(state.discussionMessages, payload.old.id, 'discussionMessages', drawDiscussionMessages);
    })
    .on('postgres_changes', { event:'*', schema:'public', table:'discussion_rounds', filter:`room_id=eq.${roomId}` }, async () => {
      state.discussionRounds = await loadDiscussionRounds(roomId);
      if (state.view==='discussion' && state.activeDiscussionRoomId===roomId && state.discussionTab==='rounds') switchDiscussionTab('rounds');
    })
    .subscribe();
}

/* -- achievements -- */
async function awardDiscussionWinners(roomId){
  const { error } = await supabase.rpc('award_discussion_winners', { p_room_id: roomId });
  if (error) throw error;
  const achievements = await loadRoomAchievements(roomId);
  achievements.forEach(a=>{
    createNotification(a.user_id, 'discussion_award', `🏆 You won ${AWARD_LABELS[a.award_type]?.label || a.award_type} in a discussion room!`);
  });
}
async function loadRoomAchievements(roomId){
  const { data } = await supabase.from('discussion_achievements').select('*, profiles(username,name,avatar_url)').eq('room_id', roomId).order('awarded_at',{ ascending:false });
  return data || [];
}
async function loadMyAchievements(){
  if (!state.session) return [];
  const { data } = await supabase.from('discussion_achievements').select('*').eq('user_id', state.session.user.id).order('awarded_at',{ ascending:false });
  return data || [];
}
const AWARD_LABELS = {
  champion:{ label:'Discussion Champion', emoji:'🏆' }, best_thinker:{ label:'Best Thinker', emoji:'🧠' },
  most_creative:{ label:'Most Creative', emoji:'💡' }, knowledge_master:{ label:'Knowledge Master', emoji:'📚' },
  best_communicator:{ label:'Best Communicator', emoji:'🗣' }, helpful_student:{ label:'Helpful Student', emoji:'🤝' },
};
const MEDAL_EMOJI = { bronze:'🥉', silver:'🥈', gold:'🥇', champion:'🏆', master_thinker:'🌟' };

async function renderRooms(){
  const el = document.getElementById('view-rooms');
  if (!state.session){ el.innerHTML = `<div class="empty"><p>Log in to use Study Rooms.</p></div>`; return; }
  if (state.activeRoomId){ await renderRoomChat(el); return; }
  el.innerHTML = `
    <div class="section-head"><h2>Study Rooms</h2></div>
    <p style="font-size:12px;color:var(--ink-faint);margin:-10px 0 16px;">Study together in real time, video call, and play music together. Every room has its own 6-digit number — share it with friends.</p>
    <div class="room-join-bar">
      <button class="btn btn-primary btn-sm" id="createRoomBtn">${ICONS.plus} Create a room</button>
      <div class="room-join-input">
        <span>#</span>
        <input id="joinCodeInput" placeholder="Enter room number" maxlength="6" inputmode="numeric">
      </div>
      <button class="btn btn-secondary btn-sm" id="joinCodeBtn">Join</button>
    </div>
    <div id="roomsList" class="room-grid"></div>
  `;
  document.getElementById('createRoomBtn').addEventListener('click', openCreateRoomModal);
  document.getElementById('joinCodeBtn').addEventListener('click', async ()=>{
    const code = document.getElementById('joinCodeInput').value.trim();
    if (code.length !== 6){ toast('Enter the 6-digit room number'); return; }
    try{
      await joinRoomByCode(code);
      await loadMyRooms();
      renderRoute();
      toast('Joined the room');
    }catch(err){
      if (err.needsAccess) openRequestAccessModal(err.room);
      else toast(err.message);
    }
  });
  const list = el.querySelector('#roomsList');
  const isAdmin = state.profile?.role === 'admin';
  const banners = ['rb-indigo','rb-amber','rb-green','rb-coral','rb-grape'];
  list.innerHTML = state.rooms.length ? state.rooms.map((r,i)=>{
    const isHost = r.created_by === state.session.user.id;
    const banner = banners[i % banners.length];
    return `
    <div class="room-card ${r.is_premium?'room-card-vip':''}" data-room="${r.id}">
      <div class="room-card-banner ${banner}">
        ${r.is_premium ? `<span class="room-vip-badge">${ICONS.crown} VIP</span>` : ''}
        ${r.locked ? `<span class="room-vip-badge" style="color:var(--red);">🔒 Locked</span>` : ''}
        <span class="room-card-emoji">📚</span>
      </div>
      <div class="room-card-body">
        <p class="room-card-title">${esc(r.name)}</p>
        <div class="room-card-code">#${r.room_code}</div>
        <p class="room-card-meta">${isHost ? 'You host this room' : (r.is_premium ? `₹${r.price}/month` : 'Free room')}</p>
        <div class="room-card-actions">
          <button class="btn btn-primary btn-sm" data-enter-room="${r.id}" style="flex:1;justify-content:center;">Enter</button>
          ${(isAdmin||isHost) ? `<button class="btn btn-secondary btn-sm" data-manage-room="${r.id}">Manage</button>` : ''}
        </div>
      </div>
    </div>`;
  }).join('') : `<div class="empty"><p>No rooms yet. Create one or join with a number.</p></div>`;
  list.querySelectorAll('[data-enter-room]').forEach(b=>b.addEventListener('click', async ()=>{
    state.activeRoomId = b.dataset.enterRoom;
    await loadRoomMessages(state.activeRoomId);
    subscribeRoomChannel(state.activeRoomId);
    await loadNowPlaying(state.activeRoomId);
    subscribeNowPlaying(state.activeRoomId);
    renderRoute();
  }));
  list.querySelectorAll('[data-manage-room]').forEach(b=>b.addEventListener('click', async e=>{
    e.stopPropagation();
    const room = state.rooms.find(r=>r.id===b.dataset.manageRoom);
    await openManageRoomModal(room);
  }));
}
async function openCreateRoomModal(){
  const isAdmin = state.profile?.role === 'admin';
  let codes = [];
  let mine = [];
  try{ codes = await fetchAvailableRoomCodes(); }catch(e){ codes = []; }
  try{ mine = await fetchMyAssignedRoomCodes(); }catch(e){ mine = []; }
  const reserved = codes.filter(c=>c.is_admin_reserved);
  const vip = codes.filter(c=>!c.is_admin_reserved);
  const vipLabel = c => (!isAdmin && Number(c.price) > 0) ? `₹${c.price} one-time · paid, assigned by admin` : `+₹${c.price} one-time`;
  openModal(`
    <div class="modal">
      <h3>Create a study room</h3>
      <label>Room name</label><input id="mrName" placeholder="e.g. NEET Biology Group">
      <label style="margin-top:10px;">Room number</label>
      <select id="mrCode">
        <option value="">🎲 Random 6-digit number (free)</option>
        ${isAdmin ? reserved.map(c=>`<option value="${c.code}">👑 ${c.code} — Admin reserved</option>`).join('') : ''}
        ${mine.map(c=>`<option value="${esc(c.code)}">✅ ${esc(c.code)} — Your VIP number</option>`).join('')}
        ${vip.map(c=>`<option value="${c.code}">✨ ${c.code} — VIP number (${vipLabel(c)})</option>`).join('')}
      </select>
      ${isAdmin ? `
        <label style="display:flex;align-items:center;gap:8px;margin-top:10px;"><input type="checkbox" id="mrPremium" style="width:auto;margin:0;"> VIP room (you set the monthly price, subscribers only)</label>
        <div id="mrPriceWrap" style="display:none;margin-top:8px;"><label>Price (₹ / month)</label><input id="mrPrice" type="number" min="0" step="1" placeholder="e.g. 99"></div>
        <p style="font-size:11.5px;color:var(--ink-faint);margin-top:6px;">As the host, you and other admins always join for free. You can also invite specific people in for free afterwards from "Manage room" — the price only applies to strangers joining by code.</p>
      ` : `
        <label style="margin-top:10px;">Monthly price for joiners (₹)</label>
        <input id="mrPrice" type="number" min="1" step="1" placeholder="e.g. 49" value="49">
        <p style="font-size:11.5px;color:var(--ink-faint);margin-top:6px;">You (the host) always join free, and you can invite specific friends in for free too — this monthly price only applies to strangers who join using your room's code.</p>
      `}
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelRoom">Cancel</button><button class="btn btn-primary" id="saveRoom">Create</button></div>
    </div>
  `);
  document.getElementById('cancelRoom').addEventListener('click', closeModal);
  document.getElementById('mrPremium')?.addEventListener('change', e=>{
    document.getElementById('mrPriceWrap').style.display = e.target.checked ? 'block' : 'none';
  });
  document.getElementById('saveRoom').addEventListener('click', async ()=>{
    const name = document.getElementById('mrName').value.trim();
    if (!name){ toast('Give the room a name'); return; }
    const isPremium = document.getElementById('mrPremium')?.checked || false;
    const price = document.getElementById('mrPrice')?.value || 0;
    const vipCode = document.getElementById('mrCode').value || null;
    if (!isAdmin && Number(price) <= 0){ toast('Set a price of at least ₹1 for your room'); return; }
    try{
      const room = await createStudyRoom(name, isPremium, price, vipCode);
      closeModal();
      toast(`Room created — number: ${room.room_code}`);
      await loadMyRooms();
      renderRoute();
    }catch(err){ toast(err.message || 'Could not create room'); }
  });
}
function openRequestAccessModal(room){
  openModal(`
    <div class="modal">
      <h3>${ICONS.crown} VIP room</h3>
      <p style="font-size:13.5px;color:var(--ink-soft);">"${esc(room.name)}" is a paid room${room.price>0?` (₹${room.price}/month)`:''}. Send a request and the host will approve you once things are sorted.</p>
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelReq">Cancel</button><button class="btn btn-primary" id="sendReq">Request access</button></div>
    </div>
  `);
  document.getElementById('cancelReq').addEventListener('click', closeModal);
  document.getElementById('sendReq').addEventListener('click', async ()=>{
    try{
      await requestRoomAccess(room.id);
      closeModal();
      toast('Request sent — you\'ll be able to join once the host approves');
    }catch(err){ toast(err.message || 'Could not send request'); }
  });
}
async function inviteUserToRoom(roomId, username){
  const { data: target } = await supabase.from('profiles').select('id').eq('username', username.trim()).maybeSingle();
  if (!target) throw new Error('No user found with that username');
  const { error } = await supabase.from('study_room_members').upsert({ room_id: roomId, user_id: target.id });
  if (error) throw error;
}
async function openManageRoomModal(room){
  await loadRoomAccessRequests(room.id);
  const reqs = state.roomAccessRequests;
  const subscriptions = await loadRoomSubscriptions(room.id);
  const allMembers = await loadAllRoomMembers(room.id);
  const bans = await loadRoomBans(room.id);
  const myId = state.session.user.id;
  openModal(`
    <div class="modal">
      <h3>Manage "${esc(room.name)}"</h3>
      <p style="font-size:12px;color:var(--ink-faint);margin:-4px 0 12px;">Room number: <strong style="color:var(--ink);">#${room.room_code}</strong></p>
      <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="mgLocked" style="width:auto;margin:0;" ${room.locked?'checked':''}> 🔒 Lock room (no new joins right now)</label>
      <label style="display:flex;align-items:center;gap:8px;margin-top:8px;"><input type="checkbox" id="mgPremium" style="width:auto;margin:0;" ${room.is_premium?'checked':''}> VIP room</label>
      <div id="mgPriceWrap" style="display:${room.is_premium?'block':'none'};margin-top:8px;"><label>Price (₹ / month)</label><input id="mgPrice" type="number" min="0" step="1" value="${room.price||0}"></div>
      <label style="margin-top:10px;">Pinned message (shown at the top of the chat)</label>
      <input id="mgPinned" placeholder="e.g. Today's syllabus: Chapter 4" value="${esc(room.pinned_message||'')}">
      <div style="height:1px;background:var(--hair);margin:14px 0;"></div>
      <p style="font-size:12px;font-weight:600;margin:0 0 6px;">Invite someone directly (always free, even in a VIP room)</p>
      <div style="display:flex;gap:8px;">
        <input id="mgInviteUsername" placeholder="Their username">
        <button class="btn btn-secondary btn-sm" id="mgInviteBtn">Invite</button>
      </div>
      <p style="font-size:12px;font-weight:600;margin:14px 0 6px;">Members (${allMembers.length})</p>
      <div style="max-height:200px;overflow-y:auto;">
        ${allMembers.map(m=>{
          const isMe = m.user_id === myId;
          const isRoomHost = m.user_id === room.created_by;
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 0;border-bottom:1px solid var(--hair);flex-wrap:wrap;">
            <span style="font-size:13px;min-width:0;word-break:break-word;">${esc(m.profiles?.name || m.profiles?.username || 'Student')} ${isRoomHost?'<span class="tag" style="background:var(--amber-soft);color:#7A5410;">Host</span>':m.co_host?'<span class="tag">Co-Host</span>':''}</span>
            ${(!isMe && !isRoomHost) ? `<span style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;">
              <button class="btn btn-secondary btn-sm" data-cohost="${m.user_id}" data-current="${m.co_host}">${m.co_host?'Remove co-host':'Make co-host'}</button>
              <button class="btn btn-secondary btn-sm" data-remove="${m.user_id}">Remove</button>
              <button class="btn btn-danger btn-sm" data-block="${m.user_id}">Block</button>
            </span>` : ''}
          </div>`;
        }).join('')}
      </div>
      ${reqs.length ? `
        <p style="font-size:12px;font-weight:600;margin:14px 0 6px;">Pending access requests</p>
        <div style="max-height:160px;overflow-y:auto;">
          ${reqs.map(r=>`
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--hair);flex-wrap:wrap;">
              <span style="font-size:13px;min-width:0;word-break:break-word;">${esc(r.profiles?.name || r.profiles?.username || 'Student')}</span>
              <span style="display:flex;gap:6px;flex-shrink:0;">
                <button class="btn btn-secondary btn-sm" data-reject="${r.id}">Reject</button>
                <button class="btn btn-primary btn-sm" data-approve="${r.id}">Approve</button>
              </span>
            </div>`).join('')}
        </div>
      ` : ''}
      ${room.is_premium && subscriptions.length ? `
        <p style="font-size:12px;font-weight:600;margin:14px 0 6px;">Subscribers</p>
        <div style="max-height:160px;overflow-y:auto;">
          ${subscriptions.map(m=>{
            const expired = m.expires_at && new Date(m.expires_at) < new Date();
            const daysLeft = m.expires_at ? Math.ceil((new Date(m.expires_at) - new Date())/86400000) : null;
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--hair);flex-wrap:wrap;">
              <span style="font-size:13px;min-width:0;word-break:break-word;">${esc(m.profiles?.name || m.profiles?.username || 'Student')}</span>
              <span style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                <span style="font-size:11px;color:${expired?'var(--red)':'var(--ink-faint)'};">${expired ? 'Expired' : `${daysLeft}d left`}</span>
                <button class="btn btn-secondary btn-sm" data-renew="${m.id}">Renew 30d</button>
              </span>
            </div>`;
          }).join('')}
        </div>
      ` : ''}
      ${bans.length ? `
        <p style="font-size:12px;font-weight:600;margin:14px 0 6px;">Blocked users</p>
        <div style="max-height:160px;overflow-y:auto;">
          ${bans.map(b=>`
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--hair);flex-wrap:wrap;">
              <span style="font-size:13px;min-width:0;word-break:break-word;">${esc(b.profiles?.name || b.profiles?.username || 'Student')}</span>
              <button class="btn btn-secondary btn-sm" data-unban="${b.user_id}">Unblock</button>
            </div>`).join('')}
        </div>
      ` : ''}
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelMg">Close</button><button class="btn btn-primary" id="saveMg">Save changes</button></div>
    </div>
  `);
  document.getElementById('cancelMg').addEventListener('click', closeModal);
  document.getElementById('mgPremium').addEventListener('change', e=>{
    document.getElementById('mgPriceWrap').style.display = e.target.checked ? 'block' : 'none';
  });
  document.getElementById('mgLocked').addEventListener('change', async e=>{
    const wantLocked = e.target.checked;
    e.target.disabled = true;
    try{
      await toggleRoomLock(room.id, wantLocked);
      toast(wantLocked ? 'Room locked — no new joins' : 'Room unlocked');
    }catch(err){
      e.target.checked = !wantLocked; // restore correct UI state on failure
      toast(err.message || 'Could not update the lock — try again');
    }
    e.target.disabled = false;
  });
  document.querySelectorAll('[data-cohost]').forEach(b=>b.addEventListener('click', async ()=>{
    try{
      await setCoHost(room.id, b.dataset.cohost, b.dataset.current !== 'true');
      toast(b.dataset.current !== 'true' ? 'Made co-host' : 'Co-host removed');
    }catch(err){ toast(err.message || 'Could not update co-host'); }
    await openManageRoomModal(room);
  }));
  document.querySelectorAll('[data-remove]').forEach(b=>b.addEventListener('click', async ()=>{
    if (!confirm('Remove this person from the room?')) return;
    try{
      await removeMember(room.id, b.dataset.remove);
      toast('Removed from room');
    }catch(err){ toast(err.message || 'Could not remove that member'); }
    await openManageRoomModal(room);
  }));
  document.querySelectorAll('[data-block]').forEach(b=>b.addEventListener('click', async ()=>{
    if (!confirm('Block this person? They will not be able to rejoin with the room code.')) return;
    try{
      await banMember(room.id, b.dataset.block);
      toast('Blocked from room');
    }catch(err){ toast(err.message || 'Could not block that member'); }
    await openManageRoomModal(room);
  }));
  document.querySelectorAll('[data-approve],[data-reject]').forEach(b=>b.addEventListener('click', async ()=>{
    const req = reqs.find(r=>r.id === (b.dataset.approve || b.dataset.reject));
    try{
      await resolveRoomAccessRequest(req, !!b.dataset.approve);
      toast(b.dataset.approve ? 'Access approved for 30 days' : 'Request rejected');
    }catch(err){ toast(err.message || 'Could not process that request'); }
    await openManageRoomModal(room);
  }));
  document.querySelectorAll('[data-renew]').forEach(b=>b.addEventListener('click', async ()=>{
    try{
      await renewRoomAccess(b.dataset.renew);
      toast('Subscription renewed for 30 days');
    }catch(err){ toast(err.message || 'Could not renew — try again'); }
    await openManageRoomModal(room);
  }));
  document.querySelectorAll('[data-unban]').forEach(b=>b.addEventListener('click', async ()=>{
    try{
      await unbanMember(room.id, b.dataset.unban);
      toast('Unblocked — they can request access again');
    }catch(err){ toast(err.message || 'Could not unblock that user'); }
    await openManageRoomModal(room);
  }));
  document.getElementById('mgInviteBtn').addEventListener('click', async ()=>{
    const username = document.getElementById('mgInviteUsername').value.trim();
    if (!username) return;
    try{ await inviteUserToRoom(room.id, username); toast(`${username} added to the room for free`); document.getElementById('mgInviteUsername').value=''; }
    catch(err){ toast(err.message); }
  });
  document.getElementById('saveMg').addEventListener('click', async e=>{
    const btn = e.target;
    const isPremium = document.getElementById('mgPremium').checked;
    const price = document.getElementById('mgPrice')?.value || 0;
    const pinnedMessage = document.getElementById('mgPinned').value.trim();
    btn.disabled = true; btn.textContent = 'Saving...';
    try{
      await updateRoomSettings(room.id, { isPremium, price, pinnedMessage });
      closeModal();
      await loadMyRooms();
      renderRoute();
      toast('Room updated');
    }catch(err){
      btn.disabled = false; btn.textContent = 'Save changes';
      toast(err.message || 'Only admins can set a price');
    }
  });
}
async function renderRoomChat(el){
  const room = state.rooms.find(r=>r.id===state.activeRoomId);
  if (!room){ state.activeRoomId = null; return renderRooms(); }
  const isAdmin = state.profile?.role === 'admin';
  const isHost = room.created_by === state.session.user.id;
  const [members, studyTeacher, board] = await Promise.all([loadAllRoomMembers(room.id), loadStudyRoomTeacher(room.id), loadRoomBoard(room.id)]);
  state.roomMembersFull = members;
  room.teacher_id = studyTeacher?.teacher_id || null;
  room.teacher_type = studyTeacher?.teacher_type || null;
  room.bot_teacher_id = studyTeacher?.bot_teacher_id || null;
  const canControl = canControlBoard(room);
  state.roomCanDelete = canControl;   // host / teacher / admin message delete kar sakte hain
  state.roomTab = BOARD_TABS.includes(board?.active_tab) ? board.active_tab : 'whiteboard';
  const controllerName = studyTeacher?.teacher_id ? 'Teacher' : 'Host';

  el.innerHTML = `
    <div class="room-dark">
      <div class="rd-header">
        <button class="rd-icon-btn" id="backToRooms">${ICONS.back}</button>
        <div class="rd-title">
          <p class="rd-name"><span class="rd-live-dot"></span>${esc(room.name)} ${room.is_premium?`<span class="rd-vip-pill">${ICONS.crown} VIP</span>`:''}${room.locked?`<span class="rd-locked-pill">🔒 Locked</span>`:''}</p>
          <p class="rd-sub">Room #${room.room_code} · ${members.length} studying together${studyTeacher?.teacher_type==='bot' && getBotTeacher(studyTeacher.bot_teacher_id) ? ' · 🤖 '+esc(getBotTeacher(studyTeacher.bot_teacher_id).name) : (studyTeacher?.teacher_id ? ' · 👨‍🏫 Teacher' : '')}</p>
        </div>
        <div class="rd-header-actions">
          ${room.pinned_message ? `<span class="rd-pin-chip" title="${esc(room.pinned_message)}">📌 ${esc(room.pinned_message)}</span>` : ''}
          <span class="rd-timer" id="roomTimer" title="Time in this room">${ICONS.timer} 00:00</span>
          ${(isAdmin||isHost) ? `<button class="rd-icon-btn" id="manageRoomBtn" title="Manage room">${ICONS.admin}</button>` : ''}
          <button class="rd-leave-btn" id="leaveRoomBtn">Leave Room</button>
        </div>
      </div>
      <div class="rd-body">
        <div class="rd-main">
          <div class="rd-board ${canControl ? 'is-controller' : 'is-viewer'}">
            <div class="rd-board-bar">
              <div class="rd-board-tabs">
                <button class="rd-tab" data-rtab="whiteboard" ${canControl?'':'disabled'}><span class="rd-tab-icon">🖊</span>Whiteboard</button>
                <button class="rd-tab" data-rtab="notes" ${canControl?'':'disabled'}><span class="rd-tab-icon">📝</span>Notes</button>
                <button class="rd-tab" data-rtab="music" ${canControl?'':'disabled'}><span class="rd-tab-icon">🎵</span>Music</button>
                <button class="rd-tab" data-rtab="tasks" ${canControl?'':'disabled'}><span class="rd-tab-icon">✅</span>Tasks</button>
                <button class="rd-tab" data-rtab="teacher"><span class="rd-tab-icon">👨‍🏫</span>Teacher</button>
              </div>
              <span class="rd-board-status">${canControl ? '🎓 You are controlling the board' : `👀 ${controllerName} is controlling the board`}</span>
            </div>
            <div id="rdTabBody" class="rd-board-screen"></div>
          </div>
        </div>
        <div class="rd-side">
          <div class="rd-call-strip rd-class-video" id="rdCallStrip"></div>
          <div class="rd-chat-block">
            <div class="rd-chat-head">
              <p class="rd-side-title">Room Chat</p>
              <details class="rd-people-toggle">
                <summary>👥 ${members.length}</summary>
                <div class="rd-people-pop">
                  <p class="rd-side-title">Participants (${members.length})</p>
                  <div id="rdParticipants"></div>
                </div>
              </details>
            </div>
            <div id="roomMessages" class="rd-messages"></div>
            <div class="rd-composer">
              <button class="rd-file-btn" id="roomFileBtn" title="Attach a file">${ICONS.plus}</button>
              <input type="file" id="roomFileInput" accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt" style="display:none;">
              <textarea rows="1" id="roomInput" placeholder="Message the room..."></textarea>
              <button class="rd-send-btn" id="roomSend">${ICONS.send}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
  drawRoomMessages();
  renderCallStrip(document.getElementById('rdCallStrip'), room, 'study', { inline:true });
  if (state.voiceOptOut !== room.id) startCall(room.id, room, 'study');
  ['backToRooms','leaveRoomBtn'].forEach(id => document.getElementById(id)?.addEventListener('click', () => { state.voiceOptOut = null; }));
  renderParticipantsList(members, room);

  const timerEl = document.getElementById('roomTimer');
  const roomEnteredAt = Date.now();
  if (state.roomTimerInterval) clearInterval(state.roomTimerInterval);
  state.roomTimerInterval = setInterval(()=>{
    if (!timerEl || !timerEl.isConnected){ clearInterval(state.roomTimerInterval); state.roomTimerInterval = null; return; }
    const s = Math.floor((Date.now()-roomEnteredAt)/1000);
    const hh = Math.floor(s/3600), mm = Math.floor((s%3600)/60), ss = s%60;
    const pad = n=>String(n).padStart(2,'0');
    timerEl.innerHTML = `${ICONS.timer} ${hh>0 ? pad(hh)+':' : ''}${pad(mm)}:${pad(ss)}`;
  }, 1000);

  el.querySelector('#backToRooms').addEventListener('click', leaveRoomView);
  el.querySelector('#leaveRoomBtn').addEventListener('click', leaveRoomView);
  function leaveRoomView(){ navBack(()=>{ cleanupRoomSession(); state.activeRoomId = null; renderRoute(); }); }
  el.querySelector('#manageRoomBtn')?.addEventListener('click', ()=>openManageRoomModal(room));

  // Only controllers can change what the board shows; the change is saved
  // so every student's board follows along via subscribeRoomBoard.
  if (canControl){
    el.querySelectorAll('.rd-tab').forEach(b=>b.addEventListener('click', async ()=>{
      const tab = b.dataset.rtab;
      switchRoomTab(tab, room);
      try{ await setRoomBoardTab(room.id, tab); }catch(err){ toast('Could not switch the board. Please try again.'); }
    }));
  }
  else {
    // students AI teacher se pooch sakein; ye switch sirf unki apni screen par hota hai
    el.querySelector('.rd-tab[data-rtab="teacher"]')?.addEventListener('click', ()=>switchRoomTab('teacher', room));
  }
  addChatAIBar('roomMessages', 'study', room);
  subscribeRoomBoard(room.id, tab=>switchRoomTab(tab, room));
  switchRoomTab(state.roomTab, room);

  el.querySelector('#roomFileBtn').addEventListener('click', ()=>el.querySelector('#roomFileInput').click());
  el.querySelector('#roomFileInput').addEventListener('change', async e=>{
    const file = e.target.files[0];
    if (!file) return;
    toast('Uploading file...');
    try{
      const up = await uploadChatMedia(file);
      await sendRoomMessage(room.id, `📎 ${up.name}\n${up.url}`);
    }catch(err){ toast(err.message || 'Could not upload file — check the "attachments" storage bucket'); }
    e.target.value = '';
  });
  el.querySelector('#roomSend').addEventListener('click', async ()=>{
    const inp = el.querySelector('#roomInput');
    const val = inp.value.trim();
    if (!val) return;
    inp.value = '';
    const tempId = 'temp-'+Date.now();
    const temp = { id: tempId, sender_id: state.session.user.id, room_id: room.id, content: val, created_at: new Date().toISOString(), profiles: state.profile, pending: true };
    state.roomMessages.push(temp);
    drawRoomMessages();
    try{
      const real = await sendRoomMessage(room.id, val);
      const i = state.roomMessages.findIndex(m=>m.id===tempId);
      if (i>-1) state.roomMessages[i] = real;
      drawRoomMessages();
      maybeAIReply('study', room, val);
    }catch(err){
      state.roomMessages = state.roomMessages.filter(m=>m.id!==tempId);
      drawRoomMessages();
      inp.value = val;
      toast('Message failed to send — try again');
    }
  });
}
function renderParticipantsList(members, room){
  const wrap = document.getElementById('rdParticipants');
  if (!wrap) return;
  wrap.innerHTML = members.map(m=>{
    const prof = m.profiles || {};
    const inCall = m.user_id === state.session.user.id ? state.call.active : false; // presence of others in the Jitsi call isn't tracked in our own state
    const isRoomHost = m.user_id === room.created_by;
    return `<div class="rd-participant-row">
      <div class="avatar" style="width:24px;height:24px;font-size:10px;">${avatarInner(prof)}</div>
      <span>${esc(prof.name || prof.username || 'Member')}${roleBadge(prof)}</span>
      ${inCall ? `<span class="rd-participant-live" title="In the call">${ICONS.live}</span>` : ''}
      <span class="rd-participant-role">${isRoomHost ? 'Host' : ''}</span>
    </div>`;
  }).join('') || `<p style="font-size:12px;color:var(--rd-muted);margin:0;">No one here yet.</p>`;
}

function switchRoomTab(tab, room){
  state.roomTab = tab;
  document.querySelectorAll('.rd-tab').forEach(b=>b.classList.toggle('active', b.dataset.rtab===tab));
  const body = document.getElementById('rdTabBody');
  if (!body) return;
  const canControl = canControlBoard(room);
  if (tab==='music') renderMusicTab(body, room, canControl);
  else if (tab==='notes') renderNotesTab(body, room, canControl);
  else if (tab==='whiteboard') renderWhiteboardTab(body, room, canControl);
  else if (tab==='tasks') renderTasksTab(body, room, canControl);
  else if (tab==='teacher') renderRoomTeacherTab(body, room, state.roomMembersFull || [], { canManage: room.created_by === state.session.user.id || state.profile?.role === 'admin' });
}

// Study room (inline) aur Discussion room (Call tab) dono yahi voice panel dikhate hain.
function renderCallStrip(body, room, roomType='study', opts={}){
  voiceInjectStyles();
  body.innerHTML = `
    <div class="call-panel ${opts.inline ? 'call-panel-inline' : ''}" id="callPanelWrap">
      <div class="call-panel-head">
        <p class="rd-panel-title">🎙️ Voice room</p>
        <div style="display:flex;gap:6px;">
          <button class="rd-btn btn-sm" id="vcMore" title="Show who is in voice">👥 ▾</button>
          <button class="rd-btn rd-btn-primary btn-sm" id="startCallBtn">Join voice</button>
          <button class="rd-btn rd-btn-danger btn-sm" id="leaveCallBtn" style="display:none;">Leave</button>
        </div>
      </div>
      <div id="vcBody" class="vc-body"></div>
    </div>
  `;
  voicePanel = { el: body, room, roomType };
  body.querySelector('#startCallBtn').addEventListener('click', () => { state.voiceOptOut = null; startCall(room.id, room, roomType); });
  body.querySelector('#vcMore').addEventListener('click', () => body.querySelector('#callPanelWrap').classList.toggle('vc-open'));
  body.querySelector('#leaveCallBtn').addEventListener('click', () => { state.voiceOptOut = room.id; endCall(); });
  voiceRenderBody();
}
async function setCallFullscreen(on){
  state.call.fullscreen = on;
  document.documentElement.classList.toggle('call-fullscreen', on);
  if (on){
    try{ await document.documentElement.requestFullscreen?.(); }catch(e){}
    try{ if (screen.orientation?.lock) await screen.orientation.lock('landscape'); }catch(e){}
  } else {
    try{ if (document.fullscreenElement) await document.exitFullscreen?.(); }catch(e){}
    try{ screen.orientation?.unlock?.(); }catch(e){}
  }
}
document.addEventListener('fullscreenchange', ()=>{
  if (!document.fullscreenElement && state.call.fullscreen){
    document.documentElement.classList.remove('call-fullscreen');
    state.call.fullscreen = false;
  }
});

function renderMusicTab(body, room, canControl){
  body.innerHTML = `
    <div class="rd-panel">
      <p class="rd-panel-title">Focus sounds</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        <button class="rd-btn" data-noise="white">White noise</button>
        <button class="rd-btn" data-noise="pink">Rain-like</button>
        <button class="rd-btn" data-noise="brown">Deep hum</button>
        <button class="rd-btn" id="stopNoiseBtn">Stop</button>
      </div>
      <input type="range" id="noiseVolume" min="0" max="1" step="0.05" value="0.25" style="width:100%;">
    </div>
    <div class="rd-panel">
      <p class="rd-panel-title">🎵 Room jukebox</p>
      <div id="nowPlayingBox"></div>
      ${canControl ? `
      <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap;">
        <input id="ytLinkInput" class="rd-input" placeholder="Paste a YouTube song link..." style="flex:1;min-width:160px;">
        <button class="rd-btn rd-btn-primary" id="playForRoomBtn">Play for room</button>
      </div>` : ''}
      <p style="font-size:11px;color:var(--rd-muted);margin-top:6px;">${canControl ? 'Add a song. Students tap “Join &amp; listen” to hear it."Join &amp; listen" dabakar sync ho jayenge.' : 'Tap “Join &amp; listen” to hear the class music."Join &amp; listen" dabakar sath suno.'}</p>
    </div>
  `;
  drawNowPlaying();
  body.querySelectorAll('[data-noise]').forEach(b=>b.addEventListener('click', ()=>playNoise(b.dataset.noise)));
  body.querySelector('#stopNoiseBtn').addEventListener('click', stopNoise);
  body.querySelector('#noiseVolume').addEventListener('input', e=>{ if (state.noise.gain) state.noise.gain.gain.value = Number(e.target.value); });
  body.querySelector('#playForRoomBtn')?.addEventListener('click', async ()=>{
    const inp = body.querySelector('#ytLinkInput');
    const val = inp.value.trim();
    if (!val) return;
    try{ await setNowPlaying(room.id, val); inp.value = ''; toast('Now playing for the room'); }
    catch(err){ toast(err.message || 'Could not queue that song'); }
  });
}

async function renderNotesTab(body, room, canControl){
  body.innerHTML = `
    <div class="rd-panel" style="height:100%;display:flex;flex-direction:column;">
      <p class="rd-panel-title">📝 ${canControl ? 'Board notes (live)' : 'Board notes'}</p>
      <textarea id="roomNotesArea" class="rd-notes-area" placeholder="${canControl ? 'Write class notes here...' : 'No notes yet'}" ${canControl ? '' : 'readonly'}></textarea>
      ${canControl ? `<p id="notesSavedHint" style="font-size:11px;color:var(--rd-muted);margin-top:6px;">Saved automatically</p>` : ''}
    </div>
  `;
  const textarea = body.querySelector('#roomNotesArea');
  textarea.value = await loadRoomNotesText(room.id);
  subscribeRoomNotes(room.id, textarea);
  if (!canControl) return;
  textarea.addEventListener('input', ()=>{
    document.getElementById('notesSavedHint').textContent = 'Saving...';
    clearTimeout(notesSaveTimer);
    notesSaveTimer = setTimeout(async ()=>{
      await saveRoomNotesText(room.id, textarea.value);
      const hint = document.getElementById('notesSavedHint');
      if (hint) hint.textContent = 'Saved';
    }, 700);
  });
}

async function renderWhiteboardTab(body, room, canControl){
  body.innerHTML = `
    <div class="rd-panel rd-wb-panel" style="padding:10px;">
      ${canControl ? '' : '<p class="rd-panel-title" style="margin-bottom:8px;">🖊 Board</p>'}
      <div class="rd-wb-toolbar" ${canControl ? '' : 'hidden'}>
        ${['#33E0FF','#B084F7','#FF5C8A','#FFD166','#5CFFB0','#FFFFFF'].map(c=>`<button class="rd-wb-color" data-color="${c}" style="background:${c};"></button>`).join('')}
        <input type="range" id="wbSize" min="1" max="12" value="3" style="width:70px;">
        <button class="rd-btn" id="wbEraser">Eraser</button>
        <button class="rd-btn rd-btn-danger" id="wbClear">Clear board</button>
      </div>
      <canvas id="whiteboardCanvas" width="1600" height="853" class="rd-whiteboard ${canControl ? '' : 'readonly'}"></canvas>
    </div>
  `;
  const canvas = body.querySelector('#whiteboardCanvas');
  const strokes = await loadWhiteboardStrokes(room.id);
  strokes.forEach(s=>drawStrokeOnCanvas(canvas, s));
  subscribeWhiteboard(room.id, canvas);
  if (!canControl) return;
  setupWhiteboardCanvas(canvas, room.id);
  body.querySelectorAll('[data-color]').forEach(b=>b.addEventListener('click', ()=>{
    state.whiteboard.color = b.dataset.color;
    state.whiteboard.erasing = false;
    body.querySelectorAll('[data-color]').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');
  }));
  body.querySelector('#wbSize').addEventListener('input', e=>{ state.whiteboard.size = Number(e.target.value); });
  body.querySelector('#wbEraser').addEventListener('click', e=>{ state.whiteboard.erasing = !state.whiteboard.erasing; e.target.classList.toggle('active', state.whiteboard.erasing); });
  body.querySelector('#wbClear').addEventListener('click', async ()=>{ await clearWhiteboard(room.id); });
}

async function renderTasksTab(body, room, canControl){
  state.roomTasks = await loadRoomTasks(room.id);
  subscribeRoomTasks(room.id, ()=>drawTasksList(body, canControl));
  body.innerHTML = `
    <div class="rd-panel">
      <p class="rd-panel-title">✅ ${canControl ? 'Class tasks' : 'Class tasks'}</p>
      ${canControl ? `
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <input id="newTaskInput" class="rd-input" placeholder="Add a task, e.g. Finish Chapter 4" style="flex:1;">
        <button class="rd-btn rd-btn-primary" id="addTaskBtn">Add</button>
      </div>` : ''}
      <div id="tasksList"></div>
    </div>
  `;
  drawTasksList(body, canControl);
  if (!canControl) return;
  body.querySelector('#addTaskBtn').addEventListener('click', async ()=>{
    const inp = body.querySelector('#newTaskInput');
    const val = inp.value.trim();
    if (!val) return;
    inp.value = '';
    try{ await addRoomTask(room.id, val); }catch(e){ toast('Could not add task'); }
  });
}
function drawTasksList(body, canControl){
  const wrap = body.querySelector('#tasksList');
  if (!wrap) return;
  wrap.innerHTML = state.roomTasks.length ? state.roomTasks.map(t=>`
    <div class="rd-task-row">
      <label style="display:flex;align-items:center;gap:8px;flex:1;cursor:${canControl?'pointer':'default'};">
        <input type="checkbox" data-toggle-task="${t.id}" ${t.is_done?'checked':''} ${canControl?'':'disabled'}>
        <span style="${t.is_done?'text-decoration:line-through;color:var(--rd-muted);':''}">${esc(t.content)}</span>
      </label>
      ${canControl ? `<button class="rd-icon-btn small" data-del-task="${t.id}">${ICONS.x}</button>` : ''}
    </div>`).join('') : `<p style="font-size:12.5px;color:var(--rd-muted);">${canControl ? 'No tasks yet — add one above.' : 'No tasks yet.'}</p>`;
  if (!canControl) return;
  wrap.querySelectorAll('[data-toggle-task]').forEach(cb=>cb.addEventListener('change', e=>toggleRoomTask(e.target.dataset.toggleTask, e.target.checked)));
  wrap.querySelectorAll('[data-del-task]').forEach(b=>b.addEventListener('click', ()=>deleteRoomTask(b.dataset.delTask)));
}

async function uploadRoomFile(file){
  validateUpload(file, ['pdf','png','jpg','jpeg','webp','doc','docx','ppt','pptx']);
  const ext = (file.name.split('.').pop() || 'pdf').toLowerCase();
  const path = `room-files/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;
  const { error } = await supabase.storage.from('attachments').upload(path, file, { upsert:true });
  if (error) throw error;
  const { data } = supabase.storage.from('attachments').getPublicUrl(path);
  return data.publicUrl;
}
// ---- Chat media: sawal puchne ke liye image / video / audio / documents (Study + Discussion rooms) ----
const CHAT_MEDIA_RULES = {
  image: { ext: ['jpg','jpeg','png','webp','gif'], maxMB: 20 },       // photos upload se pehle chhoti kar di jaati hain
  video: { ext: ['mp4','webm','mov','m4v'], maxMB: 25 },
  audio: { ext: ['mp3','m4a','wav','ogg','aac'], maxMB: 10 },
  doc:   { ext: ['pdf','doc','docx','ppt','pptx','xls','xlsx','txt'], maxMB: 20 }
};
async function uploadChatMedia(file){
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const kind = Object.keys(CHAT_MEDIA_RULES).find(k => CHAT_MEDIA_RULES[k].ext.includes(ext));
  if (!kind) throw new Error('This file type is not allowed. Send an image, video, audio, PDF, Word, PPT, Excel or TXT file.');
  const max = CHAT_MEDIA_RULES[kind].maxMB;
  if (file.size > max * 1024 * 1024) throw new Error('File too large. ' + kind + ' maximum size: ' + max + ' MB.');
  let body = file, contentType = file.type || undefined, outExt = ext;
  if (kind === 'image' && ext !== 'gif'){ body = await resizeImage(file, 1600, 0.82); contentType = 'image/jpeg'; outExt = 'jpg'; }
  const path = `chat-media/${state.session.user.id.slice(0,8)}-${Date.now()}-${Math.random().toString(36).slice(2,7)}.${outExt}`;
  const { error } = await supabase.storage.from('attachments').upload(path, body, { upsert:false, cacheControl:'3600', contentType });
  if (error) throw error;
  const { data } = supabase.storage.from('attachments').getPublicUrl(path);
  return { url: data.publicUrl, kind, name: file.name };
}
// ---- Room chat mein AI teacher ----
// Har message par AI nahi bolta, sirf sawaal par (free limit bachane ke liye)
function looksLikeQuestion(t){
  t = String(t || '').replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, ''); // tareekh hisaab nahi hai
  // hisaab wale message: "7plus 6", "12 x 4", "9/3"
  if (/\d\s*(plus|minus|into|times|multiply|multiplied|divide|divided|[+*×÷^=]|x(?=\s*\d)|\s-\s|\/(?=\s*\d+\s*$))\s*(by\s*)?(\d|$)/i.test(t)) return true;
  if (/\b(define|meaning|formula|bataye|batana|matlab|help me|tell me|find|calculate)\b/i.test(t)) return true;
  return /[?？]\s*$|@ai\b|\b(kya|kyu|kyun|kaise|kaun|kitna|batao|samjhao|samjha do|what|why|how|who|when|explain|solve)\b|क्या|क्यों|कैसे|कौन|कितना|बताओ|समझाओ/i.test(t);
}
async function roomTeacherInfo(kind, roomId){
  const { data, error } = await supabase.from(kind==='study' ? 'study_rooms' : 'discussion_rooms').select('teacher_id,teacher_type,bot_teacher_id').eq('id', roomId).single();
  if (error) throw error;
  return data;
}
const aiBusy = new Set();
function showTyping(name){
  hideTyping();
  const wrap = document.getElementById('roomMessages') || document.getElementById('discussionMessages');
  if (!wrap) return;
  const el = document.createElement('p');
  el.id = 'aiTyping';
  el.style.cssText = 'font-size:12px;opacity:0.7;margin:6px 4px;';
  el.textContent = '🤖 ' + name + ' · Replying…';
  wrap.appendChild(el);
  wrap.scrollTop = wrap.scrollHeight;
}
function hideTyping(){ document.getElementById('aiTyping')?.remove(); }
async function postAIReply(kind, room, question, info){
  if (aiBusy.has(room.id)) return toast('Please wait, a reply is in progress.');
  aiBusy.add(room.id);
  try{
    const bot = getBotTeacher(info.bot_teacher_id) || autoBot('');
    const q = question.replace(/@ai\b/ig, '').trim().slice(0, 1200);
    showTyping(bot.name);
    const reply = await askAI({ bot:bot.name, calc:tryCalc(q), messages:[{ role:'user', content:q }] });
    const table = kind==='study' ? 'study_room_messages' : 'discussion_messages';
    const { data, error } = await supabase.from(table).insert({ room_id:room.id, sender_id:state.session.user.id, content:reply, ai_name:bot.name }).select('*, profiles(username,name,avatar_url,role)').single();
    if (error) throw error;
    const list = kind==='study' ? state.roomMessages : state.discussionMessages;
    const activeId = kind==='study' ? state.activeRoomId : state.activeDiscussionRoomId;
    if (activeId===room.id && !list.some(m=>m.id===data.id)){
      list.push(data);
      kind==='study' ? drawRoomMessages() : drawDiscussionMessages();
    }
  }catch(err){ console.error('[chat-ai]', err); toast(err.message || 'Could not reply. Please try again.'); }
  finally{ aiBusy.delete(room.id); hideTyping(); }
}
// Asli teacher appoint na ho tabhi AI apne aap jawab deta hai
async function maybeAIReply(kind, room, text){
  if (!looksLikeQuestion(text)) return;
  try{
    const info = await roomTeacherInfo(kind, room.id);
    if (info.teacher_id && info.teacher_type !== 'bot') return;
    await postAIReply(kind, room, text, info);
  }catch(err){ console.error('[chat-ai]', err); }
}
// Mic composer mein (+ ke bagal mein), study room mein focus timer
function addChatAIBar(listId, kind, room){
  const list = document.getElementById(listId);
  const input = document.getElementById(kind === 'study' ? 'roomInput' : 'discInput');
  if (!list || !input) return;
  if (kind === 'study'){
    const f = document.createElement('span');
    f.className = 'rd-btn btn-sm'; f.style.cssText = 'align-self:flex-start;margin:6px 0;';
    list.after(f); focusTimer(f);
  }
  addVoiceTyping(input, toast);
}

function drawRoomMessages(){
  const wrap = document.getElementById('roomMessages');
  if (!wrap) return;
  const myId = state.session?.user?.id;
  wrap.innerHTML = state.roomMessages.length ? chatBubblesHTML(state.roomMessages, myId, { idKey:'sender_id', canDelete: !!state.roomCanDelete }) : `<div class="empty"><p>No messages yet. Say hello to the room!</p></div>`;
  wrap.querySelectorAll('[data-viewprofile]').forEach(node=>node.addEventListener('click',()=>openUserProfileModal(node.dataset.viewprofile)));
  if (state.roomCanDelete) bindDeleteButtons(wrap, state.roomMessages, 'study_room_messages', drawRoomMessages);
  wrap.scrollTop = wrap.scrollHeight;
}
function drawNowPlaying(){
  const box = document.getElementById('nowPlayingBox');
  if (!box) return;
  const np = state.nowPlaying;
  if (!np){ box.innerHTML = `<p style="font-size:12px;color:var(--ink-faint);">No song playing yet — paste a link below.</p>`; return; }
  const by = np.profiles?.name || np.profiles?.username || 'someone';
  box.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
      <p style="font-size:13px;margin:0;flex:1;min-width:0;word-break:break-word;">${esc(np.title)} <span style="color:var(--ink-faint);font-size:11.5px;">· added by ${esc(by)}</span></p>
      <button class="btn btn-primary btn-sm" id="joinListenBtn" style="flex-shrink:0;">▶ Join &amp; listen</button>
    </div>
    <div id="ytPlayerWrap" style="margin-top:10px;"></div>
  `;
  // Browsers only allow autoplay-with-sound right after a real tap/click, so
  // syncing happens on demand via this button rather than automatically —
  // that's also the moment we calculate how far into the song to jump to.
  box.querySelector('#joinListenBtn').addEventListener('click', ()=>{
    const elapsed = Math.max(0, Math.floor((Date.now() - new Date(np.started_at).getTime())/1000));
    box.querySelector('#ytPlayerWrap').innerHTML = `<iframe width="100%" height="180" style="border-radius:10px;border:none;display:block;" src="https://www.youtube.com/embed/${np.video_id}?start=${elapsed}&autoplay=1" title="${esc(np.title)}" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
  });
}


/* ---- Room Teachers: human + built-in AI teacher bots ---- */
const BUILTIN_TEACHERS = [
  { id:'atlas', name:'Atlas (Science)', subjects:'Science • Biology • Physics', icon:'🔬',
    intro:'I teach step-by-step and explain the reason behind the answer.' },
  { id:'arya', name:'Arya (Maths)', subjects:'Mathematics • Reasoning', icon:'📐',
    intro:'I break problems into small steps and check the logic.' },
  { id:'nova', name:'Nova (English)', subjects:'English • Languages', icon:'📚',
    intro:'I explain grammar, vocabulary and writing with examples.' },
  { id:'mentor', name:'Mentor (General)', subjects:'General Study • Exams', icon:'🎓',
    intro:'I help with concepts, revision plans and exam-style questions.' }
];

function getBotTeacher(id){ return BUILTIN_TEACHERS.find(t=>t.id===id) || null; }

async function loadStudyRoomTeacher(roomId){
  const { data, error } = await supabase.from('study_rooms')
    .select('teacher_id,teacher_type,bot_teacher_id')
    .eq('id', roomId).maybeSingle();
  if (error) { console.warn('[teacher] study room teacher load failed', error); return null; }
  return data;
}

async function saveRoomTeacher(table, roomId, patch){
  const { error } = await supabase.from(table).update(patch).eq('id', roomId);
  if (error) throw error;
}

async function appointStudyTeacher(roomId, type, id){
  if (type === 'bot'){
    await saveRoomTeacher('study_rooms', roomId, { teacher_id:null, teacher_type:'bot', bot_teacher_id:id });
    return;
  }
  await saveRoomTeacher('study_rooms', roomId, { teacher_id:id, teacher_type:'human', bot_teacher_id:null });
  // Teacher ko room ka member bhi banao (warna wo room mein aa nahi payega / list mein dikhega nahi)
  const { error } = await supabase.from('study_room_members').upsert({ room_id:roomId, user_id:id });
  if (error) throw new Error('Teacher appointed, but could not be added to the room: ' + error.message);
}

async function removeStudyTeacher(roomId){
  await saveRoomTeacher('study_rooms', roomId, { teacher_id:null, teacher_type:null, bot_teacher_id:null });
}

function autoBot(subject){
  const s = (subject || '').toLowerCase(); const id = /math|reason/.test(s) ? 'arya' : /sci|phys|chem|bio/.test(s) ? 'atlas' : /engl|lang|hindi/.test(s) ? 'nova' : 'mentor';
  return getBotTeacher(id) || BUILTIN_TEACHERS[0];
}
async function initBotPicker(body, room){
  const sSel = body.querySelector('#botSubject'), cSel = body.querySelector('#botChapter'); if (!sSel || !cSel) return;
  state.roomStudy = state.roomStudy || {}; const saved = state.roomStudy[room.id] || {};
  const { data:subs } = await supabase.from('subjects').select('id,name').order('name');
  sSel.innerHTML = '<option value="">Choose a subject</option>' + (subs||[]).map(s=>`<option value="${esc(s.name)}" data-id="${s.id}">${esc(s.name)}</option>`).join('');
  async function loadChapters(){
    const opt = sSel.selectedOptions[0]; const id = opt?.dataset.id;
    let list = []; if (id){ const { data } = await supabase.from('topics').select('name').eq('subject_id', id).order('name'); list = data || []; }
    cSel.innerHTML = '<option value="">' + (id ? 'Whole subject / choose a chapter' : 'Choose a subject first') + '</option>' + list.map(t=>`<option value="${esc(t.name)}">${esc(t.name)}</option>`).join('');
    if (saved.chapter) cSel.value = saved.chapter;
  }
  if (saved.subject) sSel.value = saved.subject;
  await loadChapters();
  sSel.addEventListener('change', async ()=>{ saved.chapter = ''; state.roomStudy[room.id] = Object.assign(saved, { subject:sSel.value }); await loadChapters(); });
  cSel.addEventListener('change', ()=>{ state.roomStudy[room.id] = Object.assign(saved, { chapter:cSel.value }); });
}

function teacherDisplay(room){
  if (room.teacher_type === 'bot' && getBotTeacher(room.bot_teacher_id)) return getBotTeacher(room.bot_teacher_id);
  if (room.teacher_id){
    const m = (state.roomMembersFull||[]).find(x=>x.user_id===room.teacher_id);
    if (m) return { id:m.user_id, name:m.profiles?.name||m.profiles?.username||'Teacher', subjects:'Appointed teacher', icon:'👨‍🏫', human:true };
  }
  return null;
}

function teacherAnswer(bot, q){
  return 'Could not reply. Please try again.';
}

function renderRoomTeacherTab(body, room, members, perms){
  const current = teacherDisplay(room);
  body.innerHTML = `
    <div class="rd-panel">
      <p class="rd-panel-title">👨‍🏫 Room Teacher</p>
      ${current ? `
        <div style="display:flex;align-items:center;gap:10px;padding:10px;border:1px solid var(--rd-border);border-radius:10px;">
          <div style="font-size:28px;">${current.icon||'👨‍🏫'}</div>
          <div style="flex:1"><b style="color:var(--rd-text)">${esc(current.name)}</b><div style="font-size:12px;color:var(--rd-muted);">${esc(current.subjects||'Teacher')}</div></div>
          ${perms.canManage ? `<button class="rd-btn rd-btn-danger btn-sm" id="removeRoomTeacher">Remove</button>` : ''}
        </div>` : `<p style="color:var(--rd-muted);font-size:13px;">No teacher appointed yet.</p>`}
    </div>
    ${perms.canManage ? `
    <div class="rd-panel">
      <p class="rd-panel-title">Appoint Human Teacher</p>
      <input id="roomTeacherSearch" class="rd-input" placeholder="Search by name or username..." style="width:100%;">
      <div id="roomTeacherResults" style="margin-top:10px;"></div>
    </div>
    <div class="rd-panel">
      <p class="rd-panel-title">🤖 Appoint AI Teacher Bot</p>
      <div style="display:grid;gap:8px;">
        ${BUILTIN_TEACHERS.map(b=>`<button class="rd-btn" data-bot-teacher="${b.id}" style="text-align:left;">
          ${b.icon} <b>${esc(b.name)}</b><br><small style="color:var(--rd-muted);margin-left:26px;">${esc(b.subjects)}</small>
        </button>`).join('')}
      </div>
    </div>` : ''}
    ${!(current && current.human) ? `
    <div class="rd-panel">
      <p class="rd-panel-title">💬 Ask ${esc(current ? current.name : 'AI Teacher')}</p>
      <p style="font-size:12px;color:var(--rd-muted);margin:0 0 6px;">Pick what you are studying, so the teacher can focus on it.</p>
      <div style="display:grid;gap:8px;margin-bottom:8px;"><select id="botSubject" class="rd-input"></select><select id="botChapter" class="rd-input"></select></div>
      <textarea id="botQuestion" rows="3" class="rd-input" style="width:100%;resize:vertical;" placeholder="Type your question..."></textarea>
      <button class="rd-btn rd-btn-primary" id="askBotBtn" style="margin-top:8px;">Ask Teacher</button>
      <div id="botAnswer" style="margin-top:12px;white-space:pre-wrap;color:var(--rd-text);font-size:13px;"></div>
    </div>` : ''}
  `;
  body.querySelector('#removeRoomTeacher')?.addEventListener('click', async()=>{
    try{
      if (room.id) {
        const isStudy = state.activeRoomId === room.id;
        if (isStudy) await removeStudyTeacher(room.id); else if (state.activeDiscussionRoomId === room.id) { const {error}=await supabase.from('discussion_rooms').update({teacher_id:null,teacher_type:null,bot_teacher_id:null}).eq('id',room.id); if(error) throw error; }
        room.teacher_id=null; room.teacher_type=null; room.bot_teacher_id=null;
        renderRoomTeacherTab(body, room, members, perms);
        toast('Teacher removed');
      }
    }catch(err){ toast(err.message||'Could not remove teacher'); }
  });
  body.querySelectorAll('[data-bot-teacher]').forEach(btn=>btn.addEventListener('click', async()=>{
    try{
      const botId=btn.dataset.botTeacher;
      if (state.activeRoomId === room.id) await appointStudyTeacher(room.id,'bot',botId);
      else if (state.activeDiscussionRoomId === room.id) { const {error}=await supabase.from('discussion_rooms').update({teacher_id:null,teacher_type:'bot',bot_teacher_id:botId}).eq('id',room.id); if(error) throw error; }
      room.teacher_id=null; room.teacher_type='bot'; room.bot_teacher_id=botId;
      renderRoomTeacherTab(body, room, members, perms);
      toast('AI teacher appointed');
    }catch(err){ toast(err.message||'Could not appoint AI teacher'); }
  }));
  const input=body.querySelector('#roomTeacherSearch');
  const results=body.querySelector('#roomTeacherResults');
  let timer;
  input?.addEventListener('input',()=>{
    clearTimeout(timer);
    timer=setTimeout(async()=>{
      const q=input.value.trim();
      if(q.length<2){results.innerHTML='';return;}
      const users=await searchUsersByName(q);
      results.innerHTML=users.map(u=>`<div style="display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--rd-border);">
        <div class="avatar sm">${avatarInner(u)}</div><span style="flex:1;color:var(--rd-text);">${esc(u.name||u.username)}</span>
        <button class="rd-btn btn-sm" data-human-teacher="${u.id}">Appoint</button></div>`).join('') || '<p style="font-size:12px;color:var(--rd-muted);">No users found.</p>';
      results.querySelectorAll('[data-human-teacher]').forEach(b=>b.addEventListener('click',async()=>{
        try{
          if(state.activeRoomId===room.id){
            await appointStudyTeacher(room.id,'human',b.dataset.humanTeacher);
            // member list abhi purani hai — teacher ko turant dikhane ke liye usme jod do
            const u = users.find(x=>x.id===b.dataset.humanTeacher);
            if (u && !(state.roomMembersFull||[]).some(m=>m.user_id===u.id)) (state.roomMembersFull = state.roomMembersFull || []).push({ room_id:room.id, user_id:u.id, profiles:u });
          }
          else { const {error}=await supabase.from('discussion_rooms').update({teacher_id:b.dataset.humanTeacher,teacher_type:'human',bot_teacher_id:null}).eq('id',room.id); if(error) throw error; await supabase.from('discussion_room_members').upsert({room_id:room.id,user_id:b.dataset.humanTeacher}); }
          room.teacher_id=b.dataset.humanTeacher; room.teacher_type='human'; room.bot_teacher_id=null;
          renderRoomTeacherTab(body,room,members,perms); toast('Teacher appointed');
        }catch(err){toast(err.message||'Could not appoint teacher');}
      }));
    },300);
  });
  initBotPicker(body, room);
  body.querySelector('#askBotBtn')?.addEventListener('click', async ()=>{
    const q = body.querySelector('#botQuestion').value.trim(); const outEl = body.querySelector('#botAnswer'); if (!q) return;
    const subject = body.querySelector('#botSubject')?.value || '', chapter = body.querySelector('#botChapter')?.value || '';
    const bot = getBotTeacher(room.bot_teacher_id) || autoBot(subject);
    const calc = tryCalc(q); const hist = (state.botHist = state.botHist || {}); const h = (hist[room.id] = hist[room.id] || []);
    outEl.textContent = 'Replying…'; h.push({ role:'user', content:q });
    try{
      const reply = await askAI({ bot:bot.name, subject, chapter, calc, messages:h.slice(-8) });
      h.push({ role:'assistant', content:reply }); outEl.textContent = (calc ? '🧮 Exact result: ' + calc + '\n\n' : '') + reply;
    }catch(e){ h.pop(); outEl.textContent = (calc ? '🧮 Exact result: ' + calc + '\n\n' : '') + teacherAnswer(bot, q); toast(e.message); }
  });
}

/* ---- Discussion Rooms UI ---- */
async function renderDiscussionRooms(){
  const el = document.getElementById('view-discussion');
  if (!state.session){ el.innerHTML = `<div class="empty"><p>Log in to use Discussion Rooms.</p></div>`; return; }
  if (state.activeDiscussionRoomId){ await renderDiscussionRoomDetail(el); return; }
  el.innerHTML = `
    <div class="section-head"><h2>Discussion Rooms</h2></div>
    <p style="font-size:12px;color:var(--ink-faint);margin:-10px 0 16px;">Debate a topic, take turns answering, get scored, and climb the leaderboard.</p>
    <div class="room-join-bar">
      <button class="btn btn-primary btn-sm" id="createDiscussionBtn">${ICONS.plus} Create a room</button>
      <div class="room-join-input"><span>#</span><input id="discJoinCode" placeholder="Enter Room ID e.g. DR-2026-0001"></div>
      <button class="btn btn-secondary btn-sm" id="discJoinBtn">Join</button>
    </div>
    <div id="discRoomsList" class="room-grid"></div>
  `;
  document.getElementById('createDiscussionBtn').addEventListener('click', openCreateDiscussionRoomModal);
  document.getElementById('discJoinBtn').addEventListener('click', async ()=>{
    const code = document.getElementById('discJoinCode').value.trim();
    if (!code){ toast('Enter a room ID'); return; }
    try{ await joinDiscussionRoomByCode(code); await loadMyDiscussionRooms(); renderRoute(); toast('Joined the discussion room'); }
    catch(err){ toast(err.message); }
  });
  const list = el.querySelector('#discRoomsList');
  const banners = ['rb-indigo','rb-amber','rb-green','rb-coral','rb-grape'];
  list.innerHTML = state.discussionRooms.length ? state.discussionRooms.map((r,i)=>{
    const isHost = r.host_id === state.session.user.id;
    const isTeacher = r.teacher_id === state.session.user.id;
    return `
    <div class="room-card" data-disc-room="${r.id}">
      <div class="room-card-banner ${banners[i%banners.length]}">
        <span class="room-vip-badge">${ICONS.debate} ${r.status==='live'?'LIVE':r.status==='ended'?'Ended':'Open'}</span>
        <span class="room-card-emoji">🎓</span>
      </div>
      <div class="room-card-body">
        <p class="room-card-title">${esc(r.name)}</p>
        <div class="room-card-code">${r.room_code}</div>
        <p class="room-card-meta">${isHost?'You are the host':isTeacher?'You are the teacher':esc(r.description||'')}</p>
        <div class="room-card-actions"><button class="btn btn-primary btn-sm" data-enter-disc="${r.id}" style="flex:1;justify-content:center;">Enter</button></div>
      </div>
    </div>`;
  }).join('') : `<div class="empty"><p>No discussion rooms yet. Create one or join with a Room ID.</p></div>`;
  list.querySelectorAll('[data-enter-disc]').forEach(b=>b.addEventListener('click', async ()=>{
    state.activeDiscussionRoomId = b.dataset.enterDisc;
    state.discussionTab = 'discussion';
    renderRoute();
  }));
}
function openCreateDiscussionRoomModal(){
  openModal(`
    <div class="modal">
      <h3>Create a Discussion Room</h3>
      <label>Room name</label><input id="drName" placeholder="e.g. Physics Debate Club">
      <label>Subject</label><select id="drSubject"><option value="">General</option>${state.subjects.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <label>Description</label><textarea id="drDesc" rows="2" placeholder="What is this room about?"></textarea>
      <label>Max members</label><input id="drMax" type="number" min="2" max="200" value="30">
      <label>Privacy</label>
      <select id="drPrivacy"><option value="public">Public — anyone can join</option><option value="invite_only">Invite only — join by Room ID only</option></select>
      <label style="display:flex;align-items:center;gap:8px;margin-top:8px;"><input type="checkbox" id="drScoring" checked style="width:auto;margin:0;"> Enable scoring</label>
      <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="drLeaderboard" checked style="width:auto;margin:0;"> Enable leaderboard</label>
      <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="drMedals" checked style="width:auto;margin:0;"> Enable medals/achievements</label>
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelDr">Cancel</button><button class="btn btn-primary" id="saveDr">Create Room</button></div>
    </div>
  `);
  document.getElementById('cancelDr').addEventListener('click', closeModal);
  document.getElementById('saveDr').addEventListener('click', async e=>{
    const name = document.getElementById('drName').value.trim();
    if (!name){ toast('Give the room a name'); return; }
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Creating...';
    try{
      const room = await createDiscussionRoom({
        name, description: document.getElementById('drDesc').value.trim(),
        subjectId: document.getElementById('drSubject').value || null,
        maxMembers: Number(document.getElementById('drMax').value) || 30,
        privacy: document.getElementById('drPrivacy').value,
        scoringEnabled: document.getElementById('drScoring').checked,
        leaderboardEnabled: document.getElementById('drLeaderboard').checked,
        medalsEnabled: document.getElementById('drMedals').checked,
      });
      closeModal();
      toast(`Room created — ID: ${room.room_code}`);
      await loadMyDiscussionRooms();
      state.activeDiscussionRoomId = room.id;
      renderRoute();
    }catch(err){ btn.disabled = false; btn.textContent = 'Create Room'; toast(err.message || 'Could not create room'); }
  });
}

async function renderDiscussionRoomDetail(el){
  const room = state.discussionRooms.find(r=>r.id===state.activeDiscussionRoomId);
  if (!room){ state.activeDiscussionRoomId = null; return renderDiscussionRooms(); }
  const isHost = room.host_id === state.session.user.id;
  const isTeacher = room.teacher_id === state.session.user.id;
  const isAdmin = state.profile?.role === 'admin';
  const canManage = isHost || isAdmin;
  const canModerate = canManage || isTeacher;
  state.discussionCanDelete = canModerate;   // host / teacher / admin message delete kar sakte hain
  const members = await loadDiscussionRoomMembers(room.id);
  state.discussionActiveTopic = await loadActiveTopic(room.id);

  el.innerHTML = `
    <div class="room-dark">
      <div class="rd-header">
        <button class="rd-icon-btn" id="backToDisc">${ICONS.back}</button>
        <div class="rd-title">
          <p class="rd-name"><span class="rd-live-dot"></span>${esc(room.name)} <span class="rd-vip-pill" style="background:linear-gradient(135deg,#4C6FFF,#2A46C9);">${room.room_code}</span></p>
          <p class="rd-sub">${members.length}/${room.max_members} members · Host: ${esc(members.find(m=>m.user_id===room.host_id)?.profiles?.name || 'Unknown')}${room.teacher_id ? ' · Teacher: '+esc(members.find(m=>m.user_id===room.teacher_id)?.profiles?.name || '—') : ''}</p>
        </div>
        <div class="rd-header-actions">
          <button class="rd-icon-btn" id="raiseHandBtn" title="Raise hand">${ICONS.hand}</button>
          ${canManage ? `<button class="rd-icon-btn" id="endDiscussionBtn" title="End discussion &amp; announce winners">${ICONS.crown}</button>` : ''}
          <button class="rd-leave-btn" id="leaveDiscBtn">Leave Room</button>
        </div>
      </div>
      <div class="rd-tabs">
        <button class="rd-tab" data-dtab="discussion">💬 Discussion</button>
        <button class="rd-tab" data-dtab="topic">📋 Topic</button>
        <button class="rd-tab" data-dtab="rounds">🎯 Rounds</button>
        <button class="rd-tab" data-dtab="polls">📊 Polls</button>
        <button class="rd-tab" data-dtab="leaderboard">🏆 Leaderboard</button>
        <button class="rd-tab" data-dtab="teacher">👨‍🏫 Teacher</button>
        <button class="rd-tab" data-dtab="rules">📜 Rules</button>
        <button class="rd-tab" data-dtab="board">🖊 Board</button>
        <button class="rd-tab" data-dtab="call">🎙️ Voice</button>
      </div>
      <div id="dSpotBanner"></div>
      <div id="dTabBody" class="rd-tab-body"></div>
    </div>
  `;
  loadDiscussionMessages(room.id).then(()=>{ if (state.discussionTab==='discussion') drawDiscussionMessages(); });
  subscribeDiscussionChannel(room.id);
  dboardEnsure(room);   // board ke strokes tab band hone par bhi aate rahein
  dSpotRender();
  if (state.voiceOptOut !== room.id) startCall(room.id, room, 'discussion');

  el.querySelector('#backToDisc').addEventListener('click', ()=>{ state.voiceOptOut = null; });
  el.querySelector('#backToDisc').addEventListener('click', ()=>navBack(()=>{ leaveDiscussionLocal(); renderRoute(); }));
  el.querySelector('#leaveDiscBtn').addEventListener('click', ()=>el.querySelector('#backToDisc').click());
  el.querySelector('#raiseHandBtn').addEventListener('click', async e=>{
    const me = members.find(m=>m.user_id===state.session.user.id);
    const nowRaised = !(me?.hand_raised);
    try{ await toggleRaiseHand(room.id, nowRaised); toast(nowRaised ? '✋ Hand raised — the teacher can see you' : 'Hand lowered'); e.currentTarget.classList.toggle('active', nowRaised); }
    catch(err){ toast(err.message); }
  });
  el.querySelector('#endDiscussionBtn')?.addEventListener('click', ()=>{
    openModal(`
      <div class="modal">
        <h3>End this discussion?</h3>
        <p>This calculates winners from every scored answer so far and awards medals. This can't be undone.</p>
        <div class="modal-actions"><button class="btn btn-secondary" id="cancelEnd">Cancel</button><button class="btn btn-danger" id="confirmEnd">End &amp; Announce Winners</button></div>
      </div>
    `);
    document.getElementById('cancelEnd').addEventListener('click', closeModal);
    document.getElementById('confirmEnd').addEventListener('click', async ()=>{
      try{
        await awardDiscussionWinners(room.id);
        closeModal();
        await showWinnerCelebration(room);
        await loadMyDiscussionRooms();
      }catch(err){ toast(err.message || 'Could not finalize the discussion'); }
    });
  });
  el.querySelectorAll('.rd-tab').forEach(b=>b.addEventListener('click', ()=>switchDiscussionTab(b.dataset.dtab, room, members, { isHost, isTeacher, isAdmin, canManage, canModerate })));
  switchDiscussionTab(state.discussionTab, room, members, { isHost, isTeacher, isAdmin, canManage, canModerate });
}

function switchDiscussionTab(tab, room, members, perms){
  state.discussionTab = tab;
  document.querySelectorAll('.rd-tab').forEach(b=>b.classList.toggle('active', b.dataset.dtab===tab));
  const body = document.getElementById('dTabBody');
  if (!body) return;
  if (tab==='discussion') renderDiscussionChatTab(body, room, perms);
  else if (tab==='topic') renderTopicTab(body, room, perms);
  else if (tab==='rounds') renderRoundsTab(body, room, members, perms);
  else if (tab==='polls') renderPollsTab(body, room, perms);
  else if (tab==='leaderboard') renderLeaderboardTab(body, room);
  else if (tab==='teacher') renderTeacherTab(body, room, members, perms);
  else if (tab==='rules') renderRulesTab(body, room, perms);
  else if (tab==='board') renderBoardTab(body, room, perms);
  else if (tab==='call') renderCallStrip(body, room, 'discussion');
}

function renderDiscussionChatTab(body, room, perms){
  body.innerHTML = `
    <div id="discussionMessages" class="rd-panel chat-appearance-scope" style="min-height:340px;max-height:440px;overflow-y:auto;"></div>
    <div class="rd-composer" style="margin-top:10px;">
      <button class="rd-file-btn" id="discFileBtn" title="Send a photo, video, audio or file">${ICONS.plus}</button>
      <input type="file" id="discFileInput" accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt" style="display:none;">
      <textarea rows="1" id="discInput" placeholder="Type a message..."></textarea>
      <button class="rd-send-btn" id="discSend">${ICONS.send}</button>
    </div>
  `;
  addChatAIBar('discussionMessages', 'discussion', room);
  drawDiscussionMessages();
  const attachAndSend = async file => {
    if (!file) return;
    const inp = body.querySelector('#discInput');
    toast('Uploading…');
    try{
      const up = await uploadChatMedia(file);
      const caption = inp.value.trim(); inp.value = '';   // jo likha hai wo sawal/caption ban jaata hai
      await discSendContent(room, (caption ? caption + '\n' : '') + '📎 ' + up.name + '\n' + up.url);
    }catch(err){ toast(err.message || 'Upload failed. Please try again.'); }
  };
  body.querySelector('#discFileBtn').addEventListener('click', () => body.querySelector('#discFileInput').click());
  body.querySelector('#discFileInput').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; await attachAndSend(f); });
  body.querySelector('#discInput').addEventListener('paste', e => {      // screenshot paste karke bhi bhej sakte ho
    const f = [...(e.clipboardData?.files || [])][0];
    if (f && f.type.startsWith('image/')){ e.preventDefault(); attachAndSend(f); }
  });
  body.querySelector('#discSend').addEventListener('click', async ()=>{
    const inp = body.querySelector('#discInput');
    const val = inp.value.trim();
    if (!val) return;
    inp.value = '';
    const tempId = 'temp-'+Date.now();
    state.discussionMessages.push({ id:tempId, room_id:room.id, sender_id:state.session.user.id, content:val, created_at:new Date().toISOString(), profiles:state.profile, pending:true });
    drawDiscussionMessages();
    try{
      const real = await sendDiscussionMessage(room.id, val);
      const i = state.discussionMessages.findIndex(m=>m.id===tempId);
      if (i>-1) state.discussionMessages[i] = real;
      drawDiscussionMessages();
      maybeAIReply('discussion', room, val);
    }catch(err){
      state.discussionMessages = state.discussionMessages.filter(m=>m.id!==tempId);
      drawDiscussionMessages(); inp.value = val;
      toast('Message failed to send');
    }
  });
}
async function discSendContent(room, content){
  const tempId = 'temp-' + Date.now();
  state.discussionMessages.push({ id:tempId, room_id:room.id, sender_id:state.session.user.id, content, created_at:new Date().toISOString(), profiles:state.profile, pending:true });
  drawDiscussionMessages();
  try{
    const real = await sendDiscussionMessage(room.id, content);
    const i = state.discussionMessages.findIndex(m=>m.id===tempId);
    if (i>-1) state.discussionMessages[i] = real;
  }catch(err){
    state.discussionMessages = state.discussionMessages.filter(m=>m.id!==tempId);
    toast('Message not sent.');
  }
  drawDiscussionMessages();
}
function drawDiscussionMessages(){
  const wrap = document.getElementById('discussionMessages');
  if (!wrap) return;
  wrap.innerHTML = state.discussionMessages.length ? chatBubblesHTML(state.discussionMessages, state.session.user.id, { idKey:'sender_id', canDelete: !!state.discussionCanDelete }) : `<div class="empty"><p>No messages yet — start the discussion!</p></div>`;
  wrap.querySelectorAll('[data-viewprofile]').forEach(n=>n.addEventListener('click', ()=>openUserProfileModal(n.dataset.viewprofile)));
  if (state.discussionCanDelete) bindDeleteButtons(wrap, state.discussionMessages, 'discussion_messages', drawDiscussionMessages);
  wrap.scrollTop = wrap.scrollHeight;
}

function renderTopicTab(body, room, perms){
  const t = state.discussionActiveTopic;
  body.innerHTML = `
    <div class="rd-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <p class="rd-panel-title">📋 Topic Board</p>
        ${perms.canModerate ? `<button class="rd-btn rd-btn-primary btn-sm" id="newTopicBtn">+ New Topic</button>` : ''}
      </div>
      ${t ? `
        <h3 style="font-family:var(--font-display);color:var(--rd-text);font-size:19px;margin:10px 0 6px;">${esc(t.title)}</h3>
        <p style="color:var(--rd-muted);font-size:13.5px;line-height:1.6;">${esc(t.description||'')}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <span class="tag">Difficulty: ${esc(t.difficulty)}</span>
          <span class="tag">${t.discussion_minutes} min</span>
        </div>
        ${t.image_url ? `<img src="${esc(t.image_url)}" style="max-width:100%;border-radius:12px;margin-top:12px;">` : ''}
        ${t.file_url ? `<a href="${esc(t.file_url)}" target="_blank" rel="noopener noreferrer" class="rd-btn btn-sm" style="display:inline-block;margin-top:10px;">📎 Open attached file</a>` : ''}
      ` : `<p style="color:var(--rd-muted);font-size:13px;margin-top:10px;">No topic published yet.</p>`}
    </div>
  `;
  body.querySelector('#newTopicBtn')?.addEventListener('click', ()=>openNewTopicModal(room));
}
function openNewTopicModal(room){
  openModal(`
    <div class="modal">
      <h3>Publish a new topic</h3>
      <label>Title</label><input id="tpTitle" placeholder="e.g. Can Nuclear Energy Be the Future?">
      <label>Description</label><textarea id="tpDesc" rows="3"></textarea>
      <label>Difficulty</label><select id="tpDiff"><option value="easy">Easy</option><option value="medium" selected>Medium</option><option value="hard">Hard</option></select>
      <label>Discussion length (minutes)</label><input id="tpMinutes" type="number" value="20" min="5" max="120">
      <label>Diagram/image (optional)</label><input type="file" id="tpImage" accept="image/*">
      <label>File attachment — PDF, slides, etc. (optional)</label><input type="file" id="tpFile" accept=".pdf,.doc,.docx,.ppt,.pptx">
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelTp">Cancel</button><button class="btn btn-primary" id="saveTp">Publish</button></div>
    </div>
  `);
  document.getElementById('cancelTp').addEventListener('click', closeModal);
  document.getElementById('saveTp').addEventListener('click', async e=>{
    const title = document.getElementById('tpTitle').value.trim();
    if (!title){ toast('Give the topic a title'); return; }
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Publishing...';
    try{
      let imageUrl = null, fileUrl = null;
      const imgFile = document.getElementById('tpImage').files[0];
      if (imgFile) imageUrl = await uploadRoomFile(imgFile);
      const docFile = document.getElementById('tpFile').files[0];
      if (docFile) fileUrl = await uploadRoomFile(docFile);
      await createDiscussionTopic(room.id, {
        title, description: document.getElementById('tpDesc').value.trim(),
        difficulty: document.getElementById('tpDiff').value, minutes: Number(document.getElementById('tpMinutes').value),
        imageUrl, fileUrl,
      });
      closeModal(); toast('Topic published');
      state.discussionActiveTopic = await loadActiveTopic(room.id);
      switchDiscussionTab('topic', room, await loadDiscussionRoomMembers(room.id), {});
    }catch(err){ btn.disabled=false; btn.textContent='Publish'; toast(err.message || 'Could not publish topic'); }
  });
}

function renderRoundsTab(body, room, members, perms){
  body.innerHTML = `<div id="roundsBody"></div>`;
  refreshRoundsTab();
  async function refreshRoundsTab(){
    state.discussionRounds = await loadDiscussionRounds(room.id);
    const active = state.discussionRounds.find(r=>r.status==='active');
    const wrap = body.querySelector('#roundsBody');
    wrap.innerHTML = `
      ${perms.canModerate ? `
      <div class="rd-panel">
        <p class="rd-panel-title">🎯 Start a new round</p>
        <select id="roundType">
          <option value="knowledge">Round 1 — Knowledge</option>
          <option value="thinking">Round 2 — Thinking</option>
          <option value="advice">Round 3 — Advice</option>
          <option value="challenge">Round 4 — Challenge</option>
          <option value="final">Round 5 — Final Thought</option>
        </select>
        <input id="roundQuestion" placeholder="Custom question (optional — a default is used otherwise)" style="margin-top:8px;">
        <select id="roundTimer" style="margin-top:8px;"><option value="30">30 seconds</option><option value="60" selected>60 seconds</option><option value="90">90 seconds</option><option value="120">2 minutes</option><option value="300">5 minutes</option></select>
        <button class="rd-btn rd-btn-primary btn-sm" id="createRoundBtn" style="margin-top:10px;">Create Round</button>
      </div>` : ''}
      ${active ? renderActiveRoundHTML(active, members, perms) : `<div class="rd-panel"><p style="color:var(--rd-muted);font-size:13px;">No active round right now.</p></div>`}
      <div class="rd-panel">
        <p class="rd-panel-title">Past rounds</p>
        ${state.discussionRounds.filter(r=>r.status!=='active').map(r=>`<p style="font-size:12.5px;color:var(--rd-muted);margin:4px 0;">Round ${r.round_number} — ${r.round_type} <span style="color:var(--rd-text);">${r.status}</span></p>`).join('') || '<p style="font-size:12.5px;color:var(--rd-muted);">None yet.</p>'}
      </div>
    `;
    wrap.querySelector('#createRoundBtn')?.addEventListener('click', async e=>{
      const btn = e.currentTarget; btn.disabled = true;
      try{
        const round = await createDiscussionRound(room.id, state.discussionActiveTopic?.id, wrap.querySelector('#roundType').value, wrap.querySelector('#roundQuestion').value.trim(), Number(wrap.querySelector('#roundTimer').value));
        await startDiscussionRound(round.id, null);
        toast('Round started');
        await refreshRoundsTab();
      }catch(err){ toast(err.message || 'Could not start round'); }
      btn.disabled = false;
    });
    wrap.querySelectorAll('[data-select-participant]').forEach(sel=>sel.addEventListener('change', async e=>{
      try{ await selectRoundParticipant(active.id, e.target.value || null); toast('Participant selected'); await refreshRoundsTab(); }
      catch(err){ toast(err.message); }
    }));
    wrap.querySelector('#endRoundBtn')?.addEventListener('click', async ()=>{
      try{ await endDiscussionRound(active.id); toast('Round ended'); await refreshRoundsTab(); }catch(err){ toast(err.message); }
    });
    if (active){
      const answers = await loadAnswersForRound(active.id);
      const answersWrap = wrap.querySelector('#roundAnswers');
      if (answersWrap) drawRoundAnswers(answersWrap, answers, perms);
      const myAnswer = answers.find(a=>a.user_id===state.session.user.id);
      const canAnswer = !myAnswer && (!active.current_participant_id || active.current_participant_id===state.session.user.id);
      const submitBtn = wrap.querySelector('#submitAnswerBtn');
      if (submitBtn){
        submitBtn.disabled = !canAnswer;
        submitBtn.addEventListener('click', async e=>{
          const val = wrap.querySelector('#myAnswerInput').value.trim();
          if (!val){ toast('Write your answer first'); return; }
          const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Submitting...';
          try{
            await submitDiscussionAnswer(active.id, val);
            toast('Answer submitted');
            await refreshRoundsTab();
          }catch(err){ btn.disabled=false; btn.textContent='Submit answer'; toast(err.message || 'Could not submit — is it your turn?'); }
        });
      }
    }
  }
}
function renderActiveRoundHTML(round, members, perms){
  const participantName = round.current_participant_id ? (members.find(m=>m.user_id===round.current_participant_id)?.profiles?.name || 'Someone') : 'Anyone (open round)';
  return `
    <div class="rd-panel" style="border-color:var(--rd-cyan);">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
        <p class="rd-panel-title" style="margin:0;">Round ${round.round_number} — ${round.round_type.toUpperCase()}</p>
        <span class="tag" style="background:var(--rd-cyan);color:#04222A;">⏱ ${round.timer_seconds}s</span>
      </div>
      <p style="color:var(--rd-text);font-size:15px;margin:10px 0;">${esc(round.question)}</p>
      <p style="color:var(--rd-cyan);font-size:12.5px;font-weight:600;">${esc(participantName)} — Your Turn</p>
      ${perms.canModerate ? `
        <select id="roundParticipantSelect" data-select-participant>
          <option value="">Open to anyone</option>
          ${members.map(m=>`<option value="${m.user_id}" ${round.current_participant_id===m.user_id?'selected':''}>${esc(m.profiles?.name||m.profiles?.username)}</option>`).join('')}
        </select>
        <button class="rd-btn rd-btn-danger btn-sm" id="endRoundBtn" style="margin-top:8px;">End Round</button>
      ` : ''}
      <div style="margin-top:12px;display:flex;gap:8px;">
        <input id="myAnswerInput" class="rd-input" placeholder="Type your answer..." style="flex:1;">
        <button class="rd-btn rd-btn-primary btn-sm" id="submitAnswerBtn">Submit answer</button>
      </div>
      <div id="roundAnswers" style="margin-top:14px;"></div>
    </div>
  `;
}
function drawRoundAnswers(wrap, answers, perms){
  wrap.innerHTML = answers.length ? `<p style="font-size:12px;font-weight:600;color:var(--rd-muted);margin-bottom:6px;">Answers</p>` + answers.map(a=>`
    <div style="background:rgba(255,255,255,0.04);border-radius:10px;padding:10px;margin-bottom:8px;">
      <p style="font-size:12.5px;font-weight:600;color:var(--rd-text);margin:0 0 4px;">${esc(a.profiles?.name||a.profiles?.username)} ${a.evaluated_at?`<span style="color:var(--rd-cyan);">— ${a.total_score} pts</span>`:''}</p>
      <p style="font-size:13px;color:var(--rd-text);margin:0 0 6px;">${esc(a.content)}</p>
      ${perms.canModerate ? `<button class="rd-btn btn-sm" data-score-answer="${a.id}">${a.evaluated_at?'Re-score':'Score this answer'}</button>` : (a.feedback ? `<p style="font-size:12px;color:var(--rd-muted);">💬 ${esc(a.feedback)}</p>` : '')}
    </div>`).join('') : `<p style="font-size:12.5px;color:var(--rd-muted);">No answers yet.</p>`;
  wrap.querySelectorAll('[data-score-answer]').forEach(b=>b.addEventListener('click', ()=>openScoreModal(b.dataset.scoreAnswer, answers.find(a=>a.id===b.dataset.scoreAnswer))));
}
function openScoreModal(answerId, answer){
  openModal(`
    <div class="modal">
      <h3>Score this answer</h3>
      <p style="font-size:13px;color:var(--ink-soft);">"${esc(answer.content)}"</p>
      ${['knowledge','reasoning','creativity','relevance','communication'].map(k=>`
        <label style="text-transform:capitalize;">${k} (0-10)</label><input type="number" id="sc-${k}" min="0" max="10" value="${answer[k+'_score']||0}">
      `).join('')}
      <label>Bonus points (0-20)</label><input type="number" id="sc-bonus" min="0" max="20" value="${answer.bonus_points||0}">
      <label>Feedback</label><textarea id="sc-feedback" rows="2">${esc(answer.feedback||'')}</textarea>
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelSc">Cancel</button><button class="btn btn-primary" id="saveSc">Save score</button></div>
    </div>
  `);
  document.getElementById('cancelSc').addEventListener('click', closeModal);
  document.getElementById('saveSc').addEventListener('click', async e=>{
    const btn = e.currentTarget; btn.disabled = true;
    try{
      await scoreDiscussionAnswer(answerId, {
        knowledge: Number(document.getElementById('sc-knowledge').value),
        reasoning: Number(document.getElementById('sc-reasoning').value),
        creativity: Number(document.getElementById('sc-creativity').value),
        relevance: Number(document.getElementById('sc-relevance').value),
        communication: Number(document.getElementById('sc-communication').value),
        bonus: Number(document.getElementById('sc-bonus').value),
        feedback: document.getElementById('sc-feedback').value.trim(),
      });
      closeModal(); toast('Score saved');
      renderRoute();
    }catch(err){ btn.disabled=false; toast(err.message || 'Could not save score'); }
  });
}

function renderPollsTab(body, room, perms){
  body.innerHTML = `
    ${perms.canModerate ? `<div class="rd-panel"><button class="rd-btn rd-btn-primary btn-sm" id="newPollBtn">+ New poll</button></div>` : ''}
    <div id="pollsList"></div>
  `;
  body.querySelector('#newPollBtn')?.addEventListener('click', ()=>openNewPollModal(room, ()=>refreshPolls()));
  refreshPolls();
  async function refreshPolls(){
    const polls = await loadActivePolls(room.id);
    const wrap = body.querySelector('#pollsList');
    wrap.innerHTML = polls.length ? polls.map(p=>{
      const total = p.votes.length || 1;
      const myVote = p.votes.find(v=>v.user_id===state.session.user.id);
      return `<div class="rd-panel">
        <p class="rd-panel-title">📊 ${esc(p.question)}</p>
        ${p.discussion_poll_options.sort((a,b)=>a.position-b.position).map(o=>{
          const count = p.votes.filter(v=>v.option_id===o.id).length;
          const pct = Math.round((count/total)*100);
          return `<div style="margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--rd-text);"><span>${esc(o.label)}</span><span>${pct}% (${count})</span></div>
            <div style="background:rgba(255,255,255,0.08);border-radius:6px;height:8px;overflow:hidden;margin-top:3px;"><div style="width:${pct}%;height:100%;background:var(--rd-cyan);"></div></div>
            ${!myVote ? `<button class="rd-btn btn-sm" data-vote="${p.id}:${o.id}" style="margin-top:4px;">Vote</button>` : ''}
          </div>`;
        }).join('')}
      </div>`;
    }).join('') : `<div class="empty"><p>No polls yet.</p></div>`;
    wrap.querySelectorAll('[data-vote]').forEach(b=>b.addEventListener('click', async ()=>{
      const [pollId, optionId] = b.dataset.vote.split(':');
      try{ await voteOnPoll(pollId, optionId); await refreshPolls(); }catch(err){ toast(err.message); }
    }));
  }
}
function openNewPollModal(room, onDone){
  openModal(`
    <div class="modal">
      <h3>Create a poll</h3>
      <label>Question</label><input id="pqQuestion" placeholder="e.g. Which solution is most practical?">
      <label>Options (one per line)</label><textarea id="pqOptions" rows="4" placeholder="Solar\nWind\nNuclear\nHydroelectric"></textarea>
      <div class="modal-actions"><button class="btn btn-secondary" id="cancelPq">Cancel</button><button class="btn btn-primary" id="savePq">Create Poll</button></div>
    </div>
  `);
  document.getElementById('cancelPq').addEventListener('click', closeModal);
  document.getElementById('savePq').addEventListener('click', async ()=>{
    const question = document.getElementById('pqQuestion').value.trim();
    const options = document.getElementById('pqOptions').value.split('\n').map(s=>s.trim()).filter(Boolean);
    if (!question || options.length<2){ toast('Add a question and at least 2 options'); return; }
    try{ await createDiscussionPoll(room.id, question, options); closeModal(); toast('Poll created'); onDone(); }
    catch(err){ toast(err.message); }
  });
}

async function renderLeaderboardTab(body, room){
  body.innerHTML = `<div class="rd-panel"><p class="rd-panel-title">🏆 Room Leaderboard</p><div id="lbList"></div></div>`;
  const board = await loadDiscussionLeaderboard(room.id);
  const medals = ['🥇','🥈','🥉'];
  document.getElementById('lbList').innerHTML = board.length ? board.map((u,i)=>`
    <div style="display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--rd-border);">
      <span style="width:26px;text-align:center;font-size:15px;">${medals[i]||(i+1)}</span>
      <div class="avatar sm" style="overflow:hidden;">${avatarInner(u.profile)}</div>
      <div style="flex:1;min-width:0;"><p style="font-size:13.5px;font-weight:600;color:var(--rd-text);margin:0;">${esc(u.profile?.name||u.profile?.username||'Student')}</p><p style="font-size:11px;color:var(--rd-muted);margin:0;">${u.count} answer${u.count===1?'':'s'} · best ${u.best}</p></div>
      <span style="font-family:var(--font-display);font-weight:700;color:var(--rd-cyan);">${u.total} pts</span>
    </div>`).join('') : `<p style="font-size:12.5px;color:var(--rd-muted);">No scored answers yet.</p>`;
}

function renderTeacherTab(body, room, members, perms){
  // Reuse the same teacher UX in Discussion Rooms. Human teachers use
  // discussion_rooms.teacher_id; AI teachers use teacher_type/bot_teacher_id.
  renderRoomTeacherTab(body, room, members, {canManage:perms.canManage});
}

function renderRulesTab(body, room, perms){
  body.innerHTML = `
    <div class="rd-panel">
      <p class="rd-panel-title">📜 Room Rules</p>
      <ol style="color:var(--rd-text);font-size:13.5px;line-height:2;padding-left:20px;margin:0;">
        ${(room.rules||[]).map(r=>`<li>${esc(r)}</li>`).join('')}
      </ol>
    </div>
  `;
}

async function showWinnerCelebration(room){
  const achievements = await loadRoomAchievements(room.id);
  const board = await loadDiscussionLeaderboard(room.id);
  const medals = ['🥇','🥈','🥉'];
  openModal(`
    <div class="modal" style="text-align:center;">
      <h3>🏆 Discussion Complete</h3>
      <p style="color:var(--ink-soft);font-size:13px;">${esc(state.discussionActiveTopic?.title||room.name)}</p>
      ${board.slice(0,3).map((u,i)=>`<p style="font-size:15px;margin:6px 0;">${medals[i]} ${esc(u.profile?.name||u.profile?.username)} — <strong>${u.total} pts</strong></p>`).join('')}
      ${achievements.length ? `<div style="height:1px;background:var(--hair);margin:14px 0;"></div><p style="font-size:12px;font-weight:600;color:var(--ink-soft);">Special Awards</p>${achievements.map(a=>`<p style="font-size:13px;margin:4px 0;">${AWARD_LABELS[a.award_type]?.emoji||'🏅'} ${AWARD_LABELS[a.award_type]?.label||a.award_type} — ${esc(a.profiles?.name||a.profiles?.username)}</p>`).join('')}` : ''}
      <p style="font-size:12px;color:var(--ink-faint);margin-top:14px;">Achievements have been added to each student's account.</p>
      <div class="modal-actions"><button class="btn btn-primary" id="closeWinnerModal" style="width:100%;justify-content:center;">Done</button></div>
    </div>
  `);
  document.getElementById('closeWinnerModal').addEventListener('click', ()=>{ closeModal(); go('discussion'); });
}

function renderBookmarks(){
  const el = document.getElementById('view-bookmarks');
  const items = state.notes.filter(n=>state.bookmarkIds.has(n.id));
  el.innerHTML = `<div class="section-head"><h2>My bookmarks</h2></div><div id="bmList"></div>`;
  el.querySelector('#bmList').innerHTML = items.length ? items.map(noteCardHTML).join('') : `<div class="empty"><p>Bookmark notes to find them here.</p></div>`;
  bindNoteCards(el.querySelector('#bmList'));
}

async function renderAdmin(){
  const el = document.getElementById('view-admin');
  if (state.profile?.role !== 'admin'){ el.innerHTML = `<div class="empty"><p>Admins only.</p></div>`; return; }
  await loadReports();
  el.innerHTML = `
    <div class="section-head"><h2>Admin · Reports</h2></div>
    <div id="reportsList"></div>
  `;
  const list = el.querySelector('#reportsList');
  list.innerHTML = state.reports.length ? state.reports.map(r=>`
    <div class="card">
      <p style="font-size:13px;font-weight:600;margin:0 0 4px;">${esc(r.target_type)} · ${esc(r.target_id)}</p>
      <p style="font-size:12.5px;color:var(--ink-soft);margin:0 0 8px;">${esc(r.reason||'')} — ${fmtRelative(r.created_at)}</p>
      ${r.resolved ? `<span class="tag" style="background:var(--green-soft);color:var(--green);">Resolved</span>` : `<button class="btn btn-secondary btn-sm" data-resolve="${r.id}">Mark resolved</button>`}
    </div>`).join('') : `<div class="empty"><p>No reports filed.</p></div>`;
  list.querySelectorAll('[data-resolve]').forEach(b=>b.addEventListener('click', async ()=>{
    await resolveReport(b.dataset.resolve);
    renderAdmin();
  }));
}

/* ============ AUTH GATE ============ */
function renderAuthGate(container){
  const el = container || document.body;
  el.innerHTML = `
    <div style="max-width:360px;margin:60px auto;padding:0 20px;">
      <div style="text-align:center;margin-bottom:24px;">${ICONS.logo}<h2 style="font-family:var(--font-display);margin:10px 0 2px;">The Extreme Notebook</h2><p style="font-size:13px;color:var(--ink-soft);">Study. Ask. Learn. Connect.</p></div>
      <div class="card" id="authCard"></div>
    </div>
  `;
  drawAuthForm(el.querySelector('#authCard'), 'login');
}
function drawAuthForm(card, mode){
  if (mode === 'login'){
    card.innerHTML = `
      <label>Email</label><input id="authEmail" type="email" placeholder="name@example.com">
      <label>Password</label><input id="authPassword" type="password" placeholder="Your password">
      <div id="authError" class="pin-error" style="text-align:left;"></div>
      <button class="btn btn-primary" id="authSubmit" style="width:100%;justify-content:center;margin-bottom:10px;">Log in</button>
      <p style="text-align:center;font-size:12.5px;"><a href="#" id="toForgot" style="color:var(--indigo);font-weight:600;">Forgot password?</a></p>
      <p style="text-align:center;font-size:12.5px;color:var(--ink-soft);margin-top:6px;">New here? <a href="#" id="toSignup" style="color:var(--indigo);font-weight:600;">Create an account</a></p>
    `;
    card.querySelector('#authSubmit').addEventListener('click', async e=>{
      const btn = e.currentTarget;
      if (btn.disabled) return; // BUG FIX (#11): stops rapid double-clicks from firing two logins
      btn.disabled = true; const original = btn.textContent; btn.textContent = 'Logging in...';
      card.querySelector('#authError').textContent = '';
      try{ await signIn(card.querySelector('#authEmail').value.trim(), card.querySelector('#authPassword').value); }
      catch(err){ card.querySelector('#authError').textContent = err.message; }
      finally{ btn.disabled = false; btn.textContent = original; }
    });
    card.querySelector('#toSignup').addEventListener('click', e=>{ e.preventDefault(); drawAuthForm(card, 'signup'); });
    card.querySelector('#toForgot').addEventListener('click', e=>{ e.preventDefault(); drawAuthForm(card, 'forgot'); });
  } else if (mode === 'signup'){
    card.innerHTML = `
      <label>Name</label><input id="authName" placeholder="Your name">
      <label>Username</label><input id="authUsername" placeholder="unique_username">
      <label>Email</label><input id="authEmail" type="email" placeholder="name@example.com">
      <label>Password</label><input id="authPassword" type="password" placeholder="At least 6 characters">
      <div id="authError" class="pin-error" style="text-align:left;"></div>
      <button class="btn btn-primary" id="authSubmit" style="width:100%;justify-content:center;margin-bottom:10px;">Sign up</button>
      <p style="text-align:center;font-size:12.5px;color:var(--ink-soft);">Already have an account? <a href="#" id="toLogin" style="color:var(--indigo);font-weight:600;">Log in</a></p>
    `;
    card.querySelector('#authSubmit').addEventListener('click', async e=>{
      const btn = e.currentTarget;
      if (btn.disabled) return;
      btn.disabled = true; const original = btn.textContent; btn.textContent = 'Signing up...';
      card.querySelector('#authError').textContent = '';
      try{
        await signUp(card.querySelector('#authEmail').value.trim(), card.querySelector('#authPassword').value, card.querySelector('#authUsername').value.trim(), card.querySelector('#authName').value.trim());
        toast('Check your email to confirm your account');
        drawAuthForm(card, 'login');
        return; // form was just replaced — don't touch the old button below
      } catch(err){ card.querySelector('#authError').textContent = err.message; }
      btn.disabled = false; btn.textContent = original;
    });
    card.querySelector('#toLogin').addEventListener('click', e=>{ e.preventDefault(); drawAuthForm(card, 'login'); });
  } else if (mode === 'forgot'){
    card.innerHTML = `
      <label>Email</label><input id="authEmail" type="email" placeholder="name@example.com">
      <div id="authError" class="pin-error" style="text-align:left;"></div>
      <button class="btn btn-primary" id="authSubmit" style="width:100%;justify-content:center;margin-bottom:10px;">Send reset link</button>
      <p style="text-align:center;font-size:12.5px;"><a href="#" id="toLogin" style="color:var(--indigo);font-weight:600;">Back to login</a></p>
    `;
    card.querySelector('#authSubmit').addEventListener('click', async e=>{
      const btn = e.currentTarget;
      if (btn.disabled) return;
      btn.disabled = true; const original = btn.textContent; btn.textContent = 'Sending...';
      card.querySelector('#authError').textContent = '';
      try{ await sendPasswordReset(card.querySelector('#authEmail').value.trim()); toast('Reset link sent — check your email'); }
      catch(err){ card.querySelector('#authError').textContent = err.message; }
      btn.disabled = false; btn.textContent = original;
    });
    card.querySelector('#toLogin').addEventListener('click', e=>{ e.preventDefault(); drawAuthForm(card, 'login'); });
  }
}
function requireAuth(){
  if (!state.session){ toast('Log in to do that'); go('profile'); return false; }
  return true;
}

/* ============ ROUTER ============ */
/* Study room chhodte waqt sab kuch band karo: call, sound, realtime channels, timer.
   Pehle ye sirf "Leave" button par hota tha, aur roomChannel/nowPlayingChannel kabhi
   band hi nahi hote the, isliye connections aur timers jama hote rehte the. */
function cleanupRoomSession(){
  try{ stopNoise(); }catch(e){}
  if (state.call && state.call.active && state.call.roomType === 'study'){ try{ endCall(); }catch(e){} }
  for (const k of ['whiteboardChannel','notesChannel','tasksChannel','boardChannel','roomChannel','nowPlayingChannel']){
    if (state[k]){ try{ supabase.removeChannel(state[k]); }catch(e){} state[k] = null; }
  }
  if (state.roomTimerInterval){ clearInterval(state.roomTimerInterval); state.roomTimerInterval = null; }
}
window.addEventListener('pagehide', ()=>{ try{ endCall(); }catch(e){} });

async function renderRoute(){
  extraCleanup(state.view);
  // Discussion room se bahar jaate hi voice (mic) aur board band karo
  if ((state.view !== 'discussion' || !state.activeDiscussionRoomId)){
    try{ if (voice && voice.roomType === 'discussion') endCall(); dboardClose(); }catch(e){ console.error('[view cleanup] endCall/dboardClose failed:', e); }
  }
  if (state.view !== 'rooms' && (state.activeRoomId || state.roomTimerInterval)){ cleanupRoomSession(); state.activeRoomId = null; }
  document.documentElement.setAttribute('data-theme', state.theme);
  const inRoomFullscreen = (state.view === 'rooms' && !!state.activeRoomId) || (state.view === 'discussion' && !!state.activeDiscussionRoomId);
  document.documentElement.classList.toggle('room-focus-mode', inRoomFullscreen);
  renderChrome();
  const views = ['home','study','notes','test','livetest','rooms','discussion','doubts','live','private','dashboard','profile','bookmarks','admin', ...EXTRA_VIEWS];
  views.forEach(v=>{ const node = document.getElementById('view-'+v); if (node) node.hidden = state.view !== v; });

  if (EXTRA_VIEWS.includes(state.view)) renderExtra(state.view, document.getElementById('view-'+state.view));
  else if (state.view==='home'){ await renderHome(); decorateHome(document.getElementById('view-home')); addRevisionBanner(document.getElementById('view-home')); }
  else if (state.view==='study') renderStudy();
  else if (state.view==='notes') renderNotes();
  else if (state.view==='test') renderTestList(false);
  else if (state.view==='livetest') renderTestList(true);
  else if (state.view==='rooms') await renderRooms();
  else if (state.view==='discussion') await renderDiscussionRooms();
  else if (state.view==='doubts') renderDoubts();
  else if (state.view==='live') await renderLive();
  else if (state.view==='private') await renderPrivate();
  else if (state.view==='dashboard') renderDashboard();
  else if (state.view==='profile') await renderProfile();
  else if (state.view==='bookmarks') renderBookmarks();
  else if (state.view==='admin') await renderAdmin();
  navPush();
}

/* ============ BOOT ============ */
initExtras({ supabase, state, go, toast, esc });
initStudy({ supabase, state, toast, esc, openModal, closeModal, askAI });

async function boot(){
  if (!configured){
    document.getElementById('app-root').innerHTML = `
      <div style="max-width:440px;margin:80px auto;padding:24px;text-align:center;font-family:sans-serif;">
        <h2>Backend not configured yet</h2>
        <p style="color:#666;line-height:1.6;">Open <code>config.js</code> and paste your Supabase project URL and anon key. See SETUP_GUIDE.md for exact steps.</p>
      </div>`;
    return;
  }
  try{
    await refreshSession();
    if (!state.session){
      renderAuthGate(document.getElementById('app-root'));
    } else {
      document.getElementById('app-root').innerHTML = document.getElementById('app-template').innerHTML;
      await loadEverythingForSession();
      await renderRoute();
    }
    attachAuthListener();
  }catch(err){
    // BUG FIX (#12): if anything above throws (bad network, Supabase down,
    // a missing table), the user used to get silently stuck on whatever
    // half-rendered state was left — no message, no way forward except
    // manually reloading. Now it's a clear, recoverable error screen.
    console.error('[boot] startup failed:', err);
    document.getElementById('app-root').innerHTML = `
      <div style="max-width:440px;margin:80px auto;padding:24px;text-align:center;font-family:sans-serif;">
        <h2>Something went wrong while loading</h2>
        <p style="color:#666;line-height:1.6;margin-bottom:18px;">${esc(err.message || 'Unknown error')}</p>
        <button id="bootRetryBtn" style="background:#332E7C;color:#fff;border:none;border-radius:10px;padding:10px 20px;font-size:14px;font-weight:600;cursor:pointer;">Retry</button>
      </div>`;
    document.getElementById('bootRetryBtn')?.addEventListener('click', ()=>window.location.reload());
  }
}
// Loads every optional/secondary data source for the signed-in session.
// Uses allSettled (#12) so that if, say, loadTests() fails for some reason,
// the rest of the app (notes, questions, rooms...) still loads and works —
// one broken feature no longer takes the whole startup down with it.
async function loadEverythingForSession(){
  const results = await Promise.allSettled([
    loadSubjects(), loadNotes(), loadMyNotes(), loadQuestions(), loadTests(), loadMyRooms(), loadMyDiscussionRooms()
  ]);
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error('[boot] a startup data load failed (feature ' + i + '):', r.reason);
  });
  applyAppearance();
  subscribeLive();
  try{ await loadLiveMessages(); }catch(err){ console.error('[boot] loadLiveMessages failed:', err); }
  try{ await loadConversations(); }catch(err){ console.error('[boot] loadConversations failed:', err); }
}
function attachAuthListener(){
  let currentUserId = state.session?.user?.id || null;
  supabase.auth.onAuthStateChange(async (event, session) => {
    // Supabase can fire SIGNED_IN again on tab focus / token refresh even though
    // the user never logged out. Only do a full app rebuild when the signed-in
    // user actually changes — this was the cause of the "keeps reloading" bug.
    if (event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION'){
      state.session = session;
      return;
    }
    if (event === 'SIGNED_IN'){
      if (session?.user?.id === currentUserId) { state.session = session; return; }
      currentUserId = session?.user?.id || null;
      state.session = session;
      try{
        const { data: prof, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).single();
        if (error) throw error;
        state.profile = prof;
        state.privateHidden = prof?.settings?.private_hidden || false;
        document.getElementById('app-root').innerHTML = document.getElementById('app-template').innerHTML;
        await loadEverythingForSession();
        state.view = 'home';
        await renderRoute();
      }catch(err){
        console.error('[auth] failed to load profile after sign-in:', err);
        toast('Signed in, but something failed to load — try refreshing');
      }
    } else if (event === 'SIGNED_OUT'){
      try{ endCall(); dboardClose(); }catch(e){}
      currentUserId = null;
      state.session = null;
      state.profile = null;
      state.view = 'home';
      renderAuthGate(document.getElementById('app-root'));
    }
  });
}

document.addEventListener('DOMContentLoaded', boot);
