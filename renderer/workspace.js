'use strict';

// The index holds references to the current tree only. Do not retain course
// names, content, filesystem paths or credentials in the layout preferences.
let entries = [];
let latest = [];
let matches = [];
let activeMatch = 0;

function refreshLibrary() {
  entries = [];
  function walk(nodes, path) {
    for (const node of nodes) {
      const label = path.join(' / ');
      entries.push({ node, course: label || '根目录', key: (label + ' ' + node.name).toLocaleLowerCase() });
      if (node.children?.length) walk(node.children, [...path, node.name]);
    }
  }
  walk(state.tree, []);
  const index = new Map(entries.map(entry => [entry.node.id, entry]));
  const recent = latest.map(id => index.get(id)).filter(Boolean);
  const notes = recent.length ? recent : entries.filter(entry => entry.node.kind === 'note');
  el('return-list').replaceChildren();
  el('start-list').hidden = Boolean(notes.length);
  el('return-title').textContent = recent.length ? '最近打开' : notes.length ? '课程笔记' : '开始学习';
  el('browse').hidden = !entries.length;
  for (const entry of notes.slice(0, 5)) {
    const row = resultRow(entry, 'button');
    row.addEventListener('click', () => chooseEntry(entry));
    el('return-list').append(row);
  }
  if (state.openNote) setCourse(index.get(state.openNote.id)?.course);
  else setFocusMode(false);
  if (el('finder').open) findMatches();
}

function resultRow(entry, tag) {
  const row = document.createElement(tag);
  row.dataset.icon = entry.node.kind === 'note' ? 'file-text' : 'folder';
  const name = document.createElement('strong');
  name.textContent = entry.node.name;
  const folder = document.createElement('span');
  folder.textContent = entry.course;
  row.append(name, folder);
  return row;
}

function chooseEntry({ node }) {
  if (el('finder').open) el('finder').close();
  if (node.kind === 'folder') setLibrary(true);
  selectNode(node).catch(fail);
}

function highlightMatch(index) {
  if (!matches.length) return;
  activeMatch = (index + matches.length) % matches.length;
  const rows = el('matches').children;
  for (let i = 0; i < rows.length; i++) rows[i].setAttribute('aria-selected', String(i === activeMatch));
  el('query').setAttribute('aria-activedescendant', rows[activeMatch].id);
  rows[activeMatch].scrollIntoView({ block: 'nearest' });
}

function findMatches() {
  const terms = el('query').value.trim().toLocaleLowerCase().split(/\s+/);
  const results = entries.filter(entry => terms.every(term => entry.key.includes(term)));
  matches = results.slice(0, 80);
  el('query').removeAttribute('aria-activedescendant');
  const rows = matches.map((entry, index) => {
    const row = resultRow(entry, 'div');
    row.id = 'match-' + index;
    row.setAttribute('role', 'option');
    row.addEventListener('click', () => chooseEntry(entry));
    return row;
  });
  el('matches').replaceChildren(...rows);
  if (!rows.length) el('matches').append(hint(entries.length ? '没有找到匹配的课程或笔记' : '建好第一篇笔记后就可以搜索了'));
  el('result-count').textContent = results.length > matches.length ? '前 80 项，共 ' + results.length + ' 项' : results.length + ' 项';
  highlightMatch(0);
}

function openFinder() {
  el('query').value = '';
  el('finder').showModal();
  findMatches();
}

function setCourse(course = '根目录') {
  el('course-name').textContent = course;
  el('course-name').title = '所在课程 ' + course;
}

function showDocument(note) {
  latest = [note.id, ...latest.filter(id => id !== note.id)].slice(0, 5);
  try { localStorage.setItem('phonote.recent', JSON.stringify(latest)); } catch { /* Window-only history. */ }
  setCourse(entries.find(entry => entry.node.id === note.id)?.course);
  el('note-title').setAttribute('aria-label', note.name);
  el('film').hidden = !note.images?.length;
  el('film-count').textContent = String(note.images?.length || 0);
  el('note-images').scrollTop = el('note-images').scrollLeft = 0;
  if (overlay.matches || (compact.matches && document.querySelector('.tools > :not([hidden])'))) setLibrary(false);
  if (overlay.matches) dismissTools();
  el('note-body').scrollTop = 0;
  document.querySelector('.pages').scrollTop = 0;
  setReading(false);
  refreshBody();
}

function closeDocument() {
  state.openNote = null;
  el('note').classList.add('hidden');
  el('note-empty').classList.remove('hidden');
  el('note-body').value = '';
  el('note-images').replaceChildren();
  el('reader').replaceChildren();
  el('today').textContent = dayLabel();
  readingSelection = null;
  setFocusMode(false);
  resetAssistant();
  applyMode();
}

async function goHome() {
  if (overlay.matches) {
    dismissTools();
    setLibrary(false);
  }
  if (!state.openNote) return;
  const note = state.openNote;
  const editor = el('note-body');
  const serial = ++noteLoadSerial;
  ++treeSelectionSerial;
  editor.readOnly = true;
  try {
    await flushNoteEdits();
    if (serial !== noteLoadSerial || state.openNote !== note) return;
    state.treeSelection = findNode(note.id)?.parent_id || null;
    closeTreeEdit();
    closeDocument();
    renderTree();
    refreshLibrary();
    say('工作台已就绪');
  } finally {
    if (serial === noteLoadSerial) editor.readOnly = isReadonly();
  }
}

function dayLabel() {
  return new Date().toLocaleDateString('zh-CN', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
  });
}

function showSettingsSection(section) {
  if (section !== 'screens') stopRecording?.();
  for (const tab of document.querySelectorAll('[data-section]')) {
    const current = tab.dataset.section === section;
    tab.setAttribute('aria-current', String(current));
    el(tab.dataset.section).hidden = !current;
  }
  document.querySelector('.settings-body').scrollTop = 0;
}

function setFocusMode(enabled) {
  const button = el('focus-mode');
  document.body.classList.toggle('focused', enabled);
  button.setAttribute('aria-pressed', String(enabled));
  button.dataset.icon = enabled ? 'minimize-2' : 'maximize-2';
  button.title = (enabled ? '退出专注' : '专注模式') + '（Ctrl+Shift+F）';
}

function bindScenery() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  for (const print of document.querySelectorAll('.panorama')) {
    const set = (x, y) => {
      print.style.setProperty('--shift-x', x + 'px');
      print.style.setProperty('--shift-y', y + 'px');
    };
    // No animation loop. Let the compositor interpolate a few pixels on demand.
    print.addEventListener('pointermove', event => {
      if (reduced.matches || event.pointerType !== 'mouse') return;
      const box = print.getBoundingClientRect();
      set((.5 - (event.clientX - box.left) / box.width) * 15, (.5 - (event.clientY - box.top) / box.height) * 9);
    });
    print.addEventListener('pointerleave', () => set(0, 0));
  }
}

function bindFilm() {
  const strip = el('note-images');
  const toggle = el('toggle-film');
  const layout = el('film-layout');
  function arrange(side) {
    layout.setAttribute('aria-pressed', String(side));
    layout.title = side ? '改为横排截图' : '截图与正文并排';
    strip.scrollTop = strip.scrollLeft = 0;
  }
  arrange(preferredLayout('side-film', true));
  layout.addEventListener('click', () => {
    const side = layout.getAttribute('aria-pressed') !== 'true';
    arrange(side);
    rememberLayout('side-film', side);
  });
  const refresh = () => {
    const last = strip.scrollWidth - strip.clientWidth;
    el('film-prev').disabled = strip.scrollLeft < 1;
    el('film-next').disabled = strip.scrollLeft >= last - 1;
    el('film-prev').parentElement.hidden = last < 2;
  };
  for (const [id, direction] of [['film-prev', -1], ['film-next', 1]]) {
    el(id).addEventListener('click', () => {
      strip.scrollBy({ left: direction * strip.clientWidth * .85,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    });
  }
  toggle.addEventListener('click', () => {
    strip.hidden = !strip.hidden;
    toggle.setAttribute('aria-expanded', String(!strip.hidden));
  });
  new ResizeObserver(refresh).observe(strip);
  new MutationObserver(refresh).observe(strip, { childList: true });
  strip.addEventListener('scroll', refresh, { passive: true });
}

function bindPrints() {
  const choices = [...document.querySelectorAll('[data-print]')];
  function select(choice) {
    for (const option of choices) option.setAttribute('aria-pressed', String(option === choice));
    document.documentElement.dataset.palette = choice.dataset.print;
    el('print-picker').firstElementChild.textContent = choice.textContent;
  }
  let saved;
  try { saved = localStorage.getItem('phonote.palette'); } catch { /* Use the original print. */ }
  select(choices.find(option => option.dataset.print === saved) || choices[0]);
  for (const choice of choices) {
    choice.addEventListener('click', () => {
      if (choice.getAttribute('aria-pressed') === 'true') return;
      const root = document.documentElement;
      if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const box = choice.getBoundingClientRect();
        root.style.setProperty('--origin-x', (box.left + box.width / 2) + 'px');
        root.style.setProperty('--origin-y', (box.top + box.height / 2) + 'px');
        document.startViewTransition(() => select(choice));
      } else select(choice);
      try { localStorage.setItem('phonote.palette', choice.dataset.print); } catch { /* Window-only. */ }
    });
  }
  const minimal = el('hide-cover');
  minimal.checked = preferredLayout('compact-cover');
  document.body.classList.toggle('minimal', minimal.checked);
  minimal.addEventListener('change', () => {
    document.body.classList.toggle('minimal', minimal.checked);
    rememberLayout('compact-cover', minimal.checked);
  });
}

function bindWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem('phonote.recent'));
    if (Array.isArray(saved)) latest = saved.filter(id => typeof id === 'string').slice(0, 5);
  } catch { /* Start without history if storage is unavailable. */ }
  el('today').textContent = dayLabel();
  el('home').addEventListener('click', () => goHome().catch(fail));
  el('start-capture').addEventListener('click', () => el('capture').click());
  el('start-note').addEventListener('click', () => el('new-note').click());
  el('start-course').addEventListener('click', () => el('new-folder').click());
  el('start-screen').addEventListener('click', () => el('settings').click());
  el('start-ai').addEventListener('click', () => {
    if (!el('settings').disabled) openSettings(null, 'models');
  });
  for (const menu of document.querySelectorAll('.menu')) {
    menu.addEventListener('click', event => {
      if (event.target.closest('button')) menu.hidePopover();
    });
  }
  for (const tab of document.querySelectorAll('[data-section]')) {
    tab.addEventListener('click', () => {
      showSettingsSection(tab.dataset.section);
      if (tab.dataset.section === 'screens' && !el('cfg-display-options').children.length) refreshDisplayChoices();
    });
  }
  el('settings-form').addEventListener('invalid', event => {
    const section = event.target.closest('section');
    if (section?.hidden) showSettingsSection(section.id);
  }, true);
  el('browse').addEventListener('click', openFinder);
  el('search').addEventListener('click', openFinder);
  el('finder-close').addEventListener('click', () => el('finder').close());
  el('query').addEventListener('input', findMatches);
  el('query').addEventListener('keydown', event => {
    if (event.isComposing || !matches.length) return;
    switch (event.key) {
      case 'ArrowUp': highlightMatch(activeMatch - 1); break;
      case 'ArrowDown': highlightMatch(activeMatch + 1); break;
      case 'Enter': chooseEntry(matches[activeMatch]); break;
      default: return;
    }
    event.preventDefault();
  });
  bindFilm();
  bindReadingSelection();
  bindPrints();
  bindScenery();
  el('note-body').addEventListener('input', refreshBody);
  el('read').addEventListener('click', () => setReading(true));
  el('write').addEventListener('click', () => {
    setReading(false);
    el('note-body').focus();
  });
  const focus = () => setFocusMode(!document.body.classList.contains('focused'));
  el('focus-mode').addEventListener('click', focus);
  window.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented || event.altKey || document.querySelector('dialog[open], :popover-open')) return;
    if (event.key === 'Escape' && document.body.classList.contains('focused')) {
      setFocusMode(false);
      return;
    }
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'f' && event.shiftKey && state.openNote) focus();
    else if (key === 'k' && !event.shiftKey) openFinder();
    else if (key === 'b' && !event.shiftKey) setLibrary(document.body.classList.contains('focused') || el('library').hidden, true);
    else return;
    event.preventDefault();
  });
}
