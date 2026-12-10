const VacanciesView = (() => {
  "use strict";

  const { fmtNumber } = DataStore;
  const el = (id) => document.getElementById(id);

  // YlGnBu — та же шкала, что на вкладке «Карта»
  const COLORS = ["#ffffcc", "#c7e9b4", "#7fcdbb", "#41b6c4", "#2c7fb8", "#253494"];
  const NO_DATA = "#e5e7eb";

  const mapEl = el("vc-map");
  const detailEl = el("vc-detail");
  const detailTitle = el("vc-detail-title");
  const detailBody = el("vc-detail-body");
  const metricSeg = el("vc-metric-seg");
  const metricHint = el("vc-metric-hint");
  const legMin = el("vc-leg-min");
  const legMax = el("vc-leg-max");
  const legScale = el("vc-leg-scale");
  const statsEl = el("vc-stats");

  const state = {
    initialized: false,
    data: null,
    byName: {},
    map: null,
    geoLayer: null,
    metric: "vacancies", // "vacancies" | "salary"
  };

  const fmt = (n) => (n === null || n === undefined ? "—" : fmtNumber(n));
  const money = (n) => (n === null || n === undefined ? "—" : fmtNumber(n) + " ₽");

  function colorFor(v, min, max) {
    if (v === null || v === undefined) return NO_DATA;
    const lv = Math.log1p(v), lmin = Math.log1p(min), lmax = Math.log1p(max);
    const t = (lv - lmin) / (lmax - lmin || 1);
    const i = Math.min(COLORS.length - 1, Math.max(0, Math.floor(t * COLORS.length)));
    return COLORS[i];
  }

  async function init() {
    if (state.initialized) return;
    state.initialized = true;

    const [geo, vac] = await Promise.all([DataStore.loadGeo(), DataStore.loadJson("vacancies.json")]);
    state.data = vac;
    vac.municipalities.forEach((m) => { state.byName[m.name] = m; });

    // сводка
    const t = vac.totals;
    statsEl.innerHTML = `
      <div class="vc-stat"><div class="v">${fmt(t.vacancies)}</div><div class="l">вакансий всего</div></div>
      <div class="vc-stat"><div class="v">${t.municipalities}</div><div class="l">муниципалитетов</div></div>
      <div class="vc-stat"><div class="v">${t.industries}</div><div class="l">индустрий КИ</div></div>
      <div class="vc-stat"><div class="v">${money(t.medianSalary)}</div><div class="l">медианная ЗП</div></div>`;

    // карта
    state.map = L.map("vc-map", { scrollWheelZoom: true, attributionControl: true });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      opacity: 0.4,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(state.map);

    drawChoropleth(geo);
    drawIndustries(vac.industries);
    drawCities(vac.cities.slice(0, 12));

    metricSeg.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        metricSeg.querySelectorAll("button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.metric = b.dataset.metric;
        drawChoropleth(geo);
      });
    });
  }

  function valueOf(rec) {
    if (!rec) return null;
    return state.metric === "vacancies" ? rec.vacancies : rec.medianSalary;
  }

  function drawChoropleth(geo) {
    if (state.geoLayer) state.map.removeLayer(state.geoLayer);
    const vals = state.data.municipalities
      .map((m) => valueOf(m))
      .filter((v) => v !== null && v !== undefined);
    const min = Math.min(...vals), max = Math.max(...vals);

    legMin.textContent = state.metric === "vacancies" ? fmt(min) : money(min);
    legMax.textContent = state.metric === "vacancies" ? fmt(max) : money(max);
    legScale.style.background = `linear-gradient(90deg, ${COLORS.join(",")})`;
    metricHint.textContent = state.metric === "vacancies" ? "Число вакансий за 2023" : "Медианная заработная плата, ₽";

    state.geoLayer = L.geoJSON(geo, {
      style: (f) => {
        const rec = state.byName[f.properties.QGIS_name];
        return { color: "#9aa7b5", weight: 0.6, fillColor: rec ? colorFor(valueOf(rec), min, max) : "#e9edf2", fillOpacity: 0.85 };
      },
      onEachFeature: (f, layer) => {
        const rec = state.byName[f.properties.QGIS_name];
        const lbl = state.metric === "vacancies" ? fmt(rec && rec.vacancies) : money(rec && rec.medianSalary);
        layer.bindTooltip(`${f.properties.QGIS_name}<br><b>${lbl}</b>`, { sticky: true });
        layer.on("click", () => showDetail(f.properties.QGIS_name));
      },
    }).addTo(state.map);
    state.map.invalidateSize();
    state.map.fitBounds(state.geoLayer.getBounds(), { padding: [10, 10] });
  }

  function showDetail(name) {
    const d = state.data.detail[name];
    detailTitle.textContent = name;
    if (!d) {
      detailBody.innerHTML = "<i>Нет данных</i>";
      detailEl.classList.add("active");
      return;
    }
    let left = '<div class="col"><div class="row" style="font-weight:600"><span class="n">Профессия</span><span class="v">вак. / ЗП</span></div>';
    d.jobTitle.forEach((j) => {
      left += `<div class="row"><span class="n">${j.title} <span style="color:#8a94a2">· ${j.industry}</span></span><span class="v">${fmt(j.vacancies)} · ${money(j.salary)}</span></div>`;
    });
    left += "</div>";
    let right = '<div class="col">';
    if (d.employers && d.employers.length) {
      right += '<div class="row" style="font-weight:600"><span class="n">Крупнейший работодатель</span></div>';
      d.employers.forEach((e) => {
        right += `<div class="row"><span class="n">${e.name}</span></div>`;
      });
    }
    right += "</div>";
    detailBody.innerHTML = left + right;
    detailEl.classList.add("active");
  }

  function wrapLabel(s, max) {
    const words = String(s).split(" ");
    const lines = [];
    let cur = "";
    words.forEach((w) => {
      if ((cur + " " + w).trim().length > max && cur) { lines.push(cur); cur = w; }
      else cur = (cur + " " + w).trim();
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function drawIndustries(rows) {
    new Chart(el("vc-ind-chart"), {
      type: "bar",
      data: {
        labels: rows.map((r) => r.label),
        datasets: [{ data: rows.map((r) => r.vacancies), backgroundColor: "#2c7fb8", borderRadius: 3 }],
      },
      options: {
        indexAxis: "y",
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (c) => fmt(c.raw) + " вакансий",
              title: (items) => { const l = items[0].label; return Array.isArray(l) ? l.join(" ") : l; },
            },
          },
        },
        scales: {
          x: { grid: { color: "#eef1f5" }, ticks: { font: { size: 10 } } },
          y: {
            grid: { display: false },
            ticks: { font: { size: 10 }, autoSkip: false, callback: (val, idx) => wrapLabel(rows[idx] ? rows[idx].label : "", 15) },
          },
        },
      },
    });
  }

  function drawCities(rows) {
    new Chart(el("vc-city-chart"), {
      type: "bar",
      data: {
        labels: rows.map((r) => r.name),
        datasets: [{ data: rows.map((r) => r.vacancies), backgroundColor: "#2c7fb8", borderRadius: 3 }],
      },
      options: {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => fmt(c.raw) + " вакансий" } } },
        scales: {
          x: { ticks: { font: { size: 10 }, maxRotation: 55, minRotation: 35 }, grid: { display: false } },
          y: { grid: { color: "#eef1f5" } },
        },
      },
    });
  }

  function onShow() {
    if (state.map) state.map.invalidateSize();
  }

  return { init, onShow };
})();