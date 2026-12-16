// ============================================
// 한글 타자연습 게임
// ============================================

// 2단계에서 복사한 Apps Script 웹 앱 URL (이 값이 비어 있으면 기록 전송을 건너뜀)
const SHEET_API_URL = 'https://script.google.com/macros/s/AKfycbxspEuKFvqcvJKYOETKg31Y9-gp3xngqAMUASu2zt23x23rdCdkxs_bwZUtPiCOHAXe/exec';

// 만족도 조사 주소 (비워 두면 결과 화면에 설문 안내가 표시되지 않음)
const SURVEY_URL = 'https://moaform.com/q/ew8MVy';

// ---------- 연습 텍스트 ----------
const PRACTICE_TEXT = "임직원 행동강령 제24조(성관련 비위행위 금지)에서 금지되는 성희롱 행위는 다음과 같다. 1. 상대방에게 성적 수치심을 느끼게 하는 육체적 행위 2. 음란한 농담, 외모에 대한 성적인 비교, 평가 등 언어적 행위(통신매체 포함) 3. 외설적인 사진이나 인터넷 사이트를 보여주는 등의 시각적 행위 4. 회식자리 등에서 술 시중, 춤, 노래 등을 강요하는 행위 5. 기타 사회통념상 성적 굴욕감 또는 혐오감을 유발하는 것으로 인정되는 언어나 행위";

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

// ---------- 기록 ID / 기기 ID / 시도 횟수 / 접속 환경 / 설문 안내 이력 ----------
const DEVICE_ID_KEY = 'typingPracticeDeviceId';
const SURVEY_SEEN_KEY = 'typingPracticeSurveySeen';
const ATTEMPT_KEY = 'typingPracticeAttemptCount';
let memoryDeviceId = '';
let memoryAttemptCount = 0;
let surveySeenInMemory = false;

// 기록 한 건을 구분하는 고유 ID. 맨 앞 'r'은 시트가 숫자로 오인하지 않게 하기 위한 접두어
function makeRecordId() {
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// 기기 ID: 브라우저에 저장해 두는 임의의 고유 값. 맨 앞 'd'는 숫자 오인 방지용 접두어
function makeDeviceId() {
  if (window.crypto && crypto.randomUUID) return 'd' + crypto.randomUUID().replace(/-/g, '');
  return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = makeDeviceId();
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch (err) {
    // 저장소를 쓸 수 없는 환경: 이번 접속 동안만 유지되는 임시 ID
    if (!memoryDeviceId) memoryDeviceId = makeDeviceId();
    return memoryDeviceId;
  }
}

// 이 기기에서 연습을 끝낸 횟수 (서버가 시트를 세지 않아도 되도록 브라우저에서 셈)
function nextAttemptNo() {
  try {
    const n = (parseInt(localStorage.getItem(ATTEMPT_KEY), 10) || 0) + 1;
    localStorage.setItem(ATTEMPT_KEY, String(n));
    return n;
  } catch (err) {
    memoryAttemptCount += 1;
    return memoryAttemptCount;
  }
}

// 이 기기에서 만족도조사 안내를 이미 보여 준 적이 있는지
function hasSeenSurvey() {
  if (surveySeenInMemory) return true;
  try { return localStorage.getItem(SURVEY_SEEN_KEY) === '1'; } catch (err) { return false; }
}

function markSurveySeen() {
  surveySeenInMemory = true;
  try { localStorage.setItem(SURVEY_SEEN_KEY, '1'); } catch (err) { /* 저장 불가 환경은 무시 */ }
}

// 접속 환경 판별: '데스크톱' / '모바일' / '태블릿'
function detectEnvironment() {
  const ua = navigator.userAgent || '';
  const uaDataMobile = !!(navigator.userAgentData && navigator.userAgentData.mobile);
  // iPad는 iPadOS 13부터 UA가 Mac으로 표시되므로 터치 지원 여부로 구분
  const isIPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const isTablet = /iPad|Tablet/i.test(ua) || isIPadOS || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isMobile = uaDataMobile || /Android|iPhone|iPod|Mobile|Windows Phone/i.test(ua);

  if (isTablet) return '태블릿';
  if (isMobile) return '모바일';
  return '데스크톱';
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
let currentRecordId = '';   // 이번 결과 기록의 고유 ID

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

// ---------- 입력 검증 (자동 입력 탐지) ----------
// 주의: hiddenInput 선언 아래에 있어야 하고, 아래 '조합(IME) 상태 추적'의 input 리스너보다 먼저 등록되어야 합니다.
const GUARD = {
  MAX_CPM: 1200,                 // 이 분당 타수를 넘으면 비정상
  MIN_CV: 0.15,                  // 글자 간격 변동계수(표준편차/평균) 하한. 이보다 작으면 기계적
  MIN_SAMPLES: 20,               // 간격 규칙성 판정에 필요한 최소 표본 수
  MIN_KEYDOWN_RATIO: 0.5,        // (PC) 입력한 글자 수 대비 진짜 키 입력 횟수 비율 하한
  MAX_DIRECT_HANGUL_RATIO: 0.2,  // (PC) 조합 없이 바로 들어온 한글 비율 상한
  KEY_BEFORE_MS: 400,            // 글자가 들어오기 이 시간 전까지의 키 입력을 '그 글자를 친 키'로 인정
  KEY_AFTER_MS: 100,             // 일부 브라우저는 글자 입력 직후에 keydown이 도착하므로 여유를 둠
  MAX_KEYLESS_RATIO: 0.2,        // (PC) 짝이 되는 키 입력이 없는 글자 입력 비율 상한
  MIN_DWELL_SAMPLES: 15,         // 키 누름 시간 판정에 필요한 최소 표본 수
  MIN_MEDIAN_DWELL_MS: 15,       // 키 누름 시간 중앙값 하한 (사람은 보통 50~150ms)
  MIN_DWELL_CV: 0.1              // 키 누름 시간 변동계수 하한
};

// true로 바꾸면 PC에서 '진짜 키 입력 없이 들어오는 글자'를 기록 대신 아예 차단합니다.
// 리허설에서 오탐이 없음을 확인한 뒤에만 켜세요.
const BLOCK_KEYLESS_INSERT = false;

// 리허설 때만 true로 두세요. 결과 화면이 뜰 때 콘솔에 검증 결과를 출력합니다. (본선 전에 false로)
const GUARD_DEBUG = true;

const TYPING_CODE = /^(Key[A-Z]|Digit\d|Numpad\d|Space|Comma|Period|Minus|Equal|Semicolon|Quote|Slash|Backslash|Backquote|BracketLeft|BracketRight)$/;

let guard = null;

function newGuard() {
  return {
    syntheticEvents: 0,
    keyDownTimes: [],   // 진짜 키보드로 누른 글자 키의 keydown 시각들
    insertTimes: [],    // 글자가 들어온 시각들
    hangulInserts: 0, directHangul: 0,
    lastInsertAt: 0, intervals: [],
    downAt: {}, dwells: [], overlaps: 0
  };
}

function resetGuard() { guard = newGuard(); }

hiddenInput.addEventListener('keydown', (e) => {
  if (!guard || finished) return;
  if (!e.isTrusted) { guard.syntheticEvents++; return; }  // 코드로 만든 가짜 키 이벤트
  if (!TYPING_CODE.test(e.code)) return;                  // 한글 입력기 사용 중에도 e.code는 물리 키 값을 유지

  const now = performance.now();
  guard.keyDownTimes.push(now);
  if (!e.repeat) {
    if (Object.keys(guard.downAt).length > 0) guard.overlaps++; // 앞 키를 떼기 전에 다음 키를 누름
    guard.downAt[e.code] = now;
  }
});

hiddenInput.addEventListener('keyup', (e) => {
  if (!guard || finished) return;
  if (!e.isTrusted) { guard.syntheticEvents++; return; }
  const pressedAt = guard.downAt[e.code];
  if (pressedAt !== undefined) {
    guard.dwells.push(performance.now() - pressedAt);       // 키를 누르고 있던 시간
    delete guard.downAt[e.code];
  }
});

hiddenInput.addEventListener('blur', () => { if (guard) guard.downAt = {}; });

// 차단 모드: 진짜 키 입력 직후가 아닌 시점의 일반 글자 삽입(insertText)과 끌어다 놓기를 막음
// 한글 조합(insertCompositionText)은 건드리지 않으므로 정상적인 한글 타이핑은 영향이 없어야 함
hiddenInput.addEventListener('beforeinput', (e) => {
  if (!BLOCK_KEYLESS_INSERT || !guard || finished) return;
  if (detectEnvironment() !== '데스크톱') return;

  const type = e.inputType || '';
  const isDrop = type.startsWith('insertFrom');
  if (type !== 'insertText' && !isDrop) return;

  const last = guard.keyDownTimes[guard.keyDownTimes.length - 1];
  const recentKey = last !== undefined && (performance.now() - last) <= GUARD.KEY_BEFORE_MS;
  if (isDrop || !recentKey) e.preventDefault();
});

hiddenInput.addEventListener('input', (e) => {
  if (!guard || finished) return;
  if (!e.isTrusted) { guard.syntheticEvents++; return; }
  const type = e.inputType || '';
  if (!type.startsWith('insert')) return;

  const now = performance.now();
  guard.insertTimes.push(now);
  if (guard.lastInsertAt) {
    const gap = now - guard.lastInsertAt;
    if (gap < 1000) guard.intervals.push(gap); // 오래 멈춘 구간은 제외
  }
  guard.lastInsertAt = now;

  if (/[\uAC00-\uD7A3\u3131-\u318E]/.test(e.data || '')) {
    guard.hangulInserts++;
    if (type === 'insertText') guard.directHangul++; // 조합(insertCompositionText) 없이 한글이 바로 들어온 경우
  }
});

function describeStats(arr) {
  if (!arr.length) return { mean: 0, cv: 0, median: 0 };
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const sd = Math.sqrt(arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length);
  const sorted = [...arr].sort((a, b) => a - b);
  return { mean: mean, cv: mean > 0 ? sd / mean : 0, median: sorted[Math.floor(sorted.length / 2)] };
}

function evaluateInput(typedLength, cpm) {
  const g = guard || newGuard();
  const isDesktop = detectEnvironment() === '데스크톱';
  const gap = describeStats(g.intervals);
  const dwell = describeStats(g.dwells);

  // 글자 입력마다, 그 전후에 진짜 키 입력이 있었는지 확인
  let keyless = 0;
  for (const t of g.insertTimes) {
    const paired = g.keyDownTimes.some(k => k >= t - GUARD.KEY_BEFORE_MS && k <= t + GUARD.KEY_AFTER_MS);
    if (!paired) keyless++;
  }
  const keylessRatio = g.insertTimes.length ? keyless / g.insertTimes.length : 0;

  const reasons = [];
  if (g.syntheticEvents > 0) reasons.push('가상 이벤트');
  if (cpm > GUARD.MAX_CPM) reasons.push('비정상 속도');
  if (g.intervals.length >= GUARD.MIN_SAMPLES && gap.cv < GUARD.MIN_CV) reasons.push('입력 간격이 기계적으로 일정');

  // 키보드 이벤트 검사는 PC에서만 적용 (모바일 화상 키보드는 이벤트 발생 방식이 제각각이라 오탐이 많음)
  if (isDesktop && typedLength >= 10) {
    if (g.keyDownTimes.length < typedLength * GUARD.MIN_KEYDOWN_RATIO) reasons.push('키보드 입력 부족');
    if (g.insertTimes.length >= 10 && keylessRatio > GUARD.MAX_KEYLESS_RATIO) reasons.push('키 입력 없이 글자 입력');
    if (g.hangulInserts > 0 && g.directHangul / g.hangulInserts > GUARD.MAX_DIRECT_HANGUL_RATIO) reasons.push('한글 조합 없이 입력');
    if (g.dwells.length >= GUARD.MIN_DWELL_SAMPLES &&
        (dwell.median < GUARD.MIN_MEDIAN_DWELL_MS || dwell.cv < GUARD.MIN_DWELL_CV)) reasons.push('키 누름 시간 비정상');
  }

  return {
    human: reasons.length === 0,
    reasons: reasons,
    metrics: `키다운 ${g.keyDownTimes.length}/${typedLength}자, 키없는입력 ${keyless}/${g.insertTimes.length}, ` +
             `누름중앙값 ${Math.round(dwell.median)}ms CV ${dwell.cv.toFixed(2)}, 겹침 ${g.overlaps}, ` +
             `간격평균 ${Math.round(gap.mean)}ms CV ${gap.cv.toFixed(2)}, ` +
             `조합없는한글 ${g.directHangul}/${g.hangulInserts}, ${isDesktop ? 'PC' : '모바일'}`
  };
}

// ---------- 기록 전송 큐 (모든 기록을 끝까지 저장하기 위한 장치) ----------
// 기록과 설문 접속 표시는 모두 큐에 넣고 전송합니다. 전송에 실패하면 자동으로 다시 시도하며,
// 큐는 브라우저(localStorage)에도 보관되므로 탭을 닫았다가 다시 열어도 이어서 전송합니다.
// 서버는 같은 기록ID를 두 번 저장하지 않으므로 재시도 때문에 중복 기록이 생기지 않습니다.
const QUEUE_KEY = 'typingPracticePendingQueue';
const SEND_TIMEOUT_MS = 30000;                        // 한 번의 전송이 이 시간을 넘기면 실패로 보고 다시 시도
const BACKOFF_MS = [2000, 5000, 10000, 20000, 40000]; // 재시도 간격 (이후에는 40초 간격으로 계속)
const MAX_SURVEY_TRIES = 8;                           // 설문 접속 표시는 이 횟수까지만 시도

let queue = [];
let flushing = false;
let flushAgain = false;
let flushTimer = null;
let failStreak = 0;
const surveyMarked = new Set(); // 설문 접속 표시를 이미 큐에 넣은 기록ID

function loadQueue() {
  try {
    const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function persistQueue() {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); } catch (err) { /* 저장 불가 환경은 메모리로만 유지 */ }
}

function removeFromQueue(item) {
  const idx = queue.indexOf(item);
  if (idx >= 0) queue.splice(idx, 1);
  persistQueue();
}

function enqueue(item) {
  queue.push(item);
  persistQueue();
  flushQueue();
}

// 현재 화면에 보이는 결과의 기록인지 (이전 시도의 기록이 뒤에서 전송될 때는 화면 문구를 바꾸지 않음)
function isCurrentRecord(item) {
  return !item.action && item.recordId === currentRecordId;
}

function showSaved(item) {
  if (!isCurrentRecord(item)) return;
  saveStatus.classList.remove('error');
  retrySaveBtn.hidden = true;
  saveStatus.textContent = item.inputVerified === false
    ? '기록이 저장되었습니다. 입력 환경 확인이 필요하여 검토 대기로 표시됩니다.'
    : '기록이 저장되었습니다.';
}

function showRetrying(item) {
  if (!isCurrentRecord(item)) return;
  saveStatus.classList.add('error');
  saveStatus.textContent = `기록 저장이 지연되고 있습니다. 자동으로 다시 시도 중입니다. (${item.tries}회) 이 화면을 닫지 마세요.`;
  retrySaveBtn.hidden = false;
}

function showDropped(item) {
  if (!isCurrentRecord(item)) return;
  saveStatus.classList.add('error');
  saveStatus.textContent = '기록 저장에 실패했습니다. 담당자에게 문의해 주세요.';
  retrySaveBtn.hidden = true;
}

// 한 건을 한 번 전송: 'ok'(저장됨) / 'drop'(형식 오류라 다시 보내도 소용없음) / 'retry'(나중에 다시 시도)
async function sendOnce(item) {
  const payload = Object.assign({}, item);
  delete payload.tries;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SEND_TIMEOUT_MS);
  try {
    // 주의: headers에 'Content-Type: application/json'을 지정하면 안 됩니다.
    const res = await fetch(SHEET_API_URL, {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: ctrl.signal
    });
    const result = await res.json();
    if (result.ok) return 'ok';
    if (result.error === 'invalid') return 'drop';
    return 'retry';
  } catch (err) {
    console.warn('전송 실패(자동으로 다시 시도합니다):', err);
    return 'retry';
  } finally {
    clearTimeout(timer);
  }
}

function scheduleFlush(ms) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flushQueue, ms);
}

// 큐에 쌓인 항목을 한 바퀴 전송. 실패한 항목이 있으면 간격을 늘려가며 계속 다시 시도
async function flushQueue() {
  if (!SHEET_API_URL) return;
  if (flushing) { flushAgain = true; return; }
  flushing = true;
  clearTimeout(flushTimer);
  let anyFailed = false;

  try {
    for (const item of queue.slice()) {
      // 설문 접속 표시는 해당 기록이 먼저 저장된 뒤에 전송
      if (item.action === 'survey' && queue.some((r) => !r.action && r.recordId === item.recordId)) continue;

      const outcome = await sendOnce(item);
      if (outcome === 'ok') {
        removeFromQueue(item);
        showSaved(item);
      } else if (outcome === 'drop') {
        removeFromQueue(item);
        showDropped(item);
      } else {
        anyFailed = true;
        item.tries = (item.tries || 0) + 1;
        if (item.action === 'survey' && item.tries >= MAX_SURVEY_TRIES) {
          removeFromQueue(item); // 설문 접속 표시는 끝내 못 보내도 기록 자체에는 영향이 없으므로 포기
        } else {
          persistQueue();
          showRetrying(item);
        }
      }
    }
  } finally {
    flushing = false;
  }

  if (anyFailed) {
    failStreak++;
    const base = BACKOFF_MS[Math.min(failStreak - 1, BACKOFF_MS.length - 1)];
    scheduleFlush(base * (0.7 + Math.random() * 0.6)); // 무작위 ±30%: 여러 사람의 재시도가 한꺼번에 몰리지 않게
  } else {
    failStreak = 0;
  }

  if (flushAgain) { flushAgain = false; flushQueue(); }
}

// 결과 기록을 큐에 넣고 전송 시작
function saveRecord(record) {
  if (!SHEET_API_URL) return;
  saveStatus.classList.remove('error');
  saveStatus.textContent = '기록 저장 중...';
  retrySaveBtn.hidden = true;
  enqueue(record);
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

// ---------- 2) 연습 시작 ----------
startBtn.addEventListener('click', () => startGame(PRACTICE_TEXT));

// ---------- 3) 게임 시작 ----------
function startGame(text) {
  const trimmed = text.trim();
  if (!trimmed) { alert('연습할 텍스트가 없습니다.'); return; }

  targetText = trimmed;
  startTime = null;
  finished = false;
  correctStrokes = 0;
  wrongStrokes = 0;
  finalizedIndex = -1;
  prevValue = '';
  composingFlag = false;
  clearInterval(timerInterval);
  resetGuard();   // 시도마다 검증 데이터 초기화

  hiddenInput.value = '';
  timeDisplay.textContent = '00:00';
  cpmDisplay.textContent = '0';
  progressFill.style.width = '0%';

  renderTargetText('', false);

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

  const prevScrollTop = targetTextEl.scrollTop;   // 다시 그리기 전 스크롤 위치 저장
  targetTextEl.innerHTML = '';
  targetTextEl.appendChild(frag);
  targetTextEl.scrollTop = prevScrollTop;         // 다시 그린 뒤 스크롤 위치 복원
  keepActiveCharInView();                         // 현재 글자가 보이도록 스크롤 조정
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
  const verdict = evaluateInput(hiddenInput.value.length, cpm);
  if (GUARD_DEBUG) console.log('입력 검증:', verdict);

  resultUserInfo.textContent = `${userName} ${userPosition}님의 기록`;
  resultTime.textContent = formatTime(elapsedMs, true);
  resultCpm.textContent = cpm;
  resultMatch.textContent = matchRate + '%';
  resultMistakes.textContent = wrongStrokes;
  saveStatus.textContent = '';
  saveStatus.classList.remove('error');
  retrySaveBtn.hidden = true;

  // 만족도조사는 이 기기에서 처음 결과 화면을 볼 때만 표시 (링크와 QR 모두)
  const showSurvey = !!SURVEY_URL && !hasSeenSurvey();
  surveyBox.hidden = !showSurvey;
  if (showSurvey) markSurveySeen();

  hiddenInput.blur();
  showScreen('result');

  currentRecordId = makeRecordId();
  saveRecord({
    recordId: currentRecordId,
    name: userName,
    position: userPosition,
    elapsedSec: Math.round(elapsedMs) / 1000,
    cpm: cpm,
    matchRate: matchRate,
    mistakes: wrongStrokes,
    completed: hiddenInput.value.length >= targetText.length,
    textPreview: targetText.slice(0, 20),
    textLength: targetText.length,
    typedText: hiddenInput.value,
    deviceId: getDeviceId(),
    attemptNo: nextAttemptNo(),             // 이 기기에서 연습을 끝낸 횟수
    environment: detectEnvironment(),
    surveyShown: showSurvey,
    inputVerified: verdict.human,           // 키보드 이벤트 기반 검증 결과
    guardReasons: verdict.reasons.join(', '),
    guardMetrics: verdict.metrics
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

// 설문 링크를 누르면 '접속' 표시를 큐에 넣음 (해당 기록이 저장된 뒤에 자동으로 전송됨)
surveyLink.addEventListener('click', () => {
  if (!SHEET_API_URL || !currentRecordId || surveyMarked.has(currentRecordId)) return;
  surveyMarked.add(currentRecordId);
  enqueue({ action: 'survey', recordId: currentRecordId });
});

// 다시 저장 버튼: 기다리지 않고 지금 바로 다시 시도
retrySaveBtn.addEventListener('click', () => {
  failStreak = 0;
  flushQueue();
});

retryBtn.addEventListener('click', () => startGame(targetText));
homeBtn.addEventListener('click', () => showScreen('welcome')); // 흐름의 맨 처음(이름/직급 입력)으로 복귀

screens.game.addEventListener('click', () => hiddenInput.focus());

// ---------- 초기화 ----------
document.addEventListener('DOMContentLoaded', () => {
  practicePreview.textContent = PRACTICE_TEXT;
  if (SURVEY_URL) surveyLink.href = SURVEY_URL; // 박스를 보일지는 결과 화면에서 결정
  getDeviceId();                                // 첫 접속 시점에 기기 ID를 만들어 둠

  // 이전 방문에서 전송하지 못한 기록이 남아 있으면 이어서 전송
  queue = loadQueue();
  if (queue.length) flushQueue();

  window.addEventListener('online', () => flushQueue());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && queue.length) flushQueue();
  });
  // 저장되지 않은 기록이 있는 채로 탭을 닫으려 하면 브라우저가 확인창을 띄움
  window.addEventListener('beforeunload', (e) => {
    if (queue.some((item) => !item.action)) { e.preventDefault(); e.returnValue = ''; }
  });

  showScreen('welcome');
});
