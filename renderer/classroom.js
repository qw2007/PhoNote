'use strict';

function bindClassroom() {
  const panel = el('timeline-panel');
  const toggle = el('toggle-timeline');
  const start = el('start-lecture');
  const live = el('live-lecture');
  const history = el('lesson-history');
  const recapButton = el('lecture-recap');
  const path = id => '/lectures/' + encodeURIComponent(id);
  const notePath = id => '/notes/' + encodeURIComponent(id);
  const timeline = bindTimeline({
    edit: editEvent, resolve: event => changeEvent(event, { resolved: !event.resolved }).catch(fail), activate,
  });
  let active = null;
  let lesson = null;
  let anchor = 0;
  let request = 0;
  let generation = 0;
  let recapRequest = 0;
  let recap;
  let heartbeat;
  let ticker;
  let writing = Promise.resolve();
  let editing;
  let available = true;
  let foldedFor = null;
  let manualFilm = false;

  function syncFilm() {
    const duplicate = !panel.hidden && lesson?.events.some(event => event.kind === 'capture');
    const strip = el('note-images');
    const button = el('toggle-film');
    if (!duplicate) {
      if (foldedFor && !manualFilm) {
        strip.hidden = false;
        button.setAttribute('aria-expanded', 'true');
      }
      manualFilm = false;
      foldedFor = null;
    } else if (!manualFilm && !strip.hidden) {
      foldedFor = lesson.id;
      strip.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }
  }
  el('toggle-film').addEventListener('click', () => {
    if (!panel.hidden && lesson) manualFilm = true;
  });
  new MutationObserver(syncFilm).observe(panel, { attributes: true, attributeFilter: ['hidden'] });

  function activeTime() {
    if (!active) return 0;
    const since = performance.now() - anchor;
    return active.elapsed_ms + (active.status === 'running' && since < 90000 ? Math.max(0, since) : 0);
  }

  function tick() {
    if (active) live.querySelector('time').textContent = lectureTime(activeTime());
    if (lesson && !panel.hidden) {
      const ms = lesson.id === active?.id ? activeTime() : lesson.elapsed_ms;
      el('lesson-duration').textContent = lectureTime(ms);
      timeline.scale(ms);
    }
  }

  function controls() {
    const here = active && active.id === lesson?.id;
    const paused = active?.status === 'paused';
    const edit = !isReadonly() && available;
    toggle.hidden = !state.openNote || !available;
    start.hidden = !available || (!active && isReadonly());
    start.textContent = active ? '回到课堂' : '开始上课';
    start.dataset.icon = active ? 'history' : 'play';
    live.hidden = !active;
    live.classList.toggle('paused', paused);
    if (active) live.title = (paused ? '已暂停' : '上课中') + ' · 返回「' + active.note_name + '」';
    el('back-to-lecture').hidden = !active || here;
    el('timeline-head').hidden = !lesson;
    el('begin-lecture').hidden = !edit || Boolean(active) || !state.openNote;
    el('begin-lecture').textContent = lesson ? '再上一节课' : '开始上课';
    el('timeline-actions').hidden = !here || paused || !edit;
    const pause = el('lecture-pause');
    pause.hidden = el('lecture-end').hidden = !here || !edit;
    pause.title = paused ? '继续上课' : '暂停上课';
    pause.dataset.icon = paused ? 'play' : 'pause';
    pause.setAttribute('aria-label', pause.title);
    const status = lesson?.status;
    el('lesson-state').textContent = status === 'running' ? '上课中' : status === 'paused' ? '已暂停' : '已下课';
    panel.dataset.status = status || 'idle';
    tick();
  }

  function setActive(next) {
    clearInterval(heartbeat);
    clearInterval(ticker);
    const previous = active?.status;
    active = next?.status === 'ended' ? null : next;
    anchor = performance.now();
    if (next && next.id === lesson?.id) Object.assign(lesson, next);
    if (active?.status === 'running' && !isReadonly()) {
      heartbeat = setInterval(() => control('checkpoint'), 20000);
      ticker = setInterval(tick, 1000);
    }
    if (previous !== active?.status) studySession?.(Boolean(state.openNote));
    controls();
  }

  // Preserve capture order even when two hotkeys fire before the first
  // timeline write finishes. Never carry operations across a library switch.
  function enqueue(work) {
    const stamp = generation;
    const job = writing.then(() => stamp === generation ? work(stamp) : undefined);
    writing = job.catch(() => {});
    return job;
  }

  async function restore() {
    const stamp = generation;
    try {
      const next = await api('GET', '/lectures/active');
      if (stamp !== generation) return;
      available = true;
      setActive(next);
      if (state.openNote && !panel.hidden) await refresh();
    } catch (error) {
      if (stamp !== generation) return;
      // External versions before pho_note 0.5 can still browse ordinary notes.
      available = !externalAssistant();
      controls();
      if (available) throw error;
    }
  }

  function close() {
    ++request;
    showPanel(toggle, false);
    toggle.hidden = true;
    lesson = null;
    history.replaceChildren();
    timeline.draw(null);
  }

  function reset() {
    generation++;
    recapRequest++;
    recap = null;
    recapButton.hidden = true;
    close();
    setActive(null);
    available = true;
  }

  function open() {
    ++request;
    lesson = null;
    syncFilm();
    history.replaceChildren();
    controls();
    if (!panel.hidden) {
      timeline.draw(null);
      refresh().catch(fail);
    }
  }

  async function refresh(preferred = null, tail = false) {
    const note = state.openNote;
    if (!note || panel.hidden) return;
    const serial = ++request;
    const list = await api('GET', notePath(note.id) + '/lectures');
    if (serial !== request || note !== state.openNote) return;
    const pick = preferred || lesson?.id;
    const target = list.find(item => item.id === pick) || list[0];
    const detail = target ? await api('GET', path(target.id)) : null;
    if (serial !== request || note !== state.openNote) return;
    history.replaceChildren(...list.map((item, i) => {
      const when = new Date(item.started_at).toLocaleString('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
      });
      return new Option('第 ' + (list.length - i) + ' 次 · ' + when, item.id);
    }));
    if (detail) history.value = detail.id;
    lesson = detail;
    syncFilm();
    controls();
    timeline.draw(detail, tail);
    tick();
  }

  function refreshLinks() {
    if (!panel.hidden && state.openNote) refresh().catch(fail);
  }

  async function refreshRecap() {
    const serial = ++recapRequest;
    recapButton.hidden = true;
    recap = null;
    if (!available || !state.tree.length) return;
    // An older external plugin can still serve the normal note list.
    const last = await api('GET', '/lectures/recap').catch(() => null);
    if (serial !== recapRequest || !last || state.openNote || !findNode(last.note_id)) return;
    recap = last;
    el('recap-time').textContent = lectureTime(last.elapsed_ms);
    el('recap-title').textContent = last.note_name;
    el('recap-stats').textContent = last.capture_count + ' 张板书 · ' + last.pending_questions + ' 个待解疑问';
    recapButton.title = '回看「' + last.note_name + '」的时间轴';
    recapButton.hidden = false;
  }

  function reveal() {
    if (document.body.classList.contains('focused')) setFocusMode(false);
    if (panel.hidden) toggle.click();
  }

  async function visit(session) {
    if (!session) return;
    const node = findNode(session.note_id);
    if (!node) throw Error('当前笔记库里找不到这节课。');
    if (state.openNote?.id !== node.id) await selectNode(node, false);
    if (state.openNote?.id !== node.id) return;
    if (session.status === 'ended') setReading(true);
    reveal();
    await refresh(session.id);
  }

  function returnToClass() {
    return visit(active);
  }

  function chooseCourse() {
    if (active) return returnToClass().catch(fail);
    if (isReadonly()) return;
    const select = el('lesson-course');
    select.replaceChildren(new Option('根目录', ''));
    for (const { node, course } of entries) {
      if (node.kind === 'folder') select.add(new Option((node.parent_id ? course + ' / ' : '') + node.name, node.id));
    }
    select.value = parentForCreation() || '';
    const date = new Date();
    el('lesson-name').value = (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日 · 课堂笔记';
    el('start-dialog').showModal();
    el('lesson-name').select();
  }

  async function begin(create) {
    requireWrite();
    if (active) return returnToClass();
    const stamp = generation;
    await flushNoteEdits();
    let note = state.openNote;
    if (create) {
      const name = el('lesson-name').value.trim();
      if (!name) { el('lesson-name').focus(); return; }
      note = await api('POST', '/nodes', {
        kind: 'note', parent_id: el('lesson-course').value || null, name,
        template: state.config.useTemplate === false ? null : 'lecture',
      });
      if (stamp !== generation) return;
      el('start-dialog').close();
      await loadTree();
      await selectNode(note, false);
    }
    if (!note || state.openNote?.id !== note.id || stamp !== generation) return;
    const next = await api('POST', notePath(note.id) + '/lectures');
    if (stamp !== generation) return;
    setActive(next);
    reveal();
    await refresh(next.id);
    say('正在记录「' + next.note_name + '」的课堂时间轴');
  }

  function control(action) {
    const id = active?.id;
    if (!id || isReadonly()) return Promise.resolve();
    return enqueue(async stamp => {
      if (id !== active?.id) return;
      const next = await api('POST', path(id) + '/' + action);
      if (stamp !== generation) return;
      setActive(next);
      if (action !== 'checkpoint') {
        if (!panel.hidden) await refresh(id);
        if (action === 'end' && !state.openNote) refreshRecap();
        say(next.status === 'ended' ? '已下课，时间轴已保存' : next.status === 'paused' ? '课堂已暂停' : '继续上课');
      }
    }).catch(async error => {
      if (action === 'checkpoint') {
        if (active?.id === id) {
          setActive({ ...active, status: 'paused' });
          say('无法保存课堂进度，已暂停。请检查本机服务后继续。', 'error');
        }
      } else {
        if (error.message.includes('note_changed')) await restore();
        throw error;
      }
    });
  }

  async function pauseOnClose() {
    await writing;
    if (active?.status === 'running') await control('pause');
  }

  function recordCapture(captureId) {
    if (active?.status !== 'running' || isReadonly()) return;
    const { id, note_id: noteId, note_name: name } = active;
    return enqueue(async stamp => {
      const event = await api('POST', path(id) + '/events', { kind: 'capture', capture_id: captureId });
      if (stamp !== generation) return;
      const note = state.openNote;
      if (note?.id === noteId) {
        if (event.attached && !imageIds(note).includes(captureId)) {
          await refreshFilm(note, await api('GET', notePath(noteId)));
        }
        if (state.openNote === note && lesson?.id === id) await refresh(id, true);
      }
      return event.attached ? '已加入「' + name + '」 · ' + lectureTime(event.offset_ms) :
        '笔记已满，仍能从课堂时间轴和暂存区查看这张截图';
    });
  }

  async function addMarker(kind, label) {
    const id = active?.id;
    if (!id || active.status !== 'running' || isReadonly()) throw Error('课堂已暂停或结束，无法添加标记。');
    return enqueue(async stamp => {
      const event = await api('POST', path(id) + '/events', { kind, label });
      if (stamp !== generation) return;
      say((kind === 'mark' ? '已标记重点' : '已记录疑问') + ' · ' + lectureTime(event.offset_ms));
      // A failed refresh must not invite the user to post a second copy.
      if (state.openNote?.id === active?.note_id) await refresh(id, true).catch(fail);
    });
  }

  function editEvent(event) {
    if (isReadonly() || !lesson) return;
    editing = { event, id: lesson.id };
    el('event-title').textContent = event ? event.kind === 'mark' ? '编辑重点' : '编辑疑问' : '记下疑问';
    el('event-delete').hidden = !event;
    el('event-label').value = event?.label || '';
    el('event-label').placeholder = '例如，为什么不能直接代入 0？';
    el('event-hint').textContent = event ? '课堂位置 ' + lectureTime(event.offset_ms) :
      '保存时记录课堂时间，并关联最近一张板书。';
    el('event-dialog').showModal();
    el('event-label').select();
  }

  async function changeEvent(event, body) {
    if (!lesson || isReadonly()) throw Error('请先打开对应的课堂记录。');
    const id = lesson.id;
    await api(body ? 'PATCH' : 'DELETE', path(id) + '/events/' + encodeURIComponent(event.id), body);
    if (lesson?.id === id) await refresh(id).catch(fail);
  }

  function activate(event) {
    if (!state.openNote || state.openNote.id !== lesson?.note_id) return;
    if (event.annotation_id) {
      const annotation = state.openNote.annotations.find(a => a.annotation_id === event.annotation_id);
      const rect = annotationRect(annotation?.anchor);
      if (rect && event.capture_id) {
        openBoardImage(event.capture_id, rect, false, true).catch(fail);
        return;
      }
      el('toggle-annotations').click();
      const item = [...el('annotations').children].find(node => node.dataset.annotation === event.annotation_id);
      item?.querySelector('.annotation-locate')?.click();
      spotlight(item);
    } else if (event.message_id) {
      el('toggle-discuss').click();
      const item = [...el('discuss').children].find(node => node.dataset.message === event.message_id);
      if (item) spotlight(item);
      else say(event.label);
    } else if (event.capture_id) {
      openBoardImage(event.capture_id, null, false, true).then(() => {
        if (el('board-viewer').open && event.label) el('board-title').textContent = lectureTime(event.offset_ms) + ' · ' + event.label;
      }).catch(fail);
    } else if (!isReadonly()) editEvent(event);
    else say(event.label);
  }

  function spotlight(element) {
    if (!element) return;
    element.scrollIntoView({ block: 'center' });
    element.classList.add('located');
    setTimeout(() => element.classList.remove('located'), 2400);
  }

  for (const dialog of document.querySelectorAll('.lesson-dialog')) {
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.hidden = true;
    dialog.querySelector('.lesson-buttons').before(message);
    dialog.addEventListener('close', () => { message.hidden = true; });
  }

  function withButton(id, fn) {
    const button = el(id);
    const run = async event => {
      event.preventDefault();
      if (button.disabled) return;
      const dialog = button.closest('dialog');
      const message = dialog?.querySelector('[role=alert]');
      if (message) message.hidden = true;
      button.disabled = true;
      try { await fn(); }
      catch (error) {
        if (dialog?.open && message) {
          message.textContent = error.message || String(error);
          message.hidden = false;
        }
        fail(error);
      } finally { button.disabled = false; }
    };
    if (button.type === 'submit' && button.form) button.form.addEventListener('submit', run);
    else button.addEventListener('click', run);
  }

  start.addEventListener('click', chooseCourse);
  live.addEventListener('click', () => returnToClass().catch(fail));
  toggle.addEventListener('click', refreshLinks);
  history.addEventListener('change', () => refresh(history.value).catch(fail));
  for (const button of document.querySelectorAll('[data-cancel-lesson]')) {
    button.addEventListener('click', () => button.closest('dialog').close());
  }
  withButton('begin-lecture', () => begin(false));
  withButton('lecture-recap', () => visit(recap));
  withButton('new-lecture', () => begin(true));
  withButton('back-to-lecture', returnToClass);
  withButton('lecture-pause', () => control(active?.status === 'paused' ? 'resume' : 'pause'));
  withButton('lecture-mark', () => addMarker('mark', ''));
  withButton('lecture-question', () => editEvent(null));
  withButton('event-save', async () => {
    const label = el('event-label').value.trim();
    if (!label) { el('event-label').focus(); return; }
    if (editing.id !== lesson?.id) throw Error('课堂已切换，请先复制要保留的文字。');
    if (editing.event) await changeEvent(editing.event, { label });
    else await addMarker('question', label);
    el('event-dialog').close();
  });
  withButton('event-delete', async () => {
    if (editing.event && window.confirm('删除这条标记？关联的板书会保留。')) {
      await changeEvent(editing.event);
      el('event-dialog').close();
    }
  });
  withButton('lecture-end', () => {
    if (!active) return;
    el('end-summary').textContent = '「' + active.note_name + '」 · ' + lectureTime(activeTime());
    el('end-dialog').showModal();
  });
  withButton('end-confirm', async () => {
    await control('end');
    el('end-dialog').close();
  });
  window.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented || event.altKey ||
        document.querySelector('dialog[open], :popover-open') || !(event.ctrlKey || event.metaKey)) return;
    if (event.key.toLowerCase() === 'l' && event.shiftKey && !toggle.hidden) toggle.click();
    else if (event.key.toLowerCase() === 'm' && !event.shiftKey && active?.status === 'running' && !isReadonly()) {
      addMarker('mark', '').catch(fail);
    } else return;
    event.preventDefault();
  });
  return {
    open, close, reset, restore, recordCapture, pauseOnClose, refreshLinks, refreshRecap,
    get status() { return !isReadonly() ? active?.status : null; },
    get folded() { return Boolean(foldedFor); },
    get noteId() { return active?.note_id; },
  };
}
