import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {archiveOpponentProfile} from '../lib/opponent-profile-r2-archive.mjs';
import {profileSourceText,profileReference,parseProfileReference} from '../lib/opponent-profile-r2-format.mjs';
import {readOpponentProfilePayload} from '../lib/opponent-profile-r2-reader.mjs';
import {hydrateOpponentProfileRows} from '../lib/opponent-profile-r2-cli.mjs';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {planCompactProfile,applyCompactProfile,activateProfileReferences} from '../lib/opponent-profile-r2-compact.mjs';
import {verifyOpponentProfilesR2} from '../lib/verify-opponent-profiles-r2.mjs';
const row={circuit:'itf',source_player_id:'800123456',normalized_name:'tennis player',display_name:'Tennis 🎾 Player',payload:JSON.stringify({tournaments:[{competitionId:'native',acceptanceCode:'Q'}],padding:'x'.repeat(10000)}),updated_at:'2026-12-10'};
function fixture(){const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../migrations/0022_opponent_entry_profiles.sql',import.meta.url),'utf8')+';CREATE TABLE app_state(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);');db.prepare('INSERT INTO opponent_entry_profiles VALUES(?,?,?,?,?,?)').run(...Object.values(row));const objects=new Map(),puts=[];return{db,objects,puts,query:async(sql,params=[])=>db.prepare(sql).all(...params),archive:{get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>{puts.push(k);objects.set(k,v)}}};}
test('exact SQLite compaction removes full D1 content, keeps all metadata and serves complete payload from R2 alone',async()=>{
 const f=fixture();try{await archiveOpponentProfile({...f,row});const proof=await planCompactProfile(row,f);assert.equal((await applyCompactProfile(proof,f)).changed,true);const stored=f.db.prepare('SELECT * FROM opponent_entry_profiles').get();assert(stored.payload.length<300);assert(!stored.payload.includes('tournaments'));for(const key of ['circuit','source_player_id','normalized_name','display_name','updated_at'])assert.equal(stored[key],row[key]);assert.equal(await readOpponentProfilePayload(stored,{archive:f.archive}),row.payload);assert.equal(await readOpponentProfilePayload({payload:stored.payload},{archive:f.archive}),row.payload);
 const result=await verifyOpponentProfilesR2(f);assert.equal(result.referenceProfiles,1);assert.equal(result.legacyProfiles,0);assert.equal(result.d1Fallbacks,0);
 const before=f.db.prepare('SELECT total_changes() n').get().n;await applyCompactProfile(await planCompactProfile(stored,f),f);assert.equal(f.db.prepare('SELECT total_changes() n').get().n,before);await activateProfileReferences(f);assert.equal(f.db.prepare("SELECT value FROM app_state WHERE key='opponentProfileStorage'").get().value,'r2-reference-v1');
 }finally{f.db.close()}
});
test('missing/corrupt R2 never falls back to compact D1 and cannot mutate a full source',async()=>{
 for(const fault of ['missing','corrupt']){const f=fixture();try{const {key}=await archiveOpponentProfile({...f,row}),proof=await planCompactProfile(row,f);if(fault==='missing')f.objects.clear();else f.objects.set(key,'{}');await assert.rejects(applyCompactProfile(proof,f));assert.equal(f.db.prepare('SELECT payload FROM opponent_entry_profiles').get().payload,row.payload);await assert.rejects(readOpponentProfilePayload({payload:proof.reference},{archive:f.archive}));}finally{f.db.close()}}
});
test('concurrent source or metadata changes block exact conditional replacement without losing newer source',async()=>{
 for(const field of ['payload','display_name','updated_at']){const f=fixture();try{await archiveOpponentProfile({...f,row});const proof=await planCompactProfile(row,f);const changed=field==='payload'?'{"new":true}':'new';f.db.prepare('UPDATE opponent_entry_profiles SET '+field+'=?').run(changed);await assert.rejects(applyCompactProfile(proof,f),/concurrent_change/);assert.equal(f.db.prepare('SELECT '+field+' FROM opponent_entry_profiles').get()[field],changed);}finally{f.db.close()}}
});
test('CLI guarded clients hydrate references and partial projections with no D1 content dependency',async()=>{
 const f=fixture();try{await archiveOpponentProfile({...f,row});const proof=await planCompactProfile(row,f);await applyCompactProfile(proof,f);const guarded=createReadOnlyD1Client(f.query,{archive:f.archive});const rows=await guarded.query('SELECT source_player_id,payload FROM opponent_entry_profiles');assert.equal(rows[0].payload,row.payload);assert.equal(parseProfileReference(rows[0]._opponentR2Reference).source_player_id,row.source_player_id);const raw=createReadOnlyD1Client(f.query,{hydrateProfiles:false});assert(parseProfileReference((await raw.query('SELECT payload FROM opponent_entry_profiles'))[0].payload));assert.equal((await hydrateOpponentProfileRows(rows,{archive:f.archive}))[0],rows[0]);await assert.rejects(guarded.query('DELETE FROM opponent_entry_profiles'),/read_only/);f.objects.clear();await assert.rejects(guarded.query('SELECT payload FROM opponent_entry_profiles'),/r2_missing/);}finally{f.db.close()}
});
test('references reject foreign identity, changed metadata, bad hashes, absent binding and unsupported versions',async()=>{
 const f=fixture();try{await archiveOpponentProfile({...f,row});const {reference}=await planCompactProfile(row,f);await assert.rejects(readOpponentProfilePayload({...row,payload:reference,source_player_id:'someone'},{archive:f.archive}),/identity/);await assert.rejects(readOpponentProfilePayload({...row,payload:reference,updated_at:'different'},{archive:f.archive}),/identity/);await assert.rejects(readOpponentProfilePayload({payload:reference}),/r2_required/);for(const patch of [{$courtwatchProfileR2:2},{sha256:'bad'},{bytes:0}])assert.throws(()=>parseProfileReference(JSON.stringify({...JSON.parse(reference),...patch})));}finally{f.db.close()}
});
test('storage activation refuses any legacy row and identical activation has zero writes',async()=>{
 const f=fixture();try{await assert.rejects(activateProfileReferences(f),/legacy_rows_remain/);await archiveOpponentProfile({...f,row});await applyCompactProfile(await planCompactProfile(row,f),f);await activateProfileReferences(f);const before=f.db.prepare('SELECT total_changes() n').get().n;await activateProfileReferences(f);assert.equal(f.db.prepare('SELECT total_changes() n').get().n,before);}finally{f.db.close()}
});
test('new workflow pins one revision, keeps long compaction outside writer lease and requires reference-only final proof',()=>{
 const s=readFileSync(new URL('../../../.github/workflows/courtwatch-opponent-profiles-r2-compact.yml',import.meta.url),'utf8');assert.match(s,/default: verify/);assert.doesNotMatch(s,/schedule:|\n  push:/);assert.equal((s.match(/github.sha/g)||[]).length,3);assert.equal((s.match(/courtwatch-d1-writes/g)||[]).length,1);assert.match(s,/OPPONENT_REQUIRE_REFERENCES: '1'/);
});
