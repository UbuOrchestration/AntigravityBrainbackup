/**
 * FHA Loan Assumption Financial & Central Florida Cost Engine
 * Computes historical FHA rate estimates, amortized remaining balances,
 * equity gaps (at Ask vs. Fair Market Value), HUD MIP, FL Homestead taxes,
 * Central FL homeowners insurance, and all-in monthly cost vs. market rate.
 */

// Historical approximate 30-Year Fixed FHA average interest rates by YYYY-MM
// (FHA 30-yr fixed typically tracks ~0.25%–0.45% below Freddie Mac PMMS conventional 30-yr)
const HISTORICAL_FHA_RATES = {
  // 2018
  '2018-01': 3.95, '2018-02': 4.15, '2018-03': 4.25, '2018-04': 4.30, '2018-05': 4.40, '2018-06': 4.35,
  '2018-07': 4.35, '2018-08': 4.35, '2018-09': 4.45, '2018-10': 4.65, '2018-11': 4.70, '2018-12': 4.45,
  // 2019
  '2019-01': 4.20, '2019-02': 4.15, '2019-03': 4.05, '2019-04': 3.95, '2019-05': 3.85, '2019-06': 3.60,
  '2019-07': 3.55, '2019-08': 3.40, '2019-09': 3.40, '2019-10': 3.45, '2019-11': 3.45, '2019-12': 3.50,
  // 2020
  '2020-01': 3.40, '2020-02': 3.25, '2020-03': 3.20, '2020-04': 3.10, '2020-05': 3.00, '2020-06': 2.95,
  '2020-07': 2.85, '2020-08': 2.75, '2020-09': 2.70, '2020-10': 2.65, '2020-11': 2.60, '2020-12': 2.50,
  // 2021
  '2021-01': 2.55, '2021-02': 2.65, '2021-03': 2.90, '2021-04': 2.85, '2021-05': 2.80, '2021-06': 2.80,
  '2021-07': 2.70, '2021-08': 2.68, '2021-09': 2.75, '2021-10': 2.90, '2021-11': 2.90, '2021-12': 2.95,
  // 2022
  '2022-01': 3.25, '2022-02': 3.60, '2022-03': 4.05, '2022-04': 4.75, '2022-05': 4.95, '2022-06': 5.25,
  '2022-07': 5.10, '2022-08': 5.05, '2022-09': 5.80, '2022-10': 6.45, '2022-11': 6.35, '2022-12': 5.95,
  // 2023
  '2023-01': 5.85, '2023-02': 5.95, '2023-03': 6.10, '2023-04': 5.95, '2023-05': 6.05, '2023-06': 6.25,
  '2023-07': 6.40, '2023-08': 6.60, '2023-09': 6.75, '2023-10': 7.15, '2023-11': 6.85, '2023-12': 6.25,
  // 2024
  '2024-01': 6.15, '2024-02': 6.30, '2024-03': 6.25, '2024-04': 6.50, '2024-05': 6.45, '2024-06': 6.30,
  '2024-07': 6.20, '2024-08': 5.95, '2024-09': 5.75, '2024-10': 6.05, '2024-11': 6.30, '2024-12': 6.20,
  // 2025
  '2025-01': 6.35, '2025-02': 6.25, '2025-03': 6.15, '2025-04': 6.20, '2025-05': 6.25, '2025-06': 6.20,
  '2025-07': 6.15, '2025-08': 6.05, '2025-09': 5.95, '2025-10': 6.00, '2025-11': 6.10, '2025-12': 6.05
};

const YEAR_FALLBACK_RATES = {
  2015: 3.65, 2016: 3.45, 2017: 3.80, 2018: 4.35, 2019: 3.75,
  2020: 2.90, 2021: 2.80, 2022: 5.05, 2023: 6.35, 2024: 6.20, 2025: 6.15, 2026: 6.25
};

// Convert Florida DOR Orange County PARCELNO (SS-TT-RR-SSSS-BB-LLL) to OCPA PID (RR-TT-SS-SSSS-BB-LLL)
function dorToOcpaPid(apn) {
  const clean = String(apn || '').replace(/[^0-9]/g, '');
  if (clean.length !== 15) return clean;
  return clean.slice(4, 6) + clean.slice(2, 4) + clean.slice(0, 2) + clean.slice(6);
}

// Central FL County millage & portal definitions
const COUNTY_CONFIG = {
  Orange: {
    dorCode: 58,
    millageRate: 0.0178,
    assessorName: 'Orange County Property Appraiser (OCPA)',
    assessorUrl: (apn) => `https://ocpaweb.ocpafl.org/parcelsearch/Parcel%20ID/${encodeURIComponent(dorToOcpaPid(apn))}`,
    clerkName: 'Orange County Comptroller Official Records',
    clerkUrl: () => 'https://selfservice.or.occompt.com/ssweb/'
  },
  Seminole: {
    dorCode: 69,
    millageRate: 0.0162,
    assessorName: 'Seminole County Property Appraiser (SCPAFL)',
    assessorUrl: (apn) => `https://parceldetails.scpafl.org/ParcelDetailInfo.aspx?PID=${encodeURIComponent(String(apn || '').replace(/[^0-9A-Za-z]/g, ''))}`,
    clerkName: 'Seminole County Clerk Official Records',
    clerkUrl: () => 'https://recording.seminoleclerk.org/DuProcessWebInquiry/index.html'
  },
  Lake: {
    dorCode: 45,
    millageRate: 0.0158,
    assessorName: 'Lake County Property Appraiser (LCPA)',
    assessorUrl: (apn, altKey) => altKey
      ? `https://www.lakecopropappr.com/property-details.aspx?AltKey=${encodeURIComponent(altKey)}`
      : `https://www.lakecopropappr.com/property-search.aspx`,
    clerkName: 'Lake County Clerk Official Records',
    clerkUrl: () => 'https://officialrecords.lakecountyclerk.org/'
  },
  Osceola: {
    dorCode: 59,
    millageRate: 0.0172,
    assessorName: 'Osceola County Property Appraiser (OCPA-FL)',
    assessorUrl: (apn) => `https://ira.property-appraiser.org/PropertySearch/?Parcel=${encodeURIComponent(String(apn || '').replace(/[^0-9A-Za-z-]/g, ''))}`,
    clerkName: 'Osceola County Clerk Official Records',
    clerkUrl: () => 'https://officialrecords.osceolaclerk.org/'
  },
  Volusia: {
    dorCode: 74,
    millageRate: 0.0176,
    assessorName: 'Volusia County Property Appraiser (VCPA)',
    assessorUrl: (apn, altKey) => altKey
      ? `https://vcpa.vcgov.org/parcel/summary/?altkey=${encodeURIComponent(altKey)}`
      : `https://vcpa.vcgov.org/search/real-property`,
    clerkName: 'Volusia County Clerk Official Records',
    clerkUrl: () => 'https://app02.clerk.org/or_m/'
  }
};

function estimateFhaRate(purchaseDate) {
  if (!purchaseDate) return 3.75;
  const ym = String(purchaseDate).slice(0, 7);
  if (HISTORICAL_FHA_RATES[ym]) return HISTORICAL_FHA_RATES[ym];
  const yr = parseInt(String(purchaseDate).slice(0, 4), 10);
  return YEAR_FALLBACK_RATES[yr] || 4.25;
}

function calculateMonthlyPI(principal, annualRatePct, termMonths = 360) {
  if (!principal || principal <= 0) return 0;
  const r = (annualRatePct / 100) / 12;
  if (r === 0) return principal / termMonths;
  const factor = Math.pow(1 + r, termMonths);
  return (principal * (r * factor)) / (factor - 1);
}

function calculateRemainingBalance(principal, annualRatePct, monthsElapsed, termMonths = 360) {
  if (!principal || principal <= 0) return 0;
  if (monthsElapsed <= 0) return principal;
  if (monthsElapsed >= termMonths) return 0;
  const r = (annualRatePct / 100) / 12;
  if (r === 0) return principal * (1 - monthsElapsed / termMonths);
  const factorN = Math.pow(1 + r, termMonths);
  const factorP = Math.pow(1 + r, monthsElapsed);
  return principal * ((factorN - factorP) / (factorN - 1));
}

function monthsBetween(dateStr, refDate = new Date()) {
  if (!dateStr) return 0;
  const parts = String(dateStr).split('-').map(Number);
  const y = parts[0];
  const m = (parts[1] || 1) - 1;
  const d = new Date(y, m, parts[2] || 15);
  const months = (refDate.getFullYear() - d.getFullYear()) * 12 + (refDate.getMonth() - d.getMonth());
  return Math.max(0, months);
}

/**
 * Estimate annual Florida Homestead property tax post-purchase (accounts for SOH reset)
 */
function estimateFlHomesteadTax(purchaseOrOfferPrice, county) {
  const cfg = COUNTY_CONFIG[county] || COUNTY_CONFIG.Orange;
  const assessedJustValue = purchaseOrOfferPrice * 0.85;
  const taxableValue = Math.max(0, assessedJustValue - 50000);
  return Math.round(taxableValue * cfg.millageRate);
}

/**
 * Estimate annual Central Florida homeowners insurance
 */
function estimateFlInsurance(price, propertyType, yearBuilt) {
  const type = String(propertyType || 'Single Family').toLowerCase();
  const yr = Number(yearBuilt) || 2005;
  if (type.includes('condo')) {
    // HO-6 walls-in policy
    return Math.max(1150, Math.round(price * 0.0038));
  }
  if (type.includes('town')) {
    const rate = yr >= 2015 ? 0.0052 : (yr >= 2002 ? 0.0062 : 0.0075);
    return Math.max(1650, Math.round(price * rate));
  }
  // Single Family Home in Central FL (wind-mitigation & roof-age tiers)
  const rate = yr >= 2018 ? 0.0062 : (yr >= 2005 ? 0.0075 : (yr >= 1995 ? 0.0088 : 0.0102));
  return Math.max(2100, Math.round(price * rate));
}

/**
 * Compute full FHA assumption underwriting & monthly cost metrics for a property record
 */
function computePropertyMetrics(prop, options = {}) {
  const currentMarketRate = options.currentMarketRate || 6.65;
  const asOfDate = options.asOfDate || new Date();

  const askingPrice = Number(prop.askingPrice) || 0;
  const purchasePrice = Number(prop.purchasePrice) || 0;
  const purchaseDate = prop.purchaseDate || '';

  // Original loan amount: use recorded mortgage if verified, else standard FHA 3.5% down + 1.75% UFMIP
  const originalLoanAmount = Number(prop.originalLoanAmount) || Math.round(purchasePrice * 0.965 * 1.0175);
  const interestRate = Number(prop.verifiedInterestRate) || Number(prop.estimatedInterestRate) || estimateFhaRate(purchaseDate);
  const rateIsVerified = Boolean(prop.verifiedInterestRate);

  const monthsElapsed = monthsBetween(purchaseDate, asOfDate);
  const monthsRemaining = Math.max(1, 360 - monthsElapsed);
  const assumedMonthlyPI = Math.round(calculateMonthlyPI(originalLoanAmount, interestRate, 360));
  const remainingBalance = Number(prop.verifiedRemainingBalance) || Math.round(calculateRemainingBalance(originalLoanAmount, interestRate, monthsElapsed, 360));

  // HUD FHA Annual MIP rate (0.55% on/after 2023-03-20, 0.85% before)
  const mipRate = (purchaseDate >= '2023-03-20') ? 0.0055 : 0.0085;
  const monthlyMip = Math.round((remainingBalance * mipRate) / 12);

  // Fair Market Value from comps (with gentle -1.5% rising-rate market adjustment if comps are older)
  const comps = Array.isArray(prop.comps) ? prop.comps : [];
  let compAvgPrice = 0;
  let compAvgPsf = 0;
  if (comps.length > 0) {
    compAvgPrice = Math.round(comps.reduce((s, c) => s + (Number(c.salePrice) || 0), 0) / comps.length);
    const psfs = comps.filter(c => c.sqft > 0).map(c => c.salePrice / c.sqft);
    compAvgPsf = psfs.length ? Math.round(psfs.reduce((a, b) => a + b, 0) / psfs.length) : 0;
  }
  // Blend comp average price & SqFt-adjusted comp value, factoring current high-rate buyer resistance
  const sqftImpliedVal = (compAvgPsf > 0 && prop.sqft > 0) ? Math.round(compAvgPsf * prop.sqft) : compAvgPrice;
  const rawFmv = comps.length > 0 ? Math.round((compAvgPrice * 0.45) + (sqftImpliedVal * 0.55)) : (Number(prop.fairMarketValue) || askingPrice);
  const fairMarketValue = Number(prop.fairMarketValueOverride) || Math.round(rawFmv * 0.985); // 1.5% rate-headwind adjustment

  const askVsFmv = askingPrice - fairMarketValue;
  const askVsFmvPct = fairMarketValue > 0 ? Number(((askVsFmv / fairMarketValue) * 100).toFixed(1)) : 0;

  // Equity Gaps (never assume paying above Asking Price if comps/FMV exceed Ask)
  const effectiveOfferBasis = Math.min(askingPrice, fairMarketValue);
  const equityGapAtAsk = Math.max(0, askingPrice - remainingBalance);
  const equityGapAtFMV = Math.max(0, effectiveOfferBasis - remainingBalance);
  const rawEquityGapAtFMV = effectiveOfferBasis - remainingBalance; // can be negative if underwater!

  // Prime COVID Era check (2020-01 through 2022-03 lowest historical rate window)
  const ym = String(purchaseDate || '').slice(0, 7);
  const isPrimeCovidEra = ym >= '2020-01' && ym <= '2022-03';

  // Taxes, HOA, Insurance
  const sellerCurrentAnnualTax = Number(prop.annualTax) || estimateFlHomesteadTax(purchasePrice || askingPrice, prop.county);
  const projectedAnnualTax = estimateFlHomesteadTax(Math.min(askingPrice, fairMarketValue), prop.county);
  const monthlyTax = Math.round(projectedAnnualTax / 12);
  const monthlyHoa = Number(prop.hoaMonthly) || 0;
  const annualInsurance = Number(prop.annualInsurance) || estimateFlInsurance(askingPrice, prop.propertyType, prop.yearBuilt);
  const monthlyInsurance = Math.round(annualInsurance / 12);

  // Total Estimated Monthly Cost for Buyer assuming the mortgage
  const estimatedMonthlyCost = assumedMonthlyPI + monthlyMip + monthlyTax + monthlyHoa + monthlyInsurance;

  // Target Snipe Offer & Cash/Negotiation Plan ($10k cash on hand, $10k–$20k stretch via DOM/repair negotiation)
  const cashBudget = Number(options.maxCashBudget) || 10000;
  const maxStretchCash = 20000;
  const targetOffer10k = remainingBalance + cashBudget;
  const targetOffer20k = remainingBalance + maxStretchCash;
  const negotiationDiscount10k = Math.max(0, askingPrice - targetOffer10k);
  const negotiationDiscount10kPct = askingPrice > 0 ? Number(((negotiationDiscount10k / askingPrice) * 100).toFixed(1)) : 0;
  const negotiationDiscount20k = Math.max(0, askingPrice - targetOffer20k);
  const negotiationDiscount20kPct = askingPrice > 0 ? Number(((negotiationDiscount20k / askingPrice) * 100).toFixed(1)) : 0;

  // Optional 2nd Lien / HELOC Bridge calculation if Equity Gap @ FMV exceeds buyer's $10k cash on hand
  const bridgeLienAmount = Math.max(0, equityGapAtFMV - cashBudget);
  const bridgeLienMonthly = bridgeLienAmount > 0 ? Math.round(calculateMonthlyPI(bridgeLienAmount, 8.25, 180)) : 0;
  const blendedMonthlyWithBridge = estimatedMonthlyCost + bridgeLienMonthly;

  // Comparison: Brand-new 30-yr mortgage at today's market rate (5% down)
  const newLoanPrincipal = Math.round(askingPrice * 0.95);
  const newMarketPI = Math.round(calculateMonthlyPI(newLoanPrincipal, currentMarketRate, 360));
  const newMarketPmi = Math.round((newLoanPrincipal * 0.0055) / 12);
  const marketMonthlyCost = newMarketPI + newMarketPmi + monthlyTax + monthlyHoa + monthlyInsurance;
  const monthlySavingsVsMarket = marketMonthlyCost - estimatedMonthlyCost;
  const blendedSavingsVsMarket = marketMonthlyCost - blendedMonthlyWithBridge;

  // Sweet-spot DOM & deal flags
  const dom = Number(prop.dom) || 0;
  const domZone = dom >= 75 ? 'High Leverage (75+ DOM)' : (dom >= 30 ? 'Sweet Spot (30–75 DOM)' : 'Early (<30 DOM)');
  const fmvClosesGap = equityGapAtFMV <= 20000 && askVsFmv > 0;

  // County hyperlinks
  const countyCfg = COUNTY_CONFIG[prop.county] || COUNTY_CONFIG.Orange;
  const assessorUrl = prop.assessorUrl || countyCfg.assessorUrl(prop.apn, prop.altKey);
  const clerkUrl = prop.clerkUrl || countyCfg.clerkUrl();

  return {
    ...prop,
    assessorUrl,
    clerkUrl,
    assessorName: countyCfg.assessorName,
    clerkName: countyCfg.clerkName,
    computed: {
      originalLoanAmount,
      interestRate,
      rateIsVerified,
      monthsElapsed,
      monthsRemaining,
      yearsRemaining: Number((monthsRemaining / 12).toFixed(1)),
      remainingBalance,
      assumedMonthlyPI,
      mipRatePct: Number((mipRate * 100).toFixed(2)),
      monthlyMip,
      sellerCurrentAnnualTax,
      projectedAnnualTax,
      monthlyTax,
      monthlyHoa,
      annualInsurance,
      monthlyInsurance,
      estimatedMonthlyCost,
      cashBudget,
      maxStretchCash,
      targetOffer10k,
      targetOffer20k,
      negotiationDiscount10k,
      negotiationDiscount10kPct,
      negotiationDiscount20k,
      negotiationDiscount20kPct,
      bridgeLienAmount,
      bridgeLienMonthly,
      blendedMonthlyWithBridge,
      blendedSavingsVsMarket,
      isPrimeCovidEra,
      currentMarketRate,
      marketMonthlyCost,
      monthlySavingsVsMarket,
      compAvgPrice,
      compAvgPsf,
      fairMarketValue,
      askVsFmv,
      askVsFmvPct,
      equityGapAtAsk,
      equityGapAtFMV,
      rawEquityGapAtFMV,
      fmvClosesGap,
      domZone
    }
  };
}

module.exports = {
  HISTORICAL_FHA_RATES,
  COUNTY_CONFIG,
  estimateFhaRate,
  calculateMonthlyPI,
  calculateRemainingBalance,
  estimateFlHomesteadTax,
  estimateFlInsurance,
  computePropertyMetrics
};
