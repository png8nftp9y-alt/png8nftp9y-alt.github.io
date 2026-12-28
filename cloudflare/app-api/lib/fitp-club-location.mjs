import catalogue from './fitp-club-locations-data.mjs';

export function fitpClubLocationKey(value){
 return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ')
  .replace(/\bassociazione\s+(?:culturale\s+(?:e\s+)?)?sportiva\s+dilettantistica\b/g,' ')
  .replace(/\bsocieta\s+sportiva(?:\s+dilettantistica)?\b/g,' ')
  .replace(/\bdilettantistic[ao]\b/g,' ')
  .replace(/\b(?:s\s+r\s+l|s\s+s\s+d|a\s+s\s+d|a\s+r\s+l|srl|ssd|asd|arl)\b/g,' ')
  .replace(/\s+/g,' ').trim();
}
export function createFitpClubLocationLookup(rows){
 const index=new Map();
 for(const [name,city,region] of rows){
  const key=fitpClubLocationKey(name);if(!key||!city||!region)continue;
  const value={city:city.trim(),region:region.trim()},old=index.get(key);
  if(!index.has(key))index.set(key,value);
  else if(old===null||fitpClubLocationKey(old.city)!==fitpClubLocationKey(value.city)||fitpClubLocationKey(old.region)!==fitpClubLocationKey(value.region))index.set(key,null);
 }
 return name=>{const value=index.get(fitpClubLocationKey(name));return value?{...value}:null;};
}
// Exact normalized affiliation name only. Conflicting homonyms stay unknown.
let catalogueLookup;
export function fitpClubLocation(name){
 if(!name)return null;
 catalogueLookup??=createFitpClubLocationLookup(catalogue.clubs);
 return catalogueLookup(name);
}
