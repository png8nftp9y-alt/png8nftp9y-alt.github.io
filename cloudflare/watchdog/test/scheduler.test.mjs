import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/scheduler.mjs";

const itfWorkflows = [
  "courtwatch-v3-itf-known-fast.yml",
  "courtwatch-v3-itf-live.yml",
  "courtwatch-v3-itf-t-minus-one.yml",
];
const europeWorkflows = [
  "courtwatch-tennis-europe-oop-live.yml",
  "courtwatch-v3-tennis-europe-live.yml",
];
const fitpWorkflows = ["courtwatch-v3-fitp-entries.yml"];
const auditWorkflows = ["courtwatch-cloudflare-full-cost-audit.yml"];
const workflows = [...itfWorkflows, ...europeWorkflows, ...fitpWorkflows, ...auditWorkflows, "courtwatch-itf-oop-live.yml"];
const slot = Math.floor(Date.now() / 900000) * 900000;
async function tick(cron, runs = [], failWorkflow = null, scheduledTime = slot) {
  const requests = [], pending = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (!String(url).includes('/runs?') && (init.method || 'GET') === 'GET' && String(url).includes('/actions/workflows/')) return Response.json({state:'active'});
    requests.push({ url, method: init.method || "GET", body: init.body });
    if (failWorkflow && url.includes(failWorkflow)) return new Response("", {status: 503});
    if (init.method === "POST") {
      assert.deepEqual(JSON.parse(init.body), (url.includes("courtwatch-cloudflare-app-api.yml") || url.includes("courtwatch-itf-junior-rankings.yml") || url.includes("courtwatch-cloudflare-full-cost-audit.yml"))
        ? {ref: "main", inputs: {periodic: true}} : {ref: "main"});
      return new Response(null, {status: 204});
    }
    return Response.json(url.includes("/runs?")
      ? {workflow_runs: runs}
      : {generatedAt: new Date().toISOString()});
  };
  try {
    await worker.scheduled({cron, scheduledTime}, {COURTWATCH_GITHUB_TOKEN: "test"}, {
      waitUntil(promise) {pending.push(promise);},
    });
    await Promise.all(pending);
    return requests;
  } finally {globalThis.fetch = originalFetch;}
}
test("staggered live crons dispatch only their circuit group", async () => {
  const previous = [{
    id: 1, status: "completed", conclusion: "success",
    created_at: new Date(slot - 900000).toISOString(),
    updated_at: new Date(slot - 1000).toISOString(),
  }];
  for (const [cron, expected] of [
    ["0,15,30,45 * * * *", itfWorkflows],
    ["5,20,35,50 * * * *", europeWorkflows],
    ["5,35 * * * *", ["courtwatch-itf-oop-live.yml"]],
    ["10,40 * * * *", fitpWorkflows],
      ["12 * * * *", auditWorkflows],
  ]) {
    const requests = await tick(cron, cron === "5,35 * * * *" ? previous.map(run=>({...run,created_at:new Date(slot-1800000).toISOString()})) : previous);
    const posts = requests.filter(r => r.method === "POST");
    assert.equal(posts.length, expected.length);
    for (const workflow of expected) assert(posts.some(r => r.url.includes(workflow)));
  }
});
test("same-slot runs suppress duplicate dispatches", async () => {
  const requests = await tick("0,15,30,45 * * * *", [{
    id: 2, status: "completed", conclusion: "success", created_at: new Date(slot).toISOString(),
  }]);
  assert.equal(requests.filter(r => r.method === "POST").length, 0);
});
test("queued, waiting and running workflows are not cancelled or duplicated", async () => {
  for (const status of ["queued", "waiting", "pending", "in_progress"]) {
    const requests = await tick("0,15,30,45 * * * *", [{
      id: 3, status, created_at: new Date(slot - 3600000).toISOString(),
    }]);
    assert.equal(requests.filter(r => r.method === "POST").length, 0);
  }
});
test("10-minute watchdog keeps daily ITF safety separate from D1", async () => {
  const requests = await tick("3,13,23,33,43,53 * * * *", [{
    id: 4, status: "completed", conclusion: "success",
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }]);
  for (const workflow of workflows) assert(!requests.some(r => r.url.includes(workflow)));
  assert(!requests.some(r => r.url.includes("courtwatch-cloudflare-app-api.yml")));
  assert(requests.some(r => r.url.includes("courtwatch-v3-itf-safety-120d.yml")));
  assert.equal(requests.filter(r => r.method === "POST").length, 0);
});
test("one GitHub API error does not prevent the other ITF dispatches", async () => {
  const requests = await tick("0,15,30,45 * * * *", [], workflows[0]);
  assert.equal(requests.filter(r => r.method === "POST").length, 2);
});

const indexWorkflow = "courtwatch-acquired-player-search.yml";
const hourly = Date.UTC(2026,9,21,10,17);
test("hourly index dispatches once at minute 17 and never from maintenance or circuit crons", async()=>{
 const requests=await tick("17 * * * *",[{id:90,status:"completed",conclusion:"success",created_at:new Date(hourly-3600000).toISOString()}],null,hourly);
 assert.equal(requests.filter(r=>r.method==="POST"&&r.url.includes(indexWorkflow)).length,1);
 assert.ok(requests.some(r=>r.method==="POST"&&r.url.includes(indexWorkflow)));
 for(const cron of ["3,13,23,33,43,53 * * * *","0,15,30,45 * * * *","5,20,35,50 * * * *","10,40 * * * *","12 * * * *"]){
  const requests=await tick(cron);assert.ok(!requests.some(r=>r.url.includes(indexWorkflow)));
 }
});
test("same-hour manual or scheduled index suppresses a duplicate even outside the current quarter hour",async()=>{
 for(const delta of [0,12*60000]){
  const requests=await tick("17 * * * *",[{id:91,status:"completed",conclusion:"success",created_at:new Date(hourly-delta).toISOString()}],null,hourly);
  assert.equal(requests.filter(r=>r.method==="POST"&&r.url.includes(indexWorkflow)).length,0);
 }
});
test("any active index prevents another dispatch and an API failure does not retry",async()=>{
 for(const status of ["queued","pending","waiting","in_progress"]){
  const requests=await tick("17 * * * *",[{id:92,status,created_at:new Date(hourly-3*3600000).toISOString()}],null,hourly);
  assert.equal(requests.filter(r=>r.method==="POST").length,0);
 }
 const failed=await tick("17 * * * *",[],indexWorkflow,hourly);
 assert.equal(failed.filter(r=>r.url.includes(indexWorkflow)).length,1);assert.equal(failed.filter(r=>r.method==="POST"&&r.url.includes(indexWorkflow)).length,0);
});
test("hourly index timer exists in Cloudflare only, preserving the shared D1 queue",async()=>{
 const {readFileSync}=await import('node:fs');
 const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
 assert.equal(config.triggers.crons.filter(x=>x==='17 * * * *').length,1);
 const workflow=readFileSync(new URL('../../../.github/workflows/courtwatch-acquired-player-search.yml',import.meta.url),'utf8');
 assert.doesNotMatch(workflow.split('permissions:')[0],/^  (schedule|workflow_run|push):/m);
 assert.match(workflow,/workflow_dispatch:/);assert.match(workflow,/group: courtwatch-d1-writes/);
});

test("D1 starts once per Cloudflare quarter and skips active runs", async () => {
  const cron = "12,27,42,57 * * * *";
  for (const minute of [12, 27, 42, 57]) {
    const at = Date.UTC(2026, 10, 8, 13, minute);
    const prior = {id: 1, status: "completed", conclusion: "success", created_at: new Date(at - 900000).toISOString()};
    const count = async runs => (await tick(cron, runs, null, at)).filter(r => r.method === "POST").length;
    assert.equal(await count([prior]), 1);
    assert.equal(await count([{...prior, created_at: new Date(at).toISOString()}]), 0);
    assert.equal(await count([{...prior, status: "in_progress"}]), 0);
  }
});

test("ITF hourly recovery is independent, never forced, and excludes ordinary ranking slots",async()=>{
 const name="courtwatch-itf-junior-rankings.yml",cron="17 * * * *";
 const at=Date.UTC(2026,10,18,9,17);
 const requests=await tick(cron,[],null,at);
 const posts=requests.filter(r=>r.method==="POST"&&r.url.includes(name));
 assert.equal(posts.length,1);assert.deepEqual(JSON.parse(posts[0].body),{ref:"main",inputs:{periodic:true}});
 assert.ok(!requests.some(r=>r.url.includes("courtwatch-tennis-europe-rankings.yml")));
 for(const day of [16,17]){
  const requests=await tick(cron,[],null,Date.UTC(2026,10,day,18,17));
  assert.ok(!requests.some(r=>r.url.includes(name)));
 }
 for(const status of ["queued","pending","waiting","in_progress"]){
  const requests=await tick(cron,[{status,created_at:new Date(at-10800000).toISOString()}],null,at);
  assert.equal(requests.filter(r=>r.method==="POST"&&r.url.includes(name)).length,0);
 }
 const same=await tick(cron,[{status:"completed",created_at:new Date(at).toISOString()}],null,at);
 assert.equal(same.filter(r=>r.method==="POST"&&r.url.includes(name)).length,0);
 const prior=await tick(cron,[{status:"completed",conclusion:"failure",created_at:new Date(at-3600000).toISOString()}],null,at);
 assert.equal(prior.filter(r=>r.method==="POST"&&r.url.includes(name)).length,1);
 const failed=await tick(cron,[],name,at);
 assert.ok(failed.some(r=>r.method==="POST"&&r.url.includes(indexWorkflow)));
});

const dailyWorkflow = "courtwatch-d1-daily-verification.yml";
const dailyAt = Date.UTC(2026, 10, 18, 4, 17);
test("daily D1 timer dispatches only its audit and suppresses every same-day outcome", async () => {
  const previous = {id: 120, status: "completed", conclusion: "success", created_at: new Date(dailyAt - 86400000).toISOString()};
  const requests = await tick("17 4 * * *", [previous], null, dailyAt);
  const posts = requests.filter(r => r.method === "POST");
  assert.equal(posts.length, 1);
  assert.ok(posts[0].url.includes(dailyWorkflow));
  for (const conclusion of ["success", "failure", "cancelled"]) {
    const current = {...previous, conclusion, created_at: new Date(Date.UTC(2026, 10, 18, 1)).toISOString()};
    assert.equal((await tick("17 4 * * *", [current], null, dailyAt)).filter(r => r.method === "POST").length, 0);
  }
});
test("daily audit never duplicates active older runs or retries an API failure", async () => {
  for (const status of ["queued", "pending", "waiting", "in_progress"]) {
    const requests = await tick("17 4 * * *", [{id: 121, status, created_at: new Date(dailyAt - 86400000).toISOString()}], null, dailyAt);
    assert.equal(requests.filter(r => r.method === "POST").length, 0);
  }
  const failed = await tick("17 4 * * *", [], dailyWorkflow, dailyAt);
  assert.equal(failed.length, 1);
  assert.equal(failed.filter(r => r.method === "POST").length, 0);
});
test("daily audit has one external timer, no GitHub cron or push trigger, and keeps the D1 lock", async () => {
  const {readFileSync} = await import("node:fs");
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.triggers.crons.filter(c => c === "17 4 * * *").length, 1);
  const workflow = readFileSync(new URL("../../../.github/workflows/" + dailyWorkflow, import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow.split("permissions:")[0], /^  (schedule|push|workflow_run):/m);
  assert.match(workflow, /group: courtwatch-d1-writes/);
  assert.match(workflow, /cancel-in-progress: false/);
});

test('hourly cost audit explicitly selects periodic inventory reuse rather than manual full scans',async()=>{
 const calls=await tick('12 * * * *',[]),post=calls.find(r=>r.method==='POST'&&r.url.includes('courtwatch-cloudflare-full-cost-audit.yml'));
 assert.ok(post);assert.deepEqual(JSON.parse(post.body),{ref:'main',inputs:{periodic:true}});
});
test('FITP OOP every twenty minutes, no duplicate in current slot',async()=>{
 const cron='7,27,47 * * * *',now=Date.parse('2026-12-28T10:27Z');
 const sent=await tick(cron,[],null,now);
 assert.equal(sent.filter(r=>r.method==='POST'&&r.url.includes('courtwatch-fitp-oop-live.yml')).length,1);
 const again=await tick(cron,[{status:'completed',created_at:new Date(now-60000).toISOString()}],null,now);
 assert.equal(again.filter(r=>r.method==='POST').length,0);
});
test('results use separate FITP dispatch ten minutes after OOP',async()=>{
 const requests=await tick('17,37,57 * * * *');
 const posts=requests.filter(r=>r.method==='POST');
 assert.equal(posts.length,1);assert.match(posts[0].url,/courtwatch-fitp-results-live/);
});
