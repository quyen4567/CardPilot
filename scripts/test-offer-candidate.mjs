import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('.', import.meta.url));
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'cardimize-candidate-test-'));
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data));
const now = new Date().toISOString();
const cards = Array.from({ length: 100 }, (_, i) => ({
  id: i + 1, name: `Card ${i + 1}`, issuer: 'Fixture', type: 'Personal',
  bonus: 500, spend: 3000, spendPeriod: '3 months', unit: 'cash', af: 0,
  verified: true, verifiedDate: now.slice(0, 10), issuerUrlVerified: true,
  issuerUrl: `https://issuer.example/card-${i + 1}`
}));
const catalog = { catalogVersion: 'fixture', cards };
const source = { id: 1, status: 'needs_review', url: cards[0].issuerUrl, httpStatus: 200 };
const detectedOffer = { changed: true, confidence: 'high', bonus: 600, spend: 3500, spendPeriod: '3 months', af: 0 };
const offer = {
  catalogVersion: catalog.catalogVersion, checkedAt: now, counts: { broken: 0 },
  results: [{ ...source, detectedOffer }, ...cards.slice(1).map(({ id }) => ({ id, status: 'needs_review' }))]
};
const links = {
  catalogVersion: catalog.catalogVersion, checkedAt: now, broken: 0,
  results: cards.map(({ id }) => ({ id, ok: true }))
};

try {
  git('init', '-q');
  write(path.join(repo, 'cards.json'), catalog);
  fs.symlinkSync(scripts, path.join(repo, 'scripts'), 'dir');
  git('add', 'cards.json');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    'commit', '-qm', 'Catalog fixture');

  const cases = [
    ['fresh report and valid candidate', offer, links, null],
    ['no offer changes', { ...offer, results: [{ ...source }, ...offer.results.slice(1)] }, links, null],
    ['missing offer report', null, links, /ENOENT/],
    ['missing link report', offer, null, /ENOENT/],
    ['stale offer report', { ...offer, checkedAt: '2000-01-01' }, links, /stale monitoring timestamp/],
    ['stale link report', offer, { ...links, checkedAt: '2000-01-01' }, /stale monitoring timestamp/],
    ['different catalog version', { ...offer, catalogVersion: 'old-version' }, links, /different catalog/],
    ['incomplete offer evidence', { ...offer, results: [offer.results[0]] }, links, /Incomplete or duplicate/],
    ['failed link result', offer, { ...links, broken: 1 }, /broken sources/],
    ['failed offer result', { ...offer, counts: { broken: 1 } }, links, /broken sources/],
    ['invalid modified catalog', {
      ...offer, results: [{
        ...source, detectedOffer: { ...detectedOffer, spendPeriod: 'verify current offer' }
      }, ...offer.results.slice(1)]
    }, links, /Offer note contradicts verification/]
  ];

  for (const [name, offerReport, linkReport, error] of cases) {
    const reports = fs.mkdtempSync(path.join(repo, 'reports-'));
    const candidate = fs.mkdtempSync(path.join(repo, 'candidate-'));
    if (offerReport) write(path.join(reports, 'offer-report.json'), offerReport);
    if (linkReport) write(path.join(reports, 'link-report.json'), linkReport);
    const result = spawnSync('bash', [path.join(scripts, 'prepare-offer-candidate.sh'), reports, candidate], {
      cwd: repo, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' }
    });
    if (error) {
      assert.notEqual(result.status, 0, name);
      assert.match(result.stderr, error, name);
      assert.deepEqual(fs.readdirSync(candidate), [], name);
    } else {
      assert.equal(result.status, 0, result.stderr);
      const patch = path.join(candidate, 'cards.patch');
      if (name === 'no offer changes') {
        assert.deepEqual(fs.readdirSync(candidate), [], name);
      } else {
        assert.equal(fs.readFileSync(path.join(candidate, 'base-commit.txt'), 'utf8').trim(), git('rev-parse', 'HEAD'));
        assert.match(fs.readFileSync(patch, 'utf8'), /\+\s+"bonus": 600,/);
        git('apply', '--check', patch);
      }
    }
    assert.equal(git('status', '--porcelain', '--untracked-files=no'), '', name);
    console.log(`Offer candidate: ${name} passed.`);
  }
} finally {
  fs.rmSync(repo, { recursive: true, force: true });
}
