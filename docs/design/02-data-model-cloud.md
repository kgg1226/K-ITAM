# 02 데이터 모델 — 클라우드

> v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `02-data-model.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

### cloud_resource — 클라우드 자원 목록 · ISMS-P 2.1.3 (2026-12-20, 03-decisions 13-280 · 리뷰 R-233)

| 컬럼 | 비고 |
|---|---|
| provider · resourceId | **PK** 함께. 공급자 `AWS` 와 자원 ID(ARN 의 마지막 컬럼 — 예 `i-0a1b2c3d4e5f`, 버킷 이름) |
| arn | 공급자가 준 전체 식별자 |
| resourceType | 공급자가 준 종류 그대로(예 `ec2:instance` · `s3:bucket`). 화면은 앞부분을 "서버 · 저장소 · DB …" 로 변경해 기재한다 |
| region | 리전. 리전이 없는 자원은 `global` |
| accountId | 자원이 속한 계정 번호 |
| tags | 태그 `{ 키: 값 }`. 결과 표의 태그 칸과 일괄 등록의 이름(`Name` 태그)이 읽는다 |
| firstSeenAt · lastSeenAt | 처음 · 마지막으로 목록에 보인 시각 |

매일 대조가 성공하면 그날 목록으로 **변경해 쓴다** — 목록에서 사라진 자원은 삭제한다(지난 목록은 남기지 않는다. 대조 결과는 `cloud_sync_run` 건수로 남는다). 원장 자산과의 짝은 클라우드 분류 템플릿의 속성 `resource_id`(자원 ID, 03-flows 23)로 대조한다 — 짝이 없는 행이 결과 화면의 "새로 생김" 이다. `core` 의 테이블이다.

### cloud_missing — 목록에 없음 표시 (2026-12-20, 03-decisions 13-280 · 리뷰 R-233)

| 컬럼 | 비고 |
|---|---|
| assetId | `asset.id`, **PK**. 자산을 삭제하면 함께 삭제한다 |
| since | 처음 "목록에 없음" 이 된 대조 시각 |

속성 `resource_id` 가 있고 폐기하지 않은 자산 중 그날 목록에 그 자원 ID 가 없는 자산 한 행. 매일 대조가 다시 계산해 변경해 쓴다 — 다음 대조에서 다시 보이면 삭제한다(태그가 사라진다). 자동 폐기는 하지 않는다(기존 폐기 흐름). `core` 의 테이블이다 — 자산 목록 태그 · 필터 · 상세 머리가 읽는다.

### cloud_link_dismiss — 연결 후보에서 뺀 짝 (2026-12-24, 03-flows 31 · 03-decisions 13-313 · 리뷰 R-265)

| 컬럼 | 비고 |
|---|---|
| resourceId | 자원 ID. (resourceId, assetId) **PK** |
| assetId | `asset.id`. 자산을 삭제하면 함께 삭제한다 |
| at | 제외한 시각 |

클라우드 목록 대조 결과의 연결 후보 확인 창에서 "다른 자원" 을 클릭한 짝 한 행 — 그 자산을 그 자원의 후보로 다시 보이지 않는다. 다른 자산은 여전히 후보가 될 수 있다. 화면 표시만 변경하는 값이라 이력은 남기지 않는다. `core` 의 테이블이다 — 자산과 같은 위치. 행이 자원 하나 · 자산 하나라 삭제하지 않는다.

### cloud_sync_run — 클라우드 목록 대조 실행 (2026-12-20, 03-decisions 13-280 · 리뷰 R-233)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| provider | `AWS` |
| startedAt | 실행 시각 |
| ok | 성공 여부 |
| resources · added · missing · same · errors | 받은 자원 수 · 새로 생김 · 목록에 없음 · 그대로 · 오류 건수. 오류는 자원 ID 를 읽지 못한 자원과 같은 자원 ID 를 둘 이상의 자산이 가진 경우 |
| failReason? | 실패 이유 코드 `CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE` — 응답 본문 · 주소 · 자격 · 역할 ARN 은 기재하지 않는다(절대 규칙 9) |
| kind | `RESOURCES`(목록 대조) · `BILL`(사용료 수집, 리뷰 R-288) · `BACKUP`(백업 시각 수집, 리뷰 R-291) · `EXPOSURE`(외부 공개 판정, 리뷰 R-271 — `resources` 에 판정한 자원 수, `added` 에 외부 공개 수) · `MAP`(구성도 수집, 리뷰 R-294 — `resources` 에 그린 자원 수, `missing` 에 넣지 못한 자원 수, `errors` 에 읽지 못한 행). 검사 제약. 사용료 수집 행은 `resources` 에 받은 행 수, `added` 에 계정 수 |

`core` 의 테이블이다. 결과 화면 머리의 "yyyy/mm/dd HH:mm 자동 대조" · 건수와 외부 연동 줄이 읽는다. 1년 뒤 삭제한다(하루 한 행).

### cloud_map — 클라우드 네트워크 구성도 (2026-12-24, 03-flows 43 · 03-decisions 13-350 · 리뷰 R-294)

| 컬럼 | 비고 |
|---|---|
| provider | 기본키. `AWS` |
| collectedAt | 마지막으로 성공한 수집 시각 |
| map | jsonb — 그리는 데 쓰는 컬럼만 정리한 자원 목록(버전 번호 `v: 1`). VPC(ID · 대역 · 이름) · 서브넷(ID · VPC · 대역 · 가용 영역 · 이름 · 공개 여부) · 인터넷 게이트웨이 · NAT 게이트웨이 · 피어링(두 VPC) · 서버(인스턴스 ID · 이름 · 서브넷 · 사설 IP · 공인 IP 유무 · 보안 그룹) · 로드 밸런서(자원 ID · 이름 · 인터넷 연결 · 서브넷 · 보안 그룹 · 대상 서버) · DB(자원 ID · 이름 · 공개 접속 · 서브넷 · 보안 그룹) · 보안 그룹(ID · VPC · 이름 · 인바운드 규칙의 출발 — 보안 그룹 ID 또는 주소 대역 · 포트). 이름은 태그 `Name` 하나만, 120자. 응답 본문 · 다른 태그는 담지 않는다 |
| unplaced | jsonb — 그림에 넣지 못한 자원(자원 ID · 종류 · 이유 `UNSUPPORTED` · `NO_PLACE` · `DENIED`) |

매일 `cloud-map` 이 그날 자원 목록의 리전마다 읽어 **변경해 쓴다**(실패하면 그대로 두고 `cloud_sync_run` kind `MAP` 에 이유 코드). 배치 · 화살표 · 묶음은 저장하지 않고 화면을 그릴 때 계산한다 — 같은 저장분은 언제 그려도 같은 그림이다. jsonb 는 DB 가 형식을 검사하지 않으므로 쓰기 전 service 가 형식을 확인한다(rulebook 02-data). 자산과는 속성 `resource_id` 로 대조한다(그릴 때). `core` 의 테이블이다. 매일 변경해 쓰므로 따로 삭제하지 않는다.

### cloud_backup — 클라우드 자원의 마지막 백업 (2026-12-23, 03-flows 40 · 03-decisions 13-302 보완 · 리뷰 R-291)

| 컬럼 | 비고 |
|---|---|
| provider · resourceArn | 묶음 기본키. AWS Backup `ListProtectedResources` 의 `ResourceArn` |
| lastBackupAt | `LastBackupTime`(UTC) |
| fetchedAt | 받은 시각 |

매일 `cloud-backup` 이 `cloud_resource` 에 있는 리전마다 받아 그날 것으로 **변경해 쓴다**(실패하면 그대로 두고 `cloud_sync_run` kind `BACKUP` 에 이유 코드). 자산과는 `cloud_resource.arn` 으로 대조한다 — 핵심 자산 복구 계획 구획의 "마지막 백업" 행이 읽는다. `core` 의 테이블이다. 매일 변경해 쓰므로 따로 삭제하지 않는다.

### cloud_exposure — 클라우드 자원의 외부 공개 판정 (2026-12-24, 03-flows 42 · 03-decisions 13-319 · 리뷰 R-271)

| 컬럼 | 비고 |
|---|---|
| provider · resourceId | 묶음 기본키. 자원 ID — EC2 는 인스턴스 ID, 로드 밸런서 · RDS 는 ARN 의 마지막 컬럼(31 의 대조 키와 같다) |
| kind | `EC2` · `LB` · `RDS`. 검사 제약 |
| address? | 공인 IP(EC2, 여럿이면 앞 하나) 또는 접속 끝점 이름(로드 밸런서 · RDS). 255자 |
| openPorts | text[] — 모든 주소에 열린 포트 "443" · "8000-8100" · "*"(모든 포트). 정렬 · 중복 없음 |
| exposed | 외부 공개 판정(03-flows 42 규칙). 거짓이면 근거 줄 "공인 IP" 만 |
| wide | 관리 · DB 포트가 모든 주소에 열렸는가(주황) |
| checkedAt | 판정한 시각 |

매일 `cloud-exposure` 가 그날 자원 목록의 리전마다 읽어 **변경해 쓴다**(공인 IP 도 공개 접속도 없는 자원은 행이 없다. 실패하면 그대로 두고 `cloud_sync_run` kind `EXPOSURE` 에 이유 코드). 자산과는 속성 `resource_id` 로 대조한다. 같은 트랜잭션에서 판정이 생기거나 해제된 자산에 `asset_event` `PUBLIC_EXPOSURE`. `core` 의 테이블이다. 매일 변경해 쓰므로 따로 삭제하지 않는다.

### public_candidate — 클라우드 밖 서버의 외부 공개 후보 (2026-12-24, 03-flows 42 · 03-decisions 13-319 ② · 리뷰 R-271)

| 컬럼 | 비고 |
|---|---|
| assetId · ip | 묶음 기본키. 자산을 삭제하면 함께 삭제한다(`ON DELETE CASCADE`) |
| state | `PENDING`(후보) · `CONFIRMED`(확인) · `DISMISSED`(아님). 검사 제약 |
| foundAt | 처음 업로드 시각 |
| decidedAt? · decidedBy? | 확인 · 아님을 클릭한 시각 · 사용자(`user.id`) |

도메인 확인(`domain-check`)이 이름을 조회해 얻은 공인 IP 를 자산 속성 `mgmt_ip` 와 대조해 표시한다. `DISMISSED` 행은 남겨 같은 후보를 다시 올리지 않는다. 확인 · 아님은 같은 트랜잭션에 `asset_event` `PUBLIC_CANDIDATE`. `core` 의 테이블이다 — 자산과 같은 위치.

### cloud_bill — 클라우드 계정별 달 금액 (2026-12-23, 03-flows 38 · 03-decisions 13-342 · 리뷰 R-288)

| 컬럼 | 비고 |
|---|---|
| provider · accountId · period | 묶음 기본키. 계정 ID 는 12자리 숫자(검사 제약), period 는 `YYYY-MM`(UTC 달 — Cost Explorer 달력) |
| amount | `Decimal(14,2)` — 공급자 통화 그대로(세금 · 크레딧 · 환불 포함 합계) |
| currency | 세 글자 통화 |
| estimated | 그 달이 아직 추정인가(`Estimated`). 참이면 계약 달별 금액에 넣지 않는다 |
| fetchedAt | 받은 시각 |

`core` 의 테이블이다. 매일 수집이 최근 13개월 범위를 **변경해 쓴다**(그보다 오래된 달은 남긴다). cost 모듈은 읽기 인터페이스(`cloudBillsOf`)로만 읽는다.

### cloud_account — 클라우드 계정 (2026-12-23, 리뷰 R-288)

| 컬럼 | 비고 |
|---|---|
| provider · accountId | 묶음 기본키. 12자리 숫자 |
| alias? | 조직 계정 이름(`ListAccounts`, 관리 계정 자격일 때만). 못 읽은 날은 전에 읽은 값을 남긴다 |
| firstSeenAt · lastSeenAt | 처음 · 마지막으로 청구에 보인 시각 |

계약 등록 · 수정의 "연동 계정" 선택 컬럼과 "연결할 계약 없음 · 계정 n개" 한 행이 읽는다. `core` 의 테이블이다.

### cloud_credential — 읽기 연결 접근 키 (2026-12-23, 03-decisions 13-342 ③ ④ · 리뷰 R-288)

| 컬럼 | 비고 |
|---|---|
| provider | 기본키. 공급자 하나에 한 행 |
| sealed | 접근 키 ID · 비밀 접근 키의 AES-256-GCM 암호문(`v1.<키 지문>.<iv>.<태그>.<본문>`, `core/infra/secret-box`). 평문은 어느 컬럼에도 없다 |
| keyIdTail | 접근 키 ID 끝 4자리 — 화면 · 변경 이력에 보이는 것은 이것뿐 |
| savedAt · savedBy? | 저장 시각 · 저장한 계정 id |
| missing | 저장 때 연결 확인에서 권한이 없던 동작 이름(예 `ce:GetCostAndUsage`) |

AWS 밖 설치처만 쓴다(인스턴스 역할이 있으면 저장을 받지 않는다). 최고 관리자만 쓰고 삭제한다. `core` 의 테이블이다.
