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

import { isValidDepartmentCode } from './departments.js';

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
 * 고정 단어 목록 조합 + 난수 숫자로 별칭을 생성해 영구 유지합니다.
 * 예: "후문6층#184"
 * @returns {string}
 */
export function getOrCreateNickname() {
  const existing = safeGet(STORAGE_KEYS.NICKNAME);
  if (existing && existing.length >= 2 && existing.length <= 24) {
    return existing;
  }

  const firstIdx = Math.floor(Math.random() * NICKNAME_TOKENS.length);
  let secondIdx = Math.floor(Math.random() * NICKNAME_TOKENS.length);
  if (secondIdx === firstIdx) {
    secondIdx = (firstIdx + 1) % NICKNAME_TOKENS.length;
  }
  const num = Math.floor(100 + Math.random() * 900);
  const generated = `${NICKNAME_TOKENS[firstIdx]}${NICKNAME_TOKENS[secondIdx]}#${num}`;
  safeSet(STORAGE_KEYS.NICKNAME, generated);
  return generated;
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
 * 선택한 학과 코드를 반환합니다. (유효한 학과가 아니면 null)
 * @returns {string | null}
 */
export function getSavedDepartmentCode() {
  const code = safeGet(STORAGE_KEYS.DEPARTMENT_CODE);
  if (code && isValidDepartmentCode(code)) {
    return code;
  }
  return null;
}

/**
 * 선택한 학과 코드를 저장하거나 초기화합니다.
 * @param {string | null} code
 * @returns {boolean}
 */
export function setSavedDepartmentCode(code) {
  if (!code) {
    safeRemove(STORAGE_KEYS.DEPARTMENT_CODE);
    return true;
  }
  if (!isValidDepartmentCode(code)) {
    return false;
  }
  return safeSet(STORAGE_KEYS.DEPARTMENT_CODE, code);
}

/**
 * 미전송 최고 기록(pendingSubmit)을 조회합니다.
 * @returns {{ nickname: string, departmentCode: string, survivalMs: number, stage: number, createdAt: number } | null}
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
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 미전송 최고 기록(pendingSubmit)을 저장합니다.
 * @param {{ nickname: string, departmentCode: string, survivalMs: number, stage: number, createdAt?: number } | null} payload
 */
export function setPendingSubmit(payload) {
  if (!payload) {
    safeRemove(STORAGE_KEYS.PENDING_SUBMIT);
    return;
  }
  safeSet(
    STORAGE_KEYS.PENDING_SUBMIT,
    JSON.stringify({
      nickname: payload.nickname,
      departmentCode: payload.departmentCode,
      survivalMs: Math.max(0, Math.min(60000, Math.round(payload.survivalMs))),
      stage: Math.max(0, Math.min(150, Math.round(payload.stage))),
      createdAt: payload.createdAt || Date.now(),
    })
  );
}
