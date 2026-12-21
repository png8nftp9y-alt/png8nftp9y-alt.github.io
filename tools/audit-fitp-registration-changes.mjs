// D1_READ_ONLY: guarded. No source requests and no database/archive mutations.
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {gunzipSync} from 'node:zlib';
import {openReadOnlyD1} from '../cloudflare/app-api/lib/read-only-d1-client.mjs';
import {privateR2Client} from '../cloudflare/app-api/lib/private-r2-client.mjs';
import {readOpponentProfilePayload} from '../cloudflare/app-api/lib/opponent-profile-r2-reader.mjs';
import {hydratePersonalCircuitIdentity} from '../cloudflare/app-api/lib/courtwatch-player-additions.mjs';
import {registrationChanges} from './lib/fitp-registration-changes.mjs';
const from=process.env.FITP_AUDIT_FROM||'2026-12-18T23:00:00Z',until=new Date().toISOString();
const {query,db}=await openReadOnlyD1({hydrateProfiles:false,hydrateMatches:false});
const members=await query(`SELECT u.courtwatch_id,u.list_group,COALESCE(a.payload,p.payload) AS payload FROM
 (SELECT user_id,courtwatch_id,'main' AS list_group FROM user_app_players u WHERE NOT EXISTS (SELECT 1 FROM user_app_player_removals r WHERE r.user_id=u.user_id AND r.courtwatch_id=u.courtwatch_id)
 UNION SELECT user_id,courtwatch_id,'others' AS list_group FROM user_app_other_players) u
 LEFT JOIN user_app_player_additions a ON a.user_id=u.user_id AND a.courtwatch_id=u.courtwatch_id LEFT JOIN app_players p ON p.id=u.courtwatch_id`);
const players=new Map(),unresolved=[];
for(const row of members){const person=await hydratePersonalCircuitIdentity(db,JSON.parse(row.payload||'{}')),card=String(person.membershipCard||'').replace(/\D/g,'');
 if(!/^\d{6,12}$/.test(card)){unresolved.push({id:row.courtwatch_id,name:person.name,group:row.list_group,reason:'no_verified_fitp_card'});continue;}
 const player=players.get(row.courtwatch_id)||{id:row.courtwatch_id,name:person.name,card,groups:[]};if(!player.groups.includes(row.list_group))player.groups.push(row.list_group);players.set(player.id,player);
}
if(!players.size)throw Error('no_observed_fitp_identities');
const cards=new Set([...players.values()].map(p=>p.card)),archive=privateR2Client(),objects=[];let cursor='',pages=0;
do{
 const args=['--endpoint-url',`https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,'s3api','list-objects-v2','--bucket',process.env.R2_BUCKET,'--prefix','opponent-profiles/v1/','--max-keys','1000','--no-paginate','--output','json'];if(cursor)args.push('--continuation-token',cursor);
 const page=JSON.parse(execFileSync('aws',args,{encoding:'utf8',maxBuffer:32*1024*1024,timeout:60000}));
 for(const o of page.Contents||[]){const m=o.Key.match(/^opponent-profiles\/v1\/([a-f0-9]{64})\/fitp\/(\d{6,12})\.json$/);if(m&&cards.has(m[2]))objects.push({key:o.Key,hash:m[1],card:m[2]});}
 pages++;console.log('FITP_CHANGE_AUDIT_LIST='+JSON.stringify({pages,selectedObjects:objects.length}));
 if(pages>1000||objects.length>30000)throw Error('audit_budget_exceeded_no_complete_result');
 const next=page.IsTruncated?page.NextContinuationToken:'';if(page.IsTruncated&&(!next||next===cursor))throw Error('invalid_listing_cursor');cursor=next;
}while(cursor);
const versions=new Map();let index=0,completed=0;
await Promise.all(Array.from({length:4},async()=>{while(index<objects.length){const item=objects[index++],obj=await archive.get(item.key);if(!obj)throw Error('archived_profile_missing');const envelope=await obj.json();
 const ref=JSON.stringify({$courtwatchProfileR2:1,circuit:'fitp',source_player_id:item.card,sha256:item.hash,bytes:envelope.bytes});
 const payload=await readOpponentProfilePayload({circuit:'fitp',source_player_id:item.card,payload:ref},{archive:{get:async key=>key===item.key?{json:async()=>envelope}:null},requireR2:true});
 const stored=JSON.parse(gunzipSync(Buffer.from(envelope.encoded,'base64')).toString('utf8')),profile=JSON.parse(payload);
 if(profile.circuit!=='fitp'||String(profile.sourcePlayerId)!==item.card||!Number.isFinite(Date.parse(stored.updated_at)))throw Error('archived_profile_identity_or_time');
 const rows=versions.get(item.card)||[];rows.push({at:stored.updated_at,profile});versions.set(item.card,rows);if(++completed%100===0)console.log('FITP_CHANGE_AUDIT_READ='+completed+'/'+objects.length);
}}));
const report=registrationChanges([...players.values()],versions,{from,until});report.observedPlayers=new Set(members.map(m=>m.courtwatch_id)).size;report.verifiedFitpPlayers=players.size;report.withoutVerifiedFitpCard=unresolved;report.archiveObjectsRead=completed;report.archiveListingComplete=true;
await fs.mkdir('reports',{recursive:true});await fs.writeFile('reports/fitp-registration-changes.json',JSON.stringify(report,null,2));
console.log('FITP_CHANGE_AUDIT_RESULT='+JSON.stringify({observed:report.observedPlayers,verifiedFitpPlayers:players.size,baselineMissing:report.coverage.filter(p=>!p.baselineBeforeWindow).length,events:report.events.length,latestAppearance:report.latestAppearance}));
