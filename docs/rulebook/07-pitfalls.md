# 07 자주 하는 실수

익숙한 패턴으로 돌아가다가 생기는 것들이다. 코드를 쓰기 전에 훑는다.

## 문서 구성

번호는 변경하지 않는다. 새 항목은 가장 큰 번호 + 1 로 해당 문서 끝에 추가하고 이 표에 한 행을 더한다.

| 번호와 실수 | 문서 |
|---|---|
| 1 api 에서 Prisma 직접 호출 | `07-pitfalls-code.md` |
| 2 상태만 바꾸고 이력을 안 남김 | `07-pitfalls-code.md` |
| 3 Prisma 객체를 화면으로 그대로 | `07-pitfalls-code.md` |
| 4 core/domain 에서 라이브러리 import | `07-pitfalls-code.md` |
| 5 모듈의 service 를 직접 호출 | `07-pitfalls-code.md` |
| 6 트랜잭션 안에서 알림 발송 | `07-pitfalls-code.md` |
| 7 객체 인가 누락 | `07-pitfalls-code.md` |
| 8 날짜를 문자열로 | `07-pitfalls-code.md` |
| 9 상태값을 문자열 리터럴로 흩뿌림 | `07-pitfalls-code.md` |
| 10 로그에 개인정보 | `07-pitfalls-code.md` |
| 11 X-Forwarded-For 를 읽음 | `07-pitfalls-code.md` |
| 12 middleware.ts 를 만듦 | `07-pitfalls-ui.md` |
| 13 설계에 없는 테이블을 만듦 | `07-pitfalls-code.md` |
| 14 모듈 파일을 빠뜨림 | `07-pitfalls-code.md` |
| 15 비밀번호 강제 변경을 proxy 로 잠가버림 | `07-pitfalls-ui.md` |
| 16 인증 상태가 바뀐 직후 router.push | `07-pitfalls-ui.md` |
| 17 proxy 매처에서 _next 를 일부만 제외 | `07-pitfalls-ui.md` |
| 18 Better Auth 의 이메일 형식과 trusted origin | `07-pitfalls-ui.md` |
| 19 Prisma 7 에서 마이그레이션 폴더를 못 찾음 | `07-pitfalls-code.md` |
| 20 마이그레이션 폴더를 미래 날짜로 만듦 | `07-pitfalls-code.md` |
| 21 입력 형식 오류를 Conflict 로 던짐 | `07-pitfalls-code.md` |
| 22 dto 에 version 을 넣지 않아 수정이 불가능해짐 | `07-pitfalls-code.md` |
| 23 테스트에서 TRUNCATE ... CASCADE | `07-pitfalls-test.md` |
| 24 `upsert` 의 `update` 를 비워 두고 카운터를 올림 | `07-pitfalls-code.md` |
| 25 `take` 로 묶음을 끊고 조건을 뒤에서 걸러냄 | `07-pitfalls-code.md` |
| 26 "오늘" 을 UTC 로 셈 | `07-pitfalls-code.md` |
| 27 화면이 걸러낸 것을 service 가 다시 보지 않음 | `07-pitfalls-code.md` |
| 28 화면 버튼 목록이 막다른 길을 만듦 | `07-pitfalls-ui.md` |
| 29 `<>` 에 key 를 줌 | `07-pitfalls-ui.md` |
| 30 relation 이 있으니 `include` 로 읽어도 된다고 생각함 | `07-pitfalls-code.md` |
| 31 층 번호를 여러 곳에 복사함 | `07-pitfalls-code.md` |
| 32 제약 테스트가 "어떤 오류든" 통과로 봄 | `07-pitfalls-test.md` |
| 33 표를 추가하고 `cleanDb` 에 넣지 않음 | `07-pitfalls-test.md` |
| 34 조회를 404 로 숨기고 쓰기는 403 으로 답함 | `07-pitfalls-code.md` |
| 35 표를 늘리고 CHECK 를 한쪽만 봄 | `07-pitfalls-code.md` |
| 36 되돌릴 때 남긴 몫을 잔액에서 빼지 않음 | `07-pitfalls-code.md` |
| 37 같은 모듈의 DELETE 가 서로 다른 약속을 가짐 | `07-pitfalls-code.md` |
| 38 등록할 길 없는 화면 | `07-pitfalls-ui.md` |
| 39 손으로 눌러 본 것은 저장소에 남지 않는다 | `07-pitfalls-test.md` |
| 40 id 가 둘인 dto | `07-pitfalls-code.md` |
| 41 건너뛴 검사는 가드가 아니다 | `07-pitfalls-test.md` |
| 42 `overflow-x: auto` 가 넓은 표를 가두지 못한다 | `07-pitfalls-ui.md` |
| 43 가드가 생성된 클라이언트를 읽어 조용히 통과함 | `07-pitfalls-test.md` |
| 44 고정 날짜를 적은 테스트는 그날이 지나면 깨진다 | `07-pitfalls-test.md` |
| 45 층 검사가 `prisma.남의표` 를 보지 않음 | `07-pitfalls-test.md` |
| 46 손으로 적은 미래 날짜 마이그레이션이 뒤에 만든 것을 깨뜨림 | `07-pitfalls-test.md` |
| 47 로그인 성공을 레이아웃으로 판정함 | `07-pitfalls-ui.md` |
| 48 메뉴가 원칙과 다르게 늘어남 | `07-pitfalls-ui.md` |
| 49 시드가 만들 수 있지만 로그인할 수 없는 계정 | `07-pitfalls-ui.md` |
| 50 선언하지 않은 CSS 변수는 조용히 투명이 된다 | `07-pitfalls-ui.md` |
| 51 참조한다고 적은 것과 실제 값이 달랐다 | `07-pitfalls-ui.md` |
| 52 공유할 자리가 없어 모듈마다 각자 만듦 | `07-pitfalls-ui.md` |
| 53 라이브러리가 출처 IP 를 다른 헤더에서 읽음 | `07-pitfalls-code.md` |
| 54 라이브러리 제한이 먼저 걸려 우리 차단이 죽은 코드가 됨 | `07-pitfalls-code.md` |
| 55 가드 범위 밖 파일에 쓰기를 둠 | `07-pitfalls-test.md` |
| 56 가드가 판정 못 한 입력을 그냥 넘김 — 침묵이 통과처럼 보임 | `07-pitfalls-test.md` |
| 57 정책을 부르는 것과 막는 것은 다름 | `07-pitfalls-code.md` |
| 58 정해지지 않은 순서·환경에 기대는 테스트 | `07-pitfalls-test.md` |
| 59 PostgreSQL 18 이미지를 옛 데이터 경로에 묶음 | `07-pitfalls-deploy.md` |
| 60 컨테이너에서 `node --env-file=.env` 가 죽음 | `07-pitfalls-deploy.md` |
| 61 busybox `date` 가 시각을 못 읽어 조용히 0 이 됨 | `07-pitfalls-deploy.md` |
| 62 서버가 자기 자신을 부르는 요청이 프록시를 탐 | `07-pitfalls-deploy.md` |
| 63 복구 스크립트가 중간에 멈추면 앱이 내려간 채 남음 | `07-pitfalls-deploy.md` |
| 64 `npm prune --omit=dev` 가 테스트 도구를 남김 — 운영 이미지의 패키지는 모두 취약점 관리 대상 | `07-pitfalls-deploy.md` |
| 65 `--omit=optional` 이 Next 의 네이티브 바이너리를 지움 — 아웃바운드가 열린 곳에서는 보이지 않음 | `07-pitfalls-deploy.md` |
| 66 `>> /dev/stdout` 에 쓴 줄이 조용히 사라짐 | `07-pitfalls-deploy.md` |
| 67 모듈을 만들고 `modules/index.ts` 에 넣지 않음 — 메뉴와 예약 작업이 오류 없이 사라짐 | `07-pitfalls-code.md` |
| 68 가드가 수신자 이름 하나만 봄 — `tx.` 로 가는 접근 63%가 판정 밖 | `07-pitfalls-test.md` |
| 69 "확정" 이라고 적은 용어가 화면에 반영되지 않은 채 남음 — 이름과 뜻이 따로 감 | `07-pitfalls-ui.md` |
| 70 이름 변경은 삭제와 같다 — 운영 뒤에는 두 번에 나눈다 | `07-pitfalls-code.md` |
| 71 가드가 본 것은 상태 라벨뿐인데 "화면이 어긋나면 빨개진다" 고 적음 | `07-pitfalls-test.md` |
| 72 상태 코드 하나로 이유를 짐작함 — 403 을 전부 "허용되지 않은 네트워크" 로 보임 | `07-pitfalls-ui.md` |
| 73 같은 표를 두 모듈이 따로 그림 — 한쪽에만 기능이 생김 | `07-pitfalls-ui.md` |
| 74 라이브러리가 기본으로 여는 길 — 켜지 않은 가입이 열려 있었음 | `07-pitfalls-code.md` |
| 75 개발 도구 안내서를 받은 그대로 씀 — 판이 바뀌고 검색어가 나가고 감사 결과가 새어 나감 | `07-pitfalls-deploy.md` |
| 76 e2e 가 헤더 없는 문맥에서 비밀번호를 바꿈 — 다른 테스트와 한 속도 제한 버킷을 나눠 씀 | `07-pitfalls-test.md` |
| 77 대상 수에 상한이 없는 반복 저장을 기본 제한 시간의 트랜잭션에 넣음 | `07-pitfalls-code.md` |
