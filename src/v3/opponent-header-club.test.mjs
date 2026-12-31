import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
function view(){
 const club={textContent:'',hidden:true,innerHTML:'untouched'};
 const c=vm.createContext({opponentHistoryProjection:x=>x,$:id=>id==='opponentProfileClub'?club:null});
 const start=source.indexOf('function displayPlayerClub('),end=source.indexOf('function playerHasFitpMembership(',start);
 vm.runInContext(source.slice(start,end),c);
 const a=source.indexOf('function opponentFitpRankingText('),b=source.indexOf('function opponentHistoryKey(',a);vm.runInContext(source.slice(a,b),c);
 return{club,render:data=>c.renderOpponentHistory({tournaments:[],...data})};
}
test('opponent header shows the known FITP club without requiring a ranking or history',()=>{
 const x=view();x.render({historyPending:true,fitpMetadata:{club:'TENNIS CLUB LECCO A.S.D.'}});assert.equal(x.club.textContent,'Tennis Club Lecco');assert.equal(x.club.hidden,false);assert.equal(x.club.innerHTML,'untouched');
 assert.match(source,/<p id="opponentProfileClub" class="playerClub" hidden><\/p>/);
});
test('unknown or empty FITP club is hidden and never leaks from the previous opponent',()=>{
 const x=view();x.render({fitpMetadata:{club:'Tennis Club Lecco'}});
 for(const data of [{},{fitpMetadata:null},{fitpMetadata:{ranking:'3.2'}},{fitpMetadata:{club:' A.S.D. '}}]){x.render(data);assert.equal(x.club.hidden,true);assert.equal(x.club.textContent,'');}
});
test('club names are assigned as text instead of HTML',()=>{
 const x=view();x.render({fitpMetadata:{club:'<img src=x onerror=alert(1)>'}});assert.match(x.club.textContent,/<Img/i);assert.equal(x.club.innerHTML,'untouched');
});


test('club omits redundant city but adds city and uppercase region when absent',()=>{
 const x=view();
 x.render({fitpMetadata:{club:'Quanta Club',clubCity:'Milano',clubRegion:'Lombardia'}});assert.equal(x.club.textContent,'Quanta Club (Milano, LOMBARDIA)');
 x.render({fitpMetadata:{club:'Tennis Club Milano',clubCity:'Milano',clubRegion:'Lombardia'}});assert.equal(x.club.textContent,'Tennis Club Milano (LOMBARDIA)');
 x.render({fitpMetadata:{club:'Quanta Club',clubCity:'Milano'}});assert.equal(x.club.textContent,'Quanta Club (Milano)');
 x.render({fitpMetadata:{club:'Quanta Club',clubCity:'Milano',clubProvince:'MI',clubRegion:'Lombardia'}});assert.equal(x.club.textContent,'Quanta Club (Milano, MI, LOMBARDIA)');
 x.render({fitpMetadata:{club:'Tennis Romana',clubCity:'Roma',clubRegion:'Lazio'}});assert.equal(x.club.textContent,'Tennis Romana (Roma, LAZIO)');
 x.render({fitpMetadata:{club:'Tennis Club L’Aquila',clubCity:"L'Aquila",clubRegion:'Abruzzo'}});assert.equal(x.club.textContent,'Tennis Club L’Aquila (ABRUZZO)');
});


test('Quanta official saved affiliation displays brand and verified geography',()=>{
 const x=view();x.render({fitpMetadata:{club:"Quanta Club S.r.l. Societa' Sportiva",clubCity:'Milano',clubRegion:'Lombardia'}});assert.equal(x.club.textContent,'Quanta Club (Milano, LOMBARDIA)');
});
