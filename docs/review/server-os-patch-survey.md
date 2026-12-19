# 운영 서버 OS 보안 업데이트 — 조사

> v0.1 · 2026-12-20 · 기획 후보 P-52 의 첫 걸음(`planning-backlog.md`). 코드 · 화면 · 저장소 설정은 바꾸지 않는다.
> 증적 대응표(`isms-evidence-map.md`)의 2.10.8 패치관리 줄은 **관리 대상 자산**(노트북 OS · 하드웨어)만 다룬다. K-ITAM 자신의 npm · 컨테이너 이미지는 P-32(`dependency-patch-survey.md`)가 다루고, 그 조사 3절은 "서버 OS 는 ① 로 덮이지 않는다 — 운영 배포(P-2) 때 정한다" 로 남겼다. P-2 는 지금 기획 걸음이 없어 **서버 OS 보안 업데이트를 맡은 후보가 없다.** 이 조사가 그 빈 곳을 맡는다.

## 1. 지금 설계에 있는 것

| 대상 | 지금 | 근거 |
|---|---|---|
| 서버 OS(EC2) 패키지 · 커널 | 업데이트 절차 · 주기 · 기록 자리 없음 | 05-operations · 08-cloud · step-9-ec2 에 해당 절 없음 |
| 운영 AMI | 정하지 않음(Amazon Linux 2023 을 전제로 쓴 곳이 있으나 확정 아님) | `time-sync-survey.md` 2절 · `dependency-patch-survey.md` 3절 [불확실 — 운영 AMI 미정] |
| 컨테이너 이미지(nginx · postgres · lego · node) | P-32 ① Dependabot 판 올림 PR 로 덮는 안(결정 보드 대기) | `dependency-patch-survey.md` |
| 정기 점검 탭(13-249) | 매월 · 분기 · 반기 · 연 1회 줄에 서버 OS 업데이트 없음 | `ops-calendar.md` |

컨테이너는 호스트 커널을 함께 쓴다. 이미지를 최신으로 올려도 **호스트 커널 · OpenSSH · 컨테이너 런타임** 취약점은 서버 OS 업데이트로만 막힌다.

## 2. 운영 OS 별 기본 동작 (AWS 문서 확인)

출처: [AWS — Deterministic upgrades through versioned repositories on AL2023](https://docs.aws.amazon.com/linux/al2023/ug/deterministic-upgrades.html) · [AWS — Updating AL2023](https://docs.aws.amazon.com/linux/al2023/ug/updating.html)(2026-12-20 확인).

| 운영 OS | 기본 상태 | 업데이트 방법 |
|---|---|---|
| Amazon Linux 2023 | **자동으로 보안 업데이트를 받지 않는다** — "By default, your AL2023 instance doesn't automatically receive additional critical and important security updates at launch." 저장소 판이 AMI 판에 고정(versioned repositories, 기본 켜짐) | `dnf check-release-update` 로 새 판 확인 → `dnf upgrade --releasever=<판>` 으로 그 판까지 올림. AWS 는 `--releasever=latest` 를 "best practice 아님(운영에서 처음 시험하게 됨)" 으로 적음 |
| Ubuntu LTS | `unattended-upgrades` 가 보안 저장소를 매일 자동 적용하는 구성이 흔함 [불확실 — 이번 조사에서 원문 확인 안 함] | 자동 적용 + 재부팅 필요 표시 파일 확인 |

AL2023 이면 **아무것도 하지 않으면 띄운 날의 판에 머문다.** 운영 AMI 가 정해지기 전이라도 "누가 · 언제 · 어떻게 올리고 무엇을 남기나" 는 정해 둘 수 있다.

## 3. 안

| 안 | 내용 | 운영자 손 | 남는 증적 |
|---|---|---|---|
| ① 자동 확인 + 사람이 판을 골라 적용 | 매일 서버가 `dnf check-release-update` 를 돌려 새 판이 있으면 운영 경보(`deploy/ops/alert.sh`, Slack 한 줄)를 보낸다. 운영자는 정기 점검(매월) 때 스크립트 하나(`deploy/ops/os-update.sh <판>`)로 올리고, 재부팅이 필요하면 같은 스크립트가 알려 준다. 결과 한 줄(시각 · 이전 판 → 새 판 · 재부팅 여부)을 운영 기록에 남긴다 | 새 판이 나온 달만 약 15분 | 운영 기록 줄 + 정기 점검 완료 기록 |
| ② 완전 자동 적용 | 매일 `--releasever=latest` 또는 `dnf-automatic` 으로 적용 | 없음 | 패키지 로그만 |
| ③ 그대로 | AMI 를 바꿀 때만 올림 | 없음(올리지 않음) | 없음 — 2.10.8 에 답할 기록이 없다 |

- ② 는 AWS 가 권하지 않는 방식이고, 1인 운영에서 밤사이 재부팅 · 호환 문제를 받을 사람이 없다.
- ③ 은 심사에서 "운영 서버 패치를 언제 했나" 에 답할 수 없다.
- ① 은 **확인을 자동으로** 해 사람이 기억할 일을 없애고(2026-12-18 형운님 원칙 — 수동 입력 줄이기), 적용만 사람이 판을 골라 한다. 시간 동기화(R-211 `time-check`)와 같은 꼴(systemd timer + `alert.sh`)이라 새 장치가 없다.

**기획 의견: ①.** 앱 화면은 바뀌지 않는다. 다만 정기 점검 탭(13-249)에 매월 줄 "서버 OS 업데이트" 를 더하면 정기 점검 목록이 바뀐다 — 13-259(계정 검토 반기 줄)처럼 기존 탭에 줄 하나를 더하는 일이라 디자인과 상의한 뒤 기획 판단으로 할 수 있는지 먼저 본다.

## 4. 빈 곳

1. 05-operations · step-9-ec2 에 서버 OS 업데이트 절이 없다 — 주기 · 방법 · 기록.
2. 새 판을 자동으로 알리는 장치가 없다(AL2023 은 알아서 올리지 않는다).
3. 정기 점검 탭에 서버 OS 줄이 없다.
4. 증적 대응표 2.10.8 이 관리 대상 자산만 다룬다 — K-ITAM 서버 줄이 없다.
5. 운영 AMI 미정 — Ubuntu 로 가면 ①의 확인 명령이 달라진다 [불확실].

## 5. 다음 걸음

1. 디자인 스레드와 상의 — 정기 점검 탭 매월 줄 "서버 OS 업데이트" 를 더하는 것이 13-249 범위 안인지, 완료 기록에 "이전 판 → 새 판" 을 적을 칸이 필요한지.
2. 범위 안이면 기획 판단으로 결정 줄 · 지적 개설(05-operations 절 · `os-update.sh` · `os-check` timer · 증적 대응표 1절 줄). 화면 · 범위가 바뀌면 결정 보드.
3. 운영 AMI 가 정해지면 2절 표에서 해당 줄만 남긴다(P-2 · `time-sync-survey.md` 와 함께).
