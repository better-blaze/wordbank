// =============================================
// ui.js — 여러 화면이 함께 쓰는 화면 도구
// =============================================

export const $ = (id) => document.getElementById(id);

// 화면 하나만 보여주고 나머지는 숨기기
export function showView(id) {
  document.querySelectorAll('.view').forEach(view => view.classList.toggle('active', view.id === id));
}

// 글자가 칸보다 길면 한 줄에 다 들어갈 때까지 글자 크기를 줄임
// (화면에 붙어 있는 요소여야 폭을 잴 수 있음)
export function fitOneLine(element) {
  const { style } = element;
  style.fontSize = ''; // 원래 크기에서 다시 시작
  let size = parseFloat(getComputedStyle(element).fontSize);
  while (size > 6) {
    const allowed = element.offsetWidth; // 칸 안에서 차지할 수 있는 폭
    style.width    = 'max-content';
    style.maxWidth = 'none';
    const needed = element.offsetWidth;  // 글자와 여백이 모두 들어가는 데 필요한 폭
    style.width = style.maxWidth = '';
    if (needed <= allowed) break;
    size *= 0.95;
    style.fontSize = `${size}px`;
  }
}

// 화면 아래에 잠깐 나타나는 안내 글
let toastTimer = null;
export function showToast(message, isError = false) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4000);
}

// 오류를 쉬운 말로 바꿔 보여주기 (자세한 내용은 F12 콘솔에 남김)
export function showError(error) {
  console.error('[word bank 오류]', error);
  const detail = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
  if (detail.includes('permission')) {
    showToast('Firebase 규칙 때문에 막혔어요. 규칙을 게시했는지 확인해 주세요.', true);
  } else {
    showToast('서버와 연결하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.', true);
  }
}

// 화면 가운데에 질문 창을 띄우고, 누른 버튼의 value를 돌려줌
export function askChoice(message, choices) {
  return new Promise(resolve => {
    const dialog = $('choice-dialog');
    $('choice-message').textContent = message;
    const buttonBox = $('choice-buttons');
    buttonBox.replaceChildren();

    const finish = (value) => {
      dialog.oncancel = null;
      dialog.close();
      resolve(value);
    };
    choices.forEach(({ label, value, style = '' }) => {
      const button = document.createElement('button');
      button.className = `btn ${style}`;
      button.textContent = label;
      button.onclick = () => finish(value);
      buttonBox.append(button);
    });
    dialog.oncancel = (event) => { event.preventDefault(); finish(null); }; // Esc 키
    dialog.showModal();
  });
}
