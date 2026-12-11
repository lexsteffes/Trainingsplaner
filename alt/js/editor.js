/* Übungs-Karte: wird im Training und in der Bibliothek verwendet. */
'use strict';

const Editor = (() => {
  const { h, icon } = U;

  /** Kategorie-Auswahl mit Möglichkeit, eine eigene Kategorie anzulegen. */
  function categorySelect(value, onPick) {
    const sel = h('select', { class: 'cat-select' });
    const fill = (v) => {
      sel.innerHTML = '';
      sel.append(h('option', { value: '' }, '– Kategorie –'));
      for (const c of Store.categories()) sel.append(h('option', { value: c.id }, c.name));
      if (v && !Store.get('cat', v)) sel.append(h('option', { value: v }, '(gelöschte Kategorie)'));
      sel.append(h('option', { value: '__new' }, '+ Neue Kategorie…'));
      sel.value = v || '';
      paint();
    };
    const paint = () => {
      const c = sel.value && Store.get('cat', sel.value);
      sel.style.setProperty('--c', c ? c.color : '#94a3b8');
      sel.classList.toggle('empty', !c);
    };
    let current = value;
    sel.addEventListener('change', () => {
      if (sel.value === '__new') {
        const name = prompt('Name der neuen Kategorie:');
        if (name && name.trim()) {
          const c = newCategory(name.trim());
          current = c.id;
          onPick(c.id);
        }
        fill(current);
        return;
      }
      current = sel.value;
      paint();
      onPick(current);
    });
    fill(value);
    return sel;
  }

  const PALETTE = ['#0d9488', '#db2777', '#ca8a04', '#4f46e5', '#ea580c', '#059669', '#7c3aed', '#0284c7'];
  function newCategory(name) {
    const cats = Store.categories();
    const color = PALETTE[cats.length % PALETTE.length];
    return Store.put({ type: 'cat', id: U.uid(), name, color, order: cats.length });
  }

  /** Rich-Text-Feld für die Beschreibung. */
  function richText(html, onChange, placeholder) {
    const area = h('div', { class: 'rt-area', contenteditable: 'true', 'data-placeholder': placeholder || '' });
    area.innerHTML = U.sanitize(html);
    const changed = () => onChange(U.sanitize(area.innerHTML));
    area.addEventListener('input', changed);
    area.addEventListener('paste', (e) => {
      if (Images.blobFromPaste(e)) return; // Bild → wird von der Karte übernommen
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, text);
    });
    const cmd = (c, arg) => (e) => {
      e.preventDefault();
      area.focus();
      document.execCommand(c, false, arg);
      changed();
    };
    const coaching = (e) => {
      e.preventDefault();
      area.focus();
      document.execCommand('insertHTML', false, '<p><b>Coaching-Punkte:</b></p><ul><li>&#8203;</li></ul>');
      changed();
    };
    const tb = h('div', { class: 'rt-toolbar' },
      h('button', { type: 'button', title: 'Fett', onmousedown: cmd('bold') }, icon('bold', 15)),
      h('button', { type: 'button', title: 'Kursiv', onmousedown: cmd('italic') }, icon('italic', 15)),
      h('button', { type: 'button', title: 'Aufzählung', onmousedown: cmd('insertUnorderedList') }, icon('list', 15)),
      h('button', { type: 'button', title: 'Nummerierte Liste', onmousedown: cmd('insertOrderedList') }, icon('olist', 15)),
      h('span', { class: 'rt-sep' }),
      h('button', { type: 'button', title: 'Abschnitt Coaching-Punkte einfügen', onmousedown: coaching, class: 'rt-text' }, icon('target', 14), 'Coaching-Punkte'));
    // Touch-Geräte: mousedown kommt dort zuverlässig nach touchstart, Fokus bleibt erhalten.
    return h('div', { class: 'rt' }, tb, area);
  }

  /** Bild-Bereich: anzeigen, einfügen, Datei wählen, entfernen. */
  function imageZone(imgId, onImage) {
    const zone = h('div', { class: 'img-zone', tabindex: '0' });
    const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });

    const take = async (blob) => {
      if (!blob) return;
      zone.classList.add('busy');
      try {
        const id = await Images.fromBlob(blob);
        imgId = id;
        onImage(id);
        draw();
      } catch (err) {
        U.toast(err.message, 'err');
      } finally {
        zone.classList.remove('busy');
      }
    };
    zone.take = take;

    fileInput.addEventListener('change', () => take(fileInput.files[0]));
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('drag');
      const f = [...(e.dataTransfer.files || [])].find((x) => x.type.startsWith('image/'));
      take(f);
    });

    const pasteBtn = async () => {
      try { await take(await Images.blobFromClipboard()); } catch (err) { U.toast(err.message, 'err'); }
    };

    async function draw() {
      zone.innerHTML = '';
      const actions = h('div', { class: 'img-actions' },
        h('button', { type: 'button', class: 'btn small', onclick: pasteBtn }, icon('clipboard', 14), 'Einfügen'),
        h('button', { type: 'button', class: 'btn small', onclick: () => fileInput.click() }, icon('folder', 14), 'Datei'),
        imgId ? h('button', { type: 'button', class: 'btn small danger-ghost', title: 'Grafik entfernen', onclick: () => { imgId = null; onImage(null); draw(); } }, icon('trash', 14)) : null);
      if (imgId) {
        const im = h('img', { alt: 'Übungsgrafik' });
        zone.append(h('div', { class: 'img-preview' }, im), actions, fileInput);
        const src = await Store.getImage(imgId);
        if (src) im.src = src;
        else im.replaceWith(h('div', { class: 'img-missing' }, 'Grafik wird synchronisiert…'));
      } else {
        zone.append(
          h('div', { class: 'img-empty' },
            h('div', { class: 'img-empty-icon' }, icon('image', 26)),
            h('div', null, 'Grafik einfügen'),
            h('small', null, 'Strg+V · ⌘+V · hineinziehen')),
          actions, fileInput);
      }
    }
    draw();
    return zone;
  }

  /**
   * Übungs-Karte.
   * ex: {id,title,cat,dur,img,desc}
   * opts: {index, timeRange, onChange(ex), onMove(dir), onDelete, onDuplicate, onSaveLib, canUp, canDown, compact}
   */
  function exerciseCard(ex, opts) {
    const save = U.debounce(() => opts.onChange(ex), 350);
    const set = (k, v, now) => { ex[k] = v; now ? save.flush() : save(); };

    const durInput = h('input', { type: 'number', min: '0', max: '240', step: '1', inputmode: 'numeric', class: 'dur-input', value: ex.dur ?? 10 });
    const step = (d) => () => {
      const v = Math.max(0, (Number(durInput.value) || 0) + d);
      durInput.value = v;
      set('dur', v, true);
    };
    durInput.addEventListener('input', () => set('dur', Math.max(0, Number(durInput.value) || 0)));
    durInput.addEventListener('change', () => save.flush());

    const zone = imageZone(ex.img, (id) => set('img', id, true));

    const card = h('div', { class: 'ex-card', style: { '--c': Store.cat(ex.cat).color } },
      h('div', { class: 'ex-head' },
        opts.index != null ? h('span', { class: 'ex-num' }, String(opts.index + 1).padStart(2, '0')) : null,
        h('input', {
          class: 'ex-title', placeholder: 'Titel der Übung…', value: ex.title || '',
          oninput: (e) => set('title', e.target.value),
        }),
        h('div', { class: 'ex-tools' },
          opts.onMove ? h('button', { class: 'icon-btn', title: 'Nach oben', disabled: !opts.canUp, onclick: () => { save.flush(); opts.onMove(-1); } }, icon('up')) : null,
          opts.onMove ? h('button', { class: 'icon-btn', title: 'Nach unten', disabled: !opts.canDown, onclick: () => { save.flush(); opts.onMove(1); } }, icon('down')) : null,
          menuButton([
            opts.onDuplicate && ['Duplizieren', () => { save.flush(); opts.onDuplicate(); }, '', 'copy'],
            opts.onSaveLib && ['In Bibliothek speichern', () => { save.flush(); opts.onSaveLib(); }, '', 'book'],
            opts.onDelete && ['Löschen', () => { save.flush(); opts.onDelete(); }, 'danger', 'trash'],
          ]))),
      h('div', { class: 'ex-meta' },
        categorySelect(ex.cat, (id) => {
          set('cat', id, true);
          card.style.setProperty('--c', Store.cat(id).color);
        }),
        h('div', { class: 'dur' },
          h('button', { type: 'button', class: 'icon-btn', title: '−5 Min', onclick: step(-5) }, '−'),
          durInput,
          h('span', { class: 'dur-unit' }, 'Min'),
          h('button', { type: 'button', class: 'icon-btn', title: '+5 Min', onclick: step(5) }, '+')),
        opts.timeRange ? h('span', { class: 'ex-time' }, opts.timeRange) : null),
      h('div', { class: 'ex-body' },
        zone,
        richText(ex.desc, (html) => set('desc', html), 'Beschreibung: Ablauf, Organisation, Regeln, Varianten…')));

    // Bild per Strg+V irgendwo in der Karte
    card.addEventListener('paste', (e) => {
      const blob = Images.blobFromPaste(e);
      if (blob) {
        e.preventDefault();
        zone.take(blob);
      }
    });
    card.addEventListener('focusout', () => save.flush());
    return card;
  }

  function menuButton(items) {
    items = items.filter(Boolean);
    const wrap = h('div', { class: 'menu-wrap' });
    const btn = h('button', { class: 'icon-btn', title: 'Mehr', type: 'button' }, icon('more', 18));
    const menu = h('div', { class: 'menu' },
      items.map(([label, fn, cls, ic]) => h('button', { type: 'button', class: cls || '', onclick: () => { close(); fn(); } }, ic ? icon(ic, 15) : h('span', { class: 'ic' }), label)));
    const close = () => { wrap.classList.remove('open'); document.removeEventListener('pointerdown', outside, true); };
    const outside = (e) => !wrap.contains(e.target) && close();
    btn.addEventListener('click', () => {
      if (wrap.classList.toggle('open')) document.addEventListener('pointerdown', outside, true);
      else close();
    });
    wrap.append(btn, menu);
    return wrap;
  }

  return { exerciseCard, categorySelect, newCategory, menuButton, PALETTE };
})();
