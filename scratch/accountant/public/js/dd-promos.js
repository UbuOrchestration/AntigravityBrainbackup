/* ==========================================================================
   ACTIVE CHECKING PROMOS MODULE
   Tracks direct-deposit thresholds, DD counts, rolling windows (e.g. SoFi 28d),
   debit-purchase counters (e.g. Truist 20x), companion savings holds
   (e.g. Hancock Whitney $5k/30d/60d), account/routing copy helpers, and payouts.
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const money = (n) => '$' + Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 0, maximumFractionDigits: 2
  });

  const STATUSES = ['In Progress', 'Requirements Met - Awaiting Payout', 'Paid - Keep Open', 'Completed & Closed'];
  let promos = [];
  const revealedAccounts = new Set(); // promo.id -> show unmasked account numbers

  // ---------- Date Helpers ----------
  function addDaysIso(isoDate, days) {
    if (!isoDate || !days) return '';
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + Number(days)));
    return dt.toISOString().slice(0, 10);
  }

  function todayIso() {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  }

  function daysUntil(isoDate) {
    if (!isoDate) return null;
    const t = new Date(todayIso() + 'T00:00:00Z');
    const target = new Date(isoDate + 'T00:00:00Z');
    return Math.round((target - t) / 86400000);
  }

  function deadlineBadge(isoDate, done = false, prefix = 'Due') {
    if (done) return `<span class="badge badge-green"><i class="fa-solid fa-check"></i> Met</span>`;
    if (!isoDate) return `<span class="badge badge-cyan">Clock starts on 1st DD</span>`;
    const d = daysUntil(isoDate);
    if (d < 0) return `<span class="badge badge-amber">Past (${esc(isoDate)})</span>`;
    if (d <= 14) return `<span class="badge badge-amber">${prefix} ${esc(isoDate)} (${d}d left)</span>`;
    return `<span class="badge badge-cyan">${prefix} ${esc(isoDate)} (${d}d left)</span>`;
  }

  function maskAcct(num, show) {
    const s = String(num || '');
    if (show || s.length <= 4) return s;
    return '••••••' + s.slice(-4);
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

  async function loadCheckingPromos() {
    try {
      promos = await api('/api/dd-promos');
      renderSummaryAndCards();
      renderOverviewPreview();
    } catch (err) {
      console.error('Error loading Active Checking Promos:', err);
    }
  }

  function evaluatePromo(p) {
    const ddVolMet = (Number(p.ddCurrent) || 0) >= (Number(p.ddRequired) || 0);
    const ddCntReq = Number(p.ddCountRequired) || 1;
    const ddCntMet = (Number(p.ddCountCurrent) || 0) >= ddCntReq;
    const ddMet = ddVolMet && ddCntMet;

    let effectiveDdDeadline = p.ddDeadline || '';
    if (p.ddWindowType === 'from_first_dd') {
      effectiveDdDeadline = p.firstDdDate ? addDaysIso(p.firstDdDate, p.ddWindowDays || 28) : '';
    } else if (!effectiveDdDeadline && p.openDate && p.ddWindowDays) {
      effectiveDdDeadline = addDaysIso(p.openDate, p.ddWindowDays);
    }

    const debitMet = !p.hasDebitReq || (Number(p.debitCountCurrent) || 0) >= (Number(p.debitCountRequired) || 0);

    let savFunded = !p.hasSavingsReq || (Number(p.savingsCurrent) || 0) >= (Number(p.savingsRequired) || 0);
    let savHoldEnd = p.savingsHoldEndDate || (p.savingsFundedDate && p.savingsHoldDays ? addDaysIso(p.savingsFundedDate, p.savingsHoldDays) : '');
    let savHoldDaysLeft = savHoldEnd ? daysUntil(savHoldEnd) : null;
    let savMet = !p.hasSavingsReq || (savFunded && Boolean(p.savingsFundedDate) && savHoldDaysLeft !== null && savHoldDaysLeft <= 0);

    const allReqsMet = ddMet && debitMet && savMet;
    return { ddMet, ddCntReq, effectiveDdDeadline, debitMet, savFunded, savHoldEnd, savHoldDaysLeft, savMet, allReqsMet };
  }

  // ---------- Main View Render ----------
  function renderSummaryAndCards() {
    const active = promos.filter(p => p.status !== 'Completed & Closed');
    const pendingBonus = active.filter(p => !p.bonusPaidDate).reduce((s, p) => s + (Number(p.expectedBonus) || 0), 0);
    const paidTotal = promos.reduce((s, p) => s + (Number(p.bonusPaidAmount) || 0), 0);
    const ddRemaining = active.reduce((s, p) => s + Math.max(0, (Number(p.ddRequired) || 0) - (Number(p.ddCurrent) || 0)), 0);
    const savToFund = active.filter(p => p.hasSavingsReq && (Number(p.savingsCurrent) || 0) < (Number(p.savingsRequired) || 0))
      .reduce((s, p) => s + ((Number(p.savingsRequired) || 0) - (Number(p.savingsCurrent) || 0)), 0);

    const sumEl = $('dd-promos-summary');
    if (sumEl) {
      sumEl.innerHTML = [
        ['Active Checking Promos', active.length, 'text-green'],
        ['Expected Pending Payouts', money(pendingBonus), 'text-cyan'],
        ['Total DD Still Needed', money(ddRemaining), ddRemaining > 0 ? 'text-amber' : 'text-green'],
        ['Savings Still to Fund / Earned', savToFund > 0 ? `${money(savToFund)} to fund` : `${money(paidTotal)} paid`, savToFund > 0 ? 'text-amber' : 'text-purple']
      ].map(([l, v, c]) => `<div class="stat-bubble"><span class="bubble-label">${esc(l)}</span><span class="bubble-value ${c}">${esc(v)}</span></div>`).join('');
    }

    const container = $('dd-promos-container');
    if (!container) return;

    const q = ($('global-search')?.value || '').toLowerCase().trim();
    const list = promos.filter(p => !q || `${p.institution} ${p.accountTitle} ${p.notes || ''}`.toLowerCase().includes(q));

    if (!list.length) {
      container.innerHTML = `<p style="color:var(--text-muted); padding:1.5rem; text-align:center;">No active checking promos tracked yet.</p>`;
      return;
    }

    container.innerHTML = list.map(p => {
      const ev = evaluatePromo(p);
      const showNums = revealedAccounts.has(p.id);
      const ddPct = p.ddRequired > 0 ? Math.min(100, Math.round(((Number(p.ddCurrent) || 0) / p.ddRequired) * 100)) : 100;
      const debitPct = p.hasDebitReq && p.debitCountRequired > 0
        ? Math.min(100, Math.round(((Number(p.debitCountCurrent) || 0) / p.debitCountRequired) * 100)) : 100;
      const savPct = p.hasSavingsReq && p.savingsRequired > 0
        ? Math.min(100, Math.round(((Number(p.savingsCurrent) || 0) / p.savingsRequired) * 100)) : 100;

      const acctsHtml = Array.isArray(p.accounts) && p.accounts.length ? `
        <div class="chkpromo-acct-strip">
          ${p.accounts.map(a => `
            <div class="acct-pill">
              <strong style="color:var(--text-primary)">${esc(a.label)}:</strong>
              <span>Acct <code>${esc(maskAcct(a.accountNumber, showNums))}</code></span>
              <button class="btn btn-sm btn-outline btn-copy-val" data-val="${esc(a.accountNumber)}" title="Copy Account Number"><i class="fa-regular fa-copy"></i> Acct</button>
              <span>Routing <code>${esc(a.routingNumber)}</code></span>
              <button class="btn btn-sm btn-outline btn-copy-val" data-val="${esc(a.routingNumber)}" title="Copy Routing Number"><i class="fa-regular fa-copy"></i> Rtg</button>
            </div>
          `).join('')}
          <button class="btn btn-sm btn-outline btn-toggle-acct" data-id="${esc(p.id)}" title="Show/Hide full account numbers">
            <i class="fa-regular ${showNums ? 'fa-eye-slash' : 'fa-eye'}"></i> ${showNums ? 'Hide #' : 'Show #'}
          </button>
        </div>
      ` : '';

      const ddSubline = p.ddWindowType === 'from_first_dd'
        ? (p.firstDdDate ? `1st DD posted ${esc(p.firstDdDate)} • ${p.ddWindowDays}-day window` : `${p.ddWindowDays}-day window begins on 1st DD`)
        : `${p.ddWindowDays}-day window from ${esc(p.openDate)}`;

      return `<div class="chkpromo-card">
        <div class="chkpromo-top">
          <div>
            <div style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap;">
              <h4 style="font-family:var(--font-heading); font-size:1.18rem; color:#fff;">${esc(p.institution)} — ${esc(p.accountTitle)}</h4>
              <span class="badge ${p.bonusPaidDate ? 'badge-green' : ev.allReqsMet ? 'badge-cyan' : 'badge-amber'}">
                ${p.bonusPaidDate ? `PAID ${money(p.bonusPaidAmount || p.expectedBonus)} (${esc(p.bonusPaidDate)})` : `Target Bonus: ${money(p.expectedBonus)}`}
              </span>
            </div>
            <div style="font-size:0.8rem; color:var(--text-secondary); margin-top:3px;">
              Opened: <strong>${esc(p.openDate)}</strong> • ${esc(p.bonusBreakdown || '')}
            </div>
          </div>
          <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
            <select class="status-select chkpromo-status" data-id="${esc(p.id)}">
              ${STATUSES.map(st => `<option value="${st}" ${st === p.status ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
            ${!p.bonusPaidDate ? `<button class="btn btn-sm btn-success btn-mark-paid" data-id="${esc(p.id)}"><i class="fa-solid fa-dollar-sign"></i> Mark Paid</button>` : ''}
            <button class="btn btn-sm btn-outline btn-edit-chkpromo" data-id="${esc(p.id)}" title="Edit promo details"><i class="fa-solid fa-pen"></i></button>
            <button class="btn btn-sm btn-danger btn-del-chkpromo" data-id="${esc(p.id)}" title="Delete"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>

        ${acctsHtml}

        <div class="chkpromo-milestones">
          <!-- Milestone 1: Direct Deposits -->
          <div class="milestone-box ${ev.ddMet ? 'done' : ''}">
            <div class="milestone-head">
              <span><i class="fa-solid fa-money-bill-transfer text-cyan"></i> Direct Deposits</span>
              ${deadlineBadge(ev.effectiveDdDeadline, ev.ddMet)}
            </div>
            <div style="font-size:0.75rem; color:var(--text-secondary); margin-bottom:0.4rem;">
              ${esc(ddSubline)}${ev.ddCntReq > 1 ? ` • Count: <strong>${p.ddCountCurrent || 0}/${ev.ddCntReq}</strong> DDs` : ''}
            </div>
            <div class="progress-bar-container">
              <div class="progress-info">
                <span>${money(p.ddCurrent || 0)} / ${money(p.ddRequired)}</span>
                <span>${ddPct}%</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${ddPct}%"></div></div>
            </div>
            <div style="display:flex; gap:0.4rem; margin-top:0.55rem; flex-wrap:wrap;">
              <button class="btn btn-sm btn-primary btn-log-dd" data-id="${esc(p.id)}"><i class="fa-solid fa-plus"></i> Log DD</button>
              ${(p.ddLog && p.ddLog.length) ? `<span style="font-size:0.72rem; color:var(--text-muted); align-self:center;">Last: ${esc(p.ddLog[p.ddLog.length - 1])}</span>` : ''}
            </div>
          </div>

          <!-- Milestone 2: Debit Purchases (if required, e.g. Truist) -->
          ${p.hasDebitReq ? `
          <div class="milestone-box ${ev.debitMet ? 'done' : ''}">
            <div class="milestone-head">
              <span><i class="fa-solid fa-credit-card text-purple"></i> Debit Purchases</span>
              ${deadlineBadge(p.debitDeadline || ev.effectiveDdDeadline, ev.debitMet)}
            </div>
            <div style="font-size:0.75rem; color:var(--text-secondary); margin-bottom:0.4rem;">
              Must post within ${p.ddWindowDays} days of opening
            </div>
            <div class="progress-bar-container">
              <div class="progress-info">
                <span>${p.debitCountCurrent || 0} / ${p.debitCountRequired} posted purchases</span>
                <span>${debitPct}%</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${debitPct}%"></div></div>
            </div>
            <div style="display:flex; gap:0.4rem; margin-top:0.55rem;">
              <button class="btn btn-sm btn-outline btn-inc-debit" data-id="${esc(p.id)}" data-delta="1">+1 Swipe</button>
              <button class="btn btn-sm btn-outline btn-inc-debit" data-id="${esc(p.id)}" data-delta="5">+5</button>
              <button class="btn btn-sm btn-outline btn-set-debit" data-id="${esc(p.id)}">Set Count</button>
            </div>
          </div>` : ''}

          <!-- Milestone 3: Companion Savings Hold (if required, e.g. Hancock Whitney) -->
          ${p.hasSavingsReq ? `
          <div class="milestone-box ${ev.savMet ? 'done' : ''}">
            <div class="milestone-head">
              <span><i class="fa-solid fa-piggy-bank text-amber"></i> Savings Deposit &amp; ${p.savingsHoldDays}d Hold</span>
              ${p.savingsFundedDate
                ? deadlineBadge(ev.savHoldEnd, ev.savMet, 'Hold until')
                : deadlineBadge(p.savingsDepositDeadline, false, 'Deposit by')}
            </div>
            <div style="font-size:0.75rem; color:var(--text-secondary); margin-bottom:0.4rem;">
              ${p.savingsFundedDate
                ? `Funded ${esc(p.savingsFundedDate)} • Hold ${money(p.savingsRequired)} through ${esc(ev.savHoldEnd)}`
                : `Deposit ${money(p.savingsRequired)} within ${p.savingsDepositWindowDays}d (by ${esc(p.savingsDepositDeadline)}), then hold ${p.savingsHoldDays}d`}
            </div>
            <div class="progress-bar-container">
              <div class="progress-info">
                <span>${money(p.savingsCurrent || 0)} / ${money(p.savingsRequired)}</span>
                <span>${savPct}%</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${savPct}%"></div></div>
            </div>
            <div style="display:flex; gap:0.4rem; margin-top:0.55rem;">
              <button class="btn btn-sm btn-amber btn-fund-savings" data-id="${esc(p.id)}">
                <i class="fa-solid fa-check"></i> ${p.savingsFundedDate ? 'Update Savings Date/Amt' : `Mark ${money(p.savingsRequired)} Funded`}
              </button>
            </div>
          </div>` : ''}

          <!-- Milestone 4: Payout & Standing Rules -->
          <div class="milestone-box ${p.bonusPaidDate ? 'done' : ''}">
            <div class="milestone-head">
              <span><i class="fa-solid fa-calendar-check text-green"></i> Payout &amp; Safe-Close Rules</span>
              ${p.payoutByDate ? deadlineBadge(p.payoutByDate, Boolean(p.bonusPaidDate), 'Pays by') : `<span class="badge badge-purple">Per verification</span>`}
            </div>
            <div style="font-size:0.78rem; color:var(--text-primary); margin-bottom:0.35rem;">
              <strong>Payout:</strong> ${esc(p.payoutRule || 'See terms')}
            </div>
            ${p.safeCloseDate ? `<div style="font-size:0.76rem; color:var(--accent-amber); margin-bottom:0.35rem;"><strong>Earliest fee-free close (${p.safeCloseDays}d):</strong> ${esc(p.safeCloseDate)}</div>` : ''}
            <div style="font-size:0.74rem; color:var(--text-secondary);">
              ${esc(p.standingRules || '')}
            </div>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  // ---------- Executive Overview Quick Widget ----------
  function renderOverviewPreview() {
    const box = $('overview-dd-promos-list');
    if (!box) return;
    const active = promos.filter(p => p.status !== 'Completed & Closed');
    if (!active.length) {
      box.innerHTML = `<p style="color:var(--text-muted); font-size:0.82rem;">No active checking promos in progress.</p>`;
      return;
    }
    box.innerHTML = `<div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:1rem;">` +
      active.map(p => {
        const ev = evaluatePromo(p);
        const ddPct = p.ddRequired > 0 ? Math.min(100, Math.round(((Number(p.ddCurrent) || 0) / p.ddRequired) * 100)) : 100;
        return `<div style="background:rgba(0,0,0,0.22); border:1px solid var(--border-color); border-radius:10px; padding:0.9rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <strong>${esc(p.institution)} (${money(p.expectedBonus)})</strong>
            ${deadlineBadge(ev.effectiveDdDeadline, ev.ddMet)}
          </div>
          <div style="font-size:0.76rem; color:var(--text-secondary); margin-bottom:6px;">
            DD: ${money(p.ddCurrent || 0)}/${money(p.ddRequired)}${p.hasDebitReq ? ` • Swipes: ${p.debitCountCurrent || 0}/${p.debitCountRequired}` : ''}${p.hasSavingsReq ? ` • Savings: ${money(p.savingsCurrent || 0)}/${money(p.savingsRequired)}` : ''}
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${ddPct}%"></div></div>
        </div>`;
      }).join('') + `</div>`;
  }

  // ---------- Add / Edit Modal ----------
  function openCheckingPromoModal(existing = null) {
    $('modal-chkpromo')?.remove();
    const isEdit = Boolean(existing);
    const p = existing || {
      institution: '', accountTitle: '', expectedBonus: 400, bonusBreakdown: '',
      openDate: todayIso(), ddRequired: 1000, ddCurrent: 0, ddCountRequired: 1,
      ddWindowType: 'from_open', ddWindowDays: 90,
      hasDebitReq: false, debitCountRequired: 0,
      hasSavingsReq: false, savingsRequired: 0, savingsDepositWindowDays: 30, savingsHoldDays: 60,
      payoutRule: '', payoutWindowDays: 0, safeCloseDays: 180, standingRules: '',
      accounts: [{ label: 'Checking', accountNumber: '', routingNumber: '' }]
    };
    const acct0 = (p.accounts && p.accounts[0]) || { label: 'Checking', accountNumber: '', routingNumber: '' };
    const acct1 = (p.accounts && p.accounts[1]) || { label: 'Savings', accountNumber: '', routingNumber: '' };

    const m = document.createElement('div');
    m.className = 'modal-backdrop show';
    m.id = 'modal-chkpromo';
    m.innerHTML = `<div class="modal-box" style="max-width:620px; max-height:92vh; overflow-y:auto;">
      <div class="modal-header">
        <h3><i class="fa-solid fa-money-bill-transfer text-green"></i> ${isEdit ? 'Edit Active Checking Promo' : 'Track New Checking Promo'}</h3>
        <button type="button" class="btn-close-modal" id="chk-close">&times;</button>
      </div>
      <form id="form-chkpromo" autocomplete="off">
        <div class="form-row">
          <div class="form-group"><label>Bank / Institution</label><input type="text" id="cp-inst" value="${esc(p.institution)}" required></div>
          <div class="form-group"><label>Account Product</label><input type="text" id="cp-title" value="${esc(p.accountTitle)}" required></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Expected Bonus ($)</label><input type="number" step="1" id="cp-bonus" value="${esc(p.expectedBonus)}" required></div>
          <div class="form-group"><label>Opened Date</label><input type="date" id="cp-open" value="${esc(p.openDate)}" required></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Checking Account #</label><input type="text" id="cp-acct0" value="${esc(acct0.accountNumber)}"></div>
          <div class="form-group"><label>Checking Routing #</label><input type="text" id="cp-rtg0" value="${esc(acct0.routingNumber)}"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Savings Account # (optional)</label><input type="text" id="cp-acct1" value="${esc(acct1.accountNumber)}"></div>
          <div class="form-group"><label>Savings Routing # (optional)</label><input type="text" id="cp-rtg1" value="${esc(acct1.routingNumber)}"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Total DD Required ($)</label><input type="number" step="1" id="cp-ddreq" value="${esc(p.ddRequired)}"></div>
          <div class="form-group"><label>Min # of DDs Required</label><input type="number" step="1" id="cp-ddcnt" value="${esc(p.ddCountRequired || 1)}"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>DD Window (Days)</label><input type="number" step="1" id="cp-dddays" value="${esc(p.ddWindowDays || 90)}"></div>
          <div class="form-group"><label>DD Clock Starts</label>
            <select id="cp-ddtype">
              <option value="from_open" ${p.ddWindowType !== 'from_first_dd' ? 'selected' : ''}>From Account Opening</option>
              <option value="from_first_dd" ${p.ddWindowType === 'from_first_dd' ? 'selected' : ''}>From 1st Direct Deposit (e.g. SoFi)</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Debit Purchases Required (0 = none)</label><input type="number" step="1" id="cp-debit" value="${esc(p.hasDebitReq ? p.debitCountRequired : 0)}"></div>
          <div class="form-group"><label>Savings Deposit Required ($0 = none)</label><input type="number" step="1" id="cp-savreq" value="${esc(p.hasSavingsReq ? p.savingsRequired : 0)}"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Savings Deposit Window (Days)</label><input type="number" step="1" id="cp-savdepdays" value="${esc(p.savingsDepositWindowDays || 30)}"></div>
          <div class="form-group"><label>Savings Hold Duration (Days)</label><input type="number" step="1" id="cp-savholddays" value="${esc(p.savingsHoldDays || 60)}"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Payout Window Days (0 = custom rule)</label><input type="number" step="1" id="cp-paydays" value="${esc(p.payoutWindowDays || 0)}"></div>
          <div class="form-group"><label>Safe-Close Days (0 = none)</label><input type="number" step="1" id="cp-closedays" value="${esc(p.safeCloseDays || 0)}"></div>
        </div>
        <div class="form-group"><label>Payout Timing Description</label><input type="text" id="cp-payrule" value="${esc(p.payoutRule || '')}" placeholder="e.g. Within 10 business days of qualifying"></div>
        <div class="form-group"><label>Standing &amp; Fee-Waiver Rules</label><textarea id="cp-rules" rows="2">${esc(p.standingRules || '')}</textarea></div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" id="chk-cancel">Cancel</button>
          <button type="submit" class="btn btn-success">${isEdit ? 'Save Changes' : 'Start Tracking'}</button>
        </div>
      </form>
    </div>`;
    document.body.appendChild(m);
    const close = () => m.remove();
    $('chk-close').onclick = close;
    $('chk-cancel').onclick = close;

    $('form-chkpromo').onsubmit = async (e) => {
      e.preventDefault();
      const openDate = $('cp-open').value;
      const ddWindowType = $('cp-ddtype').value;
      const ddWindowDays = parseInt($('cp-dddays').value, 10) || 90;
      const debitReq = parseInt($('cp-debit').value, 10) || 0;
      const savReq = parseFloat($('cp-savreq').value) || 0;
      const savDepDays = parseInt($('cp-savdepdays').value, 10) || 30;
      const savHoldDays = parseInt($('cp-savholddays').value, 10) || 60;
      const payDays = parseInt($('cp-paydays').value, 10) || 0;
      const closeDays = parseInt($('cp-closedays').value, 10) || 0;

      const accounts = [];
      if ($('cp-acct0').value.trim() || $('cp-rtg0').value.trim()) {
        accounts.push({ label: 'Checking', accountNumber: $('cp-acct0').value.trim(), routingNumber: $('cp-rtg0').value.trim() });
      }
      if ($('cp-acct1').value.trim() || $('cp-rtg1').value.trim()) {
        accounts.push({ label: 'Savings', accountNumber: $('cp-acct1').value.trim(), routingNumber: $('cp-rtg1').value.trim() });
      }

      const payload = {
        ...p,
        institution: $('cp-inst').value.trim(),
        accountTitle: $('cp-title').value.trim(),
        expectedBonus: parseFloat($('cp-bonus').value) || 0,
        openDate,
        accounts,
        ddRequired: parseFloat($('cp-ddreq').value) || 0,
        ddCountRequired: parseInt($('cp-ddcnt').value, 10) || 1,
        ddWindowType,
        ddWindowDays,
        ddDeadline: ddWindowType === 'from_open' ? addDaysIso(openDate, ddWindowDays) : (p.firstDdDate ? addDaysIso(p.firstDdDate, ddWindowDays) : ''),
        hasDebitReq: debitReq > 0,
        debitCountRequired: debitReq,
        debitDeadline: debitReq > 0 ? addDaysIso(openDate, ddWindowDays) : '',
        hasSavingsReq: savReq > 0,
        savingsRequired: savReq,
        savingsDepositWindowDays: savReq > 0 ? savDepDays : 0,
        savingsDepositDeadline: savReq > 0 ? addDaysIso(openDate, savDepDays) : '',
        savingsHoldDays: savReq > 0 ? savHoldDays : 0,
        payoutWindowDays: payDays,
        payoutByDate: payDays > 0 ? addDaysIso(openDate, payDays) : '',
        safeCloseDays: closeDays,
        safeCloseDate: closeDays > 0 ? addDaysIso(openDate, closeDays) : '',
        payoutRule: $('cp-payrule').value.trim(),
        standingRules: $('cp-rules').value.trim()
      };

      if (isEdit) await api(`/api/dd-promos/${p.id}`, 'PUT', payload);
      else await api('/api/dd-promos', 'POST', payload);
      close();
      await loadCheckingPromos();
    };
  }

  // ---------- Event Delegation ----------
  $('btn-add-ddpromo')?.addEventListener('click', () => openCheckingPromoModal());
  $('menu-add-ddpromo')?.addEventListener('click', (e) => {
    e.preventDefault();
    $('add-record-menu')?.classList.remove('show');
    document.querySelector('[data-view="dd-promos"]')?.click();
    openCheckingPromoModal();
  });
  $('btn-goto-ddpromos')?.addEventListener('click', () => {
    document.querySelector('[data-view="dd-promos"]')?.click();
  });

  document.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('.btn-copy-val');
    if (copyBtn) {
      const val = copyBtn.dataset.val;
      try {
        await navigator.clipboard.writeText(val);
        const orig = copyBtn.innerHTML;
        copyBtn.innerHTML = '<i class="fa-solid fa-check text-green"></i> Copied';
        setTimeout(() => { copyBtn.innerHTML = orig; }, 1400);
      } catch (_) {
        prompt('Copy number:', val);
      }
      return;
    }

    const togBtn = e.target.closest('.btn-toggle-acct');
    if (togBtn) {
      const id = togBtn.dataset.id;
      if (revealedAccounts.has(id)) revealedAccounts.delete(id);
      else revealedAccounts.add(id);
      renderSummaryAndCards();
      return;
    }

    const logDdBtn = e.target.closest('.btn-log-dd');
    if (logDdBtn) {
      const p = promos.find(x => x.id === logDdBtn.dataset.id);
      if (!p) return;
      const amtStr = prompt(`Enter Direct Deposit amount posted to ${p.institution} ($):`, '');
      if (amtStr === null) return;
      const amt = parseFloat(amtStr);
      if (!(amt > 0)) { alert('Enter a positive dollar amount.'); return; }
      const dateStr = prompt('Date this Direct Deposit posted (YYYY-MM-DD):', todayIso());
      if (!dateStr) return;
      const firstDdDate = p.firstDdDate || dateStr;
      const ddDeadline = p.ddWindowType === 'from_first_dd' ? addDaysIso(firstDdDate, p.ddWindowDays || 28) : p.ddDeadline;
      const ddLog = [...(p.ddLog || []), `${money(amt)} on ${dateStr}`];
      await api(`/api/dd-promos/${p.id}`, 'PUT', {
        ddCurrent: Math.round(((Number(p.ddCurrent) || 0) + amt) * 100) / 100,
        ddCountCurrent: (Number(p.ddCountCurrent) || 0) + 1,
        firstDdDate,
        ddDeadline,
        ddLog
      });
      await loadCheckingPromos();
      return;
    }

    const incDeb = e.target.closest('.btn-inc-debit');
    if (incDeb) {
      const p = promos.find(x => x.id === incDeb.dataset.id);
      if (!p) return;
      const delta = parseInt(incDeb.dataset.delta, 10) || 1;
      await api(`/api/dd-promos/${p.id}`, 'PUT', {
        debitCountCurrent: (Number(p.debitCountCurrent) || 0) + delta
      });
      await loadCheckingPromos();
      return;
    }

    const setDeb = e.target.closest('.btn-set-debit');
    if (setDeb) {
      const p = promos.find(x => x.id === setDeb.dataset.id);
      if (!p) return;
      const v = prompt(`Total posted debit purchases for ${p.institution} (need ${p.debitCountRequired}):`, String(p.debitCountCurrent || 0));
      if (v === null) return;
      await api(`/api/dd-promos/${p.id}`, 'PUT', { debitCountCurrent: Math.max(0, parseInt(v, 10) || 0) });
      await loadCheckingPromos();
      return;
    }

    const fundSav = e.target.closest('.btn-fund-savings');
    if (fundSav) {
      const p = promos.find(x => x.id === fundSav.dataset.id);
      if (!p) return;
      const amtStr = prompt(`Savings balance deposited into ${p.institution} ($):`, String(p.savingsCurrent || p.savingsRequired));
      if (amtStr === null) return;
      const amt = parseFloat(amtStr) || 0;
      const dt = prompt('Date full savings deposit posted (YYYY-MM-DD):', p.savingsFundedDate || todayIso());
      if (dt === null) return;
      const holdEnd = dt ? addDaysIso(dt, p.savingsHoldDays || 60) : '';
      await api(`/api/dd-promos/${p.id}`, 'PUT', {
        savingsCurrent: amt,
        savingsFundedDate: dt,
        savingsHoldEndDate: holdEnd
      });
      await loadCheckingPromos();
      return;
    }

    const paidBtn = e.target.closest('.btn-mark-paid');
    if (paidBtn) {
      const p = promos.find(x => x.id === paidBtn.dataset.id);
      if (!p) return;
      const amtStr = prompt(`Bonus amount paid by ${p.institution} ($):`, String(p.expectedBonus));
      if (amtStr === null) return;
      const dt = prompt('Date bonus posted (YYYY-MM-DD):', todayIso());
      if (!dt) return;
      await api(`/api/dd-promos/${p.id}`, 'PUT', {
        bonusPaidAmount: parseFloat(amtStr) || p.expectedBonus,
        bonusPaidDate: dt,
        status: p.safeCloseDate && daysUntil(p.safeCloseDate) > 0 ? 'Paid - Keep Open' : 'Completed & Closed'
      });
      await loadCheckingPromos();
      return;
    }

    const editBtn = e.target.closest('.btn-edit-chkpromo');
    if (editBtn) {
      const p = promos.find(x => x.id === editBtn.dataset.id);
      if (p) openCheckingPromoModal(p);
      return;
    }

    const delBtn = e.target.closest('.btn-del-chkpromo');
    if (delBtn) {
      const p = promos.find(x => x.id === delBtn.dataset.id);
      if (p && confirm(`Remove ${p.institution} from Active Checking Promos?`)) {
        await api(`/api/dd-promos/${p.id}`, 'DELETE');
        await loadCheckingPromos();
      }
    }
  });

  document.addEventListener('change', async (e) => {
    if (!e.target.classList.contains('chkpromo-status')) return;
    await api(`/api/dd-promos/${e.target.dataset.id}`, 'PUT', { status: e.target.value });
    await loadCheckingPromos();
  });

  $('global-search')?.addEventListener('input', () => {
    if ($('view-dd-promos')?.classList.contains('active')) renderSummaryAndCards();
  });
  $('btn-refresh')?.addEventListener('click', loadCheckingPromos);
  document.querySelector('[data-view="dd-promos"]')?.addEventListener('click', loadCheckingPromos);

  loadCheckingPromos();
});
