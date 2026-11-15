/**
 * localStorage 개인 기록 및 설정 관리 모듈 (키 접두사: cau60.v1.)
 *
 * SPEC.md 9.1 허용 키 6종만 사용합니다:
 * - bestSurvivalMs
 * - bestStage
 * - muted
 * - nickname
 * - departmentCode
 * - pendingSubmit
 */

import { normalizeDepartmentInput } from './departments.js';

const PREFIX = 'cau60.v1.';

export const STORAGE_KEYS = Object.freeze({
  BEST_SURVIVAL_MS: `${PREFIX}bestSurvivalMs`,
  BEST_STAGE: `${PREFIX}bestStage`,
  MUTED: `${PREFIX}muted`,
  NICKNAME: `${PREFIX}nickname`,
  DEPARTMENT_CODE: `${PREFIX}departmentCode`,
  PENDING_SUBMIT: `${PREFIX}pendingSubmit`,
});

const NICKNAME_TOKENS = ['정문', '후문', '청룡', 'B5', '6층', '310'];

function safeGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(key) {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function parseNonNegativeInt(raw, max) {
  if (raw === null || raw === '') return 0;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(max, Math.floor(num));
}

/**
 * 닉네임 문자열을 정리하고 유효 범위(2~24자)를 검증합니다.
 * @param {string} raw
 * @returns {string | null}
 */
export function sanitizeNickname(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 24) return null;
  return cleaned;
}

/**
 * 고정 단어 목록("정문", "후문", "청룡", "B5", "6층", "310") 조합 + 난수 숫자로
 * 새 랜덤 별칭을 생성하고 저장합니다. (예: "후문6층#184")
 * @returns {string}
 */
export function generateRandomNickname() {
  const firstIdx = Math.floor(Math.random() * NICKNAME_TOKENS.length);
  let secondIdx = Math.floor(Math.random() * NICKNAME_TOKENS.length);
  if (secondIdx === firstIdx) {
    secondIdx = (firstIdx + 1) % NICKNAME_TOKENS.length;
  }
  const num = Math.floor(100 + Math.random() * 900);
  const generated = `${NICKNAME_TOKENS[firstIdx]}${NICKNAME_TOKENS[secondIdx]}#${num}`;
  safeSet(STORAGE_KEYS.NICKNAME, generated);
  syncPendingSubmitProfile({ nickname: generated });
  return generated;
}

/**
 * 저장된 별칭이 있으면 반환하고, 없으면 자동 생성해 영구 유지합니다.
 * @returns {string}
 */
export function getOrCreateNickname() {
  const existing = sanitizeNickname(safeGet(STORAGE_KEYS.NICKNAME) || '');
  if (existing) {
    return existing;
  }
  return generateRandomNickname();
}

/**
 * 사용자가 입력한 별칭(2~24자)을 저장합니다.
 * 유효하지 않으면 기존(또는 자동 생성된) 별칭을 유지합니다.
 * @param {string} rawNickname
 * @returns {{ ok: boolean, nickname: string }}
 */
export function setSavedNickname(rawNickname) {
  const valid = sanitizeNickname(rawNickname);
  if (!valid) {
    return { ok: false, nickname: getOrCreateNickname() };
  }
  safeSet(STORAGE_KEYS.NICKNAME, valid);
  syncPendingSubmitProfile({ nickname: valid });
  return { ok: true, nickname: valid };
}

/**
 * 저장된 개인 최고 기록을 반환합니다.
 * @returns {{ bestSurvivalMs: number, bestStage: number }}
 */
export function getPersonalBest() {
  const bestSurvivalMs = parseNonNegativeInt(safeGet(STORAGE_KEYS.BEST_SURVIVAL_MS), 60000);
  const bestStage = parseNonNegativeInt(safeGet(STORAGE_KEYS.BEST_STAGE), 150);
  return { bestSurvivalMs, bestStage };
}

/**
 * 새 판의 기록이 개인 최고 기록인지 판정합니다.
 * survivalMs가 기존보다 크거나, survivalMs가 같고 stage가 기존보다 클 때 갱신합니다.
 * @param {number} survivalMs
 * @param {number} stage
 * @returns {{ isNewBest: boolean, bestSurvivalMs: number, bestStage: number }}
 */
export function checkAndUpdatePersonalBest(survivalMs, stage) {
  const safeSurvivalMs = Math.max(0, Math.min(60000, Math.round(survivalMs)));
  const safeStage = Math.max(0, Math.min(150, Math.round(stage)));
  const current = getPersonalBest();

  const hasPrevious =
    safeGet(STORAGE_KEYS.BEST_SURVIVAL_MS) !== null ||
    safeGet(STORAGE_KEYS.BEST_STAGE) !== null;

  const isBetter =
    !hasPrevious ||
    safeSurvivalMs > current.bestSurvivalMs ||
    (safeSurvivalMs === current.bestSurvivalMs && safeStage > current.bestStage);

  if (isBetter) {
    safeSet(STORAGE_KEYS.BEST_SURVIVAL_MS, String(safeSurvivalMs));
    safeSet(STORAGE_KEYS.BEST_STAGE, String(safeStage));
    return {
      isNewBest: true,
      bestSurvivalMs: safeSurvivalMs,
      bestStage: safeStage,
    };
  }

  return {
    isNewBest: false,
    bestSurvivalMs: current.bestSurvivalMs,
    bestStage: current.bestStage,
  };
}

/**
 * 음소거 여부를 반환합니다.
 * @returns {boolean}
 */
export function getMuted() {
  return safeGet(STORAGE_KEYS.MUTED) === 'true';
}

/**
 * 음소거 여부를 저장합니다.
 * @param {boolean} muted
 */
export function setMuted(muted) {
  safeSet(STORAGE_KEYS.MUTED, muted ? 'true' : 'false');
}

/**
 * 사용자가 입력해 저장한 학과명을 반환합니다. (유효한 학과 입력이 아니면 null)
 * @returns {string | null}
 */
export function getSavedDepartmentCode() {
  const raw = safeGet(STORAGE_KEYS.DEPARTMENT_CODE);
  const normalized = normalizeDepartmentInput(raw);
  return normalized ? normalized.name : null;
}

/**
 * 사용자가 자유 입력한 학과명을 검증 후 저장하거나 초기화합니다.
 * @param {string | null} rawInput
 * @returns {boolean}
 */
export function setSavedDepartmentCode(rawInput) {
  if (rawInput === null || rawInput === undefined || String(rawInput).trim() === '') {
    safeRemove(STORAGE_KEYS.DEPARTMENT_CODE);
    return true;
  }
  const normalized = normalizeDepartmentInput(rawInput);
  if (!normalized) {
    return false;
  }
  const ok = safeSet(STORAGE_KEYS.DEPARTMENT_CODE, normalized.name);
  syncPendingSubmitProfile({
    departmentCode: normalized.code,
    departmentName: normalized.name,
  });
  return ok;
}

/**
 * 미전송 최고 기록(pendingSubmit)을 조회합니다.
 * @returns {{ nickname: string, departmentCode: string, departmentName: string, survivalMs: number, stage: number, createdAt: number } | null}
 */
export function getPendingSubmit() {
  const raw = safeGet(STORAGE_KEYS.PENDING_SUBMIT);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.nickname === 'string' &&
      typeof parsed.departmentCode === 'string' &&
      Number.isInteger(parsed.survivalMs) &&
      Number.isInteger(parsed.stage)
    ) {
      return {
        ...parsed,
        departmentName: parsed.departmentName || parsed.departmentCode,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 미전송 최고 기록(pendingSubmit)을 저장합니다.
 * @param {{ nickname: string, departmentCode: string, departmentName?: string, survivalMs: number, stage: number, createdAt?: number } | null} payload
 */
export function setPendingSubmit(payload) {
  if (!payload) {
    safeRemove(STORAGE_KEYS.PENDING_SUBMIT);
    return;
  }
  const normalizedDept = normalizeDepartmentInput(payload.departmentName || payload.departmentCode);
  safeSet(
    STORAGE_KEYS.PENDING_SUBMIT,
    JSON.stringify({
      nickname: payload.nickname,
      departmentCode: normalizedDept ? normalizedDept.code : payload.departmentCode,
      departmentName: normalizedDept ? normalizedDept.name : payload.departmentName || payload.departmentCode,
      survivalMs: Math.max(0, Math.min(60000, Math.round(payload.survivalMs))),
      stage: Math.max(0, Math.min(150, Math.round(payload.stage))),
      createdAt: payload.createdAt || Date.now(),
    })
  );
}

/**
 * 사용자가 닉네임이나 학과를 변경했을 때 대기 중인 pendingSubmit이 있으면 함께 최신화합니다.
 */
function syncPendingSubmitProfile({ nickname, departmentCode, departmentName }) {
  const pending = getPendingSubmit();
  if (!pending) return;
  setPendingSubmit({
    ...pending,
    nickname: nickname || pending.nickname,
    departmentCode: departmentCode || pending.departmentCode,
    departmentName: departmentName || pending.departmentName,
  });
}
