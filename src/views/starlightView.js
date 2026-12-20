import {heroRoleOf, enemyImagePath, CHAPTER_NAMES} from '../domain/heroCatalog.js';
import {track} from '../dom/analytics.js';

export function initStarlight(store,audio,navigate,refresh,toast) {
  const $=id=>document.getElementById(id);
  const dialog=$('starDialog');
  const text=(id,value)=>{if($(id).textContent!==value) $(id).textContent=value;};
  const f=()=>store.state.stars;
  let seen=false, undo=null, preview=null, lastState=null;
  const percent=(hp,max)=>Math.max(0,Number(hp*100n/max));
  const names=p=>p.filter(Boolean).map(x=>x.name);
  function draw(){
    const s=f(), b=store.battle;
    if(lastState!==store.state){lastState=store.state;undo=preview=null;}
    const patrol=s.minutes && !s.claimed ? s.minutes*3 : 0;
    const fever=s.turns?'피버 '+s.turns+'회':'별빛 '+s.charge+'/100';
    const shell=b.shell?.left?' · 강공까지 '+b.shell.left+'회':b.shell?.weak?' · 약점 '+b.shell.weak+'회':'';
    $('starGold').hidden=!s.golden;
    $('enemySprite').classList.toggle('shellCracked',!!b.shell?.weak);
    text('starHud',fever+shell+(s.golden?' · 황금 몬스터 등장':''));
    text('starPanel','✦ 별빛 기록 · 상자 '+s.boxes.length+(patrol?' · 순찰 +'+patrol:''));
    text('starMode',s.guard?'방어 우선':'공격 우선');
    text('starHold',s.hold?'보스까지 보존':'피버 즉시 발동');
    text('starPatrol',patrol?'첫 순찰 · 별가루 '+patrol+' 받기':s.claimed?'첫 순찰 완료':b.maxStageCleared>=10?'정규 순찰 진행 중':'첫 승리 후 1~30분 자리 비우기');
    $('starPatrol').disabled=!patrol;
    $('starBoxes').disabled=!s.boxes.length;
    text('starBoxes','상자 일괄 개봉 × '+s.boxes.length);
    text('starMotion',s.reduced?'연출 줄임':'기본 연출');
    $('starTriple').disabled=!(store.state.heroes['애쉬']?.level>=30);
    text('starTriple','애쉬 Lv.30 · '+(s.triple?'삼연참':'단일 강타'));
    text('starRegions','별조각 '+s.regions.length+'/3 · '+CHAPTER_NAMES.map((n,i)=>(s.regions.includes(i)?'★':'☆')+n).join('  '));
    $('starShadow').disabled=s.regions.length<3 || !store.hasFormedParty();
    text('starDiary',Object.values(s.journal).join('\n') || '첫 순찰과 보스 승리를 기록해요.');
    text('starHome',(s.lamp?'🏮 별자리 등불 · ':'')+(Object.values(s.journal).at(-1)||'첫 모험을 기다리는 중'));
    $('starRelay').disabled=store.state.tierProgress.easy.maxStageCleared<30;
    text('starReserve',store.state.tierProgress.easy.maxStageCleared<30?'쉬움 30단계에서 2군 준비':
      '2군 후보 · '+reserve().join(' · ')+' / 보유 '+Object.keys(store.state.heroes).length+'종');
    $('starUndo').hidden=!undo;
    const pity=store.state.pity;
    text('starOdds','다음 레전더리 '+Math.min(100,3+Math.max(0,pity-59)*5)+'% · 최대 '+(80-pity)+'회 이내 · 픽업 '+(store.state.pickupGuaranteed?'확정':'50%'));
  }
  function reserve(){
    return Object.keys(store.state.heroes).filter(n=>!names(store.state.party).includes(n))
      .sort((a,b)=>store.state.heroes[b].level-store.state.heroes[a].level).slice(0,5);
  }
  function feedback(result){
    const line=result.events.join(' · ');
    if(line){
      text('starEvent',line);
      if(line.includes('증기')) {
        const cut=$('starCut');
        (dialog.open?dialog:document.body).append(cut);
        if(!f().reduced) cut.animate([{opacity:0},{opacity:1,offset:.2},{opacity:1,offset:.8},{opacity:0}],seen?200:700);
        seen=true;
      }
    }
    const target=dialog.open?$('starEnemy'):$('enemySprite');
    if(!f().reduced && target?.offsetParent && (result.critical || line)){
      target.animate([{filter:'brightness(1.8)',transform:'translateX(3px)'},{filter:'brightness(1.8)',offset:.3},{filter:'none'}],200);
    }
    if(target?.offsetParent && !document.hidden) {
      if(line.includes('예고'))audio.combatSound('drum');
      else if(line.includes('파괴'))audio.combatSound('break');
      else if(result.damage>0n && !f().reduced)audio.combatSound('hit');
    }
    draw();
  }
  function show(){
    draw();
    if(!dialog.open)dialog.showModal();
  }
  function begin(mode){
    if(!store.beginDemo(mode,f().guard)){text('starMsg','다른 도전을 종료하고 편성부터 확인하세요.');return;}
    track('trial_start',{mode,guard:f().guard});
    $('starEnemy').src=mode==='shadow'?'assets/images/content/forest-guardian.png':enemyImagePath(10);
    $('starArena').hidden=false;
    $('starHP').value=100;
    dialog.scrollTop=0;
    text('starMsg',mode==='shadow'?'별을 삼킨 그림자':mode==='combo'?'개선판 · 증기 참격':'기존판 · 자동 궁극기');
    text('starCombat','전투 시작');
    text('starLog','');
  }
  function tick(){
    const b=store.demo;
    if(!b)return false;
    const result=store.stepDemo();
    feedback(result);
    const hp=percent(b.enemyHp,b.enemyMaxHp);
    $('starHP').value=hp;
    text('starCombat','적 '+hp+'% · 파티 '+percent(b.partyHp,b.partyMaxHp)+'% · '+Math.floor(b.elapsedMs/800)+'턴');
    if(b.shell?.left)text('starLog','강공까지 '+b.shell.left+'회');
    else if(result.events.length)text('starLog',result.events.join(' · '));
    if(result.end){
      text('starMsg',result.end+' · 다시 도전하거나 닫으세요.');
      track('trial_end',{mode:b.mode,result:result.end,turns:b.elapsedMs/800});
    }
    return true;
  }
  function suggest(){
    const party=structuredClone(store.state.party);
    const support=Object.keys(store.state.heroes).find(n=>heroRoleOf(n)==='지원');
    if(store.state.stars.retry && store.state.stars.lastLong) {
      text('starMsg','장기전 · 적의 저항과 공격 타입을 확인하고 성장 편성을 비교하세요.');
      const picks=store.autoFormGrowth(true);
      if(Array.isArray(picks))party.splice(0,party.length,...picks);
    } else if(!names(party).some(n=>heroRoleOf(n)==='지원') && support){
      const index=party.findIndex((x,i)=>!x && i>=2);
      party[index<0?4:index]={name:support,row:'back'};
      text('starMsg','회복 담당 추가 · '+support);
    } else {
      const picks=store.autoFormGrowth(true);
      if(!Array.isArray(picks)){text("starMsg","먼저 정령을 소환하세요.");return;}
      party.splice(0,party.length,...picks);
      text('starMsg',support?'성장과 역할을 고려한 편성':'지원 미보유 · 대여 전투로 회복 역할을 체험해 보세요.');
    }
    preview=party;
    text('starPreview',names(store.state.party).join(' · ')+' → '+names(party).join(' · '));
    $('starApply').hidden=false;
  }
  $('starToParty').onclick=()=>{
    $('resultsOverlay').classList.remove('open');
    navigate('spirits','party');
  };
  $('starPanel').onclick=$('starMenu').onclick=show;
  $('starDefeat').onclick=()=>{
    $('defeatOverlay').classList.remove('open');
    show();suggest();
  };
  dialog.onclose=()=>{store.stopDemo();$('starArena').hidden=true;preview=null;$('starApply').hidden=true;text('starPreview','');text('starMsg','');};
  dialog.onclick=e=>{
    const id=e.target.closest('button')?.id;
    if(!id)return;
    const s=f();
    if(id==='starClose')return dialog.close();
    if(id==='starRelay'){
      window.dispatchEvent(new CustomEvent('relay-preview',{detail:[...Array.from({length:5},(_,i)=>store.state.party[i]?.name||''),...reserve()]}));
      dialog.close();navigate('adventure','content');
      document.querySelector('[data-cx="relay"]')?.closest('details')?.setAttribute('open','');
      return;
    }
    if(id==='starClassic')return begin('classic');
    if(id==='starCombo')return begin('combo');
    if(id==='starShadow')return begin('shadow');
    if(id==='starMode'){s.guard=!s.guard;if(store.demo?.trialStars)store.demo.trialStars.guard=s.guard;}
    if(id==='starHold')s.hold=!s.hold;
    if(id==='starMotion')s.reduced=!s.reduced;
    if(id==='starTriple' && store.state.heroes['애쉬']?.level>=30)s.triple=!s.triple;
    if(id==='starSuggest')suggest();
    if((id==='starApply' && preview) || (id==='starUndo' && undo)){
      const next=id==='starApply'?preview:undo;
      undo=id==='starApply'?structuredClone(store.state.party):null;
      store.state.party=next;
      store.state.tutorial.completed=true;
      store.state.tutorial.step=2;
      store.recomputePartyStats();
      preview=null;$('starApply').hidden=true;
      text('starPreview','현재 편성 · '+names(next).join(' · '));
      refresh();
    }
    if(id==='starGrow'){dialog.close();navigate('spirits','growth');return;}
    if(id==='starPatrol'||id==='starBoxes'){
      const boxes=s.boxes.map(b=>(b.star?'★':'')+({30:'일반',60:'희귀',150:'찬란'}[b.amount]));
      const amount=store.claimStars(id==='starBoxes'?'boxes':'patrol');
      text('starLoot',amount?(id==='starBoxes'?boxes.join(' · '):'첫 순찰')+' · 별가루 +'+amount:'수령 불가');
      if(amount && !s.reduced)$('starLoot').animate([{opacity:0,transform:'scale(.85)'},{opacity:1,transform:'scale(1)'}],350);
      if(amount){audio.playSoft('epic');track('stars_claim',{id,amount});refresh();}
    }
    draw();
  };
  window.addEventListener('star-hit',e=>feedback(e.detail));
  draw();
  return {tick,draw};
}
