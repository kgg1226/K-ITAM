import list from './common-passwords.json'

// 흔한 · 유출된 비밀번호 목록(03-decisions 13-305, 리뷰 R-259) — **만든 파일이다. 손으로 고치지 않는다.**
//
// 출처: 영국 국가사이버보안센터(NCSC)가 2019년 공개한 유출 비밀번호 상위 10만 개(Have I Been Pwned 의 Pwned Passwords 에서 뽑음)를
// SecLists 저장소(MIT 라이선스)가 옮겨 둔 파일 `Passwords/Common-Credentials/100k-most-used-passwords-NCSC.txt`.
// 받은 파일의 SHA-256: c2e5696882c603b76bb67a47ee970897e5a76fc4c3f5547abe3d0ca340c576e0 (99,839줄, 2026-12-22 받음).
//
// 만드는 법: 줄마다 소문자로 바꾸고, **8자 이상만** 남기고(더 짧은 비밀번호는 설정 하한 8자가 먼저 거절한다 — 13-338),
// 겹침을 지우고, 이메일 꼴(`@` 가 든 줄)은 개인정보일 수 있어 뺐고, 원본 도구의 16진 표기 줄(`$hex[…]`)도 비밀번호가 아니라 뺐다. 길이는 JavaScript 문자열 길이(`length`)로 쟀다.
// 사용 조건 · 고지는 docs/design/06-tech-choices.md "흔한 · 유출된 비밀번호 목록" 에 적는다. 라이선스 해석은 법률 검토가 아니다.
//
// 판을 바꾸면 위 해시 · 줄 수 · 아래 건수와 테스트(core/domain/access/password.test.ts)의 건수를 함께 고친다.

/** 목록의 건수 — 심사 때 "내장 목록의 판과 건수" 로 내보인다 */
export const COMMON_PASSWORD_COUNT = 46441

/** 소문자로 바꾼 흔한 · 유출된 비밀번호(8자 이상만). 값은 옆 JSON 파일 — 원본 글자가 날짜 · 숫자 꼴 소스 검사에 걸리지 않게 소스 밖에 둔다 */
export const COMMON_PASSWORDS: readonly string[] = list
