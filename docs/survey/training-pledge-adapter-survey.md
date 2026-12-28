# 보안 교육 이수 · 서약 자동 수집 어댑터 — 조사

> v0.3 · 2026-12-20 (7절 — [불확실] API 셋 1차 문서 확인) · v0.2 · 2026-12-20 (6절 디자인 합의 · 지적 개설 — 13-290 · R-244) · v0.1 · 2026-12-20 · 기획 후보 P-55 의 첫 걸음(`planning-backlog.md`). 13-284 ⑤ 가 별도로 넘긴 "이수 명단 · 서명 완료를 API 로 받는 어댑터" 를 공개 자료로 조사한다. 코드 · 화면은 바꾸지 않는다.

## 1. 왜

- 13-284(R-238)는 임직원별 보안 서약 · 교육 이수 기록을 앱에 둔다. 입력 길은 **이수 명단 CSV 가져오기**와 **서약서 첨부** 둘이다.
- 2026-12-18 운영자 원칙(사람 손을 줄여 휴먼 에러를 줄임)으로 보면 두 길 모두 운영자가 파일을 받아 올리는 손이 남는다. 연 1회 교육이라도 인원이 많으면 명단 정리 · 누락 확인이 일이 된다.
- 범용 제품 원칙(13-281 ③ · ④)상 교육 플랫폼 · 전자서명 서비스는 설치처마다 다르다. 운영자에게 제품을 묻지 않고, **흔한 제품의 공개 API 를 종류별 어댑터로** 두고 설치처가 설정에서 고르는 꼴(13-278 단말 수집 · 13-280 클라우드 대조와 같은 틀)이 맞는지 본다.

## 2. 무엇을 받아야 하나 (13-284 기록 칸 기준)

| 기록 | 필요한 값 | 사람을 잇는 열쇠 |
|---|---|---|
| 보안 교육 이수 | 과정(올해 보안 교육) · 이수일 · 이수 여부 | 이메일(임직원 원장 `person.email`) |
| 보안 서약 | 서명 완료일 · 서명본 파일(첨부 대신) | 서명자 이메일 |

- 두 종류 모두 **이메일로 사람을 찾는다**. 원장에 없는 이메일은 가져오기와 같이 "오류 줄" 로 보여 준다(13-240 · 13-284 ④ 와 같은 건수 줄).
- 받는 것은 이수일 · 완료일 · 파일뿐이다. 점수 · 응답 내용 · 서명 위치 같은 값은 받지 않는다(13-277 "들어오는 것" 최소화와 같은 방향).

## 3. 흔한 제품의 공개 API (공개 문서 기준)

### 3-1. 교육 플랫폼(LMS)

| 제품 · 방식 | 이수 조회 길 | 인증 | 비고 |
|---|---|---|---|
| Moodle(오픈소스, 자체 설치 많음) | 웹 서비스 함수 `core_completion_get_course_completion_status`(과정 · 사용자별 이수 상태) | 웹 서비스 토큰 | 과정 전체 명단을 한 번에 주는 함수는 없어 사용자마다 부름 [불확실 — 판에 따라 다름, 포럼 · 트래커 자료] |
| iSpring Learn | "Getting a List of Course Completion Statuses" REST | API 자격 | 과정 이수 상태 목록을 한 번에 받음 |
| TalentLMS | v1 `courses/id:{과정}` 이 과정의 `users` 배열(`completed_on` · `completion_percentage`)을 줌 — 과정 하나에 한 번 부름. 사용자 단위는 `getuserstatusincourse` | API 키(최고 관리자만 발급, https 만) | 1차 문서 확인(7절). v2 개발자 문서도 있음 |
| 표준 xAPI(LRS) | LRS 의 statements 조회에서 동사 `completed` · `passed` | LRS 자격(Basic · OAuth) | 제품과 무관하게 xAPI 를 내보내는 LMS 면 하나의 어댑터로 받음 [불확실 — 설치처 LMS 가 LRS 를 두는지에 달림] |
| 국내 위탁 교육(사이버 연수원 등) | 공개 API 를 찾지 못함 | — | 이수 명단 파일(엑셀 · CSV)을 내려 주는 경우가 대부분으로 보임 [불확실] → 13-284 ④ 가져오기가 그대로 맞음 |

### 3-2. 전자서명

| 제품 | 완료 조회 길 | 인증 | 비고 |
|---|---|---|---|
| Docusign eSignature | `GET /accounts/{accountId}/envelopes` 에 `from_date` · `status=completed` 로 기간 안 완료 봉투 목록, 서명본은 envelope documents | OAuth(JWT) | 개발자 블로그 · 커뮤니티에 같은 사용 예. 페이지 넘김 필요 |
| Dropbox Sign | `GET /v3/signature_request/list`(페이지당 최대 100, `account_id=all` 로 팀 전체) — 요청마다 `is_complete`, 서명자마다 `signed_at`. 서명본은 Download Files | API 키(Basic, 비밀번호 빈칸) 또는 OAuth | 1차 문서 확인(7절) |
| 모두싸인(국내) | 문서 리스트 조회(진행 상태별 필터) · 문서 상세 조회 · 웹훅(실패 시 5회 재시도) — 모두싸인 고객 지원 문서로 확인 | API 키 [불확실 — 이메일 + API 키 Basic 은 2차 자료뿐] | API 기능이 포함된 요금제에서만. 응답 칸 · 서명본 다운로드는 API 문서 본문 미확인(7절) |
| 카카오 · 토스 인증서 서명 | 본인 인증 서명 API(주로 웹 서비스가 직접 서명을 받을 때) | 제휴 계약 | 서약 "완료 명단 조회" 용도와 맞지 않음 — 범위 밖 |

## 4. 안 (기획 판단 재료)

| 안 | 무엇 | 좋은 점 | 걸림 |
|---|---|---|---|
| ① 표준 하나 + 제품 둘 | 교육은 **xAPI(LRS) 어댑터 하나**, 서약은 **Docusign 어댑터 하나**를 첫 어댑터로. 나머지는 13-284 가져오기 · 첨부 그대로 | 표준 하나로 여러 LMS 를 덮음. 서명은 가장 흔한 제품부터 | LRS 를 두지 않는 설치처는 효과 없음 |
| ② 제품별 어댑터 여럿 | Moodle · iSpring · TalentLMS · Docusign · 모두싸인 각각 | 설치처가 쓰는 제품이면 바로 붙음 | 어댑터마다 테스트 · 판 관리 부담(1인 운영), 확인 못 한 API 가 많음 |
| ③ 어댑터 없음 | 가져오기 · 첨부만(13-284 그대로) | 추가 개발 없음 | 사람 손이 남음 — 2026-12-18 원칙과 어긋남 |

- 화면 모양은 13-278 · 13-280 에서 정한 **"외부 연동" 줄**(설정의 연동 목록 · 마지막 수집 시각 · 실패만 주황)을 그대로 쓰면 새 화면이 없다 [디자인 확인 필요].
- 수집 주기는 하루 한 번(13-283 도메인 확인과 같은 예약 작업 틀)이면 충분하다. 교육은 연 1회 · 서약은 입사 때라 실시간이 필요 없다.
- 개인정보: 받는 값은 이메일 · 날짜 · 서명본 파일. 서명본은 이미 13-284 첨부로 받는 파일과 같아 새 개인정보 항목이 아니다(`pii-inventory-survey.md` 목록 대조 필요).

## 5. 다음 걸음

- 디자인 스레드와 상의: "외부 연동" 줄 재사용으로 충분한지, 임직원 상세 "보안 교육" 칸에 출처(가져오기 · 자동 수집) 표시가 필요한지.
- 화면이 늘지 않고 13-284 · 13-278 틀 안이면 결정 보드 없이 기획 판단(①)으로 지적 개설. 새 화면이 생기면 결정 보드 필요 — 질문: 첫 어댑터 범위(① · ②).
- ~~[불확실] 표시한 API(Dropbox Sign · 모두싸인 · TalentLMS)는 1차 문서로 다시 확인한 뒤 어댑터 후보에 넣는다.~~ — 7절.

## 6. 디자인 합의 · 결정 (v0.2 · 2026-12-20)

- 외부 연동 두 줄 "보안 교육 이수" · "보안 서약" — 13-278 줄 꼴, 제품 고정 대신 공급자 선택 값(교육 xAPI · 사용 안 함, 서약 Docusign · 사용 안 함). 새 화면 없음.
- 출처는 값의 title 에만, 자동 수집 값은 편집 칸 없는 글자, 변경 이력 수행자 "자동 수집".
- 원장에 없는 이메일은 외부 연동 줄 보조 글(숫자만 주황) → 13-241 모달 표(이메일 가림). 오늘 할 일 원은 두지 않음. 30일 넘으면 매월 로그 점검 줄 건수에.
- 새 화면이 없어 기획 판단으로 03-decisions 13-290 · 지적 R-244 를 열었다.

## 7. [불확실] API 셋 1차 문서 확인 (v0.3 · 2026-12-20)

| 제품 | 확인한 것 | 출처 | 남은 [불확실] |
|---|---|---|---|
| Dropbox Sign | 목록 `GET https://api.hellosign.com/v3/signature_request/list` — `page_size` 1~100, `account_id=all`(팀 전체), `query` 검색. 요청 `is_complete`, 서명자 `signed_at`(유닉스 시각, 서명 전 null). 인증 Basic(API 키 + 빈 비밀번호) 또는 OAuth | 공식 개발자 문서 | 검색 문법(`complete:true` 등)은 별도 안내 페이지 — 미확인. 기간 필터 없이 페이지를 넘겨 `signed_at` 으로 기간을 판정한다 |
| TalentLMS | v1 API 키 방식, `https://{도메인}.talentlms.com/api/v1/…`. `courses/id:{과정}` 의 `users[]` 에 `completed_on` · `completion_percentage` — 보안 교육 과정 하나면 하루 한 번 호출로 명단 전체를 받음 | 공식 API 문서(PDF, market.talentlms.com) · v2 개발자 문서(developers.talentlms.io) | PDF 에 판 · 날짜 표기 없음(예시 데이터 2018). v2 의 과정 명단 함수는 미확인 — 어댑터는 v1 기준으로 쓰고 v2 전환은 개발 때 판단 |
| 모두싸인 | 문서 리스트 조회(진행 상태별 필터) · 문서 상세 조회(상태 · 거절 사유) · 웹훅(POST, 10초 무응답 · 실패 시 최대 5회 재시도, 워크스페이스 소유자만 설정). API 기능 포함 요금제에서만 | 모두싸인 고객 지원 문서(채널톡 도움말) | 인증(이메일 + API 키 Basic)은 2차 자료뿐 · 응답 칸 이름 · 서명본 다운로드 함수는 API 문서 본문(developers.modusign.co.kr)을 열지 못해 미확인 |

**기획 판단(화면 변화 없음).**
- R-244 의 첫 어댑터(교육 xAPI · 서약 Docusign)는 그대로 둔다 — 13-290 범위를 변경하지 않는다.
- 공급자 선택 값에 더할 후보: 서약 **Dropbox Sign**(확인 끝), 교육 **TalentLMS**(확인 끝). 6절 합의대로 공급자 선택 값이 하나 느는 것이라 새 화면은 없다. R-244 가 닫힌 뒤 "공급자 값 추가" 지적 하나로 연다(어댑터마다 테스트 · 판 관리가 느는 1인 운영 부담을 보고 동시에 둘까지).
- **모두싸인**은 인증 · 응답 칸을 1차 문서로 확인한 뒤에만 넣는다. 웹훅이 있어 하루 한 번 조회 대신 웹훅을 받을 수도 있으나, 받는 주소를 밖에 열어야 해 13-277(밖으로 나가는 것 · 들어오는 것) 판단이 따로 필요하다 — 지금은 조회 방식만 후보.

출처(7절)
- Dropbox Sign — List Signature Requests: https://developers.hellosign.com/api/signature-request/list
- TalentLMS API 문서(PDF): https://market.talentlms.com/pages/docs/TalentLMS-API-Documentation.pdf
- TalentLMS Developer Hub(v2): https://developers.talentlms.io/api/update-user/
- 모두싸인 고객 지원 — 웹훅 · 문서 리스트 조회 안내: https://docs.channel.io/modusign_faq/ko/articles/71169628
- 모두싸인 API 2차 자료(인증 방식): https://jentic.com/apis/modusign.co.kr/modusign.md

## 출처

- Docusign 개발자 블로그 — 서명이 필요한 봉투 찾기(common API tasks): https://www.docusign.com/blog/common-api-tasks-search-envelopes-need-to-be-signed
- Docusign 커뮤니티 — 완료 봉투를 한 번에 받기: https://community.docusign.com/esignature-api-63/how-to-obtain-all-completed-envelopes-with-a-single-api-call-4983
- Moodle 개발 문서 — Web service API functions: https://docs.moodle.org/dev/Web_service_API_functions
- iSpring Learn — Getting a List of Course Completion Statuses: https://www.ispringsolutions.com/docs/display/learn/Getting+a+List+of+Course+Completion+Statuses
- TalentLMS User API(2차 목록): https://apis.io/apis/talentlms/talentlms-user-api/
- 모두싸인 고객 지원 — 문서 진행 상황 확인: https://docs.channel.io/modusign_faq/ko/articles/0033905a-%EB%AC%B8%EC%84%9C-%EC%A7%84%ED%96%89-%EC%83%81%ED%99%A9-%ED%99%95%EC%9D%B8
