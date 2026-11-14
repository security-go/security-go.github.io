/**
 * 푸앙 공식 에셋 매핑 및 안전 로더
 *
 * ./푸앙 기본도안_png/ 폴더 내 확인된 공식 PNG 19종만 사용하며,
 * 이미지 변형(비율 왜곡, 필터, 합성 등) 없이 object-fit: contain 으로 표시합니다.
 * 로드 실패 시에는 꾸밈없는 단순 원형 도형(.puang-fallback-circle)으로 폴백합니다.
 */

export const PUANG_ASSET_DIR = './푸앙 기본도안_png';

/** ./푸앙 기본도안_png/ 폴더 내 실제 파일명 19종 */
export const PUANG_FILES = Object.freeze({
  BASIC: '푸앙_기본형.png',
  READING: '푸앙_독서.png',
  SMILE: '푸앙_미소.png',
  ALL_NIGHT: '푸앙_밤샘.png',
  ANGER: '푸앙_분노.png',
  LOVE: '푸앙_사랑.png',
  SPLASH: '푸앙_어푸앙.png',
  STUDY: '푸앙_열공.png',
  EXERCISE: '푸앙_운동.png',
  WINK: '푸앙_윙크.png',
  CHEER: '푸앙_응원.png',
  OUTFIT_BASIC: '푸앙_의복기본.png',
  OUTFIT_BASEBALL: '푸앙_의복야구점퍼.png',
  OUTFIT_GOWN: '푸앙_의복학위복.png',
  OUTFIT_HOODIE: '푸앙_의복후드티.png',
  SCREAM: '푸앙_절규.png',
  LATE: '푸앙_지각.png',
  FOCUS: '푸앙_집중.png',
  CAUBURGER: '푸앙_카우버거.png',
});

/** 게임 화면 및 마이크로게임 상태별 공식 푸앙 이미지 매핑 */
export const PUANG_STATE_MAP = Object.freeze({
  title: PUANG_FILES.BASIC,
  game1: PUANG_FILES.LATE,
  game2: PUANG_FILES.OUTFIT_BASEBALL,
  game3: PUANG_FILES.CAUBURGER,
  game4: PUANG_FILES.EXERCISE,
  game5: PUANG_FILES.OUTFIT_HOODIE,
  game5_open: PUANG_FILES.WINK,
  game6: PUANG_FILES.STUDY,
  success: PUANG_FILES.SMILE,
  fail: PUANG_FILES.SCREAM,
  clear: PUANG_FILES.CHEER,
  gameover: PUANG_FILES.ALL_NIGHT,
});

/**
 * 폴더명(공백/한글)과 파일명(한글)을 정적 서버에서 안전하게 요청할 수 있도록
 * encodeURI 기반 URL을 생성합니다.
 * @param {string} filename
 * @param {'NFC' | 'NFD'} [form='NFC']
 * @returns {string}
 */
export function buildPuangAssetUrl(filename, form = 'NFC') {
  const normalizedDir = PUANG_ASSET_DIR.normalize(form);
  const normalizedFile = filename.normalize(form);
  return encodeURI(`${normalizedDir}/${normalizedFile}`);
}

/**
 * <img> 요소에 푸앙 에셋을 적용하고, 로드 실패 시 NFD 재시도 후 단순 원 도형으로 폴백합니다.
 * @param {HTMLImageElement | null} imgEl
 * @param {HTMLElement | null} fallbackEl
 * @param {string} filename
 * @param {string} [altText='푸앙']
 */
export function setPuangImage(imgEl, fallbackEl, filename, altText = '푸앙') {
  if (!imgEl) return;

  if (!filename) {
    imgEl.hidden = true;
    imgEl.removeAttribute('src');
    if (fallbackEl) fallbackEl.hidden = false;
    return;
  }

  const targetNfcUrl = buildPuangAssetUrl(filename, 'NFC');
  const targetNfdUrl = buildPuangAssetUrl(filename, 'NFD');

  imgEl.alt = altText;

  if (imgEl.dataset.assetFile === filename && imgEl.dataset.assetStatus === 'failed') {
    imgEl.hidden = true;
    if (fallbackEl) fallbackEl.hidden = false;
    return;
  }

  if (imgEl.dataset.assetFile === filename && imgEl.dataset.assetStatus === 'loaded') {
    imgEl.hidden = false;
    if (fallbackEl) fallbackEl.hidden = true;
    return;
  }

  imgEl.dataset.assetFile = filename;
  imgEl.dataset.retryNfd = '';
  imgEl.dataset.assetStatus = 'loading';
  imgEl.hidden = false;
  if (fallbackEl) fallbackEl.hidden = true;

  imgEl.onload = () => {
    if (imgEl.dataset.assetFile !== filename) return;
    imgEl.dataset.assetStatus = 'loaded';
    imgEl.hidden = false;
    if (fallbackEl) fallbackEl.hidden = true;
  };

  imgEl.onerror = () => {
    if (imgEl.dataset.assetFile !== filename) return;
    if (!imgEl.dataset.retryNfd && targetNfdUrl !== targetNfcUrl) {
      imgEl.dataset.retryNfd = '1';
      imgEl.src = targetNfdUrl;
      return;
    }
    imgEl.dataset.assetStatus = 'failed';
    imgEl.hidden = true;
    if (fallbackEl) fallbackEl.hidden = false;
  };

  imgEl.src = targetNfcUrl;
}

/**
 * 게임에서 주로 사용하는 푸앙 이미지를 백그라운드에서 미리 로드합니다.
 */
export function preloadPuangAssets() {
  const uniqueFiles = new Set(Object.values(PUANG_STATE_MAP));
  for (const file of uniqueFiles) {
    const img = new Image();
    img.onerror = () => {
      const retry = new Image();
      retry.src = buildPuangAssetUrl(file, 'NFD');
    };
    img.src = buildPuangAssetUrl(file, 'NFC');
  }
}
