import { describe, expect, it } from 'vitest'
import { deployMarkOf, deployTargetLabel, parseDeployArgs } from './deploy-record'

const SHA = '9f3c2e1aa0b1c2d3e4f5061728394a5b6c7d8e9f'

describe('parseDeployArgs — 서버 명령 deploy:record 의 인자(05-operations "배포 기록과 성공 알림", 리뷰 R-258)', () => {
  it('성공 — 커밋 · PR', () => {
    expect(parseDeployArgs(['--result', 'OK', '--commit', SHA, '--pr', '131']))
      .toEqual({ commit: SHA, pr: 131, result: 'OK', restored: false, stage: null })
  })
  it('PR 이 없으면 null — 직접 푸시 · 손으로 돌린 배포', () => {
    expect(parseDeployArgs(['--result', 'ok', '--commit', SHA.slice(0, 7)]))
      .toEqual({ commit: SHA.slice(0, 7), pr: null, result: 'OK', restored: false, stage: null })
  })
  it('실패 — 단계가 있어야 하고, 복귀는 전환 뒤 헬스체크(NGINX)에서만', () => {
    expect(parseDeployArgs(['--result', 'FAIL', '--commit', SHA, '--stage', 'NGINX', '--restored']))
      .toEqual({ commit: SHA, pr: null, result: 'FAIL', restored: true, stage: 'NGINX' })
    expect(parseDeployArgs(['--result', 'FAIL', '--commit', SHA, '--stage', 'migrate']))
      .toEqual({ commit: SHA, pr: null, result: 'FAIL', restored: false, stage: 'MIGRATE' })
    expect(parseDeployArgs(['--result', 'FAIL', '--commit', SHA])).toHaveProperty('error')
    expect(parseDeployArgs(['--result', 'FAIL', '--commit', SHA, '--stage', 'HEALTH', '--restored'])).toHaveProperty('error')
  })
  it('성공에는 복귀 · 단계가 없다', () => {
    expect(parseDeployArgs(['--result', 'OK', '--commit', SHA, '--restored'])).toHaveProperty('error')
    expect(parseDeployArgs(['--result', 'OK', '--commit', SHA, '--stage', 'NGINX'])).toHaveProperty('error')
  })
  it('틀린 값은 거절한다 — 커밋 꼴 · PR · 결과 · 단계 · 모르는 인자 · 값 없음', () => {
    for (const argv of [
      ['--result', 'OK', '--commit', 'latest'],
      ['--result', 'OK', '--commit', 'abc12'],
      ['--result', 'OK', '--commit', `${SHA}0`],
      ['--result', 'OK', '--commit', '9f3c2e1;rm'],
      ['--result', 'OK', '--commit', SHA, '--pr', '0'],
      ['--result', 'OK', '--commit', SHA, '--pr', '-1'],
      ['--result', 'OK', '--commit', SHA, '--pr', '12a'],
      ['--result', 'DONE', '--commit', SHA],
      ['--result', 'FAIL', '--commit', SHA, '--stage', 'BUILD'],
      ['--result', 'OK', '--commit', SHA, '--who', 'x'],
      ['--result', 'OK', '--commit'],
      ['--result', '--commit', SHA],
      [],
    ]) expect(parseDeployArgs(argv), argv.join(' ')).toHaveProperty('error')
  })
  it('대문자 커밋은 소문자로 맞춘다', () => {
    expect(parseDeployArgs(['--result', 'OK', '--commit', SHA.toUpperCase()])).toMatchObject({ commit: SHA })
  })
})

describe('변경 이력의 배포 줄', () => {
  it('대상 글은 "K-ITAM · 커밋 7자"', () => {
    expect(deployTargetLabel(SHA)).toBe('K-ITAM · 9f3c2e1')
  })
  it('after 에서 표시를 꺼낸다 — 다른 모양이면 null', () => {
    expect(deployMarkOf({ commit: SHA, pr: 131, result: 'OK', restored: false, stage: null })).toEqual({ pr: 131, ok: true, restored: false })
    expect(deployMarkOf({ commit: SHA, pr: null, result: 'FAIL', restored: true, stage: 'NGINX' })).toEqual({ pr: null, ok: false, restored: true })
    expect(deployMarkOf({ result: 'FAIL', pr: '12' })).toEqual({ pr: null, ok: false, restored: false })
    expect(deployMarkOf({ result: 'DONE' })).toBeNull()
    expect(deployMarkOf(null)).toBeNull()
    expect(deployMarkOf([])).toBeNull()
  })
})
