# AWS 정책 · 수명 규칙 초안

> v1.0 · 2026-12-22 · 03-decisions 13-333 · 리뷰 R-281. 정본은 `docs/design/08-cloud.md`("IAM" 표 · "비용을 줄이는 설정"). 이 폴더는 그 문장을 콘솔에 그대로 붙여 넣을 수 있게 옮긴 것이다. 숫자 · 권한이 다르면 08-cloud 가 맞고 이 파일을 고친다.

운영자는 `docs/implementation/step-9-ec2.md` 1 ~ 2단계를 하면서 아래 파일을 열어 **자리표시(`<…>`)만 바꿔** 붙여 넣는다. 권한을 콘솔에서 하나씩 고르지 않는다.

## 어느 파일을 어디에

| 파일 | step-9-ec2 줄 | 붙여 넣는 곳 | 08-cloud |
|---|---|---|---|
| `backup-bucket-lifecycle.json` | 1-4 | `aws s3api put-bucket-lifecycle-configuration --bucket <BACKUP_BUCKET> --lifecycle-configuration file://backup-bucket-lifecycle.json` (콘솔이면 같은 내용으로 규칙 넷) | "S3 — 백업 버킷의 수명 규칙" |
| `ecr-lifecycle.json` | 1-5 | ECR 저장소 → 수명 주기 정책 → JSON 편집 | "ECR — 이미지를 셋만 둔다" |
| `instance-role-policy.json` | 2-1 | 인스턴스 역할의 인라인 정책. 관리형 정책 `AmazonSSMManagedInstanceCore` 는 따로 붙인다 | "IAM" 표 첫 줄 |
| `instance-role-route53.json` | 2-1 | **`ACME_DNS_PROVIDER=route53` 인 설치처만** 같은 역할에 둘째 인라인 정책으로 | "IAM" 표 첫 줄 · 06-tech-choices "인증서 발급 도구" |
| `instance-role-cloud.json` | 2-1 | **`CLOUD_PROVIDER=aws` 이고 다른 계정을 읽는 설치처만**. 같은 계정이면 이 파일 대신 관리형 정책 `AWSResourceExplorerReadOnlyAccess` 를 붙인다 | "IAM" 표 첫 줄(13-280) |
| `cloud-read-policy.json` | 2-1 | **`CLOUD_PROVIDER=aws` 인 설치처만**(리뷰 R-288). 자원 목록 · 청구액 · 계정 이름 · 보호 자원(마지막 백업 시각, 리뷰 R-291) · 외부 공개 판정(EC2 · 보안그룹 · 로드 밸런서 · RDS 설정, 리뷰 R-271) · 네트워크 구성도(VPC · 서브넷 · 라우팅 표 · 게이트웨이 · 피어링 · 대상 그룹, 리뷰 R-294) 읽기 다섯 묶음. 외부 공개 판정의 Describe 동작 넷은 자원 단위 권한을 받지 않아 `"*"` 다. ① AWS 밖 설치처 — 읽기 전용 IAM 사용자를 만들어 이 정책만 붙이고 접근 키를 관리자 설정 › 외부 연동 "AWS 읽기 연결" 에 넣는다 ② 같은 계정의 인스턴스 역할 — `AWSResourceExplorerReadOnlyAccess` 대신 이 정책을 붙인다 ③ 다른 계정 — 그 계정의 읽기 전용 역할(`<CLOUD_READ_ROLE>`)에 붙인다. 청구액은 **관리 계정**이면 조직 전체, 멤버 계정이면 그 계정만 나온다. Cost Explorer 는 관리 계정에서 한 번 켜야 한다(켠 뒤 최대 24시간) | "IAM" 예외 하나(13-342) |
| `deploy-role-trust.json` | 2-2 | 배포 역할 → 신뢰 관계 편집 | "IAM" 표 둘째 줄 |
| `deploy-role-policy.json` | 2-2 | 배포 역할의 인라인 정책 | "IAM" 표 둘째 줄 |

기본 다섯 파일(수명 규칙 둘 · 인스턴스 역할 · 배포 역할 정책 · 신뢰 조건)은 모든 설치처가 쓴다. 조건이 붙은 세 파일(route53 · cloud · cloud-read)은 그 기능을 켠 설치처만 쓴다 — 08-cloud 가 조건 줄로 따로 적은 것을 파일로도 떼어 두었다.

## 자리표시

| 자리표시 | 넣을 값 | 어디서 |
|---|---|---|
| `<ACCOUNT_ID>` | 운영 AWS 계정 ID(12자리) | 콘솔 오른쪽 위 계정 메뉴 |
| `<REGION>` | 운영 리전(예: `ap-northeast-2`) | 저장소 변수 `AWS_REGION` 과 같게 |
| `<BACKUP_BUCKET>` | 백업 버킷 이름(운영과 다른 리전) | 1-3 에서 만든 버킷. `.env` 의 `BACKUP_S3_URI=s3://<BACKUP_BUCKET>/ledger` |
| `<ECR_REPOSITORY>` | ECR 저장소 이름 | 1-5 · 저장소 변수 `ECR_REPOSITORY` |
| `<EC2_INSTANCE_ID>` | 운영 인스턴스 ID(`i-…`) | 저장소 변수 `EC2_INSTANCE_ID` |
| `<GITHUB_OWNER>` · `<GITHUB_REPO>` | 배포하는 저장소의 주인 · 이름 | 설치처가 내려받아 쓰는 저장소 |
| `<HOSTED_ZONE_ID>` · `<LEDGER_HOST>` | Route 53 호스팅 영역 ID · 접속 주소 이름 | `.env` 의 `AWS_HOSTED_ZONE_ID` · `LEDGER_HOST`(route53 설치처만) |
| `<CLOUD_ACCOUNT_ID>` · `<CLOUD_READ_ROLE>` | 목록을 읽을 다른 계정 · 그 계정의 읽기 전용 역할 | `.env` 의 `CLOUD_AWS_ROLE_ARN`(cloud 설치처만) |

`BACKUP_S3_URI` 의 접두어를 `ledger` 가 아닌 값으로 정했다면 `instance-role-policy.json` 과 `backup-bucket-lifecycle.json` 의 `ledger/` 를 같은 값으로 바꾼다. 덤프는 `ledger/daily/` · `ledger/predeploy/` 아래에 쌓이므로 `ledger/` 규칙 하나가 둘을 함께 덮는다(08-cloud "규칙은 접두어마다 둘이다").

## 정해 둔 것

- **인스턴스 역할에 지우기 권한이 없다.** `s3:DeleteObject` · `s3:DeleteObjectVersion` · `s3:PutLifecycleConfiguration` 같은 동작을 넣지 않는다. 서버가 침해되어도 백업과 세션 기록을 지울 수 없게 하는 것이 08-cloud 의 원칙이다. `tests/arch/aws-drafts.test.ts` 가 막는다.
- **동작 `*` 를 쓰지 않는다.** 자원 `*` 는 자원 단위 권한을 받지 않는 동작에만 쓴다 — `ecr:GetAuthorizationToken`, `route53:ListHostedZonesByName` · `route53:GetChange`, `ssm:GetCommandInvocation`.
- **수명 규칙은 접두어마다 둘(만료 규칙 · 삭제 마커 규칙)이다.** S3 는 만료 일수(`Days`)와 만료된 삭제 마커 지우기(`ExpiredObjectDeleteMarker`)를 한 규칙에 함께 두는 것을 받지 않는다(S3 API LifecycleExpiration). 그래서 삭제 마커만 지우는 규칙을 접두어마다 하나 더 둔다.
- **배포 역할은 이 저장소의 `main` 에서만 받는다.** 신뢰 조건의 `sub` 가 `repo:<주인>/<이름>:ref:refs/heads/main` 하나다. 다른 가지 · PR · 다른 저장소의 작업은 역할을 받지 못한다.

## 확인하지 못한 것

- 실제 AWS 계정에 붙여 넣어 본 적이 없다 [불확실]. step-9-ec2 1 ~ 2단계에서 콘솔의 정책 검사기(IAM Access Analyzer "정책 검증")가 경고를 내면 08-cloud 와 대조해 이 파일을 고친다.
- `ssm:GetCommandInvocation` 이 자원 단위 권한을 받지 않는다는 것은 서비스 권한 참조(Service Authorization Reference, Systems Manager)를 기준으로 했다 [불확실 — 콘솔에서 한 번 더 확인].
- Route 53 의 `ChangeResourceRecordSetsNormalizedRecordNames` 조건 값은 소문자 · 끝 점 없는 이름이다. 접속 주소에 대문자가 있으면 소문자로 적는다.
