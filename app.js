import { Sand } from './sand.js';
import { Agent, PROVIDERS, demoTurn, pickGeminiModel } from './agent.js';
import * as fs from './files.js';

const $ = (s) => document.querySelector(s);
const sand = new Sand($('#sand'));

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
  activity: (a) => { addAct(a); sand.kick(0.3); },
  done: (id, err) => doneAct(id, err),
  ask: (p) => askPerm(p),
});

/* ---------- render loop ---------- */
let state = 'idle', audioCtx, micAnalyser, speakingLevel = 0;
const buf = new Uint8Array(1024);
let last = performance.now(), lastPeak = 0, modeTimer = 0;
function level(an) { if (!an) return 0; an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; } return Math.sqrt(s / buf.length); }
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; modeTimer += dt;
  if (state === 'idle') { sand.targetEnergy = 0.22 + Math.sin(now / 1800) * 0.05; if (modeTimer > 9) { sand.nextMode(); modeTimer = 0; } }
  if (state === 'listening') { const l = level(micAnalyser); sand.targetEnergy = 0.35 + l * 6; if (l > 0.08 && now - lastPeak > 380) { sand.kick(0.4); lastPeak = now; } if (modeTimer > 2.5) { sand.nextMode(); modeTimer = 0; } }
  if (state === 'thinking') { sand.targetEnergy = 0.45; if (modeTimer > 1.1) { sand.nextMode(); modeTimer = 0; } }
  if (state === 'speaking') {
    // speechSynthesis gives no audio stream: drive the plate from word boundaries + a speech-like envelope
    const env = Math.abs(Math.sin(now / 95)) * (0.55 + 0.45 * Math.abs(Math.sin(now / 410)));
    speakingLevel += (env * 0.2 - speakingLevel) * 0.3;
    sand.targetEnergy = 0.18 + speakingLevel * 4.5;
  }
  sand.step(dt); sand.draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
function setState(s) { state = s; modeTimer = 0; if (s === 'thinking') sand.kick(0.5); }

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
const GOOGLE = '__google';
function loadVoices() {
  voices = ('speechSynthesis' in window ? speechSynthesis.getVoices() || [] : []).filter((v) => /^ar/i.test(v.lang));
  const rank = (v) => (/natural|online/i.test(v.name) ? 0 : 2) + (/ar-IQ/i.test(v.lang) ? 0 : 1);
  voices.sort((a, b) => rank(a) - rank(b));
  const sel = $('#sVoice'); sel.innerHTML = '';
  for (const v of voices) { const o = document.createElement('option'); o.value = v.name; o.textContent = `${v.name.replace('Microsoft ', '').replace(' Online (Natural)', ' ✦')} — ${v.lang}`; sel.append(o); }
  const g = document.createElement('option'); g.value = GOOGLE; g.textContent = 'صوت Google أونلاين — يشتغل بكل متصفح'; sel.append(g);
  sel.value = cfg.voice === GOOGLE || voices.some((v) => v.name === cfg.voice) ? cfg.voice : (voices[0]?.name || GOOGLE);
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = loadVoices;
loadVoices();

// Free online Arabic voice (Google Translate's speech). Works where the browser has no Arabic voice.
const gAudio = new Audio();
function chunks(text, n = 180) {
  const out = []; let cur = '';
  for (const w of text.split(/\s+/)) { if ((cur + ' ' + w).trim().length > n) { if (cur) out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) out.push(cur); return out;
}
async function googleSpeak(text) {
  for (const c of chunks(text)) {
    gAudio.src = 'https://translate.google.com/translate_tts?ie=UTF-8&tl=ar&client=tw-ob&q=' + encodeURIComponent(c);
    gAudio.playbackRate = 1.08;
    const ok = await new Promise((res) => {
      gAudio.onended = () => res(true); gAudio.onerror = () => res(false);
      gAudio.play().catch(() => res(false));
    });
    if (!ok) return false;
  }
  return true;
}
function systemSpeak(text, voiceName) {
  return new Promise((res) => {
    const v = voices.find((x) => x.name === voiceName) || voices[0];
    if (!v) return res(false);
    let started = false;
    const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = 1.02;
    u.onstart = () => { started = true; };
    u.onboundary = () => { sand.kick(0.18); if (Math.random() < 0.35) sand.nextMode(); };
    u.onend = () => res(true); u.onerror = () => res(started);
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    setTimeout(() => speechSynthesis.speak(u), 60); // Chrome drops an utterance spoken right after cancel()
    setTimeout(() => { if (!started) { speechSynthesis.cancel(); res(false); } }, 2500); // silent voice → fall back
  });
}
let speakTicket = 0;
async function speak(text) {
  const my = ++speakTicket;
  setState('speaking'); showHim(text);
  const choice = $('#sVoice').value || cfg.voice;
  let ok = false;
  if (choice !== GOOGLE && voices.length) ok = await systemSpeak(text, choice);
  if (!ok && my === speakTicket) ok = await googleSpeak(text);
  if (!ok && my === speakTicket) await new Promise((r) => setTimeout(r, 300 * text.split(' ').length));
  if (my !== speakTicket) return;
  setState('idle'); setTimeout(() => state === 'idle' && $('#feed').classList.remove('show'), 6000);
}
function hush() { speakTicket++; try { speechSynthesis.cancel(); } catch {} gAudio.pause(); }

/* ---------- voice in (free: Chrome / Edge speech recognition) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec, heard = '', listening = false, busy = false;
async function startListen() {
  if (listening || busy) return;
  hush();
  listening = true; heard = ''; $('#mic').classList.add('live'); setState('listening'); showYou(''); $('#him').innerHTML = '';
  try {
    if (!micAnalyser && audioCtx) {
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
(async () => { await fs.restore(); status(); await document.fonts.load('700 160px "Aref Ruqaa"', `هلا ${cfg.name}`).catch(() => {}); })();
$('#wakeBtn').onclick = async () => {
  try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch {}
  await fs.regrant(); status();
  $('#wake').classList.add('gone');
  await document.fonts.load('700 160px "Aref Ruqaa"', `هلا ${cfg.name}`).catch(() => {});
  setTimeout(() => sand.formText(`هلا ${cfg.name}`), 400);
  setTimeout(() => { sand.releaseText(); sand.kick(0.8); speak(`هلا ${cfg.name}، شلونك؟ شنو نسوي اليوم؟`); }, 3300);
};

window.sanad = { sand, say, speak, setState, cfg, agent, fs };
