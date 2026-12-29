# CIN & LLPIN Checker

- **Live app (GitHub Pages):** https://sandeep17022005.github.io/CIN-checker/
- **Repository:** https://github.com/Sandeep17022005/CIN-checker

A zero-dependency, client-side web app for validating and decoding Indian **Corporate Identity Numbers (CIN)** and **Limited Liability Partnership Identification Numbers (LLPIN)** in bulk. Built with plain HTML, CSS, and ES modules so it deploys directly on GitHub Pages with no backend and no build step.

> **Important:** A valid result means the **format** is correct — not that the company or LLP actually exists, is active, or is listed today. Always verify live status on the official MCA portal ([mca.gov.in](https://www.mca.gov.in/)).

---

## Quick Start

### Run locally
Because the app uses ES modules (`<script type="module">`), serve the folder over HTTP instead of opening `index.html` via `file://`:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

### Run tests
Uses Node's built-in test runner (`node:test` and `node:assert/strict`) — zero packages to install:

```bash
npm test
# or: node --test parser.test.js
```

### Deploy on GitHub Pages
1. Push the repository to GitHub.
2. Go to **Settings → Pages**.
3. Set **Source** to deploy from the `main` branch, root folder (`/`).
4. Save — your static page is live with no build step.

---

## Architecture

```text
CIN/
├── index.html       # Semantic HTML shell, labels, empty state, live regions
├── styles.css       # Calm, responsive layout (table >= 900px, cards < 900px, works down to 360px)
├── data.js          # State/RoC codes, company type codes, constants, sample input
├── parser.js        # Pure ES module (no DOM): parseLine, parseBatch, neutralizeFormula, csvEscape, buildCsv, buildCopyText
├── ui.js            # DOM rendering (textContent only, never innerHTML) & events
├── parser.test.js   # Unit tests (node:test)
├── package.json     # Only { "type": "module" } + test script (zero dependencies)
└── README.md        # Rules, sources, decisions, limitations
```

### Trace of one example
1. User pastes `L17110MH1973PLC019786` into `#input-codes` in `index.html`.
2. `ui.js` debounces typing (120 ms) and calls `parseBatch(text)` from `parser.js`.
3. `parseBatch` splits lines, skips blanks (keeping 1-based original line numbers), calls `parseLine(line)` for each, checks case-insensitive duplicates, and computes `{ total, valid, invalid, warnings }`.
4. `parseLine` uses linear positional character scanning (no backtracking regexes), looks up `STATE_CODES` and `COMPANY_TYPES` from `data.js`, returns structured fields + `errors` + `warnings` + merged `errorRanges` + optional `suggestion`.
5. `ui.js` builds table rows (desktop) and cards (mobile) with `document.createElement` and `textContent` / `createTextNode` only, rendering in chunks of 100 rows so 5,000+ lines never freeze the browser.

---

## Format Rules

### CIN — 21 characters
`[L/U][5-digit industry][2-letter state/RoC][4-digit year][3-letter company type][6-digit reg. no.]`

| Positions (1-indexed) | Field | Validation rule |
| :---: | :--- | :--- |
| 1 | Listing status | `L` (Listed) or `U` (Unlisted) |
| 2–6 | Industry (NIC) code | 5 ASCII digits (`0–9`). `99999` is accepted (used by legacy companies such as `L99999MH1863PLC000002`). |
| 7–8 | State / RoC code | 2 letters from `STATE_CODES` in `data.js` |
| 9–12 | Year of incorporation | 4 digits, `1850` to current calendar year (Act XLIII of 1850 was India's first Joint Stock Companies Act; oldest real MCA CIN found is from `1863`). Future or `< 1850` years are errors. |
| 13–15 | Company type | 3 letters from `COMPANY_TYPES` in `data.js` |
| 16–21 | Registration number | 6 ASCII digits (`0–9`) |

### LLPIN — 8 characters (`AAA-1234`)
| Positions (1-indexed) | Field | Validation rule |
| :---: | :--- | :--- |
| 1–3 | Letter prefix | 3 ASCII letters (`A–Z`). Warning (not error) if `O` or `I` is present. |
| 4 | Separator | Required hyphen `-` |
| 5–8 | Sequential number | 4 ASCII digits (`0–9`). Warning (not error) on `0000`. |

LLPINs encode **no** state, year, or listing status — those columns stay blank (`—`) and are never invented. Note that many third-party guides describe LLPIN as "7-character" (counting only alphanumeric characters); including the hyphen, it is 8 characters.

---

## Validation Decisions & Warnings

- **Normalization without silent correction:** Leading/trailing spaces are trimmed, lowercase is accepted silently, blank lines are ignored. Invalid lines stay invalid; when a clean fix exists (e.g. `O` → `0`, missing hyphen), a `suggestion` is shown with an explicit **Use suggestion** button.
- **Every error reported on a line (for near misses):** For lines that resemble a CIN or LLPIN, positional checking continues across all slots so a single bad line reports every mistake (exact position, found char, expected rule, plain-English fix). Lines that do not resemble a CIN or LLPIN at all return one clear `UNRECOGNIZED_FORMAT` error showing what was expected, with examples (`L17110MH1973PLC019786` and `AAA-1234`), and no guessed entity type.
- **O/0 and I/1/l mix-ups:** Preserves original case when scanning so lowercase `l` in a numeric slot is specifically flagged as confused with `1`.
- **Extra punctuation / internal spaces / invisible chars:** Caught at exact positions (e.g., `L17110-MH-1973-PLC-019786`, `\u200B`, `\u00A0`).
- **Warnings (never rejected):**
  - `L` (Listed) with `PTC`, `OPC`, `FTC`, `NPL`, `GAT`, or `ULT` (equity listing is normally restricted, though rare debt-listed cases exist).
  - `OPC` with incorporation year `< 2013` (introduced by Companies Act, 2013).
  - State code `UK` (mapped to Uttarakhand with warning — unusual in a CIN; MCA typically uses `UR` or `UT`).
  - Newly introduced Feb 2026 RoC codes (`DC`, `MR`, `ME`, `UW`, `WR`) paired with incorporation year `< 2026`.
  - LLPIN suffix `0000` or prefix containing `O`/`I`.
  - Duplicate lines across a batch (case-insensitive after trim; cites first line number).
- **Unknown 2-letter state/RoC code:** Treated as an error, and the fix message explicitly advises checking `mca.gov.in` in case it is a newly introduced RoC code.
- **Security:**
  - Zero `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or `document.write`. All user text renders via `textContent` / `createTextNode`.
  - Both CSV export (`csvEscape`) and **Copy results** (`buildCopyText`) share `neutralizeFormula`, prefixing cells that start with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'` to guard against spreadsheet formula injection.

---

## Sources & Evidence Quality

> **Verification note (29 Dec 2026):** All 14 example CINs below were re-confirmed via web search indexing against company-name records on aggregators (ZaubaCorp, FalconEbiz, Tracxn). **Not directly opened in a browser from this environment:** `https://www.mca.gov.in/`, the eGazette PDF (`egazette.gov.in`), the PIB release (`pib.gov.in`), `ddvat.gov.in`, and individual aggregator/blog pages — verify those directly if you need primary PDF copies.

### Primary Government Sources *(cited via search summaries; PDFs not opened directly here)*
- **eGazette of India (`egazette.gov.in`)** — Amending Notification **S.O. 6112(E)** (dated 30 Dec 2025), issued under Section 396(1)–(2) of the Companies Act, 2013, deferring the effective date of **S.O. 4850(E)** (dated 23 Oct 2025 / published 24 Oct 2025) from 1 January 2026 to **16 February 2026**.
- **Press Information Bureau (`pib.gov.in`)** — Official press release describing the reorganised territorial districts for Delhi-I, Delhi-II, Haryana, UP-I, UP-II, Mumbai-I, Mumbai-II, Nagpur, Kolkata-I, and Kolkata-II.

> **Source-quality caveat:** The Gazette notifications and PIB release establish the **RoC offices, districts, and effective date (16 Feb 2026)**, **not** the internal 2-letter CIN abbreviations themselves. Those 2-letter CIN mappings rest on corporate-data **aggregator sources** (listed below).

### Aggregator & Secondary Sources *(indexed company/guide summaries; pages not opened directly here)*
- **FalconEbiz** — `U43123MR2026PTC484154` (*Nirmanlaya Infra Pvt Ltd*), `U68100UW2026PTC262756` (*Adyone Realty Pvt Ltd*), `U17013WR2026PTC294398` (*Meetel Pvt Ltd*), `U56103TZ2026PTC042159` (*Casa Frosta Pvt Ltd*), `U46201WB2026PTC290500` (*Al Thika Universal Pvt Ltd*), and state-code update notes (`OR`/`OD`, `TG`/`TS`, `UR`/`UT`).
- **ZaubaCorp** — `L17110MH1973PLC019786` (*Reliance Industries Ltd*), `L99999MH1863PLC000002` (*The Bombay Burmah Trading Corporation Ltd*), `U47711MR2026PTC475851` (*Mrigaraj Globe Trade Pvt Ltd*), `U73100PN2025OPC240859` (*Rankston (OPC) Pvt Ltd*), `U62020TZ2025OPC035504` (*Kribensys Technologies (OPC) Pvt Ltd*).
- **Tracxn** — `U46909DC2026PTC474370` (*Diptorya Ventures Pvt Ltd*), `U22208ME2026PTC478174` (*Aquvyra Polyplast Pvt Ltd*), `U62099DL2026PTC473673` (*1Bizstack Pvt Ltd*), `U41001HR2026PTC150279` (*M Kumar Infrastructure Pvt Ltd*).
- **Wikipedia**, **TaxGuru**, **CS Pratik**, **Razorpay**, **IncorpX**, **Preeti Aggarwal**, **ddvat.gov.in** — CIN structure, company type codes, and legacy state codes (named only; no unverified deep URLs linked).

### Evidence Status for Reorganised & Special State/RoC Codes

| Code(s) | State / RoC Office | Status in Checker | Evidence Level |
| :--- | :--- | :--- | :--- |
| `CT`, `CG` | Chhattisgarh | Valid | Aggregators / secondary guides (sources disagree between `CT` and `CG`) |
| `UR`, `UT` | Uttarakhand | Valid | Aggregators / secondary guides (`UR` legacy, `UT` newer) |
| `UK` | Uttarakhand | Valid **with warning** | Secondary guides only (ISO/vehicle code; unusual in CIN) |
| `OR`, `OD` | Odisha | Valid | Aggregators (`OR` legacy, `OD` newer) |
| `TS`, `TG` | Telangana | Valid | Aggregators (`TS` MCA / state; `TG` ISO code) |
| `DN`, `DD` | Dadra & Nagar Haveli / Daman & Diu | Valid | Legacy pre-2020 codes retained on existing CINs |
| `LA` | Ladakh | Valid | Formed Oct 2019; present in newer lists |
| `DC` | Delhi — RoC Delhi-II | Valid (warn if year `< 2026`) | **Aggregator only** (`U46909DC2026PTC474370`, *Diptorya Ventures Pvt Ltd*, Tracxn) |
| `MR` | Maharashtra — RoC Mumbai-II (Navi Mumbai) | Valid (warn if year `< 2026`) | **Aggregator only** (`U47711MR2026PTC475851`, *Mrigaraj Globe Trade Pvt Ltd*, ZaubaCorp; `U43123MR2026PTC484154`, *Nirmanlaya Infra Pvt Ltd*, FalconEbiz) |
| `ME` | Maharashtra — RoC Nagpur | Valid (warn if year `< 2026`) | **Aggregator only** (`U22208ME2026PTC478174`, *Aquvyra Polyplast Pvt Ltd*, Tracxn) |
| `UW` | Uttar Pradesh — RoC UP-II (Noida) | Valid (warn if year `< 2026`) | **Aggregator only** (`U68100UW2026PTC262756`, *Adyone Realty Pvt Ltd*, FalconEbiz) |
| `WR` | West Bengal — RoC Kolkata-II | Valid (warn if year `< 2026`) | **Aggregator only** (`U17013WR2026PTC294398`, *Meetel Pvt Ltd*, FalconEbiz) |
| `PN` | Maharashtra — RoC Pune | Valid | **Aggregator only** (`U73100PN2025OPC240859`, *Rankston (OPC) Pvt Ltd*, ZaubaCorp) |
| `TZ` | Tamil Nadu — RoC Coimbatore | Valid | **Aggregator only** (`U56103TZ2026PTC042159`, *Casa Frosta Pvt Ltd*, FalconEbiz; `U62020TZ2025OPC035504`, *Kribensys Technologies (OPC) Pvt Ltd*, ZaubaCorp) |
| `DL` | Delhi — RoC Delhi-I | Valid | **Aggregator only** (`U62099DL2026PTC473673`, *1Bizstack Pvt Ltd*, Tracxn) |
| `HR` | Haryana — RoC Haryana | Valid | **Aggregator only** (`U41001HR2026PTC150279`, *M Kumar Infrastructure Pvt Ltd*, Tracxn) |
| `WB` | West Bengal — RoC Kolkata-I | Valid | **Aggregator only** (`U46201WB2026PTC290500`, *Al Thika Universal Pvt Ltd*, FalconEbiz) |
| `MH` | Maharashtra — RoC Mumbai-I | Valid | Secondary guides report `MH` retained; **no verbatim post-Feb 2026 `RoC-Mumbai I` CIN captured** |
| `UP` | Uttar Pradesh — RoC UP-I (Kanpur) | Valid | Secondary guides report `UP` retained; **no verbatim post-Feb 2026 `RoC-UP I` CIN captured** |

### Where Sources Disagreed
- **Chhattisgarh (`CT` vs `CG`):** Both accepted as valid.
- **Uttarakhand (`UR` vs `UT` vs `UK`):** `UR` and `UT` accepted as valid; `UK` accepted with warning.
- **`FLC` meaning:** Most compliance sources (TaxGuru, Razorpay, Preeti Aggarwal) define `FLC` as *Financial Lease Company (Public)*. One Wikipedia-derived summary described it as a foreign company branch; we follow the majority compliance definition.
- **LLPIN `O`/`I` prefix exclusion:** One blog claims MCA avoids `O` and `I` in LLPIN prefixes; without an official MCA circular, we allow them with a warning rather than rejecting.
- **Dadra & Nagar Haveli / Daman & Diu:** One aggregator mistakenly paired `DL` (Delhi) with `DN`. Excluded — `DL` maps strictly to Delhi.

---

## Limitations
- **No live MCA lookup:** Purely client-side format validation; cannot verify whether an entity exists, is active, struck off, converted, or currently listed/delisted.
- **No NIC industry description lookup:** Validates that positions 2–6 are 5 digits, without mapping legacy NIC-1998/2004/2008 codes to activity names.
- **No Foreign LLPIN (FLLPIN) or FCRN validation:** Codes like `F01234` are flagged as invalid with a helpful note pointing out they use a separate format.
- **No check digit:** Neither Indian CINs nor LLPINs include a mathematical check digit, so a transposed valid digit (e.g. `019786` → `019768`) still passes format validation.
- **No persistent storage:** Pasted data stays strictly in memory for privacy and resets on page reload.
