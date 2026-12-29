/**
 * Browser rendering and event wiring for the CIN & LLPIN Checker.
 *
 * - Strictly uses DOM APIs with textContent / createTextNode (never innerHTML).
 * - Renders in chunks of 100 rows so 5,000+ line pastes stay responsive.
 * - Imports pure validation logic from parser.js and sample data from data.js.
 */

import { MAX_INLINE_HIGHLIGHT_LENGTH, SAMPLE_LINES } from './data.js';
import { parseBatch, buildCsv, buildCopyText } from './parser.js';

const RENDER_CHUNK_SIZE = 100;
const INPUT_DEBOUNCE_MS = 120;

const el = {
  textarea: document.getElementById('input-codes'),
  btnExample: document.getElementById('btn-example'),
  btnEmptyExample: document.getElementById('btn-empty-example'),
  btnClear: document.getElementById('btn-clear'),
  inputMeta: document.getElementById('input-meta'),
  toolbar: document.getElementById('toolbar'),
  filterButtons: Array.from(document.querySelectorAll('.filter-btn')),
  countAll: document.getElementById('count-all'),
  countValid: document.getElementById('count-valid'),
  countWarning: document.getElementById('count-warning'),
  countInvalid: document.getElementById('count-invalid'),
  overlapNote: document.getElementById('warning-overlap-note'),
  btnCopy: document.getElementById('btn-copy'),
  btnCsv: document.getElementById('btn-csv'),
  announcer: document.getElementById('status-announcer'),
  toast: document.getElementById('action-toast'),
  emptyState: document.getElementById('empty-state'),
  filterEmpty: document.getElementById('filter-empty'),
  btnResetFilter: document.getElementById('btn-reset-filter'),
  tableWrap: document.getElementById('table-wrap'),
  tbody: document.getElementById('results-tbody'),
  cardsWrap: document.getElementById('cards-wrap'),
  loadMoreBar: document.getElementById('load-more-bar'),
  showingLabel: document.getElementById('showing-label'),
  btnLoadMore: document.getElementById('btn-load-more'),
  btnLoadAll: document.getElementById('btn-load-all'),
};

const state = {
  results: [],
  summary: { total: 0, valid: 0, invalid: 0, warnings: 0 },
  filter: 'all',
  visibleLimit: RENDER_CHUNK_SIZE,
  expandedLines: new Set(),
  debounceTimer: null,
  toastTimer: null,
};

function makeNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 3000);
}

function announce(message) {
  el.announcer.textContent = '';
  // Next microtask ensures screen readers detect repeated announcements
  requestAnimationFrame(() => {
    el.announcer.textContent = message;
  });
}

function buildStatusBadge(status) {
  if (status === 'valid') {
    const b = makeNode('span', 'badge badge-valid');
    const icon = makeNode('span', '', '\u2713');
    icon.setAttribute('aria-hidden', 'true');
    b.append(icon, document.createTextNode(' Valid'));
    return b;
  }
  if (status === 'warning') {
    const b = makeNode('span', 'badge badge-warning');
    const icon = makeNode('span', '', '\u26A0');
    icon.setAttribute('aria-hidden', 'true');
    b.append(icon, document.createTextNode(' Warning'));
    return b;
  }
  const b = makeNode('span', 'badge badge-invalid');
  const icon = makeNode('span', '', '\u2715');
  icon.setAttribute('aria-hidden', 'true');
  b.append(icon, document.createTextNode(' Invalid'));
  return b;
}

/**
 * Render the input string with faulty character ranges wrapped in <mark class="bad-char">.
 * Caps inline rendering for very long lines unless the user clicks "Show full line".
 */
function buildHighlightedCode(result) {
  const wrapper = makeNode('div');
  const code = makeNode('div', 'code-display');
  const str = result.trimmed;
  const isExpanded = state.expandedLines.has(result.lineNumber);
  const needsTrunc = str.length > MAX_INLINE_HIGHLIGHT_LENGTH && !isExpanded;

  if (needsTrunc) {
    const headLen = 120;
    const tailLen = 40;
    code.append(
      document.createTextNode(
        `${str.slice(0, headLen)} \u2026 ${str.slice(str.length - tailLen)}`
      )
    );
    wrapper.append(code);

    const note = makeNode('div', 'trunc-note');
    note.append(
      makeNode('span', '', `Long line (${str.length.toLocaleString()} characters) truncated for readability.`)
    );
    const toggleBtn = makeNode('button', 'btn-inline', 'Show full line');
    toggleBtn.type = 'button';
    toggleBtn.addEventListener('click', () => {
      state.expandedLines.add(result.lineNumber);
      renderView();
    });
    note.append(toggleBtn);
    wrapper.append(note);
    return wrapper;
  }

  const ranges = result.errorRanges || [];
  if (ranges.length === 0) {
    code.textContent = str;
  } else {
    let cursor = 0;
    for (const r of ranges) {
      if (r.start > cursor) {
        code.append(document.createTextNode(str.slice(cursor, r.start)));
      }
      const mark = makeNode('mark', 'bad-char', str.slice(r.start, r.end));
      if (r.message) mark.title = r.message;
      code.append(mark);
      cursor = r.end;
    }
    if (cursor < str.length) {
      code.append(document.createTextNode(str.slice(cursor)));
    }
  }
  wrapper.append(code);

  if (str.length > MAX_INLINE_HIGHLIGHT_LENGTH && isExpanded) {
    const note = makeNode('div', 'trunc-note');
    note.append(makeNode('span', '', `Showing all ${str.length.toLocaleString()} characters.`));
    const collapseBtn = makeNode('button', 'btn-inline', 'Collapse');
    collapseBtn.type = 'button';
    collapseBtn.addEventListener('click', () => {
      state.expandedLines.delete(result.lineNumber);
      renderView();
    });
    note.append(collapseBtn);
    wrapper.append(note);
  }

  return wrapper;
}

/**
 * Replace a single line inside the textarea (preserving all other lines)
 * when the user explicitly clicks "Use suggestion".
 */
function applySuggestion(lineNumber, suggestedValue) {
  const lines = el.textarea.value.split('\n');
  const idx = lineNumber - 1;
  if (idx < 0 || idx >= lines.length) return;
  lines[idx] = suggestedValue;
  el.textarea.value = lines.join('\n');
  runParse();
  showToast(`Updated line ${lineNumber} to ${suggestedValue}`);
}

function buildDiagnostics(result) {
  const container = document.createDocumentFragment();

  if (result.errors.length > 0 || result.warnings.length > 0) {
    const list = makeNode('ul', 'issues-list');

    for (const err of result.errors) {
      const li = makeNode('li', 'issue-item issue-error');
      li.append(makeNode('span', 'issue-pos', `${err.posLabel}:`));
      li.append(document.createTextNode(err.message));
      if (err.fix) {
        li.append(makeNode('span', 'issue-fix', `Fix: ${err.fix}`));
      }
      list.append(li);
    }

    for (const warn of result.warnings) {
      const li = makeNode('li', 'issue-item issue-warning');
      li.append(makeNode('span', 'issue-pos', 'Warning:'));
      li.append(document.createTextNode(warn.message));
      list.append(li);
    }

    container.append(list);
  }

  if (result.suggestion) {
    const row = makeNode('div', 'suggestion-row');
    row.append(makeNode('span', '', 'Did you mean:'));
    row.append(makeNode('span', 'suggestion-code', result.suggestion));
    const applyBtn = makeNode('button', 'btn-inline', 'Use suggestion');
    applyBtn.type = 'button';
    applyBtn.addEventListener('click', () => applySuggestion(result.lineNumber, result.suggestion));
    row.append(applyBtn);
    container.append(row);
  }

  return container;
}

function formatStateDisplay(result) {
  if (!result.state) return { main: '\u2014', sub: null, muted: true };
  if (result.roc) {
    return { main: result.state, sub: `${result.roc} (${result.stateCode})`, muted: false };
  }
  return { main: result.state, sub: result.stateCode, muted: false };
}

function formatTypeDisplay(result) {
  if (!result.companyType) return { main: '\u2014', sub: null, muted: true };
  return { main: result.companyType, sub: result.companyTypeCode, muted: false };
}

function buildTableRow(result) {
  const tr = makeNode('tr');

  // Line #
  const tdLine = makeNode('td', 'col-line', String(result.lineNumber));
  tr.append(tdLine);

  // Input + highlight + issues
  const tdInput = makeNode('td', 'col-input');
  tdInput.append(buildHighlightedCode(result));
  tdInput.append(buildDiagnostics(result));
  tr.append(tdInput);

  // Status
  const tdStatus = makeNode('td', 'col-status');
  tdStatus.append(buildStatusBadge(result.status));
  tr.append(tdStatus);

  // Entity
  const tdEntity = makeNode('td', 'col-entity');
  if (result.entityType) {
    tdEntity.textContent = result.entityType;
    if (result.codeType) tdEntity.append(makeNode('span', 'sub-meta', result.codeType));
  } else {
    tdEntity.className = 'col-entity cell-muted';
    tdEntity.textContent = '\u2014';
  }
  tr.append(tdEntity);

  // Listing
  const tdListing = makeNode('td', 'col-listing');
  if (result.listingStatus) {
    tdListing.textContent = result.listingStatus;
    if (result.listingCode) tdListing.append(makeNode('span', 'sub-meta', result.listingCode));
  } else {
    tdListing.className = 'col-listing cell-muted';
    tdListing.textContent = '\u2014';
  }
  tr.append(tdListing);

  // State / RoC
  const tdState = makeNode('td', 'col-state');
  const st = formatStateDisplay(result);
  tdState.textContent = st.main;
  if (st.muted) tdState.classList.add('cell-muted');
  if (st.sub) tdState.append(makeNode('span', 'sub-meta', st.sub));
  tr.append(tdState);

  // Year
  const tdYear = makeNode('td', 'col-year');
  if (result.year !== null) {
    tdYear.textContent = String(result.year);
  } else {
    tdYear.classList.add('cell-muted');
    tdYear.textContent = '\u2014';
  }
  tr.append(tdYear);

  // Company Type
  const tdType = makeNode('td', 'col-type');
  const ty = formatTypeDisplay(result);
  tdType.textContent = ty.main;
  if (ty.muted) tdType.classList.add('cell-muted');
  if (ty.sub) tdType.append(makeNode('span', 'sub-meta', ty.sub));
  tr.append(tdType);

  return tr;
}

function buildCardField(label, main, sub, spanTwo = false, muted = false) {
  const wrap = makeNode('div', spanTwo ? 'card-field span-2' : 'card-field');
  wrap.append(makeNode('dt', '', label));
  const dd = makeNode('dd', muted ? 'cell-muted' : '', main);
  if (sub) dd.append(makeNode('span', 'sub-meta', sub));
  wrap.append(dd);
  return wrap;
}

function buildCard(result) {
  const article = makeNode('article', 'result-card');

  const top = makeNode('div', 'card-top');
  top.append(makeNode('span', 'card-line', `Line ${result.lineNumber}`));
  top.append(buildStatusBadge(result.status));
  article.append(top);

  article.append(buildHighlightedCode(result));
  article.append(buildDiagnostics(result));

  const dl = makeNode('dl', 'card-details');
  dl.append(
    buildCardField(
      'Entity',
      result.entityType || '\u2014',
      result.codeType || null,
      false,
      !result.entityType
    )
  );
  dl.append(
    buildCardField(
      'Listing',
      result.listingStatus || '\u2014',
      result.listingCode || null,
      false,
      !result.listingStatus
    )
  );

  const st = formatStateDisplay(result);
  dl.append(buildCardField('State / RoC', st.main, st.sub, false, st.muted));

  dl.append(
    buildCardField(
      'Year',
      result.year !== null ? String(result.year) : '\u2014',
      null,
      false,
      result.year === null
    )
  );

  const ty = formatTypeDisplay(result);
  dl.append(buildCardField('Company Type', ty.main, ty.sub, true, ty.muted));

  article.append(dl);
  return article;
}

function getFilteredResults() {
  switch (state.filter) {
    case 'valid':
      return state.results.filter((r) => r.valid);
    case 'warning':
      return state.results.filter((r) => r.warnings.length > 0);
    case 'invalid':
      return state.results.filter((r) => !r.valid);
    default:
      return state.results;
  }
}

function updateSummaryUi() {
  const { total, valid, invalid, warnings } = state.summary;
  el.countAll.textContent = total.toLocaleString();
  el.countValid.textContent = valid.toLocaleString();
  el.countWarning.textContent = warnings.toLocaleString();
  el.countInvalid.textContent = invalid.toLocaleString();

  el.inputMeta.textContent = total === 1 ? '1 non-blank line' : `${total.toLocaleString()} non-blank lines`;
  el.btnClear.disabled = el.textarea.value.length === 0;

  for (const btn of el.filterButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filter === state.filter));
  }

  if (warnings > 0) {
    el.overlapNote.textContent = `Note: Valid count (${valid.toLocaleString()}) includes lines with warnings that still pass format checks. Warnings (${warnings.toLocaleString()}) lists every line with a warning.`;
    el.overlapNote.hidden = false;
  } else {
    el.overlapNote.hidden = true;
  }
}

function renderView() {
  updateSummaryUi();

  if (state.results.length === 0) {
    el.toolbar.hidden = true;
    el.emptyState.hidden = false;
    el.filterEmpty.hidden = true;
    el.tableWrap.hidden = true;
    el.cardsWrap.hidden = true;
    el.loadMoreBar.hidden = true;
    el.tbody.textContent = '';
    el.cardsWrap.textContent = '';
    return;
  }

  el.toolbar.hidden = false;
  el.emptyState.hidden = true;

  const filtered = getFilteredResults();
  if (filtered.length === 0) {
    el.filterEmpty.hidden = false;
    el.tableWrap.hidden = true;
    el.cardsWrap.hidden = true;
    el.loadMoreBar.hidden = true;
    el.tbody.textContent = '';
    el.cardsWrap.textContent = '';
    return;
  }

  el.filterEmpty.hidden = true;
  el.tableWrap.hidden = false;
  el.cardsWrap.hidden = false;

  const slice = filtered.slice(0, state.visibleLimit);

  // Batch DOM writes with DocumentFragment for smooth updates
  const rowFrag = document.createDocumentFragment();
  const cardFrag = document.createDocumentFragment();
  for (const r of slice) {
    rowFrag.append(buildTableRow(r));
    cardFrag.append(buildCard(r));
  }

  el.tbody.textContent = '';
  el.tbody.append(rowFrag);

  el.cardsWrap.textContent = '';
  el.cardsWrap.append(cardFrag);

  const remaining = filtered.length - slice.length;
  if (remaining > 0) {
    el.loadMoreBar.hidden = false;
    el.showingLabel.textContent = `Showing ${slice.length.toLocaleString()} of ${filtered.length.toLocaleString()} lines`;
    const nextBatch = Math.min(RENDER_CHUNK_SIZE, remaining);
    el.btnLoadMore.textContent = `Show ${nextBatch} more`;
  } else {
    el.loadMoreBar.hidden = true;
  }
}

function runParse() {
  const { results, summary } = parseBatch(el.textarea.value);
  state.results = results;
  state.summary = summary;
  state.visibleLimit = RENDER_CHUNK_SIZE;
  state.expandedLines.clear();
  renderView();
  if (summary.total > 0) {
    announce(
      `Checked ${summary.total} lines: ${summary.valid} valid, ${summary.warnings} with warnings, ${summary.invalid} invalid.`
    );
  }
}

async function copyResults() {
  const rows = getFilteredResults();
  if (rows.length === 0) return;
  const text = buildCopyText(rows);
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const temp = document.createElement('textarea');
      temp.value = text;
      temp.setAttribute('readonly', '');
      temp.style.position = 'fixed';
      temp.style.left = '-9999px';
      document.body.append(temp);
      temp.select();
      document.execCommand('copy');
      temp.remove();
    }
    showToast(`Copied ${rows.length.toLocaleString()} row${rows.length === 1 ? '' : 's'} to clipboard.`);
    announce(`Copied ${rows.length} rows to clipboard.`);
  } catch {
    showToast('Could not copy automatically — please use Download CSV instead.');
  }
}

function downloadCsv() {
  const rows = getFilteredResults();
  if (rows.length === 0) return;
  const csv = buildCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const suffix = state.filter === 'all' ? 'all' : state.filter;
  a.href = url;
  a.download = `cin-llpin-check-${suffix}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Downloaded CSV with ${rows.length.toLocaleString()} row${rows.length === 1 ? '' : 's'}.`);
}

function loadExample() {
  el.textarea.value = SAMPLE_LINES;
  state.filter = 'all';
  runParse();
  el.textarea.focus();
}

// Event Listeners
el.textarea.addEventListener('input', () => {
  el.btnClear.disabled = el.textarea.value.length === 0;
  if (state.debounceTimer) clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(runParse, INPUT_DEBOUNCE_MS);
});

el.btnExample.addEventListener('click', loadExample);
el.btnEmptyExample.addEventListener('click', loadExample);

el.btnClear.addEventListener('click', () => {
  if (state.debounceTimer) clearTimeout(state.debounceTimer);
  el.textarea.value = '';
  state.filter = 'all';
  runParse();
  el.textarea.focus();
});

for (const btn of el.filterButtons) {
  btn.addEventListener('click', () => {
    state.filter = btn.dataset.filter;
    state.visibleLimit = RENDER_CHUNK_SIZE;
    renderView();
  });
}

el.btnResetFilter.addEventListener('click', () => {
  state.filter = 'all';
  state.visibleLimit = RENDER_CHUNK_SIZE;
  renderView();
});

el.btnLoadMore.addEventListener('click', () => {
  state.visibleLimit += RENDER_CHUNK_SIZE;
  renderView();
});

el.btnLoadAll.addEventListener('click', () => {
  state.visibleLimit = getFilteredResults().length;
  renderView();
});

el.btnCopy.addEventListener('click', copyResults);
el.btnCsv.addEventListener('click', downloadCsv);

// Initial render
renderView();
