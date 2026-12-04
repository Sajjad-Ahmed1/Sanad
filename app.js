import { Robot } from './robot.js';
import { Agent, PROVIDERS, demoTurn, pickGeminiModel } from './agent.js';
import * as fs from './files.js';

const $ = (s) => document.querySelector(s);
const robot = new Robot($('#stage'));

/* ---------- settings (kept in this browser only) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('sanad.' + k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sanad.' + k, v); } catch {} },
};
const cfg = {
  name: store.get('name', 'سجاد'), provider: store.get('provider', 'gemini'),
  key: store.get('key', ''), model: store.get('model', ''), voice: store.get('voice', ''),
};
const isDemo = () => !cfg.key;
const agent = new Agent(cfg, {
  activity: (a) => { addAct(a); robot.kick(0.4); },
  done: (id, err) => doneAct(id, err),
  ask: (p) => askPerm(p),
});

/* ---------- levels → robot ---------- */
let state = 'idle', audioCtx, micAnalyser, outAnalyser, fakeLevel = false;
const buf = new Uint8Array(1024);
function level(an) { if (!an) return 0; an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; } return Math.sqrt(s / buf.length); }
(function feed(now) {
  if (state === 'listening') robot.level = level(micAnalyser);
  else if (state === 'speaking') robot.level = fakeLevel ? Math.abs(Math.sin(now / 90)) * (0.4 + 0.6 * Math.abs(Math.sin(now / 380))) * 0.16 : level(outAnalyser);
  else robot.level = 0;
  if (window.__lvl != null) robot.level = window.__lvl; // recording hook
  requestAnimationFrame(feed);
})(0);
function setState(s) { state = s; robot.setState(s); if (s === 'thinking') robot.kick(0.5); }

/* ---------- captions + activity ---------- */
function showHim(text) {
  const el = $('#him'); el.innerHTML = '';
  text.split(/\s+/).forEach((w, i) => { const s = document.createElement('span'); s.className = 'w'; s.textContent = w; el.append(s, ' '); setTimeout(() => s.classList.add('in'), 60 + i * 110); });
}
const showYou = (t) => ($('#you').textContent = t ? `«${t}»` : '');
function addAct(a) {
  $('#feed').classList.add('show');
  const li = document.createElement('li'); li.id = 'a-' + a.id;
  li.innerHTML = '<i></i><div><b></b><span></span></div>';
  li.querySelector('b').textContent = a.label; li.querySelector('span').textContent = a.detail || '';
  $('#acts').prepend(li); while ($('#acts').children.length > 5) $('#acts').lastChild.remove();
}
function doneAct(id, err) { const li = document.getElementById('a-' + id); if (li) li.classList.add(err ? 'err' : 'done'); }

/* ---------- voice out (free: the browser's own voices) ---------- */
let voices = [];
const GOOGLE = '__google', GEMINI = '__gemini';
function loadVoices() {
  voices = ('speechSynthesis' in window ? speechSynthesis.getVoices() || [] : []).filter((v) => /^ar/i.test(v.lang));
  const rank = (v) => (/natural|online/i.test(v.name) ? 0 : 2) + (/ar-IQ/i.test(v.lang) ? 0 : 1);
  voices.sort((a, b) => rank(a) - rank(b));
  const sel = $('#sVoice'); sel.innerHTML = '';
  const opt = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); };
  opt(GEMINI, 'Gemini — أطبع صوت (يحتاج المفتاح المجاني)');
  for (const v of voices) opt(v.name, `${v.name.replace('Microsoft ', '').replace(' Online (Natural)', ' ✦')} — ${v.lang}`);
  opt(GOOGLE, 'صوت Google أونلاين');
  sel.value = [...sel.options].some((o) => o.value === cfg.voice) ? cfg.voice : GEMINI;
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = loadVoices;
loadVoices();
const voiceLog = (t, bad) => { const n = $('#voiceNote'); if (n) { n.textContent = t; n.className = 'note ' + (bad ? 'bad' : 'ok'); } };

// 1) Gemini TTS — natural Arabic, free key; plays through Web Audio so the robot hears real levels
let ttsModel = null, ttsDead = false;
async function geminiSpeak(text) {
  if (!cfg.key || cfg.provider !== 'gemini' || ttsDead) return false;
  try {
    if (!ttsModel) {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': cfg.key } });
      const ms = ((await r.json()).models || []).map((m) => m.name.replace('models/', '')).filter((n) => /tts/.test(n));
      ms.sort((a, b) => parseFloat((b.match(/(\d+(\.\d+)?)/) || [0, 0])[1]) - parseFloat((a.match(/(\d+(\.\d+)?)/) || [0, 0])[1]) || (/pro/.test(a) - /pro/.test(b)));
      if (!ms.length) { ttsDead = true; return false; }
      ttsModel = ms[0];
    }
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${ttsModel}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `اقرأ النص التالي بلهجة عراقية، بنبرة دافئة وواثقة وبسرعة طبيعية:\n${text}` }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } } },
      }),
    });
    if (!r.ok) { if (r.status !== 429) ttsDead = true; voiceLog(`صوت Gemini ما اشتغل (${r.status}) — استخدمت بديل`, true); return false; }
    const j = await r.json();
    const part = (j.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
    if (!part) return false;
    const bin = atob(part.inlineData.data), pcm = new Int16Array(bin.length >> 1);
    for (let i = 0; i < pcm.length; i++) pcm[i] = (bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8)) << 16 >> 16;
    const rate = +((part.inlineData.mimeType || '').match(/rate=(\d+)/) || [0, 24000])[1];
    audioCtx ||= new AudioContext(); await audioCtx.resume();
    const ab = audioCtx.createBuffer(1, pcm.length, rate), ch = ab.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = audioCtx.createBufferSource(); src.buffer = ab;
    outAnalyser = audioCtx.createAnalyser(); outAnalyser.fftSize = 1024;
    src.connect(outAnalyser); outAnalyser.connect(audioCtx.destination);
    fakeLevel = false; current = src;
    await new Promise((res) => { src.onended = res; src.start(); });
    voiceLog('الصوت: Gemini ✓');
    return true;
  } catch (e) { voiceLog('صوت Gemini ما اشتغل — استخدمت بديل', true); return false; }
}
let current = null;

// 2) the browser's own Arabic voice (best in Edge)
function systemSpeak(text, voiceName) {
  return new Promise((res) => {
    const v = voices.find((x) => x.name === voiceName) || voices[0];
    if (!v) return res(false);
    let started = false; fakeLevel = true;
    const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = 1.02;
    u.onstart = () => { started = true; voiceLog('الصوت: ' + v.name + ' ✓'); };
    u.onboundary = () => robot.kick(0.15);
    u.onend = () => res(true); u.onerror = () => res(started);
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    setTimeout(() => speechSynthesis.speak(u), 60);
    setTimeout(() => { if (!started) { speechSynthesis.cancel(); res(false); } }, 2500);
  });
}

// 3) Google online voice
const gAudio = new Audio();
function chunks(text, n = 180) {
  const out = []; let cur = '';
  for (const w of text.split(/\s+/)) { if ((cur + ' ' + w).trim().length > n) { if (cur) out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) out.push(cur); return out;
}
async function googleSpeak(text) {
  fakeLevel = true;
  for (const c of chunks(text)) {
    gAudio.src = 'https://translate.google.com/translate_tts?ie=UTF-8&tl=ar&client=tw-ob&q=' + encodeURIComponent(c);
    const ok = await new Promise((res) => { gAudio.onended = () => res(true); gAudio.onerror = () => res(false); gAudio.play().catch(() => res(false)); });
    if (!ok) return false;
  }
  voiceLog('الصوت: Google ✓'); return true;
}

let speakTicket = 0;
async function speak(text) {
  const my = ++speakTicket;
  setState('speaking'); showHim(text);
  const choice = $('#sVoice').value || cfg.voice;
  const order = choice === GOOGLE ? ['google', 'system'] : choice === GEMINI ? ['gemini', 'system', 'google'] : ['system', 'gemini', 'google'];
  let ok = false;
  for (const eng of order) {
    if (ok || my !== speakTicket) break;
    if (eng === 'gemini') ok = await geminiSpeak(text);
    if (eng === 'system' && voices.length) ok = await systemSpeak(text, choice);
    if (eng === 'google') ok = await googleSpeak(text);
  }
  if (!ok && my === speakTicket) {
    voiceLog(cfg.key ? 'ما گدرت أطلّع صوت. جرّب متصفح Edge، وتأكد إن الصوت مو مكتوم.' : 'ما گدرت أطلّع صوت. حط مفتاح Gemini المجاني حتى يحچي بصوت طبيعي، أو افتحني بـ Edge.', true);
    fakeLevel = true; await new Promise((r) => setTimeout(r, 280 * text.split(' ').length));
  }
  if (my !== speakTicket) return;
  setState('idle'); setTimeout(() => state === 'idle' && $('#feed').classList.remove('show'), 6000);
}
function hush() { speakTicket++; try { speechSynthesis.cancel(); } catch {} gAudio.pause(); try { current?.stop(); } catch {} }

/* ---------- voice in (free: Chrome / Edge speech recognition) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec, heard = '', listening = false, busy = false;
async function startListen() {
  if (listening || busy) return;
  hush();
  listening = true; heard = ''; $('#mic').classList.add('live'); setState('listening'); showYou(''); $('#him').innerHTML = '';
  try {
    if (!micAnalyser) { audioCtx ||= new AudioContext();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const src = audioCtx.createMediaStreamSource(stream); micAnalyser = audioCtx.createAnalyser(); micAnalyser.fftSize = 2048; src.connect(micAnalyser);
    }
  } catch {}
  if (!SR) { listening = false; $('#mic').classList.remove('live'); setState('idle'); $('#txt').focus(); showHim('المتصفح ما يدعم الصوت، اكتبلي أو افتحني بـ Chrome أو Edge.'); return; }
  rec = new SR(); rec.lang = 'ar-IQ'; rec.interimResults = true; rec.continuous = true;
  rec.onresult = (e) => { heard = [...e.results].map((r) => r[0].transcript).join(' '); showYou(heard); };
  rec.onerror = (e) => { if (e.error === 'not-allowed') showHim('اسمحلي أستخدم المايك من شريط العنوان.'); };
  rec.onend = () => { if (listening) stopListen(); };
  try { rec.start(); } catch {}
}
function stopListen() {
  if (!listening) return; listening = false; $('#mic').classList.remove('live');
  try { rec?.stop(); } catch {}
  setTimeout(() => { const t = heard.trim(); t ? say(t) : setState('idle'); }, 250);
}

/* ---------- a turn ---------- */
async function say(text) {
  if (busy) return; busy = true;
  showYou(text); $('#him').innerHTML = ''; setState('thinking');
  let reply;
  try { reply = isDemo() ? await demoTurn(text, cfg.name, agent.ui) : await agent.turn(text); }
  catch (e) { reply = `صار خطأ يا ${cfg.name}: ${String(e.message || e).slice(0, 140)}`; }
  busy = false;
  await speak(reply || `خلصت يا ${cfg.name}.`);
}

/* ---------- permission ---------- */
function askPerm(m) {
  return new Promise((res) => {
    $('#pl').textContent = m.label; $('#pd').textContent = m.detail || m.name; $('#perm').hidden = false;
    $('#perm').onclick = (e) => { const a = e.target.dataset?.a; if (!a) return; $('#perm').hidden = true; res(a); };
  });
}

/* ---------- settings sheet ---------- */
function status() {
  $('#dot').classList.toggle('on', !isDemo());
  const n = fs.roots.size;
  $('#connTxt').textContent = isDemo() ? 'وضع العرض' : `${PROVIDERS[cfg.provider].label.split(' (')[0]}${n ? ` · ${n} مجلد` : ''}`;
  $('#wakeNote').textContent = isDemo() ? 'وضع العرض · ضيف مفتاح مجاني من ⚙ حتى يشتغل على ملفاتك فعلاً' : '';
}
function renderProv() {
  $('#sProv').innerHTML = '';
  for (const [k, p] of Object.entries(PROVIDERS)) {
    const b = document.createElement('button'); b.textContent = p.label; b.className = k === cfg.provider ? 'on' : '';
    b.onclick = () => { if (cfg.provider !== k) { cfg.provider = k; cfg.model = ''; store.set('provider', k); store.set('model', ''); agent.reset(); } renderProv(); status(); };
    $('#sProv').append(b);
  }
  $('#keyLink').href = PROVIDERS[cfg.provider].keyUrl;
  $('#sKey').placeholder = 'الصق المفتاح هنا · ' + PROVIDERS[cfg.provider].hint;
}
function renderFolders() {
  const ul = $('#sFolders'); ul.innerHTML = '';
  const add = (n, wait) => { const li = document.createElement('li'); li.className = wait ? 'wait' : ''; li.innerHTML = '<span></span><button aria-label="شيل">✕</button>'; li.firstChild.textContent = n + (wait ? ' · يحتاج إذن' : ''); li.lastChild.onclick = async () => { await fs.removeFolder(n); renderFolders(); status(); }; ul.append(li); };
  for (const n of fs.roots.keys()) add(n); for (const n of fs.waiting.keys()) add(n, true);
  if (!fs.supported) { $('#addFolder').disabled = true; $('#fsNote').textContent = 'هالمتصفح ما يسمح بالوصول للمجلدات. افتح سند بـ Chrome أو Edge على الحاسبة.'; }
}
$('#gear').onclick = () => { $('#sName').value = cfg.name; $('#sKey').value = cfg.key; renderProv(); renderFolders(); $('#settings').hidden = false; };
$('#closeSet').onclick = () => ($('#settings').hidden = true);
$('#settings').onclick = (e) => { if (e.target.id === 'settings') $('#settings').hidden = true; };
$('#sName').oninput = (e) => { cfg.name = e.target.value.trim() || 'سجاد'; store.set('name', cfg.name); };
$('#sKey').oninput = (e) => { cfg.key = e.target.value.trim(); cfg.model = ''; store.set('key', cfg.key); store.set('model', ''); agent.reset(); status(); };
$('#sVoice').onchange = (e) => { cfg.voice = e.target.value; store.set('voice', cfg.voice); };
$('#testVoice').onclick = () => speak(`هلا ${cfg.name}، هذا صوتي.`);
$('#addFolder').onclick = async () => { try { await fs.addFolder(); agent.reset(); } catch {} renderFolders(); status(); };
$('#testKey').onclick = async () => {
  const n = $('#keyNote'); n.className = 'note'; n.textContent = 'دا أجرّب…';
  try {
    if (!cfg.key) throw new Error('الصق المفتاح أول');
    if (cfg.provider === 'gemini') { cfg.model = await pickGeminiModel(cfg.key); store.set('model', cfg.model); n.textContent = `شغّال ✓ · الموديل: ${cfg.model}`; }
    else { const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { authorization: 'Bearer ' + cfg.key } }); if (!r.ok) throw new Error('المفتاح مو صحيح'); n.textContent = 'شغّال ✓'; }
    n.className = 'note ok';
  } catch (e) { n.className = 'note bad'; n.textContent = String(e.message || e).includes('Failed to fetch') ? 'المتصفح منع الاتصال بهالخدمة. جرّب Gemini.' : e.message; }
};

/* ---------- controls ---------- */
$('#mic').onclick = () => (listening ? stopListen() : startListen());
$('#form').onsubmit = (e) => { e.preventDefault(); const t = $('#txt').value.trim(); if (!t) return; $('#txt').value = ''; if (listening) { listening = false; $('#mic').classList.remove('live'); try { rec?.stop(); } catch {} } say(t); };
$('#trust').onchange = (e) => (agent.trust = e.target.checked);
const typing = () => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
addEventListener('keydown', (e) => { if (e.code === 'Space' && !typing() && !e.repeat && $('#wake').classList.contains('gone') && $('#settings').hidden) { e.preventDefault(); startListen(); } });
addEventListener('keyup', (e) => { if (e.code === 'Space' && !typing()) { e.preventDefault(); stopListen(); } });

/* ---------- wake + greeting ---------- */
(async () => { await fs.restore(); status(); })();
$('#wakeBtn').onclick = async () => {
  try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); await audioCtx.resume(); } catch {}
  await fs.regrant(); status();
  $('#wake').classList.add('gone');
  await document.fonts.load('700 60px "Aref Ruqaa"', `هلا ${cfg.name}`).catch(() => {});
  setTimeout(() => robot.showText(`هلا ${cfg.name}`, 2400), 500);
  setTimeout(() => speak(`هلا ${cfg.name}، شلونك؟ شنو نسوي اليوم؟`), 3000);
};

window.sanad = { robot, say, speak, setState, cfg, agent, fs, ui: { showHim, showYou, addAct, doneAct } };
