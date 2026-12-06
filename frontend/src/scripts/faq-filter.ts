const VALID_CATEGORIES = new Set([
  'general',
  'installation',
  'usage',
  'supported-sites',
  'troubleshooting',
  'advanced',
]);

export function initFaq(): void {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-faq-category]'));
  const items = Array.from(document.querySelectorAll<HTMLElement>('[data-faq-item]'));
  const status = document.getElementById('faq-status');

  if (buttons.length === 0 || items.length === 0) return;

  function labelFor(id: string): string {
    const button = buttons.find((candidate) => candidate.dataset.faqCategory === id);
    return button?.dataset.faqLabel ?? 'General';
  }

  function setCategory(id: string, updateHash: boolean): void {
    const active = VALID_CATEGORIES.has(id) ? id : 'general';
    let count = 0;

    for (const item of items) {
      const show = item.dataset.category === active;
      item.hidden = !show;
      if (show) count += 1;
    }

    for (const button of buttons) {
      button.setAttribute(
        'aria-pressed',
        button.dataset.faqCategory === active ? 'true' : 'false',
      );
    }

    if (status) {
      status.textContent = `${count} ${count === 1 ? 'question' : 'questions'} in ${labelFor(active)}`;
    }

    if (updateHash && window.location.hash !== `#${active}`) {
      window.history.replaceState(null, '', `#${active}`);
    }
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      setCategory(button.dataset.faqCategory ?? 'general', true);
    });
  }

  for (const question of Array.from(document.querySelectorAll<HTMLButtonElement>('.faq-q'))) {
    question.addEventListener('click', () => {
      const expanded = question.getAttribute('aria-expanded') === 'true';
      const panelId = question.getAttribute('aria-controls');
      const panel = panelId === null ? null : document.getElementById(panelId);

      question.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      if (panel) panel.hidden = expanded;
    });
  }

  const hash = window.location.hash.replace('#', '');
  setCategory(hash.length > 0 ? hash : 'general', false);
}
