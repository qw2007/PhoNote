'use strict';

const assistantModes = {
  off: '关闭助手',
  'deepseek-web': 'DeepSeek 网页版',
  'doubao-web': '豆包网页版',
  'deepseek-api': 'DeepSeek API',
  'doubao-api': '豆包 API · 火山方舟',
  openai: 'OpenAI 兼容 API',
  anthropic: 'Anthropic API',
  manual: '手动复制与导入',
};

let assistantRequest = null;
let switchingAssistant = false;
let savingAssistantSettings = false;
let replyPreview = null;
let replyWriting = false;

function isWebMode(mode) {
  return mode === 'deepseek-web' || mode === 'doubao-web';
}

function isApiMode(mode) {
  return ['deepseek-api', 'doubao-api', 'openai', 'anthropic'].includes(mode);
}

function externalAssistant() {
  return state.config?.bundleBackend === false || state.server?.status === 'external';
}

function settingsExternal() {
  return !el('cfg-bundle').checked ||
    (state.config.bundleBackend !== false && state.server?.status === 'external');
}

function activeAssistant() {
  const mode = state.config?.aiMode || 'off';
  return externalAssistant() && isApiMode(mode) ? 'openai' : mode;
}

function populateAssistants(select, mode, external) {
  if (select.dataset.external !== String(external)) {
    select.replaceChildren();
    for (const [value, name] of Object.entries(assistantModes)) {
      if (external && isApiMode(value) && value !== 'openai') continue;
      const label = external && value === 'openai' ? '服务器配置的模型' : name;
      select.add(new Option(label, value));
    }
    select.dataset.external = String(external);
  }
  select.value = external && isApiMode(mode) ? 'openai' : mode;
}

function selectedCaptures() {
  return Array.from(el('note-images').querySelectorAll('input:checked'), (check) => check.value);
}

function contextText() {
  const editor = el('note-body');
  switch (el('context-text').value) {
    case 'full': return editor.value;
    case 'selection': return editor.hidden ? readingSelection?.text || '' : editor.value.slice(editor.selectionStart, editor.selectionEnd);
    default: return '';
  }
}

function assistantImage(id, src, index) {
  const tile = document.createElement('div');
  tile.className = 'note-capture';
  const preview = document.createElement('button');
  preview.type = 'button';
  preview.className = 'capture-preview';
  preview.dataset.icon = 'zoom-in';
  preview.setAttribute('aria-label', `查看截图 ${index + 1} 大图`);
  preview.title = '查看大图';
  preview.addEventListener('click', () => openBoardImage(id).catch(fail));
  const image = document.createElement('img');
  image.src = src;
  image.alt = `笔记截图 ${index + 1}`;
  preview.append(image);
  const label = document.createElement('label');
  label.className = 'capture-choice';
  label.dataset.frame = String(index + 1).padStart(2, '0');
  const choice = document.createElement('input');
  choice.type = 'checkbox';
  choice.value = id;
  choice.setAttribute('aria-label', `将截图 ${index + 1} 附到问题`);
  choice.addEventListener('change', () => {
    if (selectedCaptures().length > 6) {
      choice.checked = false;
      say('每次最多选择 6 张截图', 'error');
    }
    updateContextCount();
  });
  label.append(choice, '附给 AI');
  tile.append(preview, label);
  return tile;
}

// Keep every selected board removable even when the full filmstrip is folded.
let attachmentChoices = [];
function showAttachments(choices) {
  if (choices.length === attachmentChoices.length &&
      choices.every((choice, index) => choice === attachmentChoices[index])) return;
  attachmentChoices = choices;
  const strip = el('assistant-attachments');
  strip.hidden = !choices.length;
  strip.replaceChildren(...choices.map((choice, index) => {
    const tile = choice.closest('.note-capture');
    const name = '板书 ' + tile.querySelector('label').dataset.frame;
    const card = document.createElement('div');
    card.className = 'attachment';
    const thumb = tile.querySelector('img').cloneNode();
    thumb.alt = '';
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.className = 'attachment-preview';
    preview.title = '放大' + name;
    preview.setAttribute('aria-label', preview.title);
    preview.append(thumb);
    preview.addEventListener('click', () => openBoardImage(choice.value).catch(fail));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'attachment-remove icon';
    remove.dataset.icon = 'x';
    remove.title = '移除' + name;
    remove.setAttribute('aria-label', remove.title);
    remove.addEventListener('click', () => {
      choice.checked = false;
      updateContextCount();
      const neighbor = strip.children[Math.min(index, strip.children.length - 1)];
      (neighbor?.querySelector('.attachment-remove') || el('discuss-input')).focus();
    });
    card.append(preview, name, remove);
    return card;
  }));
}

function draftBoardQuestion(event) {
  if (state.sample) return;
  const input = el('discuss-input');
  if (!state.openNote || input.disabled) return;
  const choices = [...el('note-images').querySelectorAll('input')];
  const match = choices.find(check => check.value === event.capture_id);
  if ((input.value.trim() && input.value !== event.label ||
      choices.some(check => check.checked && check !== match) || el('context-text').value !== 'none') &&
      !window.confirm('用这条疑问替换当前的提问草稿和附件？')) return;
  for (const check of choices) check.checked = check === match;
  el('context-text').value = 'none';
  input.value = event.label;
  updateContextCount();
  el('board-viewer').close();
  state.compare?.leave();
  if (el('pane-discuss').hidden) el('toggle-discuss').click();
  if (match) state.classroom.showDiscussionBoard();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  say(match ? '已准备好疑问和板书，尚未发送。' :
    event.capture_id ? '这张板书未附在笔记中，仅填入了问题文字。' : '已填入问题文字，尚未发送。');
}

function updateContextCount() {
  const choices = state.openNote ? [...el('note-images').querySelectorAll('input:checked')] : [];
  showAttachments(choices);
  const count = choices.length;
  const chars = state.openNote ? countCharacters(contextText()) : 0;
  const manual = isWebMode(activeAssistant()) || activeAssistant() === 'manual';
  el('context-count').textContent = manual
    ? `${chars} 字 · ${count} 张截图待手动粘贴`
    : `${chars} 字 · ${count} 张截图`;
  el('assistant-copy-image').disabled = count !== 1;
}

function renderAssistant() {
  const mode = activeAssistant();
  const manual = isWebMode(mode) || mode === 'manual';
  populateAssistants(el('assistant-mode'), mode, externalAssistant());
  const busy = Boolean(assistantRequest) || switchingAssistant || savingAssistantSettings;
  const disabled = !state.openNote || mode === 'off' || busy;
  el('assistant-mode').disabled = busy;
  el('assistant-settings').disabled = busy;
  el('settings').disabled = busy;
  el('start-ai').disabled = busy;
  el('assistant-composer').hidden = mode === 'off';
  el('discuss-input').disabled = disabled;
  el('discuss-send').textContent = manual ? '复制问题' : '发送';
  el('discuss-send').disabled = disabled || (!manual && isReadonly());
  el('discuss-summarize').hidden = manual;
  el('discuss-summarize').disabled = disabled || isReadonly();
  el('assistant-web').hidden = !isWebMode(mode);
  el('assistant-browser').hidden = !isWebMode(mode);
  el('assistant-copy-image').hidden = !manual;
  el('reply-import').hidden = !manual;
  el('reply-import').disabled = disabled || isReadonly();
  el('context-text').disabled = disabled;
  updateContextCount();
}

function resetAssistant() {
  showAttachments([]);
  assistantRequest = null;
  replyPreview = null;
  if (el('reply-dialog').open) el('reply-dialog').close();
  el('reply-input').value = '';
  el('discuss-input').value = '';
  el('context-text').value = 'none';
  el('discuss').replaceChildren(hint('选好笔记和助手后，在这里提问。'));
}

async function chooseAssistant() {
  const next = el('assistant-mode').value;
  if (isApiMode(next) && !externalAssistant() && !state.config.aiProfiles?.[next]?.hasKey) {
    renderAssistant();
    openSettings(next);
    el('cfg-ai-key').focus();
    return;
  }
  switchingAssistant = true;
  renderAssistant();
  try {
    await flushNoteEdits();
    state.config = await window.phonote.saveConfig({ aiMode: next });
    state.server = await window.phonote.serverStatus();
    showServer(state.server);
    const label = externalAssistant() && isApiMode(next) ? '服务器配置的模型' : assistantModes[next];
    say(state.server.status === 'error' ? state.server.error : `已切换到${label}`,
      state.server.status === 'error' ? 'error' : 'info');
  } finally {
    switchingAssistant = false;
    renderAssistant();
  }
}

function showProfile() {
  const mode = el('cfg-ai-mode').value;
  const external = settingsExternal();
  const profile = state.config.aiProfiles?.[mode];
  el('cfg-ai-profile').hidden = external || !isApiMode(mode);
  el('cfg-ai-test').hidden = !isApiMode(mode);
  el('cfg-clear-session').hidden = !isWebMode(mode);
  el('cfg-ai-key').value = '';
  el('cfg-ai-key').placeholder = profile?.hasKey ? '已保存，留空保留' : '输入此服务的 API Key';
  el('cfg-ai-remove').checked = false;
  el('cfg-ai-remove').disabled = !profile?.hasKey;
  el('cfg-ai-model').value = profile?.model || '';
  el('cfg-ai-base').value = profile?.baseUrl || '';
  el('cfg-ai-base').readOnly = mode === 'deepseek-api' || mode === 'doubao-api';
  el('cfg-ai-result').textContent = state.config.settingsWarning || '';
  let help = '';
  if (isWebMode(mode)) help = '使用官方账号登录。网页用量由服务商决定，无需填写 API Key。';
  if (isApiMode(mode)) {
    help = external ? '模型和密钥由当前外部服务配置。' : '密钥保存在本机。测试会对所选模型发起文字和示例图片请求，可能产生费用。';
    if (external) help += ' 测试会向其模型发送文字和示例图片。';
  }
  el('cfg-ai-help').textContent = help;
}

function aiSettingsPatch() {
  const mode = el('cfg-ai-mode').value;
  const patch = { aiMode: mode };
  if (isApiMode(mode) && !settingsExternal()) {
    patch.aiBaseUrl = el('cfg-ai-base').value.trim();
    patch.aiModel = el('cfg-ai-model').value.trim();
    patch.aiApiKey = el('cfg-ai-remove').checked ? null : el('cfg-ai-key').value.trim();
  }
  return patch;
}

async function testAssistant() {
  const mode = el('cfg-ai-mode').value;
  const status = el('cfg-ai-result');
  status.textContent = '正在测试文字与示例图片…';
  const result = await api('POST', '/ai/test', {});
  if (!el('settings-dialog').open || el('cfg-ai-mode').value !== mode) return;
  status.textContent = [['文字', result.text], ['看图', result.vision]].map(([label, item]) =>
    `${label} · ${item.ok ? '通过' : '未通过'}${item.detail ? '（' + item.detail + '）' : ''}`
  ).join('\n');
}

async function askAssistant(summarize = false) {
  const mode = activeAssistant();
  if (assistantRequest || !state.openNote || mode === 'off') return;
  const manual = isWebMode(mode) || mode === 'manual';
  if (!manual) requireWrite();
  const noteId = state.openNote.id;
  const path = `/notes/${encodeURIComponent(noteId)}`;
  const instruction = el('discuss-input').value.trim();
  const text = contextText();
  const captureIds = selectedCaptures();
  if (text.length > 100000) throw new Error('所选正文超过十万字，请选取较短片段。');
  if (el('context-text').value === 'selection' && !text) throw new Error('请在笔记正文中选中要发送的文字');
  if ((!instruction || summarize) && !text.trim() && !captureIds.length) throw new Error('请填写问题，或选择要总结的正文和截图');
  if (summarize && instruction.length > 2000) throw new Error('总结要求最多 2000 字');
  const context = { text, capture_ids: captureIds };
  const request = { noteId, serial: noteLoadSerial };
  assistantRequest = request;
  renderAssistant();
  const savedBody = state.openNote.body_md || '';
  try {
    if (manual) {
      const outcome = await api('POST', path + '/web-context', {
        instruction: instruction || '请总结所选内容，并列出需要复习的要点。', context,
      });
      if (assistantRequest !== request) return;
      await navigator.clipboard.writeText(outcome.copy_text);
      say(captureIds.length ? '问题已复制。粘贴到网页后，请逐张复制或上传所选截图。' : '问题已复制，可以粘贴到网页对话。');
    } else {
      const action = summarize || !instruction ? 'summarize' : 'chat';
      const body = action === 'summarize' ? { instruction, context } : { message: instruction, context };
      say('等待模型回复…');
      const outcome = await api('POST', path + '/' + action, body);
      if (assistantRequest !== request) return;
      if (outcome.mode === 'manual') {
        await navigator.clipboard.writeText(outcome.copy_text);
        say('外部服务使用手动模式。问题已复制，可切换到手动复制与导入。');
      } else {
        if (outcome.edits?.length) openReply(outcome, savedBody);
        say('模型已回复');
      }
      await loadDiscuss();
    }
  } finally {
    if (assistantRequest === request) assistantRequest = null;
    renderAssistant();
  }
}

function openReply(outcome, savedBody) {
  if (!state.openNote) return;
  replyPreview = {
    id: state.openNote.id, serial: noteLoadSerial,
    expected: savedBody ?? (state.openNote.body_md || ''), imported: !outcome, result: outcome,
  };
  el('reply-note').textContent = state.openNote.name;
  el('reply-heading').textContent = outcome ? '回复预览' : '导入网页回复';
  el('reply-input').value = '';
  el('reply-status').textContent = '';
  drawPreview();
  el('reply-dialog').showModal();
  if (!outcome) el('reply-input').focus();
}

function drawPreview() {
  const result = replyPreview?.result;
  el('reply-entry').hidden = Boolean(result);
  el('patch-preview').hidden = !result;
  if (!result) return;
  el('patch-summary').textContent = result.summary;
  el('patch-edits').replaceChildren(...result.edits.map(edit => {
    const item = document.createElement('li');
    item.textContent = edit.find ? `查找：${edit.find}\n替换为：${edit.replace}` : `追加：${edit.replace}`;
    return item;
  }));
  el('reply-save').hidden = !replyPreview.imported || !result.summary.trim();
  el('reply-append').hidden = !result.summary.trim();
  el('patch-apply').hidden = !result.edits.length;
}

async function replyAction(action) {
  const preview = replyPreview;
  if (replyWriting || !preview || preview.serial !== noteLoadSerial || state.openNote?.id !== preview.id) return;
  requireWrite();
  const path = `/notes/${encodeURIComponent(preview.id)}`;
  const valid = () => replyPreview === preview && preview.serial === noteLoadSerial;
  replyWriting = true;
  el('reply-status').textContent = '';
  el('reply-dialog').querySelectorAll('button').forEach(button => { button.disabled = true; });
  try {
    if (action === 'preview') {
      const reply = el('reply-input').value;
      if (!reply.trim()) throw new Error('请先粘贴回复');
      const result = await api('POST', path + '/replies/preview', { reply });
      if (valid()) {
        preview.result = result;
        drawPreview();
      }
      return;
    }
    if (!preview.result) return;
    let message = '回复已存入讨论';
    if (action === 'save') {
      await api('POST', path + '/messages', { body: preview.result.summary });
    } else {
      if (el('note-body').value !== preview.expected) throw new Error('正文已变更，请先保存草稿，再重新预览回复。');
      await flushNoteEdits();
      if (!valid()) return;
      const edits = action === 'append' ? [{ find: '', replace: preview.result.summary }] : [...preview.result.edits];
      let applied = 0;
      let skipped = 0;
      for (const edit of edits) {
        if (!valid()) return;
        const previous = preview.expected;
        const change = await api('POST', path + '/apply', { ...edit, expected_body_md: previous });
        if (!valid()) return;
        if (action === 'apply') preview.result.edits.shift();
        preview.expected = change.body_md;
        state.openNote.body_md = change.body_md;
        if (el('note-body').value === previous) {
          el('note-body').value = change.body_md;
          refreshBody();
        }
        applied += change.applied.length;
        skipped += change.skipped.length;
      }
      message = action === 'append' ? '回复已追加到笔记' : `已套用 ${applied} 条，跳过 ${skipped} 条`;
    }
    if (valid()) {
      el('reply-dialog').close();
      say(message);
      await loadDiscuss();
    }
  } catch (error) {
    if (valid()) {
      el('reply-status').textContent = error.message;
      drawPreview();
    }
  } finally {
    replyWriting = false;
    el('reply-dialog').querySelectorAll('button').forEach(button => { button.disabled = false; });
  }
}

function bindAssistant() {
  const click = (id, fn) => el(id).addEventListener('click', () => Promise.resolve().then(fn).catch(fail));
  el('assistant-mode').addEventListener('change', () => chooseAssistant().catch(fail));
  click('assistant-settings', () => openSettings(null, 'models'));
  el('cfg-ai-mode').addEventListener('change', showProfile);
  el('cfg-bundle').addEventListener('change', () => {
    populateAssistants(el('cfg-ai-mode'), el('cfg-ai-mode').value, settingsExternal());
    showProfile();
  });
  click('cfg-clear-session', async () => {
    if (window.confirm('清除本机应用内该助手的登录状态？')) {
      await window.phonote.clearAssistantSession(el('cfg-ai-mode').value);
      el('cfg-ai-result').textContent = '应用内登录状态已清除。';
    }
  });
  for (const name of ['input', 'select']) el('note-body').addEventListener(name, updateContextCount);
  el('context-text').addEventListener('change', updateContextCount);
  click('discuss-send', () => askAssistant());
  click('discuss-summarize', () => askAssistant(true));
  click('assistant-web', () => window.phonote.openAssistant(activeAssistant(), 'window'));
  click('assistant-browser', () => window.phonote.openAssistant(activeAssistant(), 'browser'));
  click('assistant-copy-image', async () => {
    const ids = selectedCaptures();
    if (ids.length !== 1) throw new Error('请在笔记中选中一张要复制的截图');
    await window.phonote.copyCapture(ids[0]);
    say('截图已复制，可粘贴到官方网页。');
  });
  click('reply-import', () => openReply());
  for (const [id, action] of [['reply-preview', 'preview'], ['reply-save', 'save'], ['reply-append', 'append'], ['patch-apply', 'apply']]) {
    click(id, () => replyAction(action));
  }
  click('patch-discard', () => el('reply-dialog').close());
  el('reply-dialog').addEventListener('cancel', (event) => { if (replyWriting) event.preventDefault(); });
  el('reply-dialog').addEventListener('close', () => { replyPreview = null; el('reply-input').value = ''; });
}
