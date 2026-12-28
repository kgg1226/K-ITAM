// AWS Query API(EC2 · ELB · RDS)의 XML 응답을 읽는 작은 해석기(03-flows 42 · 리뷰 R-271). 외부 라이브러리 없음(절대 규칙 5).
//
// 받는 꼴만 다룬다 — 요소 · 글자 · 자기 닫힘 · 선언(`<?xml?>`) · 주석. 속성은 버린다(AWS 응답은 값을 요소로만 준다).
// DTD · CDATA · 처리 명령은 받지 않는다(만나면 `CloudParseError`) — 외부 개체를 펼치지 않으므로 XXE 가 생기지 않는다.
// 글자의 개체는 다섯 기본 이름과 숫자(&#…; · &#x…;)만 바꾼다.

import { CloudParseError } from './parse'

export type XmlNode = { name: string; children: XmlNode[]; text: string }

/** 한 응답에서 넘지 않는 깊이 · 요소 수 — 끝없이 깊거나 큰 응답에서 멈춘다 */
const MAX_DEPTH = 64
const MAX_NODES = 500_000

const NAME = /^[A-Za-z_][\w.-]*(?::[\w.-]+)?$/

function decode(raw: string): string {
  return raw.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e === 'amp') return '&'
    if (e === 'lt') return '<'
    if (e === 'gt') return '>'
    if (e === 'quot') return '"'
    if (e === 'apos') return "'"
    const n = e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    if (!Number.isFinite(n) || n > 0x10ffff) throw new CloudParseError()
    return String.fromCodePoint(n)
  })
}

/** 문서 하나 → 뿌리 요소. 꼴이 맞지 않으면 `CloudParseError` */
export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: '#document', children: [], text: '' }
  const stack: XmlNode[] = [root]
  let count = 0
  let i = 0
  while (i < src.length) {
    const lt = src.indexOf('<', i)
    const textEnd = lt === -1 ? src.length : lt
    if (textEnd > i) stack[stack.length - 1]!.text += decode(src.slice(i, textEnd))
    if (lt === -1) break
    if (src.startsWith('<?', lt)) {
      const end = src.indexOf('?>', lt + 2)
      if (end === -1 || stack.length !== 1) throw new CloudParseError()
      i = end + 2
      continue
    }
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4)
      if (end === -1) throw new CloudParseError()
      i = end + 3
      continue
    }
    if (src.startsWith('<!', lt)) throw new CloudParseError()
    const gt = src.indexOf('>', lt + 1)
    if (gt === -1) throw new CloudParseError()
    const inner = src.slice(lt + 1, gt)
    if (inner.startsWith('/')) {
      const name = inner.slice(1).trim()
      const top = stack.pop()
      if (!top || stack.length === 0 || top.name !== name) throw new CloudParseError()
      i = gt + 1
      continue
    }
    const selfClose = inner.endsWith('/')
    const name = (selfClose ? inner.slice(0, -1) : inner).trim().split(/\s/, 1)[0] ?? ''
    if (!NAME.test(name)) throw new CloudParseError()
    if (++count > MAX_NODES || stack.length > MAX_DEPTH) throw new CloudParseError()
    const node: XmlNode = { name, children: [], text: '' }
    stack[stack.length - 1]!.children.push(node)
    if (!selfClose) stack.push(node)
    i = gt + 1
  }
  if (stack.length !== 1) throw new CloudParseError()
  const top = root.children
  if (top.length !== 1 || root.text.trim() !== '') throw new CloudParseError()
  return top[0]!
}

/** 이름이 같은 첫 자식(이름공간 접두어는 무시) */
export function child(n: XmlNode | undefined, name: string): XmlNode | undefined {
  return n?.children.find((c) => localName(c.name) === name)
}

/** 이름이 같은 자식 모두 */
export function children(n: XmlNode | undefined, name: string): XmlNode[] {
  return n ? n.children.filter((c) => localName(c.name) === name) : []
}

/** 경로를 따라 내려간 요소의 글자(앞뒤 공백 없앰). 없으면 null */
export function textAt(n: XmlNode | undefined, ...path: string[]): string | null {
  let cur = n
  for (const p of path) cur = child(cur, p)
  if (!cur) return null
  const t = cur.text.trim()
  return t === '' ? null : t
}

const localName = (name: string): string => {
  const c = name.indexOf(':')
  return c === -1 ? name : name.slice(c + 1)
}
