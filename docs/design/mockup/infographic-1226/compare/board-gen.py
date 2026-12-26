# 원본 ↔ 변경 비교판. 같은 DB · 같은 자료로 변경 전 버전(2b9b351b)과 지금 main 을 띄워 찍은 캡처를 나란히 둔다.
import html, json
S = [
 ('roles', '직무 및 보안 등급', '사이드바 조직 › 직무 및 보안 등급 탭', '/settings/job-roles', '반영됨 · PR #928', [
   ('머리 설명 두 줄', '직무 → 사람에게 할당 → 자산 한 줄'),
   ('기준 표 9칸 항상 펼침', '"기준 9칸 ▸" 로 접음'),
   ('등급 범례 · 수정 안내 문장', 'C + I + A = 3~9 식 · 점수 띠(등급 색)'),
   ('표 아래 주석 두 줄', '삭제 — 뜻은 열 제목 title 로')]),
 ('terminate', '계약 해지', '비용·계약 › 계약 › 계약 상세 › [해지 처리]', '/contracts/{id}', '반영됨 · PR #929', [
   ('안내 문장 한 줄', '열두 달 막대 — 결제한 달 ✓ · 해지 달까지 숫자 · 다음 달부터 0')]),
 ('renew', '계약 갱신 등록', '비용·계약 › 계약 › 계약 상세 › [갱신]', '/contracts/new?renewFrom={id}', '반영됨 · PR #929', [
   ('머리 설명 문단 세 줄', '앞 계약 · 이 계약 두 막대 + "앞 계약에서 채운 칸 7" 태그'),
   ('기간 안내 문장', '삭제 — 기간 칸 title 로')]),
 ('feedback', '의견함 상세', '오른쪽 위 프로필 메뉴 › 의견함 › 목록에서 의견 선택', '/feedback?id={id}', '반영됨 · PR #930', [
   ('상태 선택 칸 + 색 설명 문장', '네 단계 줄 + [다음 단계로] [반려], 직접 지정은 ⋯ 안'),
   ('Git 작업 안내 문장', '주황 경고 태그 + 마스킹되는 칸 칩')]),
 ('import-start', 'CSV 가져오기', '사이드바 자산 › CSV 가져오기 탭', '/import', '변경안 · 반영 전(가져오기 통합 설계 뒤 다시 맞춤)', [
   ('머리 설명 문장', '삭제 — 네 단계 줄이 같은 뜻'),
   ('형식 한 줄(업로드 칸 안)', '형식 태그 다섯 — 목록은 title'),
   ('"바로 변경되지 않습니다" 문장', '삭제 — 네 단계 줄이 같은 뜻'),
   ('대조 규칙 문단', '세 칸 그림 — 충돌만 주황'),
   ('형식 문단(맨 아래)', '② 의 태그로 합침')]),
]
css = '''
@font-face{font-family:P;src:url(PretendardVariable.woff2)}
body{margin:0;background:#F6F6F8;font-family:P,'Noto Sans KR',sans-serif;color:#1D1C22}
.b{width:1560px;padding:32px 40px;box-sizing:border-box}
h1{font-size:22px;margin:0 0 6px} .loc{font-size:14px;color:#55525E}
.loc code{font-family:ui-monospace,monospace;font-size:13px;background:#fff;border:1px solid #E7E6EC;border-radius:4px;padding:1px 6px}
.st{display:inline-block;font-size:12px;border-radius:10px;padding:2px 8px;margin-left:8px;border:1px solid #9693A1;color:#55525E;background:#fff}
.st.ok{border-color:#9CC9C3;color:#0F5C55;background:#E8F3F1}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:20px}
.col h2{font-size:16px;margin:0 0 8px} .col h2 small{font-size:12px;color:#77747F;font-weight:400;margin-left:6px}
.col img{width:100%;border:1px solid #E7E6EC;border-radius:8px;background:#fff;display:block}
table{margin-top:20px;border-collapse:collapse;font-size:14px;background:#fff;border:1px solid #E7E6EC;border-radius:8px;width:100%}
td,th{padding:8px 12px;border-top:1px solid #E7E6EC;text-align:left} th{font-size:12px;color:#77747F;font-weight:500;border-top:0}
.n{display:inline-block;width:20px;height:20px;border-radius:50%;color:#fff;font-size:12px;line-height:20px;text-align:center;font-weight:600}
.d{background:#B5392B}.a{background:#0F5C55}
'''
for key, title, path, url, state, rows in S:
    ok = state.startswith('반영됨')
    rh = ''.join(f'<tr><td><span class="n d">{i+1}</span></td><td>{html.escape(a)}</td><td>→</td><td>{html.escape(b)}</td></tr>' for i,(a,b) in enumerate(rows))
    doc = f'''<!doctype html><meta charset=utf-8><style>{css}</style><div class=b>
<h1>{title} — 원본 ↔ 변경</h1>
<div class=loc>위치: {html.escape(path)} · <code>{html.escape(url)}</code><span class="st{' ok' if ok else ''}">{state}</span></div>
<div class=cols>
<div class=col><h2>원본<small>변경 전 버전 실제 화면 · 붉은 점선 = 바뀌는 곳</small></h2><img src="../marked/before/{key}.png"></div>
<div class=col><h2>{'변경 후' if ok else '변경안'}<small>{'지금 버전 실제 화면' if ok else '실제 화면 위에 그림'} · 청록 = 바뀐 곳(같은 번호)</small></h2><img src="../marked/after/{key}.png"></div>
</div>
<table><tr><th>번호</th><th>원본</th><th></th><th>{'변경 후' if ok else '변경안'}</th></tr>{rh}</table>
<div class=loc style="margin-top:10px;font-size:12px;color:#77747F">같은 DB · 같은 예시 데이터로 두 버전을 띄워 1280px 폭에서 찍음. 예시 이름은 지어낸 것.</div>
</div>'''
    open(f'/home/claude/ba/board/{key}.html','w').write(doc)
print('ok')
