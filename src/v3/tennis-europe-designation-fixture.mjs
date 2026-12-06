export const id='23AE0F0E-0063-44C6-BB79-0A2DAB4197C3';
export const base=`https://te.tournamentsoftware.com/tournament/${id}/matches`;
export const tournament={competitionId:id,tournamentName:'Test',startDate:'2026-01-01',endDate:'2026-01-08'};
const player=(id,name)=>`<a data-player-id="${id}" data-nationality-id="ITA"><span class="nav-link__value">${name}</span></a>`;
export function card(draw,event,first='Mario Rossi [Q] [3]',second='Luigi Bianchi',doubles=false){
 return `<div class="match match--list"><a href="/sport/draw.aspx?id=${id}&amp;draw=${draw}"><span class="nav-link__value">${event}</span></a><span title="Round 1" class="nav-link"></span><div class="match__row-wrapper"><div class="match__row">${player('7',first)}${doubles?player('8','Andrea Verdi'):''}</div><div class="match__row">${player('9',second)}${doubles?player('10','Marco Neri'):''}</div></div><div class="match__footer"></div></div>`;
}
export const listing=dates=>dates.map(d=>`<a class="js-date-selection-tab" data-value="${d}">Day</a>`).join('');
export function network(overrides={}){
 const calls=[],pages={
  [base]:listing(['20260101','20260102','20260103']),
  [base+'/20260101']:card(2,'BS14 - Boys Singles 14 Qualifying','Mario Rossi [3]'),
  [base+'/20260102']:card(1,'BS14 - Boys Singles 14 Main Draw','Mario Rossi [Q]'),
  [base+'/20260103']:card(3,'BD14 - Boys Doubles 14 Main Draw','Mario Rossi [2]','Luigi Bianchi',true),...overrides
 };
 return {calls,get:async url=>{calls.push(url);if(!(url in pages))throw Error('Non-OOP or unexpected URL '+url);if(pages[url] instanceof Error)throw pages[url];return pages[url];}};
}
