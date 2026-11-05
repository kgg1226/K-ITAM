// 여러 모듈의 api 가 함께 쓰는 입력 조각. 모듈끼리 zod 스키마를 주고받지 않게 여기에 둔다.
import { z } from 'zod'
import { isRealDay } from '@/core/domain/day'

/** 'YYYY-MM-DD'. 양식만 보지 않고 실제로 있는 날짜인지도 본다. */
export const zDay = z.string().refine(isRealDay, '있는 날짜가 아닙니다. YYYY-MM-DD 로 적습니다.')

/** 질의 문자열에서 받은 uuid. 값이 없으면 undefined 로 떨어뜨린다. */
export const zOptionalUuid = z.string().uuid().optional()
