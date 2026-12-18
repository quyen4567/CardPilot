import assert from 'node:assert/strict';
import {buildOwnerReview, ownerQueue, renderOwnerReview} from './offer-owner-review.mjs';

const now = '2026-12-17T18:59:39.272Z';
const base = {id: 1, name: 'Test Business Card', issuer: 'Test Bank', issuerUrl: 'https://issuer.test/card?offer=public', offerSourceUrl: 'https://issuer.test/card?offer=public',
  verified: true, verifiedDate: '2026-12-16', offerSourceCheckedDate: '2026-12-16', confidence: 'official-issuer',
  offerState: 'verified-current', bonus: 100000, spend: 8000, spendPeriod: '3 months'};
const issue = 'Offer terms could not be independently extracted with high confidence.';
const row = {id: 1, status: 'needs_review', source: 'direct-product-page', httpStatus: 200, url: base.issuerUrl, finalUrl: base.issuerUrl,
  issues: [issue], missingTerms: [], detectedOffer: {changed: false},
  fieldVerification: {fields: {bonus: {status: 'match'}, af: {status: 'missing'}}}};
const cases = [
  ['missing annual fee', {}, {}, 'manual_current_extraction_limited'],
  ['31-day-old manual verification', {verifiedDate:'2026-11-16',offerSourceCheckedDate:'2026-11-16'}, {}, 'verification_due'],
  ['30-day boundary starts at UTC midnight', {verifiedDate:'2026-11-17',offerSourceCheckedDate:'2026-11-17'}, {}, 'verification_due'],
  ['30-day boundary at exactly midnight', {verifiedDate:'2026-11-17',offerSourceCheckedDate:'2026-11-17'}, {}, 'manual_current_extraction_limited','2026-12-17T00:00:00Z'],
  ['expiry', {offerExpires:'2026-12-16'}, {}, 'verification_due'],
  ['same-day expiry', {offerExpires:'2026-12-17'}, {}, 'manual_current_extraction_limited'],
  ['future date', {verifiedDate:'2026-12-18',offerSourceCheckedDate:'2026-12-18'}, {}, 'evidence_review'],
  ['invalid calendar date', {verifiedDate:'2026-11-31',offerSourceCheckedDate:'2026-11-31'}, {}, 'evidence_review'],
  ['automatic provenance', {confidence:'high'}, {}, 'evidence_review'],
  ['open manual task', {reviewReason:'Check targeted terms'}, {}, 'evidence_review'],
  ['changed bonus', {}, {detectedOffer:{changed:true}}, 'material_discrepancy'],
  ['changed ongoing fee', {}, {fieldVerification:{fields:{af:{status:'differs'}}}}, 'material_discrepancy'],
  ['changed first-year fee', {}, {fieldVerification:{fields:{firstYearAnnualFee:{status:'differs'}}}}, 'material_discrepancy'],
  ['block with fresh verification', {}, {status:'blocked_by_issuer',httpStatus:429}, 'source_failure'],
  ['broken', {}, {status:'broken',httpStatus:404}, 'source_failure'],
  ['issuer 503', {}, {httpStatus:503}, 'source_failure'],
  ['no issuer source', {issuerUrl:null}, {}, 'source_failure'],
  ['redirect to a different offer channel', {}, {finalUrl:'https://issuer.test/card?offer=other'}, 'monitoring_source_review'],
  ['disclosures on another page', {offerSourceUrl:'https://issuer.test/terms'}, {}, 'monitoring_source_review'],
  ['expected terms missing', {}, {missingTerms:['100000']}, 'evidence_review'],
  ['only ambiguous conflicting candidate', {}, {detectedOffer:{candidates:[{bonus:90000,spend:8000,spendPeriod:'3 months'}]}}, 'evidence_review'],
  ['ambiguous with matching candidate', {}, {detectedOffer:{candidates:[{bonus:90000,spend:8000,spendPeriod:'3 months'},{bonus:100000,spend:8000,spendPeriod:'90 days'}]}}, 'manual_current_extraction_limited'],
  ['current full automation', {}, {status:'verified'}, 'automatically_verified']
];
for (const [name, edits, evidence, expected, at] of cases) {
  assert.equal(ownerQueue({...base,...edits},{...row,...evidence},at ?? now,null),expected,name);
}
const catalog={catalogVersion:'test',cards:[base]};
const offer={catalogVersion:'test',checkedAt:now,results:[row]};
const auto={checkedAt:now,needsHumanReview:1,reviews:[{id:1,reason:issue}]};
assert.equal(buildOwnerReview(catalog,offer,auto).actionableCount,0);
assert.equal(buildOwnerReview(catalog,offer,{...auto,reviews:[{id:1,reason:'Independent updater safeguard'}]}).actionableCount,1);
assert.throws(()=>buildOwnerReview(catalog,offer,{...auto,checkedAt:'2026-12-16T00:00:00.000Z'}));
assert.throws(()=>buildOwnerReview(catalog,{...offer,results:[]},auto));
const quiet = buildOwnerReview(catalog, offer, auto);
assert.match(renderOwnerReview(quiet, {summary: true}), /Official source checked 2026-12-16/);
assert.doesNotMatch(renderOwnerReview(quiet), /Current manual verification/);
assert.equal(quiet.queues.manual_current_extraction_limited[0].row, row);

const mixed = buildOwnerReview(
  {...catalog, cards: [base, {...base, id: 2}]},
  {...offer, results: [row, {...row, id: 2, status: 'blocked_by_issuer', httpStatus: 403}]},
  auto
);
assert.equal(mixed.actionableCount, 1);
assert.match(renderOwnerReview(mixed), /HTTP 403/);
assert.equal(mixed.queues.manual_current_extraction_limited.length, 1);
const material = buildOwnerReview(catalog, {...offer, results: [{
  ...row, fieldVerification: {fields: {af: {status: 'differs', expected: 95, observed: 150}}}
}]}, auto);
assert.match(renderOwnerReview(material), /annual fee: catalog 95, observed 150/);
assert.equal(material.queues.material_discrepancy.length, 1);
console.log('Owner offer review notification tests passed');
