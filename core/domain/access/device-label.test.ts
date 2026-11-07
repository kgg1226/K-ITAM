import { describe, expect, it } from 'vitest'
import { deviceLabel } from './device-label'

describe('기기 이름 — User-Agent 에서 브라우저·OS 만', () => {
  it('Edge 는 Chrome 문자열을 함께 싣지만 Edge 로 읽는다', () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0'
    expect(deviceLabel(ua)).toBe('Edge · Windows')
  })

  it('iPhone 의 Safari 는 macOS 가 아니라 iOS 다', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
    expect(deviceLabel(ua)).toBe('Safari · iOS')
  })

  it('Android 의 Chrome 은 Linux 가 아니라 Android 다', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36'
    expect(deviceLabel(ua)).toBe('Chrome · Android')
  })

  it('모르는 값과 빈 값은 지어내지 않는다', () => {
    expect(deviceLabel(null)).toBe('알 수 없는 기기')
    expect(deviceLabel('curl/8.0')).toBe('알 수 없는 기기')
  })
})
