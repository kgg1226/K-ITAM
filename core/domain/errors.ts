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

  constructor(
    subject: 'asset' | 'person', action: string, from: string, allowed: readonly string[], incident: string | null = null,
  ) {
    super('지금 상태에서는 할 수 없는 처리입니다.')
    this.name = 'TransitionDenied'
    this.subject = subject
    this.action = action
    this.from = from
    this.allowed = allowed
    this.incident = incident
  }
}

/** 입력 오류. 400 으로 내보낸다. zod 밖에서 형식을 거를 때 쓴다. */
export class Invalid extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Invalid'
  }
}
