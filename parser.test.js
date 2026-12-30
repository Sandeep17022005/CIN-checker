import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, parseBatch, buildCsv, buildCopyText, csvEscape, neutralizeFormula } from './parser.js';

const YEAR = 2026;
const parse = (line, lineNumber = 1) => parseLine(line, { lineNumber, currentYear: YEAR });

describe('CIN valid cases', () => {
  test('decodes Reliance Industries example accurately', () => {
    const r = parse('L17110MH1973PLC019786');
    assert.equal(r.valid, true);
    assert.equal(r.status, 'valid');
    assert.equal(r.entityType, 'Company');
    assert.equal(r.codeType, 'CIN');
    assert.equal(r.listingStatus, 'Listed');
    assert.equal(r.industryCode, '17110');
    assert.equal(r.stateCode, 'MH');
    assert.equal(r.state, 'Maharashtra');
    assert.equal(r.roc, null);
    assert.equal(r.year, 1973);
    assert.equal(r.companyTypeCode, 'PLC');
    assert.equal(r.companyType, 'Public Limited Company');
    assert.equal(r.registrationNumber, '019786');
    assert.equal(r.errors.length, 0);
    assert.equal(r.warnings.length, 0);
    assert.equal(r.suggestion, null);
  });

  test('trims spaces and accepts lowercase without warning', () => {
    const r = parse('   u72900dl2019ptc349962  ');
    assert.equal(r.valid, true);
    assert.equal(r.status, 'valid');
    assert.equal(r.listingStatus, 'Unlisted');
    assert.equal(r.state, 'Delhi');
    assert.equal(r.companyType, 'Private Limited Company');
    assert.equal(r.warnings.length, 0);
    assert.equal(r.suggestion, null);
  });

  test('accepts oldest MCA era year (1863) and boundary year (1850)', () => {
    assert.equal(parse('L99999MH1863PLC000002').valid, true);
    assert.equal(parse('U99999MH1850PLC000001').valid, true);
  });

  test('accepts current year without error', () => {
    const r = parse('U68100UW2026PTC262756');
    assert.equal(r.valid, true);
    assert.equal(r.year, 2026);
  });

  test('accepts all agreed company type codes', () => {
    const codes = ['PTC', 'PLC', 'OPC', 'GOI', 'SGC', 'FTC', 'FLC', 'NPL', 'GAP', 'GAT', 'ULL', 'ULT'];
    for (const code of codes) {
      const r = parse(`U12345MH2020${code}012345`);
      assert.equal(r.valid, true, `expected ${code} to be valid`);
      assert.equal(r.companyTypeCode, code);
      assert.ok(r.companyType);
    }
  });

  test('allows listed GOI, SGC, PLC, FLC, GAP, ULL without warning', () => {
    for (const code of ['GOI', 'SGC', 'PLC', 'FLC', 'GAP', 'ULL']) {
      const r = parse(`L12345DL2010${code}012345`);
      assert.equal(r.valid, true);
      assert.equal(r.warnings.length, 0, `expected no warning for L+${code}`);
    }
  });
});

describe('Disputed & variant state codes (Decision 1)', () => {
  test('accepts CT and CG as valid Chhattisgarh', () => {
    for (const code of ['CT', 'CG']) {
      const r = parse(`U12345${code}2020PTC012345`);
      assert.equal(r.valid, true);
      assert.equal(r.status, 'valid');
      assert.equal(r.state, 'Chhattisgarh');
      assert.equal(r.warnings.length, 0);
    }
  });

  test('accepts UR and UT as valid Uttarakhand without warning', () => {
    for (const code of ['UR', 'UT']) {
      const r = parse(`U12345${code}2020PTC012345`);
      assert.equal(r.valid, true);
      assert.equal(r.status, 'valid');
      assert.equal(r.state, 'Uttarakhand');
      assert.equal(r.warnings.length, 0);
    }
  });

  test('accepts UK as valid Uttarakhand WITH an unusual-code warning', () => {
    const r = parse('U12345UK2020PTC012345');
    assert.equal(r.valid, true);
    assert.equal(r.status, 'warning');
    assert.equal(r.state, 'Uttarakhand');
    assert.equal(r.warnings.length, 1);
    assert.equal(r.warnings[0].code, 'UNUSUAL_STATE_CODE');
    assert.match(r.warnings[0].message, /unusual/i);
  });

  test('accepts OR and OD as valid Odisha', () => {
    for (const code of ['OR', 'OD']) {
      const r = parse(`U12345${code}2020PTC012345`);
      assert.equal(r.valid, true);
      assert.equal(r.status, 'valid');
      assert.equal(r.state, 'Odisha');
      assert.equal(r.warnings.length, 0);
    }
  });

  test('accepts TS and TG as valid Telangana', () => {
    for (const code of ['TS', 'TG']) {
      const r = parse(`U12345${code}2020PTC012345`);
      assert.equal(r.valid, true);
      assert.equal(r.status, 'valid');
      assert.equal(r.state, 'Telangana');
      assert.equal(r.warnings.length, 0);
    }
  });
});

describe('Verified RoC sub-jurisdiction codes (Decision 2)', () => {
  const realExamples = [
    ['U46909DC2026PTC474370', 'DC', 'Delhi', 'RoC Delhi-II'],
    ['U73100PN2025OPC240859', 'PN', 'Maharashtra', 'RoC Pune'],
    ['U47711MR2026PTC475851', 'MR', 'Maharashtra', 'RoC Mumbai-II (Navi Mumbai)'],
    ['U22208ME2026PTC478174', 'ME', 'Maharashtra', 'RoC Nagpur'],
    ['U56103TZ2026PTC042159', 'TZ', 'Tamil Nadu', 'RoC Coimbatore'],
    ['U68100UW2026PTC262756', 'UW', 'Uttar Pradesh', 'RoC Uttar Pradesh-II (Noida)'],
    ['U17013WR2026PTC294398', 'WR', 'West Bengal', 'RoC Kolkata-II'],
  ];

  for (const [cin, code, state, roc] of realExamples) {
    test(`accepts verified RoC code ${code} (${roc}) as valid`, () => {
      const r = parse(cin);
      assert.equal(r.valid, true);
      assert.equal(r.status, 'valid');
      assert.equal(r.stateCode, code);
      assert.equal(r.state, state);
      assert.equal(r.roc, roc);
      assert.equal(r.warnings.length, 0);
    });
  }

  test('still rejects unknown 2-letter codes like ZZ or XX and advises checking MCA', () => {
    for (const code of ['ZZ', 'XX', 'QQ']) {
      const r = parse(`U12345${code}2020PTC012345`);
      assert.equal(r.valid, false);
      assert.equal(r.status, 'invalid');
      const err = r.errors.find((e) => e.code === 'UNKNOWN_STATE_CODE');
      assert.ok(err);
      assert.match(err.fix, /mca\.gov\.in|MCA portal/i);
      assert.match(err.fix, /newly introduced/i);
    }
  });

  test('warns (does not reject) when 2026 RoC codes (DC, MR, ME, UW, WR) have year before 2026', () => {
    for (const code of ['DC', 'MR', 'ME', 'UW', 'WR']) {
      const r = parse(`U12345${code}2025PTC012345`);
      assert.equal(r.valid, true, `expected ${code} with 2025 to stay valid`);
      assert.equal(r.status, 'warning');
      assert.ok(
        r.warnings.some((w) => w.code === 'ROC_CODE_BEFORE_EFFECTIVE_YEAR'),
        `expected pre-2026 warning for ${code}`
      );
    }
  });

  test('does not warn on pre-2026 year for older RoC codes PN and TZ', () => {
    assert.equal(parse('U73100PN2025OPC240859').warnings.length, 0);
    assert.equal(parse('U62020TZ2025OPC035504').warnings.length, 0);
  });

  test('accepts 2026 examples for Delhi-I (DL), Haryana (HR), and Kolkata-I (WB)', () => {
    const dl = parse('U62099DL2026PTC473673');
    assert.equal(dl.valid, true);
    assert.equal(dl.state, 'Delhi');

    const hr = parse('U41001HR2026PTC150279');
    assert.equal(hr.valid, true);
    assert.equal(hr.state, 'Haryana');

    const wb = parse('U46201WB2026PTC290500');
    assert.equal(wb.valid, true);
    assert.equal(wb.state, 'West Bengal');
  });
});

describe('CIN validation errors & multi-error reporting', () => {
  test('catches O/0 and I/1/l mix-ups in numeric slots with exact positions and suggestion', () => {
    const r = parse('L1711OMH197IPLC01978l');
    assert.equal(r.valid, false);
    assert.equal(r.errors.length, 3);
    assert.deepEqual(
      r.errors.map((e) => e.start),
      [5, 11, 20]
    );
    assert.equal(r.suggestion, 'L17110MH1971PLC019781');
    assert.match(r.errors[0].fix, /Replace "O" with "0"/);
    assert.match(r.errors[1].fix, /Replace "I" with "1"/);
    assert.match(r.errors[2].fix, /lowercase letter "l"|Replace "l" with "1"/);
  });

  test('catches 0/O and 1/I mix-ups in letter slots', () => {
    const r = parse('L17110M01973P1C019786');
    assert.equal(r.valid, false);
    assert.ok(r.errors.some((e) => e.start === 7 && e.code === 'CHAR_CONFUSION'));
    assert.ok(r.errors.some((e) => e.start === 13 && e.code === 'CHAR_CONFUSION'));
  });

  test('reports EVERY error on a single line (listing, O/0, state, year, company type)', () => {
    const r = parse('X1711OZZ2099XYZ019786');
    assert.equal(r.valid, false);
    const codes = r.errors.map((e) => e.code);
    assert.ok(codes.includes('INVALID_LISTING_STATUS'));
    assert.ok(codes.includes('CHAR_CONFUSION'));
    assert.ok(codes.includes('UNKNOWN_STATE_CODE'));
    assert.ok(codes.includes('FUTURE_YEAR'));
    assert.ok(codes.includes('UNKNOWN_COMPANY_TYPE'));
    assert.equal(r.errors.length, 5);
  });

  test('rejects future year and implausibly old year', () => {
    const future = parse('U12345MH2027PTC012345');
    assert.equal(future.valid, false);
    assert.equal(future.errors[0].code, 'FUTURE_YEAR');

    const old = parse('U12345MH1849PTC012345');
    assert.equal(old.valid, false);
    assert.equal(old.errors[0].code, 'YEAR_TOO_OLD');
  });

  test('catches extra punctuation inside a CIN and still validates fields', () => {
    const r = parse('L17110-MH-1973-PLC-019786');
    assert.equal(r.valid, false);
    assert.equal(r.errors.filter((e) => e.code === 'EXTRA_PUNCTUATION').length, 4);
    assert.equal(r.state, 'Maharashtra');
    assert.equal(r.year, 1973);
    assert.equal(r.suggestion, 'L17110MH1973PLC019786');
  });

  test('catches wrong length and identifies short registration number', () => {
    const r = parse('U72900MH2020PTC12345');
    assert.equal(r.valid, false);
    assert.ok(r.errors.some((e) => e.code === 'WRONG_LENGTH'));
    assert.ok(r.errors.some((e) => e.code === 'WRONG_REG_LENGTH'));
  });

  test('returns one clear message quickly on very long junk lines', () => {
    const huge = 'U' + '1'.repeat(50000);
    const start = performance.now();
    const r = parse(huge);
    const elapsed = performance.now() - start;
    assert.equal(r.valid, false);
    assert.equal(r.entityType, null);
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors[0].code, 'UNRECOGNIZED_FORMAT');
    assert.match(r.errors[0].message, /L17110MH1973PLC019786/);
    assert.match(r.errors[0].message, /AAA-1234/);
    assert.ok(elapsed < 200, `expected fast parse, took ${elapsed}ms`);
  });

  test('warns on L with PTC, OPC, FTC, NPL, GAT, ULT without rejecting', () => {
    for (const code of ['PTC', 'OPC', 'FTC', 'NPL', 'GAT', 'ULT']) {
      const r = parse(`L12345MH2020${code}012345`);
      assert.equal(r.valid, true, `expected L+${code} to stay valid`);
      assert.equal(r.status, 'warning');
      assert.ok(r.warnings.some((w) => w.code === 'UNUSUAL_LISTED_TYPE'));
    }
  });

  test('warns on OPC incorporated before 2013 without rejecting', () => {
    const r = parse('U12345MH2010OPC012345');
    assert.equal(r.valid, true);
    assert.equal(r.status, 'warning');
    assert.ok(r.warnings.some((w) => w.code === 'OPC_BEFORE_2013'));
  });
});

describe('LLPIN validation', () => {
  test('accepts valid LLPIN without inventing state, year, or listing status', () => {
    const r = parse('AAA-1234');
    assert.equal(r.valid, true);
    assert.equal(r.status, 'valid');
    assert.equal(r.entityType, 'LLP');
    assert.equal(r.codeType, 'LLPIN');
    assert.equal(r.listingStatus, null);
    assert.equal(r.state, null);
    assert.equal(r.year, null);
    assert.equal(r.companyType, null);
    assert.equal(r.registrationNumber, '1234');
  });

  test('accepts lowercase LLPIN', () => {
    const r = parse('abc-5678');
    assert.equal(r.valid, true);
    assert.equal(r.status, 'valid');
  });

  test('catches missing LLPIN hyphen and suggests fix', () => {
    const r = parse('AAA1234');
    assert.equal(r.valid, false);
    assert.ok(r.errors.some((e) => e.code === 'MISSING_HYPHEN'));
    assert.equal(r.suggestion, 'AAA-1234');
  });

  test('catches wrong separator (space/underscore) in LLPIN', () => {
    const r = parse('AAA 1234');
    assert.equal(r.valid, false);
    assert.ok(r.errors.some((e) => e.code === 'WRONG_SEPARATOR'));
    assert.equal(r.suggestion, 'AAA-1234');
  });

  test('catches O/0 and I/1 mix-ups inside LLPIN', () => {
    const r = parse('A1A-12O4');
    assert.equal(r.valid, false);
    assert.equal(r.errors.length, 2);
    assert.equal(r.suggestion, 'AIA-1204');
  });

  test('warns on 0000 suffix and O/I letters in prefix without rejecting', () => {
    const r1 = parse('AAA-0000');
    assert.equal(r1.valid, true);
    assert.ok(r1.warnings.some((w) => w.code === 'LLPIN_ZERO_NUMBER'));

    const r2 = parse('AOI-1234');
    assert.equal(r2.valid, true);
    assert.ok(r2.warnings.some((w) => w.code === 'LLPIN_AMBIGUOUS_LETTER'));
  });

  test('handles wrong LLPIN prefix/number lengths clearly', () => {
    const r = parse('AA-123');
    assert.equal(r.valid, false);
    assert.ok(r.errors.some((e) => e.code === 'WRONG_LLPIN_PREFIX_LENGTH'));
    assert.ok(r.errors.some((e) => e.code === 'WRONG_LLPIN_NUMBER_LENGTH'));
  });

  test('mentions FLLPIN/FCRN hint for F01234 as one error without labelling it an Indian LLP', () => {
    const r = parse('F01234');
    assert.equal(r.valid, false);
    assert.equal(r.entityType, null);
    assert.equal(r.codeType, null);
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors[0].code, 'UNRECOGNIZED_FORMAT');
    assert.match(r.errors[0].fix, /FLLPIN/i);
  });

  test('shows one clear error with examples for junk inputs instead of a stack of errors', () => {
    const junk = [
      '+1',
      '-cmd',
      'hello',
      'hello world',
      '1234567',
      '<img src=x onerror=alert(1)>',
      '=CMD|calc',
      '=SUM(A1)',
      'BAD',
      'A'.repeat(21),
      'thisisnotavalidcode21',
    ];
    for (const s of junk) {
      const r = parse(s);
      assert.equal(r.valid, false, `expected ${s} to be invalid`);
      assert.equal(r.entityType, null, `expected no entityType for ${s}`);
      assert.equal(r.codeType, null, `expected no codeType for ${s}`);
      assert.equal(r.errors.length, 1, `expected exactly 1 error for ${s}, got ${r.errors.length}`);
      assert.equal(r.errors[0].code, 'UNRECOGNIZED_FORMAT', `expected UNRECOGNIZED_FORMAT for ${s}`);
      assert.match(r.errors[0].message, /L17110MH1973PLC019786/);
      assert.match(r.errors[0].message, /AAA-1234/);
    }
  });

  test('keeps entityType/codeType labels and detailed per-position errors on near misses', () => {
    const nearLlps = [
      ['AAA1234', 'MISSING_HYPHEN'],
      ['AAA 1234', 'WRONG_SEPARATOR'],
      ['AA-123', 'WRONG_LLPIN_PREFIX_LENGTH'],
      ['A1A-12O4', 'CHAR_CONFUSION'],
      ['AAA-12345', 'WRONG_LLPIN_NUMBER_LENGTH'],
    ];
    for (const [s, expectedCode] of nearLlps) {
      const r = parse(s);
      assert.equal(r.valid, false);
      assert.equal(r.entityType, 'LLP', `expected LLP for near miss ${s}`);
      assert.equal(r.codeType, 'LLPIN', `expected LLPIN for near miss ${s}`);
      assert.ok(r.errors.some((e) => e.code === expectedCode), `expected ${expectedCode} for ${s}`);
      assert.ok(r.errors.every((e) => e.code !== 'UNRECOGNIZED_FORMAT'));
    }

    const nearCins = [
      ['U72900MH2020PTC12345', 'WRONG_REG_LENGTH'],
      ['L17110-MH-1973-PLC-019786', 'EXTRA_PUNCTUATION'],
      ['X1711OZZ2099XYZ019786', 'UNKNOWN_STATE_CODE'],
    ];
    for (const [s, expectedCode] of nearCins) {
      const r = parse(s);
      assert.equal(r.valid, false);
      assert.equal(r.entityType, 'Company', `expected Company for near miss ${s}`);
      assert.equal(r.codeType, 'CIN', `expected CIN for near miss ${s}`);
      assert.ok(r.errors.some((e) => e.code === expectedCode), `expected ${expectedCode} for ${s}`);
      assert.ok(r.errors.every((e) => e.code !== 'UNRECOGNIZED_FORMAT'));
    }
  });
});

describe('Wrapped CIN / LLPIN extraction (never auto-corrected silently)', () => {
  test('CIN inside quotes stays invalid, highlights only quotes, and suggests bare CIN', () => {
    const r = parse('"L17110MH1973PLC019786"');
    assert.equal(r.valid, false);
    assert.equal(r.status, 'invalid');
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors[0].code, 'EXTRA_WRAPPER_TEXT');
    assert.match(r.errors[0].message, /quote/i);
    assert.equal(r.suggestion, 'L17110MH1973PLC019786');
    assert.deepEqual(
      r.errorRanges.map((rng) => [rng.start, rng.end]),
      [
        [0, 1],
        [22, 23],
      ]
    );

    const r2 = parse('\u201Caaa-1234\u201D');
    assert.equal(r2.valid, false);
    assert.equal(r2.errors.length, 1);
    assert.equal(r2.errors[0].code, 'EXTRA_WRAPPER_TEXT');
    assert.equal(r2.suggestion, 'AAA-1234');
  });

  test('CIN or LLPIN after a label like "CIN:" stays invalid and suggests bare number', () => {
    const r1 = parse('CIN: L17110MH1973PLC019786');
    assert.equal(r1.valid, false);
    assert.equal(r1.errors.length, 1);
    assert.equal(r1.errors[0].code, 'EXTRA_WRAPPER_TEXT');
    assert.match(r1.errors[0].message, /CIN:/);
    assert.equal(r1.suggestion, 'L17110MH1973PLC019786');

    const r2 = parse('LLPIN: aaa-1234');
    assert.equal(r2.valid, false);
    assert.equal(r2.errors.length, 1);
    assert.equal(r2.errors[0].code, 'EXTRA_WRAPPER_TEXT');
    assert.match(r2.errors[0].message, /LLPIN:/);
    assert.equal(r2.suggestion, 'AAA-1234');
  });

  test('CIN or LLPIN after a list number like "1." stays invalid and suggests bare number', () => {
    const r1 = parse('1. L17110MH1973PLC019786');
    assert.equal(r1.valid, false);
    assert.equal(r1.errors.length, 1);
    assert.equal(r1.errors[0].code, 'EXTRA_WRAPPER_TEXT');
    assert.match(r1.errors[0].message, /1\./);
    assert.equal(r1.suggestion, 'L17110MH1973PLC019786');

    const r2 = parse('2) AAA-1234');
    assert.equal(r2.valid, false);
    assert.equal(r2.errors.length, 1);
    assert.equal(r2.errors[0].code, 'EXTRA_WRAPPER_TEXT');
    assert.match(r2.errors[0].message, /2\)/);
    assert.equal(r2.suggestion, 'AAA-1234');
  });

  test('CIN or LLPIN next to a tab and company name stays invalid and suggests bare number', () => {
    const r1 = parse('L17110MH1973PLC019786\tReliance Industries Ltd');
    assert.equal(r1.valid, false);
    assert.equal(r1.errors.length, 1);
    assert.equal(r1.errors[0].code, 'EXTRA_WRAPPER_TEXT');
    assert.match(r1.errors[0].message, /tab/i);
    assert.match(r1.errors[0].message, /Reliance Industries Ltd/);
    assert.equal(r1.suggestion, 'L17110MH1973PLC019786');

    const r2 = parse('Acme Consulting LLP\tAAA-1234');
    assert.equal(r2.valid, false);
    assert.equal(r2.errors.length, 1);
    assert.equal(r2.errors[0].code, 'EXTRA_WRAPPER_TEXT');
    assert.match(r2.errors[0].message, /Acme Consulting LLP/);
    assert.match(r2.errors[0].message, /tab/i);
    assert.equal(r2.suggestion, 'AAA-1234');
  });

  test('multiple CINs or LLPINs on one line get no suggestion and tell user to split lines', () => {
    const cases = [
      'L17110MH1973PLC019786 AAA-1234',
      'L17110MH1973PLC019786, U72900DL2019PTC349962',
      'AAA-1234 / BBB-5678',
      'L17110MH1973PLC019786 / U12345ZZ2099XYZ123456',
    ];
    for (const s of cases) {
      const r = parse(s);
      assert.equal(r.valid, false, `expected ${s} to be invalid`);
      assert.equal(r.status, 'invalid');
      assert.equal(r.entityType, null, `expected no single entityType for ${s}`);
      assert.equal(r.codeType, null, `expected no single codeType for ${s}`);
      assert.equal(r.suggestion, null, `expected no suggestion for ${s}, got ${r.suggestion}`);
      assert.equal(r.errors.length, 1);
      assert.equal(r.errors[0].code, 'MULTIPLE_CODES');
      assert.match(r.errors[0].message, /on its own line/i);
    }
  });

  test('ordinary junk and invalid wrapped numbers get no suggestion', () => {
    const noSuggest = [
      '+1',
      '-cmd',
      'hello',
      '"hello"',
      '1. hello world',
      'CIN: not-a-code',
      '<img src=x onerror=alert(1)>',
      '=SUM(A1)',
      'CIN: U12345ZZ2099XYZ123456',
      'XL17110MH1973PLC019786Z',
    ];
    for (const s of noSuggest) {
      const r = parse(s);
      assert.equal(r.valid, false, `expected ${s} to be invalid`);
      assert.equal(r.suggestion, null, `expected no suggestion for ${s}, got ${r.suggestion}`);
    }
  });
});

describe('Batch parsing, blank lines, duplicates & performance', () => {
  test('ignores blank lines, preserves line numbers, warns on case-insensitive duplicates', () => {
    const input = '\nL17110MH1973PLC019786\n\n  l17110mh1973plc019786  \nAAA-1234\nBAD\n';
    const { results, summary } = parseBatch(input, { currentYear: YEAR });
    assert.equal(summary.total, 4);
    assert.equal(summary.valid, 3);
    assert.equal(summary.invalid, 1);
    assert.equal(summary.warnings, 1);

    assert.equal(results[0].lineNumber, 2);
    assert.equal(results[0].duplicateOf, null);

    assert.equal(results[1].lineNumber, 4);
    assert.equal(results[1].valid, true);
    assert.equal(results[1].status, 'warning');
    assert.equal(results[1].duplicateOf, 2);
    assert.ok(results[1].warnings.some((w) => w.code === 'DUPLICATE_LINE'));

    assert.equal(results[2].lineNumber, 5);
    assert.equal(results[3].lineNumber, 6);
  });

  test('parses 5,000+ lines quickly', () => {
    const lines = Array.from({ length: 5500 }, (_, i) =>
      i % 3 === 0 ? 'L17110MH1973PLC019786' : i % 3 === 1 ? 'AAA-1234' : 'U12345ZZ2099XYZ123456'
    ).join('\n');
    const start = performance.now();
    const { summary } = parseBatch(lines, { currentYear: YEAR });
    const elapsed = performance.now() - start;
    assert.equal(summary.total, 5500);
    assert.ok(elapsed < 500, `expected <500ms for 5,500 lines, took ${elapsed}ms`);
  });
});

describe('CSV & Copy export formula injection protection', () => {
  test('shared neutralizeFormula prefixes =, +, -, @, tab, and CR with single quote', () => {
    assert.equal(neutralizeFormula('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(neutralizeFormula('+1+1'), "'+1+1");
    assert.equal(neutralizeFormula('-cmd'), "'-cmd");
    assert.equal(neutralizeFormula('@alert'), "'@alert");
    assert.equal(neutralizeFormula('\t=1'), "'\t=1");
    assert.equal(neutralizeFormula('\r=1'), "'\r=1");
    assert.equal(neutralizeFormula('AAA-1234'), 'AAA-1234');
  });

  test('csvEscape uses shared guard and RFC 4180 quoting', () => {
    assert.equal(csvEscape('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(csvEscape('+1+1'), "'+1+1");
    assert.equal(csvEscape('-cmd'), "'-cmd");
    assert.equal(csvEscape('@alert'), "'@alert");
    assert.equal(csvEscape('=HYPERLINK("x","y")'), '"\'=HYPERLINK(""x"",""y"")"');
  });

  test('builds valid CSV with header and formula-safe user input', () => {
    const { results } = parseBatch('=CMD|calc\nAAA-1234', { currentYear: YEAR });
    const csv = buildCsv(results);
    const lines = csv.split('\r\n');
    assert.equal(lines.length, 3);
    assert.ok(lines[0].startsWith('Line,Input,Status,'));
    assert.ok(lines[1].includes("'=CMD|calc"));
    assert.ok(lines[2].includes('AAA-1234'));
  });

  test('buildCopyText neutralizes =, +, -, @ cells identically to CSV', () => {
    const { results } = parseBatch('=SUM(A1)\n+1\n-cmd\n@alert\nAAA-1234', { currentYear: YEAR });
    const tsv = buildCopyText(results);
    const lines = tsv.split('\n');
    assert.equal(lines.length, 6);
    assert.equal(lines[1].split('\t')[1], "'=SUM(A1)");
    assert.equal(lines[2].split('\t')[1], "'+1");
    assert.equal(lines[3].split('\t')[1], "'-cmd");
    assert.equal(lines[4].split('\t')[1], "'@alert");
    assert.equal(lines[5].split('\t')[1], 'AAA-1234');
  });
});
