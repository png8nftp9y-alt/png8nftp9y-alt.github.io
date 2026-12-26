import {readJson,writeJson} from './itf-common.mjs';
import {metadataQueueStatus,missingMetadata} from './itf-metadata-queue.mjs';
import {pathToFileURL} from 'node:url';
export const venues=[
 ['J-J200-ITA-2027-002','Tennis Club Prato','Via Firenze, 95, 59100 Prato PO, Italia','https://portale.tennisclubprato.com/main/il-circolo/contatti'],
 ['J-J500-ITA-2027-001','Tennis Club Milano Alberto Bonacossa','Via Giuseppe Arimondi, 15, 20155 Milano MI, Italia','https://www.trofeobonfiglio.com/']
];
export function fix(official,catalogue,queue){
 for(const [id,name,address,addressSourceUrl] of venues){
  const row=official.tournaments[id],t=catalogue.tournaments.find(x=>x.competitionId===id),q=queue.tournaments[id];
  if(!q||row?.venueName!==name||t?.venueName!==name||row.competitionId!==id||q.competitionId!==id||row.sourceUrl!==t.sourceUrl)throw Error('Sede da verificare '+id);
  for(const record of [row,t]){
   if(record.address?.trim()&&record.address!==address)throw Error('Indirizzo diverso '+id);
   Object.assign(record,{address,addressSourceUrl});
  }
  if(missingMetadata(row).length)throw Error('Metadati incompleti '+id);
  Object.assign(q,{missing:[],acquired:['venueName','address','qualificationStartDate'],status:'complete',alert:false,reason:'',lastError:''});
  for(const k of ['nextCheckAt','retryCadence','alertAt'])delete q[k];
 }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const files=['history/itf_official_metadata.json','dist/v3/source_itf_tournaments.json','history/itf_metadata_queue.json'];
 const docs=await Promise.all(files.map(f=>readJson(f)));
 fix(...docs);
 if(process.argv.includes('--apply')){
  for(const [i,f] of files.entries())await writeJson(f,docs[i]);
  await writeJson('dist/v3/itf_metadata_queue_status.json',metadataQueueStatus(docs[2]));
 }
}
