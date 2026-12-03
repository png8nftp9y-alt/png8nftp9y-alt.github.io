// Shared DOM regressions: run in Chromium/WebKit and locally with a DOM implementation.
export function stableMatchDomCases(document, update, bind, counters) {
  const passed=[];
  const check=(condition,message)=>{if(!condition)throw Error(message);};
  const stage=document.createElement('main');document.body.append(stage);
  const flag=code=>`<img class="countryFlag" src="flags/${code}.svg" alt="${code}" loading="eager">`;
  const row=(id,score='0-0',code='it')=>`<article class="agendaItem" data-stable-match="${id}"><span class="opponent">${id}${flag(code)}</span><strong>${score}</strong><button data-match-analysis="${id}">Analisi</button></article>`;
  const reset=markup=>{stage.innerHTML=markup;};
  try {
    reset(row('a')+row('b'));
    const first=stage.querySelector('img');
    check(update(stage,row('a')+row('b'))===false,'Identical multi-root markup must not mutate');
    check(first===stage.querySelector('img'),'No-op changed flag identity');passed.push('unchanged multi-root DOM');
    const ancestor=first.parentNode,oldRow=stage.firstChild,button=stage.querySelector('button');let clicks=0;
    button.onclick=()=>clicks++;
    const Observer=document.defaultView.MutationObserver,observer=Observer?new Observer(()=>{}):null;
    observer?.observe(stage,{subtree:true,childList:true,attributes:true});
    for(let i=1;i<=20;i++)update(stage,row('a',`${i}-0`)+row('b'));
    check(first===stage.querySelector('img')&&first.parentNode===ancestor&&oldRow===stage.firstChild&&first.isConnected,'Score refresh detached or recreated the flag or its row');
    if(observer){
      const records=observer.takeRecords();observer.disconnect();
      check(!records.some(record=>record.type==='attributes'&&record.target.matches?.('img.countryFlag')||[...record.addedNodes,...record.removedNodes].some(node=>node.matches?.('img.countryFlag')||node.querySelector?.('img.countryFlag'))),'Score update removed, reinserted or changed a flag');
    }
    button.click();check(clicks===1,'Existing analysis handler was lost');
    check(stage.querySelector('strong').textContent==='20-0','Score did not update');passed.push('20 score updates preserve images, rows and handlers');
    update(stage,row('new')+row('a','20-0')+row('b'));
    check(stage.querySelector('[data-stable-match="a"] img')===first,'Insertion replaced an existing keyed flag');passed.push('new match insertion');
    update(stage,row('b')+row('a','20-0')+row('new'));
    check(stage.querySelector('[data-stable-match="a"] img')===first,'Reorder replaced the existing flag');passed.push('match reordering');
    update(stage,row('a','20-0'));
    check(stage.children.length===1&&stage.firstChild===oldRow,'Stale matches remain or retained row was replaced');passed.push('removed match cleanup');
    update(stage,row('a','20-0','fr'));
    check(stage.querySelector('img').getAttribute('src')==='flags/fr.svg'&&stage.querySelector('img')!==first,'Changed nationality retained an incorrect flag');passed.push('real nationality changes');
    reset('<section class="profileTournament" data-profile-tournament="t"><div class="profileTournamentMatches">'+row('a')+'</div></section>');
    const profileFlag=stage.querySelector('img'),tournament=stage.firstChild;
    update(stage,'<section class="profileTournament" data-profile-tournament="t"><div class="profileTournamentMatches">'+row('a','6-4')+row('b')+'</div></section>');
    check(profileFlag===stage.querySelector('img')&&stage.firstChild===tournament,'Player profile refresh replaced an existing flag');passed.push('profile tournament updates');
    reset('<svg viewBox="0 0 24 24"><path d="M0 0" /></svg>');
    const svg=stage.firstChild;update(stage,'<svg viewBox="0 0 24 24"><path d="M1 1" /></svg>');
    check(stage.firstChild===svg&&stage.querySelector('path').getAttribute('d')==='M1 1','Analysis SVG update failed');passed.push('analysis SVG attributes');
    reset('<a data-open-current-opponent="op1" data-opponent-name="Player" data-opponent-event="singles">Player</a>');
    for(let i=0;i<20;i++)bind(stage);
    const link=stage.firstChild;link.dispatchEvent(new document.defaultView.Event('pointerenter'));link.click();
    check(counters.preloads===1&&counters.opens===1,'Refresh accumulated opponent handlers');passed.push('single participant navigation/preload binding');
    return passed;
  } finally {stage.remove();}
}
