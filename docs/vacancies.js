const VacanciesView = (() => {
  "use strict";

  const { fmtNumber, fmtCompact, legendHtml } = DataStore;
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
  const legendEl = el("vc-legend");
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

  // ---- Классификация как на вкладке «Карта»: квантили, при длинном хвосте — по порядку величины ----
  function quantileUppers(pos, k) {
    const uppers = [];
    for (let i = 1; i <= k; i++) uppers.push(pos[Math.min(pos.length - 1, Math.ceil((i / k) * pos.length) - 1)]);
    return uppers;
  }

  function niceCeil(x) {
    const base = Math.pow(10, Math.floor(Math.log10(x)));
    const m = x / base;
    return base * (m <= 1.0000001 ? 1 : m <= 2.0000001 ? 2 : m <= 5.0000001 ? 5 : 10);
  }

  function geometricUppers(pos, k) {
    const min = pos[0];
    const max = pos[pos.length - 1];
    const uppers = [];
    for (let i = 1; i < k; i++) {
      const edge = niceCeil(min * Math.pow(max / min, i / k));
      if (edge < max) uppers.push(edge);
    }
    uppers.push(max);
    return uppers;
  }

  const unique = (arr) => arr.filter((v, i) => i === 0 || v > arr[i - 1]);
  const isNum = (v) => typeof v === "number" && isFinite(v);

  function classify(values) {
    const nums = values.filter(isNum).sort((a, b) => a - b);
    if (nums.length === 0 || nums[nums.length - 1] === 0) return { breaks: [], colors: [], color: () => NO_DATA };

    const hasZero = nums[0] === 0 && nums[nums.length - 1] > 0;
    const pos = hasZero ? nums.filter((v) => v > 0) : nums;
    const k = Math.min(hasZero ? COLORS.length - 1 : COLORS.length, new Set(pos).size);

    let uppers = unique(quantileUppers(pos, k));
    const tooFew = uppers.length < k;
    const longTail = uppers.length >= 2 && uppers[uppers.length - 1] / uppers[uppers.length - 2] > 10;
    if ((tooFew || longTail) && pos[0] > 0 && pos[pos.length - 1] / pos[0] > 10) {
      uppers = unique(geometricUppers(pos, k));
    }

    const breaks = hasZero ? [0, 0, ...uppers] : [pos[0], ...uppers];
    const n = breaks.length - 1;
    const colors = Array.from({ length: n }, (_, c) =>
      n === 1 ? COLORS[COLORS.length - 1] : COLORS[Math.round((c * (COLORS.length - 1)) / (n - 1))]
    );
    const offset = hasZero ? 1 : 0;
    const color = (v) => {
      if (!isNum(v)) return NO_DATA;
      if (hasZero && v === 0) return colors[0];
      const j = uppers.findIndex((u) => v <= u);
      return colors[offset + (j === -1 ? uppers.length - 1 : j)];
    };
    return { breaks, colors, color };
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
    const values = state.data.municipalities.map((m) => valueOf(m));
    const cls = classify(values);

    metricHint.textContent = state.metric === "vacancies" ? "Число вакансий за 2023" : "Медианная заработная плата, ₽";

    state.geoLayer = L.geoJSON(geo, {
      style: (f) => {
        const rec = state.byName[f.properties.QGIS_name];
        return { color: "#9aa7b5", weight: 0.6, fillColor: rec ? cls.color(valueOf(rec)) : "#e9edf2", fillOpacity: 0.85 };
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
    renderLegend(cls);
  }

  function renderLegend(cls) {
    const classes = cls.breaks.length - 1;
    const colors = Array.from({ length: Math.max(classes, 0) }, (_, i) =>
      classes <= 1 ? COLORS[COLORS.length - 1] : COLORS[Math.round((i * (COLORS.length - 1)) / Math.max(classes - 1, 1))]
    );
    legendEl.innerHTML = legendHtml({
      title: state.metric === "vacancies" ? "Число вакансий, 2023" : "Медианная зарплата, ₽",
      colors,
      breaks: cls.breaks,
      emptyText: "Нет данных",
    });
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
      const emp = j.employer ? `<div class="vc-row-emp">${j.employer}</div>` : "";
      left += `<div class="row"><span class="n">${j.title} <span style="color:#8a94a2">· ${j.industry}</span>${emp}</span><span class="v">${fmt(j.vacancies)} · ${money(j.salary)}</span></div>`;
    });
    left += "</div>";
    let right = '<div class="col">';
    if (d.employers && d.employers.length) {
      right += '<div class="row" style="font-weight:600"><span class="n">Крупнейшие работодатели</span></div>';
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
        datasets: [{ data: rows.map((r) => r.vacancies), backgroundColor: "#2c7fb8", borderRadius: 3, barPercentage: 0.8, categoryPercentage: 0.8 }],
      },
      options: {
        indexAxis: "y",
        maintainAspectRatio: false,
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
          x: { grid: { color: "#eef1f5" }, ticks: { font: { size: 12 }, padding: 6 } },
          y: {
            grid: { display: false },
            ticks: { font: { size: 12 }, autoSkip: false, padding: 8, callback: (val, idx) => wrapLabel(rows[idx] ? rows[idx].label : "", 22) },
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
        maintainAspectRatio: false,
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