import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
test('map publication keeps a 20-minute budget and limits both initial checkout and contention retries to shallow main history',async()=>{
 const text=await fs.readFile(new URL('../../.github/workflows/courtwatch-v3-itf-tournaments-sharded.yml',import.meta.url),'utf8'),publish=text.slice(text.indexOf('  publish:'),text.indexOf('  metadata:'));
 assert.match(publish,/timeout-minutes: 20/);assert.doesNotMatch(publish,/fetch-depth: 0/);assert.match(publish,/fetch-depth: 1/);
 assert.match(publish,/git fetch --depth=1 --no-tags origin \+refs\/heads\/main:refs\/remotes\/origin\/main/);
 assert.match(publish,/artifact-ids: '\$\{\{ steps.map-artifacts.outputs.result \}\}'/);assert.match(publish,/for attempt in 1 2 3/);
 assert.match(publish,/if git diff --cached --quiet; then exit 0; fi/);assert.doesNotMatch(publish,/git commit[^\n]*\|\| exit 0/);
 assert.doesNotMatch(publish,/git push[^\n]*--force/);assert.match(publish,/node src\/v3\/merge-itf-tournament-shards.mjs/);
});
