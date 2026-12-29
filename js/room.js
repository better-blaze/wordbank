// =============================================
// room.js — Firebase와 대화하는 유일한 파일
//
// 데이터 모양:
// rooms/1234/
//   meta/    roomId, status, createdAt, groupNumbers(게임 시작 때 확정)
//   groups/  1: { tabId, connected }, 2: { ... }
//   scores/  1: 0, 2: 0 ...
//   questions/ 0: { number, text } ...      엑셀 문제 (문제번호 순)
//   settings/  answerSeconds, chooseSeconds, respondSeconds   시간 설정(초)
//   round/     index                        지금 몇 번째 문제인지 (0부터)
//              id, topic, startAt, endsAt   '문제내기'를 누르면 생김
//              instant                      즉석문제이면 true
//              turn/ { id, group, chooseEndsAt, respondSeconds,   지금 차례
//                      wordId, text, respondEndsAt,       먼저 낸 단어
//                      card,                              발동한 카드 'super' 또는 'solo'
//                      result,                            솔로카드 판정 'success' 또는 'fail'
//                      voided,                            첫 단어가 버려졌는지
//                      responses/{모둠}: { wordId, text, discarded } }
//              used/{모둠}/{단어 id}: 'used', 'inactive', 'revealed'
//              cards/{모둠}/{카드}: 'used' 또는 'inactive'
//   words/     {round id}/{모둠 번호}/{단어 id}: { text }
// =============================================

import { initializeApp } from 'firebase/app';
import {
  getDatabase, ref, get, set, update, onValue, onDisconnect, runTransaction,
  push, remove
} from 'firebase/database';
import { firebaseConfig, GAME, STATUS } from './config.js';
import { PHASE, WORD, SOLO, getPhase, getSoloState, getCardState, canStartTurn, getNextIndex } from './round.js';
import { makeId } from './storage.js';

const db = getDatabase(initializeApp(firebaseConfig));

const metaRef   = (code)    => ref(db, `rooms/${code}/meta`);
const groupsRef = (code)    => ref(db, `rooms/${code}/groups`);
const groupRef  = (code, n) => ref(db, `rooms/${code}/groups/${n}`);
const onlineRef = (code, n) => ref(db, `rooms/${code}/groups/${n}/connected`);

// 컴퓨터마다 시계가 조금씩 달라서, 서버 시계와의 차이를 받아 둠
let serverTimeOffset = 0;
onValue(ref(db, '.info/serverTimeOffset'), snap => { serverTimeOffset = snap.val() || 0; });
export const serverNow = () => Date.now() + serverTimeOffset;

// 서버가 너무 오래 답하지 않으면 기다리기를 멈춤
function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), GAME.NETWORK_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// ── 실시간으로 지켜보기 (돌려받은 함수를 부르면 그만 지켜봄) ──
const watch = (target, callback, onError) => onValue(target, snap => callback(snap.val()), onError);

export const watchMeta   = (code, callback, onError) => watch(metaRef(code), callback, onError);
export const watchGroups = (code, callback, onError) => watch(groupsRef(code), value => callback(value || {}), onError);
export const watchScores = (code, callback, onError) => watch(ref(db, `rooms/${code}/scores`), value => callback(value || {}), onError);
export const watchConnection = (callback) => watch(ref(db, '.info/connected'), callback);

export async function getMeta(code) {
  return (await withTimeout(get(metaRef(code)))).val();
}

// ── 방 만들기 (같은 번호의 방이 있으면 모두 지우고 새로 만듦) ──
export async function createRoom(code) {
  const roomId = makeId();
  await withTimeout(set(ref(db, `rooms/${code}`), {
    meta: { roomId, status: STATUS.LOBBY, createdAt: serverNow() }
  }));
  return roomId;
}

// ── 게임 시작: 지금 접속 중인 모둠으로 참가 명단을 확정 ──
// 모둠이 모자라면 false를 돌려줌
export async function startGame(code) {
  const groups  = (await withTimeout(get(groupsRef(code)))).val() || {};
  const numbers = connectedNumbers(groups);
  if (numbers.length < GAME.MIN_GROUPS) return false;

  await withTimeout(update(ref(db, `rooms/${code}`), {
    'meta/status': STATUS.PLAYING,
    'meta/groupNumbers': numbers,
    scores: Object.fromEntries(numbers.map(n => [n, 0]))
  }));
  return true;
}

// ── 게임 종료 ──
export const endGame = (code) =>
  withTimeout(set(ref(db, `rooms/${code}/meta/status`), STATUS.ENDED));

// ── 모둠 번호 차지하기: 성공하면 true ──
// 두 모둠이 동시에 눌러도 서버가 한 모둠만 통과시킴
export async function claimGroup(code, groupNumber, tabId) {
  const result = await withTimeout(runTransaction(groupRef(code, groupNumber), current => {
    const usedByOther = current?.connected && current.tabId !== tabId;
    if (usedByOther) return undefined;
    return { ...current, tabId, connected: true };
  }, { applyLocally: false }));
  return result.committed;
}

// ── 모둠의 접속 상태 유지하기 ──
// 창이 닫히거나 인터넷이 끊기면 Firebase 서버가 connected를 false로 바꿔 줌.
// 인터넷이 다시 이어지면 같은 번호를 다시 차지함.
// 다른 기기가 이 번호를 가져갔으면 onLost를 부름.
export function keepConnected(code, roomId, groupNumber, tabId, onLost) {
  let stopped = false;

  const lose = () => {
    if (stopped) return;
    stop();
    onLost();
  };

  const stopConnection = watchConnection(async connected => {
    if (!connected || stopped) return;
    try {
      const meta = await getMeta(code);
      if (stopped || meta?.roomId !== roomId) return; // 방이 바뀐 경우는 화면 쪽에서 처리
      await onDisconnect(onlineRef(code, groupNumber)).set(false);
      if (stopped) { await onDisconnect(onlineRef(code, groupNumber)).cancel(); return; }
      if (!await claimGroup(code, groupNumber, tabId)) lose();
    } catch (error) {
      console.error('[접속 유지 오류]', error);
    }
  });

  const stopGroup = watch(groupRef(code, groupNumber), group => {
    if (stopped || !group?.tabId) return;
    if (group.tabId !== tabId) { lose(); return; }
    // 예전 연결이 뒤늦게 끊기면서 false로 바뀐 경우 바로잡기
    if (group.connected === false) set(onlineRef(code, groupNumber), true).catch(console.error);
  }, console.error);

  function stop() {
    stopped = true;
    stopConnection?.();
    stopGroup?.();
    onDisconnect(onlineRef(code, groupNumber)).cancel().catch(console.error);
  }
  return stop;
}

// ── 번호 내려놓기 (내가 차지한 번호일 때만) ──
export function releaseGroup(code, groupNumber, tabId) {
  return withTimeout(runTransaction(groupRef(code, groupNumber), current => {
    if (current && current.tabId !== tabId) return undefined;
    return null;
  }, { applyLocally: false }));
}

// 접속 중인 모둠 번호만 순서대로 뽑기 → 예: [1, 3, 5]
export function connectedNumbers(groups) {
  return allGroupNumbers().filter(n => groups[n]?.tabId && groups[n].connected);
}

export function allGroupNumbers() {
  return Array.from({ length: GAME.MAX_GROUPS }, (_, i) => i + 1);
}

// =============================================
// 문제와 단어 (2단계)
// =============================================

const roundRef = (code)                => ref(db, `rooms/${code}/round`);
const wordsRef = (code, roundId)       => ref(db, `rooms/${code}/words/${roundId}`);
const groupWordsRef = (code, roundId, n)   => ref(db, `rooms/${code}/words/${roundId}/${n}`);
const wordRef  = (code, roundId, n, id)    => ref(db, `rooms/${code}/words/${roundId}/${n}/${id}`);

export const watchRound     = (code, callback, onError) => watch(roundRef(code), callback, onError);
export const watchQuestions = (code, callback, onError) => watch(ref(db, `rooms/${code}/questions`), value => callback(value || []), onError);
export const watchSettings  = (code, callback, onError) => watch(ref(db, `rooms/${code}/settings`), value => callback(value || {}), onError);
export const watchAllWords  = (code, roundId, callback, onError) => watch(wordsRef(code, roundId), value => callback(value || {}), onError);
export const watchGroupWords = (code, roundId, n, callback, onError) => watch(groupWordsRef(code, roundId, n), value => callback(value || {}), onError);

// 새 문제 목록 저장 → 첫 문제부터 다시 시작
export const saveQuestions = (code, questions) =>
  withTimeout(update(ref(db, `rooms/${code}`), { questions, round: { index: 0 } }));

// name: 'answerSeconds' | 'chooseSeconds' | 'respondSeconds'
export const saveTimeSetting = (code, name, seconds) =>
  withTimeout(set(ref(db, `rooms/${code}/settings/${name}`), seconds));

// 지금 상태가 맞을 때만 round를 바꿈 (버튼을 두 번 눌러도 한 번만 적용됨)
// isAllowed(상태, round, 지금 시각)이 true일 때만 change를 적용
// emptyRound: round가 아직 없을 때 대신 쓸 값 (엑셀 없이 즉석문제를 낼 때 필요)
async function changeRound(code, isAllowed, change, emptyRound = null) {
  const result = await withTimeout(runTransaction(roundRef(code), saved => {
    const round = saved || emptyRound;
    if (!round) return null; // 아직 서버 값을 못 받은 경우 → 서버가 진짜 값으로 다시 불러 줌
    const now = serverNow();
    if (!isAllowed(getPhase(round, now), round, now)) return undefined;
    return change(round);
  }, { applyLocally: false }));
  return result.committed;
}

const mayStartTurn = (phase, round, now) => canStartTurn(round, now);

// 문제내기: 3초 뒤 시작, 응답시간이 지나면 끝
export const startRound = (code, questions, answerSeconds) =>
  changeRound(code, phase => phase === PHASE.READY, round =>
    makeRound(round.index, questions[round.index].text, answerSeconds));

// 즉석문제: 선생님이 직접 적은 주제로 바로 시작
export const startInstantRound = (code, topic, answerSeconds) =>
  changeRound(code,
    (phase, round, now) => phase === PHASE.READY || canStartTurn(round, now),
    round => ({ ...makeRound(getNextIndex(round), topic, answerSeconds), instant: true }),
    { index: 0 });

function makeRound(index, topic, answerSeconds) {
  const startAt = serverNow() + GAME.COUNTDOWN_SECONDS * 1000;
  return { index, id: makeId(), topic, startAt, endsAt: startAt + answerSeconds * 1000 };
}

export const addTime = (code) =>
  changeRound(code, phase => phase === PHASE.COLLECTING, round => ({ ...round, endsAt: round.endsAt + GAME.EXTRA_SECONDS * 1000 }));

export const closeRound = (code) =>
  changeRound(code, phase => phase === PHASE.COLLECTING, round => ({ ...round, endsAt: serverNow() }));

export const nextQuestion = (code) =>
  changeRound(code, mayStartTurn, round => ({ index: getNextIndex(round) }));

// 단어 등록 / 수정 / 삭제
export const addWord    = (code, roundId, n, text)     => push(groupWordsRef(code, roundId, n), { text });
export const saveWord   = (code, roundId, n, id, text) => set(wordRef(code, roundId, n, id), { text });
export const deleteWord = (code, roundId, n, id)       => remove(wordRef(code, roundId, n, id));

// =============================================
// 차례 진행 (3단계)
// 차례와 낸 단어를 모두 round 안에 두고 한 번에 바꾸므로,
// 여러 모둠이 동시에 눌러도 서로의 기록을 덮어쓰지 않음.
// =============================================

// 출제: 이 모둠의 선택 시간 시작 (대시보드에 남아 있던 단어는 지워짐)
export const startTurn = (code, groupNumber, { chooseSeconds, respondSeconds }) =>
  changeRound(code, mayStartTurn, round => ({
    ...round,
    turn: { id: makeId(), group: groupNumber, chooseEndsAt: serverNow() + chooseSeconds * 1000, respondSeconds }
  }));

// 남은 단어 공개: 부를 때마다 아직 공개하지 않은 단어를 하나씩 대시보드에 보여줌
// (빠르게 두 번 눌러도 서버의 최신 기록을 보고 다음 단어를 고르므로 두 개가 공개됨)
export const revealNextWord = (code, groupNumber, wordIds) =>
  changeRound(code, mayStartTurn, round => {
    const nextId = wordIds.find(id => !round.used?.[groupNumber]?.[id]);
    if (!nextId) return undefined;
    return { ...round, turn: null, used: mark(round.used, groupNumber, nextId, WORD.REVEALED) };
  });

// 10초 중 취소: 차례 무효
export const cancelTurn = (code) =>
  changeRound(code, phase => phase === PHASE.CHOOSING, round => ({ ...round, turn: null }));

// 대응 시간을 바로 끝내기 (대시보드의 '끝' 버튼)
export const endResponse = (code, turnId) =>
  changeRound(code, phase => phase === PHASE.RESPONDING, round =>
    round.turn.id === turnId ? { ...round, turn: { ...round.turn, respondEndsAt: serverNow() } } : undefined);

// 카드 발동: 차례인 모둠이 단어를 내기 전에, 한 장만
// 이때는 turn에만 적어 두므로 취소되거나 10초가 지나면 카드가 저절로 돌아옴
export const activateCard = (code, turnId, groupNumber, card) =>
  changeRound(code, phase => phase === PHASE.CHOOSING, round => {
    const turn = round.turn;
    if (turn.id !== turnId || turn.group !== groupNumber || turn.card) return undefined;
    if (getCardState(round, groupNumber, card) !== WORD.READY) return undefined;
    return { ...round, turn: { ...turn, card } };
  });

// 솔로카드 판정: 버려지지 않은 대응 단어가 하나도 없으면 성공
export const judgeSolo = (code) =>
  changeRound(code, (phase, round, now) => getSoloState(round, now) === SOLO.JUDGE, round => {
    const survived = Object.values(round.turn.responses).some(response => response && !response.discarded);
    return { ...round, turn: { ...round.turn, result: survived ? SOLO.FAIL : SOLO.SUCCESS } };
  });

// 단어(used)나 카드(cards) 기록에 상태 하나를 더한 새 기록 만들기
const mark = (record, groupNumber, id, state) => ({
  ...record,
  [groupNumber]: { ...record?.[groupNumber], [id]: state }
});

// 단어 내기: 차례인 모둠이면 '첫 단어', 다른 모둠이면 '대응 단어'
export function submitWord(code, turnId, groupNumber, wordId, text) {
  const tappedAt = serverNow(); // 실제로 누른 시각을 기준으로 판단
  const inTime = (endsAt) => tappedAt < endsAt && serverNow() < endsAt + GAME.LATE_ALLOW_MS;

  return changeRound(code, () => true, round => {
    const turn = round.turn;
    if (turn?.id !== turnId || round.used?.[groupNumber]?.[wordId]) return undefined;

    let newTurn;
    let cards = round.cards || null;
    if (turn.group === groupNumber) {
      if (turn.text || !inTime(turn.chooseEndsAt)) return undefined;
      newTurn = { ...turn, wordId, text, respondEndsAt: serverNow() + (turn.respondSeconds || GAME.RESPOND_SECONDS) * 1000 };
      if (turn.card) cards = mark(cards, groupNumber, turn.card, WORD.USED); // 이제 카드를 진짜로 씀
    } else {
      if (!turn.text || turn.voided || turn.responses?.[groupNumber] || !inTime(turn.respondEndsAt)) return undefined;
      newTurn = { ...turn, responses: { ...turn.responses, [groupNumber]: { wordId, text } } };
    }
    return { ...round, turn: newTurn, cards, used: mark(round.used, groupNumber, wordId, WORD.USED) };
  });
}

// 버리기 (5초 대응이 끝난 뒤에만)
export const discardWord = (code, turnId, groupNumber) =>
  changeRound(code, phase => phase === PHASE.CHECKING, round => {
    const turn = round.turn;
    if (turn.id !== turnId || turn.voided) return undefined;

    // 대응 단어: 그 단어만 삭제 (이미 USED라서 다시 낼 수 없음)
    if (turn.group !== groupNumber) {
      const response = turn.responses?.[groupNumber];
      if (!response || turn.result) return undefined;
      return { ...round, turn: { ...turn, responses: { ...turn.responses, [groupNumber]: { ...response, discarded: true } } } };
    }

    // 첫 단어: 차례 종료. 첫 단어, 사용한 카드, 남아 있는 대응 단어를 모두 회색(비활성)으로
    let used = mark(round.used, groupNumber, turn.wordId, WORD.INACTIVE);
    Object.entries(turn.responses || {}).forEach(([n, response]) => {
      if (response && !response.discarded) used = mark(used, n, response.wordId, WORD.INACTIVE);
    });
    const cards = turn.card ? mark(round.cards, groupNumber, turn.card, WORD.INACTIVE) : round.cards || null;
    return { ...round, turn: { ...turn, voided: true }, used, cards };
  });

// 점수 더하기 / 빼기 (0점보다 작아지지 않음)
export const changeScore = (code, groupNumber, amount) =>
  withTimeout(runTransaction(ref(db, `rooms/${code}/scores/${groupNumber}`),
    score => Math.max(0, (score || 0) + amount)));
