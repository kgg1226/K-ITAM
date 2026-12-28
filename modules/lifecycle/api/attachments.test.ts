import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '@/next.config'

// api 의 본문 다루기만 본다 — 로그인 · DB · 파일 저장은 부르지 않으므로 빈 것으로 바꾼다(DB 없이 도는 단위 테스트)
vi.mock('@/core/auth/require-ctx', () => ({ requireCtx: vi.fn(async () => ({})) }))
vi.mock('@/core/infra/db', () => ({ prisma: {} }))
vi.mock('../service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../service')>()),
  createAttachment: vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001' })),
}))

const { POST } = await import('./attachments')
const { ATTACHMENT_BODY_MAX_BYTES, ATTACHMENT_MAX_BYTES, createAttachment } = await import('../service')

/**
 * 첨부 본문 상한(리뷰 R-87 · 03-decisions 13-176 ① · 03-flows 16). 상한과 같은 10MB 파일은 받는다. 10MB 를 넘은 파일은 어디서
 * 막히든 "10MB 까지 받습니다." 다. 본문이 상한(11MB)을 넘으면 읽기 전에 413, 읽지 못한 본문은 "파일을 선택해야 합니다." 가 아니다.
 */

const ASSET = '00000000-0000-4000-8000-0000000000aa'
const TOO_BIG = '10MB 까지 받습니다.'

/** 브라우저가 보내는 모양 그대로 — multipart 본문을 바이트로 만들고 Content-Length 를 단다 */
async function body(size: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string }> {
  const form = new FormData()
  form.set('assetId', ASSET)
  form.set('file', new File([new Uint8Array(size)], '견적서.pdf'))
  const res = new Response(form)
  return { bytes: new Uint8Array(await res.arrayBuffer()), type: res.headers.get('content-type')! }
}

function request(bytes: Uint8Array<ArrayBuffer>, type: string, length = bytes.byteLength): Request {
  return new Request('http://localhost/api/attachments', {
    method: 'POST', headers: { 'content-type': type, 'content-length': String(length) }, body: bytes,
  })
}

async function send(req: Request): Promise<{ status: number; message?: string }> {
  const res = await POST(req)
  const j = (await res.json()) as { message?: string }
  return { status: res.status, message: j.message }
}

beforeEach(() => vi.mocked(createAttachment).mockClear())

describe('첨부 본문 상한 — 파일 크기별 (R-87)', () => {
  it('10,485,760 바이트(상한과 같은 10MB)는 201 이고, 파일이 그대로 넘어간다', async () => {
    const { bytes, type } = await body(10_485_760)
    expect(await send(request(bytes, type))).toEqual({ status: 201, message: undefined })
    expect(vi.mocked(createAttachment).mock.calls[0]![1].bytes.byteLength).toBe(10_485_760)
  })

  it.each([10_485_761, 11_000_000])('%i 바이트는 "10MB 까지 받습니다." — 올리지 않는다', async (size) => {
    const { bytes, type } = await body(size)
    expect(bytes.byteLength).toBeLessThanOrEqual(ATTACHMENT_BODY_MAX_BYTES) // 본문은 상한 안 — 파일 크기에서 막힌다
    expect(await send(request(bytes, type))).toEqual({ status: 400, message: TOO_BIG })
    expect(createAttachment).not.toHaveBeenCalled()
  })

  it('본문이 상한(11MB)을 넘으면 읽기 전에 413 "10MB 까지 받습니다."', async () => {
    const { bytes, type } = await body(ATTACHMENT_BODY_MAX_BYTES)
    expect(bytes.byteLength).toBeGreaterThan(ATTACHMENT_BODY_MAX_BYTES)
    const req = request(bytes, type)
    expect(await send(req)).toEqual({ status: 413, message: TOO_BIG })
    expect(req.bodyUsed).toBe(false)
    expect(createAttachment).not.toHaveBeenCalled()
  })

  it('proxy 가 10MB 에서 자른 본문(고치기 전의 모습)은 "파일을 선택해야 합니다." 가 아니라 읽지 못했다고 말한다', async () => {
    const { bytes, type } = await body(10_485_760)
    const cut = bytes.slice(0, ATTACHMENT_MAX_BYTES)
    expect(await send(request(cut, type, bytes.byteLength))).toEqual({
      status: 400, message: `파일을 읽지 못했습니다. ${TOO_BIG}`,
    })
  })

  it('파일 칸이 없으면 지금처럼 "파일을 선택해야 합니다."', async () => {
    const form = new FormData()
    form.set('assetId', ASSET)
    const res = new Response(form)
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(await send(request(bytes, res.headers.get('content-type')!))).toEqual({ status: 400, message: '파일을 선택해야 합니다.' })
  })
})

describe('본문 상한 세 곳이 같은 값 (R-87)', () => {
  it('api 상한 = next.config 의 proxyClientMaxBodySize = nginx client_max_body_size', () => {
    expect(ATTACHMENT_BODY_MAX_BYTES).toBe(11 * 1024 * 1024)
    expect(nextConfig.experimental?.proxyClientMaxBodySize).toBe(ATTACHMENT_BODY_MAX_BYTES)
    const nginx = readFileSync('deploy/nginx/templates/default.conf.template', 'utf8')
    const m = /client_max_body_size\s+(\d+)m;/.exec(nginx)
    expect(Number(m?.[1]) * 1024 * 1024).toBe(ATTACHMENT_BODY_MAX_BYTES)
  })
})

describe('화면의 말 — 413 은 어디서 막혔든 같은 말 (R-87)', () => {
  it('nginx 의 413(본문이 JSON 아님)도 "10MB 까지 받습니다."', async () => {
    const { attachmentMessage } = await import('../pages/attachment-actions')
    const nginx = new Response('<html><body>413 Request Entity Too Large</body></html>', { status: 413 })
    expect(await attachmentMessage(nginx)).toBe(TOO_BIG)
  })

  it('api 의 말은 그대로, JSON 이 아닌 다른 실패는 지금처럼 "처리하지 못했습니다."', async () => {
    const { attachmentMessage } = await import('../pages/attachment-actions')
    expect(await attachmentMessage(Response.json({ message: '파일을 선택해야 합니다.' }, { status: 400 }))).toBe('파일을 선택해야 합니다.')
    expect(await attachmentMessage(new Response('<html>502</html>', { status: 502 }))).toBe('처리하지 못했습니다. 잠시 뒤 다시 시도하십시오.')
  })
})
