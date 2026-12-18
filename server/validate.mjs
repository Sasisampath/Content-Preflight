// Checks on what a model returns. A model's output is a suggestion; these functions decide
// whether it is backed by text that is really in the documents. Pure functions, unit-tested.
const squash = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const loose = (text) => squash(text).toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-');

/** True when `quote` appears in `text`, ignoring case, line breaks and typographic quote marks. */
export function quoted(quote, text) {
  const q = loose(quote);
  return q.length >= 3 && loose(text).includes(q);
}

/** Numbers, prices, times and dates mentioned in a piece of text, normalised for comparison. */
export function figures(text) {
  const found = new Set();
  for (const m of String(text ?? '').matchAll(/\d{1,2}[:.]\d{2}\s?(?:[ap]\.?m\.?)?|\d[\d,]*(?:\.\d+)?/gi)) found.add(m[0].toLowerCase().replace(/[,\s.]|(?<=\d)\.(?=\d{2}\b)/g, '').replace(/^0+(?=\d)/, ''));
  return found;
}

/** Figures in `text` that appear in none of the `sources`. A grounded explanation has none. */
export function unsupportedFigures(text, sources) {
  const allowed = new Set(sources.flatMap((source) => [...figures(source)]));
  return [...figures(text)].filter((figure) => !allowed.has(figure));
}

/** Gemini's reading of an image or scan: keep the transcription, and keep only claims whose quote is in it. */
export function checkReading(raw) {
  const pages = (Array.isArray(raw?.pages) ? raw.pages : []).map((page) => String(page?.text ?? '')).filter((text) => text.trim());
  const text = pages.join('\n\n');
  const claims = [], dropped = [];
  for (const claim of Array.isArray(raw?.claims) ? raw.claims : []) {
    const entry = { category: String(claim?.category ?? 'other'), subject: squash(claim?.subject), value: squash(claim?.value), quote: squash(claim?.quote) };
    (entry.quote && quoted(entry.quote, text) ? claims : dropped).push(entry);
  }
  return { pages, text, claims, dropped, legible: raw?.legible !== false && text.trim().length > 0, notes: squash(raw?.notes) };
}

/**
 * OpenAI's meaning review. Each judgement must point at a real approved passage and quote real
 * words from the statement and from that passage, and may not bring in a figure of its own.
 * Anything else is discarded and counted. Whatever survives is still only a prompt for a person:
 * `needsReview` is always true, and `certain` is true only when the model said "high".
 */
export function checkReview(raw, statements, passages) {
  const kept = [], discarded = [];
  for (const item of Array.isArray(raw?.reviews) ? raw.reviews : []) {
    const statement = statements.find((entry) => entry.id === item?.statementId);
    const passage = passages.find((entry) => entry.id === item?.passageId);
    const relation = ['contradicts', 'changes_meaning', 'agrees', 'unrelated', 'unclear'].includes(item?.relation) ? item.relation : 'unclear';
    const problem = !statement ? 'unknown statement'
      : relation === 'unrelated' || relation === 'unclear' ? null
      : !passage ? 'no approved passage named'
      : !quoted(item.statementQuote, statement.text) ? 'quote is not in the statement'
      : !quoted(item.approvedQuote, passage.text) ? 'quote is not in the approved source'
      : unsupportedFigures(item.explanation, [statement.text, passage.text]).length ? 'explanation uses a figure that is in neither text'
      : null;
    const entry = { statementId: item?.statementId, passageId: passage?.id ?? null, relation, confidence: ['high', 'medium', 'low'].includes(item?.confidence) ? item.confidence : 'low', statementQuote: squash(item?.statementQuote), approvedQuote: squash(item?.approvedQuote), explanation: squash(item?.explanation) };
    if (problem) discarded.push({ ...entry, problem });
    else if (relation !== 'unrelated' && relation !== 'unclear') kept.push({ ...entry, certain: entry.confidence === 'high', needsReview: true });
  }
  return { kept, discarded };
}

/**
 * Gemini's visual comparison. A difference is kept only when it describes both images.
 * Its boxes are kept only when they are real regions inside the image; without both boxes,
 * or below "high" confidence, the difference is marked uncertain.
 */
export function checkComparison(raw) {
  const box = (value) => {
    if (!Array.isArray(value) || value.length !== 4 || value.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return null;
    const [y0, x0, y1, x1] = value.map((n) => Math.min(1000, Math.max(0, n)));
    return y1 - y0 >= 5 && x1 - x0 >= 5 ? [y0, x0, y1, x1] : null;
  };
  const differences = [], dropped = [];
  for (const item of Array.isArray(raw?.differences) ? raw.differences : []) {
    const entry = { aspect: squash(item?.aspect) || 'other', reference: squash(item?.reference), candidate: squash(item?.candidate), severity: item?.severity === 'major' ? 'major' : 'minor', confidence: ['high', 'medium', 'low'].includes(item?.confidence) ? item.confidence : 'low', referenceBox: box(item?.referenceBox), candidateBox: box(item?.candidateBox) };
    if (!entry.reference || !entry.candidate || loose(entry.reference) === loose(entry.candidate)) { dropped.push(entry); continue; }
    entry.certain = entry.confidence === 'high' && Boolean(entry.referenceBox && entry.candidateBox);
    entry.needsReview = true;
    differences.push(entry);
  }
  return { comparable: raw?.comparable !== false, differences, dropped, matches: (Array.isArray(raw?.matches) ? raw.matches : []).map(squash).filter(Boolean).slice(0, 5), notes: squash(raw?.notes) };
}

/** An explanation may only use figures that are in the finding it explains. */
export function checkExplanation(raw, finding) {
  const explanation = squash(raw?.explanation);
  const sources = [finding.excerpt, finding.approvedExcerpt, finding.reason, finding.claimValue, finding.approvedValue, finding.proposedCorrection];
  const stray = unsupportedFigures(explanation, sources);
  return { explanation: stray.length || !explanation ? null : explanation, rewrite: squash(raw?.rewrite) || null, problem: !explanation ? 'empty explanation' : stray.length ? 'uses figures that are not in the evidence: ' + stray.join(', ') : null };
}

/** A routed question must name one of the approved facts and be one of the question shapes the engine answers. */
export function checkRoute(raw, facts) {
  const fact = facts.find((entry) => entry.id === raw?.factId);
  const question = squash(raw?.question);
  if (!fact || !question || !/\?$/.test(question)) return null;
  return { factId: fact.id, question };
}

/** Visible text of a fetched web page, for checking that quoted words are really on it. */
export function pageText(html) {
  return squash(String(html ?? '').replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'").replace(/&ndash;|&mdash;/g, '-').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))));
}

/**
 * Online results come in two grades, and they are never mixed up:
 *   "evidence" — this server fetched the page and found the quoted words in its text;
 *   "lead"     — the search returned a real, reachable link, but the page content was not confirmed.
 * A verdict with no reachable link at all is not accepted. Nothing is invented or repaired.
 * `pages` maps each source URL to the text this server fetched from it (or null if it could not).
 */
export function checkOnline(raw, pages) {
  const text = squash(raw?.text).replace(/\(\[[^\]]*\]\([^)]*\)\)|\[[^\]]*\]\([^)]*\)/g, '').replace(/\s+([.,;])/g, '$1').trim();
  const label = /^(SUPPORTED|CONTRADICTED|NOT FOUND)\s*[:.\-–—]?\s*/i.exec(text);
  const quotes = (Array.isArray(raw?.quotes) ? raw.quotes : []).map(squash).filter((quote) => quote.split(' ').length >= 3);
  const reachable = (Array.isArray(raw?.sources) ? raw.sources : []).filter((source) => pages && Object.hasOwn(pages, source.url) && pages[source.url] !== false);
  const sources = reachable.map((source) => {
    const content = typeof pages[source.url] === 'string' ? pages[source.url] : '';
    const quote = quotes.find((candidate) => quoted(candidate, content)) ?? null;
    return { url: source.url, title: source.title, site: source.site, grade: quote ? 'evidence' : 'lead', quote: quote ? quote.split(' ').slice(0, 15).join(' ') : null };
  });
  let verdict = !label ? 'unclear' : label[1].toUpperCase() === 'SUPPORTED' ? 'supported' : label[1].toUpperCase() === 'CONTRADICTED' ? 'contradicted' : 'not_found';
  let note = null;
  if ((verdict === 'supported' || verdict === 'contradicted') && !sources.length) { note = 'The search gave a verdict but no link that could be opened, so it is not accepted.'; verdict = 'not_found'; }
  const grade = verdict === 'not_found' || verdict === 'unclear' ? 'none' : sources.some((source) => source.grade === 'evidence') ? 'evidence' : 'lead';
  return { verdict, grade, summary: verdict === 'not_found' && note ? '' : label ? text.slice(label[0].length) : text, sources: verdict === 'not_found' ? [] : sources, unopened: (raw?.sources?.length ?? 0) - reachable.length, note };
}
