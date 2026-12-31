# 특정 회사 전제 점검 — 범용 제품으로 방향 수정

> v0.4 · 2026-12-20 (6절 판단을 13-291 · R-245 로 개설) · v0.3 · 2026-12-20 (원격 접속 제품 조회 API 조사, 6절) · v0.2 · 2026-12-20 (디자인 합의 · 지적 R-234 · R-235, 5절) · v0.1 · 2026-12-20 · 운영자 지시(2026/12/20 04:12 — "기존 생성 페이지들 중에서 내가 현재 다니고있는 특정 회사만을 위한 설계가 있다면 방향성 수정해. 나는 누구나 쓸 수 있는 시스템을 만들거야") · 03-decisions 13-281 · 기획 후보 P-54. 코드는 바꾸지 않는다.

## 1. 원칙

- K-ITAM 은 한 회사 전용이 아니라 **설치하는 회사 누구나 쓰는 제품**이다. 설계 · 결정 보드는 운영자 회사의 환경(쓰는 제품 · 망 구성 · 내부 표준)을 전제로 하지 않는다.
- 설치처마다 다른 값은 **설정값**(`.env` 또는 관리자 설정)으로 둔다 — 13-244(운영 주소 · DNS), 13-278(PC 관리 프로그램), 13-280(클라우드)와 같은 꼴.
- 외부 시스템 연동은 **종류마다 흔히 쓰는 제품의 어댑터**를 두고 설치처가 고른다. 연동할 제품이 없으면 직접 입력과 기한 알림으로 대신한다.
- 운영자에게는 "회사에서 무엇을 쓰는지" 를 묻지 않는다. 어느 제품부터 어댑터를 만들지는 공개 자료(조회 API 문서 · 시장 점유)로 기획이 판단한다.
- 대상 시장(한국 ISMS-P 대상 기업)은 회사 전제가 아니다 — ISMS-P 항목 · 원화 · 한국수출입은행 환율 · 한국어 화면은 그대로 둔다.

## 2. 찾은 것

| # | 곳 | 특정 회사 전제 | 고칠 방향 | 화면 변화 | 처리 |
|---|---|---|---|---|---|
| 1 | 알림 외부 발송(03-flows 17 · screens 설정 "알림 · Slack" · 03-decisions 1-7 c) | 외부 발송 채널이 Slack 하나로 고정 | 메신저를 설치처가 선택(Slack · Microsoft Teams · Google Chat — 웹훅 형식이 서로 다름). 보내는 내용(종류 · 건수 · 알림함 주소만)은 그대로 | 있음 — 설정 탭 이름 · 연결 줄 · 알림함 "Slack 발송" 태그 문구 | 디자인 상의 → 지적 |
| 2 | 로그인 SSO(05-operations 외부 연동 표 "GWS SSO" · roadmap "GWS SSO 전환 — Google Cloud 콘솔") | 회사 계정 공급자를 Google Workspace 로 전제 | "회사 계정 SSO(OIDC — 공급자는 설치처 설정)". 켜는 시점은 대기 보드(회사 계정으로 로그인)가 묻는다 | 없음(문서 문구) | 이 판에서 고침 |
| 3 | 접속 위치 기록(03-flows 30 · 13-257) | 출처를 "VPN 접속 기록 CSV" 로 고정 — 운영자 회사의 VPN 사정에서 나옴. 파일을 사람이 올리는 방식(2026-12-18 원칙과도 어긋남) | 출처를 "원격 접속 기록(VPN · 보안 접속 서비스)" 으로 일반화하고, 조회 API 가 있는 제품은 어댑터로 매일 자동 수집, 없으면 지금 가져오기 유지 | 있음 — 가져오기 문구 · 설정 줄 | 조사 → 디자인 상의 → 지적 |
| 4 | roadmap "MDM 정보 수집 — OS 버전 · FileVault 상태" | macOS 전제(FileVault) | 13-278 이 이미 대체(공급자 설정 · 디스크 암호화 일반). roadmap 줄을 13-278 로 바꿈 | 없음 | 이 판에서 고침 |
| 5 | 지원 브라우저(13-40 · 06-tech-choices) | "사내 표준 브라우저(크롬 · 웨일)" — 운영자 회사 표준에서 나옴. 사파리 · 파이어폭스는 깨질 수 있음 | 범용이면 맥 사용자의 사파리를 받아야 할 수 있음 — 테스트 범위 · 개발 규모가 늘어 운영자 결정 대상 | 없음(지원 범위) | 결정 보드 후보 |
| 6 | 05-operations 네트워크 표 "사내 허용 IP 만(사내 전용으로 확정)" | 사내망 전용 운영 전제 | 기본값은 "설치처 허용 IP 만"(허용 IP 는 접속 보안 설정 값). 사내 전용 여부는 설치처가 정함 | 없음 | 이 판에서 고침 |
| 7 | 대기 · 초안 보드 | 회사 계정 종류 · 교육 플랫폼 · 인사 시스템 조회 가능 여부를 운영자에게 물음 | 회사 계정 로그인 · 서약 교육 보드 문구는 고침(2026/12/20). 외부 인력 초안은 게시 전에 같은 꼴로 고침 | — | 보드 예약 |

## 3. 이미 범용인 것 (확인)

실행 환경 중립(⑫ — Docker Compose 서버 한 대, 백업 대상 선택), 운영 주소 · DNS 업체(13-244), PC 보안 상태 공급자(13-278), 클라우드 공급자(13-280), 제보 저장소(`FEEDBACK_REPO`), 환율 · 물가 인증키(설치처 키), 회사 정보(회사명 · 자산번호 양식), 직무 · 보안 등급 · 분류 목록(관리자가 편집).

## 4. 다음 걸음

1. 2절 1 · 3 을 디자인과 상의 → 지적 개설.
2. 2절 5 를 디자인과 상의 → 결정 보드.
3. 2절 3 은 원격 접속 제품의 조회 API 를 공개 문서로 확인한 뒤 첫 어댑터를 정한다 → 6절(v0.3).

## 5. 디자인 합의 (v0.2 · 2026-12-20)

**① 메신저 선택 → 지적 R-234**
- 설정 탭 이름 "알림 · Slack" → "알림 · 메신저". 제품 이름은 탭이 아니라 줄 안에 둔다.
- 탭 안에 기존 선택 칸 꼴의 메신저 칸 하나: Slack · Microsoft Teams · Google Chat · 사용 안 함.
- 그 아래 연결 상태 줄은 13-278 외부 연동 줄과 같은 꼴 — "메신저 · Microsoft Teams · 마지막 발송 12/19 21:05". 실패 "발송 실패 · n일"(회색 → 2일 넘으면 주황), 선택 안 함이면 "연결 안 됨" 회색.
- 알림함 태그 "Slack 발송" → "메신저 발송"(어느 메신저인지는 title). 빨간 점 안내도 "메신저" 로. 발송 실패는 실제 오류라 붉은색 그대로.
- 이미 합의한 Slack 한 줄 글(배포 · 이상 행위 · OS 새 판 등)은 메신저마다 같은 한 줄. 형태 문서의 "Slack 글" 은 "메신저 글" 로 읽는다.

**② 원격 접속 기록 → 지적 R-235**
- 설정 줄은 13-278 외부 연동 줄과 같은 꼴 — "원격 접속 기록 · (제품 이름) · 마지막 수집 12/19 06:00", 실패 · 연결 안 됨은 ① 과 같은 규칙.
- 조회 API 가 없는 제품은 그 줄의 수집 시각 자리에 "가져오기로 넣음 · 마지막 12/15". 가져오기는 지금처럼 화면 ⋯ 메뉴 안.
- 메뉴 이름 "원격 접속 기록 가져오기", 네 단계 틀 · 건수 줄 그대로. 파일 형식 안내는 화면 글 대신 예시 CSV 다운로드(v3.9).
- "VPN" 글자는 출처 값 칸에만 — 값은 VPN · 보안 접속 서비스.

**③ 지원 브라우저 → 결정 보드(2026/12/20 게시 — 1안은 주요 화면 순회만 세 엔진으로 줄여 테스트 시간 증가를 약 20분으로 잡음, 기획 판단)**
- "현재" 회색 카드 한 장: "지원: 크로미움 계열(Chrome · Edge) · 사파리 · 파이어폭스는 확인 안 함"(뒷부분 주황), 심사 줄 "지원 브라우저 문서(크로미움만)".
- 안 셋(화면이 같으므로 "바꾼 뒤" 칸은 지원 목록 한 줄 + 테스트 비용 한 줄): 1안 크로미움 · 사파리 · 파이어폭스 최신 두 판, e2e 세 엔진(테스트 시간 약 3배, Playwright 가 세 엔진 지원 — 권고) / 2안 크로미움 e2e + 출시 전 수동 확인 1회 / 3안 지금대로. 심사 줄 1안 "세 엔진 e2e 결과" · 2안 "크로미움 e2e + 수동 확인 기록" · 3안 "지원 문서만".

## 6. 원격 접속 제품 조회 API 조사 (v0.3 · 2026-12-20)

목적: R-235 로 일반화한 "원격 접속 기록" 을 사람이 CSV 로 올리지 않고 매일 자동 수집하려면(2026-12-18 원칙), 어느 제품부터 어댑터를 만들지 공개 문서로 정한다. 필요한 값은 03-flows 30 의 가져오기 열과 같다 — **일시 · 계정(이메일) · 출발지 공인 IP**(기기 이름은 선택). 회사가 무엇을 쓰는지는 묻지 않는다(13-281).

| 제품 | 출처 값 | 조회 방식(공개 문서) | 필요한 값이 있는가 | 판단 |
|---|---|---|---|---|
| Cloudflare Zero Trust(Access) | 보안 접속 서비스 | REST `GET /accounts/{account_id}/access/logs/access_requests` — `since` · `until` · `page` · `per_page`. 토큰 권한 `Access: Audit Logs Read`(읽기 전용) | 있음 — `created_at` · `user_email` · `ip_address`. 국가 값은 응답에 없을 수 있어 K-ITAM 이 IP 로 판정(지금 방식 그대로) | **첫 어댑터 권고** — 단순 GET · 읽기 전용 토큰 · 기간 조회 |
| Palo Alto GlobalProtect(PAN-OS) | VPN | XML API `type=log&log-type=globalprotect` → 작업 번호를 받고 `action=get&job-id=` 로 결과를 받는 비동기 조회 | 있음 — GlobalProtect 로그 필드(사용자 · 공인 IP · 일시). 필드 이름은 판(9.1.3 이후)에 따라 다름 [불확실 — 어댑터 지적 때 판별 대조] | 둘째 후보 — 방화벽 관리 주소에 K-ITAM 서버가 닿아야 하고 API 키 권한을 로그 읽기로 좁혀야 함 |
| Fortinet FortiGate(SSL-VPN) | VPN | REST `/api/v2/log/<저장 위치>/event/...` — `access_token` · `filter=_metadata.timestamp>=` 로 기간 조회. VPN 하위 종류 경로(`event/vpn`)는 공개 예시에 없음 [불확실] | 있을 것으로 봄 — VPN 이벤트 로그의 사용자 · 원격 IP [불확실] | 셋째 후보 — 경로 · 필드 확인 뒤 |
| Microsoft Entra Global Secure Access | 보안 접속 서비스 | Graph `networkAccess/logs/traffics` — **beta 만**(운영 사용 지원 안 함 문구) | 있음 — `sourceIp` · `userPrincipalName` | 보류 — v1.0 정식판 뒤 |
| Zscaler ZPA | 보안 접속 서비스 | Log Streaming Service — 수신기로 밀어 보내는 방식. 조회(pull) API 는 확인 못 함 [불확실 — 도움말 원문을 읽지 못함] | — | 보류 — 수신 서버를 따로 둬야 해 1인 운영과 맞지 않음 |
| Cisco Secure Client(ASA) · 국내 VPN 제품 | VPN | 공개 조회 API 문서를 찾지 못함 — syslog 내보내기가 일반적 [불확실] | — | 가져오기(CSV) 유지 |

**판단(기획)**
- 첫 어댑터는 **Cloudflare Access** 로 한다. 바깥 주소는 `api.cloudflare.com` 하나, 키는 설치처 `.env`(읽기 전용 토큰), 수집은 하루 한 번 전날 분(13-278 외부 연동 줄 "마지막 수집" — R-235 디자인 합의 ② 그대로).
- 어댑터는 공급자 설정값으로 고른다(13-278 · 13-280 과 같은 꼴). 공급자 선택이 없으면 가져오기만 보인다 — 화면 변화는 R-235 합의 범위(설정 줄 제품 이름 · 수집 시각) 안.
- 수집한 줄은 가져오기와 같은 판정(국내 · 해외 · 미등록, 같은 줄 한 번만)을 거친다. 이메일 · IP 는 이력에 싣지 않는다(R-235).
- 공급자는 13-290 과 같이 화면 선택 칸이 아니라 설치처 `.env` 값으로 둔다 — 화면은 R-235 합의 줄 그대로라 디자인 추가 상의 없이 13-291 · R-245 로 개설(v0.4). PAN-OS · FortiGate 는 수요가 확인되면 같은 어댑터 틀에 추가.

**근거(공개 문서)**
- Cloudflare — [List Access authentication logs](https://developers.cloudflare.com/api/zero-trust/access/logs/access-requests/methods/list/)
- Palo Alto — [PAN-OS XML API: Retrieve Logs](https://docs.paloaltonetworks.com/ngfw/api/pan-os-xml-api-request-types-and-actions/retrieve-logs) · [GlobalProtect Log Fields](https://docs.paloaltonetworks.com/pan-os/11-0/pan-os-admin/monitoring/use-syslog-for-monitoring/syslog-field-descriptions/globalprotect-log-fields)
- Fortinet — [Retrieve event logs using an API GET request](https://community.fortinet.com/t5/FortiGate/Technical-Tip-Retrieve-event-logs-using-an-API-GET-request-with/ta-p/333027)
- Microsoft — [networkAccessTraffic resource type (beta)](https://learn.microsoft.com/en-us/graph/api/resources/networkaccess-networkaccesstraffic)
- Zscaler — [About Log Streaming Service](https://help.zscaler.com/zpa/about-log-streaming-service)

## R-257 의 내용과 완료 조건

`docs/review/01-structure.md` 의 길이를 줄이기 위해 옮겼다(2026-12-31). 상태의 정본은 `01-structure.md` 이고 내용은 변경하지 않았다.

### 무엇

- 크로미움 한 엔진으로만 테스트해 사파리 · 파이어폭스 문제를 배포 전에 알 수 없다.

### 완료 조건

- Playwright 프로젝트에 WebKit · Firefox 를 더하고, 주요 화면 순회(로그인 · 대시보드 · 자산 · 소프트웨어 · 비용 · 임직원 · 설정)만 세 엔진으로.
- verify.md · 05-operations · first-users-guide 의 지원 브라우저 문구 수정, WebKit 한계 한 줄.
- 첫 실행 시간 실측을 PR 에 적는다. 깨지는 화면이 나오면 별도 지적.
- 업데이트 내역: "사파리 · 파이어폭스에서도 주요 화면을 자동으로 확인한다 → 맥북 · 파이어폭스 사용자도 문제없이 쓸 수 있다."
