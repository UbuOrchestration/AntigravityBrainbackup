const state = {
  cards: [],
  listings: [],
  settings: {
    singleThreshold: 4.00,
    minSetCardsForVariation: 3,
    minVariationPrice: 1.25,
    eseShippingCost: 1.12,
    groundShippingCost: 4.99,
    postalCode: '53536'
  },
  routingSummary: {},
  qcSummary: {},
  uploadTarget: null // { type: 'card' | 'listing', id: string }
};

function toast(msg, isError = false) {
  const wrap = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// Tab Switching
document.querySelectorAll('.nav-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

function switchTab(tabName) {
  const btn = document.querySelector(`.nav-tab[data-tab="${tabName}"]`);
  if (btn) btn.click();
}

async function refreshAll() {
  try {
    const [health, cardsData, listingsData] = await Promise.all([
      api('/api/health'),
      api('/api/cards'),
      api('/api/listings')
    ]);

    state.cards = cardsData.cards || [];
    state.settings = cardsData.settings || state.settings;
    state.routingSummary = cardsData.routingSummary || {};
    state.listings = listingsData.listings || [];
    state.qcSummary = listingsData.qcSummary || {};

    // Header Status Pills
    document.getElementById('vault-pill-text').textContent =
      `POKÉDEX VAULT: ${health.pokedexVaultCardsUntouched} ISOLATED`;
    const dot = document.getElementById('ebay-dot');
    const ebayTxt = document.getElementById('ebay-pill-text');
    if (health.seller?.connected) {
      dot.classList.add('online');
      ebayTxt.textContent = `EBAY LIVE: ${health.seller.sellerUserId}`;
    } else {
      dot.classList.remove('online');
      ebayTxt.textContent = 'EBAY AUTH CHECK NEEDED';
    }

    updateKpis();
    renderInventoryTable();
    renderStagedListings();
    populateSettingsForm();
    loadAndyReport();
  } catch (err) {
    toast(`Load error: ${err.message}`, true);
  }
}

function updateKpis() {
  const physical = state.cards.reduce((s, c) => s + (Number(c.quantity) || 1), 0);
  document.getElementById('kpi-distinct').textContent = state.cards.length;
  document.getElementById('kpi-physical').textContent = physical;
  document.getElementById('badge-cards').textContent = state.cards.length;
  document.getElementById('badge-staged').textContent = state.listings.length;

  const r = state.routingSummary;
  document.getElementById('kpi-routing').textContent =
    `${r.singlesCount || 0} Singles · ${r.variationSetListings || 0} Sets · ${r.bulkLotListings || 0} Lots`;

  document.getElementById('rule-single-lbl').textContent = `>= $${Number(state.settings.singleThreshold).toFixed(2)}`;
  document.getElementById('rule-set-lbl').textContent = `>= ${state.settings.minSetCardsForVariation} cards/set`;

  let gross = 0;
  let net = 0;
  for (const l of state.listings) {
    if (l.listingType === 'VARIATION_SET') {
      const sumVar = (l.variations || []).reduce((s, v) => s + Number(v.price) * Number(v.quantity), 0);
      gross += sumVar;
      net += sumVar * 0.81; // conservative net after combined ESE fees
    } else {
      const g = Number(l.price) * (Number(l.quantity) || 1);
      gross += g;
      net += Number(l.feeBreakdown?.netProceeds || 0) * (Number(l.quantity) || 1);
    }
  }
  document.getElementById('kpi-gross').textContent = `$${gross.toFixed(2)}`;
  document.getElementById('kpi-net').textContent = `$${net.toFixed(2)}`;

  const qcEl = document.getElementById('kpi-qc');
  const drafts = state.listings.filter(l => l.status !== 'ACTIVE');
  if (drafts.length === 0) {
    qcEl.textContent = state.listings.length > 0 ? 'ALL LIVE' : 'NO DRAFTS';
    qcEl.className = 'kpi-val mono';
  } else if (state.qcSummary.isClean) {
    qcEl.textContent = `${state.qcSummary.passedCount}/${state.qcSummary.totalEvaluated} PASSED`;
    qcEl.className = 'kpi-val mono text-green';
  } else {
    qcEl.textContent = `${state.qcSummary.failedCount} NEEDS ATTENTION`;
    qcEl.className = 'kpi-val mono text-amber';
  }
}

// ==================== TAB 1: PHONE INGESTION ====================
document.getElementById('btn-copy-prompt').addEventListener('click', async () => {
  const txt = document.getElementById('phone-prompt-text').textContent;
  await navigator.clipboard.writeText(txt);
  toast('Copied Gemini phone camera prompt to clipboard!');
});

document.getElementById('btn-load-sample').addEventListener('click', () => {
  document.getElementById('ingest-textarea').value = [
    '=== Base Set ===',
    'Pikachu | 58/102 | Base Set | Unlimited | Non-Holo | Common | NM | 2',
    'Charmander | 46/102 | Base Set | Unlimited | Non-Holo | Common | LP | 4',
    'Squirtle | 63/102 | Base Set | Unlimited | Non-Holo | Common | LP | 3',
    'Bulbasaur | 44/102 | Base Set | Unlimited | Non-Holo | Common | LP | 2',
    'Bill | 91/102 | Base Set | Unlimited | Non-Holo | Common | LP | 3',
    '=== EX Hidden Legends ===',
    'Rhydon 46/101 LP x2',
    '=== Jungle ===',
    'Oddish 58/64 LP x4',
    'Bellsprout 49/64 LP x3'
  ].join('\n');
  document.getElementById('btn-preview-parse').click();
});

document.getElementById('btn-preview-parse').addEventListener('click', async () => {
  try {
    const payload = getIngestFormPayload();
    if (!payload.text.trim()) return toast('Paste at least one card line first.', true);
    const data = await api('/api/ingest/preview', { method: 'POST', body: JSON.stringify(payload) });
    const wrap = document.getElementById('ingest-preview-wrap');
    wrap.classList.remove('hidden');
    document.getElementById('ingest-preview-summary').textContent =
      `Parsed ${data.count} distinct stacks (${data.totalPhysicalCards} total physical cards)`;

    document.getElementById('ingest-preview-tbody').innerHTML = data.cards.map(c => `
      <tr>
        <td><strong>${esc(c.name)}</strong></td>
        <td class="mono">${esc(c.cardNumber || '—')}</td>
        <td>${esc(c.set)} ${c.year ? `<span class="muted">(${c.year})</span>` : ''}</td>
        <td>${esc(c.edition)} · ${esc(c.finish)}</td>
        <td class="mono">${esc(c.condition)}</td>
        <td class="mono">${c.quantity}</td>
      </tr>
    `).join('');
  } catch (err) {
    toast(err.message, true);
  }
});

document.getElementById('btn-commit-ingest').addEventListener('click', async () => {
  const btn = document.getElementById('btn-commit-ingest');
  try {
    const payload = getIngestFormPayload();
    if (!payload.text.trim()) return toast('Paste your card list first.', true);
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Comping 120d Live eBay...';
    const res = await api('/api/ingest/commit', {
      method: 'POST',
      body: JSON.stringify({ ...payload, autoComp: true })
    });
    toast(`Ingested & comped ${res.ingestedCount} stacks!`);
    document.getElementById('ingest-textarea').value = '';
    document.getElementById('ingest-preview-wrap').classList.add('hidden');
    await refreshAll();
    switchTab('inventory');
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-bolt"></i> Ingest & Comp 120d eBay Live';
  }
});

function getIngestFormPayload() {
  return {
    text: document.getElementById('ingest-textarea').value,
    defaultEdition: document.getElementById('def-edition').value,
    defaultFinish: document.getElementById('def-finish').value,
    defaultCondition: document.getElementById('def-condition').value,
    defaultSet: document.getElementById('def-set').value
  };
}

// ==================== TAB 2: BULK INVENTORY ====================
document.getElementById('inv-search').addEventListener('input', renderInventoryTable);

function computeEffectiveTrack(card) {
  if (card.trackOverride) return card.trackOverride;
  if (Number(card.recommendedPrice) >= Number(state.settings.singleThreshold)) return 'SINGLE';
  const sameSetCount = state.cards.filter(c =>
    !c.ebayItemId &&
    c.set === card.set &&
    c.edition === card.edition &&
    Number(c.recommendedPrice) < Number(state.settings.singleThreshold) &&
    c.trackOverride !== 'SINGLE' &&
    c.trackOverride !== 'BULK_LOT'
  ).length;
  return sameSetCount >= Number(state.settings.minSetCardsForVariation) ? 'VARIATION_SET' : 'BULK_LOT';
}

function renderInventoryTable() {
  const q = document.getElementById('inv-search').value.trim().toLowerCase();
  const rows = state.cards.filter(c =>
    !q ||
    c.name.toLowerCase().includes(q) ||
    c.set.toLowerCase().includes(q) ||
    String(c.cardNumber).toLowerCase().includes(q)
  );

  const tbody = document.getElementById('inventory-tbody');
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" class="muted" style="text-align:center;padding:28px;">No bulk cards ingested yet — paste a list in Tab 1 (Phone Ingest) to get started.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(c => {
    const imgSrc = (c.localPhotos && c.localPhotos[0]) || c.referenceImageUrl || '';
    const effTrack = computeEffectiveTrack(c);
    const hasCustomPhoto = c.epsHostedUrls && c.epsHostedUrls.length > 0;
    const net = c.feeBreakdown?.netProceeds ?? 0;

    return `
      <tr>
        <td>
          ${imgSrc ? `<img src="${esc(imgSrc)}" class="card-thumb" alt="${esc(c.name)}" />` : '<div class="card-thumb"></div>'}
        </td>
        <td>
          <strong>${esc(c.name)}</strong>
          <div class="mono muted">${esc(c.cardNumber || '—')} ${c.rarity ? `· ${esc(c.rarity)}` : ''}</div>
        </td>
        <td>
          ${esc(c.set)}
          <div class="muted">${c.year || ''} ${c.era ? `· ${esc(c.era)}` : ''}</div>
        </td>
        <td>${esc(c.edition)}<div class="muted">${esc(c.finish)}</div></td>
        <td>
          <select class="inline-select" onchange="updateCardField('${c.id}', { condition: this.value })">
            ${['NM', 'NM/LP', 'LP', 'MP', 'HP', 'DMG'].map(code => `<option value="${code}" ${c.condition === code ? 'selected' : ''}>${code}</option>`).join('')}
          </select>
        </td>
        <td>
          <input type="number" min="1" class="inline-input" value="${c.quantity}" onchange="updateCardField('${c.id}', { quantity: Number(this.value) })" />
        </td>
        <td class="mono">
          ${c.nmItemAnchor !== null && c.nmItemAnchor !== undefined ? `$${Number(c.nmItemAnchor).toFixed(2)}` : '<span class="muted">est</span>'}
          <div class="muted">n=${c.compSampleSize || 0}</div>
        </td>
        <td>
          <input type="number" step="0.05" min="0.50" class="inline-input" value="${Number(c.recommendedPrice).toFixed(2)}" onchange="updateCardField('${c.id}', { recommendedPrice: Number(this.value) })" />
        </td>
        <td class="mono ${net >= 0.75 ? 'text-green' : 'text-amber'}">$${Number(net).toFixed(2)}</td>
        <td>
          <select class="inline-select" onchange="updateCardField('${c.id}', { trackOverride: this.value || null })">
            <option value="" ${!c.trackOverride ? 'selected' : ''}>AUTO (${effTrack === 'VARIATION_SET' ? 'YOU PICK' : effTrack})</option>
            <option value="SINGLE" ${c.trackOverride === 'SINGLE' ? 'selected' : ''}>Force SINGLE</option>
            <option value="VARIATION_SET" ${c.trackOverride === 'VARIATION_SET' ? 'selected' : ''}>Force YOU PICK SET</option>
            <option value="BULK_LOT" ${c.trackOverride === 'BULK_LOT' ? 'selected' : ''}>Force BULK LOT</option>
          </select>
        </td>
        <td>
          <div style="display:flex;gap:5px;">
            <button class="btn btn-secondary btn-sm" title="${hasCustomPhoto ? 'Custom EPS photo attached! Click to add another' : 'Upload actual card photo to eBay EPS'}" onclick="triggerPhotoUpload('card', '${c.id}')">
              <i class="fa-solid fa-camera ${hasCustomPhoto ? 'text-green' : ''}"></i>
            </button>
            <button class="btn btn-secondary btn-sm" title="Refresh 120d live eBay comp" onclick="recompCard('${c.id}')">
              <i class="fa-solid fa-arrows-rotate"></i>
            </button>
            <button class="btn btn-secondary btn-sm" title="Remove stack" onclick="deleteCard('${c.id}')">
              <i class="fa-solid fa-trash text-red"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

window.updateCardField = async (id, patch) => {
  try {
    await api(`/api/cards/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
};

window.recompCard = async (id) => {
  try {
    toast('Refreshing live 120d eBay comp...');
    await api(`/api/cards/${id}/recomp`, { method: 'POST' });
    await refreshAll();
    toast('Updated comp!');
  } catch (err) {
    toast(err.message, true);
  }
};

window.deleteCard = async (id) => {
  try {
    await api(`/api/cards/${id}`, { method: 'DELETE' });
    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
};

document.getElementById('btn-stage-hybrid').addEventListener('click', stageListingsNow);
document.getElementById('btn-restage').addEventListener('click', stageListingsNow);

async function stageListingsNow() {
  try {
    const res = await api('/api/listings/stage', { method: 'POST' });
    toast(`Staged ${res.stagedCount} hybrid listings (${res.qcSummary.passedCount}/${res.qcSummary.totalEvaluated} passed Self-QC)!`);
    await refreshAll();
    switchTab('staged');
  } catch (err) {
    toast(err.message, true);
  }
}

// ==================== TAB 3: STAGED LISTINGS & DISPATCH ====================
function renderStagedListings() {
  const wrap = document.getElementById('staged-cards-container');
  if (state.listings.length === 0) {
    wrap.innerHTML = `<div class="muted" style="text-align:center;padding:34px;">No staged listings yet — click <strong>Stage Hybrid Listings &amp; Run Self-QC</strong> in Tab 2.</div>`;
    return;
  }

  wrap.innerHTML = state.listings.map(l => {
    const heroImg = (l.imageUrls && l.imageUrls[0]) || '';
    const isLive = l.status === 'ACTIVE';
    const qcPassed = l.qcReport?.passed;
    const len = (l.title || '').length;

    const badgeHtml = isLive
      ? `<span class="qc-badge qc-live"><i class="fa-solid fa-circle-check"></i> LIVE ON EBAY (#${esc(l.ebayItemId)})</span>`
      : (qcPassed
        ? `<span class="qc-badge qc-pass"><i class="fa-solid fa-shield-check"></i> SELF-QC PASSED</span>`
        : `<span class="qc-badge qc-fail"><i class="fa-solid fa-triangle-exclamation"></i> SELF-QC FAILED</span>`);

    const dryRunHtml = l.lastDryRun
      ? (l.lastDryRun.ok
        ? `<div class="qc-notes qc-dryrun-ok"><i class="fa-solid fa-check-double"></i> eBay VerifyAddFixedPriceItem Dry-Run PASSED on rapid_shipel (${esc(l.lastDryRun.ack)})</div>`
        : `<div class="qc-notes qc-err">eBay Verify Errors: ${esc((l.lastDryRun.errors || []).map(e => e.longMessage).join(' | '))}</div>`)
      : '';

    const violationsHtml = (l.qcReport?.violations || []).map(v => `<div class="qc-notes qc-err">• ${esc(v)}</div>`).join('');
    const warningsHtml = (l.qcReport?.warnings || []).map(w => `<div class="qc-notes qc-warn">• ${esc(w)}</div>`).join('');

    const variationsHtml = l.listingType === 'VARIATION_SET'
      ? `<div class="var-chips">
          ${(l.variations || []).map(v => `<span class="var-chip mono">${esc(v.optionValue)} · <strong>$${Number(v.price).toFixed(2)}</strong> ×${v.quantity}</span>`).join('')}
        </div>`
      : '';

    const shipLabel = l.shippingService === 'US_eBayStandardEnvelope'
      ? `eBay Standard Envelope ($${Number(l.shippingCost).toFixed(2)} + $${Number(l.additionalShippingCost || 0.15).toFixed(2)} add'l)`
      : `USPS Ground Advantage ($${Number(l.shippingCost).toFixed(2)})`;

    return `
      <div class="staged-card">
        <div class="staged-gallery">
          ${heroImg ? `<img src="${esc(heroImg)}" alt="Listing cover" />` : '<div style="width:110px;height:152px;background:#070b13;border-radius:8px;"></div>'}
          <div class="photo-badge photo-${esc(l.photoAuthenticityMode)}">
            ${l.photoAuthenticityMode === 'CUSTOM_UPLOADED' ? 'EPS PHOTO READY' : 'REF SCAN'}
          </div>
          ${!isLive ? `
            <button class="btn btn-secondary btn-sm" style="width:100%;margin-top:6px;justify-content:center;" onclick="triggerPhotoUpload('listing', '${l.id}')">
              <i class="fa-solid fa-upload"></i> Photo
            </button>
          ` : ''}
        </div>

        <div>
          <div class="staged-top">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="track-pill track-${esc(l.listingType)}">${esc(l.listingType === 'VARIATION_SET' ? `YOU PICK SET (${l.variations.length} CARDS)` : l.listingType)}</span>
              <span class="mono muted">${esc(l.sku)}</span>
              <span class="mono muted">Cat #${esc(l.categoryId)}</span>
            </div>
            ${badgeHtml}
          </div>

          <div class="title-edit-row">
            <input type="text" maxlength="80" value="${esc(l.title)}" ${isLive ? 'disabled' : ''} onchange="updateListingField('${l.id}', { title: this.value })" />
            <span class="char-count mono ${len > 80 ? 'over' : ''}">${len}/80</span>
          </div>

          <div class="staged-meta-grid mono">
            <span>Price: <strong class="text-teal">${l.listingType === 'VARIATION_SET' ? `From $${Number(l.price).toFixed(2)} (avg $${Number(l.avgVariationPrice || l.price).toFixed(2)})` : `$${Number(l.price).toFixed(2)}`}</strong></span>
            <span>Qty: <strong>${l.quantity}${l.totalPhysicalCards ? ` (${l.totalPhysicalCards} cards)` : ''}</strong></span>
            <span>Shipping: <strong>${esc(shipLabel)}</strong></span>
            <span>Est. Net: <strong class="text-green">$${Number(l.feeBreakdown?.netProceeds || 0).toFixed(2)}</strong> ${l.feeNote ? `(${esc(l.feeNote)})` : ''}</span>
          </div>

          ${variationsHtml}
          ${violationsHtml}
          ${warningsHtml}
          ${dryRunHtml}

          <div class="action-bar" style="margin-top:10px;">
            ${isLive ? `
              <a class="btn btn-teal-outline btn-sm" href="${esc(l.ebayViewUrl)}" target="_blank" rel="noopener">
                <i class="fa-solid fa-up-right-from-square"></i> View on eBay
              </a>
            ` : `
              <button class="btn btn-secondary btn-sm" onclick="dryRunVerifyListing('${l.id}')">
                <i class="fa-solid fa-vial-circle-check"></i> Dry-Run Verify on eBay
              </button>
              <button class="btn btn-green btn-sm" onclick="publishListing('${l.id}')">
                <i class="fa-solid fa-rocket"></i> Publish Live to eBay
              </button>
              <button class="btn btn-secondary btn-sm" onclick="deleteListing('${l.id}')">
                <i class="fa-solid fa-trash text-red"></i>
              </button>
            `}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

window.updateListingField = async (id, patch) => {
  try {
    await api(`/api/listings/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
};

window.dryRunVerifyListing = async (id) => {
  try {
    toast('Running VerifyAddFixedPriceItem dry-run on eBay...');
    const res = await api(`/api/listings/${id}/verify-ebay`, { method: 'POST' });
    await refreshAll();
    if (res.verifyResult.ok) {
      toast('eBay Dry-Run Verification PASSED with 0 errors!');
    } else {
      toast('Dry-run reported issues — see red notes on card.', true);
    }
  } catch (err) {
    toast(err.message, true);
  }
};

window.publishListing = async (id) => {
  const allowReferencePhotos = document.getElementById('chk-allow-ref-photos').checked;
  if (!confirm('Publish this QC-audited listing LIVE to your eBay store (rapid_shipel)?')) return;
  try {
    toast('Publishing live to eBay...');
    const res = await api(`/api/listings/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({ allowReferencePhotos })
    });
    toast(`LIVE! Published eBay Item #${res.published.itemId}`);
    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
};

window.deleteListing = async (id) => {
  try {
    await api(`/api/listings/${id}`, { method: 'DELETE' });
    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
};

// ==================== PHOTO UPLOAD TO EBAY EPS ====================
const photoInput = document.getElementById('hidden-photo-input');
window.triggerPhotoUpload = (type, id) => {
  state.uploadTarget = { type, id };
  photoInput.value = '';
  photoInput.click();
};

photoInput.addEventListener('change', async () => {
  const file = photoInput.files?.[0];
  if (!file || !state.uploadTarget) return;

  const reader = new FileReader();
  reader.onload = async () => {
    try {
      toast('Uploading photo to eBay Picture Services (EPS)...');
      const endpoint = state.uploadTarget.type === 'card'
        ? `/api/cards/${state.uploadTarget.id}/upload-photo`
        : `/api/listings/${state.uploadTarget.id}/upload-photo`;
      const out = await api(endpoint, {
        method: 'POST',
        body: JSON.stringify({ dataUrl: reader.result })
      });
      toast(`Hosted on eBay EPS: ${out.epsUrl.slice(0, 38)}...`);
      await refreshAll();
    } catch (err) {
      toast(err.message, true);
    }
  };
  reader.readAsDataURL(file);
});

// ==================== TAB 4: SETTINGS & LIVE STORE ====================
function populateSettingsForm() {
  document.getElementById('set-single-thresh').value = state.settings.singleThreshold;
  document.getElementById('set-min-var-cards').value = state.settings.minSetCardsForVariation;
  document.getElementById('set-min-var-price').value = state.settings.minVariationPrice;
  document.getElementById('set-ese-cost').value = state.settings.eseShippingCost;
  document.getElementById('set-ground-cost').value = state.settings.groundShippingCost;
  document.getElementById('set-postal').value = state.settings.postalCode;
}

document.getElementById('btn-save-settings').addEventListener('click', async () => {
  try {
    await api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        singleThreshold: Number(document.getElementById('set-single-thresh').value),
        minSetCardsForVariation: Number(document.getElementById('set-min-var-cards').value),
        minVariationPrice: Number(document.getElementById('set-min-var-price').value),
        eseShippingCost: Number(document.getElementById('set-ese-cost').value),
        groundShippingCost: Number(document.getElementById('set-ground-cost').value),
        postalCode: document.getElementById('set-postal').value
      })
    });
    toast('Saved Hybrid Routing & Shipping rules!');
    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
});

document.getElementById('btn-refresh-managed').addEventListener('click', async () => {
  try {
    const data = await api('/api/ebay/managed-active');
    document.getElementById('managed-active-summary').textContent =
      `Store has ${data.totalStoreActive} active listings total · ${data.managedTcgListings.length} managed under TCG-KANNEM-*`;

    const listEl = document.getElementById('managed-active-list');
    if (data.managedTcgListings.length === 0) {
      listEl.innerHTML = `<div class="muted">No active TCG-KANNEM-* listings live yet.</div>`;
      return;
    }
    listEl.innerHTML = data.managedTcgListings.map(item => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid rgba(148,163,184,0.12);">
        <div>
          <div><strong>${esc(item.title)}</strong></div>
          <div class="mono muted">#${esc(item.itemId)} · ${esc(item.sku)} · $${Number(item.price).toFixed(2)}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <a class="btn btn-secondary btn-sm" href="${esc(item.viewUrl)}" target="_blank">View</a>
          <button class="btn btn-secondary btn-sm" onclick="endManagedItem('${item.itemId}', '${esc(item.sku)}')">End</button>
        </div>
      </div>
    `).join('');
  } catch (err) {
    toast(err.message, true);
  }
});

window.endManagedItem = async (itemId, sku) => {
  if (!confirm(`End managed TCG listing #${itemId} (${sku}) on eBay?`)) return;
  try {
    await api(`/api/ebay/end/${itemId}`, { method: 'POST', body: JSON.stringify({ sku }) });
    toast(`Ended listing #${itemId}`);
    document.getElementById('btn-refresh-managed').click();
    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
};

// ==================== TAB 5: ANDY, THE ASSESSOR ====================
async function loadAndyReport() {
  try {
    const data = await api('/api/andy/logs');
    renderAndyReport(data.latest);
  } catch {}
}

function renderAndyReport(rep) {
  const el = document.getElementById('andy-report-container');
  if (!el) return;
  if (!rep) {
    el.innerHTML = `<div class="muted" style="padding:20px;text-align:center;">No audit runs recorded yet — click <strong>Run Andy Audit Now</strong>.</div>`;
    return;
  }
  const s = rep.summary;
  const contentHtml = rep.contentIntegrityFlags.length === 0
    ? `<div class="qc-dryrun-ok" style="margin:8px 0;">✅ 100% CLEAN — All ${s.activeManagedListingsAudited} active listings match photo, title, card #, US-only shipping, and stock disclaimer.</div>`
    : rep.contentIntegrityFlags.map(f => `<div class="qc-err">❌ #${esc(f.ebayItemId)} (${esc(f.sku)}): ${esc(f.issues.join(' | '))}</div>`).join('');

  const priceHtml = rep.pricingFlags.length === 0
    ? `<div class="qc-dryrun-ok" style="margin:8px 0;">✅ 100% OPTIMAL — All listings sit inside healthy LP–NM competitive profit bounds.</div>`
    : `<table class="data-table compact" style="margin-top:8px;">
        <thead><tr><th>Flag</th><th>Card</th><th>Our Price (Deliv.)</th><th>Market LP / NM</th><th>Suggested Sale</th><th>Reason</th></tr></thead>
        <tbody>
          ${rep.pricingFlags.map(f => `
            <tr>
              <td class="mono ${f.type === 'UNDERPRICED_OPPORTUNITY' ? 'text-teal' : 'text-amber'}">${esc(f.type)}</td>
              <td><strong>${esc(f.card)}</strong><div class="mono muted">#${esc(f.ebayItemId)}</div></td>
              <td class="mono">$${Number(f.ourSale).toFixed(2)} ($${Number(f.ourDeliv || 0).toFixed(2)})</td>
              <td class="mono">LP $${f.lpMed ?? '—'} / NM $${f.nmMed ?? '—'}</td>
              <td class="mono text-green"><strong>${f.autoRepricedTo ? `AUTO -> $${Number(f.autoRepricedTo).toFixed(2)}` : `$${f.recommendedSale ?? f.ourSale}`}</strong></td>
              <td>${esc(f.reason)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>`;

  el.innerHTML = `
    <div class="mono muted" style="margin-bottom:12px;">
      Latest Run: <strong>${esc(rep.shift)}</strong> (${esc(new Date(rep.auditedAt).toLocaleString())}) · Audited: <strong>${s.activeManagedListingsAudited}</strong> active (eBay live: ${s.liveEbayConfirmedCount}) · Healthy: <strong class="text-green">${s.healthyCount}</strong> · Pricing Flags: <strong class="text-amber">${s.pricingFlagsCount}</strong> · Content Issues: <strong class="${s.contentIntegrityIssuesCount ? 'text-red' : 'text-green'}">${s.contentIntegrityIssuesCount}</strong>
    </div>
    <h3 style="font-size:14px;margin-bottom:4px;">1. Photo, Title &amp; Description Alignment</h3>
    ${contentHtml}
    <h3 style="font-size:14px;margin:16px 0 4px;">2. Profitability &amp; Competitive Pricing</h3>
    ${priceHtml}
  `;
}

document.getElementById('btn-run-andy')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-run-andy');
  try {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Andy Auditing Live Store...';
    const data = await api('/api/andy/run', { method: 'POST' });
    renderAndyReport(data.report);
    toast('Andy completed full store & pricing audit!');
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-magnifying-glass-dollar"></i> Run Andy Audit Now';
  }
});

refreshAll();
