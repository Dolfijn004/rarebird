# Rarebird

**The daily trivia game where the rarest right answer wins.**

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

- **Play:** https://dolfijn004.github.io/rarebird/
- **Quest:** Pollinations quest [#23934](https://github.com/pollinations/pollinations/issues/23934) — *Rarest right answer: a daily trivia game*

![Rarebird result screen](docs/screenshot.png)

## What it is

Rarebird is a small daily game you can finish in about two minutes.

1. Everyone gets the **same four open questions** on the same UTC day.
2. You type a **free-text answer** to each question. Any short answer goes.
3. A **simulated crowd of eight AI characters** answers the same questions.
4. An AI judge checks your answer for **validity** and puts equivalent answers in the **same group**.
5. The **rarer your right answer**, the more points you get.

After each answer you see a score stamp, the reason for the verdict, and the crowd's answers grouped by meaning. After four questions you get a total score out of 400, a tier name, a per-question breakdown, a copyable text result, a downloadable 16:9 result card, and your streak and history for the last seven days.

## The honest design (browser only, no game server)

There is no game server, no accounts of our own, and no database. Pollinations is the only backend.

| Part | How it works |
| --- | --- |
| **Daily questions** | A fixed bank of 96 questions (16 in each of 6 categories) lives in [`src/lib/questions.ts`](src/lib/questions.ts). The daily set is picked with a seeded shuffle whose seed is an FNV-1a hash of `rarebird:questions:<UTC date>`. Four questions from four different categories. Same date, same set, for every player. A new set starts at 00:00 UTC. |
| **Who plays** | You, against yourself and the clock. There are no other live players in the game. |
| **The crowd** | Eight AI characters with fixed personalities (the Literalist, the Teenager, the Professor, the Chef, the Poet, the Traveller, the Kid, the Contrarian). One batched Pollinations call asks a model to answer as all eight. The UI always calls them **simulated AI players** and never pretends they are real users. |
| **Validity and equivalence** | Every question has a short, plain-language rule in the bank. The judge prompt includes that rule, your answer, and the eight crowd answers. The judge returns a validity flag and a group key per answer. Answers with the same group key mean the same thing. |
| **Scoring** | A valid answer starts at **100 points**. Each crowd member who gave the same valid answer costs **10 points** (`100 − 10 × matches`). A valid answer always keeps at least **20 points**. An invalid answer earns **0**. Four questions, **400 points** maximum. |
| **Why it is fair-ish** | Question selection and scoring are deterministic, and the judge gets the same rule for a question every time. The crowd's exact words can vary a little between runs, because it is AI. Treat the score as a rarity signal against today's simulated crowd, not as a world ranking. This is stated in the app too. |

This design was chosen because a browser-only game cannot count real live answers. The simulated crowd is a transparent stand-in, and the game says so on the home page, during play, on the result screen, in the downloaded card, and in the share text.

## Pollinations integration

- **Sign-in and billing:** the page uses the drop-in [`<polli-connect>`](https://github.com/pollinations/pollinations/blob/main/BRING_YOUR_OWN_POLLEN.md) element from `@pollinations/ui` (pinned CDN version `0.1.0-alpha.20`). There is no App Key and no API key in the repository. After the user connects, the app reads `connect.apiKey` (the user's own short-lived `sk_…` key) and sends it as `Authorization: Bearer <key>`.
- **Who pays:** the player. Every request is billed to the player's own Pollinations balance or quest credit. The app shows the estimated cost of the finished puzzle using the token usage returned by the API and the live model prices.
- **Cancel or leave sign-in:** if sign-in is cancelled, or if the player presses Back from the Pollinations sign-in page, a short status line says sign-in was not finished. The connect element is then mounted again with fresh state, so the Connect button starts a new attempt without a page reload. (The widget keeps an "authorization started" flag in memory; a page restored from the browser's back-forward cache would otherwise keep that flag set.)
- **Key handling:** the key is kept by `<polli-connect>` in `sessionStorage` (it lasts until the tab closes). Rarebird never writes it to `localStorage`, a URL, a log, or a server. The only destination for requests is `https://gen.pollinations.ai`.
- **Text endpoint:** `POST https://gen.pollinations.ai/v1/chat/completions` with an OpenAI-compatible body:

  ```json
  {
    "model": "openai/gpt-5.4-nano",
    "messages": [{ "role": "system", "content": "…" }, { "role": "user", "content": "…" }],
    "temperature": 1,
    "max_tokens": 1400,
    "reasoning_effort": "none",
    "seed": 123456
  }
  ```

  This matches the [Pollinations API reference](https://gen.pollinations.ai/docs) (`/v1/chat/completions`, bearer auth, `model`, `messages`, `temperature`, `max_tokens`, `reasoning_effort`, `seed`). `reasoning_effort: "none"` keeps reasoning models from spending the token budget on thinking for these short JSON tasks; Pollinations drops or lowers it for models that need reasoning. The response is read as `choices[0].message.content` plus `usage.prompt_tokens` and `usage.completion_tokens`. A reply with `finish_reason: "length"` or HTTP 400 `output_token_limit_exceeded` counts as cut short.
- **Models:** the default is `openai/gpt-5.4-nano`. It has `paid_only: false` in [`/text/models`](https://gen.pollinations.ai/text/models), so quest credit can pay for it. The model picker loads the live `/text/models` list and shows only non-paid (`paid_only !== true`) chat models by default. A checkbox can reveal **paid-only models as an optional extra**, clearly marked, because quest credit cannot pay for them.
- **Batching and cost:** a full puzzle makes **6 small requests**, not one per tiny step:
  1. one crowd call for question 1,
  2. one crowd call for questions 2–4 together,
  3. four judge calls, one per answer.

  With the default model a puzzle typically costs well under one US cent (the result screen shows the measured estimate). Each call has a 40-second timeout. Calls retry once on rate limits, server errors, network slips, timeouts, and empty replies. A reply cut short by the token budget is retried with double the `max_tokens` (and a new body, so a shared cache cannot replay the truncated one). A failed crowd call can be retried from the play screen.
- **Error handling:** 401 asks you to reconnect, 402 explains the low balance, 403/404 suggest another model, 429/5xx retry and then show a retry button, and unreadable model replies become a friendly "try again" message.

## Accessibility and UX

- Semantic landmarks, a skip link, labelled inputs, visible focus rings, and an `aria-live` status region for judging and reveal results.
- Keyboard friendly: type, press **Enter** to lock in, press **Tab** then **Enter** on the next button. Focus moves to the reveal heading after each judgment and back to the answer field on the next question.
- The crowd status, verdict, and score are conveyed with text, not only colour.
- Responsive from 390 px phones to wide desktops. Reduced-motion preferences are respected.
- Original branding and a field-guide look: warm paper, ink outlines, vermilion accents, Fraunces and Inter (bundled locally through `@fontsource-variable`).

## Run locally

Requirements: Node.js 20 or newer (tested on Node 24) and npm.

```bash
npm install
npm run dev        # http://localhost:5173
```

Create a production build and preview it:

```bash
npm run build      # typecheck + vite build into dist/
npm run preview    # http://localhost:4173
```

Click **Connect** in the top-right corner and approve access on the Pollinations consent screen. Then play. No `.env` file and no key are needed.

## Checks

```bash
npm run typecheck      # tsc --noEmit
npm test               # 54 unit tests (vitest)
npm run build          # typecheck + production build
npm run check:browser  # headless Chromium run of the real UI with a mocked Pollinations API
```

The unit tests cover the seeded question selection, date helpers, crowd and judge reply parsing (including malformed replies), the scoring math, API request shape and error mapping, history and streaks, share text, and the store.

`scripts/browser-check.mjs` serves `dist/` under the `/rarebird/` sub-path (the same path GitHub Pages uses) and drives the app in headless Chromium while intercepting `https://gen.pollinations.ai/**`:

- **Mocked, not real:** the test uses a fake key (`sk_browser_check_key`) and Playwright routes. No real request and no real money is involved. The mock checks that the app sends `POST /v1/chat/completions` with the bearer token from `connect.apiKey`, the chosen model, the documented body fields, two crowd calls (batch sizes 1 and 3), and four judge calls.
- **What it checks:** connect prompt, `<polli-connect>` upgrade, model list filtering, a full four-question run, reveals and cluster display, total score, copy-to-clipboard, PNG card download (1600×900), reload persistence, streak and history, mid-game reload and resume, mobile layout without horizontal overflow, and no unexpected console errors.
- Screenshots and the test card are written to `scripts/out/` (ignored by git).
- On a minimal Linux machine without Chromium libraries, run `npx playwright install chromium` first. On Debian/Ubuntu you may also need `npx playwright install-deps chromium` (or the equivalent libraries) and a font package.

The mocked responses were checked against the live service separately: a `GET https://gen.pollinations.ai/text/models` request returns the live list with `paid_only` flags and prices, and an unauthenticated `POST /v1/chat/completions` returns HTTP 401 with a JSON error and permissive CORS headers (`access-control-allow-origin: *`, `access-control-allow-headers: authorization,content-type`).

## Project layout

```text
index.html                 page shell, <polli-connect> script tag, meta
src/
  main.tsx                 entry point
  App.tsx                  views, connect.apiKey wiring, model list, store
  styles.css               field-guide design system and responsive rules
  components/
    Header.tsx             brand, date pill, streak, <polli-connect>
    Home.tsx               hero, scoring table, rules, history, model settings
    Game.tsx               four questions, batched crowd calls, judging, reveal
    Result.tsx             total score, tier, breakdown, share, streak
    Breakdown.tsx          per-question summary rows
    ShareBar.tsx           copy result, download card, native share
    Brand.tsx              feather mark and crowd dots
  lib/
    date.ts                UTC date keys, formatting, countdown
    rng.ts                 FNV-1a hash, mulberry32, seeded shuffle
    questions.ts           96-question bank and daily selection
    crowd.ts               personas, prompts, reply parsing, scoring, clusters
    api.ts                 Pollinations client, error mapping, model list, cost
    history.ts             localStorage store, streaks, day result
    share.ts               share text and score bar
    card.ts                canvas result card (1600×900 PNG)
scripts/
  browser-check.mjs        headless browser run with mocked Pollinations
.github/workflows/deploy.yml   GitHub Pages deployment (build, test, deploy)
docs/
  screenshot.png           real app screen (1600×900)
```

## Notes and limits

- **Daily reset:** 00:00 UTC for everyone.
- **One puzzle per day per browser:** the result is stored under the date in `localStorage`. Clearing site data lets you replay the same day.
- **Local data only:** streak and history live in `localStorage` under `rarebird:v1`. Nothing is uploaded.
- **Model choice:** the default model is cheap and non-paid. If another model ignores JSON instructions, the app asks you to try again or pick another model; the default is the recommended one.
- **Question bank:** four questions a day from 96 means the bank cycles about every three to four weeks. Add questions to `src/lib/questions.ts` to extend it.
- **No App Key:** the consent screen shows the site hostname instead of a custom app name. Adding `app-key="pk_…"` to `<polli-connect>` and registering the page URL as a redirect URI is optional.

## License

MIT — see [LICENSE](LICENSE).
