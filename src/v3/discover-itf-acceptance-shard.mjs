import {itfAcceptanceRanking,itfAcceptanceRankingStatus} from "./itf-acceptance-ranking.mjs";
import { gzipSync } from "node:zlib";
import fs from "node:fs/promises";
import {
  NOW,
  API,
  hash,
  readJson,
  writeJson,
  norm,
  aliases,
  request,
  playerFromApi,
  bootstrapTournamentSession,
  factsheetMeta,
  tournamentFactSheetMeta,
} from "./itf-common.mjs";
const INDEX = Number(process.env.ITF_ACCEPTANCE_SHARD || 0),
  TOTAL = Number(process.env.ITF_ACCEPTANCE_TOTAL || 16),
  MAX_ATTEMPTS = Number(process.env.ITF_ACCEPTANCE_MAX_ATTEMPTS || 5);
if (INDEX < 0 || INDEX >= TOTAL)
  throw new Error("Invalid ITF acceptance shard");
const map = await readJson("dist/v3/source_itf_tournaments.json", {
  tournaments: [],
});
const former = new Set(
  ((await readJson("former-players.json", { players: [] })).players || []).map(
    (p) => p.id,
  ),
);
const players = (
  (await readJson("players.json", { players: [] })).players || []
).filter((p) => !former.has(p.id));
const officialMetadata = await readJson("history/itf_official_metadata.json", {
  tournaments: {},
});
const scanFrom = process.env.ITF_SCAN_FROM || "",
  scanTo = process.env.ITF_SCAN_TO || "",
  knownOnly = process.env.ITF_ACCEPTANCE_KNOWN_ONLY === "1";
const targetDoc = knownOnly
    ? await readJson("history/itf_draw_target_db.json", { targets: {} })
    : { targets: {} },
  knownIds = new Set(
    Object.values(targetDoc.targets || {})
      .map((target) => target.competitionId)
      .filter(Boolean),
  );
const tournaments = (map.tournaments || []).filter(
  (t) =>
    (!knownOnly || knownIds.has(t.competitionId)) &&
    hash(t.competitionId) % TOTAL === INDEX &&
    (!scanFrom || t.endDate >= scanFrom) &&
    (!scanTo || t.startDate <= scanTo),
);
const entries = [],
  withdrawals = [],
  participants = [],
  officialTournamentMetadata = [],
  errors = [];
let listsPublished = 0,
  retriesUsed = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function rows(json) {
  const out = [];
  for (const gender of Array.isArray(json) ? json : [])
    for (const group of gender.entryClassifications || []) {
      const raw = String(group.entryClassificationCode || "").toUpperCase(),
        classification = String(group.entryClassification || "").toUpperCase(),
        groupWithdrawn =
          /WITHDRAW/.test(classification) || ["W", "WD", "WDR"].includes(raw),
        code = raw === "M" ? "MD" : raw === "Q" ? "Q" : raw === "A" ? "A" : "";
      if (!code && !groupWithdrawn) continue;
      for (const entry of group.entries || [])
        for (const rawPlayer of entry.players || []) {
          const p = playerFromApi(rawPlayer),
            entryText = [
              entry.status,
              entry.entryStatus,
              entry.statusDescription,
              rawPlayer.status,
              rawPlayer.entryStatus,
            ]
              .filter(Boolean)
              .join(" ")
              .toUpperCase(),
            withdrawn = groupWithdrawn || /WITHDRAW|\bW\/O\b/.test(entryText);
          if (p.name)
            out.push({
              ...p,
              acceptanceRanking: itfAcceptanceRanking(rawPlayer),
              acceptanceRankingStatus: itfAcceptanceRankingStatus(rawPlayer,{acquired:true}),
              singlesRank: itfAcceptanceRanking(rawPlayer),
              country: p.nationalityCode,
              worldTennisId: p.id,
              acceptanceCode: withdrawn ? "" : code,
              acceptancePosition: Number(entry.positionDisplay) || null,
              gender: String(gender.playerTypeDesc || ""),
              playerTypeCode: String(gender.playerTypeCode || ""),
              withdrawn,
            });
        }
    }
  return out;
}
async function fetchAcceptance(t) {
  let last = "unknown";
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const page = await bootstrapTournamentSession(t),
        pageMeta =
          page?.ok && page.text && !page.incapsula
            ? tournamentFactSheetMeta(page.text)
            : {};
      const url = `${API}/GetAcceptanceList?tournamentKey=${encodeURIComponent(t.competitionId.toLowerCase())}&circuitCode=JT`;
      const r = await request(url);
      if (r.ok && r.json) return { json: r.json, pageMeta };
      last = r.incapsula
        ? "incapsula_challenge"
        : `HTTP_${r.status}_${r.responseKind}`;
    } catch (e) {
      last = e.message;
    }
    if (attempt + 1 < MAX_ATTEMPTS) {
      retriesUsed++;
      await sleep(Math.min(15000, 1800 * 2 ** attempt) + Math.random() * 900);
    }
  }
  throw new Error(
    `acceptance_unreadable_after_${MAX_ATTEMPTS}_attempts:${last}`,
  );
}
for (const t of tournaments) {
  try {
    const acceptance = await fetchAcceptance(t),
      rs = rows(acceptance.json);
    if (rs.length) listsPublished++;
    const tracked = rs.some((row) =>
        players.some((p) => aliases(p).some((a) => norm(row.name) === a)),
      ),
      pageMeta = acceptance.pageMeta || {},
      acquiredMeta =
        (tracked || !officialMetadata.tournaments?.[t.competitionId]?.qualificationStartDate || !officialMetadata.tournaments?.[t.competitionId]?.venueName || !officialMetadata.tournaments?.[t.competitionId]?.address) &&
        (!pageMeta.qualificationStartDate ||
          !pageMeta.venueName ||
          !pageMeta.address)
          ? await factsheetMeta(t)
          : {},
      detectedMeta = {
            qualificationStartDate:
              acquiredMeta.qualificationStartDate ||
              pageMeta.qualificationStartDate ||
              "",
            venueName: acquiredMeta.venueName || pageMeta.venueName || "",
            address: acquiredMeta.address || pageMeta.address || "",
          },
      curatedMeta = officialMetadata.tournaments?.[t.competitionId] || {},
      meta = {
        qualificationStartDate:
          detectedMeta.qualificationStartDate ||
          curatedMeta.qualificationStartDate ||
          "",
        venueName: detectedMeta.venueName || curatedMeta.venueName || "",
        address: detectedMeta.address || curatedMeta.address || "",
      },
      qualificationStartDate = meta.qualificationStartDate || "",
      startDate = qualificationStartDate || t.startDate;
    if (meta.venueName || meta.address || meta.qualificationStartDate)
      officialTournamentMetadata.push({
        competitionId: t.competitionId,
        ...meta,
        officialStartDate: t.startDate,
        sourceUrl: t.sourceUrl,
        sourceField: "official_fact_sheet",
        observedAt: NOW,
      });
    for (const row of rs) {
      participants.push({
        competitionId: t.competitionId,
        tournamentName: t.tournamentName,
        startDate,
        endDate: t.endDate,
        qualificationStartDate: qualificationStartDate || null,
        ...row,
        entryStatus: row.withdrawn ? "withdrawn" : "active",
        observedAt: NOW,
      });
      const p = players.find((p) =>
        aliases(p).some((a) => norm(row.name) === a),
      );
      if (!p) continue;
      if (row.withdrawn) {
        withdrawals.push({
          playerId: p.id,
          playerName: p.name,
          worldTennisId: row.worldTennisId,
          circuit: "itf",
          competitionId: t.competitionId,
          tournamentName: t.tournamentName,
          startDate,
          endDate: t.endDate,
          qualificationStartDate: qualificationStartDate || null,
          entryStatus: "withdrawn",
          withdrawnAt: NOW,
          sourceUrl: t.sourceUrl,
          acceptanceListUrl: t.acceptanceListUrl,
        });
        continue;
      }
      entries.push({
        playerId: p.id,
        playerName: p.name,
        worldTennisId: row.worldTennisId,
        circuit: "itf",
        competitionId: t.competitionId,
        tournamentName: t.tournamentName,
        location: t.location,
        venueName: meta.venueName || "",
        address: meta.address || "",
        startDate,
        endDate: t.endDate,
        qualificationStartDate: qualificationStartDate || null,
        category: t.category,
        gender: row.gender,
        sourceUrl: t.sourceUrl,
        acceptanceListUrl: t.acceptanceListUrl,
        entryStatus: "confirmed_on_official_acceptance_list",
        calendarState: "acceptance_live",
        acceptanceListPublished: true,
        acceptanceLastUpdated: NOW,
        acceptanceCode: row.acceptanceCode,
        acceptancePosition: row.acceptancePosition,
        calendarListLabel: `${row.acceptanceCode}${row.acceptancePosition ? "-" + row.acceptancePosition : ""}`,
        lastSeen: NOW,
      });
    }
  } catch (e) {
    errors.push({ competitionId: t.competitionId, error: e.message });
  }
}
const unique = [
  ...new Map(
    entries.map((e) => [`${e.playerId}|${e.competitionId}`, e]),
  ).values(),
];
const uniqueWithdrawals = [
  ...new Map(
    withdrawals.map((e) => [`${e.playerId}|${e.competitionId}`, e]),
  ).values(),
];
const out = {
  version: 7,
  generatedAt: NOW,
  mode: knownOnly ? "known_targets_fast" : "window_discovery",
  status: errors.length
    ? "itf_acceptance_shard_incomplete"
    : "itf_acceptance_shard_complete",
  shard: INDEX,
  totalShards: TOTAL,
  tournamentsChecked: tournaments.length,
  scannedTournamentIds: tournaments.map((t) => t.competitionId),
  acceptanceListsPublished: listsPublished,
  participantsFound: participants.length,
  entriesFound: unique.length,
  withdrawalsFound: uniqueWithdrawals.length,
  retriesUsed,
  entries: unique,
  withdrawals: uniqueWithdrawals,
  officialTournamentMetadata,
  errors,
};
await writeJson(`dist/v3/shards/itf/acceptance-${INDEX}.json`, out);
await fs.mkdir("dist/v3/shards/itf", { recursive: true });
await fs.writeFile(
  `dist/v3/shards/itf/participants-${INDEX}.json.gz`,
  gzipSync(
    JSON.stringify({
      version: 5,
      generatedAt: NOW,
      shard: INDEX,
      participants,
    }),
  ),
);
console.log(
  JSON.stringify(
    { ...out, entries: undefined, withdrawals: undefined },
    null,
    2,
  ),
);
if (errors.length) process.exitCode = 2;
