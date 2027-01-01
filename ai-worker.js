const ALLOWED = ['https://extreme-notebook.extremenotebook.workers.dev'];
// Ye dono public values hain (config.js wali)
const SUPABASE_URL = 'https://srmczmnanezkefmjhtll.supabase.co';
const SUPABASE_KEY = 'sb_publishable_yO1E0ZiQvRw10MYojQIvyA_rLoRLgPU';
// Pehla model fail ho to agla try hota hai
const MODELS = [
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/ibm-granite/granite-4.0-h-micro',
];

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = {
      'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Vary': 'Origin',
    };
    const json = (body, status = 200) => Response.json(body, { status, headers });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method === 'GET') return json({ ok: true, aiBinding: !!env.AI });
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    if (!ALLOWED.includes(origin)) return json({ error: 'Not allowed' }, 403);
    if (!env.AI) return json({ error: 'Service is not available.' }, 500);

    // Login check + daily limit (Supabase token verify karta hai)
    const auth = request.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'Please log in.' }, 401);
    const quota = await fetch(`${SUPABASE_URL}/rest/v1/rpc/use_ai_quota`, {
      method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}',
    });
    if (!quota.ok) return json({ error: 'Please log in again.' }, 401);
    if ((await quota.json()) !== true) return json({ error: 'You have reached today’s AI limit.' }, 429);

    let b;
    try { b = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }

    const clean = v => String(v || '').slice(0, 100);
    const history = (Array.isArray(b.messages) ? b.messages : [])
      .filter(m => m && ['user', 'assistant'].includes(m.role) && m.content)
      .slice(-8)
      .map(m => ({ role: m.role, content: String(m.content).slice(0, 1500) }));
    if (!history.length) return json({ error: 'The question is empty' }, 400);

    const system = [
      `You are ${clean(b.bot || b.teacher) || 'a teacher'}, a patient school teacher on a study website used by children.`,
      b.subject ? `Subject: ${clean(b.subject)}.` : '',
      b.chapter ? `Chapter: ${clean(b.chapter)}.` : '',
      b.level ? `Student level: ${clean(b.level)}.` : '',
      b.calc ? `A verified calculation result is: ${clean(b.calc)}.` : '',
      'Explain step by step in simple words with one example. If the student writes in Devanagari script reply in Hindi; if in English or Hinglish reply in English.',
      'Keep answers short. If you are not sure, say so. Politely refuse anything unsafe or not suitable for children, and never ask for personal details.',
    ].filter(Boolean).join(' ');

    for (const model of MODELS) {
      try {
        const out = await env.AI.run(model, { messages: [{ role: 'system', content: system }, ...history], max_tokens: 600 });
        const reply = out?.response || out?.choices?.[0]?.message?.content;
        if (reply) return json({ reply: String(reply).trim() });
      } catch (err) {
        console.error(model, err?.message || err);
      }
    }
    return json({ error: 'Could not reply. Please try again.' }, 503);
  },
};
