const VacanciesView = (() => {
  "use strict";

  const { fmtNumber, fmtCompact, legendHtml } = DataStore;
  const el = (id) => document.getElementById(id);

  // YlGnBu — та же шкала, что на вкладке «Карта»
  const COLORS = ["#ffffcc", "#c7e9b4", "#7fcdbb", "#41b6c4", "#2c7fb8", "#253494"];
  const NO_DATA = "#e5e7eb";

  const mapEl = el("vc-map");
  const legendEl = el("vc-legend");
  const detailEl = el("vc-detail");
  const detailName = el("vc-detail-name");
  const detailBody = el("vc-detail-body");
  const detailClose = el("vc-detail-close");
  const summaryGrid = el("vc-summary-grid");

  const state = {
    initialized: false,
    data: null,
    byName: new Map(),
    map: null,
    geoLayer: null,
    layers: {},
    metric: "vacancies", // "vacancies" | "salary"
    selected: null,
    industryChart: null,
  };

  async function init() {
    if (state.initialized) return;
    state.initialized = true;

    const [data, geo] = await Promise.all([DataStore.loadJson("vacancies.json"), DataStore.loadGeo()]);
    state.data = data;
    for (const m of data.municipalities) state.byName.set(m.name, m);

    bindEvents();
    renderSummary();
    initMap(geo);
    renderIndustries();
    refresh();
  }

  function valueOf(name) {
    const m = state.byName.get(name);
    if (!m) return null;
    return state.metric === "vacancies" ? m.vacancies : m.medianSalary;
  }

  function fmtValue(v) {
    if (v === null || v === undefined) return "нет данных";
    return state.metric === "vacancies" ? fmtNumber(v) + " вак." : fmtNumber(v) + " ₽";
  }

  function initMap(geo) {
    state.map = L.map("vc-map", {
      zoomControl: false,
      minZoom: 3,
    });
    L.control.zoom({ position: "bottomleft" }).addTo(state.map);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(state.map);

    state.geoLayer = L.geoJSON(geo, {
      style: () => ({ fillColor: NO_DATA, fillOpacity: 0.85, weight: 0.8, color: "#94a3b8" }),
      onEachFeature: (feature, layer) => {
        const name = feature.properties.QGIS_name;
        state.layers[name] = layer;
        layer.on({
          mouseover: (e) => e.target.setStyle({ weight: 2, color: "#111827" }),
          mouseout: (e) => e.target.setStyle(e.target._choroplethStyle || { fillColor: NO_DATA, weight: 0.8, color: "#94a3b8", fillOpacity: 0.85 }),
          click: () => onFeatureClick(name),
        });
      },
    }).addTo(state.map);

    state.map.invalidateSize();
    state.map.fitBounds([[42, 118], [72, 195]], { padding: [10, 10] });
  }

  // Классификация по логарифмической шкале (сглаживает выбросы: Владивосток ~6000 на фоне сёл).
  function computeBreaks() {
    const vals = state.data.municipalities
      .map((m) => (state.metric === "vacancies" ? m.vacancies : m.medianSalary))
      .filter((v) => v !== null && v !== undefined && v > 0)
      .sort((a, b) => a - b);
    if (!vals.length) return [];
    const n = COLORS.length;
    const raw = [];
    for (let i = 0; i <= n; i++) raw.push(vals[Math.min(vals.length - 1, Math.round((i / n) * (vals.length - 1)))]);
    const uniq = raw.filter((v, i) => i === 0 || v > raw[i - 1]);
    return uniq;
  }

  function colorFor(v) {
    if (v === null || v === undefined || v <= 0 || state.breaks.length < 2) return NO_DATA;
    const classes = state.breaks.length - 1;
    let k = classes - 1;
    for (let i = 0; i < classes; i++) {
      if (v <= state.breaks[i + 1]) { k = i; break; }
    }
    return COLORS[Math.round((k * (COLORS.length - 1)) / Math.max(classes - 1, 1))];
  }

  function refresh() {
    state.breaks = computeBreaks();
    state.geoLayer.eachLayer((layer) => {
      const name = layer.feature.properties.QGIS_name;
      const v = valueOf(name);
      const style = { fillColor: colorFor(v), fillOpacity: 0.85, weight: 0.8, color: "#94a3b8" };
      layer._choroplethStyle = style;
      layer.setStyle(style);
      layer.unbindTooltip();
      layer.bindTooltip(`<b>${name}</b><br>${fmtValue(v)}`, { className: "muni-tooltip", sticky: true });
    });
    renderLegend();
    if (state.selected) renderDetail(state.selected);
  }

  function renderLegend() {
    const classes = state.breaks.length - 1;
    const colors = Array.from({ length: Math.max(classes, 0) }, (_, i) =>
      COLORS[Math.round((i * (COLORS.length - 1)) / Math.max(classes - 1, 1))]
    );
    legendEl.innerHTML = legendHtml({
      title: state.metric === "vacancies" ? "Число вакансий, 2023" : "Медианная зарплата, ₽",
      colors,
      breaks: state.breaks,
      emptyText: "Нет данных",
    });
  }

  function renderSummary() {
    const t = state.data.totals;
    const items = [
      [fmtNumber(t.vacancies), "вакансий всего"],
      [t.municipalities, "муниципалитетов"],
      [t.industries, "индустрий КИ"],
      [fmtNumber(t.medianSalary) + " ₽", "медианная ЗП"],
    ];
    summaryGrid.innerHTML = items
      .map(([v, l]) => `<div class="vc-stat"><div class="vc-stat-v">${v}</div><div class="vc-stat-l">${l}</div></div>`)
      .join("");
  }

  function onFeatureClick(name) {
    state.selected = state.selected === name ? null : name;
    renderDetail(state.selected);
  }

  function renderDetail(name) {
    if (!name) { detailEl.classList.add("hidden"); return; }
    detailEl.classList.remove("hidden");
    detailName.textContent = name;
    const d = state.data.detail[name];
    if (!d) { detailBody.innerHTML = "<i>Нет данных</i>"; return; }

    const jobs = d.jobTitle
      .map((j) => {
        const sal = j.salary === null ? "—" : fmtNumber(j.salary) + " ₽";
        return `<div class="vc-row"><span class="vc-row-n">${j.title} <span class="vc-mut">· ${j.industry}</span></span><span class="vc-row-v">${fmtNumber(j.vacancies)} · ${sal}</span></div>`;
      })
      .join("");
    const emps = (d.employers || [])
      .map((e) => `<div class="vc-row"><span class="vc-row-n">${e.name}</span></div>`)
      .join("");

    detailBody.innerHTML = `
      <div class="vc-sub">Профессии</div>
      <div class="vc-rows">${jobs}</div>
      <div class="vc-sub">Крупнейший работодатель</div>
      <div class="vc-rows">${emps}</div>`;
  }

  function renderIndustries() {
    const rows = state.data.industries;
    state.industryChart = new Chart(el("vc-industries"), {
      type: "bar",
      data: {
        labels: rows.map((r) => truncate(r.label, 24)),
        datasets: [{ data: rows.map((r) => r.vacancies), backgroundColor: "#2c7fb8", borderRadius: 3 }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: (items) => rows[items[0].dataIndex].label,
              label: (c) => fmtNumber(c.raw) + " вакансий",
            },
          },
        },
        scales: {
          x: { grid: { color: "#eef1f5" }, ticks: { font: { size: 10 }, callback: (v) => fmtCompact(v) } },
          y: { grid: { display: false }, ticks: { font: { size: 10 }, autoSkip: false } },
        },
      },
    });
  }

  function wrap(s, max) {
    const words = String(s).split(" ");
    const lines = [];
    let cur = "";
    for (const w of words) {
      if ((cur + " " + w).trim().length > max && cur) { lines.push(cur); cur = w; }
      else cur = (cur + " " + w).trim();
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function truncate(s, max) {
    s = String(s);
    return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
  }

  function bindEvents() {
    document.querySelectorAll(".vc-metric").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".vc-metric").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.metric = btn.dataset.metric;
        refresh();
      });
    });
    detailClose.addEventListener("click", () => {
      state.selected = null;
      detailEl.classList.add("hidden");
    });
  }

  function onShow() {
    if (!state.map) return;
    state.map.invalidateSize();
    state.map.fitBounds([[42, 118], [72, 195]], { padding: [10, 10] });
  }

  return { init, onShow };
})();