#!/usr/bin/env node
/**
 * Browser check for Rarebird.
 *
 * Serves the production build (dist/) under /rarebird/ — the same sub-path that
 * GitHub Pages uses — and drives the real UI in headless Chromium.
 *
 * The Pollinations API is mocked at the network layer with Playwright routes:
 * GET  https://gen.pollinations.ai/text/models
 * POST https://gen.pollinations.ai/v1/chat/completions
 * No real key is used and no real request leaves the browser. The script checks
 * the request shape (URL, bearer header, model, messages) against the docs.
 *
 * Usage: npm run build && npm run check:browser
 *
 * Flow [9] checks the back-forward cache case. It needs the full Chromium build
 * (not only the headless shell) with its system libraries:
 *   npx playwright install chromium && npx playwright install-deps chromium
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'scripts', 'out');
const BASE_PREFIX = '/rarebird/';
const MODEL = 'openai/gpt-5.4-nano';
const MOCK_KEY = 'sk_browser_check_key';

const PERSONAS = ['literalist', 'teenager', 'professor', 'chef', 'poet', 'traveller', 'kid', 'contrarian'];

// ── Tiny static server (with the GitHub Pages sub-path) ─────────────────────

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      let rel = decodeURIComponent(url.pathname);
      if (!rel.startsWith(BASE_PREFIX)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Outside the /rarebird/ base path');
        return;
      }
      rel = rel.slice(BASE_PREFIX.length);
      if (rel === '' || rel.endsWith('/')) rel += 'index.html';
      const file = path.join(DIST, rel);
      if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ── Mock Pollinations API ───────────────────────────────────────────────────

/** Plausible crowd answers, keyed by question text. Keeps matches/rarities realistic. */
const CROWD_TABLE = [
  { match: /sport with a horse/i, answers: ['Horse racing', 'Show jumping', 'Polo', 'Dressage', 'Rodeo', 'Eventing', 'Horse racing', 'Vaulting'] },
  { match: /find in a bathroom/i, answers: ['Toilet', 'Shower', 'Sink', 'Mirror', 'Toothbrush', 'Bathtub', 'Towel', 'Toilet'] },
  { match: /^name a sauce/i, answers: ['Ketchup', 'Mayonnaise', 'Soy sauce', 'Pesto', 'Gravy', 'Mustard', 'Ketchup', 'Hot sauce'] },
  { match: /borders Germany/i, answers: ['France', 'Poland', 'Austria', 'Netherlands', 'Belgium', 'Denmark', 'Czechia', 'France'] },
  { match: /^name a lake/i, answers: ['Lake Victoria', 'Lake Superior', 'Lake Baikal', 'Lake Geneva', 'Lake Titicaca', 'Lake Como', 'Dead Sea', 'Lake Victoria'] },
  { match: /position in football/i, answers: ['Striker', 'Goalkeeper', 'Defender', 'Midfielder', 'Winger', 'Striker', 'Centre-back', 'Full-back'] },
  { match: /rhymes with 'cat'/i, answers: ['Hat', 'Bat', 'Mat', 'Chair', 'Dog', 'Sat', 'Rat', 'Fat'] },
  { match: /TV show about cooking/i, answers: ["MasterChef", "Hell's Kitchen", 'Top Chef', 'Bake Off', 'MasterChef', 'Chopped', 'Ratatouille', 'Iron Chef'] },
  { match: /^name a card game/i, answers: ['Poker', 'Uno', 'Bridge', 'Blackjack', 'Solitaire', 'Poker', 'Rummy', 'Hearts'] },
  { match: /^name a cheese/i, answers: ['Cheddar', 'Brie', 'Mozzarella', 'Feta', 'Gouda', 'Parmesan', 'Cheddar', 'Halloumi'] },
  { match: /^name a flower/i, answers: ['Rose', 'Tulip', 'Daisy', 'Sunflower', 'Lily', 'Orchid', 'Rose', 'Daffodil'] },
  { match: /pirate might say/i, answers: ['Arr', 'Ahoy', 'Matey', 'Treasure', 'Shiver me timbers', 'Landlubber', 'Arr', 'Booty'] },
  { match: /^name a country in South America/i, answers: ['Brazil', 'Argentina', 'Peru', 'Chile', 'Colombia', 'Bolivia', 'Brazil', 'Ecuador'] },
  { match: /^name a river in Europe/i, answers: ['Danube', 'Rhine', 'Seine', 'Thames', 'Volga', 'Danube', 'Rhone', 'Elbe'] },
  { match: /^name a fruit/i, answers: ['Apple', 'Banana', 'Orange', 'Mango', 'Apple', 'Cherry', 'Pear', 'Peach'] },
];

const GENERIC_CROWD = ['Home', 'Music', 'Blue', 'Summer', 'Water', 'Gold', 'Red', 'Green'];

function crowdAnswersFor(questionText) {
  const hit = CROWD_TABLE.find((row) => row.match.test(questionText));
  return (hit ? hit.answers : GENERIC_CROWD).slice(0, 8);
}

/** Answers the mock judge treats as invalid (besides anything starting with "zzz"). */
const INVALID_ANSWERS = new Set(['dog', 'chair', 'ratatouille']);
const SYNONYMS = new Map([
  ['mayo', 'mayonnaise'],
  ['bbq', 'barbecue'],
  ['the netherlands', 'netherlands'],
  ['holland', 'netherlands'],
]);

function normalizeAnswer(raw) {
  let text = String(raw ?? '')
    .toLowerCase()
    .replace(/^(the|a|an)\s+/, '')
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (SYNONYMS.has(text)) text = SYNONYMS.get(text);
  return text;
}

function isValid(answer) {
  const norm = normalizeAnswer(answer);
  if (!norm) return false;
  if (norm.startsWith('zzz')) return false;
  return !INVALID_ANSWERS.has(norm);
}

function buildJudgeReply(messages) {
  const user = messages[messages.length - 1].content;
  const playerMatch = user.match(/Player answer: ("(?:[^"\\]|\\.)*")/);
  const playerAnswer = playerMatch ? JSON.parse(playerMatch[1]) : '';
  const crowdLines = [...user.matchAll(/^(\d+): (".*")$/gm)].map((m) => ({ index: Number(m[1]), answer: JSON.parse(m[2]) }));
  const playerValid = isValid(playerAnswer);
  const playerGroup = playerValid ? normalizeAnswer(playerAnswer) : null;
  const crowd = crowdLines.map(({ index, answer }) => {
    const valid = isValid(answer);
    return { index, valid, group: valid ? normalizeAnswer(answer) : null };
  });
  const groupByIndex = new Map(crowd.map((c) => [c.index, c]));
  let sameCount = 0;
  if (playerValid) {
    for (const c of crowd) {
      const memberAnswer = crowdLines.find((line) => line.index === c.index)?.answer ?? '';
      const g = groupByIndex.get(c.index);
      if (g && g.valid && g.group === playerGroup && isValid(memberAnswer)) sameCount += 1;
    }
  }
  const reason = playerValid
    ? `“${playerAnswer}” fits the rule for this question.`
    : `“${playerAnswer}” does not fit the rule for this question.`;
  const reply = {
    player: { valid: playerValid, group: playerGroup, reason },
    crowd,
  };
  void sameCount;
  return reply;
}

function completion(content, model, promptTokens, completionTokens) {
  return {
    id: `chatcmpl-mock-${Math.random().toString(36).slice(2, 10)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens },
  };
}

const log = {
  modelsRequests: 0,
  chatRequests: [],
  failures: [],
};

async function installPollinationsMock(context) {
  await context.route('https://gen.pollinations.ai/**', async (route) => {
    const request = route.request();
    const url = request.url();
    const respond = (status, body) =>
      route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });

    if (url.endsWith('/text/models') && request.method() === 'GET') {
      log.modelsRequests += 1;
      return respond(200, [
        {
          name: MODEL,
          title: 'GPT-5.4 Nano',
          category: 'text',
          paid_only: false,
          pricing: { currency: 'pollen', promptTextTokens: '0.00000015', completionTextTokens: '0.0000009375' },
          context_length: 400000,
          supported_endpoints: ['/v1/chat/completions', '/text'],
        },
        {
          name: 'anthropic/premium-model',
          title: 'Premium Model',
          category: 'text',
          paid_only: true,
          pricing: { currency: 'pollen', promptTextTokens: '0.00001', completionTextTokens: '0.00002' },
          context_length: 200000,
          supported_endpoints: ['/v1/chat/completions'],
        },
      ]);
    }

    if (url.endsWith('/v1/chat/completions') && request.method() === 'POST') {
      const headers = await request.allHeaders();
      let body = null;
      try {
        body = request.postDataJSON();
      } catch {
        body = null;
      }
      log.chatRequests.push({ url, headers, body });
      if (headers.authorization !== `Bearer ${MOCK_KEY}`) {
        return respond(401, { error: { message: 'Missing or wrong bearer key' } });
      }
      if (!body || typeof body.model !== 'string' || !Array.isArray(body.messages)) {
        return respond(400, { error: { message: 'Bad request body' } });
      }
      const system = body.messages[0]?.content ?? '';
      const user = body.messages[body.messages.length - 1]?.content ?? '';
      await new Promise((resolve) => setTimeout(resolve, 250));

      if (system.includes('crowd engine')) {
        const blocks = [...user.matchAll(/^Question (\d+): (.+)$/gm)].map((m) => ({ number: Number(m[1]), text: m[2] }));
        const crowd = blocks.map((block) => ({
          question: block.number,
          answers: crowdAnswersFor(block.text).map((answer, i) => ({ persona: PERSONAS[i], answer })),
        }));
        return respond(200, completion(JSON.stringify({ crowd }), body.model, 380 + blocks.length * 45, 160 + blocks.length * 70));
      }
      if (system.includes('judge for Rarebird')) {
        return respond(200, completion(JSON.stringify(buildJudgeReply(body.messages)), body.model, 470, 130));
      }
      return respond(400, { error: { message: 'Unexpected prompt in mock' } });
    }

    return respond(404, { error: { message: `No mock for ${request.method()} ${url}` } });
  });
}

// ── Test helpers ────────────────────────────────────────────────────────────

const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? '  PASS' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!condition) log.failures.push(name);
}

async function connectMock(page) {
  await page.evaluate((key) => {
    const el = document.querySelector('polli-connect');
    if (!el) throw new Error('polli-connect element missing');
    el.apiKey = key;
    el.dispatchEvent(new Event('change'));
  }, MOCK_KEY);
}

function pngSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error('dist/index.html is missing. Run "npm run build" first.');
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}${BASE_PREFIX}`;
  console.log(`Serving dist/ at ${baseUrl}`);

  const browser = await chromium.launch();
  try {
    // ── Flow 1: full daily run on desktop ──────────────────────────────────
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await installPollinationsMock(context);
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(String(error)));

    console.log('\n[1] Load under the /rarebird/ base path and connect');
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.hero-title');
    check('page title', (await page.title()).includes('Rarebird'));
    check('hero renders', (await page.locator('.hero-title').innerText()).includes('wins'));
    check('assets loaded through the sub-path', (await page.locator('link[rel="icon"]').getAttribute('href')).includes('favicon.svg'));
    const modelsLoaded = await page
      .waitForFunction(() => !document.querySelector('#model-select')?.disabled, null, { timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    check('live model list request made', log.modelsRequests >= 1, `GET /text/models x${log.modelsRequests}`);
    check('model select enabled from mocked list', modelsLoaded);
    const optionTexts = await page.locator('#model-select option').allInnerTexts();
    check('paid-only model hidden by default', optionTexts.length === 1 && optionTexts[0].includes('quest credit OK'), optionTexts.join(' | '));
    await page.locator('.check input[type="checkbox"]').check();
    const paidShown = await page.locator('#model-select option').allInnerTexts();
    check('paid-only model appears as an optional extra', paidShown.some((t) => t.includes('paid-only')), `${paidShown.length} options`);
    await page.locator('#model-select').selectOption('anthropic/premium-model');
    check('paid-only model can be selected while the extra is shown', (await page.locator('#model-select').inputValue()) === 'anthropic/premium-model');
    await page.locator('.check input[type="checkbox"]').uncheck();
    const afterHide = await page.locator('#model-select option').allInnerTexts();
    const valueAfterHide = await page.locator('#model-select').inputValue();
    check(
      'hiding paid-only models resets a paid-only pick to the default',
      valueAfterHide === MODEL && afterHide.length === 1 && afterHide[0].includes('quest credit OK') && !afterHide[0].includes('paid-only'),
      `${valueAfterHide} | ${afterHide.join(' | ')}`,
    );

    const connectUpgraded = await page
      .waitForFunction(() => Boolean(customElements.get('polli-connect')) && Boolean(document.querySelector('polli-connect button')), null, { timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    check('<polli-connect> script upgraded and shows a button', connectUpgraded);
    check('CTA asks to connect before sign-in', (await page.locator('.hero-actions .btn-primary').innerText()).includes('Connect to play'));
    await page.locator('.hero-actions .btn-primary').click();
    check('clicking connect CTA highlights the connect slot', await page.locator('.connect-slot.is-pulsing').count() === 1);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, 'home.png'), fullPage: true });

    await connectMock(page);
    await page.waitForFunction(() => document.querySelector('.hero-actions .btn-primary')?.textContent?.includes("Play today's Rarebird"), null, { timeout: 5000 });
    check('CTA switches to play after connect.apiKey is set', true);

    console.log('\n[2] Play four questions');
    await page.locator('.hero-actions .btn-primary').click();
    await page.waitForSelector('#answer-input');
    check('game view opens', await page.locator('.question-card').isVisible());
    const questions = [];
    for (let i = 0; i < 4; i += 1) {
      await page.waitForSelector('#answer-input', { timeout: 8000 });
      await page.waitForSelector('.crowd-pulse.is-ready', { timeout: 8000 });
      const qText = (await page.locator('.question-text').innerText()).trim();
      questions.push(qText);
      if (i === 0) check('crowd status is labelled as simulated', (await page.locator('.crowd-line').innerText()).includes('simulated players'));

      const answer = pickAnswer(qText, i);
      await page.locator('#answer-input').fill(answer);
      await page.keyboard.press('Enter');
      await page.waitForSelector('.reveal', { timeout: 10000 });
      const scoreText = (await page.locator('.reveal-score-num').innerText()).trim();
      const headline = (await page.locator('.reveal-title').innerText()).trim();
      const clusters = await page.locator('.cluster').count();
      check(`Q${i + 1} reveal shows score and headline`, /^\+\d+$/.test(scoreText) && headline.length > 5, `${scoreText} · ${headline} · ${clusters} clusters`);
      if (i === 0) {
        const revealFocused = await page
          .waitForFunction(() => document.activeElement?.classList.contains('reveal-title'), null, { timeout: 1500 })
          .then(() => true)
          .catch(() => false);
        check('Q1 reveal focused the heading for screen readers', revealFocused);
        check('Q1 crowd clusters include the player group', (await page.locator('.cluster.is-yours').count()) === 1);
        await page.screenshot({ path: path.join(OUT, 'reveal-q1.png') });
      }
      if (i === 1) {
        check('Q2 headline names the two crowd members who agreed', headline.includes('2 crowd members'), headline);
        await page.screenshot({ path: path.join(OUT, 'reveal-q2.png') });
      }
      if (i === 3) {
        check('Q4 invalid player answer shows the "Off the list" stamp', (await page.locator('.stamp-bad').count()) === 1);
        await page.screenshot({ path: path.join(OUT, 'reveal-q4.png') });
      }
      const nextBtn = page.locator('.reveal-actions .btn-primary');
      await nextBtn.click();
    }

    console.log('\n[3] Check the Pollinations request shape');
    const crowdCalls = log.chatRequests.filter((r) => r.body.messages[0].content.includes('crowd engine'));
    const judgeCalls = log.chatRequests.filter((r) => r.body.messages[0].content.includes('judge for Rarebird'));
    check('requests went only to the documented chat endpoint', log.chatRequests.every((r) => r.url === 'https://gen.pollinations.ai/v1/chat/completions'));
    check('every request carries the connect.apiKey bearer token', log.chatRequests.every((r) => r.headers.authorization === `Bearer ${MOCK_KEY}`));
    check('every request uses the chosen non-paid model', log.chatRequests.every((r) => r.body.model === MODEL), MODEL);
    check(
      'every request sends reasoning_effort none and a max_tokens budget',
      log.chatRequests.every((r) => r.body.reasoning_effort === 'none' && typeof r.body.max_tokens === 'number'),
    );
    check('crowd is batched into two calls (1 question + 3 questions)', crowdCalls.length === 2, `crowd calls: ${crowdCalls.length}`);
    const batchSizes = crowdCalls.map((r) => (r.body.messages[1].content.match(/^Question \d+:/gm) || []).length).sort();
    check('batch sizes are [1, 3]', JSON.stringify(batchSizes) === '[1,3]', JSON.stringify(batchSizes));
    check('one judge call per answer', judgeCalls.length === 4, `judge calls: ${judgeCalls.length}`);
    check('total calls stay at 6 for a full puzzle', log.chatRequests.length === 6, `total: ${log.chatRequests.length}`);
    check('judge prompt includes the question rule and the player answer', judgeCalls.every((r) => r.body.messages[1].content.includes('Validity rule:') && r.body.messages[1].content.includes('Player answer:')));
    check('judge prompt lists all 8 crowd answers', judgeCalls.every((r) => (r.body.messages[1].content.match(/^\d+: "/gm) || []).length === 8));

    console.log('\n[4] Result screen, share text, card image');
    await page.waitForSelector('.result-card');
    const total = (await page.locator('.result-score-num').innerText()).trim();
    const tier = (await page.locator('.result-tier').innerText()).trim();
    check('total score is 270/400 (90 + 80 + 100 + 0)', total === '270', `${total} · ${tier}`);
    check('tier name matches the score', tier === 'Scarce visitor', tier);
    check('four breakdown rows', (await page.locator('.break-row').count()) === 4);
    check('cost estimate shown from model pricing', (await page.locator('.result-fineprint').innerText()).includes('$0.00'));
    const statTexts = await page.locator('.result-stat-num').allInnerTexts();
    check('usage stats count 6 calls once (no double counting)', statTexts.some((t) => t.replace(/\s+/g, ' ').startsWith('6 calls')), statTexts.map((t) => t.replace(/\s+/g, ' ')).join(' | '));
    await page.locator('.result-card').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'result.png') });
    check('result screenshot is 1600x900', JSON.stringify(pngSize(path.join(OUT, 'result.png'))) === '{"width":1600,"height":900}');

    await page.locator('.share-actions .btn-primary').click();
    await page.waitForFunction(() => document.querySelector('.share-actions .btn-primary')?.textContent?.includes('Copied!'), null, { timeout: 3000 });
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    check('Copy result puts the score card on the clipboard', clip.includes('270/400') && clip.includes('Rarebird'), clip.split('\n')[1]);

    const downloadPromise = page.waitForEvent('download', { timeout: 8000 });
    await page.getByRole('button', { name: 'Download card' }).click();
    const download = await downloadPromise;
    const cardPath = path.join(OUT, 'rarebird-card.png');
    await download.saveAs(cardPath);
    const cardSize = pngSize(cardPath);
    check('Download card saves a 1600x900 PNG', JSON.stringify(cardSize) === '{"width":1600,"height":900}', JSON.stringify(cardSize));
    check('card file name uses the date', /^rarebird-\d{4}-\d{2}-\d{2}\.png$/.test(download.suggestedFilename()), download.suggestedFilename());

    console.log('\n[5] Reload: result, streak and history persist');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.today-card');
    check('home shows today\'s result after reload', (await page.locator('.today-score-num').innerText()).trim() === '270');
    check('streak chip appears in the header', (await page.locator('.pill-streak').innerText()).includes('1'));
    check('field notes history strip shows 7 days', (await page.locator('.history-day').count()) === 7);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('rarebird:v1') || '{}'));
    check('history is stored in localStorage under rarebird:v1', Object.keys(stored.history ?? {}).length === 1 && stored.progress === null);
    check('no API key is stored in localStorage', !JSON.stringify(stored).includes(MOCK_KEY));
    await page.screenshot({ path: path.join(OUT, 'home-completed.png'), fullPage: true });

    console.log('\n[6] Output console check (desktop run)');
    const realErrors = consoleErrors.filter((text) => !text.includes('favicon') && !text.includes('net::ERR_FAILED') );
    check('no unexpected console errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

    // ── Flow 2: mid-game reload resumes, keyboard only, mobile width ───────
    console.log('\n[7] Resume mid-game after reload (fresh browser context)');
    const context2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await installPollinationsMock(context2);
    const page2 = await context2.newPage();
    await page2.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page2.waitForSelector('.hero-title');
    await connectMock(page2);
    await page2.waitForFunction(() => document.querySelector('.hero-actions .btn-primary')?.textContent?.includes("Play today's Rarebird"));
    await page2.locator('.hero-actions .btn-primary').click();
    await page2.waitForSelector('#answer-input');
    await page2.waitForSelector('.crowd-pulse.is-ready', { timeout: 8000 });
    const firstQuestion = (await page2.locator('.question-text').innerText()).trim();
    await page2.locator('#answer-input').fill(pickAnswer(firstQuestion, 0));
    await page2.keyboard.press('Enter');
    await page2.waitForSelector('.reveal', { timeout: 10000 });
    const beforeReload = log.chatRequests.length;
    await page2.reload({ waitUntil: 'domcontentloaded' });
    await page2.waitForSelector('.gate-card', { timeout: 8000 });
    check('after reload the connect gate returns (key is per-tab, not in localStorage)', (await page2.locator('.gate-title').innerText()).includes('Connect Pollinations'));
    check('gate reminds the player that progress is saved', (await page2.locator('.gate-progress').innerText()).includes('1'));
    await connectMock(page2);
    await page2.waitForSelector('#answer-input', { timeout: 8000 });
    check('reconnect after reload resumes at question 2', (await page2.locator('.question-text').innerText()).trim() !== firstQuestion && /question\s+2\s+of\s+4/i.test(await page2.locator('.play-count').innerText()));
    check('resume kept the saved 90 points', (await page2.locator('.progress-dot.is-done').count()) === 1);
    await page2.waitForTimeout(500);
    check('resume made new calls only for the unanswered questions', log.chatRequests.length === beforeReload + 2, `+${log.chatRequests.length - beforeReload} calls`);
    const overflow = await page2.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('no horizontal overflow at 390px width on the play view', overflow <= 1, `overflow ${overflow}px`);
    await page2.waitForSelector('.crowd-pulse.is-ready', { timeout: 8000 });
    await page2.screenshot({ path: path.join(OUT, 'mobile-play.png'), fullPage: true });
    await context2.close();

    // ── Re-open the completed result on mobile from the saved history ──────
    console.log('\n[8] Mobile result view');
    const context3 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await installPollinationsMock(context3);
    const page3 = await context3.newPage();
    await page3.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page3.evaluate((state) => localStorage.setItem('rarebird:v1', state), JSON.stringify(stored));
    await page3.reload({ waitUntil: 'domcontentloaded' });
    await page3.waitForSelector('.today-card');
    await page3.getByRole('button', { name: /Full breakdown & result card/ }).click();
    await page3.waitForSelector('.result-card');
    const overflow3 = await page3.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('no horizontal overflow at 390px width on the result view', overflow3 <= 1, `overflow ${overflow3}px`);
    await page3.screenshot({ path: path.join(OUT, 'mobile-result.png'), fullPage: true });
    await context3.close();
    await context.close();

    // ── Flow 4: cancel sign-in and come back (back/forward cache) ──────────
    console.log('\n[9] Leave for sign-in, press Back, try again');
    // Playwright turns the back-forward cache off by default. Turn it back on
    // with the full Chromium build, so this flow matches a real browser that
    // presses Back on the Pollinations sign-in page.
    const bfcacheBrowser = await chromium
      .launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] })
      .catch((error) => {
        console.error(
          '\nFlow [9] needs the full Chromium build with its system libraries. Run: npx playwright install chromium && npx playwright install-deps chromium',
        );
        throw error;
      });
    try {
      const authorizeUrls = [];
      const fakeAuthorize = async (route) => {
        authorizeUrls.push(route.request().url());
        return route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><title>Authorize</title><h1>Authorize Rarebird</h1><p>Choose an account, or go back to Rarebird.</p>',
        });
      };

      const context4 = await bfcacheBrowser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      await installPollinationsMock(context4);
      await context4.route('https://enter.pollinations.ai/**', fakeAuthorize);
      const page4 = await context4.newPage();
      await page4.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await page4.waitForSelector('polli-connect button', { timeout: 15000 });
      await page4.evaluate(() => {
        window.__bfcacheRestore = false;
        addEventListener('pageshow', (event) => {
          if (event.persisted) window.__bfcacheRestore = true;
        });
      });
      await page4.locator('polli-connect button').click();
      const started = await page4.waitForURL('**enter.pollinations.ai/**', { timeout: 8000 }).then(() => true).catch(() => false);
      const firstAuthorize = authorizeUrls[0] ? new URL(authorizeUrls[0]) : null;
      check(
        'first click on Pollinations Connect starts sign-in',
        started && authorizeUrls.length === 1 && firstAuthorize?.pathname === '/authorize' && firstAuthorize?.searchParams.get('response_type') === 'code' && Boolean(firstAuthorize?.searchParams.get('redirect_uri')),
      );

      // Press Back: the browser restores Rarebird from the back-forward cache.
      await page4.evaluate(() => history.back());
      await page4.waitForFunction(() => location.pathname.startsWith('/rarebird/'), null, { timeout: 8000 });
      check('browser restored the page from the back-forward cache', await page4.evaluate(() => window.__bfcacheRestore === true));
      await page4.waitForSelector('polli-connect button', { timeout: 8000 });
      const noteAfterBack = await page4.locator('.connect-status').innerText().catch(() => '');
      check('a status message explains that sign-in was not finished', noteAfterBack.includes('try again'), noteAfterBack);
      await page4.screenshot({ path: path.join(OUT, 'after-back.png') });
      await page4.locator('polli-connect button').click();
      const retried = await page4.waitForURL('**enter.pollinations.ai/**', { timeout: 6000 }).then(() => true).catch(() => false);
      check('after Back the Connect button starts a new sign-in', retried && authorizeUrls.length === 2);
      check(
        'the new attempt uses a fresh OAuth state',
        retried && new URL(authorizeUrls[1]).searchParams.get('state') !== firstAuthorize?.searchParams.get('state'),
      );
      await context4.close();

      // Cancel on the sign-in page: the browser returns with ?error=access_denied.
      const context5 = await bfcacheBrowser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      await installPollinationsMock(context5);
      const page5 = await context5.newPage();
      await page5.goto(`${baseUrl}?error=access_denied&state=cancelled-by-user`, { waitUntil: 'domcontentloaded' });
      await page5.waitForSelector('polli-connect button', { timeout: 15000 });
      await context5.route('https://enter.pollinations.ai/**', fakeAuthorize);
      const noteAfterCancel = await page5.locator('.connect-status').innerText().catch(() => '');
      check(
        'a cancelled sign-in that returns to the app shows a cancelled message',
        noteAfterCancel.includes('cancelled') && noteAfterCancel.includes('try again'),
        noteAfterCancel,
      );
      await connectMock(page5);
      await page5.waitForFunction(() => document.querySelector('.hero-actions .btn-primary')?.textContent?.includes("Play today's Rarebird"), null, { timeout: 5000 });
      check('the status message disappears once connected', (await page5.locator('.connect-status').count()) === 0);

      // Coming Back from an unrelated page must not claim that sign-in failed.
      const page6 = await context5.newPage();
      await page6.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await page6.waitForSelector('polli-connect button', { timeout: 15000 });
      await page6.evaluate(() => {
        window.__bfcacheRestore = false;
        addEventListener('pageshow', (event) => {
          if (event.persisted) window.__bfcacheRestore = true;
        });
      });
      await page6.goto('https://enter.pollinations.ai/some-other-page', { waitUntil: 'domcontentloaded' });
      await page6.evaluate(() => history.back());
      await page6.waitForFunction(() => location.pathname.startsWith('/rarebird/'), null, { timeout: 8000 });
      const page6Restored = await page6.evaluate(() => window.__bfcacheRestore === true);
      check(
        'coming Back without clicking Connect shows no sign-in message',
        page6Restored && (await page6.locator('.connect-status').count()) === 0,
        `restored: ${page6Restored}`,
      );
      await context5.close();
    } finally {
      await bfcacheBrowser.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
  if (failed.length > 0) {
    console.error('Failed checks:\n' + failed.map((f) => ` - ${f.name}`).join('\n'));
    process.exit(1);
  }
}

/** Picks the answer for a question from the known set, falling back to a rare-but-valid value. */
function pickAnswer(questionText, index) {
  const known = [
    [/sport with a horse/i, 'Show jumping'],
    [/find in a bathroom/i, 'Toilet'],
    [/^name a sauce/i, 'Truffle oil'],
    [/borders Germany/i, 'zzz Atlantis'],
    [/^name a lake/i, 'Lake Balaton'],
    [/position in football/i, 'Sweeper'],
    [/rhymes with 'cat'/i, 'Splat'],
    [/TV show about cooking/i, 'Nadiya Bakes'],
    [/^name a card game/i, 'Cribbage'],
    [/^name a cheese/i, 'Comté'],
    [/^name a flower/i, 'Protea'],
    [/pirate might say/i, 'Bilge rat'],
  ];
  const hit = known.find(([re]) => re.test(questionText));
  if (hit) return hit[1];
  return ['Truffle oil', 'Lake Balaton', 'Cribbage', 'Comté'][index % 4];
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
