import fs from 'node:fs';

const read=path=>fs.readFileSync(path,'utf8');
const root='../..';
const general=read(`${root}/.github/workflows/courtwatch-cloudflare-app-api.yml`);
const europe=read(`${root}/.github/workflows/courtwatch-tennis-europe-agenda.yml`);
const crud=read(`${root}/.github/workflows/courtwatch-authenticated-crud-smoke.yml`);
const universal=read('scripts/generate-seed.mjs');
const teOop=read('scripts/generate-tennis-europe-oop-seed.mjs');
const teCandidates=read('scripts/generate-tennis-europe-app-candidates.mjs');
const worker=read('src/index.js');
const opponentEntries=read('scripts/generate-opponent-entry-seed.mjs');
const opponentRestore=read('scripts/restore-opponent-entry-indexes.sh');

const failures=[];
const requireText=(document,text,label)=>{if(!document.includes(text))failures.push(label)};
const forbidText=(document,text,label)=>{if(document.includes(text))failures.push(label)};

requireText(general,'D1_IMPORT_SKIPPED unchanged=$LOCAL_IMPORT_HASH rows_written=0','import generale senza barriera no-op');
requireText(general,"if: steps.release_gate.outputs.ready == 'true' && (steps.import.outputs.changed == 'true')",'verifica generale non subordinata a un import cambiato');
requireText(general,"- name: Apply D1 migrations\n        if: steps.release_gate.outputs.ready == 'true' && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && !inputs.periodic))",'migrazioni generali rieseguibili sui cicli periodici');
requireText(europe,"if: steps.release_gate.outputs.ready == 'true' && (steps.delta.outputs.changed == 'true')",'import Tennis Europe senza barriera no-op');
requireText(europe,"if: steps.release_gate.outputs.ready == 'true' && (steps.delta.outputs.verification_needed == 'true')",'verifica Tennis Europe non subordinata a dati o ricevute da confermare');
requireText(europe,'guard-d1-import.mjs seed-tennis-europe-oop/delta/*.sql','import Tennis Europe non limitato al piano delta');
requireText(read('scripts/prepare-tennis-europe-delta.mjs'),'planDelta(sourceUnits(original.files),old,query','piano Tennis Europe senza confronto con ricevute D1');
requireText(read('scripts/prepare-tennis-europe-delta.mjs'),'TE_DELTA_PARITY_REQUIRED','ricevute Europe senza prova di parità');
requireText(europe,"if: steps.release_gate.outputs.ready == 'true' && (github.event_name != 'workflow_run')",'migrazioni Tennis Europe rieseguibili sui cicli periodici');
forbidText(crud,"workflow_run:",'test CRUD nuovamente collegato a ogni deploy');
requireText(universal,'counts.importHash=crypto.createHash','impronta universale assente');
requireText(universal,'volatileHashKeys','timestamp tecnici inclusi nuovamente nell’impronta universale');
forbidText(opponentEntries,"DELETE FROM opponent_entry_profiles WHERE circuit IN ('fitp','itf')",'profili avversari cancellati integralmente');
requireText(opponentEntries,"import {buildIncrementalSyncPlan} from '../lib/d1-incremental-sync.mjs'",'delta profili avversari senza pianificatore protetto');
requireText(opponentEntries,'sourceComplete:complete','delta profili avversari senza controllo di completezza');
requireText(opponentEntries,'const plan=buildIncrementalSyncPlan({current,incoming','profili avversari invariati non confrontati dal pianificatore');
requireText(opponentRestore,'break # Current complete generation owns additions and withdrawals; backups are fallback only.','snapshot Europe corrente completo non prioritario rispetto ai backup');
requireText(opponentEntries,"['fitp','itf','tennis-europe']",'iscrizioni future Tennis Europe non indicizzate per avversario');
requireText(opponentRestore,'tennis_europe_participant_cache.json.gz','cache Tennis Europe non ripristinata per indice iscrizioni');
forbidText(teOop,'INSERT OR REPLACE INTO tournaments','tornei Tennis Europe riscritti senza confronto');
forbidText(teOop,'INSERT OR REPLACE INTO tennis_europe_players','identità Tennis Europe riscritte senza confronto');
forbidText(teCandidates,'INSERT OR REPLACE INTO app_match_candidates','candidati Tennis Europe riscritti senza confronto');
requireText(worker,'Date.now()-lastSeen<10*60*1000','throttling del registro dispositivi assente');

if(failures.length){
  console.error(JSON.stringify({policy:'d1-cost-invariants',status:'red',failures},null,2));
  process.exit(1);
}
console.log(JSON.stringify({policy:'d1-cost-invariants',status:'green',checks:20}));
