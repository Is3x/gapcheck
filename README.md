# Gapcheck

**Chat, is this real?**

Viral clips make fringe positions feel like majorities. Gapcheck is a guess-then-reveal quiz that pushes back with data: you commit to a guess about a controversial but measurable topic (marriage, children, fertility, wealth, migration), then it shows you the published survey figure, how far off you were, and the primary source. At the end of a run you get a *perception score* (your average number of points off reality) and a line you can share.

It's a static site: plain HTML, CSS and vanilla JS, with no framework, no build step and no analytics.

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
app.js              quiz flow: intro → questions → reveal → results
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
   | `category` | yes | Short tag shown above the question. |
   | `question` | yes | Keep it faithful to what the survey actually asked. |
   | `unit` | yes | `"%"` means the reveal says "percentage points"; any other unit is printed as written. |
   | `min`, `max`, `step` | yes | Slider range. Steps below 1 display one decimal place. The slider starts at the midpoint. |
   | `actual` | yes | The published figure, exactly as published. |
   | `crowd` | no | The public's average guess, if the source measured one. Shown as a dotted mark on the reveal. |
   | `crowdNote` | with `crowd` | Caption for the dotted mark. |
   | `why` | yes | Context shown after the reveal. |
   | `sourceName` | yes | Publisher and publication year, as shown to users. |
   | `sourceUrl` | yes | A direct link to the report or page that contains the figure, not a homepage. |
   | `extraSources` | no | Array of `{ "name", "url" }` for any other source the `why` text relies on (e.g. a world average from a second dataset, or a topline with a breakdown the main source doesn't print). Shown as "Also:" links after the main source. |
   | `surveyYear` | yes | Fieldwork year: `"2023"` or `"2023-24"`. This may differ from the publication year in `sourceName`. |
   | `population` | yes | Who was surveyed: country, ages, any sample restrictions. |

3. Run `npm run validate` and fix anything it reports.
4. Serve the site locally and play through your new question once.
5. If you've cited a new source, add it to the footer list in `renderFoot()` in `app.js`.
