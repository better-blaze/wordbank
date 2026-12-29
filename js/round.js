// =============================================
// round.js — 문제 하나의 진행 상태 계산
//
// 서버에는 '끝나는 시각'만 저장하고, 각 화면이 서버 시계로 지금 상태를 계산합니다.
// 그래서 교사 화면을 새로고침해도 타이머가 멈추지 않습니다.
// =============================================

import { GAME } from './config.js';

export const PHASE = {
  READY: 'ready',           // 대기: 아직 문제를 내지 않음
  COUNTDOWN: 'countdown',   // 3초 카운트다운
  COLLECTING: 'collecting', // 단어 모으기
  SELECT: 'select',         // 차례 선택: 대시보드에서 모둠을 고름
  CHOOSING: 'choosing',     // 선택(기본 10초): 먼저 내는 모둠이 단어를 고름
  RESPONDING: 'responding', // 대응(기본 5초): 다른 모둠이 단어를 냄
  CHECKING: 'checking'      // 확인: 교사가 버리기. 여기서 바로 다음 차례도 고를 수 있음
};

// 낸 단어와 카드의 상태
export const WORD = {
  READY: 'ready',       // 아직 낼 수 있음
  USED: 'used',         // 이미 냄 → 목록에서 사라짐
  REVEALED: 'revealed', // '남은 단어 공개'로 대시보드에 보여줌
  INACTIVE: 'inactive'  // 첫 단어가 버려진 차례의 단어 → 회색, 이 문제에서는 못 씀
};

// 아이템 카드: 문제마다 모둠별로 한 장씩
export const CARD = {
  SUPER: 'super',  // 5초 대응이 끝날 때까지 발동한 모둠과 교사 화면에만 보임
  SOLO: 'solo'     // 발동하자마자 대시보드에도 보임
};

// 솔로카드의 진행 상태
export const SOLO = {
  WAITING: 'waiting', // 늦게 도착하는 단어를 잠깐 기다리는 중
  JUDGE: 'judge',     // 대응 단어가 있어서 교사의 '판정'이 필요함
  SUCCESS: 'success',
  FAIL: 'fail'
};

export function getPhase(round, now) {
  if (!round?.id) return PHASE.READY;
  if (now < round.startAt) return PHASE.COUNTDOWN;
  if (now < round.endsAt) return PHASE.COLLECTING;

  const turn = round.turn;
  if (!turn) return PHASE.SELECT;
  if (!turn.text) return now < turn.chooseEndsAt ? PHASE.CHOOSING : PHASE.SELECT; // 시간이 지나면 차례 넘어감
  return now < turn.respondEndsAt ? PHASE.RESPONDING : PHASE.CHECKING;
}

// 지금 상태의 타이머가 끝나는 시각 (타이머가 없는 상태면 null)
export function getPhaseEnd(round, phase) {
  switch (phase) {
    case PHASE.COUNTDOWN:  return round.startAt;
    case PHASE.COLLECTING: return round.endsAt;
    case PHASE.CHOOSING:   return round.turn.chooseEndsAt;
    case PHASE.RESPONDING: return round.turn.respondEndsAt;
    default: return null;
  }
}

// 솔로카드를 쓴 차례의 상태 (솔로카드 차례가 아니거나 첫 단어가 버려졌으면 null)
export function getSoloState(round, now) {
  const turn = round?.turn;
  if (turn?.card !== CARD.SOLO || turn.voided || getPhase(round, now) !== PHASE.CHECKING) return null;
  if (turn.result) return turn.result;
  if (Object.values(turn.responses || {}).some(Boolean)) return SOLO.JUDGE;
  return now < turn.respondEndsAt + GAME.SOLO_SETTLE_MS ? SOLO.WAITING : SOLO.SUCCESS;
}

// 교사가 다음 차례를 고르거나 다음 문제로 넘어갈 수 있는 상태인지 
// 솔로카드 판정을 기다리는 중에도 바로 다음 차례로 넘어갈 수 있음
export function canStartTurn(round, now) {
  const phase = getPhase(round, now);
  if (phase === PHASE.SELECT) return true;
  return phase === PHASE.CHECKING && getSoloState(round, now) !== SOLO.WAITING;
}

// '다음문제'를 누르면 나올 엑셀 문제의 위치
// 즉석문제는 엑셀 순서를 쓰지 않으므로, 끝나면 원래 하려던 문제(index)로 이어짐
export function getNextIndex(round) {
  if (!round) return 0;
  return round.id && !round.instant ? round.index + 1 : round.index;
}

export const getCardState = (round, groupNumber, card) =>
  round?.cards?.[groupNumber]?.[card] || WORD.READY;

// 단어 모으기가 끝난 뒤인지
export const isPlayPhase = (phase) =>
  ![PHASE.READY, PHASE.COUNTDOWN, PHASE.COLLECTING].includes(phase);

export const getWordState = (round, groupNumber, wordId) =>
  round?.used?.[groupNumber]?.[wordId] || WORD.READY;

// 낼 단어가 하나도 없는 모둠인지 (🤐)
export const isMute = (round, groupNumber, groupWords) =>
  getReadyIds(round, groupNumber, groupWords).length === 0;

// 아직 낼 수 있는 단어들의 id
export const getReadyIds = (round, groupNumber, groupWords) =>
  Object.keys(groupWords || {}).filter(id => getWordState(round, groupNumber, id) === WORD.READY);

// 단어가 남은 모둠이 딱 하나면 그 번호, 아니면 null ('남은 단어 공개'를 할 수 있는 모둠)
export function getLastGroup(round, groupNumbers, words) {
  const left = groupNumbers.filter(n => !isMute(round, n, words[n]));
  return left.length === 1 ? left[0] : null;
}

// 남은 초 (올림: 0.1초 남아도 1로 표시)
export const secondsUntil = (time, now) => Math.max(0, Math.ceil((time - now) / 1000));

// 150 → "2:30"
export const formatTime = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

// 타이머 글자: 모으기는 2:30 모양, 짧은 타이머는 숫자만
export const formatPhaseTime = (phase, seconds) =>
  phase === PHASE.COLLECTING ? formatTime(seconds) : String(seconds);
export const isUrgent = (phase, seconds) =>
  phase === PHASE.COLLECTING ? seconds <= 10
  : (phase === PHASE.CHOOSING || phase === PHASE.RESPONDING) && seconds <= 3;
