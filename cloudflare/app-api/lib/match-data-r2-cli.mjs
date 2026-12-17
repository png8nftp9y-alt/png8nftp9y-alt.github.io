import {createMatchPayloadHydrator} from './match-data-r2-hydration.mjs';
// Import the Node-only client lazily; ordinary queries make no R2 calls.
export function matchCliHydrator(archive){
 let client;
 return createMatchPayloadHydrator(archive||(()=>client??=import('./private-r2-client.mjs').then(({privateR2Client})=>privateR2Client())));
}
