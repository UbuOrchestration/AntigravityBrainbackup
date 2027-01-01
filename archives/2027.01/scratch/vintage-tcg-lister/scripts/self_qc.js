/**
 * 7-Point Programmatic Self-QC Audit Suite for Vintage Pokémon TCG Listings
 * Adapted from eBay Arbitrage's self_qc_audit.ts with TCG-specific safeguards.
 */

const VALID_183454_DESCRIPTORS = new Set(['400010', '400015', '400016', '400017']);
const FORBIDDEN_TITLE_REGEX = /(?:[!*|]|L@@K|WOW|dummy|placeholder|overall pick)/i;

function auditSingleListing(listing, options = {}) {
  const allowReferencePhotos = Boolean(options.allowReferencePhotos);
  const violations = [];
  const warnings = [];

  // 1. Strict SKU Namespace Guard (Protects personal & RV listings; forbids KANNEM in Custom Labels!)
  if (!listing.sku || !/^TCG-(?:SGL|SET|LOT)-/.test(String(listing.sku))) {
    violations.push(`SKU Namespace Violation: "${listing.sku}" must begin with "TCG-SGL-", "TCG-SET-", or "TCG-LOT-" (no KANNEM)`);
  }
  if (/KANNEM/i.test(String(listing.sku || ''))) {
    violations.push(`Custom Label Violation: "${listing.sku}" still contains "KANNEM"`);
  }
  if (Array.isArray(listing.variations)) {
    const badVar = listing.variations.find(v => /KANNEM/i.test(String(v.sku || '')));
    if (badVar) violations.push(`Variation Custom Label Violation: "${badVar.sku}" still contains "KANNEM"`);
  }

  // 2. Cassini Title Constraints (35 - 80 chars, Pokemon token, edition truth)
  const title = String(listing.title || '').trim();
  if (title.length < 30 || title.length > 80) {
    violations.push(`Title length (${title.length}) outside 30-80 char Cassini bound`);
  }
  if (!/\bpokemon\b/i.test(title)) {
    violations.push('Title missing core "Pokemon" search token');
  }
  if (FORBIDDEN_TITLE_REGEX.test(title)) {
    violations.push('Title contains forbidden punctuation or spam token');
  }
  const feat = listing.itemSpecifics?.Features || '';
  if (feat === 'Unlimited' && /\b(1st\s*edition|shadowless)\b/i.test(title)) {
    violations.push('Edition Mismatch: Unlimited card title falsely claims 1st Edition/Shadowless');
  }

  // 3. Category & Official 2026 Condition Descriptor Compliance
  if (listing.categoryId === '183454') {
    if (String(listing.conditionId) !== '4000') {
      violations.push(`Category 183454 requires Ungraded ConditionID 4000 (found ${listing.conditionId})`);
    }
    if (!VALID_183454_DESCRIPTORS.has(String(listing.conditionDescriptorValueId))) {
      violations.push(`Invalid 183454 Card Condition Descriptor ID: ${listing.conditionDescriptorValueId}`);
    }
  } else if (listing.categoryId === '183455') {
    if (String(listing.conditionId) !== '3000') {
      violations.push(`Category 183455 (Mixed Lots) requires ConditionID 3000 (found ${listing.conditionId})`);
    }
  } else {
    violations.push(`Unsupported TCG CategoryID: ${listing.categoryId}`);
  }

  // 4. Image Authenticity & HTTPS Hosting Check
  const imgs = Array.isArray(listing.imageUrls) ? listing.imageUrls : [];
  if (imgs.length === 0) {
    violations.push('Missing product image URLs (minimum 1 public HTTPS image required)');
  } else {
    for (const url of imgs) {
      if (!/^https:\/\//i.test(url) || /localhost|127\.0\.0\.1|placeholder/i.test(url)) {
        violations.push(`Non-public or invalid image URL detected: ${url}`);
      }
    }
  }
  if (listing.photoAuthenticityMode === 'REFERENCE_SCAN') {
    if ((listing.listingType === 'SINGLE' || listing.listingType === 'BULK_LOT') && !allowReferencePhotos) {
      warnings.push('Using comp reference scan — upload your actual card/lot photo (or confirm reference scan) before live publish');
    } else {
      warnings.push('Using verified reference card art (upload custom photos anytime to replace)');
    }
  }

  // 5. eBay Standard Envelope ($20.00 / Category / Card Count) Guard
  if (listing.shippingService === 'US_eBayStandardEnvelope') {
    if (listing.categoryId !== '183454') {
      violations.push('eBay Standard Envelope is only eligible in Category 183454 (Individual Cards), not Mixed Lots');
    }
    if (listing.listingType === 'SINGLE' && Number(listing.price) > 20.00) {
      violations.push(`Price ($${listing.price}) exceeds $20.00 eBay Standard Envelope limit — switch to USPSParcel (Ground Advantage)`);
    }
    if (listing.listingType === 'VARIATION_SET') {
      const over20 = (listing.variations || []).find(v => Number(v.price) > 20.00);
      if (over20) {
        violations.push(`Variation "${over20.optionValue}" ($${over20.price}) exceeds $20.00 ESE ceiling — route to Single w/ Ground Advantage`);
      }
    }
  }

  // 6. Positive Net Margin After 2026 eBay Fees (13.25% + $0.30/$0.40)
  const net = Number(listing.feeBreakdown?.netProceeds ?? 0);
  const minNet = listing.listingType === 'VARIATION_SET' ? 1.00 : 1.50;
  if (net < minNet) {
    violations.push(`Net proceeds after eBay fees ($${net.toFixed(2)}) below $${minNet.toFixed(2)} minimum threshold`);
  }

  // 7. Mandatory Item Specifics, Disclaimer & Variations Validation
  if (listing.itemSpecifics?.Game !== 'Pokémon TCG') {
    violations.push('Mandatory Item Specific "Game: Pokémon TCG" is missing');
  }
  if (!String(listing.description || '').toLowerCase().includes('item received may be a different card than the one shown depending on stock availability')) {
    violations.push('Description missing required stock availability disclaimer');
  }
  if (!/assumed to contain signs of play (&|and) wear/i.test(String(listing.description || ''))) {
    violations.push('Description missing required "assumed to contain signs of play & wear" notice');
  }
  if (listing.listingType === 'VARIATION_SET') {
    const vars = Array.isArray(listing.variations) ? listing.variations : [];
    if (vars.length < 2) {
      violations.push('Multi-variation "You Pick" listing requires at least 2 card variations');
    }
    if (vars.length > 250) {
      violations.push(`Variation count (${vars.length}) exceeds eBay 250-variation maximum`);
    }
  }

  return {
    sku: listing.sku,
    passed: violations.length === 0,
    violations,
    warnings,
    auditedAt: new Date().toISOString()
  };
}

function runBatchSelfQc(listings, options = {}) {
  const results = listings.map(l => auditSingleListing(l, options));
  const passedCount = results.filter(r => r.passed).length;
  const failedCount = results.length - passedCount;

  return {
    totalEvaluated: results.length,
    passedCount,
    failedCount,
    isClean: failedCount === 0,
    results
  };
}

module.exports = {
  auditSingleListing,
  runBatchSelfQc
};
