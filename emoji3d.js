// UI ke emoji ko 3D tasveer se dikhata hai (chat messages aur likhne wale box chhod kar)
const HAVE = new Set(["👪","✋","✍","👂","🆕","🌏","👨‍🏫","⏰","⏱","⏹","▶","☕","⚔","⚖","✅","✏","✨","❌","❓","➖","➗","⬆","⬇","⭐","🃏","🌟","🎓","🎙","🎤","🎯","🎲","🎵","🏅","🏆","👀","👑","👥","💡","💬","💾","📄","📅","📊","📋","📌","📎","📐","📖","📘","📚","📜","📝","🔁","🔇","🔊","🔒","🔓","🔗","🔥","🔬","🕸","🖊","🗑","🗓","🗣","🤖","🤝","🥇","🥈","🥉","🧠","🧮","🧽"]);
const RE = /\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu;
const SKIP = 'textarea,input,select,option,script,style,.e3,#roomMessages,#discussionMessages,.bubble,[contenteditable]';
function paint(root){
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
  while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes){
    const p = n.parentElement, t = n.nodeValue;
    if (!p || p.closest(SKIP) || p.closest('svg')) continue;
    const hits = [...t.matchAll(RE)].filter(m => HAVE.has(m[0].replace('\uFE0F', '')));
    if (!hits.length) continue;
    const f = document.createDocumentFragment(); let at = 0;
    for (const m of hits){
      const s = document.createElement('span'); s.className = 'e3'; s.dataset.e = m[0].replace('\uFE0F', ''); s.textContent = m[0];
      f.append(t.slice(at, m.index), s); at = m.index + m[0].length;
    }
    f.append(t.slice(at)); n.replaceWith(f);
  }
}
let queued = false;
const run = () => { queued = false; paint(document.body); };
new MutationObserver(() => { if (!queued){ queued = true; requestAnimationFrame(run); } }).observe(document.body, { childList:true, subtree:true, characterData:true });
run();
