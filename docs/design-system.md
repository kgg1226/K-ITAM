# 디자인 시스템

화면을 만들 때 이 문서의 토큰과 규격만 쓴다. 새 값이 필요하면 토큰을 먼저 추가한다.

## 방향

Wiz Technologies 의 화면 밀도와 정돈된 느낌을 참고했다. 핵심은 세 가지다.

- **배경에 단차를 두지 않는다.** 카드와 페이지 배경이 같은 색이고 테두리로만 구분한다.
- **본문을 순수 검정으로 쓰지 않는다.**
- **색은 의미가 있을 때만 쓴다.** 운영 상태에만 색을 주고 나머지는 회색이다.

## 색 토큰

```css
:root {
  /* 바탕 */
  --paper: #f3eadb;      /* 페이지 배경 */
  --surface: #fffcf6;    /* 카드 */
  --sunk: #ebe0cd;       /* 코드·보조 영역 */

  /* 글자 */
  --ink: #1a2238;        /* 본문 */
  --ink2: #53504b;       /* 보조 */
  --ink3: #857c70;       /* 흐림·캡션 */

  /* 선 */
  --line: #dccbb5;
  --line2: #c5b29a;      /* 진한 테두리 */

  /* 의미색 — 각각 글자용과 채움용 */
  --coral: #b03e3c;  --coralF: #f4dad7;   /* 위험·차단·교체 */
  --gold:  #8a650a;  --goldF:  #f8e6b8;   /* 경고·대기 */
  --green: #1f6b5f;  --greenF: #cfe6e1;   /* 정상·완료 */
  --navy:  #2f3a52;  --navyF:  #dee2eb;   /* 중립 강조 */
}
```

다크 모드는 `@media (prefers-color-scheme: dark)` 와 `[data-theme="dark"]` 양쪽에 같은 값을 선언한다.

```css
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }
:root[data-theme="dark"] { ... }
```

다크 값:

```css
--paper: #13151b;  --surface: #1b1e26;  --sunk: #23262f;
--ink: #efe6d6;    --ink2: #bcb2a2;     --ink3: #8a8275;
--line: #343843;   --line2: #4a4f5c;
--coral: #e8817b;  --coralF: #3b2322;
--gold:  #dfb155;  --goldF:  #362b15;
--green: #5fc0b0;  --greenF: #15302c;
--navy:  #9cabcc;  --navyF:  #242939;
```

## 타이포

| 역할 | 크기 | 굵기 |
|---|---|---|
| 페이지 제목 | 22px | 650 |
| 섹션 제목 | 16px | 650 |
| 본문 | 14px | 400 |
| 표 본문 | 13px | 400 |
| 표 머리글 | 10.5px | 600, 대문자, 자간 .07em |
| 캡션·보조 | 12.5px | 400, `--ink3` |

```css
--font: Pretendard, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
--mono: "SF Mono", ui-monospace, "Cascadia Mono", Consolas, monospace;
```

숫자가 열로 늘어서는 곳에 `font-variant-numeric: tabular-nums` 를 준다.

## 간격

4의 배수만 쓴다. 자주 쓰는 값: 4, 8, 12, 16, 20, 24, 32.

형제 요소는 `margin` 대신 flex·grid 의 `gap` 으로 띄운다.

## 상태 꼬리표

| 축 | 모양 |
|---|---|
| 운영 상태 | 색 있는 알약. `border-radius: 10px`, 12px 글자 |
| 사고 상태 | 색 있는 알약. `NONE` 이면 표시하지 않음 |
| 점검 표시 | 회색 알약 |
| 날짜 | 꼬리표 아님. 회색 글씨 |

| 상태 | 색 |
|---|---|
| 사용 중 | green |
| 초기화 대기 | gold |
| 재고 · 수리 | 중립 (테두리만) |
| 폐기 | sunk 배경, ink3 글자 |
| 분실 의심 · 조사 중 | gold |
| 분실 | coral |
| 실사 미확인 | gold |

**운영 상태만 색을 주고 나머지는 회색으로 두는 것이 원칙이다.** 전부 색을 쓰면 무엇이 급한지 안 보인다. 위 표에서 사고 상태에 색을 준 것은 사고가 실제로 급하기 때문이다.

## 좌석 사용률 막대

```css
--u0: #a8c8e8;  /* 60% 미만 — 연한 파랑 */
--u1: #5b8dc8;  /* 60~79 */
--u2: #d99a3c;  /* 80~94 */
--u3: #c0564a;  /* 95~100 */
--u4: #8e2a1e;  /* 초과 */
```

```ts
const seatClass = (p: number) =>
  p > 100 ? 'u4' : p >= 95 ? 'u3' : p >= 80 ? 'u2' : p >= 60 ? 'u1' : 'u0'
```

다크 모드 값:

```css
--u0: #5a7fa8;  --u1: #7aa6d8;  --u2: #e0ad5e;  --u3: #d4776a;  --u4: #b04a3c;
```

`이용자 / 총좌석` 숫자 아래에 작은 채움 막대를 둔다. 높이 4px.

**상한이 없는 플랜은 막대를 그리지 않는다.** `12 / 무제한` 으로 적고 막대 자리를 비운다 — 채울 기준이 없는데 막대를 그리면 사용률로 잘못 읽힌다. 이용자 수는 그대로 센다.

## D-day

```ts
const dayClass = (d: number | null) =>
  d === null ? '' : d <= 15 ? 'd3' : d <= 30 ? 'd2' : d <= 60 ? 'd1' : 'd0'

const dayText = (d: number | null) =>
  d === null ? '' : d >= 0 ? `D-${d}` : -d > 365 ? '보증 종료' : `D+${-d}`
```

| 범위 | 색 |
|---|---|
| 60일 초과 | `--ink3` |
| 31~60 | `--ink2` |
| 16~30 | `--gold` |
| 15일 이하 · 지남 | `--coral` |

만료일 아래에 작게 표시한다.

## 표

| 항목 | 값 |
|---|---|
| 레이아웃 | `table-layout: fixed` |
| 셀 패딩 | 7px 10px |
| 구분선 | 아래쪽만 1px `--line` |
| 머리글 | 배경 없음. 글자만 작고 흐리게 |
| 긴 값 | `white-space: nowrap; overflow: hidden; text-overflow: ellipsis` |
| 날짜·숫자 | `white-space: nowrap` |
| 넘침 | `overflow-x: auto` 컨테이너로 감쌈 |

행 전체를 누를 수 있게 하고 hover 에 `--sunk` 배경을 준다. 선택된 행은 `--greenF`.

## 버튼

| 종류 | 모양 |
|---|---|
| 주 동작 | `--green` 배경, `--on-fill` 글자 |
| 보조 | 테두리만, `--ink2` 글자 |
| 위험 | `--coral` 테두리와 글자 |
| 비활성 | 투명도 .5, 커서 not-allowed |

높이 32px, `border-radius: 6px`, 13px 글자.

`--on-fill` 은 색 채움 위에 올리는 글자색이다. 라이트에서는 흰색, 다크에서는 어두운 색이다 — 다크에서 `--green` 이 밝아지므로 흰 글자를 올리면 대비가 떨어진다. 리터럴 `#fff` 를 쓰지 않는다. 버튼 글자는 무엇이 일어나는지 적는다. "확인" 대신 "배정".

## 입력

높이 32px, 테두리 1px `--line2`, `border-radius: 6px`. 포커스에 `--green` 테두리. 라벨은 위에 12.5px `--ink2`.

오류는 입력 아래 12px `--coral` 글자로. 무엇이 잘못됐고 어떻게 고치는지 적는다.

## 카드

테두리 1px `--line`, `border-radius: 10px`, 패딩 20px, 배경 `--surface`.

**그림자를 쓰지 않는다.** 테두리로만 구분한다.

## 빈 상태

목록이 비면 무엇을 하면 되는지 적는다. "데이터가 없습니다" 만 쓰지 않는다.

```
등록된 자산이 없습니다.
[자산 등록] 또는 [CSV 가져오기] 로 시작하세요.
```

## 폰 너비

| 항목 | 값 |
|---|---|
| 기준 | 390px 에서 가로 스크롤 없음 |
| 좌우 여백 | 최소 16px |
| 사이드바 | 720px 아래에서 위로 접힘 |
| 표 | `overflow-x: auto` 로 감쌈 |
