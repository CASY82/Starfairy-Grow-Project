// 별의 길 전용. 시간 대신 파티 행동 횟수로 진행한다.
export function starlight(raw = {}) {
  const s = { charge:0, turns:0, hits:0, hold:false, guard:true, reduced:false,
    misses:0, golden:0, regions:[], boxes:[], day:0, count:0, lamp:false,
    minutes:0, claimed:false, triple:false, journal:{}, ...raw };
  s.regions = [...new Set(Array.isArray(s.regions) ? s.regions.filter(n => Number.isInteger(n) && n>=0 && n<5) : [])];
  s.boxes = Array.isArray(s.boxes) ? s.boxes.filter(b => [30,60,150].includes(b?.amount)) : [];
  s.journal = {...s.journal};
  for (const key of ['charge','turns','hits','misses','golden','day','count','minutes'])
    if (!Number.isSafeInteger(s[key]) || s[key]<0) s[key]=0;
  s.minutes=Math.min(30,s.minutes);
  return s;
}

export function record(s, key, text) {
  s.stars.journal[key] ??= (s.content.representative || '별지기')+'의 기록 · '+text;
}

export function victory(s, stage, random=Math.random, now=Date.now()) {
  const f=s.stars;
  if (stage%5===0) { record(s,'boss',stage+'단계 보스 첫 승리'); return; }
  if (!f.turns) f.charge=Math.min(100,f.charge+20);
  if (++f.misses<20 && random()>=.05) return;
  f.misses=0;
  f.golden=stage;
}

export function hunt(f, now=Date.now(), random=Math.random) {
  const region=Math.floor((f.golden-1)/10);
  f.golden=0;
  if (!f.regions.includes(region)) f.regions.push(region);
  const day=Math.floor((now+9*3600000)/86400000);
  if(day>f.day){f.day=day;f.count=0;}
  if(f.count>=3) return '황금 몬스터 · 지역 기록';
  const roll=random();
  f.boxes.push({amount:roll<.75?30:roll<.95?60:150,star:!!f.turns});
  f.count++;
  return '황금 몬스터 처치 · 상자 획득';
}

export function startAction(f,b,party) {
  const a=party.findIndex(x=>x?.name==='애쉬'), g=party.findIndex(x=>x?.name==='버블');
  if(f.charge>=100 && (!f.hold || b.stage%5===0)){
    f.turns=8; f.hits=0; f.charge=0;
  }
  if(b.stage===10 && !b.shell && b.enemyHp*5n<=b.enemyMaxHp*3n)
    b.shell={left:3,hp:b.enemyHp,weak:0};
  const shell=b.shell;
  const ready=a>=0 && g>=0 && b.ultimateCooldowns[a]<=0 && b.ultimateCooldowns[g]<=0;
  return {a,g,shell,ready,burst:!!f.turns && ++f.hits%2===0};
}

export function breakShell(b, counter) {
  const c=b.shell;
  if(!c || c.broken || c.left<=0) return false;
  if(!counter && (c.hp-b.enemyHp)*100n<b.enemyMaxHp*12n) return false;
  c.weak=3; c.broken=true; c.left=0;
  return true;
}
