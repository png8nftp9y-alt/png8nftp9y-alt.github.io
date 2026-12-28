const REPOSITORY = "png8nftp9y-alt/png8nftp9y-alt.github.io";
const RAW_BASE = `https://raw.githubusercontent.com/${REPOSITORY}/main`;
const API_BASE = `https://api.github.com/repos/${REPOSITORY}`;

const MAINTENANCE_CRON = "3,13,23,33,43,53 * * * *";
const LIVE_GROUPS = new Map([
  ["37 7,8 * * *", new Set(["itf-map-daily"])],
  ["15 2 * * *", new Set(["fitp-catalog"])],
  ["17 4 * * *", new Set(["d1-daily-verification"])],
  ["12,27,42,57 * * * *", new Set(["d1"])],
  ["17 * * * *", new Set(["acquired-search", "itf-junior-recovery"])],
  ["0,15,30,45 * * * *", new Set(["itf-known-labels", "itf-acceptance-42d", "itf-t-minus-one"])],
  ["5,20,35,50 * * * *", new Set(["tennis-europe-oop", "tennis-europe"])],
  ["17,37,57 * * * *", new Set(["fitp-results-live"])],
  ["7,27,47 * * * *", new Set(["fitp-oop-live"])],
  ["5,35 * * * *", new Set(["itf-oop-live"])],
  ["10,40 * * * *", new Set(["fitp"])],
    ["12 * * * *", new Set(["cloudflare-cost-audit"])],
]);
const LIVE_IDS = new Set([...LIVE_GROUPS.values()].flatMap((ids) => [...ids]));

const TARGETS = [
  {id:"itf-map-daily",workflow:"courtwatch-v3-itf-tournaments-sharded.yml"},
  {
    id: "fitp-catalog",
    workflow: "courtwatch-v3-fitp-tournaments-sharded.yml",
    intervalMinutes: 24 * 60,
    freshnessUrl: `${RAW_BASE}/dist/v3/source_fitp_tournaments.json`,
    maxAgeMinutes: 24 * 60,
    cooldownMinutes: 60,
  },
  { id: "d1-daily-verification", workflow: "courtwatch-d1-daily-verification.yml", intervalMinutes: 24 * 60 },
  { id: "itf-junior-recovery", workflow: "courtwatch-itf-junior-rankings.yml", intervalMinutes: 60 },
  { id: "acquired-search", workflow: "courtwatch-acquired-player-search.yml", intervalMinutes: 60 },
  { id: "fitp-results-live", workflow: "courtwatch-fitp-results-live.yml", intervalMinutes: 20 },
  { id: "fitp-oop-live", workflow: "courtwatch-fitp-oop-live.yml", intervalMinutes: 20 },
  { id: "itf-oop-live", workflow: "courtwatch-itf-oop-live.yml", intervalMinutes: 30 },
  { id: "tennis-europe-oop", workflow: "courtwatch-tennis-europe-oop-live.yml" },
  { id: "d1", workflow: "courtwatch-cloudflare-app-api.yml" },
  {
    id: "fitp",
    workflow: "courtwatch-v3-fitp-entries.yml",
    freshnessUrl: `${RAW_BASE}/dist/v3/source_fitp_entries.json`,
    maxAgeMinutes: 40,
    cooldownMinutes: 25,
  },
  {
    id: "tennis-europe",
    workflow: "courtwatch-v3-tennis-europe-live.yml",
    freshnessUrl: `${RAW_BASE}/dist/v3/tennis_europe_system_diagnostics.json`,
    maxAgeMinutes: 40,
    cooldownMinutes: 25,
  },
  {
    id: "itf-known-labels",
    workflow: "courtwatch-v3-itf-known-fast.yml",
  },
  {
    id: "itf-acceptance-42d",
    workflow: "courtwatch-v3-itf-live.yml",
  },
  {
    id: "itf-t-minus-one",
    workflow: "courtwatch-v3-itf-t-minus-one.yml",
  },
  { id: "cloudflare-cost-audit", workflow: "courtwatch-cloudflare-full-cost-audit.yml" },
  {
    id: "itf-safety-120d",
    workflow: "courtwatch-v3-itf-safety-120d.yml",
    successfulRunMaxAgeMinutes: 30 * 60,
    cooldownMinutes: 60,
  },
];

function githubHeaders(env) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${env.COURTWATCH_GITHUB_TOKEN}`,
    "User-Agent": "courtwatch-cloudflare-watchdog",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

async function jsonFetch(url, init = {}) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

// Only immutable incident IDs rejected by cancel AND force-cancel (HTTP 409).
// Never infer a phantom from age alone. Fresh jobs verification is mandatory.
const QUEUE_INCIDENTS = [
  {
    "id": 47900118515,
    "name": "Court Watch Tennis Europe OOP and results live",
    "workflow_id": 346026581,
    "created_at": "2026-12-07T19:20:32Z",
    "target": "tennis-europe-oop"
  },
  {
    "id": 47899889743,
    "name": "Court Watch acquired player search index",
    "workflow_id": 377954613,
    "created_at": "2026-12-07T19:17:09Z",
    "target": "acquired-search"
  },
  {
    "id": 47899890134,
    "name": "Court Watch ITF Junior rankings",
    "workflow_id": 419152580,
    "created_at": "2026-12-07T19:17:09Z",
    "target": "itf-junior-recovery"
  },
  {
    "id": 47899786358,
    "name": "Court Watch v3 ITF known labels fast",
    "workflow_id": 344257856,
    "created_at": "2026-12-07T19:15:19Z",
    "target": "itf-known-labels"
  },
  {
    "id": 47899786119,
    "name": "Court Watch v3 ITF acceptance discovery 42d",
    "workflow_id": 341604274,
    "created_at": "2026-12-07T19:15:19Z",
    "target": "itf-acceptance-42d"
  },
  {
    "id": 47899708607,
    "name": "Court Watch v3 ITF T-1 complete draws",
    "workflow_id": 344258130,
    "created_at": "2026-12-07T19:14:06Z",
    "target": "itf-t-minus-one"
  },
  {
    "id": 47899521129,
    "name": "Court Watch Cloudflare D1 and app API",
    "workflow_id": 345481055,
    "created_at": "2026-12-07T19:12:14Z",
    "target": "d1"
  },
  {
    "id": 37655517484,
    "name": "Court Watch Cloudflare D1 and app API",
    "workflow_id": 345481055,
    "created_at": "2026-10-07T16:54:44Z",
    "target": "d1"
  },
  {
    "id": 35662602222,
    "name": "Court Watch v3 FITP player entries",
    "workflow_id": 329960816,
    "created_at": "2026-09-21T22:25:40Z",
    "target": "fitp"
  }
];
export async function excludeKnownStuckD1Run(target, runs, readJobs) {
  const kept = [];
  for (const run of runs) {
    const legacy = target.id === 'd1' && Number(run.id) === 46317860308;
    const incident = QUEUE_INCIDENTS.find(item => item.target === target.id &&
      item.id === Number(run.id) && item.workflow_id === Number(run.workflow_id) &&
      item.created_at === run.created_at && item.name === run.name);
    if (run.status !== 'queued' || (!legacy && !incident)) { kept.push(run); continue; }
    const data = await readJobs(run.id);
    if (data?.total_count !== 0 || !Array.isArray(data.jobs) || data.jobs.length !== 0) {
      kept.push(run); continue;
    }
    console.warn('KNOWN_ZERO_JOB_RUN_QUARANTINED target=' + target.id + ' runId=' + run.id);
  }
  return kept;
}

async function latestRuns(target, env) {
  const url = `${API_BASE}/actions/workflows/${target.workflow}/runs?branch=main&per_page=20`;
  const data = await jsonFetch(url, { headers: githubHeaders(env) });
  const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
  return excludeKnownStuckD1Run(target, runs, (runId) => jsonFetch(
    `${API_BASE}/actions/runs/${runId}/jobs?per_page=1`, { headers: githubHeaders(env) },
  ));
}

function ageMinutes(value, now) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? (now - timestamp) / 60000 : Infinity;
}

async function sourceIsStale(target, now) {
  if (!target.freshnessUrl) return null;
  try {
    const data = await jsonFetch(`${target.freshnessUrl}?watchdog=${now}`, {
      headers: { "Cache-Control": "no-cache", "User-Agent": "courtwatch-cloudflare-watchdog" },
    });
    return {
      stale: ageMinutes(data.generatedAt, now) > target.maxAgeMinutes,
      generatedAt: data.generatedAt || null,
    };
  } catch (error) {
    return { stale: true, generatedAt: null, sourceError: String(error) };
  }
}

function runState(target, runs, now) {
  const active = runs.find((run) => run.status !== "completed");
  const recent = runs.find((run) => ageMinutes(run.created_at, now) < target.cooldownMinutes);
  const success = runs.find((run) => run.conclusion === "success");
  return { active, recent, success };
}

async function dispatch(target, env) {
  // Respect an operator pause before dispatching; do not turn disabled workflows back on.
  const workflow = await jsonFetch(`${API_BASE}/actions/workflows/${target.workflow}`, {headers:githubHeaders(env)});
  if (workflow.state === 'disabled_manually' || workflow.state === 'disabled_inactivity') return false;
  if (workflow.state !== 'active') throw new Error(`workflow state unavailable: ${target.id}`);
  const response = await fetch(`${API_BASE}/actions/workflows/${target.workflow}/dispatches`, {
    method: "POST",
    headers: { ...githubHeaders(env), "Content-Type": "application/json" },
    body: JSON.stringify(["itf-junior-recovery","cloudflare-cost-audit"].includes(target.id) ? {ref: "main", inputs: {periodic: true}} : target.id === "d1" ? { ref: "main", inputs: { periodic: true } } : { ref: "main" }),
  });
  if (response.status !== 204) throw new Error(`dispatch ${target.id}: HTTP ${response.status}`);
  return true;
}

async function checkTarget(target, env, now) {
  if(target.id==="itf-map-daily")return checkDailyItfMap(target,env,now);
  const [runs, source] = await Promise.all([latestRuns(target, env), sourceIsStale(target, now)]);
  const state = runState(target, runs, now);
  const stale = source
    ? source.stale
    : !state.success || ageMinutes(state.success.updated_at, now) > target.successfulRunMaxAgeMinutes;

  if (!stale) return { id: target.id, action: "fresh", source };
  if (state.active) return { id: target.id, action: "active", runId: state.active.id, source };
  if (state.recent) return { id: target.id, action: "cooldown", runId: state.recent.id, source };

  const sent = await dispatch(target, env);
  return { id: target.id, action: sent ? "dispatched" : "paused", source };
}

async function checkLiveSchedule(target, env, scheduledTime) {
  if(target.id==="itf-map-daily")return checkDailyItfMap(target,env,scheduledTime);
  // Ordinary Monday/Tuesday starts remain owned by the existing GitHub cron.
  const at = new Date(scheduledTime);
  if (target.id === "itf-junior-recovery" && [1,2].includes(at.getUTCDay()) && at.getUTCHours() === 18) return {id: target.id, action: "ordinary_slot"};
  const allRuns = await latestRuns(target, env);
  // Extraordinary runs share this workflow but must not block ordinary dispatch.
  const runs = target.id === "itf-t-minus-one"
    ? allRuns.filter((run) => !/^ITF T-1 extraordinary-[ab]$/.test(String(run.display_title || "")))
    : allRuns;
  const intervalMs = (target.intervalMinutes || 15) * 60000;
  const slotStart = ["d1", "itf-junior-recovery"].includes(target.id) ? scheduledTime : Math.floor(scheduledTime / intervalMs) * intervalMs;
  const active = runs.find(
    (run) =>
      run.status !== "completed" &&
      (target.id === "itf-junior-recovery" || target.id === "acquired-search" || target.id === "d1" || target.id === "d1-daily-verification" || target.id === "fitp-catalog" || ageMinutes(run.created_at, scheduledTime) <= 120),
  );
  if (active) return { id: target.id, action: "active", runId: active.id };
  const inSlot = runs.find((run) => Date.parse(run.created_at) >= slotStart);
  if (inSlot) return { id: target.id, action: "already_started", runId: inSlot.id };
  const sent = await dispatch(target, env);
  return { id: target.id, action: sent ? "dispatched" : "paused", slotStart: new Date(slotStart).toISOString() };
}

// A single daily ITF map slot in Rome; maintenance catches missed dispatches.
export function itfMapSlot(now){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  const day=`${parts.year}-${parts.month}-${parts.day}`;
  return {day,due:Number(parts.hour)*60+Number(parts.minute)>=9*60+37};
}
async function checkDailyItfMap(target,env,now){
  const slot=itfMapSlot(now);
  if(!slot.due)return {id:target.id,action:'before_daily_slot'};
  const runs=await latestRuns(target,env);
  const active=runs.find(run=>run.status!=='completed');
  if(active)return {id:target.id,action:'active',runId:active.id};
  const started=runs.find(run=>Number.isFinite(Date.parse(run.created_at))&&itfMapSlot(Date.parse(run.created_at)).day===slot.day&&itfMapSlot(Date.parse(run.created_at)).due);
  if(started)return {id:target.id,action:'already_started',runId:started.id};
  const sent=await dispatch(target,env);
  return {id:target.id,action:sent?'dispatched':'paused',day:slot.day};
}

async function runWatchdog(env, controller) {
  if (!env.COURTWATCH_GITHUB_TOKEN) throw new Error("Missing COURTWATCH_GITHUB_TOKEN");
  const now = Date.now();
  const liveIds = LIVE_GROUPS.get(controller.cron);
  const liveTick = Boolean(liveIds);
  if (!liveTick && controller.cron !== MAINTENANCE_CRON) return [];
  const targets = liveTick
    ? TARGETS.filter((target) => liveIds.has(target.id))
    : TARGETS.filter((target) => (!LIVE_IDS.has(target.id) || target.id === "fitp-catalog" || target.id === "itf-map-daily"));
  const settled = await Promise.allSettled(targets.map((target) =>
    liveTick ? checkLiveSchedule(target, env, controller.scheduledTime) : checkTarget(target, env, now),
  ));
  const results = settled.map((result, index) =>
    result.status === "fulfilled"
      ? result.value
      : { id: targets[index].id, action: "error", error: String(result.reason) },
  );
  console.log(JSON.stringify({ event: "courtwatch_watchdog", cron: controller.cron, at: new Date(now).toISOString(), results }));
  return results;
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runWatchdog(env, controller));
  },

  async fetch() {
    return Response.json({ service: "courtwatch-cloudflare-watchdog", status: "ready", workflowControlsVersion: 1, targets: TARGETS.map(({ id }) => id) });
  },
};
