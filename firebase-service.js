/**
 * Firebase 연동 모듈 (Anonymous Auth + Cloud Firestore 실제 SDK 연동 완비)
 *
 * [연동 방법 요약]
 * 아래 `FIREBASE_CONFIG` 상수에 Firebase 콘솔에서 발급받은 웹 앱 설정 객체를 붙여넣으면
 * 별도 코드 수정 없이 즉시 익명 인증, 개인/학과 최고 기록 저장, 상위 20위 리더보드 조회가 활성화됩니다.
 * (FIREBASE_CONFIG가 null이면 에러 없이 100% 로컬 모드로 동작합니다.)
 */

import { getDepartmentName, normalizeDepartmentInput } from './departments.js';
import { getPendingSubmit, setPendingSubmit } from './storage.js';

/**
 * TODO: Firebase 콘솔 > 프로젝트 설정 > 내 앱(웹)에서 복사한 firebaseConfig 객체를 아래에 붙여넣으세요.
 * 예시:
 * export const FIREBASE_CONFIG = {
 *   apiKey: "AIzaSy...",
 *   authDomain: "your-project.firebaseapp.com",
 *   projectId: "your-project",
 *   storageBucket: "your-project.appspot.com",
 *   messagingSenderId: "1234567890",
 *   appId: "1:1234567890:web:abcdef..."
 * };
 */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyB9QTucHEBG68bP4OLsxc0HcVhiavx4PNo',
  authDomain: 'cau-game.firebaseapp.com',
  projectId: 'cau-game',
  storageBucket: 'cau-game.firebasestorage.app',
  messagingSenderId: '122075545228',
  appId: '1:122075545228:web:6afeacc8fb6e92264785a9',
};

export const GAME_MODE = 'standard';
export const GAME_VERSION = 'v1';
const CACHE_TTL_MS = 60_000;
const QUERY_LIMIT = 20;
const FIREBASE_CDN_BASE = 'https://www.gstatic.com/firebasejs/10.14.1';

const DEPT_CODE_REGEX = /^[가-힣a-z0-9_-]{2,32}$/;

/**
 * 두 기록을 비교해 candidate가 existing보다 더 높은 기록인지 반환합니다.
 * (survivalMs 우선, 같으면 stage 우선)
 */
export function isBetterRecord(candidate, existing) {
  if (!existing) return true;
  const candTime = Number(candidate.survivalMs) || 0;
  const prevTime = Number(existing.survivalMs) || 0;
  if (candTime !== prevTime) return candTime > prevTime;
  const candStage = Number(candidate.stage) || 0;
  const prevStage = Number(existing.stage) || 0;
  return candStage > prevStage;
}

/**
 * SPEC 9.2 정렬 우선순위:
 * 1) survivalMs 내림차순
 * 2) stage 내림차순
 * 3) updatedAt 오름차순 (먼저 달성한 기록 우선)
 */
export function sortRankRecords(records) {
  return [...records].sort((a, b) => {
    if (b.survivalMs !== a.survivalMs) return b.survivalMs - a.survivalMs;
    if (b.stage !== a.stage) return b.stage - a.stage;
    return (a.updatedAt || 0) - (b.updatedAt || 0);
  });
}

/**
 * 재설계된 Firestore Security Rules와 동일한 클라이언트 사전 검증
 */
export function validateScorePayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (!Number.isInteger(payload.survivalMs) || payload.survivalMs < 0 || payload.survivalMs > 60000) {
    return false;
  }
  if (!Number.isInteger(payload.stage) || payload.stage < 0 || payload.stage > 150) {
    return false;
  }
  if (typeof payload.departmentCode !== 'string' || !DEPT_CODE_REGEX.test(payload.departmentCode)) {
    return false;
  }
  if (
    typeof payload.departmentName !== 'string' ||
    payload.departmentName.length < 2 ||
    payload.departmentName.length > 24
  ) {
    return false;
  }
  if (typeof payload.nickname !== 'string' || payload.nickname.length < 2 || payload.nickname.length > 24) {
    return false;
  }
  return true;
}

function normalizeTimestampMillis(val) {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.seconds === 'number') return val.seconds * 1000;
  return 0;
}

/**
 * FIREBASE_CONFIG가 설정되었을 때 공식 Firebase CDN 모듈을 동적으로 불러와 동작하는 기본 어댑터 생성
 */
async function createCdnFirebaseAdapter(config) {
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${FIREBASE_CDN_BASE}/firebase-app.js`),
    import(`${FIREBASE_CDN_BASE}/firebase-auth.js`),
    import(`${FIREBASE_CDN_BASE}/firebase-firestore.js`),
  ]);

  const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(config);
  const auth = authMod.getAuth(app);
  const db = fsMod.getFirestore(app);

  async function ensureAnonymousAuth() {
    if (auth.currentUser) return auth.currentUser.uid;
    const cred = await authMod.signInAnonymously(auth);
    return cred.user.uid;
  }

  async function queryTopCollection(collectionName, limitCount) {
    const colRef = fsMod.collection(db, collectionName);
    let snap;
    try {
      // 복합 색인이 생성되어 있는 경우 정식 복합 쿼리 수행
      const q = fsMod.query(
        colRef,
        fsMod.where('mode', '==', GAME_MODE),
        fsMod.where('version', '==', GAME_VERSION),
        fsMod.orderBy('survivalMs', 'desc'),
        fsMod.orderBy('stage', 'desc'),
        fsMod.orderBy('updatedAt', 'asc'),
        fsMod.limit(limitCount)
      );
      snap = await fsMod.getDocs(q);
    } catch {
      // 복합 색인 생성 전에도 즉시 동작하도록 단일 필드 정렬 폴백 (limit <= 20 준수)
      const fallbackQ = fsMod.query(
        colRef,
        fsMod.orderBy('survivalMs', 'desc'),
        fsMod.limit(limitCount)
      );
      snap = await fsMod.getDocs(fallbackQ);
    }

    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: data.uid || d.id,
        nickname: data.nickname || '-',
        departmentCode: data.departmentCode || d.id,
        departmentName: data.departmentName || data.departmentCode || d.id,
        survivalMs: Number(data.survivalMs) || 0,
        stage: Number(data.stage) || 0,
        updatedAt: normalizeTimestampMillis(data.updatedAt),
      };
    });
  }

  async function fetchDepartmentBest(deptCode) {
    const ref = fsMod.doc(db, 'departmentBest', deptCode);
    const snap = await fsMod.getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      departmentCode: data.departmentCode || deptCode,
      departmentName: data.departmentName || data.departmentCode || deptCode,
      survivalMs: Number(data.survivalMs) || 0,
      stage: Number(data.stage) || 0,
      nickname: data.nickname || '-',
      uid: data.uid || '',
      updatedAt: normalizeTimestampMillis(data.updatedAt),
    };
  }

  async function writeScoreAndDepartmentBest(uid, payload) {
    // 1) 개인 최고 기록(`scores/{uid}`) 조회 후 더 높은 기록일 때만 생성/갱신
    const scoreRef = fsMod.doc(db, 'scores', uid);
    const scoreSnap = await fsMod.getDoc(scoreRef);
    const existingScore = scoreSnap.exists() ? scoreSnap.data() : null;

    if (isBetterRecord(payload, existingScore)) {
      await fsMod.setDoc(scoreRef, {
        nickname: payload.nickname,
        departmentCode: payload.departmentCode,
        departmentName: payload.departmentName,
        survivalMs: payload.survivalMs,
        stage: payload.stage,
        mode: GAME_MODE,
        version: GAME_VERSION,
        updatedAt: fsMod.serverTimestamp(),
      });
    }

    // 2) 학과 최고 기록(`departmentBest/{departmentCode}`) 조회 후 더 높은 기록일 때만 생성/갱신
    const deptRef = fsMod.doc(db, 'departmentBest', payload.departmentCode);
    const deptSnap = await fsMod.getDoc(deptRef);
    const existingDept = deptSnap.exists() ? deptSnap.data() : null;

    if (isBetterRecord(payload, existingDept)) {
      await fsMod.setDoc(deptRef, {
        departmentCode: payload.departmentCode,
        departmentName: payload.departmentName,
        survivalMs: payload.survivalMs,
        stage: payload.stage,
        nickname: payload.nickname,
        uid,
        mode: GAME_MODE,
        version: GAME_VERSION,
        updatedAt: fsMod.serverTimestamp(),
      });
    }
  }

  return {
    ensureAnonymousAuth,
    fetchOverallTop20: ({ limitCount }) => queryTopCollection('scores', limitCount),
    fetchDepartmentTop20: ({ limitCount }) => queryTopCollection('departmentBest', limitCount),
    fetchDepartmentBest,
    writeScoreAndDepartmentBest,
  };
}

class FirebaseService {
  constructor() {
    this.uid = null;
    this._cache = {
      overallTop20: { data: null, fetchedAt: 0 },
      deptTop20: { data: null, fetchedAt: 0 },
      deptSingle: new Map(), // deptCode -> { data, fetchedAt }
    };
    this._adapter = null;
    this._initPromise = null;
  }

  /**
   * 외부에서 커스텀/테스트 어댑터를 주입할 때 사용합니다.
   */
  registerAdapter(adapter) {
    this._adapter = adapter;
    this._initPromise = null;
    this.invalidateCache();
  }

  isConfigured() {
    return Boolean(
      this._adapter ||
        (FIREBASE_CONFIG &&
          typeof FIREBASE_CONFIG === 'object' &&
          FIREBASE_CONFIG.apiKey &&
          FIREBASE_CONFIG.projectId)
    );
  }

  async _getAdapter() {
    if (this._adapter) return this._adapter;
    if (!this.isConfigured()) return null;
    if (!this._initPromise) {
      this._initPromise = createCdnFirebaseAdapter(FIREBASE_CONFIG)
        .then((adapter) => {
          this._adapter = adapter;
          return adapter;
        })
        .catch(() => {
          this._initPromise = null;
          return null;
        });
    }
    return this._initPromise;
  }

  invalidateCache() {
    this._cache.overallTop20 = { data: null, fetchedAt: 0 };
    this._cache.deptTop20 = { data: null, fetchedAt: 0 };
    this._cache.deptSingle.clear();
  }

  _isFresh(entry) {
    return Boolean(entry && entry.data !== null && Date.now() - entry.fetchedAt < CACHE_TTL_MS);
  }

  async _ensureAuth() {
    const adapter = await this._getAdapter();
    if (!adapter || typeof adapter.ensureAnonymousAuth !== 'function') return null;
    this.uid = await adapter.ensureAnonymousAuth();
    return this.uid;
  }

  /**
   * 전체 개인 상위 20위 단발성 조회 (onSnapshot 금지, 60초 메모리 캐시)
   */
  async fetchOverallTop20({ force = false } = {}) {
    if (!this.isConfigured()) {
      return { configured: false, records: [] };
    }
    if (!force && this._isFresh(this._cache.overallTop20)) {
      return { configured: true, records: this._cache.overallTop20.data };
    }

    try {
      const adapter = await this._getAdapter();
      if (!adapter || typeof adapter.fetchOverallTop20 !== 'function') {
        return { configured: false, records: [] };
      }
      const rows = await adapter.fetchOverallTop20({
        mode: GAME_MODE,
        version: GAME_VERSION,
        limitCount: QUERY_LIMIT,
      });
      const sorted = sortRankRecords(rows).slice(0, QUERY_LIMIT);
      this._cache.overallTop20 = { data: sorted, fetchedAt: Date.now() };
      return { configured: true, records: sorted };
    } catch {
      return { configured: true, records: this._cache.overallTop20.data || [], error: true };
    }
  }

  /**
   * 학과 최고 기록 대항 상위 20개 학과 단발성 조회 (60초 메모리 캐시)
   */
  async fetchDepartmentTop20({ force = false } = {}) {
    if (!this.isConfigured()) {
      return { configured: false, records: [] };
    }
    if (!force && this._isFresh(this._cache.deptTop20)) {
      return { configured: true, records: this._cache.deptTop20.data };
    }

    try {
      const adapter = await this._getAdapter();
      if (!adapter || typeof adapter.fetchDepartmentTop20 !== 'function') {
        return { configured: false, records: [] };
      }
      const rows = await adapter.fetchDepartmentTop20({
        mode: GAME_MODE,
        version: GAME_VERSION,
        limitCount: QUERY_LIMIT,
      });
      const sorted = sortRankRecords(rows).slice(0, QUERY_LIMIT);
      this._cache.deptTop20 = { data: sorted, fetchedAt: Date.now() };
      return { configured: true, records: sorted };
    } catch {
      return { configured: true, records: this._cache.deptTop20.data || [], error: true };
    }
  }

  /**
   * 20위권 밖 학과 단건 조회 (`departmentBest/{departmentCode}`)
   */
  async fetchDepartmentBest(rawDepartment) {
    const normalized = normalizeDepartmentInput(rawDepartment);
    if (!this.isConfigured() || !normalized) {
      return null;
    }
    const deptCode = normalized.code;
    const cached = this._cache.deptSingle.get(deptCode);
    if (this._isFresh(cached)) {
      return cached.data;
    }
    try {
      const adapter = await this._getAdapter();
      let doc = null;
      if (adapter && typeof adapter.fetchDepartmentBest === 'function') {
        doc = await adapter.fetchDepartmentBest(deptCode);
      }
      this._cache.deptSingle.set(deptCode, { data: doc, fetchedAt: Date.now() });
      return doc;
    } catch {
      return cached ? cached.data : null;
    }
  }

  /**
   * 타이틀 화면용 학과 대항 1위 학과명 조회 (Firebase 읽기 성공 시에만 반환)
   */
  async getTopDepartmentBanner() {
    const res = await this.fetchDepartmentTop20();
    if (!res.configured || res.error || !res.records.length) {
      return null;
    }
    const top = res.records[0];
    return {
      departmentCode: top.departmentCode,
      departmentName: getDepartmentName(top.departmentCode, top.departmentName),
      survivalMs: top.survivalMs,
      stage: top.stage,
    };
  }

  /**
   * 개인 최고 기록 및 유효 학과 입력 시 제출 시도.
   * 실패하거나 미연동 상태여도 에러를 던지지 않으며, pendingSubmit 정책을 따릅니다.
   */
  async submitScoreIfEligible({ nickname, departmentCode, survivalMs, stage, isNewBest }) {
    const normalizedDept = normalizeDepartmentInput(departmentCode);
    if (!isNewBest || !normalizedDept) {
      return { submitted: false, reason: 'ineligible' };
    }

    const payload = {
      nickname,
      departmentCode: normalizedDept.code,
      departmentName: normalizedDept.name,
      survivalMs: Math.round(survivalMs),
      stage: Math.round(stage),
      mode: GAME_MODE,
      version: GAME_VERSION,
    };

    if (!validateScorePayload(payload)) {
      return { submitted: false, reason: 'invalid_payload' };
    }

    // 네트워크 지연이나 탭 종료에도 유실되지 않도록 제출 전 로컬 대기열에 먼저 기록하고 성공 시 비웁니다.
    setPendingSubmit(payload);

    if (!this.isConfigured()) {
      return { submitted: false, reason: 'not_configured' };
    }

    try {
      const adapter = await this._getAdapter();
      const uid = await this._ensureAuth();
      if (!uid || !adapter || typeof adapter.writeScoreAndDepartmentBest !== 'function') {
        return { submitted: false, reason: 'auth_unavailable' };
      }
      await adapter.writeScoreAndDepartmentBest(uid, payload);
      setPendingSubmit(null);
      this.invalidateCache();
      return { submitted: true };
    } catch {
      return { submitted: false, reason: 'write_failed' };
    }
  }

  /**
   * 결과 화면 진입 시 pendingSubmit이 있으면 1회 재시도합니다.
   */
  async retryPendingSubmitOnce() {
    const pending = getPendingSubmit();
    if (!pending) return { retried: false };
    if (!this.isConfigured()) return { retried: false, pending: true };

    const res = await this.submitScoreIfEligible({
      nickname: pending.nickname,
      departmentCode: pending.departmentName || pending.departmentCode,
      survivalMs: pending.survivalMs,
      stage: pending.stage,
      isNewBest: true,
    });
    return { retried: true, submitted: res.submitted };
  }

  /**
   * 결과 화면 순위 차이 정보 조회 (SPEC 7.3)
   */
  async getResultComparison({ survivalMs, departmentCode }) {
    if (!this.isConfigured()) {
      return { configured: false, overallRank10DiffMs: null, deptStatus: { type: 'none' } };
    }

    const [overallRes, deptRes] = await Promise.all([
      this.fetchOverallTop20(),
      this.fetchDepartmentTop20(),
    ]);

    let overallRank10DiffMs = null;
    if (!overallRes.error && overallRes.records.length >= 10) {
      const tenth = overallRes.records[9];
      overallRank10DiffMs = survivalMs - tenth.survivalMs;
    }

    let deptStatus = { type: 'none' };
    const normalizedDept = normalizeDepartmentInput(departmentCode);
    if (!deptRes.error && normalizedDept && deptRes.records.length > 0) {
      const firstDept = deptRes.records[0];
      const idx = deptRes.records.findIndex((item) => item.departmentCode === normalizedDept.code);
      if (idx !== -1) {
        const myDept = deptRes.records[idx];
        deptStatus = {
          type: 'in_top20',
          rank: idx + 1,
          diffFromFirstMs: Math.max(0, firstDept.survivalMs - myDept.survivalMs),
        };
      } else {
        const myDeptDoc = await this.fetchDepartmentBest(normalizedDept.code);
        if (myDeptDoc) {
          deptStatus = {
            type: 'outside_top20',
            diffFromFirstMs: Math.max(0, firstDept.survivalMs - myDeptDoc.survivalMs),
          };
        }
      }
    }

    return {
      configured: true,
      overallRank10DiffMs,
      deptStatus,
    };
  }

  /**
   * 학과 대항 보기 화면 데이터 조회
   */
  async getLeaderboardViewData() {
    if (!this.isConfigured()) {
      return {
        configured: false,
        overallTop20: [],
        deptTop20: [],
        myUid: this.uid,
      };
    }

    const [overallRes, deptRes] = await Promise.all([
      this.fetchOverallTop20(),
      this.fetchDepartmentTop20(),
    ]);

    if (!overallRes.configured && !deptRes.configured) {
      return {
        configured: false,
        overallTop20: [],
        deptTop20: [],
        myUid: this.uid,
      };
    }

    return {
      configured: true,
      overallTop20: overallRes.records,
      deptTop20: deptRes.records,
      myUid: this.uid,
      error: Boolean(overallRes.error || deptRes.error),
    };
  }
}

export const firebaseService = new FirebaseService();
