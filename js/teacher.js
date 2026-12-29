// =============================================
// teacher.js — 교사 화면
// =============================================

import { GAME, STATUS, TIME_SETTINGS, getTimes } from './config.js';
import { readQuestions } from './questions.js';
import * as Room from './room.js';
import {
  PHASE, WORD, CARD, SOLO, getPhase, getSoloState, getPhaseEnd, canStartTurn, getNextIndex, isPlayPhase, getWordState, isMute, getLastGroup,
  secondsUntil, formatTime, formatPhaseTime, isUrgent
} from './round.js';
import { $, showView, showToast, showError, askChoice, fitOneLine } from './ui.js';

let boardWindow = null; // 대시보드 팝업 창

// onExit(안내글): 첫 화면으로 돌아갈 때 부름
export function enterTeacher(code, roomId, onExit) {
  let meta     = null;
  let groups   = {};
  let starting = false;
  let questions = [];
  let round     = null;
  let words     = {};    // { 모둠 번호: { 단어id: { text } } }
  let times     = getTimes(null); // { answerSeconds, chooseSeconds, respondSeconds }
  let shownPhase = null;
  let shownSolo  = null;
  let busy      = false; // 버튼을 눌러 서버의 답을 기다리는 중
  let stopWords = null;

  const groupCards = Room.allGroupNumbers().map(makeGroupCard);
  $('teacher-groups').replaceChildren(...groupCards.map(({ box }) => box));

  $('teacher-code').textContent = code;
  showView('view-teacher');

  // ── 화면 그리기 ──
  function render() {
    if (!meta) return;
    const playing   = meta.status === STATUS.PLAYING;
    const ended     = meta.status === STATUS.ENDED;
    const connected = Room.connectedNumbers(groups);
    const members   = meta.groupNumbers || [];

    // 모둠 접속 카드: 카드는 그대로 두고 내용만 바꿈 (단어를 누르는 도중 버튼이 바뀌는 것을 막음)
    const turn = round?.turn;
    const cardShown = turn?.card && (turn.text || getPhase(round, Room.serverNow()) === PHASE.CHOOSING);
    groupCards.forEach(({ box, label, item, list }, i) => {
      const n = i + 1;
      const isOnline = connected.includes(n);
      const isMember = meta.status === STATUS.LOBBY || members.includes(n);
      box.className = `group-card ${isMember && isOnline ? 'online' : ''} ${isMember ? '' : 'absent'}`;
      if (!isMember)     label.textContent = '참가 안 함';
      else if (isOnline) label.textContent = '🟢 접속 중';
      else               label.textContent = playing ? '🔴 연결 끊김' : '기다리는 중';

      // 이번 차례에 발동한 카드 (슈퍼카드도 교사 화면에는 바로 보임)
      item.hidden = !(playing && cardShown && turn.group === n);
      item.textContent = turn?.card === CARD.SUPER ? '⚡ 슈퍼카드 발동' : '⭐ 솔로카드 발동';
      list.hidden = !playing || !isMember;
      if (!list.hidden) updateWordList(list, n);
    });

    $('teacher-groups').classList.toggle('with-words', playing);

    // 게임 시작 전 / 후 버튼
    const enough = connected.length >= GAME.MIN_GROUPS;
    $('btn-start').hidden   = playing || ended;
    $('btn-start').disabled = !enough || starting;
    $('btn-open-board').hidden = !playing && !ended;
    $('btn-end').hidden        = !playing;
    $('btn-end').disabled      = busy;
    $('settings-panel').hidden = ended;
    $('teacher-status').textContent =
      ended ? '게임이 끝났어요. 대시보드에서 순위를 확인하세요.'
      : playing ? `게임 진행 중 · ${members.length}모둠 참가`
      : enough ? `${connected.length}모둠 접속! 게임을 시작할 수 있어요.`
      : `${connected.length}모둠 접속 · ${GAME.MIN_GROUPS}모둠부터 시작할 수 있어요.`;
    renderRound(playing);
  }

  function makeGroupCard(n) {
    const box   = document.createElement('div');
    const name  = document.createElement('strong');
    const label = document.createElement('span');
    const item  = document.createElement('em');
    const list  = document.createElement('ul');
    name.textContent = `${n}모둠`;
    item.className   = 'used-card';
    list.className   = 'teacher-words';
    box.append(name, label, item, list);
    return { box, label, item, list };
  }

  // 한 모둠이 지금까지 등록한 단어. 누르면 삭제할 수 있음
  function updateWordList(list, groupNumber) {
    const groupWords = words[groupNumber] || {};
    const items = new Map([...list.children].map(item => [item.dataset.id, item]));
    items.forEach((item, id) => { if (!groupWords[id]) item.remove(); }); // 사라진 단어 치우기

    Object.entries(groupWords).forEach(([id, word]) => {
      let item = items.get(id);
      if (!item) {
        item = document.createElement('li');
        item.dataset.id = id;
        const button = document.createElement('button');
        button.onclick = () => deleteWord(groupNumber, id);
        item.append(button);
        list.append(item);
      }
      const state = getWordState(round, groupNumber, id); // 낸 단어는 취소선, 비활성은 회색
      item.className = `new ${state}`;
      if (item.firstChild.textContent !== word.text) {
        item.firstChild.textContent = word.text;
        fitOneLine(item.firstChild);
      }
      item.firstChild.disabled    = state === WORD.USED; // 이미 낸 단어는 대시보드에서 버림
      item.firstChild.title       = item.firstChild.disabled ? '이미 낸 단어' : '눌러서 삭제';
    });
  }

  async function deleteWord(groupNumber, id) {
    const roundId = round?.id;
    const text    = words[groupNumber]?.[id]?.text;
    if (!roundId || !text) return;
    const ok = await askChoice(`${groupNumber}모둠의 '${text}' 단어를 삭제할까요?`, [
      { label: '삭제', value: true, style: 'btn-danger' },
      { label: '취소', value: false, style: 'btn-light' }
    ]);
    if (!ok) return;
    if (round?.id === roundId && getWordState(round, groupNumber, id) === WORD.USED) {
      showToast('그 사이 모둠이 낸 단어예요. 대시보드에서 버려 주세요.', true);
      return;
    }
    Room.deleteWord(code, roundId, groupNumber, id).catch(showError);
  }

  // ── 문제 진행 칸과 버튼 ──
  function renderRound(playing) {
    const phase    = getPhase(round, Room.serverNow());
    const index    = round?.index ?? 0;
    const question = questions[index];
    const now      = Room.serverNow();
    const solo     = getSoloState(round, now);
    const canStart = canStartTurn(round, now);
    const running  = phase !== PHASE.READY && !canStart;
    const instant  = !!round?.instant;
    const isLast   = getNextIndex(round) >= questions.length;
    const turn     = round?.turn;
    const allMute  = isPlayPhase(phase) && canStart
      && (meta.groupNumbers || []).every(n => isMute(round, n, words[n]));

    $('round-panel').hidden = !playing;
    $('round-number').textContent = instant ? '즉석문제' : question ? `문제 ${index + 1} / ${questions.length}` : '문제 없음';
    $('round-topic').textContent  = round?.topic || question?.text || '아래에서 엑셀을 올리거나 즉석문제를 내 주세요.';
    $('round-guide').textContent  = {
      [PHASE.READY]:      question ? "'문제내기'를 누르면 모둠 화면에 나가요." : '',
      [PHASE.COUNTDOWN]:  '곧 시작해요!',
      [PHASE.COLLECTING]: '단어를 모으는 중이에요.',
      [PHASE.SELECT]:     '대시보드에서 모둠 칸의 빈 곳을 눌러 차례를 골라 주세요.',
      [PHASE.CHOOSING]:   `${turn?.group}모둠이 단어를 고르고 있어요.`,
      [PHASE.RESPONDING]: `${turn?.group}모둠: ${turn?.text} · 다른 모둠이 대응하는 중이에요.`,
      [PHASE.CHECKING]:   turn?.voided ? '첫 단어를 버려서 차례가 끝났어요. 다음 차례를 골라 주세요.'
        : '대시보드에서 버릴 단어를 누르거나 다음 차례를 골라 주세요.'
    }[phase];
    if (solo === SOLO.JUDGE)        $('round-guide').textContent = "⭐ 솔로카드! 대시보드에서 버릴 단어를 버린 뒤 '판정'을 눌러 주세요. 판정 없이 다음 차례로 넘어가도 돼요.";
    else if (solo === SOLO.SUCCESS) $('round-guide').textContent = '⭐ 솔로카드 성공! 2점을 주고 다음 차례를 골라 주세요.';
    else if (solo === SOLO.FAIL)    $('round-guide').textContent = '⭐ 솔로카드 실패. 다음 차례를 골라 주세요.';
    $('btn-judge').hidden   = solo !== SOLO.JUDGE;
    $('btn-judge').disabled = busy;

    // 한 모둠만 단어가 남았으면 공개하는 방법을 안내
    const lastGroup = isPlayPhase(phase) && canStart ? getLastGroup(round, meta.groupNumbers || [], words) : null;
    if (lastGroup && solo !== SOLO.JUDGE) {
      $('round-guide').textContent = `${lastGroup}모둠만 단어가 남았어요. 대시보드에서 ${lastGroup}모둠 칸의 빈 곳을 누를 때마다 하나씩 공개돼요.`;
    }

    if (allMute && solo !== SOLO.JUDGE) $('round-guide').textContent = `모든 모둠이 🤐! ${isLast ? "더 낼 엑셀 문제가 없어요. '즉석문제'를 내거나 게임을 끝내 주세요." : "'다음문제'를 눌러 주세요."}`;
    else if (isLast && canStart && questions.length) $('round-guide').textContent += ' (마지막 문제)';
    $('btn-next').classList.toggle('attention', allMute && !isLast && solo !== SOLO.JUDGE);

    $('btn-ask').disabled      = busy || phase !== PHASE.READY || !question;
    $('btn-instant').disabled  = busy || running;
    $('btn-next').disabled     = busy || !canStart || isLast;
    $('btn-add-time').disabled = busy || phase !== PHASE.COLLECTING;
    $('btn-close').disabled    = busy || phase !== PHASE.COLLECTING;

    $('excel-input').disabled = busy || running;
    $('excel-label').classList.toggle('disabled', busy || running);
    $('excel-status').textContent = questions.length
      ? `✅ 문제 ${questions.length}개가 준비됐어요.` : '아직 올린 문제가 없어요.';
  }

  // 0.1초마다 남은 시간을 고치고, 상태가 바뀌면 전체를 다시 그림
  function tick() {
    const now   = Room.serverNow();
    const phase = getPhase(round, now);
    const solo  = getSoloState(round, now);
    if (phase !== shownPhase || solo !== shownSolo) { shownPhase = phase; shownSolo = solo; render(); }
    const end  = getPhaseEnd(round, phase);
    const left = end && secondsUntil(end, now);
    $('round-timer').textContent =
      phase === PHASE.READY ? formatTime(times.answerSeconds) : end ? formatPhaseTime(phase, left) : '';
    $('round-timer').classList.toggle('urgent', !!end && isUrgent(phase, left));
  }

  // 버튼을 누르면 서버의 답이 올 때까지 다른 버튼을 잠금
  async function runAction(action) {
    if (busy) return;
    busy = true;
    render();
    try { await action(); }
    catch (error) { showError(error); }
    busy = false;
    render();
  }
  $('btn-ask').onclick      = () => runAction(() => Room.startRound(code, questions, times.answerSeconds));

  // ── 즉석문제: 주제를 적으면 바로 3초 카운트다운 ──
  const instantDialog = $('instant-dialog');
  $('btn-instant').onclick = () => {
    $('instant-input').value = '';
    instantDialog.showModal();
  };
  $('btn-instant-cancel').onclick = () => instantDialog.close();
  $('instant-form').onsubmit = (event) => {
    event.preventDefault();
    const topic = $('instant-input').value.trim();
    if (!topic) return;
    instantDialog.close();
    runAction(() => Room.startInstantRound(code, topic, times.answerSeconds));
  };

  // ── 게임 종료 ──
  $('btn-end').onclick = async () => {
    const ok = await askChoice('게임을 끝내고 대시보드에 순위를 보여줄까요? 끝낸 게임은 다시 이어서 할 수 없어요.', [
      { label: '게임 종료', value: true, style: 'btn-danger' },
      { label: '취소', value: false, style: 'btn-light' }
    ]);
    if (ok) runAction(() => Room.endGame(code));
  };

  $('btn-next').onclick     = () => runAction(() => Room.nextQuestion(code));
  $('btn-judge').onclick    = () => runAction(() => Room.judgeSolo(code));
  $('btn-add-time').onclick = () => runAction(() => Room.addTime(code));
  $('btn-close').onclick    = () => runAction(() => Room.closeRound(code));

  // ── 엑셀 올리기 ──
  $('excel-input').onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = ''; // 같은 파일을 고쳐서 다시 올릴 수 있게 비움
    if (!file) return;
    let newQuestions;
    try { newQuestions = await readQuestions(file); }
    catch (error) { showToast(error.message, true); return; }

    // 이미 문제를 낸 뒤라면 진행 위치가 처음으로 돌아가므로 한 번 물어봄
    if (questions.length && (round?.id || round?.index > 0)) {
      const ok = await askChoice('새 문제로 바꾸면 첫 문제부터 다시 시작해요. 바꿀까요?', [
        { label: '바꾸기', value: true, style: 'btn-main' },
        { label: '취소', value: false, style: 'btn-light' }
      ]);
      if (!ok) return;
    }
    await runAction(async () => {
      await Room.saveQuestions(code, newQuestions);
      showToast(`문제 ${newQuestions.length}개를 올렸어요.`);
    });
  };

  // ── 시간 설정 3가지 (다음 문제 / 다음 출제부터 적용) ──
  const timeInputs = Object.fromEntries(
    Object.keys(TIME_SETTINGS).map(name => [name, document.querySelector(`[data-time="${name}"]`)]));

  Object.entries(timeInputs).forEach(([name, input]) => {
    const { min, max, label } = TIME_SETTINGS[name];
    input.value = times[name];
    input.onchange = async () => {
      const seconds = Math.round(Number(input.value));
      if (!(seconds >= min && seconds <= max)) {
        showToast(`${label} 시간은 ${min}~${max}초로 적어 주세요.`, true);
        input.value = times[name];
        return;
      }
      try {
        await Room.saveTimeSetting(code, name, seconds);
        showToast(`${label} 시간을 ${seconds}초로 바꿨어요.`);
      } catch (error) { input.value = times[name]; showError(error); }
    };
  });

  // ── 대시보드 팝업 열기 ──
  // 버튼을 누른 '즉시' 열어야 브라우저가 팝업을 막지 않음
  function openBoard() {
    boardWindow = window.open(`?board=${code}`, `wordbank_board_${code}`, 'popup,width=1280,height=720');
    if (!boardWindow) showToast("팝업이 차단됐어요. 주소창 오른쪽에서 허용한 뒤 '대시보드 열기'를 눌러 주세요.", true);
    updateBoardButton();
  }

  // 대시보드가 닫혔거나 차단되면 버튼을 반짝여서 알려줌
  function updateBoardButton() {
    $('btn-open-board').classList.toggle('attention', !boardWindow || boardWindow.closed);
  }

  $('btn-open-board').onclick = openBoard;

  $('btn-start').onclick = async () => {
    starting = true;
    render();
    openBoard();
    try {
      const started = await Room.startGame(code);
      if (!started) {
        boardWindow?.close();
        showToast(`접속한 모둠이 ${GAME.MIN_GROUPS}모둠보다 적어졌어요.`, true);
      }
    } catch (error) {
      boardWindow?.close();
      showError(error);
    }
    starting = false;
    render();
  };

  $('btn-teacher-exit').onclick = () => exit('');

  // ── 실시간 연결 ──
  const boardTimer = setInterval(updateBoardButton, 1000);
  const roundTimer = setInterval(tick, 100);
  const stopMeta = Room.watchMeta(code, value => {
    if (value?.roomId !== roomId) { exit('이 방은 더 이상 없어요.'); return; }
    meta = value;
    render();
  }, showError);
  const stopGroups = Room.watchGroups(code, value => { groups = value; render(); }, showError);
  const stopQuestions = Room.watchQuestions(code, value => { questions = value; render(); }, showError);
  const stopSettings  = Room.watchSettings(code, value => {
    const newTimes = getTimes(value);
    Object.entries(timeInputs).forEach(([name, input]) => {
      // 바뀐 칸만 고침 (다른 칸에 적고 있던 숫자가 지워지지 않게)
      if (newTimes[name] !== times[name] || document.activeElement !== input) input.value = newTimes[name];
    });
    times = newTimes;
  }, showError);
  const stopRound = Room.watchRound(code, value => {
    // 새 문제가 시작되면 그 문제의 단어를 지켜봄
    if (value?.id !== round?.id) {
      stopWords?.();
      stopWords = null;
      words = {};
      if (value?.id) {
        stopWords = Room.watchAllWords(code, value.id, saved => { words = saved; render(); }, showError);
      }
    }
    round = value;
    render();
  }, showError);

  function exit(message) {
    if (instantDialog.open) instantDialog.close();
    clearInterval(boardTimer);
    clearInterval(roundTimer);
    stopQuestions();
    stopSettings();
    stopRound();
    stopWords?.();
    stopMeta();
    stopGroups();
    onExit(message);
  }
}
