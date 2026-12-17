'use strict';

// An in-memory course. Neither its note nor its event IDs are registered
// with the library, the capture tray, history, the study timer, or the AI.
function exampleCourse() {
  const parts = [
    ['从割线到切线', '固定曲线 $y=x^2$ 上的点 $P(1,1)$，让点 $Q$ 沿着曲线向 $P$ 靠近。割线逐渐转向切线，斜率的极限就是这一点的导数。'],
    ['写出差商', '取点 $Q$ 的横坐标为 $1+h$。两点的纵坐标之差是 $(1+h)^2-1$。'],
    ['约分后再取极限', '$$f^{\\prime}(1)=\\lim_{h\\to 0}\\frac{(1+h)^2-1}{h}=\\lim_{h\\to 0}(2+h)=2$$\n分子可以写成 $h(2+h)$。先约去 $h$，再令它趋近于 $0$。'],
    ['求点 P 处的切线', '把斜率 $k=2$ 和切点 $P(1,1)$ 代入点斜式。\n$$y-1=2(x-1)\\quad\\Longrightarrow\\quad y=2x-1$$'],
    ['别把趋近当成取等', '板书左下角的条件 $h\\ne0$ 是为了让两点不重合。取极限时，可以让它们无限接近。'],
    ['课后自测', '把切点换成 $Q(2,4)$，独立求出切线方程。结果还会是 $y=2x-1$ 吗？'],
  ];
  const images = new Map([
    ['sample-secant', 'assets/example/secant.png'],
    ['sample-tangent', 'assets/example/tangent.png'],
  ]);
  const note = {
    id: 'sample-note', name: '导数的几何意义',
    body_md: parts.map(([title, text]) => '## ' + title + '\n' + text).join('\n\n'),
    images: Array.from(images.keys(), capture_id => ({ capture_id })),
  };
  const events = [
    [198, 'capture', '先画出经过两点的割线', 0],
    [585, 'mark', '让点 Q 沿曲线向 P 靠近', 0],
    [1122, 'question', '为什么不能直接代入 h = 0？', 0],
    [1330, 'capture', '把导数代入点斜式', 1],
    [1590, 'annotation', '先约去 h，再取极限', 0],
    [2357, 'mark', '换一个切点，再试一次', 1],
  ].map(([seconds, kind, label, board], index) => ({
    id: 'sample-' + index, kind, label, offset_ms: seconds * 1000, resolved: false,
    capture_id: note.images[board].capture_id,
    review: { revision: 1, thought: '', passage: passageAt(note.body_md, note.body_md.indexOf('## ' + parts[index][0])) },
  }));
  return { note, images, session: {
    id: 'sample-class', note_id: note.id, elapsed_ms: 2538000, status: 'ended', can_review_passages: true, events,
  } };
}

function bindExample() {
  const start = el('try-course');
  el('skip-course').onclick = () => {
    rememberLayout('skip-example', true);
    el('sample-intro').hidden = true;
    el('start-course').focus();
    say('已隐藏示例课。在工作台按 Ctrl+Shift+P 搜索“示例课”可再次体验。');
  };
  start.onclick = () => {
    if (state.openNote || state.sample || state.classroom.status) return;
    const sample = exampleCourse();
    state.sample = sample;
    sample.exit = () => {
      state.paragraph.reset();
      state.position.close();
      state.sample = null;
      el('note').classList.add('hidden');
      el('note-empty').classList.remove('hidden');
      el('note-body').value = '';
      el('note-title').textContent = '';
      el('course-name').textContent = '';
      readingSelection = null;
      renderMode(false);
      renderSaveState();
      (start.checkVisibility() ? start : el('search')).focus({ preventScroll: true });
      say('已退出示例课，体验内容已重置。');
    };
    resetCover();
    setCourse('微分学 · 第 02 讲');
    el('note-empty').classList.add('hidden');
    el('note').classList.remove('hidden');
    el('note-title').textContent = sample.note.name;
    el('note-title').setAttribute('aria-label', sample.note.name);
    el('note-body').value = sample.note.body_md;
    state.position.open(sample.note);
    renderSaveState();
    el('reader').scrollTop = 0;
    state.compare.enter(sample.session, sample.session.events[2]);
  };
}
