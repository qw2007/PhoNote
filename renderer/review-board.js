'use strict';

const eventNames = { capture: '板书', question: '疑问', mark: '重点', annotation: '批注', reply: 'AI 回复' };
const boardNumber = n => String(n).padStart(2, '0');

function bindReviewBoard({ choose, expand, change, refresh, showBoard }) {
  const image = el('review-image');
  const frame = el('review-frame');
  const empty = el('review-no-image');
  const full = el('review-expand');
  const error = el('review-error');
  const content = el('thought-content');
  const edit = el('thought-edit');
  const input = el('thought-text');
  const write = el('review-write');
  const resolve = el('review-resolve');
  const ask = el('review-ask');
  const scroll = el('review-board').querySelector('.review-scroll');
  let session = null;
  let event = null;
  let boards = [];
  let index = -1;
  let request = 0;
  let busy = false;
  let draft = null;
  let returnFocus = null;
  const writable = () => Boolean(session && (state.sample || !isReadonly()));
  const canChange = () => writable() && session.can_review_passages && !busy && !draft;

  function message(text = '') {
    error.hidden = !text;
    error.textContent = text;
  }

  function confirmExit(action) {
    if (busy) {
      message('正在保存这条记录，请稍后再试。');
      return false;
    }
    if (!draft || input.value === draft.initial) return true;
    return window.confirm('思路尚未保存。确定放弃修改并' + action + '吗？');
  }

  function resetImage() {
    ++request;
    image.removeAttribute('src');
    delete image.dataset.capture;
    frame.hidden = true;
    full.disabled = true;
    empty.hidden = true;
  }
  async function load(event) {
    resetImage();
    const serial = request;
    const id = event.capture_id;
    empty.hidden = false;
    empty.textContent = id ? '正在载入板书…' : '这个时间点没有关联板书';
    if (!id) return;
    try {
      const src = await imageUrl(event);
      if (serial !== request) return;
      if (!src) throw Error();
      image.src = src;
      await image.decode();
      if (serial !== request) return;
      image.alt = lectureTime(event.offset_ms) + ' 的课堂板书';
      image.dataset.capture = id;
      frame.hidden = false;
      full.disabled = false;
      empty.hidden = true;
    } catch {
      if (serial === request) empty.textContent = '未找到这张原图，请检查笔记库。仍可回看文字和思路。';
    }
  }

  function tools() {
    const editing = Boolean(draft);
    el('review-link').hidden = !writable() || !session.can_review_passages || editing;
    el('review-link').disabled = busy;
    el('review-edit').hidden = !writable() || editing;
    el('review-toggle').disabled = editing;
    el('thought-save').disabled = el('thought-cancel').disabled = input.readOnly = busy;
    resolve.hidden = event.kind !== 'question' || !writable() || editing;
    resolve.disabled = busy;
    resolve.setAttribute('aria-pressed', String(Boolean(event.resolved)));
    resolve.textContent = event.resolved ? '已解决 · 重开' : '标为已解决';
    resolve.dataset.icon = event.resolved ? 'rotate-ccw' : 'check';
    resolve.classList.toggle('primary', !event.resolved);
    write.hidden = !writable() || !session.can_review_passages || editing;
    write.disabled = busy;
    write.textContent = event.review?.thought ? '编辑思路' : '补写思路';
    ask.hidden = editing || state.sample || event.kind !== 'question' || activeAssistant() === 'off';
    ask.disabled = busy;
    edit.hidden = !editing;
    content.hidden = editing || !event.review?.thought;
    content.replaceChildren();
    if (!content.hidden) content.append(readingView(event.review.thought));
  }

  function show(lesson, item) {
    const changed = item.id !== event?.id || session?.id !== lesson.id;
    const newImage = !event || changed || item.capture_id !== event.capture_id;
    session = lesson;
    event = item;
    boards = lesson.events.filter(e => e.kind === 'capture' && e.capture_id);
    index = boards.findIndex(e => e.id === item.id);
    if (index < 0 && item.capture_id) index = boards.findIndex(e => e.capture_id === item.capture_id);
    const number = index >= 0 ? boardNumber(index + 1) : '–';
    el('review-board-count').textContent = number + '  /  ' + boardNumber(boards.length);
    el('review-board-prev').disabled = index <= 0;
    el('review-board-next').disabled = index >= boards.length - 1;
    el('review-kind').textContent = item.kind === 'question' ? item.resolved ? '已解决' : '待解疑问' : eventNames[item.kind];
    el('review-kind').dataset.icon = item.kind === 'question' ? item.resolved ? 'check' : 'message-square-text' :
      ({ capture: 'images', mark: 'notebook-pen', annotation: 'pen-line', reply: 'sparkles' })[item.kind];
    el('review-stamp').textContent = lectureTime(item.offset_ms);
    el('review-source').textContent = index >= 0 ? '板书 ' + number : item.capture_id ? '关联截图' : '仅文字';
    el('review-label').textContent = item.label || (item.kind === 'capture' ? '板书 ' + number : '课堂' + eventNames[item.kind]);
    if (changed) {
      draft = null;
      input.value = '';
      message();
      scroll.scrollTop = 0;
    }
    tools();
    if (newImage) load(item);
  }

  function start() {
    if (!canChange()) return;
    state.paragraph.finish();
    showBoard(true);
    message();
    input.value = event.review?.thought || '';
    draft = { initial: input.value, review: event.review };
    tools();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    edit.scrollIntoView({ block: 'nearest' });
  }
  function cancel() {
    if (!confirmExit('取消补写')) return;
    draft = null;
    input.value = '';
    message();
    tools();
    write.focus();
  }

  async function persist(values) {
    if (busy || !session?.can_review_passages || !writable()) return;
    const old = draft ? draft.review : event.review;
    const payload = {
      passage: old?.passage || null, thought: old?.thought || '', expected_revision: old?.revision || 0, ...values,
    };
    const id = event.id;
    const lessonId = session.id;
    const writing = Boolean(draft);
    message();
    busy = true;
    tools();
    try {
      const data = state.sample ? { ...payload, revision: payload.expected_revision + 1 } :
        await api('PUT', '/lectures/' + encodeURIComponent(lessonId) + '/events/' + encodeURIComponent(id) + '/review', payload);
      if (session?.id !== lessonId || event?.id !== id) return;
      event.review = data;
      draft = null;
      input.value = '';
      refresh(true);
      if (writing) {
        write.focus({ preventScroll: true });
        content.scrollIntoView({ block: 'nearest' });
      }
    } catch (err) {
      if (session?.id !== lessonId || event?.id !== id) return;
      showBoard(true);
      const reason = err.message.includes('note_changed') ?
        '其他窗口已更新这条记录。' + (writing ? '请先复制草稿，再重新打开这节课。' : '请重新打开这节课再试。') :
        '请检查笔记服务，稍后重试。';
      message((writing ? '思路仍在输入框中。' : '未保存关联。') + reason);
      error.scrollIntoView({ block: 'nearest' });
    } finally {
      busy = false;
      if (session) tools();
      if (writing && !draft && session) write.focus({ preventScroll: true });
    }
  }

  async function toggleResolved() {
    if (busy || draft || event?.kind !== 'question' || !writable()) return;
    busy = true;
    message();
    const focused = document.activeElement === resolve;
    tools();
    try {
      if (state.sample) {
        event.resolved = !event.resolved;
        refresh();
      } else await change(event, { resolved: !event.resolved });
    } catch (error) { message(error.message); }
    finally {
      busy = false;
      if (session) {
        tools();
        if (focused) resolve.focus({ preventScroll: true });
      }
    }
  }

  function zoom(button) {
    if (!event?.capture_id || full.disabled || busy) return;
    returnFocus = button;
    const view = state.sample || draft ? openBoardImage(event.capture_id, null, false, true) : expand(event);
    view.catch(err => message(err.message));
  }
  el('board-viewer').addEventListener('close', () => {
    if (session && returnFocus) {
      const target = returnFocus.disabled || returnFocus.hidden ? el('reader') : returnFocus;
      target.focus({ preventScroll: true });
    }
    returnFocus = null;
  });
  el('review-board-prev').onclick = () => choose(boards[index - 1]);
  el('review-board-next').onclick = () => choose(boards[index + 1]);
  frame.onclick = () => zoom(frame);
  full.onclick = () => zoom(full);
  ask.onclick = () => { if (event && !state.sample) draftBoardQuestion(event); };
  resolve.onclick = toggleResolved;
  write.onclick = start;
  el('thought-cancel').onclick = cancel;
  el('thought-save').onclick = () => persist({ thought: input.value.trim() });
  edit.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') cancel();
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) el('thought-save').click();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  return {
    show, canChange, confirmExit, cancel, persist, get editing() { return Boolean(draft); },
    clear() {
      session = event = draft = returnFocus = null;
      boards = [];
      input.value = '';
      content.replaceChildren();
      resetImage();
      message();
    },
  };
}
