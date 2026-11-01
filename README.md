# Gapcheck

**Chat, is this real?**

Viral clips make fringe positions feel like majorities. Gapcheck is a guess-then-reveal quiz that pushes back with data: you commit to a guess about a controversial but measurable topic (marriage, children, fertility, wealth, migration), then it shows you the published survey figure, how far off you were, and the primary source. At the end of a run you get a *perception score* (your average number of points off reality) and a line you can share.

It's a static site: plain HTML, CSS and vanilla JS, with no framework, no build step and no analytics.

## How it looks

The app is a single scrolling feed, laid out like a social timeline. Each question is a thread of three posts:

1. **The Feed** posts a viral take (the `claim`). "The Feed" is a fictional account, labelled "not a real account" on every post, standing in for the online narrative. It never names or imitates a real person or platform.
2. **Gapcheck** replies with the survey question and a slider. A generated visual (a 100-dot grid for percentages, a row of ten figures for fertility rates) fills in as you drag.
3. When you lock in your guess, **Gapcheck** posts the check: your guess, the crowd's average guess where the source measured one, and the reality, side by side, followed by the explanation, source links and a share button.

You can answer posts in any order. The score card at the bottom of the feed fills in once every post has been checked.

All visuals are drawn by the app from the data (SVG), so there are no images to license or source. Chart colours are separate from text colours (`--mark-*` tokens in `styles.css`) and were picked to stay distinguishable for colour-blind readers in both light and dark mode; if you change them, keep "you" and "reality" far apart in hue and test them.

## Data integrity rules

These are non-negotiable.

1. Every statistic must trace to a named primary source (Pew, DHS/NDHS, Ipsos, Afrobarometer, NBS, World Inequality Database, etc.) with a working URL. Verify at source before adding; never add a number from recall or from a secondary blog.
2. If a stat can't be verified, it doesn't ship. No rounding up, no paraphrasing figures.
3. Only questions a real survey actually asked. Note each stat's year and population scope in the data.

The same standard covers numbers in the `why` text, not just `actual` and `crowd`.

## Engineering rules

- Static site, vanilla JS, no frameworks, no analytics, no build step for now.
- Any future API or script must return real error statuses on failure. Never a 200 with an error string in the body.

## Project layout

```
index.html          page shell (masthead, containers)
styles.css          all styles; light/dark theme tokens live on :root
app.js              the feed: pinned intro → one thread per question → score card; draws the SVG visuals
questions.json      the question bank
scripts/validate.js schema check for questions.json (npm run validate)
```

## Run locally

`app.js` loads `questions.json` with `fetch`, and browsers block that for `file://` pages. Opening `index.html` by double-clicking it will show a "question bank didn't load" screen, so serve the folder over HTTP instead:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

or

```sh
npx serve .
```

## Validate the question bank

```sh
npm run validate
```

This needs Node 18 or later and installs no dependencies. The script checks that required fields are present and typed correctly, that `actual` (and `crowd`, if present) falls within `[min, max]`, that source URLs (including any in `extraSources`) are well-formed http(s), and that there are no duplicate ids or unknown fields. It exits `0` when everything passes, `1` if any check fails (every problem is listed), and `2` if the file can't be read or parsed.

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
     "population": "U.S. never-married adults ages 18–34 (sample: ...)"
   }
   ```

   | Field | Required | Notes |
   |---|---|---|
   | `id` | yes | Unique, lowercase kebab-case. Start it with the region (e.g. `us-`, `ng-`, `intl-`). |
   | `category` | yes | Shown as a hashtag on the post. |
   | `claim` | yes | The viral take "The Feed" posts. It paraphrases a narrative the `why` text answers, in a casual social-media voice. It must not contain digits: every figure in the app has to come from a sourced field, and the validator enforces this. |
   | `question` | yes | Keep it faithful to what the survey actually asked. |
   | `unit` | yes | `"%"` means the reveal says "percentage points"; any other unit is printed as written. |
   | `min`, `max`, `step` | yes | Slider range. Steps below 1 display one decimal place. The slider starts at the midpoint. The visual depends on the range: `0–100` with whole steps gets the 100-dot grid, `0–10` gets ten figures, anything else gets a bar. |
   | `actual` | yes | The published figure, exactly as published. |
   | `crowd` | no | The public's average guess, if the source measured one. Shown as a "Crowd" visual between "You" and "Reality". |
   | `crowdNote` | with `crowd` | Caption under the comparison explaining what the crowd figure is. |
   | `why` | yes | Context shown after the reveal. |
   | `sourceName` | yes | Publisher and publication year, as shown to users. |
   | `sourceUrl` | yes | A direct link to the report or page that contains the figure, not a homepage. |
   | `extraSources` | no | Array of `{ "name", "url" }` for any other source the `why` text relies on (e.g. a world average from a second dataset, or a topline with a breakdown the main source doesn't print). Shown as "Also:" links after the main source. |
   | `surveyYear` | yes | Fieldwork year: `"2023"` or `"2023-24"`. This may differ from the publication year in `sourceName`. |
   | `population` | yes | Who was surveyed: country, ages, any sample restrictions. |

3. Run `npm run validate` and fix anything it reports.
4. Serve the site locally and play through your new question once.
5. If you've cited a new source, add it to the footer list in `renderFoot()` in `app.js`.
