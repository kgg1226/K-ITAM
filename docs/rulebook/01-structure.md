# 01 구조

## 폴더 배치

| 대상 | 위치 |
|---|---|
| 주소(URL) | `app/[locale]/...` |
| 기능 단위 | `modules/<이름>/` |
| 공통 규칙 | `core/domain/` |
| 공통 유스케이스 | `core/app/` |
| DB·외부 연동 | `core/infra/` |
| 공통 UI 컴포넌트 | `core/ui/` |
| 여러 모듈이 쓰는 라벨 | `core/locales/` (04-ui "라벨") |
| 스키마 | `prisma/schema/*.prisma` |
| Prisma 설정(연결·스키마 경로) | 루트 `prisma.config.ts` |
| 테스트 | 대상 옆 `*.test.ts` + `tests/arch`(구조) · `tests/app`(core 통합) + `e2e/`(브라우저) |

`src/` 폴더는 사용하지 않고 저장소 루트에 직접 배치한다.

## 모듈 하나의 구성

```
modules/<이름>/
├─ slot.ts       사이드바 항목 · 화면 경로 · 층 번호 등록
├─ reads.ts      다른 모듈에 공개하는 읽기 함수만
├─ visibility.ts 이 모듈이 가진 정보의 공개 범위 선언(있을 때만, 단계 U — 04-architecture)
├─ dto.ts        입출력 데이터의 타입
├─ service.ts    비즈니스 로직 + 객체 인가 + 트랜잭션
├─ api/          요청 검증 후 service 에 위임
├─ pages/        화면
├─ locales/      번역 문구
└─ tests/
```

모든 파일이 필수다. 구현할 내용이 없으면 빈 파일을 두고 이유를 주석으로 기재한다. **`api/` 는 예외다** — 요청을 처리하지 않는 모듈(화면 컴포넌트만 제공하는 `expiry` · `asset-map`)은 폴더를 생성하지 않는다. Git 은 빈 폴더를 추적하지 않는다(2026-11-25 리뷰 33).

## 모듈을 추가할 때

1. `modules/<이름>/` 에 위 여덟 항목을 생성한다.
2. `slot.ts` 에 `layer` 를 선언한다. 층은 CLAUDE.md 의 표를 따른다.
   화면이 여러 개면 `navs` 에 화면마다 항목을 선언한다. 누락된 화면은 라우트만 존재하고 메뉴에서 접근할 수 없다.
3. `modules/index.ts` 에 한 줄 추가한다.
4. 전용 테이블이 있으면 `prisma/schema/<이름>.prisma` 에 둔다. 파일 이름을 모듈 이름과 일치시킨다.
5. `npm run test:arch` 를 실행한다.

## 모듈을 제거할 때

1. `modules/<이름>/` 폴더를 삭제한다.
2. `modules/index.ts` 에서 해당 항목을 삭제한다.
3. `prisma/schema/<이름>.prisma` 를 삭제하고 마이그레이션을 만든다.
4. `npm run test:arch` 를 실행한다. 다른 모듈에 남은 참조가 있으면 이 단계에서 검출된다.

사이드바 항목과 번역은 자동으로 제거된다. 라우트는 `app/` 의 re-export 파일을 직접 삭제해야 제거된다(아래 "화면과 라우트 연결").

## 층 규칙

- 자기보다 **번호가 낮은 층**만 참조한다. 같은 층끼리의 참조도 금지한다.
- 다른 모듈을 호출할 때는 해당 모듈의 `reads.ts` 에 선언된 함수만 사용한다.
- **`reads.ts` 는 공개 함수가 반환하는 dto 타입도 함께 export 한다.** 타입을 export 하지 않으면 호출하는 모듈이 `dto.ts` 를 직접 import 하게 되어 층 검사에서 실패한다.
- **다른 모듈의** `service.ts` 를 import 하지 않는다. 같은 모듈 안에서는 제한 없이 호출할 수 있다.
- 쓰기 함수는 공개하지 않는다. 다른 모듈의 데이터를 변경해야 하면 `core/app` 의 유스케이스를 경유한다.

## core 의 예외

`core/slots.ts` 만 `@/modules` 를 import 할 수 있다. 다른 core 파일의 import 는 금지한다.

모듈에 속하지 않는 화면(로그인, 비밀번호 변경, 변경 이력)은 `core/slots.ts` 의 `coreNavs` 에 선언한다. 모듈 화면과 같은 목록에 병합되어 `order` 순으로 정렬된다.

## 화면과 라우트 연결

Next.js 는 파일시스템 기반 라우팅을 사용하므로 `slot.ts` 가 라우트를 생성할 수 없다. `app/` 에 **로직 없는 re-export 파일**을 둔다.

```ts
// app/[locale]/assets/page.tsx — 이 파일에는 로직을 쓰지 않는다
export { default } from '@/modules/lifecycle/pages/asset-list'
```

**`<html>` 과 `<body>` 는 `app/layout.tsx` 에만 있다.** Next.js App Router 의 필수 파일이며, `app/[locale]/layout.tsx` 에서 중복 렌더링하면 태그가 중첩된다. `[locale]` 레이아웃은 사이드바를 렌더링하는 `<div>` 만 반환한다.

`slot.ts` 의 `routes` 는 사이드바 링크를 생성하기 위한 선언이며, 실제 라우트는 위 파일이 정의한다. 두 값이 불일치하면 사이드바 링크가 404 를 반환한다.

**모듈을 제거할 때 이 re-export 파일도 함께 삭제한다.** 라우트는 자동으로 제거되지 않는다. 자동으로 제거되는 것은 사이드바 항목과 번역뿐이다.

## 모듈 밖에서 service 를 부르는 경우

`app/` 의 re-export 파일은 화면을 렌더링할 뿐이므로 service 를 호출하지 않는다. 화면에서 같은 모듈의 service 를 호출하는 것은 허용한다.

```ts
// modules/lifecycle/pages/asset-list.tsx — 같은 모듈이므로 허용
import { listAssets } from '../service'
```

**다른 모듈의** service 호출은 금지한다. 이 경우 해당 모듈의 `reads.ts` 를 사용한다.
