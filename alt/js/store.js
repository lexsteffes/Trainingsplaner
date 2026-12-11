/* Datenhaltung: alles liegt als "Records" in IndexedDB (offline-fähig).
   Jeder Record hat {type, id, updatedAt}. Gelöschte Records bleiben als
   "Grabstein" (deleted:true), damit die Synchronisierung Löschungen kennt. */
'use strict';

const Store = (() => {
  const DB_NAME = 'trainingsplaner';
  let db;
  const recs = new Map(); // key -> record
  const listeners = new Set();

  const key = (type, id) => `${type}:${id}`;

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('rec')) d.createObjectStore('rec');
        if (!d.objectStoreNames.contains('img')) d.createObjectStore('img');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function tx(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      const r = fn(s);
      t.oncomplete = () => resolve(r && r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  const DEFAULT_CATS = [
    ['warmup', 'Warm-Up', '#f59e0b'],
    ['koord', 'Koordination', '#8b5cf6'],
    ['technik', 'Technik', '#0ea5e9'],
    ['spielform', 'Spielform', '#16a34a'],
    ['taktik', 'Taktik', '#2563eb'],
    ['abschluss', 'Abschluss', '#dc2626'],
    ['cooldown', 'Cool-Down', '#64748b'],
  ];

  async function init() {
    db = await openDb();
    const all = await new Promise((resolve, reject) => {
      const out = [];
      const t = db.transaction('rec', 'readonly');
      const c = t.objectStore('rec').openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (cur) {
          out.push(cur.value);
          cur.continue();
        } else resolve(out);
      };
      c.onerror = () => reject(c.error);
    });
    for (const r of all) recs.set(key(r.type, r.id), r);

    // Standard-Kategorien (updatedAt = 1, damit Änderungen anderer Geräte gewinnen)
    let order = 0;
    for (const [id, name, color] of DEFAULT_CATS) {
      if (!recs.has(key('cat', id))) {
        const r = { type: 'cat', id, name, color, order: order, updatedAt: 1 };
        recs.set(key('cat', id), r);
        await tx('rec', 'readwrite', (s) => s.put(r, key('cat', id)));
      }
      order++;
    }
    // Team-Datensatz ohne Namen anlegen (updatedAt = 1 → Name von anderem Gerät gewinnt)
    if (!recs.has(key('team', 'main'))) {
      const r = { type: 'team', id: 'main', name: '', updatedAt: 1 };
      recs.set(key('team', 'main'), r);
      await tx('rec', 'readwrite', (s) => s.put(r, key('team', 'main')));
    }
    try {
      navigator.storage && navigator.storage.persist && navigator.storage.persist();
    } catch (e) { /* egal */ }
  }

  function emit(info) {
    for (const fn of listeners) fn(info);
  }

  function get(type, id) {
    const r = recs.get(key(type, id));
    return r && !r.deleted ? r : null;
  }

  function all(type) {
    const out = [];
    for (const r of recs.values()) if (r.type === type && !r.deleted) out.push(r);
    return out;
  }

  /** Speichert einen Record (setzt updatedAt). */
  function put(rec) {
    rec.updatedAt = Math.max(Date.now(), (recs.get(key(rec.type, rec.id))?.updatedAt || 0) + 1);
    recs.set(key(rec.type, rec.id), rec);
    tx('rec', 'readwrite', (s) => s.put(rec, key(rec.type, rec.id))).catch((e) => U.toast('Speichern fehlgeschlagen: ' + e, 'err'));
    emit({ local: true });
    return rec;
  }

  function remove(type, id) {
    const old = recs.get(key(type, id));
    const tomb = { type, id, deleted: true, updatedAt: Math.max(Date.now(), (old?.updatedAt || 0) + 1) };
    recs.set(key(type, id), tomb);
    tx('rec', 'readwrite', (s) => s.put(tomb, key(type, id)));
    emit({ local: true });
  }

  /** Übernimmt Records von einem anderen Gerät: der neuere gewinnt. */
  async function mergeRemote(list) {
    const changed = [];
    for (const r of list) {
      if (!r || !r.type || !r.id) continue;
      const k = key(r.type, r.id);
      const local = recs.get(k);
      if (!local || (r.updatedAt || 0) > (local.updatedAt || 0)) {
        recs.set(k, r);
        changed.push([k, r]);
      }
    }
    if (changed.length) {
      await tx('rec', 'readwrite', (s) => {
        for (const [k, r] of changed) s.put(r, k);
      });
      emit({ remote: true });
    }
    return changed.length;
  }

  /** Alle Records inkl. Grabsteine (für Sync und Backup). */
  function exportAll() {
    return [...recs.values()].sort((a, b) => (a.type + a.id < b.type + b.id ? -1 : 1));
  }

  /* ---- Bilder ---- */
  const imgCache = new Map();
  async function putImage(id, dataUrl) {
    imgCache.set(id, dataUrl);
    await tx('img', 'readwrite', (s) => s.put(dataUrl, id));
  }
  async function getImage(id) {
    if (!id) return null;
    if (imgCache.has(id)) return imgCache.get(id);
    const v = await tx('img', 'readonly', (s) => s.get(id));
    if (v) imgCache.set(id, v);
    return v || null;
  }
  async function imageIds() {
    return (await tx('img', 'readonly', (s) => s.getAllKeys())) || [];
  }

  /** Alle Bild-IDs, die von noch existierenden Übungen benutzt werden. */
  function usedImageIds() {
    const set = new Set();
    for (const t of all('training')) for (const ex of t.exercises || []) ex.img && set.add(ex.img);
    for (const l of all('lib')) l.img && set.add(l.img);
    return set;
  }

  /* ---- Bequeme Zugriffe ---- */
  const team = () => get('team', 'main') || { type: 'team', id: 'main', name: '' };
  const teamName = () => (team().name || '').trim();
  const categories = () => all('cat').sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name));
  const cat = (id) => get('cat', id) || { id, name: id ? '(gelöscht)' : 'Ohne Kategorie', color: '#94a3b8' };
  const posOrder = (p) => Math.max(0, U.POS.findIndex((x) => x.id === p));
  const players = () =>
    all('player').sort((a, b) => posOrder(a.pos) - posOrder(b.pos) || a.name.localeCompare(b.name, 'de'));
  const trainings = () => all('training').sort((a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || '')));

  return {
    init, get, all, put, remove, mergeRemote, exportAll,
    putImage, getImage, imageIds, usedImageIds,
    team, teamName, categories, cat, players, trainings,
    onChange: (fn) => listeners.add(fn),
  };
})();
