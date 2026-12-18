/* Кнопка «i» у «Классификация КИ»: показывает нормативный документ выбранной классификации. */
const ClassDocsView = (() => {
  "use strict";

  const modal = document.getElementById("doc-modal");
  const titleEl = document.getElementById("doc-modal-title");
  const subEl = document.getElementById("doc-modal-sub");
  const frameWrap = document.getElementById("doc-frame-wrap");
  const frame = document.getElementById("doc-frame");
  const emptyEl = document.getElementById("doc-empty");
  const linkEl = document.getElementById("doc-open-link");
  let lastFocus = null;
  let items = {};

  const ready = fetch("data/classifications.json", { cache: "no-cache" })
    .then((r) => r.json())
    .then((data) => {
      items = {};
      for (const it of data.items || []) items[it.id] = it;
    })
    .catch(() => {});

  function open(id) {
    lastFocus = document.activeElement;
    const it = items[id] || null;
    const doc = it && it.doc;
    if (doc) {
      titleEl.textContent = doc.title;
      subEl.textContent = doc.subtitle || "";
      subEl.classList.remove("hidden");
      frame.src = doc.file + "#view=FitH";
      frameWrap.classList.remove("hidden");
      linkEl.href = doc.file;
      linkEl.classList.remove("hidden");
      emptyEl.classList.add("hidden");
    } else {
      titleEl.textContent = (it && it.title) || "Классификация креативных индустрий";
      subEl.textContent = "";
      subEl.classList.add("hidden");
      frame.src = "about:blank";
      frameWrap.classList.add("hidden");
      linkEl.classList.add("hidden");
      emptyEl.classList.remove("hidden");
    }
    modal.classList.remove("hidden");
    document.body.classList.add("modal-open");
    modal.querySelector(".modal-close").focus();
  }

  function close() {
    if (modal.classList.contains("hidden")) return;
    modal.classList.add("hidden");
    document.body.classList.remove("modal-open");
    frame.src = "about:blank";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function init() {
    document.querySelectorAll(".class-info-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await ready;
        const id = btn.dataset.class || (typeof DataStore !== "undefined" ? DataStore.classification : "2025");
        open(id);
      });
    });
    modal.addEventListener("click", (e) => {
      if (e.target.closest("[data-doc-close]")) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !modal.classList.contains("hidden")) close();
    });
  }

  init();
  return { open, close };
})();
