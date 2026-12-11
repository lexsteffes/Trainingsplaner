/* Synchronisierung über ein privates GitHub-Repository.
   - data.json   : alle Records (Team, Spielerinnen, Trainings, Bibliothek, Kategorien)
   - img/<id>    : die Übungsgrafiken (jede nur einmal, Name = Inhalts-Hash)
   Zusammenführen: pro Record gewinnt die neuere Änderung. */
'use strict';

const Sync = (() => {
  const CFG_KEY = 'tp.sync';
  const LAST_KEY = 'tp.lastSync';
  let running = false, again = false;
  let status = { state: 'local', msg: '' };
  const listeners = new Set();
  let lastRemoteJson = null;

  const cfg = () => {
    try { return JSON.parse(localStorage.getItem(CFG_KEY)) || null; } catch (e) { return null; }
  };
  const setCfg = (c) => (c ? localStorage.setItem(CFG_KEY, JSON.stringify(c)) : localStorage.removeItem(CFG_KEY));
  const configured = () => { const c = cfg(); return !!(c && c.owner && c.repo && c.token); };
  const lastSync = () => Number(localStorage.getItem(LAST_KEY)) || 0;

  function setStatus(state, msg) {
    status = { state, msg: msg || '' };
    for (const fn of listeners) fn(status);
  }

  /* ---- Base64 ---- */
  function bytesToB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64ToBytes(b64) {
    const bin = atob(b64.replace(/\s/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const textToB64 = (t) => bytesToB64(new TextEncoder().encode(t));
  const b64ToText = (b) => new TextDecoder().decode(b64ToBytes(b));

  /* ---- GitHub API ---- */
  class ApiError extends Error {
    constructor(status, msg) { super(msg); this.status = status; }
  }
  async function api(path, opts = {}) {
    const c = cfg();
    const res = await fetch('https://api.github.com' + path, {
      method: opts.method || 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + c.token.trim(),
        'X-GitHub-Api-Version': '2022-11-28',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (!res.ok) {
      let m = '';
      try { m = (await res.json()).message; } catch (e) { /* */ }
      throw new ApiError(res.status, m || res.statusText);
    }
    return res.status === 204 ? null : res.json();
  }
  const repoPath = () => { const c = cfg(); return `/repos/${encodeURIComponent(c.owner.trim())}/${encodeURIComponent(c.repo.trim())}`; };

  async function getTree(branch) {
    try {
      const t = await api(`${repoPath()}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
      const map = new Map();
      for (const e of t.tree) if (e.type === 'blob') map.set(e.path, e.sha);
      return map;
    } catch (e) {
      if (e.status === 409 || e.status === 404) return new Map(); // leeres Repository
      throw e;
    }
  }
  const getBlob = (sha) => api(`${repoPath()}/git/blobs/${sha}`);
  const putFile = (path, b64, message, sha, branch) =>
    api(`${repoPath()}/contents/${path}`, { method: 'PUT', body: { message, content: b64, branch, ...(sha ? { sha } : {}) } });

  function explain(e) {
    if (!navigator.onLine || e instanceof TypeError) return ['offline', 'Offline – wird später synchronisiert'];
    if (e.status === 401) return ['error', 'Token ungültig oder abgelaufen'];
    if (e.status === 403) return ['error', 'Keine Berechtigung (Token-Rechte prüfen: Contents = Read and write)'];
    if (e.status === 404) return ['error', 'Repository nicht gefunden (Name / Token-Zugriff prüfen)'];
    return ['error', 'Fehler: ' + (e.message || e)];
  }

  /** Ein kompletter Abgleich. */
  async function run() {
    if (!configured()) { setStatus('local'); return; }
    if (running) { again = true; return; }
    running = true;
    setStatus('syncing', 'Synchronisiere…');
    try {
      const info = await api(repoPath());
      const branch = info.default_branch || 'main';
      if (info.permissions && !info.permissions.push) throw new ApiError(403, 'no push');

      for (let attempt = 0; attempt < 4; attempt++) {
        const tree = await getTree(branch);

        // 1) Daten von GitHub holen und zusammenführen
        const dataSha = tree.get('data.json');
        if (dataSha) {
          const blob = await getBlob(dataSha);
          const remote = JSON.parse(b64ToText(blob.content));
          lastRemoteJson = JSON.stringify(remote.records || []);
          await Store.mergeRemote(remote.records || []);
        } else lastRemoteJson = null;

        // 2) Fehlende Bilder hochladen bzw. herunterladen
        const used = Store.usedImageIds();
        const localIds = new Set(await Store.imageIds());
        for (const id of used) {
          const path = 'img/' + id;
          if (localIds.has(id) && !tree.has(path)) {
            const dataUrl = await Store.getImage(id);
            await putFile(path, dataUrl.split(',')[1], 'Bild ' + id, null, branch);
          } else if (!localIds.has(id) && tree.has(path)) {
            const b = await getBlob(tree.get(path));
            const mime = id.endsWith('.png') ? 'image/png' : 'image/jpeg';
            await Store.putImage(id, `data:${mime};base64,${b.content.replace(/\s/g, '')}`);
          }
        }

        // 3) Eigene Daten hochladen, falls sich etwas geändert hat
        const records = Store.exportAll();
        const json = JSON.stringify(records);
        if (json !== lastRemoteJson) {
          const body = JSON.stringify({ app: 'trainingsplaner', version: 1, savedAt: new Date().toISOString(), records }, null, 1);
          try {
            await putFile('data.json', textToB64(body), 'Daten aktualisiert', dataSha, branch);
            lastRemoteJson = json;
          } catch (e) {
            if (e.status === 409 || e.status === 422) continue; // jemand war schneller → nochmal
            throw e;
          }
        }
        break;
      }
      localStorage.setItem(LAST_KEY, String(Date.now()));
      setStatus('ok', 'Synchronisiert');
    } catch (e) {
      console.warn('Sync', e);
      const [st, msg] = explain(e);
      setStatus(st, msg);
    } finally {
      running = false;
      if (again) { again = false; setTimeout(run, 500); }
    }
  }

  const schedule = U.debounce(run, 3000);

  function start() {
    Store.onChange((info) => info.local && configured() && schedule());
    window.addEventListener('online', () => run());
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && run());
    setInterval(() => document.visibilityState === 'visible' && navigator.onLine && run(), 90 * 1000);
    if (configured()) run(); else setStatus('local');
  }

  /** Verbindung testen (für die Einstellungen). */
  async function test(c) {
    const old = cfg();
    setCfg(c);
    try {
      const info = await api(repoPath());
      if (!info.private) return { ok: true, warn: 'Achtung: Das Repository ist öffentlich. Für deine Spielerdaten besser ein privates Repository verwenden.' };
      if (info.permissions && !info.permissions.push) throw new ApiError(403, 'no push');
      return { ok: true };
    } catch (e) {
      setCfg(old);
      return { ok: false, msg: explain(e)[1] };
    }
  }

  /** Verbindungscode: alle Zugangsdaten in einer Zeile, zum Übertragen auf weitere Geräte. */
  const encodeCode = (c) => 'TP1:' + textToB64(JSON.stringify({ o: c.owner, r: c.repo, t: c.token }));
  function decodeCode(text) {
    const m = String(text || '').trim().match(/^TP1:([A-Za-z0-9+/=]+)$/);
    if (!m) return null;
    try { const j = JSON.parse(b64ToText(m[1])); return j.o && j.r && j.t ? { owner: j.o, repo: j.r, token: j.t } : null; } catch (e) { return null; }
  }

  return {
    encodeCode, decodeCode,
    start, run, test, cfg, setCfg, configured, lastSync,
    status: () => status,
    onStatus: (fn) => listeners.add(fn),
  };
})();
