import {essenceBalance} from './titan-essence.js';
import {islandJourneyStatus} from './island-journey.js';
export function attachIslandJourneyHUD(){
  const card=document.createElement('aside');card.id='island-journey';card.hidden=true;card.setAttribute('aria-label','Island journey progress');
  card.innerHTML='<header><strong>ISLAND JOURNEY</strong><span id="journey-essence" title="Earn Essence by defeating regular Titans. Spend 3 in the pause menu."></span><span id="journey-total"></span></header><div class="journey-row"><h2></h2><span id="journey-count"></span><div class="journey-pips" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div></div><p class="journey-hint" role="status" aria-live="polite"></p><p class="journey-detail"></p>';
  const hud=document.getElementById('hud');hud.insertBefore(card,document.getElementById('impact-feed'));
  const essence=card.querySelector('#journey-essence'),total=card.querySelector('#journey-total'),title=card.querySelector('h2'),count=card.querySelector('#journey-count'),pips=[...card.querySelectorAll('.journey-pips i')],hint=card.querySelector('.journey-hint'),detail=card.querySelector('.journey-detail');
  const set=(elt,text)=>{if(elt.textContent!==text)elt.textContent=text;};
  return (session,actor,visible)=>{
    const view=visible&&!actor?.dead?islandJourneyStatus(session,actor):null;card.hidden=!view;if(!view)return;
    card.dataset.phase=view.phase;
    essence.hidden=!session?.journey;
    set(essence,'◆ '+essenceBalance(session?.journey)+' Essence');
    set(total,view.secured+' / '+view.total+' guardians');
    set(title,view.title);set(count,view.island===null?'':view.kills+' / '+view.required+' defeated');
    for(const [i,pip] of pips.entries()){pip.classList.toggle('complete',i<view.kills);pip.hidden=view.island===null;}
    set(hint,view.hint);set(detail,view.detail);
  };
}
