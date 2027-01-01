/* ==========================================================================
   ACTIVE CHECKING PROMOS MODULE
   Displays Account # & Routing # directly on screen (with 1-click Copy) and
   provides inline Direct Deposit logging + itemized DD ledger (no window.prompt
   needed, works seamlessly in built-in IDE webview & standard browsers).
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const money = (n) => '$' + Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 0, maximumFractionDigits: 2
  });
  const money2 = (n) => '$' + Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });

  const STATUSES = ['In Progress', 'Requirements Met - Awaiting Payout', 'Paid - Keep Open', 'Completed & Closed'];
  let promos = [];
  const maskedAccounts = new Set(); // visible by default so Account # & Routing # are always easy to see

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

  function formatAcct(num, isMasked) {
    const s = String(num || '');
    if (!isMasked || s.length <= 4) return s;
    return '••••••' + s.slice(-4);
  }

  function normalizeDdEntries(p) {
    if (Array.isArray(p.ddEntries)) return p.ddEntries;
    return [];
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

    const savFunded = !p.hasSavingsReq || (Number(p.savingsCurrent) || 0) >= (Number(p.savingsRequired) || 0);
    const savHoldEnd = p.savingsHoldEndDate || (p.savingsFundedDate && p.savingsHoldDays ? addDaysIso(p.savingsFundedDate, p.savingsHoldDays) : '');
    const savHoldDaysLeft = savHoldEnd ? daysUntil(savHoldEnd) : null;
    const savMet = !p.hasSavingsReq || (savFunded && Boolean(p.savingsFundedDate) && savHoldDaysLeft !== null && savHoldDaysLeft <= 0);

    const allReqsMet = ddMet && debitMet && savMet;
    return { ddMet, ddCntReq, effectiveDdDeadline, debitMet, savFunded, savHoldEnd, savHoldDaysLeft, savMet, allReqsMet };
  }

  // ---------- Main View Render ----------
  function renderSummaryAndCards() {
    const active = promos.filter(p => p.status !== 'Completed & Closed');
    const pendingBonus = active.filter(p => !p.bonusPaidDate).reduce((s, p) => s + (Number(p.expectedBonus) || 0), 0);
    const ddPosted = active.reduce((s, p) => s + (Number(p.ddCurrent) || 0), 0);
    const ddRemaining = active.reduce((s, p) => s + Math.max(0, (Number(p.ddRequired) || 0) - (Number(p.ddCurrent) || 0)), 0);
    const savToFund = active.filter(p => p.hasSavingsReq && (Number(p.savingsCurrent) || 0) < (Number(p.savingsRequired) || 0))
      .reduce((s, p) => s + ((Number(p.savingsRequired) || 0) - (Number(p.savingsCurrent) || 0)), 0);

    const sumEl = $('dd-promos-summary');
    if (sumEl) {
      sumEl.innerHTML = [
        ['Active Checking Promos', active.length, 'text-green'],
        ['Expected Bonus Pipeline', money(pendingBonus), 'text-cyan'],
        ['Direct Deposits Logged', `${money(ddPosted)} (${money(ddRemaining)} left)`, ddRemaining > 0 ? 'text-amber' : 'text-green'],
        ['Savings Hold Pending', savToFund > 0 ? `${money(savToFund)} due 01/27` : 'All funded', savToFund > 0 ? 'text-amber' : 'text-green']
      ].map(([l, v, c]) => `<div class="stat-bubble"><span class="bubble-label">${esc(l)}</span><span class="bubble-value ${c}">${esc(v)}</span></div>`).join('');
    }

    const container = $('dd-promos-container');
    if (!container) return;

    const q = ($('global-search')?.value || '').toLowerCase().trim();
    const list = promos.filter(p => !q || `${p.institution} ${p.accountTitle} ${p.notes || ''} ${(p.accounts || []).map(a => a.accountNumber + ' ' + a.routingNumber).join(' ')}`.toLowerCase().includes(q));

    if (!list.length) {
      container.innerHTML = `<p style="color:var(--text-muted); padding:1.5rem; text-align:center;">No active checking promos tracked yet.</p>`;
      return;
    }

    container.innerHTML = list.map(p => {
      const ev = evaluatePromo(p);
      const isMasked = maskedAccounts.has(p.id);
      const ddPct = p.ddRequired > 0 ? Math.min(100, Math.round(((Number(p.ddCurrent) || 0) / p.ddRequired) * 100)) : 100;
      const debitPct = p.hasDebitReq && p.debitCountRequired > 0
        ? Math.min(100, Math.round(((Number(p.debitCountCurrent) || 0) / p.debitCountRequired) * 100)) : 100;
      const savPct = p.hasSavingsReq && p.savingsRequired > 0
        ? Math.min(100, Math.round(((Number(p.savingsCurrent) || 0) / p.savingsRequired) * 100)) : 100;
      const entries = normalizeDdEntries(p);

      const acctsHtml = Array.isArray(p.accounts) && p.accounts.length ? `
        <div class="chkpromo-acct-strip">
          ${p.accounts.map(a => `
            <div class="acct-pill">
              <strong style="color:var(--accent-green);"><i class="fa-solid fa-building-columns"></i> ${esc(a.label)}</strong>
              <span>Account #: <code>${esc(formatAcct(a.accountNumber, isMasked))}</code></span>
              <button type="button" class="btn btn-sm btn-outline btn-copy-val" data-val="${esc(a.accountNumber)}" title="Copy Account Number"><i class="fa-regular fa-copy"></i> Copy Acct</button>
              <span>Routing #: <code>${esc(a.routingNumber)}</code></span>
              <button type="button" class="btn btn-sm btn-outline btn-copy-val" data-val="${esc(a.routingNumber)}" title="Copy Routing Number"><i class="fa-regular fa-copy"></i> Copy Rtg</button>
            </div>
          `).join('')}
          <button type="button" class="btn btn-sm btn-outline btn-toggle-acct" data-id="${esc(p.id)}" title="Mask or unmask account numbers">
            <i class="fa-regular ${isMasked ? 'fa-eye' : 'fa-eye-slash'}"></i> ${isMasked ? 'Show #' : 'Mask #'}
          </button>
        </div>
      ` : '';

      const ddSubline = p.ddWindowType === 'from_first_dd'
        ? (p.firstDdDate ? `1st DD posted ${esc(p.firstDdDate)} • ${p.ddWindowDays}-day window` : `${p.ddWindowDays}-day window starts on 1st DD`)
        : `${p.ddWindowDays}-day window from ${esc(p.openDate)}`;

      return `<div class="chkpromo-card">
        <div class="chkpromo-top">
          <div>
            <div style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap;">
              <h4 style="font-family:var(--font-heading); font-size:1.18rem; color:#fff;">${esc(p.institution)} — ${esc(p.accountTitle)}</h4>
              <span class="badge ${p.bonusPaidDate ? 'badge-green' : ev.allReqsMet ? 'badge-cyan' : 'badge-amber'}">
                ${p.bonusPaidDate ? `PAID ${money(p.bonusPaidAmount || p.expectedBonus)} (${esc(p.bonusPaidDate)})` : `Bonus: ${money(p.expectedBonus)}`}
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
            <button type="button" class="btn btn-sm btn-outline btn-edit-chkpromo" data-id="${esc(p.id)}" title="Edit promo & account numbers"><i class="fa-solid fa-pen"></i> Edit</button>
            <button type="button" class="btn btn-sm btn-danger btn-del-chkpromo" data-id="${esc(p.id)}" title="Delete"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>

        ${acctsHtml}

        <div class="chkpromo-milestones">
          <!-- Milestone 1: Direct Deposits Tracker -->
          <div class="milestone-box ${ev.ddMet ? 'done' : ''}">
            <div class="milestone-head">
              <span><i class="fa-solid fa-money-bill-transfer text-cyan"></i> Direct Deposit Tracker</span>
              ${deadlineBadge(ev.effectiveDdDeadline, ev.ddMet)}
            </div>
            <div style="font-size:0.75rem; color:var(--text-secondary); margin-bottom:0.4rem;">
              ${esc(ddSubline)} • Count: <strong>${p.ddCountCurrent || 0}${ev.ddCntReq > 1 ? ' / ' + ev.ddCntReq + ' required' : ' posted'}</strong>
            </div>
            <div class="progress-bar-container">
              <div class="progress-info">
                <span><strong>${money2(p.ddCurrent || 0)}</strong> of ${money(p.ddRequired)} (${money2(Math.max(0, (p.ddRequired || 0) - (p.ddCurrent || 0)))} to go)</span>
                <span>${ddPct}%</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${ddPct}%"></div></div>
            </div>

            <!-- Inline Direct Deposit Form (No browser prompt!) -->
            <form class="inline-dd-form form-inline-add-dd" data-id="${esc(p.id)}">
              <input type="number" step="0.01" min="0.01" name="ddAmt" placeholder="DD Amount ($)" style="width:125px;" required>
              <input type="date" name="ddDate" value="${todayIso()}" style="width:132px;" required>
              <input type="text" name="ddNote" placeholder="Source (e.g. Payroll)" style="width:130px;">
              <button type="submit" class="btn btn-sm btn-primary"><i class="fa-solid fa-plus"></i> Add DD</button>
            </form>

            ${entries.length ? `
              <div class="dd-history-list">
                ${entries.map((en, idx) => `
                  <div class="dd-history-item">
                    <span><span class="text-green">${money2(en.amount)}</span> • ${esc(en.date)}${en.note ? ' • ' + esc(en.note) : ''}</span>
                    <button type="button" class="dd-history-del btn-del-dd-entry" data-id="${esc(p.id)}" data-idx="${idx}" title="Remove this DD entry">&times;</button>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <!-- Milestone 2: Debit Purchases (Truist 20 purchases) -->
          ${p.hasDebitReq ? `
          <div class="milestone-box ${ev.debitMet ? 'done' : ''}">
            <div class="milestone-head">
              <span><i class="fa-solid fa-credit-card text-purple"></i> Debit Card Purchases</span>
              ${deadlineBadge(p.debitDeadline || ev.effectiveDdDeadline, ev.debitMet)}
            </div>
            <div style="font-size:0.75rem; color:var(--text-secondary); margin-bottom:0.4rem;">
              Must post within ${p.ddWindowDays} days of opening
            </div>
            <div class="progress-bar-container">
              <div class="progress-info">
                <span><strong>${p.debitCountCurrent || 0}</strong> / ${p.debitCountRequired} posted swipes</span>
                <span>${debitPct}%</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${debitPct}%"></div></div>
            </div>
            <div class="inline-dd-form">
              <button type="button" class="btn btn-sm btn-outline btn-inc-debit" data-id="${esc(p.id)}" data-delta="-1">-1</button>
              <button type="button" class="btn btn-sm btn-primary btn-inc-debit" data-id="${esc(p.id)}" data-delta="1">+1 Swipe</button>
              <button type="button" class="btn btn-sm btn-outline btn-inc-debit" data-id="${esc(p.id)}" data-delta="5">+5</button>
              <form class="form-inline-set-debit" data-id="${esc(p.id)}" style="display:inline-flex; gap:0.35rem;">
                <input type="number" min="0" step="1" name="debitVal" value="${esc(p.debitCountCurrent || 0)}" style="width:68px;">
                <button type="submit" class="btn btn-sm btn-outline">Set</button>
              </form>
            </div>
          </div>` : ''}

          <!-- Milestone 3: Companion Savings Hold (Hancock Whitney $5k / 30d / 60d) -->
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
                ? `Funded ${esc(p.savingsFundedDate)} • Hold ${money(p.savingsRequired)} through <strong>${esc(ev.savHoldEnd)}</strong>`
                : `Deposit ${money(p.savingsRequired)} within ${p.savingsDepositWindowDays}d (by ${esc(p.savingsDepositDeadline)}), then maintain ${p.savingsHoldDays}d`}
            </div>
            <div class="progress-bar-container">
              <div class="progress-info">
                <span><strong>${money(p.savingsCurrent || 0)}</strong> / ${money(p.savingsRequired)}</span>
                <span>${savPct}%</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${savPct}%"></div></div>
            </div>
            <form class="inline-dd-form form-inline-savings" data-id="${esc(p.id)}">
              <input type="number" step="0.01" min="0" name="savAmt" value="${esc(p.savingsCurrent || p.savingsRequired)}" placeholder="Savings ($)" style="width:110px;" required>
              <input type="date" name="savDate" value="${esc(p.savingsFundedDate || todayIso())}" style="width:132px;" required>
              <button type="submit" class="btn btn-sm btn-amber"><i class="fa-solid fa-check"></i> ${p.savingsFundedDate ? 'Update Hold' : 'Mark Funded'}</button>
            </form>
          </div>` : ''}

          <!-- Milestone 4: Payout & Standing Rules -->
          <div class="milestone-box ${p.bonusPaidDate ? 'done' : ''}">
            <div class="milestone-head">
              <span><i class="fa-solid fa-calendar-check text-green"></i> Payout &amp; Standing Rules</span>
              ${p.payoutByDate ? deadlineBadge(p.payoutByDate, Boolean(p.bonusPaidDate), 'Pays by') : `<span class="badge badge-purple">Post-verification</span>`}
            </div>
            <div style="font-size:0.78rem; color:var(--text-primary); margin-bottom:0.3rem;">
              <strong>Payout:</strong> ${esc(p.payoutRule || 'See terms')}
            </div>
            ${p.safeCloseDate ? `<div style="font-size:0.76rem; color:var(--accent-amber); margin-bottom:0.3rem;"><strong>Earliest fee-free close (${p.safeCloseDays}d):</strong> ${esc(p.safeCloseDate)}</div>` : ''}
            <div style="font-size:0.73rem; color:var(--text-secondary); margin-bottom:0.5rem;">
              ${esc(p.standingRules || '')}
            </div>
            ${!p.bonusPaidDate ? `
              <form class="inline-dd-form form-inline-paid" data-id="${esc(p.id)}">
                <input type="number" step="0.01" min="0" name="paidAmt" value="${esc(p.expectedBonus)}" style="width:95px;" required>
                <input type="date" name="paidDate" value="${todayIso()}" style="width:132px;" required>
                <button type="submit" class="btn btn-sm btn-success"><i class="fa-solid fa-dollar-sign"></i> Log Payout</button>
              </form>
            ` : `<div style="font-size:0.76rem; color:var(--accent-green); font-weight:600;"><i class="fa-solid fa-circle-check"></i> Bonus received: ${money2(p.bonusPaidAmount)} on ${esc(p.bonusPaidDate)}</div>`}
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
    box.innerHTML = `<div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); gap:1rem;">` +
      active.map(p => {
        const ev = evaluatePromo(p);
        const ddPct = p.ddRequired > 0 ? Math.min(100, Math.round(((Number(p.ddCurrent) || 0) / p.ddRequired) * 100)) : 100;
        const primaryAcct = (p.accounts && p.accounts[0]) || null;
        return `<div style="background:rgba(0,0,0,0.25); border:1px solid var(--border-color); border-radius:10px; padding:0.95rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px; gap:0.4rem;">
            <strong style="font-size:0.95rem;">${esc(p.institution)} (${money(p.expectedBonus)})</strong>
            ${deadlineBadge(ev.effectiveDdDeadline, ev.ddMet)}
          </div>
          ${primaryAcct ? `<div style="font-size:0.75rem; font-family:var(--font-code); color:var(--accent-cyan); margin-bottom:6px;">
            Acct: ${esc(primaryAcct.accountNumber)} • Rtg: ${esc(primaryAcct.routingNumber)}
          </div>` : ''}
          <div style="font-size:0.76rem; color:var(--text-secondary); margin-bottom:6px;">
            DD: <strong>${money(p.ddCurrent || 0)}/${money(p.ddRequired)}</strong>${ev.ddCntReq > 1 ? ` (${p.ddCountCurrent || 0}/${ev.ddCntReq} DDs)` : ''}${p.hasDebitReq ? ` • Swipes: <strong>${p.debitCountCurrent || 0}/${p.debitCountRequired}</strong>` : ''}${p.hasSavingsReq ? ` • Sav: <strong>${money(p.savingsCurrent || 0)}/${money(p.savingsRequired)}</strong>` : ''}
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

  // Inline Form Submissions (Add DD, Set Debit, Mark Savings Funded, Log Bonus Payout)
  document.addEventListener('submit', async (e) => {
    if (e.target.classList.contains('form-inline-add-dd')) {
      e.preventDefault();
      const id = e.target.dataset.id;
      const p = promos.find(x => x.id === id);
      if (!p) return;
      const amt = Math.round((parseFloat(e.target.elements.ddAmt.value) || 0) * 100) / 100;
      const dt = e.target.elements.ddDate.value || todayIso();
      const note = e.target.elements.ddNote.value.trim();
      if (!(amt > 0)) return;

      const ddEntries = [...normalizeDdEntries(p), { amount: amt, date: dt, note }];
      ddEntries.sort((a, b) => a.date.localeCompare(b.date));
      const ddCurrent = Math.round(ddEntries.reduce((s, x) => s + Number(x.amount || 0), 0) * 100) / 100;
      const ddCountCurrent = ddEntries.length;
      const firstDdDate = ddEntries[0]?.date || '';
      const ddDeadline = p.ddWindowType === 'from_first_dd'
        ? (firstDdDate ? addDaysIso(firstDdDate, p.ddWindowDays || 28) : '')
        : p.ddDeadline;

      await api(`/api/dd-promos/${p.id}`, 'PUT', { ddEntries, ddCurrent, ddCountCurrent, firstDdDate, ddDeadline });
      await loadCheckingPromos();
      return;
    }

    if (e.target.classList.contains('form-inline-set-debit')) {
      e.preventDefault();
      const id = e.target.dataset.id;
      const val = Math.max(0, parseInt(e.target.elements.debitVal.value, 10) || 0);
      await api(`/api/dd-promos/${id}`, 'PUT', { debitCountCurrent: val });
      await loadCheckingPromos();
      return;
    }

    if (e.target.classList.contains('form-inline-savings')) {
      e.preventDefault();
      const id = e.target.dataset.id;
      const p = promos.find(x => x.id === id);
      if (!p) return;
      const amt = Math.round((parseFloat(e.target.elements.savAmt.value) || 0) * 100) / 100;
      const dt = e.target.elements.savDate.value || todayIso();
      const holdEnd = amt > 0 && dt ? addDaysIso(dt, p.savingsHoldDays || 60) : '';
      await api(`/api/dd-promos/${p.id}`, 'PUT', {
        savingsCurrent: amt,
        savingsFundedDate: amt > 0 ? dt : '',
        savingsHoldEndDate: holdEnd
      });
      await loadCheckingPromos();
      return;
    }

    if (e.target.classList.contains('form-inline-paid')) {
      e.preventDefault();
      const id = e.target.dataset.id;
      const p = promos.find(x => x.id === id);
      if (!p) return;
      const amt = Math.round((parseFloat(e.target.elements.paidAmt.value) || 0) * 100) / 100;
      const dt = e.target.elements.paidDate.value || todayIso();
      await api(`/api/dd-promos/${p.id}`, 'PUT', {
        bonusPaidAmount: amt,
        bonusPaidDate: dt,
        status: p.safeCloseDate && daysUntil(p.safeCloseDate) > 0 ? 'Paid - Keep Open' : 'Completed & Closed'
      });
      await loadCheckingPromos();
    }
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
      } catch (_) {}
      return;
    }

    const togBtn = e.target.closest('.btn-toggle-acct');
    if (togBtn) {
      const id = togBtn.dataset.id;
      if (maskedAccounts.has(id)) maskedAccounts.delete(id);
      else maskedAccounts.add(id);
      renderSummaryAndCards();
      return;
    }

    const delDdEntry = e.target.closest('.btn-del-dd-entry');
    if (delDdEntry) {
      const p = promos.find(x => x.id === delDdEntry.dataset.id);
      if (!p) return;
      const idx = parseInt(delDdEntry.dataset.idx, 10);
      const ddEntries = normalizeDdEntries(p).filter((_, i) => i !== idx);
      ddEntries.sort((a, b) => a.date.localeCompare(b.date));
      const ddCurrent = Math.round(ddEntries.reduce((s, x) => s + Number(x.amount || 0), 0) * 100) / 100;
      const ddCountCurrent = ddEntries.length;
      const firstDdDate = ddEntries[0]?.date || '';
      const ddDeadline = p.ddWindowType === 'from_first_dd'
        ? (firstDdDate ? addDaysIso(firstDdDate, p.ddWindowDays || 28) : '')
        : p.ddDeadline;
      await api(`/api/dd-promos/${p.id}`, 'PUT', { ddEntries, ddCurrent, ddCountCurrent, firstDdDate, ddDeadline });
      await loadCheckingPromos();
      return;
    }

    const incDeb = e.target.closest('.btn-inc-debit');
    if (incDeb) {
      const p = promos.find(x => x.id === incDeb.dataset.id);
      if (!p) return;
      const delta = parseInt(incDeb.dataset.delta, 10) || 1;
      await api(`/api/dd-promos/${p.id}`, 'PUT', {
        debitCountCurrent: Math.max(0, (Number(p.debitCountCurrent) || 0) + delta)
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
      if (!p) return;
      if (delBtn.dataset.armed !== '1') {
        delBtn.dataset.armed = '1';
        delBtn.innerHTML = 'Confirm?';
        setTimeout(() => { if (delBtn.isConnected) { delBtn.dataset.armed = ''; delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>'; } }, 3000);
        return;
      }
      await api(`/api/dd-promos/${p.id}`, 'DELETE');
      await loadCheckingPromos();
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
