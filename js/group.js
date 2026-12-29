// =============================================
// group.js — 모둠(학생) 화면
// =============================================

import { STATUS } from './config.js';
import { startCollecting } from './collect.js';
import * as Room from './room.js';
import { getTabId, saveSession } from './storage.js';
import { $, showView, showToast, showError } from './ui.js';

// ── 1. 모둠 번호 고르기 ──
export function enterGroupPicker(code, roomId, onExit) {
  const tabId = getTabId();
  let meta     = null;
  let groups   = {};
  let claiming = false;

  // 번호 버튼 1~6 만들기
  const buttons = Room.allGroupNumbers().map(n => {
    const button = document.createElement('button');
    const number = document.createElement('strong');
    const label  = document.createElement('span');
    button.className   = `pick-button color-${n}`;
    button.disabled    = true; // 방 정보를 받은 뒤에 켜짐
    button.onclick     = () => choose(n);
    number.textContent = n;
    button.append(number, label);
    return { button, label };
  });
  $('picker-buttons').replaceChildren(...buttons.map(({ button }) => button));

  $('picker-code').textContent = code;
  showView('view-picker');

  function render() {
    if (!meta) return;
    const playing = meta.status !== STATUS.LOBBY; // 끝난 뒤에도 새 모둠은 못 들어옴
    const members = meta.groupNumbers || [];
    $('picker-guide').textContent = meta.status === STATUS.ENDED ? '이미 끝난 게임이에요.'
      : playing
      ? '게임이 이미 시작됐어요. 참가 중이던 모둠만 돌아올 수 있어요.'
      : '우리 모둠 번호를 눌러 주세요.';

    // 버튼은 그대로 두고 내용만 바꿈 (다른 모둠이 들어올 때 내 터치가 끊기는 것을 막음)
    buttons.forEach(({ button, label }, i) => {
      const n = i + 1;
      const usedByOther = Room.connectedNumbers(groups).includes(n) && groups[n].tabId !== tabId;
      const notMember   = playing && !members.includes(n);
      button.disabled   = usedByOther || notMember || claiming;
      label.textContent = notMember ? '입장 불가' : usedByOther ? '사용 중' : '모둠';
    });
  }

  async function choose(groupNumber) {
    claiming = true;
    render();
    try {
      if (await Room.claimGroup(code, groupNumber, tabId)) {
        stop();
        enterGroup(code, roomId, groupNumber, onExit);
        return;
      }
      showToast('다른 모둠이 먼저 골랐어요. 다른 번호를 골라 주세요.', true);
    } catch (error) {
      showError(error);
    }
    claiming = false;
    render();
  }

  const stopMeta = Room.watchMeta(code, value => {
    if (value?.roomId !== roomId) { stop(); onExit('방이 없어졌어요. 방번호를 다시 확인해 주세요.'); return; }
    meta = value;
    render();
  }, showError);
  const stopGroups = Room.watchGroups(code, value => { groups = value; render(); }, showError);

  function stop() { stopMeta(); stopGroups(); }

  $('btn-picker-back').onclick = () => { stop(); onExit(''); };
}

// ── 2. 번호를 고른 뒤의 모둠 화면 (새로고침하면 바로 여기로 돌아옴) ──
export function enterGroup(code, roomId, groupNumber, onExit) {
  const tabId = getTabId();
  saveSession({ role: 'group', code, roomId, groupNumber });

  $('group-code').textContent = code;
  $('group-name').textContent = `${groupNumber}모둠`;
  $('group-badge').className  = `group-badge color-${groupNumber}`;
  $('group-message').textContent = '연결하는 중...';
  $('btn-change-number').hidden = true;
  $('group-wait').hidden      = false;
  $('group-countdown').hidden = true;
  $('group-collect').hidden   = true;
  showView('view-group');

  let stopCollecting = null; // 게임이 시작되면 단어 모으기 화면을 연결함

  const stopKeeping = Room.keepConnected(code, roomId, groupNumber, tabId, () => {
    stopMeta();
    stopCollecting?.();
    showToast('다른 기기에서 이 번호를 쓰고 있어요.', true);
    backToPicker();
  });

  const stopMeta = Room.watchMeta(code, meta => {
    if (meta?.roomId !== roomId) {
      stop();
      onExit('방이 없어졌어요. 방번호를 다시 확인해 주세요.');
      return;
    }
    const playing = meta.status === STATUS.PLAYING;
    const ended   = meta.status === STATUS.ENDED;
    if ((playing || ended) && !(meta.groupNumbers || []).includes(groupNumber)) {
      stop();
      showToast('우리 모둠이 연결되기 전에 게임이 시작됐어요.', true);
      backToPicker();
      return;
    }
    $('group-message').textContent = ended ? '게임이 끝났어요! 대시보드에서 순위를 확인해요.'
      : playing
      ? '게임 시작! 선생님이 문제를 낼 때까지 기다려 주세요.'
      : '접속 완료! 게임이 시작되기를 기다리고 있어요.';
    $('group-emoji').textContent  = ended ? '🏁' : playing ? '🚀' : '🙌';
    $('btn-change-number').hidden = playing || ended; // 시작 후에는 번호를 바꿀 수 없음
    if (playing) stopCollecting ??= startCollecting(code, groupNumber);
    if (ended) {
      stopCollecting?.();
      stopCollecting = null;
      $('group-wait').hidden      = false;
      $('group-countdown').hidden = true;
      $('group-collect').hidden   = true;
    }
  }, showError);

  function stop() { stopKeeping(); stopMeta(); stopCollecting?.(); }

  function backToPicker() {
    saveSession({ role: 'picker', code, roomId });
    enterGroupPicker(code, roomId, onExit);
  }

  $('btn-change-number').onclick = async () => {
    stop();
    try { await Room.releaseGroup(code, groupNumber, tabId); }
    catch (error) { showError(error); }
    backToPicker();
  };
}
