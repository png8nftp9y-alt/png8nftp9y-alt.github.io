import test from 'node:test';import assert from 'node:assert/strict';
import catalogue from '../lib/fitp-club-locations-data.mjs';
import {fitpClubLocation,createFitpClubLocationLookup} from '../lib/fitp-club-location.mjs';
import {parseFitpSheet,enrichFitpMetadata} from '../lib/fitp-player-metadata.mjs';
test('official FITP Quanta affiliation resolves independently of tournament location',()=>{
 assert.deepEqual(fitpClubLocation('Quanta Club'),{city:'Milano',region:'Lombardia'});
 assert.equal(catalogue.clubs.length,4220);assert.match(catalogue.source,/fitp\.it/);
 assert.ok(catalogue.clubs.every(x=>x.length===3&&x.every(v=>typeof v==='string'&&v.trim())));
});
test('same-name clubs in different cities never receive a guessed location',()=>{
 const lookup=createFitpClubLocationLookup([['Sporting ASD','Roma','Lazio'],['Sporting A.S.D.','Milano','Lombardia'],['Quanta Club SRL','Milano','Lombardia']]);
 assert.equal(lookup('Sporting'),null);assert.equal(lookup('Club sconosciuto'),null);assert.deepEqual(lookup('Quanta Club'),{city:'Milano',region:'Lombardia'});
 const a=lookup('Quanta Club');a.city='changed';assert.equal(lookup('Quanta Club').city,'Milano');
});
test('FITP enrichment exposes geography with no extra query and clears stale club geography',async()=>{
 const db={prepare(){throw Error('unexpected query')}};
 const person={membershipCard:'123456789',club:'Quanta Club'};await enrichFitpMetadata(db,[person],new Map());assert.equal(person.fitpClubCity,'Milano');assert.equal(person.fitpClubRegion,'Lombardia');
 person.club='Unknown affiliation';await enrichFitpMetadata(db,[person],new Map());assert.equal(person.fitpClubCity,undefined);assert.equal(person.fitpClubRegion,undefined);
 const international={sourceCircuit:'itf',sourcePlayerId:'80000001',club:'Quanta Club'};await enrichFitpMetadata(db,[international],new Map());assert.equal(international.fitpClubCity,undefined);
});


test('official FITP Quanta name survives the existing player-sheet name cleanup',async()=>{
 const sheet=parseFitpSheet({player:{MembershipCard:'123456789',tennis_club_name:"QUANTA CLUB S.R.L. SOCIETA' SPORTIVA DILETTANTISTICA"}},'123456789');
 assert.deepEqual(fitpClubLocation(sheet.club),{city:'Milano',region:'Lombardia'});
 const p={membershipCard:'123456789',club:sheet.club};await enrichFitpMetadata({prepare(){throw Error('unexpected query')}},[p],new Map());assert.equal(p.fitpClubCity,'Milano');assert.equal(p.fitpClubRegion,'Lombardia');
});
