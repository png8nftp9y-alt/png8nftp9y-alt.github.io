# ITF match presentation and one-day repair

- Qualification is a draw phase (`eventClassificationCode=Q` or native event
  such as B-S-Q-KO). It is independent of participant entry labels. Explicit
  First/Second Round becomes SQ1/SQ2; full match rows show Qualification round
  1/2. A main-draw player with entry Q remains in the main draw.
- ITF Agenda event badges are BS/BD/GS/GD, reusing Europe boys/girls colors.
  Seed/Q/LL/WC are rendered only by Agenda participant labels, not personal
  player or tournament match rows/headings. Archived draw labels are exact-ID,
  event/phase scoped; unavailable evidence does not become an invented label.
- ITF and Europe use the same `agendaSchedule` function for the left column:
  A seguire, Dopo riposo, match ordinal relative to the preceding official
  clock, overall court ordinal/time, explicit/NB clock and shared estimates.
  Full-court anchor data comes from acquisition before observed-player filtering.
  No arbitrary default is supplied for older rows lacking a source clock.
- CSS explicitly places the Italian clock after the local clock (legacy flex
  order rules previously put every `small` before the `time`) and uses the same
  16px/850 type weight. Italian day/sort conversion remains unchanged.
- W/O is recognized from explicit flags/codes/descriptions, independently of
  numeric scores, and cannot become Rit. Bye advances are excluded from match
  views; confirmed first-round native KO advances against empty bracket slots
  are nonmatches. Unresolved slots without a winner remain visible. Original
  draw documents and presence evidence are retained.
- In ITF, Europe and FITP, personal and opponent yellow headers call the same
  playerTournamentInProgress function used by avatars. Confirmed elimination
  removes yellow; uncertain outcomes or an active doubles discipline retain it.
  CONCLUSO depends only on the actual tournament end date, never on a player
  elimination. An eliminated player during the tournament has neither yellow
  nor CONCLUSO. Existing opponent history window selection is retained.

## Concrete evidence and limits

The existing universal archive contains Carlos Daniel Barahona Urquia's
J-J30-NCA-2026-001 B-S-Q-KO first-round advance (native 1183807597) into a blank
slot, and second-round match 1183807612. These are fixture-backed regression
cases; the first is omitted and the second labelled SQ2. The Gagnon/Rivera
walkover is user-reported; the regression checks the official WO/boolean-field
contract with those names, without fabricating a numeric score or native ID.
An ordinary current ITF inventory request returned Incapsula HTML and was not
bypassed. Production R2 contents were not scanned or rewritten during preparation.

## Repair only Managua, 6 December 2026

The user reported Somoza–Baracaldo on Court 2, match 2, Followed by, showing no
clock. The source start clock exists (user confirmed it). The older app row does not
carry its complete-court anchor, which cannot be reconstructed from observed
players alone. The official component reads match.schedule, not a separate
court start-time field; the full-court acquisition links that source clock to
subsequent matches before player filtering. On the existing Live ITF OOP workflow choose Run workflow
on main and set:

```
repair_competition = J-J30-NCA-2026-001
repair_date = 2026-12-06
```

This explicit manual mode reads that tournament's OOP day inventory and only
the specified day's full court list through the same ordinary browser transport.
It merges via the existing verified R2 window publisher, preserving other days,
other tournaments, unresolved omissions and confirmed outcomes. No calendar scan,
chained history run or automatic source bypass is added. Only changed buckets
are published/read back. Missing/blocked/empty source does not certify success;
omissions remain visible as partial, with a failing targeted run. No repair is
started by the installer. Both inputs empty retain the normal live behavior and
30-minute watchdog schedule; supplying only one input fails before acquisition.

The Carlos source examples are frozen in src/v3/fixtures/itf-managua-carlos-qualifying.json, with acquisition-repository provenance, so ordinary catalogue/data updates cannot break the regression. Official OOP component inspected: https://itftennis-ep.azureedge.net/media/assets/11.bundle.js (schedule, matchNumber, eventClassificationCode).

2026-12-18. Schedule revision 2 applies to live and history. Manual courtwatch-itf-oop-schedule-repair.yml checks indexed acquired tournaments (two per mode per batch), rereads affected dates, and records unresolved gaps. Continue batches by default. Retry gaps explicitly. Completion requires repairComplete=true for both modes.

2026-12-27. ITF qualification round names use explicit native ordinal or roundNumber, exact acquired draw match evidence when OOP lacks it, and same-competition/same-draw context only when supported. A qualifying Quarter-finals row can be SQ2 or SQ3; main draw QF stays QF. OOP parsing retains a supplied roundNumber, and exact-ID OOP/draw merging preserves an acquired ordinal. No new R2 reads or historical rewrites are needed for presentation.
