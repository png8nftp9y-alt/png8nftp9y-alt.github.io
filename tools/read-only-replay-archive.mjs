import {privateR2Client} from '../cloudflare/app-api/lib/private-r2-client.mjs';
// The replay exposes only GET; neither the Worker nor evidence checks can write R2.
export function readOnlyReplayArchive(options){
 const client=privateR2Client(options);
 return Object.freeze({get:key=>client.get(key)});
}
