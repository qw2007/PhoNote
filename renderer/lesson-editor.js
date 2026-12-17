'use strict';

// One draft per lesson in this window. Nothing is written until Save.
function bindLessonEditor({ commit, finish, showSource }) {
  const drafts = new Map();
  const box = el('event-dialog');
  const text = el('event-label');
  const board = el('event-board');
  const preview = el('event-preview');
  const save = el('event-save');
  const error = el('event-error');
  let current = null;

  function showBoard() {
    const draft = current;
    const source = draft.boards.find(item => item.id === draft.boardId);
    preview.hidden = true;
    preview.removeAttribute('src');
    if (!source) return;
    showSource(source.id);
    imageUrl(source).then(src => {
      if (src && current === draft && draft.boardId === source.id) {
        preview.src = src;
        preview.hidden = false;
      }
    }).catch(() => {}); // The board number and timestamp still identify it.
  }

  function update() {
    const { event, busy, message, anchored } = current;
    const blank = !text.value.trim();
    save.textContent = busy ? '正在保存' : blank && !event ? '先标记' : '保存';
    save.disabled = busy || Boolean(blank && event);
    text.readOnly = board.disabled = el('event-cancel').disabled = el('event-delete').disabled = busy;
    error.hidden = !message;
    error.textContent = message || '';
    el('event-hint').textContent = event ? 'Enter 保存' : !anchored ? '旧版服务按保存时刻关联' :
      blank ? '可以课后再写' : 'Shift+Enter 换行';
  }

  function sync(lessonId) {
    const draft = drafts.get(lessonId) || null;
    if (current === draft) return;
    current = draft;
    box.hidden = !draft;
    text.value = draft?.text || '';
    board.replaceChildren();
    preview.removeAttribute('src');
    if (!draft) return;
    const { event, boards } = draft;
    el('event-title').textContent = !event ? '记下疑问' : event.kind === 'mark' ? '编辑重点' : '编辑疑问';
    el('event-time').textContent = event || draft.anchored ? lectureTime(draft.offset) : '';
    el('event-delete').hidden = !event;
    el('event-source').hidden = Boolean(event) || !draft.anchored;
    text.placeholder = event ? '写下要回顾的内容' : '哪一步没跟上？';
    board.add(new Option('只记时间', ''));
    boards.forEach((slide, i) => {
      const name = '板书 ' + String(i + 1).padStart(2, '0') + '  ·  ' + lectureTime(slide.offset_ms);
      board.add(new Option(name, slide.id));
    });
    board.value = draft.boardId;
    showBoard();
    update();
  }

  function begin(lesson, event, now) {
    const id = lesson.id;
    if (!drafts.has(id)) {
      const anchored = !event && lesson.can_anchor_questions;
      // Snapshot the choices before any new capture can redraw the list.
      const boards = anchored ? lesson.events.filter(e => e.kind === 'capture' && e.capture_id) : [];
      drafts.set(id, {
        id, event, anchored, boards, boardId: boards.at(-1)?.id || '',
        passage: !event && lesson.can_review_passages ? state.position.passage() : null,
        offset: event?.offset_ms ?? Math.max(Math.floor(now), boards.at(-1)?.offset_ms || 0),
        text: event?.label || '', busy: false,
      });
    } else {
      say('这节课还有未保存的内容，请先保存或取消。');
    }
    sync(id);
    text.focus();
  }

  function close(draft, saved) {
    if (drafts.get(draft.id) !== draft) return;
    drafts.delete(draft.id);
    if (current === draft) {
      sync(null);
      finish(draft, saved);
    }
  }

  async function submit(remove) {
    const draft = current;
    if (!draft || draft.busy || isReadonly()) return;
    if (remove && (!draft.event || !window.confirm('删除这条标记？关联的板书会保留。'))) return;
    const anchor = draft.anchored ? { offset_ms: draft.offset, capture_event_id: draft.boardId || null } : undefined;
    draft.busy = true;
    draft.message = '';
    update();
    try {
      const label = draft.text.trim() || '待补充的疑问';
      await commit(draft, remove ? null : label, anchor);
      close(draft, true);
    } catch (err) {
      draft.busy = false;
      draft.message = err.message;
      if (current === draft) update();
      fail(err);
    }
  }

  board.addEventListener('change', () => {
    current.boardId = board.value;
    showBoard();
  });
  text.addEventListener('input', () => {
    current.text = text.value;
    update();
  });
  box.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      el('event-cancel').click();
    } else if (event.target === text && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) save.click();
    }
  });
  el('event-form').addEventListener('submit', event => { event.preventDefault(); submit(false); });
  el('event-delete').addEventListener('click', () => submit(true));
  el('event-cancel').addEventListener('click', () => close(current, false));
  return {
    begin, sync,
    get visible() { return Boolean(current); },
    pendingQuestion(id) { return drafts.has(id) && !drafts.get(id).event; },
    confirmExit(action) {
      const open = [...drafts.values()];
      if (open.some(draft => draft.busy)) {
        say('正在保存课堂记录，请稍后再试。');
        return false;
      }
      const edited = open.some(draft => draft.text.trim() !== (draft.event?.label || '').trim());
      return !edited || window.confirm('还有未保存的课堂草稿。确定放弃草稿并' + action + '吗？');
    },
    reset() { drafts.clear(); sync(null); },
  };
}
