// Canonical origin already used by the ITF junior ranking reader. The legacy
// public tournament URLs redirect here; this is a site migration, not a proxy.
export const OOP_ORIGIN='https://www.world.tennis';
export const OOP_API=OOP_ORIGIN+'/tennis/api/TournamentApi';
export function canonicalOopUrl(raw){
 const u=new URL(raw);
 if(u.protocol!=='https:'||!['www.world.tennis','www.itftennis.com'].includes(u.hostname)||u.username||u.password||u.hash)throw Error('itf_oop_untrusted_official_url');
 u.hostname='www.world.tennis';return u.href;
}
