// node tests/progression.mjs — v0.5.0 성장 확장 검증. 메모리 저장소만 사용한다.
import assert from 'node:assert/strict';
import GameStore from '../src/domain/GameStore.js';
import { ALL_HEROES } from '../src/domain/heroCatalog.js';
import {
  AWAKENINGS, BOARD_POINTS, BOARD_TRAITS, ENGRAVE_TOTAL, boardCostAt, mutationSegment, resonanceOf, traitPower
} from '../src/domain/progression.js';

const data = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => data.get(key) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k), clear: () => data.clear()
} });
let seed = 7;
Math.random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;

const hero = (level = 60, star = 5, extra = {}) => ({
  level, star, ownShards: 0, bond: 0, bondExp: 0, bondGiftsToday: 0, locked: false, favorite: false,
  weaponLevel: 0, weaponStar: 1, board: 0, boardTrait: null, boardMaster: null, ...extra
});
const PARTY = ['버블', '클로버', '애쉬', '더스크', '미스트'];
function make(names = PARTY, { tier = 'normal', stage = 11, ...heroOptions } = {}) {
  data.clear();
  const g = new GameStore();
  for (const name of names) g.state.heroes[name] = hero(60, 5, heroOptions);
  g.state.party = names.slice(0, 5).map((name, i) => ({ name, row: i < 2 ? 'front' : 'back' }));
  Object.keys(g.state.unlocked).forEach(key => { g.state.unlocked[key] = true; });
  g.state.account.level = 60;
  g.state.tierProgress.easy.maxStageCleared = 50;
  g.battle.maxStageCleared = 50;
  if (tier !== 'easy') g.setDifficultyTier(tier);
  g.recomputePartyStats();
  while (g.battle.stage < stage) killNow(g);
  return g;
}
function killNow(g) {
  g.battle.enemyHp = 1n; g.battle.partyHp = g.battle.partyMaxHp;
  let result;
  do { g.battle.partyHp = g.battle.partyMaxHp; result = g.performAutoAttack(); } while (!result.killed);
  return result.killResult;
}
const reload = g => { const next = new GameStore(); next.importSaveText(g.exportSaveText()); return next; };

// 데이터: 모든 역할에 별 20개와 특성 2개, 각성 10명은 실제 정령이다.
for (const role of new Set(ALL_HEROES.map(h => h.role))) {
  assert.equal(BOARD_POINTS[role].length, 20);
  assert.equal(BOARD_TRAITS[role].length, 2);
}
assert.equal(Object.keys(AWAKENINGS).length, 10);
for (const name of Object.keys(AWAKENINGS)) assert(ALL_HEROES.some(h => h.name === name), name);

// 별자리판
{
  const g = make();
  assert.equal(g.state.gems >= 10000000n, true, '테스트용 시작 보석 유지');
  const hpBefore = g.battle.partyMaxHp, powerBefore = g.heroPower('애쉬');
  Object.assign(g.state.materials, { starDew: 0, starPowder: 0 });
  assert.equal(g.lightBoardStar('없는정령').ok, false);
  assert(g.lightBoardStar('애쉬').ok, '첫 별은 무료');
  assert(g.battle.partyMaxHp > hpBefore && g.heroPower('애쉬') > powerBefore);
  assert.equal(g.lightBoardStar('버블').reason, 'starDew', '선물은 계정에 한 번');
  assert.equal(g.chooseBoardTrait('애쉬', 0).ok, false);
  const cost = boardCostAt(1);
  Object.assign(g.state.materials, cost);
  assert(g.lightBoardStar('애쉬').ok);
  assert.deepEqual([g.state.materials.starDew, g.state.materials.starPowder], [0, 0]);
  Object.assign(g.state.materials, { starDew: 1e9, starPowder: 1e9 });
  assert.deepEqual(g.bulkLightBoard('애쉬'), { ok: true, count: 18, board: 20 });
  assert.equal(g.lightBoardStar('애쉬').reason, 'maxed');
  g.state.memoryStars = 30;
  assert.equal(g.chooseBoardMaster('애쉬', 'both').ok, false, '10번째 특성부터');
  assert.equal(g.chooseBoardTrait('애쉬', 0).cost, 0);
  assert.equal(g.chooseBoardTrait('애쉬', 1).cost, 30);
  assert.equal(g.chooseBoardTrait('애쉬', 0).reason, 'memoryStars');
  assert(g.chooseBoardMaster('애쉬', 'boost').ok);
  assert.deepEqual(traitPower(g.state.heroes['애쉬']), [0, 1.5]);
  const loaded = reload(g);
  assert.deepEqual(loaded.state.heroes['애쉬'], g.state.heroes['애쉬']);
  g.state.heroes['애쉬'].board = 999; g.state.heroes['애쉬'].boardTrait = 'x';
  const fixed = reload(g).state.heroes['애쉬'];
  assert.deepEqual([fixed.board, fixed.boardTrait], [20, null]);
}
// 특성은 실제 전투 수치에 닿는다.
{
  const withTrait = (name, trait) => {
    const g = make(PARTY.includes(name) ? PARTY : [name, ...PARTY.slice(1)]);
    Object.assign(g.state.heroes[name], { board: 10, boardTrait: trait });
    g.recomputePartyStats(); killNow(g);
    return g;
  };
  assert(withTrait('버블', 0).battle.shieldBudget > withTrait('버블', null).battle.shieldBudget);
  assert.equal(withTrait('버블', 1).battle.traitGuard, 50);
  assert(withTrait('클로버', 1).battle.healBudget > withTrait('클로버', null).battle.healBudget);
  assert(withTrait('애쉬', 1).heroCombatStats('애쉬').hp > withTrait('애쉬', null).heroCombatStats('애쉬').hp);
}

// 별무리 공명
{
  const stars = (count, star) => Object.fromEntries(Array.from({ length: count }, (_, i) => [i, { star }]));
  assert.equal(resonanceOf(stars(4, 6)).percent, 0, '5종부터');
  assert.equal(resonanceOf(stars(5, 1)).percent, 1);
  assert.equal(resonanceOf(stars(20, 4)).percent, 20);
  assert.equal(resonanceOf(stars(30, 6)).percent, 30);
  assert.equal(resonanceOf(stars(30, 6)).next, null);
  const g = make();
  assert.equal(g.claimResonance(40).ok, false);
  const bond = g.state.starBond;
  assert.equal(g.claimResonance(20).starBond, 100);
  assert.equal(g.claimResonance(20).ok, false, '중복 수령 불가');
  assert.equal(g.state.starBond, bond + 100);
  assert.equal(reload(g).claimResonance(20).ok, false);
}

// 변이 별길
{
  assert.equal(mutationSegment('easy', 11), null);
  assert.equal(mutationSegment('normal', 5), null);
  assert.equal(mutationSegment('hard', 1).key, 'hard-0');
  const g = make();
  assert(g.mutationUnlocked());
  assert.deepEqual(g.mutationStatus().options.map(o => o.id), ['iron', 'spring']);
  assert.equal(g.chooseMutation('veil').reason, 'invalid');
  killNow(g);
  g.recomputePartyStats();
  const partyHp = g.battle.partyMaxHp;
  assert.equal(g.chooseMutation('iron').stage, 11, '구간 첫 단계부터');
  assert.deepEqual(g.battle.resist, { phys: 600, mag: 1200 });
  assert.equal(g.battle.partyMaxHp, partyHp);
  assert.equal(g.chooseMutation('iron').reason, 'same');
  assert.equal(reload(g).activeMutation(), 'iron');
  const party = structuredClone(g.state.party);
  assert(g.recommendMutationParty());
  assert.deepEqual(g.state.party, party, '추천은 편성을 바꾸지 않는다');
  let last;
  while (g.battle.stage < 20) killNow(g);
  last = killNow(g);
  assert.equal(last.engraved, 'iron');
  assert.equal(g.mutationStatus().active, null, '다음 구간은 맑은 별길');
  assert.equal(g.mutationStatus().engravedCount, 1);
  g.chooseMutation('veil'); g.chooseMutation(null);
  assert.equal(g.battle.resist, null);
  g.state.mutations.engraved.push('normal-9:iron', 'bad');
  g.state.mutations.choice['normal-1'] = 'veil';
  const clean = reload(g).state.mutations;
  assert.deepEqual(clean.engraved, ['normal-1:iron']);
  assert.equal(clean.choice['normal-1'], undefined);
  assert(ENGRAVE_TOTAL > 0);

  // 메마른 별은 회복을 막고, 탑에는 변이가 번지지 않는다.
  const dry = make(PARTY, { stage: 31 });
  assert(dry.chooseMutation('drought').ok);
  assert.equal(dry.battle.healBudget, 0n);
  assert(dry.startTowerBattle().ok);
  assert(!dry.subBattle.resist);
}

// 보상: 첫 클리어 보석은 난이도마다 한 번, 별이슬은 매번
{
  const g = make(PARTY, { stage: 5 });
  const dew = g.state.materials.starDew;
  assert.equal(killNow(g).gems, 100);
  assert(g.state.materials.starDew > dew);
  g.battle.stage = 5;
  assert.equal(killNow(g).gems, 0);
}

// 전용 무기 각성
{
  const weapon = names => { const g = make(names, { weaponStar: 5 }); g.state.tower.floor = 11; g.recomputePartyStats(); return g; };
  const g = weapon(PARTY);
  assert(g.weaponInfoFor('클로버').awakened && g.weaponInfoFor('애쉬').cooldownCut);
  assert.equal(g.weaponInfoFor('애쉬').awakened, false);
  g.state.tower.floor = 10;
  assert.equal(g.weaponInfoFor('클로버').awakened, false, '탑 10층 클리어 전');
  const cooldownAfter = floor => {
    const s = weapon(PARTY); s.state.tower.floor = floor;
    s.battle.enemyHp = s.battle.enemyMaxHp = 10n ** 30n;
    s.battle.ultimateCooldowns[2] = 0;
    assert(s.fireUltimateForSlot(2).ok);
    return s.battle.ultimateCooldowns[2];
  };
  assert.equal(cooldownAfter(10) - cooldownAfter(11), 10);
  // 각성 10명 모두 전투를 오류 없이 진행한다.
  for (const name of Object.keys(AWAKENINGS)) {
    const s = weapon([...new Set([name, ...PARTY])].slice(0, 5));
    s.battle.enemyHp = s.battle.enemyMaxHp = 10n ** 30n;
    for (let i = 0; i < 200; i++) { s.battle.partyHp = s.battle.partyMaxHp / 2n; s.performAutoAttack(); }
    assert(s.battle.ultimateCooldowns.every(Number.isFinite), name);
  }
}

// 6성 합치기: 조각 13개와 전용 조각 1개. 예전에 깨진 조각 수는 0으로 복구된다.
{
  const g = make();
  g.state.heroes['미스트'].ownShards = 1;
  g.state.shardPool.common = 12;
  assert.equal(g.mergeHeroNamed('미스트').shortfall, 1);
  g.state.shardPool.common = 20;
  assert.equal(g.bulkMergeHero('미스트').costs.shards, 13);
  assert.equal(g.state.heroes['미스트'].star, 6);
  assert.equal(g.state.shardPool.common, 7);
  g.state.shardPool.common = NaN;
  assert.equal(reload(g).state.shardPool.common, 0);
}

// v6 저장 이관: 단계 기록은 그대로, 적 체력만 새 곡선으로 바뀐다.
{
  const g = make(PARTY, { stage: 18 });
  const expected = g.battle.enemyMaxHp;
  const old = JSON.parse(g.exportSaveText());
  old.version = 6;
  old.state.tierProgress.normal.enemyMaxHp = JSON.parse(JSON.stringify(old.state.tierProgress.normal.enemyMaxHp).replace(/\d+/, '999999999999999'));
  for (const h of Object.values(old.state.heroes)) { delete h.board; delete h.boardTrait; delete h.boardMaster; }
  delete old.state.mutations; delete old.state.claimedResonance;
  old.state.missions.daily.summonOnce = { progress: 1, target: 1, claimed: false };
  delete old.state.missions.daily.powderSpend;
  data.clear();
  const next = new GameStore();
  assert(next.importSaveText(JSON.stringify(old)) !== false);
  assert.equal(next.battle.stage, 18);
  assert.equal(next.state.tierProgress.normal.maxStageCleared, 17);
  // 단계를 걸어 올라온 값과는 BigInt 절사만큼만 다르다.
  const gap = next.battle.enemyMaxHp - expected;
  assert((gap < 0n ? -gap : gap) * 10000n < expected);
  assert.equal(next.battle.enemyHp, next.battle.enemyMaxHp);
  assert.equal(next.state.heroes['애쉬'].board, 0);
  assert.deepEqual(next.state.mutations, { choice: {}, engraved: [] });
  assert.equal(next.state.missions.daily.summonOnce, undefined);
  assert.equal(next.state.missions.daily.powderSpend.target, 1000);
  assert.equal(next.state.gems, g.state.gems);
}
console.log('Progression checks passed');
