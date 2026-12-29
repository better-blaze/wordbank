// =============================================
// app.js — 시작점: 어떤 화면을 보여줄지 결정
// =============================================

import * as Room from './room.js';
import {
  loadSession, saveSession, clearSession, loadMyRooms, rememberMyRoom, forgetMyRoom
} from './storage.js';
import { enterTeacher } from './teacher.js';
import { enterGroup, enterGroupPicker } from './group.js';
import { enterBoard } from './board.js';
import { $, showView, showToast, showError, askChoice } from './ui.js';

// ── 첫 화면으로 ──
function goHome(message = '') {
  clearSession();
  showView('view-home');
  renderMyRooms();
  if (message) showToast(message, true);
}

function goTeacher(code, roomId) {
  saveSession({ role: 'teacher', code, roomId });
  enterTeacher(code, roomId, goHome);
}

function goPicker(code, roomId) {
  saveSession({ role: 'picker', code, roomId });
  enterGroupPicker(code, roomId, goHome);
}

// ── 이 브라우저에서 만든 방이 아직 있으면 '이어서 하기' 버튼 표시 ──
async function renderMyRooms() {
  const box = $('my-rooms');
  box.replaceChildren();
  const found = await Promise.all(Object.entries(loadMyRooms()).map(async ([code, roomId]) => {
    try {
      const meta = await Room.getMeta(code);
      if (meta?.roomId === roomId) return { code, roomId };
      forgetMyRoom(code); // 사라졌거나 다른 사람이 새로 만든 방
    } catch (error) {
      console.error('[내 방 확인 오류]', error);
    }
    return null;
  }));
  box.replaceChildren(...found.filter(Boolean).map(({ code, roomId }) => {
    const button = document.createElement('button');
    button.className   = 'btn btn-light';
    button.textContent = `${code}번 방 이어서 하기`;
    button.onclick     = () => goTeacher(code, roomId);
    return button;
  }));
}

// ── 방 만들기 (선생님) ──
async function handleCreate(code) {
  const meta = await Room.getMeta(code);
  if (meta) {
    const isMine = loadMyRooms()[code] === meta.roomId;
    const choice = await askChoice(
      isMine ? `${code}번은 이미 만든 방이에요. 어떻게 할까요?`
             : `${code}번은 다른 브라우저에서 만든 방이에요. 새로 만들면 그 방의 게임은 끝나요.`,
      [
        ...(isMine ? [{ label: '이어서 하기', value: 'continue', style: 'btn-main' }] : []),
        { label: '새로 만들기 (기존 기록 삭제)', value: 'new', style: isMine ? 'btn-light' : 'btn-main' },
        { label: '취소', value: null, style: 'btn-light' }
      ]);
    if (!choice) return;
    if (choice === 'continue') { goTeacher(code, meta.roomId); return; }
  }
  const roomId = await Room.createRoom(code);
  rememberMyRoom(code, roomId);
  goTeacher(code, roomId);
}

// ── 방 들어가기 (모둠) ──
async function handleJoin(code) {
  const meta = await Room.getMeta(code);
  if (!meta) { showToast('그런 방이 없어요. 방번호를 다시 확인해 주세요.', true); return; }
  goPicker(code, meta.roomId);
}

// 방번호 입력 칸: 숫자 4자리만 받고, 처리하는 동안 버튼을 잠금
function setupCodeForm(formId, action) {
  const form   = $(formId);
  const input  = form.querySelector('input');
  const button = form.querySelector('button');
  input.addEventListener('input', () => {
    input.value = input.value.replace(/[^0-9]/g, '').slice(0, 4);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (input.value.length !== 4) {
      showToast('방번호는 숫자 4자리로 입력해 주세요.', true);
      input.focus();
      return;
    }
    button.disabled = true;
    try { await action(input.value); }
    catch (error) { showError(error); }
    button.disabled = false;
  });
}

// ── 인터넷 연결 안내 띠 (처음 접속하는 3초 동안은 기다려 줌) ──
function setupOfflineBanner() {
  let timer = null;
  Room.watchConnection(connected => {
    clearTimeout(timer);
    if (connected) $('offline-banner').hidden = true;
    else timer = setTimeout(() => { $('offline-banner').hidden = false; }, 3000);
  });
}

function main() {
  setupOfflineBanner();

  // 주소에 ?board=1234 가 있으면 대시보드 창
  const boardCode = new URLSearchParams(location.search).get('board');
  if (/^[0-9]{4}$/.test(boardCode || '')) { enterBoard(boardCode); return; }

  setupCodeForm('form-create', handleCreate);
  setupCodeForm('form-join', handleJoin);

  // 새로고침한 경우 원래 화면으로 복귀
  const session = loadSession();
  if (session?.role === 'teacher')     enterTeacher(session.code, session.roomId, goHome);
  else if (session?.role === 'group')  enterGroup(session.code, session.roomId, session.groupNumber, goHome);
  else if (session?.role === 'picker') goPicker(session.code, session.roomId);
  else goHome();
}

main();
