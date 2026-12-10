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

날짜별로 기본 플랜(Plan A)과 비 오는 날 플랜(Plan B)을 탭으로 바꿀 수 있습니다. 항공·체크인/체크아웃·기린 견학·투어 집합 같은 고정 일정은 A/B 공통이고, 야외 위주 일정만 Plan B에서 실내 대안으로 바뀝니다. 선택은 날짜별로 브라우저에 저장돼 새로고침해도 유지됩니다.

Plan B 데이터와 Plan A 보정은 `plan-b.json`에 있습니다. `plan.json`은 기존 일정 그대로 유지됩니다.

- `plan-b.json`의 `days[날짜].planA`: Plan A 보정 — `removeTimes`(빼는 시간), `replace`(바꾸는 일정), `add`(추가 일정), `addTips`(추가 주의사항), `note`(날짜 안내 문구)
- `plan-b.json`의 `days[날짜].planB`: Plan B — Plan A에 `replace`/`add`/`removeTimes`/`addTips`를 적용한 것. 각 교체 항목에는 비 대안인 이유(`planBReason`)가 있습니다.
- `plan-b.json`의 `places`: Plan B에서만 쓰는 장소 8곳. 좌표가 없는 장소는 지도 핀 없이 목록·길찾기(검색)로만 표시됩니다.

반영된 내용:

- 오아시스21은 2026-11-04~2027-07 공사 예정이라 12/17 21:30 야경에서 제외했습니다. 대안: 12/18 다이 나고야 스카이가든 일루미네이션, 12/19 히사야오도리 크리스마스 마켓.
- 마지막 날(12/20)은 여유 있게: 멘타이파크·토코나메는 선택 사항이고, 기본은 14:19 μSKY로 공항 이동합니다. 15:20 택시는 마지노선입니다.

## PWA 설치

정적 웹앱 + 서비스 워커(`sw.js`)라서 오프라인에서도 일정이 보입니다. `manifest.webmanifest`가 포함돼 있어 홈 화면에 설치할 수 있습니다.

- Android(Chrome): 주소창의 설치 아이콘 또는 메뉴 → 홈 화면에 추가
- iPhone(Safari): 공유 버튼 → 홈 화면에 추가

설치 후에는 오프라인에서도 일정·장소 목록이 열립니다(지도 타일은 온라인일 때만 표시됩니다). 서비스 워커는 `index.html`, `style.css`, `app.js`, `plan.json`, `plan-b.json`, `manifest.webmanifest`, `icon.svg`를 캐시합니다.
