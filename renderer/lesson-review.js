'use strict';

// The workbench only has a preview. Always reopen the actual lesson before
// acting on an event, since it might have changed since the preview was drawn.
function bindLessonReview({ current, timeline, change, compare, withButton }) {
  const resume = el('resume-question');
  const dialog = el('board-viewer');
  const actions = el('board-actions');
  const resolve = el('board-resolve');
  const next = el('board-next-question');
  const ask = el('board-ask');
  let preview = null;
  let recent = null;
  let viewing = null;

  function welcome(last, entry = null) {
    const question = last?.question;
    preview = question ? last : null;
    recent = entry?.node;
    const hasNext = Boolean(question || recent);
    el('welcome-intro').hidden = hasNext;
    el('welcome-resume').hidden = !hasNext;
    resume.hidden = !question;
    const read = el('resume-note');
    read.hidden = !recent;
    // Preserve both destinations without crowding the panorama on a laptop.
    read.classList.toggle('primary', !question);
    read.classList.toggle('quiet', Boolean(question));
    read.title = recent ? '继续阅读「' + recent.name + '」' : '';
    if (question) {
      read.removeAttribute('aria-describedby');
      el('return-title').after(read);
    } else {
      read.setAttribute('aria-describedby', 'resume-label');
      resume.after(read);
    }
    el('start-lecture').classList.toggle('primary', !hasNext);
    el('resume-type').textContent = question ? '待解疑问' : '上次打开';
    el('resume-label').textContent = question?.label || recent?.name || '';
    el('resume-label').title = question?.label || (recent ? '继续阅读「' + recent.name + '」' : '');
    el('resume-time').hidden = !question;
    el('resume-time').textContent = question ? lectureTime(question.offset_ms) : '';
    el('resume-course').textContent = question ? last.note_name : entry?.course || '';
    resume.textContent = question?.capture_id ? '回看这页' : '回看疑问';
  }

  withButton('resume-note', async () => {
    const note = recent;
    if (!note) return;
    await selectNode(note, false);
    if (state.openNote?.id === note.id) {
      const last = state.position.resume;
      setReading(true);
      if (last?.lesson && last.event) await compare({ note_id: note.id, id: last.lesson }, last.event, true);
      el('reader').focus({ preventScroll: true });
    }
  });

  function question() {
    if (!viewing || !dialog.open || actions.hidden || current()?.id !== viewing.lesson) return null;
    return current().events.find(event => event.id === viewing.id);
  }

  function following(event) {
    const { events } = current();
    const index = events.findIndex(item => item.id === event.id);
    const pending = item => item.kind === 'question' && !item.resolved && item.id !== event.id;
    return events.slice(index + 1).find(pending) || events.find(pending);
  }

  function draw(event) {
    actions.hidden = false;
    resolve.hidden = isReadonly();
    resolve.setAttribute('aria-pressed', String(event.resolved));
    resolve.textContent = event.resolved ? '已解决' : '标为已解决';
    resolve.title = event.resolved ? '重新打开疑问' : '标为已解决';
    next.disabled = !following(event);
    ask.hidden = activeAssistant() === 'off';
  }

  async function open(event) {
    const lesson = current()?.id;
    if (!await openBoardImage(event.capture_id, null, false, true)) return;
    if (!dialog.open || current()?.id !== lesson) return;
    if (event.label) {
      const title = el('board-title');
      title.textContent = title.title = lectureTime(event.offset_ms) + ' · ' + event.label;
    }
    if (event.kind === 'question') {
      viewing = { lesson, id: event.id };
      draw(event);
    }
  }

  async function locate(event) {
    const switching = dialog.open;
    if (state.compare.active) state.compare.choose(event);
    else if (!timeline.locate(event.id)) return;
    if (!event.capture_id && dialog.open) dialog.close();
    if (!state.compare.active) timeline.focusCurrent();
    if (event.capture_id) await open(event);
    if (switching && question()?.id === event.id) {
      const target = !next.disabled ? next : !resolve.hidden ? resolve : el('board-close');
      target.focus();
    }
  }

  withButton('resume-question', async () => {
    const last = preview;
    if (!last) return;
    await compare(last, last.question.id);
  });

  withButton('board-resolve', async () => {
    const event = question();
    if (!event || isReadonly()) return;
    await change(event, { resolved: !event.resolved });
    const updated = question();
    if (updated?.id === event.id) draw(updated);
  });
  next.addEventListener('click', () => {
    const event = question();
    const target = event && following(event);
    if (target) locate(target).catch(fail);
  });
  ask.addEventListener('click', () => {
    const event = question();
    if (event) draftBoardQuestion(event);
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    if (viewing && !state.compare.active && !actions.hidden && !el('timeline-panel').hidden) timeline.focusCurrent();
    viewing = null;
  });
  return { welcome, open };
}
