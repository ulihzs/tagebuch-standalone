'use strict';
const APP_VERSION = '2.0';
/* Tagebuch – Standalone ohne Server. Browser/PWA: Daten in IndexedDB. Desktop (Neutralino): Dateien im Ordner „daten“ neben dem Programm. */

// ---------------- Hilfsfunktionen ----------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MOODS = ['😞', '🙁', '😐', '🙂', '😄'];
const ENERGY = ['🪫', '😴', '🚶', '🏃', '⚡'];
const FIELDS = [
  ['tags', 'Tags'], ['people', 'Personen'], ['places', 'Orte'], ['activities', 'Aktivitäten'], ['categories', 'Kategorien'],
];
const fmtDate = s => { const d = new Date(s + 'T12:00:00'); return `${WD_LONG[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

// Minimaler, sicherer Markdown-Renderer (Überschriften, Listen, fett, kursiv)
function md(src) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = []; let list = null;
  for (const raw of String(src || '').split('\n')) {
    const line = raw.trimEnd();
    const li = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (li) { if (!list) { list = []; } list.push(`<li>${inline(li[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) out.push(`<h3>${inline(h[2])}</h3>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`<ul>${list.join('')}</ul>`);
  return out.join('');
}

// ---------------- Plattform ----------------
// Desktop = Neutralino-Hülle (Windows/Linux, portabel). Sonst: normaler Browser bzw. installierte PWA.
let DESKTOP = false;
function loadScript(src) {
  return new Promise(res => { const s = document.createElement('script'); s.src = src; s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s); });
}
async function detectDesktop() {
  if (!window.NL_PORT && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) await loadScript('/__neutralino_globals.js');
  if (!window.NL_PORT) return false;
  if (!window.Neutralino) await loadScript('/neutralino.js');
  if (!window.Neutralino) return false;
  Neutralino.init();
  return true;
}

// ---------------- IndexedDB (Browser / PWA) ----------------
const DB = {
  db: null,
  ready: null,
  open() {
    return this.ready ||= new Promise((res, rej) => {
      const r = indexedDB.open('tagebuch', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('entries', { keyPath: 'id' });
        d.createObjectStore('attachments', { keyPath: 'id' });
        d.createObjectStore('meta');
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    if (!this.db) return this.open().then(() => this.tx(store, mode, fn));
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode); const s = t.objectStore(store);
      let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    });
  },
  all(store) { return this.tx(store, 'readonly', s => s.getAll()); },
  keys(store) { return this.tx(store, 'readonly', s => s.getAllKeys()); },
  get(store, key) { return this.tx(store, 'readonly', s => s.get(key)); },
  put(store, val, key) { return this.tx(store, 'readwrite', s => key === undefined ? s.put(val) : s.put(val, key)); },
  del(store, key) { return this.tx(store, 'readwrite', s => s.delete(key)); },
  putMany(store, vals) { return this.tx(store, 'readwrite', s => { vals.forEach(v => s.put(v)); }); },
};

const clean = ({ _dirty, seq, ...e }) => e;
const ATT_ID = /^[A-Za-z0-9_-]{8,64}$/;

// Speicher-Schnittstelle: zwei Umsetzungen mit denselben Funktionen.
const IdbStore = {
  kind: 'browser',
  async init() {
    await DB.open();
    try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
  },
  loadEntries: () => DB.all('entries'),
  putEntry: e => DB.put('entries', clean(e)),
  putEntries: list => DB.putMany('entries', list.map(clean)),
  async getAttachment(id) { const a = await DB.get('attachments', id); return a?.blob ? { blob: a.blob, type: a.type || a.blob.type } : null; },
  putAttachment: (id, blob, type) => DB.put('attachments', { id, blob, type }),
  listAttachmentIds: () => DB.keys('attachments'),
  getMeta: k => DB.get('meta', k),
  setMeta: (k, v) => DB.put('meta', v, k),
  flush: async () => {},
};

// Desktop: alles als Dateien im Ordner „daten“ neben dem Programm – gleiches Format wie der frühere Server
// (entries.json + attachments/<id> + attachments/<id>.type). So lässt sich der alte Datenordner direkt übernehmen.
const FileStore = {
  kind: 'desktop',
  dir: '', data: { seq: 0, entries: {} }, meta: {}, timer: null, writing: Promise.resolve(), broken: false,
  get fs() { return Neutralino.filesystem; },
  async exists(p) { try { await this.fs.getStats(p); return true; } catch { return false; } },
  async init() {
    this.dir = String(window.NL_PATH || '.').replace(/[\\/]+$/, '') + '/daten';
    for (const d of [this.dir, this.dir + '/attachments', this.dir + '/backups']) if (!(await this.exists(d))) await this.fs.createDirectory(d);
    const file = this.dir + '/entries.json';
    if (await this.exists(file)) {
      try { this.data = JSON.parse(await this.fs.readFile(file)); this.data.entries ||= {}; }
      catch (e) { this.broken = true; throw new Error('daten/entries.json ist beschädigt und wird nicht überschrieben. Bitte aus daten/backups wiederherstellen. (' + (e.message || e) + ')'); }
      await this.dailyBackup(file);
    }
    const mfile = this.dir + '/einstellungen.json';
    if (await this.exists(mfile)) { try { this.meta = JSON.parse(await this.fs.readFile(mfile)); } catch { this.meta = {}; } }
  },
  async dailyBackup(file) {
    try {
      const name = 'entries-' + today() + '.json', target = this.dir + '/backups/' + name;
      if (!(await this.exists(target))) await this.fs.writeFile(target, await this.fs.readFile(file));
      const list = (await this.fs.readDirectory(this.dir + '/backups')).map(x => x.entry).filter(n => /^entries-.*\.json$/.test(n)).sort();
      for (const n of list.slice(0, Math.max(0, list.length - 14))) await this.fs.remove(this.dir + '/backups/' + n);
    } catch (e) { console.warn('Backup fehlgeschlagen', e); }
  },
  async loadEntries() { return Object.values(this.data.entries); },
  async putEntry(e) { this.data.entries[e.id] = clean(e); this.schedule(); },
  async putEntries(list) { for (const e of list) this.data.entries[e.id] = clean(e); this.schedule(); },
  schedule() { clearTimeout(this.timer); this.timer = setTimeout(() => this.write(), 300); },
  write() {
    clearTimeout(this.timer); this.timer = null;
    if (this.broken) return this.writing;
    const json = JSON.stringify(this.data), file = this.dir + '/entries.json', tmp = file + '.tmp';
    this.writing = this.writing.then(async () => {
      await this.fs.writeFile(tmp, json);
      try { await this.fs.move(tmp, file); } catch { await this.fs.writeFile(file, json); await this.fs.remove(tmp).catch(() => {}); }
    }).catch(e => { console.error(e); toast('Speichern fehlgeschlagen: ' + (e.message || e), 6000); });
    return this.writing;
  },
  async flush() { if (this.timer) this.write(); await this.writing; },
  async getAttachment(id) {
    if (!ATT_ID.test(id)) return null;
    const p = this.dir + '/attachments/' + id;
    try {
      const buf = await this.fs.readBinaryFile(p);
      let type = 'image/jpeg'; try { type = (await this.fs.readFile(p + '.type')).trim() || type; } catch {}
      return { blob: new Blob([buf], { type }), type };
    } catch { return null; }
  },
  async putAttachment(id, blob, type) {
    if (!ATT_ID.test(id)) throw new Error('Ungültige Foto-ID');
    const p = this.dir + '/attachments/' + id;
    await this.fs.writeBinaryFile(p, await blob.arrayBuffer());
    await this.fs.writeFile(p + '.type', type || blob.type || 'image/jpeg');
  },
  async listAttachmentIds() { return (await this.fs.readDirectory(this.dir + '/attachments')).map(x => x.entry).filter(n => ATT_ID.test(n)); },
  async getMeta(k) { return this.meta[k]; },
  async setMeta(k, v) { this.meta[k] = v; await this.fs.writeFile(this.dir + '/einstellungen.json', JSON.stringify(this.meta, null, 1)); },
};

let Store = IdbStore;

// ---------------- Einstellungen ----------------
// Liegen im Speicher der App (Browser: IndexedDB, Desktop: daten/einstellungen.json) – nie auf einem Server.
let CFG = {};
const DEFAULT_MODELS = { claude: 'claude-sonnet-5-5', claudeFast: 'claude-haiku-5-5', gemini: 'gemini-flash-latest', geminiFast: 'gemini-flash-latest' };
const settings = {
  get provider() { return CFG.provider || (CFG.anthropicKey ? 'claude' : CFG.geminiKey ? 'gemini' : 'claude'); },
  model(p, fast) { const k = p + (fast ? 'Fast' : ''); return (CFG.models || {})[k] || DEFAULT_MODELS[k]; },
  async save(patch) { Object.assign(CFG, patch); await Store.setMeta('settings', CFG); },
};

// Arbeitsstand im Speicher
let entries = new Map(); // id -> entry (inkl. gelöschter Tombstones)
const visible = () => [...entries.values()].filter(e => !e.deleted);

async function saveEntry(e) {
  e.updatedAt = Math.max(Date.now(), (e.updatedAt || 0) + 1);
  delete e._dirty;
  entries.set(e.id, e);
  await Store.putEntry(e);
  updateBadge();
}

// ---------------- Statusanzeige: Datensicherung ----------------
function setBadge(text, warn = false) { const el = $('#syncState'); el.textContent = text; el.classList.toggle('err', warn); }
async function updateBadge() {
  if (DESKTOP) return setBadge('📁 portabel');
  if (!entries.size) return setBadge('');
  const last = (await Store.getMeta('lastBackup')) || 0;
  const changed = [...entries.values()].some(e => (e.updatedAt || 0) > last);
  const days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  if (!changed) setBadge('💾 gesichert');
  else if (!last || days >= 14) setBadge('💾 Sicherung fällig', true);
  else setBadge(days === 0 ? '💾 heute gesichert' : `💾 vor ${days} T. gesichert`);
}

// ---------------- Dateien speichern ----------------
async function saveFile(name, blob) {
  if (DESKTOP) {
    let def = name;
    try { def = (await Neutralino.os.getPath('documents')).replace(/[\\/]+$/, '') + '/' + name; } catch {}
    const ext = name.split('.').pop();
    const path = await Neutralino.os.showSaveDialog('Speichern unter', { defaultPath: def, filters: [{ name: ext.toUpperCase(), extensions: [ext] }, { name: 'Alle Dateien', extensions: ['*'] }] });
    if (!path) return 'aborted';
    await Neutralino.filesystem.writeBinaryFile(path, await blob.arrayBuffer());
    toast('Gespeichert: ' + path, 4000);
    return 'downloaded';
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return 'downloaded';
}

// ---------------- ZIP (für die Komplettsicherung mit Fotos) ----------------
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
// Ohne Komprimierung (Fotos sind ohnehin komprimiert) – schnell und ohne Bibliothek.
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name), data = f.data, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(h, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c, name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
// Liest eigene Sicherungen und normale ZIP-Dateien (z. B. den gepackten Datenordner der Synology).
async function readZip(blob) {
  const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
  const buf = new Uint8Array(await blob.arrayBuffer()), v = new DataView(buf.buffer), dec = new TextDecoder();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Keine gültige ZIP-Datei');
  const n = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true);
  const out = new Map();
  for (let i = 0; i < n; i++) {
    if (p + 46 > buf.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP-Datei ist beschädigt');
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true), nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), lho = v.getUint32(p + 42, true);
    if (p + 46 + nlen > buf.length) throw new Error('ZIP-Datei ist beschädigt');
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nlen)).replace(/\\/g, '/');
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    if (lho + 30 > buf.length || v.getUint32(lho, true) !== 0x04034b50) throw new Error('ZIP-Datei ist beschädigt');
    const start = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true);
    if (start + csize > buf.length) throw new Error('ZIP-Datei ist beschädigt');
    if (usize > MAX_ENTRY_BYTES || csize > MAX_ENTRY_BYTES) throw new Error('ZIP-Eintrag zu groß: ' + name);
    const raw = buf.subarray(start, start + csize);
    out.set(name, async () => {
      if (method === 0) return raw;
      if (method === 8) {
        const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        const chunks = []; let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_ENTRY_BYTES) { await reader.cancel(); throw new Error('ZIP-Eintrag zu groß: ' + name); }
          chunks.push(value);
        }
        const merged = new Uint8Array(total); let off = 0;
        for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
        return merged;
      }
      throw new Error('Nicht unterstützte Komprimierung in ' + name);
    });
  }
  return out;
}

// ---------------- Sicherung & Wiederherstellung ----------------
async function exportBackup() {
  const enc = new TextEncoder();
  const all = [...entries.values()].map(clean);
  const files = [{ name: 'entries.json', data: enc.encode(JSON.stringify({ seq: 0, entries: Object.fromEntries(all.map(e => [e.id, e])) })) }];
  const ids = new Set(all.filter(e => !e.deleted).flatMap(e => e.attachments || []));
  let photos = 0, missing = 0;
  for (const id of ids) {
    const a = await Store.getAttachment(id);
    if (!a) { missing++; continue; }
    files.push({ name: 'attachments/' + id, data: new Uint8Array(await a.blob.arrayBuffer()) }, { name: 'attachments/' + id + '.type', data: enc.encode(a.type || 'image/jpeg') });
    photos++;
  }
  const res = await saveFile(`tagebuch-sicherung-${today()}.zip`, makeZip(files));
  if (res !== 'aborted') { await Store.setMeta('lastBackup', Date.now()); updateBadge(); }
  return { res, entries: all.filter(e => !e.deleted).length, photos, missing };
}
function entriesFromJson(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.entries)) return data.entries;
  if (data?.entries && typeof data.entries === 'object') return Object.values(data.entries); // Server-Format
  return [];
}
async function importFiles(files) {
  const list = [], atts = new Map(); // id -> { get, typeGet }
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || /zip/.test(f.type)) {
      const z = await readZip(f), names = [...z.keys()];
      const ej = names.filter(n => /(^|\/)entries\.json$/.test(n) && !/(^|\/)backups\//.test(n)).sort((a, b) => a.length - b.length)[0];
      if (ej) list.push(...entriesFromJson(JSON.parse(new TextDecoder().decode(await z.get(ej)()))));
      for (const n of names) {
        const m = n.match(/(?:^|\/)attachments\/([A-Za-z0-9_-]{8,64})(\.type)?$/); if (!m) continue;
        const a = atts.get(m[1]) || {}; if (m[2]) a.typeGet = z.get(n); else a.get = z.get(n); atts.set(m[1], a);
      }
    } else {
      list.push(...entriesFromJson(JSON.parse(await f.text())));
    }
  }
  const changed = [];
  for (const raw of list) {
    if (!raw || !raw.id || !raw.date) continue;
    const cur = entries.get(raw.id);
    if (cur && (cur.updatedAt || 0) >= (raw.updatedAt || 0)) continue;
    const e = clean({ ...blankEntry(), ...raw }); e.updatedAt = raw.updatedAt || Date.now();
    entries.set(e.id, e); changed.push(e);
  }
  if (changed.length) await Store.putEntries(changed);
  const have = new Set(await Store.listAttachmentIds()); let photos = 0;
  for (const [id, a] of atts) {
    if (!a.get || have.has(id)) continue;
    const rawType = a.typeGet ? new TextDecoder().decode(await a.typeGet()).trim().toLowerCase() : 'image/jpeg';
    const type = /^image\/(jpeg|png|webp|gif|avif|heic|heif)$/.test(rawType) ? rawType : 'image/jpeg';
    await Store.putAttachment(id, new Blob([await a.get()], { type }), type); photos++;
  }
  await Store.flush();
  urlCache.clear();
  return { entries: changed.filter(e => !e.deleted).length, photos };
}

// ---------------- Anhänge ----------------
const urlCache = new Map();
async function attachmentUrl(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const a = await Store.getAttachment(id);
  if (!a) return null;
  const u = URL.createObjectURL(a.blob); urlCache.set(id, u); return u;
}

async function compressImage(file, max = 1600, q = 0.82) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  } catch { return file; }
}
async function hydrateImages(root) {
  for (const img of $$('img[data-att]', root)) {
    const u = await attachmentUrl(img.dataset.att);
    if (u) img.src = u; else img.alt = 'Foto nicht vorhanden';
  }
}
// ---------------- EXIF (GPS + Aufnahmezeit) ----------------
// Muss VOR dem Komprimieren gelesen werden – das Canvas entfernt alle Metadaten.
async function readExif(file) {
  try {
    const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null; // nur JPEG
    let o = 2;
    while (o < v.byteLength - 10) {
      const marker = v.getUint16(o), len = v.getUint16(o + 2);
      if ((marker & 0xFF00) !== 0xFF00) break;
      if (marker === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return parseTiff(v, o + 10);
      o += 2 + len;
    }
  } catch {}
  return null;
}
function parseTiff(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
  const ifd = off => { const p = t + off, n = u16(p), m = {}; for (let i = 0; i < n; i++) { const e = p + 2 + i * 12; m[u16(e)] = { count: u32(e + 4), at: e + 8 }; } return m; };
  const rat = p => u32(p) / u32(p + 4);
  const out = {};
  const ifd0 = ifd(u32(t + 4));
  if (ifd0[0x8769]) {
    const d = ifd(u32(ifd0[0x8769].at))[0x9003]; // DateTimeOriginal
    if (d) { const p = t + u32(d.at); let s = ''; for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(p + i)); if (/^\d{4}:\d\d:\d\d \d\d:\d\d/.test(s)) out.taken = s.replace(/^(\d{4}):(\d\d):(\d\d) /, '$1-$2-$3T'); }
  }
  if (ifd0[0x8825]) {
    const g = ifd(u32(ifd0[0x8825].at));
    const coord = (tag, ref) => {
      if (!g[tag]) return null; const p = t + u32(g[tag].at);
      const val = rat(p) + rat(p + 8) / 60 + rat(p + 16) / 3600;
      const r = g[ref] ? String.fromCharCode(v.getUint8(g[ref].at)) : '';
      return r === 'S' || r === 'W' ? -val : val;
    };
    const lat = coord(2, 1), lon = coord(4, 3);
    if (Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0)) { out.lat = +lat.toFixed(6); out.lon = +lon.toFixed(6); out.src = 'exif'; }
  }
  return Object.keys(out).length ? out : null;
}
const hasLoc = m => m && Number.isFinite(m.lat) && Number.isFinite(m.lon);
const photoPoints = e => (e.attachments || []).map((a, i) => ({ id: a, n: i + 1, ...(e.photoMeta || {})[a] })).filter(hasLoc);

// ---------------- Karten (OpenStreetMap-Kacheln) ----------------
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
function mapHtml(points, W = 640, H = 300) {
  if (!points.length) return '';
  const proj = (lat, lon, z) => { const s = 256 * 2 ** z, sl = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * s, (0.5 - Math.log((1 + sl) / (1 - sl)) / (4 * Math.PI)) * s]; };
  let z = 16, xs, ys;
  for (; z > 1; z--) {
    const p = points.map(q => proj(q.lat, q.lon, z)); xs = p.map(q => q[0]); ys = p.map(q => q[1]);
    if (Math.max(...xs) - Math.min(...xs) < W - 70 && Math.max(...ys) - Math.min(...ys) < H - 70) break;
  }
  if (points.length === 1) z = Math.min(z, 14);
  const pr = points.map(q => proj(q.lat, q.lon, z)); xs = pr.map(q => q[0]); ys = pr.map(q => q[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const left = cx - W / 2, top = cy - H / 2, n = 2 ** z;
  const pctX = x => ((x - left) / W * 100).toFixed(3) + '%', pctY = y => ((y - top) / H * 100).toFixed(3) + '%';
  let tiles = '';
  for (let ty = Math.floor(top / 256); ty <= Math.floor((top + H) / 256); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(left / 256); tx <= Math.floor((left + W) / 256); tx++) {
      const src = TILE_URL.replace('{z}', z).replace('{x}', ((tx % n) + n) % n).replace('{y}', ty);
      tiles += `<img class="tile" src="${src}" alt="" style="left:${pctX(tx * 256)};top:${pctY(ty * 256)};width:${(256 / W * 100).toFixed(3)}%;height:${(256 / H * 100).toFixed(3)}%">`;
    }
  }
  const pins = points.map((q, i) => `<span class="pin" style="left:${pctX(pr[i][0])};top:${pctY(pr[i][1])}" title="${esc(q.label || '')}">${esc(q.n ?? i + 1)}</span>`).join('');
  return `<div class="map" style="aspect-ratio:${W}/${H}">${tiles}${pins}<span class="attr">© OpenStreetMap-Mitwirkende</span></div>`;
}

// Fotoort manuell setzen (Fallback, z. B. wenn Android die GPS-Daten entfernt)
function locationDialog(current) {
  return new Promise(resolve => {
    const d = document.createElement('dialog'); d.className = 'locdlg';
    d.innerHTML = `
      <h3 style="margin-top:0">Fotoort</h3>
      ${hasLoc(current) ? `<p class="small muted">Aktuell: ${esc(current.label || current.lat.toFixed(5) + ', ' + current.lon.toFixed(5))}${current.src === 'exif' ? ' (aus Foto)' : ''}</p>` : '<p class="small muted">Dieses Foto hat keine Ortsangabe.</p>'}
      <button class="btn" id="lGps" style="width:100%">📍 Aktuellen Standort verwenden</button>
      <div class="row" style="margin-top:10px"><input type="text" id="lQ" class="grow" placeholder="Ort suchen, z. B. Feldberg"><button class="btn" id="lS">Suchen</button></div>
      <div id="lRes" class="stack" style="margin-top:8px"></div>
      <div class="row" style="margin-top:14px">${hasLoc(current) ? '<button class="btn danger" id="lDel">Ort entfernen</button>' : ''}<span class="grow"></span><button class="btn" id="lX">Abbrechen</button></div>`;
    document.body.appendChild(d); d.showModal();
    const done = v => { d.close(); d.remove(); resolve(v); };
    $('#lX', d).onclick = () => done(undefined);
    if ($('#lDel', d)) $('#lDel', d).onclick = () => done(null);
    $('#lGps', d).onclick = () => {
      if (!navigator.geolocation) return toast('Standort nicht verfügbar');
      $('#lGps', d).textContent = 'Standort wird ermittelt …';
      navigator.geolocation.getCurrentPosition(
        p => done({ lat: +p.coords.latitude.toFixed(6), lon: +p.coords.longitude.toFixed(6), src: 'gps' }),
        err => { $('#lGps', d).textContent = '📍 Aktuellen Standort verwenden'; toast('Standort: ' + err.message); },
        { enableHighAccuracy: true, timeout: 15000 });
    };
    const search = async () => {
      const q = $('#lQ', d).value.trim(); if (!q) return;
      $('#lRes', d).innerHTML = '<span class="muted small">Suche …</span>';
      try {
        const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=de&q=' + encodeURIComponent(q));
        const list = await r.json();
        $('#lRes', d).innerHTML = list.length ? list.map((x, i) => `<button class="btn" data-i="${i}" style="width:100%;text-align:left;white-space:normal">${esc(x.display_name)}</button>`).join('') : '<span class="muted small">Nichts gefunden</span>';
        $('#lRes', d).onclick = ev => { const b = ev.target.closest('[data-i]'); if (!b) return; const x = list[+b.dataset.i];
          done({ lat: +(+x.lat).toFixed(6), lon: +(+x.lon).toFixed(6), src: 'search', label: x.display_name.split(',').slice(0, 2).join(',') }); };
      } catch { $('#lRes', d).innerHTML = '<span class="muted small">Ortssuche braucht eine Internetverbindung</span>'; }
    };
    $('#lS', d).onclick = search;
    $('#lQ', d).onkeydown = ev => { if (ev.key === 'Enter') search(); };
  });
}

function lightbox(src) {
  const d = document.createElement('div'); d.className = 'lightbox'; d.innerHTML = `<img src="${src}" alt="">`;
  d.onclick = () => d.remove(); document.body.appendChild(d);
}

// ---------------- KI (direkt aus der App an Claude bzw. Gemini) ----------------
// Die API-Keys liegen nur auf diesem Gerät. Texte gehen direkt an den gewählten Anbieter, nicht über einen eigenen Server.
const PRICES = { // USD pro 1 Mio. Token – nur für die Verbrauchsschätzung
  'claude-sonnet-5-5': { in: 2, out: 10, cw: 2.5, cr: 0.10 },
  'claude-haiku-5-5': { in: 0.10, out: 0.50, cw: 0.125, cr: 0.01 },
  'claude-opus-5-5': { in: 4, out: 20, cw: 5, cr: 0.20 },
};
const MAX_CONTEXT_CHARS = 300000;
const FAST_TASKS = new Set(['structure', 'interview', 'compose']);

async function trackUsage(model, task, u) {
  const usage = (await Store.getMeta('usage')) || {};
  const month = new Date().toISOString().slice(0, 7);
  const m = (usage[month] ||= {});
  const k = (m[model] ||= { calls: 0, in: 0, out: 0, cw: 0, cr: 0, tasks: {} });
  k.calls++; k.in += u.in || 0; k.out += u.out || 0; k.cw += u.cw || 0; k.cr += u.cr || 0;
  k.tasks[task] = (k.tasks[task] || 0) + 1;
  for (const old of Object.keys(usage).sort().slice(0, -12)) delete usage[old];
  await Store.setMeta('usage', usage);
}
async function aiFetch(url, init, label) {
  if (!navigator.onLine) throw new Error('Keine Internetverbindung. Der Weg „Für KI-App“ geht trotzdem.');
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 180000);
  let r;
  try { r = await fetch(url, { ...init, signal: ctrl.signal }); }
  catch (e) { throw new Error(e.name === 'AbortError' ? label + ' antwortet nicht' : label + ' nicht erreichbar'); }
  finally { clearTimeout(t); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(label + ': ' + (data.error?.message || r.status));
  return data;
}
const sysParts = system => typeof system === 'string' ? [{ text: system }] : system;
async function callClaude(model, task, system, messages) {
  if (!CFG.anthropicKey) throw new Error('Kein Claude-API-Key eingetragen (⚙︎ Einstellungen)');
  const data = await aiFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': CFG.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model, max_tokens: 4096, messages,
      system: sysParts(system).filter(p => p.text).map(p => p.cache ? { type: 'text', text: p.text, cache_control: { type: 'ephemeral' } } : { type: 'text', text: p.text }) }),
  }, 'Claude-API');
  const u = data.usage || {};
  trackUsage(model, task, { in: u.input_tokens, out: u.output_tokens, cw: u.cache_creation_input_tokens, cr: u.cache_read_input_tokens }).catch(() => {});
  return (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
}
async function callGemini(model, task, system, messages, json) {
  if (!CFG.geminiKey) throw new Error('Kein Gemini-API-Key eingetragen (⚙︎ Einstellungen)');
  const data = await aiFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': CFG.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: sysParts(system).map(p => p.text).join('\n\n') }] },
      contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: json ? { responseMimeType: 'application/json' } : {},
    }),
  }, 'Gemini-API');
  const u = data.usageMetadata || {};
  trackUsage(model, task, { in: (u.promptTokenCount || 0) - (u.cachedContentTokenCount || 0), cr: u.cachedContentTokenCount, out: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) }).catch(() => {});
  return (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
}
function llm(task, system, messages, json = false) {
  const p = settings.provider, fast = FAST_TASKS.has(task);
  return p === 'gemini' ? callGemini(settings.model('gemini', fast), task, system, messages, json)
    : callClaude(settings.model('claude', fast), task, system, messages, json);
}
function vocabulary() {
  const v = { tags: {}, people: {}, places: {}, activities: {}, categories: {} };
  for (const e of visible()) for (const k of Object.keys(v)) for (const x of e[k] || []) v[k][x] = (v[k][x] || 0) + 1;
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 150).map(x => x[0]);
  return Object.fromEntries(Object.entries(v).map(([k, o]) => [k, top(o)]));
}
function contextEntries({ from, to } = {}) {
  let list = visible().filter(e => e.kind !== 'review');
  if (from) list = list.filter(e => e.date >= from);
  if (to) list = list.filter(e => e.date <= to);
  list.sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))); // neueste zuerst
  const parts = []; let len = 0, truncated = false;
  for (const e of list) {
    const t = entryText(e);
    if (len + t.length > MAX_CONTEXT_CHARS) { truncated = true; break; }
    parts.push(t); len += t.length;
  }
  return { text: parts.reverse().join('\n\n'), count: parts.length, total: list.length, truncated };
}
const STRUCTURE_SCHEMA = `{
  "title": "kurzer, treffender Titel (max. 60 Zeichen)",
  "text": "der Tagebuchtext",
  "summary": "1–2 Sätze Zusammenfassung",
  "mood": 1-5 oder null (1 = sehr schlecht, 5 = sehr gut),
  "energy": 1-5 oder null,
  "tags": ["..."],
  "people": ["Namen von Personen"],
  "places": ["Orte"],
  "activities": ["Aktivitäten"],
  "categories": ["Oberkategorien wie Arbeit, Familie, Gesundheit, Sport, Reise, Freizeit, Finanzen, Lernen"]
}`;
function structureSystem(vocab, day) {
  return `Du bist ein Assistent für ein persönliches Tagebuch (Sprache: Deutsch). Heute ist ${day}.
Antworte ausschließlich mit einem JSON-Objekt in diesem Format:
${STRUCTURE_SCHEMA}
Regeln:
- Erfinde nichts. Personen, Orte und Aktivitäten nur, wenn sie im Text vorkommen.
- Stimmung/Energie nur einschätzen, wenn der Text Hinweise enthält, sonst null.
- Tags: 2–6 kurze, kleingeschriebene Schlagwörter. Verwende bevorzugt bereits vorhandene Werte, wenn sie passen.
- Vorhandene Tags: ${vocab.tags.join(', ') || '(noch keine)'}
- Vorhandene Personen: ${vocab.people.join(', ') || '(noch keine)'}
- Vorhandene Orte: ${vocab.places.join(', ') || '(noch keine)'}
- Vorhandene Aktivitäten: ${vocab.activities.join(', ') || '(noch keine)'}
- Vorhandene Kategorien: ${vocab.categories.join(', ') || '(noch keine)'}`;
}
async function ai(task, body) {
  const day = today(), vocab = vocabulary();
  if (task === 'structure') {
    const sys = structureSystem(vocab, day) + `
- "text": Übernimm den Text des Nutzers. Korrigiere nur offensichtliche Tipp- und Diktierfehler und setze Absätze; Inhalt und Ton bleiben unverändert, Ich-Form bleibt.`;
    const out = await llm('structure', sys, [{ role: 'user', content: `Datum des Eintrags: ${body.date || day}\n\nText:\n${body.text || ''}` }], true);
    return { result: parseAiJson(out) };
  }
  if (task === 'interview') {
    const sys = `Du führst ein kurzes, warmherziges Abend-Interview für ein persönliches Tagebuch (Deutsch, duzen).
Stelle immer nur EINE kurze, offene Frage pro Antwort. Knüpfe an das Gesagte an, frage nach Erlebnissen, Personen, Gefühlen, Gelerntem, Dankbarkeit.
Nach etwa 5–7 Fragen schlage vor, den Eintrag zu erstellen. Keine Ratschläge, keine langen Kommentare.`;
    const msgs = (body.messages || []).filter(m => m.content);
    if (!msgs.length || msgs[0].role !== 'user') msgs.unshift({ role: 'user', content: 'Hallo, lass uns meinen Tag festhalten.' });
    return { result: await llm('interview', sys, msgs) };
  }
  if (task === 'compose') {
    const transcript = (body.messages || []).map(m => (m.role === 'user' ? 'Ich: ' : 'Interviewer: ') + m.content).join('\n');
    const sys = structureSystem(vocab, day) + `
- "text": Schreibe aus den Antworten des Nutzers einen zusammenhängenden Tagebucheintrag in der Ich-Form, im natürlichen Ton des Nutzers. Nur Fakten aus den Antworten verwenden, die Fragen nicht wiedergeben.`;
    const out = await llm('compose', sys, [{ role: 'user', content: `Datum: ${body.date || day}\n\nInterview:\n${transcript}` }], true);
    return { result: parseAiJson(out) };
  }
  if (task === 'review') {
    const ctx = contextEntries({ from: body.from, to: body.to });
    if (!ctx.count) return { result: 'Für diesen Zeitraum gibt es noch keine Einträge.' };
    const sys = `Du erstellst Rückblicke für ein persönliches Tagebuch (Deutsch, duzen, Markdown).
Struktur: **Überblick** (3–4 Sätze), **Höhepunkte**, **Herausforderungen**, **Menschen**, **Stimmung & Energie** (Verlauf, sofern Werte vorhanden), **Muster & Beobachtungen**, **Eine Frage zum Nachdenken**.
Bleibe bei den Fakten aus den Einträgen und nenne bei Aussagen das Datum. Keine Diagnosen, keine Belehrungen.`;
    const out = await llm('review', sys, [{ role: 'user', content: `Zeitraum: ${body.from} bis ${body.to}${body.focus ? '\nSchwerpunkt: ' + body.focus : ''}\n\nEinträge:\n${ctx.text}` }]);
    return { result: out, used: ctx.count, truncated: ctx.truncated };
  }
  if (task === 'ask') {
    const ctx = contextEntries({ from: body.from, to: body.to });
    if (!ctx.count) return { result: 'Es sind noch keine Einträge vorhanden.' };
    // Das Tagebuch steht als eigener, gecachter Block im System-Prompt: Nachfragen innerhalb von 5 Minuten sind bei Claude deutlich günstiger.
    const sys = [
      { text: `Du beantwortest Fragen zu einem persönlichen Tagebuch (Deutsch, duzen, Markdown). Heute ist ${day}.
Antworte nur auf Basis der Einträge und nenne die Daten der relevanten Einträge. Wenn die Einträge die Antwort nicht hergeben, sag das ehrlich.
${ctx.truncated ? `Hinweis: Aus Platzgründen liegen nur die neuesten ${ctx.count} von ${ctx.total} Einträgen vor.` : ''}` },
      { text: `Einträge:\n${ctx.text}`, cache: true },
    ];
    const out = await llm('ask', sys, (body.messages || []).filter(m => m.content).slice(-12));
    return { result: out, used: ctx.count, truncated: ctx.truncated };
  }
  throw new Error('Unbekannte Aufgabe');
}

// ---------------- Abo-Weg: Kopieren & Einfügen mit KI-Apps ----------------
const SCHEMA_TEXT = `{
  "title": "kurzer, treffender Titel (max. 60 Zeichen)",
  "text": "der Tagebuchtext",
  "summary": "1–2 Sätze Zusammenfassung",
  "mood": 1-5 oder null,
  "energy": 1-5 oder null,
  "tags": ["..."],
  "people": ["..."],
  "places": ["..."],
  "activities": ["..."],
  "categories": ["..."]
}`;
function vocabText() {
  return FIELDS.map(([k, l]) => `- Vorhandene ${l}: ${allValues(k).slice(0, 80).join(', ') || '(noch keine)'}`).join('\n');
}
const JSON_RULES = () => `Gib das Ergebnis ausschließlich als JSON in einem Codeblock aus, genau in diesem Format:
${SCHEMA_TEXT}
Regeln:
- Erfinde nichts. Personen, Orte und Aktivitäten nur, wenn sie vorkommen.
- Stimmung (mood) und Energie (energy): 1 = sehr schlecht/niedrig, 5 = sehr gut/hoch; null, wenn es keine Hinweise gibt.
- tags: 2–6 kurze, kleingeschriebene Schlagwörter. Verwende bevorzugt vorhandene Werte, wenn sie passen.
- categories: Oberbegriffe wie Arbeit, Familie, Gesundheit, Sport, Reise, Freizeit, Finanzen, Lernen.
${vocabText()}`;
function structurePrompt(text, date) {
  return `Hilf mir, einen Eintrag für mein persönliches Tagebuch zu strukturieren (Deutsch). Datum: ${fmtDate(date)}.
"text": Übernimm meinen Text. Korrigiere nur offensichtliche Tipp- und Diktierfehler und setze Absätze; Inhalt, Ton und Ich-Form bleiben unverändert.
${JSON_RULES()}

Mein Text (zwischen den Linien):
-----
${text}
-----`;
}
function interviewPrompt(date) {
  return `Führe mit mir ein kurzes, warmherziges Abend-Interview für mein persönliches Tagebuch (Deutsch, duzen). Es geht um ${fmtDate(date)}.
Stelle immer nur EINE kurze, offene Frage pro Nachricht und knüpfe an meine Antworten an (Erlebnisse, Personen, Gefühle, Gelerntes, Dankbarkeit). Keine Ratschläge, keine langen Kommentare.
Nach etwa 5–7 Fragen – oder sobald ich „fertig“ schreibe – schreibe aus meinen Antworten einen zusammenhängenden Tagebucheintrag in der Ich-Form, in meinem Ton und nur mit Fakten aus meinen Antworten.
${JSON_RULES()}

Beginne jetzt mit der ersten Frage.`;
}
function entryText(e) {
  const d = new Date(e.date + 'T12:00:00'), meta = [];
  if (e.mood) meta.push('Stimmung ' + e.mood + '/5');
  if (e.energy) meta.push('Energie ' + e.energy + '/5');
  for (const [k, l] of FIELDS) if (e[k]?.length) meta.push(l + ': ' + e[k].join(', '));
  return `### ${e.date} (${WD_LONG[d.getDay()]})${e.time ? ' ' + e.time : ''} – ${e.title || 'ohne Titel'}\n${meta.join(' | ')}\n\n${e.text}`;
}
function diaryMarkdown(list, from, to, purpose) {
  const head = purpose === 'review'
    ? `Das ist mein persönliches Tagebuch von ${from} bis ${to}. Erstelle daraus einen Rückblick (Deutsch, duzen, Markdown) mit: **Überblick** (3–4 Sätze), **Höhepunkte**, **Herausforderungen**, **Menschen**, **Stimmung & Energie**, **Muster & Beobachtungen**, **Eine Frage zum Nachdenken**. Bleib bei den Fakten aus den Einträgen und nenne bei Aussagen das Datum.`
    : `Das ist mein persönliches Tagebuch${from ? ` von ${from} bis ${to}` : ''}. Beantworte meine Fragen dazu nur auf Basis dieser Einträge (Deutsch, duzen) und nenne die Daten der relevanten Einträge. Wenn die Einträge die Antwort nicht hergeben, sag das ehrlich.`;
  return `# Mein Tagebuch\n\n${head}\n\n---\n\n` + list.map(entryText).join('\n\n---\n\n') + '\n';
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch {}
  ta.remove(); return ok;
}
// Auf dem Handy: Teilen-Menü (direkt an die Claude-/Gemini-/ChatGPT-App). Sonst: kopieren.
async function shareOrCopy(text, title) {
  const mobile = matchMedia('(pointer: coarse)').matches;
  if (mobile && navigator.share) {
    try { await navigator.share({ title, text }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'aborted'; }
  }
  return (await copyText(text)) ? 'copied' : 'failed';
}
async function shareFile(name, content) {
  const file = new File([content], name, { type: 'text/markdown' });
  if (navigator.canShare && matchMedia('(pointer: coarse)').matches) {
    try { if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return 'shared'; } } catch (e) { if (e.name === 'AbortError') return 'aborted'; }
  }
  return saveFile(name, file);
}
function pasteDialog(title, hint) {
  return new Promise(resolve => {
    const d = document.createElement('dialog'); d.className = 'locdlg';
    d.innerHTML = `<h3 style="margin-top:0">${esc(title)}</h3><p class="small muted">${hint}</p>
      <textarea id="pT" rows="8" placeholder="Hier einfügen (lange drücken → Einfügen)"></textarea>
      <div class="row" style="margin-top:12px"><button class="btn" id="pClip">📋 Aus Zwischenablage</button><span class="grow"></span><button class="btn" id="pX">Abbrechen</button><button class="btn primary" id="pOk">Übernehmen</button></div>`;
    document.body.appendChild(d); d.showModal();
    const done = v => { d.close(); d.remove(); resolve(v); };
    $('#pX', d).onclick = () => done(null);
    $('#pOk', d).onclick = () => done($('#pT', d).value);
    $('#pClip', d).onclick = async () => {
      try { $('#pT', d).value = await navigator.clipboard.readText(); }
      catch { toast('Kein Zugriff auf die Zwischenablage – bitte manuell einfügen'); $('#pT', d).focus(); }
    };
  });
}
function parseAiJson(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '');
  const s = t.indexOf('{'), e = t.lastIndexOf('}');
  if (s < 0 || e < s) throw new Error('Kein JSON gefunden – bitte die komplette Antwort mit dem Codeblock kopieren');
  const raw = t.slice(s, e + 1);
  try { return JSON.parse(raw); }
  catch { return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')); } // überzählige Kommas
}
const toScore = v => { const n = parseInt(v, 10); return n >= 1 && n <= 5 ? n : null; };

// ---------------- Spracheingabe ----------------
// Brave stellt die Spracherkennung zwar bereit, sie ist dort aber abgeschaltet (Fehler „network“).
const IS_BRAVE = !!navigator.brave;
const SR = IS_BRAVE ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);
function micButton(target) {
  if (!SR) return '';
  return `<button type="button" class="btn mic" data-mic="${target}" title="Diktieren">🎤</button>`;
}
let activeRec = null;
function bindMics(root) {
  for (const b of $$('[data-mic]', root)) {
    b.onclick = () => {
      if (activeRec) { activeRec.stop(); return; }
      const ta = $(b.dataset.mic, root); const rec = new SR();
      rec.lang = 'de-DE'; rec.continuous = true; rec.interimResults = true;
      const base = ta.value; let finalText = '';
      rec.onresult = ev => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = ev.results[i][0].transcript;
          if (ev.results[i].isFinal) finalText += t.trim() + ' '; else interim += t;
        }
        ta.value = (base ? base.replace(/\s*$/, ' ') : '') + finalText + interim;
        ta.dispatchEvent(new Event('input'));
      };
      rec.onend = () => { activeRec = null; b.classList.remove('rec'); b.textContent = '🎤'; };
      rec.onerror = e => toast(e.error === 'network' || e.error === 'service-not-allowed'
        ? 'Diktieren wird von diesem Browser nicht unterstützt – nutze das Mikrofon der Tastatur.'
        : e.error === 'not-allowed' ? 'Mikrofon-Zugriff wurde verweigert' : 'Diktat: ' + e.error, 5000);
      rec.start(); activeRec = rec; b.classList.add('rec'); b.textContent = '■';
    };
  }
}

// ---------------- Suche & Filter ----------------
const filter = { q: '', from: '', to: '', moodMin: '', tags: [], people: [], places: [], activities: [], categories: [], photos: false, kind: '', sort: 'desc' };
function parseQuery(q) {
  const words = [], tags = [], people = [];
  for (const m of q.matchAll(/"([^"]+)"|(\S+)/g)) {
    const w = (m[1] || m[2]).toLowerCase();
    if (w.startsWith('#') && w.length > 1) tags.push(w.slice(1));
    else if (w.startsWith('@') && w.length > 1) people.push(w.slice(1));
    else words.push(w);
  }
  return { words, tags, people };
}
function haystack(e) {
  if (!e._hay || e._hayAt !== e.updatedAt) {
    Object.defineProperty(e, '_hay', { value: [e.title, e.text, e.summary, ...FIELDS.flatMap(([k]) => e[k] || [])].join(' \n ').toLowerCase(), writable: true, configurable: true, enumerable: false });
    Object.defineProperty(e, '_hayAt', { value: e.updatedAt, writable: true, configurable: true, enumerable: false });
  }
  return e._hay;
}
function applyFilter(list) {
  const pq = parseQuery(filter.q);
  const lc = a => (a || []).map(x => x.toLowerCase());
  const res = list.filter(e => {
    if (filter.from && e.date < filter.from) return false;
    if (filter.to && e.date > filter.to) return false;
    if (filter.moodMin && !(e.mood >= +filter.moodMin)) return false;
    if (filter.photos && !(e.attachments || []).length) return false;
    if (filter.kind && (e.kind || 'entry') !== filter.kind) return false;
    for (const [k] of FIELDS) for (const v of filter[k]) if (!lc(e[k]).includes(v.toLowerCase())) return false;
    for (const t of pq.tags) if (!lc(e.tags).some(x => x.includes(t))) return false;
    for (const p of pq.people) if (!lc(e.people).some(x => x.includes(p))) return false;
    const h = haystack(e);
    return pq.words.every(w => h.includes(w));
  });
  res.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')) * (filter.sort === 'asc' ? 1 : -1));
  return res;
}
function facetCounts(list) {
  const out = {};
  for (const [k] of FIELDS) {
    const m = new Map();
    for (const e of list) for (const v of e[k] || []) m.set(v, (m.get(v) || 0) + 1);
    out[k] = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
  return out;
}
function highlight(text, words) {
  let h = esc(text);
  for (const w of words.filter(w => w.length > 1)) h = h.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;'), 'gi'), m => `<mark>${m}</mark>`);
  return h;
}
function snippet(e, words) {
  const t = e.summary || e.text || '';
  if (!words.length) return t.slice(0, 260);
  const i = t.toLowerCase().indexOf(words[0]);
  if (i < 0) return t.slice(0, 260);
  const s = Math.max(0, i - 80);
  return (s ? '…' : '') + (e.text || '').slice(s, s + 260);
}

// ---------------- Router ----------------
let route = { name: 'list', id: null };
function parseRoute() {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  const map = { '': 'list', neu: 'new', e: 'view', edit: 'edit', interview: 'interview', rueckblick: 'review', fragen: 'ask', tags: 'tags', export: 'export', einstellungen: 'settings' };
  return { name: map[a] || 'list', id: b ? decodeURIComponent(b) : null };
}
function go(hash) { location.hash = hash; }
window.addEventListener('hashchange', () => { route = parseRoute(); render(); window.scrollTo(0, 0); });

function render() {
  if (activeRec) activeRec.stop();
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.r === route.name || (route.name === 'view' && a.dataset.r === 'list')));
  const v = $('#view');
  v.onclick = null;
  const views = { list: viewList, new: viewEditor, edit: viewEditor, view: viewEntry, interview: viewInterview, review: viewReview, ask: viewAsk, tags: viewTags, export: viewExport, settings: viewSettings };
  (views[route.name] || viewList)(v);
}

// ---------------- Ansicht: Liste ----------------
let showFilters = false;
function chipsHtml(e, clickable = true) {
  const parts = [];
  for (const [k] of FIELDS) for (const v of e[k] || [])
    parts.push(clickable ? `<button class="chip t-${k}" data-f="${k}" data-v="${esc(v)}">${esc(v)}</button>` : `<span class="chip t-${k}">${esc(v)}</span>`);
  return parts.length ? `<div class="chips">${parts.join('')}</div>` : '';
}
function addFilter(k, v) { if (!filter[k].includes(v)) filter[k].push(v); }

function viewList(v) {
  const all = visible();
  const list = applyFilter(all);
  const words = parseQuery(filter.q).words;
  const facets = facetCounts(list);
  const active = [];
  for (const [k] of FIELDS) for (const val of filter[k]) active.push(`<button class="chip on t-${k}" data-rm="${k}" data-v="${esc(val)}">${esc(val)} <span class="x">✕</span></button>`);
  if (filter.from || filter.to) active.push(`<button class="chip on" data-rm="date">${esc(filter.from || '…')} – ${esc(filter.to || '…')} <span class="x">✕</span></button>`);
  if (filter.moodMin) active.push(`<button class="chip on" data-rm="mood">Stimmung ≥ ${MOODS[filter.moodMin - 1]} <span class="x">✕</span></button>`);
  if (filter.photos) active.push(`<button class="chip on" data-rm="photos">mit Fotos <span class="x">✕</span></button>`);
  if (filter.kind) active.push(`<button class="chip on" data-rm="kind">${filter.kind === 'review' ? 'Rückblicke' : 'Einträge'} <span class="x">✕</span></button>`);

  let html = `
  <div class="searchbar">
    <input type="search" id="q" placeholder="Suchen … (#tag, @person)" value="${esc(filter.q)}" autocomplete="off">
    <button class="btn" id="tglF" aria-expanded="${showFilters}">Filter${active.length ? ' (' + active.length + ')' : ''}</button>
    <button class="btn" id="toPdf" title="Als PDF exportieren">PDF</button>
  </div>
  ${active.length ? `<div class="active-filters">${active.join('')}<button class="btn ghost small" id="clr">alle löschen</button></div>` : ''}
  <div id="fpanel" class="card" ${showFilters ? '' : 'hidden'} style="margin-bottom:12px">
    <div class="filters">
      <div><label class="f">Von</label><input type="date" id="fFrom" value="${filter.from}"></div>
      <div><label class="f">Bis</label><input type="date" id="fTo" value="${filter.to}"></div>
      <div><label class="f">Stimmung mind.</label><select id="fMood"><option value="">egal</option>${MOODS.map((m, i) => `<option value="${i + 1}" ${+filter.moodMin === i + 1 ? 'selected' : ''}>${m} ${i + 1}</option>`).join('')}</select></div>
      <div><label class="f">Art</label><select id="fKind"><option value="">alle</option><option value="entry" ${filter.kind === 'entry' ? 'selected' : ''}>Einträge</option><option value="review" ${filter.kind === 'review' ? 'selected' : ''}>Rückblicke</option></select></div>
      <div><label class="f">Sortierung</label><select id="fSort"><option value="desc">neueste zuerst</option><option value="asc" ${filter.sort === 'asc' ? 'selected' : ''}>älteste zuerst</option></select></div>
      <div><label class="f">&nbsp;</label><label class="row"><input type="checkbox" id="fPh" ${filter.photos ? 'checked' : ''}> nur mit Fotos</label></div>
    </div>
    ${FIELDS.map(([k, l]) => facets[k].length ? `<label class="f">${l}</label><div class="chips">${facets[k].slice(0, 30).map(([val, n]) => `<button class="chip t-${k} ${filter[k].includes(val) ? 'on' : ''}" data-f="${k}" data-v="${esc(val)}">${esc(val)} <span class="n">${n}</span></button>`).join('')}</div>` : '').join('')}
  </div>`;

  if (!all.length) {
    html += `<div class="empty"><div class="big">📓</div><p>Noch keine Einträge.</p><p><a class="btn primary" href="#/neu">Ersten Eintrag schreiben</a> &nbsp; <a class="btn" href="#/interview">Interview starten</a></p></div>`;
  } else if (!list.length) {
    html += `<div class="empty">Keine Treffer.</div>`;
  } else {
    html += `<p class="muted small">${list.length} von ${all.length} Einträgen</p>`;
    // Nach Tagen gruppieren (Reihenfolge der Tage folgt der gewählten Sortierung)
    const groups = [];
    for (const e of list.slice(0, 400)) {
      const g = groups[groups.length - 1];
      if (g && g.date === e.date) g.items.push(e); else groups.push({ date: e.date, items: [e] });
    }
    let month = '';
    for (const g of groups) {
      const d = new Date(g.date + 'T12:00:00');
      const m = MONTHS[d.getMonth()] + ' ' + d.getFullYear();
      if (m !== month) { html += `<div class="month">${m}</div>`; month = m; }
      const chrono = g.items.slice().sort((x, y) => (x.time || '').localeCompare(y.time || ''));
      const moods = chrono.filter(x => x.mood && x.kind !== 'review').map(x => MOODS[x.mood - 1]);
      const meta = [WD_LONG[d.getDay()]];
      if (g.items.length > 1) meta.push(`${g.items.length} Einträge`);
      if (moods.length > 1) meta.push(`<span title="Stimmungsverlauf">${moods.join(' → ')}</span>`);
      html += `<section class="daygroup">
        <div class="dayhead"><b>${d.getDate()}</b><span>${WD[d.getDay()]}</span></div>
        <div class="dayentries">
          <div class="daymeta">${meta.join(' · ')}</div>`;
      for (const e of g.items) {
        const att = (e.attachments || [])[0];
        html += `<a class="card entry" href="#/e/${encodeURIComponent(e.id)}">
          <div class="grow">
            ${e.time ? `<div class="etime">${esc(e.time)}</div>` : ''}
            <h3>${e.kind === 'review' ? '📊 ' : ''}${highlight(e.title || 'Ohne Titel', words)} ${e.mood ? `<span title="Stimmung">${MOODS[e.mood - 1]}</span>` : ''}</h3>
            <p>${highlight(snippet(e, words), words)}</p>
            ${chipsHtml(e)}
          </div>
          ${att ? `<img class="thumb" data-att="${esc(att)}" alt="">` : ''}
        </a>`;
      }
      html += `</div></section>`;
    }
    if (list.length > 400) html += `<p class="muted small">Nur die ersten 400 Treffer werden angezeigt – Filter verfeinern.</p>`;
  }
  v.innerHTML = html;

  const q = $('#q');
  q.oninput = () => { filter.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { viewList(v); const n = $('#q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
  $('#tglF').onclick = () => { showFilters = !showFilters; viewList(v); };
  $('#toPdf').onclick = () => {
    if (filter.from || filter.to) Object.assign(exportOpt, { period: 'custom', from: filter.from, to: filter.to });
    if (filter.tags.length) Object.assign(exportOpt, { tags: [...filter.tags], tagMode: 'all' });
    go('#/export');
  };
  const rer = () => viewList(v);
  $('#fFrom').onchange = e => { filter.from = e.target.value; rer(); };
  $('#fTo').onchange = e => { filter.to = e.target.value; rer(); };
  $('#fMood').onchange = e => { filter.moodMin = e.target.value; rer(); };
  $('#fKind').onchange = e => { filter.kind = e.target.value; rer(); };
  $('#fSort').onchange = e => { filter.sort = e.target.value; rer(); };
  $('#fPh').onchange = e => { filter.photos = e.target.checked; rer(); };
  if ($('#clr')) $('#clr').onclick = () => { Object.assign(filter, { q: '', from: '', to: '', moodMin: '', photos: false, kind: '' }); FIELDS.forEach(([k]) => filter[k] = []); rer(); };
  v.onclick = ev => {
    const b = ev.target.closest('[data-f],[data-rm]'); if (!b) return;
    ev.preventDefault();
    if (b.dataset.f) { const k = b.dataset.f, val = b.dataset.v; filter[k].includes(val) ? filter[k] = filter[k].filter(x => x !== val) : addFilter(k, val); }
    else { const k = b.dataset.rm; if (k === 'date') filter.from = filter.to = ''; else if (k === 'mood') filter.moodMin = ''; else if (k === 'photos') filter.photos = false; else if (k === 'kind') filter.kind = ''; else filter[k] = filter[k].filter(x => x !== b.dataset.v); }
    rer();
  };
  hydrateImages(v);
}

// ---------------- Ansicht: Eintrag ----------------
function viewEntry(v) {
  const e = entries.get(route.id);
  if (!e || e.deleted) { v.innerHTML = `<div class="empty">Eintrag nicht gefunden. <a href="#/">Zur Übersicht</a></div>`; return; }
  v.innerHTML = `
  <article class="entry-view">
    <div class="row"><a href="#/" class="btn ghost">← Zurück</a><span class="grow"></span><a class="btn" href="#/edit/${encodeURIComponent(e.id)}">✎ Bearbeiten</a></div>
    <p class="meta">${fmtDate(e.date)}${e.time ? ' · ' + esc(e.time) : ''}</p>
    <h1>${esc(e.title || 'Ohne Titel')}</h1>
    ${e.mood || e.energy ? `<div class="scorepair">${e.mood ? `<span>Stimmung ${MOODS[e.mood - 1]} ${e.mood}/5</span>` : ''}${e.energy ? `<span>Energie ${ENERGY[e.energy - 1]} ${e.energy}/5</span>` : ''}</div>` : ''}
    ${chipsHtml(e)}
    ${e.summary && e.kind !== 'review' ? `<div class="summary">${esc(e.summary)}</div>` : ''}
    ${e.kind === 'review' ? `<div class="md body" style="white-space:normal">${md(e.text)}</div>` : `<div class="body">${esc(e.text)}</div>`}
    ${(e.attachments || []).length ? `<h2>Fotos</h2><div class="photos">${e.attachments.map((a, i) => `<div class="ph"><img data-att="${esc(a)}" alt="">${hasLoc((e.photoMeta || {})[a]) ? `<span class="num">${i + 1}</span>` : ''}</div>`).join('')}</div>` : ''}
    ${photoPoints(e).length ? `<h2>Karte</h2>${mapHtml(photoPoints(e))}` : ''}
    <p class="muted small" style="margin-top:24px">Zuletzt geändert: ${new Date(e.updatedAt).toLocaleString('de-DE')}${e._dirty ? ' · noch nicht synchronisiert' : ''}</p>
  </article>`;
  v.onclick = ev => {
    const b = ev.target.closest('[data-f]');
    if (b) { ev.preventDefault(); FIELDS.forEach(([k]) => filter[k] = []); addFilter(b.dataset.f, b.dataset.v); go('#/'); }
    const img = ev.target.closest('.photos img'); if (img && img.src) lightbox(img.src);
  };
  hydrateImages(v);
}

// ---------------- Ansicht: Editor ----------------
let pendingDraft = null; // vom Interview vorbefüllter Entwurf
function blankEntry() {
  return { id: uuid(), date: today(), time: nowTime(), title: '', text: '', summary: '', mood: null, energy: null, kind: 'entry',
    tags: [], people: [], places: [], activities: [], categories: [], attachments: [], photoMeta: {}, createdAt: Date.now(), updatedAt: 0 };
}
function allValues(k) {
  const m = new Map(); for (const e of visible()) for (const v of e[k] || []) m.set(v, (m.get(v) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}

function viewEditor(v) {
  const isNew = route.name === 'new';
  let e;
  if (isNew) {
    e = pendingDraft || JSON.parse(localStorage.getItem('draft') || 'null') || blankEntry();
    pendingDraft = null;
  } else {
    const src = entries.get(route.id);
    if (!src) { v.innerHTML = `<div class="empty">Eintrag nicht gefunden.</div>`; return; }
    e = structuredClone(src); delete e._dirty;
  }
  e.photoMeta = e.photoMeta || {};
  const saveDraft = () => { if (isNew) localStorage.setItem('draft', JSON.stringify(e)); };

  v.innerHTML = `
  <div class="row"><h1 class="grow">${isNew ? 'Neuer Eintrag' : 'Eintrag bearbeiten'}</h1></div>
  <div class="row">
    <div class="grow"><label class="f">Datum</label><input type="date" id="eDate" value="${esc(e.date)}"></div>
    <div style="width:130px"><label class="f">Uhrzeit</label><input type="time" id="eTime" value="${esc(e.time || '')}"></div>
  </div>
  <label class="f">Titel</label><input type="text" id="eTitle" value="${esc(e.title)}" placeholder="wird von der KI vorgeschlagen">
  <label class="f">Was war heute?</label>
  <div class="textwrap"><textarea id="eText" class="entry-text" placeholder="Schreib oder diktiere einfach drauf los …">${esc(e.text)}</textarea>${micButton('#eText')}</div>
  <div class="row" style="margin-top:8px"><button class="btn ai" id="aiStruct">✨ Mit KI strukturieren</button>
    <button class="btn" id="aiCopy" title="Text mit Anleitung an Claude-/Gemini-/ChatGPT-App übergeben">📋 Für KI-App</button>
    <button class="btn" id="aiPaste" title="Antwort der KI-App übernehmen">📥 Antwort einfügen</button></div>
  <p class="muted small" id="aiInfo" style="margin:6px 0 0"></p>
  <label class="f">Stimmung</label><div class="scale" id="sMood">${MOODS.map((m, i) => `<button type="button" data-v="${i + 1}" class="${e.mood === i + 1 ? 'on' : ''}" title="${i + 1}">${m}</button>`).join('')}</div>
  <label class="f">Energie</label><div class="scale" id="sEnergy">${ENERGY.map((m, i) => `<button type="button" data-v="${i + 1}" class="${e.energy === i + 1 ? 'on' : ''}" title="${i + 1}">${m}</button>`).join('')}</div>
  ${FIELDS.map(([k, l]) => `<label class="f">${l}</label><div class="chipinput" data-k="${k}"></div><datalist id="dl-${k}">${allValues(k).slice(0, 200).map(x => `<option value="${esc(x)}">`).join('')}</datalist>`).join('')}
  <label class="f">Kurzfassung</label><input type="text" id="eSummary" value="${esc(e.summary)}" placeholder="optional, 1–2 Sätze">
  <label class="f">Fotos</label>
  <div class="photos" id="photos"></div>
  <p class="muted small" id="photoInfo"></p>
  <input type="file" id="fileIn" accept="image/*" multiple hidden>
  <div class="actions">
    <button class="btn primary" id="save">Speichern</button>
    <button class="btn" id="cancel">Abbrechen</button>
    <span class="grow"></span>
    ${isNew ? '' : '<button class="btn danger" id="del">Löschen</button>'}
  </div>`;

  const ta = $('#eText');
  const autosize = () => { ta.style.height = 'auto'; ta.style.height = Math.max(220, ta.scrollHeight + 4) + 'px'; };
  autosize();
  const bindInput = (sel, key) => { $(sel).oninput = ev => { e[key] = ev.target.value; saveDraft(); if (sel === '#eText') autosize(); }; };
  bindInput('#eDate', 'date'); bindInput('#eTime', 'time'); bindInput('#eTitle', 'title'); bindInput('#eText', 'text'); bindInput('#eSummary', 'summary');
  bindMics(v);

  const bindScale = (sel, key) => {
    $(sel).onclick = ev => { const b = ev.target.closest('button'); if (!b) return; const val = +b.dataset.v; e[key] = e[key] === val ? null : val; $$(sel + ' button').forEach(x => x.classList.toggle('on', +x.dataset.v === e[key])); saveDraft(); };
  };
  bindScale('#sMood', 'mood'); bindScale('#sEnergy', 'energy');

  const renderScales = () => { ['mood', 'energy'].forEach(k => $$(`#s${k[0].toUpperCase() + k.slice(1)} button`).forEach(x => x.classList.toggle('on', +x.dataset.v === e[k]))); };
  const renderChipInputs = () => {
    for (const box of $$('.chipinput', v)) {
      const k = box.dataset.k;
      box.innerHTML = (e[k] || []).map((x, i) => `<span class="chip t-${k}">${esc(x)} <button type="button" class="x" data-i="${i}" style="border:0;background:none;cursor:pointer">✕</button></span>`).join('') +
        `<input type="text" list="dl-${k}" placeholder="hinzufügen …" enterkeyhint="done">`;
      const inp = $('input', box);
      const commit = () => { const val = inp.value.replace(/,$/, '').trim(); if (val && !e[k].includes(val)) { e[k].push(val); saveDraft(); renderChipInputs(); $(`.chipinput[data-k=${k}] input`).focus(); } else inp.value = ''; };
      inp.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ',') { ev.preventDefault(); commit(); } else if (ev.key === 'Backspace' && !inp.value && e[k].length) { e[k].pop(); saveDraft(); renderChipInputs(); $(`.chipinput[data-k=${k}] input`).focus(); } };
      inp.onchange = () => { if (allValues(k).includes(inp.value)) commit(); };
      inp.onblur = () => { if (inp.value.trim()) commit(); };
      box.onclick = ev => { const x = ev.target.closest('[data-i]'); if (x) { e[k].splice(+x.dataset.i, 1); saveDraft(); renderChipInputs(); } else if (ev.target === box) inp.focus(); };
    }
  };
  renderChipInputs();

  const renderPhotos = async () => {
    const box = $('#photos');
    box.innerHTML = e.attachments.map((a, i) => { const m = e.photoMeta[a];
      return `<div class="ph"><img data-att="${esc(a)}" alt=""><button class="del" data-i="${i}" title="Entfernen">✕</button>` +
        `<button class="loc ${hasLoc(m) ? 'on' : ''}" data-loc="${esc(a)}" title="${hasLoc(m) ? 'Ort ändern' : 'Ort setzen'}">${hasLoc(m) ? '📍' : '📍?'}</button></div>`; }).join('') +
      `<label class="add" for="fileIn">＋<br>Foto</label>`;
    const n = e.attachments.length, wl = e.attachments.filter(a => hasLoc(e.photoMeta[a])).length;
    $('#photoInfo').textContent = n ? `${wl} von ${n} Fotos mit Ort · 📍 antippen zum Setzen oder Ändern` : '';
    await hydrateImages(box);
  };
  renderPhotos();
  $('#photos').onclick = async ev => {
    const d = ev.target.closest('.del'); if (d) { const [a] = e.attachments.splice(+d.dataset.i, 1); delete e.photoMeta[a]; saveDraft(); renderPhotos(); return; }
    const l = ev.target.closest('[data-loc]');
    if (l) {
      const a = l.dataset.loc, cur = e.photoMeta[a] || {};
      const r = await locationDialog(cur);
      if (r === undefined) return;
      const { lat, lon, src, label, ...rest } = cur;
      e.photoMeta[a] = r ? { ...rest, ...r } : rest;
      if (!Object.keys(e.photoMeta[a]).length) delete e.photoMeta[a];
      saveDraft(); renderPhotos(); return;
    }
    const img = ev.target.closest('img'); if (img && img.src) lightbox(img.src);
  };
  $('#fileIn').onchange = async ev => {
    let noLoc = 0;
    for (const f of ev.target.files) {
      const meta = await readExif(f);
      const blob = await compressImage(f);
      const id = uuid().replace(/-/g, '');
      await Store.putAttachment(id, blob, blob.type || 'image/jpeg');
      e.attachments.push(id);
      if (meta) e.photoMeta[id] = meta;
      if (!hasLoc(meta)) noLoc++;
    }
    ev.target.value = ''; saveDraft(); renderPhotos();
    if (noLoc) toast(`${noLoc} Foto(s) ohne Ortsangabe – bei Bedarf über 📍 setzen`, 4000);
  };

  const applyAi = r => {
    if (r.text) e.text = String(r.text);
    if (r.title) e.title = String(r.title);
    if (r.summary) e.summary = String(r.summary);
    if (toScore(r.mood)) e.mood = toScore(r.mood);
    if (toScore(r.energy)) e.energy = toScore(r.energy);
    for (const [k] of FIELDS) if (Array.isArray(r[k])) e[k] = [...new Set([...(e[k] || []), ...r[k].map(x => String(x).trim()).filter(Boolean)])];
    $('#eTitle').value = e.title; ta.value = e.text; $('#eSummary').value = e.summary; autosize();
    renderScales(); renderChipInputs(); saveDraft();
    $('#aiInfo').textContent = 'Vorschläge übernommen – bitte prüfen.';
  };
  $('#aiCopy').onclick = async () => {
    if (!e.text.trim()) return toast('Erst etwas schreiben oder diktieren');
    const r = await shareOrCopy(structurePrompt(e.text, e.date), 'Tagebucheintrag strukturieren');
    if (r === 'copied') { $('#aiInfo').textContent = 'Kopiert. In der KI-App einfügen, Antwort kopieren und hier „📥 Antwort einfügen“ tippen.'; toast('In die Zwischenablage kopiert'); }
    else if (r === 'shared') $('#aiInfo').textContent = 'Antwort der KI-App kopieren und hier „📥 Antwort einfügen“ tippen.';
    else if (r === 'failed') toast('Kopieren nicht möglich');
  };
  $('#aiPaste').onclick = async () => {
    const t = await pasteDialog('Antwort der KI-App einfügen', 'Die komplette Antwort mit dem JSON-Codeblock einfügen. Das geht auch für ein Interview, das du in der KI-App geführt hast.');
    if (!t) return;
    try { applyAi(parseAiJson(t)); toast('Übernommen'); }
    catch (err) { toast(err.message, 6000); }
  };
  $('#aiStruct').onclick = async () => {
    if (!e.text.trim()) return toast('Erst etwas schreiben oder diktieren');
    const b = $('#aiStruct'); b.disabled = true; $('#aiInfo').textContent = 'KI denkt nach …';
    try {
      const { result: r } = await ai('structure', { text: e.text, date: e.date });
      applyAi(r);
    } catch (err) { $('#aiInfo').textContent = ''; toast('KI-Fehler: ' + err.message, 5000); }
    finally { b.disabled = false; }
  };

  $('#save').onclick = async () => {
    if (!e.text.trim() && !e.title.trim()) return toast('Der Eintrag ist leer');
    if (!e.title.trim()) e.title = e.text.trim().split(/\n|[.!?]/)[0].slice(0, 60);
    await saveEntry(e);
    if (isNew) localStorage.removeItem('draft');
    toast('Gespeichert'); go('#/e/' + encodeURIComponent(e.id));
  };
  $('#cancel').onclick = () => {
    if (isNew && (e.text || e.title) && !confirm('Entwurf verwerfen?')) return;
    if (isNew) localStorage.removeItem('draft');
    history.length > 1 ? history.back() : go('#/');
  };
  if ($('#del')) $('#del').onclick = async () => {
    if (!confirm('Eintrag wirklich löschen?')) return;
    const src = entries.get(e.id); src.deleted = true; await saveEntry(src); toast('Gelöscht'); go('#/');
  };
}

// ---------------- Ansicht: Interview ----------------
let interview = JSON.parse(sessionStorage.getItem('interview') || 'null') || { date: today(), messages: [] };
const saveInterview = () => sessionStorage.setItem('interview', JSON.stringify(interview));

function chatHtml(msgs) {
  return msgs.map(m => `<div class="msg ${m.role}">${m.role === 'assistant' ? `<div class="md">${md(m.content)}</div>` : esc(m.content)}</div>`).join('');
}
function viewInterview(v) {
  const started = interview.messages.length > 0;
  v.innerHTML = `
  <h1>Interview</h1>
  <p class="muted">Die KI stellt dir Fragen zu deinem Tag. Am Ende wird daraus ein strukturierter Eintrag.</p>
  <details class="card" style="margin-bottom:14px"><summary><b>Ohne API-Kosten in der KI-App führen</b> <span class="muted small">(Claude, Gemini, ChatGPT)</span></summary>
    <ol class="small" style="padding-left:18px;margin:10px 0">
      <li>Anleitung an die KI-App übergeben und dort das Interview führen.</li>
      <li>Am Ende liefert die App einen JSON-Block – die ganze Antwort kopieren.</li>
      <li>Hier „Neuen Eintrag aus Antwort“ tippen und einfügen.</li>
    </ol>
    <div class="row"><button class="btn" id="iAppCopy">📋 Anleitung an KI-App</button><button class="btn" id="iAppPaste">📥 Neuen Eintrag aus Antwort</button></div>
  </details>
  <div class="row" style="margin-bottom:12px"><label class="muted small">Eintrag für</label><input type="date" id="iDate" value="${interview.date}" style="width:auto"></div>
  <div class="chat" id="chat">${chatHtml(interview.messages)}</div>
  ${started ? `
    <div class="composer"><textarea id="iIn" placeholder="Deine Antwort …" rows="2"></textarea>${micButton('#iIn')}<button class="btn primary" id="iSend">➤</button></div>
    <div class="row" style="margin-top:14px"><button class="btn ai" id="iCompose">📝 Eintrag daraus erstellen</button><button class="btn ghost" id="iReset">Neu beginnen</button></div>`
    : `<button class="btn ai" id="iStart">Interview starten</button>`}`;
  $('#iDate').onchange = ev => { interview.date = ev.target.value; saveInterview(); };
  $('#iAppCopy').onclick = async () => {
    const r = await shareOrCopy(interviewPrompt(interview.date), 'Tagebuch-Interview');
    if (r === 'copied') toast('Kopiert – jetzt in der KI-App einfügen', 4000);
    else if (r === 'failed') toast('Kopieren nicht möglich');
  };
  $('#iAppPaste').onclick = async () => {
    const t = await pasteDialog('Ergebnis des Interviews', 'Die letzte Antwort der KI-App mit dem JSON-Codeblock einfügen.');
    if (!t) return;
    try {
      const r = parseAiJson(t);
      const e = blankEntry(); e.date = interview.date;
      Object.assign(e, { title: String(r.title || ''), text: String(r.text || ''), summary: String(r.summary || ''), mood: toScore(r.mood), energy: toScore(r.energy) });
      for (const [k] of FIELDS) e[k] = Array.isArray(r[k]) ? r[k].map(String) : [];
      pendingDraft = e; go('#/neu'); toast('Entwurf erstellt – prüfen und speichern');
    } catch (err) { toast(err.message, 6000); }
  };
  bindMics(v);
  const ask = async () => {
    const chat = $('#chat'); chat.insertAdjacentHTML('beforeend', `<div class="msg assistant typing" id="typing">Einen Moment</div>`);
    try {
      const { result } = await ai('interview', { messages: interview.messages });
      interview.messages.push({ role: 'assistant', content: result }); saveInterview(); viewInterview(v);
      const inp = $('#iIn'); if (inp) inp.focus();
      window.scrollTo(0, document.body.scrollHeight);
    } catch (err) { $('#typing')?.remove(); toast('KI-Fehler: ' + err.message, 5000); }
  };
  if (!started) {
    $('#iStart').onclick = async () => { interview.messages = [{ role: 'user', content: 'Hallo, lass uns meinen Tag festhalten.' }]; await ask(); };
    return;
  }
  const send = async () => {
    const t = $('#iIn').value.trim(); if (!t) return;
    interview.messages.push({ role: 'user', content: t }); saveInterview();
    $('#chat').insertAdjacentHTML('beforeend', `<div class="msg user">${esc(t)}</div>`); $('#iIn').value = '';
    await ask();
  };
  $('#iSend').onclick = send;
  $('#iIn').onkeydown = ev => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) send(); };
  $('#iReset').onclick = () => { if (confirm('Interview verwerfen?')) { interview = { date: today(), messages: [] }; saveInterview(); viewInterview(v); } };
  $('#iCompose').onclick = async () => {
    const b = $('#iCompose'); b.disabled = true; b.textContent = 'Wird geschrieben …';
    try {
      const msgs = interview.messages.slice(1); // Begrüßung weglassen
      const { result: r } = await ai('compose', { messages: msgs, date: interview.date });
      const e = blankEntry(); e.date = interview.date;
      Object.assign(e, { title: r.title || '', text: r.text || '', summary: r.summary || '', mood: Number.isInteger(r.mood) ? r.mood : null, energy: Number.isInteger(r.energy) ? r.energy : null });
      for (const [k] of FIELDS) e[k] = Array.isArray(r[k]) ? r[k].map(String) : [];
      pendingDraft = e; interview = { date: today(), messages: [] }; saveInterview();
      go('#/neu'); toast('Entwurf erstellt – prüfen und speichern');
    } catch (err) { toast('KI-Fehler: ' + err.message, 5000); b.disabled = false; b.textContent = '📝 Eintrag daraus erstellen'; }
  };
}

// ---------------- Ansicht: Rückblick ----------------
function periodRange(p) {
  const d = new Date(); const t = isoDate(d);
  const monday = x => { const y = new Date(x); const wd = (y.getDay() + 6) % 7; y.setDate(y.getDate() - wd); return y; };
  if (p === 'week') return [isoDate(monday(d)), t];
  if (p === 'lastweek') { const m = monday(d); m.setDate(m.getDate() - 7); const s = new Date(m); s.setDate(s.getDate() + 6); return [isoDate(m), isoDate(s)]; }
  if (p === 'month') return [isoDate(new Date(d.getFullYear(), d.getMonth(), 1)), t];
  if (p === 'lastmonth') return [isoDate(new Date(d.getFullYear(), d.getMonth() - 1, 1)), isoDate(new Date(d.getFullYear(), d.getMonth(), 0))];
  if (p === '30') { const s = new Date(d); s.setDate(s.getDate() - 29); return [isoDate(s), t]; }
  if (p === 'year') return [`${d.getFullYear()}-01-01`, t];
  return null;
}
let reviewState = { period: 'month', from: '', to: '', focus: '', result: '' };
function moodChart(list, from, to) {
  const byDay = new Map();
  for (const e of list) if (e.mood) { const a = byDay.get(e.date) || []; a.push(e.mood); byDay.set(e.date, a); }
  const days = []; for (let d = new Date(from + 'T12:00:00'); isoDate(d) <= to; d.setDate(d.getDate() + 1)) days.push(isoDate(d));
  if (days.length > 400 || !byDay.size) return '';
  const W = 600, H = 120, bw = W / days.length;
  const bars = days.map((d, i) => { const a = byDay.get(d); if (!a) return ''; const m = a.reduce((x, y) => x + y, 0) / a.length; const h = (m / 5) * (H - 16);
    return `<rect x="${(i * bw + bw * .15).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${Math.max(1, bw * .7).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="var(--accent)"><title>${d}: ${m.toFixed(1)}</title></rect>`; }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${[1, 3, 5].map(l => `<line x1="0" x2="${W}" y1="${H - (l / 5) * (H - 16)}" y2="${H - (l / 5) * (H - 16)}" stroke="var(--line)" stroke-dasharray="3 3"/>`).join('')}${bars}</svg>`;
}
function viewReview(v) {
  const r = reviewState;
  if (r.period !== 'custom') [r.from, r.to] = periodRange(r.period);
  const list = visible().filter(e => e.kind !== 'review' && e.date >= r.from && e.date <= r.to);
  const moods = list.filter(e => e.mood).map(e => e.mood), en = list.filter(e => e.energy).map(e => e.energy);
  const avg = a => a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '–';
  const f = facetCounts(list);
  const topList = (k, n = 8) => f[k].slice(0, n).map(([x, c]) => `<span class="chip t-${k}">${esc(x)} <span class="n">${c}</span></span>`).join('') || '<span class="muted small">–</span>';
  v.innerHTML = `
  <h1>Rückblick</h1>
  <div class="row">
    <select id="rP" style="width:auto">
      ${[['week', 'Diese Woche'], ['lastweek', 'Letzte Woche'], ['30', 'Letzte 30 Tage'], ['month', 'Dieser Monat'], ['lastmonth', 'Letzter Monat'], ['year', 'Dieses Jahr'], ['custom', 'Eigener Zeitraum']].map(([k, l]) => `<option value="${k}" ${r.period === k ? 'selected' : ''}>${l}</option>`).join('')}
    </select>
    <input type="date" id="rF" value="${r.from}" style="width:auto" ${r.period !== 'custom' ? 'disabled' : ''}>
    <input type="date" id="rT" value="${r.to}" style="width:auto" ${r.period !== 'custom' ? 'disabled' : ''}>
  </div>
  <div class="stats" style="margin-top:14px">
    <div class="card stat"><b>${list.length}</b><span>Einträge</span></div>
    <div class="card stat"><b>${new Set(list.map(e => e.date)).size}</b><span>Tage mit Eintrag</span></div>
    <div class="card stat"><b>${avg(moods)}</b><span>Ø Stimmung</span></div>
    <div class="card stat"><b>${avg(en)}</b><span>Ø Energie</span></div>
  </div>
  ${moodChart(list, r.from, r.to) ? `<h2>Stimmungsverlauf</h2><div class="card">${moodChart(list, r.from, r.to)}</div>` : ''}
  <h2>Häufig</h2>
  <div class="card stack">
    <div><span class="muted small">Tags</span><div class="chips">${topList('tags')}</div></div>
    <div><span class="muted small">Personen</span><div class="chips">${topList('people')}</div></div>
    <div><span class="muted small">Orte</span><div class="chips">${topList('places')}</div></div>
    <div><span class="muted small">Aktivitäten</span><div class="chips">${topList('activities')}</div></div>
  </div>
  <h2>KI-Rückblick</h2>
  <input type="text" id="rFocus" placeholder="Optionaler Schwerpunkt, z. B. „Arbeit“ oder „Schlaf“" value="${esc(r.focus)}">
  <div class="row" style="margin-top:10px"><button class="btn ai" id="rGo" ${list.length ? '' : 'disabled'}>✨ Rückblick erstellen</button>
    <button class="btn" id="rApp" ${list.length ? '' : 'disabled'} title="Zeitraum als Datei an die KI-App übergeben">📤 Für KI-App</button>
    <button class="btn" id="rPaste" title="Rückblick aus der KI-App übernehmen">📥 Einfügen</button></div>
  <p class="muted small" style="margin:6px 0 0">„Für KI-App“ übergibt den Zeitraum als Datei mit Anleitung an Claude, Gemini oder ChatGPT (dein Abo, keine API-Kosten). Den Rückblick dort kopieren und hier einfügen.</p>
  <div id="rOut" style="margin-top:14px">${r.result ? `<div class="card md">${md(r.result)}</div><div class="row" style="margin-top:10px"><button class="btn" id="rSave">Als Eintrag speichern</button></div>` : ''}</div>`;
  const rer = () => viewReview(v);
  $('#rP').onchange = ev => { r.period = ev.target.value; r.result = ''; rer(); };
  $('#rF').onchange = ev => { r.from = ev.target.value; r.result = ''; rer(); };
  $('#rT').onchange = ev => { r.to = ev.target.value; r.result = ''; rer(); };
  $('#rFocus').oninput = ev => { r.focus = ev.target.value; };
  $('#rGo').onclick = async () => {
    const b = $('#rGo'); b.disabled = true; b.textContent = 'Wird erstellt …';
    try {
      const res = await ai('review', { from: r.from, to: r.to, focus: r.focus });
      r.result = res.result + (res.truncated ? '\n\n*Hinweis: Wegen der Länge wurden nur die neuesten Einträge berücksichtigt.*' : '');
      rer();
    } catch (err) { toast('KI-Fehler: ' + err.message, 5000); b.disabled = false; b.textContent = '✨ Rückblick erstellen'; }
  };
  $('#rApp').onclick = async () => {
    const sorted = list.slice().sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    const res = await shareFile(`Tagebuch-Rueckblick_${r.from}_bis_${r.to}.md`, diaryMarkdown(sorted, r.from, r.to, 'review') + (r.focus ? `\nSchwerpunkt des Rückblicks: ${r.focus}\n` : ''));
    if (res === 'downloaded') toast('Datei gespeichert – in der KI-App hochladen', 4000);
  };
  $('#rPaste').onclick = async () => {
    const t = await pasteDialog('Rückblick einfügen', 'Den Rückblick aus der KI-App einfügen. Danach kannst du ihn als Eintrag speichern.');
    if (t && t.trim()) { r.result = t.trim(); rer(); }
  };
  if ($('#rSave')) $('#rSave').onclick = async () => {
    const e = blankEntry();
    Object.assign(e, { kind: 'review', date: r.to, time: '', title: `Rückblick ${fmtDate(r.from).split(', ')[1]} – ${fmtDate(r.to).split(', ')[1]}`, text: r.result, categories: ['Rückblick'] });
    await saveEntry(e); toast('Rückblick gespeichert'); go('#/e/' + encodeURIComponent(e.id));
  };
}

// ---------------- Ansicht: Fragen ----------------
let askMsgs = JSON.parse(sessionStorage.getItem('ask') || '[]');
function viewAsk(v) {
  v.innerHTML = `
  <h1>Fragen an dein Tagebuch</h1>
  <p class="muted">z. B. „Wann war ich zuletzt mit Anna essen?“, „Was hat mich im Herbst gestresst?“, „Wie oft war ich diesen Monat beim Sport?“</p>
  <div class="chat" id="chat">${chatHtml(askMsgs)}</div>
  <div class="composer"><textarea id="aIn" placeholder="Deine Frage …" rows="2"></textarea>${micButton('#aIn')}<button class="btn primary" id="aSend">➤</button></div>
  <details class="card" style="margin-top:16px"><summary><b>Ohne API-Kosten in der KI-App fragen</b></summary>
    <p class="small">Übergibt dein Tagebuch als Datei an Claude, Gemini oder ChatGPT. Tipp: In der Claude-App die Datei in ein <b>Projekt</b> laden, dann steht sie für alle Fragen bereit.</p>
    <div class="row"><select id="aRange" style="width:auto"><option value="all">Ganzes Tagebuch</option><option value="year">Dieses Jahr</option><option value="90">Letzte 90 Tage</option><option value="30">Letzte 30 Tage</option></select><button class="btn" id="aApp">📤 Für KI-App</button></div>
  </details>
  ${askMsgs.length ? '<div class="row" style="margin-top:10px"><button class="btn ghost" id="aReset">Gespräch leeren</button></div>' : ''}`;
  bindMics(v);
  const send = async () => {
    const t = $('#aIn').value.trim(); if (!t) return;
    askMsgs.push({ role: 'user', content: t }); sessionStorage.setItem('ask', JSON.stringify(askMsgs));
    $('#chat').insertAdjacentHTML('beforeend', `<div class="msg user">${esc(t)}</div><div class="msg assistant typing" id="typing">Ich lese nach</div>`);
    $('#aIn').value = ''; window.scrollTo(0, document.body.scrollHeight);
    try {
      const res = await ai('ask', { messages: askMsgs });
      askMsgs.push({ role: 'assistant', content: res.result }); sessionStorage.setItem('ask', JSON.stringify(askMsgs));
      viewAsk(v); window.scrollTo(0, document.body.scrollHeight);
    } catch (err) { askMsgs.pop(); $('#typing')?.remove(); toast('KI-Fehler: ' + err.message, 5000); }
  };
  $('#aSend').onclick = send;
  $('#aApp').onclick = async () => {
    const sel = $('#aRange').value; const t = today(); let from = '';
    if (sel === 'year') from = t.slice(0, 4) + '-01-01';
    else if (sel !== 'all') { const d = new Date(); d.setDate(d.getDate() - (+sel - 1)); from = isoDate(d); }
    const list = visible().filter(e => e.kind !== 'review' && (!from || e.date >= from)).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    if (!list.length) return toast('Keine Einträge in diesem Zeitraum');
    const f = from || list[0].date;
    const res = await shareFile(`Tagebuch_${f}_bis_${t}.md`, diaryMarkdown(list, f, t, 'ask'));
    if (res === 'downloaded') toast(`Datei mit ${list.length} Einträgen gespeichert – in der KI-App hochladen`, 4000);
  };
  $('#aIn').onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey && window.matchMedia('(min-width: 900px)').matches) { ev.preventDefault(); send(); } };
  if ($('#aReset')) $('#aReset').onclick = () => { askMsgs = []; sessionStorage.removeItem('ask'); viewAsk(v); };
}

// ---------------- Ansicht: Tags & Co. ----------------
function viewTags(v) {
  const f = facetCounts(visible());
  v.innerHTML = `<h1>Tags, Personen &amp; Orte</h1>` + FIELDS.map(([k, l]) => `
    <h2>${l} <span class="muted small">(${f[k].length})</span></h2>
    <div class="chips">${f[k].map(([x, c]) => `<button class="chip t-${k}" data-f="${k}" data-v="${esc(x)}">${esc(x)} <span class="n">${c}</span></button>`).join('') || '<span class="muted small">noch keine</span>'}</div>`).join('') +
    `<p class="muted small" style="margin-top:24px">Tipp: In der Suche findest du mit <b>#tag</b> und <b>@person</b> gezielt.</p>`;
  v.onclick = ev => { const b = ev.target.closest('[data-f]'); if (!b) return; FIELDS.forEach(([k]) => filter[k] = []); addFilter(b.dataset.f, b.dataset.v); go('#/'); };
}

// ---------------- Ansicht: PDF-Export ----------------
const exportOpt = { title: 'Mein Tagebuch', period: '30', from: '', to: '', tags: [], tagMode: 'any', reviews: false,
  cover: true, summary: true, photos: true, maps: true, overview: true, pagebreak: false };
function exportList() {
  const o = exportOpt;
  return visible().filter(e => {
    if (o.from && e.date < o.from) return false;
    if (o.to && e.date > o.to) return false;
    if (!o.reviews && e.kind === 'review') return false;
    if (o.tags.length) {
      const t = (e.tags || []).map(x => x.toLowerCase()), want = o.tags.map(x => x.toLowerCase());
      if (o.tagMode === 'all' ? !want.every(x => t.includes(x)) : !want.some(x => t.includes(x))) return false;
    }
    return true;
  }).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}
function viewExport(v) {
  const o = exportOpt;
  if (o.period !== 'custom' && o.period !== 'all') [o.from, o.to] = periodRange(o.period);
  if (o.period === 'all') { o.from = ''; o.to = ''; }
  const list = exportList();
  const nPhotos = list.reduce((s, e) => s + (e.attachments || []).length, 0);
  const nLoc = list.reduce((s, e) => s + photoPoints(e).length, 0);
  const tags = facetCounts(visible()).tags;
  const cb = (k, l, hint = '') => `<label style="display:flex;gap:8px;align-items:flex-start;margin:8px 0"><input type="checkbox" data-o="${k}" ${o[k] ? "checked" : ""} style="margin-top:4px"><span>${l}${hint ? ` <span class="muted small">${hint}</span>` : ""}</span></label>`;
  v.innerHTML = `
  <h1>PDF-Export</h1>
  <div class="card">
    <label class="f" style="margin-top:0">Titel</label><input type="text" id="xTitle" value="${esc(o.title)}">
    <label class="f">Zeitraum</label>
    <div class="row">
      <select id="xP" style="width:auto">${[['week', 'Diese Woche'], ['lastweek', 'Letzte Woche'], ['30', 'Letzte 30 Tage'], ['month', 'Dieser Monat'], ['lastmonth', 'Letzter Monat'], ['year', 'Dieses Jahr'], ['all', 'Alles'], ['custom', 'Eigener Zeitraum']].map(([k, l]) => `<option value="${k}" ${o.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input type="date" id="xF" value="${o.from}" style="width:auto" ${o.period !== 'custom' ? 'disabled' : ''}>
      <input type="date" id="xT" value="${o.to}" style="width:auto" ${o.period !== 'custom' ? 'disabled' : ''}>
    </div>
    <label class="f">Tags <span style="text-transform:none;font-weight:400">(keine Auswahl = alle Einträge)</span></label>
    <div class="chips" id="xTags">${tags.map(([t, c]) => `<button class="chip t-tags ${o.tags.includes(t) ? 'on' : ''}" data-t="${esc(t)}">${esc(t)} <span class="n">${c}</span></button>`).join('') || '<span class="muted small">noch keine Tags</span>'}</div>
    ${o.tags.length > 1 ? `<div class="row small" style="margin-top:8px"><label><input type="radio" name="xm" value="any" ${o.tagMode === 'any' ? 'checked' : ''}> mindestens einer</label><label><input type="radio" name="xm" value="all" ${o.tagMode === 'all' ? 'checked' : ''}> alle ausgewählten</label></div>` : ''}
  </div>
  <h2>Inhalt</h2>
  <div class="card">
    ${cb('cover', 'Titelseite')}
    ${cb('summary', 'Stimmung, Energie, Tags, Personen &amp; Orte')}
    ${cb('photos', 'Fotos')}
    ${cb('maps', 'Kartenausschnitt pro Eintrag', '(für Fotos mit Ortsangabe)')}
    ${cb('overview', 'Übersichtskarte auf der Titelseite')}
    ${cb('reviews', 'KI-Rückblicke einbeziehen')}
    ${cb('pagebreak', 'Jeder Eintrag auf neuer Seite')}
  </div>
  <div class="card" style="margin-top:14px">
    <b>${list.length}</b> Einträge · <b>${nPhotos}</b> Fotos · <b>${nLoc}</b> mit Ortsangabe
    <div class="row" style="margin-top:12px"><button class="btn primary" id="xGo" ${list.length ? '' : 'disabled'}>📄 PDF erstellen</button></div>
    <p class="muted small" style="margin-bottom:0">Es öffnet sich der Druckdialog: als Drucker <b>„Als PDF speichern“</b> wählen. ${o.maps || o.overview ? 'Für die Karten ist eine Internetverbindung nötig.' : ''}</p>
  </div>`;
  const rer = () => viewExport(v);
  $('#xTitle').oninput = ev => { o.title = ev.target.value; };
  $('#xP').onchange = ev => { o.period = ev.target.value; rer(); };
  $('#xF').onchange = ev => { o.from = ev.target.value; rer(); };
  $('#xT').onchange = ev => { o.to = ev.target.value; rer(); };
  $('#xTags').onclick = ev => { const b = ev.target.closest('[data-t]'); if (!b) return; const t = b.dataset.t; o.tags = o.tags.includes(t) ? o.tags.filter(x => x !== t) : [...o.tags, t]; rer(); };
  $$('input[name=xm]').forEach(r => r.onchange = () => { o.tagMode = r.value; rer(); });
  $$('[data-o]').forEach(c => c.onchange = () => { o[c.dataset.o] = c.checked; rer(); });
  $('#xGo').onclick = async () => { const b = $('#xGo'); b.disabled = true; b.textContent = 'Wird vorbereitet …'; try { await printExport(list); } finally { b.disabled = false; b.textContent = '📄 PDF erstellen'; } };
}

function waitImages(root, ms = 12000) {
  const imgs = $$('img', root).filter(i => !i.complete);
  return Promise.race([
    Promise.all(imgs.map(i => new Promise(r => { i.onload = i.onerror = r; }))),
    new Promise(r => setTimeout(r, ms)),
  ]);
}
async function printExport(list) {
  const o = exportOpt;
  const fmtShort = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const first = list[0]?.date, last = list[list.length - 1]?.date;
  const range = o.from || o.to ? `${fmtShort(o.from || first)} – ${fmtShort(o.to || last)}` : `${fmtShort(first)} – ${fmtShort(last)}`;
  const allPts = [];
  let html = '';
  if (o.cover) {
    list.forEach((e, ei) => photoPoints(e).forEach(p => allPts.push({ ...p, n: ei + 1 })));
    // Übersicht: pro Eintrag ein Punkt (erster Fotoort), Nummer = laufende Eintragsnummer
    const perEntry = []; const seen = new Set();
    for (const p of allPts) if (!seen.has(p.n)) { seen.add(p.n); perEntry.push(p); }
    const tagCount = facetCounts(list).tags.slice(0, 20).map(([t, c]) => `#${esc(t)} (${c})`).join(' · ');
    html += `<section class="p-cover">
      <div class="p-kicker">Tagebuch</div>
      <h1>${esc(o.title || 'Mein Tagebuch')}</h1>
      <p class="p-range">${range}</p>
      <p>${list.length} Einträge${o.tags.length ? ` · Tags: ${o.tags.map(t => '#' + esc(t)).join(o.tagMode === 'all' ? ' und ' : ' oder ')}` : ''}</p>
      ${o.overview && perEntry.length ? `<h3>Übersichtskarte</h3>${mapHtml(perEntry, 700, 420)}<p class="p-note">Die Nummern entsprechen den Einträgen.</p>` : ''}
      ${tagCount ? `<p class="p-note">${tagCount}</p>` : ''}
    </section>`;
  }
  list.forEach((e, ei) => {
    const pts = photoPoints(e);
    const meta = [];
    if (o.summary) {
      if (e.mood) meta.push(`Stimmung ${MOODS[e.mood - 1]} ${e.mood}/5`);
      if (e.energy) meta.push(`Energie ${e.energy}/5`);
      for (const [k, l] of FIELDS) if (e[k]?.length) meta.push(`${l}: ${e[k].map(x => k === 'tags' ? '#' + esc(x) : esc(x)).join(', ')}`);
    }
    const photos = o.photos ? (e.attachments || []) : [];
    html += `<section class="p-entry ${o.pagebreak ? 'pb' : ''}">
      <div class="p-date">${o.cover ? `<span class="p-no">${ei + 1}</span>` : ''}${fmtDate(e.date)}${e.time ? ' · ' + esc(e.time) : ''}</div>
      <h2>${esc(e.title || 'Ohne Titel')}</h2>
      ${meta.length ? `<div class="p-meta">${meta.join(' &nbsp;·&nbsp; ')}</div>` : ''}
      ${e.kind === 'review' ? `<div class="p-text md">${md(e.text)}</div>` : `<div class="p-text">${esc(e.text)}</div>`}
      ${photos.length ? `<div class="p-photos">${photos.map((a, i) => { const m = (e.photoMeta || {})[a] || {};
        const cap = [hasLoc(m) ? `<b>${i + 1}</b>` : '', m.taken ? new Date(m.taken).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '', m.label ? esc(m.label) : ''].filter(Boolean).join(' · ');
        return `<figure><img data-att="${esc(a)}" alt="">${cap ? `<figcaption>${cap}</figcaption>` : ''}</figure>`; }).join('')}</div>` : ''}
      ${o.maps && pts.length ? `<div class="p-map">${mapHtml(pts, 640, 260)}</div>` : ''}
    </section>`;
  });

  let box = $('#print'); if (!box) { box = document.createElement('div'); box.id = 'print'; document.body.appendChild(box); }
  box.innerHTML = html;
  await hydrateImages(box);
  await waitImages(box);
  const old = document.title; document.title = (o.title || 'Tagebuch') + ' ' + range;
  window.addEventListener('afterprint', () => { document.title = old; box.innerHTML = ''; }, { once: true });
  window.print();
}

// ---------------- Ansicht: Einstellungen ----------------
async function viewSettings(v) {
  const last = await Store.getMeta('lastBackup');
  const usage = (await Store.getMeta('usage')) || {};
  const nPhotos = (await Store.listAttachmentIds().catch(() => [])).length;
  let storeInfo = '';
  if (DESKTOP) storeInfo = `Datenordner: <code>${esc(Store.dir)}</code>`;
  else {
    try {
      const est = await navigator.storage?.estimate?.(), persisted = await navigator.storage?.persisted?.();
      if (est) storeInfo = `Belegt: ${(est.usage / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
      storeInfo += persisted ? ' · dauerhaft gespeichert ✓' : ' · <span style="color:var(--danger)">Speicher nicht als dauerhaft markiert</span> – App installieren hilft';
    } catch {}
  }
  const m = CFG.models || {};
  v.innerHTML = `
  <h1>Einstellungen</h1>
  <h2>KI-Anbieter</h2>
  <div class="card">
    <select id="sProv"><option value="claude">Claude (Anthropic)</option><option value="gemini">Gemini (Google)</option></select>
    <label class="f">Claude-API-Key <span style="text-transform:none;font-weight:400">(console.anthropic.com)</span></label>
    <input type="password" id="sAnt" value="${esc(CFG.anthropicKey || '')}" placeholder="sk-ant-…" autocomplete="off">
    <label class="f">Gemini-API-Key <span style="text-transform:none;font-weight:400">(aistudio.google.com)</span></label>
    <input type="password" id="sGem" value="${esc(CFG.geminiKey || '')}" placeholder="AIza…" autocomplete="off">
    <details style="margin-top:10px"><summary class="small">Modelle anpassen</summary>
      ${[['claudeFast', 'Claude: Strukturieren & Interview'], ['claude', 'Claude: Rückblick & Fragen'], ['geminiFast', 'Gemini: Strukturieren & Interview'], ['gemini', 'Gemini: Rückblick & Fragen']].map(([k, l]) =>
        `<label class="f">${l}</label><input type="text" data-model="${k}" value="${esc(m[k] || '')}" placeholder="${DEFAULT_MODELS[k]}">`).join('')}
    </details>
    <div class="row" style="margin-top:12px"><button class="btn primary" id="sSave">Speichern</button></div>
    <p class="muted small" style="margin-bottom:0">Die Keys bleiben auf diesem Gerät${DESKTOP ? ' (in <code>daten/einstellungen.json</code>)' : ''}. Ohne Key funktioniert alles außer den ✨-Funktionen – der Weg „📋 Für KI-App“ braucht keinen Key.</p>
  </div>
  <h2>KI-Verbrauch</h2>
  <div class="card" id="sUsage"></div>
  <p class="muted small">Schätzung anhand der Listenpreise. Maßgeblich ist die Abrechnung beim Anbieter.</p>
  <h2>Datensicherung</h2>
  <div class="card stack">
    <div>Gespeichert: <b>${visible().length}</b> Einträge · <b>${nPhotos}</b> Fotos${DESKTOP ? '' : ` · Letzte Sicherung: <b>${last ? new Date(last).toLocaleString('de-DE') : 'noch nie'}</b>`}<br><span class="small muted">${storeInfo}</span></div>
    <div class="row"><button class="btn primary" id="sBak">💾 Komplettsicherung (ZIP mit Fotos)</button><label class="btn" for="sImp">Wiederherstellen / Importieren …</label><input type="file" id="sImp" accept=".zip,.json,application/zip,application/json" multiple hidden></div>
    <p class="muted small" style="margin:0">${DESKTOP
      ? 'Alle Daten liegen im Ordner „daten“ neben dem Programm, dazu 14 tägliche Sicherungen in „daten/backups“. Zum Umziehen einfach den ganzen Programmordner kopieren.'
      : 'Die Daten liegen nur in diesem Browser. Sichere regelmäßig – der Browser kann den Speicher löschen (z. B. Brave mit „Browserdaten beim Beenden löschen“).'}
      Der Import nimmt eine Sicherung, einen JSON-Export oder den als ZIP gepackten Datenordner der alten Server-Version. Vorhandene Einträge werden nur durch neuere ersetzt.</p>
  </div>
  <h2>Export</h2>
  <div class="card stack">
    <div class="row"><a class="btn primary" href="#/export">📄 PDF-Export …</a><button class="btn" id="sExp">JSON (nur Texte)</button><button class="btn" id="sExpMd">Markdown</button></div>
  </div>
  <p class="muted small" style="margin-top:24px">App v${APP_VERSION} · ${DESKTOP ? 'Desktop (portabel)' : 'Browser / PWA'} · Ohne eigenen Server. Für KI-Funktionen werden die betreffenden Texte direkt an den gewählten Anbieter geschickt, für Karten und Ortssuche wird OpenStreetMap abgerufen.</p>`;

  $('#sProv').value = settings.provider;
  $('#sSave').onclick = async () => {
    const models = {}; $$('[data-model]').forEach(i => { if (i.value.trim()) models[i.dataset.model] = i.value.trim(); });
    await settings.save({ provider: $('#sProv').value, anthropicKey: $('#sAnt').value.trim(), geminiKey: $('#sGem').value.trim(), models });
    toast('Gespeichert');
  };
  $('#sProv').onchange = ev => settings.save({ provider: ev.target.value }).then(() => toast('Anbieter: ' + (ev.target.value === 'gemini' ? 'Gemini' : 'Claude')));

  const usd = x => x == null ? '–' : (x < 0.01 && x > 0 ? '< 0,01 $' : x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $');
  const tok = x => (x || 0).toLocaleString('de-DE');
  const TASK = { structure: 'Strukturieren', interview: 'Interview', compose: 'Interview → Eintrag', review: 'Rückblick', ask: 'Fragen' };
  const months = Object.keys(usage).sort().reverse().slice(0, 6);
  $('#sUsage').innerHTML = months.length ? months.map(month => {
    const models = Object.entries(usage[month]).map(([model, k]) => { const p = PRICES[model]; return { model, ...k, cost: p ? (k.in * p.in + k.out * p.out + k.cw * p.cw + k.cr * p.cr) / 1e6 : null }; });
    const known = models.filter(x => x.cost != null);
    return `<div style="margin-bottom:12px"><b>${esc(month)}</b> · geschätzt <b>${usd(known.reduce((s, x) => s + x.cost, 0))}</b>${known.length === models.length ? '' : ' <span class="muted small">(ohne Gemini)</span>'}
      ${models.map(x => `<div class="small muted" style="margin-left:8px">${esc(x.model)}: ${x.calls} Aufrufe · ${tok(x.in + x.cw + x.cr)} Token rein${x.cr ? ` (davon ${tok(x.cr)} aus Cache)` : ''} · ${tok(x.out)} raus${x.cost != null ? ' · ' + usd(x.cost) : ''}<br>${Object.entries(x.tasks).map(([t, n]) => `${TASK[t] || t}: ${n}`).join(' · ')}</div>`).join('')}</div>`;
  }).join('') : '<span class="muted small">Noch keine KI-Aufrufe auf diesem Gerät.</span>';

  $('#sBak').onclick = async () => {
    const b = $('#sBak'); b.disabled = true; b.textContent = 'Wird erstellt …';
    try {
      const r = await exportBackup();
      if (r.res !== 'aborted') toast(`Sicherung: ${r.entries} Einträge, ${r.photos} Fotos${r.missing ? ` (${r.missing} Fotos fehlen auf diesem Gerät)` : ''}`, 5000);
    } catch (e) { toast('Sicherung fehlgeschlagen: ' + e.message, 6000); }
    viewSettings(v);
  };
  $('#sImp').onchange = async ev => {
    const files = [...ev.target.files]; if (!files.length) return;
    toast('Wird importiert …', 20000);
    try { const r = await importFiles(files); toast(`${r.entries} Einträge und ${r.photos} Fotos übernommen`, 5000); updateBadge(); }
    catch (e) { toast('Import fehlgeschlagen: ' + e.message, 6000); }
    viewSettings(v);
  };
  $('#sExp').onclick = () => saveFile(`tagebuch-${today()}.json`, new Blob([JSON.stringify({ version: 1, exported: new Date().toISOString(), entries: visible().map(clean) }, null, 2)], { type: 'application/json' }));
  $('#sExpMd').onclick = () => {
    const list = visible().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const txt = list.map(e => `## ${fmtDate(e.date)}${e.time ? ' ' + e.time : ''} – ${e.title}\n\n` +
      [e.mood ? `Stimmung: ${e.mood}/5` : '', e.energy ? `Energie: ${e.energy}/5` : '', ...FIELDS.map(([k, l]) => e[k]?.length ? `${l}: ${e[k].join(', ')}` : '')].filter(Boolean).join(' · ') +
      `\n\n${e.text}\n`).join('\n---\n\n');
    saveFile(`tagebuch-${today()}.md`, new Blob(['# Tagebuch\n\n' + txt], { type: 'text/markdown' }));
  };
}

// ---------------- Start ----------------
(async function init() {
  try {
    DESKTOP = await detectDesktop();
    Store = DESKTOP ? FileStore : IdbStore;
    await Store.init();
  } catch (e) {
    $('#view').innerHTML = `<div class="card" style="margin-top:24px"><h2 style="margin-top:0">Daten konnten nicht geladen werden</h2><p>${esc(e.message || e)}</p></div>`;
    return;
  }
  CFG = (await Store.getMeta('settings')) || {};
  if (!CFG.provider && localStorage.getItem('provider')) CFG.provider = localStorage.getItem('provider'); // aus der Server-Version
  for (const e of await Store.loadEntries()) entries.set(e.id, e);
  route = parseRoute();
  render();
  updateBadge();
  $('#syncState').onclick = () => go('#/einstellungen');
  if (DESKTOP) {
    document.documentElement.classList.add('desktop');
    Neutralino.events.on('windowClose', async () => { try { await Store.flush(); } finally { Neutralino.app.exit(); } });
  } else if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
