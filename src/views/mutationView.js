import { $ } from '../dom/dom.js';
import { confirmAction } from '../dom/confirm.js';
import { ENGRAVE_TOTAL, MUTATIONS, MUTATION_GAIN_PERCENT, TIER_LABEL } from '../domain/progression.js';

let rendered = '';

export function initMutationView({ store, toast, onChange, onBattleChanged }) {
  $('#mutationPanel').addEventListener('click', async event => {
    if (event.target.closest('.mutation-party')) {
      const result = store.applyMutationParty();
      toast.show(result.ok ? `추천 편성 적용 · ${result.names.join(' · ')}` : '지금 편성이 이 구간에 가장 알맞아요.');
      if (result.ok) { onBattleChanged(); store.saveGame(); onChange(); }
      return;
    }
    const card = event.target.closest('.mutation-card');
    const status = store.mutationStatus();
    if (!card || !status) return;
    const id = card.dataset.mutation || null;
    if (id === status.active) return;
    if (store.battle.stage > status.start && !await confirmAction({
      title: '별길 바꾸기',
      message: `${id ? MUTATIONS[id].name : '맑은 별길'}(으)로 바꾸면 ${status.start}단계부터 다시 시작합니다. 이미 클리어한 기록은 유지돼요.`,
      confirmLabel: '바꾸기'
    })) return;
    if (store.mutationStatus()?.key !== status.key) return; // 확인하는 동안 구간이 바뀐 경우
    const result = store.chooseMutation(id);
    if (!result.ok) return;
    toast.show(`${result.name} · ${result.stage}단계부터 시작합니다.`);
    onBattleChanged(); store.saveGame(); onChange();
  });
}

/** 전투 틱마다 불리므로 내용이 달라졌을 때만 다시 그린다. */
export function refreshMutationView(store) {
  const panel = $('#mutationPanel');
  const sprite = $('#enemySprite');
  const status = store.mutationStatus();
  if (status?.active && !store.subBattle) sprite.dataset.mutation = status.active;
  else delete sprite.dataset.mutation;
  panel.hidden = !status;
  if (!status) { rendered = ''; return; }
  const html = `
    <div class="mutation-head"><strong>변이 별길 · ${TIER_LABEL[store.state.difficultyTier]} ${status.start}~${status.end}단계</strong><span>별 각인 ${status.engravedCount} / ${ENGRAVE_TOTAL}</span></div>
    <div class="mutation-cards">
      <button class="mutation-card${status.active ? '' : ' active'}" data-mutation="" aria-pressed="${!status.active}"><strong>🌌 맑은 별길</strong>변이 없음<small>추가 보상 없음</small></button>
      ${status.options.map(option => `<button class="mutation-card${option.id === status.active ? ' active' : ''}" data-mutation="${option.id}" aria-pressed="${option.id === status.active}">
        <strong>${option.icon} ${option.name}</strong>${option.effect}<small>${option.engraved ? '★ 각인 완료' : '☆ 보스 처치 시 각인'}</small></button>`).join('')}
    </div>
    <p class="pg-note">${status.active ? `${MUTATIONS[status.active].hint}. ` : ''}변이 중에는 경험치·별가루·별이슬 +${MUTATION_GAIN_PERCENT}%</p>
    ${status.active ? '<button class="mutation-party">이 변이에 맞는 편성 적용</button>' : ''}`;
  if (html !== rendered) { panel.innerHTML = html; rendered = html; }
}
