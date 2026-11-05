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

/** 입력 오류. 400 으로 내보낸다. zod 밖에서 형식을 거를 때 쓴다. */
export class Invalid extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Invalid'
  }
}
