/* ==========================================================================
   KANNEM Pokédex — Client Dashboard Controller
   ========================================================================== */

const GRADE_KEYS = ['10', '9.5', '9', '8', '7', '6', '5', '4'];

const state = {
  portfolio: null,
  cards: [],
  portfolioHistory: [],
  searchQuery: '',
  filterSet: 'ALL',
  filterFinish: 'ALL',
  sortBy: 'value-desc',
  timeframeDays: 120,
  breakdownMode: 'compare',
  activeCardId: null,
  activeCard: null,
  selectedGrade: '10',
  lastView: 'home',
  gradingHubGrade: '7',
  gradingTierFilter: 'pull',
  charts: {
    portfolioMovement: null,
    portfolioBreakdown: null,
    gradeSplit: null,
    cardHistory: null,
    ghHubCompare: null,
    ghFeeCurve: null
  }
};

// ================= FORMATTERS =================
function fmtMoney(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(val));
}

function fmtCompactMoney(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const n = Number(val);
  if (Math.abs(n) >= 1000) {
    return `$${(n / 1000).toFixed(n >= 10000 ? 1 : 2)}k`;
  }
  return fmtMoney(n);
}

function fmtSignedMoney(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const n = Number(val);
  const sign = n > 0 ? '+' : '';
  return `${sign}${fmtMoney(n)}`;
}

function fmtSignedPct(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const n = Number(val);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(1)}%`;
}

function fmtPop(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return new Intl.NumberFormat('en-US').format(Number(val));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg, duration = 3200) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), duration);
}

// ================= API =================
async function loadHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    const pill = document.getElementById('ebay-status-pill');
    if (data.ebayConfigured) {
      pill.classList.remove('offline');
      pill.querySelector('.status-text').textContent = '120D LIVE';
    } else {
      pill.classList.add('offline');
      pill.querySelector('.status-text').textContent = 'EBAY KEY MISSING';
    }
  } catch {
    // ignore
  }
}

async function loadPortfolio(syncRoute = true) {
  const res = await fetch('/api/portfolio');
  const data = await res.json();
  state.portfolio = data.summary;
  state.portfolioHistory = data.portfolioHistory || [];
  state.cards = data.cards || [];

  populateSetFilter();
  renderPortfolioKPIs();
  renderPortfolioMovementChart();
  renderPortfolioBreakdownChart();
  renderCardsGrid();
  updateNavPullBadge();

  if (syncRoute) {
    handleHashRoute();
  }
}

async function loadCardDetail(cardId) {
  // Use cached card first for instant, flicker-free view switch, then sync quietly if needed
  const cached = state.cards.find(c => c.id === cardId);
  let card = cached;
  if (!card) {
    const res = await fetch(`/api/cards/${encodeURIComponent(cardId)}`);
    if (!res.ok) {
      showToast('Card not found.');
      navigateHome();
      return;
    }
    card = await res.json();
  }

  state.activeCardId = card.id;
  state.activeCard = card;

  const ga = card.computed?.gradeAnalytics || {};
  const firstPopulated = GRADE_KEYS.find(g => {
    const entry = ga[g];
    return entry && (
      entry.graders.PSA?.price !== null ||
      entry.graders.CGC?.price !== null ||
      entry.graders.BGS?.price !== null ||
      entry.graders.TAG?.price !== null
    );
  });
  state.selectedGrade = firstPopulated || '10';

  renderCardDetailView();

  // Switch views only AFTER detail DOM is fully populated (prevents stale/blank flash)
  document.getElementById('portfolio-view').classList.add('hidden');
  document.getElementById('grading-view').classList.add('hidden');
  document.getElementById('detail-view').classList.remove('hidden');
  document.getElementById('header-search-wrap').classList.add('hidden');
  document.getElementById('filter-set-wrap').classList.add('hidden');
  document.getElementById('filter-finish-wrap').classList.add('hidden');
  document.getElementById('filter-sort-wrap').classList.add('hidden');
  document.getElementById('nav-portfolio').classList.toggle('active', state.lastView === 'home');
  document.getElementById('nav-grading').classList.toggle('active', state.lastView === 'grading');
  const backSpan = document.querySelector('#btn-back-portfolio span');
  if (backSpan) {
    backSpan.textContent = state.lastView === 'grading' ? 'Back to Grading Pull List' : 'Back to Portfolio';
  }
  window.scrollTo(0, 0);
}

// ================= NAVIGATION =================
function navigateToCard(cardId, fromView = null) {
  if (fromView) state.lastView = fromView;
  window.location.hash = `#card/${encodeURIComponent(cardId)}`;
}

function navigateToGrading() {
  window.location.hash = '#grading';
}

function showGradingView() {
  state.activeCardId = null;
  state.activeCard = null;
  state.lastView = 'grading';
  renderGradingStrategyPage();
  document.getElementById('portfolio-view').classList.add('hidden');
  document.getElementById('detail-view').classList.add('hidden');
  document.getElementById('grading-view').classList.remove('hidden');
  document.getElementById('header-search-wrap').classList.add('hidden');
  document.getElementById('filter-set-wrap').classList.add('hidden');
  document.getElementById('filter-finish-wrap').classList.add('hidden');
  document.getElementById('filter-sort-wrap').classList.add('hidden');
  document.getElementById('nav-portfolio').classList.remove('active');
  document.getElementById('nav-grading').classList.add('active');
  window.scrollTo(0, 0);
}

function navigateHome() {
  if (window.location.hash) {
    history.pushState('', document.title, window.location.pathname + window.location.search);
  }
  state.activeCardId = null;
  state.activeCard = null;
  state.lastView = 'home';
  document.getElementById('detail-view').classList.add('hidden');
  document.getElementById('grading-view').classList.add('hidden');
  document.getElementById('portfolio-view').classList.remove('hidden');
  document.getElementById('header-search-wrap').classList.remove('hidden');
  document.getElementById('filter-set-wrap').classList.remove('hidden');
  document.getElementById('filter-finish-wrap').classList.remove('hidden');
  document.getElementById('filter-sort-wrap').classList.remove('hidden');
  document.getElementById('nav-portfolio').classList.add('active');
  document.getElementById('nav-grading').classList.remove('active');
  window.scrollTo(0, 0);
}

function handleHashRoute() {
  const hash = window.location.hash || '';
  if (hash === '#grading') {
    showGradingView();
    return;
  }
  if (hash.startsWith('#card/')) {
    const id = decodeURIComponent(hash.slice(6));
    if (id) {
      loadCardDetail(id);
      return;
    }
  }
  navigateHome();
}

// ================= PORTFOLIO VIEW RENDERING =================
function populateSetFilter() {
  const sel = document.getElementById('filter-set');
  const current = sel.value;
  const sets = Array.from(new Set(state.cards.map(c => c.set).filter(Boolean))).sort();
  sel.innerHTML = `<option value="ALL">All Sets</option>` +
    sets.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  if (sets.includes(current)) sel.value = current;
}

function renderPortfolioKPIs() {
  const s = state.portfolio || {};
  document.getElementById('kpi-total-value').textContent = fmtMoney(s.totalPortfolioValue || 0);
  document.getElementById('kpi-sold-total').textContent = fmtMoney(s.totalSoldValue || 0);
  document.getElementById('kpi-active-total').textContent = fmtMoney(s.totalActiveValue || 0);
  document.getElementById('kpi-card-count').textContent = String(s.totalUniqueCards || 0);
  document.getElementById('kpi-total-qty').textContent = `${s.totalQuantity || 0} total ${s.totalQuantity === 1 ? 'copy' : 'copies'}`;

  const moveEl = document.getElementById('kpi-net-movement');
  const movePct = s.netMovementPct || 0;
  const moveDol = s.netMovementDollars || 0;
  moveEl.textContent = `${fmtSignedPct(movePct)} (${fmtSignedMoney(moveDol)})`;
  moveEl.className = `movement-badge mono ${moveDol > 0 ? 'positive' : moveDol < 0 ? 'negative' : 'neutral'}`;

  const spreadEl = document.getElementById('kpi-spread-total');
  const spreadPctEl = document.getElementById('kpi-spread-pct');
  if (s.overallAskVsSoldDollars !== null && s.overallAskVsSoldDollars !== undefined) {
    spreadEl.textContent = fmtSignedMoney(s.overallAskVsSoldDollars);
    spreadPctEl.textContent = `${fmtSignedPct(s.overallAskVsSoldPct)} active vs. sold`;
  } else {
    spreadEl.textContent = '—';
    spreadPctEl.textContent = 'Ask premium over sold';
  }

  const syncEl = document.getElementById('last-sync-label');
  if ((s.totalUniqueCards || 0) === 0) {
    syncEl.textContent = 'Ready for Card #1';
  } else {
    syncEl.textContent = `Updated ${new Date(s.lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
}

function getFilteredHistory(history, days) {
  if (!Array.isArray(history) || history.length === 0) return [];
  if (days === 'all' || !Number(days)) return history;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - Number(days));
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  const filtered = history.filter(pt => pt.date >= cutoffStr);
  return filtered.length > 0 ? filtered : history;
}

function renderPortfolioMovementChart() {
  const emptyOverlay = document.getElementById('portfolio-chart-empty');
  const canvas = document.getElementById('portfolio-movement-chart');

  if (state.charts.portfolioMovement) {
    state.charts.portfolioMovement.destroy();
    state.charts.portfolioMovement = null;
  }

  const hist = getFilteredHistory(state.portfolioHistory, state.timeframeDays);
  if (hist.length === 0) {
    emptyOverlay.classList.remove('hidden');
    return;
  }
  emptyOverlay.classList.add('hidden');

  const labels = hist.map(p => p.date);
  const ctx = canvas.getContext('2d');
  const tealGrad = ctx.createLinearGradient(0, 0, 0, 260);
  tealGrad.addColorStop(0, 'rgba(0, 245, 212, 0.24)');
  tealGrad.addColorStop(1, 'rgba(0, 245, 212, 0.0)');

  state.charts.portfolioMovement = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'eBay Sold (120d)',
          data: hist.map(p => p.ebaySold120d),
          borderColor: '#00f5d4',
          backgroundColor: tealGrad,
          fill: true,
          tension: 0.3,
          borderWidth: 2.5,
          pointRadius: hist.length <= 2 ? 5 : 3,
          pointBackgroundColor: '#00f5d4'
        },
        {
          label: 'eBay Active (120d)',
          data: hist.map(p => p.ebayActive120d),
          borderColor: '#1ea8ff',
          backgroundColor: 'transparent',
          borderDash: [5, 4],
          tension: 0.3,
          borderWidth: 2,
          pointRadius: hist.length <= 2 ? 4 : 2.5,
          pointBackgroundColor: '#1ea8ff'
        },
        {
          label: 'TCGplayer Market',
          data: hist.map(p => p.tcgplayerMarket),
          borderColor: '#f59e0b',
          backgroundColor: 'transparent',
          tension: 0.3,
          borderWidth: 1.8,
          pointRadius: hist.length <= 2 ? 4 : 2,
          pointBackgroundColor: '#f59e0b'
        },
        {
          label: 'PriceCharting Raw',
          data: hist.map(p => p.priceChartingRaw),
          borderColor: '#818cf8',
          backgroundColor: 'transparent',
          tension: 0.3,
          borderWidth: 1.8,
          pointRadius: hist.length <= 2 ? 4 : 2,
          pointBackgroundColor: '#818cf8'
        }
      ]
    },
    options: {
      animation: false,
      animations: { colors: false, x: false, y: false },
      transitions: { active: { animation: { duration: 0 } } },
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 11 }, boxWidth: 12 }
        },
        tooltip: {
          backgroundColor: '#0b1224',
          borderColor: 'rgba(0, 245, 212, 0.35)',
          borderWidth: 1,
          titleColor: '#f8fafc',
          bodyColor: '#cbd5e1',
          callbacks: {
            label: ctx => ` ${ctx.dataset.label}: ${fmtMoney(ctx.parsed.y)}`
          }
        }
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 } },
          grid: { color: 'rgba(255,255,255,0.04)' }
        },
        y: {
          ticks: {
            color: '#94a3b8',
            font: { family: 'Fira Code', size: 10 },
            callback: v => fmtCompactMoney(v)
          },
          grid: { color: 'rgba(255,255,255,0.05)' }
        }
      }
    }
  });
}

function renderPortfolioBreakdownChart() {
  const emptyOverlay = document.getElementById('breakdown-chart-empty');
  const canvas = document.getElementById('portfolio-breakdown-chart');
  const subtitle = document.getElementById('breakdown-subtitle');

  if (state.charts.portfolioBreakdown) {
    state.charts.portfolioBreakdown.destroy();
    state.charts.portfolioBreakdown = null;
  }

  if (state.cards.length === 0) {
    emptyOverlay.classList.remove('hidden');
    return;
  }
  emptyOverlay.classList.add('hidden');

  const ctx = canvas.getContext('2d');

  if (state.breakdownMode === 'compare') {
    subtitle.textContent = 'Top cards: eBay 120d Sold vs. Active asking';
    const topCards = [...state.cards]
      .sort((a, b) => (b.computed.totalValue || 0) - (a.computed.totalValue || 0))
      .slice(0, 7);

    state.charts.portfolioBreakdown = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: topCards.map(c => c.name),
        datasets: [
          {
            label: '120d Sold Avg',
            data: topCards.map(c => c.ebay120d?.soldAvgPrice || 0),
            backgroundColor: 'rgba(0, 245, 212, 0.8)',
            borderRadius: 5
          },
          {
            label: '120d Active Avg',
            data: topCards.map(c => c.ebay120d?.activeAvgPrice || 0),
            backgroundColor: 'rgba(30, 168, 255, 0.72)',
            borderRadius: 5
          }
        ]
      },
      options: {
        animation: false,
        transitions: { active: { animation: { duration: 0 } } },
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#cbd5e1', font: { family: 'Inter', size: 11 }, boxWidth: 12 }
          },
          tooltip: {
            backgroundColor: '#0b1224',
            borderColor: 'rgba(0, 245, 212, 0.35)',
            borderWidth: 1,
            callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmtMoney(ctx.parsed.y)}` }
          }
        },
        scales: {
          x: {
            ticks: { color: '#cbd5e1', font: { family: 'Inter', size: 11 } },
            grid: { display: false }
          },
          y: {
            ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 }, callback: v => fmtCompactMoney(v) },
            grid: { color: 'rgba(255,255,255,0.05)' }
          }
        }
      }
    });
  } else {
    subtitle.textContent = 'Price movement % since first logged snapshot';
    const movers = [...state.cards]
      .sort((a, b) => Math.abs(b.computed.changePct || 0) - Math.abs(a.computed.changePct || 0))
      .slice(0, 7);

    state.charts.portfolioBreakdown = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: movers.map(c => c.name),
        datasets: [
          {
            label: 'Movement %',
            data: movers.map(c => c.computed.changePct || 0),
            backgroundColor: movers.map(c => (c.computed.changePct || 0) >= 0 ? 'rgba(16, 185, 129, 0.8)' : 'rgba(239, 68, 68, 0.8)'),
            borderRadius: 5
          }
        ]
      },
      options: {
        animation: false,
        transitions: { active: { animation: { duration: 0 } } },
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0b1224',
            borderColor: 'rgba(0, 245, 212, 0.35)',
            borderWidth: 1,
            callbacks: { label: ctx => ` Movement: ${fmtSignedPct(ctx.parsed.x)}` }
          }
        },
        scales: {
          x: {
            ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 }, callback: v => `${v}%` },
            grid: { color: 'rgba(255,255,255,0.05)' }
          },
          y: {
            ticks: { color: '#cbd5e1', font: { family: 'Inter', size: 11 } },
            grid: { display: false }
          }
        }
      }
    });
  }
}

function getVisibleCards() {
  const q = state.searchQuery.trim().toLowerCase();
  let list = state.cards.filter(c => {
    if (q) {
      const hay = `${c.name} ${c.set} ${c.cardNumber} ${c.edition} ${c.finish}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (state.filterSet !== 'ALL' && c.set !== state.filterSet) return false;
    if (state.filterFinish !== 'ALL' && (c.finish || '').toLowerCase() !== state.filterFinish.toLowerCase()) return false;
    return true;
  });

  list.sort((a, b) => {
    switch (state.sortBy) {
      case 'value-asc': return (a.computed.totalValue || 0) - (b.computed.totalValue || 0);
      case 'gain-desc': return (b.computed.changePct || 0) - (a.computed.changePct || 0);
      case 'name-asc': return String(a.name).localeCompare(String(b.name));
      case 'recent': return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      case 'value-desc':
      default:
        return (b.computed.totalValue || 0) - (a.computed.totalValue || 0);
    }
  });
  return list;
}

function renderCardsGrid() {
  const grid = document.getElementById('cards-grid');
  const empty = document.getElementById('empty-state');
  const visible = getVisibleCards();

  document.getElementById('visible-count-chip').textContent =
    `${visible.length} ${visible.length === 1 ? 'card' : 'cards'}`;

  if (visible.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    if (state.cards.length > 0 && state.searchQuery.trim()) {
      document.getElementById('empty-state-title').textContent = `No matches for "${state.searchQuery.trim()}"`;
      document.getElementById('empty-state-desc').textContent = 'Try another Pokémon name, set, or clear your active filters.';
    } else {
      document.getElementById('empty-state-title').textContent = 'No Cards Cataloged Yet';
      document.getElementById('empty-state-desc').textContent = 'List your first vintage card in chat to pull a confirmed eBay photo, 120-day Active vs. Completed-Sold pricing, and PSA / BGS / CGC grading spreads.';
    }
    return;
  }

  empty.classList.add('hidden');
  grid.innerHTML = visible.map(card => {
    const imgSrc = card.image?.localPath || card.image?.sourceUrl || '';
    const sold = card.ebay120d?.soldAvgPrice;
    const active = card.ebay120d?.activeAvgPrice;
    const chgPct = card.computed?.changePct || 0;
    const chgClass = chgPct > 0 ? 'positive' : chgPct < 0 ? 'negative' : 'neutral';
    const isHolo = /holo/i.test(card.finish || '');

    return `
      <article class="poke-card" data-card-id="${escapeHtml(card.id)}">
        <div class="poke-card-media">
          <div class="media-top-badges">
            <span class="pill-badge ${isHolo ? 'holo' : ''}">${escapeHtml(card.finish || 'Card')}</span>
            <span class="pill-badge edition">${escapeHtml(card.edition || 'Unlimited')}</span>
          </div>
          ${imgSrc
            ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(card.name)}" decoding="async" />`
            : `<div class="no-img"><i class="fa-regular fa-image fa-2x"></i><span>No Photo</span></div>`
          }
        </div>
        <div class="poke-card-body">
          <div class="card-title-row">
            <div>
              <h3 class="card-name">${escapeHtml(card.name)}</h3>
              <div class="card-set-line">${escapeHtml(card.set || 'Vintage')}${card.cardNumber ? ` • #${escapeHtml(card.cardNumber)}` : ''}${card.year ? ` (${escapeHtml(card.year)})` : ''}</div>
            </div>
            <span class="movement-badge mono ${chgClass}">${fmtSignedPct(chgPct)}</span>
          </div>

          <div class="card-price-strip">
            <div class="cp-cell">
              <span class="cp-label">120d Sold Avg</span>
              <span class="cp-val mono text-teal">${fmtMoney(sold)}</span>
            </div>
            <div class="cp-cell">
              <span class="cp-label">120d Active Avg</span>
              <span class="cp-val mono">${fmtMoney(active)}</span>
            </div>
          </div>

          <div class="card-footer-row">
            <span class="pill-badge blue mono">Cond: ${escapeHtml(card.estimatedCondition || 'Raw')}</span>
            <span class="mono text-dim" style="font-size:0.74rem;">Qty ${card.quantity || 1} • $0 Basis</span>
          </div>

          <button class="btn btn-inspect" data-inspect-id="${escapeHtml(card.id)}">
            <span>Inspect Spreads &amp; Pop</span>
            <i class="fa-solid fa-arrow-right"></i>
          </button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('.poke-card[data-card-id]').forEach(cardEl => {
    cardEl.addEventListener('click', () => navigateToCard(cardEl.dataset.cardId, 'home'));
  });
}

// ================= CARD SUB-DASHBOARD RENDERING =================
function renderCardDetailView() {
  const c = state.activeCard;
  if (!c) return;

  // Photo
  const imgSrc = c.image?.localPath || c.image?.sourceUrl || '';
  const imgEl = document.getElementById('detail-card-img');
  const placeholder = document.getElementById('detail-photo-placeholder');
  if (imgSrc) {
    imgEl.src = imgSrc;
    imgEl.alt = `${c.name} (${c.set})`;
    imgEl.classList.remove('hidden');
    placeholder.classList.add('hidden');
  } else {
    imgEl.classList.add('hidden');
    placeholder.classList.remove('hidden');
  }

  const verEl = document.getElementById('detail-photo-verified');
  verEl.innerHTML = c.image?.confirmed
    ? '<i class="fa-solid fa-circle-check"></i> Confirmed eBay Photo'
    : '<i class="fa-regular fa-clock"></i> Pending eBay Photo';

  const linkEl = document.getElementById('detail-ebay-link');
  if (c.image?.ebayItemUrl) {
    linkEl.href = c.image.ebayItemUrl;
    linkEl.classList.remove('hidden');
  } else {
    linkEl.classList.add('hidden');
  }

  // Identity
  const badges = [
    c.set ? `<span class="pill-badge blue">${escapeHtml(c.set)}</span>` : '',
    c.edition ? `<span class="pill-badge edition">${escapeHtml(c.edition)}</span>` : '',
    c.finish ? `<span class="pill-badge holo">${escapeHtml(c.finish)}</span>` : '',
    `<span class="pill-badge">${escapeHtml(c.estimatedCondition || 'Raw')}</span>`,
    `<span class="pill-badge mono">QTY ${c.quantity || 1}</span>`
  ].filter(Boolean).join('');
  document.getElementById('detail-badges').innerHTML = badges;
  document.getElementById('detail-name').textContent = c.name;
  document.getElementById('detail-meta').textContent = [
    c.cardNumber ? `Card #${c.cardNumber}` : null,
    c.year ? `${c.year}` : null,
    c.language || 'English',
    'Cost Basis: $0.00'
  ].filter(Boolean).join('  •  ');

  document.getElementById('detail-net-value').textContent = fmtMoney(c.computed.totalValue);
  const mv = document.getElementById('detail-movement-badge');
  mv.textContent = `${fmtSignedPct(c.computed.changePct)} (${fmtSignedMoney(c.computed.changeDollars)})`;
  mv.className = `zb-sub mono ${c.computed.changeDollars > 0 ? 'text-green' : c.computed.changeDollars < 0 ? 'text-danger' : 'text-muted'}`;

  const notesEl = document.getElementById('detail-notes');
  if (c.notes && c.notes.trim()) {
    notesEl.textContent = c.notes;
    notesEl.classList.remove('hidden');
  } else {
    notesEl.classList.add('hidden');
  }

  // eBay 120-Day Window
  const e120 = c.ebay120d || {};
  document.getElementById('detail-sold-avg').textContent = fmtMoney(e120.soldAvgPrice);
  document.getElementById('detail-sold-range').textContent =
    (e120.soldMinPrice != null && e120.soldMaxPrice != null)
      ? `Range: ${fmtMoney(e120.soldMinPrice)} – ${fmtMoney(e120.soldMaxPrice)} (n=${e120.soldSampleSize || 0})`
      : `Sample: n=${e120.soldSampleSize || 0}`;
  document.getElementById('detail-sold-source').textContent = e120.soldSource || 'eBay Completed-Sold <= 120d';

  document.getElementById('detail-active-avg').textContent = fmtMoney(e120.activeAvgPrice);
  document.getElementById('detail-active-range').textContent =
    (e120.activeMinPrice != null && e120.activeMaxPrice != null)
      ? `Range: ${fmtMoney(e120.activeMinPrice)} – ${fmtMoney(e120.activeMaxPrice)} (n=${e120.activeSampleSize || 0})`
      : `Sample: n=${e120.activeSampleSize || 0}`;
  document.getElementById('detail-active-source').textContent = e120.activeSource || 'eBay Active <= 120d';

  const diffEl = document.getElementById('detail-ask-sold-diff');
  const diffPctEl = document.getElementById('detail-ask-sold-pct');
  const diffVal = c.computed.askVsSoldDollars;
  const diffPct = c.computed.askVsSoldPct;
  diffEl.textContent = fmtSignedMoney(diffVal);
  diffEl.className = `em-price mono ${diffVal > 0 ? 'text-amber' : diffVal < 0 ? 'text-green' : ''}`;
  diffPctEl.textContent = diffPct !== null ? `${fmtSignedPct(diffPct)} vs. completed-sold avg` : '—';

  // Cross-platform strip
  const platStrip = document.getElementById('detail-platform-strip');
  platStrip.innerHTML = (c.computed.platformPrices || []).map(p => `
    <div class="plat-item">
      <span class="plat-name">${escapeHtml(p.label)}</span>
      <span class="plat-price mono">${fmtMoney(p.price)}</span>
    </div>
  `).join('');

  document.getElementById('detail-pop-source').textContent = c.grading?.popSource || 'PSA / BGS / CGC Pop Reports';

  renderGradeButtons();
  renderGraderSplitView();
  renderGradeMatrixTable();
  renderCardHistoryChart();
}

function renderGradeButtons() {
  const c = state.activeCard;
  const bar = document.getElementById('grade-buttons-bar');
  const ga = c.computed.gradeAnalytics || {};

  const buttons = [
    {
      key: 'raw',
      label: 'Raw',
      price: c.grading?.raw?.avgPrice ?? c.ebay120d?.soldAvgPrice,
      popLabel: 'Ungraded'
    },
    ...GRADE_KEYS.map(g => {
      const info = ga[g];
      const topPrice = info?.highestGrader?.price ?? null;
      const totPop = info?.totalGradePop || 0;
      return {
        key: g,
        label: `Grade ${g}`,
        price: topPrice,
        popLabel: totPop > 0 ? `Pop ${fmtPop(totPop)}` : 'Pop —'
      };
    })
  ];

  bar.innerHTML = buttons.map(b => `
    <button class="grade-btn ${state.selectedGrade === b.key ? 'active' : ''}" data-grade-key="${escapeHtml(b.key)}">
      <span class="gb-grade">${escapeHtml(b.label)}</span>
      <span class="gb-price">${fmtCompactMoney(b.price)}</span>
      <span class="gb-pop">${escapeHtml(b.popLabel)}</span>
    </button>
  `).join('');

  bar.querySelectorAll('.grade-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.selectedGrade = btn.dataset.gradeKey;
      renderGradeButtons();
      renderGraderSplitView();
      renderGradeMatrixTable();
    });
  });
}

function renderGraderSplitView() {
  const c = state.activeCard;
  const gKey = state.selectedGrade;
  const badge = document.getElementById('split-grade-badge');
  const heading = document.getElementById('split-heading');
  const chips = document.getElementById('split-summary-chips');
  const cardsGrid = document.getElementById('graders-cards-grid');
  const pairList = document.getElementById('pairwise-diffs-list');

  if (state.charts.gradeSplit) {
    state.charts.gradeSplit.destroy();
    state.charts.gradeSplit = null;
  }

  if (gKey === 'raw') {
    const rawAvg = c.grading?.raw?.avgPrice ?? c.ebay120d?.soldAvgPrice;
    const rawLow = c.grading?.raw?.lowPrice ?? c.ebay120d?.soldMinPrice;
    const rawHigh = c.grading?.raw?.highPrice ?? c.ebay120d?.soldMaxPrice;

    badge.textContent = 'RAW / UNGRADED';
    heading.textContent = 'Ungraded Baseline vs. Top Graded Potential';
    chips.innerHTML = `<span class="pill-badge holo mono">Raw Avg: ${fmtMoney(rawAvg)}</span>`;

    const ga = c.computed.gradeAnalytics || {};
    const p8 = ga['8']?.graders?.PSA?.price;
    const p9 = ga['9']?.graders?.PSA?.price;
    const p10 = ga['10']?.graders?.PSA?.price;

    cardsGrid.innerHTML = `
      <div class="grader-card grader-cgc">
        <div class="gc-head"><span class="gc-name">Raw Low</span><span class="pill-badge">120d Floor</span></div>
        <div class="gc-price mono">${fmtMoney(rawLow)}</div>
        <div class="gc-stats">
          <div><div class="gc-stat-label">Cost Basis</div><div class="gc-stat-val mono text-teal">$0.00</div></div>
          <div><div class="gc-stat-label">Grading Fee</div><div class="gc-stat-val mono">$0.00</div></div>
        </div>
      </div>
      <div class="grader-card grader-bgs">
        <div class="gc-head"><span class="gc-name">Raw Average</span><span class="pill-badge holo">Baseline</span></div>
        <div class="gc-price mono text-teal">${fmtMoney(rawAvg)}</div>
        <div class="gc-stats">
          <div><div class="gc-stat-label">PSA 8 Uplift</div><div class="gc-stat-val mono">${p8 != null && rawAvg != null ? fmtSignedMoney(p8 - rawAvg) : '—'}</div></div>
          <div><div class="gc-stat-label">PSA 9 Uplift</div><div class="gc-stat-val mono">${p9 != null && rawAvg != null ? fmtSignedMoney(p9 - rawAvg) : '—'}</div></div>
        </div>
      </div>
      <div class="grader-card grader-psa">
        <div class="gc-head"><span class="gc-name">Raw High</span><span class="pill-badge edition">NM Ceiling</span></div>
        <div class="gc-price mono">${fmtMoney(rawHigh)}</div>
        <div class="gc-stats">
          <div><div class="gc-stat-label">PSA 10 Uplift</div><div class="gc-stat-val mono">${p10 != null && rawAvg != null ? fmtSignedMoney(p10 - rawAvg) : '—'}</div></div>
          <div><div class="gc-stat-label">Spread Hi–Lo</div><div class="gc-stat-val mono">${rawHigh != null && rawLow != null ? fmtMoney(rawHigh - rawLow) : '—'}</div></div>
        </div>
      </div>
    `;

    pairList.innerHTML = [
      { label: 'PSA 8 vs. Raw Avg', diff: p8 != null && rawAvg != null ? p8 - rawAvg : null, base: rawAvg },
      { label: 'PSA 9 vs. Raw Avg', diff: p9 != null && rawAvg != null ? p9 - rawAvg : null, base: rawAvg },
      { label: 'PSA 10 vs. Raw Avg', diff: p10 != null && rawAvg != null ? p10 - rawAvg : null, base: rawAvg }
    ].map(r => {
      const pct = r.diff != null && r.base > 0 ? (r.diff / r.base) * 100 : null;
      return `
        <div class="pair-row">
          <div>
            <div class="pair-label">${r.label}</div>
            <div class="pair-sub">Potential raw-to-slab upside (before grading fee)</div>
          </div>
          <div class="pair-diff mono ${r.diff > 0 ? 'text-green' : r.diff < 0 ? 'text-danger' : 'text-muted'}">
            ${fmtSignedMoney(r.diff)}<br/>
            <span style="font-size:0.74rem;">${fmtSignedPct(pct)}</span>
          </div>
        </div>
      `;
    }).join('');

    renderSplitChart(['Raw Avg', 'PSA 8', 'PSA 9', 'PSA 10'], [rawAvg || 0, p8 || 0, p9 || 0, p10 || 0], null);
    return;
  }

  // Standard Graded Split View (PSA vs. CGC vs. BGS vs. TAG for selected Grade)
  const info = c.computed.gradeAnalytics?.[gKey];
  badge.textContent = `GRADE ${gKey}`;
  heading.textContent = `Grader Split for Grade ${gKey}: PSA vs. CGC vs. BGS vs. TAG`;

  const spreadText = info?.spreadDollars !== null && info?.spreadDollars !== undefined
    ? `${fmtMoney(info.spreadDollars)} (${fmtSignedPct(info.spreadPct)})`
    : '—';

  chips.innerHTML = `
    <span class="pill-badge holo mono">Total Grade ${escapeHtml(gKey)} Pop: ${fmtPop(info?.totalGradePop || 0)}</span>
    <span class="pill-badge edition mono">Hi–Lo Spread: ${spreadText}</span>
  `;

  const graderMeta = [
    { key: 'PSA', title: 'PSA', css: 'grader-psa' },
    { key: 'CGC', title: 'CGC', css: 'grader-cgc' },
    { key: 'BGS', title: 'BGS (Beckett)', css: 'grader-bgs' },
    { key: 'TAG', title: 'TAG', css: 'grader-tag' }
  ];

  cardsGrid.innerHTML = graderMeta.map(m => {
    const g = info?.graders?.[m.key] || {};
    const isTop = info?.highestGrader?.grader === m.key && g.price !== null;
    const netClass = g.netVsRaw > 0 ? 'text-green' : g.netVsRaw < 0 ? 'text-danger' : 'text-muted';
    const feeDiffText = (m.key !== 'PSA' && g.feeDiffVsPSA !== null && g.feeDiffVsPSA !== undefined)
      ? (g.feeDiffVsPSA < 0 ? `Saves ${fmtMoney(Math.abs(g.feeDiffVsPSA))} vs PSA` : g.feeDiffVsPSA > 0 ? `+${fmtMoney(g.feeDiffVsPSA)} vs PSA` : 'Same fee as PSA')
      : '2026 Tier Fee';
    return `
      <div class="grader-card ${m.css}">
        <div class="gc-head">
          <span class="gc-name">${m.title} ${escapeHtml(gKey)}</span>
          ${isTop ? '<span class="pill-badge holo">TOP VALUE</span>' : `<span class="pill-badge mono">Fee ${fmtMoney(g.gradingFee)}</span>`}
        </div>
        <div class="gc-price mono">${fmtMoney(g.price)}</div>
        <div class="gc-fee-bar mono">
          <span>Fee: ${fmtMoney(g.gradingFee)}</span>
          <span class="${g.feeDiffVsPSA < 0 ? 'text-green' : 'text-dim'}">${escapeHtml(feeDiffText)}</span>
        </div>
        <div class="gc-tier-line">${escapeHtml(g.feeTier || '')}</div>
        <div class="gc-stats">
          <div>
            <div class="gc-stat-label">Grade Pop</div>
            <div class="gc-stat-val mono">${fmtPop(g.pop)}</div>
          </div>
          <div>
            <div class="gc-stat-label">Share of Gr. ${escapeHtml(gKey)}</div>
            <div class="gc-stat-val mono">${g.gradePopSharePct !== null && g.gradePopSharePct !== undefined ? `${g.gradePopSharePct}%` : '—'}</div>
          </div>
          <div>
            <div class="gc-stat-label">% of ${m.key} Total Pop</div>
            <div class="gc-stat-val mono">${g.graderTotalSharePct !== null && g.graderTotalSharePct !== undefined ? `${g.graderTotalSharePct}%` : '—'}</div>
          </div>
          <div>
            <div class="gc-stat-label">Net vs. Raw (-Fee)</div>
            <div class="gc-stat-val mono ${netClass}">${fmtSignedMoney(g.netVsRaw)}</div>
          </div>
        </div>
        ${g.note ? `<div class="gc-note">${escapeHtml(g.note)}</div>` : ''}
      </div>
    `;
  }).join('');

  // Show PSA-anchor comparisons plus any other populated pairs
  const allPairs = info?.pairwiseDiffs || [];
  const visiblePairs = allPairs.filter(p => p.left === 'PSA' || (p.leftPrice !== null && p.rightPrice !== null));

  pairList.innerHTML = visiblePairs.map(p => {
    const cls = p.diffDollars > 0 ? 'text-green' : p.diffDollars < 0 ? 'text-danger' : 'text-muted';
    const feeLine = p.feeDiff !== null && p.feeDiff !== undefined
      ? ` • Fee diff: ${fmtSignedMoney(p.feeDiff)}`
      : '';
    return `
      <div class="pair-row">
        <div>
          <div class="pair-label">${escapeHtml(p.pair)} (Grade ${escapeHtml(gKey)})</div>
          <div class="pair-sub mono">${escapeHtml(p.left)}: ${fmtMoney(p.leftPrice)} vs ${escapeHtml(p.right)}: ${fmtMoney(p.rightPrice)}${escapeHtml(feeLine)}</div>
        </div>
        <div class="pair-diff mono ${cls}">
          ${fmtSignedMoney(p.diffDollars)}<br/>
          <span style="font-size:0.74rem;">${fmtSignedPct(p.diffPct)}</span>
        </div>
      </div>
    `;
  }).join('');

  renderSplitChart(
    ['PSA', 'CGC', 'BGS', 'TAG'],
    ['PSA', 'CGC', 'BGS', 'TAG'].map(k => info?.graders?.[k]?.price || 0),
    ['PSA', 'CGC', 'BGS', 'TAG'].map(k => info?.graders?.[k]?.pop || 0)
  );
}

function renderSplitChart(labels, prices, pops) {
  const ctx = document.getElementById('grade-split-chart').getContext('2d');
  const datasets = [
    {
      label: 'Price ($)',
      data: prices,
      backgroundColor: ['rgba(239, 68, 68, 0.78)', 'rgba(30, 168, 255, 0.78)', 'rgba(245, 158, 11, 0.78)', 'rgba(168, 85, 247, 0.78)'],
      borderRadius: 6,
      yAxisID: 'y'
    }
  ];

  const scales = {
    x: {
      ticks: { color: '#cbd5e1', font: { family: 'Outfit', weight: 600, size: 12 } },
      grid: { display: false }
    },
    y: {
      position: 'left',
      ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 }, callback: v => fmtCompactMoney(v) },
      grid: { color: 'rgba(255,255,255,0.05)' }
    }
  };

  if (pops) {
    datasets.push({
      label: 'Population',
      data: pops,
      backgroundColor: 'rgba(0, 245, 212, 0.32)',
      borderColor: '#00f5d4',
      borderWidth: 1.5,
      borderRadius: 6,
      yAxisID: 'yPop'
    });
    scales.yPop = {
      position: 'right',
      ticks: { color: '#00f5d4', font: { family: 'Fira Code', size: 10 } },
      grid: { display: false }
    };
  }

  state.charts.gradeSplit = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets },
    options: {
      animation: false,
      transitions: { active: { animation: { duration: 0 } } },
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 11 }, boxWidth: 12 }
        },
        tooltip: {
          backgroundColor: '#0b1224',
          borderColor: 'rgba(0, 245, 212, 0.35)',
          borderWidth: 1,
          callbacks: {
            label: ctx => ctx.dataset.label.includes('Price')
              ? ` Price: ${fmtMoney(ctx.parsed.y)}`
              : ` Pop: ${fmtPop(ctx.parsed.y)}`
          }
        }
      },
      scales
    }
  });
}

function renderGradeMatrixTable() {
  const c = state.activeCard;
  const tbody = document.getElementById('grade-matrix-body');
  const ga = c.computed.gradeAnalytics || {};

  tbody.innerHTML = GRADE_KEYS.map(g => {
    const info = ga[g] || {};
    const psa = info.graders?.PSA || {};
    const cgc = info.graders?.CGC || {};
    const bgs = info.graders?.BGS || {};
    const tag = info.graders?.TAG || {};
    const isSel = state.selectedGrade === g;

    return `
      <tr class="${isSel ? 'selected-row' : ''}" data-matrix-grade="${escapeHtml(g)}">
        <td class="mono" style="font-weight:700;color:var(--color-primary);">Grade ${escapeHtml(g)}</td>
        <td class="mono"><span class="cell-price">${fmtMoney(psa.price)}</span><span class="cell-pop">Pop ${fmtPop(psa.pop)}</span></td>
        <td class="mono"><span class="cell-price">${fmtMoney(cgc.price)}</span><span class="cell-pop">Pop ${fmtPop(cgc.pop)}</span></td>
        <td class="mono"><span class="cell-price">${fmtMoney(bgs.price)}</span><span class="cell-pop">Pop ${fmtPop(bgs.pop)}</span></td>
        <td class="mono"><span class="cell-price">${fmtMoney(tag.price)}</span><span class="cell-pop">Pop ${fmtPop(tag.pop)}</span></td>
        <td class="mono">${fmtPop(info.totalGradePop || 0)}</td>
        <td class="mono">${info.spreadDollars != null ? `${fmtMoney(info.spreadDollars)} (${fmtSignedPct(info.spreadPct)})` : '—'}</td>
        <td style="text-align:right;"><span class="pill-badge ${isSel ? 'holo' : ''}">${isSel ? 'Viewing' : 'Split →'}</span></td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('tr[data-matrix-grade]').forEach(row => {
    row.addEventListener('click', () => {
      state.selectedGrade = row.dataset.matrixGrade;
      renderGradeButtons();
      renderGraderSplitView();
      renderGradeMatrixTable();
    });
  });
}

function renderCardHistoryChart() {
  const c = state.activeCard;
  const canvas = document.getElementById('card-history-chart');
  const emptyOverlay = document.getElementById('card-history-empty');

  if (state.charts.cardHistory) {
    state.charts.cardHistory.destroy();
    state.charts.cardHistory = null;
  }

  const hist = Array.isArray(c.priceHistory) ? c.priceHistory : [];
  if (hist.length === 0) {
    emptyOverlay.classList.remove('hidden');
    return;
  }
  emptyOverlay.classList.add('hidden');

  const ctx = canvas.getContext('2d');
  state.charts.cardHistory = new Chart(ctx, {
    type: 'line',
    data: {
      labels: hist.map(p => p.date),
      datasets: [
        {
          label: 'eBay Sold (120d)',
          data: hist.map(p => p.ebaySold120d),
          borderColor: '#00f5d4',
          backgroundColor: 'rgba(0, 245, 212, 0.14)',
          fill: true,
          tension: 0.3,
          borderWidth: 2.4,
          pointRadius: 4
        },
        {
          label: 'eBay Active (120d)',
          data: hist.map(p => p.ebayActive120d),
          borderColor: '#1ea8ff',
          borderDash: [5, 4],
          tension: 0.3,
          borderWidth: 2,
          pointRadius: 3.5
        },
        {
          label: 'TCGplayer Market',
          data: hist.map(p => p.tcgplayerMarket),
          borderColor: '#f59e0b',
          tension: 0.3,
          borderWidth: 1.8,
          pointRadius: 3
        },
        {
          label: 'PriceCharting Raw',
          data: hist.map(p => p.priceChartingRaw),
          borderColor: '#818cf8',
          tension: 0.3,
          borderWidth: 1.8,
          pointRadius: 3
        }
      ]
    },
    options: {
      animation: false,
      animations: { colors: false, x: false, y: false },
      transitions: { active: { animation: { duration: 0 } } },
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 11 }, boxWidth: 12 }
        },
        tooltip: {
          backgroundColor: '#0b1224',
          borderColor: 'rgba(0, 245, 212, 0.35)',
          borderWidth: 1,
          callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmtMoney(ctx.parsed.y)}` }
        }
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 } },
          grid: { color: 'rgba(255,255,255,0.04)' }
        },
        y: {
          ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 }, callback: v => fmtCompactMoney(v) },
          grid: { color: 'rgba(255,255,255,0.05)' }
        }
      }
    }
  });
}

// ================= GRADING STRATEGY & PULL-LIST SUB-PAGE =================
function classifyGradingCards() {
  const pull = [];
  const watch = [];
  const trap = [];

  for (const c of state.cards) {
    const isDmg = /damag|dmg/i.test(c.estimatedCondition || '');
    if (isDmg) continue;

    const qty = Math.max(1, Number(c.quantity) || 1);
    const raw = c.ebay120d?.soldAvgPrice ?? c.computed?.refValue ?? 0;
    const ga = c.computed?.gradeAnalytics || {};
    const g7 = ga['7']?.graders || {};
    const g8 = ga['8']?.graders || {};
    const g9 = ga['9']?.graders || {};
    const g10 = ga['10']?.graders || {};

    const psa7 = g7.PSA?.netVsRaw ?? null;
    const cgc7 = g7.CGC?.netVsRaw ?? null;
    const tag7 = g7.TAG?.netVsRaw ?? null;
    const vals7 = [psa7, cgc7].filter(v => v !== null);
    const best7 = vals7.length ? Math.max(...vals7) : null;

    const psa8 = g8.PSA?.netVsRaw ?? null;
    const cgc8 = g8.CGC?.netVsRaw ?? null;
    const bgs8 = g8.BGS?.netVsRaw ?? null;
    const tag8 = g8.TAG?.netVsRaw ?? null;
    const vals8 = [psa8, cgc8, bgs8].filter(v => v !== null);
    const best8 = vals8.length ? Math.max(...vals8) : null;

    const totalPsaPop = c.grading?.totalPopByGrader?.PSA ?? null;
    const pop10 = g10.PSA?.pop ?? null;
    const gemRate = (totalPsaPop && pop10 !== null) ? ((pop10 / totalPsaPop) * 100).toFixed(1) : null;

    let bestHub = 'PSA';
    let bestHubCss = 'hub-rec-psa';
    if (cgc7 !== null && psa7 !== null && cgc7 > psa7) {
      bestHub = 'CGC (7–8) / PSA (9+)';
      bestHubCss = 'hub-rec-cgc';
    }

    const row = {
      card: c,
      qty,
      raw,
      psa7,
      cgc7,
      tag7,
      best7,
      psa8,
      cgc8,
      bgs8,
      tag8,
      best8,
      psa9Price: g9.PSA?.price ?? null,
      psa10Price: g10.PSA?.price ?? null,
      totalPsaPop,
      pop10,
      gemRate,
      bestHub,
      bestHubCss
    };

    if (best7 !== null && best7 >= 40) {
      row.tier = 'pull';
      pull.push(row);
    } else if (best8 !== null && best8 >= 75) {
      row.tier = 'watch';
      watch.push(row);
    } else if (raw >= 70) {
      row.tier = 'trap';
      row.bestHub = 'Sell Raw';
      row.bestHubCss = 'hub-rec-raw';
      trap.push(row);
    }
  }

  pull.sort((a, b) => (b.best7 * b.qty) - (a.best7 * a.qty));
  watch.sort((a, b) => (b.best8 || 0) - (a.best8 || 0));
  trap.sort((a, b) => b.raw - a.raw);

  return { pull, watch, trap };
}

function updateNavPullBadge() {
  const badge = document.getElementById('nav-pull-count');
  if (!badge) return;
  const { pull } = classifyGradingCards();
  badge.textContent = String(pull.length);
}

function renderGradingStrategyPage() {
  const { pull, watch, trap } = classifyGradingCards();

  const pullCopies = pull.reduce((s, r) => s + r.qty, 0);
  const watchCopies = watch.reduce((s, r) => s + r.qty, 0);
  const uplift7 = pull.reduce((s, r) => s + ((r.best7 || 0) * r.qty), 0);
  const uplift8 = pull.reduce((s, r) => s + ((r.best8 || 0) * r.qty), 0);

  document.getElementById('gh-kpi-pull-count').textContent = String(pull.length);
  document.getElementById('gh-kpi-pull-copies').textContent = `${pullCopies} total ${pullCopies === 1 ? 'copy' : 'copies'} profitable at Grade 7`;
  document.getElementById('gh-kpi-watch-count').textContent = String(watch.length);
  document.getElementById('gh-kpi-watch-copies').textContent = `${watchCopies} ${watchCopies === 1 ? 'copy' : 'copies'} — pull only if clean 8+`;
  document.getElementById('gh-kpi-trap-count').textContent = String(trap.length);
  document.getElementById('gh-kpi-trap-sub').textContent = `$70+ raw cards where Grade 7–8 loses/trails`;
  document.getElementById('gh-kpi-uplift-7').textContent = fmtSignedMoney(uplift7);
  document.getElementById('gh-kpi-uplift-8').textContent = `At Grade 7 (At Grade 8: ${fmtSignedMoney(uplift8)})`;

  renderGhHubCompareChart();
  renderGhFeeCurveChart();
  renderGhPullTable({ pull, watch, trap });
}

function renderGhHubCompareChart() {
  const canvas = document.getElementById('gh-hub-compare-chart');
  if (!canvas) return;

  if (state.charts.ghHubCompare) {
    state.charts.ghHubCompare.destroy();
    state.charts.ghHubCompare = null;
  }

  const gKey = state.gradingHubGrade || '7';
  const subEl = document.getElementById('gh-hub-chart-subtitle');
  if (subEl) {
    subEl.textContent = `Grade ${gKey}: Net profit/loss vs. selling raw after 2026 hub fees (PSA vs. CGC vs. BGS vs. TAG)`;
  }

  // Pick top 10 flagship valuable cards (prioritizing cards with multi-hub or Grade 7+ pull status)
  const candidates = state.cards
    .filter(c => !/damag|dmg/i.test(c.estimatedCondition || ''))
    .map(c => {
      const g = c.computed?.gradeAnalytics?.[gKey]?.graders || {};
      const multiCount = ['PSA', 'CGC', 'BGS', 'TAG'].filter(h => g[h]?.netVsRaw !== null && g[h]?.netVsRaw !== undefined).length;
      const raw = c.ebay120d?.soldAvgPrice || 0;
      return { c, g, multiCount, raw };
    })
    .filter(x => x.multiCount > 0 && (x.raw >= 95 || x.multiCount >= 2))
    .sort((a, b) => (b.multiCount - a.multiCount) || (b.raw - a.raw))
    .slice(0, 10);

  const labels = candidates.map(x => `${x.c.name.replace(/Team Magma's |Team Aqua's /g, '')} ${x.c.cardNumber}`);
  const psaData = candidates.map(x => x.g.PSA?.netVsRaw ?? null);
  const cgcData = candidates.map(x => x.g.CGC?.netVsRaw ?? null);
  const bgsData = candidates.map(x => x.g.BGS?.netVsRaw ?? null);
  const tagData = candidates.map(x => x.g.TAG?.netVsRaw ?? null);

  state.charts.ghHubCompare = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: `PSA ${gKey} Net`, data: psaData, backgroundColor: 'rgba(239, 68, 68, 0.82)', borderRadius: 5 },
        { label: `CGC ${gKey} Net`, data: cgcData, backgroundColor: 'rgba(30, 168, 255, 0.82)', borderRadius: 5 },
        { label: `BGS ${gKey} Net`, data: bgsData, backgroundColor: 'rgba(245, 158, 11, 0.82)', borderRadius: 5 },
        { label: `TAG ${gKey} Net`, data: tagData, backgroundColor: 'rgba(168, 85, 247, 0.82)', borderRadius: 5 }
      ]
    },
    options: {
      animation: false,
      animations: { colors: false, x: false, y: false },
      transitions: { active: { animation: { duration: 0 } } },
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 11 }, boxWidth: 12 }
        },
        tooltip: {
          backgroundColor: '#0b1224',
          borderColor: 'rgba(0, 245, 212, 0.35)',
          borderWidth: 1,
          callbacks: {
            label: ctx => ctx.parsed.y === null ? ` ${ctx.dataset.label}: No verified comp` : ` ${ctx.dataset.label}: ${fmtSignedMoney(ctx.parsed.y)} vs. raw`
          }
        }
      },
      scales: {
        x: {
          ticks: { color: '#cbd5e1', font: { family: 'Inter', size: 10 }, maxRotation: 25 },
          grid: { display: false }
        },
        y: {
          ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 }, callback: v => fmtCompactMoney(v) },
          grid: { color: ctx => ctx.tick.value === 0 ? 'rgba(0, 245, 212, 0.45)' : 'rgba(255,255,255,0.05)' }
        }
      }
    }
  });
}

function renderGhFeeCurveChart() {
  const canvas = document.getElementById('gh-fee-curve-chart');
  if (!canvas) return;

  if (state.charts.ghFeeCurve) {
    state.charts.ghFeeCurve.destroy();
    state.charts.ghFeeCurve = null;
  }

  state.charts.ghFeeCurve = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: {
      labels: ['$250', '$500', '$1,000', '$1,500', '$2,500', '$5,000'],
      datasets: [
        {
          label: 'PSA (Upcharges)',
          data: [39.99, 39.99, 59.99, 79.99, 199, 349],
          borderColor: '#ef4444',
          backgroundColor: 'rgba(239, 68, 68, 0.12)',
          borderWidth: 2.5,
          tension: 0.1,
          pointRadius: 4
        },
        {
          label: 'BGS (Express/Pri)',
          data: [34.95, 34.95, 79.95, 79.95, 79.95, 124.95],
          borderColor: '#f59e0b',
          borderWidth: 2,
          tension: 0.1,
          pointRadius: 3.5
        },
        {
          label: 'TAG (No Upcharge)',
          data: [39.95, 39.95, 59.95, 79.95, 149.95, 149.95],
          borderColor: '#a855f7',
          borderDash: [5, 4],
          borderWidth: 2,
          tension: 0.1,
          pointRadius: 3.5
        },
        {
          label: 'CGC (Econ/Std/Exp)',
          data: [20, 20, 20, 55, 55, 100],
          borderColor: '#1ea8ff',
          borderWidth: 2.5,
          tension: 0.1,
          pointRadius: 4
        }
      ]
    },
    options: {
      animation: false,
      animations: { colors: false, x: false, y: false },
      transitions: { active: { animation: { duration: 0 } } },
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#cbd5e1', font: { family: 'Inter', size: 11 }, boxWidth: 12 }
        },
        tooltip: {
          backgroundColor: '#0b1224',
          borderColor: 'rgba(0, 245, 212, 0.35)',
          borderWidth: 1,
          callbacks: {
            label: ctx => ` ${ctx.dataset.label}: ${fmtMoney(ctx.parsed.y)}`
          }
        }
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 } },
          grid: { color: 'rgba(255,255,255,0.04)' }
        },
        y: {
          ticks: { color: '#94a3b8', font: { family: 'Fira Code', size: 10 }, callback: v => `$${v}` },
          grid: { color: 'rgba(255,255,255,0.05)' }
        }
      }
    }
  });
}

function renderGhPullTable(groups) {
  const tbody = document.getElementById('gh-pull-table-body');
  if (!tbody) return;

  const tier = state.gradingTierFilter || 'pull';
  let rows = [];
  if (tier === 'pull') rows = groups.pull;
  else if (tier === 'watch') rows = groups.watch;
  else if (tier === 'trap') rows = groups.trap;
  else rows = [...groups.pull, ...groups.watch, ...groups.trap];

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:2rem;color:var(--color-text-dim);">No cards match this grading tier yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const c = r.card;
    const imgSrc = c.image?.localPath || c.image?.sourceUrl || '';
    const verdictHtml = r.tier === 'pull'
      ? '<span class="verdict-pill verdict-pull"><i class="fa-solid fa-check"></i> PULL (7+)</span>'
      : r.tier === 'watch'
        ? '<span class="verdict-pill verdict-watch"><i class="fa-solid fa-eye"></i> INSPECT 8+</span>'
        : '<span class="verdict-pill verdict-trap"><i class="fa-solid fa-ban"></i> SELL RAW</span>';

    const g7Main = r.psa7 !== null ? `<span class="${r.psa7 >= 0 ? 'text-green' : 'text-danger'}">PSA ${fmtSignedMoney(r.psa7)}</span>` : '—';
    const g7Alts = [
      r.cgc7 !== null ? `CGC ${fmtSignedMoney(r.cgc7)}` : null,
      r.tag7 !== null ? `TAG ${fmtSignedMoney(r.tag7)}` : null
    ].filter(Boolean).join(' • ');

    const g8Main = r.psa8 !== null ? `<span class="${r.psa8 >= 0 ? 'text-green' : 'text-danger'}">PSA ${fmtSignedMoney(r.psa8)}</span>` : '—';
    const g8Alts = [
      r.cgc8 !== null ? `CGC ${fmtSignedMoney(r.cgc8)}` : null,
      r.bgs8 !== null ? `BGS ${fmtSignedMoney(r.bgs8)}` : null,
      r.tag8 !== null ? `TAG ${fmtSignedMoney(r.tag8)}` : null
    ].filter(Boolean).join(' • ');

    const popCell = r.totalPsaPop
      ? `<span>${fmtPop(r.totalPsaPop)} total</span>${r.gemRate ? `<span class="pl-alt-line">10s: ${r.pop10} (${r.gemRate}%)</span>` : ''}`
      : (r.pop10 !== null ? `<span>10s: ${fmtPop(r.pop10)}</span>` : '<span class="text-dim">—</span>');

    return `
      <tr data-pull-card-id="${escapeHtml(c.id)}">
        <td>
          <div class="pl-card-cell">
            ${imgSrc ? `<img class="pl-thumb" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(c.name)}" decoding="async" />` : ''}
            <div>
              <div class="pl-card-name">${escapeHtml(c.name)} ${r.qty > 1 ? `<span class="pill-badge mono" style="margin-left:4px;">x${r.qty}</span>` : ''}</div>
              <div class="pl-card-sub">${escapeHtml(c.set)} • #${escapeHtml(c.cardNumber)} • ${escapeHtml(c.finish)}</div>
            </div>
          </div>
        </td>
        <td>${verdictHtml}</td>
        <td><span class="hub-rec-badge ${r.bestHubCss} mono">${escapeHtml(r.bestHub)}</span></td>
        <td class="mono" style="font-weight:700;">${fmtMoney(r.raw)}</td>
        <td class="mono">${g7Main}${g7Alts ? `<span class="pl-alt-line">${escapeHtml(g7Alts)}</span>` : ''}</td>
        <td class="mono">${g8Main}${g8Alts ? `<span class="pl-alt-line">${escapeHtml(g8Alts)}</span>` : ''}</td>
        <td class="mono">
          <span>9: ${fmtCompactMoney(r.psa9Price)}</span>
          <span class="pl-alt-line">10: ${fmtCompactMoney(r.psa10Price)}</span>
        </td>
        <td class="mono">${popCell}</td>
        <td style="text-align:right;"><span class="pill-badge holo">4-Hub →</span></td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('tr[data-pull-card-id]').forEach(tr => {
    tr.addEventListener('click', () => navigateToCard(tr.dataset.pullCardId, 'grading'));
  });
}

// ================= EVENT BINDINGS =================
function initEvents() {
  // Brand logo resets filters & navigates home
  document.getElementById('brand-home').addEventListener('click', () => {
    state.searchQuery = '';
    state.filterSet = 'ALL';
    state.filterFinish = 'ALL';
    document.getElementById('pokemon-search').value = '';
    document.getElementById('search-clear-btn').classList.add('hidden');
    document.getElementById('filter-set').value = 'ALL';
    document.getElementById('filter-finish').value = 'ALL';
    navigateHome();
    renderCardsGrid();
  });

  // Live instant search bar
  const searchInput = document.getElementById('pokemon-search');
  const clearBtn = document.getElementById('search-clear-btn');
  searchInput.addEventListener('input', e => {
    state.searchQuery = e.target.value;
    clearBtn.classList.toggle('hidden', !state.searchQuery);
    renderCardsGrid();
  });
  clearBtn.addEventListener('click', () => {
    state.searchQuery = '';
    searchInput.value = '';
    clearBtn.classList.add('hidden');
    searchInput.focus();
    renderCardsGrid();
  });

  // Dropdown filters
  document.getElementById('filter-set').addEventListener('change', e => {
    state.filterSet = e.target.value;
    renderCardsGrid();
  });
  document.getElementById('filter-finish').addEventListener('change', e => {
    state.filterFinish = e.target.value;
    renderCardsGrid();
  });
  document.getElementById('filter-sort').addEventListener('change', e => {
    state.sortBy = e.target.value;
    renderCardsGrid();
  });

  // Portfolio movement timeframe buttons
  document.getElementById('portfolio-timeframe').addEventListener('click', e => {
    const btn = e.target.closest('.tf-btn');
    if (!btn) return;
    document.querySelectorAll('#portfolio-timeframe .tf-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.timeframeDays = btn.dataset.days === 'all' ? 'all' : Number(btn.dataset.days);
    renderPortfolioMovementChart();
  });

  // Breakdown mode buttons
  document.getElementById('breakdown-mode').addEventListener('click', e => {
    const btn = e.target.closest('.tf-btn');
    if (!btn) return;
    document.querySelectorAll('#breakdown-mode .tf-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.breakdownMode = btn.dataset.mode;
    renderPortfolioBreakdownChart();
  });

  // Header View Navigation Tabs
  document.getElementById('nav-portfolio').addEventListener('click', () => navigateHome());
  document.getElementById('nav-grading').addEventListener('click', () => navigateToGrading());
  document.getElementById('btn-grading-back').addEventListener('click', () => navigateHome());

  // Grading Strategy Sub-Page Grade Selector (Chart A)
  document.getElementById('gh-grade-selector').addEventListener('click', e => {
    const btn = e.target.closest('.tf-btn');
    if (!btn) return;
    document.querySelectorAll('#gh-grade-selector .tf-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.gradingHubGrade = btn.dataset.ghGrade;
    renderGhHubCompareChart();
  });

  // Grading Strategy Sub-Page Pull-List Tier Filter
  document.getElementById('gh-tier-filter').addEventListener('click', e => {
    const btn = e.target.closest('.tf-btn');
    if (!btn) return;
    document.querySelectorAll('#gh-tier-filter .tf-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.gradingTierFilter = btn.dataset.tier;
    renderGhPullTable(classifyGradingCards());
  });

  // Back button from sub-dashboard (returns to Grading Pull List if opened from there)
  document.getElementById('btn-back-portfolio').addEventListener('click', () => {
    if (state.lastView === 'grading') {
      navigateToGrading();
    } else {
      navigateHome();
    }
  });

  // Refresh eBay 120d Active Listings live
  document.getElementById('btn-refresh-ebay').addEventListener('click', async () => {
    if (!state.activeCardId) return;
    const btn = document.getElementById('btn-refresh-ebay');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Querying eBay...</span>';
    try {
      const res = await fetch(`/api/cards/${encodeURIComponent(state.activeCardId)}/refresh-ebay`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Refresh failed');
      state.activeCard = data.card;
      renderCardDetailView();
      showToast(`eBay 120d Active updated: ${fmtMoney(data.ebayResult.activeAvgPrice)} (n=${data.ebayResult.sampleSize})`);
    } catch (err) {
      showToast(`eBay refresh error: ${err.message}`, 4500);
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i><span>Refresh eBay 120d Active</span>';
    }
  });

  // Image Lightbox
  document.getElementById('detail-photo-frame').addEventListener('click', () => {
    const src = document.getElementById('detail-card-img').getAttribute('src');
    if (!src) return;
    document.getElementById('modal-full-img').src = src;
    document.getElementById('photo-modal').classList.remove('hidden');
  });
  document.getElementById('photo-modal-close').addEventListener('click', () => {
    document.getElementById('photo-modal').classList.add('hidden');
  });
  document.getElementById('photo-modal').addEventListener('click', e => {
    if (e.target.id === 'photo-modal') document.getElementById('photo-modal').classList.add('hidden');
  });

  window.addEventListener('hashchange', handleHashRoute);
}

// ================= BOOT =================
document.addEventListener('DOMContentLoaded', () => {
  if (window.Chart) {
    Chart.defaults.animation = false;
    Chart.defaults.animations = false;
    Chart.defaults.transitions.active.animation.duration = 0;
  }
  initEvents();
  loadHealth();
  loadPortfolio();
});
