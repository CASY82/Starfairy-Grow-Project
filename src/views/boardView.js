import { BOARD_MAX, BOARD_POINTS, BOARD_STEP, BOARD_TRAITS, BOARD_TRAIT_RESET_COST, BOARD_UNLOCK_STAGE } from '../domain/progression.js';
import { heroRoleOf } from '../domain/heroCatalog.js';

const KEY_STARS = [10, 20]; // 특성이 열리는 별
const MATERIAL_LABEL = { starDew: '별이슬', starPowder: '별가루' };

function constellation(role, lit) {
  const points = BOARD_POINTS[role];
  const lines = points.slice(1).map(([x, y], i) =>
    `<line class="board-line${i + 1 < lit ? ' lit' : ''}" x1="${points[i][0]}" y1="${points[i][1]}" x2="${x}" y2="${y}"/>`).join('');
  const stars = points.map(([x, y], i) => {
    const key = KEY_STARS.includes(i + 1);
    const state = i < lit ? ' lit' : i === lit ? ' next' : '';
    return `<circle class="board-star${state}${key ? ' key' : ''}" cx="${x}" cy="${y}" r="${key ? 2.3 : 1.5}"/>`;
  }).join('');
  return `<svg class="board-sky" viewBox="0 0 100 60" role="img" aria-label="${role} 별자리 ${lit} / ${BOARD_MAX}">${lines}${stars}</svg>`;
}

function traitButtons(hero, role) {
  const choices = BOARD_TRAITS[role].map((trait, i) => {
    const on = hero.boardTrait === i || hero.boardMaster === 'both';
    return `<button data-action="board-trait" data-trait="${i}" class="${on ? 'active' : ''}" ${hero.board < 10 || on ? 'disabled' : ''}><strong>${trait.name}</strong>${trait.text}</button>`;
  }).join('');
  const chosen = hero.boardTrait === null ? '' : hero.boardMaster === null ? '' : ` · 바꾸려면 기억의 별 ${BOARD_TRAIT_RESET_COST}개`;
  const master = hero.boardTrait === null ? '' : `
    <p class="pg-note">20번째 별${hero.board < BOARD_MAX ? '에서 하나를 더 고릅니다.' : chosen}</p>
    <div class="board-traits">
      <button data-action="board-master" data-master="both" class="${hero.boardMaster === 'both' ? 'active' : ''}" ${hero.board < BOARD_MAX || hero.boardMaster === 'both' ? 'disabled' : ''}><strong>두 별 모두</strong>나머지 특성도 함께 적용</button>
      <button data-action="board-master" data-master="boost" class="${hero.boardMaster === 'boost' ? 'active' : ''}" ${hero.board < BOARD_MAX || hero.boardMaster === 'boost' ? 'disabled' : ''}><strong>한 별 집중</strong>고른 특성을 1.5배로 강화</button>
    </div>`;
  const guide = hero.board < 10 ? '10번째 별에서 특성 하나를 고릅니다.'
    : hero.boardTrait === null ? '특성 하나를 골라 주세요. 첫 선택은 무료예요.'
      : `특성 변경은 기억의 별 ${BOARD_TRAIT_RESET_COST}개`;
  return `<p class="pg-note">${guide}</p><div class="board-traits">${choices}</div>${master}`;
}

export function boardSection(store, name) {
  const hero = store.state.heroes[name];
  const role = heroRoleOf(name);
  if (!store.boardUnlocked()) {
    return `<div class="hero-detail-section"><h4>별자리판</h4><p class="pg-note">🔒 별의 길 ${BOARD_UNLOCK_STAGE}단계를 클리어하면 열려요.</p></div>`;
  }
  const cost = store.boardCostFor(name);
  const materials = store.state.materials;
  const affordable = cost && Object.keys(cost).every(key => materials[key] >= cost[key]);
  const costText = !cost ? '별자리 완성'
    : cost.starPowder === 0 ? '첫 별은 선물이에요'
      : Object.keys(cost).map(key => `${MATERIAL_LABEL[key]} ${cost[key].toLocaleString()} (보유 ${materials[key].toLocaleString()})`).join('<br>');
  return `<div class="hero-detail-section">
    <h4>별자리판 ${hero.board}/${BOARD_MAX} · 공격력과 HP +${(hero.board * BOARD_STEP * 100).toFixed(1)}%</h4>
    ${constellation(role, hero.board)}
    <div class="hero-detail-row">
      <span class="pg-note" style="margin:0">${costText}</span>
      <div class="hero-detail-actions">
        <button data-action="board-light" ${affordable ? '' : 'disabled'}>${cost ? '별 밝히기' : '완료'}</button>
        <button class="bulk-action-btn" data-action="board-light-bulk" ${affordable ? '' : 'disabled'}>일괄 밝히기</button>
      </div>
    </div>
    ${traitButtons(hero, role)}
  </div>`;
}

/** 정령 상세의 별자리판 버튼 처리. 처리한 동작이면 알림 문구를, 아니면 null을 돌려준다. */
export function handleBoardAction(store, name, button) {
  const { action, trait, master } = button.dataset;
  const failure = result => {
    if (result.reason === 'memoryStars') return `기억의 별이 ${result.shortfall}개 부족해요.`;
    if (MATERIAL_LABEL[result.reason]) return `${MATERIAL_LABEL[result.reason]}이(가) ${result.shortfall.toLocaleString()}개 부족해요.`;
    return '지금은 할 수 없어요.';
  };
  if (action === 'board-light' || action === 'board-light-bulk') {
    const before = store.state.heroes[name].board;
    const result = action === 'board-light' ? store.lightBoardStar(name) : store.bulkLightBoard(name);
    if (!result.ok) return failure(result);
    const opened = KEY_STARS.some(star => before < star && result.board >= star) ? ' · 특성을 고를 수 있어요' : '';
    return `${name} 별자리 ${before} → ${result.board} · 공격력과 HP +${(result.board * BOARD_STEP * 100).toFixed(1)}%${opened}`;
  }
  if (action === 'board-trait') {
    const result = store.chooseBoardTrait(name, Number(trait));
    return result.ok ? `${name} 특성 · ${BOARD_TRAITS[heroRoleOf(name)][Number(trait)].name}` : failure(result);
  }
  if (action === 'board-master') {
    const result = store.chooseBoardMaster(name, master);
    return result.ok ? `${name} 별자리 완성 특성을 정했어요.` : failure(result);
  }
  return null;
}
