# 01 구조

## 폴더 배치

| 무엇 | 어디 |
|---|---|
| 주소(URL) | `app/[locale]/...` |
| 기능 단위 | `modules/<이름>/` |
| 공통 규칙 | `core/domain/` |
| 공통 유스케이스 | `core/app/` |
| DB·외부 연동 | `core/infra/` |
| 공통 화면 부품 | `core/ui/` |
| 여러 모듈이 쓰는 라벨 | `core/locales/` (04-ui "라벨") |
| 스키마 | `prisma/schema/*.prisma` |
| Prisma 설정(연결·스키마 경로) | 루트 `prisma.config.ts` |
| 테스트 | 대상 옆 `*.test.ts` + `tests/arch` + `tests/e2e` |

`src/` 는 쓰지 않는다. 루트에 바로 둔다.

## 모듈 하나의 구성

```
modules/<이름>/
├─ slot.ts       사이드바 항목 · 화면 경로 · 층 번호 등록
├─ reads.ts      다른 모듈에 공개하는 읽기 함수만
├─ visibility.ts 이 모듈이 가진 정보의 공개 범위 선언(있을 때만, 단계 U — 04-architecture)
├─ dto.ts        주고받을 값의 모양
├─ service.ts    비즈니스 로직 + 객체 인가 + 트랜잭션
├─ api/          요청을 받아 service 로 넘김
├─ pages/        화면
├─ locales/      번역 문구
└─ tests/
```

파일이 하나라도 빠지면 안 된다. 쓸 내용이 없으면 빈 파일을 두고 주석으로 이유를 적는다. **`api/` 는 예외다** — 받는 요청이 없는 모듈(조각만 내는 `expiry` · `asset-map`)은 폴더를 두지 않는다. git 은 빈 폴더를 담지 않는다(2026-11-25 리뷰 33).

## 모듈을 추가할 때

1. `modules/<이름>/` 에 위 여덟 개를 만든다.
2. `slot.ts` 에 `layer` 를 선언한다. 층은 CLAUDE.md 의 표를 따른다.
   화면이 여러 개면 `navs` 에 여러 줄을 적는다. 한 줄만 적으면 나머지 화면은 라우트만 있고 들어갈 길이 없다.
3. `modules/index.ts` 에 한 줄 추가한다.
4. 전용 테이블이 있으면 `prisma/schema/<이름>.prisma` 에 둔다. 파일 이름을 모듈 이름과 맞춘다.
5. `npm run test:arch` 를 돌린다.

## 모듈을 제거할 때

1. `modules/<이름>/` 폴더를 지운다.
2. `modules/index.ts` 에서 한 줄을 뺀다.
3. `prisma/schema/<이름>.prisma` 를 지우고 마이그레이션을 만든다.
4. `npm run test:arch` 를 돌린다. 다른 모듈이 참조하고 있었다면 여기서 잡힌다.

사이드바 항목·라우트·번역은 자동으로 사라진다. 따로 지울 것이 없다.

## 층 규칙

- 자기보다 **낮은 번호**만 참조한다. 같은 층끼리도 금지.
- 다른 모듈을 부를 때는 그 모듈의 `reads.ts` 에 선언된 함수만 쓴다.
- **`reads.ts` 는 공개 함수가 돌려주는 dto 타입도 함께 내보낸다.** 타입을 내보내지 않으면 상대 모듈이 `dto.ts` 를 직접 import 하게 되고 층 검사에서 막힌다.
- **다른 모듈의** `service.ts` 를 import 하지 않는다. 자기 모듈 안에서는 자유롭게 부른다.
- 쓰기는 공개하지 않는다. 다른 모듈의 데이터를 바꿔야 하면 `core/app` 을 거친다.

## core 의 예외

`core/slots.ts` 만 `@/modules` 를 import 한다. 다른 core 파일은 금지다.

모듈에 속하지 않는 화면(로그인, 비밀번호 변경, 변경 이력)은 `core/slots.ts` 의 `coreNavs` 에 적는다. 모듈 화면과 같은 목록에서 `order` 로 정렬된다.

## 화면과 라우트 연결

Next.js 는 파일시스템 라우팅이라 `slot.ts` 가 라우트를 만들 수 없다. `app/` 에 **얇은 re-export 파일**을 둔다.

```ts
// app/[locale]/assets/page.tsx — 이 파일에는 로직을 쓰지 않는다
export { default } from '@/modules/lifecycle/pages/asset-list'
```

**`<html>` 과 `<body>` 는 `app/layout.tsx` 에만 있다.** Next.js App Router 의 필수 파일이고, `app/[locale]/layout.tsx` 가 또 렌더하면 중첩된다. `[locale]` 쪽은 사이드바를 그리는 `<div>` 만 반환한다.

`slot.ts` 의 `routes` 는 사이드바 링크를 만들기 위한 선언일 뿐이고, 실제 라우트는 위 파일이 만든다. 둘이 어긋나면 사이드바 링크가 404 로 간다.

**모듈을 제거할 때 이 re-export 파일도 함께 지운다.** 라우트는 자동으로 사라지지 않는다. 사이드바 항목과 번역만 자동으로 사라진다.

## 모듈 밖에서 service 를 부르는 경우

`app/` 의 re-export 파일은 화면을 렌더링할 뿐이므로 service 를 부르지 않는다. 화면 안에서 자기 모듈의 service 를 부르는 것은 허용된다.

```ts
// modules/lifecycle/pages/asset-list.tsx — 같은 모듈이므로 허용
import { listAssets } from '../service'
```

금지되는 것은 **다른 모듈의** service 를 부르는 것이다. 그때는 상대 모듈의 `reads.ts` 를 쓴다.
