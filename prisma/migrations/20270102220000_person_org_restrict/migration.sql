-- 조직을 삭제할 때 남은 사람의 조직이 이력 없이 비워지지 않게 한다(flows/lifecycle 6 "조직 · 직무 · 분류 · 설치 위치를 삭제할 때", 리뷰 R-424).
-- 퇴사자는 서비스가 같은 트랜잭션에서 상위 조직으로 옮기고 PERSON_UPDATE 를 남긴다. 검사와 삭제 사이에 배치된 사람이 있으면 외래 키가 삭제를 막는다(job_role_id 와 같다).
ALTER TABLE "person" DROP CONSTRAINT "person_org_id_fkey";
ALTER TABLE "person" ADD CONSTRAINT "person_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
