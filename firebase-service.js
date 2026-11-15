/**
 * Firebase 연동 인터페이스 (자유 텍스트 학과 입력 지원 재설계 버전)
 *
 * [재설계된 Firestore 데이터 구조]
 * 1) 개인 최고 기록 컬렉션: `scores/{uid}`
 *    {
 *      nickname: string,        // 2~24자 (사용자 입력 또는 자동 생성 별칭)
 *      departmentCode: string,  // 2~32자 정규화 학과 키 (공백 제거·소문자화, 예: "소프트웨어학부")
 *      departmentName: string,  // 2~24자 화면 표시용 학과명 (예: "소프트웨어학부")
 *      survivalMs: number,      // 0 ~ 60000 정수
 *      stage: number,           // 0 ~ 150 정수
 *      mode: "standard",
 *      version: "v1",
 *      updatedAt: Timestamp
 *    }
 *
 * 2) 학과별 최고 기록 컬렉션: `departmentBest/{departmentCode}`
 *    - 문서 ID(`departmentCode`)는 자유 입력 학과명에서 모든 공백을 제거하고 정규화한 키를 사용하여,
 *      "소프트웨어 학부"와 "소프트웨어학부"가 동일한 학과 문서로 집계되도록 보장합니다.
 *    {
 *      departmentCode: string,  // 문서 ID와 동일 (2~32자, /^[가-힣a-z0-9_-]{2,32}$/)
 *      departmentName: string,  // 표시용 학과명 (2~24자)
 *      survivalMs: number,
 *      stage: number,
 *      nickname: string,
 *      uid: string,
 *      mode: "standard",
 *      version: "v1",
 *      updatedAt: Timestamp
 *    }
 *
 * [권장 Firestore Security Rules (2단계 적용용)]
 * ```
 * rules_version = '2';
 * service cloud.firestore {
 *   match /databases/{database}/documents {
 *     function isValidRecord(data) {
 *       return request.auth != null
 *         && data.mode == 'standard'
 *         && data.version == 'v1'
 *         && data.survivalMs is int && data.survivalMs >= 0 && data.survivalMs <= 60000
 *         && data.stage is int && data.stage >= 0 && data.stage <= 150
 *         && data.nickname is string && data.nickname.size() >= 2 && data.nickname.size() <= 24
 *         && data.departmentCode is string && data.departmentCode.matches('^[가-힣a-z0-9_-]{2,32}$')
 *         && data.departmentName is string && data.departmentName.size() >= 2 && data.departmentName.size() <= 24;
 *     }
 *     function isBetterThan(newData, oldData) {
 *       return newData.survivalMs > oldData.survivalMs
 *         || (newData.survivalMs == oldData.survivalMs && newData.stage > oldData.stage);
 *     }
 *     match /scores/{uid} {
 *       allow read: if request.query.limit <= 20;
 *       allow create: if request.auth.uid == uid && isValidRecord(request.resource.data);
 *       allow update: if request.auth.uid == uid && isValidRecord(request.resource.data)
 *                     && isBetterThan(request.resource.data, resource.data);
 *       allow delete: if false;
 *     }
 *     match /departmentBest/{deptCode} {
 *       allow read: if true;
 *       allow create: if isValidRecord(request.resource.data)
 *                     && request.resource.data.departmentCode == deptCode
 *                     && request.resource.data.uid == request.auth.uid;
 *       allow update: if isValidRecord(request.resource.data)
 *                     && request.resource.data.departmentCode == deptCode
 *                     && request.resource.data.uid == request.auth.uid
 *                     && isBetterThan(request.resource.data, resource.data);
 *       allow delete: if false;
 *     }
 *   }
 * }
 * ```
 */

import { getDepartmentName, normalizeDepartmentInput } from './departments.js';
import { getPendingSubmit, setPendingSubmit } from './storage.js';

/** 2단계 연동 시 Firebase 웹 콘솔의 공개 설정 객체로 교체 */
export const FIREBASE_CONFIG = null;

export const GAME_MODE = 'standard';
export const GAME_VERSION = 'v1';
const CACHE_TTL_MS = 60_000;
const QUERY_LIMIT = 20;

const DEPT_CODE_REGEX = /^[가-힣a-z0-9_-]{2,32}$/;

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

class FirebaseService {
  constructor() {
    this.uid = null;
    this._cache = {
      overallTop20: { data: null, fetchedAt: 0 },
      deptTop20: { data: null, fetchedAt: 0 },
      deptSingle: new Map(), // deptCode -> { data, fetchedAt }
    };
    this._adapter = null;
  }

  /**
   * 2단계에서 실제 Firebase 어댑터를 주입할 때 사용합니다.
   */
  registerAdapter(adapter) {
    this._adapter = adapter;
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

  invalidateCache() {
    this._cache.overallTop20 = { data: null, fetchedAt: 0 };
    this._cache.deptTop20 = { data: null, fetchedAt: 0 };
    this._cache.deptSingle.clear();
  }

  _isFresh(entry) {
    return Boolean(entry && entry.data !== null && Date.now() - entry.fetchedAt < CACHE_TTL_MS);
  }

  async _ensureAuth() {
    if (!this.isConfigured()) return null;
    if (this._adapter && typeof this._adapter.ensureAnonymousAuth === 'function') {
      this.uid = await this._adapter.ensureAnonymousAuth();
      return this.uid;
    }
    return null;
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
      let rows = [];
      if (this._adapter && typeof this._adapter.fetchOverallTop20 === 'function') {
        rows = await this._adapter.fetchOverallTop20({
          mode: GAME_MODE,
          version: GAME_VERSION,
          limitCount: QUERY_LIMIT,
        });
      }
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
      let rows = [];
      if (this._adapter && typeof this._adapter.fetchDepartmentTop20 === 'function') {
        rows = await this._adapter.fetchDepartmentTop20({
          mode: GAME_MODE,
          version: GAME_VERSION,
          limitCount: QUERY_LIMIT,
        });
      }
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
      let doc = null;
      if (this._adapter && typeof this._adapter.fetchDepartmentBest === 'function') {
        doc = await this._adapter.fetchDepartmentBest(deptCode);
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

    if (!this.isConfigured()) {
      setPendingSubmit(payload);
      return { submitted: false, reason: 'not_configured' };
    }

    try {
      const uid = await this._ensureAuth();
      if (!uid || !this._adapter || typeof this._adapter.writeScoreAndDepartmentBest !== 'function') {
        setPendingSubmit(payload);
        return { submitted: false, reason: 'auth_unavailable' };
      }
      await this._adapter.writeScoreAndDepartmentBest(uid, payload);
      setPendingSubmit(null);
      this.invalidateCache();
      return { submitted: true };
    } catch {
      setPendingSubmit(payload);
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
