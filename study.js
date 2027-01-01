// Bol ke doubt, "mujhe samjhao", debate practice aur spaced revision
let C;
export function initStudy(ctx){ C = ctx; }
const GAPS = [1, 3, 7, 15, 30];
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const uid = () => C.state.session?.user?.id;
const $ = id => document.getElementById(id);

export async function addCard(question, answer, dueIn = 1, topic = null){
  if (!uid() || !question || !answer) return false;
  const { error } = await C.supabase.from('revision_cards').upsert(
    { user_id: uid(), question: String(question).slice(0, 500), answer: String(answer).slice(0, 1000), box: 0, due: day(dueIn), topic, missed: dueIn > 0 },
    { onConflict: 'user_id,question' });
  if (error) console.error('[revision]', error.message);
  return !error;
}

function speak(text){
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*#_`]/g, ''));
  u.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
  speechSynthesis.speak(u);
}

const MODES = {
  doubt:   { label: '❓ Ask a doubt', hint: 'Speak or type your question', prompt: t => `A student asks: ${t}` },
  explain: { label: '🗣️ Explain it to me', hint: 'Explain the topic in your own words', prompt: t => `The student is explaining the topic in their own words. Say what is correct, what is wrong or missing, and give the right version kindly. Then ask one follow-up question.\nStudent: ${t}` },
  debate:  { label: '⚖️ Debate practice', hint: 'Say your point and your reason', prompt: t => `Practice debate. Say what is strong and weak in the student's point, then give one respectful counter-argument for them to answer. Stick to school topics.\nStudent: ${t}` },
};

export function openCoach({ topic = '', context = '', mode = 'doubt' } = {}){
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  C.openModal(`<div class="modal">
    <h3>🎤 Practise with AI</h3>
    <p>Only you can see this. ${SR ? 'When you use the mic, your voice may be sent to the browser’s speech service.' : 'Voice input is not supported in this browser. Please type instead.'}</p>
    <select id="cMode">${Object.entries(MODES).map(([k, m]) => `<option value="${k}" ${k === mode ? 'selected' : ''}>${m.label}</option>`).join('')}</select>
    <textarea id="cText" rows="3" maxlength="500" placeholder="${MODES[mode].hint}"></textarea>
    ${SR ? '<div style="display:flex;gap:8px;margin-bottom:12px;"><button class="btn btn-secondary btn-sm" id="cMic">🎤 Speak</button><select id="cLang" style="margin:0;"><option value="en-IN">English</option><option value="hi-IN">Hindi</option></select></div>' : ''}
    <div id="cOut" style="white-space:pre-wrap;font-size:14px;margin-bottom:12px;"></div>
    <div class="modal-actions"><button class="btn btn-secondary" id="cClose">Close</button><button class="btn btn-primary" id="cAsk">Check</button></div>
  </div>`);
  let rec = null;
  const stop = () => { try{ rec?.abort(); }catch(e){} window.speechSynthesis?.cancel(); };
  $('cClose').onclick = () => { stop(); C.closeModal(); };
  $('cMode').onchange = e => { $('cText').placeholder = MODES[e.target.value].hint; };
  if (SR) $('cMic').onclick = () => {
    stop();
    const box = $('cText'), btn = $('cMic');
    rec = new SR(); rec.lang = $('cLang').value;
    rec.onresult = e => { if (box.isConnected) box.value = (box.value + ' ' + e.results[0][0].transcript).trim().slice(0, 500); };
    rec.onerror = () => C.toast('Could not hear you. Check the mic permission or type instead.');
    rec.onend = () => { btn.textContent = '🎤 Speak'; };
    btn.textContent = '👂 Listening…'; rec.start();
  };
  $('cAsk').onclick = async () => {
    const text = $('cText').value.trim(), out = $('cOut'), btn = $('cAsk');
    if (!text) return C.toast('Speak or type something first.');
    stop(); btn.disabled = true; out.textContent = 'AI is thinking…';
    try{
      const content = (context ? `Lesson notes: ${context.slice(0, 650)}\n` : '') + MODES[$('cMode').value].prompt(text);
      const reply = await C.askAI({ bot: 'Study coach', chapter: topic, said: text, messages: [{ role: 'user', content }] });
      if (!out.isConnected) return;
      out.textContent = reply;
      const again = document.createElement('button');
      again.className = 'btn btn-secondary btn-sm'; again.textContent = '🔊 Listen'; again.style.marginTop = '8px';
      again.onclick = () => speak(reply);
      out.append(document.createElement('br'), again);
      speak(reply);
    }catch(e){ out.textContent = e.message || 'Please try again.'; }
    btn.disabled = false;
  };
}

export async function makeCards(note){
  if (!uid()) return C.toast('Please log in first.');
  C.toast('Making cards…');
  try{
    const reply = await C.askAI({ bot: 'Study coach', chapter: note.title, messages: [{ role: 'user',
      content: `Make 5 short revision questions from these notes. One per line, exactly as: question | answer. No other text.\n${String(note.content || note.excerpt || '').slice(0, 1300)}` }] });
    const pairs = reply.split('\n').map(l => l.split('|')).filter(p => p.length === 2)
      .map(([q, a]) => [q.replace(/^\s*[\d.)*-]+\s*/, '').trim(), a.trim()]);
    let n = 0;
    for (const [q, a] of pairs) if (await addCard(q, a, 0, note.title)) n++;
    C.toast(n ? `${n} cards added to revision` : 'Could not make cards. Please try again.');
  }catch(e){ C.toast(e.message || 'Could not make cards.'); }
}

async function dueCards(){
  const { data, error } = await C.supabase.from('revision_cards').select('*').eq('user_id', uid()).lte('due', day(0)).order('due').limit(20);
  if (error) throw error;
  return data || [];
}

export async function openRevision(){
  let cards;
  try{ cards = await dueCards(); }catch(e){ return C.toast('Could not load revision. Please try again later.'); }
  let i = 0;
  const show = () => {
    const c = cards[i];
    C.openModal(`<div class="modal">
      <h3>🔁 Revision ${c ? `${i + 1}/${cards.length}` : ''}</h3>
      ${c ? `<p style="font-size:16px;color:var(--ink);">${C.esc(c.question)}</p>
        <p id="rAns" hidden style="white-space:pre-wrap;">✅ ${C.esc(c.answer)}</p>
        <button class="btn btn-secondary btn-sm" id="rShow" style="margin-bottom:14px;">Think first, then show the answer</button>
        <div class="modal-actions" id="rRate" hidden><button class="btn btn-secondary" id="rNo">I forgot</button><button class="btn btn-primary" id="rYes">I remembered</button></div>`
      : `<p>Today’s revision is done. You can also add your own card:</p>
        <input id="rQ" maxlength="500" placeholder="Question"><textarea id="rA" rows="2" maxlength="1000" placeholder="Answer"></textarea>
        <button class="btn btn-primary btn-sm" id="rAdd" style="margin-bottom:14px;">+ Add card</button>`}
      <div class="modal-actions"><button class="btn btn-secondary" id="rClose">Close</button></div></div>`);
    $('rClose').onclick = () => C.closeModal();
    if (!c){
      $('rAdd').onclick = async () => {
        if (await addCard($('rQ').value.trim(), $('rA').value.trim())){ C.toast('This card will come up for revision tomorrow'); $('rQ').value = $('rA').value = ''; }
        else C.toast('Enter both a question and an answer.');
      };
      return;
    }
    $('rShow').onclick = () => { $('rAns').hidden = false; $('rRate').hidden = false; $('rShow').hidden = true; };
    const rate = async ok => {
      const box = ok ? Math.min(c.box + 1, GAPS.length) : 0;
      const { error } = await C.supabase.from('revision_cards').update({ box, missed: !ok, due: day(ok ? GAPS[box - 1] : 1) }).eq('id', c.id);
      if (error) return C.toast('Could not save. Please try again.');
      await C.supabase.from('study_days').upsert({ user_id: uid(), day: day(0) }, { onConflict: 'user_id,day' });
      i++; show();
    };
    $('rYes').onclick = () => rate(true);
    $('rNo').onclick = () => rate(false);
  };
  show();
}

export async function addRevisionBanner(el){
  if (!uid() || !el) return;
  let n = 0;
  try{ n = (await dueCards()).length; }catch(e){ return; }
  el.querySelector('#revBanner')?.remove();
  el.insertAdjacentHTML('afterbegin', `<div class="card" id="revBanner" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;">
    <b>🔁 Today’s revision: ${n} cards</b><span style="display:flex;gap:8px;"><button class="btn btn-primary btn-sm" data-r>Revision</button><button class="btn btn-secondary btn-sm" data-c>🎤 AI practice</button><button class="btn btn-secondary btn-sm" data-p>📊 Progress</button></span></div>`);
  el.querySelector('#revBanner [data-r]').onclick = openRevision;
  el.querySelector('#revBanner [data-c]').onclick = () => openCoach();
  el.querySelector('#revBanner [data-p]').onclick = openProgress;
}

// Streak: beech mein ek din ki chhutti maaf
export function streakOf(days){
  const set = new Set(days);
  let n = 0, gap = 0;
  for (let i = 0; i < 400 && gap < (i < 2 ? 3 : 2); i++){
    if (set.has(day(-i))){ n++; gap = 0; } else if (i > 0) gap++;
  }
  return n;
}

async function share(text){
  try{
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); C.toast('Copied. You can send it now.'); }
  }catch(e){ if (e.name !== 'AbortError') C.toast('Could not share.'); }
}

export async function openProgress(){
  const [d, c] = await Promise.all([
    C.supabase.from('study_days').select('day').eq('user_id', uid()).order('day', { ascending: false }).limit(400),
    C.supabase.from('revision_cards').select('topic,box,missed').eq('user_id', uid()).limit(1000),
  ]);
  if (d.error || c.error) return C.toast('Could not load progress. Please try again later.');
  const days = d.data.map(x => x.day), streak = streakOf(days), week = days.filter(x => x > day(-7)).length;
  const learnt = c.data.filter(x => x.box >= 3).length, weak = {};
  c.data.filter(x => x.missed).forEach(x => { const t = x.topic || 'Quiz questions'; weak[t] = (weak[t] || 0) + 1; });
  const top = Object.entries(weak).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const badges = [[streak >= 3, '🥉 3-day streak'], [streak >= 7, '🥈 7-day streak'], [streak >= 30, '🥇 30-day streak'], [learnt >= 20, '🧠 20 cards mastered']].filter(b => b[0]).map(b => b[1]);
  C.openModal(`<div class="modal"><h3>📊 My progress</h3>
    <p style="font-size:20px;color:var(--ink);">🔥 ${streak}-day streak</p>
    <p>Studied ${week} of the last 7 days · ${learnt} cards mastered</p>
    <p>${badges.join(' · ') || 'First badge: a 3-day streak'}</p>
    <p><b>Revise again:</b><br>${top.map(([t, n]) => `${C.esc(t)} (${n})`).join('<br>') || 'No weak topics yet'}</p>
    <div class="modal-actions" style="flex-wrap:wrap;">
      <button class="btn btn-secondary" id="pParent">👪 Parent report</button>
      <button class="btn btn-secondary" id="pFriend">⚔️ Friend challenge</button>
      <button class="btn btn-primary" id="pClose">Close</button></div></div>`);
  $('pClose').onclick = () => C.closeModal();
  $('pParent').onclick = () => share(`Study this week: ${week}/7 days. Streak: ${streak} days. Cards mastered: ${learnt}. To revise: ${top.map(x => x[0]).join(', ') || 'nothing'}.`);
  $('pFriend').onclick = () => share(`I have a ${streak}-day streak. Can you beat me in Brain Battle? ${location.origin}${location.pathname}`);
}

// Focus / break ki lambai class ke hisaab se apne aap (Notes ki class, warna AI Classroom ka level)
export function focusPlan(){
  let cls = 0, lvl = '';
  try{ cls = parseInt(localStorage.getItem('ten_class'), 10) || 0; lvl = localStorage.getItem('ten_lvl') || ''; }catch(e){}
  if (cls && cls <= 5) return [15, 5];
  if (cls ? cls <= 8 : lvl === 'junior') return [20, 5];
  return [25, 5];
}
export function focusTimer(el){
  const [f, r] = focusPlan();
  const tick = () => {
    const s = Math.floor(Date.now() / 1000) % ((f + r) * 60), study = s < f * 60, left = (study ? f : f + r) * 60 - s;
    el.textContent = `${study ? '📚 Focus' : '☕ Break'} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  };
  el.title = `${f} minutes of study, then a ${r} minute break`;
  tick();
  const t = setInterval(() => el.isConnected ? tick() : clearInterval(t), 1000);
}

// Chat mein bol kar likhna: + button ke bagal mein mic
export function addVoiceTyping(input, toast){
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  const get = () => { try{ return localStorage.getItem('ten_mic') || 'en-IN'; }catch(e){ return 'en-IN'; } };
  const make = (title) => { const b = document.createElement('button'); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title);
    b.style.cssText = 'flex:none;width:34px;height:34px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:transparent;color:inherit;cursor:pointer;'; return b; };
  const mic = make('Speak your message'), lang = make('Change voice language');
  const label = () => { lang.textContent = get() === 'hi-IN' ? 'हि' : 'EN'; };
  mic.textContent = '🎤'; label(); lang.style.fontSize = '11px';
  input.before(mic, lang);
  let rec = null;
  lang.onclick = () => { try{ localStorage.setItem('ten_mic', get() === 'hi-IN' ? 'en-IN' : 'hi-IN'); }catch(e){} label(); };
  mic.onclick = () => {
    if (rec) return rec.stop();
    rec = new SR(); rec.lang = get();
    rec.onresult = e => { if (input.isConnected){ input.value = (input.value + ' ' + e.results[0][0].transcript).trim(); input.dispatchEvent(new Event('input', { bubbles:true })); } };
    rec.onerror = () => toast('Could not hear you. Check the mic permission.');
    rec.onend = () => { rec = null; mic.textContent = '🎤'; mic.style.background = 'transparent'; };
    mic.textContent = '⏹'; mic.style.background = '#c0392b'; rec.start();
  };
}
