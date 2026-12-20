// node tests/starlight.mjs — in-memory storage only
import assert from 'node:assert/strict';
import GameStore from '../src/domain/GameStore.js';
import {runContentTests} from './content.test.js';
import {victory,hunt,starlight,startAction,breakShell} from '../src/domain/starlight.js';
const data=new Map();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:key=>data.get(key)??null,setItem:(k,v)=>data.set(k,v),
  removeItem:k=>data.delete(k),clear:()=>data.clear()
}});
const baseline=await runContentTests();
console.log('Existing checks:',baseline.assertions);
let seed=42;
Math.random=()=> (seed=(1664525*seed+1013904223)>>>0)/4294967296;
const g=new GameStore();
assert.equal(g.state.gems,10000000n);
const before=structuredClone({state:g.state,battle:g.battle});
for(const mode of ['classic','combo']){
  assert(g.beginDemo(mode));
  const events=[];
  while(g.demo)events.push(...g.stepDemo().events);
  assert.equal(events.includes('강공 예고'),mode==='combo');
  if(mode==='combo')assert(events.some(t=>t.includes('증기 참격')));
  assert.deepEqual({state:g.state,battle:g.battle},before);
}
assert(!g.beginDemo('shadow'));
const state={stars:starlight(),content:{}};
const f=state.stars;
for(let i=0;i<19;i++)victory(state,1,()=>.99);
assert.equal(f.golden,0);
victory(state,1,()=>.99);
assert.equal(f.golden,1);
const now=Date.now();
hunt(f,now,()=>.01);
for(const stage of [11,21,31]){
  victory(state,stage,()=>0);hunt(f,now,()=>.99);
}
assert.deepEqual(f.regions,[0,1,2,3]);
assert.deepEqual(f.boxes.map(b=>b.amount),[30,150,150]);
f.golden=41;hunt(f,now+86400000,()=>.8);
assert.equal(f.boxes.at(-1).amount,60);
f.hold=true;
const b={stage:3,enemyHp:60n,enemyMaxHp:100n};
assert(!startAction(f,b,[]).burst);
assert.equal(f.charge,100);
b.stage=10;
startAction(f,b,[]);
assert.equal(f.turns,8);
assert(startAction(f,b,[]).burst);
b.enemyHp=48n;
assert(breakShell(b,false));
assert(!breakShell(b,false));
g.state.stars=f;
assert.equal(g.claimStars('boxes'),390);
assert.equal(new GameStore().claimStars('boxes'),0);
g.battle.maxStageCleared=1;
g.state.idle.startedAt=g.state.idle.maxSeenAt=now-60*60000;
g.prepareIdleReward(now);
assert.equal(f.minutes,30);
assert.equal(g.claimStars('patrol'),90);
assert.equal(new GameStore().claimStars('patrol'),0);
const legacy=JSON.parse(g.exportSaveText());
delete legacy.state.stars;
g.importSaveText(JSON.stringify(legacy));
assert.deepEqual(g.state.stars,starlight());
g.pull(10);g.autoFormGrowth();
g.state.stars.charge=100;
for(let n=7;n>=0;n--){
  g.performAutoAttack();
  assert.equal(g.state.stars.turns,n);
}
g.state.stars.regions=[0,1,2];
assert(g.beginDemo('shadow'));
g.demo.enemyHp=1n;
g.stepDemo();
assert(g.state.stars.lamp);
console.log('Starlight checks passed');

// Smoke-test the view against the actual element IDs without touching a browser profile.
const {readFileSync}=await import('node:fs');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const nodes=new Map([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,{
  id,classList:{toggle(){}},animate(){},append(){},showModal(){this.open=true;},close(){this.open=false;this.onclose();}
}]));
globalThis.document={getElementById:id=>nodes.get(id)};
globalThis.window={addEventListener(){}};
const {initStarlight}=await import('../src/views/starlightView.js');
const view=initStarlight(g,{},()=>{},()=>{});
const dialog=nodes.get('starDialog');
nodes.get('starMenu').onclick();
const click=id=>dialog.onclick({target:{closest:()=>nodes.get(id)}});
click('starCombo');
assert(g.demo);
while(view.tick()){}
assert.match(nodes.get('starMsg').textContent,/승리/);
const initial=structuredClone(g.state.party);
click('starSuggest');
assert.deepEqual(g.state.party,initial);
click('starApply');click('starUndo');
assert.deepEqual(g.state.party,initial);
click('starClose');
assert(!dialog.open);
console.log('View smoke checks passed');
