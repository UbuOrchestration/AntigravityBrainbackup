/**
 * Vintage Pokémon TCG Set Resolver & Phone-Gemini List Parser
 * Handles structured pipe/CSV lists from Gemini mobile AND Pokédex shorthand lines.
 */

const VINTAGE_SETS = [
  // WotC Era (1999 - 2003)
  { name: 'Base Set', total: 102, year: 1999, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['base set', 'base 1999', '1999 base', 'shadowless', 'bs1'] },
  { name: 'Jungle', total: 64, year: 1999, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['jungle'] },
  { name: 'Fossil', total: 62, year: 1999, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['fossil'] },
  { name: 'Base Set 2', total: 130, year: 2000, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['base set 2', 'base 2', 'bs2'] },
  { name: 'Team Rocket', total: 82, year: 2000, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['team rocket', 'rocket 2000'] },
  { name: 'Gym Heroes', total: 132, year: 2000, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['gym heroes'] },
  { name: 'Gym Challenge', total: 132, year: 2000, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['gym challenge'] },
  { name: 'Neo Genesis', total: 111, year: 2000, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['neo genesis'] },
  { name: 'Neo Discovery', total: 75, year: 2001, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['neo discovery'] },
  { name: 'Neo Revelation', total: 64, year: 2001, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['neo revelation'] },
  { name: 'Neo Destiny', total: 105, year: 2002, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['neo destiny'] },
  { name: 'Legendary Collection', total: 110, year: 2002, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['legendary collection', 'lc'] },
  { name: 'Southern Islands', total: 18, year: 2001, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['southern islands'] },
  { name: 'WotC Black Star Promos', total: 53, year: 1999, era: 'WotC', manufacturer: 'Wizards of the Coast', aliases: ['wotc promo', 'black star promo', 'wizards promo'] },
  { name: 'Expedition Base Set', total: 165, year: 2002, era: 'WotC e-Card', manufacturer: 'Wizards of the Coast', aliases: ['expedition', 'expedition base'] },
  { name: 'Aquapolis', total: 147, year: 2003, era: 'WotC e-Card', manufacturer: 'Wizards of the Coast', aliases: ['aquapolis'] },
  { name: 'Skyridge', total: 144, year: 2003, era: 'WotC e-Card', manufacturer: 'Wizards of the Coast', aliases: ['skyridge'] },

  // EX Era (2003 - 2007)
  { name: 'EX Ruby & Sapphire', total: 109, year: 2003, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['ruby & sapphire', 'ruby and sapphire', 'ex ruby', 'rs'] },
  { name: 'EX Sandstorm', total: 100, year: 2003, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['sandstorm', 'ex sandstorm'] },
  { name: 'EX Dragon', total: 97, year: 2003, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['ex dragon'] },
  { name: 'EX Team Magma vs Team Aqua', total: 95, year: 2004, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['team magma vs team aqua', 'magma vs aqua', 'tmta'] },
  { name: 'EX Hidden Legends', total: 101, year: 2004, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['hidden legends', 'ex hidden legends'] },
  { name: 'EX FireRed & LeafGreen', total: 112, year: 2004, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['firered & leafgreen', 'firered and leafgreen', 'frlg', 'fire red', 'leaf green'] },
  { name: 'EX Team Rocket Returns', total: 109, year: 2004, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['team rocket returns', 'trr'] },
  { name: 'EX Deoxys', total: 107, year: 2005, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['deoxys', 'ex deoxys'] },
  { name: 'EX Emerald', total: 106, year: 2005, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['emerald', 'ex emerald'] },
  { name: 'EX Unseen Forces', total: 115, year: 2005, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['unseen forces', 'ex unseen forces'] },
  { name: 'EX Delta Species', total: 113, year: 2005, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['delta species', 'ex delta species'] },
  { name: 'EX Legend Maker', total: 92, year: 2006, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['legend maker', 'ex legend maker'] },
  { name: 'EX Holon Phantoms', total: 110, year: 2006, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['holon phantoms', 'ex holon phantoms'] },
  { name: 'EX Crystal Guardians', total: 100, year: 2006, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['crystal guardians', 'ex crystal guardians'] },
  { name: 'EX Dragon Frontiers', total: 101, year: 2006, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['dragon frontiers', 'ex dragon frontiers'] },
  { name: 'EX Power Keepers', total: 108, year: 2007, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['power keepers', 'ex power keepers'] },
  { name: 'POP Series', total: 17, year: 2004, era: 'EX Era', manufacturer: 'Nintendo', aliases: ['pop series'] },

  // Diamond & Pearl / Platinum / HGSS Vintage (2007 - 2010)
  { name: 'Diamond & Pearl', total: 130, year: 2007, era: 'DP Era', manufacturer: 'Nintendo', aliases: ['diamond & pearl', 'diamond and pearl', 'dp base'] },
  { name: 'Mysterious Treasures', total: 123, year: 2007, era: 'DP Era', manufacturer: 'Nintendo', aliases: ['mysterious treasures'] },
  { name: 'Secret Wonders', total: 132, year: 2007, era: 'DP Era', manufacturer: 'Nintendo', aliases: ['secret wonders'] },
  { name: 'Great Encounters', total: 106, year: 2008, era: 'DP Era', manufacturer: 'Nintendo', aliases: ['great encounters'] },
  { name: 'Majestic Dawn', total: 100, year: 2008, era: 'DP Era', manufacturer: 'Nintendo', aliases: ['majestic dawn'] },
  { name: 'Legends Awakened', total: 146, year: 2008, era: 'DP Era', manufacturer: 'Nintendo', aliases: ['legends awakened'] },
  { name: 'Stormfront', total: 100, year: 2008, era: 'DP Era', manufacturer: 'Nintendo', aliases: ['stormfront'] },
  { name: 'Platinum', total: 127, year: 2009, era: 'Platinum Era', manufacturer: 'The Pokémon Company', aliases: ['platinum base'] },
  { name: 'Rising Rivals', total: 111, year: 2009, era: 'Platinum Era', manufacturer: 'The Pokémon Company', aliases: ['rising rivals'] },
  { name: 'Supreme Victors', total: 147, year: 2009, era: 'Platinum Era', manufacturer: 'The Pokémon Company', aliases: ['supreme victors'] },
  { name: 'Arceus', total: 99, year: 2009, era: 'Platinum Era', manufacturer: 'The Pokémon Company', aliases: ['arceus'] },
  { name: 'HeartGold & SoulSilver', total: 123, year: 2010, era: 'HGSS Era', manufacturer: 'The Pokémon Company', aliases: ['heartgold & soulsilver', 'heartgold', 'soulsilver', 'hgss'] },
  { name: 'Unleashed', total: 95, year: 2010, era: 'HGSS Era', manufacturer: 'The Pokémon Company', aliases: ['unleashed'] },
  { name: 'Undaunted', total: 90, year: 2010, era: 'HGSS Era', manufacturer: 'The Pokémon Company', aliases: ['undaunted'] },
  { name: 'Triumphant', total: 102, year: 2010, era: 'HGSS Era', manufacturer: 'The Pokémon Company', aliases: ['triumphant'] }
];

// Official eBay Category 183454 Ungraded (4000) Condition Descriptor 40001 mapping
const CONDITION_MAP = {
  NM: { code: 'NM', label: 'Near Mint', ebayConditionId: '4000', descriptorId: '40001', descriptorValueId: '400010', descriptorLabel: 'Near mint or better', multiplier: 1.00 },
  'NM/LP': { code: 'NM/LP', label: 'Near Mint to Lightly Played', ebayConditionId: '4000', descriptorId: '40001', descriptorValueId: '400010', descriptorLabel: 'Near mint or better', multiplier: 0.95 },
  LP: { code: 'LP', label: 'Lightly Played', ebayConditionId: '4000', descriptorId: '40001', descriptorValueId: '400015', descriptorLabel: 'Lightly played (Excellent)', multiplier: 0.85 },
  MP: { code: 'MP', label: 'Moderately Played', ebayConditionId: '4000', descriptorId: '40001', descriptorValueId: '400016', descriptorLabel: 'Moderately played (Very good)', multiplier: 0.68 },
  HP: { code: 'HP', label: 'Heavily Played', ebayConditionId: '4000', descriptorId: '40001', descriptorValueId: '400017', descriptorLabel: 'Heavily played (Poor)', multiplier: 0.48 },
  DMG: { code: 'DMG', label: 'Damaged', ebayConditionId: '4000', descriptorId: '40001', descriptorValueId: '400017', descriptorLabel: 'Heavily played (Poor)', multiplier: 0.32 }
};

function normalizeCondition(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return CONDITION_MAP['NM/LP'];
  if (/^(NM\/LP|LP\/NM|NM-LP|LP-NM)\b/.test(s)) return CONDITION_MAP['NM/LP'];
  if (/^(MP|VG|VERY\s*GOOD|MOD\s*PLAY|MODERATE\s*PLAY|MODERATELY\s*PLAYED|PL|PLAYED)\b/.test(s)) return CONDITION_MAP.MP;
  if (/^(NM|MINT|NEAR\s*MINT|NM-MT|NM\/M)\b|^M$/.test(s)) return CONDITION_MAP.NM;
  if (/^(LP|EX|EXC|EXCELLENT|LIGHT\s*PLAY|LIGHTLY\s*PLAYED|VLP)\b/.test(s)) return CONDITION_MAP.LP;
  if (/^(DMG|DAMAGED|CREASED|POOR|TORN)\b/.test(s)) return CONDITION_MAP.DMG;
  if (/^(HP|HEAVY\s*PLAY|HEAVILY\s*PLAYED)\b/.test(s)) return CONDITION_MAP.HP;
  return CONDITION_MAP['NM/LP'];
}

function normalizeEdition(raw) {
  const s = String(raw || '').toLowerCase();
  if (/1st\s*ed|first\s*ed/.test(s)) return '1st Edition';
  if (/shadowless/.test(s)) return 'Shadowless';
  return 'Unlimited';
}

function normalizeFinish(raw) {
  const s = String(raw || '').toLowerCase();
  if (/non[-\s]*holo|regular|normal/.test(s)) return 'Non-Holo';
  if (/rev(erse)?\s*holo|stamped/.test(s)) return 'Reverse Holo';
  if (/\bholo(foil)?\b/.test(s)) return 'Holo';
  return 'Non-Holo';
}

function normalizeRarity(raw) {
  const s = String(raw || '').toLowerCase();
  if (/\b(rare|r)\b/.test(s)) return 'Rare';
  if (/\b(uncommon|uc|u)\b/.test(s)) return 'Uncommon';
  if (/\b(common|c)\b/.test(s)) return 'Common';
  if (/\bpromo\b/.test(s)) return 'Promo';
  return '';
}

function findSetByHint(text) {
  const lower = String(text || '').toLowerCase();
  if (!lower) return null;
  // Sort longest alias first so "Base Set 2" matches before "Base Set" and "EX Team Rocket Returns" before "Team Rocket"
  const pairs = [];
  for (const set of VINTAGE_SETS) {
    pairs.push({ set, token: set.name.toLowerCase() });
    for (const alias of set.aliases) {
      pairs.push({ set, token: alias.toLowerCase() });
    }
  }
  pairs.sort((a, b) => b.token.length - a.token.length);
  for (const p of pairs) {
    const escaped = p.token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) {
      return p.set;
    }
  }
  return null;
}

function resolveSetInfo(cardNumber, textHint, stickySet, cardName = '') {
  // 1. Explicit set hint on this line
  const explicit = findSetByHint(textHint);
  if (explicit) {
    return { setInfo: explicit, ambiguousCandidates: [] };
  }

  // 2. Sticky set header if denominator matches (or no denominator)
  const denomMatch = String(cardNumber || '').match(/\/(\d{1,3})\b/);
  const denom = denomMatch ? Number(denomMatch[1]) : null;

  if (stickySet && (!denom || stickySet.total === denom)) {
    return { setInfo: stickySet, ambiguousCandidates: [] };
  }

  // 3. Name clues (e.g. "Dark ..." with /82 = Team Rocket, "Brock's / Misty's" with /132 = Gym Heroes, "Blaine's / Giovanni's / Sabrina's / Koga's" = Gym Challenge, "Team Magma's / Team Aqua's" = EX Team Magma vs Team Aqua)
  const nameLower = String(cardName || '').toLowerCase();
  if (denom === 132) {
    if (/\b(brock|misty|lt\.?\s*surge|erika)/i.test(nameLower)) {
      const gh = VINTAGE_SETS.find(s => s.name === 'Gym Heroes');
      return { setInfo: gh, ambiguousCandidates: [] };
    }
    if (/\b(blaine|giovanni|koga|sabrina)/i.test(nameLower)) {
      const gc = VINTAGE_SETS.find(s => s.name === 'Gym Challenge');
      return { setInfo: gc, ambiguousCandidates: [] };
    }
  }
  if (denom === 109 && /\bdark\s+/i.test(nameLower)) {
    const trr = VINTAGE_SETS.find(s => s.name === 'EX Team Rocket Returns');
    return { setInfo: trr, ambiguousCandidates: [] };
  }
  if (denom === 102 && !/triumphant/i.test(textHint || '')) {
    // 99% of vintage bulk /102 is 1999 Base Set
    const bs = VINTAGE_SETS.find(s => s.name === 'Base Set');
    return { setInfo: bs, ambiguousCandidates: ['Base Set', 'Triumphant'] };
  }
  if (denom === 130 && !/diamond/i.test(textHint || '')) {
    const bs2 = VINTAGE_SETS.find(s => s.name === 'Base Set 2');
    return { setInfo: bs2, ambiguousCandidates: ['Base Set 2', 'Diamond & Pearl'] };
  }

  if (denom) {
    const matches = VINTAGE_SETS.filter(s => s.total === denom);
    if (matches.length === 1) {
      return { setInfo: matches[0], ambiguousCandidates: [] };
    }
    if (matches.length > 1) {
      // Prefer WotC / EX Era first, mark ambiguousCandidates so live eBay comp auto-confirms exact set!
      return {
        setInfo: matches[0],
        ambiguousCandidates: matches.map(m => m.name)
      };
    }
  }

  if (stickySet) {
    return { setInfo: stickySet, ambiguousCandidates: [] };
  }

  return {
    setInfo: { name: 'Unknown Vintage Set', total: denom || null, year: null, era: 'Vintage', manufacturer: 'Nintendo / Wizards of the Coast' },
    ambiguousCandidates: []
  };
}

/**
 * Parse a multi-line text list pasted from Gemini on phone or typed manually.
 * Supports:
 *  - Pipe-delimited:  Charmander | 46/102 | Base Set | Unlimited | Non-Holo | Common | LP | 4
 *  - CSV / Tab:       Pikachu, 58/102, Base Set, LP, 3
 *  - Shorthand:       3x Squirtle 63/102 LP
 *                     Trainer - Bill 91/102 NM (5)
 *  - Set Headers:     === Jungle ===  or  Set: Fossil  or  [Base Set]
 */
function parseBulkBatchText(rawText, defaults = {}) {
  const defaultEdition = defaults.edition || 'Unlimited';
  const defaultFinish = defaults.finish || 'Non-Holo';
  const defaultCondition = defaults.condition || 'LP';

  const lines = String(rawText || '').split(/\r?\n/);
  const parsedCards = [];
  let stickySet = defaults.set ? findSetByHint(defaults.set) : null;

  for (let rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    // Strip markdown bullet prefixes or numbering ("1. ", "- ", "* ")
    line = line.replace(/^(?:[-*•]+|\d+[.)])\s*/, '').trim();
    if (!line) continue;

    // Skip markdown table header/separator rows if Gemini output a markdown table!
    if (/^\|?[\s:-]+\|[\s|:-]+$/.test(line)) continue;
    if (/card\s*name/i.test(line) && /(number|set|condition|qty)/i.test(line)) continue;

    // Check if line is a Set Section Header (e.g. "=== Base Set ===", "[Jungle]", "Set: Fossil", "## EX FireRed & LeafGreen")
    const headerClean = line.replace(/^[=#[\s:]+|[=#\]\s:]+$/g, '').replace(/^set\s*:\s*/i, '').trim();
    if (!/\d+\s*\/\s*\d+/.test(line) && !/\|/.test(line)) {
      const headerSet = findSetByHint(headerClean);
      if (headerSet && headerClean.length <= 40) {
        stickySet = headerSet;
        continue;
      }
    }

    // Mode 1: Pipe-delimited (or Markdown table row "| Name | 46/102 | Base Set | ... |")
    if (line.includes('|')) {
      const cols = line.replace(/^\|+|\|+$/g, '').split('|').map(c => c.trim());
      if (cols.length >= 2) {
        const entry = parseStructuredColumns(cols, stickySet, { defaultEdition, defaultFinish, defaultCondition });
        if (entry && entry.name) {
          parsedCards.push(entry);
          continue;
        }
      }
    }

    // Mode 2: Freeform / Pokédex shorthand line
    const entry = parseFreeformLine(line, stickySet, { defaultEdition, defaultFinish, defaultCondition });
    if (entry && entry.name) {
      parsedCards.push(entry);
    }
  }

  return parsedCards;
}

function parseStructuredColumns(cols, stickySet, defaults) {
  let name = cols[0] || '';
  let cardNumber = '';
  let setHint = '';
  let edition = defaults.defaultEdition;
  let finish = defaults.defaultFinish;
  let rarity = '';
  let conditionObj = normalizeCondition(defaults.defaultCondition);
  let quantity = 1;
  let explicitSalePrice = null;
  let explicitShipping = null;
  let notes = [];

  for (let i = 1; i < cols.length; i++) {
    const col = cols[i];
    if (!col) continue;

    const saleMatch = col.match(/^(?:sale|price)\s*\$?\s*:?\s*\$?\s*(\d+(?:\.\d{1,2})?)$/i);
    if (saleMatch) {
      explicitSalePrice = Number(saleMatch[1]);
      continue;
    }
    const shipMatch = col.match(/^shipping\s*\$?\s*:?\s*\$?\s*(\d+(?:\.\d{1,2})?)$/i);
    if (shipMatch) {
      explicitShipping = Number(shipMatch[1]);
      continue;
    }
    if (!cardNumber && /^\#?\s*(\d{1,3}\s*\/\s*\d{1,3}|[A-Z]*\d{1,3})$/i.test(col) && col.includes('/')) {
      cardNumber = col.replace(/^#/, '').replace(/\s+/g, '');
      continue;
    }
    if (/^(x?\s*\d{1,3}\s*x?|\d{1,3}\s*(?:qty|pcs|copies))$/i.test(col)) {
      const q = parseInt(col.replace(/[^\d]/g, ''), 10);
      if (q > 0 && q <= 999) {
        quantity = q;
        continue;
      }
    }
    if (/^(NM|M|MINT|NEAR\s*MINT|LP|EX|LIGHT\s*PLAY|LIGHTLY\s*PLAYED|MP|VG|MOD\s*PLAY|MODERATELY\s*PLAYED|HP|HEAVY\s*PLAY|HEAVILY\s*PLAYED|DMG|DAMAGED)$/i.test(col)) {
      conditionObj = normalizeCondition(col);
      continue;
    }
    if (/^(unlimited|1st\s*ed(?:ition)?|first\s*ed(?:ition)?|shadowless)$/i.test(col)) {
      edition = normalizeEdition(col);
      continue;
    }
    if (/^(non[-\s]*holo|regular|holo|holofoil|reverse\s*holo|rev\s*holo|stamped)$/i.test(col)) {
      finish = normalizeFinish(col);
      continue;
    }
    if (/^(common|uncommon|rare|promo|c|uc|u|r)$/i.test(col)) {
      rarity = normalizeRarity(col);
      continue;
    }
    if (!setHint && findSetByHint(col)) {
      setHint = col;
      continue;
    }
    if (!setHint && i === 2 && !/\d/.test(col)) {
      setHint = col;
      continue;
    }
    notes.push(col);
  }

  // Extract cardNumber from name if Gemini put "Charmander 46/102" in column 0
  if (!cardNumber) {
    const m = name.match(/\b(\d{1,3}\/\d{1,3})\b/);
    if (m) {
      cardNumber = m[1];
      name = name.replace(m[0], '').trim();
    }
  }

  name = cleanCardName(name);
  const { setInfo, ambiguousCandidates } = resolveSetInfo(cardNumber, setHint, stickySet, name);

  return {
    name,
    cardNumber,
    set: setHint && !findSetByHint(setHint) ? setHint : setInfo.name,
    year: setInfo.year,
    era: setInfo.era,
    manufacturer: setInfo.manufacturer,
    ambiguousSetCandidates: ambiguousCandidates,
    edition,
    finish,
    rarity,
    condition: conditionObj.code,
    conditionMeta: conditionObj,
    quantity,
    ...(explicitSalePrice !== null ? { recommendedPrice: explicitSalePrice, explicitSalePrice } : {}),
    ...(explicitShipping !== null ? { explicitShipping } : {}),
    notes: notes.join('; ')
  };
}

function parseFreeformLine(line, stickySet, defaults) {
  let working = line;
  let quantity = 1;

  // Leading quantity: "4x Charmander..." or "4 x Charmander..."
  const leadQty = working.match(/^(\d{1,3})\s*x\b\s*/i);
  if (leadQty) {
    quantity = parseInt(leadQty[1], 10);
    working = working.slice(leadQty[0].length);
  }

  // Trailing quantity: "... x4" or "... (4)" or "... qty 4"
  const trailQty = working.match(/(?:\bx\s*(\d{1,3})|\((\d{1,3})\)|\bqty\s*:?\s*(\d{1,3}))\s*$/i);
  if (trailQty) {
    quantity = parseInt(trailQty[1] || trailQty[2] || trailQty[3], 10);
    working = working.slice(0, trailQty.index).trim();
  }

  // Card Number: "46/102"
  let cardNumber = '';
  const numMatch = working.match(/#?(\d{1,3}\s*\/\s*\d{1,3})\b/);
  if (numMatch) {
    cardNumber = numMatch[1].replace(/\s+/g, '');
    working = working.replace(numMatch[0], ' ');
  }

  // Edition detection
  let edition = defaults.defaultEdition;
  if (/1st\s*ed(?:ition)?|first\s*ed(?:ition)?/i.test(working)) {
    edition = '1st Edition';
    working = working.replace(/\b(1st\s*ed(?:ition)?|first\s*ed(?:ition)?)\b/gi, ' ');
  } else if (/shadowless/i.test(working)) {
    edition = 'Shadowless';
    working = working.replace(/\bshadowless\b/gi, ' ');
  } else if (/unlimited/i.test(working)) {
    edition = 'Unlimited';
    working = working.replace(/\bunlimited\b/gi, ' ');
  }

  // Finish detection
  let finish = defaults.defaultFinish;
  if (/non[-\s]*holo/i.test(working)) {
    finish = 'Non-Holo';
    working = working.replace(/\bnon[-\s]*holo\b/gi, ' ');
  } else if (/rev(?:erse)?\s*holo/i.test(working)) {
    finish = 'Reverse Holo';
    working = working.replace(/\brev(?:erse)?\s*holo\b/gi, ' ');
  } else if (/\bholo(?:foil)?\b/i.test(working)) {
    finish = 'Holo';
    working = working.replace(/\bholo(?:foil)?\b/gi, ' ');
  }

  // Rarity detection
  let rarity = '';
  const rarMatch = working.match(/\b(non-holo\s+rare|rare|uncommon|common)\b/i);
  if (rarMatch) {
    rarity = normalizeRarity(rarMatch[1]);
    working = working.replace(rarMatch[0], ' ');
  }

  // Condition detection
  let conditionObj = normalizeCondition(defaults.defaultCondition);
  const condMatch = working.match(/\b(near\s*mint|lightly\s*played|moderately\s*played|heavily\s*played|damaged|NM|LP|MP|HP|DMG)\b/i);
  if (condMatch) {
    conditionObj = normalizeCondition(condMatch[1]);
    working = working.replace(condMatch[0], ' ');
  }

  // Set detection & removal from name
  const detectedSet = findSetByHint(working);
  let setHint = '';
  if (detectedSet) {
    setHint = detectedSet.name;
    const allTokens = [detectedSet.name, ...detectedSet.aliases].sort((a, b) => b.length - a.length);
    for (const tok of allTokens) {
      const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(`\\b${esc}\\b`, 'i');
      if (rx.test(working)) {
        working = working.replace(rx, ' ');
        break;
      }
    }
  }

  const name = cleanCardName(working);
  const { setInfo, ambiguousCandidates } = resolveSetInfo(cardNumber, setHint, stickySet, name);

  return {
    name,
    cardNumber,
    set: setInfo.name,
    year: setInfo.year,
    era: setInfo.era,
    manufacturer: setInfo.manufacturer,
    ambiguousSetCandidates: ambiguousCandidates,
    edition,
    finish,
    rarity,
    condition: conditionObj.code,
    conditionMeta: conditionObj,
    quantity: Math.max(1, quantity || 1),
    notes: ''
  };
}

function cleanCardName(raw) {
  return String(raw || '')
    .replace(/^(trainer|energy)\s*[-:]\s*/i, '')
    .replace(/[,;|]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[-–—\s]+|[-–—\s]+$/g, '')
    .trim();
}

module.exports = {
  VINTAGE_SETS,
  CONDITION_MAP,
  normalizeCondition,
  normalizeEdition,
  normalizeFinish,
  resolveSetInfo,
  findSetByHint,
  parseBulkBatchText
};
