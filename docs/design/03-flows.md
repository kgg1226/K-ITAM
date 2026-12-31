# 03 기능 흐름

MVP 범위 기능 14개의 처리 경로와 분기 조건.

## 문서 구성

파일 이름은 `modules/` 의 폴더 이름과 같다. core 가 담당하는 기능은 `core-` 로 시작한다. 절 번호는 변경하지 않으며, 새 기능은 가장 큰 번호 + 1 로 해당 모듈의 문서에 추가하고 이 표를 수정한다.

| 문서 | 절 |
|---|---|
| `docs/flows/core-login.md` | 1 로그인 경로 · 4 최초 설치와 최고 관리자 이관 · 19 최고 관리자가 비밀번호를 잊었을 때 · 22 권한 부여와 로그인 계정 · 32 회사 계정으로 로그인 |
| `docs/flows/core-notify.md` | 17 알림 |
| `docs/flows/core-checks.md` | 26 정기 점검 |
| `docs/flows/core-checks-facility.md` | 공개 서버 점검 줄 · 보안시스템 정책 검토 줄 · 설치 위치 목록 · 설치 위치 현행화 줄 · 보호설비 분류 · 보호설비 점검 줄 · 무선 AP · 비인가 무선 점검 줄 · 업무환경 보안 점검 줄 · 인터넷 접속 통제 확인 줄 · 보호구역 작업 기록 검토 줄 |
| `docs/flows/core-common.md` | 16 첨부 · 36 개인정보 접속기록 · 37 기능 켜고 끄기 · 49 시작 순서와 업무 안내 |
| `docs/flows/lifecycle.md` | 5 상태 축 · 6 할당 · 회수 · 초기화와 CIA 등급 · 28 보조저장매체 대여 · 29 기기 반출입 |
| `docs/flows/lifecycle-server.md` | 31 클라우드 자원 자동 대조 · 33 도메인 · 인증서 만료 자동 확인 · 40 핵심 자산 복구 계획 · 42 외부 공개 서버 · 45 서버 · 네트워크 작업 기록 |
| `docs/flows/account.md` | 10 시트와 권한 · 11 공용 계정 접근 가능자 · 21 할당·해제 요청과 관리 책임자 |
| `docs/flows/account-sync.md` | 41 업무 도구 시트 할당 자동 반영 · 47 원장에 없는 업무 도구 |
| `docs/flows/cost.md` | 12 계약 해지 · 보관 · 삭제 · 13 비용 기록 · 35 소프트웨어 도입 보안 검토 · 38 클라우드 사용료 자동 반영 · 44 외부 계약 보안 조항 |
| `docs/flows/directory.md` | 14-3 임직원 자동 반영 — 회사 계정 사용자 목록 · 18 퇴사자의 로그인 계정과 파기 · 34 보안 서약 · 교육 이수 · 39 외부 인력 종료 예정 |
| `docs/flows/classification.md` | 20 분류를 다른 상위 아래로 이동 · 23 기본 속성 템플릿 |
| `docs/flows/integrity.md` | 14-0 가져오기 공통 화면 · 14 CSV 가져오기 · 14-1 임직원 가져오기 · 14-2 구매 정보 가져오기 |
| `docs/flows/evidence.md` | 15 월간 내보내기 |
| `docs/flows/eol.md` | 7 보안 지원 종료 판정 |
| `docs/flows/loss.md` | 8 보안 사고 신고 (분실 · 악성코드 · 유출 의심 · 무단 반출 · 기타) · 46 보안 위반 조치 |
| `docs/flows/inventory-audit.md` | 9 연 1회 실사 |
| `docs/flows/ip-guard.md` | 2 IP 화이트리스트 설정 · 3 자동 차단과 해제 · 25 로그 점검 기록 · 30 접속 위치 기록 |
| `docs/flows/asset-map.md` | 27 네트워크 구성도 · 43 클라우드 네트워크 구성도 · 48 구성도 그리기 |
| `docs/flows/feedback.md` | 24 의견 보내기 · 의견함 |
