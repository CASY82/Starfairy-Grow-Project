// v0.5.0 성장 확장(별자리판·별무리 공명·변이 별길·무기 각성)의 순수 데이터와 계산.
// 상태를 바꾸는 규칙은 GameStore가 담당한다.

// ---------------------------------------------------------------- 난이도 곡선
// hpMul/growth/boss: 적 HP 곡선, base: 난이도를 이어 붙인 누적 단계의 시작값,
// gainMul: EXP·별가루·재료 배율, idleMul: 방치 보상 배율.
const TOUGH_BOSS = { 10: 13n, 20: 13n, 30: 13n, 40: 13n, 50: 13n };
export const DIFFICULTY_TIERS = {
  easy: { hpMul: 1n, growth: 118n, boss: { 10: 30n, 20: 25n, 30: 20n, 40: 18n, 50: 28n }, rewardMul: 1n, base: 0, gainMul: 1, idleMul: 1 },
  normal: { hpMul: 10000n, growth: 105n, boss: TOUGH_BOSS, rewardMul: 1000n, base: 50, gainMul: 24, idleMul: 10 },
  hard: { hpMul: 120000n, growth: 107n, boss: TOUGH_BOSS, rewardMul: 1000000n, base: 100, gainMul: 160, idleMul: 60 }
};
export const TIER_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' };

// ---------------------------------------------------------------- 별자리판
export const BOARD_UNLOCK_STAGE = 10;
export const BOARD_MAX = 20;
export const BOARD_STEP = 0.025;
export const BOARD_TRAIT_RESET_COST = 30;
export const boardMultiplier = hero => 1 + BOARD_STEP * (hero?.board || 0);
export function boardCostAt(rank) {
  const mul = 1.4 ** rank;
  return { starDew: Math.round(100 * mul), starPowder: Math.round(2000 * mul) };
}
export const BOARD_TRAITS = {
  수호: [{ name: '두꺼운 별막', text: '자신이 만드는 보호막 한도 +30%' }, { name: '지키는 별', text: '파티가 받는 피해 -5%' }],
  전사: [{ name: '마무리 별', text: '적 HP 50% 이하일 때 자기 피해 +10%' }, { name: '굳센 별', text: '자기 HP +10%' }],
  사수: [{ name: '날카로운 별', text: '자기 치명타 확률 +10%p' }, { name: '꿰뚫는 별', text: '불리한 저항의 절반을 무시' }],
  술사: [{ name: '쏟아지는 별', text: '자기 궁극기 피해 +20%' }, { name: '재촉하는 별', text: '자기 궁극기 준비 8행동 단축' }],
  지원: [{ name: '북돋는 별', text: '회복한 다음 아군 공격 1회 +40%' }, { name: '넘치는 별', text: '자신이 더하는 회복 한도 +20%' }]
};
/** 두 특성의 세기 [첫째, 둘째]. 10번째 별에서 하나를 고르고, 20번째 별에서 나머지를 얻거나 고른 쪽을 1.5배로 키운다. */
export function traitPower(hero) {
  const power = [0, 0];
  if (!hero || (hero.board || 0) < 10 || ![0, 1].includes(hero.boardTrait)) return power;
  power[hero.boardTrait] = 1;
  if (hero.board >= BOARD_MAX && hero.boardMaster === 'both') power[1 - hero.boardTrait] = 1;
  if (hero.board >= BOARD_MAX && hero.boardMaster === 'boost') power[hero.boardTrait] = 1.5;
  return power;
}
// 별 20개의 화면 좌표(0~100, 0~60). 역할마다 다른 별자리로 보이게 한다.
export const BOARD_POINTS = {
  수호: [[50, 55], [38, 50], [28, 42], [21, 32], [18, 21], [20, 10], [31, 13], [41, 9], [50, 5], [50, 17], [59, 9], [69, 13], [80, 10], [82, 21], [79, 32], [72, 42], [62, 50], [60, 38], [50, 32], [40, 38]],
  전사: [[14, 54], [20, 48], [26, 42], [19, 37], [33, 49], [32, 36], [39, 30], [46, 24], [53, 18], [60, 12], [67, 7], [76, 5], [74, 13], [68, 19], [61, 25], [54, 31], [47, 37], [56, 43], [68, 47], [82, 50]],
  사수: [[30, 5], [40, 8], [49, 14], [55, 22], [57, 31], [54, 40], [48, 47], [39, 53], [30, 56], [30, 43], [30, 30], [30, 18], [41, 30], [50, 30], [65, 30], [74, 30], [83, 30], [78, 23], [90, 30], [78, 37]],
  술사: [[50, 30], [55, 26], [58, 31], [54, 37], [46, 37], [41, 30], [44, 21], [53, 17], [63, 20], [68, 30], [64, 42], [53, 47], [40, 46], [31, 38], [29, 26], [35, 14], [47, 8], [62, 9], [76, 17], [82, 32]],
  지원: [[50, 56], [50, 47], [50, 38], [41, 41], [32, 37], [25, 29], [27, 19], [36, 14], [45, 19], [50, 28], [55, 19], [64, 14], [73, 19], [75, 29], [68, 37], [59, 41], [60, 51], [72, 53], [40, 51], [28, 53]]
};

// ---------------------------------------------------------------- 별무리 공명
export const RESONANCE_UNLOCK_HEROES = 5;
export const RESONANCE_REWARDS = { 20: 100, 40: 100, 60: 200, 80: 300, 120: 300, 180: 500 };
/** 성급 합계 80까지는 4개마다, 그 뒤 180까지는 10개마다 +1%(최대 +30%). */
export function resonanceOf(heroes) {
  const list = Object.values(heroes || {});
  const total = list.reduce((sum, h) => sum + h.star, 0);
  const unlocked = list.length >= RESONANCE_UNLOCK_HEROES;
  const capped = Math.min(180, total);
  const percent = unlocked ? Math.floor(Math.min(80, capped) / 4) + Math.floor(Math.max(0, capped - 80) / 10) : 0;
  const next = capped >= 180 ? null : capped < 80 ? (Math.floor(capped / 4) + 1) * 4 : (Math.floor(capped / 10) + 1) * 10;
  return { total, unlocked, percent, next };
}

// ---------------------------------------------------------------- 변이 별길
export const MUTATION_GAIN_PERCENT = 30;
export const ENGRAVE_GEMS = 50;
export const MUTATIONS = {
  iron: { name: '강철 껍질', icon: '🪨', effect: '물리 피해 60% · 마법 피해 120%', hint: '술사와 지원의 마법 피해가 유리해요', resist: { phys: 600, mag: 1200 } },
  veil: { name: '안개 장막', icon: '🌫️', effect: '물리 피해 120% · 마법 피해 60%', hint: '전사·사수·수호의 물리 피해가 유리해요', resist: { phys: 1200, mag: 600 } },
  drought: { name: '메마른 별', icon: '🏜️', effect: '회복 불가 · 기본 공격 +15%', hint: '지원 대신 수호와 공격 역할이 유리해요', heal: 0, relics: { attack: 150 } },
  spring: { name: '샘솟는 별', icon: '⛲', effect: '회복 한도 4배 · 받는 피해 +40%', hint: '지원 정령이 많을수록 유리해요', heal: 4, relics: { guard: -400 } }
};
const MUTATION_CHOICES = {
  normal: [null, ['iron', 'spring'], ['veil', 'iron'], ['drought', 'spring'], ['iron', 'veil']],
  hard: [['iron', 'spring'], ['veil', 'spring'], ['drought', 'iron'], ['veil', 'iron'], ['drought', 'spring']]
};
export function mutationSegment(tier, stage) {
  const index = Math.floor((stage - 1) / 10);
  const choices = MUTATION_CHOICES[tier]?.[index];
  return choices ? { key: `${tier}-${index}`, start: index * 10 + 1, end: index * 10 + 10, choices } : null;
}
export const ENGRAVE_TOTAL = Object.values(MUTATION_CHOICES).flat().filter(Boolean).flat().length;
function choicesOfKey(key) {
  const [tier, index] = String(key).split('-');
  return MUTATION_CHOICES[tier]?.[Number(index)] || [];
}
export function normalizeMutations(raw) {
  const choice = {};
  for (const [key, id] of Object.entries(raw?.choice || {})) if (choicesOfKey(key).includes(id)) choice[key] = id;
  const engraved = [...new Set(Array.isArray(raw?.engraved) ? raw.engraved : [])].filter(mark => {
    const [key, id] = String(mark).split(':');
    return choicesOfKey(key).includes(id);
  });
  return { choice, engraved };
}

// ---------------------------------------------------------------- 전용 무기 각성
export const AWAKEN_TOWER_FLOOR = 10;
export const AWAKEN_COOLDOWN_CUT = 10; // ★3: 모든 정령 공통
export const AWAKENINGS = { // ★5: 1차 10명
  실바나: '남은 궁극기 회복을 한도 없이 보호막으로 바꿉니다.',
  솔레아: '공격 버프가 10행동 더 이어집니다.',
  모스: '적 공격 약화가 15%p 더 강해집니다.',
  듀: '회복 한도와 별개로 최대 HP 8%의 보호막을 더합니다.',
  클로버: '궁극기를 쓰면 다른 정령의 궁극기 준비가 3행동 빨라집니다.',
  플레르: '적에게 10행동 동안 파티 공격력 2배의 지속 피해를 남깁니다.',
  스파크: '이미 약화된 적에게 쓰면 약화가 10행동 연장됩니다.',
  브램: '보호막이 깨질 때 파티 공격력 3배의 충격을 줍니다.',
  미스트: '강철 껍질 구간에서 파티의 물리 불이익을 절반으로 줄입니다.',
  더스크: '적이 쓰러질 때 남은 지속 피해를 다음 적에게 넘깁니다.'
};
