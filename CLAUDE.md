# Project brief
Portfolio project: lay a real disaster's footprint over any place in the lower 48 states and count the homes inside. Read README.md and DECISIONS.md first.

## How to work with me
- I make the geospatial decisions. Lay out options and trade-offs, then let me choose.
- Record each choice and why in DECISIONS.md. Entries marked **open** are starting values I haven't confirmed.
- Explain the SQL and spatial logic so I can defend it.

## Rules
- Personal project, public data only. Do not commit anything in data/.
- Say "homes in the path", never homes damaged, and never call it a forecast. People died in these events, so keep the tone serious.
- The grid counts home addresses, not people.
- Show a range with every count.
- Database: PostGIS. Run scripts/check_browser.mjs after any change to grid.js, rules.js or the data.
