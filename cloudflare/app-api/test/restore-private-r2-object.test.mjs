import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {restorePrivateR2Object} from '../scripts/restore-private-r2-object.mjs';
const env={R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'test-bucket',R2_ACCESS_KEY_ID:'fixture',R2_SECRET_ACCESS_KEY:'fixture'};
async function fixture(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cw-restore-'));try{await fn(dir)}finally{await fs.rm(dir,{recursive:true,force:true})}}
test('raw gzip bytes use a single GET, no HEAD/LIST/PUT; independent clients reuse exact same-job generation',()=>fixture(async dir=>{
 const value=gzipSync('exact Unicode è🎾 bytes'),seen=[];
 const create=()=>privateR2Client({env,fetcher:async(url,init)=>{seen.push(init.method);return new Response(value)}});
 const options={env,directory:path.join(dir,'cache')},key='fitp/cache/generations/20261227/data.json.gz';
 const first=await restorePrivateR2Object(key,path.join(dir,'first'),{...options,client:create()});
 const second=await restorePrivateR2Object(key,path.join(dir,'second'),{...options,client:create()});
 assert.deepEqual(await fs.readFile(path.join(dir,'first')),value);assert.deepEqual(await fs.readFile(path.join(dir,'second')),value);
 assert.equal(first.classB,1);assert.equal(first.classA,0);assert.equal(second.classB,0);assert.equal(second.cacheHit,true);assert.deepEqual(seen,['GET']);
 console.log('R2_RESTORE_SAMPLE='+JSON.stringify({downloads:2,classA:0,classB:1,cacheHits:1}));
}));
test('mutable pointers always reread; new generations and other buckets never reuse old bytes',()=>fixture(async dir=>{
 let calls=0;const client=privateR2Client({env,fetcher:async()=>new Response(String(++calls))}),options={client,env,directory:path.join(dir,'cache')};
 for(let i=0;i<2;i++)await restorePrivateR2Object('fitp/cache/pointers/current.json',path.join(dir,'pointer'),options);
 assert.equal(await fs.readFile(path.join(dir,'pointer'),'utf8'),'2');
 for(const generation of ['one','two'])await restorePrivateR2Object(`fitp/cache/generations/${generation}/data.gz`,path.join(dir,'generation'),options);
 await restorePrivateR2Object('fitp/cache/generations/one/data.gz',path.join(dir,'other'),{...options,env:{...env,R2_BUCKET:'other'}});
 assert.equal(calls,5);
}));
test('corrupt local cache refetches; missing and failed transfers cannot become cache hits',()=>fixture(async dir=>{
 let calls=0;const client=privateR2Client({env,fetcher:async()=>new Response(String(++calls))}),directory=path.join(dir,'cache'),key='itf/database/generations/one/data.gz',output=path.join(dir,'output');
 await restorePrivateR2Object(key,output,{client,env,directory});
 for(const ns of await fs.readdir(directory))for(const file of await fs.readdir(path.join(directory,ns)))if(!file.endsWith('.sha256'))await fs.writeFile(path.join(directory,ns,file),'broken');
 await restorePrivateR2Object(key,output,{client,env,directory});assert.equal(calls,2);assert.equal(await fs.readFile(output,'utf8'),'2');
 let missing=0;const absent={get:async()=>{missing++;return null},metrics:()=>({classA:0,classB:missing,total:missing,retries:0})};
 for(let i=0;i<2;i++)await assert.rejects(restorePrivateR2Object(key+'x',output,{client:absent,env,directory}),/missing/);
 assert.equal(missing,2);
 let errors=0;const broken={get:async()=>({stream:()=>new ReadableStream({start(c){errors++;c.error(Error('transfer_failed'));}})}),metrics:()=>({})};
 for(let i=0;i<2;i++)await assert.rejects(restorePrivateR2Object(key+'z',output,{client:broken,env,directory}),/transfer_failed/);
 assert.equal(errors,2);assert.equal((await fs.readdir(dir)).some(x=>x.endsWith('.tmp')),false);
}));

const integrationTools=spawnSync('bash',['-c','command -v jq >/dev/null && command -v gzip >/dev/null && command -v sha256sum >/dev/null'],{stdio:'ignore'}).status===0;
test('real observed, opponent and OOP shell restores preserve bytes and checks while sharing only generation downloads',{skip:!integrationTools&&!process.env.GITHUB_ACTIONS?'Shell integration requires jq, gzip and sha256sum; mandatory on GitHub Linux':false},()=>fixture(async dir=>{
 assert.ok(integrationTools,'GitHub integration requires jq, gzip and sha256sum');
 const cwd=path.join(dir,'cloudflare/app-api');await fs.mkdir(path.join(cwd,'scripts'),{recursive:true});await fs.mkdir(path.join(cwd,'lib'));
 for(const name of ['restore-private-r2-object.mjs','restore-observed-indexes.sh','restore-opponent-entry-indexes.sh','restore-tennis-europe-oop.sh'])await fs.copyFile(new URL('../scripts/'+name,import.meta.url),path.join(cwd,'scripts',name));
 await fs.copyFile(new URL('../lib/private-r2-client.mjs',import.meta.url),path.join(cwd,'lib/private-r2-client.mjs'));
 await fs.mkdir(path.join(dir,'src/v3'),{recursive:true});await fs.copyFile(new URL('../../../src/v3/tennis-europe-oop-r2-content.mjs',import.meta.url),path.join(dir,'src/v3/tennis-europe-oop-r2-content.mjs'));
 const objects={},put=(key,value)=>objects[key]=Buffer.from(value).toString('base64'),json=(key,value)=>put(key,JSON.stringify(value));
 const files={
  'fitp/cache/generations/g1/fitp_participant_cache.json.gz':gzipSync('{"players":[]}'),
  'tennis-europe/cache/generations/g1/tennis_europe_participant_index.json.gz':gzipSync('{"players":[]}'),
  'tennis-europe/cache/generations/g1/tennis_europe_participant_cache.json.gz':gzipSync(JSON.stringify({tournaments:{t:{participants:Array(1000).fill({id:'fixture'})}}})),
  'itf/database/generations/g1/itf_participant_cache.json.gz':gzipSync(JSON.stringify({participants:Array(10000).fill({id:'fixture'})})),
  'itf/database/generations/g1/itf_draw_target_db.json':Buffer.from('{"tournaments":{}}')
 };
 for(const [key,value]of Object.entries(files))put(key,value);
 for(const prefix of ['fitp/cache','tennis-europe/cache','itf/database'])json(prefix+'/pointers/current.json',{generation:'g1'});
 const history=JSON.stringify({status:'green',counts:{tournaments:1,matches:1,winnerUnresolved:0,conflicts:0}}),live=JSON.stringify({status:'green',generatedAt:'2026-12-27T12:00:00Z',evaluatedOn:'2026-12-27',counts:{queued:0,processed:0,matches:0,failures:0,winnerUnresolved:0},tournaments:[],players:[],matches:[],failures:[]});
 for(const [prefix,key,value]of [['tennis-europe/oop-history','archive',history],['tennis-europe/oop-live','snapshot',live]]){
  put(prefix+'/generations/g1/data.json',value);json(prefix+'/pointers/current.json',{generation:'g1',files:{[key]:{name:'data.json',sha256:createHash('sha256').update(value).digest('hex')}}});
 }
 const fixtureFile=path.join(dir,'objects.json'),calls=path.join(dir,'calls.jsonl'),preload=path.join(dir,'fetch.mjs');await fs.writeFile(fixtureFile,JSON.stringify(objects));
 await fs.writeFile(preload,`import fs from 'node:fs';const objects=JSON.parse(fs.readFileSync(process.env.RESTORE_FIXTURE));globalThis.fetch=async(url,init)=>{if(init.method!=='GET')throw Error('unexpected write');const key=new URL(url).pathname.split('/').slice(2).map(decodeURIComponent).join('/');fs.appendFileSync(process.env.RESTORE_CALLS,JSON.stringify(key)+'\\n');return Object.hasOwn(objects,key)?new Response(Buffer.from(objects[key],'base64')):new Response('',{status:404})};`);
 const environment={...process.env,...env,NODE_OPTIONS:'--import='+preload,RESTORE_FIXTURE:fixtureFile,RESTORE_CALLS:calls,TE_OOP_MIN_TOURNAMENTS:'1',TE_OOP_MIN_MATCHES:'1'};
 for(const script of ['restore-observed-indexes.sh','restore-opponent-entry-indexes.sh','restore-tennis-europe-oop.sh','restore-tennis-europe-oop.sh']){
  const result=spawnSync('bash',['scripts/'+script],{cwd,env:environment,encoding:'utf8'});assert.equal(result.status,0,result.stdout+result.stderr);
 }
 for(const group of ['observed','opponent-entries'])for(const [name,key]of [['fitp_participant_cache.json.gz','fitp/cache/generations/g1/fitp_participant_cache.json.gz'],['itf_participant_cache.json.gz','itf/database/generations/g1/itf_participant_cache.json.gz']])assert.deepEqual(await fs.readFile(path.join(cwd,'tmp',group,name)),files[key]);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir,'dist/v3/tennis_europe_oop_live.json'),'utf8')),JSON.parse(live));
 const requests=(await fs.readFile(calls,'utf8')).trim().split('\n').map(JSON.parse);
 for(const key of Object.keys(objects).filter(k=>k.includes('/generations/')))assert.equal(requests.filter(k=>k===key).length,1,key);
 assert.equal(requests.filter(k=>k==='fitp/cache/pointers/current.json').length,2);
 assert.equal(requests.filter(k=>k==='tennis-europe/oop-live/pointers/current.json').length,2);
}));
