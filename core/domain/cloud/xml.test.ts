import { describe, expect, it } from 'vitest'
import { CloudParseError } from './parse'
import { child, children, parseXml, textAt } from './xml'

describe('AWS Query 응답 XML 읽기(리뷰 R-271)', () => {
  it('선언 · 이름공간 속성 · 자기 닫힘 · 개체를 읽는다', () => {
    const r = parseXml('<?xml version="1.0" encoding="UTF-8"?>\n<A xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><b>x &amp; y &#65;&#x42;</b><c/><b>2</b><!-- 주석 --></A>')
    expect(r.name).toBe('A')
    expect(textAt(r, 'b')).toBe('x & y AB')
    expect(children(r, 'b')).toHaveLength(2)
    expect(child(r, 'c')?.children).toEqual([])
    expect(textAt(r, 'c')).toBeNull()
  })

  it('DTD · CDATA · 짝이 맞지 않는 태그 · 뿌리 둘은 거절한다(외부 개체를 펼치지 않는다)', () => {
    for (const bad of [
      '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>',
      '<a><![CDATA[x]]></a>',
      '<a><b></a></b>',
      '<a></a><b></b>',
      '<a>',
      '<a>&#x110000;</a>',
      '<1a></1a>',
    ]) expect(() => parseXml(bad), bad).toThrow(CloudParseError)
  })

  it('모르는 개체 이름은 글자 그대로 둔다', () => {
    expect(textAt(parseXml('<a><b>&nbsp;</b></a>'), 'b')).toBe('&nbsp;')
  })

  it('너무 깊으면 멈춘다', () => {
    const deep = '<a>'.repeat(100) + '</a>'.repeat(100)
    expect(() => parseXml(deep)).toThrow(CloudParseError)
  })
})
