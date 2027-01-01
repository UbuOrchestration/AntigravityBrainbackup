const HEARTS_STORAGE_KEY = 'gss_hearts_v1';

const state = {
  home: {
    address: '10134 Willow Grove Ct, Orlando, FL 32825',
    lat: 28.518082,
    lon: -81.238343
  },
  listings: [],
  byId: new Map(),
  markers: new Map(),
  heartedIds: new Set(),
  selectedId: null,
  photoIdx: 0,
  routeLayer: null,
  routeStepMarkers: [],
  orderedRouteIds: []
};

// Compute the YYYY-MM-DD of the most recent Monday in America/New_York
function getCurrentWeekMondayEt() {
  const now = new Date();
  const etDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
  const [y, m, d] = etDateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dow = utc.getUTCDay(); // 0=Sun, 1=Mon, ...
  const diffToMonday = dow === 0 ? 6 : dow - 1;
  const monday = new Date(utc.getTime() - diffToMonday * 86400000);
  return monday.toISOString().slice(0, 10);
}

function loadHearts() {
  const currentMonday = getCurrentWeekMondayEt();
  try {
    const raw = localStorage.getItem(HEARTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.weekMonday === currentMonday && Array.isArray(parsed.ids)) {
        state.heartedIds = new Set(parsed.ids);
        return;
      }
    }
  } catch {
    // ignore storage errors
  }
  // New week (Monday reset) or first visit
  state.heartedIds = new Set();
  saveHearts();
}

function saveHearts() {
  const payload = {
    weekMonday: getCurrentWeekMondayEt(),
    ids: [...state.heartedIds]
  };
  try {
    localStorage.setItem(HEARTS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3200);
}

// Initialize Leaflet dark map (zoom control at bottomright so it never overlaps the detail drawer)
const map = L.map('map', {
  zoomControl: false,
  attributionControl: true
}).setView([state.home.lat, state.home.lon], 11);

L.control.zoom({ position: 'bottomright' }).addTo(map);

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap contributors',
  maxZoom: 19
}).addTo(map);

// Home-shaped pin SVG
function createHomeIcon() {
  return L.divIcon({
    className: 'home-pin-wrapper',
    html: `
      <svg width="34" height="38" viewBox="0 0 34 38" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M17 36C17 36 31 24.4 31 14.5C31 6.77 24.73 1 17 1C9.27 1 3 6.77 3 14.5C3 24.4 17 36 17 36Z" fill="#0b1224" stroke="#38bdf8" stroke-width="2.2"/>
        <path d="M10.5 15.2L17 9.8L23.5 15.2V22H19.3V17.5H14.7V22H10.5V15.2Z" fill="#38bdf8"/>
      </svg>
    `,
    iconSize: [34, 38],
    iconAnchor: [17, 36],
    popupAnchor: [0, -34]
  });
}

let homeMarker = null;
function renderHomeMarker() {
  if (homeMarker) map.removeLayer(homeMarker);
  homeMarker = L.marker([state.home.lat, state.home.lon], {
    icon: createHomeIcon(),
    zIndexOffset: 1000
  })
    .addTo(map)
    .bindTooltip(`Home: ${state.home.address}`, { direction: 'top', offset: [0, -30] });
}

function createSaleDotIcon(isHearted, isSelected) {
  const cls = ['sale-dot-marker'];
  if (isHearted) cls.push('hearted');
  if (isSelected) cls.push('selected');
  return L.divIcon({
    className: '',
    html: `<div class="${cls.join(' ')}"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7]
  });
}

function updateMarkerStyle(id) {
  const marker = state.markers.get(id);
  if (!marker) return;
  marker.setIcon(createSaleDotIcon(state.heartedIds.has(id), state.selectedId === id));
}

function renderAllMarkers() {
  for (const m of state.markers.values()) map.removeLayer(m);
  state.markers.clear();

  for (const item of state.listings) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
    const marker = L.marker([item.lat, item.lon], {
      icon: createSaleDotIcon(state.heartedIds.has(item.id), state.selectedId === item.id)
    }).addTo(map);

    marker.on('click', () => openDetailCard(item.id));
    marker.bindTooltip(`${item.title} (${item.driveMinutes} min)`, { direction: 'top', offset: [0, -8] });
    state.markers.set(item.id, marker);
  }
}

function renderDetailPhoto(item) {
  const wrap = document.getElementById('detailPhotoWrap');
  const img = document.getElementById('detailPhotoImg');
  const prevBtn = document.getElementById('prevPhotoBtn');
  const nextBtn = document.getElementById('nextPhotoBtn');
  const counter = document.getElementById('photoCounter');

  const photos = (item.photos || []).filter((u) => !/ico_|icon|logo|placeholder|spacer/i.test(u));
  if (photos.length === 0) {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  state.photoIdx = ((state.photoIdx % photos.length) + photos.length) % photos.length;
  img.src = photos[state.photoIdx];
  counter.textContent = `${state.photoIdx + 1} / ${photos.length}`;
  prevBtn.classList.toggle('hidden', photos.length <= 1);
  nextBtn.classList.toggle('hidden', photos.length <= 1);
}

function openDetailCard(id) {
  const prevId = state.selectedId;
  state.selectedId = id;
  state.photoIdx = 0;
  if (prevId) updateMarkerStyle(prevId);
  updateMarkerStyle(id);

  const item = state.byId.get(id);
  if (!item) return;

  document.getElementById('detailTitle').textContent = item.title;
  document.getElementById('detailAddress').textContent = item.addressDisplay || `${item.city}, ${item.state}`;
  const sched = item.times ? `${item.dateLabel} · ${item.times}` : (item.dateLabel || 'This Weekend');
  document.getElementById('detailSchedule').textContent = sched;
  document.getElementById('detailDrive').textContent = `${item.driveMinutes} min from home (${item.straightMiles} mi)`;
  document.getElementById('detailDesc').textContent = item.description || 'No additional description provided by source.';

  // Tags
  const tagRow = document.getElementById('detailTags');
  tagRow.innerHTML = '';
  const addTag = (label, cls = '') => {
    const span = document.createElement('span');
    span.className = `tag-pill ${cls}`;
    span.textContent = label;
    tagRow.appendChild(span);
  };
  if (item.saleType) addTag(item.saleType);
  if (item.score?.isTcgHit) addTag('Trading Cards', 'tcg');
  if (item.score?.toolTags?.length) addTag('Tools', 'tools');
  if (item.score?.furnTags?.length) addTag('Furniture');
  if (item.score?.babyTags?.length) addTag('Baby Clothes');
  if (item.score?.isCommunity) addTag('Community / Multi-Family');

  // Heart button
  const heartBtn = document.getElementById('detailHeartBtn');
  heartBtn.classList.toggle('active', state.heartedIds.has(id));

  // Source & Maps links
  const srcLink = document.getElementById('detailSourceLink');
  const primaryUrl = item.urls?.[0];
  if (primaryUrl?.url) {
    srcLink.href = primaryUrl.url;
    srcLink.textContent = `${primaryUrl.source || 'Source'} ↗`;
    srcLink.style.display = 'inline-block';
  } else {
    srcLink.style.display = 'none';
  }

  const mapsLink = document.getElementById('detailMapsLink');
  mapsLink.href = item.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lon}`;

  renderDetailPhoto(item);
  document.getElementById('detailCard').classList.remove('hidden');
  map.panTo([item.lat, item.lon], { animate: true });
}

function closeDetailCard() {
  const prevId = state.selectedId;
  state.selectedId = null;
  if (prevId) updateMarkerStyle(prevId);
  document.getElementById('detailCard').classList.add('hidden');
}

function toggleHeart(id) {
  if (state.heartedIds.has(id)) {
    state.heartedIds.delete(id);
  } else {
    state.heartedIds.add(id);
  }
  saveHearts();
  updateMarkerStyle(id);
  if (state.selectedId === id) {
    document.getElementById('detailHeartBtn').classList.toggle('active', state.heartedIds.has(id));
  }
  renderHeartedSidebar();
}

function renderHeartedSidebar() {
  const listEl = document.getElementById('heartedList');
  const countEl = document.getElementById('heartedCount');

  // Keep only hearted IDs that exist in current listings (or ordered by active route)
  const validIds = [...state.heartedIds].filter((id) => state.byId.has(id));
  countEl.textContent = validIds.length;

  if (validIds.length === 0) {
    listEl.innerHTML = `<div class="empty-state">Click any red dot on the map and tap the heart to save sales for your weekend run.</div>`;
    return;
  }

  // If a route is active, display in route order
  const ordered = state.orderedRouteIds.length > 0
    ? [
        ...state.orderedRouteIds.filter((id) => state.heartedIds.has(id)),
        ...validIds.filter((id) => !state.orderedRouteIds.includes(id))
      ]
    : validIds;

  listEl.innerHTML = '';
  ordered.forEach((id) => {
    const item = state.byId.get(id);
    if (!item) return;
    const routeIdx = state.orderedRouteIds.indexOf(id);

    const card = document.createElement('div');
    card.className = 'hearted-item';
    card.onclick = () => openDetailCard(id);

    if (routeIdx >= 0) {
      const badge = document.createElement('div');
      badge.className = 'hearted-step-num';
      badge.textContent = String(routeIdx + 1);
      card.appendChild(badge);
    }

    if (item.photos?.[0]) {
      const img = document.createElement('img');
      img.className = 'hearted-thumb';
      img.src = item.photos[0];
      img.alt = '';
      card.appendChild(img);
    }

    const main = document.createElement('div');
    main.className = 'hearted-item-main';
    main.innerHTML = `
      <div class="hearted-item-title"></div>
      <div class="hearted-item-sub"></div>
      <div class="hearted-item-meta"></div>
    `;
    main.querySelector('.hearted-item-title').textContent = item.title;
    main.querySelector('.hearted-item-sub').textContent = item.addressDisplay;
    main.querySelector('.hearted-item-meta').textContent = `${item.driveMinutes} min · ${item.dateLabel}${item.times ? ' · ' + item.times : ''}`;
    card.appendChild(main);

    const unheart = document.createElement('button');
    unheart.className = 'unheart-btn';
    unheart.title = 'Remove heart';
    unheart.innerHTML = '&times;';
    unheart.onclick = (e) => {
      e.stopPropagation();
      toggleHeart(id);
    };
    card.appendChild(unheart);

    listEl.appendChild(card);
  });
}

// Haversine helper for fast stop ordering
function haversine(a, b) {
  const R = 3958.8;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

// Nearest-neighbor + 2-opt route ordering starting from Home
function optimizeStopOrder(stops) {
  if (stops.length <= 1) return stops.slice();
  const remaining = stops.slice();
  const ordered = [];
  let curr = state.home;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversine(curr, remaining[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    curr = remaining.splice(bestIdx, 1)[0];
    ordered.push(curr);
  }

  // 2-opt refinement
  const totalDist = (arr) => {
    let sum = haversine(state.home, arr[0]);
    for (let i = 0; i < arr.length - 1; i++) sum += haversine(arr[i], arr[i + 1]);
    return sum;
  };
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < ordered.length - 1; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        const candidate = [
          ...ordered.slice(0, i),
          ...ordered.slice(i, j + 1).reverse(),
          ...ordered.slice(j + 1)
        ];
        if (totalDist(candidate) + 0.05 < totalDist(ordered)) {
          ordered.splice(0, ordered.length, ...candidate);
          improved = true;
        }
      }
    }
  }
  return ordered;
}

function clearPath() {
  if (state.routeLayer) {
    map.removeLayer(state.routeLayer);
    state.routeLayer = null;
  }
  for (const m of state.routeStepMarkers) map.removeLayer(m);
  state.routeStepMarkers = [];
  state.orderedRouteIds = [];
  document.getElementById('pathBanner').classList.add('hidden');
  renderHeartedSidebar();
}

async function runPathing() {
  const heartedStops = [...state.heartedIds]
    .map((id) => state.byId.get(id))
    .filter(Boolean);

  if (heartedStops.length === 0) {
    showToast('Heart at least 1 garage sale first to calculate Pathing.');
    return;
  }

  const btn = document.getElementById('pathingBtn');
  btn.disabled = true;
  btn.textContent = 'Routing…';

  try {
    clearPath();
    const ordered = optimizeStopOrder(heartedStops);
    state.orderedRouteIds = ordered.map((s) => s.id);

    const waypoints = [state.home, ...ordered];
    const coordStr = waypoints.map((p) => `${p.lon},${p.lat}`).join(';');
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`;

    let routeCoords = waypoints.map((p) => [p.lat, p.lon]);
    let totalMinutes = null;
    let totalMiles = null;

    try {
      const res = await fetch(osrmUrl);
      if (res.ok) {
        const data = await res.json();
        const route = data.routes?.[0];
        if (route?.geometry?.coordinates) {
          routeCoords = route.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
          totalMinutes = Math.round(route.duration / 60);
          totalMiles = (route.distance / 1609.34).toFixed(1);
        }
      }
    } catch {
      // fallback to straight segments if OSRM is unreachable
    }

    state.routeLayer = L.polyline(routeCoords, {
      color: '#38bdf8',
      weight: 4,
      opacity: 0.9,
      lineJoin: 'round'
    }).addTo(map);

    ordered.forEach((stop, idx) => {
      const stepMarker = L.marker([stop.lat, stop.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="route-step-badge">${idx + 1}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        }),
        zIndexOffset: 900
      }).addTo(map);
      stepMarker.on('click', () => openDetailCard(stop.id));
      state.routeStepMarkers.push(stepMarker);
    });

    map.fitBounds(state.routeLayer.getBounds(), { padding: [55, 55] });

    // Build Google Maps multi-stop link (use exact lat,lon when street address is missing)
    const segments = [
      encodeURIComponent(state.home.address),
      ...ordered.map((s) => encodeURIComponent(s.street ? s.addressDisplay : `${s.lat},${s.lon}`))
    ];
    document.getElementById('pathGoogleMapsBtn').href = `https://www.google.com/maps/dir/${segments.join('/')}`;
    document.getElementById('pathSummaryTitle').textContent = `Optimal Path (${ordered.length} Stop${ordered.length > 1 ? 's' : ''})`;
    document.getElementById('pathSummaryMeta').textContent =
      totalMinutes !== null ? `~${totalMinutes} min · ${totalMiles} mi (from Home)` : `${ordered.length} stops ordered from Home`;

    document.getElementById('pathBanner').classList.remove('hidden');
    renderHeartedSidebar();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Pathing';
  }
}

async function loadData(dataOverride = null) {
  let data = dataOverride;
  if (!data) {
    const res = await fetch('/api/listings');
    if (!res.ok) throw new Error('Failed to load listings');
    data = await res.json();
  }

  if (data.home) state.home = data.home;
  state.listings = data.listings || [];
  state.byId = new Map(state.listings.map((item) => [item.id, item]));

  document.getElementById('salesCountBadge').textContent = `${state.listings.length} Active Sales`;
  document.getElementById('updatedBadge').textContent = data.prettyDay || data.dateEt || '';

  renderHomeMarker();
  renderAllMarkers();
  renderHeartedSidebar();
}

// Event bindings
document.getElementById('closeDetailBtn').addEventListener('click', closeDetailCard);
document.getElementById('detailHeartBtn').addEventListener('click', () => {
  if (state.selectedId) toggleHeart(state.selectedId);
});
document.getElementById('prevPhotoBtn').addEventListener('click', () => {
  if (!state.selectedId) return;
  state.photoIdx -= 1;
  renderDetailPhoto(state.byId.get(state.selectedId));
});
document.getElementById('nextPhotoBtn').addEventListener('click', () => {
  if (!state.selectedId) return;
  state.photoIdx += 1;
  renderDetailPhoto(state.byId.get(state.selectedId));
});
document.getElementById('pathingBtn').addEventListener('click', runPathing);
document.getElementById('clearPathBtn').addEventListener('click', clearPath);

document.getElementById('refreshBtn').addEventListener('click', async () => {
  const btn = document.getElementById('refreshBtn');
  btn.disabled = true;
  showToast('Refreshing public garage sale feeds…');
  try {
    const res = await fetch('/api/refresh', { method: 'POST' });
    if (!res.ok) throw new Error('Refresh failed');
    const fresh = await res.json();
    clearPath();
    await loadData(fresh);
    showToast(`Updated: ${fresh.listings?.length || 0} active sales loaded.`);
  } catch (err) {
    showToast(`Refresh error: ${err.message}`);
  } finally {
    btn.disabled = false;
  }
});

// Boot
loadHearts();
loadData().catch((err) => {
  showToast(`Could not load listings: ${err.message}`);
});
