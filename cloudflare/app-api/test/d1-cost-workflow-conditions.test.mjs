import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const api=fileURLToPath(new URL('../',import.meta.url));
const script=fs.readFileSync(path.join(api,'scripts/verify-d1-cost-invariants.mjs'),'utf8').replace("import fs from 'node:fs';",'');
const files={general:'../../.github/workflows/courtwatch-cloudflare-app-api.yml',europe:'../../.github/workflows/courtwatch-tennis-europe-agenda.yml'};
const clauses=[
 ['general',"steps.import.outputs.changed == 'true'"],
 ['general',"github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && !inputs.periodic)"],
 ['europe',"steps.delta.outputs.changed == 'true'"],
 ['europe',"steps.delta.outputs.verification_needed == 'true'"],
 ['europe',"github.event_name != 'workflow_run'"]
];
function audit(change=source=>source){
 const records=[];let code=0;const stopped={};
 try{vm.runInNewContext(script,{
  fs:{readFileSync(file,encoding){const resolved=path.resolve(api,file);return change(fs.readFileSync(resolved,encoding),resolved);}},
  console:{log:value=>records.push(JSON.parse(value)),error:value=>records.push(JSON.parse(value))},
  process:{exit(value){code=value;throw stopped;}}
 },{timeout:5000});}catch(error){if(error!==stopped)throw error;}
 return {code,result:records.at(-1)};
}
test('real cost policy accepts approved workflows and retains all twenty required checks',()=>{
 const {code,result}=audit();assert.equal(code,0,JSON.stringify(result));assert.equal(result.status,'green');assert.equal(result.checks,20);
});
for(const [owner,condition] of clauses)for(const mode of ['removed','or'])test(`cost policy rejects ${owner} constraint ${mode}: ${condition}`,()=>{
 const needle="if: steps.release_gate.outputs.ready == 'true' && ("+condition+")";
 const replacement=mode==='removed'?"if: steps.release_gate.outputs.ready == 'true'":needle.replace(' && (',' || (');
 let replacements=0;
 const {code,result}=audit((source,file)=>{if(file!==path.resolve(api,files[owner]))return source;assert.ok(source.includes(needle));replacements++;return source.replaceAll(needle,replacement);});
 assert.ok(replacements>0);assert.equal(code,1);assert.equal(result.status,'red');assert.ok(result.failures.length>0);
});
