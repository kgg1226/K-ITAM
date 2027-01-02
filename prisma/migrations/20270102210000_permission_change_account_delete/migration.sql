-- 로그인 계정 삭제의 기록 종류(02-data-model "permission_change").
-- 허용 값을 하나 더할 뿐이라 구 이미지도 이 스키마에서 돈다(05-operations "배포").
ALTER TABLE "permission_change" DROP CONSTRAINT "permission_change_kind_check";
ALTER TABLE "permission_change"
    ADD CONSTRAINT "permission_change_kind_check" CHECK ("kind" IN ('ROLE','GROUP_MEMBER','GROUP_GRANT','USER_GRANT','VISIBILITY','IP_RESTRICT','SUPERADMIN','MANAGER','ACCOUNT_DELETE'));
