(() => {
  for (const toggle of document.querySelectorAll('#panel-switches button')) {
    const panel = document.getElementById(toggle.getAttribute('aria-controls'));
    const close = panel.querySelector('[data-close-panel]');
    const preference = `phonote.layout.${panel.id}`;

    function show(expanded) {
      panel.hidden = !expanded;
      toggle.setAttribute('aria-expanded', String(expanded));
    }

    try {
      show(localStorage.getItem(preference) === 'open');
    } catch {
      // The default layout also works when storage is unavailable.
    }

    toggle.addEventListener('click', () => {
      const expanded = panel.hidden;
      show(expanded);
      try {
        localStorage.setItem(preference, expanded ? 'open' : 'closed');
      } catch {
        // Keep the choice for this window when it cannot be persisted.
      }
      if (expanded) {
        if (window.matchMedia('(max-width: 860px)').matches) {
          panel.scrollIntoView({ block: 'start' });
        }
        const firstControl = panel.querySelector('[data-panel-start]:enabled') || close;
        firstControl.focus({ preventScroll: true });
      }
    });

    close.addEventListener('click', () => {
      toggle.click();
      toggle.focus();
    });
  }
})();
