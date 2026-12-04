// The brain: a free model (Gemini or Groq) + tools that act on the folders Sajjad connected.
import * as fs from './files.js';

export const PROVIDERS = {
  gemini: { label: 'Google Gemini (مجاني)', keyUrl: 'https://aistudio.google.com/apikey', hint: 'يبدي بـ AIza' },
  groq: { label: 'Groq (مجاني)', keyUrl: 'https://console.groq.com/keys', hint: 'يبدي بـ gsk_' },
};

// ---------- tools ----------
const TOOLS = [
  { name: 'list_folder', description: 'يعرض محتوى مجلد. المسار يبدي باسم مجلد مربوط، مثل "Desktop" أو "Desktop/Photos". مسار فارغ = المجلدات المربوطة.', params: { path: ['string', 'المسار'] }, safe: true },
  { name: 'read_file', description: 'يقرا ملف نصي.', params: { path: ['string', 'مسار الملف'] }, required: ['path'], safe: true },
  { name: 'find_files', description: 'يدوّر على ملفات أو مجلدات اسمها يحتوي كلمة.', params: { query: ['string', 'جزء من الاسم أو الامتداد مثل .pdf'], in_path: ['string', 'اختياري: مجلد البحث'] }, required: ['query'], safe: true },
  { name: 'write_file', description: 'يكتب ملف نصي (ينشئه أو يكتب فوقه).', params: { path: ['string', 'مسار الملف'], content: ['string', 'المحتوى'] }, required: ['path', 'content'] },
  { name: 'make_folder', description: 'ينشئ مجلد.', params: { path: ['string', 'مسار المجلد'] }, required: ['path'] },
  { name: 'move_item', description: 'ينقل أو يغيّر اسم ملف أو مجلد. إذا الوجهة مجلد موجود ينقله داخله.', params: { from: ['string', 'من'], to: ['string', 'إلى'] }, required: ['from', 'to'] },
  { name: 'delete_item', description: 'يحذف بأمان: ينقل الملف لمجلد _to_delete (ما يحذف نهائياً).', params: { path: ['string', 'المسار'] }, required: ['path'] },
  { name: 'open_link', description: 'يفتح رابط أو بحث Google أو YouTube بتبويب جديد.', params: { url: ['string', 'رابط كامل، أو نص بحث'] }, required: ['url'], safe: true },
  { name: 'now', description: 'التاريخ والوقت الحالي.', params: {}, safe: true },
];
const SAFE = new Set(TOOLS.filter((t) => t.safe).map((t) => t.name));

export function describe(name, a = {}) {
  const b = (p) => String(p || '').split('/').filter(Boolean).slice(-2).join('/');
  return ({
    list_folder: { label: 'يفتح مجلد', detail: b(a.path) || 'المجلدات المربوطة' },
    read_file: { label: 'يقرا ملف', detail: b(a.path) },
    find_files: { label: 'يدوّر على ملفات', detail: a.query },
    write_file: { label: 'يكتب ملف', detail: b(a.path) },
    make_folder: { label: 'ينشئ مجلد', detail: b(a.path) },
    move_item: { label: 'ينقل', detail: `${b(a.from)} ← ${b(a.to)}` },
    delete_item: { label: 'يحذف (لـ _to_delete)', detail: b(a.path) },
    open_link: { label: 'يفتح', detail: a.url },
    now: { label: 'يشوف الوقت', detail: '' },
  })[name] || { label: name, detail: '' };
}

async function run(name, a) {
  switch (name) {
    case 'list_folder': return fs.list(a.path);
    case 'read_file': return fs.read(a.path);
    case 'find_files': return fs.find(a.query, a.in_path);
    case 'write_file': return fs.write(a.path, a.content);
    case 'make_folder': return fs.mkdir(a.path);
    case 'move_item': return fs.move(a.from, a.to);
    case 'delete_item': return fs.trash(a.path);
    case 'open_link': {
      let u = String(a.url || '').trim();
      if (!/^https?:\/\//i.test(u)) u = 'https://www.google.com/search?q=' + encodeURIComponent(u);
      window.open(u, '_blank', 'noopener'); return { opened: u };
    }
    case 'now': return { now: new Date().toLocaleString('ar-IQ', { dateStyle: 'full', timeStyle: 'short' }) };
  }
  throw new Error('أداة غير معروفة: ' + name);
}

function persona(name) {
  return `أنت "سَنَد"، المساعد الشخصي الصوتي لـ ${name}، وتشتغل داخل متصفحه على حاسبته.
- احچي باللهجة العراقية دائماً، ونادِه "${name}" بشكل طبيعي (مو بكل جملة).
- ردودك تنقرا بصوت: جملة أو جملتين قصيرة، بدون markdown أو قوائم أو رموز.
- عندك أدوات على المجلدات اللي ${name} ربطها: ${[...fs.roots.keys()].join('، ') || 'ما ربط ولا مجلد بعد — إذا احتجت ملفات، كله يربط مجلد من الإعدادات'}.
- المسارات تبدي دائماً باسم المجلد المربوط. ابدي بـ list_folder إذا ما تعرف شنو بيه.
- استخدم الأدوات فعلاً لتنفيذ الطلب، مو بس تشرح. نفّذ كل الخطوات اللازمة، وبالآخر كول بجملة شنو سويت.
- ما تحذف نهائياً؛ delete_item ينقل لـ _to_delete.
- ما تگدر تشغّل برامج أو أوامر؛ إذا طلب هيچ شي، كله بلطف وشنو تگدر تسوي بداله.`;
}

// ---------- providers ----------
function declsGemini() {
  return [{ functionDeclarations: TOOLS.map((t) => ({
    name: t.name, description: t.description,
    ...(Object.keys(t.params).length ? { parameters: { type: 'OBJECT', properties: Object.fromEntries(Object.entries(t.params).map(([k, [ty, d]]) => [k, { type: ty.toUpperCase(), description: d }])), required: t.required || [] } } : {}),
  })) }];
}
function declsOpenAI() {
  return TOOLS.map((t) => ({ type: 'function', function: { name: t.name, description: t.description,
    parameters: { type: 'object', properties: Object.fromEntries(Object.entries(t.params).map(([k, [ty, d]]) => [k, { type: ty, description: d }])), required: t.required || [] } } }));
}

export async function pickGeminiModel(key) {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
  if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? 'المفتاح مو صحيح' : 'ما گدرت أوصل لـ Gemini (' + r.status + ')');
  const ms = ((await r.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace('models/', ''))
    .filter((n) => /flash/.test(n) && !/(image|tts|audio|live|embedding|exp|thinking|8b)/.test(n));
  const ver = (n) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
  ms.sort((a, b) => ver(b) - ver(a) || (/lite/.test(a) - /lite/.test(b)) || (/preview/.test(a) - /preview/.test(b)));
  if (!ms.length) throw new Error('ما لگيت موديل Flash متاح بحسابك');
  return ms[0];
}

export class Agent {
  constructor(cfg, ui) { this.cfg = cfg; this.ui = ui; this.history = []; this.trust = false; this.always = new Set(); }
  reset() { this.history = []; }

  async allow(name, args) {
    if (this.trust || SAFE.has(name) || this.always.has(name)) return true;
    const ans = await this.ui.ask({ name, ...describe(name, args) });
    if (ans === 'always') this.always.add(name);
    return ans !== 'no';
  }
  async tool(name, args, id) {
    const d = describe(name, args); this.ui.activity({ id, ...d });
    try {
      if (!(await this.allow(name, args))) { this.ui.done(id, true); return { refused: `${this.cfg.name} رفض هالخطوة` }; }
      const out = await run(name, args); this.ui.done(id); return out;
    } catch (e) { this.ui.done(id, true); return { error: e.message || String(e) }; }
  }

  async turn(text) {
    if (this.cfg.provider === 'groq') return this.turnOpenAI(text, 'https://api.groq.com/openai/v1/chat/completions', this.cfg.model || 'llama-3.3-70b-versatile');
    return this.turnGemini(text);
  }

  async turnGemini(text) {
    const key = this.cfg.key;
    if (!this.cfg.model) this.cfg.model = await pickGeminiModel(key);
    this.history.push({ role: 'user', parts: [{ text }] });
    for (let step = 0; step < 12; step++) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${this.cfg.model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: persona(this.cfg.name) }] }, contents: this.history.slice(-40), tools: declsGemini(), generationConfig: { temperature: 0.6 } }),
      });
      if (r.status === 429) throw new Error('خلصت الطلبات المجانية لهالدقيقة، انتظر شوية وارجع');
      if (!r.ok) { const e = await r.text(); if (r.status === 404) this.cfg.model = ''; throw new Error('Gemini ' + r.status + ': ' + e.slice(0, 160)); }
      const j = await r.json();
      const content = j.candidates?.[0]?.content;
      if (!content?.parts?.length) return 'ما طلع عندي جواب، عيدها بطريقة ثانية.';
      this.history.push(content); // verbatim (keeps thought signatures)
      const calls = content.parts.filter((p) => p.functionCall);
      if (!calls.length) return content.parts.map((p) => p.text || '').join(' ').trim();
      const responses = [];
      for (const p of calls) {
        const { name, args = {}, id } = p.functionCall;
        const out = await this.tool(name, args, id || name + step);
        responses.push({ functionResponse: { name, ...(id ? { id } : {}), response: { result: out } } });
      }
      this.history.push({ role: 'user', parts: responses });
    }
    return 'خلصت الخطوات اللي أگدر أسويها بمرة وحدة.';
  }

  async turnOpenAI(text, url, model) {
    this.history.push({ role: 'user', content: text });
    for (let step = 0; step < 12; step++) {
      const r = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + this.cfg.key },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: persona(this.cfg.name) }, ...this.history.slice(-40)], tools: declsOpenAI(), temperature: 0.6 }),
      });
      if (r.status === 429) throw new Error('خلصت الطلبات المجانية لهالدقيقة، انتظر شوية وارجع');
      if (!r.ok) throw new Error('Groq ' + r.status + ': ' + (await r.text()).slice(0, 160));
      const msg = (await r.json()).choices?.[0]?.message;
      if (!msg) return 'ما طلع عندي جواب.';
      this.history.push(msg);
      if (!msg.tool_calls?.length) return (msg.content || '').trim();
      for (const c of msg.tool_calls) {
        let args = {}; try { args = JSON.parse(c.function.arguments || '{}'); } catch {}
        const out = await this.tool(c.function.name, args, c.id);
        this.history.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(out).slice(0, 12000) });
      }
    }
    return 'خلصت الخطوات اللي أگدر أسويها بمرة وحدة.';
  }
}

// ---------- demo (no key) — scripted, good for filming ----------
export async function demoTurn(text, name, ui) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const step = async (id, tool, a, ms = 900) => { ui.activity({ id, ...describe(tool, a) }); await wait(ms); ui.done(id); };
  const t = text.replace(/[ًٌٍَُِّْ]/g, '');
  await wait(600);
  if (/رتب|نظف|سطح المكتب|desktop/i.test(t)) {
    await step('d1', 'list_folder', { path: 'Desktop' }, 1000);
    ui.activity({ id: 'd2', ...describe('make_folder', { path: 'Desktop/صور' }) });
    const ans = await ui.ask({ name: 'make_folder', ...describe('move_item', { from: 'Desktop/*.jpg', to: 'Desktop/صور' }) });
    if (ans === 'no') { ui.done('d2', true); return `تمام يا ${name}، ما لمست شي.`; }
    await wait(700); ui.done('d2');
    await step('d3', 'move_item', { from: 'Desktop/*.png *.jpg', to: 'Desktop/صور' }, 900);
    await step('d4', 'move_item', { from: 'Desktop/*.pdf *.docx', to: 'Desktop/ملفات' }, 900);
    return `خلصت يا ${name}. رتبت ٤٧ ملف بثلاث مجلدات: صور، ملفات، وفيديوهات.`;
  }
  if (/ملفات|شنو عندي|مشاريع/i.test(t)) {
    await step('f1', 'find_files', { query: 'README' }, 1000);
    await step('f2', 'read_file', { path: 'Documents/projects/README.md' }, 800);
    return `عندك ثلاث مشاريع شغالة يا ${name}: بابل، أفق، والبورتفوليو. آخرها تعدل أمس.`;
  }
  if (/ملاحظ|اكتب|سجل/i.test(t)) {
    await step('n1', 'write_file', { path: 'Documents/ملاحظات.md' }, 1100);
    return `سجلتها يا ${name} بملف الملاحظات.`;
  }
  if (/يوتيوب|ابحث|افتح/i.test(t)) {
    await step('w1', 'open_link', { url: 'youtube.com' }, 900);
    return `فتحتلك اليوتيوب يا ${name}.`;
  }
  return `من عيوني يا ${name}. كلي شنو تريد أسوي، أرتب ملفات، أدوّر على شي، أو أكتبلك ملاحظة.`;
}
