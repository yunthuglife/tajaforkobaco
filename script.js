// ============================================
// 한글 타자연습 게임
// ============================================

// 2단계에서 복사한 Apps Script 웹 앱 URL (이 값이 비어 있으면 기록 전송을 건너뜀)
const SHEET_API_URL = 'https://script.google.com/macros/s/AKfycbxspEuKFvqcvJKYOETKg31Y9-gp3xngqAMUASu2zt23x23rdCdkxs_bwZUtPiCOHAXe/exec';

// 만족도 조사 주소 (비워 두면 결과 화면에 설문 안내가 표시되지 않음)
const SURVEY_URL = 'https://moaform.com/q/ew8MVy';

// ---------- 프리셋 연습 텍스트 ----------
const PRACTICE_TEXT = "우리 공사는 기명 신고채널인 고충상담창구(인사팀, 노조, 사이버), 익명이 보장되는 외부위탁 신고채널인 K-휘슬, 그리고 국민권익위원회 청렴포털을 통해 부패행위 신고를 받고 있다.";

// ---------- 한글 분해 기반 실제 타수(키 입력 횟수) 계산 ----------
const HANGUL_BASE = 0xAC00;
const HANGUL_LAST = 0xD7A3;
const JUNG = ['ㅏ','ㅐ','ㅑ','ㅒ','ㅓ','ㅔ','ㅕ','ㅖ','ㅗ','ㅘ','ㅙ','ㅚ','ㅛ','ㅜ','ㅝ','ㅞ','ㅟ','ㅠ','ㅡ','ㅢ','ㅣ'];
const JONG = ['', 'ㄱ','ㄲ','ㄳ','ㄴ','ㄵ','ㄶ','ㄷ','ㄹ','ㄺ','ㄻ','ㄼ','ㄽ','ㄾ','ㄿ','ㅀ','ㅁ','ㅂ','ㅄ','ㅅ','ㅆ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const DOUBLE_JUNG = new Set(['ㅘ','ㅙ','ㅚ','ㅝ','ㅞ','ㅟ','ㅢ']);
const DOUBLE_JONG = new Set(['ㄳ','ㄵ','ㄶ','ㄺ','ㄻ','ㄼ','ㄽ','ㄾ','ㄿ','ㅀ','ㅄ']);

function keystrokesOf(char) {
  if (!char) return 0;
  const code = char.charCodeAt(0);
  if (code < HANGUL_BASE || code > HANGUL_LAST) return 1;
  const offset = code - HANGUL_BASE;
  const jongIdx = offset % 28;
  const jungIdx = Math.floor(offset / 28) % 21;
  let strokes = 1;
  strokes += DOUBLE_JUNG.has(JUNG[jungIdx]) ? 2 : 1;
  if (jongIdx > 0) strokes += DOUBLE_JONG.has(JONG[jongIdx]) ? 2 : 1;
  return strokes;
}

// ---------- 최종 결과물의 문자열 일치율 계산 ----------
function levenshteinDistance(a, b) {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function calcMatchRate(target, typed) {
  if (target.length === 0) return 100;
  const distance = levenshteinDistance(target, typed);
  const maxLen = Math.max(target.length, typed.length);
  if (maxLen === 0) return 100;
  return Math.max(0, Math.round((1 - distance / maxLen) * 100));
}

  // 기록 한 건을 구분하는 고유 ID. 맨 앞 'r'은 시트가 숫자로 오인하지 않게 하기 위한 접두어
function makeRecordId() {
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// 결과를 Google 스프레드시트로 전송. 성공하면 true, 실패하면 false를 돌려줌
async function saveRecord(record) {
  if (!SHEET_API_URL) return false;
  lastRecord = record;
  retrySaveBtn.hidden = true;
  saveStatus.classList.remove('error');
  saveStatus.textContent = '기록 저장 중...';
  try {
    // 주의: headers에 'Content-Type: application/json'을 지정하면 안 됩니다.
    const res = await fetch(SHEET_API_URL, {
      method: 'POST',
      body: JSON.stringify(record)
    });
    const result = await res.json();
    if (!result.ok) throw new Error(result.error || '저장 실패');
    saveStatus.textContent = '기록이 저장되었습니다.';
    return true;
  } catch (err) {
    console.error('기록 저장 실패:', err);
    saveStatus.classList.add('error');
    saveStatus.textContent = '기록 저장에 실패했습니다. 네트워크 상태를 확인한 뒤 다시 저장해 주세요.';
    retrySaveBtn.hidden = false;
    return false;
  }
}

// ---------- 상태 ----------
let userName = '';
let userPosition = '';
let targetText = '';
let startTime = null;
let timerInterval = null;
let finished = false;
let correctStrokes = 0;
let wrongStrokes = 0;
let finalizedIndex = -1;
let prevValue = '';
let composingFlag = false;
let currentRecordId = '';           // 이번 결과 기록의 고유 ID
let pendingSave = Promise.resolve(); // 기록 저장이 끝났는지 추적 (설문 버튼을 빨리 눌러도 순서가 꼬이지 않게)
let surveyReportedFor = '';         // 설문 접속을 이미 전송한 기록 ID
let surveyClickedFor = '';  // 설문 버튼을 누른 기록 ID
let lastRecord = null;      // 마지막으로 전송을 시도한 기록 (다시 저장용)

// ---------- DOM ----------
const screens = {
  welcome: document.getElementById('screen-welcome'),
  intro: document.getElementById('screen-intro'),
  game: document.getElementById('screen-game'),
  result: document.getElementById('screen-result')
};
const welcomeNextBtn = document.getElementById('welcomeNextBtn');
const userNameInput = document.getElementById('userNameInput');
const userPositionInput = document.getElementById('userPositionInput');
const greetingText = document.getElementById('greetingText');
const resultUserInfo = document.getElementById('resultUserInfo');
const retrySaveBtn = document.getElementById('retrySaveBtn');
const saveStatus = document.getElementById('saveStatus');
const surveyBox = document.getElementById('surveyBox');
const surveyLink = document.getElementById('surveyLink');

const practicePreview = document.getElementById('practicePreview');
const startBtn = document.getElementById('startBtn');
const targetTextEl = document.getElementById('targetText');
const hiddenInput = document.getElementById('hiddenInput');
const timeDisplay = document.getElementById('timeDisplay');
const cpmDisplay = document.getElementById('cpmDisplay');
const progressFill = document.getElementById('progressFill');
const quitBtn = document.getElementById('quitBtn');
const resultTime = document.getElementById('resultTime');
const resultCpm = document.getElementById('resultCpm');
const resultMatch = document.getElementById('resultMatch');
const resultMistakes = document.getElementById('resultMistakes');
const retryBtn = document.getElementById('retryBtn');
const homeBtn = document.getElementById('homeBtn');

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ---------- 1) 이름/직급 입력 ----------
welcomeNextBtn.addEventListener('click', () => {
  const name = userNameInput.value.trim();
  const position = userPositionInput.value.trim();
  if (!name || !position) {
    alert('이름과 직급을 모두 입력해주세요.');
    return;
  }
  userName = name;
  userPosition = position;
  greetingText.textContent = `${userName} ${userPosition}님, 반갑습니다!`;
  showScreen('intro');
});

// ---------- 2) 프리셋 선택 ----------
startBtn.addEventListener('click', () => startGame(PRACTICE_TEXT));

// ---------- 3) 게임 시작 ----------
function startGame(text) {
  const trimmed = text.trim();
  if (!trimmed) { alert('연습할 텍스트를 입력하거나 선택해주세요.'); return; }

  targetText = trimmed;
  startTime = null;
  finished = false;
  correctStrokes = 0;
  wrongStrokes = 0;
  finalizedIndex = -1;
  prevValue = '';
  composingFlag = false;
  clearInterval(timerInterval);

  hiddenInput.value = '';
  timeDisplay.textContent = '00:00';
  cpmDisplay.textContent = '0';
  progressFill.style.width = '0%';

  renderTargetText('', false);
  // 전체 텍스트를 다 그린 상태의 높이를 프레임 높이로 고정 (타이핑 중 박스 크기 변동 방지)

  showScreen('game');
  setTimeout(() => hiddenInput.focus(), 50);
}

// ---------- 조합(IME) 상태 추적 ----------
hiddenInput.addEventListener('compositionstart', () => {
  composingFlag = true;
});
hiddenInput.addEventListener('compositionupdate', () => {
  processInput();
});
hiddenInput.addEventListener('compositionend', () => {
  composingFlag = false;
  processInput();
});
hiddenInput.addEventListener('input', () => {
  processInput();
});

hiddenInput.addEventListener('paste', (e) => e.preventDefault());
hiddenInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

function finalizeUpTo(value, upToIndexInclusive) {
  for (let i = finalizedIndex + 1; i <= upToIndexInclusive; i++) {
    if (i < 0 || i >= targetText.length) continue;
    const expected = targetText[i];
    const typedChar = value[i];
    const strokes = keystrokesOf(expected);
    if (typedChar === expected) correctStrokes += strokes;
    else wrongStrokes += strokes;
  }
  if (upToIndexInclusive > finalizedIndex) finalizedIndex = upToIndexInclusive;
}

function processInput() {
  if (finished) return;
  const value = hiddenInput.value;
  const composing = composingFlag;

  if (startTime === null && value.length > 0) {
    startTime = Date.now();
    timerInterval = setInterval(updateTimer, 200);
  }

  if (value.length < prevValue.length) {
    finalizedIndex = Math.min(finalizedIndex, value.length - 1);
  }

  const committedUpTo = composing ? value.length - 2 : value.length - 1;
  if (committedUpTo > finalizedIndex) finalizeUpTo(value, committedUpTo);

  prevValue = value;
  renderTargetText(value, composing);
  updateLiveStats(value);

  if (!composing && value.length >= targetText.length) {
    finishGame();
  }
}

// 현재 입력 위치의 글자가 있는 줄을 텍스트 박스 중앙에 오도록 박스 내부만 스크롤
function keepActiveCharInView() {
  const activeEl = targetTextEl.querySelector('.composing') || targetTextEl.querySelector('.current');
  if (!activeEl) return;

  const boxRect = targetTextEl.getBoundingClientRect();
  const elRect = activeEl.getBoundingClientRect();

  // 글자의 위치를 '박스 내용 전체 기준'으로 환산
  const elTopInContent = elRect.top - boxRect.top + targetTextEl.scrollTop;
  const desiredScrollTop = elTopInContent - (targetTextEl.clientHeight / 2) + (elRect.height / 2);

  targetTextEl.scrollTop = Math.max(0, desiredScrollTop);
}

function renderTargetText(value, composing) {
  const committedLength = composing ? value.length - 1 : value.length;
  const composingIndex = composing ? value.length - 1 : -1;
  const frag = document.createDocumentFragment();

  for (let i = 0; i < targetText.length; i++) {
    const span = document.createElement('span');
    span.className = 'char';

    if (i === composingIndex) {
      span.textContent = value[i] ?? targetText[i];
      span.classList.add('composing');
    } else if (i < committedLength) {
      const isCorrect = value[i] === targetText[i];
      span.textContent = isCorrect ? targetText[i] : value[i];
      span.classList.add(isCorrect ? 'correct' : 'incorrect');
    } else {
      span.textContent = targetText[i];
      if (i === committedLength) span.classList.add('current');
    }

    frag.appendChild(span);
  }

  const prevScrollTop = targetTextEl.scrollTop;   // 추가: 다시 그리기 전 스크롤 위치 저장
  targetTextEl.innerHTML = '';
  targetTextEl.appendChild(frag);
  targetTextEl.scrollTop = prevScrollTop;         // 추가: 다시 그린 뒤 스크롤 위치 복원
  keepActiveCharInView();                         // 추가: 현재 글자가 보이도록 스크롤 조정
}

// ---------- 통계 ----------
function updateLiveStats(value) {
  const elapsedMin = startTime ? (Date.now() - startTime) / 60000 : 0;
  const cpm = elapsedMin > 0 ? Math.round(correctStrokes / elapsedMin) : 0;
  cpmDisplay.textContent = cpm;

  const progress = Math.min(100, Math.round((value.length / targetText.length) * 100));
  progressFill.style.width = progress + '%';
}

function updateTimer() {
  if (!startTime) return;
  timeDisplay.textContent = formatTime(Date.now() - startTime);
  updateLiveStats(hiddenInput.value);
}

// withMs가 true면 0.001초 단위까지 표시 (예: 01:23.456)
function formatTime(ms, withMs = false) {
  const totalMs = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(totalMs / 1000);
  const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const sec = String(totalSec % 60).padStart(2, '0');
  if (!withMs) return `${min}:${sec}`;
  const milli = String(totalMs % 1000).padStart(3, '0');
  return `${min}:${sec}.${milli}`;
}

// ---------- 4) 종료 ----------
function finishGame() {
  if (finished) return;
  finished = true;
  clearInterval(timerInterval);

  const elapsedMs = startTime ? Date.now() - startTime : 0;
  const elapsedMin = elapsedMs / 60000;
  const cpm = elapsedMin > 0 ? Math.round(correctStrokes / elapsedMin) : 0;
  const matchRate = calcMatchRate(targetText, hiddenInput.value);

  resultUserInfo.textContent = `${userName} ${userPosition}님의 기록`;
  resultTime.textContent = formatTime(elapsedMs, true);
  resultCpm.textContent = cpm;
  resultMatch.textContent = matchRate + '%';
  resultMistakes.textContent = wrongStrokes;
  saveStatus.textContent = '';
  saveStatus.classList.remove('error');   // 추가
  retrySaveBtn.hidden = true;             // 추가

  hiddenInput.blur();
  showScreen('result');

  currentRecordId = makeRecordId(); // 추가: 이번 시도의 고유 ID
  pendingSave = saveRecord({
    recordId: currentRecordId,      // 추가: 시트에 함께 저장
    name: userName,
    position: userPosition,
    elapsedSec: Math.round(elapsedMs) / 1000,
    cpm: cpm,
    matchRate: matchRate,
    mistakes: wrongStrokes,
    completed: hiddenInput.value.length >= targetText.length,
    textPreview: targetText.slice(0, 20),
    textLength: targetText.length,
    typedText: hiddenInput.value   // 추가: 최종 입력한 텍스트
  });
}

// ---------- 버튼 ----------
quitBtn.addEventListener('click', () => {
  const confirmed = confirm('연습을 그만하고 결과를 확인하시겠습니까?');
  if (confirmed) {
    finishGame();
  } else {
    hiddenInput.focus();
  }
});

// 설문 접속을 시트에 기록 (기록 저장이 성공한 뒤에만 전송, 실패하면 보류)
async function reportSurveyAccess() {
  if (!SHEET_API_URL || !currentRecordId) return;
  if (surveyClickedFor !== currentRecordId) return;   // 버튼을 누르지 않았으면 전송 안 함
  if (surveyReportedFor === currentRecordId) return;  // 이미 전송 완료

  const id = currentRecordId;
  const saved = await pendingSave;
  if (!saved) return; // 기록 저장이 안 된 상태면 보류 (다시 저장에 성공하면 재시도됨)

  try {
    const res = await fetch(SHEET_API_URL, {
      method: 'POST',
      body: JSON.stringify({ action: 'survey', recordId: id }),
      keepalive: true
    });
    const result = await res.json();
    if (result.ok) surveyReportedFor = id;
  } catch (err) {
    console.error('설문 접속 기록 실패:', err);
  }
}

surveyLink.addEventListener('click', () => {
  surveyClickedFor = currentRecordId;
  reportSurveyAccess();
});

// 다시 저장 버튼
retrySaveBtn.addEventListener('click', async () => {
  if (!lastRecord) return;
  pendingSave = saveRecord(lastRecord);
  const ok = await pendingSave;
  if (ok) reportSurveyAccess(); // 설문 버튼을 이미 눌렀다면 접속 기록도 이어서 전송
});

retryBtn.addEventListener('click', () => startGame(targetText));
homeBtn.addEventListener('click', () => showScreen('welcome')); // 흐름의 맨 처음(이름/직급 입력)으로 복귀

screens.game.addEventListener('click', () => hiddenInput.focus());

// ---------- 초기화 ----------
document.addEventListener('DOMContentLoaded', () => {
  practicePreview.textContent = PRACTICE_TEXT;

  if (SURVEY_URL) {
    surveyLink.href = SURVEY_URL;
    surveyBox.hidden = false;
  }

  showScreen('welcome');
});
