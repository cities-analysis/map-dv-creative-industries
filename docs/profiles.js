const ProfilesView = (() => {
  "use strict";

  const state = { initialized: false };

  async function init() {
    if (state.initialized) return;
    state.initialized = true;
    // Заглушка: содержимое профилей будет добавлено позже.
  }

  function onShow() {}

  return { init, onShow };
})();