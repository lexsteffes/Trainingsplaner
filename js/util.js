/* Kleine Hilfsfunktionen, die überall gebraucht werden. */
'use strict';

const U = (() => {
  const uid = () =>
    Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /** Element-Builder: h('div', {class:'x', onclick:fn}, 'text', child) */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style' && typeof v === 'object') {
          for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
        }
        else if (k === 'html') el.innerHTML = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  const WDS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

  function parseDate(iso) {
    if (!iso) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function isoDate(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  const today = () => isoDate(new Date());
  function fmtDate(iso, long) {
    const d = parseDate(iso);
    if (!d) return '–';
    const p = (n) => String(n).padStart(2, '0');
    const s = `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
    return long ? `${WD[d.getDay()]}, ${s}` : `${WDS[d.getDay()]} ${s}`;
  }
  function addMinutes(hhmm, min) {
    if (!hhmm) return '';
    const [hh, mm] = hhmm.split(':').map(Number);
    let t = hh * 60 + mm + min;
    t = ((t % 1440) + 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }
  function fmtAgo(ts) {
    if (!ts) return 'nie';
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 10) return 'gerade eben';
    if (s < 60) return `vor ${s} Sek.`;
    if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
    const d = new Date(ts);
    return `${fmtDate(isoDate(d))} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function debounce(fn, ms) {
    let t;
    const d = (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
    d.flush = (...a) => {
      clearTimeout(t);
      fn(...a);
    };
    return d;
  }

  let toastTimer;
  function toast(msg, kind) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'show ' + (kind || '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.className = ''), 2600);
  }

  /** Erlaubt nur einfache Formatierung (fett, kursiv, Listen, Absätze). */
  const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'P', 'BR', 'DIV']);
  function sanitize(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html || '';
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 1) {
          walk(child);
          if (!ALLOWED.has(child.tagName)) {
            child.replaceWith(...child.childNodes);
          } else {
            for (const a of [...child.attributes]) child.removeAttribute(a.name);
          }
        } else if (child.nodeType !== 3) {
          child.remove();
        }
      }
    };
    walk(tpl.content);
    return tpl.innerHTML;
  }
  const isEmptyHtml = (html) => !String(html || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, '').trim();

  /** Modaler Dialog. content: Node; gibt close-Funktion zurück. */
  function modal(title, content, opts = {}) {
    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      opts.onClose && opts.onClose();
    };
    const onKey = (e) => e.key === 'Escape' && close();
    const overlay = h('div', { class: 'modal-overlay', onclick: (e) => e.target === overlay && close() },
      h('div', { class: 'modal' + (opts.wide ? ' wide' : '') },
        h('div', { class: 'modal-head' }, h('h2', null, title), h('button', { class: 'icon-btn', title: 'Schließen', onclick: close }, '✕')),
        h('div', { class: 'modal-body' }, content)));
    document.body.append(overlay);
    document.addEventListener('keydown', onKey);
    return close;
  }

  const POS = [
    { id: 'TW', name: 'Tor' },
    { id: 'VER', name: 'Verteidigung' },
    { id: 'MF', name: 'Mittelfeld' },
    { id: 'ST', name: 'Sturm' },
  ];

  return { uid, h, esc, parseDate, isoDate, today, fmtDate, addMinutes, fmtAgo, debounce, toast, sanitize, isEmptyHtml, modal, POS, WD };
})();
