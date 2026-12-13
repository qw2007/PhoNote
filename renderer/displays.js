'use strict';

let displayRequest = 0;
let displayChoiceId = '';

function selectedDisplayId() {
  return el('cfg-displays').querySelector('input:checked')?.value ?? displayChoiceId;
}

function clearDisplayChoices() {
  ++displayRequest;
  el('cfg-display-options').replaceChildren();
  el('cfg-display-status').textContent = '';
}

function openDisplayChoices() {
  clearDisplayChoices();
  displayChoiceId = state.config.captureDisplayId || '';
  el('cfg-primary-display').checked = !displayChoiceId;
  if (!el('screens').hidden) refreshDisplayChoices();
}

async function refreshDisplayChoices() {
  const request = ++displayRequest;
  const status = el('cfg-display-status');
  status.textContent = '正在读取屏幕预览…';
  try {
    const screens = await window.phonote.displays();
    if (request !== displayRequest) return;
    const selected = selectedDisplayId();
    displayChoiceId = selected;
    const options = el('cfg-display-options');
    options.replaceChildren();
    el('cfg-primary-display').checked = selected === '';
    for (const display of screens) {
      const label = document.createElement('label');
      label.className = 'display-choice';
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'course-display';
      radio.value = display.id ?? '';
      radio.disabled = display.id === null;
      radio.checked = display.id === selected;
      const caption = document.createElement('span');
      caption.textContent = [display.label, display.primary ? '主屏幕' : '', radio.disabled ? '无法固定' : '']
        .filter(Boolean).join(' · ');
      label.append(radio, caption);
      if (display.preview) {
        const preview = document.createElement('img');
        preview.src = display.preview;
        preview.alt = '';
        label.append(preview);
      }
      options.append(label);
    }
    if (selected && !screens.some(screen => screen.id === selected)) {
      status.textContent = '所选课件屏幕已断开或无法识别，请重新选择后保存。';
    } else {
      status.textContent = screens.length ? '' : '未找到可截图的屏幕。';
    }
  } catch (error) {
    if (request === displayRequest) status.textContent = `无法读取屏幕预览：${error.message}`;
  }
}
