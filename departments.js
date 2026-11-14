/**
 * 중앙대학교 학과 목록 데이터 (교체용 분리 모듈)
 *
 * 제작자가 공식 학과 목록을 확보한 뒤 아래 `DEPARTMENTS` 배열을 그대로 교체하면 됩니다.
 * - code: 영문 소문자, 숫자, 밑줄(_) 조합 2~32자 (Firestore Security Rules 기준)
 * - name: 화면에 표시할 공식 학과명
 * - campus: "seoul" 또는 "anseong"
 */

export const DEPARTMENTS = [
  // TODO: 공식 학과 목록 확정 후 아래 플레이스홀더 항목을 교체하세요.
  { code: 'sample_software', name: '[샘플] 소프트웨어학부', campus: 'seoul' },
  { code: 'sample_ai_sec', name: '[샘플] AI학과', campus: 'seoul' },
  { code: 'sample_law', name: '[샘플] 법학부(예시)', campus: 'seoul' },
  { code: 'sample_business', name: '[샘플] 경영학부', campus: 'seoul' },
  { code: 'sample_media', name: '[샘플] 미디어커뮤니케이션학부', campus: 'seoul' },
  { code: 'sample_art_design', name: '[샘플] 디자인학부', campus: 'anseong' },
  { code: 'sample_sports', name: '[샘플] 스포츠과학부', campus: 'anseong' },
];

const DEPARTMENT_MAP = new Map(DEPARTMENTS.map((dept) => [dept.code, dept]));

/**
 * 학과 코드로 학과 정보를 조회합니다.
 * @param {string | null | undefined} code
 * @returns {{ code: string, name: string, campus: "seoul" | "anseong" } | null}
 */
export function getDepartmentByCode(code) {
  if (typeof code !== 'string') return null;
  return DEPARTMENT_MAP.get(code) ?? null;
}

/**
 * 학과 코드로 표시용 학과명을 반환합니다.
 * @param {string | null | undefined} code
 * @returns {string}
 */
export function getDepartmentName(code) {
  const dept = getDepartmentByCode(code);
  return dept ? dept.name : '학과 미선택';
}

/**
 * 목록에 존재하는 유효한 학과 코드인지 확인합니다.
 * @param {string | null | undefined} code
 * @returns {boolean}
 */
export function isValidDepartmentCode(code) {
  return getDepartmentByCode(code) !== null;
}
