#!/usr/bin/env bash
set -euo pipefail
OUT=../../dist/v3
MIN_TOURNAMENTS="${TE_OOP_MIN_TOURNAMENTS:-453}"
MIN_MATCHES="${TE_OOP_MIN_MATCHES:-47048}"
get_object(){ node scripts/restore-private-r2-object.mjs "$1" "$2"; }
restore_one(){
  prefix="$1"; pointer="$2"; output="$3"; file_key="$4"
  work="$(mktemp -d)"
  get_object "$prefix/pointers/current.json" "$work/current.json"
  generation="$(jq -er .generation "$work/current.json")"
  name="$(jq -er ".files.$file_key.name" "$work/current.json")"
  expected="$(jq -er ".files.$file_key.sha256" "$work/current.json")"
  get_object "$prefix/generations/$generation/$name" "$output"
  test "$(sha256sum "$output"|cut -d' ' -f1)" = "$expected"
  jq -e '.status=="green"' "$output" >/dev/null
  if test "$prefix" = "tennis-europe/oop-live"; then
    node ../../src/v3/tennis-europe-oop-r2-content.mjs refresh "$output" "$work/current.json"
  fi
  rm -rf "$work"
  echo "Restored $pointer generation $generation."
}
mkdir -p "$OUT"
restore_one tennis-europe/oop-history historical "$OUT/tennis_europe_oop_historical.json" archive
restore_one tennis-europe/oop-live live "$OUT/tennis_europe_oop_live.json" snapshot
jq -e --argjson minTournaments "$MIN_TOURNAMENTS" --argjson minMatches "$MIN_MATCHES" '.counts.tournaments >= $minTournaments and .counts.matches >= $minMatches and .counts.winnerUnresolved==0 and .counts.conflicts==0' "$OUT/tennis_europe_oop_historical.json" >/dev/null
node ../../src/v3/tennis-europe-oop-r2-content.mjs verify-live "$OUT/tennis_europe_oop_live.json"
