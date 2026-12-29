// =============================================
// effects.js — 대시보드의 큰 효과 (슈퍼카드 돌진, 축포, 슬픈 이모지)
// 효과용 요소는 화면 맨 위에 잠깐 띄웠다가 지우며, 클릭을 가로막지 않습니다.
// =============================================

import { $ } from './ui.js';

const layer = () => $('effect-layer');

// 진행 중인 효과를 모두 치움 (다음 차례가 시작될 때)
export const clearEffects = () => layer().replaceChildren();

const centerOf = (element) => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

function addPiece(className, text = '') {
  const piece = document.createElement('div');
  piece.className   = className;
  piece.textContent = text;
  layer().append(piece);
  return piece;
}

// ── 슈퍼카드: 첫 단어가 빛나며 다른 모둠 칸을 차례로 들이받고 돌아옴 ──
// onHit(i): i번째 칸에 부딪히는 순간 부름
export async function superAttack(wordElement, targetCells, onHit) {
  const start  = centerOf(wordElement);
  const flying = addPiece('flying-word', wordElement.textContent);
  flying.style.fontSize = getComputedStyle(wordElement).fontSize; // 긴 단어는 줄어든 크기 그대로
  flying.style.backgroundColor = getComputedStyle(wordElement).backgroundColor;

  const at = ({ x, y }, scale) => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
  const move = (from, to, duration, easing) =>
    flying.animate([{ transform: from }, { transform: to }], { duration, easing, fill: 'forwards' }).finished;

  let position = at(start, 1);
  const go = async (next, duration, easing) => { await move(position, next, duration, easing); position = next; };

  await go(at(start, 1.5), 350, 'ease-out'); // 힘 모으기
  for (const [i, cell] of targetCells.entries()) {
    if (!flying.isConnected) return;         // 다음 차례가 시작되면 멈춤
    await go(at(centerOf(cell), 1.5), 420, 'cubic-bezier(.6, 0, .9, .6)');
    if (!flying.isConnected) return;
    onHit(i);
    cell.animate(
      [{ transform: 'none' }, { transform: 'translateX(-1.5vmin) rotate(-1deg)' }, { transform: 'translateX(1.5vmin) rotate(1deg)' }, { transform: 'none' }],
      { duration: 300 });
  }
  await go(at(start, 1), 450, 'ease-in-out');
  flying.remove();
}

// ── 솔로카드 성공: 축포 ──
export function celebrate(cell) {
  launchConfetti(cell);
  popEmoji(cell, '🎉');
}

// 색종이만 뿌리기 (게임 종료 순위에서도 씀)
export function launchConfetti(cell) {
  const colors  = ['#f0b429', '#c0392b', '#1f66b5', '#1c7a43', '#7a3fa8'];
  const origins = [centerOf(cell), { x: innerWidth * 0.15, y: innerHeight }, { x: innerWidth * 0.85, y: innerHeight }];
  const size    = Math.min(innerWidth, innerHeight);

  origins.forEach((origin, burst) => {
    for (let i = 0; i < 45; i++) {
      const piece = addPiece('confetti');
      piece.style.backgroundColor = colors[i % colors.length];
      const angle = burst === 0 ? Math.random() * Math.PI * 2 : -Math.PI / 2 + (Math.random() - 0.5) * 1.2;
      const reach = size * (burst === 0 ? 0.2 + Math.random() * 0.4 : 0.5 + Math.random() * 0.6);
      const x = origin.x + Math.cos(angle) * reach;
      const y = origin.y + Math.sin(angle) * reach;
      const spin = Math.random() * 1080 - 540;
      piece.animate([
        { transform: `translate(${origin.x}px, ${origin.y}px)`, opacity: 1, easing: 'cubic-bezier(.1, .8, .3, 1)' },
        { transform: `translate(${x}px, ${y}px) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.4, easing: 'ease-in' },
        { transform: `translate(${x}px, ${y + size * 0.6}px) rotate(${spin}deg)`, opacity: 0 }
      ], { duration: 2200 + Math.random() * 900, delay: burst * 180, fill: 'both' }).onfinish = () => piece.remove();
    }
  });
}

// ── 솔로카드 실패: 슬픈 이모지 ──
export const showSad = (cell) => popEmoji(cell, '😢');

function popEmoji(cell, emoji) {
  const { x, y } = centerOf(cell);
  const piece = addPiece('big-emoji', emoji);
  const at = (scale, dy = 0) => `translate(${x}px, ${y + dy}px) translate(-50%, -50%) scale(${scale})`;
  piece.animate([
    { transform: at(0), opacity: 0 },
    { transform: at(1.2), opacity: 1, offset: 0.15 },
    { transform: at(1), opacity: 1, offset: 0.25 },
    { transform: at(1, 10), opacity: 1, offset: 0.85 },
    { transform: at(1, 30), opacity: 0 }
  ], { duration: 2400, fill: 'both' }).onfinish = () => piece.remove();
}
