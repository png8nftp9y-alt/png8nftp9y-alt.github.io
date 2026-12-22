import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const root=new URL('../../',import.meta.url),read=name=>readFileSync(new URL('.github/workflows/'+name,root),'utf8');
const files=['courtwatch-cloudflare-app-api.yml','courtwatch-cloudflare-app-hotfix.yml','courtwatch-tennis-europe-agenda.yml','courtwatch-tennis-europe-rankings.yml','courtwatch-runtime-documents-d1.yml'];
test('each producer coalesces its own pending work while mutation jobs retain the shared non-cancellable writer lease',()=>{const groups=[];for(const file of files){const s=read(file),top=s.slice(s.indexOf('\nconcurrency:\n'),s.indexOf('\njobs:\n'));assert.match(top,/queue: single/);assert.match(top,/cancel-in-progress: false/);assert.doesNotMatch(top,/group: courtwatch-d1-writes/);groups.push(top.match(/group: (.+)/)[1]);assert.match(s.slice(s.indexOf('\njobs:\n')),/concurrency:\n      group: courtwatch-d1-writes\n      cancel-in-progress: false\n      queue: max/);}assert.equal(new Set(groups).size,files.length);});
test('full safety stays outside the writer lease and queued code may only use exact approval or defer',()=>{
 const safety=read('courtwatch-release-safety.yml');assert.doesNotMatch(safety,/group: courtwatch-d1-writes/);assert.match(safety,/Check approved source outside the writer queue/);assert.match(safety,/run-release-safety.mjs --phase live/);
 for(const file of files.filter(f=>!f.includes('runtime-documents'))){
  const s=read(file),writer=s.slice(s.indexOf('    needs: [check-source, release-safety]'),s.indexOf('  release-safety-retry-2:'));
  assert.match(writer,/with: \{ref: main, fetch-depth: 2\}/);assert.match(writer,/--queue-only/);assert.doesNotMatch(writer,/run-release-safety|playwright install/);
  assert.ok(writer.indexOf('--queue-only')<writer.indexOf('sync-runtime-documents-d1.mjs'));
  assert.match(writer,/if: steps.release_gate.outputs.ready == 'true'/);
 }
 const runtime=read('courtwatch-runtime-documents-d1.yml');assert.match(runtime,/CHECKED_SHA: \$\{\{ needs.check-source.outputs.source_sha \}\}/);assert.match(runtime,/diff --quiet "\$CHECKED_SHA" HEAD/);
});
test('historical/manual rebuilds are not replaced by routine incremental agenda runs',()=>{assert.match(read(files[0]),/inputs.full_refresh/);assert.match(read(files[0]),/Sync official Court Watch players/);assert.match(read(files[0]),/Repair D1 observed index/);assert.match(read(files[2]),/OOP historical merge' && 'historical' \|\| 'live'/);});
test('read-only reconciliation never occupies the writer lease and marks concurrent generation changes',()=>{const audit=read('courtwatch-github-d1-completeness.yml');assert.match(audit,/group: courtwatch-d1-readonly-reconciliation/);assert.doesNotMatch(audit,/group: courtwatch-d1-writes/);const script=readFileSync(new URL('cloudflare/app-api/scripts/audit-github-d1-completeness.mjs',root),'utf8');assert.match(script,/concurrentGenerationChanged=beforeGeneration!==await generationMarker\(\)/);assert.match(script,/report.status=report.concurrentGenerationChanged\|\|/);});

test('unsuccessful producers cannot replace a valid pending import, and audit-only edits do not trigger the general rebuild',()=>{for(const file of [files[2],files[4]])assert.match(read(file),/github.event.workflow_run.conclusion \|\| 'success'/);assert.match(read(files[0]),/!cloudflare\/app-api\/scripts\/audit-github-d1-completeness.mjs/);});
test('agenda checks out latest main after acquiring the writer lease, before import and runtime preflight',()=>{const s=read('courtwatch-tennis-europe-agenda.yml');assert.match(s,/actions\/checkout@v4\n        with: \{ref: main, fetch-depth: 1\}/);assert.ok(s.indexOf('ref: main')<s.indexOf('Import Tennis Europe rows only'));});

test('runtime document publication has event triggers and no periodic polling schedule',()=>{const s=read('courtwatch-runtime-documents-d1.yml');assert.doesNotMatch(s,/^  schedule:|cron:/m);assert.match(s,/^  workflow_run:/m);assert.match(s,/^  workflow_dispatch:/m);assert.match(s,/^  push:/m);});
import {RUNTIME_DOCUMENT_FILES} from '../../cloudflare/app-api/lib/runtime-document-plan.mjs';
test('every runtime input retains one event-driven publishing owner',()=>{const sources=['courtwatch-cloudflare-app-api.yml','courtwatch-runtime-documents-d1.yml','courtwatch-tennis-europe-agenda.yml'].map(read);for(const path of RUNTIME_DOCUMENT_FILES)assert.equal(sources.filter(s=>s.includes("      - '"+path+"'")).length,1,path);});

test('general D1 runs every 15 minutes independently of Agenda Europe',()=>{
 const flow=read(files[0]);
 assert.doesNotMatch(flow,/^  schedule:/m);
 assert.doesNotMatch(flow,/^  workflow_run:|github\.event\.workflow_run/m);
 assert.match(flow,/^  workflow_dispatch:/m);
 assert.match(flow,/^  push:/m);
 assert.ok(flow.includes("name: Apply D1 migrations\n        if: steps.release_gate.outputs.ready == 'true' && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && !inputs.periodic))"));
});
