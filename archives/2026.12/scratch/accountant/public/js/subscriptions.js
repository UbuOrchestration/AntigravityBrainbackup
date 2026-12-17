/* ==========================================================================
   SUBSCRIPTION TRACKER FRONTEND MODULE
   Tracks: service, amount, withdrawal date, and card pulling from.
   100% local persistence via /api/subscriptions (0 AI tokens).
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const money = (n) => '$' + Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });

  const STATUSES = ['Active', 'Trial', 'Cancel Soon', 'Paused', 'Cancelled'];
  const CYCLES = ['Monthly', 'Annual', 'Quarterly', 'Weekly'];

  let state = {
    subs: [],
    promos: [],
    txs: []
  };

  // ---------- Date & Withdrawal Parsing ----------
  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function daysInMonth(year, monthZeroIndexed) {
    return new Date(year, monthZeroIndexed + 1, 0).getDate();
  }

  function startOfToday() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function toIsoLocal(dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // Parses user withdrawal input like "15", "15th", "2027-01-15", or "01/15/2027"
  function parseWithdrawalInput(raw) {
    const s = String(raw || '').trim();
    if (!s) return { withdrawalDate: '', withdrawalDay: null };

    // Pure day-of-month: "1".."31", "1st", "15th", "Every 15th", etc.
    const dayOnly = s.match(/^(?:every\s+|day\s+)?(\d{1,2})(?:st|nd|rd|th)?$/i);
    if (dayOnly) {
      const d = parseInt(dayOnly[1], 10);
      if (d >= 1 && d <= 31) {
        return { withdrawalDate: ordinal(d) + ' of month', withdrawalDay: d };
      }
    }

    // YYYY-MM-DD
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) {
      const y = +m[1], mo = +m[2], d = +m[3];
      const dt = new Date(y, mo - 1, d);
      if (dt.getMonth() === mo - 1 && dt.getDate() === d) {
        return { withdrawalDate: toIsoLocal(dt), withdrawalDay: d };
      }
    }

    // MM/DD/YYYY or MM/DD/YY
    m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (m) {
      let mo = +m[1], d = +m[2], y = +m[3];
      if (y < 100) y += 2000;
      const dt = new Date(y, mo - 1, d);
      if (dt.getMonth() === mo - 1 && dt.getDate() === d) {
        return { withdrawalDate: toIsoLocal(dt), withdrawalDay: d };
      }
    }

    // MM/DD (assume current or next upcoming year)
    m = s.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (m) {
      const today = startOfToday();
      const mo = +m[1], d = +m[2];
      let y = today.getFullYear();
      let dt = new Date(y, mo - 1, d);
      if (dt.getMonth() === mo - 1 && dt.getDate() === d) {
        if (dt < today) dt = new Date(y + 1, mo - 1, d);
        return { withdrawalDate: toIsoLocal(dt), withdrawalDay: d };
      }
    }

    // Month name + day (+ optional year), e.g. "November 18", "Nov 18th", "Nov 18, 2027"
    const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?$/i);
    if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) {
      const today = startOfToday();
      const mo = MONTHS[m[1].slice(0, 3).toLowerCase()];
      const d = +m[2];
      let y = m[3] ? +m[3] : today.getFullYear();
      let dt = new Date(y, mo - 1, d);
      if (dt.getMonth() === mo - 1 && dt.getDate() === d) {
        if (!m[3] && dt < today) dt = new Date(y + 1, mo - 1, d);
        return { withdrawalDate: toIsoLocal(dt), withdrawalDay: d };
      }
    }

    return { withdrawalDate: s, withdrawalDay: null };
  }

  // Computes the next upcoming withdrawal Date object & days remaining from today
  function computeNextCharge(sub) {
    const today = startOfToday();
    const raw = String(sub.withdrawalDate || '').trim();
    const cycle = sub.cycle || 'Monthly';

    // 1. Exact ISO date stored?
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) {
      let y = +iso[1], mo = +iso[2] - 1, anchorDay = +iso[3];
      let candidate = new Date(y, mo, anchorDay);
      if (candidate < today) {
        if (cycle === 'Weekly') {
          const diffDays = Math.ceil((today - candidate) / 86400000);
          const weeks = Math.ceil(diffDays / 7);
          candidate = new Date(candidate.getTime() + weeks * 7 * 86400000);
        } else {
          const stepMonths = cycle === 'Annual' ? 12 : cycle === 'Quarterly' ? 3 : 1;
          while (candidate < today) {
            mo += stepMonths;
            const ny = y + Math.floor(mo / 12);
            const nmo = ((mo % 12) + 12) % 12;
            candidate = new Date(ny, nmo, Math.min(anchorDay, daysInMonth(ny, nmo)));
          }
        }
      }
      const days = Math.round((candidate - today) / 86400000);
      return { nextDate: toIsoLocal(candidate), daysUntil: days };
    }

    // 2. Day-of-month stored (1..31)?
    const day = Number(sub.withdrawalDay) || (raw.match(/^(\d{1,2})/) ? parseInt(raw.match(/^(\d{1,2})/)[1], 10) : null);
    if (day && day >= 1 && day <= 31) {
      let y = today.getFullYear(), mo = today.getMonth();
      let candidate = new Date(y, mo, Math.min(day, daysInMonth(y, mo)));
      if (candidate < today) {
        mo += 1;
        if (mo > 11) { mo = 0; y += 1; }
        candidate = new Date(y, mo, Math.min(day, daysInMonth(y, mo)));
      }
      const days = Math.round((candidate - today) / 86400000);
      return { nextDate: toIsoLocal(candidate), daysUntil: days };
    }

    return { nextDate: null, daysUntil: null };
  }

  function monthlyEquivalent(sub) {
    const amt = Number(sub.amount) || 0;
    const c = sub.cycle || 'Monthly';
    if (c === 'Annual') return amt / 12;
    if (c === 'Quarterly') return amt / 3;
    if (c === 'Weekly') return (amt * 52) / 12;
    return amt;
  }

  function isActiveSub(sub) {
    return !['Paused', 'Cancelled'].includes(sub.status);
  }

  // ---------- API ----------
  async function api(path, method = 'GET', body) {
    const res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  async function loadSubscriptions() {
    try {
      const [subs, promos, txs] = await Promise.all([
        api('/api/subscriptions'),
        api('/api/promotions'),
        api('/api/transactions')
      ]);
      state.subs = subs;
      state.promos = promos;
      state.txs = txs;
      updateHeaderAndDatalist();
      renderSubscriptionsView();
    } catch (err) {
      console.error('Failed loading subscriptions:', err);
    }
  }

  function updateHeaderAndDatalist() {
    const active = state.subs.filter(isActiveSub);
    const monthlyBurn = active.reduce((s, x) => s + monthlyEquivalent(x), 0);
    const headerEl = $('stat-monthly-subs');
    if (headerEl) headerEl.textContent = money(monthlyBurn);

    // Populate card suggestions from existing subscriptions, promos, and transactions
    const cards = new Set();
    state.subs.forEach(s => { if (s.card) cards.add(s.card); });
    state.promos.forEach(p => { if (p.title) cards.add(p.title.replace(/\s*0%\s*Intro\s*APR.*$/i, '').trim()); });
    state.txs.forEach(t => { if (t.account) cards.add(t.account); });

    const dl = $('sub-cards-datalist');
    if (dl) {
      dl.innerHTML = [...cards].sort().map(c => `<option value="${esc(c)}"></option>`).join('');
    }

    // Populate Card filter dropdown preserving current selection
    const filterCard = $('subs-filter-card');
    if (filterCard) {
      const prev = filterCard.value || 'ALL';
      const usedCards = [...new Set(state.subs.map(s => s.card).filter(Boolean))].sort();
      filterCard.innerHTML = `<option value="ALL">All Cards (${usedCards.length})</option>` +
        usedCards.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
      filterCard.value = usedCards.includes(prev) ? prev : 'ALL';
    }
  }

  // ---------- Rendering ----------
  function nextChargeBadge(info, active) {
    if (!active) return '<span style="color:var(--text-muted)">—</span>';
    if (!info.nextDate) return '<span class="badge badge-amber">Set date</span>';
    const d = info.daysUntil;
    if (d === 0) return `<span class="badge badge-amber"><i class="fa-solid fa-bolt"></i> Today (${esc(info.nextDate)})</span>`;
    if (d === 1) return `<span class="badge badge-amber">Tomorrow (${esc(info.nextDate)})</span>`;
    if (d <= 7) return `<span class="badge badge-amber">In ${d}d (${esc(info.nextDate)})</span>`;
    return `<span class="badge badge-cyan">In ${d}d (${esc(info.nextDate)})</span>`;
  }

  function isZeroAprDebtCard(cardName) {
    if (!cardName) return false;
    const lc = cardName.toLowerCase();
    const digits = (cardName.match(/\b(\d{4,5})\b/) || [])[1];
    return state.promos.some(p => {
      if (!p.isInterestFree || Number(p.currentBalance) <= 0) return false;
      const title = (p.title || '').toLowerCase().replace(/\s*0%.*$/, '').trim();
      const pDigits = ((p.title || '').match(/(\d{4,5})/) || [])[1];
      if (digits && pDigits) return digits === pDigits;
      if (digits && !pDigits) return title && lc.includes(title);
      return title && lc.includes(title);
    });
  }

  function renderSubscriptionsView() {
    const active = state.subs.filter(isActiveSub);
    const monthlyBurn = active.reduce((s, x) => s + monthlyEquivalent(x), 0);
    const annualBurn = monthlyBurn * 12;

    const enriched = state.subs.map(s => ({ ...s, _next: computeNextCharge(s), _monthly: monthlyEquivalent(s) }));
    const due7 = enriched.filter(s => isActiveSub(s) && s._next.daysUntil !== null && s._next.daysUntil <= 7);
    const due7Total = due7.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
    const cancelSoonCount = state.subs.filter(s => ['Cancel Soon', 'Trial'].includes(s.status)).length;

    // 1. Summary KPIs
    $('subs-summary').innerHTML = [
      ['Monthly Burn', money(monthlyBurn), 'text-cyan'],
      ['Annual Run-Rate', money(annualBurn), 'text-purple'],
      ['Active Subscriptions', `${active.length}${cancelSoonCount ? ` (${cancelSoonCount} trial/cancel)` : ''}`, 'text-green'],
      ['Pulling Next 7 Days', `${due7.length} (${money(due7Total)})`, due7.length ? 'text-amber' : 'text-cyan']
    ].map(([label, val, cls]) => `
      <div class="stat-bubble">
        <span class="bubble-label">${esc(label)}</span>
        <span class="bubble-value ${cls}">${esc(val)}</span>
      </div>
    `).join('');

    // 2. By-Card Breakdown Strip
    const byCard = {};
    enriched.filter(isActiveSub).forEach(s => {
      const k = s.card || 'Unspecified Card';
      if (!byCard[k]) byCard[k] = { card: k, monthly: 0, count: 0 };
      byCard[k].monthly += s._monthly;
      byCard[k].count += 1;
    });
    const cardEntries = Object.values(byCard).sort((a, b) => b.monthly - a.monthly);
    const strip = $('subs-by-card');
    const selectedCard = $('subs-filter-card').value;

    if (cardEntries.length > 0) {
      strip.classList.remove('hidden');
      strip.innerHTML = `<span style="font-size:0.75rem; color:var(--text-secondary); align-self:center; margin-right:0.3rem;"><i class="fa-solid fa-credit-card"></i> Monthly pull by card:</span>` +
        cardEntries.map(c => {
          const isSel = selectedCard === c.card;
          const onDebtCard = isZeroAprDebtCard(c.card);
          return `<div class="sub-card-pill ${isSel ? 'active' : ''}" data-card="${esc(c.card)}" title="Click to filter by ${esc(c.card)}">
            <span>${esc(c.card)} <span style="color:var(--text-muted)">(${c.count})</span></span>
            <span class="pill-amt">${money(c.monthly)}/mo</span>
            ${onDebtCard ? '<i class="fa-solid fa-triangle-exclamation text-amber" title="Pulling from an active 0% APR debt-watch card"></i>' : ''}
          </div>`;
        }).join('');
    } else {
      strip.classList.add('hidden');
      strip.innerHTML = '';
    }

    // 3. Filter & Sort Table
    const statusFilter = $('subs-filter-status').value;
    const sortBy = $('subs-sort').value;
    const q = ($('global-search')?.value || '').toLowerCase().trim();

    let filtered = enriched.filter(s => {
      const cardMatch = selectedCard === 'ALL' || s.card === selectedCard;
      const statusMatch = statusFilter === 'ALL'
        ? true
        : statusFilter === 'ACTIVE_ONLY'
          ? isActiveSub(s)
          : s.status === statusFilter;
      const qMatch = !q || `${s.service} ${s.card} ${s.withdrawalDate} ${s.notes || ''} ${s.category || ''}`.toLowerCase().includes(q);
      return cardMatch && statusMatch && qMatch;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'amount') return b._monthly - a._monthly;
      if (sortBy === 'card') return String(a.card).localeCompare(String(b.card)) || a.service.localeCompare(b.service);
      if (sortBy === 'service') return a.service.localeCompare(b.service);
      // default: 'next' (soonest withdrawal first, inactive at bottom)
      const aAct = isActiveSub(a) ? 0 : 1;
      const bAct = isActiveSub(b) ? 0 : 1;
      if (aAct !== bAct) return aAct - bAct;
      const da = a._next.daysUntil ?? 99999;
      const db = b._next.daysUntil ?? 99999;
      return da - db || b._monthly - a._monthly;
    });

    const tbody = $('table-subscriptions');
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:2.25rem; color:var(--text-muted);">
        ${state.subs.length === 0
          ? 'No subscriptions tracked yet. Add your first service above (service, amount, withdrawal date, and card).'
          : 'No subscriptions match the active filters.'}
      </td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(s => {
      const activeRow = isActiveSub(s);
      const cyc = s.cycle || 'Monthly';
      const showEq = cyc !== 'Monthly';
      const onDebtCard = activeRow && isZeroAprDebtCard(s.card);
      const cycleShort = { Monthly: '/mo', Annual: '/yr', Quarterly: '/qtr', Weekly: '/wk' }[cyc] || '';

      return `<tr class="${activeRow ? '' : 'sub-row-muted'}">
        <td>
          <strong>${esc(s.service)}</strong>
          ${s.notes ? `<div style="font-size:0.74rem; color:var(--text-muted);">${esc(s.notes)}</div>` : ''}
          ${s.retentionOffer ? `<div style="font-size:0.73rem; margin-top:3px; color:${s.retentionLikelihood === 'High' ? 'var(--accent-green)' : s.retentionLikelihood === 'Moderate' ? 'var(--accent-amber)' : 'var(--text-secondary)'};"><i class="fa-solid fa-tag"></i> ${esc(s.retentionOffer)}</div>` : ''}
        </td>
        <td>
          <span class="amount-text text-cyan">${money(s.amount)}</span><span style="color:var(--text-secondary); font-size:0.75rem;">${cycleShort}</span>
          ${showEq ? `<div style="font-size:0.72rem; color:var(--text-muted); font-family:var(--font-code);">${money(s._monthly)}/mo</div>` : ''}
        </td>
        <td>${esc(s.withdrawalDate || (s.withdrawalDay ? ordinal(s.withdrawalDay) + ' of month' : '—'))}</td>
        <td>${nextChargeBadge(s._next, activeRow)}</td>
        <td>
          <span class="card-chip"><i class="fa-regular fa-credit-card"></i> ${esc(s.card)}</span>
          ${onDebtCard ? `<span class="badge badge-amber" style="margin-left:4px;" title="This card carries an active 0% APR balance on Debt Watch">0% Watch Card</span>` : ''}
        </td>
        <td>
          <select class="status-select sub-status-sel" data-id="${esc(s.id)}">
            ${STATUSES.map(st => `<option value="${st}" ${st === s.status ? 'selected' : ''}>${st}</option>`).join('')}
          </select>
        </td>
        <td>
          <div style="display:flex; gap:0.35rem;">
            <button class="btn btn-sm btn-outline btn-edit-sub" data-id="${esc(s.id)}" title="Edit subscription"><i class="fa-solid fa-pen"></i></button>
            <button class="btn btn-sm btn-danger btn-del-sub" data-id="${esc(s.id)}" title="Delete subscription"><i class="fa-solid fa-trash"></i></button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  // ---------- Add / Edit Modal ----------
  function openSubModal(existing = null) {
    $('modal-sub-dynamic')?.remove();
    const isEdit = Boolean(existing);
    const sub = existing || {
      service: '', amount: '', cycle: 'Monthly', withdrawalDate: '', card: '', status: 'Active', notes: ''
    };

    const modal = document.createElement('div');
    modal.className = 'modal-backdrop show';
    modal.id = 'modal-sub-dynamic';
    modal.innerHTML = `
      <div class="modal-box">
        <div class="modal-header">
          <h3><i class="fa-solid fa-repeat text-cyan"></i> ${isEdit ? 'Edit Subscription' : 'Add Subscription'}</h3>
          <button type="button" class="btn-close-modal" id="sub-modal-close">&times;</button>
        </div>
        <form id="form-modal-sub" autocomplete="off">
          <div class="form-row">
            <div class="form-group">
              <label>Service Name</label>
              <input type="text" id="msub-service" value="${esc(sub.service)}" placeholder="e.g. Netflix, iCloud, Gym" required>
            </div>
            <div class="form-group">
              <label>Amount ($)</label>
              <input type="number" step="0.01" min="0" id="msub-amount" value="${sub.amount !== '' ? esc(sub.amount) : ''}" placeholder="0.00" required>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Withdrawal Date / Day of Month</label>
              <input type="text" id="msub-date" value="${esc(sub.withdrawalDate)}" placeholder="e.g. 15th or 2027-01-15" required>
            </div>
            <div class="form-group">
              <label>Card Pulling From</label>
              <input type="text" id="msub-card" list="sub-cards-datalist" value="${esc(sub.card)}" placeholder="e.g. Amex Blue Cash Preferred" required>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Billing Cycle</label>
              <select id="msub-cycle">
                ${CYCLES.map(c => `<option value="${c}" ${c === (sub.cycle || 'Monthly') ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Status</label>
              <select id="msub-status">
                ${STATUSES.map(st => `<option value="${st}" ${st === (sub.status || 'Active') ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group">
            <label>Notes (optional)</label>
            <input type="text" id="msub-notes" value="${esc(sub.notes || '')}" placeholder="e.g. Family plan, cancel before renewal...">
          </div>
          <div class="form-group">
            <label>Cancel / Retention Promo Intel (optional)</label>
            <input type="text" id="msub-retention" value="${esc(sub.retentionOffer || '')}" placeholder="e.g. Cancel flow offers 50% off for 3 months">
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline" id="sub-modal-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add Subscription'}</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(modal);
    const close = () => modal.remove();
    $('sub-modal-close').onclick = close;
    $('sub-modal-cancel').onclick = close;
    $('msub-service').focus();

    $('form-modal-sub').onsubmit = async (e) => {
      e.preventDefault();
      const parsedDate = parseWithdrawalInput($('msub-date').value);
      const payload = {
        service: $('msub-service').value.trim(),
        amount: parseFloat($('msub-amount').value) || 0,
        withdrawalDate: parsedDate.withdrawalDate,
        withdrawalDay: parsedDate.withdrawalDay,
        card: $('msub-card').value.trim(),
        cycle: $('msub-cycle').value,
        status: $('msub-status').value,
        notes: $('msub-notes').value.trim(),
        retentionOffer: $('msub-retention').value.trim()
      };
      if (isEdit) {
        await api(`/api/subscriptions/${sub.id}`, 'PUT', payload);
      } else {
        await api('/api/subscriptions', 'POST', payload);
      }
      close();
      await loadSubscriptions();
    };
  }

  // ---------- Event Wiring ----------
  $('form-quick-sub')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const parsedDate = parseWithdrawalInput($('qsub-date').value);
    const payload = {
      service: $('qsub-service').value.trim(),
      amount: parseFloat($('qsub-amount').value) || 0,
      withdrawalDate: parsedDate.withdrawalDate,
      withdrawalDay: parsedDate.withdrawalDay,
      card: $('qsub-card').value.trim(),
      cycle: $('qsub-cycle').value,
      status: 'Active'
    };
    await api('/api/subscriptions', 'POST', payload);
    $('form-quick-sub').reset();
    $('qsub-service').focus();
    await loadSubscriptions();
  });

  $('btn-open-sub-modal')?.addEventListener('click', () => openSubModal());

  $('menu-add-sub')?.addEventListener('click', (e) => {
    e.preventDefault();
    $('add-record-menu')?.classList.remove('show');
    document.querySelector('[data-view="subscriptions"]')?.click();
    openSubModal();
  });

  ['subs-filter-card', 'subs-filter-status', 'subs-sort'].forEach(id => {
    $(id)?.addEventListener('change', renderSubscriptionsView);
  });

  $('global-search')?.addEventListener('input', () => {
    if ($('view-subscriptions')?.classList.contains('active')) renderSubscriptionsView();
  });

  $('subs-by-card')?.addEventListener('click', (e) => {
    const pill = e.target.closest('.sub-card-pill');
    if (!pill) return;
    const card = pill.getAttribute('data-card');
    const sel = $('subs-filter-card');
    sel.value = sel.value === card ? 'ALL' : card;
    renderSubscriptionsView();
  });

  $('table-subscriptions')?.addEventListener('change', async (e) => {
    if (!e.target.classList.contains('sub-status-sel')) return;
    await api(`/api/subscriptions/${e.target.dataset.id}`, 'PUT', { status: e.target.value });
    await loadSubscriptions();
  });

  $('table-subscriptions')?.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('.btn-edit-sub');
    const delBtn = e.target.closest('.btn-del-sub');
    if (editBtn) {
      const sub = state.subs.find(s => s.id === editBtn.dataset.id);
      if (sub) openSubModal(sub);
    } else if (delBtn) {
      const sub = state.subs.find(s => s.id === delBtn.dataset.id);
      if (confirm(`Remove "${sub ? sub.service : 'this subscription'}" from Subscription Tracker?`)) {
        await api(`/api/subscriptions/${delBtn.dataset.id}`, 'DELETE');
        await loadSubscriptions();
      }
    }
  });

  $('btn-refresh')?.addEventListener('click', loadSubscriptions);
  document.querySelector('[data-view="subscriptions"]')?.addEventListener('click', loadSubscriptions);

  loadSubscriptions();
});
