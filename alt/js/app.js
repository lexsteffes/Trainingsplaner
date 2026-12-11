/* Haupt-App: Ansichten (Training, Liste, Kader, Bibliothek, Einstellungen). */
'use strict';

const App = (() => {
  const { h, icon } = U;
  const view = () => document.getElementById('view');
  let current = localStorage.getItem('tp.view') || 'training';
  let pendingRemote = false;

  const curId = () => localStorage.getItem('tp.current');
  const setCurId = (id) => (id ? localStorage.setItem('tp.current', id) : localStorage.removeItem('tp.current'));

  function go(v) {
    current = v;
    localStorage.setItem('tp.view', v);
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    pendingRemote = false;
    document.getElementById('brandTeam').textContent = Store.teamName() || 'Trainingsplaner';
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === current));
    const v = view();
    v.innerHTML = '';
    const fn = { training: trainingView, list: listView, squad: squadView, library: libraryView, settings: settingsView }[current] || trainingView;
    v.append(fn());
  }

  /* ================= Training ================= */
  function newTraining(from) {
    const last = Store.trainings()[0];
    const base = from || last;
    const t = {
      type: 'training', id: U.uid(),
      date: U.today(),
      start: base?.start || '18:00',
      place: base?.place || '',
      focus: from ? from.focus : '',
      notes: from ? from.notes || '' : '',
      exercises: from ? from.exercises.map((e) => ({ ...e, id: U.uid() })) : [],
      att: {},
    };
    Store.put(t);
    setCurId(t.id);
    return t;
  }

  function currentTraining() {
    let t = curId() && Store.get('training', curId());
    if (!t) {
      const list = Store.trainings();
      const upcoming = list.filter((x) => x.date >= U.today()).pop();
      t = upcoming || list[0] || null;
      if (t) setCurId(t.id);
    }
    return t;
  }

  function trainingView() {
    const t = currentTraining();
    if (!t) {
      return h('div', { class: 'empty card' },
        h('div', { class: 'empty-icon' }, icon('calendar', 30)),
        h('h2', null, 'Noch kein Training geplant'),
        h('button', { class: 'btn primary big', onclick: () => { newTraining(); render(); } }, icon('plus'), 'Neues Training'));
    }
    t.exercises = t.exercises || [];
    t.att = t.att || {};
    const save = () => Store.put(t);
    const saveSoon = U.debounce(save, 400);

    // --- Kopf ---
    const summary = h('div', { class: 'tr-summary' });
    const updateSummary = () => {
      const mins = Print.totalMin(t);
      summary.innerHTML = '';
      summary.append(
        h('span', { class: 'chip' }, '⏱ ', h('b', null, mins + ' Min')),
        t.start ? h('span', { class: 'chip' }, `${t.start} – ${U.addMinutes(t.start, mins)}`) : null,
        h('span', { class: 'chip' }, `${t.exercises.length} Übungen`));
      let clock = t.start;
      exList.querySelectorAll('.ex-card').forEach((card, i) => {
        const e = t.exercises[i];
        const el = card.querySelector('.ex-time');
        if (el && e) el.textContent = clock ? `${clock} – ${U.addMinutes(clock, Number(e.dur) || 0)}` : '';
        if (clock && e) clock = U.addMinutes(clock, Number(e.dur) || 0);
      });
    };
    const field = (label, input, cls) => h('label', { class: 'field ' + (cls || '') }, h('span', null, label), input);
    const bind = (k, attrs) => {
      const el = h(attrs.tag || 'input', { class: 'input', ...attrs, tag: null, value: t[k] || '' });
      el.addEventListener('input', () => { t[k] = el.value; saveSoon(); if (k === 'start') updateSummary(); });
      el.addEventListener('change', () => { saveSoon.flush(); if (k === 'date') render(); });
      return el;
    };

    const head = h('div', { class: 'card tr-head' },
      h('div', { class: 'tr-head-top' },
        h('div', null,
          h('div', { class: 'kicker' }, 'Trainingseinheit'),
          h('h1', { class: 'tr-title' }, U.fmtDate(t.date, true))),
        h('div', { class: 'tr-actions' },
          h('button', { class: 'btn primary', onclick: () => { saveSoon.flush(); preview(t); } }, icon('printer'), 'Vorschau & PDF'),
          Editor.menuButton([
            ['Neues Training', () => { saveSoon.flush(); newTraining(); render(); U.toast('Neues Training angelegt'); }, '', 'plus'],
            ['Als Vorlage duplizieren', () => { saveSoon.flush(); newTraining(t); render(); U.toast('Kopie angelegt (Datum heute)'); }, '', 'copy'],
            ['Alle Trainings', () => go('list'), '', 'calendar'],
            ['Training löschen', () => {
              if (!confirm('Dieses Training wirklich löschen?')) return;
              Store.remove('training', t.id); setCurId(null); render();
            }, 'danger', 'trash'],
          ]))),
      h('div', { class: 'tr-fields' },
        field('Datum', bind('date', { type: 'date' })),
        field('Beginn', bind('start', { type: 'time', step: 300 })),
        field('Ort / Platz', bind('place', { placeholder: 'z.B. Kunstrasen 2' })),
        field('Schwerpunkt / Prinzipien', bind('focus', { placeholder: 'z.B. Aufbau gegen Pressing' }), 'wide'),
        field('Notizen (optional)', bind('notes', { tag: 'textarea', rows: 1, placeholder: 'Material, Hinweise ans Team…' }), 'full')),
      summary);

    // --- Übungen ---
    const exList = h('div', { class: 'ex-list' });
    const drawExercises = () => {
      exList.innerHTML = '';
      t.exercises.forEach((ex, i) => {
        exList.append(Editor.exerciseCard(ex, {
          index: i,
          timeRange: ' ',
          canUp: i > 0,
          canDown: i < t.exercises.length - 1,
          onChange: () => { save(); updateSummary(); },
          onMove: (d) => {
            const [x] = t.exercises.splice(i, 1);
            t.exercises.splice(i + d, 0, x);
            save(); drawExercises();
          },
          onDuplicate: () => { t.exercises.splice(i + 1, 0, { ...ex, id: U.uid() }); save(); drawExercises(); },
          onSaveLib: () => saveToLibrary(ex),
          onDelete: () => {
            if (!confirm(`Übung „${ex.title || i + 1}“ löschen?`)) return;
            t.exercises.splice(i, 1); save(); drawExercises();
          },
        }));
      });
      updateSummary();
    };
    const addRow = h('div', { class: 'add-row' },
      h('button', { class: 'btn add', onclick: () => {
        t.exercises.push({ id: U.uid(), title: '', cat: t.exercises.length ? '' : 'warmup', dur: 15, img: null, desc: '' });
        save(); drawExercises();
        const cards = exList.querySelectorAll('.ex-title');
        cards[cards.length - 1]?.focus();
      } }, icon('plus'), 'Übung hinzufügen'),
      h('button', { class: 'btn add', onclick: () => pickFromLibrary((lib) => {
        t.exercises.push({ id: U.uid(), title: lib.title, cat: lib.cat, dur: lib.dur, img: lib.img, desc: lib.desc });
        save(); drawExercises();
        U.toast('Übung eingefügt');
      }) }, icon('book'), 'Aus Bibliothek'));

    drawExercises();

    return h('div', { class: 'training-layout' },
      h('section', { class: 'main-col' }, head, exList, addRow),
      h('aside', { class: 'att-col' }, attendancePanel(t, save, updateSummary)));
  }

  function attendancePanel(t, save, onChange) {
    const wrap = h('div', { class: 'card att' });
    const REASONS = ['krank', 'verletzt', 'Schule', 'Arbeit', 'Urlaub', 'privat'];
    const dl = h('datalist', { id: 'reasons' }, REASONS.map((r) => h('option', { value: r })));

    const draw = () => {
      wrap.innerHTML = '';
      const players = Store.players();
      const c = Print.attCounts(t);
      const set = (pid, s) => {
        const cur = t.att[pid] || {};
        t.att[pid] = { ...cur, s: cur.s === s ? '' : s };
        save(); draw(); onChange && onChange();
      };
      wrap.append(
        h('div', { class: 'att-head' },
          h('h3', null, 'Anwesenheit'),
          h('div', { class: 'att-sum' },
            h('span', { class: 'yes' }, c.yes), h('span', { class: 'no' }, c.no),
            h('span', { class: 'maybe' }, c.maybe), h('span', { class: 'muted' }, '/ ' + c.total))),
        players.length ? h('div', { class: 'att-quick' },
          h('button', { class: 'btn small', onclick: () => { players.forEach((p) => { if (!t.att[p.id]?.s) t.att[p.id] = { s: 'yes' }; }); save(); draw(); } }, 'Offene auf ', icon('check', 13), ' setzen'),
          h('button', { class: 'btn small ghost', onclick: () => { if (confirm('Alle Rückmeldungen zurücksetzen?')) { t.att = {}; save(); draw(); } } }, 'Zurücksetzen')) : null,
        dl);

      if (!players.length) {
        wrap.append(h('p', { class: 'muted' }, 'Noch keine Spielerinnen. Lege sie unten oder unter „Kader“ an.'));
      }
      const list = h('div', { class: 'att-list' });
      for (const p of players) {
        const a = t.att[p.id] || {};
        const reason = (a.s === 'no' || a.s === 'maybe')
          ? h('input', { class: 'att-reason', list: 'reasons', placeholder: 'Grund…', value: a.r || '',
            oninput: (e) => { t.att[p.id] = { ...t.att[p.id], r: e.target.value }; save(); } })
          : null;
        list.append(h('div', { class: 'att-row' + (a.s ? ' s-' + a.s : '') },
          h('span', { class: 'pos-badge pos-' + p.pos }, p.pos),
          h('span', { class: 'att-name' }, p.name),
          h('div', { class: 'seg' },
            h('button', { class: 'yes' + (a.s === 'yes' ? ' on' : ''), title: 'Kommt', onclick: () => set(p.id, 'yes') }, icon('check', 15)),
            h('button', { class: 'no' + (a.s === 'no' ? ' on' : ''), title: 'Kommt nicht', onclick: () => set(p.id, 'no') }, icon('x', 15)),
            h('button', { class: 'maybe' + (a.s === 'maybe' ? ' on' : ''), title: 'Unsicher', onclick: () => set(p.id, 'maybe') }, '?')),
          reason));
      }
      wrap.append(list, quickAddPlayer(draw));
    };
    draw();
    return wrap;
  }

  function quickAddPlayer(after) {
    const pos = h('select', { class: 'input pos-select' }, U.POS.map((p) => h('option', { value: p.id }, p.id)));
    pos.value = localStorage.getItem('tp.lastPos') || 'MF';
    const name = h('input', { class: 'input', placeholder: 'Name…' });
    const add = () => {
      if (!name.value.trim()) return name.focus();
      Store.put({ type: 'player', id: U.uid(), name: name.value.trim(), pos: pos.value, number: '' });
      localStorage.setItem('tp.lastPos', pos.value);
      name.value = '';
      after();
      setTimeout(() => document.querySelector('.quick-add input')?.focus(), 0);
    };
    name.addEventListener('keydown', (e) => e.key === 'Enter' && add());
    return h('div', { class: 'quick-add' }, pos, name, h('button', { class: 'btn primary', onclick: add, title: 'Hinzufügen' }, '+'));
  }

  /* ================= Druckvorschau ================= */
  async function preview(t) {
    const root = document.getElementById('printRoot');
    const oldTitle = document.title;
    document.title = `Training ${t.date} ${Store.teamName()}`.trim();
    const info = h('span', { class: 'pv-info' }, 'Wird erstellt…');
    const close = () => {
      bar.remove(); root.innerHTML = '';
      document.body.classList.remove('previewing');
      document.title = oldTitle;
      window.removeEventListener('resize', fit);
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => e.key === 'Escape' && close();
    const bar = h('div', { class: 'pv-bar' },
      h('button', { class: 'btn ghost', onclick: close }, icon('back'), 'Zurück'),
      info,
      h('button', { class: 'btn primary', onclick: () => window.print() }, icon('printer'), 'Drucken / PDF'));
    document.body.append(bar);
    document.body.classList.add('previewing');
    document.addEventListener('keydown', onKey);
    const fit = () => {
      const s = Math.min(1, (window.innerWidth - 24) / (210 * 96 / 25.4));
      root.style.setProperty('--pv-scale', s);
    };
    window.addEventListener('resize', fit);
    fit();
    const res = await Print.render(t, root);
    const pct = Math.round(res.density * 100);
    info.className = 'pv-info' + (res.fits ? '' : ' warn');
    info.textContent = res.fits
      ? `${res.pages} Seite${res.pages > 1 ? 'n' : ''}${res.pages === 2 ? ' (Vorder- und Rückseite)' : ''}` + (pct < 100 ? ' · automatisch verkleinert' : '')
      : `${res.pages} Seiten – passt nicht auf ein Blatt. Beschreibungen kürzen oder Grafiken entfernen.`;
  }

  /* ================= Bibliothek ================= */
  function saveToLibrary(ex) {
    Store.put({ type: 'lib', id: U.uid(), title: ex.title, cat: ex.cat, dur: ex.dur, img: ex.img, desc: ex.desc });
    U.toast('In Bibliothek gespeichert');
  }

  function libFilterBar(state, onChange) {
    const q = h('input', { class: 'input', type: 'search', placeholder: 'Suchen…', value: state.q || '' });
    q.addEventListener('input', () => { state.q = q.value; onChange(); });
    const cat = h('select', { class: 'input' }, h('option', { value: '' }, 'Alle Kategorien'), Store.categories().map((c) => h('option', { value: c.id }, c.name)));
    cat.value = state.cat || '';
    cat.addEventListener('change', () => { state.cat = cat.value; onChange(); });
    return h('div', { class: 'filter-bar' }, q, cat);
  }
  const libMatches = (state) => (l) =>
    (!state.cat || l.cat === state.cat) &&
    (!state.q || (l.title + ' ' + (l.desc || '').replace(/<[^>]*>/g, ' ')).toLowerCase().includes(state.q.toLowerCase()));
  const libSorted = () => Store.all('lib').sort((a, b) => (a.title || '').localeCompare(b.title || '', 'de'));

  function thumb(imgId) {
    const el = h('div', { class: 'thumb' });
    if (imgId) Store.getImage(imgId).then((src) => src && el.append(h('img', { src, alt: '' })));
    else el.textContent = '—';
    return el;
  }

  function pickFromLibrary(onPick) {
    const state = {};
    const list = h('div', { class: 'pick-list' });
    const draw = () => {
      list.innerHTML = '';
      const items = libSorted().filter(libMatches(state));
      if (!items.length) list.append(h('p', { class: 'muted' }, Store.all('lib').length ? 'Nichts gefunden.' : 'Die Bibliothek ist noch leer. Speichere Übungen über das ⋯-Menü einer Übung.'));
      for (const l of items) {
        const c = Store.cat(l.cat);
        list.append(h('button', { class: 'pick-row', onclick: () => { close(); onPick(l); } },
          thumb(l.img),
          h('div', { class: 'pick-text' },
            h('b', null, l.title || '(ohne Titel)'),
            h('div', null, h('span', { class: 'cat-dot', style: { background: c.color } }), ` ${c.name} · ${l.dur || 0} Min`))));
      }
    };
    const close = U.modal('Übung aus Bibliothek', h('div', null, libFilterBar(state, draw), list), { wide: true });
    draw();
  }

  function libraryView() {
    const state = {};
    const list = h('div', { class: 'lib-list' });
    const draw = () => {
      list.innerHTML = '';
      const items = libSorted().filter(libMatches(state));
      if (!items.length) {
        list.append(h('div', { class: 'empty card' },
          h('div', { class: 'empty-icon' }, icon('book', 30)),
          h('p', null, Store.all('lib').length ? 'Nichts gefunden.' : 'Hier sammelst du deine Lieblingsübungen. Im Training über ⋯ → „In Bibliothek speichern“, oder direkt hier anlegen.')));
      }
      for (const l of items) {
        list.append(Editor.exerciseCard(l, {
          onChange: (x) => Store.put(x),
          onDuplicate: () => { Store.put({ ...l, id: U.uid(), title: (l.title || '') + ' (Kopie)' }); draw(); },
          onDelete: () => { if (confirm(`„${l.title || 'Übung'}“ aus der Bibliothek löschen?`)) { Store.remove('lib', l.id); draw(); } },
        }));
      }
    };
    draw();
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('h1', null, 'Übungsbibliothek'),
        h('button', { class: 'btn primary', onclick: () => {
          Store.put({ type: 'lib', id: U.uid(), title: '', cat: '', dur: 15, img: null, desc: '' });
          state.q = ''; state.cat = ''; render();
        } }, icon('plus'), 'Neue Übung')),
      libFilterBar(state, draw), list);
  }

  /* ================= Liste ================= */
  function listView() {
    const all = Store.trainings();
    const today = U.today();
    const upcoming = all.filter((t) => t.date >= today).reverse();
    const past = all.filter((t) => t.date < today);
    const row = (t) => {
      const c = Print.attCounts(t);
      const mins = Print.totalMin(t);
      const d = U.parseDate(t.date);
      return h('div', { class: 'tr-row card' + (t.id === curId() ? ' current' : ''), onclick: (e) => {
        if (e.target.closest('.menu-wrap')) return;
        setCurId(t.id); go('training');
      } },
        h('div', { class: 'tr-date' }, h('small', null, d ? U.WD[d.getDay()].slice(0, 2) : ''), h('b', null, d ? d.getDate() : '?'), h('small', null, d ? d.toLocaleDateString('de', { month: 'short' }) : '')),
        h('div', { class: 'tr-info' },
          h('b', null, t.focus || 'Training ohne Schwerpunkt'),
          h('div', { class: 'cat-strip' }, (t.exercises || []).map((e) => h('span', { style: { background: Store.cat(e.cat).color, flex: Math.max(1, Number(e.dur) || 1) }, title: `${e.title} (${e.dur}')` }))),
          h('div', { class: 'muted small' }, `${t.start || ''} · ${mins} Min · ${(t.exercises || []).length} Übungen${t.place ? ' · ' + t.place : ''}`)),
        h('div', { class: 'tr-att' }, h('span', { class: 'yes' }, icon('check', 13), c.yes), h('span', { class: 'no' }, icon('x', 13), c.no), c.maybe ? h('span', { class: 'maybe' }, '? ' + c.maybe) : null),
        Editor.menuButton([
          ['Als Vorlage duplizieren', () => { newTraining(t); go('training'); }, '', 'copy'],
          ['Löschen', () => { if (confirm('Training löschen?')) { Store.remove('training', t.id); render(); } }, 'danger', 'trash'],
        ]));
    };
    return h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('h1', null, 'Alle Trainings'),
        h('button', { class: 'btn primary', onclick: () => { newTraining(); go('training'); } }, icon('plus'), 'Neues Training')),
      upcoming.length ? [h('h2', { class: 'section-title' }, 'Geplant'), upcoming.map(row)] : null,
      past.length ? [h('h2', { class: 'section-title' }, 'Vergangen'), past.map(row)] : null,
      !all.length ? h('div', { class: 'empty card' }, h('p', null, 'Noch keine Trainings.')) : null);
  }

  /* ================= Kader ================= */
  function squadView() {
    const team = Store.team();
    const trainings = Store.trainings().filter((t) => t.date <= U.today());
    const stats = (pid) => {
      let yes = 0, n = 0;
      for (const t of trainings) {
        const s = t.att?.[pid]?.s;
        if (s) { n++; if (s === 'yes') yes++; }
      }
      return n ? { pct: Math.round((yes / n) * 100), yes, n } : null;
    };
    const teamName = h('input', { class: 'input big-inline', value: team.name || '', placeholder: 'Name der Mannschaft (optional)' });
    teamName.addEventListener('change', () => {
      Store.put({ ...Store.team(), name: teamName.value.trim() });
      document.getElementById('brandTeam').textContent = Store.teamName() || 'Trainingsplaner';
    });

    const list = h('div', { class: 'squad-list' });
    const draw = () => {
      list.innerHTML = '';
      const players = Store.players();
      for (const pos of U.POS) {
        const group = players.filter((p) => (p.pos || 'MF') === pos.id);
        if (!group.length) continue;
        list.append(h('h2', { class: 'section-title' }, `${pos.name} (${group.length})`));
        for (const p of group) {
          const st = stats(p.id);
          const upd = (k) => (e) => { p[k] = e.target.value; Store.put(p); if (k === 'pos') draw(); };
          list.append(h('div', { class: 'player-row card' },
            h('select', { class: 'input pos-select pos-' + p.pos, value: p.pos, onchange: upd('pos') }, U.POS.map((x) => h('option', { value: x.id, selected: x.id === p.pos }, x.id))),
            h('input', { class: 'input num', placeholder: 'Nr.', inputmode: 'numeric', value: p.number || '', onchange: upd('number') }),
            h('input', { class: 'input name', value: p.name, onchange: upd('name') }),
            h('div', { class: 'stat', title: st ? `${st.yes} von ${st.n} Trainings dabei` : 'Noch keine Daten' },
              st ? [h('div', { class: 'bar' }, h('span', { style: { width: st.pct + '%' } })), h('small', null, st.pct + '%')] : h('small', { class: 'muted' }, '–')),
            h('button', { class: 'icon-btn danger-ghost', title: 'Entfernen', onclick: () => {
              if (confirm(`${p.name} aus dem Kader entfernen?`)) { Store.remove('player', p.id); draw(); }
            } }, icon('trash'))));
        }
      }
      if (!players.length) list.append(h('div', { class: 'empty card' }, h('p', null, 'Füge oben deine Spielerinnen hinzu.')));
    };
    draw();
    return h('div', { class: 'page narrow' },
      h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'kicker' }, 'Mannschaft'), teamName)),
      h('div', { class: 'card add-player' }, h('h3', null, 'Spielerin hinzufügen'), quickAddPlayer(draw)),
      h('p', { class: 'muted small' }, 'Die Balken zeigen die Trainingsbeteiligung (bisherige Trainings mit Rückmeldung).'),
      list);
  }

  /* ================= Einstellungen ================= */
  function syncSection() {
    const c = Sync.cfg() || {};
    const host = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
    const owner = h('input', { class: 'input', placeholder: 'GitHub-Benutzername', value: c.owner || host, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
    const repo = h('input', { class: 'input', value: c.repo || 'trainingsplaner-daten', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
    const token = h('input', { class: 'input mono', type: 'password', placeholder: 'Schlüssel (github_pat_…) oder Verbindungscode', autocomplete: 'off', spellcheck: 'false' });
    const msg = h('div', { class: 'sync-msg' });
    const showStatus = () => {
      if (!msg.isConnected && msg.dataset.shown) return;
      msg.dataset.shown = '1';
      const s = Sync.status();
      msg.className = 'sync-msg ' + s.state;
      msg.textContent = Sync.configured() ? `${s.msg || 'Bereit'} · letzter Abgleich ${U.fmtAgo(Sync.lastSync())}` : '';
    };
    Sync.onStatus(showStatus);

    const connect = async () => {
      let cfg = { owner: owner.value.trim(), repo: repo.value.trim(), token: token.value.trim() };
      const code = Sync.decodeCode(cfg.token);
      if (code) cfg = code;
      if (!cfg.token) return U.toast('Bitte den Schlüssel einfügen', 'err');
      if (!cfg.owner || !cfg.repo) return U.toast('Bitte GitHub-Name und Datenordner prüfen (Erweitert)', 'err');
      msg.className = 'sync-msg'; msg.textContent = 'Verbinde…';
      const r = await Sync.test(cfg);
      if (!r.ok) { msg.className = 'sync-msg error'; msg.textContent = r.msg; return; }
      if (r.warn) alert(r.warn);
      U.toast('Verbunden');
      await Sync.run();
      render();
    };

    const copyCode = async () => {
      const code = Sync.encodeCode(Sync.cfg());
      try {
        await navigator.clipboard.writeText(code);
        U.toast('Verbindungscode kopiert');
      } catch (e) {
        const ta = h('textarea', { class: 'input mono', rows: 4, readonly: true }, code);
        U.modal('Verbindungscode', h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Code markieren und kopieren:'), ta));
        ta.select();
      }
    };

    const ext = (href, label) => h('a', { class: 'btn', href, target: '_blank', rel: 'noopener' }, label, icon('external', 14));
    const head = h('div', { class: 'block-head' }, h('h2', null, icon('cloud', 18), 'Synchronisierung'), msg);

    if (Sync.configured()) {
      showStatus();
      const cur = Sync.cfg();
      return h('div', { class: 'card settings-block' }, head,
        h('p', { class: 'muted' }, 'Dieses Gerät gleicht seine Daten automatisch mit dem privaten Datenordner ', h('b', null, `${cur.owner}/${cur.repo}`), ' ab.'),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', onclick: () => Sync.run() }, icon('refresh'), 'Jetzt abgleichen'),
          h('button', { class: 'btn', onclick: copyCode }, icon('key'), 'Code für weiteres Gerät kopieren'),
          h('button', { class: 'btn ghost', onclick: () => {
            if (confirm('Synchronisierung auf diesem Gerät trennen? (Die Daten bleiben auf dem Gerät.)')) { Sync.setCfg(null); Sync.run(); render(); }
          } }, 'Trennen')),
        h('p', { class: 'muted small' }, 'Weiteres Gerät: Code hier kopieren, an dich selbst schicken (z.B. per AirDrop oder Notiz) und dort unter Einstellungen → Synchronisierung einfügen. Der Code ist wie ein Passwort – nicht weitergeben.'));
    }

    const o = () => owner.value.trim();
    const repoUrl = () => `https://github.com/new?name=${encodeURIComponent(repo.value.trim())}&visibility=private&description=${encodeURIComponent('Daten der Trainingsplaner-App')}`;
    const tokenUrl = () => `https://github.com/settings/personal-access-tokens/new?name=Trainingsplaner&description=${encodeURIComponent('Synchronisierung der Trainingsplaner-App')}${o() ? '&target_name=' + encodeURIComponent(o()) : ''}&expires_in=none&contents=write`;
    const step = (n, title, body) => h('div', { class: 'step' }, h('div', { class: 'step-n' }, n), h('div', { class: 'step-body' }, h('div', { class: 'step-title' }, title), body));

    return h('div', { class: 'card settings-block' }, head,
      h('p', { class: 'muted' }, 'Damit iPad, Laptop und Computer dieselben Trainings sehen, braucht die App einen gemeinsamen Speicherort im Internet. Das ist ein ', h('b', null, 'privater Ordner in deinem GitHub-Konto'), ', den nur du sehen kannst. Der Schlüssel erlaubt der App, ausschließlich in diesen Ordner zu schreiben.'),
      h('div', { class: 'callout' }, h('b', null, 'Schon auf einem anderen Gerät eingerichtet? '), 'Dann nur den Verbindungscode unten bei Schritt 3 einfügen.'),
      step(1, 'Privaten Datenordner anlegen', h('div', { class: 'stack' },
        h('p', { class: 'muted small' }, 'Öffnet GitHub mit allem vorausgefüllt. Nur unten auf „Create repository“ klicken.'),
        h('div', null, h('a', { class: 'btn', target: '_blank', rel: 'noopener', href: '#', onclick: (e) => { e.currentTarget.href = repoUrl(); } }, 'Datenordner anlegen', icon('external', 14))))),
      step(2, 'Schlüssel erstellen', h('div', { class: 'stack' },
        h('p', { class: 'muted small' }, 'Bei „Repository access“ → „Only select repositories“ → ', h('b', null, repo.value), ' wählen. Prüfen, dass bei „Contents“ „Read and write“ steht. Dann „Generate token“ und den Schlüssel kopieren.'),
        h('div', null, h('a', { class: 'btn', target: '_blank', rel: 'noopener', href: '#', onclick: (e) => { e.currentTarget.href = tokenUrl(); } }, 'Schlüssel erstellen', icon('external', 14))))),
      step(3, 'Schlüssel einfügen', h('div', { class: 'stack' },
        h('div', { class: 'inline-form' }, token, h('button', { class: 'btn primary', onclick: connect }, 'Verbinden')),
        h('details', { class: 'adv' }, h('summary', null, 'Erweitert'),
          h('div', { class: 'form-grid' },
            h('label', { class: 'field' }, h('span', null, 'GitHub-Benutzername'), owner),
            h('label', { class: 'field' }, h('span', null, 'Datenordner (Repository)'), repo))))));
  }

  function categoriesSection() {
    const list = h('div', { class: 'cat-list' });
    const draw = () => {
      list.innerHTML = '';
      const cats = Store.categories();
      cats.forEach((c, i) => {
        const move = (d) => () => {
          const other = cats[i + d];
          cats.splice(i, 1); cats.splice(i + d, 0, c);
          cats.forEach((x, j) => { if (x.order !== j || x === c || x === other) { x.order = j; Store.put(x); } });
          draw();
        };
        list.append(h('div', { class: 'cat-row' },
          h('input', { type: 'color', value: c.color, onchange: (e) => { c.color = e.target.value; Store.put(c); } }),
          h('input', { class: 'input', value: c.name, onchange: (e) => { if (e.target.value.trim()) { c.name = e.target.value.trim(); Store.put(c); } } }),
          h('button', { class: 'icon-btn', disabled: i === 0, onclick: move(-1) }, icon('up')),
          h('button', { class: 'icon-btn', disabled: i === cats.length - 1, onclick: move(1) }, icon('down')),
          h('button', { class: 'icon-btn danger-ghost', title: 'Löschen', onclick: () => { if (confirm(`Kategorie „${c.name}“ löschen?`)) { Store.remove('cat', c.id); draw(); } } }, icon('trash'))));
      });
    };
    draw();
    return h('div', { class: 'card settings-block' },
      h('h2', null, icon('tag', 18), 'Kategorien'),
      list,
      h('button', { class: 'btn', onclick: () => {
        const name = prompt('Name der neuen Kategorie:');
        if (name && name.trim()) { Editor.newCategory(name.trim()); draw(); }
      } }, '+ Kategorie'));
  }

  async function exportBackup() {
    const images = {};
    for (const id of Store.usedImageIds()) {
      const d = await Store.getImage(id);
      if (d) images[id] = d;
    }
    const data = { app: 'trainingsplaner', version: 1, exportedAt: new Date().toISOString(), records: Store.exportAll(), images };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `trainingsplaner-backup-${U.today()}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function importBackup() {
    const inp = h('input', { type: 'file', accept: '.json,application/json' });
    inp.addEventListener('change', async () => {
      try {
        const data = JSON.parse(await inp.files[0].text());
        if (data.app !== 'trainingsplaner') throw new Error('Keine Trainingsplaner-Sicherung');
        for (const [id, d] of Object.entries(data.images || {})) await Store.putImage(id, d);
        const n = await Store.mergeRemote(data.records || []);
        U.toast(`${n} Einträge übernommen`);
        Sync.configured() && Sync.run();
        render();
      } catch (e) { U.toast('Import fehlgeschlagen: ' + e.message, 'err'); }
    });
    inp.click();
  }

  function settingsView() {
    const team = Store.team();
    const name = h('input', { class: 'input', value: team.name || '', placeholder: 'optional – erscheint oben auf dem PDF' });
    name.addEventListener('change', () => { Store.put({ ...Store.team(), name: name.value.trim() }); render(); });
    return h('div', { class: 'page narrow' },
      h('div', { class: 'page-head' }, h('h1', null, 'Einstellungen')),
      h('div', { class: 'card settings-block' },
        h('h2', null, icon('users', 18), 'Mannschaft'),
        h('label', { class: 'field' }, h('span', null, 'Name der Mannschaft'), name)),
      syncSection(),
      categoriesSection(),
      h('div', { class: 'card settings-block' },
        h('h2', null, icon('download', 18), 'Sicherung'),
        h('p', { class: 'muted' }, 'Zusätzliche Sicherung als Datei (inkl. Grafiken) – z.B. vor Saisonende.'),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', onclick: exportBackup }, icon('download'), 'Sicherung herunterladen'),
          h('button', { class: 'btn', onclick: importBackup }, icon('upload'), 'Sicherung einlesen'))),
      h('div', { class: 'card settings-block' },
        h('h2', null, icon('phone', 18), 'Als App installieren'),
        h('ul', { class: 'muted' },
          h('li', null, h('b', null, 'iPad / iPhone: '), 'in Safari öffnen → Teilen-Symbol → „Zum Home-Bildschirm“.'),
          h('li', null, h('b', null, 'Windows / Mac (Chrome oder Edge): '), 'in der Adresszeile auf das Installieren-Symbol ⊕ klicken.'),
          h('li', null, h('b', null, 'Mac (Safari): '), 'Ablage → „Zum Dock hinzufügen“.')),
        h('p', { class: 'muted small' }, 'Version ' + APP_VERSION)));
  }

  /* ================= Start ================= */
  function onRemote() {
    const a = document.activeElement;
    const editing = a && view().contains(a) && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName));
    if (editing || document.body.classList.contains('previewing') || document.querySelector('.modal-overlay')) {
      pendingRemote = true;
      return;
    }
    render();
  }

  function syncPill() {
    const pill = document.getElementById('syncPill');
    const upd = (s) => {
      pill.className = 'sync-pill ' + s.state;
      pill.querySelector('.txt').textContent = { local: 'Nur lokal', syncing: 'Sync…', ok: 'Synchron', offline: 'Offline', error: 'Sync-Fehler' }[s.state] || '';
      pill.title = s.msg || '';
    };
    upd(Sync.status());
    Sync.onStatus(upd);
    pill.addEventListener('click', () => go('settings'));
  }

  async function init() {
    await Store.init();
    document.getElementById('tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-view]');
      if (b) go(b.dataset.view);
    });
    Store.onChange((info) => info.remote && onRemote());
    document.addEventListener('focusout', () => setTimeout(() => pendingRemote && onRemote(), 600));
    syncPill();
    render();
    Sync.start();

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').then((reg) => {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          nw && nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              const b = h('button', { class: 'update-banner', onclick: () => location.reload() }, 'Neue Version verfügbar – tippen zum Aktualisieren');
              document.body.append(b);
            }
          });
        });
      }).catch((e) => console.warn('SW', e));
    }
  }

  return { init, render };
})();

const APP_VERSION = '1.1.0'; // zusammen mit VERSION in sw.js erhöhen
document.addEventListener('DOMContentLoaded', () => App.init().catch((e) => {
  document.getElementById('view').textContent = 'Fehler beim Start: ' + e.message;
  console.error(e);
}));
