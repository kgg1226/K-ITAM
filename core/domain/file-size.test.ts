import { describe, expect, it } from 'vitest'
import { fileSize } from './file-size'

describe('파일 크기 표기', () => {
  it('B · KB · MB 로 줄인다', () => {
    expect(fileSize(0)).toBe('0 B')
    expect(fileSize(1023)).toBe('1023 B')
    expect(fileSize(1536)).toBe('1.5 KB')
    expect(fileSize(10 * 1024 * 1024)).toBe('10.0 MB')
  })
})
