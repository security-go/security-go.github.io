/**
 * 학과 자유 텍스트 입력 정규화 및 검증 모듈 (방안 B: 완전 자유 텍스트 입력)
 *
 * 사용자는 학과명을 자유 텍스트(2~24자, 예: "소프트웨어학부", "경영학부", "AI학과")로 직접 입력합니다.
 * Firebase 저장 시:
 * - departmentName: 화면 표시용 학과명 (앞뒤 공백 제거 및 연속 공백 1칸 정규화, 2~24자)
 * - departmentCode: Firestore `departmentBest/{departmentCode}` 문서 ID용 정규화 키
 *   (모든 공백 제거 + 영문 소문자화 + Firestore 경로 금지 문자 제거, 2~32자)
 *   예: "소프트웨어 학부"와 "소프트웨어학부" 모두 동일한 코드("소프트웨어학부")로 매핑되어 학과 기록 분산을 방지합니다.
 */

const INVALID_KEY_CHARS_REGEX = /[\/\.#\$\[\]\s]+/g;
const VALID_DEPT_CODE_REGEX = /^[가-힣a-z0-9_-]{2,32}$/;

/**
 * 사용자가 입력한 자유 텍스트 학과명을 정제하여 { code, name } 형태로 반환합니다.
 * 유효하지 않은 입력(2자 미만 등)이면 null을 반환합니다.
 * @param {string | null | undefined} rawInput
 * @returns {{ code: string, name: string } | null}
 */
export function normalizeDepartmentInput(rawInput) {
  if (typeof rawInput !== 'string') return null;

  // 표시용 이름: 앞뒤 공백 제거, 연속 공백 단일화
  const cleanedName = rawInput
    .replace(/[\/\.#\$\[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanedName.length < 2 || cleanedName.length > 24) {
    return null;
  }

  // Firestore 문서 ID용 키: 모든 공백 제거 및 소문자화, 특수문자는 밑줄(_)로 치환
  const code = cleanedName
    .toLowerCase()
    .replace(INVALID_KEY_CHARS_REGEX, '')
    .replace(/[^가-힣a-z0-9_-]/g, '_')
    .slice(0, 32);

  if (!VALID_DEPT_CODE_REGEX.test(code)) {
    return null;
  }

  return {
    code,
    name: cleanedName,
  };
}

/**
 * 학과 입력값(또는 저장된 문자열)으로부터 학과 정보를 반환합니다.
 * @param {string | null | undefined} rawOrCode
 * @returns {{ code: string, name: string } | null}
 */
export function getDepartmentByCode(rawOrCode) {
  return normalizeDepartmentInput(rawOrCode);
}

/**
 * 화면에 표시할 학과명을 반환합니다.
 * @param {string | null | undefined} rawOrCode
 * @param {string} [explicitName]
 * @returns {string}
 */
export function getDepartmentName(rawOrCode, explicitName) {
  if (typeof explicitName === 'string' && explicitName.trim().length >= 2) {
    return explicitName.trim();
  }
  const normalized = normalizeDepartmentInput(rawOrCode);
  return normalized ? normalized.name : '학과 미입력';
}

/**
 * 유효한 학과 텍스트(또는 정규화 코드)인지 확인합니다.
 * @param {string | null | undefined} rawOrCode
 * @returns {boolean}
 */
export function isValidDepartmentCode(rawOrCode) {
  return normalizeDepartmentInput(rawOrCode) !== null;
}
