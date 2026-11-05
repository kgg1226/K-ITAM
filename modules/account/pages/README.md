# 화면은 단계 4-D 에서 만든다

`docs/implementation/step-4.md` 의 순서대로 표와 service 를 먼저 만들었다.
이 모듈이 소유할 화면은 둘이다.

| 화면 | 경로 |
|---|---|
| 계정 관리 (회수 대기 포함) | `/[locale]/accounts` |
| 공용계정 | `/[locale]/accounts/shared` |

소프트웨어 현황·상세는 좌석과 비용을 함께 보여주는 조합 화면이므로 `cost`(층 2)가 소유한다.
