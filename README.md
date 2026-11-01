# Gapcheck

**Chat, is this real?**

Viral clips make fringe positions feel like majorities. Gapcheck is a guess-then-reveal quiz that pushes back with data: you commit to a guess about a controversial but measurable topic (marriage, children, fertility, wealth, migration), then it shows you the published survey figure, how far off you were, and the primary source. As you go, it keeps a running *perception score* (your average number of points off reality), with a score card you can share every ten checks.

It's a static site: plain HTML, CSS and vanilla JS, with no framework, no build step and no analytics.

## How it looks

The app is a single scrolling feed, laid out like a social timeline. Every thread opens with a picture: a card coloured by topic, with its hashtags and "Chat, is this real?". There are two kinds of thread:

- **A hand-picked check** (Featured) opens with **The Feed** posting a viral take (the `claim`) as a quote card. "The Feed" is a fictional account, labelled "not a real account" on every post, standing in for the online narrative; it never names or imitates a real person or platform. **Gapcheck** replies with the survey question and a slider.
- **A generated check** has no take. A take is a claim people actually make, and a template can't know that anyone makes it about a given place, so generated checks never invent one: **Gapcheck** posts the question itself as the card, with the slider under it. The validator enforces this (a question with `provenance` must not carry a `claim`; one without must).

The feed stays compact, like a timeline: the card, the question, a slider and **Lock in my guess**. Once locked in, Gapcheck replies with one short result: the verdict, **You** and **Reality** as dots on the question's whole scale with the gap between them, and the source (plus the exact value, for figures shown rounded). **Full breakdown →**, or tapping the card, opens the check's own page.

### Check pages

Every check has its own address, `?c=<id>` (for example `/?c=dhs-child-marriage-ke2022dhs-national`), so a shared link opens straight onto that check rather than the top of the feed. The page shows the whole check: the guess with its generated visual (a 100-dot grid for percentages, a row of ten figures for fertility rates) that fills in as you drag, and after locking in, the result image (**the gap line**: the question's full scale as a number line with *You* and *Reality* as dots, the band between them labelled "The gap", and the crowd's average guess as a third dot where the source measured one), the verdict, explanation, source links, sharing, the live crowd line and reactions. The image is rendered on the spot from the data; until it's ready (or if the browser can't draw it) the same comparison shows as an SVG chart.

Opening a page from the feed adds a browser history entry, so **← Back to the feed**, the browser's back button or edge swipe, or **swiping right anywhere on the page** (as on a post on X) returns to the same scroll position. The swipe follows the finger and ignores vertical scrolls, drags on the slider, and touches at the very left edge, which the browser's own back swipe handles. A check answered on its page shows as answered in the feed, and is counted once. Arriving on a link replaces the history entry, and Back lands on the feed. A link to a check that's no longer in the bank says so. Share text ends with the check's link. The page runs entirely in the browser: the id is looked up in Featured, then through `data/search-index.json`, which knows each check's pack and file.

The feed is endless. Tabs along the top pick where posts come from: **For you** (the Featured posts first, then generated ones), **Featured** (the hand-written questions) or a generated pack such as **Family & society** (DHS) or **World** (World Bank). More threads load as you scroll, each from a randomly chosen country so one country doesn't dominate. The top bar shows how many you've checked and your running average, and every ten checks a score card appears with a share line. Each check is labelled **Survey data**, **Official estimate** or **Official records** (see `dataKind`).

Every check can be shared as media, made from the data in the browser by `share.js`:

- **Share as image:** a 1080×1350 PNG, rendered when you lock in so the tap goes straight to the share sheet (or downloads on desktop), (Instagram/X feed size) with the masthead and mantra, The Feed's claim and the question (or, for a generated check, its hashtag and the question as the headline), the gap line, the verdict, and the source with its *Survey data* / *Official estimate* label.
- **Share as video:** an 8.5-second 1080×1920 vertical clip (TikTok, Reels, Shorts). The claim (or, with no claim, the question) is on screen from the first frame (platforms use it as the thumbnail), then the question, then your guess lands on the line, the gap grows towards reality and reality lands, then the verdict and source. It's recorded in real time with `MediaRecorder`: MP4 where the browser supports it (Chrome, Edge, Safari), WebM otherwise, and the button is hidden where recording isn't possible. Keep the tab visible while it records. Numbers only appear once their dot has landed, so no frame shows a figure that isn't the data. The axis always spans the question's whole range (0–100, 0–10 children, 10–35 years, 0–250 deaths per 1,000), never a cropped window that would exaggerate the gap; when You and Reality are close, their labels stack rather than overlap.

Sharing happens on a check's page. A recorded video appears under the check with **Share** (the phone's share sheet, where the browser supports sharing files) and **Download**. Nothing is uploaded anywhere.

### Explore and hashtags

Like Twitter, most people browse rather than type exact phrases. Every card carries its hashtags, a topic (`#Migration`) and, for generated checks, a country (`#Nigeria`). Tapping one opens a feed of every check with that tag, as its own tab with a header ("#Migration · 216 verified checks about migration, from every pack"). Country feeds show national figures before regional ones. At the top of **For you**, an **Explore** row offers every topic as a chip and a **Pick a country** box. The list behind it, `data/explore.json` (topics and countries with check counts, a few KB), is built with the search index.

### Ask Gapcheck

At the top of the **For you** feed, people can paste a viral take they've seen ("Girls in Jigawa are all married off before 18") and press **Check it**. Their take appears as their own post, Gapcheck replies, and the closest verified checks follow as normal guess-first threads.

- It only ever **picks** verified questions; every figure still comes from the question bank. If nothing matches, it says *"We don't have verified data on that yet"*, never guesses, and offers every topic as a chip to browse instead (plus the country, if one was recognised). No AI writes an answer.
- It runs entirely in the browser against `data/search-index.json` (about 150 KB compressed, loaded on first use). What's typed stays on the device unless the person taps **Request this**.
- Matching: places first (country names, demonyms like "Nigerian", region names like "Jigawa"; longest name wins; a country name one letter off, like "Nigria", still matches when nothing matches exactly), then topic words. Topic words come only from `scripts/search-synonyms.json` and the category name: words lifted from claims were too noisy, and generic words like "people" or "everyone" never count alone. Rarer words and multi-word phrases count for more. A place plus a topic gives that place's figure (and the national one for a region); a topic alone gives featured questions or the topic in a few countries; a place alone gives a few checks about that place.
- Duplicates of the same measure for the same place are shown once: a featured question beats a generated one, and a survey figure beats a modelled estimate (`templateSameAs`).

### Reactions

Under each check (on the deployed site), 😮 Surprised · 🤷 Expected · 🤨 Doubt it work like a like button: tap to react, tap again to undo, tap another to switch. Counts update immediately; the change is sent once, a second after the last tap, and the device remembers its reaction so it shows on return.

### Saved

Each check has a **Save** button, like X's bookmarks. Saved checks appear on the **Saved** tab (with a count), newest first, including ones already answered. The list is kept in `localStorage` (`gapcheck-saved`, up to 1,000 ids) on that device only: nothing is sent to the server, and clearing site data clears it. Saved ids are resolved through `data/search-index.json`, so a check removed from the data quietly drops out.

All visuals, in the feed and in shared media, are drawn by the app from the data (SVG and canvas), so there are no images to license or source. Chart colours are separate from text colours (`--mark-*` tokens in `styles.css`) and were picked to stay distinguishable for colour-blind readers in both light and dark mode; if you change them, keep "you" and "reality" far apart in hue and test them.

## Data integrity rules

These are non-negotiable.

1. Every statistic must trace to a named primary source (Pew, DHS/NDHS, Ipsos, Afrobarometer, NBS, World Inequality Database, etc.) with a working URL. Verify at source before adding; never add a number from recall or from a secondary blog.
2. If a stat can't be verified, it doesn't ship. No rounding up, no paraphrasing figures.
3. Only questions a real survey actually asked. Note each stat's year and population scope in the data.

The same standard covers numbers in the `why` text, not just `actual` and `crowd`.

**Amendment to rule 3 (decided 2026-11-01):** official modelled estimates from a primary statistical body (e.g. UN Population Division, World Bank, IOM/UN DESA migrant stock) may ship alongside survey-measured figures, as long as each question is labelled with `dataKind` (`"survey"`, `"estimate"`, or `"record"` for counts from official registers such as parliament seats or recorded homicides) and never mixes kinds for its main figure. Rules 1 and 2 apply to all of them unchanged.

**Display precision (decided 2026-11-01):** figures published with more decimals than are readable (the World Bank API gives values like 4.21348314606742) are shown to one decimal using standard rounding. The exact published value is kept in `actualExact`, disclosed in the explanation, and the validator checks the shown value is that exact value correctly rounded, never nudged.

## Engineering rules

- Static site, vanilla JS, no frameworks, no analytics, no build step for now.
- Any future API or script must return real error statuses on failure. Never a 200 with an error string in the body.

**Amendment to "no analytics" (decided 2026-11-01):** the rule now means *no tracking of people*. Allowed: Cloudflare Web Analytics (cookieless, aggregate only) and anonymous first-party events stored by Gapcheck's own backend: guesses, reactions, share taps, and Ask Gapcheck takes **only when the user taps "Request this"**. Still not allowed: third-party or advertising trackers, cookies used for tracking, accounts, stored IP addresses or any other personal identifier.

## Project layout

```
index.html                     page shell (masthead, tabs, containers)
styles.css                     all styles; light/dark theme tokens live on :root
app.js                         the endless feed, tabs, score cards; draws the SVG visuals
share.js                       draws a check as a shareable image or short video (canvas)
questions.json                 Featured: hand-written, hand-verified questions
data/packs.json                list of packs shown as tabs (Featured + generated)
data/<pack>/manifest.json      a generated pack: counts, citation, one file per country
data/<pack>/<CC>.json          generated questions for one country (CC = DHS country code)
scripts/validate.js            schema check for every question in every pack (npm run validate)
scripts/ingest/dhs.mjs         builds the DHS pack from the DHS Program API (npm run ingest:dhs)
scripts/ingest/dhs-templates.json  hand-reviewed question templates for that pack
scripts/ingest/lib.mjs         shared ingest helpers (fetching, cleaning, dedupe, diffing)
scripts/recheck.mjs            re-fetches a random sample from every pack's source API and compares (npm run recheck)
scripts/ingest/worldbank.mjs   builds the World pack from the World Bank API (npm run ingest:wb)
scripts/check-links.mjs        checks every source link still works (npm run check:links)
search.js                      Ask Gapcheck matching (browser + Node)
scripts/build-index.mjs        builds data/search-index.json (npm run build:index)
scripts/search-synonyms.json   search words per topic, place aliases (search aids only, never data)
scripts/test-browser.mjs       end-to-end test in headless Chrome (npm run test:browser)
tests/                         unit and validator tests (npm test)
.github/workflows/ci.yml       CI: tests on every push, live source re-check every Monday
_headers                       security headers (CSP etc.) for Cloudflare Pages
scripts/deploy.mjs             packages dist/ and publishes to Cloudflare Pages (npm run deploy, npm run dev:api)
functions/api/                 backend endpoints (Cloudflare Pages Functions)
lib/api.mjs                    shared backend code: errors, validation, rate limiting
migrations/                    D1 database schema
wrangler.toml                  Cloudflare project + database binding
```

## Run locally

Asset links in `index.html` carry the version (`app.js?v=0.12.0`) so browsers fetch new code after an update, and `app.js` adds the same `?v=` to every data request (packs, questions, search index), since `_headers` lets browsers cache data for an hour. Bump the version in `package.json` and `index.html` together (a test checks they match).


`app.js` loads `data/packs.json`, `questions.json` and the pack files with `fetch`, and browsers block that for `file://` pages. Opening `index.html` by double-clicking it will show a "question bank didn't load" screen, so serve the folder over HTTP instead:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

or

```sh
npx serve .
```

## Deploy

The site is hosted on Cloudflare Pages: project `gapcheck`, live at **https://gapcheck-a63.pages.dev**. (Cloudflare added the `-a63` suffix because `gapcheck.pages.dev` already belonged to an unrelated site also called "GapCheck"; a custom domain would remove the suffix.) One-time setup: `npx wrangler login`. Then:

```sh
npm run deploy           # runs npm test, sets up the database if needed, packages dist/, publishes
npm run deploy -- --dry  # package dist/ only, to see what would be uploaded
npm run dev:api          # the whole stack locally (site + functions + local database) on http://127.0.0.1:8788, no login needed
```

There's still no build step: `scripts/deploy.mjs` copies `index.html`, `styles.css`, `app.js`, `share.js`, `search.js`, `questions.json`, `_headers` and `data/` as-is into `dist/`, so tests, scripts and docs are never uploaded. The one change is a `<meta name="gapcheck-api" content="/api">` tag added to `dist/index.html`: it tells the app a backend exists. Without it (e.g. `python3 -m http.server`) the app makes no backend calls and shows no backend buttons. `_headers` sets a strict Content-Security-Policy (only our own files, Google Fonts, and Cloudflare's analytics beacon) plus other security headers; the browser test serves the same headers and fails on any policy violation.

The first deploy creates the D1 database and writes its id into `wrangler.toml`; commit that change. Schema changes go in a new file in `migrations/`, which deploy applies.

## Backend

Cloudflare Pages Functions (`functions/api/`, shared code in `lib/api.mjs`) with a D1 database (`migrations/`). It exists for the features the [analytics amendment](#engineering-rules) allows, and stores **only** a question id, a value or reaction, and the day: no IP address, no cookie, no time of day, no user id.

| Endpoint | Does | Errors |
|---|---|---|
| `POST /api/guess {id, value}` | Records a locked guess (the app sends each question once per device) | 400 value outside the question's range or not a number, 404 unknown question |
| `GET /api/crowd?id=` | `{n, avg, minForAverage, reactions}`; `avg` stays `null` until 30 guesses | 400 missing id, 404 unknown question |
| `POST /api/react {id, kind, previous}` | Adds `kind`, removes one `previous`, or both (a switch); `null` for none. Kinds: `surprised`, `expected`, `doubt`. A removal never takes a count below zero | 400 unknown kind, nothing to change, or kind equals previous |
| `POST /api/request {text}` | An Ask Gapcheck take with no match, sent only when the person taps **Request this** (1–280 characters) | 400 empty or too long |
| `GET /api/health` | 200 when the database answers | 503 |

Every endpoint returns a real status: 405 (with `Allow`) for the wrong method, 415 if the body isn't JSON, 413 over 2 KB, 429 (with `Retry-After`) for more than 60 writes a minute from one client (the address is hashed with a daily salt and only held in memory), 503 if the database or question index is unavailable. Question ids and ranges are checked against the deployed search index, so impossible guesses can't skew averages.

In the app, the crowd line always reads "Gapcheck players … Players, not a survey" so it can't be mistaken for survey data, and it shows only a count until a question has 30 guesses. `tests/api.test.mjs` runs every endpoint against a real SQL engine (`node:sqlite`); `node scripts/test-browser.mjs --base http://127.0.0.1:8788/` runs the browser test against the local stack, including the crowd line, reactions and "Request this".

## Tests and checks

Everything needs Node 18 or later and installs no dependencies. Every script exits `0` on success, `1` when a check fails and `2` when it couldn't run (unreadable file, no network, no browser), never a success code with an error message.

| Command | What it checks | Network |
|---|---|---|
| `npm test` | Unit tests for the ingest helpers, Ask Gapcheck matching, the validator's own rules (each rule is tested to fail on a bad example), release consistency (asset versions, footer version, a card colour for every category), then the validator over the whole bank and a check that the search index is up to date | no |
| `npm run test:browser` | The real site in headless Chrome at phone width (light) and desktop width (dark): feed, tabs, answering, running score and score card, result images, image share, video recording, generated pack, labels, no horizontal overflow, no console errors, and the error screen when a fetch fails. Needs Chrome or Chromium (`CHROME_PATH` to point at one). | no |
| `npm run recheck` | Re-fetches a random sample of generated figures from every pack's live source API (DHS, World Bank) and compares, at full precision | yes |
| `npm run check:links` | Every distinct source page/report link, plus a sample of API links, still loads | yes |

CI runs `npm test` and `npm run test:browser` on every push. Every Monday (and on demand from the Actions tab) it runs the recheck and the link check; a red run there means a source revised a figure or a link broke, which needs a re-ingest or a source update, not a code fix.

### The validator

```sh
npm run validate
```

It checks `questions.json` and every file of every pack listed in `data/packs.json` (including that each manifest's counts match its files and that it carries a citation). The script checks that required fields are present and typed correctly, that `actual` (and `crowd`, if present) falls within `[min, max]`, that source URLs (including any in `extraSources`) are well-formed http(s), that `actual` can be shown exactly at the slider's precision, and that there are no duplicate ids (across all files) or unknown fields. It also catches template and encoding bugs before they ship: unfilled `{placeholders}`, "undefined"/"NaN"/"null" in text, mojibake, stray or doubled whitespace, implausible survey years, over-long claims, generated questions without `provenance`, generated questions that carry a `claim`, and hand-written ones without one. It exits `0` when everything passes, `1` if any check fails, and `2` if a file can't be read or parsed.

## Generated packs

Hand-writing is how Featured questions are made. Everything else is generated from primary-source APIs by an ingest script, so that each figure is fetched, not typed:

1. **Templates** (`scripts/ingest/<source>-templates.json`) are written and reviewed by a person once each. A template names one indicator and gives the question wording, unit, range and population, with `{place}` and `{year}` filled in per country, region and survey. Question wording must stay within the indicator's official definition, which is copied verbatim into the template from the source's own API. Templates carry no viral take: until v0.12 each had one (for example "Girls in {place} are still married off as children"), but filled in for thousands of places they put words in the mouths of people nobody had heard say them, so they were removed from the templates and the generated data.
2. **The ingest script** fetches every value for those indicators, fills the templates and writes one file per country plus a manifest. Every number in the generated `why` text comes from the same source and survey: the national figure, the previous survey, the highest and lowest region, and a paired indicator where the template names one. Each question records its `provenance` (indicator, survey and record IDs) and links both the survey's report and the exact API query. The script exits `1` and writes nothing if any value is out of range, two records for the same place disagree, a placeholder can't be filled, or **an indicator's official definition no longer matches the one quoted in the template** (the wording then needs a human re-review). It exits `2` on any network or HTTP failure.
   Before writing, it compares the new build with the pack on disk and prints what changed (questions added and removed, every value that changed, countries that disappeared). It **refuses to write if the pack shrank by more than 10%**, since a partial API outage can return a normal response with fewer rows; pass `--allow-shrink` only when the shrink is expected. Output is sorted by id so diffs stay readable.
3. **`npm run validate`** checks every generated question like a hand-written one.
4. **`npm run recheck`** re-fetches a random sample (default 50) across every generated pack from its live source API and fails on any mismatch. Run it before committing regenerated data. CI also runs it weekly.

### DHS: Family & society

Built from the [DHS Program Indicator Data API](https://api.dhsprogram.com/) (open access; any app using it must show their citation, which the manifest stores and the footer displays). Seventeen templates, filled for each country's latest standard DHS survey from 2010 onwards, nationally and for every region:

- **Fertility:** total fertility rate; wanted fertility rate; teenage childbearing
- **Children:** ideal family size (women, men); wanting no more children (married women, married men); under-five mortality
- **Marriage:** married by 18 (women 20–24); median age at first marriage; never married; polygyny (co-wives)
- **Gender:** agreeing a husband is justified in beating his wife (women, men)
- **Family planning:** modern contraceptive use (married women)
- **Education:** literacy (women, men)

The pack id stays `dhs-marriage-fertility` (it's in every question id and file path); only its title changed. Only rows DHS marks as preferred are used; alternate boundary schemes (regions without a level rank, e.g. "Dhaka before 2015") are skipped.

```sh
npm run ingest:dhs        # fetch + rebuild data/dhs-marriage-fertility (add -- --dry to only print counts)
npm run build:index       # rebuild the Ask Gapcheck search index (npm test fails if it's stale)
npm run validate
npm run recheck           # or: npm run recheck -- 200
```

To add a template, add an entry to `dhs-templates.json` using an indicator ID from `https://api.dhsprogram.com/rest/dhs/indicators`, copy its `Definition` verbatim into `definition` (ingest fails if it doesn't match), and write question wording that doesn't go beyond it. Things the DHS data has taught us to check:

- **Age ranges:** use `{ages}`, which comes from the national row's own label (e.g. "Total 15-49"), not the survey's interview range: men are often interviewed up to 59 but indicators are reported for 15–49. Set `"sex": "M"` on men's templates.
- **Different periods:** if national and regional figures cover different periods (under-five mortality: five years national, ten years regional), give `questionRegional`/`populationRegional` wording and set `regionalPeriodDiffers` so the two are never compared in the explanation.
- **Ranges:** pick `min`/`max` from the real data; ingest fails if any value falls outside.
- **Search words:** add an entry for the template key in `scripts/search-synonyms.json` (`build:index` fails without one).
- **New categories** need a card colour in `CARD_COLOURS` in `app.js` (with at least 7:1 contrast against the card text); `npm test` fails otherwise.

### World Bank: World

Built from the [World Bank World Development Indicators API](https://api.worldbank.org/v2/) (licensed CC BY 4.0; the citation is in the manifest and footer). Twelve templates in `scripts/ingest/worldbank-templates.json`, filled for every economy's latest value from 2015 onwards (about 217 economies, 2,300+ checks): migrant share, fertility, teen births, women in the labour force, women in parliament, homicide rate, extreme poverty ($3.00 a day, 2021 prices), inequality (Gini), life expectancy, unemployment, internet use, urbanisation.

- The World Bank compiles these from other bodies; every check credits the original one (UN Population Division, ILO, Inter-Parliamentary Union, UNODC, ITU, or the World Bank's own household-survey platform). Ingest fails if an indicator's definition (first sentence of its source note, quoted verbatim) or its original source changes.
- Labels follow the source: modelled estimates (UN, ILO, ITU) are `estimate` and say *"national surveys can give different figures"*; parliament seats and homicides are `record`; poverty and inequality come from household surveys (`survey`).
- Explanations add the value ten years earlier and the world figure for the same year, both from the same indicator.
- Country names follow DHS's where both packs cover a country (e.g. "Congo Democratic Republic", "Turkey"), so search finds both; awkward World Bank names ("Korea, Rep.") are mapped in the template file, and ingest fails if a new one appears.
- Where a place has both a DHS survey figure and the UN estimate of the same measure (fertility), Ask Gapcheck shows the survey (`templateSameAs` in `search-synonyms.json`).

```sh
npm run ingest:wb         # fetch + rebuild data/wb-global (add -- --dry to only print counts)
npm run build:index
npm run validate
npm run recheck
```

## Add a question

1. **Verify the figure at the primary source.** Open the report, table or dataset itself and find the exact number, the exact question wording, the fieldwork year and the population it covers. If you can't find all of that, stop here (rule 2).
2. **Add an entry to `questions.json`.** Questions appear in the order of the array.

   ```json
   {
     "id": "us-young-adults-want-marriage",
     "category": "Marriage",
     "claim": "Nobody wants to get married anymore.",
     "question": "Out of 100 never-married Americans aged 18–34, how many say they want to get married someday?",
     "unit": "%",
     "min": 0,
     "max": 100,
     "step": 1,
     "actual": 69,
     "why": "One or two sentences of context. Any number in here must come from the same source.",
     "sourceName": "Pew Research Center, 2024",
     "sourceUrl": "https://www.pewresearch.org/short-reads/2024/02/15/...",
     "surveyYear": "2023",
     "population": "U.S. never-married adults ages 18–34 (sample: ...)",
     "dataKind": "survey"
   }
   ```

   | Field | Required | Notes |
   |---|---|---|
   | `id` | yes | Unique, lowercase kebab-case. Start it with the region (e.g. `us-`, `ng-`, `intl-`). |
   | `category` | yes | Shown as a hashtag on the post. |
   | `claim` | yes (hand-written only) | The viral take "The Feed" posts: a take people actually make, paraphrased in a casual social-media voice, which the `why` text answers. It must not contain digits: every figure in the app has to come from a sourced field. Generated questions (those with `provenance`) must not have one. The validator enforces all three. |
   | `question` | yes | Keep it faithful to what the survey actually asked. |
   | `unit` | yes | `"%"` means the reveal says "percentage points"; any other unit is printed as written. |
   | `min`, `max`, `step` | yes | Slider range. Values are shown with as many decimals as `step` has (`0.1` → one). The slider starts at the midpoint. The visual depends on the range: `0–100` gets the 100-dot grid, `0–10` gets ten figures, anything else gets a bar. |
   | `actual` | yes | The published figure, exactly as published. |
   | `crowd` | no | The public's average guess, if the source measured one. Shown as a "Crowd" visual between "You" and "Reality". |
   | `crowdNote` | with `crowd` | Caption under the comparison explaining what the crowd figure is. |
   | `why` | yes | Context shown after the reveal. |
   | `sourceName` | yes | Publisher and publication year, as shown to users. |
   | `sourceUrl` | yes | A direct link to the report or page that contains the figure, not a homepage. |
   | `extraSources` | no | Array of `{ "name", "url" }` for any other source the `why` text relies on (e.g. a world average from a second dataset, or a topline with a breakdown the main source doesn't print). Shown as "Also:" links after the main source. |
   | `surveyYear` | yes | Fieldwork year: `"2023"` or `"2023-24"`. This may differ from the publication year in `sourceName`. |
   | `population` | yes | Who was surveyed: country, ages, any sample restrictions. |
   | `dataKind` | yes | `"survey"` for a figure measured by a survey, `"estimate"` for an official modelled estimate, `"record"` for a count from official registers. Shown on every check. |
   | `actualExact` | no | The exact published value when `actual` is shown rounded to the step's precision. Must round to `actual`. |
   | `provenance` | no | Machine-readable origin (source, indicator, survey and record IDs, fetch date). Generated questions always have it. |

3. Run `npm run validate` and fix anything it reports.
4. Serve the site locally and play through your new question once.
5. If you've cited a new source, add it to the footer list in `renderFoot()` in `app.js`.
