export const MATCH_TABLES=Object.freeze({
 matches:{keys:['id'],columns:['id','tournament_id','circuit','played_date','payload']},
 results:{keys:['id'],columns:['id','tournament_id','match_id','circuit','played_date','payload']},
 schedules:{keys:['id'],columns:['id','tournament_id','match_id','circuit','local_date','payload']},
 match_participants:{keys:['match_id','participant_key'],columns:['match_id','participant_key','source_player_id','display_name','normalized_name','nationality','team_index','is_winner','payload']}
});
export function matchTable(table){const d=MATCH_TABLES[table];if(!Object.hasOwn(MATCH_TABLES,table)||!d)throw Error('match_archive_table');return d;}
export function matchRowIdentity(table,row){return matchTable(table).keys.map(k=>{if(typeof row[k]!=='string'||!row[k])throw Error('match_archive_identity');return row[k]});}
export function matchDataRowText(table,row){
 const d=matchTable(table);matchRowIdentity(table,row);const ordered={};
 for(const field of d.columns){const value=row[field];if(value===undefined||!(value===null||typeof value==='string'||(typeof value==='number'&&Number.isFinite(value))))throw Error('match_archive_row');ordered[field]=value;}
 if(typeof row.payload!=='string')throw Error('match_archive_payload');JSON.parse(row.payload);
 const text=JSON.stringify({table,row:ordered});if(new TextEncoder().encode(text).length>64*1024*1024)throw Error('match_archive_row_too_large');return text;
}
