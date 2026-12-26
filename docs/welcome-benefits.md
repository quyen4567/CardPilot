# Supplementary welcome benefits

The daily offer check uses the same public product text and the existing review issue.
For ordinary product pages, inspect each row's `benefitVerification.fields` in the
run artifact for expected terms, observed amount, excerpt and status. Source and
observation time are on the parent row. The original archived reports stay unchanged.

## Owner review

- Review changed terms and possible new promotions first. Check the same application
  channel and linked terms, including qualifying purchases and the redemption window.
  Keep alternative offers separate. Excerpts are evidence for review only.
- Missing evidence, changed URLs, blocked requests and dates needing review do not
  establish expiration. Keep the last approved record and date. A rendered retry
  is available on eligible direct pages when the existing fallback is enabled.
- Confirm removal manually from explicit issuer terms or a reviewed replacement
  offer for that channel. Record the prior snapshot, source and review date in an
  owner-approved catalog change. Leave the actual end date unknown if unspecified.
  Recheck all related numerical fields and run the existing release checks.
- No changes to rankings or fee calculations are made by these diagnostics.
  In particular, Bevy already counts its statement credit, Hilton uses estimated
  lodging savings, and restricted travel credits and Bilt Cash stay separate.

## Maintaining coverage

In the December 25 catalog, 26 active cards have monitoring definitions. Earner Plus
uses its dedicated two-channel checker and updater guard in production. The other
25 use the common checks. Fixed Amex disclosure checks retain their existing path.
Shared comparison pages still require manual review.

`welcomeBenefits(card)` builds the monitoring fields from existing numbers and
card-specific terms. Edit the rules in `scripts/welcome-benefits.mjs` when changing
terms stored only in prose or introducing another structure. Add positive, missing
and changed examples to `scripts/test-welcome-benefits.mjs` and run `npm test`.
The generic scan recognizes common promotional credit phrases. It cannot discover
every new benefit or infer terms outside the product text.

## Public-page review on December 25, 2026

- Venture 8302 carries no current stays credit. Its prior snapshot is used for the
  regression. Venture X Business 7201 ties the promotional credit to the higher
  spending tier, separately from the annual credit.
- Bevy 8112 couples the statement credit to the points offer. Boundless 8016
  advertises separate semiannual airline credits. Hilton 7111, 8109 and 8110
  advertise a free night with points. Never use an anniversary night as evidence.
- United and IHG extra-user bonuses require the qualifying action. The Bilt
  Palladium welcome credit is distinct from its recurring Bilt Cash. Discover
  matches eligible earnings separately from its primary statement credit.
- Air France KLM 8408 has a broad issuer catalog URL. The product-specific
  promotion should be reconfirmed on the selected channel before changing that
  URL or refreshing the record. Unrelated catalog text is insufficient evidence.
