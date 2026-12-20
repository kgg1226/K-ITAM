// 회사 계정 로그인 설정 · 명단 판정(03-flows 32, 03-decisions 13-282 — 리뷰 R-236)
import { describe, expect, it } from 'vitest'
import { companyLoginConfig, companyVerdict, discoveryUrlOf } from './company-login'

const env = { OIDC_ISSUER: 'https://accounts.example.com/', OIDC_CLIENT_ID: 'id', OIDC_CLIENT_SECRET: 'secret' }

describe('companyLoginConfig — .env 세 값이 모두 있을 때만 켠다', () => {
  it('세 값이 있으면 켜고, 공급자 주소 끝의 / 를 떼며 이름이 없으면 호스트', () => {
    expect(companyLoginConfig(env)).toEqual({ issuer: 'https://accounts.example.com', clientId: 'id', clientSecret: 'secret', name: 'accounts.example.com' })
    expect(companyLoginConfig({ ...env, OIDC_PROVIDER_NAME: ' 예시 회사 계정 ' })?.name).toBe('예시 회사 계정')
  })
  it.each(['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET'] as const)('%s 가 비면 꺼짐', (k) => {
    expect(companyLoginConfig({ ...env, [k]: ' ' })).toBeNull()
    expect(companyLoginConfig({ ...env, [k]: undefined })).toBeNull()
  })
  it('https 만 받는다 — 같은 서버 안(127.0.0.1 · localhost)만 http', () => {
    expect(companyLoginConfig({ ...env, OIDC_ISSUER: 'http://accounts.example.com' })).toBeNull()
    expect(companyLoginConfig({ ...env, OIDC_ISSUER: 'not a url' })).toBeNull()
    expect(companyLoginConfig({ ...env, OIDC_ISSUER: 'http://127.0.0.1:4636' })?.issuer).toBe('http://127.0.0.1:4636')
    expect(companyLoginConfig({ ...env, OIDC_ISSUER: 'http://localhost:4636' })).not.toBeNull()
  })
  it('발견 문서 주소', () => {
    expect(discoveryUrlOf('https://accounts.example.com')).toBe('https://accounts.example.com/.well-known/openid-configuration')
  })
})

describe('companyVerdict — 재직만 들인다(13-282 ②)', () => {
  it('재직이면 null, 아니면 사유', () => {
    expect(companyVerdict(['ACTIVE'])).toBeNull()
    expect(companyVerdict(['ON_LEAVE'])).toBe('COMPANY_ON_LEAVE')
    expect(companyVerdict(['LEFT'])).toBe('COMPANY_LEFT')
    expect(companyVerdict([])).toBe('COMPANY_NOT_LISTED')
    expect(companyVerdict(['LEFT', 'ACTIVE'])).toBeNull()
  })
})
