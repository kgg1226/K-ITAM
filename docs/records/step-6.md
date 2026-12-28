# 단계 6 — 접근 통제

`docs/roadmap.md` 의 단계 6 을 실제로 만드는 순서. 모듈 본보기와 복제 절차는 `step-2.md` 가 정본이므로 여기서 다시 적지 않는다.

완료 조건: **IP 제한을 켜고 끌 수 있고, 잘못 설정해도 15분 후 자동으로 풀린다.**

## 시작 전에 정해진 것

설계를 코드와 맞춰 보니 빈 자리가 드러났다. 사람이 정할 셋은 답을 받았고(2026-11-07), 나머지는 그 답에서 따라 나오는 것을 문서에 먼저 적었다.

| 무엇 | 정한 것 | 고친 문서 |
|---|---|---|
| 자동 차단 대상 | **IP 만.** 계정까지 막으면 시스템 운영자 이메일로 1초에 여섯 번 틀리는 것만으로 하나뿐인 시스템 운영자가 잠긴다(잠금 공격) | 03-flows 3 · 02-data-model |
| IP 제한 적용 범위 | **시스템 운영자만**(`scope = 'SUPERADMIN'`). 세션을 확인한 뒤 검사하고, 목록 밖 시스템 운영자 로그인은 비밀번호가 맞은 뒤 거부 | 03-flows 1·2 · 02-data-model |
| 기기 쿠키 추가 확인 | **하지 않는다.** 등록하고 로그인 이력에 "새 기기" 표시, 시스템 운영자의 새 기기면 알림. 수단은 메일·SSO 를 붙일 때 정한다 | 03-flows 1 |
| 출처 IP 를 읽는 곳 | `core/http/client-ip.ts` 하나. Better Auth 도 `X-Real-IP` 만 읽게 설정 — 기본값이 `X-Forwarded-For` 였다 | 03-flows 1 · 07-pitfalls 53 |
| 접근 통제 표의 위치 | `block`·`device_cookie` 도 core(`core-auth.prisma`). proxy 와 로그인 훅이 읽는다. 집행은 `core/app/access`, 화면·설정은 `ip-guard` 모듈 | 02-data-model |
| 거부 기록 범위 | 로그인 훅까지 온 시도만. 차단 IP 의 요청은 proxy 가 기록 없이 막는다 — 적으면 차단이 DB 쓰기 통로가 된다. 막힌 이유는 `block` 행이 기록이다 | 03-flows 1 |
| 몰림을 세는 곳 | **proxy, 메모리.** 구현하다 찾았다 — Better Auth 의 로그인 기본 제한(10초 3회)에 걸린 요청은 훅까지 오지 않아, 로그인 이력으로 세면 차단이 걸리지 않는다 | 03-flows 3 · 07-pitfalls 54 |
| 값 (R-9 에서 바뀜) | 단계 6 은 버스트 "1초 5회 초과" 였다. R-9(2026-11-07)에서 **로그인 10초 1회 · 버스트 1초 3회 이상 · 허용 목록 IP 는 버스트 제외**로 확정했다. 정본은 03-flows 1절 "로그인 속도" | 03-flows 1·3 |
| 해제·영구의 시각 | `block.releasedAt` 추가. `change_log` 에 `BLOCK_RELEASE`·`BLOCK_PERMANENT` | 02-data-model · 03-flows 3·6 |
| 확인 버튼의 이력 | `IP_GUARD_CONFIRM` 추가 | 03-flows 6 |
| 자동 원복·복구 스크립트의 이력 | `IP_GUARD_UPDATE`, `source = 'system'`, 수행자 없음 | 03-flows 2 |
| 현재 IP 를 모를 때 | 켜기 거부 | 03-flows 2 |
| 복구 스크립트 | `ip-allowlist:disable` 는 `package.json` 에만 있고 파일이 없었다. 만든다. 사무실 NAT 로 시스템 운영자 IP 까지 막힌 경우를 위해 `ip-block:release` 도 둔다 | 03-flows 2·3 |
| 낙관적 잠금 | `ip_setting`·`block` 에 `version`. 사람이 고치고, `ip_setting` 은 자동 원복도 고친다 | 02-data-model |
| 메뉴 | 로그인 이력(96), IP 제한은 그 탭 | 04-ui · screens |

## 호출 방향

```
proxy.ts ─────────┐
lib/auth.ts 훅 ───┼→ core/app/access   차단 IP 검사 · 시스템 운영자 IP 검사 · 로그인 기록 · 기기 · 자동 차단 · 자동 원복
                  │        └→ core/infra (Prisma)
modules/ip-guard (2) ─→ core/app/access  캐시 비우기
       service       ─→ core 표 (ip_setting · ip_allowlist · block · login_log · device_cookie)
```

`ip-guard` 는 다른 모듈을 읽지 않는다. 층 2 인 것은 CLAUDE.md 의 표를 따른 것이다.

## 순서

| 조각 | 내용 | 끝났다고 보는 기준 |
|---|---|---|
| 6-A | 스키마(`block`·`device_cookie`·`login_log` 두 칸·`version` 둘) · IP 읽는 곳 하나 · Better Auth 헤더 · 가드 | 마이그레이션이 빈 DB 에 올라가고, 헤더를 직접 읽는 파일을 넣으면 가드가 빨개짐 |
| 6-B | IP 제한 설정 — service·api·화면·15분 유예·자동 원복·설정 권유 띠·복구 스크립트 | 켜고 끌 수 있고, 확인하지 않으면 15분 뒤 풀림. 자기 IP 를 빼는 저장은 거부됨 |
| 6-C | 로그인 이력·기기 쿠키·자동 차단·해제·영구 | 로그인 성공·실패·거부가 화면에 뜨고, 1초 6회면 그 IP 가 403, 해제하면 다시 들어옴 |

## 검증할 때

검증 환경에는 nginx 가 없어 `X-Real-IP` 를 채울 주체가 없다. 브라우저 확인과 e2e 는 요청에 `X-Real-IP` 를 직접 실어 nginx 를 흉내 낸다. **이것은 흉내이고 운영의 nginx 를 확인한 것이 아니다** — 05-operations 의 "검증 범위 밖" 그대로다.

15분 유예는 기다리지 않는다. db 테스트는 `pendingUntil` 을 과거로 둔 행으로 원복을 확인한다.
