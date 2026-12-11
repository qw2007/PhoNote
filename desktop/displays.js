'use strict';

// A source's "screen:N:0" ID and its position may change between enumerations.
// Electron's display_id refers to the Display returned by the screen module.
function matchDisplays(sources, displays) {
  return sources.map(source => {
    let display;
    if (source.display_id && source.display_id !== '-1') {
      if (sources.filter(item => item.display_id === source.display_id).length === 1) {
        display = displays.find(item => String(item.id) === source.display_id);
      }
    } else if (sources.length === 1 && displays.length === 1) {
      display = displays[0];
    }
    return { source, display: display?.id === -1 ? null : display ?? null };
  });
}

function selectCaptureSource(sources, displays, primaryId, chosenId) {
  if (!sources.length) throw new Error('没有可截取的屏幕，请检查显示器连接和录屏权限。');
  const matches = matchDisplays(sources, displays);
  const target = chosenId || String(primaryId);
  const selected = matches.find(({ display }) => display && String(display.id) === target);
  if (selected) return selected.source;
  if (!chosenId && sources.length === 1 && displays.length === 1) return sources[0];
  if (chosenId) throw new Error('所选课件屏幕已断开或无法识别。请打开设置，重新选择课件屏幕后再截图。');
  throw new Error('无法识别系统主屏幕。请打开设置，选择课件屏幕后再截图。');
}

module.exports = { matchDisplays, selectCaptureSource };
