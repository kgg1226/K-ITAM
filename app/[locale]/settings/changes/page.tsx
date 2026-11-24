// 변경 이력. 목록은 최소 정보만 내려보내고, 상세는 고른 한 건만 더 읽는다.
// 자바스크립트를 쓰지 않는다 — 펼치기도 링크로 처리한다.
import { requireCtx } from '@/core/auth/require-ctx'
import { getChange, listChanges } from '@/core/app/record/change-log'
import { common } from '@/core/locales/ko'

// 동작의 화면 말은 공유 라벨 한 곳에 둔다 — 06-glossary 의 "상태값" 표와 같아야 한다(tests/arch/glossary.test.ts).
const ACTION_LABEL = common.changeAction
const ENTITY_LABEL: Record<string, string> = {
  classification: '분류',
  attr_def: '속성 정의',
  app_setting: '설정',
  notification_receiver: '알림 받는 계정',
}

function fmt(iso: string) {
  return iso.replace('T', ' ').slice(0, 16)
}

function Pre({ value }: { value: unknown }) {
  return <pre className="changes__json">{JSON.stringify(value, null, 2)}</pre>
}

export default async function ChangesPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ entity?: string; from?: string; to?: string; detail?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams

  const rows = await listChanges(ctx, { entity: q.entity, from: q.from, to: q.to })
  const detail = q.detail ? await getChange(ctx, q.detail) : null

  const qs = new URLSearchParams(
    Object.entries({ entity: q.entity, from: q.from, to: q.to }).filter(([, v]) => v) as [string, string][],
  )
  const base = `/${locale}/settings/changes`

  return (
    <section className="changes">
      <header className="changes__head">
        <h1>변경 이력</h1>
        <p>자산과 설정의 변경 내역(수행자, 시각, 변경 내용)을 기록합니다. 기록은 수정하거나 삭제할 수 없습니다.</p>
      </header>

      <form className="changes__filter" method="get">
        <div>
          <label htmlFor="entity">대상 종류</label>
          <select id="entity" name="entity" defaultValue={q.entity ?? ''}>
            <option value="">전체</option>
            {Object.entries(ENTITY_LABEL).map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="from">시작일</label>
          <input id="from" name="from" type="date" defaultValue={q.from ?? ''} />
        </div>
        <div>
          <label htmlFor="to">종료일</label>
          <input id="to" name="to" type="date" defaultValue={q.to ?? ''} />
        </div>
        <button type="submit" className="btn">조회</button>
        <a className="btn" href={`/api/change-log/export?${qs.toString()}`}>CSV 내보내기</a>
      </form>

      {rows.length === 0 ? (
        <p className="changes__empty">기간 안에 남은 변경이 없습니다. 기간을 넓혀 보세요.</p>
      ) : (
        <div className="changes__scroll">
          <table className="changes__table">
            <thead>
              <tr>
                <th>일자</th><th>이벤트</th><th>대상 종류</th><th>대상</th>
                <th>동작</th><th>수행자</th><th className="changes__actions" aria-label="상세" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const open = detail?.id === r.id
                return (
                  <>
                    <tr key={r.id} className={open ? 'is-open' : undefined}>
                      <td className="changes__num">{fmt(r.at)}</td>
                      <td className="changes__key">{r.type}</td>
                      <td>{ENTITY_LABEL[r.entity] ?? r.entity}</td>
                      <td>{r.label ?? ''}</td>
                      <td>{ACTION_LABEL[r.action] ?? r.action}</td>
                      <td>
                        {r.actor}
                        {/* 관리 책임자 자격으로 한 일 — 꼬리표와 경로(03-flows 21 "기록", 단계 U-5) */}
                        {r.byManager && <span className="tag tag--quiet">관리 책임자</span>}
                        {r.path && <small className="changes__path">{r.path}</small>}
                      </td>
                      <td className="changes__actions">
                        {r.hasDetail && (
                          <a className="btn" href={open ? `${base}?${qs}` : `${base}?${qs}${qs.size ? '&' : ''}detail=${r.id}`}>
                            {open ? '접기' : '상세'}
                          </a>
                        )}
                      </td>
                    </tr>
                    {open && detail && (
                      <tr key={`${r.id}-d`} className="changes__detail">
                        <td colSpan={7}>
                          <div className="changes__pair">
                            <div>
                              <h2>변경 전</h2>
                              {detail.before ? <Pre value={detail.before} /> : <p>없음 (새로 만들어진 건)</p>}
                            </div>
                            <div>
                              <h2>변경 후</h2>
                              {detail.after ? <Pre value={detail.after} /> : <p>없음 (지워진 건)</p>}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
