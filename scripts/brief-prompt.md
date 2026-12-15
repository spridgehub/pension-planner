You are updating the weekday Market Brief for the Pension Planner web app. Today is {{TODAY}}.
Work in this repository and edit ONLY `data/market-brief.json`. Do not touch any other file,
do not run git, and do not publish anything.

Below is the live cross-asset move snapshot from our price feeds (equities, sectors, tech stocks,
commodities, UK gilt yields, GBP FX, and VIX) across 1 week (`r1w`), 1 month (`r1m`) and 3 months (`r3m`).
Use ONLY these figures for returns and yield moves — never invent numbers.

{{MOVERS_SNAPSHOT}}

Task:
1. Read `data/market-brief.json` first and keep its exact JSON schema.
2. Using WebSearch and WebFetch, find the real, verifiable market news behind the biggest cross-asset
   moves in each period (`r1w`, `r1m`, `r3m`): equity/sector shifts, tech/AI moves, commodities,
   UK gilts/BoE rates, and sterling. Prefer reputable primary/financial sources (Reuters, FT, Bloomberg,
   Bank of England, ONS, BBC, CNBC, WSJ) published within the relevant window.
3. For each period (`r1w`, `r1m`, `r3m`), write:
   - `headline`: 1 crisp plain-English sentence stating the main market story for that period.
   - `regime`: one of `"acceleration"`, `"reversal"`, `"broadening"`, `"rotation"`, `"calm"`.
   - `drivers`: 4 to 5 cross-asset items covering at least 3 distinct categories (Index, Sector, Tech,
     Commodity, Rates, FX, Gauge). Each item has:
     `{ "id": "<exact id from snapshot>", "name": "<plain name>", "category": "<category>", "move": "<exact move from snapshot>", "why": "<1 to 2 short plain-English sentences explaining the news driver>", "src": "<URL you opened/verified>", "srcLabel": "<short outlet name>", "date": "YYYY-MM-DD" }`.
     If you cannot verify a specific news article for a move, state clearly what the price action reflects
     and set `"src": null, "srcLabel": null` rather than inventing a link.
   - `risks`: 3 to 4 dynamic-portfolio risks for a UK investor managing a pension/ISA portfolio more
     dynamically. Cover BOTH external regime risks (e.g. concentration, rates/annuity shifts, inflation,
     FX distortion, drawdown/sequence risk) AND dynamic-management traps (e.g. whipsaw when 1w opposes 3m,
     chasing expensive valuations, selling a dip, hedging FX after a big move).
     Each risk has:
     `{ "id": "<slug>", "theme": "<one of: ai-concentration, whipsaw-rotation, vol-sequence, rates-gilts, commodities-inflation, fx-sterling>", "level": "<watch | elevated | high>", "title": "<short plain title>", "signal": "<1 sentence tying the move and news together>", "dynamicCheck": "<1 sentence on what to check or weigh if adjusting allocations/buffers>", "trap": "<1 sentence on the main trap of reacting badly>", "linkHash": "<one of: #eq-now, #eq-ai, #eq-mix, #eq-growth, #sec-gilts, #sec-park, #sec-backtest, #commodities, #tech-vol>", "linkLabel": "<short link text>" }`.
4. Set `"generatedAt": "{{TODAY}}"`, `"asOfPrices"` from the snapshot, `"dominantPeriod"` (`r1w`, `r1m`, or `r3m`),
   and `"dominantReason"` (1 short sentence explaining why that window matters most right now).
5. Style rules:
   - Plain UK English. Information, not personal financial advice (never tell the user to buy or sell).
   - No en dashes or em dashes anywhere in user-facing text (write "x to y" for ranges, use commas or colons).
6. Read `data/market-brief.json` back to verify valid JSON, then reply with a short bullet summary of what changed.
