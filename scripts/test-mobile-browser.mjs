import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(process.env.CARDIMIZE_APP_ROOT || fileURLToPath(new URL('..', import.meta.url)));
const { chromium, webkit, devices } = createRequire(resolve(root, 'package.json'))('playwright');
const output = resolve(process.env.CARDIMIZE_BROWSER_ARTIFACTS || resolve(tmpdir(), 'cardimize-mobile-browser'));
const date = '2026-12-08';
const cash = 'Fixture Cash Plus';
const travel = 'Fixture Travel Points';
const direct = 'Fixture Everyday Cash';
const paidUrl = 'https://partner.example.test/apply';
const pages = new Map([
  ['/', ['index.html', 'text/html']],
  ['/redesign.css', ['redesign.css', 'text/css']],
  ['/motion.css', ['motion.css', 'text/css']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']]
]);

function catalog(paid) {
  function card(id, name, bonus, af, options = {}) {
    return {
      id, name, bonus, af, unit: 'cash', spend: 1000, spendPeriod: '3 months',
      issuer: 'Fixture Bank', type: 'Personal', status: 'open',
      tags: ['cash'], verified: true, verifiedDate: date,
      issuerUrl: 'https://issuer.example.test/card/' + id, issuerUrlVerified: date, ...options
    };
  }
  const lead = card(9901, cash, 620, 95);
  const everyday = card(9903, direct, 325, 0);
  function partner(offer, bonus = offer.bonus) {
    const { unit, spend, spendPeriod, af } = offer;
    return { type: 'affiliate', url: paidUrl, verifiedDate: date, eligibilityEquivalent: true,
      terms: { bonus, unit, spend, spendPeriod, af } };
  }
  lead.hotTips = [{ text: 'Synthetic one-time portal incentive', url: 'https://portal.example.test/', reviewedDate: date }];
  if (paid) lead.partnerOffer = partner(lead);
  everyday.partnerOffer = partner(everyday, 300);
  return { catalogVersion: 'synthetic-mobile-tests', cards: [
    lead, card(9902, travel, 35000, 95, { unit: 'Ultimate Rewards points', tags: ['points', 'travel'] }),
    everyday, card(9904, 'Fixture Simple Cash', 200, 0),
    card(9905, 'Fixture Over Budget', 900, 0, { spend: 5000 }),
    card(9906, 'Fixture Over Fee Limit', 1000, 195)
  ] };
}

const profiles = [
  { id: 'iphone-se', engine: webkit, device: 'iPhone SE' },
  { id: 'pixel-7', engine: chromium, device: 'Pixel 7' }
];
const selected = process.env.CARDIMIZE_MOBILE_DEVICE;
assert(!selected || profiles.some(profile => profile.id === selected), 'Unknown mobile device profile');

function displayed(page) {
  return page.locator('main > section:visible');
}
function offers(page) {
  return displayed(page).locator('#recommendationResults article');
}
function offer(page, name) {
  return offers(page).filter({ has: page.getByRole('heading', { name, exact: true }) });
}
function button(page, name) {
  return displayed(page).getByRole('button', { name });
}
async function touch(control) {
  await control.tap();
}
async function select(control, value) {
  await control.tap({ trial: true });
  await control.selectOption(value);
}
async function enter(control, value) {
  await control.tap();
  await control.fill(value);
}
async function visibleText(locator, expected) {
  await locator.waitFor({ state: 'visible' });
  assert.match(await locator.innerText(), expected);
}
async function layout(page, name) {
  const metrics = await page.evaluate(() => {
    const { clientWidth, scrollWidth } = document.documentElement;
    const main = document.querySelector('main').getBoundingClientRect();
    const nav = document.querySelector('nav').getBoundingClientRect();
    const controls = [...document.querySelectorAll(
      'main > section:not(.hidden) :is(button, input, select, summary, a), nav button'
    )].filter(element => element.getClientRects().length).flatMap(element => {
      const { left, right, width } = element.getBoundingClientRect();
      return width > 0 && (left < -1 || right > clientWidth + 1)
        ? [element.textContent.trim() || element.id] : [];
    });
    return { clientWidth, scrollWidth, controls, viewport: window.innerWidth, height: window.innerHeight,
      mainLeft: main.left, mainRight: main.right, navLeft: nav.left, navRight: nav.right,
      navTop: nav.top, navBottom: nav.bottom };
  });
  assert(metrics.scrollWidth <= metrics.clientWidth + 1, name + ' page overflow ' + JSON.stringify(metrics));
  assert.deepEqual(metrics.controls, [], name + ' controls clipped horizontally');
  assert(Math.abs(metrics.viewport - metrics.clientWidth) <= 1, name + ' layout viewport changed');
  assert(metrics.mainLeft >= -1 && metrics.mainRight <= metrics.clientWidth + 1, name + ' content outside viewport');
  assert(metrics.navLeft >= -1 && metrics.navRight <= metrics.clientWidth + 1 &&
    metrics.navTop >= 0 && Math.abs(metrics.navBottom - metrics.height) <= 1, name + ' navigation moved or clipped');
}
async function screenshot(page, profile, name) {
  await page.screenshot({ path: resolve(output, profile + '-' + name + '.png'), scale: 'css', animations: 'disabled' });
}
async function setup(page, origin, goal = /Go big on the welcome bonus/) {
  await page.goto(origin);
  await layout(page, 'home');
  await touch(button(page, goal));
  await touch(button(page, /^Personal/));
  const budget = displayed(page);
  await select(budget.getByLabel('Spending to earn a welcome bonus'), '1000');
  await select(budget.getByLabel('Annual fee you’re comfortable with'), '95');
  return budget;
}
async function search(page, origin, goal, beforeSubmit = async () => {}) {
  const budget = await setup(page, origin, goal);
  await layout(page, 'search filters');
  await beforeSubmit(budget);
  await touch(button(page, /Make the cards compete/));
  await offers(page).first().waitFor({ state: 'visible' });
  await layout(page, 'matches');
}
async function names(page) {
  return offers(page).getByRole('heading', { level: 3 }).allTextContents();
}
async function fineTune(page, rank) {
  const panel = displayed(page).locator('#refinementPanel');
  const summary = panel.locator('summary');
  if ((await panel.getAttribute('open')) === null) await touch(summary);
  await select(panel.getByLabel('What matters next?'), rank);
  await touch(panel.getByRole('button', { name: /Re-rank my cards/ }));
}
async function openDetails(card) {
  await touch(card.locator('summary').filter({ hasText: /^Offer details$/ }));
}
async function benefits(page) {
  await touch(page.getByRole('button', { name: 'Settings', exact: true }));
  await touch(button(page, /Benefits & saved strategies/));
}

await mkdir(output, { recursive: true });
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  const asset = pages.get(path);
  try {
    if (!asset) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': asset[1] }).end(await readFile(resolve(root, asset[0])));
  } catch (error) {
    response.destroy(error);
  }
});
await new Promise((ready, reject) => server.once('error', reject).listen(0, '127.0.0.1', ready));
const origin = 'http://127.0.0.1:' + server.address().port;

test('Cardimize mobile browser journeys', async suite => {
  suite.after(() => new Promise((done, reject) => server.close(error => error ? reject(error) : done())));
  for (const profile of profiles.filter(profile => !selected || profile.id === selected)) {
    await suite.test(profile.id, async deviceSuite => {
      const override = process.env.CARDIMIZE_CHROMIUM_PATH;
      const browser = await profile.engine.launch(profile.engine === chromium && override ? { executablePath: override } : {});
      deviceSuite.after(() => browser.close());
      const viewport = devices[profile.device].viewport;
      deviceSuite.diagnostic(profile.device + ' · ' + viewport.width + ' × ' + viewport.height +
        ' · ' + profile.engine.name() + ' ' + browser.version());
      async function journey(name, run, { paid = true } = {}) {
        await deviceSuite.test(name, async scenario => {
          const context = await browser.newContext({
            ...devices[profile.device], reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC',
            serviceWorkers: 'block'
          });
          scenario.after(() => context.close());
          const external = [];
          await context.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) { external.push(url.href); return route.abort(); }
            if (url.pathname === '/cards.json') return route.fulfill({ json: catalog(paid) });
            return route.continue();
          });
          const page = await context.newPage();
          await page.clock.setFixedTime(new Date(date + 'T12:00:00Z'));
          page.setDefaultTimeout(4500);
          const pageErrors = [];
          page.on('pageerror', error => pageErrors.push(error.message));
          page.on('console', message => {
            if (message.type() === 'error' && /render error|Catalog load failed/i.test(message.text())) pageErrors.push(message.text());
          });
          page.on('dialog', async dialog => { pageErrors.push(dialog.message()); await dialog.dismiss(); });
          const capture = name => screenshot(page, profile.id, name);
          try {
            await run(page, capture);
            assert.deepEqual(pageErrors, []);
            assert.deepEqual(external, [], 'Unexpected outbound browser request');
          } catch (error) {
            await capture(name + '-failure').catch(() => {});
            throw error;
          }
        });
      }
      await journey('initial-recommendations', async (page, capture) => {
        await search(page, origin, /Earn more cash back/);
        assert((await names(page)).length > 0);
        assert((await names(page)).every(name => [cash, direct, 'Fixture Simple Cash'].includes(name)));
        await visibleText(offers(page).first(), /Annual fee/);
        await capture('initial-recommendations');
      });
      await journey('travel-ranking', async (page, capture) => {
        await search(page, origin, /Help pay for travel/);
        const sort = displayed(page).getByLabel('Sort travel cards');
        assert.equal(await sort.inputValue(), 'overall');
        for (const mode of ['efficiency', 'categoryRewards', 'overall']) {
          await select(sort, mode);
          assert.equal(await sort.inputValue(), mode);
          assert.deepEqual(await names(page), [travel]);
          await layout(page, 'travel ' + mode);
        }
        await capture('travel-ranking');
      });
      await journey('combined-bonus-ranking', async (page, capture) => {
        await search(page, origin, undefined, async budget => {
          assert.equal(await budget.getByLabel('Welcome bonus ranking').inputValue(), 'estimatedBonus');
        });
        assert.deepEqual(await names(page), [cash, travel, direct]);
        await visibleText(displayed(page).locator('.results-heading'), /Cash and travel points are ranked together/);
        await capture('combined-bonus-ranking');
        await select(displayed(page).getByLabel('Rank estimates by'), 'high');
        assert.deepEqual(await names(page), [travel, cash, direct]);
        await touch(button(page, /Show next 1 match/));
        assert.deepEqual(await names(page), [travel, cash, direct, 'Fixture Simple Cash']);
        await layout(page, 'expanded results');
        await page.reload();
        await touch(button(page, /Your matches missed you/));
        assert.equal(await displayed(page).getByLabel('Rank estimates by').inputValue(), 'high');
        assert.deepEqual(await names(page), [travel, cash, direct]);
      });
      await journey('fine-tune', async (page, capture) => {
        await search(page, origin);
        await fineTune(page, 'keeper');
        assert.deepEqual((await names(page)).slice(0, 2), [direct, 'Fixture Simple Cash']);
        await layout(page, 'keeper ranking');
        const panel = displayed(page).locator('#refinementPanel');
        await panel.scrollIntoViewIfNeeded();
        await capture('fine-tune');
        await page.reload();
        await touch(button(page, /Your matches missed you/));
        await capture('fine-tune-after-reload');
        assert.equal(await displayed(page).getByLabel('What matters next?').inputValue(), 'keeper',
          'Keeper fine-tuning should survive a reload');
        await touch(button(page, 'Reset fine-tuning'));
        assert.deepEqual(await names(page), [cash, travel, direct]);
        await layout(page, 'reset ranking');
      });
      await journey('keeper-credit-editing', async (page, capture) => {
        await search(page, origin);
        const card = offer(page, cash);
        assert.equal(await card.getByText('Synthetic one-time portal incentive', { exact: false }).isVisible(), false);
        await openDetails(card);
        await card.locator('summary').filter({ hasText: /^Offer details$/ }).scrollIntoViewIfNeeded();
        await layout(page, 'opened offer details');
        const credit = card.getByLabel(/Credits you would actually use each year/);
        assert.deepEqual({
          keeperCreditVisible: await credit.isVisible(),
          hotTipVisible: await card.locator('.card-hot-tips').isVisible()
        }, { keeperCreditVisible: true, hotTipVisible: true }, 'Open Offer details should show the credit and Hot tip');
        assert.equal(await credit.inputValue(), '0');
        await visibleText(card.locator('.card-hot-tips'), /Synthetic one-time portal incentive/);
        await visibleText(card.locator('[data-keeper-result]'), /still to justify: \$95/);
        await enter(credit, '120');
        await credit.press('Tab');
        await visibleText(card.locator('[data-keeper-result]'), /cover the annual fee with \$25 left over/);
        assert.deepEqual(await names(page), [cash, travel, direct]);
        await capture('keeper-credit-editing');
        await fineTune(page, 'keeper');
        assert.equal((await names(page))[0], cash);
        await page.reload();
        await touch(button(page, /Your matches missed you/));
        assert.equal((await names(page))[0], cash);
        await openDetails(card);
        await credit.waitFor({ state: 'visible' });
        assert.equal(await credit.inputValue(), '120');
      });
      await journey('saved-cards', async (page, capture) => {
        await search(page, origin);
        await touch(offer(page, cash).getByRole('button', { name: 'Save for later' }));
        await touch(offer(page, travel).getByRole('button', { name: 'Save for later' }));
        const saved = page.getByRole('navigation').getByRole('button', { name: /Saved \(2\)/ });
        await touch(saved);
        const table = displayed(page).getByRole('table', { name: 'Compare your saved cards' });
        await visibleText(table, /Fixture Cash Plus/);
        await visibleText(table, /Fixture Travel Points/);
        await layout(page, 'saved comparison');
        await capture('saved-cards');
        await page.reload();
        await touch(saved);
        await visibleText(table, /Fixture Cash Plus/);
        await visibleText(table, /Fixture Travel Points/);
        await touch(displayed(page).getByRole('article').filter({ hasText: travel }).getByRole('button', { name: 'Saved ✓', exact: true }));
        assert.equal(await page.getByRole('navigation').getByRole('button', { name: /Saved \(1\)/ }).count(), 1);
        assert(!((await table.innerText()).includes(travel)));
      });
      await journey('recurring-benefits', async (page, capture) => {
        await page.goto(origin);
        await benefits(page);
        await touch(button(page, /Add recurring benefit/));
        await select(displayed(page).getByLabel('Choose a benefit'), 'custom');
        const board = displayed(page);
        await enter(board.getByLabel('Benefit name'), 'Fixture quarterly credit');
        await enter(board.getByLabel('Card label (optional)'), 'Fixture Rewards');
        await select(board.getByLabel('Resets'), 'quarterly');
        await enter(board.getByLabel('Limit per period'), '50');
        await layout(page, 'recurring benefit form');
        await touch(button(page, 'Track benefit'));
        const credit = board.getByRole('article').filter({ hasText: 'Fixture quarterly credit' });
        await visibleText(credit, /Balance unconfirmed/);
        await touch(credit.getByRole('button', { name: 'Log activity' }));
        await select(credit.getByLabel('Activity', { exact: true }), 'balance');
        await enter(credit.getByLabel('Amount (USD)'), '50');
        await touch(credit.getByRole('button', { name: 'Save activity' }));
        await visibleText(credit, /\$50 left/);
        await touch(credit.getByRole('button', { name: 'Log activity' }));
        await enter(credit.getByLabel('Amount (USD)'), '20');
        await enter(credit.getByLabel('Note (optional)'), 'Synthetic purchase');
        await touch(credit.getByRole('button', { name: 'Save activity' }));
        await visibleText(credit, /\$30 left/);
        await layout(page, 'recurring benefits activity');
        await page.reload();
        await benefits(page);
        await visibleText(credit, /\$30 left/);
        await touch(credit.locator('summary').filter({ hasText: /History \(2\)/ }));
        await visibleText(credit, /Synthetic purchase/);
        await layout(page, 'recurring benefits history');
        await capture('recurring-benefits');
      });
      await journey('compensation-and-issuer-direct', async (page, capture) => {
        await search(page, origin);
        assert.deepEqual(await names(page), [cash, travel, direct]);
        const paid = offer(page, cash);
        const partner = paid.getByRole('link', { name: /partner link/ });
        const issuer = paid.getByRole('link', { name: 'View issuer offer directly' });
        await visibleText(paid.locator('.application-choice p'), /may receive compensation/);
        await visibleText(paid.locator('.application-choice p'), /Compensation does not change your ranking/);
        assert.equal(await partner.getAttribute('href'), paidUrl);
        assert.match(await partner.getAttribute('rel'), /\bsponsored\b/);
        assert.equal(await issuer.getAttribute('href'), 'https://issuer.example.test/card/9901');
        assert.equal(await issuer.getAttribute('referrerpolicy'), 'no-referrer');
        await partner.tap({ trial: true });
        await issuer.tap({ trial: true });
        await issuer.scrollIntoViewIfNeeded();
        await layout(page, 'disclosure and issuer links');
        await capture('compensation-and-issuer-direct');
        const fallback = offer(page, direct);
        assert.equal(await fallback.getByRole('link', { name: /partner link/ }).count(), 0);
        assert.equal(await fallback.getByRole('link', { name: 'View offer / Apply at issuer' }).getAttribute('href'),
          'https://issuer.example.test/card/9903');
        // Only this synthetic issuer URL is allowed to navigate. Fulfill it entirely in memory.
        const localIssuer = 'https://issuer.example.test/card/9901';
        await page.route(localIssuer, route => route.fulfill({
          contentType: 'text/html', body: '<h1>Synthetic issuer destination</h1>'
        }));
        await touch(issuer);
        await page.waitForURL(localIssuer);
        await visibleText(page.getByRole('heading'), /Synthetic issuer destination/);
      });
      await journey('same-rank-without-paid-link', async page => {
        await search(page, origin);
        assert.deepEqual(await names(page), [cash, travel, direct]);
        assert.equal(await offer(page, cash).getByRole('link', { name: /partner link/ }).count(), 0);
        assert.equal(await offer(page, cash).getByRole('link', { name: 'View offer / Apply at issuer' })
          .getAttribute('href'), 'https://issuer.example.test/card/9901');
      }, { paid: false });
    });
  }
});
