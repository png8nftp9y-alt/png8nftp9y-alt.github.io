import {listR2InventoryAsync} from './r2-inventory-pages.mjs';
import {inventoryScope,resolveInventory} from './r2-inventory-policy.mjs';
import {privateR2Client} from '../../cloudflare/app-api/lib/private-r2-client.mjs';
import {persistentInventoryClient} from './r2-inventory-client.mjs';
import {appendFileSync} from 'node:fs';
import {readObservabilityTelemetry} from '../../cloudflare/app-api/lib/cloudflare-observability-usage.mjs';
// R2 semantic audit rerun after ITF archive recovery.
import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { storageUsageMetric, r2OperationUsage } from '../../cloudflare/app-api/lib/cloudflare-storage-usage.mjs';

const token = process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!token || !account) throw new Error('Missing Cloudflare audit credentials');
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const now = new Date();
const billingDay = Math.min(28, Math.max(1, Number(process.env.CLOUDFLARE_BILLING_DAY || 15)));
const isoDate = value => value.toISOString().slice(0, 10);
function billingWindow(date) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), billingDay));
  if (date < start) start.setUTCMonth(start.getUTCMonth() - 1);
  const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 1);
  return { start, end };
}
const cycle = billingWindow(now), from = isoDate(cycle.start), to = isoDate(now), target = isoDate(cycle.end);
const elapsedDays = Math.max(1 / 24, (now - cycle.start) / 86400000);
const cycleDays = (cycle.end - cycle.start) / 86400000;
const remainingDays = Math.max(0, (cycle.end - now) / 86400000);

async function api(path, { method = 'GET', body, readToken } = {}) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${path}`, { method, headers:readToken?{...headers,Authorization:`Bearer ${readToken}`}:headers, body: body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(30000) });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, success: Boolean(payload.success), result: payload.result ?? null, errors: payload.errors ?? [] };
}
async function graphql(name, query) {
  const response = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers, body: JSON.stringify({ query, variables: { accountTag: account, from, to } }), signal:AbortSignal.timeout(30000) });
  const body = await response.json().catch(() => ({}));
  return { name, status: response.status, success: response.ok && !body.errors?.length, data: body.data ?? null, errors: body.errors ?? [] };
}
const d1 = await graphql('d1', `query($accountTag:String!,$from:Date!,$to:Date!){viewer{accounts(filter:{accountTag:$accountTag}){d1AnalyticsAdaptiveGroups(limit:10000,filter:{date_geq:$from,date_leq:$to}){dimensions{date databaseId}sum{rowsRead rowsWritten}}}}}`);
const workers = await graphql('workers', `query($accountTag:String!,$from:Date!,$to:Date!){viewer{accounts(filter:{accountTag:$accountTag}){workersInvocationsAdaptive(limit:10000,filter:{date_geq:$from,date_leq:$to}){dimensions{date scriptName status}sum{requests errors subrequests duration}}}}}`);
const r2Operations = await graphql('r2_operations', `query($accountTag:String!,$from:Date!,$to:Date!){viewer{accounts(filter:{accountTag:$accountTag}){r2OperationsAdaptiveGroups(limit:10000,filter:{date_geq:$from,date_leq:$to}){dimensions{date bucketName actionType}sum{requests responseBytes}}}}}`);
const [subscriptions, databases, buckets, kv, queues, scripts, observabilityBilling] = await Promise.all([api('/subscriptions'),api('/d1/database?per_page=100'),api('/r2/buckets'),api('/storage/kv/namespaces?per_page=100'),api('/queues?per_page=100'),api('/workers/scripts'),readObservabilityTelemetry(path=>api(path,{readToken:process.env.CLOUDFLARE_BILLING_READ_TOKEN||token}),{now,window:cycle})]);
const observability=observabilityBilling;
const safeList = value => Array.isArray(value) ? value : [];
const accountData = result => result.data?.viewer?.accounts?.[0] || {};
const sumGroups = (groups, fields) => { const out=Object.fromEntries(fields.map(field=>[field,0]));for(const group of groups||[])for(const field of fields)out[field]+=Number(group.sum?.[field]||0);return out };
const daily = (groups, fields) => Object.entries((groups||[]).reduce((out,group)=>{const date=group.dimensions?.date||'unknown';out[date]||=Object.fromEntries(fields.map(field=>[field,0]));for(const field of fields)out[date][field]+=Number(group.sum?.[field]||0);return out},{})).map(([date,totals])=>({date,...totals})).sort((a,b)=>a.date.localeCompare(b.date));
const project = (value,limit) => {const total=Number(value||0),projected=elapsedDays?total/elapsedDays*cycleDays:total;return{total,last24hBudget:Math.max(0,limit-total)/Math.max(1,remainingDays),dailyAverage:total/elapsedDays,projected:Math.round(projected),limit,utilization:total/limit,projectedUtilization:projected/limit,status:projected<=limit*.8?'green':projected<=limit?'yellow':'red'}};
const d1Groups=accountData(d1).d1AnalyticsAdaptiveGroups||[],workerGroups=accountData(workers).workersInvocationsAdaptive||[],r2Groups=accountData(r2Operations).r2OperationsAdaptiveGroups||[];
const d1Totals=sumGroups(d1Groups,['rowsRead','rowsWritten']),workerTotals=sumGroups(workerGroups,['requests','errors','subrequests','duration']),r2Totals=sumGroups(r2Groups,['requests','responseBytes']);
const inventory={d1Databases:safeList(databases.result).length,d1StoredBytes:safeList(databases.result).reduce((sum,row)=>sum+Number(row.file_size||0),0),r2Buckets:safeList(buckets.result?.buckets??buckets.result).length,kvNamespaces:safeList(kv.result).length,queues:safeList(queues.result).length,workerScripts:safeList(scripts.result).length};

function r2ListFailure(result){
  const redact=value=>{let text=String(value||'');for(const [key,value]of Object.entries(process.env))if(/TOKEN|SECRET|ACCESS_KEY|ACCOUNT_ID|BUCKET/.test(key)&&value)text=text.split(value).join('[redacted]');return text.slice(0,2000)};
  return {status:result.status??null,signal:result.signal||null,errorCode:result.error?.code||null,errorMessage:redact(result.error?.message),stderr:redact(result.stderr),stdoutBytes:Buffer.byteLength(result.stdout||''),maxBufferBytes:64*1024*1024};
}
async function auditR2Structure(){
  const bucket=process.env.R2_BUCKET,endpoint=`https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  if(!bucket||!process.env.R2_ACCOUNT_ID||!process.env.R2_ACCESS_KEY_ID||!process.env.R2_SECRET_ACCESS_KEY)return{success:false,reason:'missing_r2_credentials'};
  const env={...process.env,AWS_ACCESS_KEY_ID:process.env.R2_ACCESS_KEY_ID,AWS_SECRET_ACCESS_KEY:process.env.R2_SECRET_ACCESS_KEY,AWS_DEFAULT_REGION:'auto'},aws=args=>spawnSync('aws',['--endpoint-url',endpoint,...args],{encoding:'utf8',env,maxBuffer:64*1024*1024});
  const inventoryStarted=Date.now(),client=persistentInventoryClient();let listing;try{listing=await listR2InventoryAsync(token=>client.page(token),{onPage:progress=>{if(progress.pages%50===0)console.log('R2_INVENTORY_PROGRESS='+JSON.stringify(progress))}})}finally{client.close()}
  if(!listing.success){console.log('R2_INVENTORY_FAILURE='+JSON.stringify(listing));return listing;}
  console.log('R2_INVENTORY_COMPLETE='+JSON.stringify({pages:listing.pages,objects:listing.objects.length,elapsedMs:Date.now()-inventoryStarted,client:"persistent_s3"}));
  const objects=listing.objects,referenced=new Map(),prefixes=new Map(),duplicates=new Map();
  for(const item of objects){const match=String(item.Key||'').match(/^([^/]+\/[^/]+)\/pointers\/(?:current|backup-1|backup-2)\.json$/);if(!match)continue;const read=aws(['s3','cp',`s3://${bucket}/${item.Key}`,'-','--only-show-errors']);if(read.status!==0)continue;try{const generation=JSON.parse(read.stdout).generation;if(generation){let keep=referenced.get(match[1]);if(!keep){keep=new Set();referenced.set(match[1],keep)}keep.add(generation)}}catch{}}
  for(const item of objects){const key=String(item.Key||''),prefix=key.split('/').slice(0,2).join('/')||'(root)',size=Number(item.Size||0),row=prefixes.get(prefix)||{objects:0,bytes:0,generations:new Map(),nonGenerationBytes:0};row.objects++;row.bytes+=size;const generation=key.match(/^[^/]+\/[^/]+\/generations\/([^/]+)\//);if(generation)row.generations.set(generation[1],(row.generations.get(generation[1])||0)+size);else row.nonGenerationBytes+=size;prefixes.set(prefix,row);const etag=String(item.ETag||'').replaceAll('"','');if(etag){const id=`${size}:${etag}`,dup=duplicates.get(id)||{count:0,size};dup.count++;duplicates.set(id,dup)}}
  const objectByKey=new Map(objects.map(item=>[String(item.Key||''),item])),etagOf=item=>String(item?.ETag||'').replaceAll('"','');
  const generationJsonCache=new Map();let generationReads=0,generationCacheHits=0;
  const readGenerationJson=key=>{if(generationJsonCache.has(key)){generationCacheHits++;return generationJsonCache.get(key);}const value=readGenerationJsonOnce(key);generationJsonCache.set(key,value);return value};
  const readGenerationJsonOnce=key=>{generationReads++;const read=spawnSync('aws',['--endpoint-url',endpoint,'s3','cp',`s3://${bucket}/${key}`,'-','--only-show-errors'],{env,maxBuffer:64*1024*1024});if(read.status!==0)return null;try{const body=key.endsWith('.gz')?gunzipSync(read.stdout):read.stdout;return JSON.parse(body.toString('utf8'))}catch{return null}};
  const identityContainers=new Set(['relations','targets','tournaments','players','results','participants','draws','matches','entries']);
  const identityFields=['id','competitionId','tournamentId','sourceTournamentId','playerId','worldTennisId','matchId','profileId'];
  const semanticIds=(value,path='',out=new Set())=>{if(Array.isArray(value)){value.forEach((item,index)=>semanticIds(item,`${path}[]`,out));return out}if(!value||typeof value!=='object')return out;const parts=identityFields.filter(field=>value[field]!=null&&String(value[field])!=='').map(field=>`${field}:${String(value[field])}`);if(parts.length)out.add(`record:${parts.join('|')}`);for(const[key,child]of Object.entries(value)){if(identityContainers.has(key)&&child&&typeof child==='object'&&!Array.isArray(child))for(const childKey of Object.keys(child))out.add(`${key}:${childKey}`);semanticIds(child,path?`${path}.${key}`:key,out)}return out};
  const semanticRecordPreviews=(value,target,out=[])=>{if(out.length>=3)return out;if(Array.isArray(value)){for(const item of value)semanticRecordPreviews(item,target,out);return out}if(!value||typeof value!=='object')return out;const parts=identityFields.filter(field=>value[field]!=null&&String(value[field])!=='').map(field=>`${field}:${String(value[field])}`);if(parts.length&&`record:${parts.join('|')}`===target){const record={};for(const[key,child]of Object.entries(value))if(child==null||['string','number','boolean'].includes(typeof child))record[key]=child;out.push(record)}for(const child of Object.values(value))semanticRecordPreviews(child,target,out);return out};
  const result={};
  for(const[prefix,row]of prefixes){
    const keep=referenced.get(prefix)||new Set(),unused=[...row.generations].filter(([generation])=>!keep.has(generation));
    const unreferencedGenerationDetails=unused.map(([generation,bytes])=>{
      const marker=`${prefix}/generations/${generation}/`;
      const comparedObjects=objects
        .filter(item=>String(item.Key||'').startsWith(marker))
        .map(item=>{
          const key=String(item.Key||''),relativeKey=key.slice(marker.length);
          const matchingReferencedKeys=[...keep]
            .map(reference=>`${prefix}/generations/${reference}/${relativeKey}`)
            .filter(referenceKey=>{
              const reference=objectByKey.get(referenceKey);
              return reference&&Number(reference.Size||0)===Number(item.Size||0)&&etagOf(reference)===etagOf(item);
            });
          return{key,relativeKey,bytes:Number(item.Size||0),etag:etagOf(item),byteIdentical:Boolean(matchingReferencedKeys.length),matchingReferencedKeys};
        });
      const semanticComparisons=comparedObjects.map(item=>{const candidate=readGenerationJson(item.key),candidateIds=candidate?semanticIds(candidate):new Set(),referencedIds=new Set();for(const reference of keep){const referenceKey=`${prefix}/generations/${reference}/${item.relativeKey}`,document=readGenerationJson(referenceKey);if(document)for(const id of semanticIds(document))referencedIds.add(id)}const missing=[...candidateIds].filter(id=>!referencedIds.has(id));return{key:item.key,parsed:Boolean(candidate),candidateIdentityCount:candidateIds.size,referencedIdentityCount:referencedIds.size,missingIdentityCount:missing.length,missingIdentityExamples:missing.slice(0,25),missingIdentityPreviews:missing.slice(0,25).map(identity=>({identity,records:semanticRecordPreviews(candidate,identity)})),semanticCovered:Boolean(candidate)&&missing.length===0}}),semanticCovered=semanticComparisons.every(item=>item.semanticCovered);
      return{generation,bytes,objects:comparedObjects.length,safeToDelete:comparedObjects.length>0&&comparedObjects.every(item=>item.byteIdentical),semanticCovered,safeToDeleteAfterSemanticReview:semanticCovered,verification:'same_size_and_r2_etag_plus_semantic_identity_coverage',comparedObjects,semanticComparisons};
    });
    result[prefix]={objects:row.objects,bytes:row.bytes,generations:row.generations.size,referencedGenerations:keep.size,referencedGenerationIds:[...keep],unreferencedGenerations:unused.length,unreferencedGenerationBytes:unused.reduce((sum,[,bytes])=>sum+bytes,0),unreferencedGenerationDetails,nonGenerationBytes:row.nonGenerationBytes};
  }
  console.log('R2_SEMANTIC_READS='+JSON.stringify({reads:generationReads,cacheHits:generationCacheHits}));
  return{success:true,pages:listing.pages,objects:objects.length,bytes:objects.reduce((sum,row)=>sum+Number(row.Size||0),0),duplicateBytes:[...duplicates.values()].reduce((sum,row)=>sum+(row.count>1?(row.count-1)*row.size:0),0),prefixes:result};
}
function persistR2Snapshot(snapshot){
  const bucket=process.env.R2_BUCKET,accountId=process.env.R2_ACCOUNT_ID;
  if(!bucket||!accountId||!process.env.R2_ACCESS_KEY_ID||!process.env.R2_SECRET_ACCESS_KEY)return{success:false,reason:'missing_r2_credentials'};
  const env={...process.env,AWS_ACCESS_KEY_ID:process.env.R2_ACCESS_KEY_ID,AWS_SECRET_ACCESS_KEY:process.env.R2_SECRET_ACCESS_KEY,AWS_DEFAULT_REGION:'auto'};
  const result=spawnSync('aws',['--endpoint-url',`https://${accountId}.r2.cloudflarestorage.com`,'s3','cp','-',`s3://${bucket}/monitoring/cloudflare-usage/current.json`,'--content-type','application/json','--only-show-errors'],{encoding:'utf8',env,input:JSON.stringify(snapshot),maxBuffer:4*1024*1024});
  return{success:result.status===0,status:result.status,reason:result.status===0?null:'r2_upload_failed',stderr:String(result.stderr||'').slice(0,500)};
}
const scope=inventoryScope(process.env),resolvedInventory=await resolveInventory({periodic:process.env.CLOUDFLARE_AUDIT_PERIODIC==='true',scope,readPrevious:async()=>{const prior=await privateR2Client().get('monitoring/cloudflare-usage/current.json');return prior?await prior.json():null;},scan:auditR2Structure,onCacheError:()=>console.log('R2_INVENTORY_CACHE_UNAVAILABLE: complete inventory required')});
const r2Structure=resolvedInventory.structure,r2Inventory=resolvedInventory.inventory,subscriptionRows=safeList(subscriptions.result);
console.log('R2_INVENTORY_POLICY='+JSON.stringify({mode:r2Inventory.mode,checkedAt:r2Inventory.checkedAt,objects:r2Structure.objects}));
const snapshot={observability,schemaVersion:1,generatedAt:now.toISOString(),cycle:{start:from,end:target,billingDay,elapsedDays,remainingDays},subscriptions:{active:subscriptionRows.filter(row=>String(row.status).toLowerCase()==='active').length,listed:subscriptionRows.length,recurringPrice:Number(subscriptionRows.reduce((sum,row)=>sum+Number(row.price||0),0).toFixed(2)),currencies:[...new Set(subscriptionRows.map(row=>row.rate_plan?.currency).filter(Boolean))]},d1:{success:d1.success,totals:d1Totals,daily:daily(d1Groups,['rowsRead','rowsWritten']),storedBytes:inventory.d1StoredBytes,rowsRead:project(d1Totals.rowsRead,25_000_000_000),rowsWritten:project(d1Totals.rowsWritten,50_000_000),storage:storageUsageMetric(inventory.d1StoredBytes,5_000_000_000)},workers:{success:workers.success,totals:workerTotals,daily:daily(workerGroups,['requests','errors','subrequests','duration']),requests:project(workerTotals.requests,10_000_000),cpu:project(workerTotals.duration,30_000_000)},r2:{success:r2Operations.success&&r2Structure.success,totals:r2Totals,daily:daily(r2Groups,['requests','responseBytes']),structure:r2Structure,inventory:r2Inventory,operationClasses:r2OperationUsage(r2Groups,project),storage:storageUsageMetric(r2Structure.success?r2Structure.bytes:null,10_000_000_000),note:'Standard R2: Class A and B have separate monthly allowances. Free and unknown actions are reported separately; analytics forecasts are estimates, not an invoice.'},inventory,endpoints:{subscriptions:subscriptions.status,databases:databases.status,buckets:buckets.status,kv:kv.status,queues:queues.status,scripts:scripts.status}};
const persisted=persistR2Snapshot(snapshot);
console.log('CLOUDFLARE_USAGE_SNAPSHOT='+JSON.stringify(snapshot));
console.log('CLOUDFLARE_USAGE_PERSISTED='+JSON.stringify({...persisted,key:'monitoring/cloudflare-usage/current.json'}));
if(!d1.success||!workers.success||!r2Operations.success||!r2Structure.success||!persisted.success)process.exitCode=2;

const observabilityComplete=Boolean(observability.ingestion&&observability.storage);
if(process.env.GITHUB_STEP_SUMMARY){
 const metric=(key,unit)=>observability[key]?observability[key].total+' '+unit:'non disponibile';
 appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n## Observability\n\n| Risorsa | Consumo | Soglia |\n|---|---:|---:|\n| Acquisizione | '+metric('ingestion','GB')+' | 50 GB/ciclo |\n| Conservazione | '+metric('storage','GB-mese')+' | 10 GB-mese/ciclo |\n\n'+(observabilityComplete?'Entrambi i contatori acquisiti.':'Verifica incompleta: '+observability.reason+'. Nessuno zero presunto.')+'\n');
}
if(!observabilityComplete){console.log('::error::Observability counters not acquired: '+observability.reason+'; existing D1/Workers/R2 measurements were retained in the snapshot.');process.exitCode=2;}
