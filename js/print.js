/* A4-Druckansicht: baut 1–2 Seiten, verkleinert bei Bedarf automatisch,
   damit alles auf Vorder- und Rückseite passt. */
'use strict';

const Print = (() => {
  const { h } = U;
  const MM = 96 / 25.4; // Pixel pro Millimeter
  const PAGE_H = 297, PAD = 10, FOOT = 6;
  const CONTENT_H = (PAGE_H - 2 * PAD - FOOT) * MM;
  const GAP = 3.2 * MM; // Abstand zwischen Blöcken (muss zu print.css passen)
  // [Schriftgröße, Grafikgröße] – zuerst werden die Grafiken kleiner, die Schrift bleibt lesbar
  const DENSITIES = [[1, 1], [1, 0.85], [0.96, 0.74], [0.93, 0.64], [0.9, 0.55], [0.87, 0.48], [0.84, 0.42], [0.8, 0.37], [0.76, 0.33], [0.72, 0.3], [0.68, 0.27]];
  const applyDensity = (el, [d, di]) => {
    el.style.setProperty('--d', d);
    el.style.setProperty('--di', di);
    el.style.setProperty('--dic', 0.45 + 0.55 * di);
  };

  const STATUS = {
    yes: { sym: '✓', cls: 'yes', label: 'dabei' },
    no: { sym: '✕', cls: 'no', label: 'fehlt' },
    maybe: { sym: '?', cls: 'maybe', label: 'unsicher' },
    '': { sym: '–', cls: 'none', label: 'offen' },
  };

  function attCounts(t) {
    const c = { yes: 0, no: 0, maybe: 0, none: 0, total: 0 };
    for (const p of Store.players()) {
      const s = (t.att && t.att[p.id] && t.att[p.id].s) || '';
      c.total++;
      if (s === 'yes') c.yes++;
      else if (s === 'no') c.no++;
      else if (s === 'maybe') c.maybe++;
      else c.none++;
    }
    return c;
  }
  const totalMin = (t) => (t.exercises || []).reduce((s, e) => s + (Number(e.dur) || 0), 0);

  function headerBlock(t) {
    const mins = totalMin(t);
    const c = attCounts(t);
    const time = t.start ? `${t.start}–${U.addMinutes(t.start, mins)}` : '–';
    const cell = (label, value) => h('div', { class: 'pb-cell' }, h('div', { class: 'pb-label' }, label), h('div', { class: 'pb-value' }, value || '–'));
    return h('div', { class: 'pb-block pb-header' },
      h('div', { class: 'pb-head-top' },
        h('div', { class: 'pb-head-title' },
          h('div', { class: 'pb-kicker' }, ['Trainingsplan', Store.teamName()].filter(Boolean).join('  ·  ')),
          h('div', { class: 'pb-date' }, U.fmtDate(t.date, true))),
        t.focus ? h('div', { class: 'pb-focus' }, h('div', { class: 'pb-label' }, 'Schwerpunkt'), h('div', null, t.focus)) : null),
      h('div', { class: 'pb-cells' },
        cell('Zeit', time),
        cell('Dauer', mins + ' Min'),
        cell('Ort', t.place),
        cell('Übungen', String((t.exercises || []).length)),
        cell('Anwesend', `${c.yes} / ${c.total}`)),
      !U.isEmptyHtml(t.notes) ? h('div', { class: 'pb-notes' }, t.notes) : null);
  }

  function timelineBlock(t) {
    const exs = t.exercises || [];
    const mins = totalMin(t);
    if (!exs.length || !mins) return null;
    let clock = t.start;
    return h('div', { class: 'pb-block pb-timeline' },
      exs.map((e, i) => {
        const c = Store.cat(e.cat);
        const from = clock;
        clock = clock ? U.addMinutes(clock, Number(e.dur) || 0) : '';
        return h('div', { class: 'pb-tl-seg', style: { flex: `${Math.max(Number(e.dur) || 0, 1)} 1 0`, '--c': c.color } },
          h('div', { class: 'pb-tl-bar' }),
          h('div', { class: 'pb-tl-lbl' }, h('b', null, String(i + 1).padStart(2, '0')), ' ', from || '', h('br'), h('span', null, `${c.name} · ${Number(e.dur) || 0}'`)));
      }));
  }

  function exerciseBlock(t, e, i, startTime) {
    const c = Store.cat(e.cat);
    const dur = Number(e.dur) || 0;
    const range = startTime ? `${startTime}–${U.addMinutes(startTime, dur)}` : '';
    const hasDesc = !U.isEmptyHtml(e.desc);
    const img = e.img ? h('img', { 'data-img': e.img, alt: '' }) : null;
    return h('div', { class: 'pb-block pb-ex', style: { '--c': c.color } },
      h('div', { class: 'pb-ex-head' },
        h('span', { class: 'pb-num' }, String(i + 1).padStart(2, '0')),
        h('span', { class: 'pb-title' }, e.title || 'Übung ' + (i + 1)),
        h('span', { class: 'pb-cat' }, h('i'), c.name),
        h('span', { class: 'pb-time' }, range ? range + ' · ' : '', h('b', null, dur + ' Min'))),
      (img || hasDesc)
        ? h('div', { class: 'pb-ex-body' + (img ? '' : ' noimg') + (hasDesc ? '' : ' nodesc') },
          img ? h('div', { class: 'pb-img' }, img) : null,
          hasDesc ? h('div', { class: 'pb-desc', html: U.sanitize(e.desc) }) : null)
        : null);
  }

  function attendanceBlock(t) {
    const players = Store.players();
    if (!players.length) return null;
    const c = attCounts(t);
    const cols = U.POS.map((pos) => {
      const list = players.filter((p) => (p.pos || 'MF') === pos.id);
      if (!list.length) return null;
      return h('div', { class: 'pb-att-col' },
        h('div', { class: 'pb-att-pos' }, pos.name, h('span', null, `${list.filter((p) => t.att?.[p.id]?.s === 'yes').length}/${list.length}`)),
        list.map((p) => {
          const a = (t.att && t.att[p.id]) || {};
          const st = STATUS[a.s || ''];
          return h('div', { class: 'pb-att-row st-' + st.cls },
            h('span', { class: 'pb-att-sym' }, st.sym),
            h('span', { class: 'pb-att-name' }, p.number ? h('small', null, p.number + ' ') : null, p.name),
            a.r && a.s !== 'yes' ? h('span', { class: 'pb-att-reason' }, a.r) : null);
        }));
    });
    return h('div', { class: 'pb-block pb-att' },
      h('div', { class: 'pb-att-title' }, 'Anwesenheit',
        h('span', { class: 'pb-att-sum' },
          h('span', { class: 'yes' }, `${c.yes} dabei`), h('span', { class: 'no' }, `${c.no} fehlen`),
          c.maybe ? h('span', { class: 'maybe' }, `${c.maybe} unsicher`) : null, c.none ? h('span', { class: 'none' }, `${c.none} offen`) : null,
          h('span', { class: 'total' }, `${c.total} gesamt`))),
      h('div', { class: 'pb-att-grid' }, cols));
  }

  function blocks(t) {
    const out = [headerBlock(t), timelineBlock(t)];
    let clock = t.start;
    (t.exercises || []).forEach((e, i) => {
      out.push(exerciseBlock(t, e, i, clock));
      clock = clock ? U.addMinutes(clock, Number(e.dur) || 0) : '';
    });
    out.push(attendanceBlock(t));
    return out.filter(Boolean);
  }

  async function loadImages(root) {
    await Promise.all([...root.querySelectorAll('img[data-img]')].map(async (img) => {
      const src = await Store.getImage(img.dataset.img);
      if (!src) { img.closest('.pb-img')?.classList.add('missing'); return; }
      img.src = src;
      try { await img.decode(); } catch (e) { /* */ }
    }));
  }

  function footer(t, n, total) {
    const team = Store.team();
    return h('div', { class: 'pb-footer' },
      h('span', null, `${Store.teamName() ? Store.teamName() + ' · ' : ''}${U.fmtDate(t.date, true)}${t.focus ? ' · ' + t.focus : ''}`),
      h('span', null, `Seite ${n}/${total}`));
  }

  /** Baut die Seiten in `target`. Gibt {pages, density, fits} zurück. */
  async function render(t, target) {
    target.innerHTML = '';
    const measure = h('div', { class: 'pb-measure' });
    target.append(measure);
    const bl = blocks(t);
    measure.append(...bl);
    await loadImages(measure);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;

    let pages, density;
    for (density of DENSITIES) {
      applyDensity(measure, density);
      const heights = bl.map((b) => b.getBoundingClientRect().height);
      pages = [[]];
      let used = 0;
      heights.forEach((hgt, i) => {
        const need = (pages[pages.length - 1].length ? GAP : 0) + hgt;
        if (used + need > CONTENT_H && pages[pages.length - 1].length) {
          pages.push([]);
          used = hgt;
        } else used += need;
        pages[pages.length - 1].push(bl[i]);
      });
      if (pages.length <= 2 && heights.every((x) => x <= CONTENT_H)) break;
    }

    measure.remove();
    const sheets = pages.map((list, i) => {
      const sheet = h('div', { class: 'sheet' },
        h('div', { class: 'sheet-content' }, list),
        footer(t, i + 1, pages.length));
      applyDensity(sheet, density);
      target.append(sheet);
      return sheet;
    });
    return { pages: sheets.length, density: density[1] < 1 || density[0] < 1 ? Math.min(density[0], density[1]) : 1, fits: sheets.length <= 2 };
  }

  return { render, attCounts, totalMin, STATUS };
})();
