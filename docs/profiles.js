const ProfilesView = (() => {
  "use strict";

  const COLORS = { HH: '#e03131', LH: '#f4a6b8', LL: '#1f6fa8', HL: '#8ec5e8' };
  const GREY = '#9aa3af';
  const FIGURES = {
    'Северобайкальск': {
      img: 'assets/severobaikalsk-ikt.png',
      alt: 'Северобайкальск: бетта-коэффициент креативных индустрий по ИКТ и средняя динамика ИКТ',
    },
    'Северо-Байкальский район': {
      img: 'assets/severobaikalsk-ikt.png',
      alt: 'Северо-Байкальский район: бетта-коэффициент креативных индустрий по ИКТ и средняя динамика ИКТ',
    },
    'Улан-Удэ': {
      img: 'assets/ulan-ude-profile.png',
      alt: 'Улан-Удэ: профиль креативной новой индустриализации',
    },
    'городской округ Улан-Удэ': {
      img: 'assets/ulan-ude-profile.png',
      alt: 'Городской округ Улан-Удэ: профиль креативной новой индустриализации',
    },
  };
  const SOURCE_MONO = `<a href="https://doi.org/10.51176/1997-9967-2026-3-104-120" target="_blank" rel="noopener">Antonova I.S. Creative New Industrialization and Economic Development of Single-Industry Towns in the Russian Far East. Economy: strategy and practice. 2026;21(3):104-120. https://doi.org/10.51176/1997-9967-2026-3-104-120</a>`;
  const SOURCE_MUNI = `Антонова И. С., Лещинская М.А. Доклад на тему: «Социально-экономические и пространственные факторы развития креативных индустрий в муниципалитетах Дальнего Востока» представлен на VI Российском экономическом конгрессе (Москва, 26-30 октября 2026 г.) на двух секциях:<br>• <a href="https://www.econorus.org/con2026/program.phtml?vid=section&amp;eid=1022" target="_blank" rel="noopener">Модернизация отраслей экономики российских регионов</a><br>• <a href="https://www.econorus.org/con2026/program.phtml?vid=section&amp;eid=1168" target="_blank" rel="noopener">Креативное развитие территорий</a>`;
  const fmt = n => n == null ? '—' : (Math.round(n * 1000) / 1000).toLocaleString('ru-RU');
  const fmtP = n => n == null ? '—' : (n < 0.001 ? '< 0,001' : n.toFixed(3).replace('.', ','));
  const pText = (n) => n == null ? 'p=—' : (n < 0.001 ? 'p < 0,001' : 'p=' + n.toFixed(3).replace('.', ','));
  const lagWord = (n) => { n = Math.abs(n); const a = n % 10, b = n % 100; return (a === 1 && b !== 11) ? 'год' : (a >= 2 && a <= 4 && (b < 12 || b > 14)) ? 'года' : 'лет'; };

  const el = (id) => document.getElementById(id);
  const VIEW_BOUNDS = L.latLngBounds([[42, 118], [72, 195]]);

  const st = {
    initialized: false,
    data: null,
    geo: null,
    boundary: null,
    points: null,
    map: null,
    markers: null,
    labels: null,
    muniLayer: null,
    baseLayer: null,
    boundaryLayer: null,
    dataset: 'mono',
    varKey: null,
    year: null,
  };

  function currentVars() {
    return st.dataset === 'mono' ? st.data.variables : st.data.municipal[st.dataset].variables;
  }

  function fillVars() {
    const vars = currentVars();
    const sel = el('pf-var-select');
    sel.innerHTML = '';
    Object.entries(vars).forEach(([k, v]) => {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = v.label;
      sel.appendChild(o);
    });
    sel.value = Object.keys(vars)[0];
    st.varKey = sel.value;
    fillYears();
  }

  function fillYears() {
    const v = currentVars()[st.varKey];
    const ySel = el('pf-year-select');
    ySel.innerHTML = '';
    v.years.forEach((y) => {
      const o = document.createElement('option');
      o.value = y;
      const d = v.byYear[y];
      o.textContent = y + (!d.lag && d.srcYear && String(d.srcYear) !== String(y) ? ` (данные за ${d.srcYear})` : '');
      ySel.appendChild(o);
    });
    ySel.value = v.years[v.years.length - 1];
    st.year = ySel.value;
  }

  function resetView(animate) {
    st.map.fitBounds(VIEW_BOUNDS, {
      paddingTopLeft: [10, 10],
      paddingBottomRight: [10, 100],
      animate: !!animate,
    });
  }

  function render() {
    if (st.markers) { st.map.removeLayer(st.markers); st.markers = null; }
    if (st.labels) { st.map.removeLayer(st.labels); st.labels = null; }
    if (st.muniLayer) { st.map.removeLayer(st.muniLayer); st.muniLayer = null; }

    const v = currentVars()[st.varKey];
    const d = v.byYear[st.year];

    st.labels = L.layerGroup().addTo(st.map);
    resetView(false);

    if (st.dataset === 'mono') renderMonocity(v, d);
    else renderMunicipal(v, d);
    renderSource();

    if (st.boundaryLayer) st.boundaryLayer.bringToFront();
  }

  function placeLabels(items) {
    const size = st.map.getSize();
    const mapRect = st.map.getContainer().getBoundingClientRect();
    const blockers = [];
    ['pf-controls', 'pf-legend', 'pf-info', 'pf-zoom'].forEach((id) => {
      const e = document.getElementById(id);
      if (!e) return;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) return;
      blockers.push({ x1: r.left - mapRect.left, y1: r.top - mapRect.top, x2: r.right - mapRect.left, y2: r.bottom - mapRect.top });
    });
    const charW = 7.3, lineH = 16, pad = 4;
    const placed = [];
    const overlap = (a, b) => !(a.x2 + pad < b.x1 || b.x2 + pad < a.x1 || a.y2 + pad < b.y1 || b.y2 + pad < a.y1);

    items.forEach((it) => {
      const p = st.map.latLngToContainerPoint(it.center);
      const w = Math.max(30, it.text.length * charW + 2), h = lineH;
      const candidates = [];
      const dists = [14, 28, 46, 68, 94, 124, 160];
      const angles = [0, -25, 25, -50, 50, -75, 75, 180, -155, 155, 90, -90, 110, -110];
      for (const d of dists) for (const a of angles) {
        const rad = a * Math.PI / 180;
        const cx = p.x + Math.cos(rad) * d, cy = p.y + Math.sin(rad) * d;
        const side = Math.cos(rad) >= 0 ? 'dir-r' : 'dir-l';
        const box = side === 'dir-r'
          ? { x1: cx + 10, y1: cy - h / 2, x2: cx + 10 + w, y2: cy + h / 2 }
          : { x1: cx - 10 - w, y1: cy - h / 2, x2: cx - 10, y2: cy + h / 2 };
        candidates.push({ cx, cy, side, box });
      }
      let chosen = null;
      for (const c of candidates) {
        const b = c.box;
        if (b.x1 < 4 || b.y1 < 4 || b.x2 > size.x - 4 || b.y2 > size.y - 4) continue;
        if (blockers.some((bl) => overlap(b, bl))) continue;
        if (placed.some((pl) => overlap(b, pl))) continue;
        chosen = c;
        break;
      }
      if (!chosen) {
        chosen = candidates.find((c) => {
          const b = c.box;
          return b.x1 >= 2 && b.y1 >= 2 && b.x2 <= size.x - 2 && b.y2 <= size.y - 2;
        }) || candidates[0];
      }
      placed.push(chosen.box);
      const lp = st.map.containerPointToLatLng([chosen.cx, chosen.cy]);
      L.polyline([[it.center.lat, it.center.lng], [lp.lat, lp.lng]], { color: it.color, weight: 1, opacity: 0.9 }).addTo(st.labels);
      L.marker(lp, {
        interactive: false,
        icon: L.divIcon({
          className: 'moran-label ' + chosen.side,
          html: `<span style="color:${it.color}">${it.text}</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(st.labels);
    });
  }

  function renderMonocity(v, d) {
    const g = d.global || {};
    const alpha = v.alpha ?? 0.05;
    const aStr = String(alpha).replace('.', ',');
    const cityData = {};
    d.cities.forEach((c) => { cityData[c.city] = c; });

    st.markers = L.layerGroup().addTo(st.map);
    const sigCities = [];
    st.points.forEach((p) => {
      const c = cityData[p.city];
      let fill = '#ffffff', radius = 6.5, stroke = '#6b7280', strokeWeight = 2;
      if (c) {
        const sig = c.p != null && c.p < alpha;
        fill = sig ? COLORS[c.q] : GREY;
        radius = sig ? 9 : 6;
        stroke = '#ffffff';
        strokeWeight = 2;
        if (sig) sigCities.push({ p, c });
      }
      const marker = L.circleMarker([p.lat, p.lng], {
        radius, fillColor: fill, color: stroke, weight: strokeWeight, fillOpacity: 1, opacity: 1,
      }).addTo(st.markers);
      marker.bindTooltip(
        `<b>${p.city}</b><br>${p.region}` +
        (c ? `<br>${c.q}, ${pText(c.p)}, ${v.short}=${fmt(c.value)}` : '<br>нет данных'),
        { sticky: true }
      );
      if (FIGURES[p.city]) marker.on('click', () => openFigure(p.city));
    });

    sigCities.sort((a, b) => b.p.lat - a.p.lat);
    placeLabels(sigCities.map(({ p, c }) => ({
      center: L.latLng(p.lat, p.lng), text: p.city, color: COLORS[c.q],
    })));

    el('pf-legend-ns-text').textContent = `p-value ≥ ${aStr}`;
    el('pf-info-title').textContent = 'Глобальный индекс Морана';
    el('pf-stats').innerHTML = `
      <div class="kpi-item"><div class="kpi-label">глобальный I</div><div class="kpi-value">${fmt(g.I)}</div></div>
      <div class="kpi-item"><div class="kpi-label">p-value глобального I</div><div class="kpi-value">${fmtP(g.p)}</div></div>
      <div class="kpi-item"><div class="kpi-label">городов в расчете</div><div class="kpi-value">${g.N ?? '—'}</div></div>
      <div class="kpi-item"><div class="kpi-label">значимых городов</div><div class="kpi-value">${sigCities.length}</div></div>`;
    el('pf-cluster-line').textContent =
      `Кластеры (все города): HH ${g.HH ?? '—'} · LH ${g.LH ?? '—'} · LL ${g.LL ?? '—'} · HL ${g.HL ?? '—'}`;

    renderSigList(sigCities
      .sort((a, b) => a.c.p - b.c.p)
      .map(({ p, c }) => ({
        name: p.city, color: COLORS[c.q],
        meta: `${p.region} · ${c.q}, ${pText(c.p)}, ${v.short}=${fmt(c.value)}`,
      })),
      `За этот год значимых кластеров (p &lt; ${aStr}) нет.`);

    el('pf-hint').textContent = (d.lag
      ? `Год данных: ${d.srcYear} · лаг ${d.lag} ${lagWord(d.lag)} (год переменной в модели — ${st.year})`
      : `Год: ${st.year}${d.srcYear ? ` · исходные данные: ${d.srcYear}` : ''}`) +
      (alpha !== 0.05 ? ` · значимость p < ${aStr}` : '');
  }

  function renderMunicipal(v, d) {
    const mset = st.data.municipal[st.dataset];
    el('pf-legend-ns-text').textContent = 'p-value ≥ 0,05';
    const rows = d.municipalities;
    const layers = {};

    st.muniLayer = L.geoJSON(st.geo, {
      style: (f) => {
        const r = rows[f.properties.QGIS_name];
        if (!r) return { fillOpacity: 0, opacity: 0, weight: 0 };
        if (r.q) return { fillColor: COLORS[r.q], fillOpacity: 0.92, color: '#ffffff', weight: 0.8 };
        return { fillColor: GREY, fillOpacity: 0.5, color: '#ffffff', weight: 0.6 };
      },
      onEachFeature: (f, layer) => {
        const name = f.properties.QGIS_name;
        const r = rows[name];
        if (!r) return;
        layers[name] = layer;
        layer.bindTooltip(
          `<b>${name}</b><br>${r.region}<br>${r.q || 'p > 0,05'}, ${pText(r.p)}, ${v.label}=${fmt(r.value)}`,
          { sticky: true }
        );
        if (FIGURES[name]) layer.on('click', () => openFigure(name));
      },
    }).addTo(st.map);

    const sig = Object.entries(rows).filter(([, r]) => r.q);
    const cnt = { HH: 0, LH: 0, LL: 0, HL: 0 };
    sig.forEach(([, r]) => { cnt[r.q] = (cnt[r.q] || 0) + 1; });

    const items = sig.map(([name, r]) => ({ name, r, c: layers[name] ? layers[name].getBounds().getCenter() : null }))
      .filter((x) => x.c).sort((a, b) => b.c.lat - a.c.lat);
    placeLabels(items.map(({ name, r, c }) => ({ center: c, text: name, color: COLORS[r.q] })));

    el('pf-info-title').textContent = mset.label;
    const g = d.global || null;
    if (g) {
      el('pf-stats').innerHTML = `
        <div class="kpi-item"><div class="kpi-label">глобальный I</div><div class="kpi-value">${fmt(g.I)}</div></div>
        <div class="kpi-item"><div class="kpi-label">p-value</div><div class="kpi-value">${fmtP(g.p)}</div></div>
        <div class="kpi-item"><div class="kpi-label">муниципалитетов в расчете</div><div class="kpi-value">${g.N ?? mset.n}</div></div>
        <div class="kpi-item"><div class="kpi-label">значимых</div><div class="kpi-value">${sig.length}</div></div>`;
      el('pf-cluster-line').textContent =
        `Кластеры: HH ${cnt.HH} · LH ${cnt.LH} · LL ${cnt.LL} · HL ${cnt.HL} · ${mset.matrixLabel}`;
    } else {
      el('pf-stats').innerHTML = `
        <div class="kpi-item"><div class="kpi-label">муниципалитетов в расчете</div><div class="kpi-value">${mset.n}</div></div>
        <div class="kpi-item"><div class="kpi-label">значимых</div><div class="kpi-value">${sig.length}</div></div>
        <div class="kpi-item"><div class="kpi-label">HH · LH</div><div class="kpi-value">${cnt.HH} · ${cnt.LH}</div></div>
        <div class="kpi-item"><div class="kpi-label">LL · HL</div><div class="kpi-value">${cnt.LL} · ${cnt.HL}</div></div>`;
      el('pf-cluster-line').textContent = `Матрица весов: ${mset.matrixLabel} · значимые — p < 0,05`;
    }

    renderSigList(sig
      .sort((a, b) => {
        const pa = a[1].p == null ? 9 : a[1].p, pb = b[1].p == null ? 9 : b[1].p;
        return pa - pb;
      })
      .map(([name, r]) => ({
        name, color: COLORS[r.q],
        meta: `${r.region} · ${r.q}, ${pText(r.p)}, ${v.label}=${fmt(r.value)}`,
      })),
      'За этот период значимых кластеров (p &lt; 0,05) нет.');

    el('pf-hint').textContent = `${mset.matrixLabel} · год ${st.year}`;
  }

  function openFigure(name) {
    const m = el('pf-figure-modal');
    const fig = FIGURES[name];
    if (!m || !fig) return;
    const t = el('pf-figure-title');
    if (t) t.textContent = name;
    const img = el('pf-figure-img');
    if (img) { img.src = fig.img; img.alt = fig.alt; }
    const cap = el('pf-figure-caption');
    if (cap) cap.textContent = 'Профиль креативной новой индустриализации';
    m.classList.remove('hidden');
    document.body.classList.add('modal-open');
    const btn = m.querySelector('.modal-close');
    if (btn) btn.focus();
  }

  function closeFigure() {
    const m = el('pf-figure-modal');
    if (!m || m.classList.contains('hidden')) return;
    m.classList.add('hidden');
    document.body.classList.remove('modal-open');
  }

  function renderSource() {
    const sEl = el('pf-source');
    if (!sEl) return;
    sEl.innerHTML = st.dataset === 'mono' ? SOURCE_MONO : SOURCE_MUNI;
  }

  function renderSigList(items, emptyText) {
    const listEl = el('pf-sig-list');
    if (!items.length) { listEl.innerHTML = `<div class="sig-empty">${emptyText}</div>`; return; }
    listEl.innerHTML = items.map((it) => `
      <div class="sig-item">
        <span class="dot" style="background:${it.color}"></span>
        <div><div class="nm">${it.name}</div>
        <div class="meta">${it.meta}</div></div>
      </div>`).join('');
  }

  async function init() {
    if (st.initialized) return;

    [st.data, st.geo, st.boundary] = await Promise.all([
      fetch('data/moran.json', { cache: 'no-cache' }).then((r) => r.json()).catch(() => null),
      fetch('data/geo.json', { cache: 'no-cache' }).then((r) => r.json()).catch(() => null),
      fetch('data/dv_boundary.json', { cache: 'no-cache' }).then((r) => r.json()).catch(() => null),
    ]);
    if (!st.data || !st.geo) throw new Error('Не удалось загрузить данные для вкладки «Профили»');
    st.points = st.data.points || [];

    const dsSel = el('pf-dataset-select');
    const addOpt = (sel, val, text) => { const o = document.createElement('option'); o.value = val; o.textContent = text; sel.appendChild(o); };
    addOpt(dsSel, 'mono', 'Моногорода');
    Object.entries(st.data.municipal).forEach(([k, m]) => addOpt(dsSel, k, m.label));
    dsSel.onchange = () => { st.dataset = dsSel.value; fillVars(); render(); };

    el('pf-var-select').onchange = () => { st.varKey = el('pf-var-select').value; fillYears(); render(); };
    el('pf-year-select').onchange = () => { st.year = el('pf-year-select').value; render(); };

    fillVars();

    st.map = L.map('pf-map', {
      zoomControl: false, attributionControl: false, scrollWheelZoom: true,
      zoomSnap: 0.25, minZoom: 2,
    });

    st.baseLayer = L.geoJSON(st.geo, {
      interactive: false,
      style: { fillColor: '#e7eef1', fillOpacity: 1, color: '#ffffff', weight: 1 },
    }).addTo(st.map);

    if (st.boundary) {
      st.boundaryLayer = L.geoJSON(st.boundary, {
        interactive: false,
        style: { color: '#0f3d47', weight: 1.5, fill: false },
      }).addTo(st.map);
    }

    el('pf-z-in').onclick = () => st.map.zoomIn();
    el('pf-z-out').onclick = () => st.map.zoomOut();
    el('pf-z-reset').onclick = () => resetView(true);

    const figModal = el('pf-figure-modal');
    if (figModal) {
      figModal.addEventListener('click', (e) => {
        if (e.target.closest('[data-figure-close]')) closeFigure();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !figModal.classList.contains('hidden')) closeFigure();
      });
    }

    render();
    st.initialized = true;
  }

  function onShow() {
    if (st.map) st.map.invalidateSize();
  }

  return { init, onShow };
})();