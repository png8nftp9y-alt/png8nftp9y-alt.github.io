# Agenda clocks and date boundaries

The match's `date`, `time`, OOP URL and official court schedule remain source data.
The Worker annotates ITF and Tennis Europe matches with an Italian clock/day using
IANA zones and the date of the match (including daylight saving). Agenda groups
and sorts by that Italian clock/day, and displays `(HH:mm ora italiana)` below the
source clock only when the clocks or dates actually differ. An input fingerprint
prevents a cached conversion surviving a changed source time or schedule anchor.
No fixed country UTC offsets are used. DST gaps/folds and unresolved venue
ambiguity remain `agendaTimeStatus=unresolved_local_zone_or_dst`, without an
invented conversion. Official venue/state/address metadata can resolve homonyms.
The registry uses country aliases including IOC codes, single-zone countries,
city names, administrative regions, and candidate equivalence at the match time.

Relative schedules use the nearest explicitly timed match on the same court/day,
with the preceding match winning a tie. The duration curve is the existing Europe
curve: 90 minutes for positions 1–2, 105 for 3–4, 120 thereafter. It can count
backwards from a closer later clock. It does not invent an anchor or wrap a guess
through midnight. Explicit source clocks always win. Newly acquired full court
lists receive these anchors before projection to observed players. Old stored
court lists require a successful normal acquisition to gain a closer anchor.

## Registry and attribution

GeoNames geographical database: <https://www.geonames.org/export/>, downloaded
2026-12-17, licensed under Creative Commons Attribution 4.0:
<https://creativecommons.org/licenses/by/4.0/>. Credit: GeoNames contributors.
The generated registry is an adaptation (normalized lookup names, IOC aliases,
selected venue aliases and IANA zone indexes). Source dumps are from
<https://download.geonames.org/export/dump/>: `cities5000.zip`, `cities500.zip`,
`countryInfo.txt`, `timeZones.txt`, `admin1CodesASCII.txt`. Checksums are in
`tournament-time-zones-sources.json`. Kosovo's country zone uses the official
GeoNames city records' Europe/Belgrade zone because its country row is omitted
from timeZones.txt. The smaller-city supplement retains only aliases appearing
in the existing official tournament catalogues. Unknown future small venues may
require adding their verified location to a later registry build.

Regenerate with Python's standard library after downloading these files:

```
python3 tools/build-tournament-time-zones.py --input-dir /path/to/geonames
```

The registry is about 962 KB source / 214 KB gzip, bundled only into the Worker;
it is not sent to browsers. Conversion performs no geolocation/API requests,
D1 mutations or R2 writes, and schedules no scans/backfills.

## ITF OOP link

The normal official OOP component selects a day in browser state; it does not
read a `date` query parameter. Its print component supports `orderOfPlayDayId`
with the server-provided printPageUrl, but that print URL was not verified from
the protected tournament HTML. The current generic official OOP link is retained.
Evidence: official public assets
<https://itftennis-ep.azureedge.net/media/assets/11.bundle.js> (OOP selector and
print-link assembly) and
<https://itftennis-ep.azureedge.net/media/assets/bundle.js> (print query reader).
No challenge bypass and no fabricated deep-link parameters were used.

## Labels and opponent history

OOP supplies seed data but does not consistently expose entryStatus. The Worker
fills absent Q/WC/LL/seeds from already acquired draw documents. Reads seek exact
competition headers and verify immutable document bytes/hash using the existing
R2 reader (exact D1 chunks only if the immutable object has not migrated). Gender,
singles/doubles and main/qualifying event must match; only native player IDs can
join. No name matching or qualifying-event-as-Q inference. A bounded cache keeps
compact label maps for 12 immutable versions. This adds reads only to ITF OOP
projection, never acquisition or writes. Opponent history reads the two exact
OOP player bucket keys (live/history), merges the saved perspective and retains
the existing current/future/latest-three-past tournament window.
