const REQUIRED_IDS = [
  'sites-grid',
  'sites-empty',
  'sites-empty-text',
  'site-count',
  'site-search',
] as const;

export function initSitesFilter(): void {
  if (!REQUIRED_IDS.every((id) => document.getElementById(id) !== null)) return;

  const grid = document.getElementById('sites-grid') as HTMLElement;
  const empty = document.getElementById('sites-empty') as HTMLElement;
  const emptyText = document.getElementById('sites-empty-text') as HTMLElement;
  const count = document.getElementById('site-count') as HTMLElement;
  const input = document.getElementById('site-search') as HTMLInputElement;

  const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-site-card]'));
  const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-filter-category]'));

  let category = 'all';
  let query = '';

  function apply(): void {
    let visible = 0;

    for (const card of cards) {
      const matchesCategory = category === 'all' || card.dataset.category === category;
      const haystack = card.dataset.search ?? '';
      const matchesQuery = query.length === 0 || haystack.includes(query);
      const show = matchesCategory && matchesQuery;

      card.hidden = !show;
      if (show) visible += 1;
    }

    count.textContent = `${visible} ${visible === 1 ? 'site' : 'sites'}`;
    grid.hidden = visible === 0;
    empty.hidden = visible !== 0;
    emptyText.textContent =
      query.length > 0
        ? `No supported sites match “${input.value.trim()}”.`
        : 'No supported sites in this category yet.';
  }

  for (const chip of chips) {
    chip.addEventListener('click', () => {
      category = chip.dataset.filterCategory ?? 'all';

      for (const other of chips) {
        other.setAttribute('aria-pressed', other === chip ? 'true' : 'false');
      }

      apply();
    });
  }

  input.addEventListener('input', () => {
    query = input.value.trim().toLowerCase();
    apply();
  });
}
