'use strict';

const compact = window.matchMedia('(max-width: 900px)');
const overlay = window.matchMedia('(max-width: 690px)');

function rememberLayout(id, open) {
  try {
    localStorage.setItem('phonote.layout.' + id, open ? 'open' : 'closed');
  } catch { /* Keep the choice in this window if storage is unavailable. */ }
}

function preferredLayout(id, fallback = false) {
  try {
    const value = localStorage.getItem('phonote.layout.' + id);
    if (value) return value === 'open';
  } catch { /* The default layout also works without storage. */ }
  return fallback;
}

function showPanel(toggle, expanded) {
  document.getElementById(toggle.getAttribute('aria-controls')).hidden = !expanded;
  toggle.setAttribute('aria-expanded', String(expanded));
}

function dismissTools() {
  for (const toggle of document.querySelectorAll('#panel-switches button')) showPanel(toggle, false);
}

function setLibrary(open, remember = false) {
  if (open && document.body.classList.contains('focused')) setFocusMode(false);
  if (open && overlay.matches) dismissTools();
  document.getElementById('library').hidden = !open;
  document.getElementById('toggle-library').setAttribute('aria-expanded', String(open));
  if (remember && !compact.matches) rememberLayout('library', open);
}

(() => {
  const panelButtons = [...document.querySelectorAll('#panel-switches button')];
  const libraryButton = document.getElementById('toggle-library');
  const anyOpen = () => panelButtons.some(button => button.getAttribute('aria-expanded') === 'true');
  function syncLayout() {
    if (!document.body.classList.contains('focused')) {
      setLibrary(!overlay.matches && !(compact.matches && anyOpen()) && preferredLayout('library', true));
    }
  }
  for (const toggle of panelButtons) {
    const panel = document.getElementById(toggle.getAttribute('aria-controls'));
    const close = panel.querySelector('[data-close-panel]');
    showPanel(toggle, !overlay.matches && !toggle.hidden && preferredLayout(panel.id));
    toggle.addEventListener('click', () => {
      const expanded = panel.hidden;
      if (expanded) {
        if (document.body.classList.contains('focused')) setFocusMode(false);
        // The timeline needs a full-height scroll area. Existing AI and
        // annotation preferences are left intact when reviewing a class.
        if (panel.id === 'timeline-panel') dismissTools();
        else showPanel(document.getElementById('toggle-timeline'), false);
      }
      showPanel(toggle, expanded);
      if (!overlay.matches && panel.id !== 'timeline-panel') rememberLayout(panel.id, expanded);
      if (compact.matches) syncLayout();
      if (expanded) {
        const first = panel.querySelector('[data-panel-start]:enabled') || close;
        first.focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'nearest' });
      }
    });
    close.addEventListener('click', () => {
      toggle.click();
      toggle.focus();
    });
  }
  libraryButton.addEventListener('click', () => setLibrary(libraryButton.getAttribute('aria-expanded') !== 'true', true));
  overlay.addEventListener('change', () => {
    for (const toggle of panelButtons) {
      showPanel(toggle, !overlay.matches && !toggle.hidden && preferredLayout(toggle.getAttribute('aria-controls')));
    }
    syncLayout();
  });
  compact.addEventListener('change', syncLayout);
  syncLayout();
  document.getElementById('pane-note').addEventListener('pointerdown', () => {
    if (overlay.matches || (compact.matches && anyOpen())) setLibrary(false);
    if (overlay.matches) dismissTools();
  });
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !overlay.matches || event.isComposing || document.querySelector('dialog[open], :popover-open')) return;
    if (!document.getElementById('tree-edit').hidden) return;
    if (anyOpen()) dismissTools();
    else setLibrary(false);
  });
})();
