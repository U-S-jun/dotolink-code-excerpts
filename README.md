# DotoLink 코드 발췌

DotoLink(도토링크, 저장소 이름 PinPop)는 3인 팀이 만들어 운영하는 서비스이고 저장소는 비공개입니다. 이 저장소는 그중 제가 맡은 추천·일정 백엔드와 운영 코드의 일부를 옮긴 것입니다.

- 서비스: https://apps.apple.com/kr/app/id6819843090
- 발췌 기준: 비공개 저장소 `develop` 브랜치 `1dbc6d6e1` (2026-12-06)
- 작업 방식: 범위와 스펙을 정하고 Codex·Claude와 구현했으며, 검증과 운영 배포를 수행했습니다.
- `.java` 파일은 원본에 google-java-format(AOSP 스타일)만 적용했습니다. 바뀐 것은 줄바꿈과 들여쓰기이고 코드 토큰은 원본과 같습니다.
- `.patch` 파일은 팀원과 함께 고친 파일에서 제 커밋이 바꾼 부분이고 원본 그대로입니다. CloudFront 함수는 조회 부분만 잘라 냈습니다.

## 1. 추천 후보 선정

질문과 선호에 가까운 장소를 찾되, 소유권과 출처 권한은 유사도와 별개의 조건으로 먼저 거릅니다.

### 추천 준비 단계의 조회 범위 제한

운영에서 추천 요청이 약 3초 뒤 503으로 끝나던 문제의 수정입니다. 내 활성 카드 0개·공용 문서 1,400개 재현에서 추천 준비가 SQL을 14,083회 실행했습니다.

| 파일 | 내용 |
| --- | --- |
| `1-recommendation/read-scope/bound-recommendation-reads.patch` | 2026-11-22 병합. 공용 문서 조회를 요청 범위(본인의 활성 카드, 외부 허용 여부)로 한정하고 출처 권한을 배치로 판정 |
| `1-recommendation/read-scope/RecommendationReadScopeIntegrationTest.java` | 실제 PostgreSQL·pgvector 통합 테스트. 192행: 무관한 문서가 100개일 때와 1,400개일 때 SELECT 횟수가 같은지 비교 · 223행: 한 페이지 안에서는 횟수가 같고, 전체 범위는 마지막 페이지까지 포함 |

### 후보 선정과 순위

후보는 짧은 읽기 트랜잭션에서 스냅샷으로 고정하고, 임베딩과 모델 호출은 트랜잭션 밖에서 합니다. 순위는 고정한 스냅샷의 벡터를 대상으로 계산하고, 반환 직전에는 접근 권한만 다시 읽습니다.

| 파일 | 볼 곳 |
| --- | --- |
| `1-recommendation/main/RecommendPlacesService.java` | 60~95행: 지금 유효한 출처 권한만 남겨 후보를 읽음 · 132행: 후보 순위 · 144~171행: 모델이 후보 안에서 선택, 실패하면 유사도 순위를 반환 · 175~212행: 반환 직전 접근 권한 재확인 |
| `1-recommendation/main/JdbcRecommendationStore.java` | 310~385행: 소유권·범위·출처 권한으로 추천 대상 결정 · 456~482행: 질문 0.8·선호 0.2로 코사인 유사도를 합산해 상위 20곳 · 242~252행: 입력 해시가 일치할 때만 벡터 저장 |
| `1-recommendation/main/RecommendationPlacesService.java` | 설명 보강이 끝난 장소의 추천 문서 갱신 |
| `1-recommendation/main/RecommendationDocument.java`, `Vector768.java` | 추천 문서와 입력 해시, 768차원 벡터 |
| `1-recommendation/test/RecommendationServiceTest.java` | 추천 서비스 테스트 |

## 2. 자연어 하루 일정

모델은 서버가 확인한 후보 안에서만 시간표를 제안하고, 서버가 조건을 검사합니다.

| 파일 | 내용 |
| --- | --- |
| `2-day-plan/main/RecommendDayService.java` | 요청 해석, DB와 네이버 검색으로 후보 확인, 시간표 제안과 검사 |
| `2-day-plan/main/DayPlanRules.java` | 장소 이름·지역·활동 판정과 이동 시간 계산 |
| `2-day-plan/test/RecommendDayServiceTest.java` | 하루 일정 서비스 테스트 |

## 3. 하루 일정 저장

| 파일 | 내용 |
| --- | --- |
| `3-day-itinerary-save/SavedPlaceCourseService.day-itinerary.patch` | 2026-11-13 병합. 코스·일정·시간표를 한 쓰기 트랜잭션에서 만들고, 팀원이 만든 기존 코스 저장 경로(멱등 키 재시도 포함)에 연결 |
| `3-day-itinerary-save/main/DayTimetable.java` | 시간표 값 객체와 검증 |
| `3-day-itinerary-save/test/DayItineraryServiceTest.java` | 하루 일정 저장 테스트 |

## 4. 가상 스레드 교착 수정

| 파일 | 내용 |
| --- | --- |
| `4-virtual-thread-deadlock/KakaoLookupDispatcher.single-carrier.patch` | 2026-09-03 병합. 팀원이 만든 조회 디스패처에서 lifecycle monitor를 쓰던 `synchronized` 임계구역을 `ReentrantLock`으로 전환하고, carrier 스레드를 1개로 고정한 별도 JVM 테스트(`singleCarrierSubmitDispatchAndShutdownRemainLiveInForkedJvm`)를 추가 |

## 5. CloudFront 요청 함수의 경로 조회

| 파일 | 내용 |
| --- | --- |
| `5-cloudfront-function/functions.lookup.excerpt.mjs` | 경로 목록 전체를 복원해 순차 검색하던 방식(`releasePrograms`)과, 16개 단위 블록에서 이진 탐색으로 한 블록만 복원하는 방식(`LOOKUP`, `optimizedRequest`) |
