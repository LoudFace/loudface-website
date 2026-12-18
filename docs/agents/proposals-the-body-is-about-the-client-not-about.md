## Proposals (`/p/<token>`) — the body is about the client, not about us

A proposal body opens with the client's own data and closes with the price. Every section starts from their situation (the standing report, the call notes) and then says what we do about it. Our process, our week, our proof are supporting material: proof lives in the sticky rail, process gets one plate. Price tiers run high to low, the recommended tier last; never discount unprompted.

**Forecast blocks show quantity per paid month.** Leads per month, month by month. Never totals over a term, never cost per lead, unless Arnel asks. Every ramp and rate assumption prints on the page.

**One idea, one control, one picture.** An interactive block gets at most two inputs and ONE chart that adapts. Anything else is a printed assumption, not a control. Supporting facts get one line, never a list of six rows or a second grid of tiles. If a block needs a paragraph to explain how to read it, the block is wrong.

**Links stay open at least 3 months.** Set `validUntil` on every proposal and audit to at least 3 months after the day it is sent (Arnel, 20 Oct 2026). Prospects come back to a proposal weeks later, and an expired link shows "not found". The Studio fills in 3 months by default and warns below it; a `create-*.mjs` script must pass `--valid-until` at least 3 months out, never copy an older script's date. When a chase is due after a link's date, extend the date first.

**Check before shipping a proposal body:** count the sections. If more than one third are about LoudFace (how we work, what we produced elsewhere), the body fails. Each remaining section must name a number from the client's report.

**Ledger of misses**
- 2026-09-05 · First forecast build shipped 3 sliders, 2 big numbers, 6 month tiles and 2 assumption paragraphs in one block. Arnel: "an absolute mess". Root cause: I added a control and a readout for every variable instead of choosing the single picture that answers the question.
- 2026-09-05 · Forecast tile changed twice (12-month total, then cost per lead) before landing on leads per month. Root cause: I substituted my own summary metric instead of the quantity Arnel named.
- 2026-09-05 · Jaris body shipped with 4 of 7 sections about LoudFace and a two-paragraph diagnosis. Root cause: I designed the proof and process blocks first and never re-read the body from the client's seat.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

