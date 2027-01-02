/* ==========================================================================
   KANNEM FHA ASSUMPTION RADAR — FRONTEND CONTROLLER
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const CURRENT_HOME = {
    address: '10134 Willow Grove Ct, Orlando, FL 32825',
    lat: 28.518082,
    lng: -81.238343
  };
  const VIEW_MODE_KEY = 'fha_hunter_view_mode_v1';

  let state = {
    properties: [],
    criteria: {},
    activePropId: null,
    selectedMapId: null,
    viewMode: (localStorage.getItem(VIEW_MODE_KEY) || 'split'),
    interestedOnly: false,
    new72Only: false,
    allAreas: [],
    selectedAreas: new Set(),
    areasInitialized: false,
    draftComps: []
  };

  let map = null;
  let homeMarker = null;
  const mapMarkers = new Map();
  let lastFilteredList = [];

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => '$' + Math.round(Number(n || 0)).toLocaleString('en-US');
  const signedMoney = (n) => {
    const v = Math.round(Number(n || 0));
    return (v >= 0 ? '+' : '-') + '$' + Math.abs(v).toLocaleString('en-US');
  };
  const safeUrl = (u) => /^https?:\/\//i.test(u || '') ? u : '#';
  const hasValidCoord = (p) => typeof p?.lat === 'number' && typeof p?.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng);
  const isPassed = (p) => String(p?.status || '').trim().toLowerCase() === 'passed';
  const isAddedWithin72h = (p) => {
    const raw = p?.addedAt || p?.lastChecked;
    if (!raw) return false;
    const ts = Date.parse(raw.length === 10 ? `${raw}T12:00:00Z` : raw);
    return Number.isFinite(ts) && (Date.now() - ts) <= 72 * 60 * 60 * 1000;
  };

  function haversineMiles(lat1, lng1, lat2, lng2) {
    const R = 3958.8;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ---------------- INIT ----------------
  initMap();
  applyViewMode(state.viewMode, false);
  initEventListeners();
  loadProperties();

  async function loadProperties() {
    try {
      const res = await fetch('/api/properties');
      const data = await res.json();
      state.properties = data.properties || [];
      state.criteria = data.criteria || {};
      syncAreaCheckboxes();
      renderDashboard();
      if (state.activePropId) {
        const updated = state.properties.find(p => p.id === state.activePropId);
        if (updated) renderDetailModal(updated);
      }
    } catch (err) {
      console.error('Failed to load properties:', err);
    }
  }

  // ---------------- MULTI-SELECT TARGET AREAS ----------------
  const DEFAULT_TARGET_AREAS = [
    'Alafaya', 'Altamonte Springs', 'Belle Isle', 'Casselberry', 'Clermont',
    'Conway', 'Conway / Lee Vista', 'East Orlando / UCF', 'Hunters Creek',
    'Lake Mary', 'Lake Nona', 'Longwood', 'Maitland', 'Minneola', 'Ocoee',
    'Oviedo', 'Sanford', 'Windermere', 'Winter Garden', 'Winter Haven',
    'Winter Park', 'Winter Springs'
  ];

  function syncAreaCheckboxes() {
    const counts = {};
    const areaSet = new Set(DEFAULT_TARGET_AREAS);
    for (const p of state.properties) {
      if (isPassed(p)) continue;
      const a = (p.area || p.city || '').trim();
      if (!a) continue;
      areaSet.add(a);
      counts[a] = (counts[a] || 0) + 1;
    }
    const sorted = [...areaSet].sort((a, b) => a.localeCompare(b));
    if (!state.areasInitialized) {
      state.selectedAreas = new Set(sorted);
      state.areasInitialized = true;
    } else {
      // Auto-check any newly discovered area if all previous areas were checked
      const allPrevChecked = state.allAreas.length > 0 && state.allAreas.every(a => state.selectedAreas.has(a));
      for (const a of sorted) {
        if (!state.allAreas.includes(a) && allPrevChecked) state.selectedAreas.add(a);
      }
    }
    state.allAreas = sorted;
    renderAreaCheckboxList(counts);
    updateAreaDropdownLabel();
  }

  function renderAreaCheckboxList(counts = {}) {
    const listEl = $('area-checkbox-list');
    if (!listEl) return;
    listEl.innerHTML = state.allAreas.map(area => {
      const checked = state.selectedAreas.has(area);
      const cnt = counts[area] || 0;
      return `
        <label class="area-check-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" value="${esc(area)}" ${checked ? 'checked' : ''}>
          <span class="area-check-box"><i class="fa-solid fa-check"></i></span>
          <span class="area-check-name">${esc(area)}</span>
          ${cnt > 0 ? `<span class="area-check-count">${cnt}</span>` : ''}
        </label>
      `;
    }).join('');

    listEl.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) state.selectedAreas.add(cb.value);
        else state.selectedAreas.delete(cb.value);
        cb.closest('.area-check-item')?.classList.toggle('is-checked', cb.checked);
        updateAreaDropdownLabel();
        renderDashboard();
      });
    });
  }

  function updateAreaDropdownLabel() {
    const lbl = $('area-dropdown-label');
    if (!lbl) return;
    const total = state.allAreas.length;
    const sel = [...state.selectedAreas];
    if (total === 0 || sel.length === total) {
      lbl.textContent = 'Target Areas (All)';
    } else if (sel.length === 0) {
      lbl.textContent = 'No Areas Checked';
    } else if (sel.length === 1) {
      lbl.textContent = sel[0];
    } else if (sel.length === 2) {
      lbl.textContent = `${sel[0]}, ${sel[1]}`;
    } else {
      lbl.textContent = `${sel.length} Target Areas`;
    }
  }

  function setAllAreas(checked) {
    state.selectedAreas = checked ? new Set(state.allAreas) : new Set();
    $('area-checkbox-list')?.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.checked = checked;
      cb.closest('.area-check-item')?.classList.toggle('is-checked', checked);
    });
    updateAreaDropdownLabel();
    renderDashboard();
  }

  // ---------------- FILTERING & SORTING ----------------
  function getFilteredProperties() {
    const batch = $('filter-batch')?.value || 'ALL';
    const fhaFilter = $('filter-fha-status')?.value || 'ALL';
    const type = $('filter-type').value;
    const era = $('filter-era')?.value || 'ALL';
    const maxMonthly = Number($('filter-max-monthly').value);
    const maxGap = Number($('filter-max-gap').value);
    const gapBasis = $('filter-gap-basis').value; // 'fmv' or 'ask'
    const minDom = Number($('filter-min-dom').value);
    const sort = $('filter-sort').value;
    const q = ($('header-search-input')?.value || $('search-input')?.value || '').trim().toLowerCase();

    let list = state.properties.filter(p => {
      const c = p.computed;
      const pBatch = p.batch === 'Round 3 Snipes' ? 'Snipe List' : (p.batch || 'Snipe List');
      const isBroad = pBatch === 'Broad Net';
      // Core criteria enforcement (strictly FHA only, NO short sales; Broad Net allows wider beds/sqft/HOA)
      if (p.isShortSale) return false;
      const passed = isPassed(p);
      if (batch === 'PASSED' && !state.interestedOnly) {
        if (!passed) return false;
      } else {
        if (passed) return false;
      }
      if (isBroad) {
        if (p.beds < 2 || p.beds > 4) return false;
        if (p.baths < 2 || p.baths > 4) return false;
        if (p.sqft < 1200 || p.sqft > 2500) return false;
        if ((p.hoaMonthly || 0) > 450) return false;
      } else {
        if (p.beds < 2 || p.beds > 3) return false;
        if (p.baths < 2 || p.baths > 3) return false;
        if (p.sqft < 1500 || p.sqft > 2100) return false;
        if ((p.hoaMonthly || 0) > 350) return false;
      }
      if (!String(p.loanType || 'FHA').toUpperCase().includes('FHA')) return false;

      // Interactive controls
      if (state.new72Only && !isAddedWithin72h(p)) return false;
      if (state.interestedOnly) {
        if (!p.interested) return false;
      } else if (!state.new72Only && !q) {
        if (batch !== 'ALL' && batch !== 'PASSED' && pBatch !== batch) return false;
      }
      const propArea = (p.area || p.city || '').trim();
      if (state.areasInitialized && !state.selectedAreas.has(propArea)) return false;
      const stLower = String(p.fhaStatus || '').toLowerCase();
      if (fhaFilter === 'confirmed_mls' && !stLower.includes('confirmed fha assumable')) return false;
      if (fhaFilter === 'verified' && !stLower.includes('confirmed fha assumable') && !stLower.includes('verified')) return false;
      if (fhaFilter === 'ume_index' && !p.umeUrl && !stLower.includes('ume') && !stLower.includes('loan index')) return false;
      if (type !== 'ALL' && p.propertyType !== type) return false;
      if (era === 'covid' && !c.isPrimeCovidEra) return false;
      if (era === 'target35' && c.interestRate > 4.05) return false;
      if (era === 'lowrate' && c.interestRate > 5.30) return false;
      if (c.estimatedMonthlyCost > maxMonthly) return false;

      const gap = gapBasis === 'ask' ? c.equityGapAtAsk : c.equityGapAtFMV;
      if (gap > maxGap) return false;
      if ((p.dom || 0) < minDom) return false;

      if (q) {
        const hay = `${p.address} ${p.city} ${p.area} ${p.zip} ${p.county} ${p.apn} ${p.ownerName} ${p.realtorName} ${p.mlsId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sort === 'verified_first') {
        const rank = x => {
          const s = String(x.fhaStatus || '').toLowerCase();
          if (s.includes('confirmed fha assumable')) return 0;
          if (s.includes('verified')) return 1;
          return 2;
        };
        const ra = rank(a), rb = rank(b);
        if (ra !== rb) return ra - rb;
        return (a.computed.equityGapAtFMV - b.computed.equityGapAtFMV) || (a.computed.interestRate - b.computed.interestRate);
      }
      if (sort === 'monthly_asc') return a.computed.estimatedMonthlyCost - b.computed.estimatedMonthlyCost;
      if (sort === 'rate_asc') return a.computed.interestRate - b.computed.interestRate;
      if (sort === 'dom_desc') return (b.dom || 0) - (a.dom || 0);
      if (sort === 'overpriced') return b.computed.askVsFmv - a.computed.askVsFmv;
      // default: best_deal (smallest FMV gap, then lowest monthly)
      return (a.computed.equityGapAtFMV - b.computed.equityGapAtFMV) || (a.computed.estimatedMonthlyCost - b.computed.estimatedMonthlyCost);
    });

    return list;
  }

  // ---------------- INTERACTIVE PIN MAP (GARAGE SALE SLEUTH STYLE) ----------------
  function initMap() {
    if (typeof L === 'undefined' || !$('fha-map')) return;
    map = L.map('fha-map', {
      zoomControl: false,
      attributionControl: true
    }).setView([CURRENT_HOME.lat, CURRENT_HOME.lng], 10);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    const homeIcon = L.divIcon({
      className: 'home-pin-wrapper',
      html: `
        <svg width="34" height="38" viewBox="0 0 34 38" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M17 36C17 36 31 24.4 31 14.5C31 6.77 24.73 1 17 1C9.27 1 3 6.77 3 14.5C3 24.4 17 36 17 36Z" fill="#0b1224" stroke="#38bdf8" stroke-width="2.2"/>
          <path d="M10.5 15.2L17 9.8L23.5 15.2V22H19.3V17.5H14.7V22H10.5V15.2Z" fill="#38bdf8"/>
        </svg>
      `,
      iconSize: [34, 38],
      iconAnchor: [17, 36]
    });

    homeMarker = L.marker([CURRENT_HOME.lat, CURRENT_HOME.lng], {
      icon: homeIcon,
      zIndexOffset: 900
    })
      .addTo(map)
      .bindTooltip(`Current Home: ${CURRENT_HOME.address}`, {
        direction: 'top',
        offset: [0, -32],
        className: 'fha-map-tooltip'
      });
  }

  function createPropertyPinIcon(p, isSelected) {
    const stLower = String(p.fhaStatus || '').toLowerCase();
    const isConfirmedMls = stLower.includes('confirmed fha assumable');
    const pBatch = p.batch === 'Round 3 Snipes' ? 'Snipe List' : (p.batch || 'Snipe List');
    const cls = ['fha-pin-dot'];
    let size = 14;
    if (isConfirmedMls) {
      cls.push('pin-verified');
      size = 17;
    } else if (pBatch === 'Snipe List') {
      cls.push('pin-snipe');
      size = 14;
    } else if (pBatch === 'Broad Net') {
      cls.push('pin-broad');
      size = 13;
    } else {
      cls.push('pin-fav');
      size = 13;
    }
    if (p.interested) cls.push('is-hearted');
    if (isSelected) cls.push('is-selected');
    return L.divIcon({
      className: '',
      html: `<div class="${cls.join(' ')}"></div>`,
      iconSize: [size, size],
      iconAnchor: [Math.round(size / 2), Math.round(size / 2)]
    });
  }

  function getPinZIndex(p, isSelected) {
    if (isSelected) return 850;
    const stLower = String(p.fhaStatus || '').toLowerCase();
    if (stLower.includes('confirmed fha assumable')) return 720;
    if (p.interested) return 650;
    const pBatch = p.batch === 'Round 3 Snipes' ? 'Snipe List' : (p.batch || 'Snipe List');
    if (pBatch === 'Snipe List') return 500;
    return 300;
  }

  function renderMapPins(list, gapBasis, autoFit = true) {
    if (!map) return;
    for (const m of mapMarkers.values()) map.removeLayer(m);
    mapMarkers.clear();

    // Never plot "Passed" homes on the map
    const mappable = list.filter(p => hasValidCoord(p) && !isPassed(p));
    const pinCountEl = $('map-pin-count');
    if (pinCountEl) {
      pinCountEl.innerHTML = `<i class="fa-solid fa-location-dot"></i> ${mappable.length} ${mappable.length === 1 ? 'Home' : 'Homes'} Pinned`;
    }

    // If selected pin is no longer in filtered list, close preview card
    if (state.selectedMapId && !mappable.some(p => p.id === state.selectedMapId)) {
      closeMapDetailCard();
    }

    for (const p of mappable) {
      const c = p.computed;
      const gapVal = gapBasis === 'ask' ? c.equityGapAtAsk : c.equityGapAtFMV;
      const isSelected = state.selectedMapId === p.id;
      const isConfirmedMls = String(p.fhaStatus || '').toLowerCase().includes('confirmed fha assumable');
      const marker = L.marker([p.lat, p.lng], {
        icon: createPropertyPinIcon(p, isSelected),
        zIndexOffset: getPinZIndex(p, isSelected)
      }).addTo(map);

      const badgeTxt = isConfirmedMls ? '✓ Verified · ' : '';
      const tipHtml = `${badgeTxt}${esc(p.address)} · ${money(p.askingPrice)} · ${money(c.estimatedMonthlyCost)}/mo · ${c.interestRate.toFixed(2)}% · Gap ${gapVal === 0 ? '$0' : money(gapVal)}`;
      marker.bindTooltip(tipHtml, {
        direction: 'top',
        offset: [0, -10],
        className: 'fha-map-tooltip'
      });

      marker.on('click', () => openMapDetailCard(p.id, gapBasis));
      mapMarkers.set(p.id, marker);
    }

    if (autoFit && mappable.length > 0 && state.viewMode !== 'grid') {
      fitMapToPins(mappable);
    }

    renderMapSidebar(mappable, gapBasis);

    if (state.selectedMapId) {
      const selProp = state.properties.find(x => x.id === state.selectedMapId);
      if (selProp) populateMapDetailCard(selProp, gapBasis);
    }
  }

  function fitMapToPins(mappable = null) {
    if (!map) return;
    const pts = (mappable || lastFilteredList.filter(hasValidCoord)).map(p => [p.lat, p.lng]);
    if (pts.length === 0) {
      map.setView([CURRENT_HOME.lat, CURRENT_HOME.lng], 10);
      return;
    }
    if (pts.length === 1) {
      map.setView(pts[0], 13, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(pts);
    map.fitBounds(bounds, { padding: [46, 46], maxZoom: 13 });
  }

  function updateSingleMarkerStyle(propId) {
    const marker = mapMarkers.get(propId);
    const prop = state.properties.find(x => x.id === propId);
    if (!marker || !prop) return;
    const isSelected = state.selectedMapId === propId;
    marker.setIcon(createPropertyPinIcon(prop, isSelected));
    marker.setZIndexOffset(getPinZIndex(prop, isSelected));
  }

  function populateMapDetailCard(p, gapBasis = $('filter-gap-basis')?.value || 'fmv') {
    const c = p.computed;
    const stLower = String(p.fhaStatus || '').toLowerCase();
    const isConfirmedMls = stLower.includes('confirmed fha assumable');
    const pBatch = p.batch === 'Round 3 Snipes' ? 'Snipe List' : (p.batch || 'Snipe List');
    const gapVal = gapBasis === 'ask' ? c.equityGapAtAsk : c.equityGapAtFMV;
    const monthlyClass = c.estimatedMonthlyCost <= 2800 ? 'text-green' : (c.estimatedMonthlyCost <= 3300 ? 'text-teal' : 'text-amber');
    const gapClass = gapVal <= 15000 ? 'text-green' : (gapVal <= 35000 ? 'text-teal' : 'text-amber');

    const img = $('map-detail-img');
    img.src = p.photoUrl || 'https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=900&q=80';
    img.onerror = () => { img.src = 'https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=900&q=80'; };

    $('map-detail-badges').innerHTML = `
      ${isConfirmedMls ? '<span class="badge badge-confirmed-fha"><i class="fa-solid fa-circle-check"></i> Verified FHA</span>' : ''}
      <span class="badge ${pBatch === 'Snipe List' ? 'badge-teal' : (pBatch === 'Broad Net' ? 'badge-blue' : 'badge-dark')}">${esc(pBatch)}</span>
      <span class="badge ${p.dom >= 75 ? 'badge-amber' : 'badge-green'}">${p.dom} DOM</span>
    `;

    $('map-detail-address').textContent = p.address;
    $('map-detail-verified').classList.toggle('hidden', !isConfirmedMls);
    $('map-detail-sub').textContent = `${p.city}, FL ${p.zip} • ${p.beds} bd / ${p.baths} ba • ${Number(p.sqft).toLocaleString()} SF`;

    const heartBtn = $('btn-map-detail-heart');
    heartBtn.classList.toggle('is-interested', Boolean(p.interested));
    heartBtn.innerHTML = `<i class="${p.interested ? 'fa-solid' : 'fa-regular'} fa-heart"></i>`;

    $('map-detail-ask').textContent = money(p.askingPrice);
    const mEl = $('map-detail-monthly');
    mEl.textContent = `${money(c.estimatedMonthlyCost)}/mo`;
    mEl.className = `mdm-val ${monthlyClass}`;
    $('map-detail-rate').textContent = `${c.interestRate.toFixed(2)}%`;
    const gEl = $('map-detail-gap');
    gEl.textContent = gapVal === 0 ? '$0' : money(gapVal);
    gEl.className = `mdm-val ${gapClass}`;

    const distMi = hasValidCoord(p) ? haversineMiles(CURRENT_HOME.lat, CURRENT_HOME.lng, p.lat, p.lng).toFixed(1) : null;
    const hoaTxt = p.hoaMonthly > 0 ? `HOA ${money(p.hoaMonthly)}/mo` : 'No HOA';
    $('map-detail-meta').innerHTML = `
      <span><i class="fa-solid fa-house text-teal"></i> ${esc(p.propertyType)}</span>
      <span>• ${esc(hoaTxt)}</span>
      ${distMi ? `<span>• <strong class="mono">${distMi} mi</strong> from Home</span>` : ''}
    `;

    $('btn-map-detail-gmaps').href = hasValidCoord(p)
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.address}, ${p.city}, FL ${p.zip}`)}`
      : '#';
  }

  function openMapDetailCard(propId, gapBasis = $('filter-gap-basis')?.value || 'fmv', zoomIn = false) {
    const prevId = state.selectedMapId;
    state.selectedMapId = propId;
    if (prevId && prevId !== propId) updateSingleMarkerStyle(prevId);
    updateSingleMarkerStyle(propId);

    const prop = state.properties.find(x => x.id === propId);
    if (!prop) return;

    populateMapDetailCard(prop, gapBasis);
    $('map-detail-card')?.classList.remove('hidden');

    if (map && hasValidCoord(prop)) {
      if (zoomIn) {
        map.setView([prop.lat, prop.lng], Math.max(map.getZoom(), 13), { animate: true });
      } else {
        map.panTo([prop.lat, prop.lng], { animate: true });
      }
    }

    document.querySelectorAll('.map-sidebar-item').forEach(el => {
      el.classList.toggle('is-selected', el.dataset.id === propId);
    });
  }

  function closeMapDetailCard() {
    const prevId = state.selectedMapId;
    state.selectedMapId = null;
    if (prevId) updateSingleMarkerStyle(prevId);
    $('map-detail-card')?.classList.add('hidden');
    document.querySelectorAll('.map-sidebar-item.is-selected').forEach(el => el.classList.remove('is-selected'));
  }

  function renderMapSidebar(mappable, gapBasis) {
    const listEl = $('map-sidebar-list');
    if (!listEl) return;
    const countEl = $('map-sidebar-count');
    const heartNumEl = $('sidebar-hearted-num');
    const heartToggleBtn = $('btn-sidebar-hearted-toggle');
    if (countEl) countEl.textContent = mappable.length;
    if (heartNumEl) heartNumEl.textContent = state.properties.filter(p => p.interested && !isPassed(p)).length;
    if (heartToggleBtn) heartToggleBtn.classList.toggle('active', state.interestedOnly);

    if (mappable.length === 0) {
      listEl.innerHTML = `<div class="empty-state" style="padding:1.5rem 1rem;"><p style="margin:0;">No pinned homes match your active filters.</p></div>`;
      return;
    }

    listEl.innerHTML = mappable.map(p => {
      const c = p.computed;
      const gapVal = gapBasis === 'ask' ? c.equityGapAtAsk : c.equityGapAtFMV;
      const isConfirmedMls = String(p.fhaStatus || '').toLowerCase().includes('confirmed fha assumable');
      return `
        <div class="map-sidebar-item ${state.selectedMapId === p.id ? 'is-selected' : ''}" data-id="${esc(p.id)}">
          <img class="map-sidebar-thumb" src="${esc(p.photoUrl)}" alt="" loading="lazy"
               onerror="this.src='https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=400&q=70'">
          <div class="map-sidebar-main">
            <div class="map-sidebar-addr">
              ${isConfirmedMls ? '<i class="fa-solid fa-circle-check" style="color:#22c55e;margin-right:3px;" title="Verified FHA Assumable"></i>' : ''}
              ${p.interested ? '<i class="fa-solid fa-heart" style="color:#ff4d6d;margin-right:3px;" title="Hearted"></i>' : ''}
              ${esc(p.address)}
            </div>
            <div class="map-sidebar-city">${esc(p.city)}, FL ${esc(p.zip)} • ${p.beds}bd/${p.baths}ba • ${p.dom} DOM</div>
            <div class="map-sidebar-stats">${money(p.askingPrice)} · ${money(c.estimatedMonthlyCost)}/mo · ${c.interestRate.toFixed(2)}% · Gap ${gapVal === 0 ? '$0' : money(gapVal)}</div>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.map-sidebar-item').forEach(item => {
      item.addEventListener('click', () => openMapDetailCard(item.dataset.id, gapBasis, true));
    });
  }

  function applyViewMode(mode, shouldFit = true) {
    const valid = ['split', 'map', 'grid'].includes(mode) ? mode : 'split';
    state.viewMode = valid;
    try { localStorage.setItem(VIEW_MODE_KEY, valid); } catch {}
    document.body.classList.remove('view-mode-split', 'view-mode-map', 'view-mode-grid');
    document.body.classList.add(`view-mode-${valid}`);
    document.querySelectorAll('.view-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === valid);
    });
    if (map && valid !== 'grid') {
      requestAnimationFrame(() => {
        map.invalidateSize();
        if (shouldFit) fitMapToPins();
      });
    }
  }

  function jumpToPropertyOnMap(propId) {
    if (state.viewMode === 'grid') applyViewMode('split', false);
    $('map-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      map?.invalidateSize();
      openMapDetailCard(propId, $('filter-gap-basis')?.value || 'fmv', true);
    }, 180);
  }

  // ---------------- RENDER DASHBOARD ----------------
  function renderDashboard(options = {}) {
    const autoFitMap = options.autoFitMap !== false;
    const list = getFilteredProperties();
    lastFilteredList = list;
    const gapBasis = $('filter-gap-basis').value;

    // Update Interactive Map Pins & Sidebar
    renderMapPins(list, gapBasis, autoFitMap);

    // Update Interested & New (72h) pill counts & active states (exclude Passed)
    const activeTotal = state.properties.filter(p => !isPassed(p)).length;
    const passedTotal = state.properties.length - activeTotal;
    const interestedTotal = state.properties.filter(p => p.interested && !isPassed(p)).length;
    const new72Total = state.properties.filter(p => !isPassed(p) && isAddedWithin72h(p)).length;
    const intCountEl = $('interested-count');
    const intBtnEl = $('btn-interested-filter');
    if (intCountEl) intCountEl.textContent = interestedTotal;
    if (intBtnEl) intBtnEl.classList.toggle('active', state.interestedOnly);
    const new72CountEl = $('new72-count');
    const new72BtnEl = $('btn-new72-filter');
    if (new72CountEl) new72CountEl.textContent = new72Total;
    if (new72BtnEl) new72BtnEl.classList.toggle('active', state.new72Only);

    // KPI Strip
    $('kpi-count').textContent = list.length;
    $('kpi-total-sub').textContent = state.new72Only
      ? `added within the past 72 hours (${new72Total} total new)`
      : (state.interestedOnly
          ? `in your Interested List (${interestedTotal} saved)`
          : ($('filter-batch')?.value === 'PASSED'
              ? `passed (hidden from map & future scans)`
              : `of ${activeTotal} active FHA homes${passedTotal > 0 ? ` (${passedTotal} passed)` : ''}`));

    if (list.length > 0) {
      const avgMonthly = Math.round(list.reduce((s, p) => s + p.computed.estimatedMonthlyCost, 0) / list.length);
      const avgRate = (list.reduce((s, p) => s + p.computed.interestRate, 0) / list.length).toFixed(2);
      const bestGap = Math.min(...list.map(p => p.computed.equityGapAtFMV));
      $('kpi-avg-monthly').textContent = money(avgMonthly) + '/mo';
      $('kpi-avg-rate').textContent = `${avgRate}%`;
      $('kpi-best-gap').textContent = bestGap === 0 ? '$0 (FMV Closes)' : money(bestGap);
    } else {
      $('kpi-avg-monthly').textContent = '—';
      $('kpi-avg-rate').textContent = '—';
      $('kpi-best-gap').textContent = '—';
    }

    const grid = $('property-grid');
    const empty = $('empty-state');

    if (list.length === 0) {
      grid.innerHTML = '';
      if (state.interestedOnly) {
        empty.querySelector('h3').textContent = 'Your Interested List is empty';
        empty.querySelector('p').innerHTML = 'Click the <strong><i class="fa-regular fa-heart"></i> heart button</strong> on any property photo to save homes here.';
      } else {
        empty.querySelector('h3').textContent = 'No properties match your active filters';
        empty.querySelector('p').innerHTML = 'Try switching Equity Gap to <strong>@ FMV</strong>, widening the gap cap, or lowering the minimum DOM threshold.';
      }
      empty.classList.remove('hidden');
      return;
    }

    empty.classList.add('hidden');
    grid.innerHTML = list.map(p => renderPropertyCard(p, gapBasis)).join('');

    // Wire pin-locate buttons on photos (stopPropagation so popup doesn't open)
    grid.querySelectorAll('.card-pin-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.closest('.property-card').dataset.id;
        jumpToPropertyOnMap(id);
      });
    });

    // Wire heart buttons on photos (stopPropagation so popup doesn't open)
    grid.querySelectorAll('.heart-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.closest('.property-card').dataset.id;
        toggleInterested(id);
      });
    });

    // Wire asking price CTA buttons (and card clicks)
    grid.querySelectorAll('.price-cta-btn, .card-media').forEach(el => {
      el.addEventListener('click', () => {
        const id = el.closest('.property-card').dataset.id;
        const prop = state.properties.find(x => x.id === id);
        if (prop) openDetailModal(prop);
      });
    });
  }

  async function toggleInterested(propId) {
    const prop = state.properties.find(x => x.id === propId);
    if (!prop) return;
    const nextVal = !Boolean(prop.interested);
    // Optimistic update for instant response (keep map pan/zoom steady)
    prop.interested = nextVal;
    renderDashboard({ autoFitMap: false });
    if (state.activePropId === propId) renderDetailModal(prop);
    try {
      await fetch(`/api/properties/${propId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interested: nextVal })
      });
    } catch (err) {
      console.error('Failed to save interested state:', err);
      prop.interested = !nextVal;
      renderDashboard({ autoFitMap: false });
      if (state.activePropId === propId) renderDetailModal(prop);
    }
  }

  async function markPropertyPassed(propId) {
    const prop = state.properties.find(x => x.id === propId);
    if (!prop) return;
    prop.status = 'Passed';
    if (state.selectedMapId === propId) closeMapDetailCard();
    if (state.activePropId === propId) closeDetailModal();
    syncAreaCheckboxes();
    renderDashboard({ autoFitMap: false });
    try {
      await fetch(`/api/properties/${propId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Passed' })
      });
    } catch (err) {
      console.error('Failed to mark property Passed:', err);
      await loadProperties();
    }
  }

  function renderPropertyCard(p, gapBasis) {
    const c = p.computed;
    const stLower = String(p.fhaStatus || '').toLowerCase();
    const isConfirmedMls = stLower.includes('confirmed fha assumable');
    const isVerified = isConfirmedMls || stLower.includes('verified');
    const isUmeIndexed = Boolean(p.umeUrl) || stLower.includes('ume');
    const pBatch = p.batch === 'Round 3 Snipes' ? 'Snipe List' : (p.batch || 'Snipe List');
    const gapVal = gapBasis === 'ask' ? c.equityGapAtAsk : c.equityGapAtFMV;
    const monthlyClass = c.estimatedMonthlyCost <= 2800 ? 'text-green' : (c.estimatedMonthlyCost <= 3300 ? 'text-teal' : 'text-amber');
    const gapClass = gapVal <= 15000 ? 'text-green' : (gapVal <= 35000 ? 'text-teal' : 'text-amber');
    const domBadgeClass = p.dom >= 75 ? 'badge-amber' : (p.dom >= 30 ? 'badge-green' : 'badge-dark');

    const isInterested = Boolean(p.interested);

    return `
      <article class="property-card ${isInterested ? 'is-interested' : ''}" data-id="${esc(p.id)}">
        <div class="card-media" style="cursor:pointer;" title="Click to inspect full FHA assumption breakdown">
          <img src="${esc(p.photoUrl)}" alt="${esc(p.address)}" loading="lazy"
               onerror="this.src='https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=900&q=80'">
          <div class="card-media-overlay"></div>
          <div class="media-badges-top">
            <div class="badge-group">
              <span class="badge ${isConfirmedMls ? 'badge-confirmed-fha' : (isVerified ? 'badge-teal' : (isUmeIndexed ? 'badge-teal' : (c.isPrimeCovidEra ? 'badge-teal' : 'badge-blue')))}"
                    title="${isConfirmedMls ? 'Explicitly mentions FHA Assumable in MLS listing' : esc(p.fhaStatus || 'FHA')}">
                <i class="fa-solid ${isConfirmedMls ? 'fa-circle-check' : (isVerified ? 'fa-shield-halved' : (isUmeIndexed ? 'fa-database' : (c.isPrimeCovidEra ? 'fa-bolt' : 'fa-file-signature')))}"></i>
                ${isConfirmedMls ? 'Verified · FHA Assumable' : (isVerified ? 'FHA Index' : (isUmeIndexed ? 'uME Assumable' : (c.isPrimeCovidEra ? 'COVID Era (Verify)' : 'FHA Likely')))}
              </span>
              <span class="badge ${domBadgeClass}">
                <i class="fa-regular fa-clock"></i> ${p.dom} DOM
              </span>
              ${pBatch === 'Snipe List' ? '<span class="badge badge-teal" title="Snipe List (Strict ≤$40k Gap & ≤$350k)">SNIPE</span>' : (pBatch === 'Broad Net' ? '<span class="badge badge-blue" title="Broad Net Running List (Principal ≈ FMV / Expanded)">BROAD NET</span>' : '<span class="badge badge-dark" title="Saved Favorite (Tabled)">FAV</span>')}
            </div>
            <div class="media-top-right">
              ${c.askVsFmv > 5000 ? `<span class="badge badge-amber" title="Asking price is above neighborhood Fair Market Value — room to negotiate">Over FMV ${money(c.askVsFmv)}</span>` : ''}
              ${hasValidCoord(p) && !isPassed(p) ? `
                <button class="card-pin-btn" type="button" aria-label="Locate ${esc(p.address)} on map" title="Locate on Map">
                  <i class="fa-solid fa-location-crosshairs"></i>
                </button>
              ` : ''}
              <button class="heart-btn ${isInterested ? 'is-interested' : ''}" type="button"
                      aria-label="${isInterested ? 'Remove from Interested List' : 'Save to Interested List'}"
                      aria-pressed="${isInterested}"
                      title="${isInterested ? 'Saved in Interested List (click to remove)' : 'Save to Interested List'}">
                <i class="${isInterested ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
              </button>
            </div>
          </div>
          <div class="media-bottom-strip">
            <span>${esc(p.propertyType)} • ${p.beds} bd / ${p.baths} ba • ${Number(p.sqft).toLocaleString()} SF</span>
            <span>${p.hoaMonthly > 0 ? `HOA ${money(p.hoaMonthly)}/mo` : 'No HOA'}</span>
          </div>
        </div>

        <div class="card-body">
          <div class="card-address">
            <div class="card-address-row">
              <h2>${esc(p.address)}</h2>
              ${isConfirmedMls ? `<span class="verified-mls-pill" title="Explicitly states FHA Assumable in MLS listing"><i class="fa-solid fa-circle-check"></i> Verified</span>` : ''}
            </div>
            <p>${esc(p.city)}, FL ${esc(p.zip)} • ${esc(p.county)} County${p.area && p.area !== p.city ? ` (${esc(p.area)})` : ''}</p>
          </div>

          <div class="card-quick-metrics">
            <div class="qm-item">
              <span class="qm-label">Est. Monthly</span>
              <span class="qm-val ${monthlyClass}">${money(c.estimatedMonthlyCost)}</span>
            </div>
            <div class="qm-item">
              <span class="qm-label">${c.rateIsVerified ? 'FHA Rate' : 'Est. Rate'}</span>
              <span class="qm-val text-teal">${c.interestRate.toFixed(2)}%</span>
            </div>
            <div class="qm-item">
              <span class="qm-label">Gap ${gapBasis === 'ask' ? '@ Ask' : '@ FMV'}</span>
              <span class="qm-val ${gapClass}">${gapVal === 0 ? '$0' : money(gapVal)}</span>
            </div>
          </div>

          ${p.locationMetrics ? `
            <div class="card-loc-strip">
              <span class="loc-pill" title="School District Grade"><i class="fa-solid fa-graduation-cap"></i> District ${esc(p.locationMetrics.schoolDistrict?.districtGrade || 'N/A')}</span>
              <span class="loc-pill" title="Lifestyle & Amenities Score"><i class="fa-solid fa-star"></i> Lifestyle ${esc(p.locationMetrics.lifestyle?.rating)}/10</span>
              ${p.locationMetrics.highways?.[0] ? `<span class="loc-pill" title="Nearest Highway"><i class="fa-solid fa-road"></i> ${esc(p.locationMetrics.highways[0].name.split(' (')[0])} · ${p.locationMetrics.highways[0].distanceMi} mi</span>` : ''}
              ${p.locationMetrics.groceries?.[0] ? `<span class="loc-pill" title="Nearest Grocery Store"><i class="fa-solid fa-cart-shopping"></i> ${esc(p.locationMetrics.groceries[0].name.split(' at ')[0])} · ${p.locationMetrics.groceries[0].distanceMi} mi</span>` : ''}
            </div>
          ` : ''}

          <button class="price-cta-btn" type="button" aria-label="Inspect ${esc(p.address)} at asking price ${money(p.askingPrice)}">
            <span class="price-cta-amount">${money(p.askingPrice)}</span>
            <span class="price-cta-label">Analyze Assumption <i class="fa-solid fa-arrow-up-right-from-square"></i></span>
          </button>
        </div>
      </article>
    `;
  }

  // ---------------- DETAIL POPUP MODAL ----------------
  function openDetailModal(p) {
    state.activePropId = p.id;
    renderDetailModal(p);
    $('modal-detail').classList.add('show');
    $('modal-detail').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeDetailModal() {
    state.activePropId = null;
    $('modal-detail').classList.remove('show');
    $('modal-detail').setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function renderDetailModal(p) {
    const c = p.computed;
    const comps = p.comps || [];
    const monthlyStatusColor = c.estimatedMonthlyCost <= 2800 ? 'text-green' : (c.estimatedMonthlyCost <= 3300 ? 'text-teal' : 'text-amber');
    const gapFmvClass = c.equityGapAtFMV <= 15000 ? 'text-green' : (c.equityGapAtFMV <= 40000 ? 'text-teal' : 'text-amber');
    const gapAskClass = c.equityGapAtAsk <= 40000 ? 'text-teal' : 'text-amber';
    const isConfirmedMls = String(p.fhaStatus || '').toLowerCase().includes('confirmed fha assumable');

    $('detail-content').innerHTML = `
      <!-- HERO -->
      <div class="detail-hero">
        <img class="detail-photo" src="${esc(p.photoUrl)}" alt="${esc(p.address)}"
             onerror="this.src='https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=900&q=80'">
        <div class="detail-hero-info">
          <div>
            <div class="badge-group" style="margin-bottom:0.5rem;">
              <span class="badge ${isConfirmedMls ? 'badge-confirmed-fha' : 'badge-teal'}">
                <i class="fa-solid ${isConfirmedMls ? 'fa-circle-check' : 'fa-shield-halved'}"></i>
                ${isConfirmedMls ? 'Verified · Confirmed FHA Assumable (MLS)' : esc(p.fhaStatus || 'FHA')}
              </span>
              <span class="badge ${p.dom >= 75 ? 'badge-amber' : 'badge-green'}"><i class="fa-regular fa-clock"></i> ${p.dom} Days on Market (${esc(c.domZone)})</span>
              <span class="badge badge-dark">${esc(p.propertyType)} • Built ${p.yearBuilt || 'N/A'}</span>
            </div>
            <div class="card-address-row">
              <h2 class="detail-title">${esc(p.address)}</h2>
              ${isConfirmedMls ? `<span class="verified-mls-pill verified-mls-pill-lg" title="Explicitly states FHA Assumable in MLS listing"><i class="fa-solid fa-circle-check"></i> Verified</span>` : ''}
            </div>
            <p class="detail-sub">${esc(p.city)}, FL ${esc(p.zip)} • ${esc(p.county)} County • ${p.beds} Bed / ${p.baths} Bath • ${Number(p.sqft).toLocaleString()} SqFt • MLS# ${esc(p.mlsId || 'N/A')}</p>
          </div>

          <div class="detail-links-bar">
            <button type="button" class="btn btn-outline btn-sm btn-heart-detail ${p.interested ? 'is-interested' : ''}" id="btn-detail-heart">
              <i class="${p.interested ? 'fa-solid' : 'fa-regular'} fa-heart"></i> ${p.interested ? 'Saved in Interested' : 'Save to Interested'}
            </button>
            <a class="btn btn-primary btn-sm" href="${esc(safeUrl(p.listingUrl))}" target="_blank" rel="noopener noreferrer">
              <i class="fa-solid fa-up-right-from-square"></i> Open Listing Page
            </a>
            ${p.umeUrl ? `
              <a class="btn btn-outline btn-sm" href="${esc(safeUrl(p.umeUrl))}" target="_blank" rel="noopener noreferrer" title="View on uME (UMeProjects Assumable Index)">
                <i class="fa-solid fa-bolt text-teal"></i> View on uME
              </a>
            ` : ''}
            <a class="btn btn-outline btn-sm" href="${esc(safeUrl(p.assessorUrl))}" target="_blank" rel="noopener noreferrer" title="${esc(p.assessorName)}">
              <i class="fa-solid fa-landmark"></i> APN: <span class="mono">${esc(p.apn)}</span>
            </a>
            <a class="btn btn-ghost btn-sm" href="${esc(safeUrl(p.clerkUrl))}" target="_blank" rel="noopener noreferrer" title="${esc(p.clerkName)}">
              <i class="fa-solid fa-file-contract"></i> Clerk Mortgage Records
            </a>
          </div>
        </div>
      </div>

      <!-- BODY -->
      <div class="detail-body">

        <!-- ROW 1: MORTGAGE & MONTHLY COST -->
        <div class="detail-grid-2">
          <!-- Assessor Purchase History & FHA Assumption -->
          <div class="panel-card">
            <div class="panel-title">
              <span><i class="fa-solid fa-file-invoice-dollar"></i> Assessor History & FHA Mortgage</span>
              <span class="badge badge-blue">${c.rateIsVerified ? 'Verified Terms' : 'Rate Estimated'}</span>
            </div>

            <div class="stat-row">
              <span class="k">Assessor Purchase Date</span>
              <span class="v">${esc(p.purchaseDate || 'N/A')}</span>
            </div>
            <div class="stat-row">
              <span class="k">Assessor Purchase Amount</span>
              <span class="v">${money(p.purchasePrice)}</span>
            </div>
            <div class="stat-row">
              <span class="k">Est. Original FHA Loan (96.5% + UFMIP)</span>
              <span class="v">${money(c.originalLoanAmount)}</span>
            </div>
            <div class="stat-row">
              <span class="k">${c.rateIsVerified ? 'Verified FHA Interest Rate' : 'Approx. Interest Rate (by Purchase Period)'}</span>
              <span class="v text-teal">${c.interestRate.toFixed(3)}%</span>
            </div>
            <div class="stat-row">
              <span class="k">Est. Remaining Balance (${c.monthsElapsed} pmts made)</span>
              <span class="v text-teal">${money(c.remainingBalance)}</span>
            </div>
            <div class="stat-row">
              <span class="k">Est. Equity Gap @ Asking (${money(p.askingPrice)})</span>
              <span class="v ${gapAskClass}">${money(c.equityGapAtAsk)}</span>
            </div>
            <div class="stat-row">
              <span class="k">Est. Equity Gap @ Fair Market Value (${money(c.fairMarketValue)})</span>
              <span class="v ${gapFmvClass}">
                ${c.rawEquityGapAtFMV <= 0 ? '$0 (FMV ≤ Balance!)' : money(c.equityGapAtFMV)}
              </span>
            </div>
            <div style="margin-top:0.65rem; padding:0.65rem 0.8rem; border-radius:8px; background:rgba(0,245,212,0.06); border:1px solid rgba(0,245,212,0.28); font-size:0.78rem;">
              <div style="font-weight:700; color:var(--color-primary); margin-bottom:0.35rem;">
                <i class="fa-solid fa-crosshairs"></i> $10k Cash Snipe Strategy (DOM / Repair Negotiation)
              </div>
              <div style="display:flex; justify-content:space-between; gap:0.5rem; margin-bottom:0.2rem; color:var(--color-text-main);">
                <span>Target Offer ($10k cash gap):</span>
                <strong class="mono text-teal">${money(c.targetOffer10k)}</strong>
              </div>
              <div style="font-size:0.73rem; color:var(--color-text-muted); margin-bottom:0.35rem;">
                ${c.negotiationDiscount10k === 0
                  ? '<span class="text-green">Fits your $10k cash right at Asking Price ($0 discount needed)!</span>'
                  : `Needs <strong class="${c.negotiationDiscount10kPct <= 8 ? 'text-green' : 'text-amber'}">${money(c.negotiationDiscount10k)} (${c.negotiationDiscount10kPct}%)</strong> off Ask via DOM/repairs`}
              </div>
              <div style="display:flex; justify-content:space-between; gap:0.5rem; color:var(--color-text-muted); border-top:1px solid rgba(255,255,255,0.08); padding-top:0.3rem;">
                <span>Max Stretch Offer ($20k gap): <strong class="mono" style="color:#fff;">${money(c.targetOffer20k)}</strong></span>
                <span>${c.negotiationDiscount20k === 0 ? '<strong class="text-green">Fits at Ask</strong>' : `−${money(c.negotiationDiscount20k)} (${c.negotiationDiscount20kPct}%)`}</span>
              </div>
            </div>
            ${p.orBook || p.clerkInstrument ? `
              <div class="stat-row">
                <span class="k">County Clerk Deed / Mortgage Ref</span>
                <span class="v">${p.clerkInstrument ? `Inst #${esc(p.clerkInstrument)}` : ''}${p.orBook ? ` Bk ${esc(p.orBook)} / Pg ${esc(p.orPage)}` : ''}</span>
              </div>
            ` : ''}

            <!-- Inline Verification Override Form -->
            <form class="verify-bar" id="form-verify-terms">
              <div class="mini-field">
                <label>Verified Rate (%)</label>
                <input type="number" step="0.001" id="v-rate" value="${p.verifiedInterestRate || ''}" placeholder="${c.interestRate}">
              </div>
              <div class="mini-field">
                <label>Verified Bal ($)</label>
                <input type="number" id="v-bal" value="${p.verifiedRemainingBalance || ''}" placeholder="${c.remainingBalance}">
              </div>
              <div class="mini-field">
                <label>FHA Status</label>
                <select id="v-fha">
                  <option value="Verified FHA" ${p.fhaStatus === 'Verified FHA' ? 'selected' : ''}>Verified FHA</option>
                  <option value="FHA Confirmed via Listing" ${p.fhaStatus === 'FHA Confirmed via Listing' ? 'selected' : ''}>FHA Confirmed via Listing</option>
                  <option value="FHA Likely (Verify Clerk)" ${p.fhaStatus === 'FHA Likely (Verify Clerk)' ? 'selected' : ''}>FHA Likely (Verify Clerk)</option>
                </select>
              </div>
              <button type="submit" class="btn btn-outline btn-sm">Update</button>
            </form>
          </div>

          <!-- Estimated Monthly Cost for Me -->
          <div class="panel-card highlight-teal">
            <div class="panel-title">
              <span><i class="fa-solid fa-calculator"></i> Estimated Monthly Cost for Me</span>
              <span class="badge ${c.estimatedMonthlyCost <= 2800 ? 'badge-green' : (c.estimatedMonthlyCost <= 3300 ? 'badge-teal' : 'badge-amber')}">
                ${c.estimatedMonthlyCost <= 2800 ? 'In Sweet Spot' : (c.estimatedMonthlyCost <= 3300 ? 'Under $3.3k Cap' : 'Over $3.3k Cap')}
              </span>
            </div>

            <div class="stat-row">
              <span class="k">Assumed Principal & Interest (${c.interestRate.toFixed(2)}%, ${c.yearsRemaining} yrs left)</span>
              <span class="v">${money(c.assumedMonthlyPI)}/mo</span>
            </div>
            <div class="stat-row">
              <span class="k">FHA Monthly MIP (${c.mipRatePct}% annual HUD rate)</span>
              <span class="v">${money(c.monthlyMip)}/mo</span>
            </div>
            <div class="stat-row">
              <span class="k">Est. Property Tax (${money(c.projectedAnnualTax)}/yr FL Homestead reset)</span>
              <span class="v">${money(c.monthlyTax)}/mo</span>
            </div>
            <div class="stat-row">
              <span class="k" style="font-size:0.74rem; opacity:0.8;">↳ Seller's Current Tax Roll: ${money(c.sellerCurrentAnnualTax)}/yr</span>
              <span class="v" style="font-size:0.74rem; color:var(--color-text-dim);">${money(Math.round(c.sellerCurrentAnnualTax / 12))}/mo</span>
            </div>
            <div class="stat-row">
              <span class="k">HOA Fee</span>
              <span class="v">${c.monthlyHoa > 0 ? money(c.monthlyHoa) + '/mo' : '$0/mo (No HOA)'}</span>
            </div>
            <div class="stat-row">
              <span class="k">Est. Homeowners Insurance (${money(c.annualInsurance)}/yr Central FL)</span>
              <span class="v">${money(c.monthlyInsurance)}/mo</span>
            </div>

            <div class="monthly-total-box">
              <div>
                <div style="font-size:0.74rem; text-transform:uppercase; letter-spacing:0.5px; color:var(--color-text-muted); font-weight:600;">Estimated Monthly Cost for Me</div>
                <div style="font-size:0.74rem; color:var(--color-text-dim);">Assumed Mortgage + Tax + HOA + Insurance</div>
              </div>
              <div class="monthly-total-val ${monthlyStatusColor}">${money(c.estimatedMonthlyCost)}<span style="font-size:0.85rem; font-weight:500;">/mo</span></div>
            </div>

            <div class="savings-callout" style="${c.monthlySavingsVsMarket <= 0 ? 'color:var(--color-warning); background:var(--color-warning-bg); border-color:rgba(245,158,11,0.35);' : ''}">
              <i class="fa-solid ${c.monthlySavingsVsMarket > 0 ? 'fa-arrow-trend-down' : 'fa-circle-exclamation'}"></i>
              <span>
                ${c.monthlySavingsVsMarket > 0
                  ? `Saves <strong>${money(c.monthlySavingsVsMarket)}/mo</strong> vs. a new ${c.currentMarketRate}% loan (${money(c.marketMonthlyCost)}/mo)`
                  : `At est. ${c.interestRate.toFixed(2)}% rate, ~${money(Math.abs(c.monthlySavingsVsMarket))}/mo above a new ${c.currentMarketRate}% loan — confirm if seller has a lower builder-buydown rate!`}
              </span>
            </div>

            ${c.bridgeLienAmount > 0 ? `
              <div style="margin-top:0.55rem; padding:0.55rem 0.75rem; border-radius:8px; background:rgba(0,10,102,0.35); border:1px solid rgba(56,189,248,0.28); font-size:0.76rem; color:var(--color-text-muted);">
                <strong style="color:#fff;"><i class="fa-solid fa-bridge text-teal"></i> $10k Cash + 2nd Lien Bridge (if paying FMV):</strong>
                Bring <strong>$10,000</strong> cash + <strong>${money(c.bridgeLienAmount)}</strong> 2nd lien (~8.25%/15yr = +${money(c.bridgeLienMonthly)}/mo) →
                Blended total <strong class="${c.blendedMonthlyWithBridge <= 3300 ? 'text-green' : 'text-amber'}">${money(c.blendedMonthlyWithBridge)}/mo</strong>
                ${c.blendedSavingsVsMarket > 0 ? ` (still saves <strong>${money(c.blendedSavingsVsMarket)}/mo</strong> vs. new loan!)` : ''}
              </div>
            ` : ''}
          </div>
        </div>

        <!-- ROW 2: FAIR MARKET EVALUATION & NEIGHBORHOOD COMPS -->
        <div class="panel-card">
          <div class="panel-title">
            <span><i class="fa-solid fa-scale-balanced"></i> Fair Market Evaluation & Adjacent Neighborhood Comps</span>
            <span class="badge ${c.askVsFmv > 0 ? 'badge-amber' : 'badge-green'}">
              ${c.askVsFmv > 0 ? `Asking ${signedMoney(c.askVsFmv)} (${c.askVsFmvPct}%) Over FMV` : `Priced at/below FMV (${signedMoney(c.askVsFmv)})`}
            </span>
          </div>

          <div class="fmv-banner">
            <div class="fmv-box">
              <div class="lbl">Asking Price</div>
              <div class="num">${money(p.askingPrice)}</div>
              <div style="font-size:0.72rem; color:var(--color-text-dim);">${Math.round(p.askingPrice / p.sqft)} / SF</div>
            </div>
            <div class="fmv-box" style="border-color:rgba(0,245,212,0.3);">
              <div class="lbl text-teal">Conservative Fair Market Value</div>
              <div class="num text-teal">${money(c.fairMarketValue)}</div>
              <div style="font-size:0.72rem; color:var(--color-text-dim);">${c.fmvMethodology ? `Lower of Median/Weighted Adj. (${c.fmvMethodology.avgTimeAdjPct}% trend, ${c.fmvMethodology.buyerMarketDiscountPct}% buyer-mkt)` : 'Downward-trend adjusted FMV'}</div>
            </div>
            <div class="fmv-box">
              <div class="lbl">Neighborhood Comp Avg</div>
              <div class="num">${comps.length ? money(c.compAvgPrice) : 'N/A'}</div>
              <div style="font-size:0.72rem; color:var(--color-text-dim);">${comps.length ? `${comps.length} similar homes • $${c.compAvgPsf}/SF` : 'Add comps'}</div>
            </div>
          </div>

          ${comps.length ? `
            <table class="comps-table">
              <thead>
                <tr>
                  <th>Adjacent / Neighborhood Comp</th>
                  <th>Specs & Features</th>
                  <th>Sale Date</th>
                  <th>Sale Price</th>
                  <th>Adj. Value</th>
                </tr>
              </thead>
              <tbody>
                ${comps.map((cm, idx) => {
                  const adj = c.fmvMethodology?.adjustedComps?.[idx];
                  const featTags = [
                    cm.garageSpaces ? `${cm.garageSpaces}-Car Gar` : '',
                    cm.waterfront ? 'Waterfront' : ''
                  ].filter(Boolean).join(' • ');
                  return `
                  <tr>
                    <td><strong>${esc(cm.address)}</strong>${cm.city ? `, ${esc(cm.city)}` : ''}</td>
                    <td class="text-muted">${cm.beds ? `${cm.beds}bd/${cm.baths}ba • ` : ''}${Number(cm.sqft).toLocaleString()} SF${cm.yearBuilt ? ` • ${cm.yearBuilt}` : ''}${featTags ? `<br><span style="font-size:0.7rem;color:var(--color-teal);">${esc(featTags)}</span>` : ''}</td>
                    <td class="mono text-muted">${esc(cm.saleDate)}${adj && adj.timeAdjPct < 0 ? `<br><span style="font-size:0.68rem;color:var(--color-warning);">${adj.timeAdjPct}% trend</span>` : ''}</td>
                    <td class="mono" style="font-weight:600;">${money(cm.salePrice)}<br><span style="font-size:0.68rem;color:var(--color-text-dim);">$${cm.pricePerSqft || Math.round(cm.salePrice / (cm.sqft || 1))}/SF</span></td>
                    <td class="mono text-teal" style="font-weight:600;">${adj ? money(adj.adjustedValue) : money(cm.salePrice)}</td>
                  </tr>
                `;}).join('')}
              </tbody>
            </table>
          ` : '<p class="text-muted" style="font-size:0.82rem;">No comparable neighborhood sales attached yet.</p>'}
        </div>

        <!-- ROW 3: SCHOOLS, LIFESTYLE & COMMUTE (HIGHWAYS + GROCERIES) -->
        ${renderLocationMetricsSection(p.locationMetrics)}

        <!-- ROW 4: OWNER & LISTING REALTOR CONTACTS + NOTES -->
        <div class="panel-card">
          <div class="panel-title">
            <span><i class="fa-solid fa-address-book"></i> Owner Public Record & Listing Realtor</span>
            <select id="detail-status-select" class="btn btn-ghost btn-sm" style="font-family:var(--font-main);">
              ${['New Lead', 'Contacted Realtor', 'Verifying FHA Terms', 'Offer / Pitch Sent', 'Under Contract', 'Passed'].map(st =>
                `<option value="${st}" ${p.status === st ? 'selected' : ''}>${st}</option>`
              ).join('')}
            </select>
          </div>

          <div class="contact-grid">
            <div class="contact-box">
              <h4><i class="fa-solid fa-user"></i> Homeowner (County Assessor Record)</h4>
              <div class="name">${esc(p.ownerName || 'Not listed on public roll')}</div>
              <div class="meta"><strong>Mailing Address:</strong> ${esc(p.ownerMailingAddress || 'Same as property')}</div>
              <div class="meta"><strong>Occupancy Signal:</strong> ${p.homesteaded ? '<span class="text-teal">Homesteaded (Owner-Occupied)</span>' : 'Non-Homestead / Verify Occupancy'}</div>
              ${p.ownerContact ? `<div class="meta"><strong>Contact:</strong> ${esc(p.ownerContact)}</div>` : '<div class="meta" style="color:var(--color-text-dim);">Direct phone/email not on public tax roll — reach via listing realtor or mailing address.</div>'}
            </div>

            <div class="contact-box">
              <h4><i class="fa-solid fa-id-badge"></i> Listing Realtor</h4>
              <div class="name">${esc(p.realtorName || 'Verify on Listing Page')}</div>
              ${p.realtorBrokerage ? `<div class="meta">${esc(p.realtorBrokerage)}</div>` : ''}
              <div class="meta">
                <strong>Phone:</strong>
                ${p.realtorPhone ? `<a href="tel:${esc(p.realtorPhone.replace(/[^0-9+]/g, ''))}" class="mono">${esc(p.realtorPhone)}</a>` : '<span style="color:var(--color-text-dim);">See listing page</span>'}
              </div>
              ${p.realtorEmail ? `<div class="meta"><strong>Email:</strong> <a href="mailto:${esc(p.realtorEmail)}">${esc(p.realtorEmail)}</a></div>` : ''}
            </div>
          </div>

          ${p.notes ? `
            <div style="margin-top:0.85rem; padding:0.7rem 0.9rem; background:rgba(0,245,212,0.04); border-left:3px solid var(--color-primary); border-radius:6px; font-size:0.82rem; color:var(--color-text-muted);">
              <strong style="color:#fff;">Deal Thesis / Notes:</strong> ${esc(p.notes)}
            </div>
          ` : ''}

          <div style="margin-top:0.9rem; display:flex; justify-content:space-between; align-items:center;">
            <span style="font-size:0.74rem; color:var(--color-text-dim);">Last verified: ${esc(p.lastChecked || 'Today')}</span>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-delete-prop" style="color:var(--color-danger);">
              <i class="fa-solid fa-trash"></i> Remove Property
            </button>
          </div>
        </div>

      </div>
    `;

    // Wire detail popup Heart button
    $('btn-detail-heart')?.addEventListener('click', () => toggleInterested(p.id));

    // Wire verify terms update
    $('form-verify-terms').addEventListener('submit', async (e) => {
      e.preventDefault();
      const rateVal = $('v-rate').value.trim();
      const balVal = $('v-bal').value.trim();
      const fhaVal = $('v-fha').value;
      await fetch(`/api/properties/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          verifiedInterestRate: rateVal ? parseFloat(rateVal) : null,
          verifiedRemainingBalance: balVal ? parseInt(balVal, 10) : null,
          fhaStatus: fhaVal
        })
      });
      await loadProperties();
    });

    // Wire status change
    $('detail-status-select').addEventListener('change', async (e) => {
      const nextStatus = e.target.value;
      await fetch(`/api/properties/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      if (String(nextStatus).toLowerCase() === 'passed') {
        if (state.selectedMapId === p.id) closeMapDetailCard();
        closeDetailModal();
      }
      await loadProperties();
    });

    // Wire delete
    $('btn-delete-prop').addEventListener('click', async () => {
      if (confirm(`Remove ${p.address} from your dashboard?`)) {
        await fetch(`/api/properties/${p.id}`, { method: 'DELETE' });
        closeDetailModal();
        await loadProperties();
      }
    });
  }

  function renderLocationMetricsSection(loc) {
    if (!loc) return '';
    const sd = loc.schoolDistrict || {};
    const lf = loc.lifestyle || {};
    const hws = loc.highways || [];
    const grocs = loc.groceries || [];

    return `
      <div class="panel-card">
        <div class="panel-title">
          <span><i class="fa-solid fa-map-location-dot"></i> Schools, Lifestyle & Commute Proximity</span>
          <span class="badge badge-teal">Verified Local Intel</span>
        </div>

        <div class="loc-metrics-grid">
          <!-- 1. School District Rating -->
          <div class="loc-box">
            <div class="loc-box-head">
              <span class="loc-box-title"><i class="fa-solid fa-graduation-cap"></i> School District Rating</span>
              <span class="grade-badge">${esc(sd.districtGrade || 'N/A')}</span>
            </div>
            <div style="font-weight:700; color:#fff; font-size:0.86rem;">${esc(sd.district || 'Local District')}</div>
            ${sd.districtNote ? `<div style="font-size:0.75rem; color:var(--color-text-muted);">${esc(sd.districtNote)}</div>` : ''}
            ${Array.isArray(sd.schools) && sd.schools.length ? `
              <div class="school-list">
                ${sd.schools.map(s => `
                  <div class="school-row">
                    <span><span class="school-level">${esc(s.level)}</span> ${esc(s.name)}</span>
                    <span class="dist-tag">${esc(s.rating)}</span>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <!-- 2. Lifestyle / Amenities Rating -->
          <div class="loc-box">
            <div class="loc-box-head">
              <span class="loc-box-title"><i class="fa-solid fa-star"></i> Lifestyle & Amenities</span>
              <span class="grade-badge">${esc(lf.rating)}/10 (${esc(lf.grade || '')})</span>
            </div>
            ${lf.summary ? `<div style="font-size:0.8rem; color:var(--color-text-main);">${esc(lf.summary)}</div>` : ''}
            ${Array.isArray(lf.amenities) && lf.amenities.length ? `
              <div class="amenity-tags">
                ${lf.amenities.map(a => `<span class="amenity-tag">${esc(a)}</span>`).join('')}
              </div>
            ` : ''}
          </div>

          <!-- 3. Commute Distance to Nearest Highway(s) -->
          <div class="loc-box">
            <div class="loc-box-head">
              <span class="loc-box-title"><i class="fa-solid fa-road"></i> Nearest Highway Commute</span>
              ${hws[0] ? `<span class="badge badge-green">${hws[0].distanceMi} mi · ${hws[0].driveMins} min</span>` : ''}
            </div>
            <div class="commute-list">
              ${hws.map(hw => `
                <div class="commute-row">
                  <div>
                    <div style="font-weight:600; color:#fff;">${esc(hw.name)}</div>
                    ${hw.exit ? `<div style="font-size:0.72rem; color:var(--color-text-dim);">${esc(hw.exit)}</div>` : ''}
                  </div>
                  <span class="dist-tag">${hw.distanceMi} mi · ${hw.driveMins} min</span>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- 4. Nearest Grocery Store(s) -->
          <div class="loc-box">
            <div class="loc-box-head">
              <span class="loc-box-title"><i class="fa-solid fa-cart-shopping"></i> Nearest Grocery Stores</span>
              ${grocs[0] ? `<span class="badge badge-blue">${grocs[0].distanceMi} mi · ${grocs[0].driveMins} min</span>` : ''}
            </div>
            <div class="commute-list">
              ${grocs.map(g => `
                <div class="commute-row">
                  <div>
                    <div style="font-weight:600; color:#fff;">${esc(g.name)}</div>
                    ${g.detail ? `<div style="font-size:0.72rem; color:var(--color-text-dim);">${esc(g.detail)}</div>` : ''}
                  </div>
                  <span class="dist-tag">${g.distanceMi} mi · ${g.driveMins} min</span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ---------------- ADD PROPERTY + LIVE FL DOR LOOKUP ----------------
  function openAddModal() {
    state.draftComps = [];
    $('dor-lookup-status').textContent = '';
    $('modal-add').classList.add('show');
    $('modal-add').setAttribute('aria-hidden', 'false');
  }

  function closeAddModal() {
    $('modal-add').classList.remove('show');
    $('modal-add').setAttribute('aria-hidden', 'true');
  }

  async function runDorAutofill() {
    const address = $('add-address').value.trim();
    const zip = $('add-zip').value.trim();
    const sqft = parseInt($('add-sqft').value, 10) || 1750;
    if (!address || !zip) {
      $('dor-lookup-status').textContent = 'Enter street address & ZIP first.';
      return;
    }
    $('dor-lookup-status').textContent = 'Querying Florida DOR Assessor...';
    try {
      const r = await fetch('/api/dor/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, zip, sqft })
      });
      if (!r.ok) throw new Error('Parcel not found');
      const d = await r.json();
      if (d.apn) $('add-apn').value = d.apn;
      if (d.county) $('add-county').value = d.county;
      if (d.purchaseDate) $('add-purchase-date').value = d.purchaseDate;
      if (d.purchasePrice) $('add-purchase-price').value = d.purchasePrice;
      if (d.ownerName) $('add-owner-name').value = d.ownerName;
      if (d.ownerMailingAddress) $('add-owner-contact').value = d.ownerMailingAddress;
      state.draftComps = d.comps || [];
      $('dor-lookup-status').textContent = `Found APN ${d.apn} + ${state.draftComps.length} neighborhood comps!`;
    } catch (err) {
      $('dor-lookup-status').textContent = 'Not found automatically — fill manually.';
    }
  }

  // ---------------- EVENT LISTENERS ----------------
  function initEventListeners() {
    ['filter-batch', 'filter-fha-status', 'filter-type', 'filter-era', 'filter-max-monthly', 'filter-max-gap', 'filter-gap-basis', 'filter-min-dom', 'filter-sort']
      .forEach(id => $(id)?.addEventListener('change', renderDashboard));
    const syncSearch = (val) => {
      if ($('header-search-input') && $('header-search-input').value !== val) $('header-search-input').value = val;
      if ($('search-input') && $('search-input').value !== val) $('search-input').value = val;
      $('btn-clear-search')?.classList.toggle('hidden', !val.trim());
      renderDashboard();
    };
    $('header-search-input')?.addEventListener('input', (e) => syncSearch(e.target.value));
    $('search-input')?.addEventListener('input', (e) => syncSearch(e.target.value));
    $('btn-clear-search')?.addEventListener('click', () => syncSearch(''));

    // Multi-select Target Areas dropdown toggle & quick actions
    const areaWrap = $('area-dropdown-wrap');
    const areaBtn = $('area-dropdown-btn');
    areaBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = areaWrap.classList.toggle('open');
      areaBtn.setAttribute('aria-expanded', String(open));
    });
    $('area-dropdown-menu')?.addEventListener('click', (e) => e.stopPropagation());
    $('btn-areas-all')?.addEventListener('click', () => setAllAreas(true));
    $('btn-areas-none')?.addEventListener('click', () => setAllAreas(false));
    document.addEventListener('click', () => {
      if (areaWrap?.classList.contains('open')) {
        areaWrap.classList.remove('open');
        areaBtn?.setAttribute('aria-expanded', 'false');
      }
    });

    $('btn-new72-filter')?.addEventListener('click', () => {
      state.new72Only = !state.new72Only;
      renderDashboard();
    });

    $('btn-interested-filter')?.addEventListener('click', () => {
      state.interestedOnly = !state.interestedOnly;
      renderDashboard();
    });

    // View mode switcher (Map + Cards / Full Map / Cards)
    document.querySelectorAll('.view-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => applyViewMode(btn.dataset.view, true));
    });

    // Map controls & floating detail drawer buttons
    $('btn-map-fit')?.addEventListener('click', () => fitMapToPins());
    $('btn-map-home')?.addEventListener('click', () => {
      if (map) map.setView([CURRENT_HOME.lat, CURRENT_HOME.lng], 12, { animate: true });
    });
    $('btn-close-map-detail')?.addEventListener('click', closeMapDetailCard);
    $('btn-map-detail-heart')?.addEventListener('click', () => {
      if (state.selectedMapId) toggleInterested(state.selectedMapId);
    });
    $('btn-map-detail-analyze')?.addEventListener('click', () => {
      if (!state.selectedMapId) return;
      const prop = state.properties.find(x => x.id === state.selectedMapId);
      if (prop) openDetailModal(prop);
    });
    $('btn-map-detail-pass')?.addEventListener('click', () => {
      if (state.selectedMapId) markPropertyPassed(state.selectedMapId);
    });
    $('btn-sidebar-hearted-toggle')?.addEventListener('click', () => {
      state.interestedOnly = !state.interestedOnly;
      renderDashboard();
    });

    $('btn-sync').addEventListener('click', loadProperties);
    $('brand-home').addEventListener('click', resetFilters);
    $('btn-reset-filters').addEventListener('click', resetFilters);

    $('btn-close-detail').addEventListener('click', closeDetailModal);
    $('modal-detail').addEventListener('click', (e) => { if (e.target === $('modal-detail')) closeDetailModal(); });

    $('btn-open-add').addEventListener('click', openAddModal);
    $('btn-close-add').addEventListener('click', closeAddModal);
    $('btn-cancel-add').addEventListener('click', closeAddModal);
    $('modal-add').addEventListener('click', (e) => { if (e.target === $('modal-add')) closeAddModal(); });

    $('btn-dor-autofill').addEventListener('click', runDorAutofill);

    $('form-add-property').addEventListener('submit', async (e) => {
      e.preventDefault();
      const city = $('add-city').value;
      const payload = {
        address: $('add-address').value.trim(),
        city,
        area: city,
        zip: $('add-zip').value.trim(),
        county: $('add-county').value,
        askingPrice: parseInt($('add-price').value, 10),
        propertyType: $('add-type').value,
        beds: parseFloat($('add-beds').value),
        baths: parseFloat($('add-baths').value),
        sqft: parseInt($('add-sqft').value, 10),
        yearBuilt: parseInt($('add-year').value, 10),
        dom: parseInt($('add-dom').value, 10) || 30,
        hoaMonthly: parseInt($('add-hoa').value, 10) || 0,
        apn: $('add-apn').value.trim(),
        purchaseDate: $('add-purchase-date').value.trim(),
        purchasePrice: parseInt($('add-purchase-price').value, 10) || 0,
        loanType: 'FHA',
        fhaStatus: $('add-fha-status').value,
        ownerName: $('add-owner-name').value.trim(),
        ownerMailingAddress: $('add-owner-contact').value.trim(),
        realtorName: $('add-realtor-name').value.trim(),
        realtorPhone: $('add-realtor-phone').value.trim(),
        listingUrl: $('add-listing-url').value.trim(),
        photoUrl: $('add-photo-url').value.trim() || 'https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=900&q=80',
        comps: state.draftComps
      };
      await fetch('/api/properties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      e.target.reset();
      closeAddModal();
      await loadProperties();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeDetailModal();
        closeAddModal();
        closeMapDetailCard();
        $('area-dropdown-wrap')?.classList.remove('open');
        $('area-dropdown-btn')?.setAttribute('aria-expanded', 'false');
      }
    });
  }

  function resetFilters() {
    state.interestedOnly = false;
    state.new72Only = false;
    if ($('filter-batch')) $('filter-batch').value = 'Snipe List';
    setAllAreas(true);
    if ($('filter-fha-status')) $('filter-fha-status').value = 'ALL';
    $('filter-type').value = 'ALL';
    if ($('filter-era')) $('filter-era').value = 'ALL';
    $('filter-max-monthly').value = '3300';
    $('filter-max-gap').value = '999999';
    $('filter-gap-basis').value = 'fmv';
    $('filter-min-dom').value = '0';
    $('filter-sort').value = 'verified_first';
    if ($('header-search-input')) $('header-search-input').value = '';
    $('search-input').value = '';
    $('btn-clear-search')?.classList.add('hidden');
    renderDashboard();
  }
});
