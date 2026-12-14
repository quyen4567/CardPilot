# Card details, keeper estimates and application links

The main comparison shows issuer welcome-bonus economics, required spend, annual fee and earning rates. Coupon-style benefits and portal incentives stay inside Offer details. Existing verified Citi relationship statement credits remain part of personalized first-year fee calculations; renewal credits are counted separately in the keeper check.

## Keeper check

The optional `profile.keeperCredits[cardId]` is the user's annual dollar value of credits they would use for existing purchases. It defaults to zero and persists only in local storage. Exclude one-time bonuses, portal incentives and any relationship credit already applied automatically. The keeper refinement sorts by usable credits plus qualifying renewal relationship credits minus the annual fee. It is a fee-offset comparison, not a full estimate of annual rewards, and does not affect welcome-bonus rankings. Annual-fee and eligibility filters still apply.

## Hot tips

Each card may have `hotTips: [{text, url, reviewedDate, expires?}]`. Tips are displayed only in card details, never added to ranking calculations. URLs must be HTTPS. Tips hide after seven days without review, or after a known expiration. The review window is internal freshness control, not an issuer offer expiration. Do not publish a fixed Rakuten amount without verifying the user's available channel. Paid hot-tip links require a separate compensation disclosure before adding them; currently tips use unpaid destinations.

## Partner links

No affiliate/referral links are configured in this change. Once a real approved partner destination is available, an offer may have:

- `partnerOffer.url`: approved HTTPS application URL; no embedded credentials.
- `partnerOffer.type`: `affiliate` or `referral`.
- `partnerOffer.verifiedDate`: date a reviewer checked both linked application terms and issuer terms.
- `partnerOffer.eligibilityEquivalent: true`: reviewer confirmation that eligibility and channel restrictions match.
- `partnerOffer.terms`: a snapshot of the card's bonus, unit, spend, spendPeriod, af, firstYearAnnualFee, bonusCashExtra, welcomeFreeNights, bonusIsCertificate, bonusRestricted and spendQualifiedBonus fields (include any that exist).
- `partnerOffer.offerExpires`: optional known end date.

The renderer uses a partner destination only when the record is fresh (seven days), the card offer passes existing quality checks, and the compared terms match. A different offer, stale review, failed validation or variable public bonus falls back to the issuer. Better partner offers require updating and verifying the main offer record first; do not silently substitute weaker terms to monetize. Compensation is disclosed alongside a paid application link, which also retains an issuer-direct option. Partner metadata never enters ranking functions. There is no click tracking or added account/cloud requirement.

Run `npm test` and both catalog validators before submitting changes.

## Local and regional issuer scope

Local, regional and branch-only offers are excluded from Find a Card, Browse Cards, saved-card recommendations and application links. Keep issuer/card records available in existing-card lookup and wallet history; never delete user data to change discovery scope. Use `issuerScope` or `distributionScope` (`local`, `regional`, or `branch-only`) when adding a geographically limited offer, or the existing `regional` status. The issuer exclusion also covers PNC, California Bank & Trust/Amazing, Zions and Skyla even if an imported record loses its scope flag. Nationwide membership cards retain their separate eligibility checks; this policy does not promise approval or avoid all hard inquiries. Run `node scripts/test-issuer-scope.mjs` after changing scope rules.
