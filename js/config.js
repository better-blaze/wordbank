// =============================================
// config.js — Firebase 주소와 게임 설정값
// 숫자나 규칙을 바꾸고 싶을 때는 이 파일만 고치면 됩니다.
// =============================================

// word-bank 전용 Firebase 프로젝트 (quiz-battle-card와 분리되어 있음)
export const firebaseConfig = {
  apiKey: "AIzaSyCgFUDgWW1Yqr_oXxnUoa85OA7qYSmAj6E",
  authDomain: "word-bank-9a48b.firebaseapp.com",
  databaseURL: "https://word-bank-9a48b-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "word-bank-9a48b",
  storageBucket: "word-bank-9a48b.firebasestorage.app",
  messagingSenderId: "283164348661",
  appId: "1:283164348661:web:cab310aa2de4086ed3f5bc"
};

export const GAME = {
  MIN_GROUPS: 3,          // 게임을 시작할 수 있는 최소 모둠 수
  MAX_GROUPS: 6,          // 모둠 번호는 1 ~ 6
  COUNTDOWN_SECONDS: 3,   // 문제내기 후 카운트다운
  ANSWER_SECONDS: 150,    // 단어 모으기 기본 응답시간
  EXTRA_SECONDS: 10,      // '+10초' 버튼
  CHOOSE_SECONDS: 10,     // 출제 모둠이 단어를 고르는 기본 시간
  RESPOND_SECONDS: 5,     // 다른 모둠이 대응하는 기본 시간
  LATE_ALLOW_MS: 800,     // 제때 눌렀지만 인터넷이 느려 늦게 도착한 단어를 봐주는 시간
  SOLO_SETTLE_MS: 1000,   // 늦게 도착하는 단어까지 기다렸다가 솔로 성공을 정하는 시간 (위 값보다 길게)
  NETWORK_TIMEOUT_MS: 10000 // 이 시간 안에 서버가 답하지 않으면 오류로 안내
};

// 교사 화면에서 바꿀 수 있는 시간 3가지 (이름은 Firebase settings에 저장되는 이름)
export const TIME_SETTINGS = {
  answerSeconds:  { normal: GAME.ANSWER_SECONDS,  min: 10, max: 900, label: '단어 모으기' },
  chooseSeconds:  { normal: GAME.CHOOSE_SECONDS,  min: 3,  max: 120, label: '출제 모둠 선택' },
  respondSeconds: { normal: GAME.RESPOND_SECONDS, min: 3,  max: 120, label: '다른 모둠 대응' }
};

// 저장된 설정에서 시간을 꺼냄. 저장한 적이 없으면 기본값
export const getTimes = (settings) => Object.fromEntries(
  Object.entries(TIME_SETTINGS).map(([name, { normal }]) => [name, settings?.[name] || normal]));

// 방의 진행 상태
export const STATUS = {
  LOBBY: 'lobby',     // 모둠이 들어오기를 기다리는 중
  PLAYING: 'playing', // 게임 진행 중 (새 모둠 입장 불가)
  ENDED: 'ended'      // 게임 종료 (대시보드에 순위 표시)
};
