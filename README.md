# DotoLink

3인 팀이 운영하는 DotoLink의 비공개 저장소에서, 제가 맡은 추천·일정 백엔드 코드의 일부입니다.

- 서비스: https://apps.apple.com/kr/app/id6819843090
- 기준: `develop` `1dbc6d6e1` (2026-12-06)
- `.java`는 원본에 google-java-format만 적용했습니다. `.patch`는 팀원과 함께 고친 파일에서 제 커밋의 변경분입니다.

| 폴더 | 내용 | 볼 곳 |
| --- | --- | --- |
| `1-recommendation/read-scope` | 추천 준비 단계의 N+1 쿼리 수정 | `RecommendationReadScopeIntegrationTest.java` 192행: 문서 100개와 1,400개의 SELECT 횟수 비교 |
| `1-recommendation/main` | 추천 후보 선정과 순위 | `JdbcRecommendationStore.java` 456~482행: 질문 0.8·선호 0.2 코사인 유사도, 상위 20곳<br>`RecommendPlacesService.java` 144~171행: 모델 선택 실패 시 유사도 순위 반환 |
| `2-day-plan` | 자연어 하루 일정 추천 | `RecommendDayService.java`, `DayPlanRules.java` |
| `3-day-itinerary-save` | 하루 일정 저장 | 코스·일정·시간표를 한 트랜잭션으로 저장 |
| `4-virtual-thread-deadlock` | 가상 스레드 교착 수정 | `synchronized` 10곳을 `ReentrantLock`으로 전환, carrier 1개 조건 테스트 |
| `5-cloudfront-function` | CloudFront 함수의 경로 조회 | 16개 단위 블록과 이진 탐색 |
