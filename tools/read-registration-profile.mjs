// Only indexed SELECTs through the existing guarded transport; no D1 writes.
import {openReadOnlyD1} from '../cloudflare/app-api/lib/read-only-d1-client.mjs';
const [circuit,nativeId]=process.argv.slice(2);
if(!['fitp','tennis-europe','itf'].includes(circuit)||!/^[-A-Za-z0-9]{1,80}$/.test(nativeId||''))throw Error('invalid_native_identity');
const {query}=await openReadOnlyD1({databaseId:'cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda'});
const rows=await query('SELECT payload,updated_at FROM opponent_entry_profiles WHERE circuit=? AND source_player_id=? LIMIT 1',[circuit,nativeId]);
console.log(JSON.stringify(rows[0]||null));
