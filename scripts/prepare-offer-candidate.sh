#!/usr/bin/env bash
set -euo pipefail

report_dir=$(realpath "$1")
candidate_dir=$(realpath "$2")
repo_root=$(git rev-parse --show-toplevel)
base_sha=$(git rev-parse HEAD)
work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT

# Always start from the exact monitored commit, with reports created by this run.
git -C "$repo_root" show "$base_sha:cards.json" > "$work_dir/base.json"
cp "$work_dir/base.json" "$work_dir/cards.json"
node --input-type=module - "$report_dir" "$work_dir/base.json" <<'JS'
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const [, , reportDir, catalogPath] = process.argv;
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const catalog = read(catalogPath);
const offer = read(join(reportDir, 'offer-report.json'));
const links = read(join(reportDir, 'link-report.json'));
const active = catalog.cards.filter(card => card.status !== 'closed-new');
const linked = catalog.cards.filter(card => card.issuerUrl);

for (const [report, expected] of [[offer, active], [links, linked]]) {
  assert.equal(report.catalogVersion, catalog.catalogVersion, 'Report belongs to a different catalog');
  const age = Date.now() - Date.parse(report.checkedAt);
  assert(age >= -5 * 60_000 && age <= 24 * 60 * 60_000, 'Missing or stale monitoring timestamp');
  assert.deepEqual(report.results.map(row => String(row.id)).sort(),
    expected.map(card => String(card.id)).sort(), 'Incomplete or duplicate report results');
}
assert.equal(links.broken, 0, 'Link checker reported broken sources');
assert(links.results.every(row => row.ok === true), 'Link checker reported a failed result');
assert.equal(offer.counts?.broken, 0, 'Offer checker reported broken sources');
assert(offer.results.every(row => ['verified', 'needs_review', 'blocked_by_issuer'].includes(row.status)),
  'Offer checker reported a failed or unknown result');
JS

cd "$work_dir"
node "$repo_root/scripts/auto-update-offers.mjs" cards.json "$report_dir/offer-report.json"
cp auto-update-report.json "$report_dir/auto-update-report.json"
node "$repo_root/scripts/validate-auto-update.mjs" cards.json
node "$repo_root/scripts/verify-catalog.mjs" cards.json

if cmp -s base.json cards.json; then
  exit 0
fi
diff_status=0
diff -u --label a/cards.json --label b/cards.json base.json cards.json > cards.patch || diff_status=$?
if [[ "$diff_status" != 1 ]]; then
  echo 'Could not produce a reviewable catalog patch.' >&2
  exit 1
fi
printf '%s\n' "$base_sha" > "$candidate_dir/base-commit.txt"
cp cards.patch "$candidate_dir/cards.patch"
