'use strict';

// Rendering a page should never change the selection. Metadata is inexpensive,
// while full boards only cross the IPC bridge when they approach the viewport.
const imageLimit = 50;
const visibleBatch = 60;
let visibleCount = visibleBatch;
let bufferRequest = 0;
let captures = [];
let imageObserver;
let changingImages = false;
let undoAppend = null;
let orderDraft = null;

function cachePreview(id, src) {
  if (!src) return;
  state.blobs.set(id, src);
  if (state.blobs.size > 96) state.blobs.delete(state.blobs.keys().next().value);
}

function resetBuffer() {
  imageObserver?.disconnect();
  state.selected.clear();
  captures = [];
  visibleCount = visibleBatch;
  undoAppend = null;
  if (el('order-dialog').open) el('order-dialog').close();
}

async function loadBuffer() {
  const request = ++bufferRequest;
  const result = [];
  const seen = new Set();
  let before = '';
  while (true) {
    const page = await api('GET', '/captures?limit=200&unused_only=true' + before);
    if (request !== bufferRequest) return;
    for (const item of page) {
      if (seen.has(item.capture_id)) continue;
      seen.add(item.capture_id);
      result.push(item);
    }
    if (page.length < 200) break;
    const next = '&before=' + encodeURIComponent(page.at(-1).capture_id);
    if (next === before) break; // Older external servers do not support cursors.
    before = next;
  }
  captures = result;
  for (const id of state.selected) if (!seen.has(id)) state.selected.delete(id);
  if (!captures.length) visibleCount = visibleBatch;
  renderBuffer();
}

function thumbnail(item) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.dataset.capture = item.capture_id;
  tile.className = 'tile';
  const image = document.createElement('img');
  image.alt = '';
  image.draggable = false;
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.setAttribute('aria-hidden', 'true');
  tile.append(image, badge);
  return tile;
}

function observeImages(container, items) {
  const byId = new Map(items.map(item => [item.capture_id, item]));
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const tile = entry.target;
      observer.unobserve(tile);
      const item = byId.get(tile.dataset.capture);
      imageUrl(item).then(src => {
        if (src && tile.isConnected) tile.firstElementChild.src = src;
      }).catch(() => {
        tile.firstElementChild.alt = '无法载入截图';
      });
    }
  }, { root: container, rootMargin: '200px' });
  for (const tile of container.querySelectorAll('.tile')) observer.observe(tile);
  return observer;
}

function renderBuffer() {
  const container = el('buffer');
  const focused = document.activeElement.closest('#buffer .tile')?.dataset.capture;
  const top = container.scrollTop;
  const focusIndex = focused ? captures.findIndex(c => c.capture_id === focused) : -1;
  visibleCount = Math.max(visibleCount, focusIndex + 1);
  imageObserver?.disconnect();
  container.replaceChildren();
  el('buffer-count').textContent = String(captures.length);
  el('compose-form').hidden = el('pick-all').hidden = !captures.length || isReadonly();
  if (!captures.length) container.append(hint(captureHint()));
  const shown = captures.slice(0, visibleCount);
  for (const [index, item] of shown.entries()) {
    const tile = thumbnail(item);
    tile.disabled = isReadonly();
    const time = new Date(item.created_at).toLocaleString('zh-CN', { hour12: false });
    tile.title = time + ' · ' + item.width + ' × ' + item.height;
    tile.dataset.label = '选择截图 ' + (captures.length - index) + '，' + tile.title;
    tile.addEventListener('click', () => {
      if (!state.selected.delete(item.capture_id)) state.selected.add(item.capture_id);
      updatePicks();
    });
    container.append(tile);
  }
  if (visibleCount < captures.length) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'load-older';
    more.textContent = '查看更早截图 · 还有 ' + (captures.length - visibleCount) + ' 张';
    more.addEventListener('click', () => {
      const start = visibleCount;
      visibleCount += visibleBatch;
      renderBuffer();
      container.children[start]?.focus();
    });
    container.append(more);
  }
  imageObserver = observeImages(container, shown);
  updatePicks();
  container.scrollTop = top;
  if (focusIndex >= 0) container.children[focusIndex]?.focus();
}

function updatePicks() {
  const order = new Map([...state.selected].map((id, i) => [id, i + 1]));
  for (const tile of el('buffer').querySelectorAll('.tile')) {
    const position = order.get(tile.dataset.capture);
    tile.classList.toggle('selected', Boolean(position));
    tile.setAttribute('aria-pressed', String(Boolean(position)));
    tile.setAttribute('aria-label', tile.dataset.label + (position ? '，已选第 ' + position + ' 张' : ''));
    tile.querySelector('.badge').textContent = position || '';
  }
  const count = order.size;
  const note = state.openNote;
  const attached = note?.images?.length || 0;
  const free = Math.max(0, imageLimit - attached);
  const locked = changingImages || isReadonly();
  el('pick-all').textContent = count && count === captures.length ? '取消全选' : '全选';
  el('order-selection').hidden = count < 2 || isReadonly();
  el('compose').classList.toggle('ready', count > 0);
  el('compose').disabled = locked || !count;
  el('compose').textContent = count > imageLimit ? '先整理前 ' + imageLimit + ' 张' :
    count ? '组成笔记 · ' + count + ' 张' : '组成笔记';
  const hint = el('batch-hint');
  hint.hidden = count <= imageLimit;
  hint.textContent = hint.hidden ? '' : '每篇最多 ' + imageLimit + ' 张，余下 ' + (count - imageLimit) + ' 张保留勾选';
  const append = el('append-images');
  append.hidden = !note || !count || isReadonly();
  append.disabled = locked || !free;
  if (!append.hidden) {
    const action = !free ? '当前笔记已满 · ' + imageLimit + ' 张' :
      count > free ? '追加前 ' + free + ' 张到当前笔记' : '追加到当前笔记';
    append.querySelector('span').textContent = action;
    append.title = action.replace('当前笔记', '「' + note.name + '」') + (count > free && free ? '，其余保留勾选' : '');
  }
  el('undo-append').hidden = isReadonly() || !undoAppend || undoAppend.note !== note;
  el('reorder-film').hidden = isReadonly() || attached < 2;
  for (const id of ['undo-append', 'reorder-film', 'order-selection', 'pick-all']) el(id).disabled = locked;
}

async function composeNote() {
  requireWrite();
  if (!state.selected.size || changingImages) return;
  const initialTitle = el('title').value;
  const captureIds = [...state.selected].slice(0, imageLimit);
  const parentId = parentForCreation();
  const serial = treeSelectionSerial;
  const library = state.blobs;
  changingImages = true;
  updatePicks();
  try {
    await flushNoteEdits();
    if (library !== state.blobs) return;
    const composed = await api('POST', '/notes', {
      parent_id: parentId, capture_ids: captureIds,
      title: initialTitle.trim() || '笔记 ' + new Date().toLocaleString('zh-CN'), body_md: '',
    });
    if (library !== state.blobs) return;
    for (const id of captureIds) state.selected.delete(id);
    if (el('title').value === initialTitle) el('title').value = '';
    await Promise.all([loadTree(), loadBuffer()]);
    if (serial !== treeSelectionSerial) return;
    await selectNode(composed);
    say('已组成笔记「' + composed.name + '」，共 ' + composed.images.length + ' 张图');
  } finally {
    changingImages = false;
    updatePicks();
  }
}

// Only replace the filmstrip. Reopening a note here would reset the draft,
// assistant context, scroll offset and any pending annotation.
async function refreshFilm(note, updated) {
  if (note !== state.openNote) return;
  note.images = updated.images;
  note.annotations = updated.annotations;
  note.updated_at = updated.updated_at;
  showNoteTimestamp(note.updated_at);
  const strip = el('note-images');
  const checked = new Set(selectedCaptures());
  const sources = await Promise.all(note.images.map(image => imageUrl(image).catch(() => '')));
  if (note !== state.openNote || note.images !== updated.images) return;
  const cards = note.images.map(({ capture_id: id }, i) => {
    const tile = assistantImage(id, sources[i], i);
    tile.querySelector('input').checked = checked.has(id);
    return tile;
  });
  strip.replaceChildren(...cards);
  el('film').hidden = !cards.length;
  el('film-count').textContent = String(cards.length);
  if (strip.hidden && cards.length && !state.classroom?.folded) el('toggle-film').click();
  renderAnnotations(note.annotations);
  updateAnnotationComposer();
  updateContextCount();
  updatePicks();
}

function imageIds(note) {
  return note.images.map(item => item.capture_id);
}

async function changeImages(note, expected, ids, action) {
  requireWrite();
  if (changingImages || !note || note !== state.openNote) return;
  const library = state.blobs;
  changingImages = true;
  updatePicks();
  try {
    await flushNoteEdits();
    if (note !== state.openNote) return;
    const saved = await api('PUT', '/notes/' + encodeURIComponent(note.id) + '/images', {
      expected_capture_ids: expected, capture_ids: ids,
    });
    if (library !== state.blobs) return;
    undoAppend = action === 'append' ? { note, previous: expected, current: ids } : null;
    await Promise.all([refreshFilm(note, saved), action === 'reorder' ? null : loadBuffer()]);
    if (state.openNote !== note) return;
    if (action === 'append') {
      const strip = el('note-images');
      strip.lastElementChild?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      say('已追加 ' + (ids.length - expected.length) + ' 张到「' + note.name + '」');
    } else say(action === 'undo' ? '已撤销追加，截图已返回暂存区' : '已保存截图顺序');
  } catch (error) {
    if (error.message.includes('note_changed')) throw Error('配图已变更，重新打开这篇笔记后再试。');
    throw error;
  } finally {
    changingImages = false;
    updatePicks();
  }
}

async function appendSelected() {
  const note = state.openNote;
  if (!note || !state.selected.size) return;
  const previous = imageIds(note);
  const added = [...state.selected].filter(id => !previous.includes(id)).slice(0, imageLimit - previous.length);
  if (added.length) await changeImages(note, previous, previous.concat(added), 'append');
}

async function undoImages() {
  const draft = undoAppend;
  if (!draft || draft.note !== state.openNote) return;
  const additions = draft.current.slice(draft.previous.length);
  if (draft.note.annotations.some(a => additions.includes(a.anchor?.capture_id))) {
    say('刚追加的图片已有批注，请先处理批注。');
    return;
  }
  await changeImages(draft.note, draft.current, draft.previous, 'undo');
}

function selectOrder(index) {
  const list = el('order-list');
  orderDraft.index = index;
  for (const [i, tile] of [...list.children].entries()) {
    tile.classList.toggle('selected', i === index);
    tile.setAttribute('aria-pressed', String(i === index));
    tile.setAttribute('aria-label', '第 ' + (i + 1) + ' 张截图，原序号 ' + tile.dataset.initial);
    tile.lastElementChild.textContent = i + 1;
  }
  el('order-position').textContent = (index + 1) + ' / ' + list.children.length;
  el('earlier').disabled = index === 0;
  el('later').disabled = index === list.children.length - 1;
}

function moveOrder(index) {
  const { index: from, items } = orderDraft;
  if (index < 0 || index >= items.length || index === from) return;
  const list = el('order-list');
  const tile = list.children[from];
  items.splice(index, 0, ...items.splice(from, 1));
  list.insertBefore(tile, list.children[index + Number(from < index)] || null);
  selectOrder(index);
  tile.focus();
}

function arrangeImages(note) {
  if (changingImages || isReadonly()) return;
  const items = note ? note.images.slice() : [...state.selected].map(capture_id => ({ capture_id }));
  if (items.length < 2) return;
  const list = el('order-list');
  list.replaceChildren();
  const ids = items.map(i => i.capture_id);
  orderDraft = { items, note, ids, index: 0 };
  el('order-title').textContent = note ? '调整课堂截图顺序' : '调整已选截图顺序';
  for (const [initial, image] of items.entries()) {
    const tile = thumbnail(image);
    tile.draggable = true;
    tile.dataset.initial = initial + 1;
    const index = () => items.indexOf(image);
    tile.addEventListener('focus', () => selectOrder(index()));
    tile.addEventListener('click', () => selectOrder(index()));
    tile.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const next = index() + (event.key === 'ArrowLeft' ? -1 : 1);
      if (event.altKey) moveOrder(next);
      else list.children[next]?.focus();
    });
    tile.addEventListener('dragstart', event => {
      selectOrder(index());
      event.dataTransfer.setData('text/plain', tile.dataset.initial);
      event.dataTransfer.effectAllowed = 'move';
      orderDraft.dragging = true;
    });
    tile.addEventListener('dragover', event => {
      if (!orderDraft?.dragging) return;
      event.preventDefault();
      tile.classList.add('drop');
    });
    tile.addEventListener('dragleave', () => tile.classList.remove('drop'));
    tile.addEventListener('drop', event => {
      event.preventDefault();
      tile.classList.remove('drop');
      if (orderDraft?.dragging) moveOrder(index());
    });
    tile.addEventListener('dragend', () => { if (orderDraft) orderDraft.dragging = false; });
    list.append(tile);
  }
  selectOrder(0);
  el('order-dialog').showModal();
  list.scrollTop = 0;
  orderDraft.observer = observeImages(list, items);
}

async function saveOrder() {
  const { items, note, ids } = orderDraft;
  const sorted = items.map(item => item.capture_id);
  if (note) {
    if (ids.some((id, i) => sorted[i] !== id)) await changeImages(note, ids, sorted, 'reorder');
  } else {
    const available = new Set(captures.map(c => c.capture_id));
    state.selected = new Set(sorted.filter(id => available.has(id)));
    updatePicks();
  }
  el('order-dialog').close();
}

function bindBuffer() {
  el('compose-form').addEventListener('submit', event => {
    event.preventDefault();
    composeNote().catch(fail);
  });
  el('pick-all').addEventListener('click', () => {
    state.selected = state.selected.size === captures.length ? new Set() :
      new Set(captures.map(item => item.capture_id).reverse());
    updatePicks();
  });
  el('append-images').addEventListener('click', () => appendSelected().catch(fail));
  el('undo-append').addEventListener('click', () => undoImages().catch(fail));
  el('order-selection').addEventListener('click', () => arrangeImages(null));
  el('reorder-film').addEventListener('click', () => arrangeImages(state.openNote));
  el('earlier').addEventListener('click', () => moveOrder(orderDraft.index - 1));
  el('later').addEventListener('click', () => moveOrder(orderDraft.index + 1));
  el('cancel-order').addEventListener('click', () => el('order-dialog').close());
  el('confirm-order').addEventListener('click', async () => {
    el('confirm-order').disabled = true;
    try { await saveOrder(); }
    catch (error) { el('order-dialog').close(); fail(error); }
    finally { el('confirm-order').disabled = false; }
  });
  el('order-dialog').addEventListener('close', () => {
    orderDraft?.observer?.disconnect();
    orderDraft = null;
    el('order-list').replaceChildren();
  });
}
