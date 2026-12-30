/**
 * Pure CIN / LLPIN parser, validator, batch analyzer, and CSV builder.
 *
 * - Zero DOM dependencies, zero side effects, zero runtime packages.
 * - Uses linear positional character scanning (no backtracking regexes) so
 *   very long lines and 5,000+ line batches stay fast.
 * - Never auto-corrects silently: returns `valid: false` on errors and only
 *   populates `suggestion` as a hint.
 */

import {
  CIN_LENGTH,
  LLPIN_LENGTH,
  MIN_YEAR,
  OPC_INTRODUCED_YEAR,
  LISTING_STATUS,
  STATE_CODES,
  COMPANY_TYPES,
} from './data.js';

function isAsciiDigit(ch) {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function isAsciiLetter(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isAsciiAlnum(ch) {
  return isAsciiDigit(ch) || isAsciiLetter(ch);
}

function isDigitLike(ch) {
  return isAsciiDigit(ch) || ch === 'O' || ch === 'o' || ch === 'I' || ch === 'i' || ch === 'l';
}

function isLetterLike(ch) {
  return isAsciiLetter(ch) || ch === '0' || ch === '1';
}

function hasJunkSymbols(str) {
  return /[<>={}|;"'`@\\]/.test(str);
}

/**
 * Find the [2 letter-like][4 digit-like][3 letter-like] middle anchor of a
 * near-length CIN (18–24 alphanumeric chars). Returns index or -1.
 */
function findCinAnchor(text) {
  const len = text.length;
  if (len < 18 || len > 24) return -1;
  for (let i = 4; i <= len - 9; i += 1) {
    let ok = true;
    for (let a = 0; a < 2; a += 1) if (!isLetterLike(text[i + a])) ok = false;
    for (let b = 2; b < 6; b += 1) if (!isDigitLike(text[i + b])) ok = false;
    for (let c = 6; c < 9; c += 1) if (!isLetterLike(text[i + c])) ok = false;
    if (ok) return i;
  }
  return -1;
}

/**
 * Returns true only when an input genuinely resembles an LLPIN (or a near miss
 * such as AAA1234, AAA 1234, AA-123, A1A-12O4). Rejects junk like +1, hello, -cmd.
 */
function looksLikeLlpin(trimmed, text) {
  if (hasJunkSymbols(trimmed)) return false;
  if (text.length < 5 || text.length > 9) return false;

  // Check for standard/alternate separator between prefix and numeric suffix
  const parts = trimmed.split(/[\s\-_/\u2013\u2014]+/).filter((p) => p.length > 0);
  if (parts.length === 2 && !/[\s\-_/\u2013\u2014]/.test(trimmed[0])) {
    const [left, right] = parts;
    if (
      left.length >= 2 &&
      left.length <= 4 &&
      right.length >= 3 &&
      right.length <= 5 &&
      Array.from(left).every(isLetterLike) &&
      Array.from(right).every(isDigitLike) &&
      Array.from(left).some(isAsciiLetter) &&
      Array.from(right).some(isAsciiDigit)
    ) {
      return true;
    }
    return false;
  }

  // Missing hyphen near miss: exact 7 alphanumeric chars [3 letter-like][4 digit-like]
  if (parts.length === 1 && trimmed.length === 7 && text.length === 7) {
    const left = text.slice(0, 3);
    const right = text.slice(3, 7);
    return (
      Array.from(left).every(isLetterLike) &&
      Array.from(right).every(isDigitLike) &&
      Array.from(left).some(isAsciiLetter) &&
      Array.from(right).some(isAsciiDigit)
    );
  }

  return false;
}

/**
 * Returns true only when an input genuinely resembles a CIN (or a near miss
 * such as U72900MH2020PTC12345 or L17110-MH-1973-PLC-019786).
 */
function looksLikeCin(trimmed, text) {
  if (hasJunkSymbols(trimmed)) return false;
  if (text.length < 18 || text.length > 24) return false;

  if (text.length === CIN_LENGTH) {
    const letterSlots = [0, 6, 7, 12, 13, 14];
    const digitSlots = [1, 2, 3, 4, 5, 8, 9, 10, 11, 15, 16, 17, 18, 19, 20];
    let realLetters = 0;
    let realDigits = 0;
    for (const i of letterSlots) if (isAsciiLetter(text[i])) realLetters += 1;
    for (const i of digitSlots) if (isAsciiDigit(text[i])) realDigits += 1;
    return realLetters >= 3 && realDigits >= 10;
  }

  const anchor = findCinAnchor(text);
  if (anchor === -1) return false;
  let realLetters = 0;
  let realDigits = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (isAsciiLetter(text[i])) realLetters += 1;
    if (isAsciiDigit(text[i])) realDigits += 1;
  }
  return realLetters >= 3 && realDigits >= 8;
}

function formatPosLabel(start, end) {
  if (end - start <= 1) return `Position ${start + 1}`;
  return `Positions ${start + 1}–${end}`;
}

function describeBadChar(ch) {
  const code = ch.charCodeAt(0);
  if (ch === ' ') return 'space';
  if (ch === '\t') return 'tab';
  if (ch === '\u00A0') return 'non-breaking space';
  if (code === 0x200b || code === 0x200c || code === 0x200d || code === 0xfeff) {
    return `invisible character (U+${code.toString(16).toUpperCase().padStart(4, '0')})`;
  }
  if (code < 32 || code === 127) {
    return `control character (U+${code.toString(16).toUpperCase().padStart(4, '0')})`;
  }
  return `"${ch}"`;
}

/**
 * Checks whether a single character looks like an O/0 or I/1/l mix-up.
 * Returns { expectedChar, reason } or null.
 */
function digitConfusion(ch) {
  if (ch === 'O' || ch === 'o') {
    return { expectedChar: '0', reason: `letter "${ch}" (often confused with digit "0")` };
  }
  if (ch === 'I' || ch === 'i') {
    return { expectedChar: '1', reason: `letter "${ch}" (often confused with digit "1")` };
  }
  if (ch === 'l') {
    return { expectedChar: '1', reason: 'lowercase letter "l" (often confused with digit "1")' };
  }
  return null;
}

function letterConfusion(ch) {
  if (ch === '0') {
    return { expectedChar: 'O', reason: 'digit "0" (often confused with letter "O")' };
  }
  if (ch === '1') {
    return { expectedChar: 'I', reason: 'digit "1" (often confused with letter "I")' };
  }
  return null;
}

function makeError({ code, field, start, end, found, expected, message, fix }) {
  return {
    code,
    field,
    start,
    end,
    posLabel: formatPosLabel(start, end),
    found,
    expected,
    message,
    fix,
  };
}

function makeWarning({ code, field, start, end, message }) {
  return {
    code,
    field,
    start,
    end,
    posLabel: formatPosLabel(start, end),
    message,
  };
}

/**
 * Merge overlapping [start, end) ranges for clean inline character highlighting.
 */
function mergeRanges(errors) {
  const valid = errors
    .filter((e) => typeof e.start === 'number' && typeof e.end === 'number' && e.end > e.start)
    .map((e) => ({ start: e.start, end: e.end, message: e.message }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged = [];
  for (const r of valid) {
    const prev = merged[merged.length - 1];
    if (prev && r.start <= prev.end) {
      prev.end = Math.max(prev.end, r.end);
      if (!prev.message.includes(r.message)) {
        prev.message = `${prev.message}; ${r.message}`;
      }
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

/**
 * Group consecutive non-alphanumeric characters (ignoring `allowIndex` if given)
 * into clean error entries so punctuation like "---" or " . " reads naturally.
 */
function findExtraChars(trimmed, allowIndex = -1) {
  const errors = [];
  let i = 0;
  while (i < trimmed.length) {
    if (i === allowIndex || isAsciiAlnum(trimmed[i])) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < trimmed.length && i !== allowIndex && !isAsciiAlnum(trimmed[i])) {
      i += 1;
    }
    const chunk = trimmed.slice(start, i);
    const label = chunk.length === 1 ? describeBadChar(chunk) : `"${chunk}"`;
    const isSpaces = /^[\s\u00A0]+$/.test(chunk);
    errors.push(
      makeError({
        code: isSpaces ? 'INTERNAL_WHITESPACE' : 'EXTRA_PUNCTUATION',
        field: 'format',
        start,
        end: i,
        found: chunk,
        expected: 'letters (A–Z) and digits (0–9) only',
        message: isSpaces
          ? `Unexpected whitespace inside the number (${label}) at ${formatPosLabel(start, i).toLowerCase()}.`
          : `Unexpected punctuation or character (${label}) at ${formatPosLabel(start, i).toLowerCase()}.`,
        fix: isSpaces
          ? `Remove the space${chunk.length > 1 ? 's' : ''} at ${formatPosLabel(start, i).toLowerCase()}.`
          : `Remove ${label} at ${formatPosLabel(start, i).toLowerCase()}.`,
      })
    );
  }
  return errors;
}

/**
 * Extract ASCII alphanumeric characters while retaining their original index in `trimmed`.
 */
function extractAlnum(trimmed) {
  const chars = [];
  const origIdx = [];
  for (let i = 0; i < trimmed.length; i += 1) {
    if (isAsciiAlnum(trimmed[i])) {
      chars.push(trimmed[i]);
      origIdx.push(i);
    }
  }
  return { text: chars.join(''), upper: chars.join('').toUpperCase(), origIdx };
}

/**
 * Validate a 5/4/6-digit numeric slot in CIN or 4-digit slot in LLPIN.
 * Reports exact O/0, I/1/l mix-ups or other non-digit characters.
 * Returns array of suggested characters for this slice (or original upper char).
 */
function validateDigitSlot({ rawSlice, origIdx, offset, field, label, errors, suggestionChars }) {
  let allDigits = true;
  for (let k = 0; k < rawSlice.length; k += 1) {
    const ch = rawSlice[k];
    const pos = origIdx[offset + k];
    if (isAsciiDigit(ch)) {
      suggestionChars[offset + k] = ch;
      continue;
    }
    allDigits = false;
    const conf = digitConfusion(ch);
    if (conf) {
      suggestionChars[offset + k] = conf.expectedChar;
      errors.push(
        makeError({
          code: 'CHAR_CONFUSION',
          field,
          start: pos,
          end: pos + 1,
          found: ch,
          expected: `digit (0–9)`,
          message: `${label} must contain digits only — found ${conf.reason} at position ${pos + 1}.`,
          fix: `Replace "${ch}" with "${conf.expectedChar}" at position ${pos + 1}.`,
        })
      );
    } else {
      suggestionChars[offset + k] = ch.toUpperCase();
      errors.push(
        makeError({
          code: 'INVALID_DIGIT',
          field,
          start: pos,
          end: pos + 1,
          found: ch,
          expected: 'digit (0–9)',
          message: `${label} must contain digits only — found "${ch}" at position ${pos + 1}.`,
          fix: `Replace "${ch}" with a digit (0–9) at position ${pos + 1}.`,
        })
      );
    }
  }
  return allDigits;
}

/**
 * Validate a letter slot (state code, company type, LLPIN prefix).
 * Reports exact 0/O and 1/I mix-ups or other digits.
 */
function validateLetterSlot({ rawSlice, origIdx, offset, field, label, errors, suggestionChars }) {
  let allLetters = true;
  for (let k = 0; k < rawSlice.length; k += 1) {
    const ch = rawSlice[k];
    const pos = origIdx[offset + k];
    if (isAsciiLetter(ch)) {
      suggestionChars[offset + k] = ch.toUpperCase();
      continue;
    }
    allLetters = false;
    const conf = letterConfusion(ch);
    if (conf) {
      suggestionChars[offset + k] = conf.expectedChar;
      errors.push(
        makeError({
          code: 'CHAR_CONFUSION',
          field,
          start: pos,
          end: pos + 1,
          found: ch,
          expected: 'letter (A–Z)',
          message: `${label} must contain letters only — found ${conf.reason} at position ${pos + 1}.`,
          fix: `Replace "${ch}" with "${conf.expectedChar}" at position ${pos + 1}.`,
        })
      );
    } else {
      suggestionChars[offset + k] = ch;
      errors.push(
        makeError({
          code: 'INVALID_LETTER',
          field,
          start: pos,
          end: pos + 1,
          found: ch,
          expected: 'letter (A–Z)',
          message: `${label} must contain letters only — found "${ch}" at position ${pos + 1}.`,
          fix: `Replace "${ch}" with a letter (A–Z) at position ${pos + 1}.`,
        })
      );
    }
  }
  return allLetters;
}

/**
 * Validate a 21-char alphanumeric CIN (using `origIdx` to map errors back into `trimmed`).
 */
function validateCinFields({ result, text, origIdx, currentYear }) {
  const { errors, warnings } = result;
  const suggestionChars = text.toUpperCase().split('');
  let canSuggest = true;

  // 1. Listing status (index 0)
  const listRaw = text[0];
  const listUpper = listRaw.toUpperCase();
  const listPos = origIdx[0];
  if (listUpper === 'L' || listUpper === 'U') {
    result.listingCode = listUpper;
    result.listingStatus = LISTING_STATUS[listUpper];
  } else {
    canSuggest = false;
    errors.push(
      makeError({
        code: 'INVALID_LISTING_STATUS',
        field: 'listingStatus',
        start: listPos,
        end: listPos + 1,
        found: listRaw,
        expected: '"L" (Listed) or "U" (Unlisted)',
        message: `Listing status at position ${listPos + 1} must be "L" or "U" — found "${listRaw}".`,
        fix: `Use "L" if the company is listed on a stock exchange, or "U" if unlisted.`,
      })
    );
  }

  // 2. Industry / NIC code (indices 1..5)
  const indAllDigits = validateDigitSlot({
    rawSlice: text.slice(1, 6),
    origIdx,
    offset: 1,
    field: 'industryCode',
    label: 'Industry code',
    errors,
    suggestionChars,
  });
  if (indAllDigits) {
    result.industryCode = text.slice(1, 6);
  } else {
    // Check whether confusion-fixes produce valid digits
    const fixed = suggestionChars.slice(1, 6).join('');
    if (!/^\d{5}$/.test(fixed)) canSuggest = false;
  }

  // 3. State / RoC code (indices 6..7)
  const stateAllLetters = validateLetterSlot({
    rawSlice: text.slice(6, 8),
    origIdx,
    offset: 6,
    field: 'stateCode',
    label: 'State/RoC code',
    errors,
    suggestionChars,
  });
  const stateCandidate = suggestionChars.slice(6, 8).join('');
  const stateStart = origIdx[6];
  const stateEnd = origIdx[7] + 1;
  if (stateAllLetters) {
    const info = STATE_CODES[stateCandidate];
    if (info) {
      result.stateCode = stateCandidate;
      result.state = info.name;
      result.roc = info.roc || null;
      if (info.status === 'warning' && info.warning) {
        warnings.push(
          makeWarning({
            code: 'UNUSUAL_STATE_CODE',
            field: 'stateCode',
            start: stateStart,
            end: stateEnd,
            message: info.warning,
          })
        );
      }
    } else {
      canSuggest = false;
      errors.push(
        makeError({
          code: 'UNKNOWN_STATE_CODE',
          field: 'stateCode',
          start: stateStart,
          end: stateEnd,
          found: text.slice(6, 8).toUpperCase(),
          expected: 'a valid 2-letter MCA state or RoC code (e.g. MH, DL, KA, TN)',
          message: `Unknown state/RoC code "${text.slice(6, 8).toUpperCase()}" at ${formatPosLabel(stateStart, stateEnd).toLowerCase()}.`,
          fix: `Check for a typo, or verify on the MCA portal (mca.gov.in) — an unknown 2-letter code may be a newly introduced RoC code.`,
        })
      );
    }
  } else if (!STATE_CODES[stateCandidate]) {
    canSuggest = false;
  }

  // 4. Year of incorporation (indices 8..11)
  const yearAllDigits = validateDigitSlot({
    rawSlice: text.slice(8, 12),
    origIdx,
    offset: 8,
    field: 'year',
    label: 'Year of incorporation',
    errors,
    suggestionChars,
  });
  const yearStart = origIdx[8];
  const yearEnd = origIdx[11] + 1;
  const yearCandidateStr = suggestionChars.slice(8, 12).join('');
  if (yearAllDigits) {
    const yearNum = Number(yearCandidateStr);
    if (yearNum > currentYear) {
      canSuggest = false;
      errors.push(
        makeError({
          code: 'FUTURE_YEAR',
          field: 'year',
          start: yearStart,
          end: yearEnd,
          found: yearCandidateStr,
          expected: `a year between ${MIN_YEAR} and ${currentYear}`,
          message: `Year of incorporation "${yearCandidateStr}" at ${formatPosLabel(yearStart, yearEnd).toLowerCase()} is in the future.`,
          fix: `Check the incorporation year — it must be ${currentYear} or earlier.`,
        })
      );
    } else if (yearNum < MIN_YEAR) {
      canSuggest = false;
      errors.push(
        makeError({
          code: 'YEAR_TOO_OLD',
          field: 'year',
          start: yearStart,
          end: yearEnd,
          found: yearCandidateStr,
          expected: `a year between ${MIN_YEAR} and ${currentYear}`,
          message: `Year of incorporation "${yearCandidateStr}" at ${formatPosLabel(yearStart, yearEnd).toLowerCase()} is implausibly old (before India's first Companies Act of ${MIN_YEAR}).`,
          fix: `Verify the 4-digit year of incorporation (${MIN_YEAR}–${currentYear}).`,
        })
      );
    } else {
      result.year = yearNum;
    }
  } else if (!/^\d{4}$/.test(yearCandidateStr)) {
    canSuggest = false;
  } else {
    const fixedYear = Number(yearCandidateStr);
    if (fixedYear < MIN_YEAR || fixedYear > currentYear) canSuggest = false;
  }

  // 5. Company type code (indices 12..14)
  const typeAllLetters = validateLetterSlot({
    rawSlice: text.slice(12, 15),
    origIdx,
    offset: 12,
    field: 'companyTypeCode',
    label: 'Company type code',
    errors,
    suggestionChars,
  });
  const typeCandidate = suggestionChars.slice(12, 15).join('');
  const typeStart = origIdx[12];
  const typeEnd = origIdx[14] + 1;
  if (typeAllLetters) {
    const typeInfo = COMPANY_TYPES[typeCandidate];
    if (typeInfo) {
      result.companyTypeCode = typeCandidate;
      result.companyType = typeInfo.name;
    } else {
      canSuggest = false;
      errors.push(
        makeError({
          code: 'UNKNOWN_COMPANY_TYPE',
          field: 'companyTypeCode',
          start: typeStart,
          end: typeEnd,
          found: text.slice(12, 15).toUpperCase(),
          expected: `one of: ${Object.keys(COMPANY_TYPES).join(', ')}`,
          message: `Unknown company type code "${text.slice(12, 15).toUpperCase()}" at ${formatPosLabel(typeStart, typeEnd).toLowerCase()}.`,
          fix: `Check the 3-letter company type code (common codes: PTC, PLC, OPC, GOI, SGC, FTC, NPL).`,
        })
      );
    }
  } else if (!COMPANY_TYPES[typeCandidate]) {
    canSuggest = false;
  }

  // 6. Registration number (indices 15..20)
  const regAllDigits = validateDigitSlot({
    rawSlice: text.slice(15, 21),
    origIdx,
    offset: 15,
    field: 'registrationNumber',
    label: 'Registration number',
    errors,
    suggestionChars,
  });
  if (regAllDigits) {
    result.registrationNumber = text.slice(15, 21);
  } else if (!/^\d{6}$/.test(suggestionChars.slice(15, 21).join(''))) {
    canSuggest = false;
  }

  // Cross-field warnings (odd but possible combinations — warn, don't reject)
  if (result.listingCode === 'L' && result.companyTypeCode) {
    const typeInfo = COMPANY_TYPES[result.companyTypeCode];
    if (typeInfo && typeInfo.unusualWhenListed) {
      warnings.push(
        makeWarning({
          code: 'UNUSUAL_LISTED_TYPE',
          field: 'companyTypeCode',
          start: listPos,
          end: listPos + 1,
          message: `Unusual combination: Listed ("L") with ${result.companyTypeCode} (${typeInfo.shortName}). Equity shares of ${result.companyTypeCode} entities cannot normally be listed, though rare debt-listed cases exist. Verify on the MCA portal.`,
        })
      );
    }
  }

  if (result.companyTypeCode === 'OPC' && result.year !== null && result.year < OPC_INTRODUCED_YEAR) {
    warnings.push(
      makeWarning({
        code: 'OPC_BEFORE_2013',
        field: 'year',
        start: yearStart,
        end: yearEnd,
        message: `Unusual combination: One Person Company (OPC) with year ${result.year}. OPCs were introduced by the Companies Act, ${OPC_INTRODUCED_YEAR}. Verify on the MCA portal.`,
      })
    );
  }

  if (result.stateCode && result.year !== null) {
    const stateInfo = STATE_CODES[result.stateCode];
    if (stateInfo && stateInfo.introducedYear && result.year < stateInfo.introducedYear) {
      warnings.push(
        makeWarning({
          code: 'ROC_CODE_BEFORE_EFFECTIVE_YEAR',
          field: 'year',
          start: yearStart,
          end: yearEnd,
          message: `Unusual combination: RoC code "${result.stateCode}" (${stateInfo.roc}) took effect in Feb ${stateInfo.introducedYear} (MCA S.O. 4850(E) / S.O. 6112(E)), which is later than year ${result.year}. Verify on the MCA portal.`,
        })
      );
    }
  }

  const candidate = suggestionChars.join('');
  if (canSuggest && candidate !== result.normalized && candidate.length === CIN_LENGTH) {
    result.suggestion = candidate;
  }
}

/**
 * Best-effort length-mismatch diagnostics for CIN candidates whose stripped
 * alphanumeric length is not 21. Avoids noisy shifted-field false positives.
 */
function diagnoseShortOrLongCin({ result, text, origIdx, currentYear }) {
  const { errors } = result;
  const len = text.length;
  const diff = len - CIN_LENGTH;
  const direction = diff < 0 ? `${Math.abs(diff)} short` : `${diff} extra`;

  errors.push(
    makeError({
      code: 'WRONG_LENGTH',
      field: 'length',
      start: 0,
      end: result.trimmed.length,
      found: `${len} alphanumeric character${len === 1 ? '' : 's'}`,
      expected: `${CIN_LENGTH} characters for a CIN`,
      message: `Wrong length: found ${len} alphanumeric character${len === 1 ? '' : 's'} (expected ${CIN_LENGTH} for a CIN — ${direction}).`,
      fix:
        diff < 0
          ? `Check for ${Math.abs(diff)} missing character${Math.abs(diff) === 1 ? '' : 's'} in the CIN.`
          : `Check for ${diff} extra character${diff === 1 ? '' : 's'} or stray text pasted into the line.`,
    })
  );

  // Position 1 is always anchored
  if (len >= 1) {
    const ch = text[0];
    const up = ch.toUpperCase();
    if (up !== 'L' && up !== 'U') {
      const pos = origIdx[0];
      errors.push(
        makeError({
          code: 'INVALID_LISTING_STATUS',
          field: 'listingStatus',
          start: pos,
          end: pos + 1,
          found: ch,
          expected: '"L" (Listed) or "U" (Unlisted)',
          message: `Listing status at position ${pos + 1} must be "L" or "U" — found "${ch}".`,
          fix: 'Use "L" for listed or "U" for unlisted companies.',
        })
      );
    }
  }

  // If reasonably close to CIN length (18–24), look for the [2 letter-like][4 digit-like][3 letter-like]
  // anchor near the middle so we can pinpoint which segment is short/long without shifting errors.
  if (len >= 18 && len <= 24) {
    const anchor = findCinAnchor(text);
    if (anchor !== -1) {
      const indLen = anchor - 1;
      const regLen = len - (anchor + 9);
      if (indLen !== 5) {
        errors.push(
          makeError({
            code: 'WRONG_INDUSTRY_LENGTH',
            field: 'industryCode',
            start: origIdx[1],
            end: origIdx[anchor - 1] + 1,
            found: text.slice(1, anchor),
            expected: '5 digits',
            message: `Industry code has ${indLen} character${indLen === 1 ? '' : 's'} instead of 5.`,
            fix: 'The industry (NIC) code between the listing letter and state code must be exactly 5 digits.',
          })
        );
      }
      if (regLen !== 6) {
        const regStart = regLen > 0 ? origIdx[anchor + 9] : result.trimmed.length;
        errors.push(
          makeError({
            code: 'WRONG_REG_LENGTH',
            field: 'registrationNumber',
            start: regStart,
            end: result.trimmed.length,
            found: regLen > 0 ? text.slice(anchor + 9) : '(empty)',
            expected: '6 digits',
            message: `Registration number at the end has ${regLen} character${regLen === 1 ? '' : 's'} instead of 6.`,
            fix: 'The registration number at the end of a CIN must be exactly 6 digits.',
          })
        );
      }

      // Check state, year, and company type safely using the found anchor
      const dummySuggest = text.toUpperCase().split('');
      const stAllLetters = validateLetterSlot({
        rawSlice: text.slice(anchor, anchor + 2),
        origIdx,
        offset: anchor,
        field: 'stateCode',
        label: 'State/RoC code',
        errors,
        suggestionChars: dummySuggest,
      });
      if (stAllLetters) {
        const st = text.slice(anchor, anchor + 2).toUpperCase();
        if (!STATE_CODES[st]) {
          errors.push(
            makeError({
              code: 'UNKNOWN_STATE_CODE',
              field: 'stateCode',
              start: origIdx[anchor],
              end: origIdx[anchor + 1] + 1,
              found: st,
              expected: 'a valid 2-letter MCA state or RoC code',
              message: `Unknown state/RoC code "${st}" at ${formatPosLabel(origIdx[anchor], origIdx[anchor + 1] + 1).toLowerCase()}.`,
              fix: 'Check for a typo, or verify on the MCA portal (mca.gov.in) — an unknown 2-letter code may be a newly introduced RoC code.',
            })
          );
        }
      }

      const yrAllDigits = validateDigitSlot({
        rawSlice: text.slice(anchor + 2, anchor + 6),
        origIdx,
        offset: anchor + 2,
        field: 'year',
        label: 'Year of incorporation',
        errors,
        suggestionChars: dummySuggest,
      });
      if (yrAllDigits) {
        const yrStr = text.slice(anchor + 2, anchor + 6);
        const yr = Number(yrStr);
        if (yr > currentYear) {
          errors.push(
            makeError({
              code: 'FUTURE_YEAR',
              field: 'year',
              start: origIdx[anchor + 2],
              end: origIdx[anchor + 5] + 1,
              found: yrStr,
              expected: `a year between ${MIN_YEAR} and ${currentYear}`,
              message: `Year of incorporation "${yrStr}" is in the future.`,
              fix: `Check the incorporation year — it must be ${currentYear} or earlier.`,
            })
          );
        } else if (yr < MIN_YEAR) {
          errors.push(
            makeError({
              code: 'YEAR_TOO_OLD',
              field: 'year',
              start: origIdx[anchor + 2],
              end: origIdx[anchor + 5] + 1,
              found: yrStr,
              expected: `a year between ${MIN_YEAR} and ${currentYear}`,
              message: `Year of incorporation "${yrStr}" is implausibly old (before ${MIN_YEAR}).`,
              fix: `Verify the 4-digit year of incorporation (${MIN_YEAR}–${currentYear}).`,
            })
          );
        }
      }

      const tyAllLetters = validateLetterSlot({
        rawSlice: text.slice(anchor + 6, anchor + 9),
        origIdx,
        offset: anchor + 6,
        field: 'companyTypeCode',
        label: 'Company type code',
        errors,
        suggestionChars: dummySuggest,
      });
      if (tyAllLetters) {
        const ty = text.slice(anchor + 6, anchor + 9).toUpperCase();
        if (!COMPANY_TYPES[ty]) {
          errors.push(
            makeError({
              code: 'UNKNOWN_COMPANY_TYPE',
              field: 'companyTypeCode',
              start: origIdx[anchor + 6],
              end: origIdx[anchor + 8] + 1,
              found: ty,
              expected: `one of: ${Object.keys(COMPANY_TYPES).join(', ')}`,
              message: `Unknown company type code "${ty}" at ${formatPosLabel(origIdx[anchor + 6], origIdx[anchor + 8] + 1).toLowerCase()}.`,
              fix: 'Check the 3-letter company type code (common codes: PTC, PLC, OPC, GOI, SGC, FTC, NPL).',
            })
          );
        }
      }
    }
  }
}

function describeExtraChunk(chunk) {
  if (!chunk) return '';
  const hasTab = chunk.includes('\t');
  const withoutTabs = chunk.replace(/\t+/g, ' ').trim();
  if (hasTab && !withoutTabs) return 'a tab';
  if (hasTab) {
    const startsWithTab = /^\s*\t/.test(chunk);
    const endsWithTab = /\t\s*$/.test(chunk);
    if (startsWithTab && !endsWithTab) return `a tab and "${withoutTabs}"`;
    if (endsWithTab && !startsWithTab) return `"${withoutTabs}" and a tab`;
    return `"${withoutTabs}" (with tab)`;
  }
  if (!withoutTabs) return 'extra whitespace';
  if (withoutTabs === '"') return 'opening/closing quote (")';
  return `"${withoutTabs}"`;
}

/**
 * Look for a valid-format CIN or LLPIN embedded inside quotes, after a label
 * (e.g. "CIN:"), after a list number (e.g. "1."), or next to a tab + company name.
 * Never auto-corrects silently: returns metadata for one clear error + suggestion.
 */
function findEmbeddedWrapper(trimmed, currentYear) {
  if (trimmed.length === 0 || trimmed.length > 500) return null;

  const patterns = [
    /[LUlu]\d{5}[A-Za-z]{2}\d{4}[A-Za-z]{3}\d{6}/g,
    /[A-Za-z]{3}-\d{4}/g,
  ];

  // Collect all non-overlapping bounded CIN/LLPIN-shaped tokens on the line.
  const candidates = [];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(trimmed)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (start === 0 && end === trimmed.length) continue;

      const prev = start > 0 ? trimmed[start - 1] : '';
      const next = end < trimmed.length ? trimmed[end] : '';
      if ((prev && isAsciiAlnum(prev)) || (next && isAsciiAlnum(next))) continue;

      const overlaps = candidates.some((c) => start < c.end && end > c.start);
      if (overlaps) continue;

      candidates.push({ start, end, raw: m[0] });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.start - b.start);

  // If 2+ codes appear on one line, never offer "Use suggestion" — it would silently drop the others.
  if (candidates.length >= 2) {
    const list = candidates.map((c) => c.raw.toUpperCase()).join(', ');
    const message = `Found ${candidates.length} CIN/LLPIN codes on one line (${list}). Put each CIN or LLPIN on its own line.`;
    return {
      multiple: true,
      message,
      found: list,
      highlightRanges: [{ start: 0, end: trimmed.length, message }],
      fix: 'Split this line so each CIN or LLPIN is on its own separate line.',
    };
  }

  const { start, end, raw: candidate } = candidates[0];
  const parsed = parseLine(candidate, { currentYear });
  if (!parsed.valid) return null;

  const beforeRaw = trimmed.slice(0, start);
  const afterRaw = trimmed.slice(end);
  const beforeDesc = describeExtraChunk(beforeRaw);
  const afterDesc = describeExtraChunk(afterRaw);

  let message;
  let found;
  if (beforeRaw && afterRaw) {
    message = `Extra text around the ${parsed.codeType}: ${beforeDesc} before and ${afterDesc} after. Only the ${parsed.codeType} should be on this line.`;
    found = `${beforeRaw} … ${afterRaw}`;
  } else if (beforeRaw) {
    message = `Extra text before the ${parsed.codeType}: ${beforeDesc}. Only the ${parsed.codeType} should be on this line.`;
    found = beforeRaw;
  } else {
    message = `Extra text after the ${parsed.codeType}: ${afterDesc}. Only the ${parsed.codeType} should be on this line.`;
    found = afterRaw;
  }

  const highlightRanges = [];
  if (start > 0) highlightRanges.push({ start: 0, end: start, message });
  if (end < trimmed.length) highlightRanges.push({ start: end, end: trimmed.length, message });

  return {
    multiple: false,
    parsed,
    message,
    found,
    highlightRanges,
    fix: `Remove the extra text so only ${parsed.normalized} remains (click "Use suggestion" below).`,
  };
}

function makeUnrecognizedFormatError(trimmed, looksLikeForeign = false) {
  return makeError({
    code: 'UNRECOGNIZED_FORMAT',
    field: 'format',
    start: 0,
    end: trimmed.length,
    found: trimmed.length > 60 ? `${trimmed.slice(0, 60)}… (${trimmed.length} chars)` : trimmed,
    expected: 'a 21-character CIN (e.g. L17110MH1973PLC019786) or an 8-character LLPIN (e.g. AAA-1234)',
    message: 'Does not look like a CIN or LLPIN. Expected a 21-character CIN (e.g. L17110MH1973PLC019786) or an 8-character LLPIN (e.g. AAA-1234).',
    fix: looksLikeForeign
      ? 'If this is a Foreign LLPIN (FLLPIN) or Foreign Company Registration Number (FCRN), those use a separate format this checker does not validate yet.'
      : 'Paste one 21-character CIN or 8-character LLPIN per line.',
  });
}

/**
 * Validate an LLPIN candidate (format: AAA-1234, 8 characters including hyphen).
 */
function parseLlpin(result, resemblesLlpin) {
  const { trimmed, errors, warnings } = result;

  // Detect helpful note for FLLPIN / FCRN (Foreign LLP / Foreign Company Registration Number)
  const looksLikeForeign = /^[Ff]\d{4,6}$/.test(trimmed);

  // If it doesn't resemble an LLPIN at all, return one clear error instead of a noisy stack.
  if (!resemblesLlpin) {
    errors.push(makeUnrecognizedFormatError(trimmed, looksLikeForeign));
    return;
  }

  result.codeType = 'LLPIN';
  result.entityType = 'LLP';

  const { text, origIdx } = extractAlnum(trimmed);

  // Standard 3-alnum + hyphen + 4-alnum structure?
  const exactHyphenIdx = trimmed.length === LLPIN_LENGTH && trimmed[3] === '-' ? 3 : -1;
  const punctuationErrors = findExtraChars(trimmed, exactHyphenIdx);

  if (text.length === 7) {
    const suggestionChars = text.toUpperCase().split('');
    let canSuggest = true;

    // Missing or misplaced hyphen
    if (exactHyphenIdx === -1) {
      const gapStart = origIdx[2] + 1;
      const gapEnd = origIdx[3];
      if (gapEnd === gapStart) {
        // Literally missing hyphen: e.g. AAA1234
        errors.push(
          makeError({
            code: 'MISSING_HYPHEN',
            field: 'separator',
            start: origIdx[2],
            end: origIdx[3] + 1,
            found: `${text[2]}${text[3]}`,
            expected: 'a hyphen "-" between the 3 letters and 4 digits (AAA-1234)',
            message: 'Missing hyphen "-" between the 3-letter prefix and the 4-digit number.',
            fix: 'Insert a hyphen "-" after the 3rd letter (format: AAA-1234).',
          })
        );
      } else {
        // Has something wrong between pos 3 and 4 (space, underscore, en-dash, extra hyphen)
        const between = trimmed.slice(gapStart, gapEnd);
        const alreadyReported = punctuationErrors.some((e) => e.start === gapStart && e.end === gapEnd);
        if (!alreadyReported) {
          errors.push(
            makeError({
              code: 'WRONG_SEPARATOR',
              field: 'separator',
              start: gapStart,
              end: gapEnd,
              found: between,
              expected: 'a single hyphen "-"',
              message: `Expected a single hyphen "-" between the 3 letters and 4 digits — found "${between}".`,
              fix: 'Replace it with a single hyphen "-" (format: AAA-1234).',
            })
          );
        } else {
          // Upgrade the generic extra punctuation message to be LLPIN-specific
          const idx = punctuationErrors.findIndex((e) => e.start === gapStart && e.end === gapEnd);
          punctuationErrors[idx] = makeError({
            code: 'WRONG_SEPARATOR',
            field: 'separator',
            start: gapStart,
            end: gapEnd,
            found: between,
            expected: 'a single hyphen "-"',
            message: `Expected a single hyphen "-" between the 3 letters and 4 digits — found ${describeBadChar(between)} at ${formatPosLabel(gapStart, gapEnd).toLowerCase()}.`,
            fix: `Replace ${describeBadChar(between)} with a single hyphen "-" (format: AAA-1234).`,
          });
        }
      }
    }

    errors.push(...punctuationErrors);

    const prefixOk = validateLetterSlot({
      rawSlice: text.slice(0, 3),
      origIdx,
      offset: 0,
      field: 'llpinPrefix',
      label: 'LLPIN prefix',
      errors,
      suggestionChars,
    });

    const suffixOk = validateDigitSlot({
      rawSlice: text.slice(3, 7),
      origIdx,
      offset: 3,
      field: 'registrationNumber',
      label: 'LLPIN number',
      errors,
      suggestionChars,
    });

    const fixedPrefix = suggestionChars.slice(0, 3).join('');
    const fixedSuffix = suggestionChars.slice(3, 7).join('');
    if (!/^[A-Z]{3}$/.test(fixedPrefix) || !/^\d{4}$/.test(fixedSuffix)) {
      canSuggest = false;
    }

    if (prefixOk) {
      const upperPrefix = text.slice(0, 3).toUpperCase();
      if (upperPrefix.includes('O') || upperPrefix.includes('I')) {
        warnings.push(
          makeWarning({
            code: 'LLPIN_AMBIGUOUS_LETTER',
            field: 'llpinPrefix',
            start: origIdx[0],
            end: origIdx[2] + 1,
            message: `LLPIN prefix "${upperPrefix}" contains "O" or "I". Some sources note MCA may avoid these letters to prevent confusion with 0/1. Verify on the MCA portal.`,
          })
        );
      }
    }

    if (suffixOk) {
      result.registrationNumber = text.slice(3, 7);
      if (result.registrationNumber === '0000') {
        warnings.push(
          makeWarning({
            code: 'LLPIN_ZERO_NUMBER',
            field: 'registrationNumber',
            start: origIdx[3],
            end: origIdx[6] + 1,
            message: 'LLPIN number "0000" is unusual — sequential numbers normally run from 0001 to 9999. Verify on the MCA portal.',
          })
        );
      }
    }

    const candidate = `${fixedPrefix}-${fixedSuffix}`;
    if (canSuggest && candidate !== result.normalized) {
      result.suggestion = candidate;
    }
    return;
  }

  // Wrong length for LLPIN (or unrecognized short string)
  errors.push(...punctuationErrors);

  const hyphenPos = trimmed.indexOf('-');
  if (resemblesLlpin && hyphenPos !== -1 && hyphenPos === trimmed.lastIndexOf('-')) {
    // Cleanly inspect left/right of single hyphen
    const left = trimmed.slice(0, hyphenPos);
    const right = trimmed.slice(hyphenPos + 1);
    const leftAlnum = left.replace(/[^A-Za-z0-9]/g, '');
    const rightAlnum = right.replace(/[^A-Za-z0-9]/g, '');
    if (leftAlnum.length !== 3) {
      errors.push(
        makeError({
          code: 'WRONG_LLPIN_PREFIX_LENGTH',
          field: 'llpinPrefix',
          start: 0,
          end: hyphenPos,
          found: left || '(empty)',
          expected: '3 letters (A–Z)',
          message: `LLPIN prefix before the hyphen has ${leftAlnum.length} character${leftAlnum.length === 1 ? '' : 's'} instead of 3.`,
          fix: 'An LLPIN starts with exactly 3 letters before the hyphen (format: AAA-1234).',
        })
      );
    }
    if (rightAlnum.length !== 4) {
      errors.push(
        makeError({
          code: 'WRONG_LLPIN_NUMBER_LENGTH',
          field: 'registrationNumber',
          start: hyphenPos + 1,
          end: trimmed.length,
          found: right || '(empty)',
          expected: '4 digits (0–9)',
          message: `LLPIN number after the hyphen has ${rightAlnum.length} character${rightAlnum.length === 1 ? '' : 's'} instead of 4.`,
          fix: 'An LLPIN ends with exactly 4 digits after the hyphen (format: AAA-1234).',
        })
      );
    }
  } else {
    errors.push(
      makeError({
        code: 'WRONG_LENGTH',
        field: 'length',
        start: 0,
        end: trimmed.length,
        found: `${trimmed.length} character${trimmed.length === 1 ? '' : 's'}`,
        expected: '21 characters (CIN) or 8 characters AAA-1234 (LLPIN)',
        message: `Unrecognized length (${trimmed.length} character${trimmed.length === 1 ? '' : 's'}). Expected a 21-character CIN or an LLPIN in AAA-1234 format.`,
        fix: looksLikeForeign
          ? 'If this is a Foreign LLPIN (FLLPIN) or Foreign Company Registration Number (FCRN), those use a separate format this checker does not validate yet.'
          : 'Check that you pasted the full 21-character CIN or 8-character LLPIN (e.g. AAA-1234).',
      })
    );
  }
}

/**
 * Parse and validate a single input line.
 *
 * @param {string} rawLine
 * @param {{ lineNumber?: number, currentYear?: number }} [options]
 * @returns {object} structured parse result
 */
export function parseLine(rawLine, options = {}) {
  const lineNumber = options.lineNumber ?? 1;
  const currentYear = options.currentYear ?? new Date().getFullYear();
  const raw = String(rawLine ?? '').replace(/\r$/, '');
  const trimmed = raw.trim();
  const normalized = trimmed.toUpperCase();

  const result = {
    lineNumber,
    raw,
    trimmed,
    normalized,
    isBlank: trimmed.length === 0,
    valid: false,
    status: 'invalid',
    entityType: null,
    codeType: null,
    listingStatus: null,
    listingCode: null,
    industryCode: null,
    state: null,
    stateCode: null,
    roc: null,
    year: null,
    companyType: null,
    companyTypeCode: null,
    registrationNumber: null,
    errors: [],
    warnings: [],
    errorRanges: [],
    suggestion: null,
    duplicateOf: null,
  };

  if (result.isBlank) {
    result.valid = true;
    result.status = 'blank';
    return result;
  }

  // Catch valid CIN/LLPIN wrapped in quotes, labels, list numbers, or tab + company name,
  // and refuse to auto-suggest when 2+ codes appear on the same line.
  const wrapped = findEmbeddedWrapper(trimmed, currentYear);
  if (wrapped) {
    if (wrapped.multiple) {
      result.errors.push(
        makeError({
          code: 'MULTIPLE_CODES',
          field: 'format',
          start: 0,
          end: trimmed.length,
          found: wrapped.found,
          expected: 'one CIN or LLPIN per line',
          message: wrapped.message,
          fix: wrapped.fix,
        })
      );
      result.errorRanges = wrapped.highlightRanges;
      result.valid = false;
      result.status = 'invalid';
      return result;
    }

    result.codeType = wrapped.parsed.codeType;
    result.entityType = wrapped.parsed.entityType;
    result.suggestion = wrapped.parsed.normalized;
    result.errors.push(
      makeError({
        code: 'EXTRA_WRAPPER_TEXT',
        field: 'format',
        start: wrapped.highlightRanges[0].start,
        end: wrapped.highlightRanges[wrapped.highlightRanges.length - 1].end,
        found: wrapped.found,
        expected: `only the ${wrapped.parsed.codeType} (${wrapped.parsed.normalized})`,
        message: wrapped.message,
        fix: wrapped.fix,
      })
    );
    result.errorRanges = wrapped.highlightRanges;
    result.valid = false;
    result.status = 'invalid';
    return result;
  }

  const { text, origIdx } = extractAlnum(trimmed);

  const isLlpinBranch =
    text.length <= 10 &&
    (trimmed.length <= 12 || (text.length === 7 && trimmed.includes('-')));

  if (isLlpinBranch) {
    parseLlpin(result, looksLikeLlpin(trimmed, text));
  } else {
    const resemblesCin = looksLikeCin(trimmed, text);
    if (!resemblesCin) {
      result.errors.push(makeUnrecognizedFormatError(trimmed));
    } else {
      result.codeType = 'CIN';
      result.entityType = 'Company';
      const extraErrors = findExtraChars(trimmed);
      result.errors.push(...extraErrors);

      if (text.length === CIN_LENGTH) {
        validateCinFields({ result, text, origIdx, currentYear });
      } else {
        diagnoseShortOrLongCin({ result, text, origIdx, currentYear });
      }
    }
  }

  // Sort errors by position for clear left-to-right reading
  result.errors.sort((a, b) => a.start - b.start || a.end - b.end);
  result.warnings.sort((a, b) => a.start - b.start || a.end - b.end);
  result.errorRanges = mergeRanges(result.errors);
  result.valid = result.errors.length === 0;
  result.status = !result.valid
    ? 'invalid'
    : result.warnings.length > 0
      ? 'warning'
      : 'valid';

  return result;
}

/**
 * Parse a multi-line pasted string.
 * Ignores blank lines (preserving 1-based original line numbers) and flags
 * case-insensitive duplicates as warnings (never rejects them).
 *
 * @param {string} inputText
 * @param {{ currentYear?: number }} [options]
 */
export function parseBatch(inputText, options = {}) {
  const currentYear = options.currentYear ?? new Date().getFullYear();
  const lines = String(inputText ?? '').split('\n');
  const results = [];
  const seen = new Map();

  let validCount = 0;
  let invalidCount = 0;
  let warningCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const res = parseLine(lines[i], { lineNumber: i + 1, currentYear });
    if (res.isBlank) continue;

    // Duplicate detection uses normalized (uppercased, trimmed) input
    if (seen.has(res.normalized)) {
      const firstLine = seen.get(res.normalized);
      res.duplicateOf = firstLine;
      res.warnings.push(
        makeWarning({
          code: 'DUPLICATE_LINE',
          field: 'line',
          start: 0,
          end: res.trimmed.length,
          message: `Duplicate of line ${firstLine}.`,
        })
      );
      if (res.valid) {
        res.status = 'warning';
      }
    } else {
      seen.set(res.normalized, res.lineNumber);
    }

    if (res.valid) {
      validCount += 1;
    } else {
      invalidCount += 1;
    }
    if (res.warnings.length > 0) {
      warningCount += 1;
    }

    results.push(res);
  }

  return {
    results,
    summary: {
      total: results.length,
      valid: validCount,
      invalid: invalidCount,
      warnings: warningCount,
    },
  };
}

/**
 * Neutralize spreadsheet formula injection by prefixing values that start
 * with =, +, -, @, tab, or carriage return with a single apostrophe.
 * Shared by both CSV export and TSV copy-to-clipboard.
 */
export function neutralizeFormula(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.length > 0 && /^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Escape a single CSV cell per RFC 4180 and neutralize spreadsheet formula injection.
 */
export function csvEscape(value) {
  const str = neutralizeFormula(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Build a tab-separated plain-text table for "Copy results", using the same
 * formula-injection guard as CSV export.
 */
export function buildCopyText(results) {
  const header = [
    'Line',
    'Input',
    'Status',
    'Entity',
    'Listing',
    'State / RoC',
    'Year',
    'Company Type',
    'Findings',
  ];
  const lines = [header.join('\t')];
  for (const r of results) {
    const stateStr = r.state ? (r.roc ? `${r.state} (${r.roc})` : r.state) : '';
    const findings = [
      ...r.errors.map((e) => `ERROR ${e.posLabel}: ${e.message}`),
      ...r.warnings.map((w) => `WARNING: ${w.message}`),
    ].join(' | ');
    lines.push(
      [
        r.lineNumber,
        r.trimmed,
        r.status,
        r.entityType || '',
        r.listingStatus || '',
        stateStr,
        r.year ?? '',
        r.companyType || '',
        findings,
      ]
        .map((v) => neutralizeFormula(v).replace(/[\t\r\n]+/g, ' '))
        .join('\t')
    );
  }
  return lines.join('\n');
}

/**
 * Build a CSV string from parsed batch results.
 */
export function buildCsv(results) {
  const headers = [
    'Line',
    'Input',
    'Status',
    'Format Valid',
    'Entity Type',
    'Code Type',
    'Listing Status',
    'Industry Code',
    'State',
    'RoC Office',
    'Year',
    'Company Type',
    'Registration No.',
    'Duplicate Of Line',
    'Errors',
    'Warnings',
    'Suggested Fix',
  ];

  const rows = [headers.map(csvEscape).join(',')];
  for (const r of results) {
    const row = [
      r.lineNumber,
      r.trimmed,
      r.status,
      r.valid ? 'Yes' : 'No',
      r.entityType || '',
      r.codeType || '',
      r.listingStatus || '',
      r.industryCode || '',
      r.state || '',
      r.roc || '',
      r.year ?? '',
      r.companyType || '',
      r.registrationNumber || '',
      r.duplicateOf ?? '',
      r.errors.map((e) => e.message).join(' | '),
      r.warnings.map((w) => w.message).join(' | '),
      r.suggestion || '',
    ];
    rows.push(row.map(csvEscape).join(','));
  }

  return rows.join('\r\n');
}
