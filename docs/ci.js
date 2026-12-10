const CiView = (() => {
  "use strict";

  const { displayCategory, fmtNumber } = DataStore;
  const el = (id) => document.getElementById(id);

  const searchInput = el("ci-muni-search");
  const suggestionsEl = el("ci-muni-suggestions");
  const yearSelect = el("ci-year-select");
  const categorySelect = el("ci-category-select");
  const classificationSelect = el("ci-classification-select");
  const indexedField = el("ci-indexed-field");
  const indexedToggle = el("ci-indexed-toggle");
  const emptyHint = el("ci-empty-hint");
  const bodyEl = el("ci-body");
  const summaryEl = el("ci-summary");
  const cardsEl = el("ci-cards");

  const ORG_KEY = "ci_econ";
  const IP_KEY = "ci_ip";
  const TOTAL_STEM = "КИ всего";

  // Донат-графики в карточках категорий совсем маленькие (92x92px), а
  // стандартная подсказка Chart.js рисуется прямо на canvas и обрезается
  // его границами. Поэтому рисуем подсказку отдельным HTML-элементом.
  let chartTooltipEl = null;
  function getChartTooltip() {
    if (!chartTooltipEl) {
      chartTooltipEl = document.createElement("div");
      chartTooltipEl.className = "ci-chart-tooltip";
      document.body.appendChild(chartTooltipEl);
    }
    return chartTooltipEl;
  }

  function externalTooltipHandler(context) {
    const { chart, tooltip } = context;
    const tooltipEl = getChartTooltip();
    if (tooltip.opacity === 0) {
      tooltipEl.style.opacity = "0";
      return;
    }
    if (tooltip.body) {
      const lines = tooltip.body.flatMap((b) => b.lines);
      tooltipEl.textContent = lines.join(" ");
    }
    const rect = chart.canvas.getBoundingClientRect();
    tooltipEl.style.opacity = "1";
    tooltipEl.style.left = `${rect.left + tooltip.caretX}px`;
    tooltipEl.style.top = `${rect.top + tooltip.caretY}px`;
  }
  const DEFAULT_MUNI = "Владивостокский городской округ";
  const TOP_ORGS_COUNT = 20;

  // Сокращения организационно-правовых форм: от самых специфичных к общим,
  // чтобы не "проглотить" более точную форму более общей заменой.
  const LEGAL_FORM_ABBR = [
    ["ФЕДЕРАЛЬНОЕ ГОСУДАРСТВЕННОЕ БЮДЖЕТНОЕ УЧРЕЖДЕНИЕ", "ФГБУ"],
    ["МУНИЦИПАЛЬНОЕ УНИТАРНОЕ ПРЕДПРИЯТИЕ", "МУП"],
    ["ГОСУДАРСТВЕННОЕ УНИТАРНОЕ ПРЕДПРИЯТИЕ", "ГУП"],
    ["МУНИЦИПАЛЬНОЕ АВТОНОМНОЕ УЧРЕЖДЕНИЕ", "МАУ"],
    ["ГОСУДАРСТВЕННОЕ АВТОНОМНОЕ УЧРЕЖДЕНИЕ", "ГАУ"],
    ["МУНИЦИПАЛЬНОЕ БЮДЖЕТНОЕ УЧРЕЖДЕНИЕ", "МБУ"],
    ["ГОСУДАРСТВЕННОЕ БЮДЖЕТНОЕ УЧРЕЖДЕНИЕ", "ГБУ"],
    ["ОТКРЫТОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО", "ОАО"],
    ["ЗАКРЫТОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО", "ЗАО"],
    ["ПУБЛИЧНОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО", "ПАО"],
    ["АКЦИОНЕРНОЕ ОБЩЕСТВО", "АО"],
    ["ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ", "ООО"],
    ["ОБЩЕСТВО С ДОПОЛНИТЕЛЬНОЙ ОТВЕТСТВЕННОСТЬЮ", "ОДО"],
    ["АВТОНОМНАЯ НЕКОММЕРЧЕСКАЯ ОРГАНИЗАЦИЯ", "АНО"],
    ["НЕКОММЕРЧЕСКОЕ ПАРТНЕРСТВО", "НП"],
    ["МУНИЦИПАЛЬНОЕ ПРЕДПРИЯТИЕ", "МП"],
    ["МУНИЦИПАЛЬНОЕ УЧРЕЖДЕНИЕ", "МУ"],
    ["ГОСУДАРСТВЕННОЕ ПРЕДПРИЯТИЕ", "ГП"],
    ["АВТОНОМНОЕ УЧРЕЖДЕНИЕ", "АУ"],
    ["ИНДИВИДУАЛЬНЫЙ ПРЕДПРИНИМАТЕЛЬ", "ИП"],
    ["ЧАСТНОЕ УЧРЕЖДЕНИЕ", "ЧУ"],
  ];

  function abbreviateOrgName(name) {
    if (!name) return name;
    for (const [phrase, abbr] of LEGAL_FORM_ABBR) {
      if (name.startsWith(phrase)) {
        return abbr + name.slice(phrase.length);
      }
    }
    return name;
  }

  const state = {
    initialized: false,
    econData: null, // текущий (индексированный или нет) ci_econ
    ipData: null,
    munis: [],
    currentMuni: null,
    currentYear: null,
    currentStem: "", // "" = все категории
    indexed: false,
    charts: [], // активные Chart.js инстансы (для destroy)
  };

  async function init() {
    if (state.initialized) return;
    state.initialized = true;

    await DataStore.loadMeta();
    DataStore.bindClassificationSelect(classificationSelect);
    await loadClassificationData();
    state.munis = state.econData.municipalities;

    for (const y of state.econData.years) {
      const opt = document.createElement("option");
      opt.value = y;
      opt.textContent = y;
      yearSelect.appendChild(opt);
    }
    state.currentYear = state.econData.years[state.econData.years.length - 1];
    yearSelect.value = state.currentYear;

    DataStore.onClassificationChange(async () => {
      await loadClassificationData();
      render();
    });

    searchInput.addEventListener("input", updateSuggestions);
    searchInput.addEventListener("focus", showAllSuggestions);
    searchInput.addEventListener("click", showAllSuggestions);
    document.addEventListener("click", (e) => {
      if (e.target !== searchInput && !suggestionsEl.contains(e.target)) {
        suggestionsEl.classList.add("hidden");
      }
    });
    yearSelect.addEventListener("change", () => {
      state.currentYear = Number(yearSelect.value);
      render();
    });
    categorySelect.addEventListener("change", () => {
      state.currentStem = categorySelect.value;
      render();
    });
    indexedToggle.addEventListener("change", async () => {
      state.indexed = indexedToggle.checked;
      state.econData = await DataStore.loadDataset(DataStore.dataKeyFor(ORG_KEY, state.indexed));
      render();
    });

    if (state.munis.includes(DEFAULT_MUNI)) {
      state.currentMuni = DEFAULT_MUNI;
      searchInput.value = DEFAULT_MUNI;
    }
    render();
  }

  // Загружает данные выбранной классификации и пересобирает список категорий: у каждой
  // классификации свои категории, поэтому прежний выбор сбрасывается, если такой категории нет.
  async function loadClassificationData() {
    if (!DataStore.hasIndexed(ORG_KEY)) {
      state.indexed = false;
      indexedToggle.checked = false;
    }
    indexedField.classList.toggle("hidden", !DataStore.hasIndexed(ORG_KEY));
    [state.ipData, state.econData] = await Promise.all([
      DataStore.loadDataset(DataStore.dataKeyFor(IP_KEY, false)),
      DataStore.loadDataset(DataStore.dataKeyFor(ORG_KEY, state.indexed)),
    ]);

    const stems = state.econData.categories
      .map(displayCategory)
      .filter((s) => s !== TOTAL_STEM)
      .sort((a, b) => a.localeCompare(b, "ru"));
    categorySelect.innerHTML = '<option value="">Все категории</option>';
    for (const stem of stems) {
      const opt = document.createElement("option");
      opt.value = stem;
      opt.textContent = stem;
      categorySelect.appendChild(opt);
    }
    if (!stems.includes(state.currentStem)) state.currentStem = "";
    categorySelect.value = state.currentStem;
  }

  function onShow() {}

  function renderSuggestionList(matches) {
    suggestionsEl.innerHTML = "";
    if (matches.length === 0) {
      const div = document.createElement("div");
      div.className = "suggestion-empty";
      div.textContent = "Ничего не найдено";
      suggestionsEl.appendChild(div);
    } else {
      for (const m of matches) {
        const div = document.createElement("div");
        div.className = "suggestion-item";
        div.textContent = m;
        div.addEventListener("click", () => {
          state.currentMuni = m;
          searchInput.value = m;
          suggestionsEl.classList.add("hidden");
          render();
        });
        suggestionsEl.appendChild(div);
      }
    }
    suggestionsEl.classList.remove("hidden");
  }

  function allMunisSorted() {
    return [...state.munis].sort((a, b) => a.localeCompare(b, "ru"));
  }

  // При наборе текста - фильтруем список по введённому.
  function updateSuggestions() {
    const q = searchInput.value.trim().toLowerCase();
    const matches = q ? allMunisSorted().filter((m) => m.toLowerCase().includes(q)) : allMunisSorted();
    renderSuggestionList(matches);
  }

  // При клике/фокусе - показываем полный список независимо от текущего
  // значения поля (оно может быть уже заполнено ранее выбранным
  // муниципалитетом) и выделяем текст, чтобы ввод сразу его заменил.
  function showAllSuggestions() {
    searchInput.select();
    renderSuggestionList(allMunisSorted());
  }

  function rowFor(data, muniIdx, year, category) {
    const catIdx = data.categories.indexOf(category);
    return data.rows.find((r) => r[0] === muniIdx && r[1] === year && r[2] === catIdx);
  }

  function valueOf(data, row, colName) {
    if (!row) return null;
    const idx = 3 + data.columns.indexOf(colName);
    return row[idx];
  }

  // Крупнейшие организации: сборка отдаёт готовый топ [[название, выручка, отрасль], ...]
  function topOrgsOf(data, row) {
    if (!row || !data.hasTopOrgs) return [];
    const list = row[3 + data.columns.length];
    return Array.isArray(list) ? list.map(([name, revenue, industry]) => ({ name, revenue, industry })) : [];
  }

  function destroyCharts() {
    state.charts.forEach((c) => c.destroy());
    state.charts = [];
  }

  function render() {
    if (!state.currentMuni) {
      emptyHint.style.display = "flex";
      bodyEl.classList.add("hidden");
      destroyCharts();
      return;
    }
    emptyHint.style.display = "none";
    bodyEl.classList.remove("hidden");
    destroyCharts();

    const econ = state.econData;
    const ip = state.ipData;
    const muniIdx = econ.municipalities.indexOf(state.currentMuni);
    const ipMuniIdx = ip.municipalities.indexOf(state.currentMuni);
    const year = state.currentYear;

    renderSummary(econ, ip, muniIdx, ipMuniIdx, year);

    const stems = state.currentStem
      ? [state.currentStem]
      : econ.categories.map(displayCategory).filter((s) => s !== TOTAL_STEM).sort((a, b) => a.localeCompare(b, "ru"));

    cardsEl.innerHTML = "";
    for (const stem of stems) {
      cardsEl.appendChild(buildCard(econ, ip, muniIdx, ipMuniIdx, year, stem));
    }
  }

  function renderSummary(econ, ip, muniIdx, ipMuniIdx, year) {
    const orgRow = rowFor(econ, muniIdx, year, "Организации_" + TOTAL_STEM);
    const ipRow = rowFor(ip, ipMuniIdx, year, "ИП_" + TOTAL_STEM);

    const g = (row, dataObj, col) => valueOf(dataObj, row, col);

    const groups = [
      {
        title: "Действующие, зарегистрированные, ликвидированные организации и ИП",
        tiles: [
          {
            label: "Действующие",
            value: `${fmtNumber(g(orgRow, econ, "existing"))} орг. / ${fmtNumber(g(ipRow, ip, "existing_ip"))} ИП`,
          },
          {
            label: "Зарегистрировано",
            value: `${fmtNumber(g(orgRow, econ, "registered"))} орг. / ${fmtNumber(g(ipRow, ip, "registered_ip"))} ИП`,
          },
          {
            label: "Ликвидировано",
            value: `${fmtNumber(g(orgRow, econ, "liquidated"))} орг. / ${fmtNumber(g(ipRow, ip, "liquidated_ip"))} ИП`,
          },
        ],
      },
      {
        title: "Выручка, основные средства, зарплата организаций",
        tiles: [
          { label: "Выручка", value: fmtNumber(g(orgRow, econ, "revenues")) + " ₽" },
          { label: "Основные средства", value: fmtNumber(g(orgRow, econ, "fixed_assets")) + " ₽" },
          { label: "Зарплата (ФОТ)", value: fmtNumber(g(orgRow, econ, "wages")) + " ₽" },
        ],
      },
      {
        title: "HHI по выручке, основным средствам, зарплате",
        tiles: [
          { label: "HHI по выручке", value: fmtNumber(g(orgRow, econ, "hhi_revenues")) },
          { label: "HHI по осн. средствам", value: fmtNumber(g(orgRow, econ, "hhi_fixed_assets")) },
          { label: "HHI по зарплате", value: fmtNumber(g(orgRow, econ, "hhi_wages")) },
        ],
      },
    ];

    summaryEl.innerHTML = "";

    const note = document.createElement("div");
    note.className = "ci-summary-note";
    note.textContent = "Данные по всем категориям креативных индустрий";
    summaryEl.appendChild(note);

    for (const group of groups) {
      const groupEl = document.createElement("div");
      groupEl.className = "ci-summary-group";
      const rowHtml = group.tiles
        .map((t) => `<div class="ci-stat"><div class="ci-stat-label">${t.label}</div><div class="ci-stat-value">${t.value}</div></div>`)
        .join("");
      groupEl.innerHTML = `<div class="ci-summary-row">${rowHtml}</div>`;
      summaryEl.appendChild(groupEl);
    }

    summaryEl.appendChild(buildTopOrgsBlock(econ, muniIdx, year));
  }

  function buildTopOrgsBlock(econ, muniIdx, year) {
    const totalRow = rowFor(econ, muniIdx, year, "Организации_" + TOTAL_STEM);
    const top = topOrgsOf(econ, totalRow);

    const wrap = document.createElement("div");
    wrap.className = "ci-summary-group ci-top-orgs";

    if (top.length === 0) {
      wrap.innerHTML = `
        <div class="ci-stat-label">Крупнейшие организации креативных индустрий</div>
        <div class="ci-top-orgs-empty">Нет данных</div>`;
      return wrap;
    }

    const rowsHtml = top
      .map((o, i) => {
        const industry = o.industry || "—";
        return `
        <tr>
          <td class="rank">${i + 1}</td>
          <td class="name">${escapeHtml(abbreviateOrgName(o.name))}</td>
          <td class="industry">${escapeHtml(industry)}</td>
          <td class="revenue">${fmtNumber(o.revenue)} ₽</td>
        </tr>`;
      })
      .join("");

    wrap.innerHTML = `
      <div class="ci-stat-label">Крупнейшие организации креативных индустрий (топ-${TOP_ORGS_COUNT} по выручке)</div>
      <table class="ci-top-orgs-table">
        <thead><tr><th></th><th>Организация</th><th>Индустрия</th><th>Выручка</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>`;
    return wrap;
  }

  function escapeHtml(s) {
    const div = document.createElement("div");
    div.textContent = s;
    return div.innerHTML;
  }

  function buildCard(econ, ip, muniIdx, ipMuniIdx, year, stem) {
    const orgCat = "Организации_" + stem;
    const ipCat = "ИП_" + stem;
    const orgRow = rowFor(econ, muniIdx, year, orgCat);
    const ipRow = rowFor(ip, ipMuniIdx, year, ipCat);

    const existingOrg = valueOf(econ, orgRow, "existing") || 0;
    const existingIp = valueOf(ip, ipRow, "existing_ip") || 0;
    const registeredOrg = valueOf(econ, orgRow, "registered");
    const registeredIp = valueOf(ip, ipRow, "registered_ip");
    const liquidatedOrg = valueOf(econ, orgRow, "liquidated");
    const liquidatedIp = valueOf(ip, ipRow, "liquidated_ip");
    const revenues = valueOf(econ, orgRow, "revenues");
    const fixedAssets = valueOf(econ, orgRow, "fixed_assets");
    const wages = valueOf(econ, orgRow, "wages");

    const card = document.createElement("div");
    card.className = "ci-card";

    const hasDonutData = existingOrg > 0 || existingIp > 0;
    const donutHtml = hasDonutData
      ? `<div class="ci-card-donut"><canvas></canvas><div class="ci-card-donut-total">${fmtNumber(existingOrg + existingIp)}</div></div>`
      : `<div class="ci-card-donut" style="display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:11px;text-align:center;">Нет данных</div>`;

    card.innerHTML = `
      <h3>${stem}</h3>
      <div class="ci-card-body">
        ${donutHtml}
        <div class="ci-card-stats">
          <div><div class="stat-label">Действующие, орг.</div><div class="stat-value">${fmtNumber(existingOrg)}</div></div>
          <div><div class="stat-label">Действующие, ИП</div><div class="stat-value">${fmtNumber(existingIp)}</div></div>
          <div><div class="stat-label">Зарегистрировано, орг.</div><div class="stat-value">${fmtNumber(registeredOrg)}</div></div>
          <div><div class="stat-label">Зарегистрировано, ИП</div><div class="stat-value">${fmtNumber(registeredIp)}</div></div>
          <div><div class="stat-label">Ликвидировано, орг.</div><div class="stat-value">${fmtNumber(liquidatedOrg)}</div></div>
          <div><div class="stat-label">Ликвидировано, ИП</div><div class="stat-value">${fmtNumber(liquidatedIp)}</div></div>
        </div>
      </div>
      <div class="ci-card-financials">
        <div><div class="stat-label">Выручка</div><div class="stat-value">${fmtNumber(revenues)} ₽</div></div>
        <div><div class="stat-label">Осн. средства</div><div class="stat-value">${fmtNumber(fixedAssets)} ₽</div></div>
        <div><div class="stat-label">ФОТ</div><div class="stat-value">${fmtNumber(wages)} ₽</div></div>
      </div>
    `;

    if (hasDonutData) {
      const canvas = card.querySelector("canvas");
      const chart = new Chart(canvas.getContext("2d"), {
        type: "doughnut",
        data: {
          labels: ["Организации", "ИП"],
          datasets: [{ data: [existingOrg, existingIp], backgroundColor: ["#38bdf8", "#f87171"], borderWidth: 0 }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "68%",
          plugins: {
            legend: { display: false },
            tooltip: {
              enabled: false,
              external: externalTooltipHandler,
              callbacks: {
                label: (ctx) => `${ctx.label}: ${fmtNumber(ctx.raw)}`,
              },
            },
          },
        },
      });
      state.charts.push(chart);
    }

    return card;
  }

  return { init, onShow };
})();
