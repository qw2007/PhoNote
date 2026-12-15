'use strict';

// The index holds references to the current tree only. Do not retain course
// names, content, filesystem paths or credentials in the layout preferences.
let entries = [];
let latest = [];
let matches = [];
let activeMatch = 0;
let studySession;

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
  el('recent-views').hidden = !notes.length;
  for (const entry of notes.slice(0, 5)) {
    const row = resultRow(entry, 'button');
    row.dataset.note = entry.node.id;
    row.addEventListener('click', () => chooseEntry(entry));
    el('return-list').append(row);
  }
  if (!state.openNote) {
    showCovers();
    state.classroom.refreshRecap(recent.find(entry => entry.node.kind === 'note') || null);
  }
  if (state.openNote) setCourse(index.get(state.openNote.id)?.course);
  else setFocusMode(false);
  if (el('finder').open) findMatches();
}

function resultRow(entry, tag) {
  const row = document.createElement(tag);
  row.dataset.icon = entry.icon || (entry.node.kind === 'note' ? 'file-text' : 'folder');
  const name = document.createElement('strong');
  name.textContent = entry.node.name;
  const folder = document.createElement('span');
  folder.textContent = entry.course;
  row.append(name, folder);
  return row;
}

function chooseEntry({ node, query, action }) {
  if (el('finder').open) el('finder').close();
  if (action) { action(); return; }
  if (node.kind === 'folder') setLibrary(true);
  selectNode(node).then(() => {
    if (query && state.openNote?.id === node.id && state.treeSelection === node.id) selectPassage(query);
  }).catch(fail);
}

function highlightMatch(index) {
  if (!matches.length) return;
  activeMatch = (index + matches.length) % matches.length;
  const rows = el('matches').children;
  for (let i = 0; i < rows.length; i++) rows[i].setAttribute('aria-selected', String(i === activeMatch));
  el('query').setAttribute('aria-activedescendant', rows[activeMatch].id);
  rows[activeMatch].scrollIntoView({ block: 'nearest' });
}

// Keep course/title matches synchronous. Debounce body queries and discard
// late replies, including replies that arrive after the library is switched.
let searchRequest = 0;
let searchTimer;

function findMatches() {
  const current = ++searchRequest;
  clearTimeout(searchTimer);
  const query = el('query').value.trim();
  const commands = query.startsWith('>');
  el('commands').textContent = commands ? '搜索笔记' : '运行命令';
  el('finder').setAttribute('aria-label', commands ? '运行命令' : '搜索课程和笔记');
  el('query').setAttribute('aria-label', commands ? '搜索命令' : '搜索课程、标题或正文');
  el('query').parentElement.dataset.icon = commands ? 'chevron-right' : 'search';
  if (commands) {
    const list = workspaceCommands(query.slice(1).trim());
    showMatches(list, list.length ? '' : '没有找到匹配的命令');
    return;
  }
  const terms = query.toLocaleLowerCase().split(/\s+/);
  const local = entries.filter(entry => terms.every(term => entry.key.includes(term)));
  showMatches(local, query ? '正在搜索正文…' : '');
  if (!query) return;
  searchTimer = setTimeout(async () => {
    try {
      const rows = await api('GET', '/notes?limit=80&query=' + encodeURIComponent(query));
      if (current !== searchRequest || !el('finder').open) return;
      const index = new Map(entries.map(item => [item.node.id, item]));
      const used = new Set(local.map(item => item.node.id));
      const extra = [];
      for (const item of rows) {
        const hit = index.get(item.id);
        if (!hit || used.has(item.id)) continue;
        extra.push({ ...hit, query, snippet: item.snippet });
      }
      showMatches(local.concat(extra), '', rows.length === 80);
    } catch {
      if (current === searchRequest && el('finder').open) showMatches(local, '正文搜索暂不可用');
    }
  }, 140);
}

function matchPreview(row, entry) {
  const text = entry.snippet || '';
  const start = text.toLocaleLowerCase().indexOf(entry.query.toLocaleLowerCase());
  const line = document.createElement('p');
  if (start < 0) line.textContent = '在正文中找到匹配内容';
  else {
    const end = start + entry.query.length;
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, end);
    line.append(start > 16 ? '…' : '', text.slice(Math.max(0, start - 16), start),
      mark, text.slice(end, end + 60), end + 60 < text.length ? '…' : '');
  }
  row.append(line);
}

function selectPassage(query) {
  const editor = el('note-body');
  const start = editor.value.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (start < 0) { say('正文有更新，未能定位原句'); return; }
  setReading(false);
  editor.focus();
  editor.setSelectionRange(start, start + query.length);
  // Mirror the wrapped lines up to the hit. setSelectionRange alone leaves a
  // match beyond the first viewport off screen in Chromium.
  const mirror = document.createElement('div');
  const style = getComputedStyle(editor);
  Object.assign(mirror.style, {
    position: 'fixed', visibility: 'hidden', pointerEvents: 'none', width: editor.clientWidth + 'px',
    font: style.font, lineHeight: style.lineHeight, padding: style.padding, whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word', letterSpacing: style.letterSpacing, tabSize: style.tabSize,
  });
  mirror.textContent = editor.value.slice(0, start + 1);
  document.body.append(mirror);
  editor.scrollTop = Math.max(0, mirror.offsetHeight - editor.clientHeight * .42);
  mirror.remove();
  say('已定位正文中的「' + query + '」');
}

function showMatches(results, status, limited = false) {
  const lastId = matches[activeMatch]?.node.id;
  matches = results.slice(0, 80);
  el('query').removeAttribute('aria-activedescendant');
  const rows = matches.map((entry, index) => {
    const row = resultRow(entry, 'div');
    row.id = 'match-' + index;
    row.setAttribute('role', 'option');
    if (entry.query) matchPreview(row, entry);
    row.addEventListener('click', () => chooseEntry(entry));
    return row;
  });
  el('matches').replaceChildren(...rows);
  if (!rows.length) el('matches').append(hint(status || (entries.length ? '没有找到匹配的课程或笔记' : '建好第一篇笔记后就可以搜索了')));
  el('result-count').textContent = status || (limited || results.length > 80 ? '显示前 ' + rows.length + ' 项' : rows.length + ' 项');
  highlightMatch(Math.max(0, matches.findIndex(entry => entry.node.id === lastId)));
}

function openFinder(prefix = '') {
  matches = [];
  el('query').value = prefix;
  if (!el('finder').open) el('finder').showModal();
  el('query').focus();
  findMatches();
}

function setCourse(course = '根目录') {
  el('course-name').textContent = course;
  el('course-name').title = '所在课程 ' + course;
}

function showDocument(note) {
  studySession(true);
  resetCover();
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
  state.classroom.open(note);
}

function closeDocument() {
  state.openNote = null;
  state.classroom.close();
  el('note').classList.add('hidden');
  el('note-empty').classList.remove('hidden');
  el('note-body').value = '';
  el('note-images').replaceChildren();
  el('reader').replaceChildren();
  studySession(false);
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
      if (reduced.matches || event.pointerType !== 'mouse' || event.target.closest('.timepiece')) return;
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

function resetCover() {
  delete el('note-cover').dataset.pinned;
  setCoverFolded(false);
}

function setCoverFolded(folded) {
  const cover = el('note-cover');
  if (cover.classList.contains('folded') === folded) return;
  const button = el('toggle-cover');
  const body = el('reader').hidden ? el('note-body') : el('reader');
  // Compensate for the space reclaimed above the current paragraph. Avoid
  // animating the height so the text stays still and selections remain intact.
  const top = body.getBoundingClientRect().top;
  const scroll = body.scrollTop;
  cover.classList.toggle('folded', folded);
  button.setAttribute('aria-expanded', String(!folded));
  button.title = folded ? '展开封面' : '收起封面';
  button.setAttribute('aria-label', button.title);
  body.scrollTop = scroll + body.getBoundingClientRect().top - top;
}

function bindCover() {
  const minimal = el('hide-cover');
  const cover = el('note-cover');
  el('toggle-cover').addEventListener('click', () => {
    cover.dataset.pinned = 'true';
    setCoverFolded(!cover.classList.contains('folded'));
  });
  function fold(event) {
    if (cover.dataset.pinned || cover.classList.contains('folded') || event.isComposing ||
        minimal.checked || document.body.classList.contains('focused') || event.target.hidden || !state.openNote) return;
    // Only collapse on scroll once the same line can remain under the pointer.
    if (event.type === 'scroll' && event.target.scrollTop < cover.offsetHeight - 56) return;
    setCoverFolded(true);
  }
  for (const node of [el('reader'), el('note-body')]) node.addEventListener('scroll', fold, { passive: true });
  el('note-body').addEventListener('input', fold);
  el('note-body').addEventListener('compositionend', fold);
  minimal.checked = preferredLayout('compact-cover');
  document.body.classList.toggle('minimal', minimal.checked);
  minimal.addEventListener('change', () => {
    resetCover();
    document.body.classList.toggle('minimal', minimal.checked);
    rememberLayout('compact-cover', minimal.checked);
  });
}

function bindWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem('phonote.recent'));
    if (Array.isArray(saved)) latest = saved.filter(id => typeof id === 'string').slice(0, 5);
  } catch { /* Start without history if storage is unavailable. */ }
  studySession = bindDaylight();
  bindWorkbench();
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
  el('browse').addEventListener('click', () => openFinder());
  el('search').addEventListener('click', () => openFinder());
  el('commands').addEventListener('click', () => openFinder(el('query').value.trim().startsWith('>') ? '' : '>'));
  el('finder-close').addEventListener('click', () => el('finder').close());
  el('query').addEventListener('input', event => {
    if (!event.isComposing) { matches = []; findMatches(); }
  });
  el('query').addEventListener('compositionend', findMatches);
  el('finder').addEventListener('close', () => {
    clearTimeout(searchTimer);
    ++searchRequest;
    matches = [];
    el('matches').replaceChildren();
  });
  el('query').addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); el('finder').close(); return; }
    if (!matches.length) return;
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
  bindCover();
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
    else if (key === 'p' && event.shiftKey) openFinder('>');
    else if (key === 'k' && !event.shiftKey) openFinder();
    else if (key === 'b' && !event.shiftKey) setLibrary(document.body.classList.contains('focused') || el('library').hidden, true);
    else return;
    event.preventDefault();
  });
}
