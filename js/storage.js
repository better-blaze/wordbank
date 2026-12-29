// =============================================
// storage.js — 새로고침해도 돌아올 수 있게 브라우저에 기억하기
//
// sessionStorage: 탭마다 따로 기억 (새로고침하면 남고, 탭을 닫으면 사라짐)
//   → 한 컴퓨터에서 탭 여러 개로 모둠을 시험해도 서로 섞이지 않습니다.
// localStorage: 브라우저 전체가 기억 (탭을 닫아도 남음)
//   → '이 브라우저가 만든 방' 목록을 저장합니다.
// =============================================

const SESSION_KEY = 'wordbank_session';
const TAB_KEY     = 'wordbank_tab_id';
const ROOMS_KEY   = 'wordbank_my_rooms';

// 겹치지 않는 임의의 이름표 만들기
export function makeId() {
  const numbers = crypto.getRandomValues(new Uint32Array(3));
  return Array.from(numbers, n => n.toString(36)).join('');
}

function readJson(storage, key) {
  try { return JSON.parse(storage.getItem(key)); }
  catch { return null; }
}

// ── 이 탭이 지금 무엇을 하고 있었는지 ──
// 예: { role: 'group', code: '1234', roomId: '...', groupNumber: 2 }
export const loadSession  = ()        => readJson(sessionStorage, SESSION_KEY);
export const saveSession  = (session) => sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
export const clearSession = ()        => sessionStorage.removeItem(SESSION_KEY);

// ── 이 탭의 이름표 (같은 모둠이 새로고침한 것인지 구별하는 용도) ──
export function getTabId() {
  let tabId = sessionStorage.getItem(TAB_KEY);
  if (!tabId) {
    tabId = makeId();
    sessionStorage.setItem(TAB_KEY, tabId);
  }
  return tabId;
}

// ── 이 브라우저가 만든 방: { 방번호: roomId } ──
export const loadMyRooms = () => readJson(localStorage, ROOMS_KEY) || {};

export function rememberMyRoom(code, roomId) {
  localStorage.setItem(ROOMS_KEY, JSON.stringify({ ...loadMyRooms(), [code]: roomId }));
}

export function forgetMyRoom(code) {
  const rooms = loadMyRooms();
  delete rooms[code];
  localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms));
}
