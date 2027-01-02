import { describe, expect, it } from 'vitest'
import { screenSources } from './source-text'

/**
 * 바이트를 글자로 해석하는 위치(03-decisions 13-445 · 리뷰 R-415). CSV 가져오기 다섯 종류(자산 · 임직원 · 교육 이수 · 구매 정보 · 원격 접속 기록)는
 * `core/domain/csv/decode.ts` 의 `decodeCsv` 하나로 해석한다 — 종류마다 해석기를 두면 한 곳만 CP949 를 받는다.
 * 해석한 형식이 필요한 자산 · 임직원(CP949 에 없는 글자의 판정, 리뷰 R-422)은 같은 파일의 `decodeCsvBytes` 를 부른다.
 * `new TextDecoder` 는 아래 표의 파일에서만 허용한다. 표의 파일은 CSV 가 아닌 바이트를 읽는다.
 */
const DECODERS: Record<string, string> = {
  'core/domain/csv/decode.ts': 'CSV 가져오기의 공용 해석 함수(UTF-8)',
  'core/domain/csv/cp949.ts': 'CSV 가져오기의 CP949 해석(KS X 1001 영역의 표 · UTF-16 조립)',
  'core/domain/attachment-kind.ts': '첨부 zip 안의 파일 이름(형식 판정)',
  'core/domain/access/attestation.ts': '패스키 등록 응답의 CBOR 글자',
  'modules/asset-map/rules.ts': '구성도 파일 앞부분의 형식 판정(XML · SVG)',
}
const IMPORT_READERS = [
  'modules/integrity/service.ts', 'modules/directory/service.ts', 'modules/cost/service.ts', 'modules/ip-guard/service.ts',
]

describe('CSV 의 해석은 공용 함수 하나', () => {
  const sources = screenSources((_file, raw) => /TextDecoder|decodeCsv/.test(raw))

  it('new TextDecoder 는 표의 파일에서만 쓴다', () => {
    const bad = sources.filter(({ file, text }) => /new TextDecoder\b/.test(text) && !(file in DECODERS)).map((s) => s.file)
    expect(bad).toEqual([])
  })

  it('표의 파일이 실제로 쓴다 — 쓰지 않게 되면 표에서 뺀다', () => {
    const unused = Object.keys(DECODERS).filter((f) => !sources.some((s) => s.file === f && /new TextDecoder\b/.test(s.text)))
    expect(unused).toEqual([])
  })

  it('가져오기 네 모듈이 decodeCsv 또는 decodeCsvBytes 를 부른다', () => {
    const missing = IMPORT_READERS.filter((f) => !sources.some((s) => s.file === f && /\bdecodeCsv(?:Bytes)?\(/.test(s.text)))
    expect(missing).toEqual([])
  })
})
