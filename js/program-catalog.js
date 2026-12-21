(function () {
  "use strict";
  const items = window.ONCODELAB_PROGRAMS || [];
  const rotation = window.OncodeProgramRotation;
  const grids = [...document.querySelectorAll("[data-program-grid]")];
  if (!items.length || !rotation || !grids.length) return;
  const templates = new Map();
  for (const template of document.querySelectorAll("template[data-program-template]")) {
    templates.set(template.dataset.programTemplate, template);
  }
  // The catalog's initial cards also provide the no-JavaScript fallback.
  for (const card of document.querySelectorAll(".edu-card[data-program-id]")) {
    if (templates.has(card.dataset.programId)) continue;
    const template = document.createElement("template");
    template.content.append(card.cloneNode(true));
    templates.set(card.dataset.programId, template);
  }
  let currentBucket = null;
  let currentGroup = "all";
  let timer;
  const filters = [...document.querySelectorAll("[data-program-filter]")];
  const status = document.querySelector("[data-program-status]");

  function render(force = false) {
    const bucket = rotation.bucketAt();
    if (!force && bucket === currentBucket) return;
    currentBucket = bucket;
    const ordered = rotation.shuffleAt(items);
    const focusedCard = document.activeElement?.closest(".edu-card");
    const focusedId = focusedCard?.dataset.programId;
    for (const grid of grids) {
      const visible = ordered.filter((item) => currentGroup === "all" || item.group === currentGroup);
      const limit = Number(grid.dataset.programLimit) || visible.length;
      const selected = visible.slice(0, limit);
      const fragment = document.createDocumentFragment();
      for (const item of selected) {
        const template = templates.get(item.id);
        if (template) fragment.append(template.content.cloneNode(true));
      }
      grid.replaceChildren(fragment);
      grid.dataset.rotationBucket = String(bucket);
      if (grid.dataset.programLimit) {
        for (const image of grid.querySelectorAll("img")) image.loading = "eager";
      }
      const count = document.querySelector("[data-program-count]");
      if (count && !grid.dataset.programLimit) count.textContent = String(selected.length);
    }
    // Keep keyboard focus on the same program when the whole catalog reorders.
    if (focusedId) {
      const restored = [...document.querySelectorAll(".edu-card")].find((card) => card.dataset.programId === focusedId);
      if (restored) restored.focus({ preventScroll: true });
      else document.querySelector("[data-program-all-link]")?.focus({ preventScroll: true });
    }
    if (status) status.textContent = "위탁교육 프로그램 표시 순서를 갱신했습니다.";
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { render(); schedule(); }, rotation.delayUntilNext());
  }
  for (const button of filters) {
    button.addEventListener("click", () => {
      currentGroup = button.dataset.programFilter;
      for (const filter of filters) filter.setAttribute("aria-pressed", String(filter === button));
      render(true);
    });
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { render(); schedule(); }
  });
  window.addEventListener("pageshow", () => { render(); schedule(); });
  render();
  schedule();
})();
