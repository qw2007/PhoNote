'use strict';

const el = (id) => document.getElementById(id);

const state = {
  config: null,
  tree: [],
  treeSelection: null,
  openNote: null,
  selected: new Set(),
  previews: new Map(),
  blobs: new Map(),
  revisions: [],
};

function say(message, kind = 'info') {
  const line = el('status');
  line.textContent = message;
  line.title = message;
  line.classList.toggle('error', kind === 'error');
}

function fail(error) {
  say(String(error && error.message ? error.message : error), 'error');
}

function api(method, path, body) {
  return window.phonote.rest({ method, path, body });
}

function shortcutLabel(accelerator) {
  return String(accelerator || 'Control+Alt+P')
    .replaceAll('Control', 'Ctrl')
    .replaceAll('Command', '⌘')
    .replaceAll('Super', 'Win')
    .replaceAll('+', ' + ');
}

function updateShortcutHints() {
  const accelerator = (state.config && state.config.hotkey) || 'Control+Alt+P';
  const label = shortcutLabel(accelerator);
  const capture = el('capture');
  capture.title = `${label} 截图`;
  capture.setAttribute('aria-keyshortcuts', accelerator);
}

function captureHint() {
  const accelerator = (state.config && state.config.hotkey) || 'Control+Alt+P';
  if (isReadonly()) return '只读模式下无法截图';
  if (!state.hotkey?.registered) return '点击顶部的「截图」采集课件';
  return `按 ${shortcutLabel(accelerator)} 截图，课件会暂存在这里`;
}

function isReadonly() {
  return Boolean(state.config && state.config.readonly);
}

function requireWrite() {
  if (isReadonly()) {
    throw new Error('readonly: 只读模式下不能修改');
  }
}

// ---------------------------------------------------------------- 文件树

const collapsedFolders = new Set();
let treeSelectionSerial = 0;
let treeRequest = 0;
let treeEdit = null;
let treeSubmitting = false;

async function loadTree() {
  const request = ++treeRequest;
  const nodes = await api('GET', '/tree');
  if (request !== treeRequest) return;
  state.tree = nodes;
  if (!findNode(state.treeSelection)) state.treeSelection = null;
  renderTree();
  refreshLibrary();
}

function hint(text) {
  const node = document.createElement('p');
  node.className = 'empty';
  node.textContent = text;
  return node;
}

function renderTree() {
  const focusId = document.activeElement.closest('#tree [role="treeitem"]')?.dataset.id;
  const root = { id: '', kind: 'folder', name: '根目录', children: state.tree };
  const tree = renderNodes([root], true);
  el('tree').replaceChildren(tree);
  const selected = treeItem(state.treeSelection) || tree.firstElementChild;
  selected.tabIndex = 0;
  if (focusId !== undefined) focusTreeItem(treeItem(focusId) || selected);
  updateTreeActions();
}

function renderNodes(nodes, top = false) {
  const list = document.createElement('ul');
  list.setAttribute('role', top ? 'tree' : 'group');
  if (top) list.setAttribute('aria-label', '课程笔记');
  for (const node of nodes) {
    const item = document.createElement('li');
    const hasChildren = Boolean(node.children?.length);
    const selected = node.id === (state.treeSelection || '');
    item.tabIndex = -1;
    item.dataset.id = node.id;
    item.setAttribute('role', 'treeitem');
    item.setAttribute('aria-label', node.name);
    item.setAttribute('aria-selected', String(selected));
    const row = document.createElement('span');
    row.className = `node ${node.kind}`;
    row.classList.toggle('active', selected);
    row.title = node.name;
    row.dataset.id = node.id;
    row.dataset.kind = node.kind;
    const marker = document.createElement('span');
    marker.className = 'tree-marker';
    marker.setAttribute('aria-hidden', 'true');
    if (hasChildren) marker.dataset.icon = 'chevron-right';
    const type = document.createElement('span');
    type.className = 'node-type';
    type.dataset.icon = node.kind === 'note' ? 'file-text' : hasChildren && !collapsedFolders.has(node.id) ? 'folder-open' : 'folder';
    type.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'tree-label';
    name.textContent = node.name;
    row.append(marker, type, name);
    item.append(row);
    if (hasChildren) {
      const expanded = !collapsedFolders.has(node.id);
      item.setAttribute('aria-expanded', String(expanded));
      if (expanded) item.append(renderNodes(node.children));
    }
    list.append(item);
  }
  return list;
}

function findNode(id, nodes = state.tree) {
  for (const node of nodes) {
    if (node.id === id) {
      return node;
    }
    const found = node.children ? findNode(id, node.children) : null;
    if (found) {
      return found;
    }
  }
  return null;
}

function treeItem(id) {
  return el('tree').querySelector(`[role="treeitem"][data-id="${CSS.escape(id || '')}"]`);
}

function focusTreeItem(item) {
  if (!item) return;
  const previous = el('tree').querySelector('[tabindex="0"]');
  if (previous) previous.tabIndex = -1;
  item.tabIndex = 0;
  item.focus();
}

function parentForCreation() {
  const selected = findNode(state.treeSelection);
  return selected?.kind === 'folder' ? selected.id : selected?.parent_id ?? null;
}

function updateTreeActions() {
  const canChange = !isReadonly() && Boolean(state.treeSelection);
  el('rename').disabled = !canChange;
  el('delete').disabled = !canChange;
  const destination = findNode(parentForCreation())?.name || '根目录';
  el('destination').textContent = '存入 ' + destination;
  el('compose').title = `在「${destination}」中组成笔记`;
}

async function selectNode(node, focus = true) {
  if (treeEdit && !treeSubmitting) closeTreeEdit();
  const request = ++treeSelectionSerial;
  if (node?.kind === 'note') {
    if (!await openNote(node.id) || request !== treeSelectionSerial) return;
  } else {
    say(`选中目录：${node?.name || '根目录'}`);
  }
  state.treeSelection = node?.id ?? null;
  for (let parent = node?.parent_id; parent; parent = findNode(parent)?.parent_id) {
    collapsedFolders.delete(parent);
  }
  if (node) collapsedFolders.delete('');
  renderTree();
  if (focus) focusTreeItem(treeItem(state.treeSelection));
}

function toggleFolder(item) {
  const id = item.dataset.id;
  if (collapsedFolders.has(id)) collapsedFolders.delete(id);
  else collapsedFolders.add(id);
  renderTree();
  focusTreeItem(treeItem(id));
}

function treeKey(event) {
  const item = event.target.closest('[role="treeitem"]');
  if (!item || event.altKey || event.ctrlKey || event.metaKey) return;
  const node = findNode(item.dataset.id);
  const items = Array.from(el('tree').querySelectorAll('[role="treeitem"]'));
  const index = items.indexOf(item);
  switch (event.key) {
    case 'ArrowUp': focusTreeItem(items[index - 1]); break;
    case 'ArrowDown': focusTreeItem(items[index + 1]); break;
    case 'Home': focusTreeItem(items[0]); break;
    case 'End': focusTreeItem(items.at(-1)); break;
    case 'ArrowRight':
      if (item.getAttribute('aria-expanded') === 'false') toggleFolder(item);
      else focusTreeItem(item.querySelector('[role="treeitem"]'));
      break;
    case 'ArrowLeft':
      if (item.getAttribute('aria-expanded') === 'true') toggleFolder(item);
      else focusTreeItem(item.parentElement.closest('[role="treeitem"]'));
      break;
    case 'Enter':
    case ' ': selectNode(node).catch(fail); break;
    case 'F2':
      if (node && !isReadonly()) startTreeEdit('rename', node);
      break;
    default: return;
  }
  event.preventDefault();
}

// ---------------------------------------------------------------- 图片区

async function imageUrl(image) {
  const cached = state.previews.get(image.capture_id) || state.blobs.get(image.capture_id);
  if (cached) {
    return cached;
  }
  // 图片字节走主进程取：渲染进程的 fetch 会被 CSP 的 default-src 'self' 挡住（页面是 file://）。
  const dataUrl = await window.phonote.image(image.capture_id);
  if (dataUrl) {
    state.blobs.set(image.capture_id, dataUrl);
  }
  return dataUrl;
}

let bufferRequest = 0;
async function loadBuffer() {
  const request = ++bufferRequest;
  const captures = await api('GET', '/captures?limit=60&unused_only=true');
  if (request !== bufferRequest) return;
  const container = el('buffer');
  container.replaceChildren();
  el('buffer-count').textContent = String(captures.length);
  el('compose-form').hidden = el('pick-all').hidden = !captures.length || isReadonly();
  const available = new Set(captures.map(capture => capture.capture_id));
  for (const id of state.selected) if (!available.has(id)) state.selected.delete(id);
  updatePicks();
  if (captures.length === 0) {
    container.append(hint(captureHint()));
    return;
  }
  for (const [index, capture] of captures.entries()) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.dataset.capture = capture.capture_id;
    tile.className = 'tile';
    tile.setAttribute('aria-label', `选择截图 ${index + 1}，${capture.width} × ${capture.height}`);
    tile.disabled = isReadonly();
    tile.title = `${capture.width}×${capture.height} · ${capture.bytes} 字节`;
    const image = document.createElement('img');
    image.alt = '';
    const src = await imageUrl(capture);
    if (request !== bufferRequest) return;
    image.src = src || '';
    const badge = document.createElement('span');
    badge.className = 'badge';
    tile.append(image, badge);
    tile.addEventListener('click', () => {
      if (state.selected.has(capture.capture_id)) {
        state.selected.delete(capture.capture_id);
      } else {
        state.selected.add(capture.capture_id);
      }
      updatePicks();
    });
    container.append(tile);
  }
  updatePicks();
}

function updatePicks() {
  const order = [...state.selected];
  const tiles = el('buffer').querySelectorAll('.tile');
  for (const tile of tiles) {
    const index = order.indexOf(tile.dataset.capture);
    tile.classList.toggle('selected', index !== -1);
    tile.setAttribute('aria-pressed', String(index !== -1));
    tile.querySelector('.badge').textContent = index === -1 ? '' : String(index + 1);
  }
  el('pick-all').textContent = order.length && order.length === tiles.length ? '取消全选' : '全选';
  el('compose').classList.toggle('ready', Boolean(order.length));
  el('compose').textContent = order.length ? '组成笔记 · ' + order.length + ' 张' : '组成笔记';
}

// ---------------------------------------------------------------- 现有笔记区

let saveTimer;
let pendingSave;
let saveFailed = false;

function hasNoteEdits() {
  return Boolean(state.openNote && el('note-body').value !== (state.openNote.body_md || ''));
}

function showNoteTimestamp(timestamp) {
  const date = new Date(timestamp);
  el('note-meta').textContent = timestamp && Number.isFinite(date.getTime())
    ? date.toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short', hour12: false }) : '';
}

function renderSaveState() {
  const badge = el('editor-save-state');
  const dirty = hasNoteEdits();
  let label = '已保存';
  if (!state.openNote) label = '';
  else if (isReadonly()) label = '只读';
  else if (pendingSave) label = '正在保存…';
  else if (dirty) label = saveFailed ? '保存失败 · 请重试' : '待保存';
  if (badge.textContent !== label) badge.textContent = label;
  badge.classList.toggle('error', dirty && saveFailed);
}

async function writeNoteEdits() {
  while (hasNoteEdits()) {
    requireWrite();
    const note = state.openNote;
    const body = el('note-body').value;
    const updated = await api('PATCH', `/notes/${encodeURIComponent(note.id)}`, {
      body_md: body, reason: 'shell-edit',
    });
    if (state.openNote !== note) return;
    note.body_md = body;
    note.updated_at = updated.updated_at;
    showNoteTimestamp(note.updated_at);
  }
}

async function flushNoteEdits() {
  clearTimeout(saveTimer);
  if (pendingSave) return pendingSave;
  if (!hasNoteEdits()) return;
  saveFailed = false;
  pendingSave = writeNoteEdits().catch((error) => {
    saveFailed = true;
    throw error;
  }).finally(() => {
    pendingSave = null;
    renderSaveState();
  });
  renderSaveState();
  return pendingSave;
}

function scheduleNoteSave() {
  clearTimeout(saveTimer);
  saveFailed = false;
  renderSaveState();
  if (hasNoteEdits()) saveTimer = setTimeout(() => flushNoteEdits().catch(fail), 750);
}

function bindEditor() {
  el('note-body').addEventListener('input', scheduleNoteSave);
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey ||
        event.key.toLowerCase() !== 's' || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    if (!isReadonly()) saveNote().catch(fail);
  });
  let closing = false;
  let discard = false;
  window.addEventListener('beforeunload', (event) => {
    if (!discard && (pendingSave || hasNoteEdits())) {
      event.preventDefault();
      event.returnValue = false;
    }
  });
  return window.phonote.onSaveBeforeClose(async () => {
    if (closing) return;
    closing = true;
    el('note-body').readOnly = true;
    try {
      await flushNoteEdits();
      await window.phonote.finishClose();
    } catch (error) {
      fail(error);
      discard = window.confirm('保存失败。要放弃未保存的正文并关闭窗口吗？点「取消」可继续编辑并重试保存。');
      if (discard) await window.phonote.finishClose();
    } finally {
      closing = false;
      el('note-body').readOnly = isReadonly();
    }
  });
}

async function openNote(noteId) {
  const serial = ++noteLoadSerial;
  const editor = el('note-body');
  editor.readOnly = true;
  let note;
  try {
    await flushNoteEdits();
    if (serial !== noteLoadSerial) return false;
    note = await api('GET', `/notes/${encodeURIComponent(noteId)}`);
  } finally {
    if (serial === noteLoadSerial) editor.readOnly = isReadonly();
  }
  if (serial !== noteLoadSerial) return false;
  resetAssistant();
  if (state.openNote?.id !== note.id) resetAnnotationDraft();
  state.openNote = note;
  el('note-empty').classList.add('hidden');
  el('note').classList.remove('hidden');
  el('note-title').textContent = note.name;
  showNoteTimestamp(note.updated_at);
  editor.value = note.body_md || '';
  showDocument(note);
  saveFailed = false;
  renderSaveState();

  const images = el('note-images');
  images.replaceChildren();
  updateAnnotationComposer();
  renderAnnotations(note.annotations || []);
  renderAssistant();
  try {
    for (const [index, image] of (note.images || []).entries()) {
      const src = await imageUrl(image);
      if (serial !== noteLoadSerial) return false;
      if (src) images.append(assistantImage(image.capture_id, src, index));
    }
    await loadDiscuss();
    if (serial === noteLoadSerial) say(`打开笔记：${note.name}`);
  } catch (error) {
    if (serial === noteLoadSerial) fail(error);
  }
  return serial === noteLoadSerial;
}

async function saveNote() {
  requireWrite();
  if (!state.openNote) {
    say('先选一篇笔记');
    return;
  }
  const note = state.openNote;
  await flushNoteEdits();
  if (state.openNote === note) say(`已保存：${note.name}`);
}

async function loadRevisions() {
  if (!state.openNote) {
    say('先选一篇笔记');
    return;
  }
  const note = state.openNote;
  const revisions = await api('GET', `/notes/${encodeURIComponent(note.id)}/revisions`);
  if (note !== state.openNote) return;
  state.revisions = revisions;
  if (state.revisions.length === 0) {
    say('这篇笔记还没有历史版本');
    return;
  }
  say(`共 ${state.revisions.length} 个历史版本，最新一个：${state.revisions[0].created_at}`);
}

async function rollbackLatest() {
  requireWrite();
  if (!state.openNote) {
    say('先选一篇笔记');
    return;
  }
  const note = state.openNote;
  const serial = noteLoadSerial;
  const editor = el('note-body');
  editor.readOnly = true;
  try {
    await flushNoteEdits();
    if (serial !== noteLoadSerial) return;
    await loadRevisions();
    if (serial !== noteLoadSerial) return;
    const latest = state.revisions[0];
    if (!latest) return;
    const restored = await api('POST', `/notes/${encodeURIComponent(note.id)}/rollback`, {
      revision_id: latest.revision_id,
    });
    if (note !== state.openNote) return;
    note.body_md = restored.body_md || '';
    note.updated_at = restored.updated_at;
    showNoteTimestamp(note.updated_at);
    editor.value = note.body_md;
    refreshBody();
    renderSaveState();
    say(`已回滚到版本 ${latest.revision_id}`);
  } finally {
    if (serial === noteLoadSerial) editor.readOnly = isReadonly();
  }
}

// ---------------------------------------------------------------- 批注区

let imageAnnotationDraft = null;
let postingAnnotation = false;

function resetAnnotationDraft() {
  imageAnnotationDraft = null;
  el('annotation-kind').value = 'note';
  el('annotation-body').value = '';
}

function annotationRect(anchor) {
  if (anchor?.type !== 'rect' || !Array.isArray(anchor.rect) || anchor.rect.length !== 4 ||
      !anchor.rect.every(Number.isFinite)) return null;
  const [x, y, width, height] = anchor.rect;
  if (x < 0 || y < 0 || x >= 1 || y >= 1 || width <= 0 || height <= 0 ||
      x + width > 1.000001 || y + height > 1.000001) return null;
  return { x, y, width, height };
}

function beginImageAnnotation(captureId, rect) {
  const note = state.openNote;
  if (isReadonly() || !note?.images?.some(image => image.capture_id === captureId)) return;
  const anchor = { type: 'rect', capture_id: captureId, rect: [rect.x, rect.y, rect.width, rect.height] };
  if (!annotationRect(anchor)) return;
  imageAnnotationDraft = { noteId: note.id, anchor };
  el('annotation-kind').value = 'image';
  if (el('annotation-sidebar').hidden) el('toggle-annotations').click();
  updateAnnotationComposer();
  el('annotation-body').focus();
}

function currentImageAnchor() {
  if (!imageAnnotationDraft || imageAnnotationDraft.noteId !== state.openNote?.id) return null;
  const anchor = imageAnnotationDraft.anchor;
  return state.openNote.images?.some(image => image.capture_id === anchor.capture_id) ? anchor : null;
}

function selectedTextAnchor() {
  const editor = el('note-body');
  const value = editor.value;
  const start = editor.hidden ? readingSelection?.start : editor.selectionStart;
  const end = editor.hidden ? readingSelection?.end : editor.selectionEnd;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (start === end || !value.slice(start, end).trim()) return null;
  return { type: 'text', quote: value.slice(start, end), offset: start,
    prefix: value.slice(Math.max(0, start - 32), start), suffix: value.slice(end, end + 32) };
}

function locateTextAnchor(anchor, text) {
  const { quote, prefix, suffix, offset } = anchor;
  if (typeof quote !== 'string' || !quote) return -1;
  // Edits can move a repeated quote. Prefer its neighbours; ambiguity is shown to the reader.
  const matchesContext = pos => (!prefix || text.endsWith(prefix, pos)) &&
    (!suffix || text.startsWith(suffix, pos + quote.length));
  if (Number.isInteger(offset) && offset >= 0 && text.startsWith(quote, offset) && matchesContext(offset)) return offset;
  let unique = -1;
  let contextMatch = -1;
  for (let pos = text.indexOf(quote); pos !== -1; pos = text.indexOf(quote, pos + 1)) {
    unique = unique === -1 ? pos : -2;
    if (matchesContext(pos)) contextMatch = contextMatch === -1 ? pos : -2;
  }
  return contextMatch >= 0 ? contextMatch : unique;
}

function updateAnnotationComposer() {
  const kind = el('annotation-kind').value;
  const locked = isReadonly() || !state.openNote;
  for (const id of ['annotation-kind', 'annotation-color', 'annotation-body']) el(id).disabled = locked;
  el('annotation-submit').disabled = locked || postingAnnotation;
  const regionButton = el('annotation-region');
  el('annotation-target').hidden = kind === 'note';
  regionButton.hidden = kind !== 'image';
  if (kind === 'image') {
    const images = state.openNote?.images || [];
    const anchor = currentImageAnchor();
    const index = images.findIndex(image => image.capture_id === anchor?.capture_id);
    el('annotation-anchor').textContent = index >= 0 ? `已选截图 ${index + 1} 的区域` :
      (images.length ? '先在截图上框出要批注的区域。' : '这篇笔记还没有截图。');
    regionButton.disabled = locked || !images.length;
    regionButton.textContent = anchor ? '重新框选' : '框选区域';
  } else if (kind === 'text') {
    const quote = selectedTextAnchor()?.quote;
    el('annotation-anchor').textContent = quote ? `已选「${quote.slice(0, 48)}${quote.length > 48 ? '…' : ''}」` : '先在笔记正文中选中一段文字。';
  }
}

function renderAnnotations(annotations) {
  el('annotation-count').textContent = String(annotations.length);
  const container = el('annotations');
  container.replaceChildren();
  if (!annotations.length) {
    container.append(hint('暂无批注'));
    return;
  }
  for (const annotation of annotations) {
    const anchor = annotation.anchor;
    const rect = annotationRect(anchor);
    const imageIndex = rect ? (state.openNote?.images || []).findIndex(image => image.capture_id === anchor.capture_id) : -1;
    const textLink = annotation.kind === 'text' && anchor?.type === 'text' && typeof anchor.quote === 'string' && anchor.quote;
    const imageLink = annotation.kind === 'image' && imageIndex >= 0;
    const card = document.createElement('div');
    card.className = `annotation ${annotation.color || 'yellow'}`;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const label = document.createElement('span');
    const scope = imageLink ? `截图 ${imageIndex + 1} · 定位区域` : textLink ? '文字 · 定位原文' :
      annotation.kind === 'note' ? '整篇' : '原位置不可定位';
    const date = new Date(annotation.created_at);
    label.textContent = scope;
    if (Number.isFinite(date.getTime())) label.title = date.toLocaleString('zh-CN');
    const remove = document.createElement('button');
    remove.className = 'icon';
    remove.dataset.icon = 'trash-2';
    remove.setAttribute('aria-label', '删除批注');
    remove.title = '删除批注';
    remove.disabled = isReadonly();
    remove.addEventListener('click', async () => {
      try {
        requireWrite();
        const note = state.openNote;
        await api('DELETE', `/annotations/${encodeURIComponent(annotation.annotation_id)}`);
        if (state.openNote !== note) return;
        note.annotations = note.annotations.filter((item) => item.annotation_id !== annotation.annotation_id);
        renderAnnotations(note.annotations);
        say('批注已删除');
      } catch (error) {
        fail(error);
      }
    });
    meta.append(label, remove);
    const body = document.createElement(imageLink || textLink ? 'button' : 'div');
    body.textContent = annotation.body_md;
    if (imageLink || textLink) {
      body.type = 'button';
      body.className = 'annotation-locate';
      body.title = imageLink ? '查看截图中标记的区域' : `定位「${anchor.quote}」`;
      body.addEventListener('click', () => {
        if (imageLink) {
          openBoardImage(anchor.capture_id, rect).catch(fail);
          return;
        }
        const editor = el('note-body');
        const offset = locateTextAnchor(anchor, editor.value);
        if (offset < 0) { say('正文已修改，无法确定这段原文的位置'); return; }
        setReading(false);
        editor.focus();
        editor.setSelectionRange(offset, offset + anchor.quote.length);
      });
    }
    card.append(meta, body);
    container.append(card);
  }
}

async function addAnnotation(event) {
  event.preventDefault();
  if (postingAnnotation) return;
  let submitted = false;
  try {
    requireWrite();
    if (!state.openNote) {
      say('先选一篇笔记');
      return;
    }
    const body = el('annotation-body').value.trim();
    if (!body) {
      say('批注内容不能为空');
      return;
    }
    const kind = el('annotation-kind').value;
    const anchor = kind === 'image' ? currentImageAnchor() : kind === 'text' ? selectedTextAnchor() : { type: 'note' };
    if (!anchor) {
      say(kind === 'image' ? '先框选要批注的截图区域' : '先在正文中选中要批注的文字');
      return;
    }
    const note = state.openNote;
    submitted = postingAnnotation = true;
    el('annotation-submit').disabled = true;
    const annotation = await api('POST', `/notes/${encodeURIComponent(note.id)}/annotations`, {
      kind,
      anchor,
      body_md: body,
      color: el('annotation-color').value,
    });
    if (state.openNote !== note) return;
    if (el('annotation-body').value.trim() === body && el('annotation-kind').value === kind &&
        (kind !== 'image' || currentImageAnchor() === anchor)) resetAnnotationDraft();
    note.annotations = [...(note.annotations || []), annotation];
    renderAnnotations(note.annotations);
    say('批注已添加');
  } catch (error) {
    fail(error);
  } finally {
    if (submitted) {
      postingAnnotation = false;
      updateAnnotationComposer();
    }
  }
}

// ---------------------------------------------------------------- 写操作

function startTreeEdit(action, target = findNode(state.treeSelection)) {
  requireWrite();
  setLibrary(true);
  if (treeSubmitting) return;
  if (action === 'rename' && !target) return say('先选一个目录或笔记');
  const parentId = parentForCreation();
  const folderName = findNode(parentId)?.name || '根目录';
  treeEdit = { action, target, parentId };
  const rename = action === 'rename';
  const kind = action === 'folder' ? '目录' : '笔记';
  el('tree-edit-label').textContent = rename ? `重命名「${target.name}」` : `在「${folderName}」中新建${kind}`;
  el('tree-confirm').textContent = rename ? '改名' : '创建';
  const input = el('tree-name');
  input.value = rename ? target.name : '';
  input.placeholder = rename ? '新名称' : `${kind}名称`;
  input.setCustomValidity('');
  el('tree-edit').hidden = false;
  input.focus();
  input.select();
}

function closeTreeEdit() {
  treeEdit = null;
  el('tree-edit').hidden = true;
}

async function submitTreeEdit(event) {
  event.preventDefault();
  if (!treeEdit || treeSubmitting) return;
  const { action, target, parentId } = treeEdit;
  const input = el('tree-name');
  const name = input.value.trim();
  if (!name) {
    input.setCustomValidity('请输入名称');
    input.reportValidity();
    return;
  }
  treeSubmitting = true;
  const form = el('tree-edit');
  form.inert = true;
  const serial = treeSelectionSerial;
  try {
    requireWrite();
    let result;
    if (action === 'rename') {
      result = name === target.name ? target : await api('PATCH', `/nodes/${encodeURIComponent(target.id)}`, { name });
      if (result.id === state.openNote?.id) {
        state.openNote.name = result.name;
        el('note-title').textContent = result.name;
      }
    } else {
      const body = { parent_id: parentId, kind: action, name };
      if (action === 'note') {
        await flushNoteEdits();
        body.body_md = '';
        body.template = state.config.useTemplate === false ? null : 'lecture';
      }
      result = await api('POST', '/nodes', body);
    }
    closeTreeEdit();
    await loadTree();
    if (serial !== treeSelectionSerial) return;
    if (action === 'rename') focusTreeItem(treeItem(result.id));
    else await selectNode(result);
    say(action === 'rename' ? `已改名为：${result.name}` : `已创建：${result.name}`);
  } finally {
    treeSubmitting = false;
    form.inert = false;
    if (treeEdit) input.focus();
  }
}

async function deleteSelected() {
  requireWrite();
  const target = findNode(state.treeSelection);
  if (!target) {
    say('先选一个目录或笔记');
    return;
  }
  if (target.kind === 'folder' && target.children?.length) {
    say('仅可删除空目录');
    return;
  }
  const detail = target.kind === 'note' ? '图片会留在缓冲区。' : '';
  if (!window.confirm(`删除「${target.name}」？${detail}`)) return;
  if (state.openNote?.id === target.id) await flushNoteEdits();
  await api('DELETE', `/nodes/${encodeURIComponent(target.id)}?recursive=false`);
  if (state.openNote?.id === target.id) {
    ++noteLoadSerial;
    closeDocument();
  }
  if (state.treeSelection === target.id) state.treeSelection = target.parent_id;
  await loadTree();
  if (target.kind === 'note') await loadBuffer();
  say('已删除');
}

async function composeNote() {
  requireWrite();
  if (state.selected.size === 0) {
    say('先在截图暂存区选至少一张图');
    return;
  }
  const button = el('compose');
  if (button.disabled) return;
  button.disabled = true;
  const initialTitle = el('title').value;
  const captureIds = [...state.selected];
  const parentId = parentForCreation();
  const serial = treeSelectionSerial;
  try {
    await flushNoteEdits();
    const composed = await api('POST', '/notes', {
      parent_id: parentId,
      capture_ids: captureIds,
      title: initialTitle.trim() || `笔记 ${new Date().toLocaleString('zh-CN')}`,
      body_md: '',
    });
    for (const id of captureIds) state.selected.delete(id);
    if (el('title').value === initialTitle) el('title').value = '';
    await Promise.all([loadTree(), loadBuffer()]);
    if (serial !== treeSelectionSerial) return;
    await selectNode(composed);
    say(`已组成笔记：${composed.name}（${(composed.images || []).length} 张图）`);
  } finally {
    button.disabled = isReadonly();
  }
}

async function exportNote() {
  if (!state.openNote) {
    say('先选一篇笔记');
    return;
  }
  const note = state.openNote;
  await flushNoteEdits();
  if (state.openNote !== note) return;
  const markdown = await api('GET', `/notes/${encodeURIComponent(note.id)}/export`);
  await navigator.clipboard.writeText(String(markdown));
  say('Markdown 已复制到剪贴板');
}

async function captureNow() {
  requireWrite();
  const payload = await window.phonote.capture();
  state.previews.set(payload.capture.capture_id, payload.preview);
  await loadBuffer();
  say('截图已放入暂存区');
}

// ---------------------------------------------------------------- 讨论区（P2）

let noteLoadSerial = 0;

function renderMessage(message) {
  const row = document.createElement('div');
  row.className = `msg msg-${message.role}`;
  const who = document.createElement('span');
  who.className = 'msg-who';
  who.textContent = message.role === 'assistant' ? 'AI' : '我';
  const body = document.createElement('div');
  body.className = 'msg-body';
  body.textContent = message.body;
  row.append(who, body);
  if (message.role === 'assistant' && message.body?.trim() && !isReadonly()) {
    const review = document.createElement('button');
    review.className = 'secondary review-message';
    review.textContent = '整理到笔记';
    const noteId = state.openNote.id;
    review.addEventListener('click', () => {
      if (state.openNote?.id === noteId && !isReadonly()) {
        openReply({ summary: message.body, edits: [] });
      }
    });
    row.append(review);
  }
  return row;
}

async function loadDiscuss() {
  if (!state.openNote) {
    return;
  }
  const box = el('discuss');
  const serial = noteLoadSerial;
  const messages = await api(
    'GET',
    `/notes/${encodeURIComponent(state.openNote.id)}/messages?limit=50`
  );
  if (serial !== noteLoadSerial) return;
  if (!messages.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '可以提问、总结课堂内容，或整理需要回看的段落。';
    box.replaceChildren(empty);
    return;
  }
  box.replaceChildren(...messages.map(renderMessage));
  box.scrollTop = box.scrollHeight;
}

// ---------------------------------------------------------------- 设置与只读

function applyMode() {
  const readonly = isReadonly();
  if (readonly) closeTreeEdit();
  el('mode').textContent = readonly ? '只读模式' : '';
  for (const id of ['capture', 'compose', 'save', 'new-folder', 'new-note', 'rename', 'delete', 'start-course', 'start-note', 'start-capture']) {
    el(id).disabled = readonly;
  }
  if (!state.openNote) resetAnnotationDraft();
  updateAnnotationComposer();
  renderAnnotations(state.openNote?.annotations || []);
  el('rollback').disabled = readonly;
  updateTreeActions();
  renderSaveState();
  renderAssistant();
}

function openSettings(mode, section = mode ? 'models' : 'screens') {
  el('cfg-base').value = state.config.apiBase || '';
  el('cfg-key').value = '';
  el('cfg-key').placeholder = state.config.hasApiKey ? '已保存，留空保留' : '可选';
  el('cfg-key-remove').checked = false;
  el('cfg-key-remove').disabled = !state.config.hasApiKey;
  el('cfg-dir').value = state.config.notesDir || '';
  el('cfg-readonly').checked = Boolean(state.config.readonly);
  el('cfg-template').checked = state.config.useTemplate !== false;
  el('cfg-hotkey').value = state.config.hotkey || 'Control+Alt+P';
  el('cfg-bundle').checked = state.config.bundleBackend !== false;
  el('cfg-lan').checked = state.config.lanAccess === true;
  showMobileUrl(state.server);
  populateAssistants(el('cfg-ai-mode'), mode || activeAssistant(), settingsExternal());
  showProfile();
  showSettingsSection(section);
  el('settings-dialog').showModal();
  openDisplayChoices();
}

function showServer(status) {
  const indicator = el('connection');
  indicator.dataset.state = status?.status || 'unknown';
  indicator.textContent = ({ ready: '本机服务', external: '外部服务', error: '服务异常', starting: '启动中' })[status?.status] || '未连接';
  const target = el('server-state');
  if (!target) {
    return;
  }
  if (!status) {
    target.textContent = '本机服务：未知';
    return;
  }
  showMobileUrl(status);
  if (status.status === 'ready') {
    target.textContent = `本机服务：已就绪（127.0.0.1:${status.port}）${status.error ? ' · ' + status.error : ''}`;
  } else if (status.status === 'external') {
    target.textContent = '本机服务：使用外部地址（内置后端已关闭）';
  } else if (status.status === 'error') {
    target.textContent = `本机服务：启动失败（${status.error || '未知原因'}）`;
  } else if (status.status === 'starting') {
    target.textContent = '本机服务：启动中…';
  } else {
    target.textContent = '本机服务：未启动';
  }
}

function showMobileUrl(status) {
  const target = el('lan-url');
  if (!target) {
    return;
  }
  const url = status && status.mobileUrl;
  target.textContent = url
    ? `手机上打开：${url}（同一 Wi-Fi；首次可能要允许 Windows 防火墙放行）`
    : '勾上「允许手机访问」后，这里会显示手机要打开的地址。';
}

async function saveSettings(event) {
  event.preventDefault();
  const test = event.currentTarget.id === 'cfg-ai-test';
  await flushNoteEdits();
  const previous = state.config;
  const patch = {
    apiBase: el('cfg-base').value.trim(),
    apiKey: el('cfg-key-remove').checked ? null : el('cfg-key').value.trim(),
    notesDir: el('cfg-dir').value.trim(),
    readonly: el('cfg-readonly').checked,
    useTemplate: el('cfg-template').checked,
    hotkey: el('cfg-hotkey').value.trim() || 'Control+Alt+P',
    captureDisplayId: selectedDisplayId(),
    bundleBackend: el('cfg-bundle').checked,
    lanAccess: el('cfg-lan').checked,
    ...aiSettingsPatch(),
  };
  state.config = await window.phonote.saveConfig(patch);
  el('cfg-ai-key').value = '';
  el('cfg-key').value = '';
  updateShortcutHints();
  state.server = await window.phonote.serverStatus();
  showServer(state.server);
  if (!test) el('settings-dialog').close();
  if (previous.notesDir !== state.config.notesDir || previous.apiBase !== state.config.apiBase ||
      previous.bundleBackend !== state.config.bundleBackend || previous.hasApiKey !== state.config.hasApiKey ||
      (externalAssistant() && patch.apiKey)) {
    ++noteLoadSerial;
    ++treeSelectionSerial;
    ++treeRequest;
    ++bufferRequest;
    state.treeSelection = null;
    state.tree = [];
    collapsedFolders.clear();
    closeTreeEdit();
    state.blobs.clear();
    state.previews.clear();
    state.selected.clear();
    el('buffer').replaceChildren();
    el('buffer-count').textContent = '0';
    el('compose-form').hidden = el('pick-all').hidden = true;
    el('title').value = '';
    closeDocument();
    renderTree();
    refreshLibrary();
  } else {
    if (state.openNote) el('note-body').readOnly = isReadonly();
    applyMode();
  }
  state.hotkey = await window.phonote.hotkeyStatus();
  showHotkey(state.hotkey);
  if (await reload()) say('设置已保存');
  if (test) {
    showProfile();
    await testAssistant();
  }
}

// ---------------------------------------------------------------- 热键录制

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta']);

function keyName(event) {
  const key = event.key;
  if (key === ' ' || key === 'Spacebar') {
    return 'Space';
  }
  if (key === 'Escape' || MODIFIER_KEYS.has(key)) {
    return null;
  }
  if (/^[a-zA-Z]$/.test(key)) {
    return key.toUpperCase();
  }
  if (/^[0-9]$/.test(key)) {
    return key;
  }
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) {
    return key;
  }
  const named = {
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Enter: 'Return',
    Tab: 'Tab',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Insert: 'Insert',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
  };
  return named[key] || null;
}

function acceleratorOf(event) {
  const name = keyName(event);
  if (!name) {
    return null;
  }
  const parts = [];
  if (event.ctrlKey) {
    parts.push('Control');
  }
  if (event.altKey) {
    parts.push('Alt');
  }
  if (event.shiftKey) {
    parts.push('Shift');
  }
  if (event.metaKey) {
    parts.push('Super');
  }
  if (parts.length === 0) {
    return null;
  }
  parts.push(name);
  return parts.join('+');
}

let stopRecording;
function recordHotkey() {
  if (stopRecording) return stopRecording();
  const button = el('cfg-hotkey-record');
  const input = el('cfg-hotkey');
  button.textContent = '按下组合…';
  const stop = () => {
    window.removeEventListener('keydown', onKey, true);
    button.textContent = '录制';
    stopRecording = null;
  };
  function onKey(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      stop();
      return;
    }
    const accelerator = acceleratorOf(event);
    if (!accelerator) {
      el('hotkey-state').textContent = '需要至少一个修饰键（Ctrl / Alt / Shift）';
      return;
    }
    input.value = accelerator;
    stop();
    el('hotkey-state').textContent = `已录制 ${accelerator}，保存后生效`;
  }
  stopRecording = stop;
  window.addEventListener('keydown', onKey, true);
}

function showHotkey(status) {
  const target = el('hotkey-state');
  if (!target || !status) {
    return;
  }
  const label = status.registered ? shortcutLabel(status.accelerator).replaceAll(' ', '') : '';
  el('capture-key').textContent = label;
  el('key-binding').textContent = label || (isReadonly() ? '只读模式' : '热键未生效');
  if (status.registered) {
    target.textContent = `生效中：${status.accelerator}`;
  } else if (status.error) {
    target.textContent = status.error;
  } else {
    target.textContent = '';
  }
}

// ---------------------------------------------------------------- 启动

async function reload() {
  try {
    await Promise.all([loadTree(), loadBuffer()]);
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

async function boot() {
  state.config = await window.phonote.config();
  bindWorkspace();
  await bindEditor();
  updateShortcutHints();
  applyMode();
  state.server = await window.phonote.serverStatus();
  showServer(state.server);
  renderAssistant();
  window.phonote.onServer((status) => {
    state.server = status;
    showServer(status);
    renderAssistant();
  });

  el('capture').addEventListener('click', () => captureNow().catch(fail));
  el('compose-form').addEventListener('submit', (event) => {
    event.preventDefault();
    composeNote().catch(fail);
  });
  el('pick-all').addEventListener('click', () => {
    const tiles = el('buffer').querySelectorAll('.tile');
    if (state.selected.size === tiles.length) state.selected.clear();
    else for (const tile of tiles) state.selected.add(tile.dataset.capture);
    updatePicks();
  });
  el('save').addEventListener('click', () => saveNote().catch(fail));
  el('new-folder').addEventListener('click', () => startTreeEdit('folder'));
  el('new-note').addEventListener('click', () => startTreeEdit('note'));
  el('rename').addEventListener('click', () => startTreeEdit('rename'));
  el('tree').addEventListener('keydown', treeKey);
  el('tree').addEventListener('click', (event) => {
    const row = event.target.closest('.node');
    if (!row) return;
    const item = row.parentElement;
    if (event.target.matches('.tree-marker') && item.hasAttribute('aria-expanded')) {
      toggleFolder(item);
    } else {
      selectNode(findNode(item.dataset.id)).catch(fail);
    }
  });
  el('tree-edit').addEventListener('submit', (event) => submitTreeEdit(event).catch(fail));
  el('tree-name').addEventListener('input', (event) => event.target.setCustomValidity(''));
  function cancelTreeEdit() {
    if (treeSubmitting) return;
    closeTreeEdit();
    focusTreeItem(treeItem(state.treeSelection));
  }
  el('tree-cancel').addEventListener('click', cancelTreeEdit);
  el('tree-name').addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      cancelTreeEdit();
    }
  });
  el('delete').addEventListener('click', () => deleteSelected().catch(fail));
  el('export').addEventListener('click', () => exportNote().catch(fail));
  el('revisions').addEventListener('click', () => loadRevisions().catch(fail));
  el('rollback').addEventListener('click', () => rollbackLatest().catch(fail));
  el('settings').addEventListener('click', () => openSettings());
  el('cfg-hotkey-record').addEventListener('click', recordHotkey);
  el('cfg-refresh-displays').addEventListener('click', refreshDisplayChoices);
  el('cfg-displays').addEventListener('change', () => { el('cfg-display-status').textContent = ''; });
  state.hotkey = await window.phonote.hotkeyStatus();
  showHotkey(state.hotkey);
  el('cfg-cancel').addEventListener('click', () => el('settings-dialog').close());
  el('open-folder').addEventListener('click', () => window.phonote.openFolder('notes'));
  el('annotation-form').addEventListener('submit', addAnnotation);
  el('annotation-kind').addEventListener('change', updateAnnotationComposer);
  for (const event of ['select', 'input']) {
    el('note-body').addEventListener(event, () => {
      if (el('annotation-kind').value === 'text') updateAnnotationComposer();
    });
  }
  el('annotation-region').addEventListener('click', () => {
    const anchor = currentImageAnchor();
    const captureId = anchor?.capture_id || state.openNote?.images?.[0]?.capture_id;
    if (captureId && !isReadonly()) openBoardImage(captureId, annotationRect(anchor), true).catch(fail);
  });
  bindAssistant();
  async function submitSettings(event) {
    event.preventDefault();
    if (savingAssistantSettings || !el('settings-form').reportValidity()) return;
    savingAssistantSettings = true;
    el('cfg-cancel').disabled = el('cfg-save').disabled = el('cfg-ai-test').disabled = true;
    try {
      await saveSettings(event);
    } catch (error) {
      el('cfg-ai-result').textContent = error.message;
      fail(error);
    } finally {
      savingAssistantSettings = false;
      el('cfg-cancel').disabled = el('cfg-save').disabled = el('cfg-ai-test').disabled = false;
      renderAssistant();
    }
  }
  el('settings-form').addEventListener('submit', submitSettings);
  el('cfg-ai-test').addEventListener('click', submitSettings);
  el('settings-dialog').addEventListener('cancel', (event) => {
    if (savingAssistantSettings) event.preventDefault();
  });
  el('settings-dialog').addEventListener('close', () => {
    stopRecording?.();
    clearDisplayChoices();
    el('cfg-ai-key').value = '';
    el('cfg-key').value = '';
  });

  window.phonote.onCaptured(async (payload) => {
    try {
      state.previews.set(payload.capture.capture_id, payload.preview);
      await loadBuffer();
      say('截图已放入暂存区');
    } catch (error) {
      fail(error);
    }
  });
  window.phonote.onError((message) => fail(message));

  const loaded = await reload();
  // 热键没注册上时不能装作正常：状态行直接说清楚，工具栏按钮仍可用。
  if (state.config.settingsWarning) {
    say(state.config.settingsWarning, 'error');
  } else if (state.server?.error) {
    say(state.server.error, 'error');
  } else if (state.server && state.server.status === 'error') {
    say(`本机服务启动失败：${state.server.error || '未知原因'}`, 'error');
  } else if (!isReadonly() && !state.hotkey?.registered) {
    say(`热键未生效（${state.hotkey?.error || '未知原因'}），仍可点击「截图」`, 'error');
  } else if (loaded) {
    say('工作台已就绪');
  }
}

boot().catch(fail);
