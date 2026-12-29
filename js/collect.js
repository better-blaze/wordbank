// =============================================
// collect.js — 모둠 화면: 카운트다운, 단어 모으기, 단어 내기
// 우리 모둠의 단어만 읽으므로 다른 모둠 단어는 이 화면에 오지 않습니다.
// =============================================

import * as Room from './room.js';
import {
  PHASE, WORD, CARD, SOLO, getPhase, getSoloState, getCardState, getPhaseEnd, isPlayPhase, getWordState, isMute,
  secondsUntil, formatPhaseTime, isUrgent
} from './round.js';
import { $, showToast, showError, fitOneLine } from './ui.js';

// 비교할 때는 대소문자와 앞뒤 공백을 무시함
const compareKey = (text) => text.trim().toLowerCase();

export function startCollecting(code, groupNumber) {
  let round     = null;
  let words     = {};       // { 단어id: { text } }
  let shownPhase = null;
  let shownSolo  = null;
  let editingId = null;     // 지금 수정 중인 단어
  let stopWords = null;
  let submitting = false;   // 낸 단어를 서버에 보내는 중
  let listKey   = '';       // 지금 그려진 단어 목록의 내용
  const seenIds = new Set(); // 이미 보여준 단어 (새 단어만 톡 튀게 하려고)

  const input  = $('word-input');
  const dialog = $('word-dialog');
  const canEdit = () => getPhase(round, Room.serverNow()) === PHASE.COLLECTING;

  // ── 0.1초마다: 남은 시간 표시, 상태가 바뀌면 화면도 바꿈 ──
  function tick() {
    const now   = Room.serverNow();
    const phase = getPhase(round, now);
    const solo  = getSoloState(round, now);
    if (phase !== shownPhase || solo !== shownSolo) {
      const phaseChanged = phase !== shownPhase;
      shownPhase = phase;
      shownSolo  = solo;
      if (phaseChanged) showPhase(phase);
      else renderBanner();
    }
    if (phase === PHASE.COUNTDOWN) $('group-countdown').textContent = secondsUntil(round.startAt, now);
    else {
      const end  = getPhaseEnd(round, phase);
      const left = end && secondsUntil(end, now);
      $('collect-timer').textContent = end ? formatPhaseTime(phase, left) : '';
      $('collect-timer').classList.toggle('urgent', !!end && isUrgent(phase, left));
    }
  }

  function showPhase(phase) {
    const collecting = phase === PHASE.COLLECTING;
    $('group-wait').hidden      = phase !== PHASE.READY;
    $('group-countdown').hidden = phase !== PHASE.COUNTDOWN;
    $('group-collect').hidden   = !collecting && !isPlayPhase(phase);
    $('word-form').hidden       = !collecting;
    if (collecting) input.focus();
    else {
      input.value = '';
      if (dialog.open) dialog.close();
    }
    renderBanner();
    renderCards();
    renderWords();
  }

  // ── 지금 단어를 눌러서 낼 수 있는지 ──
  function canSubmit() {
    const phase = getPhase(round, Room.serverNow());
    const mine  = round?.turn?.group === groupNumber;
    if (submitting) return false;
    if (phase === PHASE.CHOOSING) return mine;
    return phase === PHASE.RESPONDING && !mine && !round.turn.responses?.[groupNumber];
  }

  // ── 아이템 카드 2장 ──
  const cardButtons = { [CARD.SUPER]: $('card-super'), [CARD.SOLO]: $('card-solo') };
  const cardNames   = { [CARD.SUPER]: '⚡ 슈퍼카드', [CARD.SOLO]: '⭐ 솔로카드' };

  function renderCards() {
    $('card-box').hidden = !isPlayPhase(shownPhase);
    const turn    = round?.turn;
    const myTurn  = shownPhase === PHASE.CHOOSING && turn.group === groupNumber;
    Object.entries(cardButtons).forEach(([card, button]) => {
      const state  = getCardState(round, groupNumber, card);
      const active = myTurn && turn.card === card;
      button.hidden   = state === WORD.USED;                      // 쓴 카드는 사라짐
      button.disabled = !myTurn || !!turn.card || state !== WORD.READY;
      button.classList.toggle('inactive', state === WORD.INACTIVE); // 첫 단어가 버려진 카드는 회색
      button.classList.toggle('active', active);
    });
  }

  Object.entries(cardButtons).forEach(([card, button]) => {
    button.onclick = async () => {
      if (!round?.turn) return;
      try {
        if (!await Room.activateCard(code, round.turn.id, groupNumber, card)) showToast('카드를 쓰지 못했어요.', true);
      } catch (error) { showError(error); }
    };
  });

  // ── 단어 목록 위의 안내 띠 ──
  function renderBanner() {
    const banner = $('turn-banner');
    const phase  = shownPhase;
    banner.hidden = !isPlayPhase(phase);
    if (banner.hidden) return;

    const turn = round.turn;
    const mine = turn?.group === groupNumber;
    const mute = isMute(round, groupNumber, words);
    const myWord = mine ? turn.text : turn?.responses?.[groupNumber]?.text;
    let text  = '';
    let style = '';

    if (phase === PHASE.CHOOSING) {
      text  = mine ? '우리 차례! 낼 단어를 눌러요' : `${turn.group}모둠이 단어를 고르고 있어요`;
      style = mine ? 'my-turn' : '';
      if (mine && turn.card) text = `${cardNames[turn.card]} 발동! 낼 단어를 눌러요`;
      if (!mine && turn.card === CARD.SOLO) text = `${turn.group}모둠 ⭐ 솔로카드 발동!`;
    } else if (phase === PHASE.RESPONDING) {
      if (myWord)    text = `'${myWord}' 냈어요!`;
      else if (mute) text = '🤐 낼 단어가 없어요';
      else { text = `${turn.group}모둠: ${turn.text} → 단어를 하나 눌러요!`; style = 'respond'; }
    } else if (phase === PHASE.CHECKING) {
      if (turn.voided)                       text = '첫 단어가 버려져서 이번 차례는 끝났어요';
      else if (shownSolo === SOLO.SUCCESS)   text = `${turn.group}모둠 솔로카드 성공! 🎉`;
      else if (shownSolo === SOLO.FAIL)      text = `${turn.group}모둠 솔로카드 실패 😢`;
      else if (turn.card === CARD.SUPER)     text = `${turn.group}모둠의 ⚡ 슈퍼카드 공격!`;
      else                                   text = '선생님이 확인하고 있어요';
    } else if (Object.keys(words).some(id => getWordState(round, groupNumber, id) === WORD.REVEALED)) {
      text = mute ? '남은 단어를 모두 공개했어요!' : '남은 단어를 하나씩 공개하고 있어요';
    } else if (mute) {
      text = '🤐 낼 단어가 없어요';
    } else {
      text = mine ? '시간이 지나서 차례가 넘어갔어요' : '선생님이 차례를 고르고 있어요';
    }
    banner.textContent = text;
    banner.className   = `turn-banner ${style}`;
  }

  // ── 단어 내기: 한 번 누르면 바로 제출 (확인 창 없음) ──
  async function submitWord(id) {
    if (!canSubmit()) return;
    submitting = true;
    renderWords();
    try {
      const accepted = await Room.submitWord(code, round.turn.id, groupNumber, id, words[id].text);
      if (!accepted) showToast('시간이 지나서 내지 못했어요.', true);
    } catch (error) { showError(error); }
    submitting = false;
    renderWords();
  }

  function renderWords() {
    const editing = shownPhase === PHASE.COLLECTING;
    const sending = canSubmit();
    // 이미 낸 단어는 빼고, 비활성 단어는 회색으로 남김
    const entries = Object.entries(words)
      .map(([id, word]) => ({ id, text: word.text, state: getWordState(round, groupNumber, id) }))
      .filter(word => word.state !== WORD.USED);

    // 내용이 그대로면 다시 그리지 않음 (다른 모둠이 단어를 낼 때 내 터치가 끊기는 것을 막음)
    const newKey = JSON.stringify([entries, editing, sending]);
    if (newKey === listKey) return;
    listKey = newKey;

    const readyCount = entries.filter(word => word.state === WORD.READY).length;
    $('word-count').textContent = isPlayPhase(shownPhase) ? `남은 단어 ${readyCount}개` : `모은 단어 ${readyCount}개`;
    $('word-list').replaceChildren(...entries.map(({ id, text, state }) => {
      const button = document.createElement('button');
      button.type        = 'button';
      button.className   = `word-chip ${seenIds.has(id) ? '' : 'new'} ${state} ${sending ? 'sendable' : ''}`;
      button.textContent = text;
      button.disabled    = state !== WORD.READY || !(editing || sending);
      button.onclick     = () => (canEdit() ? openEditor(id) : submitWord(id));
      seenIds.add(id);
      return button;
    }));
    [...$('word-list').children].forEach(fitOneLine);
  }

  // ── 등록할 수 있는 단어인지 검사 (exceptId: 수정 중인 자기 자신은 제외) ──
  function isDuplicate(text, exceptId = null) {
    return Object.entries(words).some(([id, word]) =>
      id !== exceptId && compareKey(word.text) === compareKey(text));
  }

  function shake(element) {
    element.classList.remove('shake');
    void element.offsetWidth; // 애니메이션을 처음부터 다시 시작시키는 방법
    element.classList.add('shake');
  }

  // ── 단어 등록 (엔터) ──
  $('word-form').onsubmit = (event) => {
    event.preventDefault();
    const text = input.value.trim();
    input.focus();
    if (!text || !canEdit()) return;
    if (isDuplicate(text)) {
      shake(input);
      showToast('이미 적은 단어예요.', true);
      return;
    }
    input.value = '';
    Room.addWord(code, round.id, groupNumber, text).catch(showError);
  };

  // ── 단어 수정 / 삭제 창 ──
  function openEditor(id) {
    if (!canEdit()) return;
    editingId = id;
    $('word-edit-input').value = words[id].text;
    dialog.showModal();
    $('word-edit-input').select();
  }

  $('word-edit-form').onsubmit = (event) => {
    event.preventDefault();
    const text = $('word-edit-input').value.trim();
    if (!canEdit() || !words[editingId]) { dialog.close(); return; }
    if (!text || isDuplicate(text, editingId)) {
      shake($('word-edit-input'));
      if (text) $('word-edit-guide').textContent = '이미 적은 단어예요.';
      return;
    }
    Room.saveWord(code, round.id, groupNumber, editingId, text).catch(showError);
    dialog.close();
  };
  $('btn-word-delete').onclick = () => {
    if (canEdit()) Room.deleteWord(code, round.id, groupNumber, editingId).catch(showError);
    dialog.close();
  };
  $('btn-word-cancel').onclick = () => dialog.close();
  dialog.onclose = () => {
    editingId = null;
    $('word-edit-guide').textContent = '';
    if (canEdit()) input.focus();
  };

  // ── 실시간 연결 ──
  const stopRound = Room.watchRound(code, value => {
    const isNewRound = value?.id !== round?.id;
    round = value;
    if (isNewRound) {
      stopWords?.();
      stopWords = null;
      words = {};
      if (dialog.open) dialog.close();
      renderWords();
      $('collect-topic').textContent = round?.topic || '';
      if (round?.id) {
        stopWords = Room.watchGroupWords(code, round.id, groupNumber, saved => {
          words = saved;
          renderBanner();
          renderWords();
        }, showError);
      }
    }
    tick();
    renderBanner();
    renderCards();
    renderWords();
  }, showError);
  const timer = setInterval(tick, 100);

  return function stop() {
    clearInterval(timer);
    stopRound();
    stopWords?.();
    if (dialog.open) dialog.close();
  };
}
