// 자산번호 양식(02-data-model app_setting.assetNoFormat, 05-questions U6-3). 순수 함수만 둔다 — 화면의 미리보기와
// 서버의 저장 검사 · 발급이 같은 함수를 쓴다(절대 규칙 5 — 외부 라이브러리를 import 하지 않는다).

export const DEFAULT_ASSET_NO_FORMAT = '{분류}-{YYYY}-{seq:4}'

/**
 * CSV 예시 파일의 예시 행 자산번호 머리(03-flows 14 "예시 파일", 05-questions U9-2 (가)). 가져오기는 이 머리로 시작하는
 * 행을 건너뛰므로 **진짜 자산은 이 번호를 가질 수 없다**(02-data-model `asset.assetNo`). 양식은 자리 밖에 영문 · 숫자만
 * 받아 발급 번호가 이 머리로 시작할 수 없다 — 막는 곳은 직접 적는 길(자산 수정 · CSV 신규 행)이다.
 */
export const EXAMPLE_ASSET_NO_PREFIX = '예시-'

export function isExampleAssetNo(v: string | null | undefined): boolean {
  return typeof v === 'string' && v.trim().startsWith(EXAMPLE_ASSET_NO_PREFIX)
}

/** 양식 길이 상한. 자산번호는 목록 · CSV · 라벨에 그대로 나간다. */
export const ASSET_NO_FORMAT_MAX = 40

const SEQ = /\{seq:([1-9])\}/g
/** 자리 밖에 쓸 수 있는 글자 — 영문 · 숫자 · `-` · `_` · `.`. 띄어쓰기와 `/` 는 주소 · 파일 이름에서 깨진다. */
const LITERAL = /^[A-Za-z0-9._-]*$/

/**
 * 양식이 틀렸으면 고칠 방법을 적은 문구, 맞으면 null.
 * - 쓸 수 있는 자리는 `{분류}` · `{YYYY}` · `{seq:N}`(N 1~9) 뿐이다.
 * - **`{seq:N}` 은 정확히 하나** — 없으면 두 번째 등록부터 번호가 겹치고, 둘이면 어느 쪽이 번호인지 모른다.
 */
export function checkAssetNoFormat(format: string): string | null {
  const f = format.trim()
  if (f.length === 0) return '자산번호 양식을 입력하십시오.'
  if (f.length > ASSET_NO_FORMAT_MAX) return `자산번호 양식은 ${ASSET_NO_FORMAT_MAX}자까지입니다.`
  const seqs = [...f.matchAll(SEQ)].length
  if (seqs === 0) return '일련번호 자리 {seq:N}(N 은 자릿수 1~9)을 하나 넣으십시오. 없으면 자산번호가 겹칩니다.'
  if (seqs > 1) return '일련번호 자리 {seq:N} 은 하나만 넣으십시오.'
  const rest = f.replace(SEQ, '').replaceAll('{분류}', '').replaceAll('{YYYY}', '')
  if (/[{}]/.test(rest)) return '쓸 수 있는 자리는 {분류} · {YYYY} · {seq:N} 뿐입니다.'
  if (!LITERAL.test(rest)) return '자리 밖에는 영문 · 숫자 · 하이픈(-) · 밑줄(_) · 마침표(.)만 쓸 수 있습니다.'
  return null
}

/**
 * 양식이 분류 코드로 시작하는지(screens/lifecycle "분류 없이 등록할 때", 13-396 ③ · 리뷰 R-344). 시작하면 분류 없이 등록한 자산의
 * 번호가 `GEN-` 으로 시작한다는 것을 알리고, 아니면 "분류 없음" 만 알린다
 */
export function startsWithClass(format: string): boolean {
  return format.trim().startsWith('{분류}')
}

/** 양식을 채운다. `{YYYY}` 는 한국 달력 연도를 받는다(05-operations 시각 규정). 남은 `{}` 는 부른 쪽이 검사한다. */
export function fillAssetNo(format: string, classCode: string | null, seq: number, year: number): string {
  return format
    .replaceAll('{분류}', classCode ?? 'GEN')
    .replaceAll('{YYYY}', String(year))
    .replace(/\{seq:(\d+)\}/, (_m, w: string) => String(seq).padStart(Number(w), '0'))
}
