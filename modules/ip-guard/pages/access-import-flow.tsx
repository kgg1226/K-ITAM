'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ImportFlow } from '@/core/ui/import-flow'
import { accessLocationHref } from '@/core/ui/links'
import type { AccessImportApplyDto, AccessImportPreviewDto, RemoteAccessSourceDto } from '../dto'
import { REMOTE_ACCESS_SOURCES, isRemoteAccessSource } from '../rules'
import { ko } from '../locales/ko'

const t = ko.access
const API = '/api/ip-guard/access-location/import'
/** 오류 · 미등록 목록은 50행까지 — 넘는 행은 목록 끝에 "외 n건"(13-387 ③) */
const PROBLEM_LIMIT = 50

/**
 * 원격 접속 기록 가져오기(03-flows 30 · 14) — 진행 화면은 공통 틀(core/ui/import-flow, 리뷰 R-321). 이 종류만 파일 칸 위에 출처 선택 칸이 있다.
 * 건수 줄은 해외만 주황, 오류만 붉은색(기준 그림 Q40 · csv-import-merge-1229).
 */
export function AccessImportFlow({ locale, lastSource }: { locale: string; lastSource: RemoteAccessSourceDto | null }) {
  // 출처 — 처음 가져올 때만 비워 두고 선택하게 하고, 두 번째부터는 지난번 값을 미리 채운다(리뷰 R-235 디자인 합의)
  const [source, setSource] = useState<RemoteAccessSourceDto | ''>(lastSource ?? '')

  return (
    <ImportFlow<AccessImportPreviewDto, AccessImportApplyDto>
      id="access"
      api={API}
      uploadTitle={t.importFile}
      uploadFile={t.importFile}
      limit={t.importLimit}
      fields={(locked) => (
        <label className="access-import__source">
          <span>{t.colSource}</span>
          {/* 미리보기 중에는 잠근다 — 꺼진 칸은 양식 값에 실리지 않으므로 미리보기 때 보낸 값을 공통 틀이 적용에 다시 보낸다 */}
          <select name="source" required value={source} disabled={locked}
            onChange={(e) => setSource(isRemoteAccessSource(e.target.value) ? e.target.value : '')}>
            <option value="" disabled>{t.sourcePick}</option>
            {REMOTE_ACCESS_SOURCES.map((s) => <option key={s} value={s}>{t.source[s]}</option>)}
          </select>
        </label>
      )}
      check={(data) => (isRemoteAccessSource(data.get('source')) ? null : t.sourceRequired)}
      stale={t.importStale}
      notice={(p) => (!p.geo ? <p className="band band--wait" role="status">{t.importNoGeo}</p> : null)}
      counts={(p) => t.importCounts.map((label, i) => ({
        label,
        value: [p.counts.domestic, p.counts.abroad, p.counts.unregistered, p.counts.error][i]!,
        tone: i === 1 ? 'warn' : i === 3 ? 'error' : undefined,
      }))}
      problems={(p) => p.problems.map((x) => ({ rowNo: x.rowNo, reasons: [x.reason] }))}
      problemLimit={PROBLEM_LIMIT}
      ready={(p) => p.counts.domestic + p.counts.abroad}
      skip={(p) => [{ label: t.importCounts[3]!, n: p.counts.error }]}
      unit={t.importUnit}
      done={(r) => (
        <>
          <p role="status">{t.importDone(r.added, r.unconfirmed)}</p>
          <Link className="btn" href={accessLocationHref(locale, r.unconfirmed > 0 ? { filter: 'unconfirmed' } : {})}>{t.importBack}</Link>
        </>
      )}
    />
  )
}
