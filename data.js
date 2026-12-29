/**
 * Reference tables and constants for Indian CIN and LLPIN validation.
 *
 * Sources and disagreements are documented in README.md.
 * No DOM access; pure ES module shared by parser.js, ui.js, and parser.test.js.
 */

export const CIN_LENGTH = 21;
export const LLPIN_LENGTH = 8; // 3 letters + hyphen + 4 digits (7 alphanumeric chars)
export const MIN_YEAR = 1850; // India's first Joint Stock Companies Act (Act XLIII of 1850)
export const OPC_INTRODUCED_YEAR = 2013; // One Person Company introduced by Companies Act, 2013
export const MAX_INLINE_HIGHLIGHT_LENGTH = 200; // UI guard for very long lines

export const LISTING_STATUS = Object.freeze({
  L: 'Listed',
  U: 'Unlisted',
});

/**
 * State / UT and verified RoC jurisdiction codes (CIN positions 7–8, 1-indexed).
 *
 * Accepted pairs/variants:
 * - Chhattisgarh: CT, CG (both valid)
 * - Uttarakhand: UR, UT (both valid); UK accepted with a warning (unusual in a CIN)
 * - Odisha: OR (legacy), OD (current) — both valid
 * - Telangana: TS, TG (both valid)
 * - Dadra & Nagar Haveli / Daman & Diu: legacy DN and DD kept valid (merged Jan 2020)
 *
 * Verified RoC sub-jurisdiction codes (all confirmed with real example CINs):
 * - DC: RoC Delhi-II         — e.g. U46909DC2026PTC474370 (Diptorya Ventures Pvt Ltd, FalconEbiz)
 * - PN: RoC Pune             — e.g. U73100PN2025OPC240859 (Rankston (OPC) Pvt Ltd, ZaubaCorp)
 * - MR: RoC Mumbai-II        — e.g. U47711MR2026PTC475851 (Mrigaraj Globe Trade Pvt Ltd, ZaubaCorp)
 * - ME: RoC Nagpur           — e.g. U22208ME2026PTC478174 (Aquvyra Polyplast Pvt Ltd, FalconEbiz)
 * - TZ: RoC Coimbatore       — e.g. U56103TZ2026PTC042159 (Casa Frosta Pvt Ltd, FalconEbiz)
 * - UW: RoC UP-II (Noida)    — e.g. U68100UW2026PTC262756 (Adyone Realty Pvt Ltd, FalconEbiz)
 * - WR: RoC Kolkata-II       — e.g. U17013WR2026PTC294398 (Meetel Pvt Ltd, ZaubaCorp)
 *
 * Note: DC, MR, ME, UW, WR were introduced under MCA reorganisation notifications
 * S.O. 4850(E) / S.O. 6112(E), effective 16 Feb 2026. Existing companies retain
 * their legacy CIN state codes.
 */
export const STATE_CODES = Object.freeze({
  // Standard 36 States & Union Territories (plus historical/variant pairs)
  AN: { name: 'Andaman and Nicobar Islands', status: 'valid' },
  AP: { name: 'Andhra Pradesh', status: 'valid' },
  AR: { name: 'Arunachal Pradesh', status: 'valid' },
  AS: { name: 'Assam', status: 'valid' },
  BR: { name: 'Bihar', status: 'valid' },
  CH: { name: 'Chandigarh', status: 'valid' },
  CT: { name: 'Chhattisgarh', status: 'valid' },
  CG: { name: 'Chhattisgarh', status: 'valid' },
  DD: { name: 'Daman and Diu', status: 'valid', note: 'Legacy code retained after Jan 2020 UT merger with Dadra and Nagar Haveli.' },
  DN: { name: 'Dadra and Nagar Haveli', status: 'valid', note: 'Legacy code retained after Jan 2020 UT merger with Daman and Diu.' },
  DL: { name: 'Delhi', status: 'valid' },
  GA: { name: 'Goa', status: 'valid' },
  GJ: { name: 'Gujarat', status: 'valid' },
  HP: { name: 'Himachal Pradesh', status: 'valid' },
  HR: { name: 'Haryana', status: 'valid' },
  JH: { name: 'Jharkhand', status: 'valid' },
  JK: { name: 'Jammu and Kashmir', status: 'valid' },
  KA: { name: 'Karnataka', status: 'valid' },
  KL: { name: 'Kerala', status: 'valid' },
  LA: { name: 'Ladakh', status: 'valid' },
  LD: { name: 'Lakshadweep', status: 'valid' },
  MH: { name: 'Maharashtra', status: 'valid' },
  ML: { name: 'Meghalaya', status: 'valid' },
  MN: { name: 'Manipur', status: 'valid' },
  MP: { name: 'Madhya Pradesh', status: 'valid' },
  MZ: { name: 'Mizoram', status: 'valid' },
  NL: { name: 'Nagaland', status: 'valid' },
  OD: { name: 'Odisha', status: 'valid' },
  OR: { name: 'Odisha', status: 'valid', note: 'Legacy code used before Odisha renaming; newer CINs use OD.' },
  PB: { name: 'Punjab', status: 'valid' },
  PY: { name: 'Puducherry', status: 'valid' },
  RJ: { name: 'Rajasthan', status: 'valid' },
  SK: { name: 'Sikkim', status: 'valid' },
  TN: { name: 'Tamil Nadu', status: 'valid' },
  TR: { name: 'Tripura', status: 'valid' },
  TS: { name: 'Telangana', status: 'valid' },
  TG: { name: 'Telangana', status: 'valid' },
  UP: { name: 'Uttar Pradesh', status: 'valid' },
  UR: { name: 'Uttarakhand', status: 'valid' },
  UT: { name: 'Uttarakhand', status: 'valid' },
  UK: {
    name: 'Uttarakhand',
    status: 'warning',
    warning: 'Code "UK" is unusual in a CIN — MCA typically uses "UR" or "UT" for Uttarakhand. Verify on the MCA portal.',
  },
  WB: { name: 'West Bengal', status: 'valid' },

  // Verified RoC sub-jurisdiction codes (confirmed with real company CINs from aggregators)
  // `introducedYear: 2026` marks codes introduced under S.O. 4850(E) / S.O. 6112(E),
  // effective 16 Feb 2026. Older years trigger a warning (not an error).
  DC: { name: 'Delhi', roc: 'RoC Delhi-II', status: 'valid', introducedYear: 2026 },
  PN: { name: 'Maharashtra', roc: 'RoC Pune', status: 'valid' },
  MR: { name: 'Maharashtra', roc: 'RoC Mumbai-II (Navi Mumbai)', status: 'valid', introducedYear: 2026 },
  ME: { name: 'Maharashtra', roc: 'RoC Nagpur', status: 'valid', introducedYear: 2026 },
  TZ: { name: 'Tamil Nadu', roc: 'RoC Coimbatore', status: 'valid' },
  UW: { name: 'Uttar Pradesh', roc: 'RoC Uttar Pradesh-II (Noida)', status: 'valid', introducedYear: 2026 },
  WR: { name: 'West Bengal', roc: 'RoC Kolkata-II', status: 'valid', introducedYear: 2026 },
});

/**
 * Company type / ownership classification codes (CIN positions 13–15, 1-indexed).
 *
 * `unusualWhenListed`: true for company types that normally cannot list equity
 * shares on a stock exchange (warn, don't reject — e.g. debt-listed entities can exist).
 */
export const COMPANY_TYPES = Object.freeze({
  PTC: {
    name: 'Private Limited Company',
    shortName: 'Private Limited',
    unusualWhenListed: true,
  },
  PLC: {
    name: 'Public Limited Company',
    shortName: 'Public Limited',
    unusualWhenListed: false,
  },
  OPC: {
    name: 'One Person Company',
    shortName: 'OPC',
    unusualWhenListed: true,
  },
  GOI: {
    name: 'Government of India Company',
    shortName: 'Central Govt',
    unusualWhenListed: false,
  },
  SGC: {
    name: 'State Government Company',
    shortName: 'State Govt',
    unusualWhenListed: false,
  },
  FTC: {
    name: 'Subsidiary of a Foreign Company (Private)',
    shortName: 'Foreign Subsidiary',
    unusualWhenListed: true,
  },
  FLC: {
    name: 'Financial Lease Company (Public)',
    shortName: 'Financial Lease',
    unusualWhenListed: false,
  },
  NPL: {
    name: 'Not-for-Profit License Company (Section 8)',
    shortName: 'Section 8 / Non-profit',
    unusualWhenListed: true,
  },
  GAP: {
    name: 'General Association (Public)',
    shortName: 'General Assoc. (Public)',
    unusualWhenListed: false,
  },
  GAT: {
    name: 'General Association (Private)',
    shortName: 'General Assoc. (Private)',
    unusualWhenListed: true,
  },
  ULL: {
    name: 'Public Limited Company with Unlimited Liability',
    shortName: 'Public Unlimited',
    unusualWhenListed: false,
  },
  ULT: {
    name: 'Private Limited Company with Unlimited Liability',
    shortName: 'Private Unlimited',
    unusualWhenListed: true,
  },
});

/**
 * Sample input for the "Try an example" button in the UI.
 * Covers valid CINs (incl. legacy, 2026 RoC sub-codes, lowercase), valid LLPIN,
 * warnings (L+PTC, UK, duplicate), and common real-world typos.
 */
export const SAMPLE_LINES = [
  'L17110MH1973PLC019786',
  'u72900dl2019ptc349962',
  'U74899DL1995GOI068150',
  'L99999MH1863PLC000002',
  'U73100PN2025OPC240859',
  'U68100UW2026PTC262756',
  'U46909DC2026PTC474370',
  'AAA-1234',
  'L72900KA2020PTC012345',
  'U72900UK2021PTC012345',
  'L17110MH1973PLC019786',
  'L1711OMH1973PLC019786',
  'AAA1234',
  'U12345ZZ2099XYZ123456',
  'U72900-MH-2020-PTC-123456',
  'U72900MH2020PTC12345',
].join('\n');
