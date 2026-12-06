import {itfAcceptanceRanking,itfAcceptanceRankingStatus} from "./itf-acceptance-ranking.mjs";
import fs from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  NOW,
  API,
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
  MAX_ATTEMPTS = Number(process.env.ITF_ACCEPTANCE_RETRY_ATTEMPTS || 8);
const file = `dist/v3/shards/itf/acceptance-${INDEX}.json`,
  doc = await readJson(file, null);
if (!doc) throw new Error("missing_initial_acceptance_shard");
let participants = [];
try {
  participants =
    JSON.parse(
      gunzipSync(
        await fs.readFile(`dist/v3/shards/itf/participants-${INDEX}.json.gz`),
      ),
    ).participants || [];
} catch {}
const map = await readJson("dist/v3/source_itf_tournaments.json", {
    tournaments: [],
  }),
  byId = new Map((map.tournaments || []).map((t) => [t.competitionId, t]));
const former = new Set(
    (
      (await readJson("former-players.json", { players: [] })).players || []
    ).map((p) => p.id),
  ),
  players = (
    (await readJson("players.json", { players: [] })).players || []
  ).filter((p) => !former.has(p.id));
const officialMetadata = await readJson("history/itf_official_metadata.json", {
  tournaments: {},
});
const entries = [...(doc.entries || [])],
  withdrawals = [...(doc.withdrawals || [])],
  officialTournamentMetadata = [...(doc.officialTournamentMetadata || [])],
  remaining = [];
let retryAttempts = 0;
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
async function acquire(t) {
  let last = "unknown";
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    retryAttempts++;
    try {
      const page = await bootstrapTournamentSession(t),
        pageMeta =
          page?.ok && page.text && !page.incapsula
            ? tournamentFactSheetMeta(page.text)
            : {};
      const r = await request(
        `${API}/GetAcceptanceList?tournamentKey=${encodeURIComponent(t.competitionId.toLowerCase())}&circuitCode=JT`,
      );
      if (r.ok && r.json) return { rows: rows(r.json), pageMeta };
      last = r.incapsula
        ? "incapsula_challenge"
        : `HTTP_${r.status}_${r.responseKind}`;
    } catch (e) {
      last = e.message;
    }
    if (attempt + 1 < MAX_ATTEMPTS)
      await sleep(Math.min(20000, 2500 * 2 ** attempt) + Math.random() * 1200);
  }
  throw new Error(`retry_exhausted:${last}`);
}
for (const failure of doc.errors || []) {
  const t = byId.get(failure.competitionId);
  if (!t) {
    remaining.push({ ...failure, error: "tournament_missing_from_map" });
    continue;
  }
  try {
    const acceptance = await acquire(t),
      rs = acceptance.rows,
      tracked = rs.some((row) =>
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
    if (meta.venueName || meta.address || meta.qualificationStartDate) {
      const next = {
          competitionId: t.competitionId,
          ...meta,
          officialStartDate: t.startDate,
          sourceUrl: t.sourceUrl,
          sourceField: "official_fact_sheet",
          observedAt: NOW,
        },
        index = officialTournamentMetadata.findIndex(
          (item) => item.competitionId === t.competitionId,
        );
      if (index >= 0) officialTournamentMetadata[index] = next;
      else officialTournamentMetadata.push(next);
    }
    participants = participants.filter(
      (p) => p.competitionId !== t.competitionId,
    );
    entries.splice(
      0,
      entries.length,
      ...entries.filter((e) => e.competitionId !== t.competitionId),
    );
    withdrawals.splice(
      0,
      withdrawals.length,
      ...withdrawals.filter((e) => e.competitionId !== t.competitionId),
    );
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
      const base = {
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
      };
      if (row.withdrawn)
        withdrawals.push({
          ...base,
          entryStatus: "withdrawn",
          withdrawnAt: NOW,
        });
      else
        entries.push({
          ...base,
          entryStatus: "confirmed_on_official_acceptance_list",
          acceptanceCode: row.acceptanceCode,
          acceptancePosition: row.acceptancePosition,
          calendarListLabel: `${row.acceptanceCode}${row.acceptancePosition ? "-" + row.acceptancePosition : ""}`,
          lastSeen: NOW,
        });
    }
  } catch (e) {
    remaining.push({ competitionId: t.competitionId, error: e.message });
  }
}
const unique = [
    ...new Map(
      entries.map((e) => [`${e.playerId}|${e.competitionId}`, e]),
    ).values(),
  ],
  uniqueWithdrawals = [
    ...new Map(
      withdrawals.map((e) => [`${e.playerId}|${e.competitionId}`, e]),
    ).values(),
  ];
const out = {
  ...doc,
  version: 7,
  generatedAt: NOW,
  status: remaining.length
    ? "itf_acceptance_shard_incomplete"
    : "itf_acceptance_shard_complete",
  participantsFound: participants.length,
  entriesFound: unique.length,
  withdrawalsFound: uniqueWithdrawals.length,
  retriesUsed: (doc.retriesUsed || 0) + retryAttempts,
  entries: unique,
  withdrawals: uniqueWithdrawals,
  officialTournamentMetadata,
  errors: remaining,
};
await writeJson(file, out);
await fs.writeFile(
  `dist/v3/shards/itf/participants-${INDEX}.json.gz`,
  gzipSync(
    JSON.stringify({
      version: 6,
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
if (remaining.length) process.exit(2);
