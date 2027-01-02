// service 가 던지고 api 가 상태 코드로 옮긴다.
// core/domain 이므로 외부 라이브러리를 쓰지 않는다.

/** 없음. 권한 없음과 같은 응답으로 내보낸다. */
export class NotFound extends Error {
  constructor(id?: string) {
    super(id ? `없음: ${id}` : '없음')
    this.name = 'NotFound'
  }
}

/** 권한 없음. 404 로 내보낸다 — 존재 여부를 드러내지 않는다. */
export class Forbidden extends Error {
  constructor() {
    super('권한 없음')
    this.name = 'Forbidden'
  }
}

/** 상태 전이 불가·참조 남음. 409 로 내보낸다. */
export class Conflict extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Conflict'
  }
}

/**
 * 영향이 있는 동작을 확인 표시 없이 요청했다(rulebook 04-ui "확인 창", 03-decisions 13-431 · 리뷰 R-389). Conflict 이므로 409 이고,
 * 본문에 영향 줄(숫자는 서버가 계산한 것)을 싣는다 — 화면은 그 줄로 확인 창을 열고, 실행하면 확인 표시(`?confirm=1`)를 붙여 다시 보낸다.
 * 데이터는 바꾸지 않는다. 영향이 0이면 던지지 않는다.
 */
export class NeedsConfirm extends Conflict {
  constructor(readonly lines: string[]) {
    super('영향이 있어 확인이 필요합니다.')
    this.name = 'NeedsConfirm'
  }
}

/** 확인 표시가 없고 영향 줄이 있으면 던진다 — service 가 트랜잭션 안에서 영향을 센 뒤 부른다 */
export function requireConfirm(confirmed: boolean, lines: readonly (string | null | false | undefined)[]): void {
  const shown = lines.filter((l): l is string => typeof l === 'string' && l !== '')
  if (!confirmed && shown.length > 0) throw new NeedsConfirm(shown)
}

/** 409 본문에 싣는 겹친 자산 — 이 세 칸만 내보낸다(절대 규칙 2) */
export type DuplicateAssetDto = { field: 'assetNo' | 'serial'; id: string; assetNo: string }

/**
 * 자산번호 · 시리얼이 이미 다른 자산에 있다. Conflict 이므로 409 이고, 본문에 그 자산의 id · 자산번호를 싣는다(screens "자산
 * 등록·수정" — "기존 자산으로 이동할지 그대로 편집할지 묻는다", 리뷰 R-65 다). 자산 조회는 로그인한 누구나라(07-permissions) 새로
 * 드러나는 것이 없다 — 문장에도 이미 그 자산번호가 있었다. 폐기한 자산도 같다(상세로 가는 링크만 쓴다).
 */
export class DuplicateAsset extends Conflict {
  readonly duplicate: DuplicateAssetDto

  constructor(message: string, duplicate: DuplicateAssetDto) {
    super(message)
    this.name = 'DuplicateAsset'
    this.duplicate = duplicate
  }
}

/**
 * 상태 전이를 표가 막음. Conflict 이므로 409 로 내보낸다(리뷰 50).
 *
 * 화면의 말은 여기서 만들지 않는다 — core/domain 은 core/locales 를 읽지 못한다(절대 규칙 5 · tests/arch/layer).
 * 무엇을 하려 했는지(action) · 지금 상태(from) · 그 일을 할 수 있는 상태(allowed)를 코드로만 싣고,
 * api 의 응답 한 곳(core/http/respond.ts)이 core/locales 의 `transitionText` 로 문장을 만든다.
 * `message` 에는 상태 코드를 넣지 않는다 — 다른 길로 새어도 영문 코드가 화면에 나가지 않는다.
 */
export class TransitionDenied extends Conflict {
  readonly subject: 'asset' | 'person'
  readonly action: string
  readonly from: string
  readonly allowed: readonly string[]
  /** 사고 상태 때문에 막혔을 때만 — 운영 상태는 맞지만 분실 처리 중이다 */
  readonly incident: string | null
  /** 그 사고의 종류 — 분실 외 종류는 거절 안내가 "사고 · 악성코드" 로 적는다(13-412 · 리뷰 R-366) */
  readonly incidentKind: string | null

  constructor(
    subject: 'asset' | 'person', action: string, from: string, allowed: readonly string[], incident: string | null = null,
    incidentKind: string | null = null,
  ) {
    super('지금 상태에서는 할 수 없는 처리입니다.')
    this.name = 'TransitionDenied'
    this.subject = subject
    this.action = action
    this.from = from
    this.allowed = allowed
    this.incident = incident
    this.incidentKind = incidentKind
  }
}

/**
 * 입력 오류. 400 으로 내보낸다. zod 밖에서 형식을 거를 때 쓴다.
 * `field` 는 틀린 칸의 요청 키(예 `purchasedAt`) — 화면이 그 칸에 `aria-invalid` 를 켜고 초점을 옮긴다(03-decisions 13-427 · 리뷰 R-384). 값은 싣지 않는다.
 */
export class Invalid extends Error {
  readonly field: string | undefined
  constructor(message: string, field?: string) {
    super(message)
    this.name = 'Invalid'
    this.field = field
  }
}
