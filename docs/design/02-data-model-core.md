# 02 데이터 모델 — 설정 · 이력 · 알림 · 파일

> v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `02-data-model.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

### attachment — 첨부 파일

id, assetId?, contractId?, **fileKey**, filename, size, uploadedBy, at

파일 본체는 `FileStore` 에 둔다 — 지금은 DB(`stored_file`), 나중에 S3. 다운로드는 첨부 행으로 정책(`canReadAttachment`)을 물은 **뒤에** 파일을 읽는다(절대 규칙 7, 03-flows 16). S3 로 옮기면 짧은 만료의 서명 URL 로 변경한다.

단계 8 에서 `s3Key` 를 `fileKey` 로 변경했다 — S3 가 아직 없고 키는 `FileStore` 의 것이다(2026-11-08). 형식(`contentType`)은 두지 않는다. 다운로드는 항상 `application/octet-stream` 이다.

### notification_log — 알림 발송 이력

id, kind, targetId?, channel, **title, body**, **dedupeKey?**, **nextTryAt?**, sentAt?, result, retryCount, **fallback**, **href?**, **resolvedAt?**, createdAt

"만료 30일 전에 통지했음"을 증명하는 기록. 외부 발송 실패도 남긴다.

**본문을 함께 저장한다.** `kind` 와 `targetId` 만 두고 화면에서 다시 조립하면, 알린 **그때의 내용**이 남지 않는다 — 계약이 해지되거나 자산이 폐기된 뒤에는 조립할 거리가 사라진다. 증적은 보낸 문장 그대로여야 한다.

| 컬럼 | 설명 |
|---|---|
| `title` | 한 줄 제목. 알림함 목록에 그대로 나간다 |
| `body` | 본문. 메일로도 이 글이 나간다 |
| `dedupeKey` | 같은 알림을 두 번 만들지 않기 위한 키. `expiry:2026-11-06` 처럼 **작업과 날짜**로 만든다 |
| `nextTryAt` | 다음 발송 시각. 1분 → 5분 → 30분으로 늘린다 |
| `href` | **클릭하면 갈 앱 안 경로**(2026-11-29, 03-decisions 13-29). 알림을 만드는 곳(모듈 · core)이 `notify()` 에 기재한다 — 그 화면을 가진 곳이 주소를 가장 잘 안다. 언어 앞머리 없는 경로(`/software/{id}` · `/incidents` 처럼, 화면이 `/{locale}` 을 추가한다). **`/` 로 시작하고 `//` · `\` · `:` · `@` · 빈칸 · `..` 이 없는 것만**(`core/domain/notify/href.ts` 의 `isAppPath`) — 도메인 · 다른 앱으로 나가는 주소와 이메일 같은 개인정보를 담지 못한다. `notify()` 가 저장할 때, 알림함이 링크로 그릴 때 **두 번** 필터링한다. 저장할 때 검출되면 주소만 삭제하고 알림은 남긴다(로그에 종류만 — 알림을 잃지 않는 쪽을 선택한다. 그 알림은 아래 `resolvedAt` 의 "예전 알림" 처럼 보이므로, 주소는 코드가 상수 경로와 id 로만 만들고 테스트가 모든 만드는 곳의 주소를 필터링한다). 이동한 화면이 객체 단위 인가를 다시 하므로(절대 규칙 7) 주소가 볼 수 있는 범위를 넓히지 않는다. **이 컬럼이 생기기 전 알림은 비어 있다** — 지금처럼 펼쳐 읽는다 |
| `resolvedAt` | **그 알림의 일이 끝난 시각**(2026-11-29, 03-decisions 13-28). **할 일이 있는 6종만** 채운다 — 그 일을 끝낸 service 가 **같은 트랜잭션에서** core 의 `resolveNotices(kind, targetId)` 로(절대 규칙 6, 03-flows 17 "처리 완료와 누르면 가는 곳"). 알림만 하는 7종은 비워 두고 **읽으면 처리 완료**로 본다. 알림 한 건에 하나다 — 일은 받는 사람마다가 아니라 한 번 끝난다. `href` 가 비어 있는 할 일 알림(이 컬럼들이 생기기 전 알림)은 끝났는지 모르므로 **읽었으면 처리 완료**로 본다. 화면 표시라 `change_log` 에 남기지 않는다 — 일 자체(판정 · 처리 · 파기)가 이미 그 모듈의 이력에 남는다 |
| `fallback` | 최고 관리자가 **대신 받았는지**(2026-11-24, 05-questions U6-1). `NONE` — 정해진 경로로 받았다 · `NO_RECEIVER` — 받을 수 있는 사람이 없었다(수신 계정을 정하지 않았거나 모두 권한이 줄었다, 지정된 사람의 계정이 없다) · `ALL_MUTED` — 받을 수 있는 사람이 1명 이상 남았고 그 전원이 끄고 있었다. 한 알림의 수신자는 모두 같은 이유로 받으므로 알림 한 행에 둔다. 알림함이 `ALL_MUTED` 는 "받는 사람이 모두 꺼서 대신 받음", `NO_RECEIVER` 는 "받을 사람이 없어 대신 받음" 으로 기재한다(03-flows 17) |

`dedupeKey` 에 부분 유니크 제약을 설정한다(`notification_dedupe`). 스케줄러가 두 번 실행되거나 배포 중 두 컨테이너가 중복되어도 알림이 한 번만 간다 — **잠금이 해제된 사이의 중복 실행을 DB 가 방지한다.**

`result` 는 `PENDING` / `SENT` / `FAILED` 셋이다. 네 번 실패하면 `FAILED` 로 두고 더 보내지 않는다. 화면에는 그대로 남아, 메일이 못 갔어도 **로그인하면 보인다**(05-operations).

`channel` 은 `SYSTEM` 과 `SLACK` 둘이다(2026-11-19, 03-flows 17). `SLACK` 은 "메신저 발송" 을 뜻한다 — 값 이름은 메신저 선택 이전 그대로 둔다(13-281 · 리뷰 R-234). 만들 때 그 종류가 `app_setting.notifyChannels.slack` 에 있고 메신저가 사용 안 함이 아니면 `SLACK`, 아니면 `SYSTEM` 이다. `SYSTEM` 은 보낼 곳이 없어 기록으로 끝나고, `SLACK` 은 1분 작업이 종류별로 묶어 Slack 에 **종류·건수·알림함 주소만** 보낸다. `title` · `body` 는 Slack 으로 가지 않는다.

### notification_receiver — 알림 수신 계정 (2026-11-19, 03-decisions E-3 · E-4 · E-6)

kind, userId, assignedBy?, createdAt. **기본 키는 (kind, userId)** — 같은 계정을 한 종류에 두 번 넣지 않는다.

`notify` 관리 권한이 있는 사람이 알림 종류마다 정한 수신 계정이다(2026-11-23 — 화면이 관리자 설정 › 알림 · Slack(지금 "알림 · 메신저")으로 옮겼다). 그 종류를 **볼 권한이 있는** 계정만 넣을 수 있다(03-flows 17 의 테이블). 한 종류에 한 행도 없으면 최고 관리자 전원이 받는다. 변경하면 그 종류의 행을 삭제하고 새로 넣고, 변경 전과 뒤를 `change_log`(`NOTIFICATION_RECEIVER_CHANGE`)에 남긴다.

| 컬럼 | 설명 |
|---|---|
| `kind` | 알림 종류. `LOST_REPORTED` 처럼 `notification_log.kind` 와 같은 값 |
| `userId` | 수신 계정(`user.id`). **외래 키를 설정하지 않는다** — `user` 는 Better Auth 가 다시 만드는 표라 변경하지 않는다(`change_log.actorId` · `user.personId` 와 같다). 없어진 계정은 받는 사람을 선택할 때 건너뛴다 |
| `assignedBy` | 정한 최고 관리자의 `user.id`. 기록용이라 외래 키를 설정하지 않는다 |

### notification_inbox — 알림함 (2026-11-19, 03-decisions E-2 · E-5)

id, notificationId, userId, readAt?, createdAt. **(notificationId, userId) 유일.**

수신 계정마다 한 행이다. 알림 한 건(`notification_log`)이 생길 때 **같은 트랜잭션**에서 그때의 수신 계정마다 한 줄씩 만든다. 수신 계정을 나중에 변경해도 이미 만든 행은 그대로다(E-5).

| 컬럼 | 설명 |
|---|---|
| `notificationId` | 어느 알림인지. 알림이 1년 뒤 삭제되면 함께 삭제한다(`ON DELETE CASCADE`) |
| `userId` | 받은 계정(`user.id`). 위와 같은 이유로 외래 키를 설정하지 않는다 |
| `readAt` | 읽은 시각. 비어 있으면 **안 읽음**. 읽음은 그 사람의 표시라 `change_log` 에 남기지 않는다 |

목록은 항상 `userId` 로 좁혀 읽는다 — 다른 사람의 알림함 행은 읽지도 수정하지도 못한다(절대 규칙 7). 색인은 (userId, readAt, createdAt).

### app_setting — 전역 설정

| 컬럼 | 비고 |
|---|---|
| id | 고정 1. upsert 로만 다룬다 |
| companyName | 로그인 화면 제목 아래에 표시(2026-11-24, 05-questions U6-3). 왼쪽 위 이름은 "K-ITAM"(13-132) 고정이다. 1~60자. 변경하는 길과 기록은 아래 `assetNoFormat` 과 같다 |
| logoS3Key? | 아이콘. **단계 U 밖이다** — 업로드 · 다운로드 기능을 만들지 않았다(05-questions U6-3) |
| assetNoFormat | 예: `{분류}-{YYYY}-{seq:4}`. `{YYYY}` 는 **한국 달력 연도**다 (05-operations 시각 규정). 쓸 수 있는 자리표시자는 `{분류}` · `{YYYY}` · `{seq:N}`(N 은 1~9) 뿐이고 **`{seq:N}` 은 정확히 하나**다 — 없으면 두 번째 등록부터 번호가 겹친다. 저장 전에 다음 번호를 미리 보이고, 변경해도 일련번호는 처음부터 집계하지 않고 이어진다(2026-11-24, 05-questions U6-3). `company` 수정 권한으로 변경하고 `change_log`(`SETTING_UPDATE`)에 전후를 같은 트랜잭션으로 남긴다 |
| assetNoSeq | 일련번호 카운터 |
| notifyChannels | jsonb. 채널별로 보낼 알림 종류. 지금은 `{"slack": [...]}` 하나다 — **메신저로도 보낼 종류의 목록이 여기 한 곳에 있다**(5-2, 키 이름 `slack` 은 메신저 선택 이전 그대로 — 리뷰 R-234). 기본값은 5-2 의 기본 5종이고 마이그레이션이 넣는다. 코드는 이 값을 읽고, 목록을 따로 기재하지 않는다. 수정하는 화면은 관리자 설정 › 알림 · 메신저다(2026-11-23, U-22) |
| messenger | `Messenger` enum(`NONE` · `SLACK` · `TEAMS` · `GOOGLE_CHAT`), 기본 `SLACK`. 알림을 보낼 메신저(2026-12-20, 03-decisions 13-281 · 리뷰 R-234). `NONE` 이면 새 알림은 `SYSTEM` 으로만 만든다. 변경하면 웹훅 주소와 `slack_connection` 을 함께 삭제한다(03-flows 17) |
| messengerWebhookUrl | text, 빈 값 허용. 열 이름은 `slack_webhook_url` 그대로(이름 변경 마이그레이션은 두 버전으로 나눠야 해 운영 전에는 하지 않는다 — tests/arch/migration). 관리자 설정 › 외부 연동의 "웹훅 주소" 입력란에 넣은 주소(2026-12-02 운영자, 03-decisions 13-147 · 13-281). 선택한 메신저가 만드는 형식만 받는다(03-flows 17). **서버 설정 `MESSENGER_WEBHOOK_URL`(이전 이름 `SLACK_WEBHOOK_URL`)이 있으면 그것이 먼저다.** 화면 · dto · 로그 · 변경 이력에 값을 포함하지 않는다(끝 네 자리만 화면에) |
| visibility | jsonb. **정보 공개 범위**(2026-11-23, U-11). `{ "software.holder": { "general": false, "manager": true }, … }`(키 이름 2026-11-24 — 05-questions U4-6). 키가 없으면 그 정보를 가진 모듈이 선언한 기본값을 쓴다. 조회 권한이 있는 사람에게도 숨길 수 있는 정보(`readersOnly`)는 `reader` 도 포함하고, `false` 이면 최고 관리자만 본다(2027-01-02, 03-decisions 13-466). 변경하면 `permission_change`(`VISIBILITY`)에 남는다 |
| jobDefaultRequestsFrom | timestamptz? (2026-11-25, 05-questions U8-2 (나)). 직무 기본 라이선스 자동 요청을 켠 시각. **비면 꺼짐**(기본). `jobAssignedAt` 이 이 시각 이후인 사람만 대상이다(03-flows 21). `account` 가 `software` 수정 권한으로 관리자 설정 › 라이선스에서 켜고 끄며, `change_log`(`SETTING_UPDATE`)에 전후를 같은 트랜잭션으로 남긴다 |
| mediaReviewCycle | `QUARTER` · `HALF` · `YEAR`, 기본 `HALF`(2026-12-17, 03-decisions 13-255). 정기 점검 "보조저장매체 실태 점검" 주기. 관리자 설정 › 회사 정보에서 최고 관리자가 변경하고 `change_log` `SETTING_UPDATE` 에 남는다 |
| accessLocationEnabledAt? · accessLocationNoticeFileKey? · accessLocationNoticeFilename? · accessLocationNoticeDate? · accessLocationNoticeMethod? · accessLocationCityCheck | **접속 위치 기록**(2026-12-17, 03-decisions 13-257 — 리뷰 R-195). `accessLocationEnabledAt` 이 비면 꺼짐(기본). 켜려면 공지문(FileStore 키 `accessLocationNoticeFileKey` + 올린 파일 이름 `accessLocationNoticeFilename` — `stored_file` 과 연결하지 않음) · 공지일 · 공지 방법(`NOTICE` · `MAIL` · `SIGNED` · `OTHER`)이 모두 있어야 한다. `accessLocationCityCheck` 기본 false. 최고 관리자가 변경하고 `change_log` `SETTING_UPDATE` 에 전후를 같은 트랜잭션으로 남긴다(03-flows 30) |
| featuresOn | text[], 기본 운영 묶음 다섯(`monthly-export` · `inventory-audit` · `eol` · `network-map` · `feedback`) — 운영 묶음이지만 처음 설치 때 끄는 `seat-sync`(13-349 ⑦ · 리뷰 R-293)는 넣지 않는다(2026-12-23, 03-decisions 13-339 · 13-341 · 리뷰 R-287). **켠 기능 중 끌 수 있는 것**(운영 · 보안과 심사)의 목록 — 기본 묶음은 기재하지 않는다(항상 켬). 기능 이름 · 묶음은 코드 한 곳(`core/domain/features.ts`). 목록에 없는 기능은 꺼짐이다. 관리자 설정 › 기능에서 최고 관리자가 변경하고, 변경 사유와 함께 `change_log` `SETTING_UPDATE` 에 이전 → 이후가 남는다. **업데이트 설치처의 처음 값**(13-341 ⑥)은 마이그레이션이 정한다 — 이 열이 생길 때 끌 수 있는 기능은 모두 운영 묶음이라 기본값(모두 켬)이 "기록이 있는 기능은 켬" 과 같다. 보안과 심사 기능을 추가하는 PR 은 자기 마이그레이션에서 그 기능의 기록이 하나라도 있으면 이 목록에 추가한다 |
| peopleSyncConfirmedAt? | 임직원 자동 반영을 처음 켤 때 등록 예정 인원을 확인하고 [등록] 을 클릭한 시각(03-flows 14-3 · 리뷰 R-300). 비어 있으면 매일 작업을 실행하지 않는다 |
| passwordMinLength | int, 기본 15, 8 ~ 64(DB 검사 제약 `app_setting_password_min_length_check`)(2026-12-22, 03-decisions 13-338 · 리뷰 R-285). 비밀번호를 새로 정하거나 변경할 때의 최소 길이. 관리자 설정 › 접속 보안에서 `access_security` 수정 권한으로 변경하고, 변경 사유와 함께 `change_log` `SETTING_UPDATE` 에 이전 → 이후가 남는다. 기존 비밀번호는 다음 변경 때부터 적용된다. 로그인 길이는 이 값이 아니라 하한 8자다(03-flows 1) |
| multiDevice | bool, 기본 false(2026-12-23, 03-decisions 13-348 · 리뷰 R-292). 켜면 패스키 + 기기 등록 키가 모두 맞아야 로그인된다(03-flows 1 "멀티 디바이스"). 꺼져 있으면 한 사람 한 세션. 관리자 설정 › 접속 보안에서 `access_security` 수정 권한으로 변경하고, 변경 사유와 함께 `change_log` `SETTING_UPDATE` 에 이전 → 이후가 남는다. 켤 때는 켜는 사람의 지금 기기가 등록돼 있어야 한다. 잠겼을 때는 서버 명령 `npm run multi-device:off` 로 끈다(05-operations) |
| internetControlKeyRoles | bool, 기본 false(2026-12-24, 03-decisions 13-322 · 리뷰 R-274). 인터넷 접속 통제 대상 기준 "1등급 직무" — 켜면 1등급 직무의 재직 · 휴직자(13-301 과 같은 범위)가 대상자다(03-flows 26 "인터넷 접속 통제 확인 줄"). 관리자 설정 › 접속 보안에서 `access_security` 수정 권한으로 변경하고, 변경 사유와 함께 `change_log` `SETTING_UPDATE` 에 이전 → 이후가 남는다 |
| internetControlExporters | bool, 기본 false(2026-12-24, 13-322 · 리뷰 R-274). 대상 기준 "마스킹 없는 내보내기 권한자" — 켜면 즉시 내보내기를 가림 없이 만들 수 있는 계정(`export` 수정 또는 최고 관리자, 로그인이 차단된 계정 제외)에 연결된 재직 · 휴직 임직원이 대상자다. 변경하는 권한 · 기록은 위 행과 같다. 두 컬럼이 모두 false 면 대상자가 없다 |
| ciaCriteria | jsonb? (2026-11-24, 03-decisions 7-7). CIA 점수 기준 문구. `{ "c": { "meaning": …, "3": …, "2": …, "1": … }, "i": …, "a": … }`. 비어 있거나 컬럼이 없으면 `directory` 의 기본 문구(`screens.md` 직무 및 보안 등급의 테이블)를 쓴다. `directory` 가 `job_grade` 수정 권한으로 쓰고, `change_log`(`SETTING_UPDATE`)에 전후를 같은 트랜잭션으로 남긴다. 직무의 점수는 변경하지 않는다 |
| updatedAt | |

`ip_setting` 과 별개다. 저것은 접근 통제 전용이고 이것은 일반 설정이다.

### slack_connection — Slack 발송 채널 연결 (2026-12-29, 03-decisions 13-389 · 리뷰 R-326)

한 행만 둔다. 토큰과 채널은 함께 저장하고 함께 삭제한다 — 둘 중 하나만 있는 상태는 없다.

| 컬럼 | 비고 |
|---|---|
| id | 고정 1 |
| sealed | 봇 토큰의 AES-256-GCM 암호문(`core/infra/secret-box`, 키 `DATA_ENCRYPTION_KEY`). dto · 로그 · 변경 이력에 포함하지 않는다. `npm run secret:reseal` 의 대상이다 |
| tokenTail | 토큰 끝 네 자리 — 화면 "Slack 토큰 …abcd" |
| channelId | Slack 채널 ID. 발송에 사용한다 |
| channelName | 저장 시점의 채널 이름(`#` 제외). Slack 에서 이름을 변경해도 발송은 ID 로 하므로 계속된다. 표시는 다음 저장 때 갱신된다 |
| savedAt · savedBy? | 저장 시각과 계정 |

`core/app/notify` 안에서만 읽고 쓴다. 행이 있고 메신저가 `SLACK` 이면 앱 알림은 이 채널로 발송한다(03-flows 17).

### change_log — 자산 밖의 모든 변경 이력 · ISMS-P 2.9.4 · 2.9.5

`asset_event` 는 자산 전용이다. 분류·속성 정의·설정처럼 **자산이 아닌 것의 변경은 여기에 남는다.** 둘을 합치지 않는 이유는 자산 쪽 이력 어휘(`ASSIGN` · `WIPE_DONE` 등)와 섞이고, 보유 이력 조회가 무거워지기 때문이다.

| 컬럼 | 비고 |
|---|---|
| id | PK |
| entity | 어느 테이블인지. `classification` / `attr_def` / `app_setting` … |
| entityId | 어느 행인지. uuid 가 아닌 키도 있어 문자열 |
| type | 이벤트 이름. 목록에 그대로 보여줌 |
| label | 목록에 보여줄 **최소 식별 정보**. 자산번호, 분류 이름(코드) 등 |
| action | CREATE / UPDATE / DELETE |
| before / after | 변경 전후 전체 (jsonb). 목록에서는 보여주지 않음 |
| actorId | 수행자 |
| at | |
| source | ui / csv / api / system / **seed** — `seed` 는 시드(`prisma/seed.ts`)가 남긴 행이다(2026-11-28, 03-decisions 13-26). 수행자가 없고 화면은 "시스템(초기 자료)" 로 보인다. 문자열 컬럼이라 값을 더해도 마이그레이션은 없다 |

append-only. 수정·삭제하지 않는다. **DB 권한으로 차단한다(13-268)** — 앱 역할은 이 테이블에 INSERT · SELECT 만 있고, 보관 기간 정리는 소유 역할의 정리 함수 `ledger_purge_log`(허용 목록 셋 · 기준일보다 이른 행만)로만 삭제한다 — 그 함수도 보관 기간 안의 행은 삭제하지 않는다(05-operations "DB 접속 역할"). 보관 3년 — `asset_event` 와 같다. 정리 함수가 `_PURGE` 행을 남긴다. **3년이 지나면 삭제하되 보관 기간 정리 기록(`type` 이 `_PURGE` 로 끝나는 행)은 남긴다**(2026-11-19, 03-decisions 5-4 (다)) — "언제 무엇을 지웠는가" 를 보이기 위해서다. 삭제하는 작업은 `change-log-cleanup`(05-operations)이다. 퇴사자의 이름 · 이메일이 라벨과 전 · 후 값에 남아도 늦어도 3년 안에 사라진다(5-3 (가)).

**`label` 이 있는 이유.** 목록에서 `before`·`after` 를 펼쳐 읽게 하면 한 건을 확인할 때마다 jsonb 를 눈으로 비교해야 한다. 목록은 "무엇이 언제 바뀌었는지" 까지만 보여주고, 상세와 내보내기에서 전후 값을 준다.

**변경 내용 한 행 · 항목별 전 · 후 표**(2026-11-28, 03-decisions 13-25 — step-U U-12g). 화면에 보일 때 **core 가** `before` · `after` 의 윗단 컬럼을 비교해 만든다 — 기록하는 모듈은 변경되지 않고, 예전 기록도 같은 모양이다. 컬럼 이름(화면의 말)은 06-glossary "변경 이력의 작업명" 의 "항목 이름" 테이블 한 곳이고, 기술 컬럼(`id` · `version` · `createdAt` …)은 보이지 않는다. 사람 · 객체를 참조하는 `…Id` · `…By` 컬럼은 값 대신 "변경됨"(같은 기록에 그 이름이 함께 기재되어 있으면 이름)이다 — id 를 지금 이름으로 변경해 읽지 않는다(파기한 이름이 복원되지 않게). 상태 · 사용자 종류 같은 **열거값**은 06-glossary "열거값의 축" 표(대상 · 컬럼 → 축)로 "상태값" 테이블의 화면 말이 된다(03-decisions 13-27) — 테이블에 없는 컬럼은 값 그대로. 내보내기는 지금처럼 전 · 후 전체(원값)를 준다.

### user_pref — 개인 설정 (2026-11-23, U-23)

userId(기본 키), dismissedGuides(text[]), updatedAt. 닫아 둔 화면 안내의 목록이다. 일반 설정의 "모두 다시 보기" 가 비운다. **대시보드의 IP 제한 안내 띠를 닫으면 `ip-restriction` 이 여기 저장된다**(2026-11-25, 03-decisions ⑩ S-14 — 새 컬럼 없음). 그 키는 일반 설정 › 화면 안내의 스위치가 따로 켜고 끄므로 "모두 다시 보기" 가 삭제하지 않는다. 화면 테마는 지금처럼 쿠키에 둔다(기기마다 다를 수 있다). 개인의 표시라 `change_log` 에 남기지 않는다.

### notification_mute — 끈 알림 (2026-11-23, U-19 · 03-decisions 7-4)

userId, kind, createdAt. 기본 키 (userId, kind). 일반 설정의 "받을 알림" 에서 끈 종류다. **수신 계정으로 지정되어 받는 종류만 끌 수 있다** — 관리 책임자 · 최고 관리자 · 지정된 사람으로 받는 길에는 이 테이블을 보지 않는다. 알림을 만들 때(03-flows 17) 수신 계정에서 이 행이 있는 사람을 제외한다. 개인의 표시라 `change_log` 에 남기지 않는다 — 모두 꺼도 최고 관리자가 대신 받고 알림에 그 사실(`notification_log.fallback`)이 남으므로 알림이 사라지지 않는다. **자유롭게 끌 수 있다**(2026-11-24, 03-decisions 7-4). 받는 사람이 모두 끄면 그 종류는 최고 관리자 전원에게 간다 — 03-flows 17. 관리 책임자로서 받는 알림과 최고 관리자에게 고정된 알림은 끌 수 없다 — 화면은 "항상 받는 알림" 한 줄로 접는다(13-391).

### import_batch — CSV 가져오기

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| filename | 올린 파일 이름 |
| **fileKey** | 원본의 저장 키(`imports/<id>.csv`). 저장소는 `stored_file` 아래 참조. 원본을 삭제하면 null |
| status | `READY`(미리보기) / `APPLIED` / `DISCARDED` / `REVERTED` |
| uploadedBy, uploadedAt | |
| appliedBy?, appliedAt? | |
| rowCount | 데이터 행 수 (머리글 제외) |
| createdCount, updatedCount, unchangedCount, conflictCount, errorCount | 적용 때 확정한 수. 미리보기에서는 비어 있다 |
| revertedBy?, revertedAt? | |
| version | 적용·버림·되돌리기가 겹치지 않게 |

**원본은 1개월, 묶음 행은 3개월 둔다**(단계 7 에서 수정). 원래 "import_batch 와 원본 1개월" 이었는데 되돌리기는 3개월이라, 1개월이 지나면 되돌리기의 입구(가져오기 이력)가 사라졌다.

`s3Key` 를 `fileKey` 로 변경했다 — 원본을 지금은 DB 에 두고(2026-11-07 결정) 나중에 S3 로 옮긴다. 키는 저장소와 무관하게 같다.

### import_conflict — 충돌 기록

id, batchId, **rowNo**, **matchType**, **field**, oldValue, newValue, action

| 컬럼 | 값 |
|---|---|
| matchType | `ASSET_NO_ONLY`(자산번호만 맞음) / `SERIAL_ONLY`(시리얼만 맞음) / `DIFFERENT_ASSETS`(둘이 서로 다른 자산을 가리킴) |
| field | 불일치한 컬럼 — `serial` 또는 `assetNo` |
| action | `SKIPPED` 하나다. **한쪽만 일치는 건너뛰기만**(2026-11-07 결정) |

자산번호와 시리얼을 모두 대조한다. 어느 필드가 불일치했는지까지 보여줘야 사용자가 원인을 찾는다. 충돌은 적용할 때 확정해 남긴다. 형식 오류(없는 분류, 틀린 날짜 등)는 기록하지 않고 미리보기에서만 보인다 — 원본이 있으니 다시 계산할 수 있다.

### stored_file — 파일 저장소 (core)

id, **key**(유일), contentType, size, bytes, createdAt

`core/domain/storage` 의 `FileStore` 인터페이스를 DB 로 구현한 것이다. CSV 원본(단계 7), 첨부·월간 내보내기(단계 8)가 쓴다. **S3 로 옮길 때 이 테이블 대신 S3 구현으로 교체하면 되고 호출하는 쪽은 변경되지 않는다**(2026-11-07 결정). 첨부 파일도 같은 인터페이스를 쓴다.

### export_snapshot — 월간 내보내기 · ISMS-P 2.9.4

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| period | `YYYY-MM`. **유일** — 한 달에 한 묶음이다. 있으면 다시 만들지 않는다 |
| fileKey | `FileStore` 의 키. zip 하나 |
| sha256 | zip 전체의 해시. 받은 파일이 그때 만든 것과 같은지 확인한다 |
| size | 바이트 |
| files | jsonb. `[{ name, rows, sha256 }]` — 화면이 zip 을 열지 않고 목록을 보여 준다 |
| hasCost | 계약·비용 파일이 들었는지. 다운로드 정책이 본다(07-permissions) |
| origin | `SCHEDULE` / `CATCH_UP` / `MANUAL` |
| generatedBy? | 수동 생성한 사람. 자동이면 비어 있다 |
| generatedAt | |

매월 1일 09시에 전월 말일 기준으로 묶음 하나를 만든다(03-flows 15). 보관 5년.

**파일마다가 아니라 달마다 한 행이다**(2026-11-08). 처음에는 `kind(current/change/disposed)` 와 `s3Key` 로 파일마다 행을 두었으나, 받는 단위가 묶음이고 파일마다 두면 한 달이 반쯤만 있는 상태가 생긴다. 수정하지 않으므로 `version` 이 없다.

### feedback — 의견 (2026-12-01, 리뷰 R-46 · 03-decisions 13-71 · 13-75 · 13-111 ~ 13-115)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| no | 정수, **유일**, 1부터 늘어난다(시퀀스). GitHub 이슈 제목의 `[의견 #n]` 과 알림의 번호다 |
| kind | `BUG` · `DEFECT` · `FEATURE` · `SECURITY`(버그 · 결함 · 기능 요청 · 보안, 13-75) |
| title | 120자까지 |
| happened | 현상(화면 칸 이름, 13-154). 2,000자까지 |
| expected? | 기대 결과(화면 칸 이름, 13-154). 2,000자까지, 비울 수 있다 |
| screenPath? | 발생 화면(화면 칸 이름, 13-154) — 창을 연 화면의 경로(언어 앞머리 · 질의 문자열 · `#` 뒤를 제외한 앱 안 경로, 200자까지). 비울 수 있다 |
| status | `RECEIVED` · `REVIEWING` · `GIT_REGISTERED` · `DONE` · `REJECTED`(접수 · 검토 중 · Git 작업 등록 · 완료 · 반려) |
| rejectReason? | 반려 사유. **반려로 변경할 때 비울 수 없다**(200자까지, 13-113). 다른 상태로 변경하면 비운다 — 지난 사유는 변경 이력에 남는다 |
| issueUrl? | 붙여 넣은 GitHub 이슈 주소. `https://github.com/<FEEDBACK_REPO>/issues/<번호>` 형식만 받는다. 보안 의견에는 두지 않는다 |
| writerUserId | 기재한 로그인 계정(`user.id`). 외래 키를 설정하지 않는다 — `notification_inbox` 와 같은 이유(계정을 삭제해도 의견은 남는다) |
| writerJob? | **기재한 때의** 직무 이름. 그때 값을 남긴다 — 나중에 직무가 변경되어도 이슈 본문의 "작성자 직무" 가 같다. 직무가 없으면 비고 화면은 "직무 없음" |
| version | 낙관적 잠금 |
| createdAt · updatedAt | |

로그인한 누구나 머리의 "의견 보내기" 창으로 한 행을 만들고, 최고 관리자가 의견함에서 상태를 변경한다(03-flows 24). **`feedback` 모듈(층 1)의 테이블이다** — 기재한 사람의 직무를 `directory`(층 0)의 reads 로 읽는다. 첨부는 두지 않는다.

- 만들기 · 상태 변경 · 이슈 주소 등록은 각각 `change_log`(entity `feedback`)에 같은 트랜잭션으로 남긴다 — `FEEDBACK_SUBMITTED` · `FEEDBACK_STATUS_CHANGED` · `FEEDBACK_ISSUE_LINKED`(03-flows 24). 변경 이력의 라벨은 `의견 #n` 이다 — 제목은 기재한 사람의 글이라 라벨에 포함하지 않는다.
- **이슈 본문은 저장하지 않는다.** Git 작업 미리보기 · 새 창 주소는 그때마다 이 줄에서 만들고 필터링한다(13-111). 원문은 원장 안에만 있다.
- `GIT_REGISTERED` 인데 `issueUrl` 이 비면 의견함 목록에 "이슈 주소 없음"(13-71). 공개 뒤 자동 조회가 붙일 이슈 번호 · 연결된 PR · 머지 여부는 R-46b 가 컬럼을 추가한다(13-115).
- **보관 — 닫힌 의견(완료 · 반려)은 마지막으로 변경된 날(`updatedAt`)로부터 3년이 지나면 삭제한다**(2026-12-01, 03-decisions 13-116). 접수 · 검토 중 · Git 작업 등록은 처리 중이라 삭제하지 않는다. 삭제한 사실은 `change_log` `FEEDBACK_PURGE` 한 행(건수 · 기준일). 작업은 `feedback-cleanup`(05-operations "보관 기간 정리 작업").
