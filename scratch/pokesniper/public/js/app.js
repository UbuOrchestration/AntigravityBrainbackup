/**
 * PokéSniper — Modern Sealed Snipedex Frontend Controller
 * Connects directly to http://localhost:8767/api (with embedded-snapshot fallback if opened offline as standalone HTML).
 * Every referenced product links directly to its live product sales page (`productUrl`) for 1-click Offer / Buy It Now.
 */

const API_BASE = window.location.protocol === 'file:'
  ? 'http://localhost:8767'
  : '';

const state = {
  activeTab: 'margins',
  tiersData: null,
  radarData: null,
  soldData: null,
  marginsData: null,
  bulkData: null,
  fbOrlandoData: null,
  bulkFlagFilter: 'ALL',
  modalSetCode: null,
  filters: {
    q: '',
    marketplace: 'ALL',
    tier: 'ALL',
    setCode: 'ALL',
    formatId: 'ALL',
    verdict: 'ALL',
    bestOfferOnly: false,
    regularOnly: false,
    includeWatch: false,
    sort: 'score-desc'
  }
};

function renderSellerBadgeHtml(item) {
  if (!item) return '';
  const reason = esc(item.sellerReason || '');
  if (item.isRegularPerson) {
    return `<span class="seller-badge seller-regular" title="${reason}">👤 REGULAR PERSON</span>`;
  }
  if (item.sellerType === 'CASUAL_SELLER') {
    return `<span class="seller-badge seller-casual" title="${reason}">🏷️ ${esc(item.sellerBadge || 'RESELLER')}</span>`;
  }
  return `<span class="seller-badge seller-shop" title="${reason}">🏪 ${esc(item.sellerBadge || 'SHOP / SCALPER')}</span>`;
}

function mktBadgeClass(mkt) {
  const m = String(mkt || '').toLowerCase();
  if (m.includes('32825') || m.includes('craigslist') || m.includes('facebook')) return 'mkt-badge-local';
  if (m.includes('posh')) return 'mkt-badge-poshmark';
  if (m.includes('merc')) return 'mkt-badge-mercari';
  if (m.includes('depop')) return 'mkt-badge-depop';
  return 'mkt-badge-ebay';
}

function mktShortLabel(mkt) {
  const m = String(mkt || '');
  if (m.toLowerCase().includes('ebay')) return 'eBay';
  return m || 'eBay';
}

function fmtUsd(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return '$' + n.toFixed(2);
}

function fmtPct(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return (n > 0 ? `+${n.toFixed(1)}%` : `${n.toFixed(1)}%`);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-view').forEach(sec => {
    sec.classList.toggle('active', sec.id === `view-${tabName}`);
  });
}

async function fetchAllData() {
  try {
    const maxWin = document.getElementById('margins-window-filter')?.value || '6';
    const [tiersRes, radarRes, soldRes, marginsRes, bulkRes, fbRes, healthRes] = await Promise.all([
      fetch(`${API_BASE}/api/tiers`),
      fetch(`${API_BASE}/api/radar?includeWatch=true`),
      fetch(`${API_BASE}/api/sold-comps`),
      fetch(`${API_BASE}/api/margins?maxSoldPct=${encodeURIComponent(maxWin)}`),
      fetch(`${API_BASE}/api/bulk-orlando`),
      fetch(`${API_BASE}/api/facebook-orlando`),
      fetch(`${API_BASE}/api/health`)
    ]);
    if (!tiersRes.ok || !radarRes.ok) throw new Error('API unavailable');

    state.tiersData = await tiersRes.json();
    state.radarData = await radarRes.json();
    state.soldData = soldRes.ok ? await soldRes.json() : { rows: [] };
    state.marginsData = marginsRes.ok ? await marginsRes.json() : { items: [] };
    state.bulkData = bulkRes.ok ? await bulkRes.json() : { bulkItems: [], orlandoItems: [], counts: {} };
    state.fbOrlandoData = fbRes.ok ? await fbRes.json() : { listings: [], counts: {} };
    const health = await healthRes.json();

    const dot = document.getElementById('api-dot');
    const txt = document.getElementById('api-status-text');
    dot.classList.toggle('online', Boolean(health.ebayConfigured));
    txt.textContent = health.ebayConfigured ? '4-MKT LIVE :8767' : 'OFFLINE CACHE';

    populateDropdowns();
    renderAll();
  } catch (err) {
    // Fallback to embedded snapshot when opened as standalone file while server is stopped
    const snapEl = document.getElementById('embedded-snapshot');
    if (snapEl && snapEl.textContent && snapEl.textContent.trim() !== 'null') {
      try {
        const snap = JSON.parse(snapEl.textContent);
        state.tiersData = snap.tiersData;
        state.radarData = snap.radarData;
        state.soldData = snap.soldData || { rows: [] };
        state.marginsData = snap.marginsData || { items: [] };
        state.bulkData = snap.bulkData || { bulkItems: [], orlandoItems: [], counts: {} };
        state.fbOrlandoData = snap.fbOrlandoData || { listings: [], counts: {} };
        document.getElementById('api-status-text').textContent = 'SNAPSHOT MODE';
        populateDropdowns();
        renderAll();
        return;
      } catch {}
    }
    document.getElementById('api-status-text').textContent = 'START :8767 SERVER';
  }
}

function populateDropdowns() {
  if (!state.tiersData) return;
  const setSel = document.getElementById('filter-set');
  const fmtSel = document.getElementById('filter-format');

  const curSet = state.filters.setCode;
  setSel.innerHTML = '<option value="ALL">All 23 Modern Sets</option>' +
    state.tiersData.allSets.map(s =>
      `<option value="${esc(s.code)}">[${esc(s.tier)}] ${esc(s.name)} #${esc(s.code)} (${s.radarCount})</option>`
    ).join('');
  setSel.value = curSet;

  const curFmt = state.filters.formatId;
  fmtSel.innerHTML = '<option value="ALL">All 6 Sealed Formats</option>' +
    state.tiersData.formats.map(f =>
      `<option value="${esc(f.id)}">[${esc(f.tier)}] ${esc(f.shortName)} (${f.radarCount})</option>`
    ).join('');
  fmtSel.value = curFmt;
}

function renderAll() {
  if (!state.tiersData || !state.radarData) return;
  renderKpisAndBadges();
  renderMarginsBoard();
  renderFacebookOrlandoSubsection();
  renderTierList();
  renderRadarGrid();
  renderBulkAndOrlandoViews();
  renderSoldCompsTable();
  renderHuntMatrix();
  renderBlockedJunk();
}

function renderKpisAndBadges() {
  const kpis = state.radarData.kpis || {};
  const totalRadar = state.tiersData.totalRadarCount || 0;
  const blockedTotal = state.tiersData.totalBlockedCount || 0;
  const mc = state.tiersData.marketplaceCounts || {};

  document.getElementById('badge-tier-radar').textContent = totalRadar;
  document.getElementById('badge-grid-radar').textContent = totalRadar;
  document.getElementById('badge-junk-count').textContent = blockedTotal;
  const soldBadge = document.getElementById('badge-sold-count');
  if (soldBadge) soldBadge.textContent = (state.soldData?.rows || []).length;
  const marginsBadge = document.getElementById('badge-margins-count');
  if (marginsBadge) marginsBadge.textContent = (state.marginsData?.items || []).length;
  const bulkBadge = document.getElementById('badge-bulk-count');
  if (bulkBadge) bulkBadge.textContent = state.bulkData?.counts?.totalBulkAndCollections || 0;
  const orlBadge = document.getElementById('badge-orlando-count');
  if (orlBadge) orlBadge.textContent = (state.bulkData?.counts?.orlandoLocalCount || 0) + (state.fbOrlandoData?.counts?.total || 0);

  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('mkt-cnt-all', `(${totalRadar})`);
  setTxt('mkt-cnt-ebay', `(${mc['eBay US'] || 0})`);
  setTxt('mkt-cnt-posh', `(${mc['Poshmark'] || 0})`);
  setTxt('mkt-cnt-merc', `(${mc['Mercari'] || 0})`);
  setTxt('mkt-cnt-depop', `(${mc['Depop'] || 0})`);

  document.getElementById('kpi-radar-total').textContent = totalRadar;
  const regKpi = document.getElementById('kpi-regular-person');
  if (regKpi) regKpi.textContent = kpis.regularPersonCount ?? 0;
  document.getElementById('kpi-sub-msrp').textContent = kpis.subMsrpCount ?? 0;
  document.getElementById('kpi-best-offer').textContent = kpis.bestOfferCount ?? 0;
  document.getElementById('kpi-blocked-total').textContent = blockedTotal;

  const packEl = document.getElementById('kpi-lowest-pack');
  const packLink = document.getElementById('kpi-lowest-pack-link');
  if (kpis.lowestPricePerPack) {
    packEl.textContent = `${fmtUsd(kpis.lowestPricePerPack)}/pk`;
    if (kpis.lowestPackUrl) {
      packLink.href = kpis.lowestPackUrl;
      packLink.title = kpis.lowestPackSet || 'Open lowest $/pack listing';
      packLink.classList.remove('hidden');
    }
  } else {
    packEl.textContent = '—';
    packLink.classList.add('hidden');
  }

  const stamp = state.tiersData.scannedAt
    ? new Date(state.tiersData.scannedAt).toLocaleString()
    : 'Pending initial scan...';
  document.getElementById('last-scan-label').textContent = `Live Scan: ${stamp}`;
}

function msrpProxClass(vsMsrpPct) {
  if (vsMsrpPct <= 0) return 'msrp-sub';
  if (vsMsrpPct <= 25) return 'msrp-near';
  if (vsMsrpPct <= 60) return 'msrp-mid';
  return 'msrp-high';
}

async function reloadMarginsWindow() {
  try {
    const maxWin = document.getElementById('margins-window-filter')?.value || '6';
    const res = await fetch(`${API_BASE}/api/margins?maxSoldPct=${encodeURIComponent(maxWin)}`);
    if (res.ok) {
      state.marginsData = await res.json();
      const marginsBadge = document.getElementById('badge-margins-count');
      if (marginsBadge) marginsBadge.textContent = (state.marginsData?.items || []).length;
      renderMarginsBoard();
    }
  } catch {}
}

function renderMarginsBoard() {
  const tbody = document.getElementById('margins-leaderboard-tbody');
  const spotlightRow = document.getElementById('spotlight-cards-row');
  const rawItems = [...(state.marginsData?.items || [])];

  const mktFilter = document.getElementById('margins-mkt-filter')?.value || 'ALL';
  const regOnly = Boolean(document.getElementById('margins-regular-only')?.checked);
  const sortMode = document.getElementById('margins-sort-mode')?.value || 'msrp-closest';
  const q = (document.getElementById('margins-search')?.value || '').trim().toLowerCase();

  let list = rawItems.filter(it => {
    if (regOnly && !it.isRegularPerson) return false;
    if (mktFilter !== 'ALL' && (it.marketplace || 'eBay US') !== mktFilter) return false;
    if (q && !(
      it.title.toLowerCase().includes(q) ||
      it.setName.toLowerCase().includes(q) ||
      it.setCode.toLowerCase().includes(q) ||
      it.formatShort.toLowerCase().includes(q) ||
      (it.marketplace || '').toLowerCase().includes(q)
    )) return false;
    return true;
  });

  if (sortMode === 'sold-tightest') {
    list.sort((a, b) => a.absSoldPct - b.absSoldPct || a.vsMsrpPct - b.vsMsrpPct);
  } else if (sortMode === 'sold-deepest') {
    list.sort((a, b) => a.vsSoldPct - b.vsSoldPct || a.vsMsrpPct - b.vsMsrpPct);
  } else if (sortMode === 'pack-asc') {
    list.sort((a, b) => a.pricePerPack - b.pricePerPack || a.vsMsrpPct - b.vsMsrpPct);
  } else {
    // Default: Closest to MSRP (and Sub-MSRP) moved straight to the top!
    list.sort((a, b) => a.vsMsrpPct - b.vsMsrpPct || a.vsSoldPct - b.vsSoldPct);
  }

  const subMsrpCnt = list.filter(x => x.vsMsrpPct <= 0).length;
  const nearMsrpCnt = list.filter(x => x.vsMsrpPct <= 25).length;
  const regCnt = list.filter(x => x.isRegularPerson).length;
  const sumPill = document.getElementById('margins-summary-pill');
  if (sumPill) {
    sumPill.textContent = `${regCnt} 👤 Regular Person · ${subMsrpCnt} Sub-MSRP · ${nearMsrpCnt} Near-MSRP`;
  }

  // Also populate Top 6 Mini Spotlight inside Desirability Tier List tab
  if (spotlightRow) {
    const top6 = [...rawItems].sort((a, b) => a.vsMsrpPct - b.vsMsrpPct || a.vsSoldPct - b.vsSoldPct).slice(0, 6);
    spotlightRow.innerHTML = top6.map((it, idx) => {
      const mktLbl = mktShortLabel(it.marketplace);
      return `
        <div class="spotlight-mini-card">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;margin-bottom:5px;flex-wrap:wrap;">
              <span class="msrp-prox-pill ${msrpProxClass(it.vsMsrpPct)}">${it.vsMsrpPct <= 0 ? `${fmtPct(it.vsMsrpPct)} MSRP` : `${fmtPct(it.vsMsrpPct)} vs MSRP`}</span>
              ${renderSellerBadgeHtml(it)}
            </div>
            <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="snipe-title-link" style="font-size:12.4px;">
              #${idx + 1} [${esc(mktLbl)}] ${esc(it.setName)} — ${esc(it.formatShort)}
            </a>
            <div class="mono muted" style="font-size:11px;">
              Landed <strong class="text-teal">${fmtUsd(it.landedPrice)}</strong> · MSRP ${fmtUsd(it.msrp)} · SOLD ${fmtUsd(it.soldPrice)} (${fmtPct(it.vsSoldPct)})
            </div>
          </div>
          <div style="display:flex;gap:6px;padding-top:4px;">
            <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="btn btn-sm ${it.acceptsBestOffer ? 'btn-offer' : 'btn-buy'}" style="flex:1;">
              ${it.acceptsBestOffer ? 'Offer' : 'Buy'} on ${esc(mktLbl)} ↗
            </a>
            ${it.ebaySoldUrl ? `<a href="${esc(it.ebaySoldUrl)}" target="_blank" rel="noopener" class="btn btn-sm btn-secondary" title="Verify eBay SOLD"><i class="fa-solid fa-gavel"></i></a>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  if (!tbody) return;
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted" style="text-align:center;padding:26px;">No sealed listings match this MSRP × eBay SOLD margin filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((it, idx) => {
    const mktLbl = mktShortLabel(it.marketplace);
    const shipNote = it.shipping > 0
      ? `${fmtUsd(it.price)} + ${it.shippingEstimated ? '~' : ''}${fmtUsd(it.shipping)}`
      : `${fmtUsd(it.price)} FREE ship`;
    const msrpDiffStr = it.msrpDiffDollar <= 0
      ? `${fmtUsd(Math.abs(it.msrpDiffDollar))} UNDER MSRP`
      : `+${fmtUsd(it.msrpDiffDollar)} over MSRP`;
    const soldDiffStr = it.soldDiffDollar <= 0
      ? `${fmtUsd(Math.abs(it.soldDiffDollar))} BELOW SOLD`
      : `+${fmtUsd(it.soldDiffDollar)} vs SOLD`;

    return `
      <tr>
        <td class="mono muted"><strong>#${idx + 1}</strong></td>
        <td>
          <div style="display:flex;align-items:center;gap:5px;margin-bottom:4px;flex-wrap:wrap;">
            <span class="tier-pill tier-${esc(it.setTier)}">${esc(it.setTier)}</span>
            <span class="mkt-badge ${mktBadgeClass(it.marketplace)}">${esc(mktLbl)}</span>
            ${renderSellerBadgeHtml(it)}
          </div>
          <strong>${esc(it.setName)}</strong> <span class="mono text-teal" style="font-size:11px;">#${esc(it.setCode)}</span>
          <div class="muted" style="font-size:11px;">${esc(it.formatShort)} (${it.packs}pk · ${fmtUsd(it.pricePerPack)}/pk)</div>
        </td>
        <td style="max-width:300px;">
          <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="snipe-title-link" style="margin-bottom:2px;">
            ${esc(it.title)}
          </a>
          <div class="muted" style="font-size:11px;">Seller: ${esc(it.sellerUsername)}${it.recommendedOffer ? ` · <span class="text-amber">Target Offer: ${fmtUsd(it.recommendedOffer)}</span>` : ''}</div>
        </td>
        <td class="mono muted">${fmtUsd(it.msrp)}</td>
        <td>
          <span class="msrp-prox-pill ${msrpProxClass(it.vsMsrpPct)}">
            ${it.vsMsrpPct <= 0 ? '★ ' : ''}${fmtPct(it.vsMsrpPct)} vs MSRP
          </span>
          <div class="muted mono" style="font-size:10.5px;margin-top:3px;">${esc(msrpDiffStr)}</div>
        </td>
        <td>
          <div class="mono text-teal" style="font-weight:700;font-size:13.8px;">${fmtUsd(it.landedPrice)}</div>
          <div class="muted mono" style="font-size:10.5px;">${esc(shipNote)}</div>
        </td>
        <td>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="mono"><strong>${fmtUsd(it.soldPrice)}</strong></span>
            <span class="sold-margin-pill ${it.vsSoldPct <= 0 ? 'sold-under' : 'sold-tight'}">${fmtPct(it.vsSoldPct)}</span>
          </div>
          <div class="muted mono" style="font-size:10.5px;margin-top:3px;">${esc(soldDiffStr)}</div>
        </td>
        <td class="text-right">
          <div style="display:inline-flex;gap:6px;align-items:center;">
            <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="btn btn-sm ${it.acceptsBestOffer ? 'btn-offer' : 'btn-buy'}">
              ${it.acceptsBestOffer ? 'Offer / Buy' : 'Buy Now'} ↗
            </a>
            ${it.ebaySoldUrl ? `<a href="${esc(it.ebaySoldUrl)}" target="_blank" rel="noopener" class="btn btn-sm btn-secondary" title="Open recent eBay SOLD listings (LH_Sold=1)"><i class="fa-solid fa-gavel"></i> SOLD ↗</a>` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function renderTierList() {
  const { formats, setTiers, totalRadarCount } = state.tiersData;

  document.getElementById('format-total-badge').textContent = `(${totalRadarCount})`;
  document.getElementById('sets-total-badge').textContent = `(${totalRadarCount})`;

  // 1. Sealed Box / Pack Format Priority Table
  const ftbody = document.getElementById('format-priority-tbody');
  ftbody.innerHTML = formats.map(f => {
    const hasLive = f.radarCount > 0;
    const mktTag = mktShortLabel(f.bestMarketplace);
    const directLinkHtml = hasLive && f.bestProductUrl
      ? `<a href="${esc(f.bestProductUrl)}" target="_blank" rel="noopener" class="direct-buy-chip" onclick="event.stopPropagation();" title="${esc(f.bestTitle)}">
           <span class="mkt-badge ${mktBadgeClass(f.bestMarketplace)}">${esc(mktTag)}</span> From ${fmtUsd(f.bestLandedPrice)} landed · Buy/Offer ↗
         </a>`
      : `<a href="${esc(f.huntLinks.ebayBestOffer)}" target="_blank" rel="noopener" class="hunt-pill offer" onclick="event.stopPropagation();">
           Hunt Best Offers ↗
         </a>`;

    return `
      <tr class="clickable-row" data-format-jump="${esc(f.id)}" data-has-live="${hasLive ? '1' : '0'}">
        <td><span class="tier-pill tier-${esc(f.tier)}">${esc(f.tier)}</span></td>
        <td><strong>${esc(f.name)}</strong></td>
        <td class="mono">${esc(f.msrpDisplay)}</td>
        <td class="muted">${esc(f.whySnipe)}</td>
        <td>${directLinkHtml}</td>
        <td class="text-right">
          <span class="avail-badge ${hasLive ? 'avail-live' : 'avail-zero'}">(${f.radarCount})</span>
        </td>
      </tr>
    `;
  }).join('');

  ftbody.querySelectorAll('tr[data-format-jump]').forEach(row => {
    row.addEventListener('click', () => {
      const fmtId = row.dataset.formatJump;
      const hasLive = row.dataset.hasLive === '1';
      if (hasLive) {
        applyFilterAndJump({ formatId: fmtId, setCode: 'ALL', tier: 'ALL' });
      } else {
        const fmt = formats.find(x => x.id === fmtId);
        if (fmt) window.open(fmt.huntLinks.ebayNewlyListed, '_blank', 'noopener');
      }
    });
  });

  // 2. Modern Set Desirability Tier Bands (All 23 Sets)
  const container = document.getElementById('set-tiers-container');
  container.innerHTML = setTiers.map(group => {
    const cardsHtml = group.sets.map(s => {
      const hasLive = s.radarCount > 0;
      const shieldHtml = s.blockedNote
        ? `<span class="trap-shield-tag" title="Excluded from (#) count"><i class="fa-solid fa-ban"></i> ${esc(s.blockedNote)}</span>`
        : `<span class="muted mono" style="font-size:10.5px;">${s.isSpecialSet ? 'Special Set' : 'Mainline'} · ${s.releaseYear}</span>`;

      const bestDealHtml = hasLive && s.bestDeal
        ? `<a href="${esc(s.bestDeal.productUrl)}" target="_blank" rel="noopener" class="direct-buy-chip" onclick="event.stopPropagation();" title="[${esc(s.bestDeal.marketplace)} · ${esc(s.bestDeal.sellerBadge || '')}] ${esc(s.bestDeal.title)}">
             ${s.bestDeal.isRegularPerson ? '<span title="Regular Person Seller">👤</span>' : '<span title="Shop / Reseller">🏪</span>'} <span class="mkt-badge ${mktBadgeClass(s.bestDeal.marketplace)}">${esc(mktShortLabel(s.bestDeal.marketplace))}</span> ${esc(s.bestDeal.formatShort)}: ${fmtUsd(s.bestDeal.landedPrice)} ${s.bestDeal.acceptsBestOffer ? '· Offer ↗' : '· Buy ↗'}
           </a>`
        : `<button class="btn btn-sm btn-ghost" data-open-hunt="${esc(s.code)}" onclick="event.stopPropagation();">
             <i class="fa-solid fa-bolt text-amber"></i> 1-Click Snipe Links
           </button>`;

      return `
        <div class="set-tier-card ${hasLive ? 'has-radar' : ''}" data-set-card="${esc(s.code)}" data-has-live="${hasLive ? '1' : '0'}">
          <div>
            <div class="set-card-top">
              <div>
                <span class="set-card-name">${esc(s.name)}</span>
                <span class="set-card-code mono">#${esc(s.code)}</span>
              </div>
              <span class="avail-badge ${hasLive ? 'avail-live' : 'avail-zero'}" title="${hasLive ? 'Click to view live boxes in Snipedex Grid' : 'Click to open 1-Click Snipe Links'}">(${s.radarCount})</span>
            </div>
            <div class="set-card-meta">${esc(s.headliner)}</div>
          </div>
          <div class="set-card-footer">
            ${shieldHtml}
            ${bestDealHtml}
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="tier-band tier-band-${esc(group.tier)}">
        <div class="tier-band-head">
          <div class="tier-band-title">
            <span class="tier-pill tier-${esc(group.tier)}">${esc(group.tier)}</span>
            <span>${esc(group.label)} <span class="mono text-teal">(${group.radarCount})</span></span>
            <span class="tier-band-sub">— ${esc(group.subtitle)}</span>
          </div>
          <button class="btn btn-sm btn-ghost" data-filter-tier-band="${esc(group.tier)}">
            Filter ${esc(group.tier)}-Tier Grid (${group.radarCount}) →
          </button>
        </div>
        <div class="set-cards-grid">${cardsHtml}</div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('[data-set-card]').forEach(card => {
    card.addEventListener('click', () => {
      const code = card.dataset.setCard;
      const hasLive = card.dataset.hasLive === '1';
      if (hasLive) {
        applyFilterAndJump({ setCode: code, formatId: 'ALL', tier: 'ALL' });
      } else {
        openHuntModal(code);
      }
    });
  });

  container.querySelectorAll('[data-open-hunt]').forEach(btn => {
    btn.addEventListener('click', () => openHuntModal(btn.dataset.openHunt));
  });

  container.querySelectorAll('[data-filter-tier-band]').forEach(btn => {
    btn.addEventListener('click', () => {
      applyFilterAndJump({ tier: btn.dataset.filterTierBand, setCode: 'ALL', formatId: 'ALL' });
    });
  });
}

function applyFilterAndJump({ tier = 'ALL', setCode = 'ALL', formatId = 'ALL', marketplace = 'ALL' }) {
  state.filters.tier = tier;
  state.filters.setCode = setCode;
  state.filters.formatId = formatId;
  state.filters.marketplace = marketplace;
  state.filters.verdict = 'ALL';
  state.filters.q = '';

  document.getElementById('radar-search').value = '';
  document.getElementById('filter-tier').value = tier;
  document.getElementById('filter-set').value = setCode;
  document.getElementById('filter-format').value = formatId;
  const mSel = document.getElementById('filter-marketplace');
  if (mSel) mSel.value = marketplace;
  syncMarketPillUi();
  document.getElementById('filter-verdict').value = 'ALL';

  switchTab('radar');
  renderRadarGrid();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function syncMarketPillUi() {
  document.querySelectorAll('.mkt-filter-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mkt === state.filters.marketplace);
  });
}

function getFilteredRadarItems() {
  if (!state.radarData) return [];
  const base = state.filters.includeWatch
    ? [...(state.radarData.items || [])]
    : (state.radarData.items || []).filter(i => i.verdict !== 'MARKET_WATCH');

  let list = base;
  const f = state.filters;

  if (f.marketplace && f.marketplace !== 'ALL') list = list.filter(i => (i.marketplace || 'eBay US') === f.marketplace);
  if (f.tier !== 'ALL') list = list.filter(i => i.setTier === f.tier);
  if (f.setCode !== 'ALL') list = list.filter(i => i.setCode === f.setCode);
  if (f.formatId !== 'ALL') list = list.filter(i => i.formatId === f.formatId);
  if (f.verdict !== 'ALL') list = list.filter(i => i.verdict === f.verdict);
  if (f.bestOfferOnly) list = list.filter(i => i.acceptsBestOffer);
  if (f.regularOnly) list = list.filter(i => i.isRegularPerson);
  if (f.q.trim()) {
    const q = f.q.trim().toLowerCase();
    list = list.filter(i =>
      i.title.toLowerCase().includes(q) ||
      i.setName.toLowerCase().includes(q) ||
      i.setCode.toLowerCase().includes(q) ||
      i.formatName.toLowerCase().includes(q) ||
      (i.marketplace || '').toLowerCase().includes(q) ||
      (i.sellerUsername || '').toLowerCase().includes(q)
    );
  }

  list = [...list];
  if (f.sort === 'market-pct-asc') list.sort((a, b) => a.vsMarketPct - b.vsMarketPct);
  else if (f.sort === 'msrp-pct-asc') list.sort((a, b) => a.vsMsrpPct - b.vsMsrpPct);
  else if (f.sort === 'pack-asc') list.sort((a, b) => a.pricePerPack - b.pricePerPack);
  else if (f.sort === 'price-asc') list.sort((a, b) => a.landedPrice - b.landedPrice);
  else list.sort((a, b) => b.snipeScore - a.snipeScore || a.vsMarketPct - b.vsMarketPct);

  return list;
}

function renderRadarGrid() {
  const items = getFilteredRadarItems();
  const grid = document.getElementById('radar-grid');
  const banner = document.getElementById('active-filter-banner');

  const hasFilter = state.filters.marketplace !== 'ALL' || state.filters.tier !== 'ALL' || state.filters.setCode !== 'ALL' ||
    state.filters.formatId !== 'ALL' || state.filters.verdict !== 'ALL' ||
    state.filters.bestOfferOnly || state.filters.regularOnly || Boolean(state.filters.q.trim());

  if (hasFilter) {
    const parts = [];
    if (state.filters.regularOnly) parts.push('👤 Regular Person Only');
    if (state.filters.marketplace !== 'ALL') parts.push(state.filters.marketplace);
    if (state.filters.tier !== 'ALL') parts.push(`Tier ${state.filters.tier}`);
    if (state.filters.setCode !== 'ALL') parts.push(`Set #${state.filters.setCode}`);
    if (state.filters.formatId !== 'ALL') parts.push(`Format ${state.filters.formatId}`);
    if (state.filters.verdict !== 'ALL') parts.push(state.filters.verdict);
    if (state.filters.bestOfferOnly) parts.push('Best Offer Only');
    if (state.filters.q.trim()) parts.push(`"${state.filters.q.trim()}"`);
    document.getElementById('active-filter-text').textContent = `Showing ${items.length} live sealed listing(s) for: ${parts.join(' · ')}`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  if (items.length === 0) {
    const targetCode = state.filters.setCode !== 'ALL' ? state.filters.setCode : null;
    grid.innerHTML = `
      <div class="empty-state">
        <h3 style="margin-bottom:6px;">No Live Sealed Snipes Match This Filter Right Now</h3>
        <p class="muted" style="margin-bottom:14px;">Open/empty boxes and counterfeit traps were excluded. Launch 1-Click Cross-Market Snipe Links or run a live deep scan.</p>
        <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
          ${targetCode ? `<button class="btn btn-primary" onclick="openHuntModal('${esc(targetCode)}')"><i class="fa-solid fa-bolt"></i> Open #${esc(targetCode)} 1-Click Snipe Links</button>` : ''}
          <button class="btn btn-secondary" onclick="resetAllFilters()"><i class="fa-solid fa-rotate-left"></i> Show All Live Radar Deals</button>
        </div>
      </div>
    `;
    return;
  }

  grid.innerHTML = items.map(item => {
    const shipPrefix = item.shippingEstimated ? '~' : '';
    const shipSuffix = item.shippingEstimated ? ' est. ship' : ' ship';
    const shipText = item.shipping > 0
      ? `${fmtUsd(item.price)} + ${shipPrefix}${fmtUsd(item.shipping)}${shipSuffix}`
      : `${fmtUsd(item.price)} · FREE ship`;
    const mktClass = item.vsMarketPct <= -8 ? 'text-green' : (item.vsMarketPct <= 0 ? 'text-teal' : 'text-amber');
    const msrpClass = item.vsMsrpPct <= 0 ? 'text-green' : 'muted';
    const imgHtml = item.imageUrl
      ? `<img src="${esc(item.imageUrl)}" alt="${esc(item.setName)}" loading="lazy" />`
      : `<i class="fa-solid fa-box-open text-teal" style="font-size:26px;"></i>`;

    const mktLabel = mktShortLabel(item.marketplace);
    const offerBanner = item.acceptsBestOffer && item.recommendedOffer
      ? `<div class="snipe-offer-hint">
           <span><i class="fa-solid fa-hand-holding-dollar"></i> <strong>Make Offer Active</strong> — Target Offer:</span>
           <span class="mono"><strong>${fmtUsd(item.recommendedOffer)}</strong></span>
         </div>`
      : '';

    const ctaBtnClass = item.acceptsBestOffer ? 'btn btn-offer btn-main-cta' : 'btn btn-buy btn-main-cta';
    const ctaBtnLabel = item.acceptsBestOffer
      ? `<i class="fa-solid fa-bolt"></i> Offer / Buy on ${esc(mktLabel)} ↗`
      : `<i class="fa-solid fa-cart-shopping"></i> Buy on ${esc(mktLabel)} (${fmtUsd(item.landedPrice)}) ↗`;

    return `
      <article class="snipe-card">
        <div>
          <div class="snipe-card-top">
            <a href="${esc(item.productUrl)}" target="_blank" rel="noopener" class="snipe-thumb-link" title="Open direct ${esc(mktLabel)} product sales page">
              ${imgHtml}
            </a>
            <div class="snipe-info">
              <div class="snipe-badges-row">
                <span class="tier-pill tier-${esc(item.setTier)}">${esc(item.setTier)}</span>
                <span class="mkt-badge ${mktBadgeClass(item.marketplace)}">${esc(mktLabel)}</span>
                ${renderSellerBadgeHtml(item)}
                <span class="verdict-chip verdict-${esc(item.verdict)}">${esc(item.verdictLabel)}</span>
                <span class="mono muted" style="font-size:11px;">#${esc(item.setCode)}</span>
              </div>
              <a href="${esc(item.productUrl)}" target="_blank" rel="noopener" class="snipe-title-link" title="Open live ${esc(mktLabel)} listing page to buy or offer">
                ${esc(item.title)}
              </a>
              <div class="snipe-seller">
                <span><i class="fa-solid fa-box"></i> ${esc(item.formatShort)}</span>
                <span>·</span>
                <span><i class="fa-solid fa-store"></i> ${esc(item.sellerUsername)}${item.marketplace === 'eBay US' ? ` (${item.sellerFeedbackPct}%)` : ''}</span>
              </div>
            </div>
          </div>

          <div class="snipe-metrics">
            <div class="metric-box">
              <span class="metric-lbl">Landed Cost</span>
              <span class="metric-val text-teal">${fmtUsd(item.landedPrice)}</span>
              <span class="metric-sub">${esc(shipText)}</span>
            </div>
            <div class="metric-box">
              <span class="metric-lbl">Per Pack (${item.packs}pk)</span>
              <span class="metric-val">${fmtUsd(item.pricePerPack)}/pk</span>
              <span class="metric-sub ${msrpClass}">${fmtPct(item.vsMsrpPct)} vs MSRP (${fmtUsd(item.msrp)})</span>
            </div>
            <div class="metric-box">
              <span class="metric-lbl">vs SOLD Comp</span>
              <span class="metric-val ${mktClass}">${fmtPct(item.vsMarketPct)}</span>
              <span class="metric-sub">Sold ${fmtUsd(item.completedSoldPrice || item.marketEst)}${item.ebayLowestLanded && item.marketplace !== 'eBay US' ? ` · eBay ${fmtUsd(item.ebayLowestLanded)}` : ''}</span>
            </div>
          </div>
          ${offerBanner}
        </div>

        <div class="snipe-actions">
          <a href="${esc(item.productUrl)}" target="_blank" rel="noopener" class="${ctaBtnClass}">
            ${ctaBtnLabel}
          </a>
          ${item.ebaySoldUrl ? `<a href="${esc(item.ebaySoldUrl)}" target="_blank" rel="noopener" class="btn btn-secondary" title="Open recent eBay SOLD listings (LH_Sold=1) for this exact box"><i class="fa-solid fa-gavel"></i> SOLD ↗</a>` : ''}
          <button class="btn btn-danger-ghost" data-junk-id="${esc(item.id)}" title="Move this listing to Junk (exclude from Radar)">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('[data-junk-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.junkId;
      const item = (state.radarData.items || []).find(x => String(x.id) === String(id));
      moveListingToJunk(id, item);
    });
  });
}

function renderFlagChipsHtml(flags) {
  return (flags || []).map(fl => {
    if (fl === 'NEW THIS HOUR') return `<span class="flag-chip flag-NEW">✨ NEW THIS HOUR</span>`;
    if (fl === 'CHILDHOOD') return `<span class="flag-chip flag-CHILDHOOD">🔥 CHILDHOOD</span>`;
    if (fl === 'VINTAGE') return `<span class="flag-chip flag-VINTAGE">⚡ VINTAGE</span>`;
    if (fl === 'BINDER') return `<span class="flag-chip flag-BINDER">📒 BINDER</span>`;
    if (fl === 'ORLANDO 32825') return `<span class="flag-chip flag-ORLANDO">📍 ORLANDO 32825</span>`;
    if (fl === 'SEALED') return `<span class="flag-chip flag-SEALED">🎯 SEALED</span>`;
    return `<span class="flag-chip flag-BULK">📦 BULK</span>`;
  }).join('');
}

function renderBulkItemCardHtml(it) {
  const mktLbl = mktShortLabel(it.marketplace);
  const shipStr = it.shipping === 0
    ? `${fmtUsd(it.price)} · $0 Pickup / Free Ship`
    : `${fmtUsd(it.price)} + ${it.shippingEstimated ? '~' : ''}${fmtUsd(it.shipping)} ship`;
  const cardsTelemetry = it.estCards
    ? `~${it.estCards.toLocaleString()} cards (${fmtUsd(it.pricePerCard)}/card)`
    : (it.isBinder ? 'Full Binder / Collection' : 'Multi-Card Bulk Lot');
  const imgHtml = it.imageUrl
    ? `<img src="${esc(it.imageUrl)}" alt="${esc(it.title)}" loading="lazy" />`
    : `<i class="fa-solid fa-book-open text-amber" style="font-size:24px;"></i>`;

  return `
    <article class="snipe-card" style="${it.isChildhood ? 'border-color:rgba(245,158,11,0.55);' : (it.isVintage ? 'border-color:rgba(168,85,247,0.42);' : '')}">
      <div>
        <div class="snipe-card-top">
          <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="snipe-thumb-link">
            ${imgHtml}
          </a>
          <div class="snipe-info">
            <div class="snipe-badges-row">
              <span class="mkt-badge ${mktBadgeClass(it.marketplace)}">${esc(mktLbl)}</span>
              ${renderSellerBadgeHtml(it)}
              ${renderFlagChipsHtml(it.flags)}
            </div>
            <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="snipe-title-link">
              ${esc(it.title)}
            </a>
            <div class="snipe-seller">
              <span><i class="fa-solid fa-location-dot"></i> ${esc(it.location)}</span>
              <span>·</span>
              <span>${esc(it.sellerUsername)}</span>
            </div>
          </div>
        </div>

        <div class="snipe-metrics">
          <div class="metric-box">
            <span class="metric-lbl">Total Cost</span>
            <span class="metric-val text-teal">${fmtUsd(it.landedPrice)}</span>
            <span class="metric-sub">${esc(shipStr)}</span>
          </div>
          <div class="metric-box">
            <span class="metric-lbl">Est. Volume</span>
            <span class="metric-val">${it.estCards ? `${it.estCards.toLocaleString()} cards` : (it.isBinder ? 'Binder' : 'Lot')}</span>
            <span class="metric-sub">${esc(cardsTelemetry)}</span>
          </div>
          <div class="metric-box">
            <span class="metric-lbl">Pickup Priority</span>
            <span class="metric-val ${it.isChildhood ? 'text-amber' : 'text-green'}">${it.priorityScore}/99</span>
            <span class="metric-sub">${it.isChildhood ? 'Eager Childhood' : (it.isVintage ? 'Vintage Era' : 'Bulk Pickup')}</span>
          </div>
        </div>
        ${it.recommendedOffer ? `<div class="snipe-offer-hint"><span><i class="fa-solid fa-hand-holding-dollar"></i> <strong>Suggested Opening Offer:</strong></span><span class="mono"><strong>${fmtUsd(it.recommendedOffer)}</strong></span></div>` : ''}
      </div>

      <div class="snipe-actions">
        <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="btn ${it.isChildhood ? 'btn-offer' : 'btn-buy'} btn-main-cta">
          <i class="fa-solid fa-bolt"></i> ${it.acceptsBestOffer ? 'Offer / Buy' : 'View & Buy'} on ${esc(mktLbl)} ↗
        </a>
        <button class="btn btn-danger-ghost" data-junk-bulk="${esc(it.id)}" title="Dismiss to Junk">
          <i class="fa-solid fa-trash-can"></i>
        </button>
      </div>
    </article>
  `;
}

function renderFacebookOrlandoCardHtml(it) {
  const imgHtml = it.imageUrl
    ? `<img src="${esc(it.imageUrl)}" alt="${esc(it.title)}" loading="lazy" />`
    : `<i class="fa-brands fa-facebook text-blue" style="font-size:26px;"></i>`;
  const soldComparison = it.soldPrice
    ? `${fmtPct(it.vsSoldPct)} vs ${fmtUsd(it.soldPrice)} SOLD`
    : (it.estCards ? `~${it.estCards} cards (${fmtUsd(it.pricePerCard)}/card)` : 'Local $0 Pickup');

  return `
    <article class="snipe-card" style="${it.isNewThisHour ? 'border-color:rgba(0,245,212,0.55);' : ''}">
      <div>
        <div class="snipe-card-top">
          <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="snipe-thumb-link">
            ${imgHtml}
          </a>
          <div class="snipe-info">
            <div class="snipe-badges-row">
              <span class="mkt-badge mkt-badge-local">FB ORLANDO</span>
              ${renderSellerBadgeHtml(it)}
              ${renderFlagChipsHtml(it.flags)}
            </div>
            <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="snipe-title-link">
              ${esc(it.title)}
            </a>
            <div class="snipe-seller">
              <span><i class="fa-solid fa-location-dot"></i> ${esc(it.location)}</span>
              <span>·</span>
              <span>${esc(it.sellerUsername)}</span>
            </div>
          </div>
        </div>
        <div class="snipe-metrics">
          <div class="metric-box">
            <span class="metric-lbl">Local Ask</span>
            <span class="metric-val text-teal">${fmtUsd(it.price)}</span>
            <span class="metric-sub">$0 Local Pickup</span>
          </div>
          <div class="metric-box">
            <span class="metric-lbl">eBay SOLD / Vol</span>
            <span class="metric-val ${it.vsSoldPct !== null && it.vsSoldPct <= 0 ? 'text-green' : ''}">${it.soldPrice ? fmtUsd(it.soldPrice) : (it.estCards ? `${it.estCards} cards` : 'Local Lot')}</span>
            <span class="metric-sub">${esc(soldComparison)}</span>
          </div>
          <div class="metric-box">
            <span class="metric-lbl">Target Offer</span>
            <span class="metric-val text-amber">${fmtUsd(it.recommendedOffer || Math.round(it.price * 0.85))}</span>
            <span class="metric-sub">Cash Pickup</span>
          </div>
        </div>
      </div>
      <div class="snipe-actions">
        <a href="${esc(it.productUrl)}" target="_blank" rel="noopener" class="btn btn-primary btn-main-cta">
          <i class="fa-brands fa-facebook"></i> Open Facebook Listing ↗
        </a>
        ${it.ebaySoldUrl ? `<a href="${esc(it.ebaySoldUrl)}" target="_blank" rel="noopener" class="btn btn-secondary" title="Check eBay SOLD"><i class="fa-solid fa-gavel"></i></a>` : ''}
      </div>
    </article>
  `;
}

function renderFacebookOrlandoSubsection() {
  const fb = state.fbOrlandoData || { listings: [], counts: {} };
  const all = fb.listings || [];
  const regOnly = Boolean(document.getElementById('home-fb-regular-only')?.checked);
  const flagFilter = document.getElementById('home-fb-flag-filter')?.value || 'ALL';

  const stamp = fb.lastSkimmedAt ? new Date(fb.lastSkimmedAt).toLocaleString() : 'Pending next hourly skim';
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('home-fb-count', all.length);
  setTxt('tab-fb-count', all.length);
  setTxt('home-fb-last-skim', `Last Skim: ${stamp}`);
  setTxt('tab-fb-last-skim', `Last Skim: ${stamp}`);

  let filtered = all.filter(it => {
    if (regOnly && !it.isRegularPerson) return false;
    if (flagFilter === 'NEW' && !it.isNewThisHour) return false;
    if (flagFilter === 'CHILDHOOD' && !it.isChildhood) return false;
    if (flagFilter === 'VINTAGE' && !it.isVintage) return false;
    if (flagFilter === 'SEALED' && !it.isSealedBox) return false;
    if (flagFilter === 'BULK' && !it.isBulk) return false;
    return true;
  });

  const hub = fb.facebookOrlandoHub || state.bulkData?.facebookOrlandoHub;
  const quickButtonsHtml = hub?.marketplaceSearches
    ? `<div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:12px;">
         ${hub.marketplaceSearches.slice(0, 4).map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener" class="hunt-pill ebay"><i class="fa-brands fa-facebook"></i> ${esc(s.label)} ↗</a>`).join('')}
       </div>`
    : '';

  const emptyHtml = `
    <div class="empty-state">
      <h3 style="margin-bottom:6px;"><i class="fa-brands fa-facebook text-blue"></i> Local Orlando FL (32825) Facebook Skim Feed Ready</h3>
      <p class="muted">${esc(fb.statusMessage || 'Scheduled hourly (6:00 AM – 2:00 AM ET) to populate live Orlando FL Facebook Marketplace cards.')}</p>
      ${quickButtonsHtml}
    </div>
  `;

  const homeGrid = document.getElementById('home-fb-orlando-grid');
  if (homeGrid) {
    homeGrid.innerHTML = filtered.length > 0 ? filtered.map(renderFacebookOrlandoCardHtml).join('') : emptyHtml;
  }
  const tabGrid = document.getElementById('tab-fb-orlando-grid');
  if (tabGrid) {
    tabGrid.innerHTML = all.length > 0 ? all.map(renderFacebookOrlandoCardHtml).join('') : emptyHtml;
  }
}

function renderBulkAndOrlandoViews() {
  const bd = state.bulkData;
  if (!bd) return;

  const counts = bd.counts || {};
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('bulk-summary-pill', `${counts.regularPersonBulkCount || 0} 👤 Regular Person · ${counts.childhoodCount || 0} Childhood · ${counts.vintageCount || 0} Vintage`);
  setTxt('bf-cnt-all', `(${counts.totalBulkAndCollections || 0})`);
  setTxt('bf-cnt-reg', `(${counts.regularPersonBulkCount || 0})`);
  setTxt('bf-cnt-child', `(${counts.childhoodCount || 0})`);
  setTxt('bf-cnt-vint', `(${counts.vintageCount || 0})`);
  setTxt('bf-cnt-bind', `(${counts.binderCount || 0})`);
  setTxt('bf-cnt-orl', `(${(bd.bulkItems || []).filter(i => i.isOrlandoLocal).length})`);

  // Filter Bulk & Collections Grid
  const bq = (document.getElementById('bulk-search')?.value || '').trim().toLowerCase();
  const bmkt = document.getElementById('bulk-mkt-filter')?.value || 'ALL';
  const bsort = document.getElementById('bulk-sort')?.value || 'priority';

  let blist = [...(bd.bulkItems || [])].filter(it => {
    if (state.bulkFlagFilter === 'REGULAR' && !it.isRegularPerson) return false;
    if (state.bulkFlagFilter === 'CHILDHOOD' && !it.isChildhood) return false;
    if (state.bulkFlagFilter === 'VINTAGE' && !it.isVintage) return false;
    if (state.bulkFlagFilter === 'BINDER' && !it.isBinder) return false;
    if (state.bulkFlagFilter === 'ORLANDO' && !it.isOrlandoLocal) return false;
    if (bmkt !== 'ALL' && it.marketplace !== bmkt) return false;
    if (bq && !(it.title.toLowerCase().includes(bq) || (it.location || '').toLowerCase().includes(bq) || it.flags.join(' ').toLowerCase().includes(bq))) return false;
    return true;
  });

  if (bsort === 'ppc-asc') {
    blist.sort((a, b) => (a.pricePerCard ?? 999) - (b.pricePerCard ?? 999) || a.landedPrice - b.landedPrice);
  } else if (bsort === 'price-asc') {
    blist.sort((a, b) => a.landedPrice - b.landedPrice);
  } else if (bsort === 'cards-desc') {
    blist.sort((a, b) => (b.estCards || 0) - (a.estCards || 0));
  } else {
    blist.sort((a, b) => (b.isChildhood ? 1 : 0) - (a.isChildhood ? 1 : 0) || b.priorityScore - a.priorityScore || a.landedPrice - b.landedPrice);
  }

  const bulkGrid = document.getElementById('bulk-cards-grid');
  if (bulkGrid) {
    bulkGrid.innerHTML = blist.length > 0
      ? blist.map(renderBulkItemCardHtml).join('')
      : `<div class="empty-state"><p class="muted">No bulk, vintage, or childhood lots match the current filter.</p></div>`;

    bulkGrid.querySelectorAll('[data-junk-bulk]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.junkBulk;
        const item = (bd.bulkItems || []).find(x => String(x.id) === String(id));
        moveListingToJunk(id, item);
      });
    });
  }

  // Render Facebook Marketplace Orlando 32825 Hub + Live Orlando 32825 Local Pickups
  const hub = bd.facebookOrlandoHub;
  if (hub) {
    const fbNote = document.getElementById('fb-orlando-note');
    if (fbNote && bd.facebookNote) fbNote.textContent = bd.facebookNote;

    const fbSearches = document.getElementById('fb-orlando-searches');
    if (fbSearches) {
      fbSearches.innerHTML = (hub.marketplaceSearches || []).map(s => `
        <div class="spotlight-mini-card">
          <div>
            <span class="flag-chip ${s.tag === 'CHILDHOOD' ? 'flag-CHILDHOOD' : (s.tag === 'VINTAGE' ? 'flag-VINTAGE' : 'flag-ORLANDO')}" style="margin-bottom:6px;">${esc(s.tag)} · 32825</span>
            <div style="font-weight:700;font-size:13px;margin-bottom:4px;">${esc(s.label)}</div>
            <div class="muted" style="font-size:11px;">Orlando 32825 · ~25 mi Local Pickup · Newly Listed</div>
          </div>
          <a href="${esc(s.url)}" target="_blank" rel="noopener" class="btn btn-sm btn-primary" style="margin-top:6px;">
            <i class="fa-brands fa-facebook"></i> Open FB Marketplace 32825 ↗
          </a>
        </div>
      `).join('');
    }

    const fbGroups = document.getElementById('fb-orlando-groups');
    if (fbGroups) {
      fbGroups.innerHTML = (hub.localGroups || []).map(g => `
        <a href="${esc(g.url)}" target="_blank" rel="noopener" class="hunt-pill ebay">
          <i class="fa-brands fa-facebook"></i> ${esc(g.name)} ↗
        </a>
      `).join('');
    }
  }

  const oq = (document.getElementById('orlando-search')?.value || '').trim().toLowerCase();
  const oRegOnly = Boolean(document.getElementById('orlando-regular-only')?.checked);
  const olist = (bd.orlandoItems || []).filter(it =>
    (!oRegOnly || it.isRegularPerson) &&
    (!oq || it.title.toLowerCase().includes(oq) || (it.location || '').toLowerCase().includes(oq) || it.flags.join(' ').toLowerCase().includes(oq))
  );
  const orlGrid = document.getElementById('orlando-local-grid');
  if (orlGrid) {
    orlGrid.innerHTML = olist.length > 0
      ? olist.map(renderBulkItemCardHtml).join('')
      : `<div class="empty-state"><p class="muted">No local 32825 listings match that filter.</p></div>`;
  }
}

function renderSoldCompsTable() {
  const tbody = document.getElementById('sold-comps-tbody');
  if (!tbody) return;
  const rows = state.soldData?.rows || [];
  const q = (document.getElementById('sold-search')?.value || '').trim().toLowerCase();
  const tf = document.getElementById('sold-tier-filter')?.value || 'ALL';

  const filtered = rows.filter(r => {
    if (tf !== 'ALL' && r.setTier !== tf) return false;
    if (q && !(
      r.setName.toLowerCase().includes(q) ||
      r.setCode.toLowerCase().includes(q) ||
      r.formatShort.toLowerCase().includes(q) ||
      (r.referenceProductName || '').toLowerCase().includes(q)
    )) return false;
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="muted" style="text-align:center;padding:22px;">No matching completed-sales benchmarks found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(r => {
    const ebayHtml = r.lowestEbay
      ? `<a href="${esc(r.lowestEbay.productUrl)}" target="_blank" rel="noopener" class="direct-buy-chip" title="${esc(r.lowestEbay.title)}">
           <span class="mkt-badge mkt-badge-ebay">eBay</span> ${fmtUsd(r.lowestEbay.landedPrice)} ${r.lowestEbay.acceptsBestOffer ? '· Offer ↗' : '· Buy ↗'}
         </a>`
      : `<span class="muted">—</span>`;

    let closetHtml = `<span class="muted">No active closet listing</span>`;
    if (r.lowestCloset) {
      const c = r.lowestCloset;
      if (c.beatsSold) {
        closetHtml = `
          <a href="${esc(c.productUrl)}" target="_blank" rel="noopener" class="direct-buy-chip" style="border-color:rgba(16,185,129,0.5);background:rgba(16,185,129,0.14);color:#6ee7b7;" title="${esc(c.title)}">
            <span class="mkt-badge ${mktBadgeClass(c.marketplace)}">${esc(c.marketplace)}</span> ${fmtUsd(c.landedPrice)} (${fmtPct(c.diffVsSoldPct)} BEATS SOLD) ↗
          </a>`;
      } else {
        closetHtml = `
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <a href="${esc(c.productUrl)}" target="_blank" rel="noopener" class="hunt-pill" style="border-color:rgba(239,68,68,0.35);color:#fca5a5;" title="${esc(c.title)}">
              <span class="mkt-badge ${mktBadgeClass(c.marketplace)}">${esc(c.marketplace)}</span> ${fmtUsd(c.landedPrice)} (+${c.diffVsSoldPct}% OVER SOLD) ↗
            </a>
            <span class="mono muted" style="font-size:10.5px;">Offer ≤ ${fmtUsd(c.maxCompetitiveOffer)}</span>
          </div>`;
      }
    }

    return `
      <tr>
        <td><span class="tier-pill tier-${esc(r.setTier)}">${esc(r.setTier)}</span></td>
        <td>
          <strong>${esc(r.setName)}</strong> <span class="mono text-teal" style="font-size:11px;">#${esc(r.setCode)}</span>
          <div class="muted" style="font-size:11.5px;">${esc(r.formatShort)} · ${esc(r.referenceProductName || '')}</div>
        </td>
        <td class="mono muted">${fmtUsd(r.msrp)}</td>
        <td class="mono"><strong class="text-teal">${fmtUsd(r.soldMarketPrice)}</strong>${r.lowSalePrice ? `<div class="muted" style="font-size:10.5px;">Low: ${fmtUsd(r.lowSalePrice)}</div>` : ''}</td>
        <td>${ebayHtml}</td>
        <td>${closetHtml}</td>
        <td class="text-right">
          <a href="${esc(r.ebaySoldUrl)}" target="_blank" rel="noopener" class="hunt-pill ebay">
            <i class="fa-solid fa-gavel"></i> eBay SOLD (LH_Sold=1) ↗
          </a>
        </td>
      </tr>
    `;
  }).join('');
}

function renderHuntMatrix() {
  if (!state.tiersData) return;
  const q = (document.getElementById('hunt-search')?.value || '').trim().toLowerCase();
  const sets = state.tiersData.allSets.filter(s =>
    !q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q) || s.headliner.toLowerCase().includes(q)
  );

  const tbody = document.getElementById('hunt-matrix-tbody');
  tbody.innerHTML = sets.map(s => {
    const L = s.huntLinks;
    return `
      <tr>
        <td><span class="tier-pill tier-${esc(s.tier)}">${esc(s.tier)}</span></td>
        <td>
          <strong>${esc(s.name)}</strong>
          <div class="mono muted" style="font-size:11px;">#${esc(s.code)} · ${s.isSpecialSet ? 'Special Set' : 'Mainline'}</div>
        </td>
        <td class="muted">${esc(s.headliner)}</td>
        <td>
          <span class="avail-badge ${s.radarCount > 0 ? 'avail-live' : 'avail-zero'}" onclick="${s.radarCount > 0 ? `applyFilterAndJump({setCode:'${esc(s.code)}'})` : `openHuntModal('${esc(s.code)}')`}">
            (${s.radarCount})
          </span>
        </td>
        <td>
          <div class="hunt-pills">
            <a href="${esc(L.ebayBestOffer)}" target="_blank" rel="noopener" class="hunt-pill offer"><i class="fa-solid fa-hand-holding-dollar"></i> eBay Best Offer ↗</a>
            <a href="${esc(L.ebayNewlyListed)}" target="_blank" rel="noopener" class="hunt-pill ebay"><i class="fa-solid fa-clock"></i> eBay Newly Listed ↗</a>
            <a href="${esc(L.ebayAuctionsEnding)}" target="_blank" rel="noopener" class="hunt-pill ebay"><i class="fa-solid fa-gavel"></i> Ending Auctions ↗</a>
            <a href="${esc(L.poshmarkJustIn)}" target="_blank" rel="noopener" class="hunt-pill posh">Poshmark Just In ↗</a>
            <a href="${esc(L.depopNewlyListed)}" target="_blank" rel="noopener" class="hunt-pill depop">Depop ↗</a>
            <a href="${esc(L.mercariSealed)}" target="_blank" rel="noopener" class="hunt-pill mercari">Mercari ↗</a>
            <a href="${esc(L.tcgplayerSealed)}" target="_blank" rel="noopener" class="hunt-pill">TCGplayer ↗</a>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function renderBlockedJunk() {
  const list = state.radarData?.blockedJunk || [];
  const grid = document.getElementById('junk-grid');
  if (list.length === 0) {
    grid.innerHTML = `<div class="empty-state"><p class="muted">No open/empty boxes or counterfeit traps detected in current cache.</p></div>`;
    return;
  }

  grid.innerHTML = list.map(b => `
    <div class="junk-card">
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
          <span class="junk-badge"><i class="fa-solid fa-ban"></i> ${esc(b.blockBadge || 'BLOCKED JUNK')}</span>
          <span class="mono text-red"><strong>${fmtUsd(b.landedPrice)}</strong></span>
        </div>
        <div style="font-weight:600;font-size:12.8px;margin-bottom:4px;">${esc(b.title)}</div>
        <div class="muted" style="font-size:11.5px;"><strong>Set:</strong> ${esc(b.setName)} (#${esc(b.setCode)}) · ${esc(b.blockReason)}</div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:6px;border-top:1px solid rgba(239,68,68,0.16);">
        <a href="${esc(b.productUrl)}" target="_blank" rel="noopener" class="muted" style="font-size:11.5px;text-decoration:underline;">Inspect Listing Page ↗</a>
        ${b.blockCode === 'USER_JUNK'
          ? `<button class="btn btn-sm btn-ghost" onclick="restoreFromJunk('${esc(b.id)}')">Restore</button>`
          : `<span class="mono muted" style="font-size:10.5px;">AUTO-EXCLUDED FROM (#)</span>`}
      </div>
    </div>
  `).join('');
}

function openHuntModal(setCode) {
  if (!state.tiersData) return;
  const s = state.tiersData.allSets.find(x => x.code.toUpperCase() === String(setCode).toUpperCase());
  if (!s) return;

  state.modalSetCode = s.code;
  document.getElementById('modal-set-code').textContent = `#${s.code} · ${s.tier}-TIER · ${s.isSpecialSet ? 'SPECIAL SET (NO 36PK EN BOOSTER BOX)' : 'MAINLINE SET'}`;
  document.getElementById('modal-set-title').textContent = `${s.name} — 1-Click Snipe Links (${s.radarCount} on Radar)`;
  document.getElementById('modal-set-chase').textContent = `Headliner: ${s.headliner}`;

  document.getElementById('modal-ebay-bo-btn').href = s.huntLinks.ebayBestOffer;
  document.getElementById('modal-ebay-new-btn').href = s.huntLinks.ebayNewlyListed;

  document.getElementById('modal-closet-links').innerHTML = `
    <a href="${esc(s.huntLinks.ebayAuctionsEnding)}" target="_blank" rel="noopener" class="hunt-pill ebay"><i class="fa-solid fa-gavel"></i> eBay Auctions Ending Soon ↗</a>
    <a href="${esc(s.huntLinks.poshmarkJustIn)}" target="_blank" rel="noopener" class="hunt-pill posh">Poshmark "Just In" Closets ↗</a>
    <a href="${esc(s.huntLinks.depopNewlyListed)}" target="_blank" rel="noopener" class="hunt-pill depop">Depop Newly Listed ↗</a>
    <a href="${esc(s.huntLinks.mercariSealed)}" target="_blank" rel="noopener" class="hunt-pill mercari">Mercari Sealed ↗</a>
    <a href="${esc(s.huntLinks.tcgplayerSealed)}" target="_blank" rel="noopener" class="hunt-pill">TCGplayer Market Floor ↗</a>
  `;

  document.getElementById('modal-formats-list').innerHTML = (s.formatHuntLinks || []).map(f => `
    <div class="modal-fmt-card">
      <div style="font-weight:700;font-size:12.8px;margin-bottom:3px;">${esc(f.formatShort)}</div>
      <div class="mono muted" style="font-size:11px;margin-bottom:8px;">MSRP ${fmtUsd(f.msrp)} · Mkt Est ${fmtUsd(f.marketEst)}</div>
      <div class="hunt-pills">
        <a href="${esc(f.links.ebayBestOffer)}" target="_blank" rel="noopener" class="hunt-pill offer">eBay Offer ↗</a>
        <a href="${esc(f.links.ebayNewlyListed)}" target="_blank" rel="noopener" class="hunt-pill ebay">eBay BIN ↗</a>
        <a href="${esc(f.links.poshmarkJustIn)}" target="_blank" rel="noopener" class="hunt-pill posh">Posh ↗</a>
      </div>
    </div>
  `).join('');

  document.getElementById('hunt-modal').classList.remove('hidden');
}

async function triggerLiveScan(setCode = null) {
  const btn = document.getElementById('btn-live-scan');
  const lbl = document.getElementById('scan-btn-label');
  const icon = document.getElementById('scan-icon');
  try {
    btn.disabled = true;
    icon.classList.add('fa-spin');
    lbl.textContent = setCode ? `Scanning #${setCode}...` : 'Scanning 23 Sets...';
    showToast(setCode ? `Deep-scanning #${setCode} live on eBay US...` : 'Running live eBay US scan across all 23 modern sets...');

    const res = await fetch(`${API_BASE}/api/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(setCode ? { setCode } : {})
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Scan failed');

    await fetchAllData();
    if (setCode) {
      document.getElementById('hunt-modal').classList.add('hidden');
      if (data.setRadarCount > 0) {
        applyFilterAndJump({ setCode });
      }
      showToast(`#${setCode} scan complete: ${data.setRadarCount} clean sealed deal(s) on Radar.`);
    } else {
      showToast(`Live scan complete: ${data.radarCount} sealed snipes found, ${data.blockedJunkCount} junk/traps blocked!`);
    }
  } catch (err) {
    showToast(`Scan error: ${err.message}`);
  } finally {
    btn.disabled = false;
    icon.classList.remove('fa-spin');
    lbl.textContent = 'Reload All Snipes';
  }
}

async function moveListingToJunk(id, item) {
  try {
    await fetch(`${API_BASE}/api/junk/dismiss`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, item })
    });
    showToast('Moved listing to Junk & updated (#) availability counts.');
    await fetchAllData();
  } catch (err) {
    showToast('Failed moving to Junk: ' + err.message);
  }
}

async function restoreFromJunk(id) {
  try {
    await fetch(`${API_BASE}/api/junk/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    showToast('Restored listing from Junk.');
    await fetchAllData();
  } catch (err) {
    showToast('Restore failed: ' + err.message);
  }
}

function resetAllFilters() {
  state.filters = {
    q: '',
    marketplace: 'ALL',
    tier: 'ALL',
    setCode: 'ALL',
    formatId: 'ALL',
    verdict: 'ALL',
    bestOfferOnly: false,
    regularOnly: false,
    includeWatch: false,
    sort: 'score-desc'
  };
  document.getElementById('radar-search').value = '';
  const mSel = document.getElementById('filter-marketplace');
  if (mSel) mSel.value = 'ALL';
  syncMarketPillUi();
  document.getElementById('filter-tier').value = 'ALL';
  document.getElementById('filter-set').value = 'ALL';
  document.getElementById('filter-format').value = 'ALL';
  document.getElementById('filter-verdict').value = 'ALL';
  document.getElementById('filter-best-offer').checked = false;
  const regBox = document.getElementById('filter-regular-only');
  if (regBox) regBox.checked = false;
  document.getElementById('filter-include-watch').checked = false;
  document.getElementById('filter-sort').value = 'score-desc';
  renderRadarGrid();
}

// Wire DOM Events
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('brand-reset').addEventListener('click', () => {
    resetAllFilters();
    switchTab('margins');
  });

  document.getElementById('btn-live-scan').addEventListener('click', () => triggerLiveScan(null));

  document.getElementById('radar-search').addEventListener('input', e => {
    state.filters.q = e.target.value;
    renderRadarGrid();
  });
  const mktSel = document.getElementById('filter-marketplace');
  if (mktSel) {
    mktSel.addEventListener('change', e => {
      state.filters.marketplace = e.target.value;
      syncMarketPillUi();
      renderRadarGrid();
    });
  }
  document.querySelectorAll('.mkt-filter-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      state.filters.marketplace = btn.dataset.mkt;
      if (mktSel) mktSel.value = btn.dataset.mkt;
      syncMarketPillUi();
      renderRadarGrid();
    });
  });
  document.getElementById('filter-tier').addEventListener('change', e => {
    state.filters.tier = e.target.value;
    renderRadarGrid();
  });
  document.getElementById('filter-set').addEventListener('change', e => {
    state.filters.setCode = e.target.value;
    renderRadarGrid();
  });
  document.getElementById('filter-format').addEventListener('change', e => {
    state.filters.formatId = e.target.value;
    renderRadarGrid();
  });
  document.getElementById('filter-verdict').addEventListener('change', e => {
    state.filters.verdict = e.target.value;
    renderRadarGrid();
  });
  document.getElementById('filter-best-offer').addEventListener('change', e => {
    state.filters.bestOfferOnly = e.target.checked;
    renderRadarGrid();
  });
  const regFilterEl = document.getElementById('filter-regular-only');
  if (regFilterEl) {
    regFilterEl.addEventListener('change', e => {
      state.filters.regularOnly = e.target.checked;
      renderRadarGrid();
    });
  }
  document.getElementById('filter-include-watch').addEventListener('change', e => {
    state.filters.includeWatch = e.target.checked;
    renderRadarGrid();
  });
  document.getElementById('filter-sort').addEventListener('change', e => {
    state.filters.sort = e.target.value;
    renderRadarGrid();
  });

  document.getElementById('btn-clear-filters').addEventListener('click', resetAllFilters);
  document.getElementById('btn-banner-reset').addEventListener('click', resetAllFilters);
  document.getElementById('btn-open-filtered-hunt').addEventListener('click', () => {
    if (state.filters.setCode !== 'ALL') {
      openHuntModal(state.filters.setCode);
    } else {
      switchTab('hunt');
    }
  });

  document.getElementById('hunt-search').addEventListener('input', renderHuntMatrix);
  const soldSearch = document.getElementById('sold-search');
  if (soldSearch) soldSearch.addEventListener('input', renderSoldCompsTable);
  const soldTier = document.getElementById('sold-tier-filter');
  if (soldTier) soldTier.addEventListener('change', renderSoldCompsTable);

  const mMkt = document.getElementById('margins-mkt-filter');
  if (mMkt) mMkt.addEventListener('change', renderMarginsBoard);
  const mReg = document.getElementById('margins-regular-only');
  if (mReg) mReg.addEventListener('change', renderMarginsBoard);
  const mSort = document.getElementById('margins-sort-mode');
  if (mSort) mSort.addEventListener('change', renderMarginsBoard);
  const mSearch = document.getElementById('margins-search');
  if (mSearch) mSearch.addEventListener('input', renderMarginsBoard);
  const mWin = document.getElementById('margins-window-filter');
  if (mWin) mWin.addEventListener('change', reloadMarginsWindow);
  const jumpBtn = document.getElementById('btn-jump-full-margins');
  if (jumpBtn) jumpBtn.addEventListener('click', () => switchTab('margins'));

  document.querySelectorAll('#bulk-flag-pills .mkt-filter-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      state.bulkFlagFilter = btn.dataset.bflag;
      document.querySelectorAll('#bulk-flag-pills .mkt-filter-pill').forEach(b => b.classList.toggle('active', b === btn));
      renderBulkAndOrlandoViews();
    });
  });
  const bSearch = document.getElementById('bulk-search');
  if (bSearch) bSearch.addEventListener('input', renderBulkAndOrlandoViews);
  const bMkt = document.getElementById('bulk-mkt-filter');
  if (bMkt) bMkt.addEventListener('change', renderBulkAndOrlandoViews);
  const bSort = document.getElementById('bulk-sort');
  if (bSort) bSort.addEventListener('change', renderBulkAndOrlandoViews);
  const oSearch = document.getElementById('orlando-search');
  if (oSearch) oSearch.addEventListener('input', renderBulkAndOrlandoViews);
  const oReg = document.getElementById('orlando-regular-only');
  if (oReg) oReg.addEventListener('change', renderBulkAndOrlandoViews);

  document.getElementById('modal-close-btn').addEventListener('click', () => {
    document.getElementById('hunt-modal').classList.add('hidden');
  });
  document.getElementById('hunt-modal').addEventListener('click', e => {
    if (e.target.id === 'hunt-modal') {
      document.getElementById('hunt-modal').classList.add('hidden');
    }
  });
  document.getElementById('modal-rescan-set-btn').addEventListener('click', () => {
    if (state.modalSetCode) triggerLiveScan(state.modalSetCode);
  });

  const hFbReg = document.getElementById('home-fb-regular-only');
  if (hFbReg) hFbReg.addEventListener('change', renderFacebookOrlandoSubsection);
  const hFbFlag = document.getElementById('home-fb-flag-filter');
  if (hFbFlag) hFbFlag.addEventListener('change', renderFacebookOrlandoSubsection);
  const jumpOrl = document.getElementById('btn-jump-orlando-tab');
  if (jumpOrl) jumpOrl.addEventListener('click', () => switchTab('orlando'));

  fetchAllData();
  // Auto-poll every 5 minutes so hourly (6am-2am ET) Orlando Facebook skims appear automatically without reloading
  setInterval(fetchAllData, 5 * 60 * 1000);
});
