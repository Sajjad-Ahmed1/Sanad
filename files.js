// Access to folders on the computer, through the browser (File System Access API — Chrome / Edge).
// The person picks each folder once; the browser remembers it (IndexedDB) and asks again only for permission.

const DB = 'sanad', STORE = 'folders';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function dbAll() {
  try {
    const db = await idb();
    return await new Promise((res) => {
      const out = []; const tx = db.transaction(STORE).objectStore(STORE).openCursor();
      tx.onsuccess = (e) => { const c = e.target.result; if (c) { out.push(c.value); c.continue(); } else res(out); };
      tx.onerror = () => res([]);
    });
  } catch { return []; }
}
async function dbPut(h) { try { const db = await idb(); db.transaction(STORE, 'readwrite').objectStore(STORE).put(h, h.name); } catch {} }
async function dbDel(name) { try { const db = await idb(); db.transaction(STORE, 'readwrite').objectStore(STORE).delete(name); } catch {} }

export const supported = 'showDirectoryPicker' in window;
export const roots = new Map(); // name -> handle (granted)
export const waiting = new Map(); // name -> handle (needs a click to re-grant)

export async function restore() {
  for (const h of await dbAll()) {
    try { (await h.queryPermission({ mode: 'readwrite' })) === 'granted' ? roots.set(h.name, h) : waiting.set(h.name, h); } catch {}
  }
}
export async function regrant() { // call inside a click
  for (const [n, h] of [...waiting]) {
    try { if ((await h.requestPermission({ mode: 'readwrite' })) === 'granted') { roots.set(n, h); waiting.delete(n); } } catch {}
  }
}
export async function addFolder() {
  const h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'sanad' });
  roots.set(h.name, h); waiting.delete(h.name); await dbPut(h); return h.name;
}
export async function removeFolder(name) { roots.delete(name); waiting.delete(name); await dbDel(name); }

// "Desktop/Photos/a.jpg" → walk from root "Desktop"
function parts(p) { return String(p || '').replace(/\\/g, '/').split('/').map((s) => s.trim()).filter((s) => s && s !== '.'); }
function root(p) {
  const ps = parts(p);
  if (!ps.length) throw new Error('حدد المسار، مثل: ' + ([...roots.keys()][0] || 'Desktop') + '/ملف.txt');
  const r = roots.get(ps[0]);
  if (!r) throw new Error(`المجلد "${ps[0]}" مو مربوط. المربوطة: ${[...roots.keys()].join('، ') || 'ولا واحد'}`);
  return [r, ps.slice(1)];
}
async function dirAt(p, create = false) {
  let [d, rest] = root(p);
  for (const s of rest) d = await d.getDirectoryHandle(s, { create });
  return d;
}
async function parentOf(p, create = false) {
  const ps = parts(p); const name = ps.pop();
  if (!name || !ps.length) throw new Error('مسار غير صالح: ' + p);
  return [await dirAt(ps.join('/'), create), name];
}

export async function list(p) {
  if (!parts(p).length) return { folders: [...roots.keys()] };
  const d = await dirAt(p); const items = [];
  for await (const [name, h] of d.entries()) {
    if (items.length >= 300) { items.push('…'); break; }
    if (h.kind === 'directory') items.push(name + '/');
    else { try { const f = await h.getFile(); items.push(`${name} (${fmt(f.size)})`); } catch { items.push(name); } }
  }
  return { path: p, items };
}
const fmt = (b) => (b > 1e6 ? (b / 1e6).toFixed(1) + 'MB' : b > 1e3 ? Math.round(b / 1e3) + 'KB' : b + 'B');
const TEXT = /\.(txt|md|csv|json|js|ts|jsx|tsx|html|css|py|java|c|cpp|cs|go|rs|php|rb|sh|bat|yml|yaml|xml|svg|ini|log|env\.example)$/i;

export async function read(p) {
  const [d, name] = await parentOf(p);
  const f = await (await d.getFileHandle(name)).getFile();
  if (!TEXT.test(name) && f.size > 2000) return { name, size: fmt(f.size), type: f.type || 'binary', note: 'ملف مو نصي، ما أگدر أقرا محتواه.' };
  const t = await f.text();
  return { name, size: fmt(f.size), content: t.length > 20000 ? t.slice(0, 20000) + '\n…(مقطوع)' : t };
}
export async function write(p, content) {
  const [d, name] = await parentOf(p, true);
  const w = await (await d.getFileHandle(name, { create: true })).createWritable();
  await w.write(String(content ?? '')); await w.close();
  return { ok: true, path: p };
}
export async function mkdir(p) { await dirAt(p, true); return { ok: true, path: p }; }

async function copyInto(src, destDir, name) {
  if (src.kind === 'file') {
    const f = await src.getFile(); const w = await (await destDir.getFileHandle(name, { create: true })).createWritable();
    await w.write(f); await w.close();
  } else {
    const nd = await destDir.getDirectoryHandle(name, { create: true });
    for await (const [n, h] of src.entries()) await copyInto(h, nd, n);
  }
}
async function handleAt(p) {
  const [d, name] = await parentOf(p);
  try { return [d, name, await d.getFileHandle(name)]; } catch { return [d, name, await d.getDirectoryHandle(name)]; }
}
export async function move(from, to) {
  const [sd, sname, h] = await handleAt(from);
  let [dd, dname] = await parentOf(to, true);
  // moving into an existing folder keeps the name
  try { dd = await dd.getDirectoryHandle(dname); dname = sname; } catch {}
  if (h.move && h.kind === 'file') { try { await h.move(dd, dname); return { ok: true, from, to }; } catch {} }
  await copyInto(h, dd, dname); await sd.removeEntry(sname, { recursive: true });
  return { ok: true, from, to };
}
export async function trash(p) { // never deletes for real: moves to _to_delete
  const ps = parts(p); await mkdir(ps[0] + '/_to_delete');
  return move(p, ps[0] + '/_to_delete');
}
export async function find(q, inPath) {
  const out = []; const needle = String(q || '').toLowerCase();
  const starts = inPath ? [[inPath, await dirAt(inPath)]] : [...roots].map(([n, h]) => [n, h]);
  async function walk(prefix, d, depth) {
    if (out.length >= 150 || depth > 6) return;
    for await (const [name, h] of d.entries()) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const p = prefix + '/' + name;
      if (name.toLowerCase().includes(needle)) out.push(h.kind === 'directory' ? p + '/' : p);
      if (h.kind === 'directory') await walk(p, h, depth + 1);
      if (out.length >= 150) return;
    }
  }
  for (const [n, d] of starts) await walk(n, d, 0);
  return { query: q, results: out };
}
