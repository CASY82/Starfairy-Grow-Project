import { $ } from '../dom/dom.js';
import { ALL_HEROES, RARITY_COLOR, heroSdImagePath } from '../domain/heroCatalog.js';
import { RESONANCE_UNLOCK_HEROES } from '../domain/progression.js';

const RARITY_TAG = { legendary: 'L', epic: 'E', rare: 'R', magic: 'M', common: 'C' };
const MILESTONES = [5, 10, 15, 20, 25, 30];

function resonanceCard(store) {
  const info = store.resonance();
  const rewards = info.rewards.map(r => `<button data-resonance="${r.at}" ${r.reached && !r.claimed ? '' : 'disabled'}>별 ${r.at}개<br>${r.claimed ? '수령 완료' : `별의 인연 ${r.starBond}`}</button>`).join('');
  const guide = !info.unlocked ? `정령 ${RESONANCE_UNLOCK_HEROES}종을 모으면 공명이 시작돼요.`
    : info.next ? `별 ${info.next}개에서 다음 공명 · 지금 ${info.next - info.total}개 남았어요.` : '공명이 최대예요.';
  return `<section class="resonance-card" aria-label="별무리 공명">
    <div class="resonance-head"><strong>별무리 공명 · 별 합계 ${info.total}</strong><strong>파티 능력치 +${info.percent}%</strong></div>
    <div class="resonance-track"><i style="width:${Math.min(100, info.total / 1.8)}%"></i></div>
    <p class="pg-note">보유한 모든 정령의 성급을 더해요. 편성하지 않은 정령도 힘이 됩니다. ${guide}</p>
    <div class="resonance-rewards">${rewards}</div>
  </section>`;
}

export function initDexView({ store, toast, onChange, openHeroDetail }) {
  $('#dexPanel').addEventListener('click', event => {
    const card = event.target.closest('.dex-card');
    if (card && card.dataset.owned === '1') { openHeroDetail(card.dataset.name); return; }
    const resonanceBtn = event.target.closest('button[data-resonance]');
    if (resonanceBtn) {
      const result = store.claimResonance(Number(resonanceBtn.dataset.resonance));
      if (result.ok) { toast.show(`별무리 공명 보상 · 별의 인연 +${result.starBond}`); store.saveGame(); onChange(); }
      return;
    }
    const btn = event.target.closest('button[data-milestone]');
    if (btn) {
      const result = store.claimDexMilestone(Number(btn.dataset.milestone));
      if (!result.ok) {
        if (result.reason === 'not-enough') toast.show('아직 수집 종수가 부족해요.');
        else if (result.reason === 'claimed') toast.show('이미 수령했어요.');
        return;
      }
      toast.show('수집 마일스톤 보상을 받았습니다.');
      store.saveGame();
      onChange();
    }
  });
}

export function refreshDexView(store) {
  const owned = store.state.heroes;
  const ownedCount = Object.keys(owned).length;
  const cards = ALL_HEROES.map(hero => {
    const isOwned = hero.name in owned;
    const heroState = owned[hero.name];
    const color = RARITY_COLOR[hero.rarity];
    return `<div class="dex-card" data-name="${hero.name}" data-owned="${isOwned ? 1 : 0}" style="border-color:${isOwned ? color : 'var(--line)'}${isOwned ? '' : ';cursor:default'}">
      <img src="${heroSdImagePath(hero.name)}" alt="${hero.name}" ${isOwned ? '' : 'class="locked"'}>
      <span class="dex-rarity-tag" style="background:${color}">${RARITY_TAG[hero.rarity]}</span>
      ${isOwned ? `<span class="dex-badge">Lv.${heroState.level} ★${heroState.star}</span>` : `<span class="dex-badge">미보유</span>`}
    </div>`;
  }).join('');

  const milestoneButtons = MILESTONES.map(count => {
    const claimed = store.state.claimedDexMilestones.includes(count);
    const reachable = ownedCount >= count;
    return `<button data-milestone="${count}" ${claimed || !reachable ? 'disabled' : ''}>${count}종${claimed ? ' 완료' : reachable ? ' 수령가능' : ''}</button>`;
  }).join('');

  $('#dexPanel').innerHTML = `
    ${resonanceCard(store)}
    <div class="dex-header"><span>수집 ${ownedCount} / ${ALL_HEROES.length}</span><span>${Math.round((ownedCount / ALL_HEROES.length) * 100)}%</span></div>
    <div class="dex-grid">${cards}</div>
    <div class="dex-milestones">${milestoneButtons}</div>
  `;
}
