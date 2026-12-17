'use strict';

function workspaceCommands(query) {
  const note = Boolean(state.openNote);
  const focused = document.body.classList.contains('focused');
  const commands = [];
  const add = (id, name, key = '', icon = '', action) => {
    const target = el(id);
    if (!target || target.disabled) return;
    commands.push({ node: { id, name, kind: 'action' }, course: key,
      icon: icon || target.dataset.icon || 'chevron-right', action: action || (() => target.click()) });
  };
  if (note) {
    add('focus-mode', focused ? '退出专注模式' : '进入专注模式', 'Ctrl Shift F');
    add(el('reader').hidden ? 'read' : 'write', el('reader').hidden ? '阅读 Markdown' : '编辑笔记');
    add('save', '保存当前笔记', 'Ctrl S');
    add('export', '复制 Markdown');
    if (!el('toggle-timeline').hidden) add('toggle-timeline', '打开或收起课堂时间轴', 'Ctrl Shift L');
  } else {
    if (!el('resume-question').hidden) add('resume-question', '回看上节课的待解疑问');
    if (!el('resume-note').hidden) add('resume-note', '继续阅读最近的笔记');
    if (!el('lecture-recap').hidden) add('lecture-recap', '回看上节课');
    if (!state.classroom.status) add('try-course', '体验示例课 · 导数的几何意义', '', 'book-open');
  }
  if (state.classroom.status === 'running') add('lecture-mark', '标记课堂重点', 'Ctrl M');
  if (!el('live-lecture').hidden) {
    add('live-lecture', '回到当前课堂', '', 'history');
    add('lecture-pause', state.classroom.status === 'running' ? '暂停上课' : '继续上课');
    add('lecture-end', '结束当前课堂', '', 'check');
  } else if (!el('start-lecture').hidden) {
    add(note ? 'begin-lecture' : 'start-lecture', note ? '在当前笔记开始上课' : '新建笔记并开始上课');
  }
  add('capture', '截取课件', el('capture-key').textContent);
  add('new-note', '新建笔记');
  add('new-folder', '新建课程目录');
  add('toggle-library', el('library').hidden || focused ? '展开课程侧栏' : '收起课程侧栏', 'Ctrl B');
  add('toggle-discuss', '打开或收起 AI 讨论');
  add('toggle-annotations', '打开或收起批注');
  if (note) add('home', '返回工作台', '', 'library');
  add('settings', '打开设置');
  return commands.filter(entry => query.toLocaleLowerCase().split(/\s+/).every(term =>
    (entry.node.name + ' ' + entry.course).toLocaleLowerCase().includes(term)));
}

function humanDuration(ms) {
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor(ms / 60000) % 60;
  return hours ? hours + ' 小时 ' + minutes + ' 分钟' : minutes ? minutes + ' 分钟' : Math.floor(ms / 1000) + ' 秒';
}

let chartSignature;
function renderStudyWeek(week, current, newDay) {
  const enabled = el('study-enabled').checked;
  const signature = current.date + '/' + Math.floor(current.ms / 1000) + '/' + enabled;
  if (chartSignature === signature) return;
  chartSignature = signature;
  const days = { ...week, [current.date]: current.ms };
  const dates = Object.keys(days);
  const totals = Object.values(days);
  const sum = totals.reduce((a, b) => a + b, 0);
  const max = Math.max(60000, ...totals);
  const chart = el('week-chart');
  const detail = el('week-detail');
  el('week-days').textContent = enabled ? '学习 ' + totals.filter(t => t > 0).length + ' 天' : '记录已关闭';
  el('week-total').textContent = humanDuration(sum);
  if (newDay || !chart.children.length) {
    chart.replaceChildren();
    for (const date of dates) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.day = date;
      const label = document.createElement('span');
      const local = new Date(date + 'T12:00:00');
      label.textContent = date === current.date ? '今' : '日一二三四五六'[local.getDay()];
      if (date === current.date) button.setAttribute('aria-current', 'date');
      button.append(document.createElement('i'), label);
      const show = () => { detail.textContent = button.getAttribute('aria-label'); };
      const hide = () => { detail.textContent = ''; };
      button.addEventListener('pointerenter', show);
      button.addEventListener('focus', show);
      button.addEventListener('pointerleave', hide);
      button.addEventListener('blur', hide);
      button.addEventListener('click', show);
      chart.append(button);
    }
  }
  for (const [i, button] of [...chart.children].entries()) {
    const ms = totals[i];
    button.dataset.ms = ms;
    button.style.setProperty('--bar', ms ? Math.max(4, 100 * ms / max) + '%' : '0%');
    const label = dates[i].slice(5).replace('-', '/') + ' · ' + humanDuration(ms);
    button.setAttribute('aria-label', label);
    if (button.matches(':focus, :hover')) detail.textContent = label;
  }
}

function excerpt(markdown) {
  return (markdown || '').slice(0, 600).replace(/[#*_>`~]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

function emptyPrint(cover, title) {
  // Keep a chapter recognisable when the recent list is reordered.
  const chapter = title.match(/第\s*(\d{1,3})\s*[课讲章节]/)?.[1];
  const initial = Array.from(title.trim())[0] || '·';
  cover.dataset.stamp = chapter ? chapter.padStart(2, '0') : initial;
  const seed = chapter ? Number(chapter) : initial.codePointAt(0);
  cover.dataset.light = ['night', 'morning', 'day', 'sunset'][seed % 4];
}

async function addCover(row) {
  const cover = document.createElement('div');
  cover.className = 'course-cover';
  cover.setAttribute('aria-hidden', 'true');
  row.prepend(cover);
  try {
    const note = await api('GET', '/notes/' + encodeURIComponent(row.dataset.note));
    if (!cover.isConnected) return;
    if (note.images?.length) {
      const image = new Image();
      image.alt = '';
      image.decoding = 'async';
      image.onerror = () => { image.remove(); emptyPrint(cover, note.name); };
      image.src = await imageUrl(note.images[0]);
      if (!cover.isConnected) return;
      cover.append(image);
    } else if (note.body_md?.trim()) {
      const text = document.createElement('div');
      text.textContent = excerpt(note.body_md);
      cover.append(text);
    } else emptyPrint(cover, note.name);
  } catch { emptyPrint(cover, row.querySelector('strong').textContent); }
}

function showCovers() {
  const covers = preferredLayout('home-covers', true);
  el('view-covers').setAttribute('aria-pressed', String(covers));
  el('view-list').setAttribute('aria-pressed', String(!covers));
  el('return-list').classList.toggle('covers', covers);
  for (const row of el('return-list').children) {
    if (covers && !row.querySelector('.course-cover')) addCover(row);
  }
}

function bindPreview() {
  const preview = el('note-preview');
  let timer;
  let target;
  function hide() {
    clearTimeout(timer);
    target = null;
    preview.hidden = true;
    preview.replaceChildren();
  }
  async function reveal(row) {
    const id = row.dataset.id || row.dataset.note;
    const parent = findNode(id);
    if (!parent) return;
    let node = parent;
    if (parent.kind === 'folder') {
      const children = entries.filter(e => e.node.kind === 'note' && findNode(e.node.id, parent.children));
      node = latest.map(key => children.find(e => e.node.id === key)).find(Boolean)?.node || children.at(-1)?.node;
    }
    if (!node) return;
    const note = await api('GET', '/notes/' + encodeURIComponent(node.id));
    if (row !== target || !row.isConnected) return;
    const title = document.createElement('strong');
    title.textContent = note.name;
    const meta = document.createElement('span');
    meta.textContent = new Date(note.updated_at).toLocaleDateString('zh-CN') + ' · ' + note.images.length + ' 张板书 · ' + note.annotations.length + ' 条批注';
    const body = document.createElement('p');
    body.textContent = excerpt(state.openNote?.id === note.id ? el('note-body').value : note.body_md);
    preview.append(title, meta);
    if (note.images.length) {
      const image = new Image();
      image.alt = '';
      image.src = await imageUrl(note.images[0]);
      if (row !== target) return;
      preview.append(image);
    }
    if (body.textContent) preview.append(body);
    const box = row.getBoundingClientRect();
    preview.hidden = false;
    const offset = box.right + preview.offsetWidth + 16 < innerWidth ? box.right + 10 : box.left - preview.offsetWidth - 10;
    preview.style.left = Math.max(8, offset) + 'px';
    preview.style.top = Math.max(8, Math.min(box.top, innerHeight - preview.offsetHeight - 12)) + 'px';
  }
  const selector = '#tree .node[data-id]:not([data-id=""]), #return-list:not(.covers) button';
  document.addEventListener('pointerover', event => {
    const row = event.target.closest(selector);
    if (row === target) return;
    hide();
    if (!row || event.pointerType !== 'mouse' || overlay.matches || event.buttons) return;
    target = row;
    timer = setTimeout(() => reveal(row).catch(hide), 420);
  });
  document.addEventListener('pointerout', event => {
    if (target && !target.contains(event.relatedTarget)) hide();
  });
  for (const name of ['keydown', 'pointerdown', 'scroll']) document.addEventListener(name, hide, true);
  window.addEventListener('blur', hide);
  window.addEventListener('resize', hide);
}

function bindSplitters() {
  const wide = window.matchMedia('(min-width: 1000px)');
  for (const left of [true, false]) {
    const grip = el(left ? 'resize-library' : 'resize-tools');
    const target = el(grip.getAttribute('aria-controls'));
    const key = 'phonote.layout.' + grip.id;
    const property = left ? '--rail' : '--right';
    const direction = left ? 1 : -1;
    const min = left ? 216 : 278;
    const maximum = () => left ? Math.min(410, Math.floor(innerWidth * .29)) :
      Math.min(520, Math.floor(innerWidth * .38), innerWidth - Math.min(410, Math.floor(innerWidth * .29)) - 392);
    let width;
    let drag;
    try {
      const saved = Number(localStorage.getItem(key));
      if (Number.isFinite(saved) && saved >= min) width = saved;
    } catch { /* Use the responsive default. */ }
    const actual = () => Math.round(target.getBoundingClientRect().width);
    function apply() {
      const max = Math.max(min, maximum());
      if (width && wide.matches) document.body.style.setProperty(property, Math.max(min, Math.min(max, width)) + 'px');
      else document.body.style.removeProperty(property);
      grip.setAttribute('aria-valuemin', String(min));
      grip.setAttribute('aria-valuemax', String(max));
      grip.setAttribute('aria-valuenow', String(actual() || min));
    }
    function change(value) {
      width = Math.max(min, Math.min(Math.max(min, maximum()), Math.round(value)));
      apply();
    }
    function persist() {
      try {
        if (width) localStorage.setItem(key, String(width));
        else localStorage.removeItem(key);
      } catch { /* Keep the width in memory. */ }
    }
    function reset() {
      width = undefined;
      apply();
      persist();
    }
    grip.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      grip.setPointerCapture(event.pointerId);
      document.body.classList.add('resizing');
      drag = { x: event.clientX, initial: actual(), saved: width };
    });
    grip.addEventListener('pointermove', event => {
      if (drag) change(drag.initial + direction * (event.clientX - drag.x));
    });
    grip.addEventListener('lostpointercapture', () => {
      drag = null;
      document.body.classList.remove('resizing');
      persist();
    });
    grip.addEventListener('dblclick', reset);
    grip.addEventListener('keydown', event => {
      if (event.key === 'Escape' && drag) {
        width = drag.saved;
        drag = null;
        apply();
      } else if (event.key === 'Enter') reset();
      else if (event.key === 'Home') change(min);
      else if (event.key === 'End') change(maximum());
      else if (['ArrowLeft','ArrowRight'].includes(event.key)) {
        change(actual() + direction * (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 32 : 12));
      } else return;
      event.preventDefault();
      persist();
    });
    window.addEventListener('resize', apply);
    new ResizeObserver(() => {
      if (actual()) grip.setAttribute('aria-valuenow', String(actual()));
    }).observe(target);
    apply();
  }
}

function bindWorkbench() {
  for (const button of ['view-list', 'view-covers']) {
    el(button).addEventListener('click', () => {
      rememberLayout('home-covers', button === 'view-covers');
      showCovers();
    });
  }
  bindPreview();
  bindSplitters();
}
