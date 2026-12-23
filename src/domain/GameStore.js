import { starlight, victory, hunt, startAction, breakShell, record } from './starlight.js';
// 게임 진행 상태 + 규칙 전체(가챠/전투/정령 성장/파티 편성/마을/던전/미션/저장)를 캡슐화한 도메인 모델.
// unimplemented-features-design-spec.md §01~11을 이식했다. 기존 검증된 수치(가챠 확률·천장·
// 성급 배율·합치기 비용·재화 강화 상한)는 절대 바꾸지 않는다.
import {
  POOL, RARITY_BUDGET, ROLE_FRONT_PRIORITY, CHAPTER_ELEMENT,
  heroRarityOf, heroRoleOf, heroElementOf, chapterOfStage, HERO_ULTIMATE_SPEC
} from './heroCatalog.js';
import { roleCompletionMultiplier, heroElementMultiplier } from './combatFormulas.js';
import {
  DIFFICULTY_TIERS, BOARD_UNLOCK_STAGE, BOARD_MAX, BOARD_TRAIT_RESET_COST, boardMultiplier, boardCostAt, traitPower,
  resonanceOf, RESONANCE_REWARDS, MUTATIONS, MUTATION_GAIN_PERCENT, ENGRAVE_GEMS, mutationSegment, normalizeMutations,
  AWAKENINGS, AWAKEN_TOWER_FLOOR, AWAKEN_COOLDOWN_CUT
} from './progression.js';

import { RELICS, relicEffects, LESSONS, LOAN_HEROES, EPISODES, DISCOVERIES, WEEKLY_RULES, lessonSatisfied, newContentState, normalizeContentState } from './contentCatalog.js';

const SAVE_VERSION = 7;
const SAVE_KEY = 'starlight-spirit-product-v1';

export const DAILY_MISSION_REWARD_LABEL = Object.freeze({
  stageClears: '🪙 골드 200,000 · 계정 EXP 50 · 💎 보석 60',
  heroLevelUp: '🪙 골드 200,000 · 계정 EXP 50 · 💎 보석 60 · ✨ 별가루 30',
  powderSpend: '🪙 골드 200,000 · 계정 EXP 50 · 💎 보석 60'
});
export const WEEKLY_MISSION_REWARD_LABEL = '🤝 별의 인연 50 · 💎 보석 100 · 계정 EXP 100';

const MERGE_COSTS = [0, 1, 2, 3, 5, 8, 13]; // 색인 = 합친 뒤의 성급
const STAR_MULTIPLIERS = [0, 1, 2, 4, 10, 35, 170]; // Number[] — recomputePartyStats()의 float 누산
  // 단계에서만 쓰이므로(최종에 BigInt(Math.round(...))) 타입 변경 없음.
// 레전더리 전용 궁극기 배율. 설계 표기는 소수(1, 1, 1, 1.5, 2, 3)지만 BigInt 곱셈에는 분수를 쓸 수
// 없으므로(기존 ×3.5 → 35n/10n 패턴과 동일하게) 10배 정수 테이블로 구현한다.
const LEGENDARY_ULTIMATE_BONUS = { 1: 1, 2: 1, 3: 1, 4: 1.5, 5: 2, 6: 3 }; // 설계 문서 표기용, 코드에서 직접 참조하지 않음
const LEGENDARY_ULTIMATE_BONUS_TENTHS = { 1: 10, 2: 10, 3: 10, 4: 15, 5: 20, 6: 30 }; // 실제 구현에 쓰는 BigInt-safe 테이블
const DIFFICULTY_ORDER = ['easy', 'normal', 'hard']; // 순차 해금 순서
const WEAPON_STAR_MUL = [0, 1.0, 1.1, 1.22, 1.36, 1.52];
const WEAPON_CAP = { normal: 0.18, elite: 0.12, boss: 0.08 };
const BLUEPRINT_COST = { 2: 1, 3: 1, 4: 2, 5: 3 };
// §05-5: 기존 데모 초기 파티(레전더리 3인+일반 2인, Lv1★1)로 역산해 이전 체감 전투력과 이어지게 맞춘 튜닝값.
const PARTY_ATTACK_BASE = 2044.03;
const PARTY_HP_BASE = 4175.37;
const LEVEL_BAND = [0.55, 0.62, 0.70, 0.79, 0.89, 1.00];
const ROLE_STAT_WEIGHTS = {
  수호: { atk: 0.55, hp: 1.60, damage: 'phys' }, 전사: { atk: 1.05, hp: 1.30, damage: 'phys' },
  사수: { atk: 1.45, hp: 0.65, damage: 'phys' }, 술사: { atk: 1.45, hp: 0.60, damage: 'mag' },
  지원: { atk: 0.50, hp: 0.85, damage: 'mag' }
};
const ENEMY_RESIST = [{ phys: 1050, mag: 950 }, { phys: 1100, mag: 900 }, { phys: 900, mag: 1100 }, { phys: 850, mag: 1150 }, { phys: 1150, mag: 850 }];
const HEAL_BUDGET_PER_SUPPORT = 300, SHIELD_BUDGET_PER_GUARDIAN = 180, SUPPORT_TICK_HEAL = 30, GUARDIAN_EHP_ESTIMATE = 70;
const levelBandMul = level => LEVEL_BAND[Math.min(5, Math.floor((level - 1) / 10))];

const BUILDING_BASE = {
  observatory: { wood: 100, stone: 60, starIron: 0 },
  lumbermill: { wood: 90, stone: 50, starIron: 0 },
  quarry: { wood: 90, stone: 50, starIron: 0 },
  forge: { wood: 110, stone: 70, starIron: 15 },
  hall: { wood: 100, stone: 60, starIron: 0 },
  camp: { wood: 120, stone: 80, starIron: 0 }
};

const DEX_MILESTONES = {
  5: { starBond: 100 },
  10: { starBond: 200, gold: 5000000n },
  15: { starBond: 300 },
  20: { starBond: 1000, memoryStars: 50 },
  25: { starBond: 500, memoryStars: 25 },
  30: { starBond: 1000, memoryStars: 50 }
};

const LABYRINTH_BUFFS = RELICS;

const EMPTY_PARTY = [null, null, null, null, null];
const SLOT_DEFAULT_ROW = ['front', 'front', 'back', 'back', 'back']; // 인덱스 0~4 → 기본 전/후열

function uniquePartySlots(rawParty, heroes = {}) {
  const seen = new Set();
  return Array.from({ length: 5 }, (_, index) => {
    const slot = Array.isArray(rawParty) ? rawParty[index] : null;
    const name = slot?.name;
    if (!name || !(name in heroes) || seen.has(name)) return null;
    seen.add(name);
    return { name, row: slot.row === 'front' || slot.row === 'back' ? slot.row : SLOT_DEFAULT_ROW[index] };
  });
}

function localDateKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function localWeekKey(d = new Date()) {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (date.getDay() + 6) % 7; // 0=월요일
  date.setDate(date.getDate() - dow);
  return localDateKey(date);
}
function localMonthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function requiredExp(level) {
  if (level <= 20) return 80 * Math.pow(1.09, level - 1);
  if (level <= 40) return 80 * Math.pow(1.09, 19) * Math.pow(1.06, level - 21);
  if (level <= 60) return 80 * Math.pow(1.09, 19) * Math.pow(1.06, 19) * Math.pow(1.04, level - 41);
  return requiredExp(60) * (level - 59); // 60 초과 구간: 무한 성장(v0.5.0 완화)
}

function createHeroRecord() {
  return { level: 1, star: 1, ownShards: 0, bond: 0, bondExp: 0, bondGiftsToday: 0, locked: false, favorite: false, weaponLevel: 0, weaponStar: 1, board: 0, boardTrait: null, boardMaster: null };
}

function defaultDailyMissions() {
  return {
    stageClears: { progress: 0, target: 5, claimed: false },
    heroLevelUp: { progress: 0, target: 1, claimed: false },
    powderSpend: { progress: 0, target: 1000, claimed: false }
  };
}
function defaultWeeklyMissions() {
  return {
    stageClears: { progress: 0, target: 100, claimed: false },
    heroLevelUps: { progress: 0, target: 10, claimed: false },
    merges: { progress: 0, target: 5, claimed: false },
    bountyWins: { progress: 0, target: 5, claimed: false },
    towerFloors: { progress: 0, target: 5, claimed: false },
    labyrinthRuns: { progress: 0, target: 1, claimed: false }
  };
}

// 파티 5슬롯이 순서대로 돌아가며 궁극기를 쏘는 개인 쿨타임. 한 슬롯의 주기는
// ULTIMATE_COOLDOWN_TICKS이고, 슬롯별 시작값을 1/5씩 어긋나게 둬서 항상 누군가의 궁극기가
// 골고루 돌아가며 준비되게 한다(전부 동시에 차서 한꺼번에 쏘지 않도록).
const ULTIMATE_COOLDOWN_TICKS = 65;
const ULTIMATE_MANUAL_GRACE_TICKS = 10;
const MINUTE_MS = 60000;
const DAY_MS = 86400000;
export const DISPATCH_TYPES = Object.freeze({
  powder: { label: '별가루 채집', hours: 2, condition: 'roles' },
  supply: { label: '마을 보급', hours: 4, condition: 'forest-guardian' },
  bond: { label: '인연 답사', hours: 8, condition: 'elements' },
  forge: { label: '대장간 심부름', hours: 8, condition: 'fighter-ranger' }
});

// stage 1의 enemyHp/reward/upgradeCost는 #nextEnemy()의 검증된 성장 공식을 그대로 stage 18
// 기준값(원본 프로토타입에서 가져온 데모용 시작 지점)에서 역산해 구한 값이다 — 곡선 자체를
// 새로 만든 게 아니라 같은 곡선의 다른 지점을 쓰는 것뿐이다.
const INITIAL_BATTLE = {
  stage: 1,
  attack: 120000n,
  attackLevel: 1,
  enemyHp: 2879033n,
  enemyMaxHp: 2879033n,
  reward: 2787773n,
  upgradeCost: 93000000n,
  partyIndex: 0,
  partyMaxHp: 120000n,
  partyHp: 120000n,
  elapsedMs: 0,
  maxStageCleared: 0,
  consecutiveLosses: 0,
  // 슬롯 0~4의 궁극기 준비까지 남은 틱. 0 이하면 준비 완료, 음수는 수동 모드에서 대기 중인
  // 유예 틱(-ULTIMATE_MANUAL_GRACE_TICKS에 닿으면 자동으로 발동).
  ultimateCooldowns: [65, 52, 39, 26, 13],
  slotShares: [200, 200, 200, 200, 200], atkFactor: 1000, ehpFactor: 1000,
  healBudget: 0n, shieldBudget: 0n, shield: 0n, hot: null, dot: null,
  buffTicks: 0, buffPct: 0, weakenTicks: 0, weakenPct: 0, reflectPct: 0
};

function cloneInitialState() {
  return {
    content: newContentState(),
    stars: starlight(),
    gems: 10000000n, // 테스트 빌드용: 소환을 넉넉히 테스트할 수 있게 높게 잡음
    gold: 3000000n,
    pity: 0,
    pickupGuaranteed: false,
    materials: { wood: 120, stone: 80, starDew: 45, starIron: 60, starPowder: 0 },
    starBond: 0,
    memoryStars: 0,
    weaponBlueprint: 0,
    bondGifts: 5,
    account: { level: 1, exp: 0, nickname: '별지기', profileIcon: null },
    heroes: {}, // 변경: 스타터 5인 삭제
    shardPool: { legendary: 0, epic: 0, rare: 0, magic: 0, common: 0 },
    clearedStages: [],
    claimedDexMilestones: [],
    party: [...EMPTY_PARTY], // 변경: DEFAULT_PARTY.map(...) → 5슬롯 전부 null
    partyPresets: [null, null, null],
    tutorial: { completed: false, step: 1 }, // 신규(§3-4)
    battleSpeed: 1,
    ultimateMode: 'auto',
    buildings: { observatory: 1, lumbermill: 1, quarry: 1, forge: 1, hall: 1, camp: 1 },
    buildingQueue: null,
    dungeons: {
      expedition: { usesToday: 2, selected: 'wood' },
      sanctuary: { usesWeek: 3 },
      armory: { usesWeek: 3 }
    },
    unlocked: { ultimate: false, speed2x: false, bounty: false, tower: false, labyrinth: false, normalTier: false, hardTier: false, speed3x: false },
    difficultyTier: 'easy',
    tierProgress: {
      easy:   { stage: 1, enemyMaxHp: null, reward: null, maxStageCleared: 0 },
      normal: { stage: 1, enemyMaxHp: null, reward: null, maxStageCleared: 0 },
      hard:   { stage: 1, enemyMaxHp: null, reward: null, maxStageCleared: 0 }
    },
    bounty: { gold: { usesToday: 2 }, exp: { usesToday: 2 }, starIron: { usesToday: 2 } },
    tower: { floor: 1, weeklyClaimedFloor: 0 },
    labyrinth: { active: false, room: 0, buffs: [], weeklyDone: false },
    missions: { daily: defaultDailyMissions(), weekly: defaultWeeklyMissions() },
    attendance: { month: null, days: [] },
    seasonTrack: { cycleStart: null, claimedTier: 0 },
    monthlyEventClaimed: false,
    dailyResetDate: null,
    weeklyResetKey: null,
    monthKey: null,
    settings: { textSize: 'md', autoSkipCinematic: false }
    ,idle: { startedAt: Date.now(), lastActiveAt: Date.now(), lastIdleClaimAt: 0, idleStage: null, rewardSnapshot: null, pending: null, pendingIdleReward: null, totalClaimedMinutes: 0, maxSeenAt: Date.now() }
    ,dispatch: { slots: [null, null], dailyKey: null, claimsToday: 0, starIronClaimsToday: 0, bondGiftClaimsToday: 0 }
    ,bossMemory: { weekly: { key: null, rewardClaims: 0, bestMsByStage: {} }, lifetimeBest: {}, firstClaimedStages: [] }
    ,growthRecordsClaimed: []
    ,claimedResonance: []
    ,mutations: { choice: {}, engraved: [] }
    ,growthFlags: { fiveElementWin: false }
    ,returnJournal: { active: false, startedAt: 0, expiresAt: 0, lastTriggeredAt: 0, progress: {}, claimed: false }
  };
}

function randomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}

export default class GameStore {
  #state = cloneInitialState();
  #battle = { ...INITIAL_BATTLE, ultimateCooldowns: [...INITIAL_BATTLE.ultimateCooldowns] };
  // 별자리 탑/꿈의 미궁 실전투 상태. 사설 필드이며 세이브에 포함하지 않는다(비영속) — #snapshot()이
  // #state/#battle만 직렬화하므로 여기 손댈 필요가 없다. 활성 시 shape:
  // { mode: 'tower'|'labyrinth', enemyHp, enemyMaxHp, partyHp, partyMaxHp (bigint),
  //   elapsedMs, partyIndex (number), ultimateCooldowns: number[5]|null,
  //   floor (tower만), room/pendingBuffId (labyrinth만) }
  #contentBattle = null;
  #contentResult = null;
  #subBattle = null;
  #currentResults = [];
  #busy = false;
  #loanParty = false;

  constructor() {
    this.loadLocalSave();
    this.prepareIdleReward();
    this.#prepareReturnJournal();
    this.#rolloverIfNeeded();
    this.recomputePartyStats();
    this.#resetBattleEffects(this.#battle);
  }

  get state() { return this.#state; }
  get battle() { return this.#battle; }
  get contentBattle() { return this.#contentBattle; }
  get contentResult() { return this.#contentResult; }
  get subBattle() { return this.#subBattle; }
  get busy() { return this.#busy; }
  set busy(value) { this.#busy = value; }

  // ---------------------------------------------------------- 저장/불러오기
  #snapshot() {
    return { version: SAVE_VERSION, savedAt: new Date().toISOString(), state: this.#state, battle: this.#battle };
  }

  #stringify(data) {
    return JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? { __bigint: value.toString() } : value), 2);
  }

  #parse(text) {
    const data = JSON.parse(text, (_, value) => (value && typeof value === 'object' && /^-?\d+$/.test(value.__bigint || '') ? BigInt(value.__bigint) : value));
    if (!data || !data.state || !data.battle) throw new Error('지원하지 않는 저장 파일입니다.');
    if (typeof data.state.gems !== 'bigint' || typeof data.state.gold !== 'bigint') throw new Error('재화 데이터가 손상되었습니다.');
    if (data.state.gems < 0n || data.state.gold < 0n) throw new Error('재화 값이 올바르지 않습니다.');
    if (!Number.isInteger(data.battle.stage) || data.battle.stage < 1 || data.battle.stage > 50) throw new Error('스테이지 값이 올바르지 않습니다.');
    return data;
  }

  /** v2(§04 이전) 저장을 새 heroes{}/party[] 구조로 이관하고, v4 저장을 v5(난이도 티어)로 이관한다. */
  #migrateLegacy(data) {
    if (data.version < 3) {
      const legacyMerge = data.mergeState;
      const legacyWeapon = data.state?.weapon;
      if (legacyMerge && data.state && !data.state.heroes) {
        data.state.heroes = { 루나리아: { ...createHeroRecord(), star: legacyMerge.star || 1, weaponLevel: legacyWeapon?.level || 0 } };
      }
    }

    if (data.version < 5 && data.state) {
      const s = data.state;
      const wasHardActive = !!s.hardModeActive;
      const hadHardUnlocked = !!s.unlocked?.hardMode;
      const oldStage = data.battle?.stage ?? 1;
      const oldEnemyMaxHp = data.battle?.enemyMaxHp;
      const oldReward = data.battle?.reward;
      const oldMaxStage = data.battle?.maxStageCleared ?? 0;

      s.tierProgress = {
        easy:   { stage: 1, enemyMaxHp: null, reward: null, maxStageCleared: 0 },
        normal: { stage: 1, enemyMaxHp: null, reward: null, maxStageCleared: 0 },
        hard:   { stage: 1, enemyMaxHp: null, reward: null, maxStageCleared: 0 }
      };

      if (hadHardUnlocked && wasHardActive) {
        // 이미 하드모드로 파밍 중이던 유저 — hard 티어로 그대로 이어준다. 기존 값이 옛 무한복리
        // 버그의 영향을 받았을 수 있으나 그대로 승계해도 크래시/손상은 없고, 다음 50→1 루프 때
        // #tierStage1Anchor()로 자동 정상화된다.
        s.difficultyTier = 'hard';
        s.tierProgress.easy.maxStageCleared = 50;
        s.tierProgress.normal.maxStageCleared = 50;
        s.tierProgress.hard.maxStageCleared = Math.min(50, oldMaxStage);
        s.tierProgress.hard.stage = oldStage;
        s.tierProgress.hard.enemyMaxHp = oldEnemyMaxHp;
        s.tierProgress.hard.reward = oldReward;
      } else if (hadHardUnlocked && !wasHardActive) {
        // 하드모드 해금은 됐지만 꺼둔 상태 — normal 티어 1스테이지부터 새로 시작. easy는 이미 다
        // 깼으므로 unlocked만 승계한다. normal.stage/enemyMaxHp/reward는 null로 남겨
        // setDifficultyTier()/#apply()의 최초 진입 앵커링에 맡긴다(§7-5).
        s.difficultyTier = 'normal';
        s.tierProgress.easy.maxStageCleared = 50;
      } else {
        // 아직 스테이지 50을 한 번도 못 깬(=하드모드 미해금) 유저 — easy 그대로 이어간다.
        // easy는 hpMul=1n이라 기존 곡선과 100% 동일하므로 무손실 승계.
        s.difficultyTier = 'easy';
        s.tierProgress.easy.maxStageCleared = oldMaxStage;
        s.tierProgress.easy.stage = oldStage;
        s.tierProgress.easy.enemyMaxHp = oldEnemyMaxHp;
        s.tierProgress.easy.reward = oldReward;
      }

      s.unlocked = s.unlocked || {};
      s.unlocked.normalTier = hadHardUnlocked; // 예전 "hardMode 해금(=50클리어)" 기준을 그대로 승계
      s.unlocked.hardTier = hadHardUnlocked && wasHardActive;
      delete s.unlocked.hardMode;
      delete s.hardModeActive;
      data.version = 5;
    }
    return data;
  }

  #apply(rawData) {
    const data = this.#migrateLegacy(rawData);
    const base = cloneInitialState();
    const s = data.state || {};
    this.#demo=null;
    this.#state = {
      ...base,
      ...s,
      content: normalizeContentState(s.content),
      stars: starlight(s.stars),
      materials: { ...base.materials, ...(s.materials || {}) },
      account: { ...base.account, ...(s.account || {}) },
      heroes: { ...base.heroes, ...(s.heroes || {}) },
      // 6성 비용이 없던 버전에서 깨진 조각 수(NaN → null)는 0으로 되돌린다.
      shardPool: Object.fromEntries(Object.keys(base.shardPool).map(key => [key, Number.isFinite(s.shardPool?.[key]) ? s.shardPool[key] : 0])),
      party: Array.isArray(s.party) && s.party.length === 5 ? s.party : base.party,
      partyPresets: Array.isArray(s.partyPresets) ? s.partyPresets : base.partyPresets,
      tutorial: { ...base.tutorial, ...(s.tutorial || {}) }, // 신규
      buildings: { ...base.buildings, ...(s.buildings || {}) },
      dungeons: {
        expedition: { ...base.dungeons.expedition, ...(s.dungeons?.expedition || {}) },
        sanctuary: { ...base.dungeons.sanctuary, ...(s.dungeons?.sanctuary || {}) },
        armory: { ...base.dungeons.armory, ...(s.dungeons?.armory || {}) }
      },
      unlocked: { ...base.unlocked, ...(s.unlocked || {}) },
      tierProgress: {
        easy:   { ...base.tierProgress.easy,   ...(s.tierProgress?.easy   || {}) },
        normal: { ...base.tierProgress.normal, ...(s.tierProgress?.normal || {}) },
        hard:   { ...base.tierProgress.hard,   ...(s.tierProgress?.hard   || {}) }
      },
      bounty: {
        gold: { ...base.bounty.gold, ...(s.bounty?.gold || {}) },
        exp: { ...base.bounty.exp, ...(s.bounty?.exp || {}) },
        starIron: { ...base.bounty.starIron, ...(s.bounty?.starIron || {}) }
      },
      tower: { ...base.tower, ...(s.tower || {}) },
      labyrinth: { ...base.labyrinth, ...(s.labyrinth || {}) },
      missions: {
        // 없어진 임무(v0.4의 '소환 1회')는 버리고 현재 임무만 이어받는다.
        daily: Object.fromEntries(Object.entries(base.missions.daily).map(([key, value]) => [key, { ...value, ...(s.missions?.daily?.[key] || {}) }])),
        weekly: { ...base.missions.weekly, ...(s.missions?.weekly || {}) }
      },
      attendance: { ...base.attendance, ...(s.attendance || {}) },
      seasonTrack: { ...base.seasonTrack, ...(s.seasonTrack || {}) },
      settings: { ...base.settings, ...(s.settings || {}) },
      clearedStages: Array.isArray(s.clearedStages) ? s.clearedStages : [],
      claimedDexMilestones: Array.isArray(s.claimedDexMilestones) ? s.claimedDexMilestones : []
      ,idle: { ...base.idle, ...(s.idle || {}) }
      ,dispatch: { ...base.dispatch, ...(s.dispatch || {}), slots: Array.isArray(s.dispatch?.slots) ? s.dispatch.slots.slice(0, 2) : (Array.isArray(s.dispatches) ? s.dispatches.slice(0, 2) : base.dispatch.slots) }
      ,bossMemory: { ...base.bossMemory, ...(s.bossMemory || {}), weekly: { ...base.bossMemory.weekly, ...(s.bossMemory?.weekly || {}) }, lifetimeBest: { ...(s.bossMemory?.lifetimeBest || {}) }, firstClaimedStages: Array.isArray(s.bossMemory?.firstClaimedStages) ? s.bossMemory.firstClaimedStages : (s.bossMemory?.firstClears || []) }
      ,growthRecordsClaimed: Array.isArray(s.growthRecordsClaimed) ? s.growthRecordsClaimed : []
      ,claimedResonance: Array.isArray(s.claimedResonance) ? s.claimedResonance.filter(n => n in RESONANCE_REWARDS) : []
      ,mutations: normalizeMutations(s.mutations)
      ,growthFlags: { ...base.growthFlags, ...(s.growthFlags || {}) }
      ,returnJournal: { ...base.returnJournal, ...(s.returnJournal || {}), progress: { ...(s.returnJournal?.progress || {}) } }
    };
    for (const hero of Object.values(this.#state.heroes)) {
      hero.board = Number.isInteger(hero.board) ? Math.max(0, Math.min(BOARD_MAX, hero.board)) : 0;
      hero.boardTrait = hero.board >= 10 && [0, 1].includes(hero.boardTrait) ? hero.boardTrait : null;
      hero.boardMaster = hero.board >= BOARD_MAX && ['both', 'boost'].includes(hero.boardMaster) ? hero.boardMaster : null;
    }
    // v6 이하 저장에는 옛 곡선의 적 HP·보상이 들어 있다. 진행 단계는 그대로 두고 수치만 다시 계산한다.
    const recalculated = (data.version || 0) < 7;
    if (recalculated) {
      for (const tier of DIFFICULTY_ORDER) {
        const saved = this.#state.tierProgress[tier];
        if (saved.enemyMaxHp !== null) Object.assign(saved, this.#tierStats(tier, saved.stage));
      }
    }
    // 과거 버전에서 허용되던 동일 정령 중복 편성을 로드 시점에 제거한다.
    const labyrinth = this.#state.labyrinth;
    labyrinth.buffs = [...new Set(Array.isArray(labyrinth.buffs) ? labyrinth.buffs.filter(id => RELICS.some(r => r.id === id)) : [])].slice(0, 5);
    labyrinth.room = Number.isInteger(labyrinth.room) ? Math.max(0, Math.min(5, labyrinth.room)) : 0;
    labyrinth.practice = labyrinth.practice === true;
    labyrinth.active = labyrinth.active === true && labyrinth.room < 5;
    if (Array.isArray(labyrinth.choices)) labyrinth.choices = [...new Set(labyrinth.choices.filter(id => RELICS.some(r => r.id === id) && !labyrinth.buffs.includes(id)))].slice(0, 3);
    else delete labyrinth.choices;
    this.#state.party = uniquePartySlots(this.#state.party, this.#state.heroes);
    this.#state.partyPresets = this.#state.partyPresets.slice(0, 3).map(preset => preset ? {
      ...preset,
      party: uniquePartySlots(preset.party, this.#state.heroes)
    } : null);
    const content = this.#state.content;
    if (content.theme === 'forest' && !content.completed.includes('side')) content.theme = 'night';
    content.decorationSlots = content.decorationSlots.map(id => this.availableDecorations().includes(id) ? id : null);
    if (!this.#state.heroes[content.representative]) content.representative = null;
    const savedCooldowns = data.battle.ultimateCooldowns;
    this.#battle = {
      ...INITIAL_BATTLE,
      ...data.battle,
      ultimateCooldowns: Array.isArray(savedCooldowns) && savedCooldowns.length === 5
        ? [...savedCooldowns]
        : [...INITIAL_BATTLE.ultimateCooldowns]
    };
    this.#currentResults = [];
    this.#contentBattle = null;
    this.#contentResult = null;
    this.#subBattle = null;
    this.#rolloverIfNeeded();
    // v4→v5 마이그레이션으로 difficultyTier가 normal로 바뀌었는데 tierProgress.normal이 아직
    // 비어있다면(=새로 생긴 티어), #battle을 normal의 1스테이지 앵커로 다시 맞춘다. 신규 게임이나
    // 이미 v5인 세이브는 tp.enemyMaxHp가 항상 채워져 있으므로 else 분기만 타서 기존 동작과 동일하다.
    const tp = this.#state.tierProgress[this.#state.difficultyTier];
    if (tp.enemyMaxHp === null) {
      const anchor = this.#tierStage1Anchor(this.#state.difficultyTier);
      tp.stage = 1;
      tp.enemyMaxHp = anchor.enemyMaxHp;
      tp.reward = anchor.reward;
      this.#battle.stage = 1;
      this.#battle.enemyMaxHp = anchor.enemyMaxHp;
      this.#battle.reward = anchor.reward;
      this.#battle.enemyHp = anchor.enemyMaxHp;
    } else {
      this.#battle.stage = tp.stage;
      this.#battle.enemyMaxHp = tp.enemyMaxHp;
      this.#battle.reward = tp.reward;
      if (recalculated) this.#battle.enemyHp = tp.enemyMaxHp;
    }
    // 기존 플레이어(이 phase 이전부터 진행 중이던 저장) 보정: 이미 파티가 편성돼 있다면 튜토리얼을
    // "이미 끝난 것"으로 간주한다 — 버전과 무관하게 매 로드 시 재계산되는 멱등 보정이며, 신규
    // 플레이어(파티 미편성)에는 아무 영향이 없다(§3-6).
    if (!this.#state.tutorial.completed && this.hasFormedParty()) {
      this.#state.tutorial = { completed: true, step: 2 };
    }
    if (!this.#state.growthFlags.levelBandCompensated && Object.keys(this.#state.heroes).length > 0) {
      this.#state.materials.starPowder += 40000;
      this.#state.growthFlags.levelBandCompensated = true;
    }
    this.recomputePartyStats();
    this.#resetBattleEffects(this.#battle);
  }

  loadLocalSave() {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    try {
      this.#apply(this.#parse(raw));
      return true;
    } catch (error) {
      console.warn('저장 데이터 복구 실패', error);
      return false;
    }
  }

  saveGame() {
    try {
      this.#markActive();
      localStorage.setItem(SAVE_KEY, this.#stringify(this.#snapshot()));
      return { ok: true, at: new Date() };
    } catch (error) {
      return { ok: false, error };
    }
  }

  exportSaveText() {
    return this.#stringify(this.#snapshot());
  }

  importSaveText(text) {
    if (text.length > 1024 * 1024) throw new Error('저장 파일은 1MB 이하여야 합니다.');
    this.#apply(this.#parse(text));
    const now = Date.now();
    this.#state.idle.pending = null;
    this.#state.idle.pendingIdleReward = null;
    this.#state.idle.startedAt = now;
    this.#state.idle.lastActiveAt = now;
    this.#state.idle.maxSeenAt = now;
    this.#state.idle.rewardSnapshot = this.#idleSnapshot();
    this.saveGame();
  }

  resetGame() {
    this.#demo=null;
    this.#state = cloneInitialState();
    this.#state.tutorial = { completed: true, step: 2 }; // 신규: 튜토리얼 재생 금지(§3-5)
    this.#battle = { ...INITIAL_BATTLE, ultimateCooldowns: [...INITIAL_BATTLE.ultimateCooldowns] };
    this.#subBattle = null;
    this.#currentResults = [];
    this.#contentBattle = null;
    this.#contentResult = null;
    localStorage.removeItem(SAVE_KEY);
    this.#rolloverIfNeeded();
    this.recomputePartyStats();
  }

  // -------------------------------------------------------- 일간/주간/월간 리셋
  #rolloverIfNeeded() {
    const day = localDateKey();
    if (this.#state.dailyResetDate !== day) {
      this.#state.dailyResetDate = day;
      this.#state.missions.daily = defaultDailyMissions();
      this.#state.dungeons.expedition.usesToday = 2;
      this.#state.bounty.gold.usesToday = 2;
      this.#state.bounty.exp.usesToday = 2;
      this.#state.bounty.starIron.usesToday = 2;
      Object.values(this.#state.heroes).forEach(h => { h.bondGiftsToday = 0; });
      this.#state.dispatch.dailyKey = day;
      this.#state.dispatch.claimsToday = 0;
      this.#state.dispatch.starIronClaimsToday = 0;
      this.#state.dispatch.bondGiftClaimsToday = 0;
    }
    const week = localWeekKey();
    if (this.#state.weeklyResetKey !== week) {
      if (this.#subBattle?.mode === 'labyrinth') this.#subBattle = null;
      this.#state.weeklyResetKey = week;
      this.#state.missions.weekly = defaultWeeklyMissions();
      this.#state.dungeons.sanctuary.usesWeek = 3;
      this.#state.dungeons.armory.usesWeek = 3;
      this.#state.tower.weeklyClaimedFloor = 0;
      this.#state.labyrinth = { active: false, room: 0, buffs: [], weeklyDone: false };
      this.#state.bossMemory.weekly = { key: week, rewardClaims: 0, bestMsByStage: {} };
    }
    const month = localMonthKey();
    if (this.#state.monthKey !== month) {
      this.#state.monthKey = month;
      this.#state.attendance = { month, days: [] };
      this.#state.monthlyEventClaimed = false;
    }
    if (!this.#state.seasonTrack.cycleStart || Date.now() - new Date(this.#state.seasonTrack.cycleStart).getTime() >= 28 * 86400000) {
      this.#state.seasonTrack = { cycleStart: new Date().toISOString(), claimedTier: 0 };
    }
  }

  /** app.js가 주기적으로(자동저장 타이머 등) 호출해 자정을 넘겼는지 재확인한다. */
  checkResets() {
    this.#rolloverIfNeeded();
  }

  #trackMission(key, amount) {
    const d = this.#state.missions.daily[key];
    if (d && !d.claimed) d.progress = Math.min(d.target, d.progress + amount);
    const w = this.#state.missions.weekly[key];
    if (w && !w.claimed) w.progress = Math.min(w.target, w.progress + amount);
  }

  #addAccountExp(amount) {
    const acc = this.#state.account;
    acc.exp += amount;
    while (true) {
      const need = requiredExp(acc.level);
      if (acc.exp < need) break;
      acc.exp -= need;
      acc.level += 1;
    }
  }

  // -------------------------------------------------------------- 가챠
  #applyObtain(base, rarity) {
    const isNew = !(base.name in this.#state.heroes);
    if (isNew) {
      this.#state.heroes[base.name] = createHeroRecord();
    } else {
      const hero = this.#state.heroes[base.name];
      if (hero.star >= 6) this.#state.memoryStars += 10;
      else { this.#state.shardPool[rarity] += 1; hero.ownShards += 1; }
    }
    return { ...base, rarity, isNew };
  }

  #revertObtain(result) {
    if (result.isNew) {
      delete this.#state.heroes[result.name];
      return;
    }
    const hero = this.#state.heroes[result.name];
    if (!hero) return;
    if (hero.star >= 6) this.#state.memoryStars -= 10;
    else { this.#state.shardPool[result.rarity] -= 1; hero.ownShards -= 1; }
  }

  #rollOne(usePickup) {
    this.#state.pity += 1;
    let legendaryChance = 0.03;
    if (this.#state.pity >= 61) legendaryChance = Math.min(1, 0.03 + (this.#state.pity - 60) * 0.05);
    const roll = Math.random();
    let rarity;
    if (roll < legendaryChance || this.#state.pity >= 80) {
      rarity = 'legendary';
      this.#state.pity = 0;
    } else if (roll < legendaryChance + 0.12) {
      rarity = 'epic';
    } else if (roll < legendaryChance + 0.32) {
      rarity = 'rare';
    } else if (roll < legendaryChance + 0.62) {
      rarity = 'magic';
    } else {
      rarity = 'common';
    }
    let base;
    if (rarity === 'legendary') {
      const pickup = POOL.legendary[0];
      if (usePickup) {
        let hitPickup;
        if (this.#state.pickupGuaranteed) {
          hitPickup = true;
          this.#state.pickupGuaranteed = false;
        } else {
          hitPickup = Math.random() < 0.5;
          if (!hitPickup) this.#state.pickupGuaranteed = true;
        }
        base = hitPickup ? pickup : randomItem(POOL.legendary.filter(h => h.name !== pickup.name));
      } else {
        base = randomItem(POOL.legendary);
      }
    } else {
      base = randomItem(POOL[rarity]);
    }
    return this.#applyObtain(base, rarity);
  }

  #rollBatch(count, usePickup) {
    this.#currentResults = [];
    for (let i = 0; i < count; i++) this.#currentResults.push(this.#rollOne(usePickup));
    if (count % 10 === 0) {
      for (let sub = 0; sub < count / 10; sub++) {
        const end = sub * 10 + 10;
        const slice = this.#currentResults.slice(end - 10, end);
        if (slice.every(r => !['legendary', 'epic'].includes(r.rarity))) {
          const lastIndex = end - 1;
          this.#revertObtain(this.#currentResults[lastIndex]);
          const epicBase = randomItem(POOL.epic);
          const replaced = this.#applyObtain(epicBase, 'epic');
          this.#currentResults[lastIndex] = { ...replaced, correctedFrom: this.#currentResults[lastIndex].name };
        }
      }
    }
    this.#advanceTutorial(); // 신규
    return this.#currentResults;
  }

  pullCost(count) {
    return BigInt(count * 300);
  }

  canAffordPull(count) {
    return this.#state.gems >= this.pullCost(count);
  }

  /** 픽업 배너, 보석 소모. 재화 차감 후 count개 결과를 확정한다(10회 보정 포함). */
  pull(count) {
    const cost = this.pullCost(count);
    if (this.#state.gems < cost) return null;
    this.#state.gems -= cost;
    return this.#rollBatch(count, true);
  }

  /** 일반 배너 — 동일 풀·확률·천장이지만 픽업 50:50이 적용되지 않는다(§08-2). */
  pullNormal(count) {
    const cost = this.pullCost(count);
    if (this.#state.gems < cost) return null;
    this.#state.gems -= cost;
    return this.#rollBatch(count, false);
  }

  starBondPullCost(count) {
    return count * 300;
  }

  canAffordBondPull(count) {
    return this.#state.starBond >= this.starBondPullCost(count);
  }

  /** 별의 인연 재화로 픽업 배너를 당긴다(§01-2 교환소). */
  pullWithBond(count) {
    const cost = this.starBondPullCost(count);
    if (this.#state.starBond < cost) return null;
    this.#state.starBond -= cost;
    return this.#rollBatch(count, true);
  }

  // -------------------------------------------------------------- 전투 공식
  #stageType(stage) {
    if (stage % 10 === 0) return 'boss';
    if (stage % 5 === 0) return 'elite';
    return 'normal';
  }

  #weaponContribution(hero, stageType) {
    if (!hero.weaponLevel) return 0;
    const raw = hero.weaponLevel * 0.02 * WEAPON_STAR_MUL[hero.weaponStar];
    return Math.min(WEAPON_CAP[stageType], raw);
  }

  #attackBonusTenths() {
    const currencyLevels = Math.max(0, this.#battle.attackLevel - 1);
    const stageType = this.#stageType(this.#battle.stage);
    const isBoss = stageType === 'boss';
    const isElite = stageType === 'elite';
    const enhance = Math.min(isBoss ? 150 : isElite ? 300 : 600, currencyLevels * (isBoss ? 5 : isElite ? 10 : 20));
    const campLevels = Math.max(0, this.#state.buildings.camp - 1);
    const camp = stageType === 'normal' ? Math.min(95, campLevels * 5) : 0;
    return enhance + camp;
  }

  /** 계정 레벨과 별무리 공명처럼 파티 전체에 곱하는 배율. 대여 정령 전투에는 공명을 적용하지 않는다. */
  #accountMultiplier() {
    const resonance = this.#loanParty ? 0 : resonanceOf(this.#state.heroes).percent;
    return (1 + 0.006 * (this.#state.account.level - 1)) * (1 + resonance / 100);
  }

  /** 정령 1인의 현재 스테이지 기준 원시 공격/HP 기여도. 파티 합산과 상세 화면이 공유한다. */
  #heroStatContribution(name, row = 'front') {
    const hero = this.#state.heroes[name];
    if (!hero) return null;
    const rarity = heroRarityOf(name);
    const budget = RARITY_BUDGET[rarity] ?? RARITY_BUDGET.common;
    const band = levelBandMul(hero.level);
    const levelMul = (1 + 0.01 * (hero.level - 1)) * band;
    const hpLevelMul = (1 + 0.012 * (hero.level - 1)) * band;
    const starMul = STAR_MULTIPLIERS[hero.star] * boardMultiplier(hero);
    const [, traitB] = traitPower(hero);
    const weaponMul = this.#weaponContribution(hero, this.#stageType(this.#battle.stage));
    const rowMul = row === 'back' ? 1.05 : 1.0;
    const role = heroRoleOf(name);
    const weight = ROLE_STAT_WEIGHTS[role] || { atk: 1, hp: 1, damage: 'phys' };
    const chapterIndex = chapterOfStage(this.#battle.stage);
    let resist = ENEMY_RESIST[chapterIndex]?.[weight.damage] ?? 1000;
    if (this.#stageType(this.#battle.stage) === 'boss') resist = 1000 + (resist - 1000) * 3 / 2;
    if (role === '사수' && resist < 1000) resist += (1000 - resist) * traitB / 2;
    const elementPermille = heroElementMultiplier(heroElementOf(name), CHAPTER_ELEMENT[chapterIndex]);
    const attack = budget * levelMul * starMul * (1 + weaponMul) * rowMul * weight.atk * (elementPermille / 1000) * (resist / 1000);
    const hp = budget * hpLevelMul * starMul * weight.hp * (role === '전사' ? 1 + 0.1 * traitB : 1);
    return { attack, hp, role, damageType: weight.damage, elementPermille, resistPermille: resist, row };
  }

  /** 상세 화면용 현재 능력치. 배치 중이면 실제 열을, 미배치면 역할 권장 열을 사용한다. */
  heroCombatStats(name) {
    const role = heroRoleOf(name);
    const deployed = this.#state.party.find(slot => slot?.name === name);
    const row = deployed?.row || (['수호', '전사'].includes(role) ? 'front' : 'back');
    const raw = this.#heroStatContribution(name, row);
    if (!raw) return null;
    const members = this.#state.party.filter(Boolean).map(slot => slot.name);
    const roleMul = deployed ? roleCompletionMultiplier(members) : 1;
    const accountMul = this.#accountMultiplier();
    const lossMul = this.#battle.consecutiveLosses >= 6 ? 1.08 : this.#battle.consecutiveLosses >= 3 ? 1.05 : 1;
    const attack = BigInt(Math.max(1, Math.round(raw.attack * roleMul * accountMul * PARTY_ATTACK_BASE)));
    const effectiveAttack = role === '지원' ? 0n : (attack * BigInt(1000 + this.#attackBonusTenths())) / 1000n;
    const hp = BigInt(Math.max(1, Math.round(raw.hp * accountMul * lossMul * PARTY_HP_BASE)));
    return { ...raw, attack: effectiveAttack, hp, deployed: !!deployed, stage: this.#battle.stage };
  }

  /** §05-5: 편성 5인을 합산해 battle.attack/partyMaxHp를 다시 계산한다. 부작용 없는 재호출 안전 함수. */
  recomputePartyStats() {
    const accountLevelMul = this.#accountMultiplier();
    const consecutiveBonus = this.#battle.consecutiveLosses >= 6 ? 1.08 : this.#battle.consecutiveLosses >= 3 ? 1.05 : 1;
    let attack = 0;
    let hp = 0;
    const contributions = [0, 0, 0, 0, 0];
    let supportContribution = 0, supportCount = 0, guardianCount = 0;
    for (let i = 0; i < this.#state.party.length; i += 1) {
      const slot = this.#state.party[i];
      if (!slot) continue; // 신규: 빈 슬롯 건너뜀
      const hero = this.#state.heroes[slot.name];
      if (!hero) continue;
      const stats = this.#heroStatContribution(slot.name, slot.row);
      const role = stats.role;
      const contribution = stats.attack;
      contributions[i] = contribution;
      attack += contribution;
      hp += stats.hp;
      if (role === '지원') { supportContribution += contribution; supportCount += 1; }
      if (role === '수호') guardianCount += 1;
    }
    const memberNames = this.#state.party.filter(Boolean).map(s => s.name); // 변경: filter(Boolean) 추가
    const roleMul = roleCompletionMultiplier(memberNames);
    attack *= roleMul * accountLevelMul;
    hp *= accountLevelMul; // 신규: 공격력과 동일하게 계정 레벨 보정을 HP에도 적용(비대칭 버그 수정)
    this.#battle.attack = BigInt(Math.max(1, Math.round(attack * PARTY_ATTACK_BASE)));
    const newMaxHp = BigInt(Math.max(1, Math.round(hp * PARTY_HP_BASE * consecutiveBonus)));
    // 파티가 비어있는 동안(hasFormedParty()===false)에는 hp 누산이 0이라 newMaxHp가 바닥값 1n으로
    // 클램프된다. 그 상태에서 partyHp도 함께 1n으로 떨어지는데, 파티를 막 편성해 newMaxHp가 다시
    // 정상 범위로 뛰어오르는 시점에 아래의 "줄어들 때만 클램프"(partyHp > newMaxHp) 조건은 절대
    // 참이 되지 않아(1n은 항상 새 maxHp보다 작으므로) partyHp가 1n에 영원히 갇힌다 — 편성 직후
    // 첫 틱에 곧바로 패배하는 버그였다. 이전 maxHp가 그 바닥값이었을 때만 명시적으로 풀피 시작.
    const wasEmpty = this.#battle.partyMaxHp === undefined || this.#battle.partyMaxHp <= 1n;
    this.#battle.partyMaxHp = newMaxHp;
    if (wasEmpty && newMaxHp > 1n) this.#battle.partyHp = newMaxHp;
    else if (this.#battle.partyHp === undefined || this.#battle.partyHp > newMaxHp) this.#battle.partyHp = newMaxHp;
    const filled = contributions.filter(v => v > 0).length;
    const total = contributions.reduce((sum, value) => sum + value, 0);
    this.#battle.slotShares = contributions.map(value => total > 0 ? Math.round(1000 * filled * value / total) : 0);
    this.#battle.atkFactor = total > 0 ? Math.round(1000 * (1 - supportContribution / total)) : 0;
    this.#battle.ehpFactor = 1000 + HEAL_BUDGET_PER_SUPPORT * supportCount + GUARDIAN_EHP_ESTIMATE * guardianCount;
  }

  #resetBattleEffects(b) {
    delete b.shell;
    const heroes = b.combat?.heroes || this.#state.heroes;
    let support = 0, guardian = 0, guard = 0;
    for (const slot of (b.combat?.party || this.#state.party).filter(Boolean)) {
      const role = heroRoleOf(slot.name);
      const [traitA, traitB] = traitPower(heroes[slot.name]);
      if (role === '지원') support += HEAL_BUDGET_PER_SUPPORT * (1 + 0.2 * traitB);
      if (role === '수호') { guardian += SHIELD_BUDGET_PER_GUARDIAN * (1 + 0.3 * traitA); guard += 50 * traitB; }
    }
    const mutation = b === this.#battle ? MUTATIONS[this.activeMutation()] : null;
    if (b === this.#battle) { b.resist = this.#mutationResist(mutation); b.relics = mutation?.relics || null; }
    b.healBudget = (b.partyMaxHp * BigInt(Math.round(support * (mutation?.heal ?? 1)))) / 1000n;
    b.shieldBudget = (b.partyMaxHp * BigInt(Math.round(guardian))) / 1000n;
    b.traitGuard = Math.round(guard);
    b.shield = 0n; b.hot = null; b.dot = null; b.inspire = 0;
    b.buffTicks = 0; b.buffPct = 0; b.weakenTicks = 0; b.weakenPct = 0; b.reflectPct = 0;
  }

  /** 변이 저항. 미스트가 각성했으면 강철 껍질의 물리 불이익이 절반이 된다. */
  #mutationResist(mutation, party = this.#state.party) {
    if (!mutation?.resist) return null;
    const softened = mutation === MUTATIONS.iron && party.some(slot => slot?.name === '미스트') && this.#isAwakened(this.#state.heroes['미스트'], 5);
    return softened ? { ...mutation.resist, phys: (1000 + mutation.resist.phys) / 2 } : { ...mutation.resist };
  }

  /** 파티 5슬롯 중 하나라도 정령이 배치돼 있으면 true. performAutoAttack()과 adventureView.js의
   * 유일한 "전투 진행 가능 여부" 판정 기준 — 이 값이 false인 동안은 GameStore도 뷰도 절대
   * 자동전투를 진행하지 않는다(§3-2). */
  hasFormedParty() {
    return this.#state.party.some(slot => slot);
  }

  /** 튜토리얼 진행도를 현재 상태로부터 재계산한다. 멱등 — 여러 번 호출해도 안전하다.
   * 정령 획득(소환)과 파티 편성이 성공하는 모든 지점에서 호출한다(§4-2). */
  #advanceTutorial() {
    const t = this.#state.tutorial;
    if (t.completed) return;
    if (t.step === 1 && Object.keys(this.#state.heroes).length > 0) t.step = 2;
    if (t.step === 2 && this.hasFormedParty()) { t.completed = true; }
  }

  effectiveAttack() {
    this.recomputePartyStats();
    return (this.#battle.attack * BigInt(1000 + this.#attackBonusTenths())) / 1000n;
  }

  dpsValue() {
    return (this.effectiveAttack() * BigInt(this.#battle.atkFactor) * 5n) / 4000n;
  }

  /** 기존 90초-창 공식. 그대로 유지 — attemptBounty/attemptTower/attemptLabyrinthRoom/
   * attemptBossMemory 전용(전부 "지금 붙으면 이기는가"를 즉시 판정하는 인스턴트 체크이며 실제
   * 틱 단위로 진행되는 전투가 아니므로 시간창 가정을 유지해도 무방하다). */
  #battleForecastWindow(enemyHpOverride) {
    const enemyHp = enemyHpOverride ?? this.#battle.enemyMaxHp;
    const attack = this.effectiveAttack();
    const expectedDamage = (attack * BigInt(this.#battle.atkFactor)) / 1000n * 5n * 90n;
    const requiredDamage = (enemyHp * 105n) / 100n;
    const enemyAttackPerTick = enemyHp / 6000n;
    const expectedIncoming = enemyAttackPerTick * 112n;
    const survivalThreshold = (expectedIncoming * 110n) / 100n;
    const partyMaxHp = (this.#battle.partyMaxHp * BigInt(this.#battle.ehpFactor)) / 1000n;
    let verdict;
    if (expectedDamage < requiredDamage) verdict = '공격력 부족';
    else if (partyMaxHp < survivalThreshold) verdict = '생존력 부족';
    else verdict = '예상 승리';
    return { expectedDamage, requiredDamage, expectedIncoming, survivalThreshold, partyMaxHp, verdict };
  }

  /** 신규 레이스 공식. 90초 제한이 사라진 메인 스테이지(별의 길) 전용.
   * enemyHpOverride는 현재 쓰이지 않지만(항상 현재 진행 중인 battle.enemyMaxHp) 향후 재사용을
   * 위해 시그니처를 #battleForecastWindow와 맞춰둔다. */
  #battleForecastRace(enemyHpOverride) {
    const enemyHp = enemyHpOverride ?? this.#battle.enemyMaxHp;
    const attack = this.effectiveAttack();
    const partyMaxHp = this.#battle.partyMaxHp;
    // 변이는 본편 스테이지에만 적용된다(탑·미궁 예측은 HP를 직접 넘긴다).
    const mutation = enemyHpOverride === undefined ? MUTATIONS[this.activeMutation()] : null;
    const { atkFactor, ehpFactor } = this.#mutatedFactors(mutation);
    const RACE_TICK_CONST = 7080n; // 6000(초당 피증분 상수) × 1.18(기대 피해 배수, ×1000 스케일)
    const RACE_MARGIN_NUM = 110n;  // 배지가 "예상 승리"를 표시하려면 기댓값상 10% 여유를 요구한다.
    const RACE_MARGIN_DEN = 100n;  // (실전투 결과 자체를 바꾸지 않음 — 배지/사유 텍스트 전용 여유값)
    const winProduct = (attack * BigInt(atkFactor)) / 1000n
      * (partyMaxHp * BigInt(ehpFactor)) / 1000n * RACE_TICK_CONST;
    const requiredProduct = (enemyHp * enemyHp * RACE_MARGIN_NUM) / RACE_MARGIN_DEN;
    let verdict, attackGapPct = 0n, hpGapPct = 0n;
    if (attack <= 0n || partyMaxHp <= 0n) {
      verdict = '공격력 부족';
    } else if (winProduct >= requiredProduct) {
      verdict = '예상 승리';
    } else {
      // 병목 판별: 공격력만 올려서 필요한 배수 vs 체력만 올려서 필요한 배수 중 더 적은 쪽을
      // 부족 원인으로 표시한다.
      const neededAttack = requiredProduct / (partyMaxHp * RACE_TICK_CONST) + 1n;
      const neededHp = requiredProduct / (attack * RACE_TICK_CONST) + 1n;
      attackGapPct = ((neededAttack - attack) * 100n) / attack;
      hpGapPct = ((neededHp - partyMaxHp) * 100n) / partyMaxHp;
      verdict = attackGapPct <= hpGapPct ? '공격력 부족' : '생존력 부족';
    }
    return { attack, partyMaxHp, enemyHp, winProduct, requiredProduct, verdict, attackGapPct, hpGapPct };
  }

  /** 공개 API. 시그니처는 기존과 동일하게 유지 — adventureView.js의 사전 판정 배지가 그대로
   * store.battleForecast()를 호출하면 새 레이스 공식을 받는다. */
  battleForecast() {
    return this.#battleForecastRace();
  }

  /** 변이를 반영한 공격·생존 보정(천분율). 변이가 없으면 편성 기본값 그대로다. */
  #mutatedFactors(mutation) {
    const { atkFactor, ehpFactor, slotShares } = this.#battle;
    if (!mutation) return { atkFactor, ehpFactor };
    let dealt = 0, base = 0, supports = 0;
    const resist = this.#mutationResist(mutation);
    this.#state.party.forEach((slot, i) => {
      const role = heroRoleOf(slot?.name);
      if (role === '지원') supports += 1;
      if (!role || role === '지원') return;
      base += slotShares[i];
      dealt += slotShares[i] * (resist?.[ROLE_STAT_WEIGHTS[role].damage] ?? 1000) / 1000;
    });
    const attackBonus = 1 + (mutation.relics?.attack || 0) / 1000;
    const heal = HEAL_BUDGET_PER_SUPPORT * supports * ((mutation.heal ?? 1) - 1);
    return {
      atkFactor: base > 0 ? Math.round(atkFactor * dealt / base * attackBonus) : 0,
      ehpFactor: Math.round((ehpFactor + heal) * 1000 / (1000 - (mutation.relics?.guard || 0)))
    };
  }

  #bossScale(stage, table) {
    return table[stage] || 10n;
  }

  #checkUnlocks() {
    const m = this.#battle.maxStageCleared; // 전역 누적 최고 기록, 의미 불변
    const u = this.#state.unlocked;
    if (m >= 5) u.ultimate = true;
    if (m >= 10) u.speed2x = true;
    if (m >= 20) u.bounty = true;
    if (m >= 30) u.tower = true;
    if (m >= 40) u.labyrinth = true;
    if (m >= 50) u.speed3x = true;
    if (this.#state.tierProgress.easy.maxStageCleared >= 50) u.normalTier = true;
    if (this.#state.tierProgress.normal.maxStageCleared >= 50) u.hardTier = true;
  }

  /** 적 처치 후 보상 지급, 재료 획득, 계정 경험치, 다음 스테이지 산정. */
  #nextEnemy() {
    const b = this.#battle;
    const bld = this.#state.buildings;
    const earnedReward = b.reward;
    this.#state.gold += earnedReward;
    const previousStage = b.stage;
    victory(this.#state, previousStage);
    if (this.#state.stars.retry === previousStage) record(this.#state,'retry',previousStage+'단계 재도전 성공');
    const tier = this.#state.difficultyTier;
    const { gainMul, base, growth, boss } = DIFFICULTY_TIERS[tier];
    const depth = base + previousStage; // 난이도를 이어 붙인 누적 단계(1~150)
    const mutationId = this.activeMutation();
    const gain = amount => Math.round(amount * gainMul * (mutationId ? 1 + MUTATION_GAIN_PERCENT / 100 : 1));
    this.#state.materials.wood += Math.round((8 + depth * 2) * (1 + 0.05 * (bld.lumbermill - 1)) * gainMul);
    this.#state.materials.stone += Math.round((5 + depth) * (1 + 0.05 * (bld.quarry - 1)) * gainMul);
    this.#state.materials.starPowder += gain(6 + depth * 3);
    this.#state.materials.starDew += gain((1 + Math.ceil(depth / 10)) * (previousStage % 10 === 0 ? 6 : previousStage % 5 === 0 ? 2 : 1));
    if (previousStage % 10 === 0) this.#state.materials.starIron += Math.round(5 * (1 + 0.03 * (bld.forge - 1)) * Math.sqrt(gainMul));

    if(previousStage===10 && b.maxStageCleared<10) this.#markActive();
    if (previousStage > b.maxStageCleared) b.maxStageCleared = previousStage; // 기존 그대로(전역 누적 최고 기록)
    const tp = this.#state.tierProgress[this.#state.difficultyTier];
    // 첫 클리어는 난이도마다 따로 센다. clearedStages는 해금 판정용 공용 기록이다.
    const firstClear = previousStage > tp.maxStageCleared;
    if (firstClear) tp.maxStageCleared = previousStage;
    if (!this.#state.clearedStages.includes(previousStage)) this.#state.clearedStages.push(previousStage);
    this.#addAccountExp(gain((firstClear ? 20 : 1) * depth));
    let gems = firstClear && previousStage % 5 === 0 ? (previousStage % 10 === 0 ? 300 : 100) : 0;
    let engraved = null;
    if (mutationId && previousStage % 10 === 0) {
      const mark = `${mutationSegment(tier, previousStage).key}:${mutationId}`;
      if (!this.#state.mutations.engraved.includes(mark)) {
        this.#state.mutations.engraved.push(mark);
        engraved = mutationId; gems += ENGRAVE_GEMS;
      }
    }
    this.#state.gems += BigInt(gems);
    this.#checkUnlocks();
    this.#trackMission('stageClears', 1);
    this.#journalProgress('stageKill', 1);
    if (previousStage % 5 !== 0 && new Set(this.#state.party.filter(Boolean).map(slot => heroElementOf(slot.name))).size >= 5) this.#state.growthFlags.fiveElementWin = true;

    b.stage += 1;
    let looped = false;
    if (b.stage > 50) {
      b.stage = 1;
      looped = true;
    }
    if (looped) {
      const anchor = this.#tierStage1Anchor(this.#state.difficultyTier);
      b.enemyMaxHp = anchor.enemyMaxHp;
      b.reward = anchor.reward;
    } else {
      b.enemyMaxHp = (b.enemyMaxHp * 10n) / this.#bossScale(previousStage, boss);
      b.enemyMaxHp = (b.enemyMaxHp * growth) / 100n * this.#bossScale(b.stage, boss) / 10n;
      b.reward = b.reward / (previousStage % 10 === 0 ? 4n : 1n);
      b.reward = (b.reward * 115n) / 100n * (b.stage % 10 === 0 ? 4n : 1n);
    }
    b.enemyHp = b.enemyMaxHp;
    b.consecutiveLosses = 0;
    const carriedDot = b.dot && this.#partyAwakened(b, '더스크') ? b.dot : null;
    this.#resetBattleEffects(b);
    b.dot = carriedDot;
    this.#snapshotTierProgress();
    const segment = mutationSegment(tier, b.stage);
    return { earnedReward, looped, isBoss: b.stage % 10 === 0, gems, engraved, newSegment: !!segment && b.stage === segment.start && this.mutationUnlocked() };
  }

  /** b(임의의 "배틀 형" 객체 — this.#battle 또는 this.#subBattle) 안에서 slotIndex 자리의
   * 정령이 궁극기를 쏜다. 초상화/이름은 호출부에서 state.party[slotIndex]로 표시한다. */
  #fireUltimate(b, slotIndex) {
    const heroName = (b.combat?.party || this.#state.party)[slotIndex]?.name;
    const hero = heroName ? (b.combat?.heroes || this.#state.heroes)[heroName] : null;
    const spec = HERO_ULTIMATE_SPEC[heroName] || { kind: 'damage', dmg: 35 };
    const legendaryTenths = hero && heroRarityOf(heroName) === 'legendary'
      ? LEGENDARY_ULTIMATE_BONUS_TENTHS[hero.star] ?? 10 : 10;
    const scaled = value => Math.round((value || 0) * legendaryTenths / 10);
    let dmgTenths = scaled(spec.dmg);
    if (spec.missingHpDmg && b.enemyMaxHp > 0n) {
      const missingPermille = Number(((b.enemyMaxHp - b.enemyHp) * 1000n) / b.enemyMaxHp);
      dmgTenths += Math.round(scaled(spec.missingHpDmg) * missingPermille / 1000);
    }
    const [traitA] = traitPower(hero);
    const role = heroRoleOf(heroName);
    const awakened = this.#isAwakened(hero, 5) && heroName in AWAKENINGS;
    const partyAttack = b.combat?.attack ?? this.effectiveAttack();
    let bonus = (partyAttack * BigInt(dmgTenths)) / 10n;
    if (role === '술사' && traitA) bonus = bonus * BigInt(Math.round(1000 + 200 * traitA)) / 1000n;
    if (role === '전사' && traitA && b.enemyHp * 2n <= b.enemyMaxHp) bonus = bonus * BigInt(Math.round(1000 + 100 * traitA)) / 1000n;
    if (spec.guaranteedCritical) bonus *= 2n;
    if (spec.pierce) {
      let resist = ENEMY_RESIST[chapterOfStage(b.combat?.stage ?? this.#battle.stage)]?.phys ?? 1000;
      if (this.#stageType(b.combat?.stage ?? this.#battle.stage) === 'boss') resist = 1000 + (resist - 1000) * 3 / 2;
      if (resist > 0) bonus = (bonus * 1000n) / BigInt(Math.round(resist));
    }
    bonus = bonus * BigInt(b.resist?.[ROLE_STAT_WEIGHTS[heroRoleOf(heroName)]?.damage] ?? 1000) / 1000n;
    if (b.shell?.weak && bonus>0n) { bonus=bonus*115n/100n; b.shell.weak--; }
    b.enemyHp -= bonus;
    let healed = 0n, shielded = 0n;
    const healWanted = (b.partyMaxHp * BigInt(scaled(spec.heal))) / 1000n;
    if (healWanted > 0n && !spec.hotTicks) {
      const available = healWanted < b.healBudget ? healWanted : b.healBudget;
      healed = available < b.partyMaxHp - b.partyHp ? available : b.partyMaxHp - b.partyHp;
      b.healBudget -= available;
      b.partyHp += healed;
      if (spec.overhealShield) {
        const overflow = available - healed;
        const cap = awakened ? overflow : b.partyMaxHp / 10n;
        shielded = overflow < cap ? overflow : cap;
        b.shield += shielded;
      }
    } else if (healWanted > 0n && spec.hotTicks) {
      const total = healWanted < b.healBudget ? healWanted : b.healBudget;
      b.healBudget -= total;
      const candidate = { ticks: spec.hotTicks, perTick: total / BigInt(spec.hotTicks) };
      if (!b.hot || candidate.perTick * BigInt(candidate.ticks) > b.hot.perTick * BigInt(b.hot.ticks)) b.hot = candidate;
    }
    const shieldWanted = (b.partyMaxHp * BigInt(scaled(spec.shield))) / 1000n;
    if (shieldWanted > 0n) {
      shielded = shieldWanted < b.shieldBudget ? shieldWanted : b.shieldBudget;
      b.shieldBudget -= shielded; b.shield += shielded;
    }
    if (awakened && heroName === '듀') { const extra = b.partyMaxHp * 8n / 100n; b.shield += extra; shielded += extra; }
    const chooseTimed = (prefix, pct, ticks) => {
      if (!pct || !ticks) return;
      const p = scaled(pct), oldScore = (b[`${prefix}Pct`] || 0) * (b[`${prefix}Ticks`] || 0);
      if (p * ticks > oldScore || (p * ticks === oldScore && ticks > b[`${prefix}Ticks`])) { b[`${prefix}Pct`] = p; b[`${prefix}Ticks`] = ticks; }
    };
    const wasWeakened = b.weakenTicks > 0;
    chooseTimed('buff', spec.buffPct, spec.buffTicks + (awakened && heroName === '솔레아' ? 10 : 0));
    chooseTimed('weaken', spec.weakenPct + (awakened && heroName === '모스' ? 150 : 0), spec.weakenTicks);
    if (awakened && heroName === '스파크' && wasWeakened) b.weakenTicks = Math.min(40, b.weakenTicks + 10);
    if (awakened && heroName === '플레르') {
      const perTick = partyAttack * 2n / 10n;
      if (!b.dot || perTick * 10n > b.dot.perTick * BigInt(b.dot.ticks)) b.dot = { ticks: 10, perTick };
    }
    if (spec.dotTenths && spec.dotTicks) {
      const total = ((b.combat?.attack ?? this.effectiveAttack()) * BigInt(scaled(spec.dotTenths))) / 10n;
      const candidate = { ticks: spec.dotTicks, perTick: total * BigInt(b.resist?.[ROLE_STAT_WEIGHTS[heroRoleOf(heroName)]?.damage] ?? 1000) / 1000n / BigInt(spec.dotTicks) };
      if (!b.dot || candidate.perTick * BigInt(candidate.ticks) > b.dot.perTick * BigInt(b.dot.ticks)) b.dot = candidate;
    }
    if (spec.reflectPct) b.reflectPct = Math.max(b.reflectPct || 0, scaled(spec.reflectPct));
    if (awakened && heroName === '클로버') b.ultimateCooldowns = b.ultimateCooldowns.map((cd, i) => i === slotIndex ? cd : cd - 3);
    b.ultimateCooldowns[slotIndex] = this.#cooldownTicks(hero, role) - (b.relics?.cooldown || 0);
    const triple = b===this.#battle && heroName==='애쉬' && hero.level>=30 && this.#state.stars.triple;
    return { slotIndex, heroName, triple, kind: spec.kind, bonus, healed, shielded, reflected: 0n, buffPct: scaled(spec.buffPct), weakenPct: scaled(spec.weakenPct) };
  }

  /** 정령별 궁극기 재사용 행동 수: 무기 ★3 각성과 술사 특성이 줄인다. */
  #cooldownTicks(hero, role) {
    return ULTIMATE_COOLDOWN_TICKS - (this.#isAwakened(hero, 3) ? AWAKEN_COOLDOWN_CUT : 0)
      - (role === '술사' ? Math.round(8 * traitPower(hero)[1]) : 0);
  }

  /** 전투 시작 시 슬롯별 궁극기 대기. 기존 시차를 유지하되 단축분만큼 앞당긴다. */
  #startCooldowns(party = this.#state.party, heroes = this.#state.heroes) {
    return INITIAL_BATTLE.ultimateCooldowns.map((cd, i) => {
      const name = party[i]?.name;
      return name ? Math.max(0, cd - ULTIMATE_COOLDOWN_TICKS + this.#cooldownTicks(heroes[name], heroRoleOf(name))) : cd;
    });
  }

  /** 궁극기 바에서 준비된(쿨타임 0 이하) 정령의 초상화를 직접 탭해 그 정령의 궁극기를 쏜다. */
  fireUltimateForSlot(slotIndex) {
    if (this.#contentBattle || this.#subBattle || !this.#state.party[slotIndex]) return { ok: false };
    if (!this.#state.unlocked.ultimate) return { ok: false };
    if ((this.#battle.ultimateCooldowns[slotIndex] ?? 1) > 0) return { ok: false };
    const fired = this.#fireUltimate(this.#battle, slotIndex);
    let killResult = null;
    if (this.#battle.enemyHp <= 0n) killResult = this.#nextEnemy();
    return { ok: true, ...fired, killed: !!killResult, killResult };
  }

  /** 파티 5슬롯의 궁극기 준비 상태(0~100 진행률/준비 여부/정령 이름). 뷰가 쿨타임 상수를
   * 직접 알 필요 없이 표시만 하도록 GameStore가 계산해서 내려준다. */
  ultimateStatus() {
    return this.#battle.ultimateCooldowns.map((cd, i) => {
      const name = this.#state.party[i]?.name;
      const total = this.#cooldownTicks(this.#state.heroes[name], heroRoleOf(name));
      return { slotIndex: i, name, ready: cd <= 0, progress: Math.max(0, Math.min(100, Math.round(((total - cd) / total) * 100))) };
    });
  }

  setUltimateMode(mode) {
    this.#state.ultimateMode = mode === 'manual' ? 'manual' : 'auto';
  }

  setBattleSpeed(speed) {
    const s = Number(speed);
    if (s === 3 && !this.#state.unlocked.speed3x) return { ok: false };
    if (s === 2 && !this.#state.unlocked.speed2x) return { ok: false };
    this.#state.battleSpeed = [1, 2, 3].includes(s) ? s : 1;
    return { ok: true };
  }

  setDifficultyTier(tier) {
    if (!DIFFICULTY_ORDER.includes(tier)) return { ok: false, reason: 'invalid' };
    if (tier === 'normal' && !this.#state.unlocked.normalTier) return { ok: false, reason: 'locked' };
    if (tier === 'hard' && !this.#state.unlocked.hardTier) return { ok: false, reason: 'locked' };
    if (tier === this.#state.difficultyTier) return { ok: true, active: tier };

    this.#snapshotTierProgress(); // 지금 티어의 진행 상태를 저장하고 떠난다
    this.#state.difficultyTier = tier;
    const tp = this.#state.tierProgress[tier];
    if (tp.enemyMaxHp === null) {
      const anchor = this.#tierStage1Anchor(tier); // 이 티어를 처음 플레이 — 1스테이지 앵커로 시작
      tp.stage = 1;
      tp.enemyMaxHp = anchor.enemyMaxHp;
      tp.reward = anchor.reward;
    }
    this.#battle.stage = tp.stage;
    this.#battle.enemyMaxHp = tp.enemyMaxHp;
    this.#battle.reward = tp.reward;
    this.#battle.enemyHp = tp.enemyMaxHp;
    this.#battle.consecutiveLosses = 0;
    this.#battle.elapsedMs = 0;
    this.#battle.partyHp = this.#battle.partyMaxHp; // 티어 전환 시 항상 풀피로 새 전투 시작
    this.recomputePartyStats();
    this.#resetBattleEffects(this.#battle);
    return { ok: true, active: tier };
  }

  /** #nextEnemy()의 스테이지별 성장 공식을 1스테이지부터 재생해 임의 스테이지의 hp/reward를
   * 구한다. 난이도의 hpMul/rewardMul은 곱하지 않은 값이며, 기본은 쉬움 곡선이다. */
  #statsAtStage(target, { growth, boss } = DIFFICULTY_TIERS.easy) {
    let stage = INITIAL_BATTLE.stage;
    let hp = INITIAL_BATTLE.enemyMaxHp;
    let reward = INITIAL_BATTLE.reward;
    while (stage < target) {
      const next = stage + 1;
      hp = (hp * 10n) / this.#bossScale(stage, boss);
      hp = (hp * growth) / 100n * this.#bossScale(next, boss) / 10n;
      reward = reward / (stage % 10 === 0 ? 4n : 1n);
      reward = (reward * 115n) / 100n * (next % 10 === 0 ? 4n : 1n);
      stage = next;
    }
    return { hp, reward };
  }

  /** 티어의 특정 스테이지 실제 수치(배율 반영 완료). */
  #tierStats(tier, stage) {
    const mult = DIFFICULTY_TIERS[tier];
    const { hp, reward } = this.#statsAtStage(stage, mult);
    return { enemyMaxHp: hp * mult.hpMul, reward: reward * mult.rewardMul };
  }

  #tierStage1Anchor(tier) { return this.#tierStats(tier, 1); }

  /** 현재 #battle의 stage/enemyMaxHp/reward를 현재 활성 티어의 tierProgress에 되돌려 쓴다.
   * #nextEnemy()/#handleDefeat()가 스테이지를 바꿀 때마다, 그리고 setDifficultyTier()가 다른
   * 티어로 전환하기 직전에 호출한다. */
  #snapshotTierProgress() {
    const tp = this.#state.tierProgress[this.#state.difficultyTier];
    tp.stage = this.#battle.stage;
    tp.enemyMaxHp = this.#battle.enemyMaxHp;
    tp.reward = this.#battle.reward;
  }

  #handleDefeat() {
    this.#battle.consecutiveLosses += 1;
    const forecast = this.#battleForecastRace();
    const survivedSec = Math.round(this.#battle.elapsedMs / 1000);
    let reasonText;
    if (forecast.verdict === '공격력 부족') {
      reasonText = `공격력 부족 · 약 ${forecast.attackGapPct > 0n ? forecast.attackGapPct : 1n}% 더 필요`;
    } else if (forecast.verdict === '생존력 부족') {
      reasonText = `생존력 부족 · 약 ${forecast.hpGapPct > 0n ? forecast.hpGapPct : 1n}% 더 필요`;
    } else {
      reasonText = '근소한 차이로 패배(변동성)'; // 기댓값상 승리였지만 실제 틱 변동성으로 패배한 경우
    }

    // 실패하면 돈을 벌 수 있도록 현재 10스테이지 구간의 시작으로 되돌린다
    // (1~10 → 1, 11~20 → 11, 21~30 → 21, ...), 이미 구간 시작이면 그대로 둔다.
    const tierStart = Math.floor((this.#battle.stage - 1) / 10) * 10 + 1;
    const stageDropped = this.#battle.stage !== tierStart;
    if (stageDropped) {
      this.#battle.stage = tierStart;
      Object.assign(this.#battle, this.#tierStats(this.#state.difficultyTier, tierStart));
    }

    this.#battle.elapsedMs = 0;
    this.#battle.partyHp = this.#battle.partyMaxHp;
    this.#battle.enemyHp = this.#battle.enemyMaxHp;
    this.#resetBattleEffects(this.#battle);
    this.#snapshotTierProgress();
    return {
      survivedSec, reasonText, consecutiveLosses: this.#battle.consecutiveLosses,
      stageDropped, stage: this.#battle.stage
    };
  }

  /** 크리티컬/피해변동/피증분/궁극기 자동발동을 임의의 "배틀 형" 객체 b에 적용한다.
   * b는 enemyHp/enemyMaxHp/partyHp/partyMaxHp/elapsedMs/partyIndex/ultimateCooldowns 필드를
   * 가져야 한다(ultimateCooldowns가 null이면 궁극기 로직을 건너뛴다 — 궁극기 미해금 상태의
   * 서브 배틀 표현). performAutoAttack()(메인)과 tickSubBattle()(탑/미궁 공용)이 공유한다.
   * attack/partyMaxHp는 항상 effectiveAttack()/recomputePartyStats()에서 새로 읽어온다 — b에
   * attack을 캐시하지 않는다(this.#battle.attack 필드는 "업그레이드 보너스 적용 전 베이스
   * 공격력"이라는 기존 의미를 그대로 유지해야 하므로 오염시키지 않는다). */
  #tickBattleState(b) {
    const attack = b.combat?.attack ?? this.effectiveAttack();
    b.partyMaxHp = b.combat?.partyMaxHp ?? this.#battle.partyMaxHp;
    if (b.partyHp > b.partyMaxHp) b.partyHp = b.partyMaxHp; // 메인 배틀과 동일한 "깎이기만, 회복 없음" 클램프
      // (b===this.#battle인 메인 호출에서는 recomputePartyStats()가 이미 같은 클램프를 했으므로 이 두 줄은
      // 항상 no-op — 서브 배틀 호출에서만 실제로 의미가 있다.)

    if (b.healBudget === undefined) this.#resetBattleEffects(b);
    const party = b.combat?.party || this.#state.party;
    const partySize = party.length;
    const stars = b === this.#battle ? this.#state.stars : b.trialStars;
    const action = stars && startAction(stars,b,party);
    const events = [];
    const ultimatesFired = [];
    const shell = action?.shell;
    if (shell?.left===3) events.push('강공 예고');
    const random = b.practiceSeed === undefined ? Math.random : () => {
      b.practiceSeed = (1664525*b.practiceSeed+1013904223)>>>0;
      return b.practiceSeed/4294967296;
    };
    const criticalRoll = random();
    const variance = BigInt(90 + Math.floor(random() * 21));
    let attackerIndex = b.partyIndex % partySize;
    for (let k = 0; k < partySize && !party[attackerIndex]; k += 1) attackerIndex = (attackerIndex + 1) % partySize;
    b.partyIndex = attackerIndex + 1;
    const role = heroRoleOf(party[attackerIndex]?.name);
    const heroes = b.combat?.heroes || this.#state.heroes;
    const [traitA] = traitPower(heroes[party[attackerIndex]?.name]);
    const critical = criticalRoll < 0.18 + (role === '사수' ? 0.1 * traitA : 0);
    let damage = 0n, healed = 0n, reflected = 0n, burst = 0n;
    if (role === '지원') {
      const wanted = b.partyMaxHp * BigInt(SUPPORT_TICK_HEAL) * (action?.burst ? 3n : 2n) / 2000n;
      const available = wanted < b.healBudget ? wanted : b.healBudget;
      healed = available < b.partyMaxHp - b.partyHp ? available : b.partyMaxHp - b.partyHp;
      b.healBudget -= available; b.partyHp += healed;
      if (traitA) b.inspire = Math.round(400 * traitA);
    } else {
      damage = (attack * BigInt((b.combat?.slotShares || this.#battle.slotShares)[attackerIndex] || 0)) / 1000n;
      damage = damage * BigInt(1000 + (b.relics?.attack || 0) + (party[attackerIndex]?.row === 'front' ? b.relics?.front || 0 : 0)) / 1000n;
      damage = damage * BigInt(b.resist?.[ROLE_STAT_WEIGHTS[role]?.damage] ?? 1000) / 1000n;
      damage = (damage * variance) / 100n;
      if (critical) damage *= 2n;
      if (b.buffTicks > 0) damage = (damage * BigInt(1000 + b.buffPct)) / 1000n;
      if (role === '전사' && traitA && b.enemyHp * 2n <= b.enemyMaxHp) damage = damage * BigInt(Math.round(1000 + 100 * traitA)) / 1000n;
      if (b.inspire) { damage = damage * BigInt(1000 + b.inspire) / 1000n; b.inspire = 0; }
      if(action?.burst) damage+=damage/2n;
      if(shell?.weak && damage>0n){damage=damage*115n/100n; shell.weak--;}
      b.enemyHp -= damage;
    }
    if (b.dot?.ticks > 0) { b.enemyHp -= b.dot.perTick; b.dot.ticks -= 1; if (!b.dot.ticks) b.dot = null; }
    if (b.hot?.ticks > 0) { const amount = b.hot.perTick < b.partyMaxHp - b.partyHp ? b.hot.perTick : b.partyMaxHp - b.partyHp; b.partyHp += amount; healed += amount; b.hot.ticks -= 1; if (!b.hot.ticks) b.hot = null; }

    const enemyAttackPerTick = b.enemyMaxHp / 6000n;
    const incomingVariance = BigInt(90 + Math.floor(random() * 21));
    let incoming = (enemyAttackPerTick * incomingVariance) / 100n;
    incoming = incoming * BigInt(1000 - (b.relics?.guard || 0)) / 1000n;
    if (b.traitGuard) incoming = incoming * BigInt(1000 - b.traitGuard) / 1000n;
    if (b.weakenTicks > 0) incoming = (incoming * BigInt(1000 - b.weakenPct)) / 1000n;
    if (stars?.golden) events.push(hunt(stars));
    if (stars?.turns) { if(action.burst) events.push('피버 추가타'); stars.turns--; }
    const warning = shell?.left>0 && b.enemyHp>0n;
    if(warning && breakShell(b,false)) events.push('갑각 파괴');
    const heavy = warning && shell.left===1;
    const counter = heavy && stars.guard && action.ready && b.shieldBudget>0n;
    if (heavy) {
      incoming+=b.partyMaxHp/12n;
      if(counter) ultimatesFired.push(this.#fireUltimate(b,action.g));
      events.push('강공');
    }
    let absorbed = 0n;
    if (b.shield > 0n) { absorbed = incoming < b.shield ? incoming : b.shield; b.shield -= absorbed; incoming -= absorbed; }
    if (absorbed > 0n && b.shield === 0n && this.#partyAwakened(b, '브램')) { burst = attack * 3n; b.enemyHp -= burst; events.push('브램 각성 · 보호막 충격'); }
    if (absorbed > 0n && b.reflectPct > 0) { reflected = (absorbed * BigInt(b.reflectPct)) / 1000n; b.enemyHp -= reflected; }
    b.partyHp -= incoming;
    if (b.buffTicks > 0) b.buffTicks -= 1;
    if (b.weakenTicks > 0) b.weakenTicks -= 1;
    b.elapsedMs += 800;

    // 파티 5슬롯이 각자 자기 쿨타임으로 돌아가며 궁극기를 쏜다(자동 모드는 준비되는 즉시,
    // 수동 모드는 준비 후 ULTIMATE_MANUAL_GRACE_TICKS틱 동안 플레이어의 탭을 기다렸다가 그래도
    // 안 누르면 자동 발동). 한 틱에 여러 슬롯이 동시에 준비될 수도 있어 배열로 모은다.
    if(counter && absorbed>0n && b.partyHp>0n && b.enemyHp>0n) {
      const hit=this.#fireUltimate(b,action.a);
      b.enemyHp-=hit.bonus/4n;
      hit.bonus+=hit.bonus/4n;
      ultimatesFired.push(hit);
      breakShell(b,true);
      events.push('증기 참격 · 갑각 파괴');
    }
    if ((b.combat?.ultimate ?? this.#state.unlocked.ultimate) && b.ultimateCooldowns) {
      const cds = b.ultimateCooldowns;
      for (let i = 0; i < cds.length; i++) cds[i] -= 1;
      for (let i = 0; i < cds.length; i++) {
        if (cds[i] > 0 || !party[i]) continue;
        if (stars?.guard && b.shieldBudget>0n && b.stage===10 && (!shell || shell.left>1) && action.a>=0 && action.g>=0 && [action.a,action.g].includes(i)) continue;
        if ((b.combat?.ultimateMode ?? this.#state.ultimateMode) === 'auto' || cds[i] <= -ULTIMATE_MANUAL_GRACE_TICKS) {
          ultimatesFired.push(this.#fireUltimate(b, i));
        }
      }
    }
    if (shell?.left && !heavy && breakShell(b,false)) events.push('갑각 파괴');
    if (shell?.left) shell.left--;
    if (stars?.triple && ultimatesFired.some(u=>u.heroName==='애쉬') && this.#state.heroes['애쉬']?.level>=30) events.push('각성 · 삼연참');
    return { events, damage, healed, absorbed, reflected: reflected + burst, critical, attackerIndex, incoming, damageType: ROLE_STAT_WEIGHTS[role]?.damage, ultimatesFired };
  }

  /** 0.8초(또는 2배속 시 0.4초) 전투 틱. */
  performAutoAttack() {
    if (this.#contentBattle || this.#subBattle || !this.hasFormedParty()) return null; // 신규(§3-2)
    const result = this.#tickBattleState(this.#battle);
    let killResult = null;
    let defeatInfo = null;
    if (this.#battle.enemyHp <= 0n) killResult = this.#nextEnemy();
    else if (this.#battle.partyHp <= 0n) {this.#state.stars.retry=this.#battle.stage;
      this.#state.stars.lastLong=this.#battle.elapsedMs>=30000 && this.#battle.enemyHp*2n>=this.#battle.enemyMaxHp;
      defeatInfo = this.#handleDefeat();}
    return { ...result, killed: !!killResult, killResult, defeated: !!defeatInfo, defeatInfo };
  }

  claimStars(kind) {
    const f=this.#state.stars;
    const before={...f};
    let amount=0;
    if(kind==='patrol' && !f.claimed && f.minutes){
      f.claimed=true; amount=f.minutes*3;
    } else if(kind==='boxes'){
      amount=f.boxes.reduce((n,b)=>n+b.amount,0);
      f.boxes=[];
    }
    if(!amount) return 0;
    this.#state.materials.starPowder+=amount;
    if(!this.saveGame().ok){
      Object.assign(f,before); this.#state.materials.starPowder-=amount; return 0;
    }
    return amount;
  }

  #demo=null;
  get demo(){return this.#demo;}
  beginDemo(mode, guard=true){
    if(this.#contentBattle || this.#subBattle || !['classic','combo','shadow'].includes(mode)) return false;
    const shadow=mode==='shadow';
    if(shadow && (this.#state.stars.regions.length<3 || !this.hasFormedParty())) return false;
    const party=shadow?this.#state.party:['버블','애쉬','클로버'].map((name,i)=>({name,row:i<2?'front':'back'}));
    const combat=this.#captureContentParty(party,10,!shadow);
    const hp=shadow?this.#statsAtStage(30).hp:combat.attack*42n;
    const b={mode,stage:10,combat,partyHp:combat.partyMaxHp,partyMaxHp:combat.partyMaxHp,
      enemyHp:hp,enemyMaxHp:hp,partyIndex:0,elapsedMs:0,ultimateCooldowns:party.map(()=>0)};
    if(!shadow)b.practiceSeed=42;
    if(mode!=='classic') b.trialStars=starlight({guard});
    this.#resetBattleEffects(b);
    this.#demo=b;
    return true;
  }

  stopDemo(){this.#demo=null;}
  stepDemo(){
    const b=this.#demo;
    if(!b) return null;
    const result=this.#tickBattleState(b);
    if(b.enemyHp<=0n || b.partyHp<=0n || b.elapsedMs>=180000){
      result.end=b.enemyHp<=0n?'승리':'종료';
      if(b.mode==='shadow' && b.enemyHp<=0n){
        this.#state.stars.lamp=true;
        record(this.#state,'lamp','별을 삼킨 그림자 격파 · 별자리 등불');
        this.saveGame();
      }
      this.stopDemo();
    }
    return result;
  }

  upgradeCapForStage() {
    return Math.min(30, Math.ceil(this.#battle.stage / 2) + 5);
  }

  upgradeAttack() {
    const cap = this.upgradeCapForStage();
    if (this.#battle.attackLevel >= cap) return { ok: false, reason: 'cap', cap };
    if (this.#state.gold < this.#battle.upgradeCost) return { ok: false, reason: 'gold', shortfall: this.#battle.upgradeCost - this.#state.gold };
    this.#state.gold -= this.#battle.upgradeCost;
    this.#battle.upgradeCost = (this.#battle.upgradeCost * 135n) / 100n;
    this.#battle.attackLevel += 1;
    return { ok: true, level: this.#battle.attackLevel };
  }

  previewBulkUpgradeAttack() {
    const from = this.#battle.attackLevel;
    const cap = this.upgradeCapForStage();
    let to = from;
    let gold = this.#state.gold;
    let cost = this.#battle.upgradeCost;
    let spent = 0n;
    while (to < cap && gold >= cost) {
      gold -= cost; spent += cost; to += 1;
      cost = (cost * 135n) / 100n;
    }
    return { ok: to > from, from, to, count: to - from, costs: { gold: spent }, nextCost: cost, stopReason: to >= cap ? 'cap' : 'gold', requiresConfirmation: false };
  }

  bulkUpgradeAttack() {
    const preview = this.previewBulkUpgradeAttack();
    if (!preview.ok) return { ...preview, reason: preview.stopReason };
    for (let i = 0; i < preview.count; i += 1) this.upgradeAttack();
    return preview;
  }

  // -------------------------------------------------------------- 파티 편성
  growthSummary(name) {
    const attack=this.effectiveAttack();
    return {power:this.heroPower(name),hits:attack>0n?(this.#battle.enemyHp+attack-1n)/attack:0n};
  }

  heroPower(name){return Math.round(this.#heroPower(name)*100);}

  #heroPower(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return 0;
    const budget = RARITY_BUDGET[heroRarityOf(name)] ?? RARITY_BUDGET.common;
    return budget * STAR_MULTIPLIERS[hero.star] * (1 + 0.01 * (hero.level - 1)) * levelBandMul(hero.level) * boardMultiplier(hero);
  }

  #autoAssignRows(names) {
    const withRole = [...new Set(names)].map(name => ({ name, role: heroRoleOf(name) }));
    withRole.sort((a, b) => ROLE_FRONT_PRIORITY.indexOf(a.role) - ROLE_FRONT_PRIORITY.indexOf(b.role));
    const party = withRole.slice(0, 5).map((h, i) => ({ name: h.name, row: i < 2 ? 'front' : 'back' }));
    while (party.length < 5) party.push(null);
    return party;
  }

  assignPartySlot(slotIndex, heroName) {
    if (!(heroName in this.#state.heroes)) return { ok: false, reason: 'not-owned' };
    const party = this.#state.party;
    const alreadyDeployed = party.some((s, i) => i !== slotIndex && s?.name === heroName);
    if (alreadyDeployed) return { ok: false, reason: 'duplicate-hero' };
    party[slotIndex] = { name: heroName, row: party[slotIndex]?.row || SLOT_DEFAULT_ROW[slotIndex] }; // 변경: 'back' 고정 → 인덱스별 기본열
    this.recomputePartyStats();
    this.#advanceTutorial(); // 신규(§3-4)
    return { ok: true };
  }

  toggleSlotRow(slotIndex) {
    const slot = this.#state.party[slotIndex];
    if (!slot) return { ok: false };
    if (slot.row === 'back') {
      const frontCount = this.#state.party.filter(s => s && s.row === 'front').length; // 변경: s && 추가
      if (frontCount >= 2) return { ok: false, reason: 'front-full' };
      slot.row = 'front';
    } else {
      slot.row = 'back';
    }
    this.recomputePartyStats();
    return { ok: true };
  }

  autoFormLegendary() {
    const owned = Object.keys(this.#state.heroes);
    const legendaries = owned.filter(n => heroRarityOf(n) === 'legendary')
      .map(n => ({ name: n, power: this.#heroPower(n) }))
      .sort((a, b) => b.power - a.power)
      .slice(0, 3)
      .map(h => h.name);
    const rest = owned.filter(n => !legendaries.includes(n))
      .map(n => ({ name: n, power: this.#heroPower(n) }))
      .sort((a, b) => b.power - a.power);
    const picks = [...legendaries];
    for (const h of rest) {
      if (picks.length >= 5) break;
      picks.push(h.name);
    }
    if (picks.length === 0) return { ok: false };
    this.#state.party = this.#autoAssignRows(picks.slice(0, 5));
    this.recomputePartyStats();
    this.#advanceTutorial(); // 신규
    return { ok: true };
  }

  autoFormGrowth(preview=false) {
    const owned = Object.keys(this.#state.heroes);
    const ranked = owned
      .map(n => ({ name: n, invest: this.#state.heroes[n].level * this.#state.heroes[n].star }))
      .sort((a, b) => b.invest - a.invest)
      .slice(0, 5)
      .map(h => h.name);
    if (ranked.length === 0) return { ok: false };
    if(preview) return this.#autoAssignRows(ranked);
    this.#state.party = this.#autoAssignRows(ranked);
    this.recomputePartyStats();
    this.#advanceTutorial(); // 신규
    return { ok: true };
  }

  savePreset(slotIndex, label) {
    this.#state.partyPresets[slotIndex] = { label, party: this.#state.party.map(s => (s ? { ...s } : null)) }; // 변경: null 슬롯을 {}로 오염시키지 않고 그대로 보존
  }

  applyPreset(slotIndex) {
    const preset = this.#state.partyPresets[slotIndex];
    if (!preset) return { ok: false };
    this.#state.party = uniquePartySlots(preset.party, this.#state.heroes);
    this.recomputePartyStats();
    this.#advanceTutorial(); // 신규
    return { ok: true };
  }

  // -------------------------------------------------------------- 정령 개별 성장
  levelUpHero(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned' };
    const cap = this.#state.account.level;
    if (hero.level >= cap) return { ok: false, reason: 'cap', cap };
    const starPowderCost = 10 + hero.level * 4;
    const goldCost = 800n * BigInt(hero.level);
    if (this.#state.materials.starPowder < starPowderCost) return { ok: false, reason: 'starPowder', shortfall: starPowderCost - this.#state.materials.starPowder };
    if (this.#state.gold < goldCost) return { ok: false, reason: 'gold', shortfall: goldCost - this.#state.gold };
    this.#state.materials.starPowder -= starPowderCost;
    this.#trackMission('powderSpend', starPowderCost);
    this.#state.gold -= goldCost;
    hero.level += 1;
    this.#trackMission('heroLevelUp', 1);
    this.#trackMission('heroLevelUps', 1);
    this.#journalProgress('heroGrowth', 1);
    this.recomputePartyStats();
    return { ok: true, level: hero.level };
  }

  levelUpHeroCost(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return null;
    return { starPowder: 10 + hero.level * 4, gold: 800n * BigInt(hero.level), cap: this.#state.account.level };
  }

  previewBulkLevelUpHero(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned', count: 0 };
    const from = hero.level;
    const cap = this.#state.account.level;
    let to = from;
    let powder = this.#state.materials.starPowder;
    let gold = this.#state.gold;
    let spentPowder = 0;
    let spentGold = 0n;
    while (to < cap) {
      const powderCost = 10 + to * 4;
      const goldCost = 800n * BigInt(to);
      if (powder < powderCost || gold < goldCost) break;
      powder -= powderCost; gold -= goldCost;
      spentPowder += powderCost; spentGold += goldCost; to += 1;
    }
    const stopReason = to >= cap ? 'cap' : powder < 10 + to * 4 ? 'starPowder' : 'gold';
    return { ok: to > from, from, to, count: to - from, costs: { starPowder: spentPowder, gold: spentGold }, stopReason, requiresConfirmation: false };
  }

  bulkLevelUpHero(name) {
    const preview = this.previewBulkLevelUpHero(name);
    if (!preview.ok) return { ...preview, reason: preview.reason || preview.stopReason };
    for (let i = 0; i < preview.count; i += 1) this.levelUpHero(name);
    return preview;
  }

  mergeInfoFor(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return null;
    const next = Math.min(6, hero.star + 1);
    const cost = MERGE_COSTS[next];
    const rarity = heroRarityOf(name);
    return {
      star: hero.star, next, cost, pool: this.#state.shardPool[rarity], ownShards: hero.ownShards,
      needOwnShard: next === 4 || next === 6, maxed: hero.star >= 6,
      multiplier: STAR_MULTIPLIERS[hero.star], nextMultiplier: STAR_MULTIPLIERS[next]
    };
  }

  mergeHeroNamed(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned' };
    if (hero.star >= 6) return { ok: false, reason: 'maxed' };
    const next = hero.star + 1;
    const cost = MERGE_COSTS[next];
    const rarity = heroRarityOf(name);
    const pool = this.#state.shardPool[rarity];
    const needOwnShard = next === 4 || next === 6;
    if (pool < cost) return { ok: false, reason: 'shards', shortfall: cost - pool };
    if (needOwnShard && hero.ownShards < 1) return { ok: false, reason: 'ownShard' };
    this.#state.shardPool[rarity] -= cost;
    if (needOwnShard) hero.ownShards -= 1;
    hero.star = next;
    this.#trackMission('merges', 1);
    this.#journalProgress('heroGrowth', 1);
    this.recomputePartyStats();
    return { ok: true, star: next, multiplier: STAR_MULTIPLIERS[next] };
  }

  previewBulkMergeHero(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned', count: 0 };
    const from = hero.star;
    const rarity = heroRarityOf(name);
    let to = from;
    let pool = this.#state.shardPool[rarity];
    let ownShards = hero.ownShards;
    let spentPool = 0;
    let spentOwn = 0;
    let stopReason = 'cap';
    const steps = [];
    while (to < 6) {
      const next = to + 1;
      const cost = MERGE_COSTS[next];
      const needOwn = next === 4 || next === 6;
      if (pool < cost) { stopReason = 'shards'; break; }
      if (needOwn && ownShards < 1) { stopReason = 'ownShard'; break; }
      pool -= cost; spentPool += cost;
      if (needOwn) { ownShards -= 1; spentOwn += 1; }
      steps.push({ from: to, to: next, pool: cost, ownShards: needOwn ? 1 : 0 });
      to = next;
    }
    return { ok: to > from, from, to, count: to - from, costs: { shards: spentPool, ownShards: spentOwn }, steps, multiplierFrom: STAR_MULTIPLIERS[from], multiplierTo: STAR_MULTIPLIERS[to], stopReason, requiresConfirmation: true };
  }

  bulkMergeHero(name) {
    const preview = this.previewBulkMergeHero(name);
    if (!preview.ok) return { ...preview, reason: preview.reason || preview.stopReason };
    for (let i = 0; i < preview.count; i += 1) this.mergeHeroNamed(name);
    return preview;
  }

  giftBond(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned' };
    if (hero.bond >= 10) return { ok: false, reason: 'maxed' };
    if (hero.bondGiftsToday >= 3) return { ok: false, reason: 'daily-limit' };
    if (this.#state.bondGifts <= 0) return { ok: false, reason: 'no-gifts' };
    this.#state.bondGifts -= 1;
    hero.bondGiftsToday += 1;
    hero.bondExp += 20;
    const need = 100 * (hero.bond + 1);
    let leveledUp = false;
    if (hero.bondExp >= need) {
      hero.bondExp -= need;
      hero.bond += 1;
      leveledUp = true;
      if ([1, 3, 5, 7, 9].includes(hero.bond)) {
        this.#state.gold += 200000n;
        this.#state.materials.starPowder += 50;
      }
      if (hero.bond === 10) this.#state.starBond += 50;
    }
    return { ok: true, bond: hero.bond, leveledUp };
  }

  previewBulkGiftBond(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned', count: 0 };
    let bond = hero.bond;
    let exp = hero.bondExp;
    const available = Math.min(3 - hero.bondGiftsToday, this.#state.bondGifts);
    let count = 0;
    while (count < available && bond < 10) {
      exp += 20; count += 1;
      const need = 100 * (bond + 1);
      if (exp >= need) { exp -= need; bond += 1; }
    }
    const stopReason = bond >= 10 ? 'cap' : hero.bondGiftsToday + count >= 3 ? 'daily-limit' : 'no-gifts';
    return { ok: count > 0, from: hero.bond, to: bond, count, bondExp: exp, costs: { bondGifts: count }, stopReason, requiresConfirmation: false };
  }

  bulkGiftBond(name) {
    const preview = this.previewBulkGiftBond(name);
    if (!preview.ok) return { ...preview, reason: preview.reason || preview.stopReason };
    for (let i = 0; i < preview.count; i += 1) this.giftBond(name);
    return preview;
  }

  weaponUpgradeCostFor(name) {
    const hero = this.#state.heroes[name];
    return hero ? hero.weaponLevel * 20 : 0;
  }

  upgradeWeaponFor(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned' };
    if (hero.weaponLevel >= 20) return { ok: false, reason: 'cap' };
    const cost = hero.weaponLevel * 20;
    if (this.#state.materials.starIron < cost) return { ok: false, reason: 'materials', shortfall: cost - this.#state.materials.starIron };
    this.#state.materials.starIron -= cost;
    hero.weaponLevel += 1;
    this.recomputePartyStats();
    return { ok: true, level: hero.weaponLevel };
  }

  previewBulkUpgradeWeapon(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned', count: 0 };
    const from = hero.weaponLevel;
    let to = from;
    let iron = this.#state.materials.starIron;
    let spent = 0;
    while (to < 20) {
      const cost = to * 20;
      if (iron < cost) break;
      iron -= cost; spent += cost; to += 1;
    }
    return { ok: to > from, from, to, count: to - from, costs: { starIron: spent }, stopReason: to >= 20 ? 'cap' : 'materials', requiresConfirmation: false };
  }

  bulkUpgradeWeapon(name) {
    const preview = this.previewBulkUpgradeWeapon(name);
    if (!preview.ok) return { ...preview, reason: preview.reason || preview.stopReason };
    for (let i = 0; i < preview.count; i += 1) this.upgradeWeaponFor(name);
    return preview;
  }

  promoteWeaponFor(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned' };
    if (hero.weaponStar >= 5) return { ok: false, reason: 'maxed' };
    const next = hero.weaponStar + 1;
    const cost = BLUEPRINT_COST[next];
    if (this.#state.weaponBlueprint < cost) return { ok: false, reason: 'blueprint', shortfall: cost - this.#state.weaponBlueprint };
    this.#state.weaponBlueprint -= cost;
    hero.weaponStar = next;
    this.recomputePartyStats();
    return { ok: true, star: next };
  }

  weaponPromotionCostFor(name) {
    const hero = this.#state.heroes[name];
    return !hero || hero.weaponStar >= 5 ? 0 : BLUEPRINT_COST[hero.weaponStar + 1];
  }

  previewBulkPromoteWeapon(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned', count: 0 };
    const from = hero.weaponStar;
    let to = from;
    let blueprints = this.#state.weaponBlueprint;
    let spent = 0;
    const steps = [];
    while (to < 5) {
      const cost = BLUEPRINT_COST[to + 1];
      if (blueprints < cost) break;
      blueprints -= cost; spent += cost;
      steps.push({ from: to, to: to + 1, blueprints: cost });
      to += 1;
    }
    return { ok: to > from, from, to, count: to - from, costs: { blueprints: spent }, steps, multiplierFrom: WEAPON_STAR_MUL[from], multiplierTo: WEAPON_STAR_MUL[to], stopReason: to >= 5 ? 'cap' : 'blueprint', requiresConfirmation: true };
  }

  bulkPromoteWeapon(name) {
    const preview = this.previewBulkPromoteWeapon(name);
    if (!preview.ok) return { ...preview, reason: preview.reason || preview.stopReason };
    for (let i = 0; i < preview.count; i += 1) this.promoteWeaponFor(name);
    return preview;
  }

  claimDexMilestone(count) {
    const reward = DEX_MILESTONES[count];
    if (!reward) return { ok: false };
    if (this.#state.claimedDexMilestones.includes(count)) return { ok: false, reason: 'claimed' };
    const owned = Object.keys(this.#state.heroes).length;
    if (owned < count) return { ok: false, reason: 'not-enough' };
    if (reward.starBond) this.#state.starBond += reward.starBond;
    if (reward.gold) this.#state.gold += reward.gold;
    if (reward.memoryStars) this.#state.memoryStars += reward.memoryStars;
    this.#state.claimedDexMilestones.push(count);
    return { ok: true, reward };
  }

  exchangeMemoryStarsForShard(rarity) {
    const cost = 100;
    if (this.#state.memoryStars < cost) return { ok: false, shortfall: cost - this.#state.memoryStars };
    this.#state.memoryStars -= cost;
    this.#state.shardPool[rarity] += 1;
    return { ok: true };
  }

  exchangeMemoryStarsForStarPowder() {
    const cost = 30;
    if (this.#state.memoryStars < cost) return { ok: false, shortfall: cost - this.#state.memoryStars };
    this.#state.memoryStars -= cost;
    this.#state.materials.starPowder += 500;
    return { ok: true };
  }

  exchangeMemoryStarsForGold() {
    const cost = 10;
    if (this.#state.memoryStars < cost) return { ok: false, shortfall: cost - this.#state.memoryStars };
    this.#state.memoryStars -= cost;
    this.#state.gold += 500000n;
    return { ok: true };
  }

  // -------------------------------------------------------------- 별자리판
  boardUnlocked() { return this.contentUnlockStage() >= BOARD_UNLOCK_STAGE; }

  /** 다음 별의 비용. 계정의 첫 별 하나는 선물이다. 최대면 null. */
  boardCostFor(name) {
    const hero = this.#state.heroes[name];
    if (!hero || hero.board >= BOARD_MAX) return null;
    return this.#state.growthFlags.boardGift ? boardCostAt(hero.board) : { starDew: 0, starPowder: 0 };
  }

  lightBoardStar(name) {
    if (!this.boardUnlocked()) return { ok: false, reason: 'locked' };
    const hero = this.#state.heroes[name];
    if (!hero) return { ok: false, reason: 'not-owned' };
    const cost = this.boardCostFor(name);
    if (!cost) return { ok: false, reason: 'maxed' };
    const m = this.#state.materials;
    for (const key of ['starDew', 'starPowder']) if (m[key] < cost[key]) return { ok: false, reason: key, shortfall: cost[key] - m[key] };
    m.starDew -= cost.starDew; m.starPowder -= cost.starPowder;
    if (cost.starPowder) this.#trackMission('powderSpend', cost.starPowder);
    this.#state.growthFlags.boardGift = true;
    hero.board += 1;
    this.recomputePartyStats();
    return { ok: true, board: hero.board, cost };
  }

  bulkLightBoard(name) {
    let count = 0, result;
    while ((result = this.lightBoardStar(name)).ok) count += 1;
    return count ? { ok: true, count, board: this.#state.heroes[name].board } : result;
  }

  /** 10번째 별의 특성. 처음 고를 때는 무료, 바꿀 때는 기억의 별을 쓴다. */
  chooseBoardTrait(name, index) {
    const hero = this.#state.heroes[name];
    if (!hero || hero.board < 10 || ![0, 1].includes(index)) return { ok: false, reason: 'locked' };
    if (hero.boardTrait === index) return { ok: false, reason: 'same' };
    return this.#payTraitChange(hero, 'boardTrait', index);
  }

  /** 20번째 별: 'both'는 나머지 특성 추가, 'boost'는 고른 특성 1.5배. */
  chooseBoardMaster(name, mode) {
    const hero = this.#state.heroes[name];
    if (!hero || hero.board < BOARD_MAX || hero.boardTrait === null || !['both', 'boost'].includes(mode)) return { ok: false, reason: 'locked' };
    if (hero.boardMaster === mode) return { ok: false, reason: 'same' };
    return this.#payTraitChange(hero, 'boardMaster', mode);
  }

  #payTraitChange(hero, field, value) {
    const cost = hero[field] === null ? 0 : BOARD_TRAIT_RESET_COST;
    if (this.#state.memoryStars < cost) return { ok: false, reason: 'memoryStars', shortfall: cost - this.#state.memoryStars };
    this.#state.memoryStars -= cost;
    hero[field] = value;
    this.recomputePartyStats();
    return { ok: true, cost };
  }

  // -------------------------------------------------------------- 별무리 공명
  resonance() {
    const info = resonanceOf(this.#state.heroes);
    const rewards = Object.entries(RESONANCE_REWARDS).map(([at, starBond]) => ({ at: Number(at), starBond,
      reached: info.unlocked && info.total >= Number(at), claimed: this.#state.claimedResonance.includes(Number(at)) }));
    return { ...info, rewards };
  }

  claimResonance(at) {
    const reward = this.resonance().rewards.find(r => r.at === at);
    if (!reward || !reward.reached || reward.claimed) return { ok: false };
    this.#state.claimedResonance.push(at);
    this.#state.starBond += reward.starBond;
    return { ok: true, starBond: reward.starBond };
  }

  // -------------------------------------------------------------- 변이 별길
  mutationUnlocked() { return this.#state.tierProgress.normal.maxStageCleared >= 10 || this.#state.unlocked.hardTier; }

  /** 현재 본편 구간에 적용 중인 변이 id. 없으면 null(맑은 별길). */
  activeMutation() {
    const segment = this.mutationUnlocked() ? mutationSegment(this.#state.difficultyTier, this.#battle.stage) : null;
    return segment ? this.#state.mutations.choice[segment.key] || null : null;
  }

  mutationStatus() {
    const segment = mutationSegment(this.#state.difficultyTier, this.#battle.stage);
    if (!segment || !this.mutationUnlocked()) return null;
    const { engraved } = this.#state.mutations;
    return { ...segment, active: this.activeMutation(), engravedCount: engraved.length,
      options: segment.choices.map(id => ({ id, ...MUTATIONS[id], engraved: engraved.includes(`${segment.key}:${id}`) })) };
  }

  /** 현재 구간의 변이를 바꾸고 구간 첫 스테이지에서 다시 시작한다. null은 맑은 별길. */
  chooseMutation(id) {
    const segment = this.mutationUnlocked() ? mutationSegment(this.#state.difficultyTier, this.#battle.stage) : null;
    if (!segment) return { ok: false, reason: 'locked' };
    if (id !== null && !segment.choices.includes(id)) return { ok: false, reason: 'invalid' };
    if (id === this.activeMutation()) return { ok: false, reason: 'same' };
    if (id === null) delete this.#state.mutations.choice[segment.key];
    else this.#state.mutations.choice[segment.key] = id;
    const b = this.#battle;
    b.stage = segment.start;
    Object.assign(b, this.#tierStats(this.#state.difficultyTier, segment.start));
    b.enemyHp = b.enemyMaxHp;
    b.elapsedMs = 0; b.consecutiveLosses = 0;
    this.recomputePartyStats();
    b.partyHp = b.partyMaxHp;
    this.#resetBattleEffects(b);
    this.#snapshotTierProgress();
    return { ok: true, stage: b.stage, name: id ? MUTATIONS[id].name : '맑은 별길' };
  }

  /** 현재 변이에서 승리 예측이 가장 높은 편성을 고른다. 실제 편성은 바꾸지 않는다. */
  recommendMutationParty() {
    const original = this.#state.party;
    const ranked = Object.keys(this.#state.heroes).sort((a, b) => this.#heroPower(b) - this.#heroPower(a));
    if (!ranked.length) return null;
    const isPhys = name => ['전사', '사수'].includes(heroRoleOf(name));
    const shapes = [[1, 1, 0, 3], [1, 1, 3, 0], [3, 0, 2, 0], [3, 0, 0, 2], [1, 2, 2, 0], [1, 2, 0, 2], [2, 1, 2, 0], [0, 2, 3, 0], [0, 0, 3, 2], [1, 0, 4, 0]];
    const parties = shapes.map(([guard, support, phys, mage]) => {
      const picks = [];
      const take = (test, count) => ranked.filter(n => !picks.includes(n) && test(n)).slice(0, count).forEach(n => picks.push(n));
      take(n => heroRoleOf(n) === '수호', guard); take(n => heroRoleOf(n) === '지원', support);
      take(isPhys, phys); take(n => heroRoleOf(n) === '술사', mage); take(() => true, 5 - picks.length);
      return this.#autoAssignRows(picks);
    });
    try {
      let best = null;
      for (const party of [original, ...parties]) {
        if (!party.some(Boolean)) continue;
        this.#state.party = party;
        const score = this.#battleForecastRace().winProduct;
        if (!best || score > best.score) best = { party, score };
      }
      return { party: best.party, changed: best.party !== original };
    } finally {
      this.#state.party = original;
      this.recomputePartyStats();
    }
  }

  applyMutationParty() {
    const pick = this.recommendMutationParty();
    if (!pick?.changed) return { ok: false };
    this.#state.party = pick.party;
    this.recomputePartyStats();
    return { ok: true, names: pick.party.filter(Boolean).map(slot => slot.name) };
  }

  // -------------------------------------------------------------- 전용 무기 각성
  awakeningUnlocked() { return this.#state.tower.floor > AWAKEN_TOWER_FLOOR; }
  #isAwakened(hero, star) { return !!hero && hero.weaponStar >= star && this.awakeningUnlocked(); }
  #partyAwakened(b, name) {
    return (b.combat?.party || this.#state.party).some(slot => slot?.name === name) && this.#isAwakened((b.combat?.heroes || this.#state.heroes)[name], 5);
  }

  weaponInfoFor(name) {
    const hero = this.#state.heroes[name];
    if (!hero) return null;
    const raw = hero.weaponLevel * 0.02 * WEAPON_STAR_MUL[hero.weaponStar];
    return { capped: raw >= WEAPON_CAP.normal, cooldownCut: this.#isAwakened(hero, 3), awakened: this.#isAwakened(hero, 5) && name in AWAKENINGS,
      effect: AWAKENINGS[name] || null, unlocked: this.awakeningUnlocked() };
  }

  // -------------------------------------------------------------- 마을 건물
  buildingUpgradeCost(building) {
    const level = this.#state.buildings[building];
    return this.buildingUpgradeCostAt(building, level);
  }

  buildingUpgradeCostAt(building, level) {
    const base = BUILDING_BASE[building];
    const mul = Math.pow(1.32, level - 1);
    const starIron = level >= 5 ? Math.round(base.starIron * mul) : 0;
    return { wood: Math.round(base.wood * mul), stone: Math.round(base.stone * mul), starIron };
  }

  buildingUpgradeTimeMs(building) {
    const level = this.#state.buildings[building];
    return this.buildingUpgradeTimeMsAt(level);
  }

  buildingUpgradeTimeMsAt(level) {
    return Math.round(5 * 60 * 1000 * Math.pow(1.32, level - 1));
  }

  buildingInstantFinishCost(now = Date.now()) {
    const q = this.#state.buildingQueue;
    if (!q) return { ok: false, reason: 'none', gems: 0n, remainingMs: 0 };
    const remainingMs = Math.max(0, q.completeAt - now);
    if (remainingMs <= 0) return { ok: false, reason: 'ready', gems: 0n, remainingMs: 0, building: q.building };
    return { ok: true, building: q.building, remainingMs, gems: BigInt(Math.max(1, Math.ceil(remainingMs / 60000))) };
  }

  instantFinishBuilding(now = Date.now()) {
    const quote = this.buildingInstantFinishCost(now);
    if (!quote.ok) return quote;
    if (this.#state.gems < quote.gems) return { ...quote, ok: false, reason: 'gems', shortfall: quote.gems - this.#state.gems };
    this.#state.gems -= quote.gems;
    this.#state.buildings[quote.building] += 1;
    this.#journalProgress('building', 1);
    this.#state.buildingQueue = null;
    this.recomputePartyStats();
    return { ok: true, building: quote.building, level: this.#state.buildings[quote.building], cost: quote.gems };
  }

  previewBulkUpgradeBuilding(building) {
    if (!(building in this.#state.buildings)) return { ok: false, reason: 'unknown', count: 0 };
    if (this.#state.buildingQueue) return { ok: false, reason: 'queue', count: 0 };
    const from = this.#state.buildings[building];
    let to = from;
    let wood = this.#state.materials.wood;
    let stone = this.#state.materials.stone;
    let starIron = this.#state.materials.starIron;
    let gems = this.#state.gems;
    const costs = { wood: 0, stone: 0, starIron: 0, gems: 0n };
    const steps = [];
    let stopReason = 'cap';
    while (to < 20) {
      const materialCost = this.buildingUpgradeCostAt(building, to);
      const gemCost = BigInt(Math.max(1, Math.ceil(this.buildingUpgradeTimeMsAt(to) / 60000)));
      if (wood < materialCost.wood || stone < materialCost.stone || starIron < materialCost.starIron) { stopReason = 'materials'; break; }
      if (gems < gemCost) { stopReason = 'gems'; break; }
      wood -= materialCost.wood; stone -= materialCost.stone; starIron -= materialCost.starIron; gems -= gemCost;
      costs.wood += materialCost.wood; costs.stone += materialCost.stone; costs.starIron += materialCost.starIron; costs.gems += gemCost;
      steps.push({ from: to, to: to + 1, ...materialCost, gems: gemCost });
      to += 1;
    }
    return { ok: to > from, from, to, count: to - from, costs, steps, stopReason, requiresConfirmation: true };
  }

  bulkUpgradeBuilding(building) {
    const preview = this.previewBulkUpgradeBuilding(building);
    if (!preview.ok) return { ...preview, reason: preview.reason || preview.stopReason };
    const m = this.#state.materials;
    m.wood -= preview.costs.wood; m.stone -= preview.costs.stone; m.starIron -= preview.costs.starIron;
    this.#state.gems -= preview.costs.gems;
    this.#state.buildings[building] = preview.to;
    this.#journalProgress('building', preview.count);
    this.recomputePartyStats();
    return preview;
  }

  startBuildingUpgrade(building) {
    if (this.#state.buildingQueue) return { ok: false, reason: 'busy' };
    if (this.#state.buildings[building] >= 20) return { ok: false, reason: 'cap' };
    const cost = this.buildingUpgradeCost(building);
    const m = this.#state.materials;
    if (m.wood < cost.wood || m.stone < cost.stone || m.starIron < cost.starIron) return { ok: false, reason: 'materials', cost };
    m.wood -= cost.wood; m.stone -= cost.stone; m.starIron -= cost.starIron;
    const completeAt = Date.now() + this.buildingUpgradeTimeMs(building);
    this.#state.buildingQueue = { building, completeAt };
    return { ok: true, completeAt };
  }

  collectBuildingUpgrade() {
    const q = this.#state.buildingQueue;
    if (!q) return { ok: false, reason: 'none' };
    if (Date.now() < q.completeAt) return { ok: false, reason: 'pending', remainingMs: q.completeAt - Date.now() };
    this.#state.buildings[q.building] += 1;
    this.#journalProgress('building', 1);
    this.#state.buildingQueue = null;
    this.recomputePartyStats();
    return { ok: true, building: q.building, level: this.#state.buildings[q.building] };
  }

  idleCapHours() {
    return 12 + 0.5 * (this.#state.buildings.observatory - 1);
  }

  // -------------------------------------------------------------- 방치 보상·순찰
  #defaultIdleStage() {
    const max = Math.max(1, this.#battle.maxStageCleared || 1);
    for (let stage = Math.min(49, max); stage >= 1; stage -= 1) if (stage % 5 !== 0) return stage;
    return 1;
  }

  #idleSnapshot(stage = this.#state.idle.idleStage || this.#defaultIdleStage()) {
    const safeStage = this.canSetIdleStage(stage) ? stage : this.#defaultIdleStage();
    return { stage: safeStage, goldPerKill: this.#statsAtStage(safeStage).reward.toString() };
  }

  #markActive(now = Date.now()) {
    const idle = this.#state.idle;
    if (idle.pending) return;
    idle.startedAt = now;
    idle.lastActiveAt = now;
    idle.maxSeenAt = Math.max(Number(idle.maxSeenAt || 0), now);
    idle.rewardSnapshot = this.#idleSnapshot();
  }

  canSetIdleStage(stage) {
    return Number.isInteger(stage) && stage >= 1 && stage <= this.#battle.maxStageCleared && stage % 5 !== 0;
  }

  availablePatrolStages() {
    const result = [];
    for (let stage = 1; stage <= Math.min(49, this.#battle.maxStageCleared); stage += 1) if (stage % 5 !== 0) result.push(stage);
    return result;
  }

  previewIdleReward(minutes, stage = this.#state.idle.idleStage || this.#defaultIdleStage()) {
    const safeMinutes = Math.max(0, Math.floor(minutes));
    const previewStage = Math.max(1, Math.min(49, Number.isInteger(stage) ? stage : this.#defaultIdleStage()));
    const snapshot = { stage: previewStage, goldPerKill: this.#statsAtStage(previewStage).reward.toString() };
    const gold = (BigInt(snapshot.goldPerKill) * 18n * BigInt(safeMinutes)) / 100n;
    const powderPerMinute = Math.min(43, 3 + Math.floor(snapshot.stage * .8));
    const woodPerMinute = Math.min(11, 2 + Math.floor(snapshot.stage * .18));
    const stonePerMinute = Math.min(7, 1 + Math.floor(snapshot.stage * .12));
    const tiers = this.#state.tierProgress;
    const { idleMul } = DIFFICULTY_TIERS[tiers.hard.maxStageCleared >= 10 ? 'hard' : tiers.normal.maxStageCleared >= 10 ? 'normal' : 'easy'];
    const rawExp = Math.max(1, Math.floor(snapshot.stage / 10)) * safeMinutes * idleMul;
    const expCap = Math.max(1, Math.floor(requiredExp(this.#state.account.level) * .35));
    return { gold: gold * BigInt(idleMul), starPowder: powderPerMinute * safeMinutes * idleMul, wood: woodPerMinute * safeMinutes * idleMul,
      stone: stonePerMinute * safeMinutes * idleMul, accountExp: Math.min(rawExp, expCap) };
  }

  prepareIdleReward(now = Date.now()) {
    const idle = this.#state.idle;
    if (idle.pending) return idle.pending;
    if (this.#battle.maxStageCleared < 10) {
      const f=this.#state.stars;
      if (!this.#battle.maxStageCleared || f.claimed) return null;
      const start=Math.max(idle.startedAt,idle.maxSeenAt||0);
      const minutes=Math.floor((now-start)/MINUTE_MS);
      if(minutes>=1){
        f.minutes=Math.min(30,f.minutes+minutes);
        record(this.#state,'patrol','첫 순찰 · 별바람 초원');
        this.#markActive(now);
        try {localStorage.setItem(SAVE_KEY,this.exportSaveText());}
        catch {return {error:'save-failed'};}
      }
      return null;
    }
    const last = Number(idle.startedAt || idle.lastActiveAt || now);
    const maxSeen = Number(idle.maxSeenAt || last);
    if (!Number.isFinite(last) || now < last || now < maxSeen) {
      idle.startedAt = now;
      idle.lastActiveAt = now;
      idle.maxSeenAt = now;
      idle.rewardSnapshot = this.#idleSnapshot();
      this.saveGame();
      return { error: 'clock-reversal' };
    }
    const elapsedMinutes = Math.floor((now - last) / MINUTE_MS);
    if (elapsedMinutes < 1) return null;
    const capMinutes = Math.floor(this.idleCapHours() * 60);
    const acceptedMinutes = Math.min(elapsedMinutes, capMinutes);
    const snapshot = idle.rewardSnapshot || this.#idleSnapshot();
    const rewards = this.previewIdleReward(acceptedMinutes, snapshot.stage);
    const settlementId = `${last}:${now}:${snapshot.stage}`;
    idle.pending = { id: settlementId, settlementId, startAt: last, endAt: now, elapsedMinutes,
      creditedMinutes: acceptedMinutes, acceptedMinutes, capMinutes, capReached: elapsedMinutes > capMinutes,
      capped: elapsedMinutes > capMinutes, stage: snapshot.stage, reward: rewards, rewards, createdAt: now };
    idle.pendingIdleReward = idle.pending;
    idle.maxSeenAt = Math.max(maxSeen, now);
    this.saveGame();
    return idle.pending;
  }

  claimIdleReward() {
    const idle = this.#state.idle;
    const pending = idle.pending;
    if (!pending || pending.settlementId === idle.lastSettlementId) return { ok: false, reason: 'none' };
    const r = pending.rewards;
    this.#state.gold += BigInt(r.gold);
    this.#state.materials.starPowder += r.starPowder;
    this.#state.materials.wood += r.wood;
    this.#state.materials.stone += r.stone;
    this.#addAccountExp(r.accountExp);
    idle.lastSettlementId = pending.settlementId;
    idle.lastIdleClaimAt = Date.now();
    idle.startedAt = Date.now();
    idle.lastActiveAt = Date.now();
    idle.totalClaimedMinutes += pending.acceptedMinutes;
    idle.pending = null;
    idle.pendingIdleReward = null;
    idle.rewardSnapshot = this.#idleSnapshot();
    this.#journalProgress('idleClaim', 1);
    this.saveGame();
    return { ok: true, ...pending };
  }

  setIdleStage(stage) {
    if (this.#state.idle.pending) return { ok: false, reason: 'pending' };
    if (!this.canSetIdleStage(stage)) return { ok: false, reason: 'invalid' };
    const from = this.#state.idle.idleStage || this.#defaultIdleStage();
    this.#state.idle.idleStage = stage;
    this.#state.idle.startedAt = Date.now();
    this.#state.idle.lastActiveAt = Date.now();
    this.#state.idle.rewardSnapshot = this.#idleSnapshot(stage);
    return { ok: true, from, stage };
  }

  // -------------------------------------------------------------- 정령 파견대
  dispatchSlots() { return this.#state.buildings.hall >= 10 ? 2 : 1; }

  #dispatchCondition(type, heroes) {
    const roles = new Set(heroes.map(heroRoleOf));
    const elements = new Set(heroes.map(heroElementOf));
    if (type === 'powder') return roles.size >= 2;
    if (type === 'supply') return elements.has('숲') || roles.has('수호');
    if (type === 'bond') return elements.size >= 2;
    if (type === 'forge') return roles.has('전사') || roles.has('사수');
    return false;
  }

  dispatchPreview(type, heroes) {
    const def = DISPATCH_TYPES[type];
    if (!def) return null;
    const conditionMet = this.#dispatchCondition(type, heroes);
    const rate = conditionMet ? 1 : .8;
    const tier = Math.max(1, Math.min(5, Math.ceil(this.#battle.maxStageCleared / 10)));
    const reward = type === 'powder' ? { starPowder: Math.floor((80 + 40 * tier) * rate) }
      : type === 'supply' ? { wood: Math.floor((100 + 50 * tier) * rate), stone: Math.floor((60 + 30 * tier) * rate) }
        : type === 'bond' ? { bondGifts: 1, gold: (this.#statsAtStage(Math.min(49, this.#defaultIdleStage())).reward * 18n * 30n * BigInt(Math.floor(rate * 100))) / 10000n }
          : { starIron: Math.floor((5 + 3 * tier) * rate) };
    return { ...def, conditionMet, rate, reward };
  }

  startDispatch(slot, type, heroes, now = Date.now()) {
    if (this.#battle.maxStageCleared < 20) return { ok: false, reason: 'locked' };
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.dispatchSlots() || this.#state.dispatch.slots[slot]) return { ok: false, reason: 'slot' };
    if (!Array.isArray(heroes) || heroes.length !== 2 || heroes[0] === heroes[1] || heroes.some(n => !this.#state.heroes[n])) return { ok: false, reason: 'heroes' };
    const occupied = this.#state.dispatch.slots.filter(Boolean).flatMap(d => d.heroes);
    if (heroes.some(n => occupied.includes(n))) return { ok: false, reason: 'duplicate' };
    const preview = this.dispatchPreview(type, heroes);
    if (!preview) return { ok: false, reason: 'type' };
    const id = `${now}:${slot}:${type}:${heroes.join('-')}`;
    this.#state.dispatch.slots[slot] = { id, type, heroes: [...heroes], startedAt: now, completeAt: now + preview.hours * 3600000, preview, claimed: false };
    this.saveGame();
    return { ok: true, dispatch: this.#state.dispatch.slots[slot] };
  }

  claimDispatch(slot, now = Date.now()) {
    const d = this.#state.dispatch.slots[slot];
    if (!d || d.claimed || now < d.completeAt) return { ok: false, reason: !d ? 'none' : 'pending' };
    if (!Number.isFinite(d.startedAt) || !Number.isFinite(d.completeAt) || d.completeAt <= d.startedAt || now < d.startedAt) {
      this.#state.dispatch.slots[slot] = null;
      this.saveGame();
      return { ok: false, reason: 'clock' };
    }
    const daily = this.#state.dispatch;
    if (daily.claimsToday >= 4) return { ok: false, reason: 'daily-cap' };
    const reward = { ...d.preview.reward };
    if (d.type === 'bond' && daily.bondGiftClaimsToday >= 1) return { ok: false, reason: 'rare-cap' };
    if (d.type === 'forge' && daily.starIronClaimsToday >= 1) return { ok: false, reason: 'rare-cap' };
    this.#grantSimpleReward(reward);
    daily.claimsToday += 1;
    if (reward.bondGifts) daily.bondGiftClaimsToday += 1;
    if (reward.starIron && d.type === 'forge') daily.starIronClaimsToday += 1;
    d.claimed = true;
    this.#state.dispatch.slots[slot] = null;
    this.#state.content.dispatches += 1;
    this.#journalProgress('dispatch', 1);
    this.saveGame();
    return { ok: true, reward, type: d.type };
  }

  cancelDispatch(slot, now = Date.now()) {
    const d = this.#state.dispatch.slots[slot];
    if (!d) return { ok: false, reason: 'none' };
    const reward = {};
    this.#state.dispatch.slots[slot] = null;
    this.saveGame();
    return { ok: true, reward };
  }

  #grantSimpleReward(reward) {
    if (reward.gold) this.#state.gold += BigInt(reward.gold);
    if (reward.starPowder) this.#state.materials.starPowder += reward.starPowder;
    if (reward.wood) this.#state.materials.wood += reward.wood;
    if (reward.stone) this.#state.materials.stone += reward.stone;
    if (reward.starIron) this.#state.materials.starIron += reward.starIron;
    if (reward.bondGifts) this.#state.bondGifts += reward.bondGifts;
    if (reward.starBond) this.#state.starBond += reward.starBond;
  }

  // -------------------------------------------------------------- 보스 회상전
  unlockedBossMemories() { return [10, 20, 30, 40, 50].filter(stage => this.#state.clearedStages.includes(stage)); }

  attemptBossMemory(stage, { practice = false, rewardChoice = 'gold' } = {}) {
    if (!this.unlockedBossMemories().includes(stage)) return { ok: false, reason: 'locked' };
    if (!practice && this.#state.bossMemory.weekly.rewardClaims >= 3) return { ok: false, reason: 'weekly-cap' };
    const hp = this.#statsAtStage(stage).hp;
    const attack = this.effectiveAttack();
    const clearTime = Math.max(1, Math.ceil(Number(hp / (attack > 0n ? attack : 1n)) * .8));
    const success = this.#battleForecastWindow(hp).verdict === '예상 승리';
    if (!success) return { ok: true, success: false, practice };
    const memory = this.#state.bossMemory;
    const previousBest = memory.lifetimeBest[stage];
    memory.lifetimeBest[stage] = previousBest ? Math.min(previousBest, clearTime) : clearTime;
    const weeklyBest = memory.weekly.bestMsByStage[stage];
    memory.weekly.bestMsByStage[stage] = weeklyBest ? Math.min(weeklyBest, clearTime * 1000) : clearTime * 1000;
    let reward = {};
    if (!practice) {
      memory.weekly.rewardClaims += 1;
      reward = rewardChoice === 'powder' ? { starPowder: 100 + stage * 10 } : { gold: this.#statsAtStage(stage).reward * 2n };
      this.#grantSimpleReward(reward);
    }
    if (!memory.firstClaimedStages.includes(stage)) {
      memory.firstClaimedStages.push(stage);
      const first = { starPowder: 100 + stage * 10, bondGifts: 1 };
      this.#grantSimpleReward(first);
      reward.first = first;
    }
    this.#journalProgress('bossMemory', 1);
    this.saveGame();
    return { ok: true, success: true, practice, clearTime, newBest: !previousBest || clearTime < previousBest, reward };
  }

  // -------------------------------------------------------------- 성장 기록·복귀 일지
  growthRecords() {
    const heroes = Object.entries(this.#state.heroes);
    const records = [
      { id: 'collect10', label: '정령 10종 획득', done: heroes.length >= 10, reward: { gold: 1000000n } },
      { id: 'common4', label: 'Common 정령 4성 달성', done: heroes.some(([n,h]) => heroRarityOf(n) === 'common' && h.star >= 4), reward: { starPowder: 500 } },
      { id: 'fiveElements', label: '서로 다른 5속성으로 일반 스테이지 승리', done: this.#state.growthFlags.fiveElementWin, reward: { gold: 2000000n } },
      { id: 'boss5', label: '보스 5종 회상 클리어', done: this.#state.bossMemory.firstClaimedStages.length >= 5, reward: { bondGifts: 2 } },
      { id: 'build30', label: '건물 총합 Lv.30', done: Object.values(this.#state.buildings).reduce((a,b) => a+b, 0) >= 30, reward: { starPowder: 700 } },
      { id: 'idle100', label: '방치 보상 100시간 수령', done: this.#state.idle.totalClaimedMinutes >= 6000, reward: { starBond: 200 } }
    ];
    return records.map(r => ({ ...r, claimed: this.#state.growthRecordsClaimed.includes(r.id) }));
  }

  claimGrowthRecord(id) {
    const record = this.growthRecords().find(r => r.id === id);
    if (!record || !record.done || record.claimed) return { ok: false };
    this.#grantSimpleReward(record.reward);
    this.#state.growthRecordsClaimed.push(id);
    return { ok: true, reward: record.reward };
  }

  #prepareReturnJournal(now = Date.now()) {
    const j = this.#state.returnJournal;
    const last = Number(this.#state.idle.startedAt || this.#state.idle.lastActiveAt || now);
    if (!j.active && now - last >= 72 * 3600000 && now - Number(j.lastTriggeredAt || 0) >= 30 * DAY_MS) {
      this.#state.returnJournal = { active: true, startedAt: now, expiresAt: now + 14 * DAY_MS, lastTriggeredAt: now,
        progress: { idleClaim: 0, heroGrowth: 0, stageKill: 0, bounty: 0, building: 0, dispatch: 0, bossMemory: 0 }, claimed: false };
    }
  }

  #journalProgress(key, amount) {
    const j = this.#state.returnJournal;
    if (!j.active || j.claimed || Date.now() > j.expiresAt) return;
    j.progress[key] = (j.progress[key] || 0) + amount;
  }

  returnJournalStatus() {
    const j = this.#state.returnJournal;
    if (j.active && Date.now() > j.expiresAt) { j.active = false; j.progress = {}; }
    const targets = { idleClaim: 1, heroGrowth: 3, stageKill: 10, bounty: 2, building: 1, dispatch: 2, bossMemory: 1 };
    return { ...j, targets, complete: j.active && Object.entries(targets).every(([k,v]) => (j.progress[k] || 0) >= v) };
  }

  claimReturnJournal() {
    const status = this.returnJournalStatus();
    if (!status.complete || status.claimed) return { ok: false };
    this.#state.starBond += 300;
    this.#state.returnJournal.claimed = true;
    this.#state.returnJournal.active = false;
    return { ok: true, reward: { starBond: 300 } };
  }

  // -------------------------------------------------------------- 특수 던전
  setExpeditionSelection(material) {
    this.#state.dungeons.expedition.selected = material;
  }

  runExpedition() {
    const d = this.#state.dungeons.expedition;
    if (d.usesToday <= 0) return { ok: false, reason: 'uses' };
    d.usesToday -= 1;
    const tier = Math.min(5, Math.ceil(this.#state.buildings.observatory / 4));
    const amount = Math.round(120 * Math.pow(1.55, tier - 1));
    const materials = this.#state.materials;
    const selected = d.selected;
    ['wood', 'stone', 'starIron', 'starDew'].forEach(mat => {
      materials[mat] += mat === selected ? amount : Math.round(amount * 0.25);
    });
    return { ok: true, amount, selected };
  }

  runSanctuary() {
    const d = this.#state.dungeons.sanctuary;
    if (d.usesWeek <= 0) return { ok: false, reason: 'uses' };
    d.usesWeek -= 1;
    const tier = Math.min(5, Math.ceil(this.#state.buildings.observatory / 4));
    const gain = [0, 300, 600, 1200, 2500, 5000][tier];
    this.#state.materials.starDew += gain;
    return { ok: true, gain };
  }

  runArmory() {
    const d = this.#state.dungeons.armory;
    if (d.usesWeek <= 0) return { ok: false, reason: 'uses' };
    d.usesWeek -= 1;
    const gain = 80 + Math.floor(Math.random() * 346);
    this.#state.materials.starIron += gain;
    const legendaryBonus = Math.random() < 0.01;
    const blueprint = legendaryBonus ? 2 : 1;
    this.#state.weaponBlueprint += blueprint;
    return { ok: true, gain, blueprint, legendaryBonus };
  }

  // -------------------------------------------------------------- 현상 수배
  attemptBounty(type) {
    if (!this.#state.unlocked.bounty) return { ok: false, reason: 'locked' };
    const b = this.#state.bounty[type];
    if (b.usesToday <= 0) return { ok: false, reason: 'uses' };
    b.usesToday -= 1;
    const forecast = this.#battleForecastWindow();
    if (forecast.verdict !== '예상 승리') return { ok: true, success: false };
    let reward = {};
    if (type === 'gold') {
      const g = this.#battle.reward * 3n;
      this.#state.gold += g;
      reward = { gold: g };
    } else if (type === 'exp') {
      const { base, gainMul } = DIFFICULTY_TIERS[this.#state.difficultyTier];
      const e = (base + this.#battle.stage) * 15 * gainMul;
      this.#addAccountExp(e);
      reward = { exp: e };
    } else if (type === 'starIron') {
      const s = 20 + Math.floor(this.#battle.stage / 2);
      this.#state.materials.starIron += s;
      reward = { starIron: s };
    }
    this.#trackMission('bountyWins', 1);
    this.#journalProgress('bounty', 1);
    return { ok: true, success: true, reward };
  }

  // -------------------------------------------------------------- 별자리 탑
  towerElementRequirement(_floor) {
    // 속성 제한은 속성별 로스터가 충분해지는 후속 콘텐츠 시점까지 보류한다.
    return null;
  }

  towerPartyRequirement(floor) {
    const roles = ['수호', '전사', '사수', '술사', '지원'];
    return { kind: 'role', role: roles[Math.floor((floor - 1) / 10) % roles.length], count: 1 };
  }

  /** 별자리 탑 라이브 전투를 시작한다. 현재 구간의 역할 편성 조건을 검증하되 승패는 판정하지 않는다 —
   * 이후 tickAdventure()가 매 0.8초(2배속 0.4초)마다 tickSubBattle()을 호출해 실제로 겨룬다. */
  startTowerBattle() {
    if (!this.#state.unlocked.tower) return { ok: false, reason: 'locked' };
    if (this.#subBattle || this.#contentBattle) return { ok: false, reason: 'busy' };
    if (!this.hasFormedParty()) return { ok: false, reason: 'party' };
    const floor = this.#state.tower.floor;
    const requirement = this.towerPartyRequirement(floor);
    const matchingRoles = this.#state.party.filter(slot => slot && heroRoleOf(slot.name) === requirement.role).length;
    if (matchingRoles < requirement.count) {
      return { ok: false, reason: 'role', requiredRole: requirement.role, requiredCount: requirement.count };
    }
    this.recomputePartyStats();
    const enemyMaxHp = BigInt(Math.round(20000000 * Math.pow(1.09, floor - 1))); // 기존 공식 그대로
    this.#subBattle = {
      mode: 'tower', floor,
      enemyHp: enemyMaxHp, enemyMaxHp,
      partyHp: this.#battle.partyMaxHp, partyMaxHp: this.#battle.partyMaxHp,
      elapsedMs: 0, partyIndex: 0,
      ultimateCooldowns: this.#state.unlocked.ultimate ? this.#startCooldowns() : null
    };
    this.#resetBattleEffects(this.#subBattle);
    return { ok: true, floor, enemyMaxHp };
  }

  // -------------------------------------------------------------- 꿈의 미궁
  startLabyrinth({ practice = false } = {}) {
    this.#rolloverIfNeeded();
    if (this.#subBattle || this.#contentBattle || this.#state.labyrinth.active) return { ok: false, reason: 'busy' };
    if (!this.#state.unlocked.labyrinth) return { ok: false, reason: 'locked' };
    if (this.#state.labyrinth.weeklyDone && !practice) return { ok: false, reason: 'done' };
    this.#state.labyrinth = { active: true, room: 0, buffs: [], weeklyDone: this.#state.labyrinth.weeklyDone, practice, runWeek: localWeekKey(), enemyHp: this.#statsAtStage(40).hp };
    this.saveGame();
    return { ok: true };
  }

  labyrinthBuffChoices() {
    const l = this.#state.labyrinth;
    if (!l.active) return [];
    if (!Array.isArray(l.choices)) {
      const pool = LABYRINTH_BUFFS.filter(r => !l.buffs.includes(r.id));
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      l.choices = pool.slice(0, 3).map(r => r.id); this.saveGame();
    }
    return LABYRINTH_BUFFS.filter(r => l.choices.includes(r.id));
  }

  /** 미궁 런이 활성 상태일 때 현재 room(state.labyrinth.room, 0-indexed)의 라이브 전투를
   * 시작한다. chosenBuffId는 현재 방부터 적용되며 승리 후 보유 목록에 커밋된다. 유물 효과와 파티 능력치는 본편과 분리된다. */
  startLabyrinthBattle(chosenBuffId = null) {
    this.#rolloverIfNeeded();
    const l = this.#state.labyrinth;
    if (!l.active) return { ok: false, reason: 'inactive' };
    if (this.#subBattle || this.#contentBattle) return { ok: false, reason: 'busy' };
    if (!this.hasFormedParty()) return { ok: false, reason: 'party' };
    if (chosenBuffId && !this.labyrinthBuffChoices().some(r => r.id === chosenBuffId)) return { ok: false, reason: 'choice' };
    this.recomputePartyStats();
    // 쉬움 40단계 기준으로 고정한다. 본편 난이도/진행 변경으로 우회할 수 없다.
    const enemyMaxHp = typeof l.enemyHp === 'bigint' && l.enemyHp > 0n ? l.enemyHp : this.#statsAtStage(40).hp;
    this.#subBattle = {
      mode: 'labyrinth', room: l.room, pendingBuffId: chosenBuffId || null,
      enemyHp: enemyMaxHp, enemyMaxHp,
      partyHp: this.#battle.partyMaxHp, partyMaxHp: this.#battle.partyMaxHp,
      elapsedMs: 0, partyIndex: 0,
      ultimateCooldowns: this.#state.unlocked.ultimate ? this.#startCooldowns() : null
    };
    const b = this.#subBattle;
    b.combat = this.#captureContentParty(this.#state.party, 40);
    b.partyMaxHp = b.combat.partyMaxHp; b.partyHp = b.partyMaxHp;
    this.#resetBattleEffects(b);
    b.relics = relicEffects([...l.buffs, chosenBuffId].filter(Boolean));
    b.healBudget += b.partyMaxHp * BigInt(b.relics.heal) / 1000n;
    b.shield = b.partyMaxHp * BigInt(b.relics.shield) / 1000n;
    return { ok: true, room: l.room };
  }

  /** 미궁 런을 라이브 전투 없이 스스로 중단하고, 지금까지 클리어한 방 수만큼만 별가루를 받는다
   * (기존 attemptLabyrinthRoom() 패배 분기와 완전히 같은 보상 공식 — room×40). room 0에서 호출하면
   * 보상 0으로 종료된다(뷰에서 이 경우 버튼 자체를 숨긴다). */
  bankLabyrinthProgress() {
    this.#rolloverIfNeeded();
    const l = this.#state.labyrinth;
    if (!l.active) return { ok: false, reason: 'inactive' };
    if (this.#subBattle || this.#contentBattle) return { ok: false, reason: 'busy' };
    l.active = false;
    if (!l.practice) l.weeklyDone = true;
    const gained = l.practice ? 0 : l.room * 40;
    this.#state.materials.starPowder += gained;
    this.saveGame();
    return { ok: true, room: l.room, reward: { starPowder: gained } };
  }

  /** 0.8초(2배속 0.4초) 서브 배틀 틱. subBattle이 없으면 null을 반환한다. app.js의 공용
   * 배틀 타이머 → adventureView.js의 tickAdventure()가 store.subBattle이 있을 때만 호출한다. */
  tickSubBattle() {
    this.#rolloverIfNeeded();
    if (!this.#subBattle) return null;
    const b = this.#subBattle;
    const result = this.#tickBattleState(b);
    let resolved = null;
    let defeatInfo = null;
    if (b.enemyHp <= 0n) resolved = this.#resolveSubBattleWin();
    else if (b.partyHp <= 0n) defeatInfo = this.#resolveSubBattleDefeat();
    return { ...result, mode: b.mode, resolved: !!resolved, resolveResult: resolved, defeated: !!defeatInfo, defeatInfo };
  }

  /** 서브 배틀 승리 처리. 탑은 층+1(10층 단위 보상 로직은 기존 attemptTower()와 완전히 동일하게
   * 이식), 미궁은 버프 커밋+방+1(5방 완주 시 완주 보상, 기존 attemptLabyrinthRoom()과 동일).
   * 호출 후 항상 this.#subBattle = null — "다음 층/방 계속 도전"은 뷰가 곧바로
   * startTowerBattle()/startLabyrinthBattle()을 다시 호출하는 것으로 표현한다(자동 연속 전투가
   * 아니라 매번 재확인 탭을 요구한다: 자동 연속으로 두면 화면을 보지 않는 동안에도 무제한 방치로
   * 탑을 계속 오를 수 있게 되어 "직접 사냥"이라는 이번 리워크의 취지 자체를 무력화한다). */
  #resolveSubBattleWin() {
    const b = this.#subBattle;
    let out;
    if (b.mode === 'tower') {
      const floor = b.floor;
      this.#state.tower.floor = floor + 1;
      let reward = null;
      if (floor % 10 === 0 && this.#state.tower.weeklyClaimedFloor < floor) {
        this.#state.memoryStars += 5;
        this.#state.weaponBlueprint += 1;
        this.#state.tower.weeklyClaimedFloor = floor;
        reward = { memoryStars: 5, weaponBlueprint: 1 };
      }
      this.#trackMission('towerFloors', 1);
      out = { mode: 'tower', floor: this.#state.tower.floor, clearedFloor: floor, reward };
    } else {
      const l = this.#state.labyrinth;
      if (b.pendingBuffId && !l.buffs.includes(b.pendingBuffId)) l.buffs.push(b.pendingBuffId);
      delete l.choices;
      l.room += 1;
      if (l.room >= 5) {
        l.active = false;
        if (!l.practice) { l.weeklyDone = true; this.#state.starBond += 75; this.#trackMission('labyrinthRuns', 1); }
        this.#completeContent('relic');
        out = { mode: 'labyrinth', completed: true, room: l.room, reward: { starBond: l.practice ? 0 : 75 } };
      } else {
        out = { mode: 'labyrinth', completed: false, room: l.room };
      }
    }
    this.#subBattle = null;
    this.saveGame();
    return out;
  }

  /** 서브 배틀 패배 처리. 탑은 페널티 없음(같은 층 유지, 즉시 재도전 가능 — 원래도 무료
   * 재시도였다). 미궁은 기존 attemptLabyrinthRoom() 패배 분기와 완전히 동일(런 종료 + room×40
   * 별가루). 어느 쪽도 this.#battle.consecutiveLosses(메인 스테이지 전용 코메백 보너스 카운터)를
   * 건드리지 않는다 — 서브 배틀에는 코메백 보너스가 적용되지 않는다(의도적). */
  #resolveSubBattleDefeat() {
    const b = this.#subBattle;
    const forecast = b.combat ? { verdict: 'snapshot' } : this.#battleForecastRace(b.enemyMaxHp);
    let reasonText;
    if (forecast.verdict === '공격력 부족') reasonText = `공격력 부족 · 약 ${forecast.attackGapPct > 0n ? forecast.attackGapPct : 1n}% 더 필요`;
    else if (forecast.verdict === '생존력 부족') reasonText = `생존력 부족 · 약 ${forecast.hpGapPct > 0n ? forecast.hpGapPct : 1n}% 더 필요`;
    else reasonText = b.combat ? '유물 조합과 파티 성장을 확인해주세요.' : '근소한 차이로 패배(변동성)';
    const survivedSec = Math.round(b.elapsedMs / 1000);

    let out;
    if (b.mode === 'tower') {
      out = { mode: 'tower', survivedSec, reasonText, floor: b.floor };
    } else {
      const l = this.#state.labyrinth;
      l.active = false;
      if (!l.practice) l.weeklyDone = true;
      const gained = l.practice ? 0 : l.room * 40;
      this.#state.materials.starPowder += gained;
      out = { mode: 'labyrinth', survivedSec, reasonText, room: l.room, reward: { starPowder: gained } };
    }
    this.#subBattle = null;
    this.saveGame();
    return out;
  }

  /** 다음 탑 도전(현재 floor)의 사전 판정. 실제 승패를 결정하지 않는다 — 참고용 배지 전용. */
  towerForecast() {
    const floor = this.#state.tower.floor;
    const hp = BigInt(Math.round(20000000 * Math.pow(1.09, floor - 1)));
    return this.#battleForecastRace(hp);
  }

  /** 현재 미궁 방(state.labyrinth.room)의 사전 판정. 런이 비활성이면 null. */
  labyrinthForecast() {
    if (!this.#state.labyrinth.active) return null;
    return this.#battleForecastRace(this.#state.labyrinth.enemyHp ?? this.#statsAtStage(40).hp);
  }

  // -------------------------------------------------------------- 콘텐츠 확장
  contentUnlockStage() {
    return Math.max(this.#state.tierProgress.easy.maxStageCleared || 0,
      this.#state.difficultyTier === 'easy' ? this.#battle.maxStageCleared : 0,
      this.#state.unlocked.normalTier ? 50 : 0);
  }

  #completeContent(id) {
    if (this.#state.content.completed.includes(id)) return false;
    this.#state.content.completed.push(id);
    return true;
  }

  contentBadgeLabel(id) {
    if (id === 'relic') return '꿈의 유물 수집가';
    if (id === 'relay') return '두 별의 원정대';
    if (id === 'side') return '잠든 숲의 별지기';
    const e = EPISODES.find(x => x.id === id); if (e) return `${e.hero} · ${e.title}`;
    const lesson = LESSONS.find(x => `lesson-${x.id}` === id); if (lesson) return lesson.title;
    const d = DISCOVERIES.find(x => x.id === id); if (d) return d.label;
    if (id.startsWith('boss-')) return `${id.split('-')[1]}단계 · ${id.endsWith('roles') ? '다채로운 관측' : '자립하는 관측'}`;
    if (id.startsWith('weekly-')) return `${WEEKLY_RULES.find(r => r.id === id.slice(7))?.title || '별자리'} 관측가`;
    return '별빛 기록';
  }

  finishEpisode(id) {
    const e = EPISODES.find(x => x.id === id);
    if (!e || !this.#state.heroes[e.hero] || this.#state.heroes[e.hero].bond < e.bond) return { ok: false, reason: 'locked' };
    const first = this.#completeContent(id); this.saveGame(); return { ok: true, first };
  }

  discoveryAvailable(id) {
    const d = DISCOVERIES.find(x => x.id === id);
    return !!d && this.contentUnlockStage() >= 10 && (this.#state.clearedStages.includes(d.stage) || this.contentUnlockStage() >= d.stage);
  }

  claimDiscovery(id) {
    if (!this.discoveryAvailable(id)) return { ok: false, reason: 'locked' };
    const first = this.#completeContent(id); this.saveGame(); return { ok: true, first };
  }

  availableDecorations() {
    const done = this.#state.content.completed;
    const ids = ['lantern', 'seed'];
    if (done.some(x => x.startsWith('bond-'))) ids.push('book');
    if ([0, 1, 2, 3, 4].some(i => DISCOVERIES.filter(d => d.chapter === i).every(d => done.includes(d.id)))) ids.push('telescope');
    if (done.some(x => x.startsWith('boss-'))) ids.push('shield');
    if (done.includes('relay')) ids.push('flag');
    return ids;
  }

  equipContentBadge(id) {
    if (id !== null && !this.#state.content.completed.includes(id)) return { ok: false };
    this.#state.content.equippedBadge = id; this.saveGame(); return { ok: true };
  }

  decorateVillage({ theme, slots, representative }) {
    const c = this.#state.content;
    const themes = ['night', 'dawn', ...(c.completed.includes('side') ? ['forest'] : [])];
    if (!themes.includes(theme) || !Array.isArray(slots) || slots.length !== 3 || slots.some(x => x !== null && !this.availableDecorations().includes(x))) return { ok: false };
    if (new Set(slots.filter(Boolean)).size !== slots.filter(Boolean).length) return { ok: false, reason: 'duplicate' };
    if (representative !== null && !this.#state.heroes[representative]) return { ok: false };
    c.theme = theme; c.decorationSlots = [...slots]; c.representative = representative; this.saveGame(); return { ok: true };
  }

  weeklyContentInfo() {
    const actual = localWeekKey();
    const week = actual < this.#state.content.latestWeek ? this.#state.content.latestWeek : actual;
    // 날짜 문자열을 UTC로 계산하므로 로컬 DST와 무관하게 고정된 순환.
    const index = ((Math.floor(Date.parse(`${week}T00:00:00Z`) / 604800000) % WEEKLY_RULES.length) + WEEKLY_RULES.length) % WEEKLY_RULES.length;
    return { week, ...WEEKLY_RULES[index], bestMs: this.#state.content.weeklyRecords[week] || null };
  }

  #captureContentParty(party, stage, loan = false) {
    // 계산하는 동안에만 컨텍스트를 교체하고 즉시 원본 객체를 복원한다. 저장/비동기 호출 없음.
    const original = { party: this.#state.party, heroes: this.#state.heroes, account: this.#state.account, battle: this.#battle };
    try {
      this.#state.party = party.map(s => s ? { ...s } : null);
      this.#loanParty = loan;
      if (loan) {
        this.#state.heroes = Object.fromEntries(LOAN_HEROES.map(name => [name, { ...createHeroRecord(), level: 20, star: 2 }]));
        this.#state.account = { ...original.account, level: 20 };
      }
      this.#battle = { ...INITIAL_BATTLE, stage, attackLevel: loan ? 1 : original.battle.attackLevel, consecutiveLosses: 0 };
      this.recomputePartyStats();
      return { party: this.#state.party.map(s => s ? { ...s } : null), heroes: structuredClone(this.#state.heroes),
        attack: this.effectiveAttack(), partyMaxHp: this.#battle.partyMaxHp, slotShares: [...this.#battle.slotShares], stage,
        ultimate: loan || this.#state.unlocked.ultimate, ultimateMode: loan ? 'auto' : this.#state.ultimateMode };
    } finally {
      this.#loanParty = false;
      this.#state.party = original.party; this.#state.heroes = original.heroes; this.#state.account = original.account; this.#battle = original.battle;
    }
  }

  startContentBattle(kind, id = '', options = {}) {
    if (this.#contentBattle || this.#subBattle || this.#busy) return { ok: false, reason: 'busy' };
    const maxStage = this.contentUnlockStage();
    let stage = 10, hp, party = this.#state.party, lesson, weekly, relayTeams;
    if (kind === 'lesson') {
      lesson = LESSONS.find(x => x.id === id);
      if (maxStage < 10 || !lesson) return { ok: false, reason: 'locked' };
      party = options.party;
      if (!Array.isArray(party) || party.length !== 5 || party.some(s => s && (!LOAN_HEROES.includes(s.name) || !['front', 'back'].includes(s.row)))) return { ok: false, reason: 'party' };
      if (party.filter(Boolean).length !== lesson.members || new Set(party.filter(Boolean).map(s => s.name)).size !== lesson.members) return { ok: false, reason: 'party' };
      stage = lesson.stage; hp = lesson.enemyHp;
    } else if (kind === 'boss') {
      stage = Number(id);
      if (![10, 20].includes(stage) || maxStage < stage) return { ok: false, reason: 'locked' };
      hp = this.#statsAtStage(stage).hp;
    } else if (kind === 'weekly') {
      if (maxStage < 30) return { ok: false, reason: 'locked' };
      stage = 30; hp = this.#statsAtStage(stage).hp; weekly = this.weeklyContentInfo();
    } else if (kind === 'relay') {
      if (maxStage < 50 || Object.keys(this.#state.heroes).length < 10) return { ok: false, reason: 'locked' };
      relayTeams = options.teams;
      if (!Array.isArray(relayTeams) || relayTeams.length !== 2 || relayTeams.some(t => !Array.isArray(t) || t.length !== 5 || t.some(s => !s || !this.#state.heroes[s.name] || !['front', 'back'].includes(s.row))) || new Set(relayTeams.flat().map(s => s.name)).size !== 10) return { ok: false, reason: 'party' };
      stage = 30; hp = this.#statsAtStage(stage).hp; party = relayTeams[0];
    } else if (kind === 'side') {
      if (maxStage < 50) return { ok: false, reason: 'locked' };
      const index = Number(id);
      if (!Number.isInteger(index) || index < 0 || index > 4 || index > this.#state.content.sideProgress) return { ok: false, reason: 'locked' };
      stage = [31, 33, 35, 38, 40][index]; hp = this.#statsAtStage(stage).hp;
    } else return { ok: false, reason: 'invalid' };
    if (!party.some(Boolean)) return { ok: false, reason: 'party' };
    const combat = this.#captureContentParty(party, stage, kind === 'lesson');
    const b = { mode: kind, id: String(id), stage, combat, enemyHp: hp, enemyMaxHp: hp, partyHp: combat.partyMaxHp, partyMaxHp: combat.partyMaxHp,
      elapsedMs: 0, partyIndex: 0, ultimateCooldowns: combat.ultimate ? this.#startCooldowns(combat.party, combat.heroes) : null,
      resist: lesson?.resist || weekly?.resist, lesson, weekly, leg: 0, totalMs: 0 };
    if (relayTeams) b.teams = relayTeams.map(t => this.#captureContentParty(t, stage));
    this.#resetBattleEffects(b);
    if (weekly?.healPermille) b.healBudget = b.healBudget * BigInt(weekly.healPermille) / 1000n;
    if (weekly) this.#state.content.latestWeek = weekly.week;
    this.#contentBattle = b; this.#contentResult = null; this.saveGame(); return { ok: true };
  }

  abandonContentBattle() {
    if (!this.#contentBattle) return { ok: false };
    this.#contentResult = { success: false, message: '도전을 중단했습니다. 참가 비용과 잃는 보상은 없습니다.' };
    this.#contentBattle = null; return { ok: true };
  }

  fireContentUltimate(index) {
    const b = this.#contentBattle;
    if (!b || !b.combat.party[index] || !b.ultimateCooldowns || b.ultimateCooldowns[index] > 0) return { ok: false };
    const fired = this.#fireUltimate(b, index);
    if (b.enemyHp <= 0n) this.#finishContentBattle(true);
    return { ok: true, ...fired };
  }

  tickContentBattle() {
    const b = this.#contentBattle;
    if (!b || this.#busy) return null;
    const result = this.#tickBattleState(b);
    if (b.enemyHp <= 0n) this.#finishContentBattle(true);
    else if (b.partyHp <= 0n || b.elapsedMs >= 800 * 3000) this.#finishContentBattle(false);
    return result;
  }

  #finishContentBattle(won) {
    const b = this.#contentBattle; if (!b) return;
    if (won && b.mode === 'relay' && b.leg === 0) {
      b.leg = 1; b.totalMs = b.elapsedMs; b.elapsedMs = 0; b.partyIndex = 0;
      b.combat = b.teams[1]; b.enemyHp = b.enemyMaxHp; b.partyMaxHp = b.combat.partyMaxHp; b.partyHp = b.partyMaxHp;
      b.ultimateCooldowns = b.combat.ultimate ? this.#startCooldowns(b.combat.party, b.combat.heroes) : null;
      this.#resetBattleEffects(b); return;
    }
    let message = won ? '도전 완료! 기록이 저장되었습니다.' : '이번 도전은 끝났어요. 편성과 성장을 바꿔 무료로 다시 도전할 수 있어요.';
    if (won) {
      if (b.mode === 'lesson') {
        if (lessonSatisfied(b.lesson.rule, b.combat.party, heroRoleOf)) this.#completeContent(`lesson-${b.id}`);
        else { won = false; message = `전투에는 승리했지만 학습 조건을 충족하지 못했어요. ${b.lesson.hint}`; }
      }
      if (b.mode === 'boss') {
        const roles = b.combat.party.filter(Boolean).map(s => heroRoleOf(s.name));
        const marks = [];
        if (new Set(roles).size >= 3) { this.#completeContent(`boss-${b.id}-roles`); marks.push('서로 다른 역할 3종'); }
        if (!roles.includes('지원')) { this.#completeContent(`boss-${b.id}-solo`); marks.push('지원 없이 승리'); }
        message = marks.length ? `관측 완료 · ${marks.join(' / ')}` : '보스 처치 완료. 선택 과제는 다음 도전에서 달성할 수 있어요.';
      }
      if (b.mode === 'weekly') {
        const records = this.#state.content.weeklyRecords, key = b.weekly.week;
        records[key] = Math.min(records[key] ?? Infinity, b.elapsedMs);
        const keys = Object.keys(records).sort(); while (keys.length > 156) delete records[keys.shift()];
        this.#completeContent(`weekly-${b.weekly.id}`);
      }
      if (b.mode === 'relay') this.#completeContent('relay');
      if (b.mode === 'side') {
        this.#state.content.sideProgress = Math.max(this.#state.content.sideProgress, Number(b.id) + 1);
        if (this.#state.content.sideProgress === 5) { this.#completeContent('side'); message = '외전 완료! 결말을 감상하고 마을의 별숲 테마를 장착해보세요.'; }
      }
    } else if (b.lesson) message += ` ${b.lesson.hint}`;
    this.#contentResult = { success: won, message, elapsedMs: b.totalMs + b.elapsedMs, mode: b.mode };
    this.#contentBattle = null; this.saveGame();
  }

  // -------------------------------------------------------------- 미션·수급
  claimDailyMission(key) {
    const m = this.#state.missions.daily[key];
    if (!m || m.claimed || m.progress < m.target) return { ok: false };
    m.claimed = true;
    this.#state.gold += 200000n;
    this.#addAccountExp(50);
    this.#state.gems += 60n;
    if (key === 'heroLevelUp') this.#state.materials.starPowder += 30;
    return { ok: true, rewardLabel: DAILY_MISSION_REWARD_LABEL[key] };
  }

  claimWeeklyMission(key) {
    const m = this.#state.missions.weekly[key];
    if (!m || m.claimed || m.progress < m.target) return { ok: false };
    m.claimed = true;
    this.#addAccountExp(100);
    this.#state.starBond += 50;
    this.#state.gems += 100n;
    return { ok: true, rewardLabel: WEEKLY_MISSION_REWARD_LABEL };
  }

  checkIn() {
    const today = localDateKey();
    if (this.#state.attendance.days.includes(today)) return { ok: false, already: true };
    this.#state.attendance.days.push(today);
    const count = this.#state.attendance.days.length;
    this.#state.gems += 50n;
    if (count % 5 === 0) this.#state.materials.starPowder += 100;
    return { ok: true, count };
  }

  claimMonthlyEvent() {
    if (this.#state.monthlyEventClaimed) return { ok: false };
    this.#state.monthlyEventClaimed = true;
    this.#state.starBond += 600;
    return { ok: true };
  }

  claimSeasonTier(tier) {
    const days = Math.floor((Date.now() - new Date(this.#state.seasonTrack.cycleStart).getTime()) / 86400000);
    const requiredDay = tier * 4;
    if (days < requiredDay) return { ok: false, reason: 'locked' };
    if (this.#state.seasonTrack.claimedTier >= tier) return { ok: false, reason: 'claimed' };
    this.#state.seasonTrack.claimedTier = tier;
    this.#state.gems += 40n;
    return { ok: true };
  }

  accountExpPercent() {
    const acc = this.#state.account;
    return Math.floor((acc.exp / requiredExp(acc.level)) * 100);
  }

  // -------------------------------------------------------------- 설정
  setTextSize(size) {
    this.#state.settings.textSize = ['sm', 'md', 'lg'].includes(size) ? size : 'md';
  }

  setAutoSkipCinematic(enabled) {
    this.#state.settings.autoSkipCinematic = !!enabled;
  }

  /** 닉네임 변경. 빈 문자열/공백만 있는 값은 거부, 12자로 자른다. */
  setNickname(name) {
    const trimmed = (name ?? '').trim();
    if (!trimmed) return { ok: false, reason: 'empty' };
    this.#state.account.nickname = trimmed.slice(0, 12);
    return { ok: true };
  }

  /** 프로필 아이콘을 보유한 정령의 SD 초상화로 지정한다. null이면 기본 아이콘으로 되돌린다. */
  setProfileIcon(heroName) {
    if (heroName === null) { this.#state.account.profileIcon = null; return { ok: true }; }
    if (!(heroName in this.#state.heroes)) return { ok: false, reason: 'not-owned' };
    this.#state.account.profileIcon = heroName;
    return { ok: true };
  }
}
