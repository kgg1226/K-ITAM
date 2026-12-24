# 지원 종료 OS 기기의 업그레이드 가능 여부 자동 판정 — 조사

> v0.1 · 2026-12-25 · 기획 후보 P-101 의 첫 걸음(`planning-backlog.md`). P-98 ~ P-100 을 결정 보드에 올린 뒤 만드는 이유 ①(정보 · 수명 · 갱신 주기 · 비용을 한곳에서)에서 다시 찾은 후보다. 코드 · 화면은 변경하지 않는다.

## 1. 지금 하는 일

- 보안 지원 종료 화면(03-flows 7, screens `/eol`)은 지원이 끝난 OS 의 자산을 "OS 업그레이드 필요" 와 "기기 교체" 로 나눈다. 나누는 기준은 **하드웨어 상위 OS 지원**(`hw_support` — 모델별 최대 OS)이다.
- `hw_support` 는 운영자가 모델마다 직접 등록한다. 02-data-model 은 "자동화할 공개 API 가 없다" 고 적었다. 모델이 등록되지 않은 자산은 판정 보류(`HOLD`)로 남고, 조치 목록(업그레이드 · 교체)에 오르지 않는다(`modules/eol/reads.ts`).
- 그래서 지원 종료 OS 기기가 있어도 운영자가 모델을 하나씩 찾아 등록하기 전에는 보안 지원 종료 화면의 교체 · 업그레이드 건수가 실제보다 적게 나온다. 같은 모델이라도 메모리 · 저장 공간 · 보안 칩 설정이 달라 업그레이드 가능 여부가 기기마다 다를 수 있는데, 모델 단위 값으로는 이것을 구분하지 못한다.
- 설치 OS 버전은 13-278 · R-231 로 PC 관리 프로그램에서 매일 자동 갱신된다. 업그레이드 가능 여부만 직접 입력으로 남아 있다.

## 2. 읽는 길 (1차 문서)

| 공급자 | 값 | 권한 | 출처 |
|---|---|---|---|
| Microsoft Intune | 기기별 `upgradeEligibility`(`upgraded` · `unknown` · `notCapable` · `capable`)와 실패 항목(`ramCheckFailed` · `storageCheckFailed` · `processorCoreCountCheckFailed` · `processorSpeedCheckFailed` · `tpmCheckFailed` · `secureBootCheckFailed` · `processorFamilyCheckFailed` · `processor64BitCheckFailed` · `osCheckFailed`), `serialNumber` · `model` · `osVersion`. v1.0, 모두 읽기 전용 | `DeviceManagementManagedDevices.Read.All` — R-231 과 같음 | [userExperienceAnalyticsWorkFromAnywhereDevice](https://learn.microsoft.com/en-us/graph/api/resources/intune-devices-userexperienceanalyticsworkfromanywheredevice) · [List metricDevices](https://learn.microsoft.com/en-us/graph/api/intune-devices-userexperienceanalyticsworkfromanywheredevice-list?view=graph-rest-1.0) |
| Jamf Pro (macOS) | 해당 값 없음. macOS 지원 모델은 운영체제 배포처가 판마다 문서로만 공개한다 [불확실 — 조회 API 를 찾지 못함] | — | — |

- 경로는 `GET /deviceManagement/userExperienceAnalyticsWorkFromAnywhereMetrics/{id}/metricDevices` 다. 새 권한 · 새 연동 설정은 없다.
- 조건(1차 문서 [Work from anywhere report](https://learn.microsoft.com/EN-US/MEM/analytics/work-from-anywhere)):
  - 값은 "Windows 11 최소 시스템 요구 사항" 기준이다. 문서는 판정 대상을 "the latest version of windows" 로 적는다.
  - 기기가 Intune(또는 공동 관리) 등록 기기이고, 설치처가 **엔드포인트 분석 데이터 수집 정책**을 켰으며, 최근 29일 안에 이벤트를 올린 기기만 나온다. 비활성 기기는 `unknown` 이다.
  - 갱신 주기는 문서에 없다 [불확실 — 개발 때 실측].
- 일련번호가 있으므로 R-231 과 같은 방식으로 원장 자산과 맞춘다(일련번호 완전 일치만).

## 3. 안

| 안 | 무엇 | 운영자 일 | 개발 규모 |
|---|---|---|---|
| A. 기기별 자동 판정(권고 후보) | 매일 수집 때 Windows 기기의 `upgradeEligibility` 를 함께 받는다. `capable` 이면 "OS 업그레이드 필요", `notCapable` 이면 "기기 교체" 로 판정하고 실패 항목을 이유로 남긴다. `unknown` 이거나 값이 없는 기기 · macOS 는 지금처럼 모델별 `hw_support` 로 판정한다. 자동 판정은 직접 등록한 모델 값보다 앞선다 | 줄임 — Windows 모델을 하나씩 등록하는 일이 없어진다. 교체 판정 확인(`eol_review`)은 그대로 한 번 한다 | 중간 — 수집 값 하나 · 판정 순서 · 화면 표시 |
| B. 모델별 값을 자동으로 채움 | 수집한 기기 값을 모델별로 모아 `hw_support` 를 채운다 | 줄임 | 중간 — 같은 모델에 결과가 섞이면 정할 규칙이 필요하다 |
| C. 지금대로 | 운영자가 모델마다 등록한다 | 같음 | 없음 |

- B 는 같은 모델에 `capable` 과 `notCapable` 이 섞일 때 어느 쪽으로 정할지 규칙이 필요하고, 섞인다는 것 자체가 모델 단위 값이 틀리다는 뜻이라 권고하지 않는다.
- 교체 판정은 예산이 걸리므로 벤더 문서로 한 번 확인한다는 기존 규칙(03-flows 7 "교체 판정은 확인 기록을 남긴다")은 A 에서도 그대로 둔다. 자동 판정이 확인을 대신하지 않는다.

## 4. 실효성 검증 (후보 목록 "진행 규칙" 여섯 항목)

| 항목 | 판단 | 근거 |
|---|---|---|
| 1. 실제 사용 장면 | 통과 | 지원 종료 OS(예: 연장 보안 업데이트로 버티는 Windows 10) 기기가 남은 설치처의 운영자가 다음 해 교체 예산을 세우려고 보안 지원 종료 화면을 연다. 지금은 모델을 모두 등록해야 교체 대수가 나온다 |
| 2. 없을 때의 피해와 근거 | 조건부 통과 | 등록 안 된 모델은 판정 보류로 목록에 오르지 않아 교체 · 업그레이드 건수가 실제보다 적게 나온다(`modules/eol/rules.ts` 의 `HOLD`). 재무 개요의 교체 예상가는 내용연수(`eolUntil`) 기준이라 이 판정과 무관하다. 다만 Windows 10 기기를 모두 교체한 설치처에서는 다음 큰 판 변경 전까지 쓸 일이 적다 |
| 3. 수동 입력 없이 유지 | 통과 (Windows) | 매일 수집으로 갱신된다. macOS 는 직접 등록이 남는다 |
| 4. 작은 설치처에서도 쓸 일 | 조건부 통과 | Intune 을 쓰고 엔드포인트 분석 데이터 수집을 켠 설치처만 값이 나온다. 그 밖의 설치처는 지금과 같다 |
| 5. 기존 기능으로 부족함 | 통과 | `hw_support` 는 모델 단위 직접 입력이고, 같은 모델 안의 차이를 구분하지 못한다 |
| 6. 운영자 일이 늘지 않음 | 통과 | 새 정기 점검 줄 · 새 입력 칸이 없다. 모델 등록 일이 줄어든다 |

- 결론: **조건부 통과 · 연동을 켠 설치처에만 보임(별도 켜고 끄기 없음)**. 만드는 이유 ①(수명 · 비용을 한곳에서), 운영자 일 줄임.

## 5. 다음 걸음

- 디자인 스레드와 상의: ① 보안 지원 종료 표에서 자동 판정을 어떻게 구분해 보일지(예: 판정 옆 회색 "자동" 태그, 이유는 title) ② 실패 항목 이름을 화면 말로 옮기는 방식(메모리 · 저장 공간 · 보안 칩 · 보안 부팅 · 프로세서) ③ 판정 보류 건수 칸의 변화 ④ 결정 보드 "지금" · 안 장면.
- 화면이 바뀌므로 합의 뒤 **결정 보드 필요 — 질문: 지원 종료 OS 기기의 업그레이드 가능 여부를 PC 관리 프로그램 값으로 자동 판정할지**.
