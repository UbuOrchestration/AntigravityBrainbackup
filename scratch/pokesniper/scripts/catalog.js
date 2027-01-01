/**
 * PokéSniper Catalog:
 * - 6 Official Sealed Box / Pack Formats with Tier Priority & MSRP
 * - All 23 Modern Scarlet & Violet + 2026 Mega Evolution Sets across S / A / B / C Desirability Tiers
 * - Cross-Marketplace 1-Click Snipe Hunt Link Builder (eBay BIN/Offer, eBay Auctions, Poshmark, Depop, Mercari, TCGplayer)
 */

const SEALED_FORMATS = [
  {
    id: 'PC_ETB',
    tier: 'S',
    name: 'Pokémon Center Exclusive ETB',
    shortName: 'PC Exclusive ETB',
    msrp: 59.99,
    msrpDisplay: '$59.99 (11 pks)',
    packs: 11,
    msrpPerPack: 5.45,
    whySnipe: 'Stamped promo + limited PC print run; highest sealed multiplier',
    mainlineOnly: false,
    minAuthenticFloor: 42.00
  },
  {
    id: 'BOOSTER_BOX',
    tier: 'S',
    name: 'Booster Display Box (36-Pack)',
    shortName: 'Booster Box (36pk)',
    msrp: 161.64,
    msrpDisplay: '$161.64 (36 pks)',
    packs: 36,
    msrpPerPack: 4.49,
    whySnipe: '$4.49/pk floor + #1 liquid sealed hold for mainline sets',
    mainlineOnly: true, // Special sets NEVER have authentic English 36-pack Booster Boxes
    minAuthenticFloor: 78.00
  },
  {
    id: 'BOOSTER_BUNDLE',
    tier: 'A',
    name: 'Booster Bundle (6-Pack)',
    shortName: 'Booster Bundle (6pk)',
    msrp: 26.94,
    msrpDisplay: '$26.94 (6 pks)',
    packs: 6,
    msrpPerPack: 4.49,
    whySnipe: 'Pure $4.49/pk efficiency; #1 pack format for Special Sets',
    mainlineOnly: false,
    minAuthenticFloor: 15.00
  },
  {
    id: 'UPC_SPC',
    tier: 'A',
    name: 'Ultra / Super-Premium Collection',
    shortName: 'UPC / SPC (16pk)',
    msrp: 119.99,
    msrpDisplay: '$119.99 (16 pks)',
    packs: 16,
    msrpPerPack: 7.50,
    whySnipe: 'Exclusive etched promos, playmat & display centerpiece',
    mainlineOnly: false,
    minAuthenticFloor: 58.00
  },
  {
    id: 'STANDARD_ETB',
    tier: 'B',
    name: 'Standard Elite Trainer Box (ETB)',
    shortName: 'Standard ETB (9pk)',
    msrp: 49.99,
    msrpDisplay: '$49.99 (9 pks)',
    packs: 9,
    msrpPerPack: 5.55,
    whySnipe: 'Most frequently underpriced by casual Poshmark & Depop closets',
    mainlineOnly: false,
    minAuthenticFloor: 22.00
  },
  {
    id: 'COLLECTION_BOX',
    tier: 'C',
    name: 'Collection / Special Box',
    shortName: 'Collection Box (4–6pk)',
    msrp: 29.99,
    msrpDisplay: '$29.99 (4–6 pks)',
    packs: 5,
    msrpPerPack: 6.00,
    whySnipe: 'Best sniped only below ~$22 landed',
    mainlineOnly: false,
    minAuthenticFloor: 12.00
  }
];

const SET_TIER_META = {
  S: {
    tier: 'S',
    label: 'S-Tier · Grail & Must-Snipe',
    subtitle: 'Flagship special sets & $500–$3,900+ headliner chases — instant buy/offer near MSRP',
    targetRule: 'Buy immediately at/below MSRP or ≥12% under live sealed market'
  },
  A: {
    tier: 'A',
    label: 'A-Tier · High-Demand Chases',
    subtitle: 'Strong $200–$360 SIR headliners & proven collector liquidity',
    targetRule: 'Snipe ≥10% below sealed market or sub-MSRP via Best Offer'
  },
  B: {
    tier: 'B',
    label: 'B-Tier · Solid Modern Targets',
    subtitle: 'Healthy $115–$220 chases & most realistic sub-MSRP Booster Box snipes',
    targetRule: 'Snipe below MSRP ($115–$145 Booster Boxes / <$42 ETBs)'
  },
  C: {
    tier: 'C',
    label: 'C-Tier · Under-MSRP Rippers',
    subtitle: 'Target only when landed cost is 10%–20% below MSRP',
    targetRule: 'Strict sub-MSRP discipline: ≥12%–20% below official MSRP only'
  }
};

/**
 * All 23 Modern Sets (Scarlet & Violet #SV01-#SV10.5 + 2026 Mega Evolution #ME01-#ME06 & #ME30)
 * marketEst represents current secondary-market English factory-sealed single-unit baseline (USD)
 * so we can evaluate both % vs MSRP and % vs real secondary market value.
 */
const MODERN_SETS = [
  // ==================== S-TIER (5 SETS) ====================
  {
    code: 'SV03.5',
    name: 'Pokémon 151',
    searchAlias: 'Pokemon 151',
    era: 'Scarlet & Violet',
    releaseYear: 2023,
    tier: 'S',
    isSpecialSet: true,
    headliner: 'Charizard ex SIR #199 ($245+) · Gen-1 Kanto Full Set',
    aliases: ['pokemon 151', 'scarlet & violet 151', 'scarlet and violet 151', 'sv 151', 'sv3.5', 'sv03.5'],
    japaneseTrapTerms: ['sv2a', 'japanese 151', 'korean 151', 'chinese 151'],
    marketEst: {
      PC_ETB: 310.00,
      BOOSTER_BUNDLE: 62.00,
      UPC_SPC: 255.00,
      STANDARD_ETB: 135.00,
      COLLECTION_BOX: 46.00
    }
  },
  {
    code: 'SV08.5',
    name: 'Prismatic Evolutions',
    searchAlias: 'Prismatic Evolutions',
    era: 'Scarlet & Violet',
    releaseYear: 2025,
    tier: 'S',
    isSpecialSet: true,
    headliner: 'Umbreon ex SIR #161 "Sunbreon" ($1,450+) · God Packs',
    aliases: ['prismatic evolutions', 'sv8.5', 'sv08.5'],
    japaneseTrapTerms: ['terastal festival', 'sv8a'],
    marketEst: {
      PC_ETB: 285.00,
      BOOSTER_BUNDLE: 64.00,
      UPC_SPC: 235.00,
      STANDARD_ETB: 118.00,
      COLLECTION_BOX: 45.00
    }
  },
  {
    code: 'ME30',
    name: '30th Celebration',
    searchAlias: 'Pokemon 30th Celebration',
    era: 'Mega Evolution',
    releaseYear: 2026,
    tier: 'S',
    isSpecialSet: true,
    headliner: 'Mewtwo & Mew 30th Classic Collection Grail ($850+)',
    aliases: ['30th celebration', '30th anniversary', '30th anniversay', 'celebrations 30th', 'me30'],
    japaneseTrapTerms: ['japanese 30th'],
    marketEst: {
      PC_ETB: 195.00,
      BOOSTER_BUNDLE: 52.00,
      UPC_SPC: 210.00,
      STANDARD_ETB: 92.00,
      COLLECTION_BOX: 42.00
    }
  },
  {
    code: 'ME02.5',
    name: 'Ascended Heroes',
    searchAlias: 'Ascended Heroes',
    era: 'Mega Evolution',
    releaseYear: 2026,
    tier: 'S',
    isSpecialSet: true,
    headliner: 'Mega Dragonite ex & Mega Charizard Y ex SIR ($580+)',
    aliases: ['ascended heroes', 'ascended heros', "ascended hero's", 'ascended hero’s', 'me02.5', 'me2.5'],
    japaneseTrapTerms: ['mega dream ex'],
    marketEst: {
      PC_ETB: 175.00,
      BOOSTER_BUNDLE: 48.00,
      UPC_SPC: 185.00,
      STANDARD_ETB: 84.00,
      COLLECTION_BOX: 38.00
    }
  },
  {
    code: 'ME02',
    name: 'Phantasmal Flames',
    searchAlias: 'Phantasmal Flames',
    era: 'Mega Evolution',
    releaseYear: 2026,
    tier: 'S',
    isSpecialSet: false,
    headliner: 'Mega Charizard X ex SIR & Mega Gengar ex SIR ($690+)',
    aliases: ['phantasmal flames', 'me02', 'me2'],
    japaneseTrapTerms: [],
    marketEst: {
      PC_ETB: 165.00,
      BOOSTER_BOX: 235.00,
      BOOSTER_BUNDLE: 42.00,
      UPC_SPC: 160.00,
      STANDARD_ETB: 72.00,
      COLLECTION_BOX: 34.00
    }
  },

  // ==================== A-TIER (7 SETS) ====================
  {
    code: 'ME06',
    name: 'Delta Reign',
    searchAlias: 'Delta Reign',
    era: 'Mega Evolution',
    releaseYear: 2026,
    tier: 'A',
    isSpecialSet: false,
    headliner: 'Mega Rayquaza ex SIR ($345+)',
    aliases: ['delta reign', 'me06', 'me6'],
    japaneseTrapTerms: ['storm emeralda'],
    marketEst: {
      PC_ETB: 185.00,
      BOOSTER_BOX: 198.00,
      BOOSTER_BUNDLE: 44.00,
      STANDARD_ETB: 72.00,
      COLLECTION_BOX: 32.00
    }
  },
  {
    code: 'SV10',
    name: 'Destined Rivals',
    searchAlias: 'Destined Rivals',
    era: 'Scarlet & Violet',
    releaseYear: 2025,
    tier: 'A',
    isSpecialSet: false,
    headliner: "Team Rocket's Mewtwo ex & Cynthia's Garchomp ex SIR ($320+)",
    aliases: ['destined rivals', 'sv10'],
    japaneseTrapTerms: ['glory of team rocket', 'heat wave arena', 'sv9a', 'sv10'],
    marketEst: {
      PC_ETB: 165.00,
      BOOSTER_BOX: 215.00,
      BOOSTER_BUNDLE: 38.00,
      STANDARD_ETB: 66.00,
      COLLECTION_BOX: 33.00
    }
  },
  {
    code: 'SV08',
    name: 'Surging Sparks',
    searchAlias: 'Surging Sparks',
    era: 'Scarlet & Violet',
    releaseYear: 2024,
    tier: 'A',
    isSpecialSet: false,
    headliner: 'Pikachu ex SIR #238 ($355+) & Latias ex SIR',
    aliases: ['surging sparks', 'sv08', 'sv8'],
    japaneseTrapTerms: ['super electric breaker', 'paradise dragona', 'sv7a'],
    marketEst: {
      PC_ETB: 170.00,
      BOOSTER_BOX: 225.00,
      BOOSTER_BUNDLE: 40.00,
      STANDARD_ETB: 68.00,
      COLLECTION_BOX: 33.00
    }
  },
  {
    code: 'SV10.5',
    name: 'Black Bolt & White Flare',
    searchAlias: 'Black Bolt White Flare',
    era: 'Scarlet & Violet',
    releaseYear: 2025,
    tier: 'A',
    isSpecialSet: true,
    headliner: 'Zekrom ex & Reshiram ex Monochrome / SIR ($280+)',
    aliases: ['black bolt', 'white flare', 'sv10.5'],
    japaneseTrapTerms: ['sv11b', 'sv11w'],
    marketEst: {
      PC_ETB: 210.00,
      BOOSTER_BUNDLE: 86.00,
      UPC_SPC: 175.00,
      STANDARD_ETB: 165.00,
      COLLECTION_BOX: 55.00
    }
  },
  {
    code: 'SV04.5',
    name: 'Paldean Fates',
    searchAlias: 'Paldean Fates',
    era: 'Scarlet & Violet',
    releaseYear: 2024,
    tier: 'A',
    isSpecialSet: true,
    headliner: 'Bubble Mew ex SIR #232 ($330+) & Shiny Charizard ex SIR',
    aliases: ['paldean fates', 'sv04.5', 'sv4.5'],
    japaneseTrapTerms: ['shiny treasure ex', 'sv4a'],
    marketEst: {
      PC_ETB: 190.00,
      BOOSTER_BUNDLE: 52.00,
      STANDARD_ETB: 88.00,
      COLLECTION_BOX: 40.00
    }
  },
  {
    code: 'SV06',
    name: 'Twilight Masquerade',
    searchAlias: 'Twilight Masquerade',
    era: 'Scarlet & Violet',
    releaseYear: 2024,
    tier: 'A',
    isSpecialSet: false,
    headliner: 'Greninja ex SIR #214 ($315+) & Carmine SIR',
    aliases: ['twilight masquerade', 'sv06', 'sv6'],
    japaneseTrapTerms: ['mask of change', 'crimson haze', 'sv5a'],
    marketEst: {
      PC_ETB: 145.00,
      BOOSTER_BOX: 205.00,
      BOOSTER_BUNDLE: 37.00,
      STANDARD_ETB: 62.00,
      COLLECTION_BOX: 31.00
    }
  },
  {
    code: 'ME01',
    name: 'Mega Evolution',
    searchAlias: 'Pokemon Mega Evolution Base',
    era: 'Mega Evolution',
    releaseYear: 2025,
    tier: 'A',
    isSpecialSet: false,
    headliner: 'Mega Lucario ex & Mega Gardevoir ex SIR ($245+)',
    aliases: ['mega evolution base', 'mega evolution etb', 'mega evolution booster', 'mega evolution mega lucario', 'mega evolution mega gardevoir', 'me01', 'me1'],
    japaneseTrapTerms: ['mega brave', 'mega symphonia'],
    marketEst: {
      PC_ETB: 135.00,
      BOOSTER_BOX: 185.00,
      BOOSTER_BUNDLE: 33.00,
      STANDARD_ETB: 56.00,
      COLLECTION_BOX: 29.99
    }
  },

  // ==================== B-TIER (4 SETS) ====================
  {
    code: 'ME05',
    name: 'Pitch Black',
    searchAlias: 'Pitch Black',
    era: 'Mega Evolution',
    releaseYear: 2026,
    tier: 'B',
    isSpecialSet: false,
    headliner: 'Mega Darkrai ex SIR ($210+) & Mega Zeraora ex',
    aliases: ['pitch black', 'me05', 'me5'],
    japaneseTrapTerms: [],
    marketEst: {
      PC_ETB: 110.00,
      BOOSTER_BOX: 156.00,
      BOOSTER_BUNDLE: 27.50,
      STANDARD_ETB: 49.99,
      COLLECTION_BOX: 27.00
    }
  },
  {
    code: 'ME04',
    name: 'Chaos Rising',
    searchAlias: 'Chaos Rising',
    era: 'Mega Evolution',
    releaseYear: 2026,
    tier: 'B',
    isSpecialSet: false,
    headliner: 'Mega Greninja ex SIR ($220+) & Mega Floette ex',
    aliases: ['chaos rising', 'me04', 'me4'],
    japaneseTrapTerms: ['ninja spinner'],
    marketEst: {
      PC_ETB: 155.00,
      BOOSTER_BOX: 195.00,
      BOOSTER_BUNDLE: 42.00,
      STANDARD_ETB: 68.00,
      COLLECTION_BOX: 29.00
    }
  },
  {
    code: 'SV09',
    name: 'Journey Together',
    searchAlias: 'Journey Together',
    era: 'Scarlet & Violet',
    releaseYear: 2025,
    tier: 'B',
    isSpecialSet: false,
    headliner: "Lillie's Clefairy ex SIR ($185+) & N's Zoroark ex",
    aliases: ['journey together', 'sv09', 'sv9'],
    japaneseTrapTerms: ['battle partners'],
    marketEst: {
      PC_ETB: 125.00,
      BOOSTER_BOX: 168.00,
      BOOSTER_BUNDLE: 30.00,
      STANDARD_ETB: 52.00,
      COLLECTION_BOX: 28.00
    }
  },
  {
    code: 'SV02',
    name: 'Paldea Evolved',
    searchAlias: 'Paldea Evolved',
    era: 'Scarlet & Violet',
    releaseYear: 2023,
    tier: 'B',
    isSpecialSet: false,
    headliner: 'Magikarp IR #203 ($195+) & Iono SIR',
    aliases: ['paldea evolved', 'sv02', 'sv2'],
    japaneseTrapTerms: ['clay burst', 'snow hazard', 'triplet beat'],
    marketEst: {
      PC_ETB: 145.00,
      BOOSTER_BOX: 192.00,
      BOOSTER_BUNDLE: 35.00,
      STANDARD_ETB: 58.00,
      COLLECTION_BOX: 30.00
    }
  },

  // ==================== C-TIER (7 SETS) ====================
  {
    code: 'ME03',
    name: 'Perfect Order',
    searchAlias: 'Perfect Order',
    era: 'Mega Evolution',
    releaseYear: 2026,
    tier: 'C',
    isSpecialSet: false,
    headliner: 'Mega Zygarde ex SIR ($125+)',
    aliases: ['perfect order', 'me03', 'me3'],
    japaneseTrapTerms: [],
    marketEst: {
      PC_ETB: 95.00,
      BOOSTER_BOX: 142.00,
      BOOSTER_BUNDLE: 25.99,
      STANDARD_ETB: 45.00,
      COLLECTION_BOX: 25.00
    }
  },
  {
    code: 'SV05',
    name: 'Temporal Forces',
    searchAlias: 'Temporal Forces',
    era: 'Scarlet & Violet',
    releaseYear: 2024,
    tier: 'C',
    isSpecialSet: false,
    headliner: 'Raging Bolt ex & Iron Crown ex SIR ($115+)',
    aliases: ['temporal forces', 'sv05', 'sv5'],
    japaneseTrapTerms: ['wild force', 'cyber judge'],
    marketEst: {
      PC_ETB: 110.00,
      BOOSTER_BOX: 155.00,
      BOOSTER_BUNDLE: 27.00,
      STANDARD_ETB: 48.00,
      COLLECTION_BOX: 26.00
    }
  },
  {
    code: 'SV07',
    name: 'Stellar Crown',
    searchAlias: 'Stellar Crown',
    era: 'Scarlet & Violet',
    releaseYear: 2024,
    tier: 'C',
    isSpecialSet: false,
    headliner: 'Terapagos ex SIR & Squirtle / Bulbasaur IR ($120+)',
    aliases: ['stellar crown', 'sv07', 'sv7'],
    japaneseTrapTerms: ['stellar miracle'],
    marketEst: {
      PC_ETB: 105.00,
      BOOSTER_BOX: 148.00,
      BOOSTER_BUNDLE: 26.50,
      UPC_SPC: 112.00,
      STANDARD_ETB: 46.00,
      COLLECTION_BOX: 25.00
    }
  },
  {
    code: 'SV04',
    name: 'Paradox Rift',
    searchAlias: 'Paradox Rift',
    era: 'Scarlet & Violet',
    releaseYear: 2023,
    tier: 'C',
    isSpecialSet: false,
    headliner: 'Roaring Moon ex SIR & Groudon IR ($110+)',
    aliases: ['paradox rift', 'sv04', 'sv4'],
    japaneseTrapTerms: ['ancient roar', 'future flash', 'raging surf'],
    marketEst: {
      PC_ETB: 105.00,
      BOOSTER_BOX: 146.00,
      BOOSTER_BUNDLE: 26.50,
      STANDARD_ETB: 46.00,
      COLLECTION_BOX: 25.00
    }
  },
  {
    code: 'SV06.5',
    name: 'Shrouded Fable',
    searchAlias: 'Shrouded Fable',
    era: 'Scarlet & Violet',
    releaseYear: 2024,
    tier: 'C',
    isSpecialSet: true,
    headliner: 'Fezandipiti ex & Cassiopeia SIR ($85+)',
    aliases: ['shrouded fable', 'sv06.5', 'sv6.5'],
    japaneseTrapTerms: ['night wanderer', 'sv6a'],
    marketEst: {
      PC_ETB: 88.00,
      BOOSTER_BUNDLE: 24.50,
      STANDARD_ETB: 42.00,
      COLLECTION_BOX: 24.00
    }
  },
  {
    code: 'SV03',
    name: 'Obsidian Flames',
    searchAlias: 'Obsidian Flames',
    era: 'Scarlet & Violet',
    releaseYear: 2023,
    tier: 'C',
    isSpecialSet: false,
    headliner: 'Charizard ex SIR #223 ($95+)',
    aliases: ['obsidian flames', 'sv03', 'sv3'],
    japaneseTrapTerms: ['ruler of the black flame'],
    marketEst: {
      PC_ETB: 120.00,
      BOOSTER_BOX: 155.00,
      BOOSTER_BUNDLE: 27.50,
      STANDARD_ETB: 49.00,
      COLLECTION_BOX: 26.00
    }
  },
  {
    code: 'SV01',
    name: 'Scarlet & Violet Base',
    searchAlias: 'Scarlet Violet Base',
    era: 'Scarlet & Violet',
    releaseYear: 2023,
    tier: 'C',
    isSpecialSet: false,
    headliner: 'Gardevoir ex & Miriam SIR ($80+)',
    aliases: ['scarlet & violet base', 'scarlet and violet base', 'sv01', 'sv1 base'],
    japaneseTrapTerms: ['violet ex', 'scarlet ex'],
    marketEst: {
      PC_ETB: 100.00,
      BOOSTER_BOX: 140.00,
      BOOSTER_BUNDLE: 25.00,
      STANDARD_ETB: 44.00,
      COLLECTION_BOX: 24.00
    }
  }
];

function getFormatById(formatId) {
  return SEALED_FORMATS.find(f => f.id === formatId) || null;
}

function getSetByCode(code) {
  const norm = String(code || '').trim().toUpperCase();
  return MODERN_SETS.find(s => s.code.toUpperCase() === norm) || null;
}

/**
 * Generates 1-Click Direct Marketplace Snipe Links for any Set (+ optional Format)
 * Pre-filters out empty/open/japanese junk in search strings where supported.
 */
function buildHuntLinks(setObj, formatObj = null) {
  const setTerm = setObj ? setObj.searchAlias : 'Pokemon Sealed';
  let fmtTerm = 'Sealed';
  if (formatObj) {
    if (formatObj.id === 'PC_ETB') fmtTerm = 'Pokemon Center Elite Trainer Box';
    else if (formatObj.id === 'BOOSTER_BOX') fmtTerm = 'Booster Box 36';
    else if (formatObj.id === 'BOOSTER_BUNDLE') fmtTerm = 'Booster Bundle';
    else if (formatObj.id === 'UPC_SPC') fmtTerm = 'Ultra Premium Collection';
    else if (formatObj.id === 'STANDARD_ETB') fmtTerm = 'Elite Trainer Box';
    else if (formatObj.id === 'COLLECTION_BOX') fmtTerm = 'Collection Box';
  } else if (setObj) {
    fmtTerm = setObj.isSpecialSet ? 'Elite Trainer Box Booster Bundle' : 'Booster Box Elite Trainer Box';
  }

  const ebayCleanQuery = `Pokemon ${setTerm} ${fmtTerm} -empty -"no packs" -opened -japanese -korean -case`;
  const simpleQuery = `Pokemon ${setTerm} ${formatObj ? fmtTerm : 'ETB Sealed'}`;

  return {
    ebayNewlyListed: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(ebayCleanQuery)}&_sacat=2536&LH_BIN=1&_sop=10&LH_PrefLoc=1`,
    ebayBestOffer: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(ebayCleanQuery)}&_sacat=2536&LH_BO=1&_sop=15&LH_PrefLoc=1`,
    ebayAuctionsEnding: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(ebayCleanQuery)}&_sacat=2536&LH_Auction=1&_sop=1&LH_PrefLoc=1`,
    poshmarkJustIn: `https://poshmark.com/search?query=${encodeURIComponent(simpleQuery)}&sort_by=added_desc&availability=available`,
    depopNewlyListed: `https://www.depop.com/search/?q=${encodeURIComponent(simpleQuery)}&sort=newlyListed`,
    mercariSealed: `https://www.mercari.com/search/?keyword=${encodeURIComponent(simpleQuery)}&itemStatuses=1&sortBy=2`,
    tcgplayerSealed: `https://www.tcgplayer.com/search/pokemon/product?productLineName=pokemon&q=${encodeURIComponent(setObj ? setObj.name : 'Pokemon')}&view=grid&ProductTypeName=Sealed+Products`
  };
}

module.exports = {
  SEALED_FORMATS,
  SET_TIER_META,
  MODERN_SETS,
  getFormatById,
  getSetByCode,
  buildHuntLinks
};
