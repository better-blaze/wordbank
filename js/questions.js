// =============================================
// questions.js — 엑셀 파일에서 문제 읽기
// 첫 줄: 문제번호 | 질문,  둘째 줄부터 한 줄에 한 문제
// =============================================

const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

// 엑셀 읽기 도구는 용량이 커서, 선생님이 파일을 올릴 때만 내려받음
let loading = null;
function loadXlsx() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = XLSX_URL;
    script.onload = () => resolve(window.XLSX);
    script.onerror = () => {
      loading = null; // 다음에 다시 시도할 수 있게
      script.remove();
      reject(new Error('엑셀 읽기 도구를 불러오지 못했어요. 인터넷을 확인해 주세요.'));
    };
    document.head.append(script);
  });
  return loading;
}

// 전각 문자(１２３)를 보통 문자로 바꾸고 앞뒤 공백 없애기
const clean = (value) => String(value ?? '').normalize('NFKC').trim();

export async function readQuestions(file) {
  const XLSX = await loadXlsx();
  let sheet, rows;
  try {
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    sheet = book.Sheets[book.SheetNames[0]];
    rows  = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: true });
  } catch (error) {
    console.error('[엑셀 읽기 오류]', error);
    throw new Error('엑셀 파일을 열 수 없어요. .xlsx 파일이 맞는지 확인해 주세요.');
  }
  const firstLine = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']).s.r + 1 : 1;
  return rowsToQuestions(rows, firstLine);
}

// 표(줄의 배열)를 문제 목록으로 바꾸기. 잘못된 줄은 몇 번째 줄인지 알려줌
function rowsToQuestions(rows, firstLine) {
  const header = (rows[0] || []).map(cell => clean(cell).replace(/\s/g, ''));
  const numberColumn = header.indexOf('문제번호');
  const textColumn   = header.indexOf('질문');
  if (numberColumn < 0 || textColumn < 0) {
    throw new Error("첫 줄에 '문제번호'와 '질문' 칸이 있어야 해요.");
  }

  const questions = [];
  rows.slice(1).forEach((row, i) => {
    const line   = firstLine + 1 + i;
    const number = clean(row[numberColumn]);
    const text   = clean(row[textColumn]);
    if (!number && !text) return; // 빈 줄은 건너뜀
    const digits = number.match(/\d+/);
    if (!digits) throw new Error(`${line}번째 줄의 문제번호를 숫자로 적어 주세요.`);
    if (!text)   throw new Error(`${line}번째 줄의 질문이 비어 있어요.`);
    questions.push({ number: Number(digits[0]), text });
  });
  if (!questions.length) throw new Error('문제가 하나도 없어요. 둘째 줄부터 문제를 적어 주세요.');
  return questions.sort((a, b) => a.number - b.number);
}
