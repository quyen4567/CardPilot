// Diagnostics for reviewers. The checker and publisher use the original verification fields.
const fieldLabels = {
  bonus: 'bonus amount',
  spend: 'minimum spend',
  spendPeriod: 'qualification period',
  af: 'ongoing annual fee',
  firstYearAnnualFee: 'first-year annual fee'
};

function compareField(expected, observed, normalize, optional = false) {
  let status;
  if (observed == null || observed === '') {
    status = optional && expected == null ? 'not_applicable' : 'missing';
  } else if (expected == null && !optional) {
    status = 'catalog_missing';
  } else {
    status = normalize(observed) === normalize(expected) ? 'match' : 'differs';
  }
  return {status, expected: expected ?? null, observed: observed ?? null};
}

export function addFieldDiagnostics(result, card, normalizePeriod) {
  const detected = result.detectedOffer ?? {};
  const number = value => value == null ? null : Number(value);
  const fields = {
    bonus: compareField(card.bonus, detected.bonus, number),
    spend: compareField(card.spend, detected.spend, number),
    spendPeriod: compareField(card.spendPeriod, detected.spendPeriod, normalizePeriod),
    af: compareField(card.af, detected.af, number),
    firstYearAnnualFee: compareField(card.firstYearAnnualFee, detected.firstYearAnnualFee, number, true)
  };
  const bonusMatches = ['bonus', 'spend', 'spendPeriod'].every(key => fields[key].status === 'match');
  const differences = Object.keys(fields).filter(key => fields[key].status === 'differs');
  const missingFees = ['af', 'firstYearAnnualFee'].filter(key => fields[key].status === 'missing');
  const complexOffer = ![undefined, null, 'standard-spend'].includes(card.offerRequirementType) ||
    /statement credit|certificate|free night|\+ credit/i.test(card.unit ?? '');
  const hasOtherIssues = (result.issues ?? []).some(issue =>
    !/^Verification is \d+ days old\.$/.test(issue) &&
    issue !== 'The recorded offer needs a fresh check.' &&
    issue !== 'Offer terms could not be independently extracted with high confidence.');
  const detail = [];
  let queue = 'other_review';

  if (result.status === 'verified') {
    queue = 'verified';
  } else if (result.status !== 'needs_review' || result.httpStatus !== 200) {
    queue = 'source_unavailable';
  } else {
    if (bonusMatches) detail.push('Extracted bonus, spend and period match the catalog');
    if (missingFees.length) detail.push('Missing fee evidence: ' + missingFees.map(key => fieldLabels[key]).join(', '));
    if (result.benefitVerification?.issues.length) {
      queue = differences.length || detected.changed || result.benefitVerification.fields.some(
        f=>['differs','new_candidate'].includes(f.status)) ? 'possible_change' : 'additional_terms_review';
      detail.push('Review supplementary welcome terms');
    } else if (differences.length || detected.changed) {
      queue = 'possible_change';
      detail.push('Possible change: ' + (differences.map(key => fieldLabels[key]).join(', ') || 'review detected terms'));
    } else if (bonusMatches && (complexOffer || result.missingTerms?.length)) {
      queue = 'additional_terms_review';
      detail.push('Additional offer terms need review');
    } else if (bonusMatches && missingFees.length && result.source === 'direct-product-page' &&
      card.issuerUrlVerified && !hasOtherIssues) {
      queue = 'fee_evidence_missing';
    }
  }

  return {...result, fieldVerification: {fields, queue, summary: detail.join('. ')}};
}

export function summarizeFieldDiagnostics(results) {
  const countsByQueue = {};
  const ongoingFeeEvidenceByStatus = {};
  for (const {fieldVerification: {queue, fields}} of results) {
    countsByQueue[queue] = (countsByQueue[queue] ?? 0) + 1;
    const feeStatus = fields.af.status;
    ongoingFeeEvidenceByStatus[feeStatus] = (ongoingFeeEvidenceByStatus[feeStatus] ?? 0) + 1;
  }
  return {countsByQueue, ongoingFeeEvidenceByStatus};
}
