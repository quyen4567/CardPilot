import {normalize} from './check-offers.mjs';

// Owner notifications use the raw reports as evidence and leave their verification decisions intact.
const DAY_MS = 86_400_000;
function dateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return NaN;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : NaN;
}
function offerChannel(value) {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:') return null;
  return url.origin + url.pathname.replace(/\/+$/, '') + url.search;
}

export function ownerQueue(card, row, checkedAt, updaterReview) {
  const fields = row?.fieldVerification?.fields;
  if (!row || !card.issuerUrl || row.httpStatus !== 200 ||
      ['blocked_by_issuer', 'broken', 'unmonitored'].includes(row.status)) return 'source_failure';
  if (row.detectedOffer?.changed || row.fieldVerification?.queue === 'possible_change' ||
      Object.values(fields ?? {}).some(field => field.status === 'differs')) return 'material_discrepancy';
  if (row.status === 'verified' && !updaterReview) return 'automatically_verified';

  const checked = Date.parse(checkedAt);
  const verified = dateOnly(card.verifiedDate);
  const manual = dateOnly(card.offerSourceCheckedDate);
  const expires = dateOnly(card.offerExpires);
  if (Number.isFinite(expires) && checked >= expires + DAY_MS) return 'verification_due';
  if (card.verified === true && ((Number.isFinite(verified) && checked - verified > 30 * DAY_MS) ||
      (Number.isFinite(manual) && checked - manual > 30 * DAY_MS))) return 'verification_due';

  if (updaterReview && updaterReview.reason !== row.issues?.join('; ') &&
      !(row.source === 'shared-issuer-page' &&
        updaterReview.reason === 'Shared issuer page requires manual offer review.'))
    return 'evidence_review';

  const source = offerChannel(card.offerSourceUrl);
  const manualCurrent = card.verified === true &&
    ['official-issuer', 'official-public-source'].includes(card.confidence) &&
    ['verified-current', 'no-standard-public-sub', 'first-year-cashback-match', 'invitation-waitlist'].includes(card.offerState) &&
    manual <= verified && verified <= checked && checked - manual <= 30 * DAY_MS;
  const allowedExtractionIssue = issue =>
    /^Verification is \d+ days old\.$/.test(issue) ||
    ['Offer terms could not be independently extracted with high confidence.',
      'Product section matched on a shared issuer page; manual review required.'].includes(issue);

  if (!manualCurrent || row.status !== 'needs_review' || !fields ||
      card.reviewReason || card.reviewOpenedDate || (card.offerExpires && !Number.isFinite(expires)) ||
      Object.values(fields).some(field => field.status === 'catalog_missing') ||
      row.missingTerms?.length || (row.issues ?? []).some(issue => !allowedExtractionIssue(issue)))
    return 'evidence_review';

  if (!source || source !== offerChannel(row.url) || source !== offerChannel(row.finalUrl) ||
      source !== offerChannel(card.issuerUrl)) return 'monitoring_source_review';

  const candidates = row.detectedOffer?.candidates ?? [];
  if (candidates.length && !candidates.some(candidate =>
    candidate.bonus === card.bonus && candidate.spend === card.spend &&
    candidate.spendPeriod && normalize(candidate.spendPeriod) === normalize(card.spendPeriod)))
    return 'evidence_review';

  return 'manual_current_extraction_limited';
}

export function buildOwnerReview(catalog, offer, auto) {
  const cards = catalog.cards.filter(card => card.status !== 'closed-new');
  const results = new Map(offer.results.map(row => [row.id, row]));
  const reviews = new Map(auto.reviews.map(row => [row.id, row]));
  const statuses = new Set(['verified', 'needs_review', 'blocked_by_issuer', 'broken', 'unmonitored']);
  if (catalog.catalogVersion !== offer.catalogVersion || offer.checkedAt !== auto.checkedAt ||
      !Number.isFinite(Date.parse(offer.checkedAt)) ||
      results.size !== offer.results.length || results.size !== cards.length ||
      cards.some(card => !statuses.has(results.get(card.id)?.status)) ||
      reviews.size !== auto.reviews.length || reviews.size !== auto.needsHumanReview ||
      [...reviews.keys()].some(id => !results.has(id)))
    throw new Error('The offer reports do not cover the same catalog and check.');

  const queues = {
    source_failure: [], material_discrepancy: [], verification_due: [],
    monitoring_source_review: [], evidence_review: [],
    manual_current_extraction_limited: [], automatically_verified: []
  };
  for (const card of cards) {
    const row = results.get(card.id);
    const updaterReview = reviews.get(card.id);
    const queue = ownerQueue(card, row, offer.checkedAt, updaterReview);
    queues[queue].push({card, row, updaterReview});
  }
  const {manual_current_extraction_limited, automatically_verified, ...actionable} = queues;
  return {queues, actionableCount: Object.values(actionable).reduce((sum, rows) => sum + rows.length, 0)};
}

const queueLabels = {
  source_failure: 'Urgent issuer source failures',
  material_discrepancy: 'Possible material offer changes',
  verification_due: 'Verification due',
  monitoring_source_review: 'Monitored and reviewed sources differ',
  evidence_review: 'Unresolved extraction or catalog evidence',
  manual_current_extraction_limited: 'Current manual verification with extraction limitations',
  automatically_verified: 'Fully verified by automation'
};

function reviewLine(queue, {card, row, updaterReview}) {
  const name = `- **${card.issuer} — ${card.name}**`;
  const fieldSummary = row.fieldVerification?.summary;
  const automaticIssue = row.issues?.join('; ');
  const updaterIssue = updaterReview?.reason;
  if (queue === 'source_failure' && row.httpStatus >= 500) {
    return `${name} (HTTP ${row.httpStatus}, temporary issuer error)`;
  }
  if (queue === 'verification_due') {
    const day = row.checkedAt?.slice(0, 10);
    const reason = day && card.offerExpires < day ? `Offer expired ${card.offerExpires}` :
      `Verification date ${card.verifiedDate ?? 'unknown'}, official source checked ${card.offerSourceCheckedDate ?? 'unknown'}`;
    return `${name} — ${reason}`;
  }
  if (queue === 'monitoring_source_review') {
    return `${name} — Compare the monitored product page with the catalog’s reviewed offer source.`;
  }
  if (queue === 'manual_current_extraction_limited') {
    return `${name} — Official source checked ${card.offerSourceCheckedDate}. ${fieldSummary ||
      row.detectedOffer?.reason || automaticIssue || 'Automated evidence is incomplete.'}`;
  }
  const differences = Object.entries(row.fieldVerification?.fields ?? {})
    .filter(([, field]) => field.status === 'differs')
    .map(([key, field]) => {
      const labels = {bonus: 'bonus', spend: 'minimum spend', spendPeriod: 'qualification period',
        af: 'annual fee', firstYearAnnualFee: 'first-year annual fee'};
      return `${labels[key] ?? key}: catalog ${field.expected ?? 'none'}, observed ${field.observed ?? 'none'}`;
    });
  const detail = [...new Set([fieldSummary, ...differences, automaticIssue, updaterIssue,
    row.detectedOffer?.reason].filter(Boolean))];
  const status = queue === 'source_failure' ? ` (${row.httpStatus ? `HTTP ${row.httpStatus}` : row.status})` : '';
  return `${name}${status}${detail.length ? ` — ${detail.join(' · ')}` : ''}`;
}

// Presentation only. Keep all source failures actionable in the workflow.
function accessGroups(items) {
  const groups = new Map();
  for (const item of items) {
    const {card, row, updaterReview} = item;
    const checked = Date.parse(row.checkedAt);
    if (!card.issuer || !card.issuerUrl || row.url !== card.issuerUrl ||
        row.status !== 'blocked_by_issuer' || ![401,403,406,429].includes(row.httpStatus) ||
        !Number.isFinite(checked) || row.issues?.length || row.detectedOffer ||
        row.fieldVerification?.queue !== 'source_unavailable' ||
        Object.values(row.fieldVerification.fields ?? {}).some(f => !['missing','not_applicable'].includes(f.status)) ||
        row.missingTerms?.length || card.reviewReason || card.reviewOpenedDate ||
        (updaterReview && (updaterReview.detectedOffer || updaterReview.reason !== 'Issuer offer could not be reconfirmed.')) ||
        (card.offerExpires && !(checked < dateOnly(card.offerExpires) + DAY_MS)) ||
        [card.verifiedDate, card.offerSourceCheckedDate].some(date => {
          const age = checked - dateOnly(date);
          return !(age >= 0 && age <= 30 * DAY_MS);
        })) continue;
    const key = JSON.stringify([card.issuer, row.httpStatus, row.checkedAt]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()].filter(group => group.length > 1);
}

export function renderOwnerReview({queues, actionableCount}, {summary = false} = {}) {
  const entries = Object.entries(queues);
  const groups = summary ? [] : accessGroups(queues.source_failure ?? []);
  const grouped = new Set(groups.flat());
  const lines = [`- Offers requiring owner action: ${actionableCount}`];
  if (groups.length) lines.push(`- Review items after grouping: ${actionableCount - grouped.size + groups.length}`);
  for (const [queue, items] of entries) {
    if (summary || !['manual_current_extraction_limited', 'automatically_verified'].includes(queue)) {
      lines.push(`- ${queueLabels[queue]}: ${items.length}`);
    }
  }
  for (const [queue, items] of entries) {
    if (!items.length || queue === 'automatically_verified' ||
        (!summary && queue === 'manual_current_extraction_limited')) continue;
    lines.push('', `### ${queueLabels[queue]}`, '');
    for (const item of items) if (!grouped.has(item)) lines.push(reviewLine(queue, item));
    if (queue === 'source_failure') for (const group of groups) {
      const [{card, row}] = group;
      lines.push('', `- **${card.issuer} — HTTP ${row.httpStatus}** · ${group.length} offers unresolved. Check issuer access on the next scheduled run. If still blocked, compare official terms manually. Verification dates unchanged.`,
        '', '<details><summary>Individual card diagnostics</summary>', '');
      for (const entry of group) {
        const c = entry.card;
        lines.push(`${reviewLine(queue, entry)} · ID ${c.id} · verified ${c.verifiedDate} · source checked ${c.offerSourceCheckedDate}`);
      }
      lines.push('', '</details>', '');
    }
  }
  return lines.join('\n');
}
