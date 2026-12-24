/**
 * eBay Production Trading API Client for Vintage Pokémon TCG
 * - Authenticated via EBAY_REFRESH_TOKEN (rapid_shipel)
 * - Supports UploadSiteHostedPictures (EPS hosting for local card photos!)
 * - Supports VerifyAddFixedPriceItem (100% safe server-side dry-run!)
 * - Supports AddFixedPriceItem (Singles, Multi-Variation "You Pick", & Bulk Lots)
 * - Hard SKU Ownership Guard: NEVER modifies or ends any listing without "TCG-" managed SKU prefix
 */

const fs = require('fs');
const { getEbayCredentials } = require('./ebay_comps');
const { auditSingleListing } = require('./self_qc');

let cachedUserToken = null;
let cachedUserTokenExpiry = 0;

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function getUserAccessToken() {
  const now = Date.now();
  if (cachedUserToken && now < cachedUserTokenExpiry - 60000) {
    return cachedUserToken;
  }

  const { appId, certId, refreshToken, tradingConfigured } = getEbayCredentials();
  if (!tradingConfigured) {
    throw new Error('eBay Trading OAuth credentials missing (EBAY_APP_ID / EBAY_CERT_ID / EBAY_REFRESH_TOKEN).');
  }

  const basicAuth = Buffer.from(`${appId}:${certId}`).toString('base64');
  const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken
    })
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`eBay User OAuth refresh failed (${res.status}): ${txt.slice(0, 180)}`);
  }

  const data = await res.json();
  cachedUserToken = data.access_token;
  cachedUserTokenExpiry = now + (Number(data.expires_in) || 7200) * 1000;
  return cachedUserToken;
}

async function callTradingApi(callName, innerXml) {
  const token = await getUserAccessToken();
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<${callName}Request xmlns="urn:ebay:apis:eBLBaseComponents">
${innerXml}
</${callName}Request>`;

  const res = await fetch('https://api.ebay.com/ws/api.dll', {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml',
      'X-EBAY-API-COMPATIBILITY-LEVEL': '1271',
      'X-EBAY-API-SITEID': '0',
      'X-EBAY-API-CALL-NAME': callName,
      'X-EBAY-API-IAF-TOKEN': `Bearer ${token}`
    },
    body: xml
  });

  const rawXml = await res.text();
  const ack = (rawXml.match(/<Ack>(.*?)<\/Ack>/) || [])[1] || 'Failure';

  // Extract any Error / Warning blocks
  const errorBlocks = [...rawXml.matchAll(/<Errors>([\s\S]*?)<\/Errors>/g)].map(m => {
    const block = m[1];
    return {
      severity: (block.match(/<SeverityCode>(.*?)<\/SeverityCode>/) || [])[1] || 'Error',
      code: (block.match(/<ErrorCode>(.*?)<\/ErrorCode>/) || [])[1] || 'UNKNOWN',
      shortMessage: (block.match(/<ShortMessage>([\s\S]*?)<\/ShortMessage>/) || [])[1] || '',
      longMessage: (block.match(/<LongMessage>([\s\S]*?)<\/LongMessage>/) || [])[1] || ''
    };
  });

  return { ack, rawXml, errors: errorBlocks };
}

async function getSellerHealth() {
  const creds = getEbayCredentials();
  if (!creds.tradingConfigured) {
    return {
      browseConfigured: creds.browseConfigured,
      tradingConfigured: false,
      connected: false,
      sellerUserId: null
    };
  }
  try {
    const { ack, rawXml } = await callTradingApi('GetUser', '');
    const userId = (rawXml.match(/<UserID>(.*?)<\/UserID>/) || [])[1] || null;
    return {
      browseConfigured: creds.browseConfigured,
      tradingConfigured: true,
      connected: ack === 'Success' || ack === 'Warning',
      sellerUserId: userId
    };
  } catch (err) {
    return {
      browseConfigured: creds.browseConfigured,
      tradingConfigured: true,
      connected: false,
      sellerUserId: null,
      error: err.message
    };
  }
}

/**
 * Upload a local binary JPG/PNG/WEBP photo directly to eBay Picture Services (EPS)
 * via UploadSiteHostedPictures multipart POST -> returns https://i.ebayimg.com/...
 */
async function uploadBufferToEbayEps(imageBuffer, fileName = 'card.jpg', mimeType = 'image/jpeg') {
  const token = await getUserAccessToken();
  const boundary = `----KannemEpsBoundary${Date.now()}`;

  const xmlPayload = `<?xml version="1.0" encoding="utf-8"?>
<UploadSiteHostedPicturesRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <PictureName>${escapeXml(fileName)}</PictureName>
  <PictureSet>Supersize</PictureSet>
</UploadSiteHostedPicturesRequest>`;

  const part1 = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="XML Payload"\r\n` +
    `Content-Type: text/xml; charset=utf-8\r\n\r\n` +
    `${xmlPayload}\r\n`
  );

  const part2Header = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="image"; filename="${fileName.replace(/"/g, '')}"\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`
  );

  const closing = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([part1, part2Header, imageBuffer, closing]);

  const res = await fetch('https://api.ebay.com/ws/api.dll', {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'X-EBAY-API-COMPATIBILITY-LEVEL': '1271',
      'X-EBAY-API-SITEID': '0',
      'X-EBAY-API-CALL-NAME': 'UploadSiteHostedPictures',
      'X-EBAY-API-IAF-TOKEN': token
    },
    body
  });

  const rawXml = await res.text();
  const fullUrl = (rawXml.match(/<FullURL>(.*?)<\/FullURL>/) || [])[1];
  if (!fullUrl) {
    const errMsg = (rawXml.match(/<LongMessage>([\s\S]*?)<\/LongMessage>/) || [])[1] || 'EPS upload failed';
    throw new Error(`eBay EPS Picture Upload failed: ${errMsg}`);
  }
  return fullUrl;
}

/**
 * Build AddFixedPriceItem / VerifyAddFixedPriceItem inner <Item> XML
 * Supports SINGLE, VARIATION_SET, and BULK_LOT
 */
function buildItemXml(listing, settings = {}) {
  const postalCode = String(settings.postalCode || '53536').trim();
  const dispatchTimeMax = Number(settings.dispatchTimeMax) || 1;
  const isVariation = listing.listingType === 'VARIATION_SET' && Array.isArray(listing.variations) && listing.variations.length >= 2;
  const isEse = listing.shippingService === 'US_eBayStandardEnvelope';

  const specificsXml = Object.entries(listing.itemSpecifics || {})
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    .map(([k, v]) => `      <NameValueList>
        <Name>${escapeXml(k)}</Name>
        <Value>${escapeXml(v)}</Value>
      </NameValueList>`)
    .join('\n');

  const picturesXml = (listing.imageUrls || [])
    .slice(0, 12)
    .map(u => `      <PictureURL>${escapeXml(u)}</PictureURL>`)
    .join('\n');

  const conditionDescriptorXml = (listing.categoryId === '183454' && listing.conditionDescriptorId && listing.conditionDescriptorValueId)
    ? `    <ConditionDescriptors>
      <ConditionDescriptor>
        <Name>${escapeXml(listing.conditionDescriptorId)}</Name>
        <Value>${escapeXml(listing.conditionDescriptorValueId)}</Value>
      </ConditionDescriptor>
    </ConditionDescriptors>`
    : '';

  // eBay Standard Envelope requires PackageDepth <= 1, PackageLength <= 11, PackageWidth <= 6, WeightMajor=0, WeightMinor <= 3 (oz)
  const packageDetailsXml = isEse
    ? `    <ShippingPackageDetails>
      <MeasurementUnit>English</MeasurementUnit>
      <PackageDepth>0.25</PackageDepth>
      <PackageLength>6</PackageLength>
      <PackageWidth>4</PackageWidth>
      <ShippingIrregular>false</ShippingIrregular>
      <ShippingPackage>Letter</ShippingPackage>
      <WeightMajor>0</WeightMajor>
      <WeightMinor>2</WeightMinor>
    </ShippingPackageDetails>`
    : `    <ShippingPackageDetails>
      <MeasurementUnit>English</MeasurementUnit>
      <PackageDepth>1</PackageDepth>
      <PackageLength>8</PackageLength>
      <PackageWidth>6</PackageWidth>
      <ShippingPackage>PackageThickEnvelope</ShippingPackage>
      <WeightMajor>0</WeightMajor>
      <WeightMinor>5</WeightMinor>
    </ShippingPackageDetails>`;

  let variationsXml = '';
  if (isVariation) {
    const optionValuesXml = listing.variations
      .map(v => `          <Value>${escapeXml(v.optionValue)}</Value>`)
      .join('\n');

    const varNodesXml = listing.variations
      .map(v => `      <Variation>
        <SKU>${escapeXml(v.sku)}</SKU>
        <StartPrice>${Number(v.price).toFixed(2)}</StartPrice>
        <Quantity>${Math.max(1, Number(v.quantity) || 1)}</Quantity>
        <VariationSpecifics>
          <NameValueList>
            <Name>Card</Name>
            <Value>${escapeXml(v.optionValue)}</Value>
          </NameValueList>
        </VariationSpecifics>
      </Variation>`)
      .join('\n');

    const varPicsXml = listing.variations
      .filter(v => v.imageUrl)
      .map(v => `        <VariationSpecificPictureSet>
          <VariationSpecificValue>${escapeXml(v.optionValue)}</VariationSpecificValue>
          <PictureURL>${escapeXml(v.imageUrl)}</PictureURL>
        </VariationSpecificPictureSet>`)
      .join('\n');

    variationsXml = `    <Variations>
      <VariationSpecificsSet>
        <NameValueList>
          <Name>Card</Name>
${optionValuesXml}
        </NameValueList>
      </VariationSpecificsSet>
${varNodesXml}
${varPicsXml ? `      <Pictures>\n        <VariationSpecificName>Card</VariationSpecificName>\n${varPicsXml}\n      </Pictures>` : ''}
    </Variations>`;
  }

  const priceAndQtyXml = isVariation
    ? ''
    : `    <StartPrice>${Number(listing.price).toFixed(2)}</StartPrice>
    <Quantity>${Math.max(1, Number(listing.quantity) || 1)}</Quantity>`;

  return `  <Item>
    <SKU>${escapeXml(listing.sku)}</SKU>
    <InventoryTrackingMethod>ItemID</InventoryTrackingMethod>
    <Title>${escapeXml(listing.title)}</Title>
    <Description><![CDATA[${listing.description}]]></Description>
    <PrimaryCategory>
      <CategoryID>${escapeXml(listing.categoryId)}</CategoryID>
    </PrimaryCategory>
${priceAndQtyXml}
    <ConditionID>${escapeXml(listing.conditionId)}</ConditionID>
${conditionDescriptorXml}
    <Country>US</Country>
    <Currency>USD</Currency>
    <DispatchTimeMax>${dispatchTimeMax}</DispatchTimeMax>
    <ListingDuration>GTC</ListingDuration>
    <ListingType>FixedPriceItem</ListingType>
    <PostalCode>${escapeXml(postalCode)}</PostalCode>
    <ShipToLocations>US</ShipToLocations>
    <PictureDetails>
${picturesXml}
    </PictureDetails>
    <ReturnPolicy>
      <ReturnsAcceptedOption>ReturnsAccepted</ReturnsAcceptedOption>
      <RefundOption>MoneyBack</RefundOption>
      <ReturnsWithinOption>Days_30</ReturnsWithinOption>
      <ShippingCostPaidByOption>Buyer</ShippingCostPaidByOption>
    </ReturnPolicy>
    <ShippingDetails>
      <ShippingType>Flat</ShippingType>
      <ShippingServiceOptions>
        <ShippingServicePriority>1</ShippingServicePriority>
        <ShippingService>${escapeXml(listing.shippingService)}</ShippingService>
        <ShippingServiceCost>${Number(listing.shippingCost).toFixed(2)}</ShippingServiceCost>
        <ShippingServiceAdditionalCost>${Number(listing.additionalShippingCost ?? 0.20).toFixed(2)}</ShippingServiceAdditionalCost>
      </ShippingServiceOptions>
      <ExcludeShipToLocation>US Protectorates</ExcludeShipToLocation>
      <ExcludeShipToLocation>APO/FPO</ExcludeShipToLocation>
      <ExcludeShipToLocation>Africa</ExcludeShipToLocation>
      <ExcludeShipToLocation>Asia</ExcludeShipToLocation>
      <ExcludeShipToLocation>Central America and Caribbean</ExcludeShipToLocation>
      <ExcludeShipToLocation>Europe</ExcludeShipToLocation>
      <ExcludeShipToLocation>Middle East</ExcludeShipToLocation>
      <ExcludeShipToLocation>North America</ExcludeShipToLocation>
      <ExcludeShipToLocation>Oceania</ExcludeShipToLocation>
      <ExcludeShipToLocation>Southeast Asia</ExcludeShipToLocation>
      <ExcludeShipToLocation>South America</ExcludeShipToLocation>
    </ShippingDetails>
${packageDetailsXml}
    <ItemSpecifics>
${specificsXml}
    </ItemSpecifics>
${variationsXml}
    <Site>US</Site>
  </Item>`;
}

/**
 * 100% Safe Production Dry-Run via VerifyAddFixedPriceItem (does NOT create a live listing!)
 */
async function verifyListingDryRun(listing, settings = {}) {
  const qc = auditSingleListing(listing, { allowReferencePhotos: true });
  if (!qc.passed) {
    return {
      ok: false,
      stage: 'SELF_QC',
      qc,
      ebayErrors: []
    };
  }

  const itemXml = buildItemXml(listing, settings);
  const { ack, rawXml, errors } = await callTradingApi('VerifyAddFixedPriceItem', itemXml);
  const itemId = (rawXml.match(/<ItemID>(.*?)<\/ItemID>/) || [])[1] || '0';
  const hardErrors = errors.filter(e => e.severity === 'Error');

  return {
    ok: (ack === 'Success' || ack === 'Warning') && hardErrors.length === 0,
    stage: 'EBAY_VERIFY_DRY_RUN',
    ack,
    simulatedItemId: itemId,
    qc,
    ebayErrors: hardErrors,
    ebayWarnings: errors.filter(e => e.severity === 'Warning')
  };
}

/**
 * Publish QC-verified listing LIVE to eBay (AddFixedPriceItem)
 */
async function publishListingLive(listing, settings = {}, options = {}) {
  const qc = auditSingleListing(listing, { allowReferencePhotos: Boolean(options.allowReferencePhotos) });
  if (!qc.passed) {
    throw new Error(`Self-QC blocked live publish: ${qc.violations.join(' | ')}`);
  }
  if (listing.photoAuthenticityMode === 'REFERENCE_SCAN' && (listing.listingType === 'SINGLE' || listing.listingType === 'BULK_LOT') && !options.allowReferencePhotos) {
    throw new Error('Photo Safety Guard: Upload actual card/lot photo first, or explicitly check "Allow Reference Scan" before publishing.');
  }

  const itemXml = buildItemXml(listing, settings);
  const { ack, rawXml, errors } = await callTradingApi('AddFixedPriceItem', itemXml);
  const hardErrors = errors.filter(e => e.severity === 'Error');

  if ((ack !== 'Success' && ack !== 'Warning') || hardErrors.length > 0) {
    const msg = hardErrors.map(e => `[${e.code}] ${e.longMessage || e.shortMessage}`).join(' | ') || 'Unknown eBay API rejection';
    throw new Error(`eBay AddFixedPriceItem rejected: ${msg}`);
  }

  const itemId = (rawXml.match(/<ItemID>(.*?)<\/ItemID>/) || [])[1];
  return {
    itemId,
    viewUrl: `https://www.ebay.com/itm/${itemId}`,
    ack,
    warnings: errors.filter(e => e.severity === 'Warning')
  };
}

/**
 * Fetch active listings on rapid_shipel, returning ONLY listings managed by this tool (SKU prefix "TCG-KANNEM-")
 */
async function getManagedActiveTcgListings() {
  const managed = [];
  let totalStoreActive = 0;
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= 50) {
    const inner = `  <ActiveList>
    <Sort>StartTimeDescending</Sort>
    <Pagination>
      <EntriesPerPage>200</EntriesPerPage>
      <PageNumber>${page}</PageNumber>
    </Pagination>
  </ActiveList>
  <DetailLevel>ReturnAll</DetailLevel>`;

    const { ack, rawXml } = await callTradingApi('GetMyeBaySelling', inner);
    if (ack !== 'Success' && ack !== 'Warning') break;

    const activeSection = (rawXml.match(/<ActiveList>[\s\S]*?<\/ActiveList>/) || [''])[0];
    if (page === 1) {
      totalPages = parseInt((activeSection.match(/<TotalNumberOfPages>(.*?)<\/TotalNumberOfPages>/) || [])[1] || '1', 10);
      totalStoreActive = parseInt((activeSection.match(/<TotalNumberOfEntries>(.*?)<\/TotalNumberOfEntries>/) || [])[1] || '0', 10);
    }

    const itemBlocks = activeSection.match(/<Item>[\s\S]*?<\/Item>/g) || [];
    for (const b of itemBlocks) {
      const sku = (b.match(/<SKU>(.*?)<\/SKU>/) || [])[1] || '';
      if (!/^TCG-(?:KANNEM-)?(?:SGL|SET|LOT)-/.test(sku)) continue; // STRICT RULE: Never touch personal or RV items!
      const status = (b.match(/<ListingStatus>(.*?)<\/ListingStatus>/) || [])[1] || 'Active';
      if (status !== 'Active') continue;
      const itemId = (b.match(/<ItemID>(.*?)<\/ItemID>/) || [])[1] || '';
      const title = (b.match(/<Title>([\s\S]*?)<\/Title>/) || [])[1] || '';
      const price = parseFloat((b.match(/<CurrentPrice[^>]*>(.*?)<\/CurrentPrice>/) || [])[1] || '0');
      const qty = parseInt((b.match(/<QuantityAvailable>(.*?)<\/QuantityAvailable>/) || b.match(/<Quantity>(.*?)<\/Quantity>/) || [])[1] || '1', 10);
      managed.push({
        itemId,
        sku,
        title,
        price,
        quantityAvailable: qty,
        viewUrl: `https://www.ebay.com/itm/${itemId}`
      });
    }
    page++;
  }

  return {
    totalStoreActive: totalStoreActive || managed.length,
    managedTcgListings: managed
  };
}

/**
 * End a managed TCG listing (Hard-guarded by SKU prefix "TCG-KANNEM-")
 */
async function endManagedTcgListing(itemId, sku) {
  if (!sku || !/^TCG-(?:KANNEM-)?(?:SGL|SET|LOT)-/.test(String(sku))) {
    throw new Error(`SAFETY BLOCK: Refusing to end ItemID ${itemId} because SKU "${sku}" does not carry a managed TCG- prefix.`);
  }
  const inner = `  <ItemID>${escapeXml(itemId)}</ItemID>
  <EndingReason>NotAvailable</EndingReason>`;
  const { ack, errors } = await callTradingApi('EndFixedPriceItem', inner);
  const hardErrors = errors.filter(e => e.severity === 'Error');
  if ((ack !== 'Success' && ack !== 'Warning') || hardErrors.length > 0) {
    throw new Error(`Failed ending ${itemId}: ${hardErrors.map(e => e.longMessage).join(' | ')}`);
  }
  return { ended: true, itemId };
}

module.exports = {
  getSellerHealth,
  uploadBufferToEbayEps,
  buildItemXml,
  verifyListingDryRun,
  publishListingLive,
  getManagedActiveTcgListings,
  endManagedTcgListing
};
