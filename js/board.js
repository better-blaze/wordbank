// =============================================
// board.js — 대시보드 (TV에 띄우는 화면)
//
// 모둠의 단어 목록은 '🤐인지' 세는 데만 쓰고, 화면에는 이미 낸 단어만 보여줍니다.
// 점수·출제·버리기 조작은 방을 만든 브라우저에서만 됩니다.
// =============================================

import { STATUS, getTimes } from './config.js';
import { superAttack, celebrate, launchConfetti, showSad, clearEffects } from './effects.js';
import * as Room from './room.js';
import {
  PHASE, WORD, CARD, SOLO, getPhase, getSoloState, getPhaseEnd, canStartTurn, isPlayPhase, isMute,
  getWordState, getReadyIds, getLastGroup,
  secondsUntil, formatPhaseTime, isUrgent
} from './round.js';
import { prepareSound, playSound } from './sound.js';
import { loadMyRooms } from './storage.js';
import { $, showView, showToast, showError, fitOneLine } from './ui.js';

export function enterBoard(code) {
  let meta   = null;
  let scores = {};
  let round  = null;
  let words  = {};
  let times  = getTimes(null); // 선생님이 정한 시간
  let shownPhase = null;
  let shownSolo  = null;
  let shownTurn  = null; // 지금 보여주는 차례의 id
  let hitGroups  = null; // 슈퍼카드 돌진 중: 지금까지 부딪힌 모둠들 (돌진 중이 아니면 null)
  let stopWords  = null;
  let cells = {};       // { 모둠 번호: 칸을 이루는 요소들 }
  let cellsKey = '';

  document.title = 'word bank 대시보드';
  showView('view-board');
  prepareSound();

  const isOwner = () => !!meta && loadMyRooms()[code] === meta.roomId;
  // 차례를 고를 수 있는 때에, 단어가 남은 모둠이 하나뿐이면 그 번호 (아니면 null)
  const lastGroupNow = () =>
    isPlayPhase(phaseNow()) && canStartTurn(round, Room.serverNow())
      ? getLastGroup(round, meta?.groupNumbers || [], words) : null;
  const phaseNow = () => getPhase(round, Room.serverNow());

  // 서버에 요청하고, 그 사이 상황이 바뀌어 적용되지 않았으면 알려줌
  async function send(request) {
    try {
      if (!await request) showToast('그 사이 상황이 바뀌었어요. 다시 눌러 주세요.', true);
    } catch (error) { showError(error); }
  }

  // ── 누른 자리에 뜨는 작은 메뉴 ──
  const menu = $('board-menu');
  function openMenu(event, items) {
    menu.replaceChildren(...[...items, { label: '취소' }].map(({ label, style = 'btn-light', action }) => {
      const button = document.createElement('button');
      button.className   = `btn ${style}`;
      button.textContent = label;
      button.onclick     = () => { closeMenu(); action?.(); };
      return button;
    }));
    menu.hidden = false;
    // 화면 밖으로 나가지 않게 위치 조정
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || box.left + box.width / 2;
    const y = event.clientY || box.top + box.height / 2;
    menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top  = `${Math.min(y, innerHeight - menu.offsetHeight - 8)}px`;
    menu.firstElementChild.focus();
  }
  const closeMenu = () => { menu.hidden = true; };
  document.addEventListener('pointerdown', event => { if (!menu.contains(event.target)) closeMenu(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); });

  function makeElement(tag, className, text = '') {
    const element = document.createElement(tag);
    element.className   = className;
    element.textContent = text;
    return element;
  }

  // ── 모둠 칸 만들기 (한 번만 만들고, 그 뒤에는 내용만 바꿈) ──
  // 누르는 곳 4가지: 점수 / − / 단어 / 빈 곳(맨 뒤에 깔린 투명 버튼)
  function makeCell(n) {
    const box    = makeElement('section', `board-cell color-${n}`);
    const blank  = makeElement('button', 'cell-blank');
    const score  = makeElement('button', 'board-score');
    const minus  = makeElement('button', 'board-minus', '−');
    const name   = makeElement('h2', '', `${n}모둠`);
    const play   = makeElement('div', 'board-play');
    blank.setAttribute('aria-label', `${n}모둠 출제 메뉴`);
    score.setAttribute('aria-label', `${n}모둠 점수 1점 더하기`);
    minus.setAttribute('aria-label', `${n}모둠 점수 1점 빼기`);

    score.onclick = () => Room.changeScore(code, n, 1).catch(showError);
    minus.onclick = () => Room.changeScore(code, n, -1).catch(showError);
    blank.onclick = (event) => {
      // 이 모둠만 단어가 남았으면 누를 때마다 남은 단어를 하나씩 공개
      if (lastGroupNow() === n) {
        Room.revealNextWord(code, n, Object.keys(words[n])).catch(showError);
        return;
      }
      openMenu(event, [
        { label: `${n}모둠 출제`, style: 'btn-main', action: () => send(Room.startTurn(code, n, times)) }
      ]);
    };
    const head = makeElement('div', 'cell-head');
    head.append(score, minus, name);
    box.append(blank, head, play);
    return { box, blank, score, minus, play, playKey: '' };
  }

  function render() {
    const playing = meta?.status === STATUS.PLAYING;
    const ended   = meta?.status === STATUS.ENDED;
    $('board-waiting').hidden = playing || ended;
    $('board-ranking').hidden = !ended;
    $('board-grid').hidden    = !playing;
    if (ended) { renderRanking(); return; }
    if (!playing) {
      $('board-waiting').textContent = meta ? '곧 게임이 시작돼요!' : '방을 찾을 수 없어요.';
      return;
    }

    // 칸 배치: 4모둠은 2×2, 나머지(3·5·6모둠)는 한 줄에 3칸
    const numbers = meta.groupNumbers || [];
    if (numbers.join() !== cellsKey) {
      cellsKey = numbers.join();
      cells = Object.fromEntries(numbers.map(n => [n, makeCell(n)]));
      $('board-grid').style.setProperty('--columns', numbers.length === 4 ? 2 : 3);
      $('board-grid').replaceChildren(...numbers.map(n => cells[n].box));
    }
    numbers.forEach(updateCell);
  }

  // ── 게임 종료: 순위 (점수가 같으면 같은 순위, 예: 1위 1위 3위) ──
  function renderRanking() {
    const results = (meta.groupNumbers || [])
      .map(n => ({ n, score: scores[n] ?? 0 }))
      .sort((a, b) => b.score - a.score || a.n - b.n);
    $('ranking-list').replaceChildren(...results.map(({ n, score }) => {
      const rank = 1 + results.filter(other => other.score > score).length;
      const row  = makeElement('li', `ranking-row color-${n} ${rank === 1 ? 'winner' : ''}`);
      row.append(
        makeElement('span', 'ranking-rank', `${['🥇', '🥈', '🥉'][rank - 1] || ''} ${rank}위`),
        makeElement('strong', '', `${n}모둠`),
        makeElement('span', 'ranking-score', `${score}점`));
      return row;
    }));
  }

  function updateCell(n) {
    const cell  = cells[n];
    const phase = phaseNow();
    const turn  = round?.turn;
    const owner = isOwner();
    const mute  = isPlayPhase(phase) && isMute(round, n, words[n]);

    cell.score.textContent = scores[n] ?? 0;
    cell.score.disabled = cell.minus.disabled = !owner;
    cell.blank.disabled = !owner || !canStartTurn(round, Room.serverNow()) || mute;
    const choosing = phase === PHASE.CHOOSING && turn.group === n;
    cell.box.classList.toggle('active', choosing);

    // 이 모둠이 이번 차례에 낸 단어
    const isFirst = turn?.group === n;
    const played  = isFirst ? (turn.text ? turn : null) : turn?.responses?.[n];
    const word    = played && !played.discarded ? played.text : null;
    // 5초 대응 중에는 방금 마지막 단어를 냈어도 🤐를 겹쳐 보여주지 않음
    // '남은 단어 공개'로 보여줄 단어들
    const revealed = Object.entries(words[n] || {})
      .filter(([id]) => getWordState(round, n, id) === WORD.REVEALED).map(([, saved]) => saved.text);
    const allRevealed = getReadyIds(round, n, words[n]).length === 0;
    const isLast = lastGroupNow() === n;
    cell.box.classList.toggle('last', isLast || revealed.length > 0); // 연한 모둠 색으로 칠함
    cell.blank.setAttribute('aria-label', isLast ? `${n}모둠 남은 단어 하나 공개` : `${n}모둠 출제 메뉴`);
    const showMute = mute && !revealed.length && !(word && phase === PHASE.RESPONDING);
    const solo = getSoloState(round, Room.serverNow());
    // 솔로카드는 발동 즉시, 슈퍼카드는 5초 대응이 끝난 뒤에만 보여줌
    const showSolo  = isFirst && turn.card === CARD.SOLO && (choosing || !!turn.text);
    const attacked  = turn?.card === CARD.SUPER && phase === PHASE.CHECKING && !turn.voided;
    const isHit     = attacked && !isFirst && (!hitGroups || hitGroups.has(n));
    const canDiscard = owner && phase === PHASE.CHECKING && !turn.voided && (isFirst || !turn.result);
    const timedOut = isFirst && !turn.text && phase === PHASE.SELECT;

    // 보이는 내용이 그대로면 건드리지 않음 (누르는 도중 버튼이 바뀌는 것을 막음)
    const playKey = JSON.stringify([turn?.id, word, !!turn?.voided, canDiscard, choosing, timedOut, showMute, owner,
      showSolo, isFirst && attacked, isHit, isFirst && solo, revealed, allRevealed]);
    if (playKey === cell.playKey) return;
    const shownCount = cell.play.querySelectorAll('.board-reveal span').length;
    const isNewWord = word && !cell.play.querySelector('.board-word');
    cell.playKey = playKey;
    cell.play.replaceChildren();

    cell.box.classList.toggle('solo', showSolo && !turn.voided);
    if (showSolo && choosing) cell.play.append(makeElement('p', 'board-card', '⭐ 솔로카드!'));
    if (choosing) {
      cell.play.append(makeElement('p', 'board-note', '고르는 중...'));
      if (owner) {
        const cancel = makeElement('button', 'btn btn-light', '차례 취소');
        cancel.onclick = () => send(Room.cancelTurn(code));
        cell.play.append(cancel);
      }
    }
    if (timedOut) cell.play.append(makeElement('p', 'board-note', '시간 초과'));
    if (word) {
      const button = makeElement('button', 'board-word', word);
      button.classList.toggle('first', isFirst);
      button.classList.toggle('inactive', !!turn.voided);
      button.classList.toggle('new', !!isNewWord);
      button.classList.toggle('hit', isHit);
      button.disabled = !canDiscard;
      button.onclick = (event) => openMenu(event, [
        { label: '버리기', style: 'btn-danger', action: () => send(Room.discardWord(code, turn.id, n)) }
      ]);
      if (isFirst) {
        const note =
          solo === SOLO.SUCCESS ? '⭐ 솔로카드 성공! 🎉'
          : solo === SOLO.FAIL  ? '⭐ 솔로카드 실패 😢'
          : showSolo ? '⭐ 솔로카드!'
          : attacked ? '⚡ 슈퍼카드 공격!' : '먼저 낸 단어';
        cell.play.append(makeElement('p', showSolo || attacked ? 'board-card' : 'board-note', note));
      }
      cell.play.append(button);
      fitOneLine(button);
    }
    if (revealed.length) showRevealed(cell.play, revealed, shownCount, allRevealed);
    if (showMute) cell.play.append(makeElement('div', word ? 'board-mute small' : 'board-mute', '🤐'));
  }

  // ── 공개한 남은 단어 보여주기: 새로 나온 단어만 톡 튀고, 모두 공개하면 개수도 알려줌.
  //    칸에 다 들어갈 때까지 글씨를 줄임 ──
  function showRevealed(play, texts, shownCount, allRevealed) {
    const list = makeElement('div', 'board-reveal');
    list.append(...texts.map((text, i) => makeElement('span', i >= shownCount ? 'new' : '', text)));
    if (allRevealed) play.append(makeElement('p', 'board-note', `남은 단어 ${texts.length}개`));
    play.append(list);
    fitRevealed(play, list);
  }

  function fitRevealed(play, list) {
    let size = 6;
    do { list.style.fontSize = `${size}vmin`; size -= 0.4; }
    while (size > 1.4 && play.scrollHeight > play.clientHeight);
    [...list.children].forEach(fitOneLine); // 아주 긴 단어만 따로 더 줄임
  }

  // 창 크기가 바뀌면 글자 크기도 다시 맞춤
  addEventListener('resize', () => {
    document.querySelectorAll('.board-word').forEach(fitOneLine);
    document.querySelectorAll('.board-reveal').forEach(list => fitRevealed(list.parentElement, list));
  });

  // ── 슈퍼카드 돌진 시작 ──
  function startAttack() {
    const turnId  = round.turn.id;
    const first   = round.turn.group;
    const word    = cells[first].play.querySelector('.board-word');
    const targets = meta.groupNumbers.filter(n => n !== first);
    if (!word) return;
    hitGroups = new Set();
    superAttack(word, targets.map(n => cells[n].box), i => {
      if (round?.turn?.id !== turnId) return;
      playSound('hit'); // 팅!
      hitGroups?.add(targets[i]);
      updateCell(targets[i]); // 부딪힌 단어가 쓰러짐
    }).catch(console.error);
  }

  // ── '끝' 버튼: 대응 시간을 기다리지 않고 바로 끝냄 ──
  $('btn-end-response').onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true; // 두 번 눌리지 않게
    try { await Room.endResponse(code, round?.turn?.id); } // 그 사이 시간이 다 됐으면 아무 일도 없음
    catch (error) { showError(error); }
    button.disabled = false;
  };

  // ── 위쪽 띠: 주제와 남은 시간 (0.1초마다 고침) ──
  function tick() {
    if (meta?.status === STATUS.ENDED) { $('board-round').hidden = true; return; }
    const now   = Room.serverNow();
    const phase = getPhase(round, now);
    const solo  = getSoloState(round, now);
    const turnId = round?.turn?.id || null;
    if (turnId !== shownTurn) {
      shownTurn = turnId;
      shownSolo = null;
      hitGroups = null;
      clearEffects();
    }
    if (phase !== shownPhase || solo !== shownSolo) {
      // 5초 대응이 끝나는 순간을 지켜본 경우에만 효과를 보여줌 (새로고침했을 때는 결과만)
      const justEnded  = shownPhase === PHASE.RESPONDING && phase === PHASE.CHECKING;
      const justJudged = shownSolo === SOLO.WAITING || shownSolo === SOLO.JUDGE;
      shownPhase = phase;
      shownSolo  = solo;
      closeMenu();
      if (justEnded && round.turn.card === CARD.SUPER) startAttack();
      render();
      if (justJudged && solo === SOLO.SUCCESS) {
        celebrate(cells[round.turn.group].box);
        playSound('success');
      }
      if (justJudged && solo === SOLO.FAIL) {
        showSad(cells[round.turn.group].box);
        playSound('fail');
      }
    }
    const show = meta?.status === STATUS.PLAYING && phase !== PHASE.READY;
    $('board-round').hidden = !show;
    if (!show) return;

    // 카운트다운이 끝나기 전에는 주제를 미리 보여주지 않음
    $('board-topic').textContent = phase === PHASE.COUNTDOWN ? '곧 시작해요!' : round.topic;
    const end  = getPhaseEnd(round, phase);
    const left = end && secondsUntil(end, now);
    $('board-timer').textContent =
      end ? formatPhaseTime(phase, left) : phase !== PHASE.CHECKING ? '끝!' : solo === SOLO.JUDGE ? '판정' : '확인';
    $('btn-end-response').hidden = !isOwner() || phase !== PHASE.RESPONDING;
    $('board-timer').classList.toggle('urgent', !!end && isUrgent(phase, left));
  }
  setInterval(tick, 100);

  Room.watchRound(code, value => {
    if (value?.id !== round?.id) {
      stopWords?.();
      stopWords = null;
      words = {};
      if (value?.id) {
        stopWords = Room.watchAllWords(code, value.id, saved => { words = saved; render(); }, showError);
      }
    }
    round = value;
    tick();
    render();
  }, showError);
  Room.watchMeta(code, value => {
    const justFinished = meta?.status === STATUS.PLAYING && value?.status === STATUS.ENDED;
    meta = value;
    tick();
    render();
    if (justFinished) {
      closeMenu();
      clearEffects();
      launchConfetti($('ranking-list'));
      playSound('finale');
    }
  }, showError);
  Room.watchSettings(code, value => { times = getTimes(value); }, showError);
  Room.watchScores(code, value => { scores = value; render(); }, showError);
}
