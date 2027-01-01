# 변경 이력에 이름이 없는 칸 — 조사

> v1.0 · 2027-01-01 · 리뷰 R-398 의 항목 이름과 값(03-decisions 13-413, 디자인 합의 2027-01-01). 개발 PR 이 `docs/rulebook/06-glossary-changes.md` 로 옮긴다.
> 근거: main `db982d29` 의 코드. 기록을 저장하는 객체 177개의 칸을 이름 표(`core/domain/change-words.ts`)와 대조하고, 예시 데이터의 복사본 DB 에서 일부를 실행해 변경 이력 화면으로 확인했다.

## 1. 항목 이름

| 대상 | 칸 | 항목 이름 | 화면 확인 |
|---|---|---|---|
| 보관 기간 정리(세션 · 로그인 이력 · 변경 이력 등 10종) | `count` | 삭제 건수 | 확인 |
| | `before` | 기준일 | 확인 |
| 로그인 계정 | `devicesRevoked` | 해제된 기기 수 | 확인(펼친 표) |
| | `companyLogin` | 회사 계정 로그인 | |
| 기기 등록 코드 | `expiresAt` | 만료 시각 | |
| 등록 기기 | `revokedAt` | 해제 시각 | |
| 설정 | `passwordMinLength` | 비밀번호 최소 길이 | 확인(펼친 표) |
| | `resealed` | 다시 암호화 | |
| 임직원 | `signedOn` | 서약일 | 확인 |
| | `seatEmailLinked` | 업무 도구 이메일 연결 | |
| 교육 이수 | `done` | 이수 | |
| | `unknown` | 미등록 | |
| 플랜 | `seatSku` | 연동 라이선스 | |
| 계약 | `accrualMonths` | 월간 비용 개월 수 | |
| 소프트웨어 계정 | `linked` | 업무 도구 이메일 연결 | |
| | `provider` | 업무 도구 | |
| 정기 점검 | `reviewer` | 검토자 | |
| 내보내기 묶음 | `generatedAt` | 생성 시각 | |
| 사고 대응 모의훈련 | `assetNo` | 자산번호 | |
| | `reportNote` | 신고 사유 | |
| | `judgeNote` | 판정 메모 | |
| | `checksDone` | 확인한 항목 수 | |
| | `checksTotal` | 전체 항목 수 | |
| | `switched` | 실제 사고로 변경 | |
| | `incidentStatus` | 사고 상태 | |

"보이지 않는 칸" 에 추가할 것은 `periodic_check.reviewerId`(같은 기록의 `reviewer` 가 이름을 표시), `site_work.batchId`, `block.released`(예시 데이터의 시드)다.

`count` · `before` · `done` · `linked` · `provider` 는 다른 대상에서 다른 뜻으로 사용할 수 있으므로 대상별 표(`CHANGE_FIELD_WORDS_BY_ENTITY`)에 추가한다. `provider` 는 같은 기록의 `autoProvider`("자동 반영 출처")와 값이 같다. 할당 기록에서는 `provider` 를 저장하지 않고, 이전 상태와 같아 표시되지 않는 해제 기록에만 남긴다.

## 2. 값

| 칸 | 값 | 화면의 단어 |
|---|---|---|
| `user.reason` · `org.reason` | `PERSON_LEFT` | 퇴사 |
| `user.reason` | `DEFAULT_ACCOUNT` | 기본 계정 차단 |
| `org.reason` | `PERSON_MOVED` | 조직 변경 |
| `person.method` | `MASK` | 마스킹 |
| `incident_drill.incidentStatus` | `NONE` · `SUSPECT_LOST` | 없음 · 분실 의심 |
| `app_setting.messenger` | `NONE` · `SLACK` · `TEAMS` · `GOOGLE_CHAT` | 사용 안 함 · 서비스 이름(외부 연동 화면과 같음) |
| `software_account.autoProvider` | `GOOGLE` · `MICROSOFT` | 서비스 이름(외부 연동 화면과 같음) |

`reason` 은 사람이 입력한 사유도 저장하는 칸이다. 표에 없는 값은 지금처럼 그대로 표시한다. 참 · 거짓은 "예 · 아니요" 다(`docs/rulebook/06-glossary-changes.md` "항목 이름").

## 3. 찾지 못하는 범위

- 펼친 객체(`...data`)로 저장하는 칸은 코드 대조로 찾을 수 없다. 지금의 DB 테스트(`tests/setup/change-log-words.ts`)가 확인한다.
- 변수로 전달하는 값(`org.reason`)도 코드 대조로 찾을 수 없어 직접 확인했다. DB 테스트의 대조에 대문자 코드 값을 추가하면 확인할 수 있다.
