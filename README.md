# 나고야 여행 플래너

https://johun204.github.io/nagoya-trip/

정적 웹앱입니다 (Leaflet + OpenStreetMap). 일정과 장소는 모두 `plan.json`에 있어서, 계획이 바뀌면 이 파일만 고치면 됩니다.

- `trip`: 제목, 날짜, 상단 정보
- `categories`: 장소 종류별 이름과 색
- `places`: 장소 (`id`, `name`, `category`, `lat`, `lng`, 선택: `source`(`list`면 ★저장됨, `insta`면 ★인스타 표시), `cid`(구글 지도 ID), `q`(구글 지도 검색어), `url`, `note`(코멘트), `gtype`·`hours`(구글 지도에서 자동 수집))
- `days[].items`: `time`, `title`, `places`(장소 id 목록, 첫 번째가 동선용 대표 장소, 나머지는 대안), `transit`(이전 장소에서 오는 이동: `depart`, `duration`, `modes`, `steps`, `fare`, `reserve`), `tips`(주의사항 목록), `note`, `fixed`(예약 확정), `route`(false면 동선·번호에서 제외, 예: B안), `visitAll`(true면 places를 모두 방문 — '대안' 표시 안 함)

`python3 sync_list.py`를 실행하면 구글 지도 공유 목록 "나고야"의 새 장소를 `places`에 추가하고, 목록에서 빠진 장소는 제거합니다.
`python3 fetch_info.py [id ...]`를 실행하면 구글 지도에서 영업시간(`hours`)과 업종(`gtype`)을 채웁니다 (id를 주면 해당 장소만).

## Plan A / Plan B (비 오는 날)

날짜별로 기본 플랜(Plan A)과 비 오는 날 플랜(Plan B)을 상단 고정 헤더의 `☀ Plan A / ☔ Plan B` 스위치로 바꿀 수 있습니다(스크롤해도 항상 보입니다). 항공·체크인/체크아웃·기린 견학·투어 집합 같은 고정 일정은 A/B 공통이고, 야외 위주 일정만 Plan B에서 실내 대안으로 바뀝니다. 선택은 날짜별로 브라우저에 저장돼 새로고침해도 유지됩니다.

Plan B 데이터와 Plan A 보정은 `plan-b.json`에 있습니다. `plan.json`은 기존 일정 그대로 유지됩니다.

- `plan-b.json`의 `days[날짜].planA`: Plan A 보정 — `removeTimes`(빼는 시간), `replace`(바꾸는 일정), `add`(추가 일정), `addTips`(추가 주의사항), `note`(날짜 안내 문구)
- `plan-b.json`의 `days[날짜].planB`: Plan B — Plan A에 `replace`/`add`/`removeTimes`/`addTips`를 적용한 것. 각 교체 항목에는 비 대안인 이유(`planBReason`)가 있습니다.
- `plan-b.json`의 `places`: Plan B에서만 쓰는 장소 8곳. 좌표가 없는 장소는 지도 핀 없이 목록·길찾기(검색)로만 표시됩니다.

반영된 내용:

- 12/17 밤은 2차(sakebar MUSUBI)·사카에 야경을 빼고, 저녁(燻銀 18:15) 뒤 편의점에서 내일 아침거리를 사서 숙소로 돌아와 대욕탕(3층·16:00~25:00)·휴식으로 바꿨습니다. 오아시스21은 2026-11-04~2027-07 공사 예정이라 어차피 옥상은 못 올라가고, 조명 대안은 12/18 다이 나고야 스카이가든 일루미네이션·12/19 히사야오도리 크리스마스 마켓입니다.
- 마지막 날(12/20)은 여유 있게: 멘타이파크·토코나메는 선택 사항이고, 기본은 14:19 μSKY로 공항 이동합니다. 15:20 택시는 마지노선입니다.

## 화면 조작 (헤더 둘째 줄)

- **☀ Plan A / ☔ Plan B**: 지금 보는 날의 플랜 전환. Plan B가 있는 날에만 나타납니다.
- **가− / 가 / 가+**: 본문 글자 크기(작게 14px · 보통 16px · 크게 18px). 기본은 가장 작은 "작게"이고, 선택은 브라우저에 저장됩니다. 헤더·버튼 글자는 고정이라 크기를 바꿔도 화면이 깨지지 않습니다.
- **상세 숨기기 / 상세 보기**: 누르면 일정 카드가 `시간 · 번호 · 제목`만 남고, 하위 방문장소·메모·팁은 감춰지며 이동(transit)은 `🚇 이동 · 출발 · 소요 · 수단` 한 줄만 남습니다. 다시 누르면 펼쳐집니다(상태 저장).

## PWA 설치

정적 웹앱 + 서비스 워커(`sw.js`)라서 오프라인에서도 일정이 보입니다. `manifest.webmanifest`(id `./`, PNG 아이콘 192·512 + SVG)가 포함돼 있어 홈 화면에 설치할 수 있습니다.

- Android(Chrome): 주소창의 설치 아이콘 또는 메뉴 → 홈 화면에 추가
- iPhone(Safari): 공유 버튼 → 홈 화면에 추가

설치 후에는 오프라인에서도 일정·장소 목록이 열립니다(지도 타일은 온라인일 때만 표시됩니다).

### 바로 갱신되는 구조

- `plan.json`·`plan-b.json`: 서비스 워커와 `app.js` 모두 `cache: 'no-store'`로 받아 GitHub Pages의 10분 HTTP 캐시를 건너뜁니다. 앱을 30초 이상 벗어났다 돌아오면(`visibilitychange`) 조용히 다시 받아, 바뀐 게 있을 때만 스크롤·지도 위치를 유지한 채 다시 그립니다.
- 앱 셸(`index.html`·`app.js`·`style.css`): 서비스 워커가 네트워크 우선(ETag 재검증)으로 처리하고, 서비스워커는 `updateViaCache: 'none'`으로 등록합니다. 새 워커가 활성화되면 보던 스크롤 위치를 유지한 채 한 번 새로고침됩니다.
- `index.html`이 `style.css?v=7`, `app.js?v=7`처럼 버전 쿼리를 붙여 브라우저 HTTP 캐시도 비켜갑니다. **`app.js`·`style.css`·`manifest.webmanifest`를 고치면 `index.html`의 `?v=` 값과 `sw.js`의 `CACHE` 이름을 함께 올려야** 다음 방문에 바로 반영됩니다.

