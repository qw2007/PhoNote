'use strict';

const openBoardImage = (() => {
  const control = name => document.getElementById(`board-${name}`);
  const dialog = control('viewer');
  const viewport = control('viewport');
  const frame = control('frame');
  const image = control('image');
  const mark = control('mark');
  const select = control('select');
  let current = null;
  let scale = null; // null follows the available space as the window changes.
  let selecting = false;
  let drag = null;

  function message(text) {
    control('status').textContent = text;
    control('status').hidden = !text;
  }

  function fitScale() {
    // The stage leaves 12 px of space on each edge of the screenshot.
    return Math.min(Math.max(1, viewport.clientWidth - 24) / image.naturalWidth,
      Math.max(1, viewport.clientHeight - 24) / image.naturalHeight, 1);
  }

  function drawScale() {
    if (frame.hidden || !image.naturalWidth) return;
    const value = scale ?? fitScale();
    frame.style.width = `${image.naturalWidth * value}px`;
    control('scale').value = `${Math.round(value * 100)}%`;
    control('zoom-out').disabled = value <= Math.min(0.25, fitScale() / 2);
    control('zoom-in').disabled = value >= 4;
    frame.dataset.tool = selecting ? 'select' :
      viewport.scrollWidth > viewport.clientWidth || viewport.scrollHeight > viewport.clientHeight ? 'pan' : '';
  }

  function point(clientX, clientY) {
    const bounds = frame.getBoundingClientRect();
    const clamp = value => Math.min(1, Math.max(0, value));
    return { x: clamp((clientX - bounds.left) / bounds.width),
      y: clamp((clientY - bounds.top) / bounds.height) };
  }

  function viewportCenter() {
    const bounds = viewport.getBoundingClientRect();
    return { x: bounds.left + viewport.clientWidth / 2, y: bounds.top + viewport.clientHeight / 2 };
  }

  function centerOn(p) {
    const bounds = frame.getBoundingClientRect();
    const center = viewportCenter();
    viewport.scrollLeft += bounds.left + p.x * bounds.width - center.x;
    viewport.scrollTop += bounds.top + p.y * bounds.height - center.y;
  }

  function zoom(factor) {
    if (frame.hidden) return;
    const center = viewportCenter();
    const p = point(center.x, center.y);
    scale = Math.min(4, Math.max(Math.min(0.25, fitScale() / 2), (scale ?? fitScale()) * factor));
    drawScale();
    centerOn(p);
  }

  function highlight(rect) {
    mark.hidden = !rect;
    if (!rect) return;
    mark.style.left = `${rect.x * 100}%`;
    mark.style.top = `${rect.y * 100}%`;
    mark.style.width = `${rect.width * 100}%`;
    mark.style.height = `${rect.height * 100}%`;
  }

  function setSelectionMode(enabled) {
    selecting = enabled && !isReadonly();
    select.setAttribute('aria-pressed', String(selecting));
    message(selecting ? '在板书上拖动，框选要批注的区域。' : '');
    drawScale();
  }

  async function open(captureId, rect = null, selectRegion = false, fromTimeline = false) {
    const note = state.sample?.note || state.openNote;
    if (!note) return;
    // An overflow frame is still part of the class, even though the note has
    // reached its image limit. It can be viewed but not annotated on this note.
    const detached = fromTimeline && !note.images.some(item => item.capture_id === captureId);
    const images = detached ? [{ capture_id: captureId }] : note.images || [];
    const index = images.findIndex(item => item.capture_id === captureId);
    if (index < 0) return;
    const request = { noteId: note.id, captureId, index, images };
    current = request;
    drag = null;
    scale = null;
    frame.hidden = true;
    highlight(null);
    control('actions').hidden = true;
    control('error').hidden = true;
    control('title').textContent = note.name || '板书截图';
    control('title').removeAttribute('title');
    control('count').textContent = `截图 ${index + 1} / ${images.length}`;
    control('prev').disabled = index === 0;
    control('next').disabled = index === images.length - 1;
    control('scale').value = '';
    control('zoom-in').disabled = control('zoom-out').disabled = control('fit').disabled = true;
    select.hidden = isReadonly() || detached;
    select.disabled = true;
    image.alt = `${note.name || '笔记'} · 截图 ${index + 1}`;
    if (!dialog.open) dialog.showModal();
    setSelectionMode(false);
    message('正在载入截图…');
    try {
      const src = await imageUrl(images[index]);
      if (!src) throw new Error('missing capture');
      if (current !== request || !dialog.open) return;
      image.src = src;
      await image.decode();
    } catch {
      if (current === request && dialog.open) message('无法打开这张截图，请检查笔记库中的图片。');
      return;
    }
    if (current !== request || !dialog.open) return;
    if ((state.sample?.note || state.openNote)?.id !== request.noteId) {
      dialog.close();
      return;
    }
    frame.hidden = false;
    select.disabled = Boolean(state.sample) || isReadonly() || detached;
    control('fit').disabled = false;
    setSelectionMode(selectRegion);
    if (rect) {
      const focusScale = Math.min(viewport.clientWidth / (image.naturalWidth * rect.width * 1.5),
        viewport.clientHeight / (image.naturalHeight * rect.height * 1.5), 2);
      scale = Math.max(fitScale(), focusScale);
      drawScale();
      highlight(rect);
      centerOn({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
      if (!selecting) message('已定位到批注区域。');
    } else {
      viewport.scrollTo(0, 0);
      if (detached) message('时间轴中的截图，尚未加入这篇笔记。');
    }
    return true;
  }

  function step(direction) {
    if (!current || current.noteId !== (state.sample?.note || state.openNote)?.id) return;
    const target = current.images[current.index + direction];
    if (target) open(target.capture_id, null, selecting).catch(fail);
  }

  function regionFrom(start, end) {
    return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
      width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
  }

  frame.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !frame.dataset.tool) return;
    drag = { id: event.pointerId, start: point(event.clientX, event.clientY), x: event.clientX,
      y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    if (selecting) highlight(null);
    frame.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  frame.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    if (selecting) {
      highlight(regionFrom(drag.start, point(event.clientX, event.clientY)));
    } else {
      viewport.scrollTo(drag.left + drag.x - event.clientX, drag.top + drag.y - event.clientY);
    }
  });
  frame.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const start = drag.start;
    drag = null;
    if (!selecting) return;
    const rect = regionFrom(start, point(event.clientX, event.clientY));
    if (rect.width * frame.clientWidth < 3 || rect.height * frame.clientHeight < 3) {
      highlight(null);
      return;
    }
    const target = current;
    dialog.close();
    if (target?.noteId === state.openNote?.id && !isReadonly()) {
      beginImageAnnotation(target.captureId, rect);
    }
  });
  frame.addEventListener('lostpointercapture', () => {
    if (drag && selecting) highlight(null);
    drag = null;
  });

  control('prev').addEventListener('click', () => step(-1));
  control('next').addEventListener('click', () => step(1));
  control('zoom-in').addEventListener('click', () => zoom(1.5));
  control('zoom-out').addEventListener('click', () => zoom(1 / 1.5));
  control('fit').addEventListener('click', () => { scale = null; drawScale(); });
  select.addEventListener('click', () => setSelectionMode(!selecting));
  control('close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    current = null;
    drag = null;
    frame.hidden = true;
    image.removeAttribute('src');
  });
  dialog.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey || drag) return;
    if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'ArrowRight') step(1);
    else return;
    event.preventDefault();
  });
  new ResizeObserver(drawScale).observe(viewport);
  return open;
})();
