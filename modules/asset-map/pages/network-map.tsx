import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import type { NetworkMapVersionDto } from '../dto'
import { LinkTabs } from '@/core/ui/tabs'
import Link from 'next/link'
import { networkDrawHref, networkMapHref } from '@/core/ui/links'
import { getCloudMapView, listNetworkMap } from '../service'
import { ko } from '../locales/ko'
import { MapUpload } from './network-map-upload'
import { CloudMap } from './cloud-map'

const fileUrl = (v: NetworkMapVersionDto, view = false) => `/api/network-map/${v.id}${view ? '?view=1' : ''}`

/** 현재 판 — PNG · PDF 는 미리보기, draw.io 는 파일 이름과 [내려받기](03-flows 27) */
function Current({ v, disposed, locale }: { v: NetworkMapVersionDto; disposed: number; locale: string }) {
  return (
    <section className="card netmap__current" aria-label={ko.mapVersionLabel(v.version)}>
      <div className="netmap__meta">
        <p>
          {ko.mapCurrent(v.version, showDate(v.day), v.uploader)}
          {disposed > 0 && <span className="tag tag--caution netmap__gone">{ko.drawDisposedTag(disposed)}</span>}
        </p>
        <div className="netmap__acts">
          {v.drawn && <Link className="btn btn--sm" href={networkDrawHref(locale, v.id)}>{ko.drawEdit}</Link>}
          {v.kind !== 'drawio' && <a className="btn btn--sm" href={fileUrl(v)} download>{ko.mapDownload}</a>}
        </div>
      </div>
      {v.kind === 'png' && (
        <div className="netmap__view">
          {/* eslint-disable-next-line @next/next/no-img-element -- 내려받기 지점의 그림이라 이미지 최적화를 거치지 않는다 */}
          <img src={fileUrl(v, true)} alt={ko.mapPreviewAlt(v.version)} />
        </div>
      )}
      {v.kind === 'pdf' && (
        <iframe className="netmap__pdf" src={fileUrl(v, true)} title={ko.mapPreviewAlt(v.version)} />
      )}
      {v.kind === 'drawio' && (
        <div className="netmap__drawio">
          <span>{v.filename}</span>
          <a className="btn btn--sm" href={fileUrl(v)} download>{ko.mapDownload}</a>
        </div>
      )}
    </section>
  )
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.mapTitle }

/**
 * 네트워크 구성도(screens "네트워크 구성도", 03-flows 27, 03-decisions 13-253, 리뷰 R-191). 최고 관리자만 — 아니면 404.
 * 머리 [새 판 올리기] · 현재 판 · 판 목록(최신이 위, 고치기 · 지우기 없음). 화면 글은 13-247 대로 설명 문장을 두지 않는다.
 * 기능 "클라우드 구성도" 가 켜져 있고 AWS 읽기 연결이 있으면 탭 "파일 판" · "클라우드"(`?tab=cloud`).
 */
export default async function NetworkMapPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ locale }, q, ctx] = await Promise.all([props.params, props.searchParams, requireCtx()])
  const { versions, disposed } = await orNotFound(listNetworkMap(ctx))
  // 클라우드 탭(screens "클라우드 탭", 03-flows 43 · 리뷰 R-294) — 기능이 켜져 있고 AWS 읽기 연결이 있을 때만
  const cloud = await getCloudMapView(ctx)
  const tab = cloud && q.tab === 'cloud' ? 'cloud' : 'files'
  const tabs = cloud && (
    <LinkTabs
      tabs={[{ key: 'files', label: ko.tabFiles }, { key: 'cloud', label: ko.tabCloud }]} current={tab}
      href={networkMapHref(locale)} label={ko.tabsLabel}
    />
  )
  const current = versions[0]
  return (
    <section className="netmap">
      <PageHead
        title={ko.mapTitle}
        primary={<><MapUpload /><Link className="btn btn--primary" href={networkDrawHref(locale)}>{ko.drawOpen}</Link></>}
      />
      {cloud && tab === 'cloud' ? <CloudMap view={cloud} tabs={tabs} locale={locale} /> : (
        <>
          {tabs}
          {!current ? (
            <section className="card"><p className="empty">{ko.mapEmpty}</p></section>
          ) : (
            <>
              <Current v={current} disposed={disposed} locale={locale} />
              <section className="card netmap__list" aria-labelledby="netmap-list">
                <h2 id="netmap-list">{ko.mapListTitle}</h2>
                <div className="table-scroll">
                  <table className="netmap__table">
                    <thead>
                      <tr>
                        <th scope="col">{ko.mapColVersion}</th><th scope="col">{ko.mapColDay}</th><th scope="col">{ko.mapColUploader}</th>
                        <th scope="col">{ko.mapColNote}</th><th scope="col"><span className="sr-only">{ko.mapColFile}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {versions.map((v) => (
                        <tr key={v.id} className={v === current ? 'is-current' : undefined}>
                          <th scope="row" className="netmap__ver">{ko.mapVersionLabel(v.version)}</th>
                          <td className="netmap__day">{showDate(v.day)}</td>
                          <td>{v.uploader}</td>
                          <td className="netmap__note">{v.note}</td>
                          <td className="netmap__act"><a href={fileUrl(v)} download>{ko.mapDownload}</a></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </section>
  )
}
