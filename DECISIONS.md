# Decisions

Claude picked these starting values on December 29, 2026 so there was something to look at. Each one marked **open** stays that way until Eric confirms or changes it.

| Choice | Now | Why | What else it could be |
|---|---|---|---|
| Edge of the path in Joplin | Where NIST estimated EF-1 winds, 86 mph or more (open) | It is the only mapped edge in an official source | One mile wide throughout, the survey's widest point. See below |
| Path outside Joplin | NOAA's surveyed points, at the widest width given for each stretch: 300 yards west, 1,000 yards east (open) | Official, and the only widths on record | Narrow it toward the ends, or show only the city stretch |
| Homes in partly covered squares | The same share as the area covered (open) | No overall bias in the Wake County test | Count a square only if its center is inside |
| Range | Sized to hold about 9 in 10 real counts (open) | Tested, and narrow enough to be useful | Strict limits: whole squares inside, up to every square touched |
| What "share of America" is measured against | All 8,108,548 squares, including 308,317 with no land (open) | Simple, and matches the published grid | Squares with land only: half the homes would be in 0.97% |
| How the grid reaches the browser | One 2.8 MB file, not map tiles | The slider ranks every square in the country, so it needs them all at once | Map tiles, as in the original plan |
| Page title | "Exploring the U.S. Census Bureau Statistical Grid: Where America Lives, and What a Tornado Would Hit" (**Eric chose this, December 29, 2026**) | Leads with the grid and covers both parts of the page | "Move the disaster", which is still the repository name |
| Compass direction | The path keeps its real heading wherever it goes | Otherwise it would tilt as it moves east or west | None considered |

## How much the path's edge matters

Homes today with the path back on Joplin:

| Path | Area | Homes |
|---|---|---|
| NIST EF-1 edge in the city, NOAA beyond (**used now**) | 34.3 km2 | 6,560 |
| The city stretch only | 13.7 km2 | 6,188 |
| NIST center line, one mile wide in the city | 37.6 km2 | 7,973 |
| NOAA's straight lines at their widest widths | 38.3 km2 | 4,990 |

The last one is low because the tornado bowed north through Joplin, and a straight line misses that. The page's range covers only the partly covered squares, not this choice.

## Checks

- **The load.** The squares add up to 149,679,360 homes, the same as the total line in the Census file.
- **Square positions.** All 8,108,548 squares worked out from their IDs match the Census shapes exactly.
- **The trace.** Eight street crossings land within 39 m, and the figure's scale bar comes out at 1,609 m to the mile. The track is 22.0 miles long, against 22.1 on record.
- **Browser against PostGIS.** The same counts at Joplin and 60 random spots.
- **Partly covered squares.** 1,200 random drops on Wake County, NC, using 375,087 building positions. No overall bias, a typical miss of 2.5%, and 9 in 10 within 6.1%. The range was fitted on half of the drops and held 87% of the other half. The strict limits averaged 3% to 236% of the real count.

## The answer key

Back on Joplin, the count is about 6,600 homes, likely 6,100 to 7,000. NIST recorded **7,411 damaged residential buildings** and 553 others. The plan's "about 8,000 structures" is all buildings: Jasper County counted 7,608 and the Army Corps of Engineers 8,369.

They shouldn't match exactly. The record counts buildings and the grid counts homes, the record includes light damage past the EF-1 edge, and the city has been rebuilt.

## Known limits

- The Wake test used buildings, not homes. Apartments pack many homes into one spot, so real misses may be larger.
- NIST's wind edge comes from a model fitted to fallen trees, not from a survey of every street.
- NOAA's widths are the widest point of each stretch, so the path outside Joplin is probably too wide.
- Homes in Canada and Mexico aren't counted.
