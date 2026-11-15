/**
 * 〈1교시 전 60초〉 코어 게임 엔진 및 화면 상태 컨트롤러
 */

import { getDepartmentName, isValidDepartmentCode, normalizeDepartmentInput } from './departments.js';
import { PUANG_STATE_MAP, setPuangImage, preloadPuangAssets } from './assets.js';
import {
  getOrCreateNickname,
  generateRandomNickname,
  setSavedNickname,
  sanitizeNickname,
  getPersonalBest,
  checkAndUpdatePersonalBest,
  getSavedDepartmentCode,
  setSavedDepartmentCode,
} from './storage.js';
import { sound } from './audio.js';
import { firebaseService } from './firebase-service.js';

const TOTAL_TIME_MS = 60_000;
const INITIAL_LIVES = 3;
const INITIAL_WINDOW_MS = 2_800;
const WINDOW_DECAY = 0.92;
const MIN_WINDOW_MS = 900;
const FEEDBACK_DURATION_MS = 200;
const MAX_STAGE = 150;

// 매 판 고정 순서: 1. 층수 간판 -> 2. 엘리베이터 -> 3. 국그릇 -> 4. 오르막 -> 5. 우산 -> 6. 출석 도장
const MICROGAME_SEQUENCE = [1, 2, 3, 4, 5, 6];

// SPEC 4. 건물 명칭 및 입구 층 정답 테이블 (유일한 정답 4종)
const GAME1_QUESTIONS = [
  { label: '정문 → 303', answer: 'B1', tip: '💡 303관(법학관)은 정문 방향 B1층, 후문 방향 6층입니다!' },
  { label: '후문 → 303', answer: '6층', tip: '💡 303관(법학관)은 후문 방향 6층, 정문 방향 B1층입니다!' },
  { label: '정문 → 310', answer: 'B5', tip: '💡 310관(100주년기념관)은 정문 방향 B5층, 후문 방향 1층입니다!' },
  { label: '후문 → 310', answer: '1층', tip: '💡 310관(100주년기념관)은 후문 방향 1층, 정문 방향 B5층입니다!' },
];
const GAME1_FLOOR_POOL = ['B5', 'B1', '1층', '3층', '6층'];
const GAME1_SHAPES = ['box', 'pill', 'oct'];

const GAME4_SAME_ZONE_ROUTES = ['102 → 105', '204 → 207', '301 → 305'];
const GAME4_UPHILL_ROUTES = ['102 → 310', '105 → 303', '303 → 104'];

const dom = {
  app: document.getElementById('app'),
  views: {
    title: document.getElementById('view-title'),
    play: document.getElementById('view-play'),
    result: document.getElementById('view-result'),
    leaderboard: document.getElementById('view-leaderboard'),
  },
  titleNickname: document.getElementById('title-nickname-badge'),
  titleNicknameInput: document.getElementById('title-nickname-input'),
  btnRandomNickname: document.getElementById('btn-random-nickname'),
  titleDeptInput: document.getElementById('title-dept-input'),
  titleTopDeptBanner: document.getElementById('title-top-dept-banner'),
  titlePuangImg: document.getElementById('title-puang-img'),
  titlePuangFallback: document.getElementById('title-puang-fallback'),
  titleBestSummary: document.getElementById('title-best-summary'),
  btnStart: document.getElementById('btn-start'),
  btnOpenLbTitle: document.getElementById('btn-open-leaderboard-title'),

  hudTimeText: document.getElementById('hud-time-text'),
  hudTimeBar: document.getElementById('hud-time-bar'),
  hudLives: document.getElementById('hud-lives'),
  hudStage: document.getElementById('hud-stage'),
  playStage: document.getElementById('play-stage'),
  stageWindowBar: document.getElementById('stage-window-bar'),
  microgameBoard: document.getElementById('microgame-board'),
  feedbackOverlay: document.getElementById('feedback-overlay'),
  feedbackBadge: document.getElementById('feedback-badge'),
  btnAction: document.getElementById('btn-action'),
  btnActionMode: document.getElementById('btn-action-mode'),
  btnActionLabel: document.getElementById('btn-action-label'),

  resultMain: document.getElementById('result-main'),
  resultHeroCard: document.getElementById('result-hero-card'),
  resultNickname: document.getElementById('result-nickname-badge'),
  resultPuangImg: document.getElementById('result-puang-img'),
  resultPuangFallback: document.getElementById('result-puang-fallback'),
  resultStatusPill: document.getElementById('result-status-pill'),
  resultTitleText: document.getElementById('result-title-text'),
  resultDeptSummary: document.getElementById('result-dept-summary'),
  resultNewBestBadge: document.getElementById('result-new-best-badge'),
  resultSurvivalText: document.getElementById('result-survival-text'),
  resultStageText: document.getElementById('result-stage-text'),
  resultBestSurvivalText: document.getElementById('result-best-survival-text'),
  resultBestStageText: document.getElementById('result-best-stage-text'),
  resultCampusTip: document.getElementById('result-campus-tip'),
  resultRankInfo: document.getElementById('result-rank-info'),
  resultDeptPrompt: document.getElementById('result-dept-prompt'),
  resultDeptInput: document.getElementById('result-dept-input'),
  btnSaveResultDept: document.getElementById('btn-save-result-dept'),
  btnRetry: document.getElementById('btn-retry'),
  btnOpenLbResult: document.getElementById('btn-open-leaderboard-result'),
  btnShareResult: document.getElementById('btn-share-result'),
  btnGoTitle: document.getElementById('btn-go-title'),

  btnCloseLeaderboard: document.getElementById('btn-close-leaderboard'),
  tabOverall: document.getElementById('tab-overall'),
  tabDepartment: document.getElementById('tab-department'),
  leaderboardMyCard: document.getElementById('leaderboard-my-card'),
  leaderboardStatus: document.getElementById('leaderboard-status'),
  leaderboardList: document.getElementById('leaderboard-list'),

  muteButtons: Array.from(document.querySelectorAll('.mute-btn')),
};

const appState = {
  currentView: 'title',
  previousViewBeforeLeaderboard: 'title',
  leaderboardTab: 'overall',
  nickname: getOrCreateNickname(),
  departmentCode: getSavedDepartmentCode(),
  lastRunResult: null,
  lastFailedTip: '',

  // 런 상태
  rafId: 0,
  phase: 'idle', // 'idle' | 'active' | 'feedback'
  runStartTime: 0,
  lastFrameTime: 0,
  lives: INITIAL_LIVES,
  stage: 0,
  windowMs: INITIAL_WINDOW_MS,
  sequenceIndex: 0,
  currentGameId: 1,
  microgameStartTime: 0,
  feedbackEndAt: 0,
  feedbackOutcome: null,

  // 입력 상태 (200ms 피드백 동안 완전 잠금)
  isHolding: false,
  activePointerId: null,
  activeKey: null,

  // 현재 마이크로게임 상태 & DOM 핸들
  mg: null,
  mgNodes: null,
};

function formatSeconds(ms, decimals = 2) {
  const sec = Math.max(0, ms) / 1000;
  return `${sec.toFixed(decimals)}초`;
}

function syncProfileUI() {
  const deptName = getDepartmentName(appState.departmentCode);
  const pillText = isValidDepartmentCode(appState.departmentCode)
    ? `${appState.nickname} · ${deptName}`
    : appState.nickname;

  if (dom.titleNickname) dom.titleNickname.textContent = pillText;
  if (dom.resultNickname) dom.resultNickname.textContent = pillText;
  if (dom.titleNicknameInput && document.activeElement !== dom.titleNicknameInput) {
    dom.titleNicknameInput.value = appState.nickname;
  }
  if (dom.titleDeptInput && document.activeElement !== dom.titleDeptInput) {
    dom.titleDeptInput.value = appState.departmentCode || '';
  }
  if (dom.resultDeptInput && document.activeElement !== dom.resultDeptInput) {
    dom.resultDeptInput.value = appState.departmentCode || '';
  }
  if (dom.resultDeptSummary) {
    dom.resultDeptSummary.textContent = `${appState.nickname} · ${deptName}`;
  }
}

function commitNicknameFromInput() {
  if (!dom.titleNicknameInput) return;
  const candidate = sanitizeNickname(dom.titleNicknameInput.value);
  if (candidate) {
    const res = setSavedNickname(candidate);
    appState.nickname = res.nickname;
  } else {
    dom.titleNicknameInput.value = appState.nickname;
  }
  syncProfileUI();
}

function commitDepartmentFromInput(inputEl) {
  if (!inputEl) return false;
  const raw = inputEl.value.trim();
  if (!raw) {
    appState.departmentCode = null;
    setSavedDepartmentCode(null);
    syncProfileUI();
    return false;
  }
  const normalized = normalizeDepartmentInput(raw);
  if (normalized) {
    appState.departmentCode = normalized.name;
    setSavedDepartmentCode(normalized.name);
    syncProfileUI();
    return true;
  }
  inputEl.value = appState.departmentCode || '';
  syncProfileUI();
  return false;
}

function syncMuteButtonsUI() {
  const muted = sound.isMuted();
  for (const btn of dom.muteButtons) {
    btn.classList.toggle('is-muted', muted);
    btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    const icon = btn.querySelector('.mute-icon');
    const text = btn.querySelector('.mute-text');
    if (icon) icon.textContent = muted ? '🔇' : '🔊';
    if (text) text.textContent = muted ? '음소거' : '소리';
  }
}

function showView(viewName) {
  appState.currentView = viewName;
  dom.app.dataset.view = viewName;
  for (const [name, el] of Object.entries(dom.views)) {
    const active = name === viewName;
    el.hidden = !active;
    el.classList.toggle('is-active', active);
  }
}

async function refreshTitleScreen() {
  syncProfileUI();
  setPuangImage(dom.titlePuangImg, dom.titlePuangFallback, PUANG_STATE_MAP.title, '푸앙 기본형');

  const best = getPersonalBest();
  if (best.bestSurvivalMs > 0 || best.bestStage > 0) {
    dom.titleBestSummary.hidden = false;
    dom.titleBestSummary.textContent = `최고 기록: ${formatSeconds(best.bestSurvivalMs)} · ${best.bestStage}단계`;
  } else {
    dom.titleBestSummary.hidden = true;
  }

  dom.titleTopDeptBanner.hidden = true;
  const topDept = await firebaseService.getTopDepartmentBanner();
  if (topDept && appState.currentView === 'title') {
    dom.titleTopDeptBanner.textContent = `학과 대항 1위: ${topDept.departmentName}`;
    dom.titleTopDeptBanner.hidden = false;
  }
}

function updateHud(now) {
  const elapsedGlobal = Math.max(0, Math.min(TOTAL_TIME_MS, now - appState.runStartTime));
  const remainingMs = Math.max(0, TOTAL_TIME_MS - elapsedGlobal);
  const ratio = remainingMs / TOTAL_TIME_MS;

  dom.hudTimeText.textContent = `${(remainingMs / 1000).toFixed(1)}s`;
  const urgent = remainingMs <= 10_000;
  dom.hudTimeText.classList.toggle('is-urgent', urgent);
  dom.hudTimeBar.classList.toggle('is-urgent', urgent);
  dom.hudTimeBar.style.transform = `scaleX(${ratio.toFixed(4)})`;

  dom.hudStage.textContent = `${appState.stage}단계`;

  const hearts = [];
  for (let i = 0; i < INITIAL_LIVES; i += 1) {
    const alive = i < appState.lives;
    hearts.push(`<span class="life-pip ${alive ? '' : 'is-lost'}" aria-hidden="true">♥</span>`);
  }
  dom.hudLives.innerHTML = hearts.join('');
  dom.hudLives.setAttribute('aria-label', `남은 목숨 ${appState.lives}개`);
}

function setActionButtonMode(mode, label) {
  dom.btnAction.dataset.mode = mode;
  dom.btnAction.classList.remove('is-holding', 'is-timing-now');
  if (mode === 'hidden') {
    dom.btnAction.classList.add('is-hidden-for-game1');
    dom.btnAction.disabled = true;
    dom.btnAction.setAttribute('aria-hidden', 'true');
  } else {
    dom.btnAction.classList.remove('is-hidden-for-game1');
    dom.btnAction.disabled = false;
    dom.btnAction.removeAttribute('aria-hidden');
  }
  if (dom.btnActionMode) {
    dom.btnActionMode.textContent = mode === 'hold' ? 'HOLD · 누르고 있기' : 'TAP · 터치';
  }
  dom.btnActionLabel.textContent = label || '';
}

function startRun() {
  commitNicknameFromInput();
  if (dom.titleDeptInput) {
    commitDepartmentFromInput(dom.titleDeptInput);
  }
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  sound.unlock();
  sound.playStart();

  if (appState.rafId) {
    cancelAnimationFrame(appState.rafId);
    appState.rafId = 0;
  }

  const now = performance.now();
  appState.runStartTime = now;
  appState.lastFrameTime = now;
  appState.lives = INITIAL_LIVES;
  appState.stage = 0;
  appState.windowMs = INITIAL_WINDOW_MS;
  appState.sequenceIndex = 0;
  appState.isHolding = false;
  appState.activePointerId = null;
  appState.activeKey = null;
  appState.phase = 'active';
  appState.feedbackOutcome = null;
  appState.lastFailedTip = '';

  dom.playStage.classList.remove('feedback-success', 'feedback-fail');
  dom.feedbackOverlay.hidden = true;

  showView('play');
  updateHud(now);
  startMicrogame(now);

  appState.rafId = requestAnimationFrame(gameLoop);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffleCopy(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createPuangElement(className, filename, altText) {
  const wrap = document.createElement('div');
  wrap.className = className;
  const img = document.createElement('img');
  img.className = 'puang-img';
  const fallback = document.createElement('div');
  fallback.className = 'puang-fallback-circle';
  fallback.hidden = true;
  fallback.setAttribute('aria-hidden', 'true');
  wrap.appendChild(img);
  wrap.appendChild(fallback);
  setPuangImage(img, fallback, filename, altText);
  return { wrap, img, fallback };
}

function createActionChip(text, isHold = false) {
  const chip = document.createElement('span');
  chip.className = `mg-action-chip ${isHold ? 'is-hold' : ''}`;
  chip.textContent = text;
  return chip;
}

function startMicrogame(now) {
  const gameId = MICROGAME_SEQUENCE[appState.sequenceIndex];
  appState.currentGameId = gameId;
  appState.microgameStartTime = now;
  appState.phase = 'active';
  appState.isHolding = false;
  appState.activePointerId = null;
  appState.activeKey = null;

  dom.playStage.classList.remove('feedback-success', 'feedback-fail');
  dom.feedbackOverlay.hidden = true;
  dom.stageWindowBar.style.transform = 'scaleX(1)';
  dom.microgameBoard.innerHTML = '';

  if (gameId === 1) setupGame1();
  else if (gameId === 2) setupGame2();
  else if (gameId === 3) setupGame3();
  else if (gameId === 4) setupGame4();
  else if (gameId === 5) setupGame5();
  else setupGame6();
}

// 1번: 층수 간판 (직접 탭, 하단 버튼 숨김/무반응)
function setupGame1() {
  setActionButtonMode('hidden', '');

  const q = pickRandom(GAME1_QUESTIONS);
  const distractors = shuffleCopy(GAME1_FLOOR_POOL.filter((f) => f !== q.answer)).slice(0, 2);
  const options = shuffleCopy([q.answer, ...distractors]);
  const shapes = shuffleCopy(GAME1_SHAPES);

  const header = document.createElement('div');
  header.className = 'mg-header';

  const keyword = document.createElement('div');
  keyword.className = 'mg-keyword';
  keyword.textContent = q.label;

  const puang = createPuangElement('mg-puang-mini', PUANG_STATE_MAP.game1, '지각 푸앙');
  header.append(keyword, puang.wrap);

  const lanesWrap = document.createElement('div');
  lanesWrap.className = 'g1-lanes';

  const laneEntries = [];
  for (let i = 0; i < 3; i += 1) {
    const lane = document.createElement('div');
    lane.className = 'g1-lane';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'floor-sign-btn';
    btn.dataset.shape = shapes[i];
    btn.textContent = options[i];
    const isCorrect = options[i] === q.answer;

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (appState.currentView !== 'play' || appState.phase !== 'active' || appState.currentGameId !== 1) {
        return;
      }
      btn.classList.add(isCorrect ? 'is-picked-ok' : 'is-picked-bad');
      sound.playTap();
      resolveMicrogame(isCorrect);
    });

    lane.appendChild(btn);
    lanesWrap.appendChild(lane);

    laneEntries.push({
      lane,
      btn,
      phase: i * 2.1 + Math.random() * 1.2,
      speed: 2.2 + i * 0.45,
    });
  }

  dom.microgameBoard.append(header, lanesWrap);

  appState.mg = {
    question: q,
    lanes: laneEntries,
    failTip: q.tip,
  };
  appState.mgNodes = {
    puangImg: puang.img,
    puangFallback: puang.fallback,
  };
}

// 2번: 엘리베이터 탑승 (하단 버튼 탭)
function setupGame2() {
  setActionButtonMode('tap', '탑승');

  const header = document.createElement('div');
  header.className = 'mg-header';
  const keyword = document.createElement('div');
  keyword.className = 'mg-keyword';
  keyword.textContent = '엘리베이터';
  header.append(keyword, createActionChip('열릴 때 탭'));

  const arena = document.createElement('div');
  arena.className = 'mg-arena';

  const elevator = document.createElement('div');
  elevator.className = 'g2-elevator';

  const chip = document.createElement('div');
  chip.className = 'g2-status-chip';
  chip.textContent = '닫힘';

  const puang = createPuangElement('g2-interior', PUANG_STATE_MAP.game2, '푸앙');
  const doorLeft = document.createElement('div');
  doorLeft.className = 'g2-door g2-door-left';
  const doorRight = document.createElement('div');
  doorRight.className = 'g2-door g2-door-right';

  elevator.append(chip, puang.wrap, doorLeft, doorRight);
  arena.appendChild(elevator);
  dom.microgameBoard.append(header, arena);

  appState.mg = {
    openStart: 0.24,
    openEnd: 0.76,
    failTip: '💡 엘리베이터는 문이 초록색으로 열린 동안에 탭해야 탑승합니다!',
  };
  appState.mgNodes = {
    elevator,
    chip,
    doorLeft,
    doorRight,
    puangImg: puang.img,
    puangFallback: puang.fallback,
  };
}

// 3번: 국그릇 (하단 버튼 홀드, 창 끝나는 시점에만 판정)
function setupGame3() {
  setActionButtonMode('hold', '식판 잡기');

  const header = document.createElement('div');
  header.className = 'mg-header';
  const keyword = document.createElement('div');
  keyword.className = 'mg-keyword';
  keyword.textContent = '국그릇';
  header.append(keyword, createActionChip('누르고 유지', true));

  const arena = document.createElement('div');
  arena.className = 'mg-arena g3-wrap';

  const puang = createPuangElement('g3-hero-puang', PUANG_STATE_MAP.game3, '푸앙');

  const trayStage = document.createElement('div');
  trayStage.className = 'g3-tray-stage';

  const tray = document.createElement('div');
  tray.className = 'g3-tray';

  const safeZone = document.createElement('div');
  safeZone.className = 'g3-safe-zone';
  safeZone.textContent = '중앙';

  const bowl = document.createElement('div');
  bowl.className = 'g3-bowl';

  tray.append(safeZone, bowl);
  trayStage.appendChild(tray);
  arena.append(puang.wrap, trayStage);
  dom.microgameBoard.append(header, arena);

  const tiltDir = Math.random() < 0.5 ? 1 : -1;
  appState.mg = {
    tiltDir,
    bowlPos: tiltDir * 0.48,
    safeRadius: 0.32,
    failTip: '💡 국그릇은 시간이 끝나는 순간까지 버튼을 눌러 중앙 구간에 유지해야 합니다!',
  };
  appState.mgNodes = {
    tray,
    bowl,
    puangImg: puang.img,
    puangFallback: puang.fallback,
  };
}

// 4번: 오르막 / 평지 (하단 버튼 탭)
function setupGame4() {
  setActionButtonMode('tap', '도착');

  const isUphill = Math.random() < 0.55;
  const route = isUphill ? pickRandom(GAME4_UPHILL_ROUTES) : pickRandom(GAME4_SAME_ZONE_ROUTES);
  const goalStart = isUphill ? 0.66 : 0.54;
  const goalEnd = isUphill ? 0.84 : 0.86;

  const header = document.createElement('div');
  header.className = 'mg-header';
  const keyword = document.createElement('div');
  keyword.className = 'mg-keyword';
  keyword.textContent = route;
  header.append(keyword, createActionChip('문 앞 탭'));

  const arena = document.createElement('div');
  arena.className = 'mg-arena';

  const wrap = document.createElement('div');
  wrap.className = 'g4-track-wrap';

  if (isUphill) {
    const stairs = document.createElement('div');
    stairs.className = 'g4-path-stairs';
    const steps = 6;
    for (let i = 0; i < steps; i += 1) {
      const step = document.createElement('div');
      step.className = 'g4-step';
      step.style.left = `${(i / steps) * 100}%`;
      step.style.width = `${100 / steps + 1}%`;
      step.style.height = `${18 + i * 14}px`;
      stairs.appendChild(step);
    }
    wrap.appendChild(stairs);
  } else {
    const flat = document.createElement('div');
    flat.className = 'g4-path-flat';
    wrap.appendChild(flat);
  }

  const targetZone = document.createElement('div');
  targetZone.className = 'g4-target-zone';
  targetZone.style.left = `${goalStart * 100}%`;
  targetZone.style.width = `${(goalEnd - goalStart) * 100}%`;
  targetZone.style.bottom = isUphill ? '64px' : '18px';
  targetZone.textContent = '문';

  const runner = createPuangElement('g4-runner', PUANG_STATE_MAP.game4, '달리는 푸앙');
  wrap.append(targetZone, runner.wrap);
  arena.appendChild(wrap);
  dom.microgameBoard.append(header, arena);

  appState.mg = {
    isUphill,
    goalStart,
    goalEnd,
    failTip: '💡 100번대↔300번대 계단 이동은 문 앞 도착 구간이 더 짧으니 집중해서 탭하세요!',
  };
  appState.mgNodes = {
    wrap,
    runner: runner.wrap,
    puangImg: runner.img,
    puangFallback: runner.fallback,
  };
}

// 5번: 우산 (하단 버튼 홀드 - 엄격 경계 판정)
function setupGame5() {
  setActionButtonMode('hold', '우산 펼치기');

  const header = document.createElement('div');
  header.className = 'mg-header';
  const keyword = document.createElement('div');
  keyword.className = 'mg-keyword';
  keyword.textContent = '소나기';
  header.append(keyword, createActionChip('비 구간 홀드', true));

  const arena = document.createElement('div');
  arena.className = 'mg-arena';

  const road = document.createElement('div');
  road.className = 'g5-road';

  const rainStart = 0.30;
  const rainEnd = 0.72;

  const rainZone = document.createElement('div');
  rainZone.className = 'g5-rain-zone';
  rainZone.style.left = `${rainStart * 100}%`;
  rainZone.style.width = `${(rainEnd - rainStart) * 100}%`;

  const cloud = document.createElement('div');
  cloud.className = 'g5-cloud';
  cloud.textContent = '비 구간';
  rainZone.appendChild(cloud);

  const slope = document.createElement('div');
  slope.className = 'g5-slope';

  const walker = createPuangElement('g5-walker', PUANG_STATE_MAP.game5, '푸앙');
  const umbrella = document.createElement('div');
  umbrella.className = 'g5-umbrella';
  umbrella.hidden = true;
  walker.wrap.appendChild(umbrella);

  road.append(rainZone, slope, walker.wrap);
  arena.appendChild(road);
  dom.microgameBoard.append(header, arena);

  appState.mg = {
    rainStart,
    rainEnd,
    enteredRain: false,
    startedHoldingInRain: false,
    failTip: '💡 우산은 비 구간 진입 후 누르기 시작해 빠져나갈 때까지 누르고 있어야 합니다!',
  };
  appState.mgNodes = {
    road,
    walker: walker.wrap,
    umbrella,
    puangImg: walker.img,
    puangFallback: walker.fallback,
  };
}

// 6번: 출석 도장 (하단 버튼 탭)
function setupGame6() {
  setActionButtonMode('tap', '출석');

  const header = document.createElement('div');
  header.className = 'mg-header';
  const keyword = document.createElement('div');
  keyword.className = 'mg-keyword';
  keyword.textContent = '출석 도장';
  header.append(keyword, createActionChip('겹칠 때 탭'));

  const arena = document.createElement('div');
  arena.className = 'mg-arena g6-wrap';

  const puang = createPuangElement('g6-hero-puang', PUANG_STATE_MAP.game6, '열공 푸앙');

  const targetStart = 0.42;
  const targetEnd = 0.72;

  const track = document.createElement('div');
  track.className = 'g6-track';

  const target = document.createElement('div');
  target.className = 'g6-target';
  target.style.left = `${targetStart * 100}%`;
  target.style.width = `${(targetEnd - targetStart) * 100}%`;
  target.textContent = '출석 칸';

  const stamp = document.createElement('div');
  stamp.className = 'g6-stamp';
  stamp.textContent = '도장';

  track.append(target, stamp);
  arena.append(puang.wrap, track);
  dom.microgameBoard.append(header, arena);

  appState.mg = {
    targetStart,
    targetEnd,
    failTip: '💡 출석 도장이 중앙 초록색 출석 칸과 겹쳤을 때 탭하세요!',
  };
  appState.mgNodes = {
    track,
    stamp,
    puangImg: puang.img,
    puangFallback: puang.fallback,
  };
}

function updateMicrogame(p, dtSec) {
  const id = appState.currentGameId;
  const mg = appState.mg;
  const nodes = appState.mgNodes;
  if (!mg || !nodes) return;

  if (id === 1) {
    const elapsedSec = (performance.now() - appState.microgameStartTime) / 1000;
    for (const item of mg.lanes) {
      const laneW = item.lane.clientWidth || 260;
      const btnW = item.btn.offsetWidth || 88;
      const maxX = Math.max(8, laneW - btnW - 8);
      const ratio = 0.5 + 0.5 * Math.sin(elapsedSec * item.speed + item.phase);
      const x = 4 + ratio * maxX;
      item.btn.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
    }
    return;
  }

  if (id === 2) {
    const isOpen = p >= mg.openStart && p <= mg.openEnd;
    let openAmount = 0;
    if (isOpen) {
      if (p < mg.openStart + 0.06) {
        openAmount = (p - mg.openStart) / 0.06;
      } else if (p > mg.openEnd - 0.06) {
        openAmount = (mg.openEnd - p) / 0.06;
      } else {
        openAmount = 1;
      }
    }
    const shift = Math.max(0, Math.min(1, openAmount)) * 92;
    nodes.doorLeft.style.transform = `translate3d(-${shift.toFixed(1)}%, 0, 0)`;
    nodes.doorRight.style.transform = `translate3d(${shift.toFixed(1)}%, 0, 0)`;
    nodes.elevator.classList.toggle('is-open', isOpen);
    nodes.chip.classList.toggle('is-open', isOpen);
    nodes.chip.textContent = isOpen ? '열림' : '닫힘';
    dom.btnAction.classList.toggle('is-timing-now', isOpen);
    return;
  }

  if (id === 3) {
    const windowSec = appState.windowMs / 1000;
    const slideOutSpeed = 0.95 / windowSec;
    const returnToCenterSpeed = 1.35 / windowSec;

    if (appState.isHolding) {
      const step = returnToCenterSpeed * dtSec;
      if (Math.abs(mg.bowlPos) <= step) {
        mg.bowlPos = 0;
      } else {
        mg.bowlPos -= Math.sign(mg.bowlPos) * step;
      }
      sound.playHoldTick();
    } else {
      mg.bowlPos += mg.tiltDir * slideOutSpeed * dtSec;
    }
    mg.bowlPos = Math.max(-1, Math.min(1, mg.bowlPos));

    const trayAngle = appState.isHolding ? 0 : mg.tiltDir * 9;
    nodes.tray.style.transform = `rotate(${trayAngle}deg)`;

    const trayW = nodes.tray.clientWidth || 260;
    const offsetPx = mg.bowlPos * (trayW * 0.4);
    nodes.bowl.style.transform = `translate3d(${offsetPx.toFixed(1)}px, 0, 0)`;
    const inSafe = Math.abs(mg.bowlPos) <= mg.safeRadius;
    nodes.bowl.classList.toggle('is-danger', !inSafe);
    dom.btnAction.classList.toggle('is-timing-now', inSafe && appState.isHolding);
    return;
  }

  if (id === 4) {
    const wrapW = nodes.wrap.clientWidth || 280;
    const x = p * wrapW;
    const y = mg.isUphill ? -(p * 64) : 0;
    nodes.runner.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    const inGoal = p >= mg.goalStart && p <= mg.goalEnd;
    dom.btnAction.classList.toggle('is-timing-now', inGoal);
    return;
  }

  if (id === 5) {
    if (!mg.enteredRain && p >= mg.rainStart) {
      mg.enteredRain = true;
      if (appState.isHolding) {
        resolveMicrogame(false);
        return;
      }
    }

    if (p >= mg.rainEnd) {
      if (mg.startedHoldingInRain && appState.isHolding) {
        resolveMicrogame(true);
      } else {
        resolveMicrogame(false);
      }
      return;
    }

    const roadW = nodes.road.clientWidth || 280;
    const x = p * roadW;
    const y = p * 22;
    nodes.walker.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;

    const inRain = p >= mg.rainStart && p < mg.rainEnd;
    dom.btnAction.classList.toggle('is-timing-now', inRain);

    const umbrellaVisible = appState.isHolding;
    nodes.umbrella.hidden = !umbrellaVisible;
    setPuangImage(
      nodes.puangImg,
      nodes.puangFallback,
      umbrellaVisible ? PUANG_STATE_MAP.game5_open : PUANG_STATE_MAP.game5,
      '푸앙'
    );
    if (appState.isHolding) {
      sound.playHoldTick();
    }
    return;
  }

  if (id === 6) {
    const trackW = nodes.track.clientWidth || 280;
    const x = p * trackW;
    nodes.stamp.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
    const overlap = p >= mg.targetStart && p <= mg.targetEnd;
    nodes.stamp.classList.toggle('is-overlap', overlap);
    dom.btnAction.classList.toggle('is-timing-now', overlap);
  }
}

function handleActionDown() {
  if (appState.currentView !== 'play' || appState.phase !== 'active') return;
  const id = appState.currentGameId;
  if (id === 1) return; // 1번 게임 중 하단 입력 완전 무반응

  const now = performance.now();
  const p = Math.min(1, Math.max(0, (now - appState.microgameStartTime) / appState.windowMs));

  appState.isHolding = true;
  dom.btnAction.classList.add('is-holding');
  sound.playTap();

  if (id === 2) {
    const ok = p >= appState.mg.openStart && p <= appState.mg.openEnd;
    resolveMicrogame(ok);
  } else if (id === 4) {
    const ok = p >= appState.mg.goalStart && p <= appState.mg.goalEnd;
    resolveMicrogame(ok);
  } else if (id === 5) {
    if (appState.mg.enteredRain && p < appState.mg.rainEnd) {
      appState.mg.startedHoldingInRain = true;
    }
  } else if (id === 6) {
    const ok = p >= appState.mg.targetStart && p <= appState.mg.targetEnd;
    resolveMicrogame(ok);
  }
}

function handleActionUp() {
  const wasHolding = appState.isHolding;
  appState.isHolding = false;
  dom.btnAction.classList.remove('is-holding');

  if (!wasHolding || appState.currentView !== 'play' || appState.phase !== 'active') {
    return;
  }

  if (appState.currentGameId === 5) {
    const now = performance.now();
    const p = Math.min(1, Math.max(0, (now - appState.microgameStartTime) / appState.windowMs));
    if (appState.mg.enteredRain && appState.mg.startedHoldingInRain && p < appState.mg.rainEnd) {
      resolveMicrogame(false);
    }
  }
}

function resolveMicrogame(isSuccess) {
  if (appState.phase !== 'active') return;

  const now = performance.now();
  appState.isHolding = false;
  appState.activePointerId = null;
  appState.activeKey = null;
  dom.btnAction.classList.remove('is-holding', 'is-timing-now');

  let isSpeedUp = false;
  if (isSuccess) {
    appState.stage = Math.min(MAX_STAGE, appState.stage + 1);
    appState.windowMs = Math.max(MIN_WINDOW_MS, appState.windowMs * WINDOW_DECAY);
    isSpeedUp = appState.stage > 0 && appState.stage % 6 === 0;
    if (isSpeedUp) {
      sound.playSpeedUp();
    } else {
      sound.playSuccess();
    }
  } else {
    if (appState.mg?.failTip) {
      appState.lastFailedTip = appState.mg.failTip;
    }
    appState.lives = Math.max(0, appState.lives - 1);
    sound.playFail();
    if (appState.lives <= 0) {
      updateHud(now);
      finishRun('gameover', now);
      return;
    }
  }

  updateHud(now);

  // 200ms 피드백 연출 + 입력 잠금 (60초 전체 타이머는 계속 흐름)
  appState.phase = 'feedback';
  appState.feedbackOutcome = isSuccess;
  appState.feedbackEndAt = now + FEEDBACK_DURATION_MS;

  dom.playStage.classList.remove('feedback-success', 'feedback-fail');
  dom.playStage.classList.add(isSuccess ? 'feedback-success' : 'feedback-fail');
  dom.feedbackOverlay.hidden = false;
  dom.feedbackBadge.className = `feedback-badge ${isSuccess ? 'is-success' : 'is-fail'}`;
  dom.feedbackBadge.textContent = isSuccess ? (isSpeedUp ? '성공! ⚡ SPEED UP!' : '성공!') : '실패!';

  if (appState.mgNodes && appState.mgNodes.puangImg) {
    setPuangImage(
      appState.mgNodes.puangImg,
      appState.mgNodes.puangFallback,
      isSuccess ? PUANG_STATE_MAP.success : PUANG_STATE_MAP.fail,
      isSuccess ? '푸앙 미소' : '푸앙 절규'
    );
  }
}

function gameLoop(now) {
  if (appState.currentView !== 'play') return;

  const dtSec = Math.min(0.05, Math.max(0, (now - appState.lastFrameTime) / 1000));
  appState.lastFrameTime = now;

  // 1) 전체 60초 시계 확인 (200ms 피드백 중에도 계속 흐름)
  const elapsedGlobal = now - appState.runStartTime;
  updateHud(now);
  if (elapsedGlobal >= TOTAL_TIME_MS) {
    finishRun('clear', appState.runStartTime + TOTAL_TIME_MS);
    return;
  }

  // 2) 200ms 피드백 중이면 입력은 무시하고 종료 시각만 대기
  if (appState.phase === 'feedback') {
    if (now >= appState.feedbackEndAt) {
      appState.sequenceIndex = (appState.sequenceIndex + 1) % MICROGAME_SEQUENCE.length;
      startMicrogame(now);
    }
    appState.rafId = requestAnimationFrame(gameLoop);
    return;
  }

  // 3) 활성 마이크로게임 업데이트 및 타임아웃 판정
  if (appState.phase === 'active') {
    const elapsedMg = now - appState.microgameStartTime;
    const p = Math.min(1, Math.max(0, elapsedMg / appState.windowMs));
    dom.stageWindowBar.style.transform = `scaleX(${(1 - p).toFixed(4)})`;

    updateMicrogame(p, dtSec);

    if (appState.phase === 'active' && elapsedMg >= appState.windowMs) {
      if (appState.currentGameId === 3) {
        const insideSafe = Math.abs(appState.mg.bowlPos) <= appState.mg.safeRadius;
        resolveMicrogame(insideSafe);
      } else {
        resolveMicrogame(false);
      }
    }
  }

  if (appState.currentView === 'play') {
    appState.rafId = requestAnimationFrame(gameLoop);
  }
}

async function finishRun(reason, endTime) {
  if (appState.rafId) {
    cancelAnimationFrame(appState.rafId);
    appState.rafId = 0;
  }
  appState.phase = 'idle';
  appState.isHolding = false;
  appState.activePointerId = null;
  appState.activeKey = null;

  const rawElapsed = endTime - appState.runStartTime;
  const survivalMs =
    reason === 'clear'
      ? TOTAL_TIME_MS
      : Math.max(0, Math.min(TOTAL_TIME_MS, Math.round(rawElapsed)));
  const stage = Math.max(0, Math.min(MAX_STAGE, Math.round(appState.stage)));

  if (reason === 'clear') {
    sound.playClear();
  } else {
    sound.playGameOver();
  }

  const bestResult = checkAndUpdatePersonalBest(survivalMs, stage);

  appState.lastRunResult = {
    reason,
    survivalMs,
    stage,
    ...bestResult,
  };

  renderResultScreen();
  showView('result');

  // Firebase pendingSubmit 1회 재시도 및 신기록 제출 시도
  await firebaseService.retryPendingSubmitOnce();
  if (bestResult.isNewBest && isValidDepartmentCode(appState.departmentCode)) {
    await firebaseService.submitScoreIfEligible({
      nickname: appState.nickname,
      departmentCode: appState.departmentCode,
      survivalMs,
      stage,
      isNewBest: true,
    });
  }

  await refreshResultRankComparison();
}

function renderResultScreen() {
  const res = appState.lastRunResult;
  if (!res) return;

  syncProfileUI();

  const isClear = res.reason === 'clear';
  dom.resultStatusPill.textContent = isClear ? '60초 완주!' : '등교 종료';
  dom.resultTitleText.textContent = isClear ? '1교시 세이프!' : '지각 위기!';
  dom.resultNewBestBadge.hidden = !res.isNewBest;

  if (dom.resultHeroCard) {
    dom.resultHeroCard.classList.toggle('is-clear', isClear);
    dom.resultHeroCard.classList.toggle('is-new-best', Boolean(res.isNewBest));
  }

  const resultImgFile = isClear
    ? PUANG_STATE_MAP.clear
    : res.isNewBest
      ? PUANG_STATE_MAP.success
      : PUANG_STATE_MAP.gameover;
  setPuangImage(dom.resultPuangImg, dom.resultPuangFallback, resultImgFile, '결과 푸앙');

  dom.resultSurvivalText.textContent = formatSeconds(res.survivalMs);
  dom.resultStageText.textContent = `${res.stage}단계`;
  dom.resultBestSurvivalText.textContent = formatSeconds(res.bestSurvivalMs);
  dom.resultBestStageText.textContent = `${res.bestStage}단계`;

  if (dom.resultCampusTip) {
    if (appState.lastFailedTip) {
      dom.resultCampusTip.textContent = appState.lastFailedTip;
      dom.resultCampusTip.hidden = false;
    } else {
      dom.resultCampusTip.textContent = '💡 60초 동안 모든 등교 미션을 완벽하게 통과했습니다!';
      dom.resultCampusTip.hidden = false;
    }
  }

  const showDeptPrompt = res.isNewBest && !isValidDepartmentCode(appState.departmentCode);
  dom.resultDeptPrompt.hidden = !showDeptPrompt;
  if (dom.resultMain) {
    dom.resultMain.classList.toggle('has-dept-prompt', showDeptPrompt);
  }
  if (dom.resultDeptInput) {
    dom.resultDeptInput.value = appState.departmentCode || '';
  }

  dom.resultRankInfo.hidden = true;
  dom.resultRankInfo.innerHTML = '';
}

async function refreshResultRankComparison() {
  const res = appState.lastRunResult;
  if (!res || appState.currentView !== 'result') return;

  const comparison = await firebaseService.getResultComparison({
    survivalMs: res.survivalMs,
    departmentCode: appState.departmentCode,
  });

  if (!comparison.configured || appState.currentView !== 'result') {
    dom.resultRankInfo.hidden = true;
    return;
  }

  const lines = [];
  if (comparison.overallRank10DiffMs !== null) {
    const diffSec = (Math.abs(comparison.overallRank10DiffMs) / 1000).toFixed(2);
    if (comparison.overallRank10DiffMs >= 0) {
      lines.push(`전체 10위보다 +${diffSec}초 앞섬`);
    } else {
      lines.push(`전체 10위와 ${diffSec}초 차이`);
    }
  }

  if (comparison.deptStatus.type === 'in_top20') {
    const diffSec = (comparison.deptStatus.diffFromFirstMs / 1000).toFixed(2);
    lines.push(
      comparison.deptStatus.rank === 1
        ? '학과 대항 1위!'
        : `학과 대항 ${comparison.deptStatus.rank}위 (1위 학과와 ${diffSec}초 차이)`
    );
  } else if (comparison.deptStatus.type === 'outside_top20') {
    const diffSec = (comparison.deptStatus.diffFromFirstMs / 1000).toFixed(1);
    lines.push(`20위권 밖 (1위 학과와 ${diffSec}초 차이)`);
  }

  if (lines.length > 0) {
    dom.resultRankInfo.innerHTML = lines.map((line) => `<div>${line}</div>`).join('');
    dom.resultRankInfo.hidden = false;
  } else {
    dom.resultRankInfo.hidden = true;
  }
}

async function handleShareResult() {
  const res = appState.lastRunResult || getPersonalBest();
  const survivalMs = res.survivalMs ?? res.bestSurvivalMs ?? 0;
  const stage = res.stage ?? res.bestStage ?? 0;
  const deptName = getDepartmentName(appState.departmentCode);
  const text = `🏛️ [1교시 전 60초] ${appState.nickname}(${deptName}) 기록: ${formatSeconds(survivalMs)} · ${stage}단계 돌파!`;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({
        title: '1교시 전 60초',
        text,
        url: window.location?.href || '',
      });
      return;
    }
  } catch {
    // 공유 창 닫음 등 무시 후 클립보드 폴백 시도
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      if (dom.btnShareResult) {
        const prev = dom.btnShareResult.textContent;
        dom.btnShareResult.textContent = '복사됨!';
        setTimeout(() => {
          if (dom.btnShareResult) dom.btnShareResult.textContent = prev;
        }, 1200);
      }
    }
  } catch {
    // 클립보드 미지원 환경 무시
  }
}

async function openLeaderboard(fromView) {
  commitNicknameFromInput();
  if (dom.titleDeptInput) {
    commitDepartmentFromInput(dom.titleDeptInput);
  }
  appState.previousViewBeforeLeaderboard = fromView;
  showView('leaderboard');
  await renderLeaderboard();
}

function appendLeaderboardRows(rows, isOverall, myUid) {
  const fragment = document.createDocumentFragment();
  const myNormalizedDept = normalizeDepartmentInput(appState.departmentCode);

  rows.forEach((row, index) => {
    const li = document.createElement('li');
    const isMine =
      (myUid && row.uid === myUid) ||
      (!isOverall && myNormalizedDept && row.departmentCode === myNormalizedDept.code) ||
      (isOverall && row.nickname === appState.nickname);

    li.className = `lb-row ${isMine ? 'is-mine' : ''}`;

    const rank = document.createElement('span');
    rank.className = 'lb-rank';
    rank.textContent = String(index + 1);

    const identity = document.createElement('div');
    identity.className = 'lb-identity';
    const nick = document.createElement('span');
    nick.className = 'lb-nick';
    nick.textContent = row.nickname || '-';
    const dept = document.createElement('span');
    dept.className = 'lb-dept';
    dept.textContent = getDepartmentName(row.departmentCode, row.departmentName);
    identity.append(nick, dept);

    const metrics = document.createElement('div');
    metrics.className = 'lb-metrics';
    const time = document.createElement('span');
    time.className = 'lb-time';
    time.textContent = formatSeconds(row.survivalMs);
    const stage = document.createElement('span');
    stage.className = 'lb-stage';
    stage.textContent = `${row.stage}단계`;
    metrics.append(time, stage);

    li.append(rank, identity, metrics);
    fragment.appendChild(li);
  });

  dom.leaderboardList.appendChild(fragment);
}

async function renderLeaderboard() {
  const best = getPersonalBest();
  const myDeptName = getDepartmentName(appState.departmentCode);
  dom.leaderboardMyCard.textContent = `내 기록 · ${appState.nickname} · ${myDeptName} · ${formatSeconds(best.bestSurvivalMs)} (${best.bestStage}단계)`;

  const isOverall = appState.leaderboardTab === 'overall';
  dom.tabOverall.classList.toggle('is-active', isOverall);
  dom.tabOverall.setAttribute('aria-selected', isOverall ? 'true' : 'false');
  dom.tabDepartment.classList.toggle('is-active', !isOverall);
  dom.tabDepartment.setAttribute('aria-selected', !isOverall ? 'true' : 'false');

  const data = await firebaseService.getLeaderboardViewData();
  dom.leaderboardList.innerHTML = '';

  if (!data.configured) {
    dom.leaderboardStatus.hidden = false;
    dom.leaderboardStatus.textContent =
      '현재 로컬 미리보기 모드입니다. Firebase 연동 시 전체 실시간 순위가 집계됩니다.';

    const normalizedDept = normalizeDepartmentInput(appState.departmentCode);
    if (!isOverall && !normalizedDept) {
      return;
    }

    appendLeaderboardRows(
      [
        {
          nickname: appState.nickname,
          departmentCode: normalizedDept ? normalizedDept.code : '',
          departmentName: myDeptName,
          survivalMs: best.bestSurvivalMs,
          stage: best.bestStage,
        },
      ],
      isOverall,
      null
    );
    return;
  }

  if (data.error) {
    dom.leaderboardStatus.hidden = false;
    dom.leaderboardStatus.textContent = '순위를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.';
  } else {
    dom.leaderboardStatus.hidden = true;
  }

  const rows = isOverall ? data.overallTop20 : data.deptTop20;
  if (rows.length === 0) {
    dom.leaderboardStatus.hidden = false;
    dom.leaderboardStatus.textContent = '아직 등록된 기록이 없습니다. 첫 기록을 남겨 보세요!';
    return;
  }

  appendLeaderboardRows(rows, isOverall, data.myUid);
}

async function handleSaveResultDepartment() {
  if (!dom.resultDeptInput) return;
  const saved = commitDepartmentFromInput(dom.resultDeptInput);
  if (saved && appState.lastRunResult?.isNewBest) {
    dom.resultDeptPrompt.hidden = true;
    if (dom.resultMain) {
      dom.resultMain.classList.remove('has-dept-prompt');
    }
    await firebaseService.submitScoreIfEligible({
      nickname: appState.nickname,
      departmentCode: appState.departmentCode,
      survivalMs: appState.lastRunResult.survivalMs,
      stage: appState.lastRunResult.stage,
      isNewBest: true,
    });
    await refreshResultRankComparison();
  }
}

function bindEvents() {
  for (const btn of dom.muteButtons) {
    btn.addEventListener('click', () => {
      sound.toggleMute();
      syncMuteButtonsUI();
    });
  }

  if (dom.titleNicknameInput) {
    dom.titleNicknameInput.addEventListener('input', (e) => {
      const candidate = sanitizeNickname(e.target.value);
      if (candidate) {
        const res = setSavedNickname(candidate);
        appState.nickname = res.nickname;
        syncProfileUI();
      }
    });
    dom.titleNicknameInput.addEventListener('change', () => {
      commitNicknameFromInput();
    });
    dom.titleNicknameInput.addEventListener('blur', () => {
      commitNicknameFromInput();
    });
  }

  if (dom.btnRandomNickname) {
    dom.btnRandomNickname.addEventListener('click', () => {
      sound.playTap();
      appState.nickname = generateRandomNickname();
      if (dom.titleNicknameInput) {
        dom.titleNicknameInput.value = appState.nickname;
      }
      syncProfileUI();
    });
  }

  if (dom.titleDeptInput) {
    dom.titleDeptInput.addEventListener('input', (e) => {
      const normalized = normalizeDepartmentInput(e.target.value);
      if (normalized) {
        appState.departmentCode = normalized.name;
        setSavedDepartmentCode(normalized.name);
        syncProfileUI();
      } else if (e.target.value.trim() === '') {
        appState.departmentCode = null;
        setSavedDepartmentCode(null);
        syncProfileUI();
      }
    });
    dom.titleDeptInput.addEventListener('change', () => {
      commitDepartmentFromInput(dom.titleDeptInput);
    });
    dom.titleDeptInput.addEventListener('blur', () => {
      commitDepartmentFromInput(dom.titleDeptInput);
    });
  }

  if (dom.resultDeptInput) {
    dom.resultDeptInput.addEventListener('change', () => {
      handleSaveResultDepartment();
    });
    dom.resultDeptInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSaveResultDepartment();
      }
    });
  }

  if (dom.btnSaveResultDept) {
    dom.btnSaveResultDept.addEventListener('click', () => {
      sound.playTap();
      handleSaveResultDepartment();
    });
  }

  dom.btnStart.addEventListener('click', () => {
    startRun();
  });

  dom.btnRetry.addEventListener('click', () => {
    startRun();
  });

  dom.btnGoTitle.addEventListener('click', () => {
    showView('title');
    refreshTitleScreen();
  });

  dom.btnOpenLbTitle.addEventListener('click', () => {
    openLeaderboard('title');
  });

  dom.btnOpenLbResult.addEventListener('click', () => {
    openLeaderboard('result');
  });

  if (dom.btnShareResult) {
    dom.btnShareResult.addEventListener('click', () => {
      sound.playTap();
      handleShareResult();
    });
  }

  dom.btnCloseLeaderboard.addEventListener('click', () => {
    const target = appState.previousViewBeforeLeaderboard || 'title';
    showView(target);
    if (target === 'title') {
      refreshTitleScreen();
    }
  });

  dom.tabOverall.addEventListener('click', () => {
    appState.leaderboardTab = 'overall';
    renderLeaderboard();
  });

  dom.tabDepartment.addEventListener('click', () => {
    appState.leaderboardTab = 'department';
    renderLeaderboard();
  });

  // 하단 단일 버튼 터치/마우스 입력
  dom.btnAction.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (appState.currentView !== 'play' || appState.phase !== 'active' || appState.currentGameId === 1) {
      return;
    }
    appState.activePointerId = e.pointerId;
    try {
      dom.btnAction.setPointerCapture(e.pointerId);
    } catch {
      // 일부 환경 무시
    }
    handleActionDown();
  });

  const onPointerRelease = (e) => {
    if (appState.activePointerId !== null && e.pointerId !== appState.activePointerId) return;
    appState.activePointerId = null;
    handleActionUp();
  };
  dom.btnAction.addEventListener('pointerup', onPointerRelease);
  dom.btnAction.addEventListener('pointercancel', onPointerRelease);

  // PC 키보드 입력 (Space / Enter / ArrowUp / ArrowDown)
  const ACTION_KEYS = new Set(['Space', 'Enter', 'ArrowUp', 'ArrowDown']);
  window.addEventListener('keydown', (e) => {
    if (appState.currentView !== 'play') return;
    if (!ACTION_KEYS.has(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (appState.phase !== 'active' || appState.currentGameId === 1) return;
    appState.activeKey = e.code;
    handleActionDown();
  });

  window.addEventListener('keyup', (e) => {
    if (appState.currentView !== 'play') return;
    if (!ACTION_KEYS.has(e.code)) return;
    if (e.code !== appState.activeKey) return;
    appState.activeKey = null;
    handleActionUp();
  });

  window.addEventListener('blur', () => {
    appState.activePointerId = null;
    appState.activeKey = null;
    if (appState.isHolding) {
      handleActionUp();
    }
  });
}

function init() {
  syncMuteButtonsUI();
  preloadPuangAssets();
  bindEvents();
  showView('title');
  refreshTitleScreen();
}

init();
