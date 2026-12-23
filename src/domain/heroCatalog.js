// 정적 도메인 참조 데이터: 정령 로스터, 스테이지 마스터, 이미지 경로 규칙.
// 상태를 갖지 않는 순수 데이터·조회 함수만 둔다 — 가변 진행 상태는 GameStore가 담당한다.

export const RARITY_ORDER = ['legendary', 'epic', 'rare', 'magic', 'common'];

export const RARITY_LABEL = {
  legendary: '레전더리',
  epic: '에픽',
  rare: '레어',
  magic: '매직',
  common: '일반'
};

export function rarityLabel(rarity) {
  return RARITY_LABEL[rarity] || rarity;
}

// plan/index.html :root 의 --legendary/--epic/--rare/--magic/--common 값 그대로.
export const RARITY_COLOR = {
  legendary: '#ff4d5f',
  epic: '#a779ff',
  rare: '#ffd84d',
  magic: '#4fa8ff',
  common: '#9499a8'
};

// unimplemented-features-design-spec.md §06-A. Common(82) 기준으로 정규화해 등급 계수로 쓴다.
export const RARITY_BUDGET = { legendary: 105, epic: 100, rare: 94, magic: 88, common: 82 };
export function rarityBudgetMultiplier(rarity) {
  return RARITY_BUDGET[rarity] / RARITY_BUDGET.common;
}

export function heroImagePath(name) {
  return `assets/images/${name}.jpg`;
}

// 루나리아만 원본 프로토타입과 동일하게 애니메이션 GIF 전신 일러스트를 쓴다(배너·소환 카드·결과 카드).
// 그 외 정령은 정적 JPG(heroImagePath)를 그대로 쓴다.
export function heroArtPath(name) {
  return name === '루나리아' ? 'assets/images/루나리아.gif' : heroImagePath(name);
}
// SD 초상화는 배경을 제거한 투명 PNG(원본 JPG에서 흰 배경 플러드필 제거로 생성)를 쓴다.
export function heroSdImagePath(name) {
  return `assets/images/${name}SD.png`;
}

export const WEAPON_OWNERS = [
  '루나리아', '이그니스', '실바나', '녹티스', '피로', '네레이', '솔레아', '아스트라', '코멧',
  '마리나', '브램', '스파크', '듀', '리프', '글림', '애쉬', '버블', '클로버', '더스크', '모스',
  '아우렐', '카르디아', '벨로아', '라비엘', '미레나', '오르핀', '플레르', '세이지', '페블', '미스트'
];

// 모든 정령은 전용 무기 아트를 보유한다. fallback은 손상되거나 누락된 저장 데이터의 안전망으로만 둔다.
const WEAPON_ART_FALLBACK = { rare: '코멧', magic: '코멧', common: '코멧' };

export function weaponImagePath(name) {
  const owner = WEAPON_OWNERS.includes(name) ? name : WEAPON_ART_FALLBACK[heroRarityOf(name)] || '코멧';
  return `assets/images/무기/${owner}_무기.jpg`;
}
export function weaponSdImagePath(name) {
  const owner = WEAPON_OWNERS.includes(name) ? name : WEAPON_ART_FALLBACK[heroRarityOf(name)] || '코멧';
  return `assets/images/무기/${owner}_무기SD.jpg`;
}

export const POOL = {
  legendary: [
    { name: '루나리아', icon: '🌙', element: '달빛', role: '술사' },
    { name: '이그니스', icon: '🔥', element: '불꽃', role: '전사' },
    { name: '실바나', icon: '🌳', element: '숲', role: '지원' },
    { name: '녹티스', icon: '🌌', element: '어둠', role: '사수' },
    { name: '아우렐', icon: '🛡️', element: '빛', role: '수호' },
    { name: '카르디아', icon: '🐉', element: '불꽃', role: '전사' }
  ],
  epic: [
    { name: '피로', icon: '🔥', element: '불꽃', role: '전사' },
    { name: '네레이', icon: '💧', element: '물결', role: '수호' },
    { name: '솔레아', icon: '☀️', element: '빛', role: '지원' },
    { name: '아스트라', icon: '💫', element: '빛', role: '사수' },
    { name: '벨로아', icon: '🌘', element: '어둠', role: '수호' },
    { name: '라비엘', icon: '🔭', element: '빛', role: '술사' }
  ],
  rare: [
    { name: '코멧', icon: '☄️', element: '불꽃', role: '사수' },
    { name: '모스', icon: '🌿', element: '숲', role: '지원' },
    { name: '마리나', icon: '🐚', element: '물결', role: '술사' },
    { name: '브램', icon: '🛡️', element: '어둠', role: '수호' },
    { name: '미레나', icon: '🏹', element: '물결', role: '사수' },
    { name: '오르핀', icon: '🥊', element: '숲', role: '전사' }
  ],
  magic: [
    { name: '스파크', icon: '🔸', element: '불꽃', role: '사수' },
    { name: '듀', icon: '💠', element: '물결', role: '지원' },
    { name: '리프', icon: '🍃', element: '숲', role: '전사' },
    { name: '글림', icon: '✧', element: '빛', role: '술사' },
    { name: '플레르', icon: '🏮', element: '불꽃', role: '지원' },
    { name: '세이지', icon: '🌰', element: '숲', role: '수호' }
  ],
  common: [
    { name: '애쉬', icon: '🗡️', element: '불꽃', role: '전사' },
    { name: '버블', icon: '🌊', element: '물결', role: '수호' },
    { name: '클로버', icon: '🍀', element: '숲', role: '지원' },
    { name: '더스크', icon: '◆', element: '어둠', role: '사수' },
    { name: '페블', icon: '🔨', element: '숲', role: '전사' },
    { name: '미스트', icon: '🌫️', element: '물결', role: '술사' }
  ]
};

RARITY_ORDER.forEach(rarity => {
  POOL[rarity].forEach(hero => {
    hero.rarity = rarity;
  });
});

export const ALL_HEROES = RARITY_ORDER.flatMap(rarity => POOL[rarity]);
const HERO_BY_NAME = Object.fromEntries(ALL_HEROES.map(h => [h.name, h]));

export function heroRarityOf(name) {
  return HERO_BY_NAME[name]?.rarity;
}
export function heroRoleOf(name) {
  return HERO_BY_NAME[name]?.role;
}
export function heroElementOf(name) {
  return HERO_BY_NAME[name]?.element;
}
export function heroIconOf(name) {
  return HERO_BY_NAME[name]?.icon || '✦';
}

// Battle VFX is presentation-only metadata. Keeping it outside POOL prevents
// visual presets from becoming an accidental part of combat/save state.
export const HERO_VFX_PROFILES = Object.freeze({
  '루나리아': { basicPreset: 'crescent-orb', ultimatePreset: 'eclipse-ring', glyph: 'crescent' },
  '이그니스': { basicPreset: 'rising-flame-slash', ultimatePreset: 'inferno-greatsword', glyph: 'flame-blade' },
  '실바나': { basicPreset: 'leaf-ribbon', ultimatePreset: 'world-tree-bloom', glyph: 'life-tree' },
  '녹티스': { basicPreset: 'void-arrow', ultimatePreset: 'horizon-void-ray', glyph: 'void-diamond' },
  '피로': { basicPreset: 'twin-flame-claw', ultimatePreset: 'pyro-cross', glyph: 'claw-ring' },
  '네레이': { basicPreset: 'tide-shield', ultimatePreset: 'ocean-bulwark', glyph: 'wave-shield' },
  '솔레아': { basicPreset: 'sun-ribbon', ultimatePreset: 'sixfold-sun', glyph: 'sun-six' },
  '아스트라': { basicPreset: 'star-bolt', ultimatePreset: 'constellation-arrow', glyph: 'star-eight' },
  '코멧': { basicPreset: 'ember-comet', ultimatePreset: 'meteor-drop', glyph: 'comet' },
  '모스': { basicPreset: 'moss-seed', ultimatePreset: 'sprout-cross', glyph: 'moss-ring' },
  '마리나': { basicPreset: 'spiral-drop', ultimatePreset: 'shell-deluge', glyph: 'shell' },
  '브램': { basicPreset: 'gloom-shield', ultimatePreset: 'shattered-aegis', glyph: 'broken-shield' },
  '스파크': { basicPreset: 'spark-bolt', ultimatePreset: 'ember-fan', glyph: 'spark-triangle' },
  '듀': { basicPreset: 'dew-ribbon', ultimatePreset: 'ripple-dome', glyph: 'dew-drop' },
  '리프': { basicPreset: 'leaf-crescent', ultimatePreset: 'verdant-wheel', glyph: 'leaf-wheel' },
  '글림': { basicPreset: 'four-star', ultimatePreset: 'twin-star-flash', glyph: 'star-four' },
  '애쉬': { basicPreset: 'ash-slash', ultimatePreset: 'cinder-cleave', glyph: 'ash-blade' },
  '버블': { basicPreset: 'bubble-wave', ultimatePreset: 'great-bubble', glyph: 'bubble' },
  '클로버': { basicPreset: 'clover-leaf', ultimatePreset: 'four-leaf-glow', glyph: 'clover' },
  '더스크': { basicPreset: 'dusk-arrow', ultimatePreset: 'diamond-rift', glyph: 'rift-diamond' },
  '아우렐': { basicPreset: 'solar-shield-bash', ultimatePreset: 'stellar-bastion', glyph: 'sun-shield' },
  '카르디아': { basicPreset: 'dragon-flame-cleave', ultimatePreset: 'wyrmheart-charge', glyph: 'dragon-blade' },
  '벨로아': { basicPreset: 'twilight-chain', ultimatePreset: 'eclipse-aegis', glyph: 'crescent-shield' },
  '라비엘': { basicPreset: 'constellation-orb', ultimatePreset: 'astral-observatory', glyph: 'orbit-star' },
  '미레나': { basicPreset: 'tidal-bolt', ultimatePreset: 'coral-tempest', glyph: 'coral-arrow' },
  '오르핀': { basicPreset: 'root-punch', ultimatePreset: 'ancient-grove-fist', glyph: 'root-gauntlet' },
  '플레르': { basicPreset: 'ember-lantern', ultimatePreset: 'hearthlight-festival', glyph: 'warm-lantern' },
  '세이지': { basicPreset: 'acorn-thrust', ultimatePreset: 'evergreen-rampart', glyph: 'acorn-shield' },
  '페블': { basicPreset: 'stone-hammer', ultimatePreset: 'quarry-breaker', glyph: 'rock-hammer' },
  '미스트': { basicPreset: 'mist-bubble', ultimatePreset: 'silver-fog', glyph: 'mist-drop' }
});

const VFX_ELEMENT_KEY = { '불꽃': 'fire', '물결': 'water', '숲': 'forest', '빛': 'light', '어둠': 'dark', '달빛': 'moonlight' };
const VFX_ROLE_KEY = { '수호': 'guardian', '전사': 'warrior', '사수': 'ranger', '술사': 'mage', '지원': 'support' };

export function heroVfxProfileOf(name) {
  const hero = HERO_BY_NAME[name];
  const unique = HERO_VFX_PROFILES[name];
  if (!hero || !unique) return null;
  return Object.freeze({
    hero: name,
    element: VFX_ELEMENT_KEY[hero.element] || 'light',
    role: VFX_ROLE_KEY[hero.role] || 'mage',
    rarity: hero.rarity,
    ...unique
  });
}

// buffPct·weakenPct·heal·shield·reflectPct는 천분율(180 = 18%), dmg는 파티 공격력의 1/10배 단위다.
export const HERO_ULTIMATE_SPEC = Object.freeze({
  '네레이': { kind: 'weaken', dmg: 10, shield: 45, weakenPct: 150, weakenTicks: 5 },
  '브램': { kind: 'reflect', dmg: 10, shield: 45, reflectPct: 200 },
  '버블': { kind: 'shield', dmg: 20, shield: 45 },
  '이그니스': { kind: 'damage', dmg: 35, missingHpDmg: 20 },
  '피로': { kind: 'dot', dmg: 35, dotTenths: 15, dotTicks: 8 },
  '리프': { kind: 'buff', dmg: 42, buffPct: 180, buffTicks: 20 },
  '애쉬': { kind: 'damage', dmg: 45 },
  '녹티스': { kind: 'pierce', dmg: 45, pierce: true },
  '아스트라': { kind: 'critical', dmg: 28, guaranteedCritical: true },
  '코멧': { kind: 'damage', dmg: 55 },
  '스파크': { kind: 'weaken', dmg: 52, weakenPct: 150, weakenTicks: 15 },
  '더스크': { kind: 'dot', dmg: 45, dotTenths: 15, dotTicks: 8 },
  '루나리아': { kind: 'weaken', dmg: 35, weakenPct: 300, weakenTicks: 5 },
  '마리나': { kind: 'weaken', dmg: 45, weakenPct: 120, weakenTicks: 25 },
  '글림': { kind: 'weaken', dmg: 45, weakenPct: 180, weakenTicks: 15 },
  '실바나': { kind: 'heal-shield', dmg: 0, heal: 140, overhealShield: true, buffPct: 250, buffTicks: 25 },
  '솔레아': { kind: 'buff', dmg: 0, heal: 60, buffPct: 400, buffTicks: 25 },
  '모스': { kind: 'hot', dmg: 0, heal: 140, hotTicks: 10, weakenPct: 250, weakenTicks: 25 },
  '듀': { kind: 'heal-shield', dmg: 0, heal: 100, shield: 30, weakenPct: 250, weakenTicks: 20 },
  '클로버': { kind: 'heal', dmg: 0, heal: 140, buffPct: 250, buffTicks: 20 },
  '아우렐': { kind: 'reflect', dmg: 10, shield: 50, reflectPct: 220 },
  '카르디아': { kind: 'damage', dmg: 38, missingHpDmg: 18 },
  '벨로아': { kind: 'weaken', dmg: 10, shield: 45, weakenPct: 120, weakenTicks: 6 },
  '라비엘': { kind: 'critical', dmg: 30, guaranteedCritical: true },
  '미레나': { kind: 'pierce', dmg: 48, pierce: true },
  '오르핀': { kind: 'buff', dmg: 42, buffPct: 180, buffTicks: 20 },
  '플레르': { kind: 'hot', dmg: 0, heal: 135, hotTicks: 10, buffPct: 350, buffTicks: 20 },
  '세이지': { kind: 'shield', dmg: 18, shield: 45 },
  '페블': { kind: 'damage', dmg: 45 },
  '미스트': { kind: 'weaken', dmg: 44, weakenPct: 180, weakenTicks: 15 }
});

// §06-3 역할 완성도: 수호 > 전사 > 사수 > 술사 > 지원 순으로 전열 우선 배치(자동 편성용).
export const ROLE_FRONT_PRIORITY = ['수호', '전사', '사수', '술사', '지원'];

// 5챕터 × 10스테이지 이름 — game-design-document.html §06-A 표를 그대로 사용
export const STAGE_NAMES = [
  '슬라임 길', '꽃가루 언덕', '고블린 야영지', '바람개울', '버섯 숲', '벌떼 둥지', '무너진 다리', '정찰대 길목', '초원 수호석', '가시왕 브램블',
  '안개 나루', '물방울 군락', '독개구리 늪', '침수 유적', '갈대 미로', '치유 토템', '늪지 추적자', '달빛 웅덩이', '심연 입구', '수렁마녀 모르가',
  '탄재 평원', '화염 임프', '용암 징검길', '붉은 광산', '폭발 수정', '협곡 매복', '불도마뱀 둥지', '재의 기사', '용광로 문', '화염거인 볼칸',
  '설원 초입', '얼음정령 길', '동결 회랑', '수정 감옥', '눈보라 탑', '수호기사단', '거울 방', '서리 마도진', '왕좌 전실', '빙관여왕 프리시아',
  '부서진 별길', '그림자 복제체', '중력 회랑', '공허 미믹', '역행 시계', '타락한 별지기', '무중력 정원', '일식 관측실', '별의 문', '공허룡 아비스'
];

export const CHAPTER_ICONS = ['🌿', '🐸', '🔥', '❄️', '🐉'];
export const CHAPTER_NAMES = ['별바람 초원', '푸른달 습지', '잿불 협곡', '별서리 성채', '공허의 천문대'];
export const CHAPTER_BACKGROUNDS = [
  '별바람_초원.jpg',
  '푸른달_습지.jpg',
  '잿불_협곡.jpg',
  '별서리_성채.jpg',
  '공허의_천문대.jpg'
];

// 각 챕터의 대표 일반 몬스터와 10단위 보스 전투 이미지.
export const CHAPTER_ENEMY_IMAGES = [
  '초원_새싹슬라임.png',
  '습지_달개구리.png',
  '협곡_화염임프.png',
  '성채_얼음정령.png',
  '천문대_공허미믹.png'
];

export const BOSS_ENEMY_IMAGES = {
  10: '가시왕_브램블.png',
  20: '수렁마녀_모르가.png',
  30: '화염거인_볼칸.png',
  40: '빙관여왕_프리시아.png',
  50: '공허룡_아비스.png'
};

export function enemyImagePath(stage) {
  const fileName = BOSS_ENEMY_IMAGES[stage] || CHAPTER_ENEMY_IMAGES[chapterOfStage(stage)];
  return `assets/images/monsters/${fileName}`;
}

export function chapterBackgroundPath(stage) {
  return `assets/images/backgrounds/${CHAPTER_BACKGROUNDS[chapterOfStage(stage)]}`;
}

// §06-4 챕터별 대표 속성(스토리 테마와 연결) — 속성 상성 판정에 쓴다.
export const CHAPTER_ELEMENT = ['숲', '물결', '불꽃', '빛', '어둠'];

// GDD 순환 상성: 불→숲→물→불, 빛↔어둠 상호 우위. attacker가 defender를 이기면 true.
export function elementBeats(attacker, defender) {
  const cycle = { 불꽃: '숲', 숲: '물결', 물결: '불꽃' };
  if (cycle[attacker] === defender) return true;
  if (attacker === '빛' && defender === '어둠') return true;
  if (attacker === '어둠' && defender === '빛') return true;
  return false;
}

export function chapterOfStage(stage) {
  return Math.min(4, Math.floor((stage - 1) / 10));
}

export const BOSS_LEGENDARY_LEVELS = [10, 25, 40, 55, 70];
export const BOSS_COMMON_LEVELS = [50, 65, 80, 95, 110];
