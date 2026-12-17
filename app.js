// 모든 데이터는 plan.json에서 읽는다. 일정/장소 변경은 plan.json만 수정하면 된다.
// Plan B(비 오는 날) 및 Plan A 보정은 plan-b.json에서 읽어 합친다. plan.json은 건드리지 않는다.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let plan, planBData = null, places = {}, usage = {}, map, layer, markers = {}, here = null, hereMarker = null;
let planRaw = '', planBRaw = '', swRegistration = null, lastVisibleCheck = 0; // 즉시 갱신용 상태
let dayState = null; // 지금 화면의 플랜 상태(헤더 Plan A/B 스위치용)
const hasMap = () => typeof L !== 'undefined' && !!map && !!layer; // Leaflet CDN 실패 시에도 일정은 표시

function mapsUrl(p) {
  if (p.url) return p.url;
  if (p.cid) return `https://maps.google.com/?cid=${p.cid}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.q || p.name)}`;
}
const dirUrl = (p) => (p.lat != null && p.lng != null)
  ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=transit`
  : mapsUrl(p);

function distance(p) {
  if (!here || p.lat == null || p.lng == null) return null;
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(p.lat - here.lat), dLng = rad(p.lng - here.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(here.lat)) * Math.cos(rad(p.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function fmtDist(m) {
  if (m == null) return '';
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}
const cat = (p) => plan.categories[p.category] || plan.categories.unknown || { label: p.category, color: '#999' };

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const weekday = (date) => WEEK[new Date(`${date}T12:00:00+09:00`).getDay()];
const isClosed = (h) => /휴무/.test(h || '');

// wd가 있으면 그 요일 영업시간만, 없으면 휴무일 요약 + 주간 영업시간 펼치기
function hoursHtml(p, wd) {
  const h = p.hours;
  if (!h) return '';
  if (wd) {
    const t = h[wd];
    if (!t) return '';
    return `<div class="hours${isClosed(t) ? ' closed' : ''}">🕒 ${wd}요일 ${isClosed(t) ? '휴무 — 방문일 휴무!' : esc(t)}</div>`;
  }
  const off = Object.keys(h).filter((k) => isClosed(h[k]));
  return `<details class="hours"><summary>🕒 ${off.length ? `휴무 ${off.join('·')}` : '연중무휴'} · 영업시간</summary>
    ${Object.entries(h).map(([k, v]) => `<div${isClosed(v) ? ' class="closed"' : ''}>${k} ${esc(v)}</div>`).join('')}</details>`;
}

function placeRow(p, extra = '', wd = null) {
  const c = cat(p);
  return `
    <div class="place" data-place="${esc(p.id)}">
      <div class="place-main">
        <span class="dot" style="background:${c.color}"></span>
        <div class="place-text">
          <div class="place-name">${esc(p.name)}</div>
          <div class="place-sub">
            <span class="badge" style="color:${c.color};border-color:${c.color}">${esc(c.label)}</span>
            ${p.source === 'list' ? '<span class="tag saved">★ 저장됨</span>' : p.source === 'insta' ? '<span class="tag saved">★ 인스타</span>' : ''}
            <span class="dist" data-dist="${esc(p.id)}">${fmtDist(distance(p))}</span>
            ${extra}
          </div>
          ${p.gtype || p.note ? `<div class="place-note">${[p.gtype, p.note].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
          ${hoursHtml(p, wd)}
        </div>
      </div>
      <div class="btns">
        <a class="btn" href="${mapsUrl(p)}" target="_blank" rel="noopener">지도</a>
        <a class="btn primary" href="${dirUrl(p)}" target="_blank" rel="noopener">길찾기</a>
      </div>
    </div>`;
}

function popupHtml(p) {
  return `<b>${esc(p.name)}</b><br>${esc(cat(p).label)} ${fmtDist(distance(p))}<br>
    <a href="${mapsUrl(p)}" target="_blank" rel="noopener">지도</a> · <a href="${dirUrl(p)}" target="_blank" rel="noopener">길찾기</a>`;
}

function addMarker(p, opts = {}) {
  if (!hasMap()) return null;
  if (p.lat == null || p.lng == null) return null; // 좌표 없는 장소(Plan B 신규)는 지도에 표시하지 않음
  let m;
  if (opts.num != null) {
    m = L.marker([p.lat, p.lng], {
      icon: L.divIcon({ className: 'num-icon', html: `<span style="background:${cat(p).color}">${opts.num}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
      zIndexOffset: 1000,
    });
  } else {
    m = L.circleMarker([p.lat, p.lng], { radius: opts.small ? 6 : 8, color: '#fff', weight: 2, fillColor: cat(p).color, fillOpacity: opts.small ? 0.6 : 0.95 });
  }
  m.bindPopup(() => popupHtml(p));
  m.on('click', () => highlight(p.id, false));
  m.addTo(layer);
  if (!markers[p.id] || opts.num != null) markers[p.id] = m;
  return m;
}

function focusPlace(id) {
  const p = places[id];
  if (!p || p.lat == null || p.lng == null) return;
  if (!hasMap()) { highlight(id, false); return; }
  map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 16), { duration: 0.6 });
  markers[id]?.openPopup();
  highlight(id, false);
}
function highlight(id, scroll = true) {
  document.querySelectorAll('.place.active').forEach((el) => el.classList.remove('active'));
  const el = document.querySelector(`.place[data-place="${CSS.escape(id)}"]`);
  if (el) { el.classList.add('active'); if (scroll) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}

let lastBounds = null;
function fit(latlngs) {
  latlngs = latlngs.filter(([la, ln]) => la != null && ln != null);
  if (!latlngs.length || !hasMap()) return;
  lastBounds = L.latLngBounds(latlngs);
  map.fitBounds(lastBounds, { padding: [30, 30], maxZoom: 16 });
}

// 첫 방문 일정 키 (미배치는 맨 뒤)
const visitKey = (p) => (usage[p.id] || []).map((x) => `${x.planB ? '}' : ''}${x.date} ${x.time}`).sort()[0] || '~'; // B안은 실제 일정 뒤, 미배치보다 앞

function renderPlaces() {
  const list = Object.values(places);
  const mode = localStorage.getItem('placeSort') || 'dist';
  const byDist = mode === 'dist' && here;
  list.sort(byDist ? (a, b) => distance(a) - distance(b) : (a, b) => (visitKey(a) < visitKey(b) ? -1 : visitKey(a) > visitKey(b) ? 1 : 0));
  const t = plan.trip;
  const html = list.map((p) => {
    const u = [...(usage[p.id] || [])].sort((x, y) => (`${x.date} ${x.time}` < `${y.date} ${y.time}` ? -1 : 1));
    const tags = u.length
      ? u.map((x) => `<span class="tag go" data-go="${esc(x.date)}@${esc(x.time)}">${esc(x.label)} ${esc(x.time)} ›</span>`).join('')
      : '<span class="tag none">미배치</span>';
    return placeRow(p, tags);
  }).join('');
  $('#content').innerHTML = `
    <details class="info"><summary>${esc(t.dates)} · 여행 정보</summary>
      <ul>${(t.info || []).map((s) => `<li>${esc(s)}</li>`).join('')}
        ${t.hoursAsOf ? `<li>🕒 영업시간은 구글 지도 ${esc(t.hoursAsOf)} 기준 — 연말에는 바뀔 수 있음</li>` : ''}</ul>
      ${t.listUrl ? `<a href="${t.listUrl}" target="_blank" rel="noopener">구글 지도 저장 목록 열기</a>` : ''}
    </details>
    <div class="list-head">
      <span class="section-title">전체 장소 ${list.length}곳</span>
      <span class="sort">
        <button data-sort="dist" class="${mode === 'dist' ? 'on' : ''}">가까운 순</button>
        <button data-sort="visit" class="${mode === 'visit' ? 'on' : ''}">방문 일정 순</button>
      </span>
    </div>
    ${mode === 'dist' && !here ? '<div class="item-note">현위치를 확인하는 중이라 우선 방문 일정 순으로 보여줍니다.</div>' : ''}
    ${html}`;
  list.forEach((p) => addMarker(p));
  fit(list.filter((p) => p.lat != null && p.lng != null).map((p) => [p.lat, p.lng]));
}

// 이전 장소 → 이 장소 이동 구간 (시간·수단·환승·요금·예약)
function legHtml(t) {
  if (!t) return '';
  const head = [t.depart && t.depart !== '—' ? `${esc(t.depart)} 출발` : '', esc(t.duration), (t.modes || []).map(esc).join(' → ')]
    .filter(Boolean).join(' · ');
  return `
      <div class="leg">
        <div class="leg-head">🚇 이동 · ${head}</div>
        ${(t.steps || []).length ? `<ol class="leg-steps">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
        ${t.fare ? `<div class="leg-fare">💴 ${esc(t.fare)}</div>` : ''}
        ${t.reserve ? `<div class="leg-reserve">🎫 ${esc(t.reserve)}</div>` : ''}
      </div>`;
}

// ---- Plan A/B (plan-b.json) ----
function cloneItem(it) { return { ...it, places: [...(it.places || [])], tips: [...(it.tips || [])] }; }
function applyDayEdits(items, edits) {
  if (!edits) return items;
  let out = items.map(cloneItem);
  (edits.removeTimes || []).forEach((t) => { out = out.filter((it) => it.time !== t); });
  Object.entries(edits.replace || {}).forEach(([t, ni]) => {
    const i = out.findIndex((it) => it.time === t);
    if (i >= 0) out[i] = cloneItem(ni);
  });
  (edits.add || []).forEach((ni) => out.push(cloneItem(ni)));
  Object.entries(edits.addTips || {}).forEach(([t, tips]) => {
    const it = out.find((x) => x.time === t);
    if (it) it.tips.push(...tips);
  });
  return out;
}
const planModeKey = (date) => `planMode:${date}`;
const getPlanMode = (date) => (localStorage.getItem(planModeKey(date)) === 'B' ? 'B' : 'A');
function setPlanMode(date, mode) { localStorage.setItem(planModeKey(date), mode); render(); }
// 헤더의 Plan A/B 스위치: B안이 있는 날에만 보이고, 지금 모드를 표시한다
function syncHeadTools() {
  const sw = $('#plan-switch');
  if (!sw) return;
  sw.hidden = !dayState?.hasB;
  sw.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.planmode === (dayState?.mode || 'A')));
}
// 상세설명(메모·팁·이동 구간·장소 부가정보) 접기/펴기 — 선택은 기기에 저장한다
function setDetailsHidden(hidden) {
  document.body.classList.toggle('details-hidden', hidden);
  try { localStorage.setItem('detailsHidden', hidden ? '1' : ''); } catch (e) {}
  const btn = $('#detail-toggle');
  if (!btn) return;
  btn.textContent = hidden ? '상세 보기' : '상세 숨기기';
  btn.setAttribute('aria-pressed', hidden ? 'false' : 'true');
}
// 글자 크기: 작게(small·기본) · 보통(medium) · 크게(large) — 선택은 기기에 저장
const FONT_LEVELS = ['small', 'medium', 'large'];
function setFontLevel(level) {
  if (!FONT_LEVELS.includes(level)) level = 'small';
  document.documentElement.dataset.font = level;
  try { localStorage.setItem('fontLevel', level); } catch (e) {}
  document.querySelectorAll('#font-size button').forEach((b) => b.classList.toggle('on', b.dataset.font === level));
}
function dayView(day) {
  const o = planBData?.days?.[day.date] || null;
  let items = applyDayEdits(day.items, o?.planA);
  let note = o?.planA?.note || '';
  let mode = 'A';
  if (o?.planB) {
    mode = getPlanMode(day.date);
    if (mode === 'B') { items = applyDayEdits(items, o.planB); note = o.planB.note || note; }
  }
  items = [...items].sort((a, b) => a.time.localeCompare(b.time));
  return { items, note, mode, hasB: !!o?.planB };
}
// GitHub Pages는 Cache-Control: max-age=600 이라 그냥 fetch하면 10분 묵은 일정이 보인다 — no-store로 항상 새로 받는다.
async function fetchJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${url} HTTP ${r.status}`);
  const text = await r.text();
  return { text, data: JSON.parse(text) };
}
// plan.json(+plan-b.json)을 처음부터 다시 조립한다 — 갱신 때 장소·사용내역이 겹쳐 쌓이지 않게
function buildData(p, pb) {
  plan = p;
  planBData = pb || null;
  places = {};
  usage = {};
  plan.places.forEach((x) => { places[x.id] = x; });
  plan.days.forEach((d) => d.items.forEach((it) => (it.places || []).forEach((id) => {
    (usage[id] ||= []).push({ date: d.date, label: d.label, time: it.time, planB: it.route === false });
  })));
  applyPlanB();
  document.title = plan.trip.title;
  $('#title').textContent = plan.trip.title;
}
function buildTabs() {
  $('#tabs').innerHTML = [['places', '장소'], ...plan.days.map((d) => [d.date, d.label])]
    .map(([k, l]) => `<button data-tab="${esc(k)}">${esc(l)}</button>`).join('');
}
const REFRESH_MS = 30000;
// 일정이 실제로 바뀌었을 때만, 보던 위치·지도 화면은 그대로 두고 다시 그린다
async function refreshData() {
  let a;
  try { a = await fetchJson('plan.json'); } catch (e) { return; } // 오프라인 등 — 지금 화면을 그대로 둔다
  let b = null;
  try { b = await fetchJson('plan-b.json'); } catch (e) { b = null; }
  const changed = a.text !== planRaw || (!!b && b.text !== planBRaw);
  if (!changed) return;
  planRaw = a.text;
  if (b) planBRaw = b.text;
  buildData(a.data, b ? b.data : planBData);
  buildTabs();
  render({ keepView: true });
}
function applyPlanB() {
  if (!planBData) return;
  (planBData.places || []).forEach((p) => { places[p.id] = p; });
  (planBData.infoAdd || []).forEach((s) => plan.trip.info.push(s));
  Object.entries(planBData.days || {}).forEach(([date, o]) => {
    const day = plan.days.find((d) => d.date === date);
    if (!day) return;
    const collect = (edits, isB) => {
      if (!edits) return;
      const pushIds = (it) => (it.places || []).forEach((id) => {
        (usage[id] ||= []).push({ date, label: day.label, time: it.time, planB: isB });
      });
      (edits.add || []).forEach(pushIds);
      Object.values(edits.replace || {}).forEach(pushIds);
    };
    collect(o.planA, false);
    collect(o.planB, true);
  });
}

function renderDay(day) {
  const { items, note, mode, hasB } = dayView(day);
  dayState = { mode, hasB }; // 헤더 스위치가 이 값을 따른다(syncHeadTools)
  const route = [];
  const wd = weekday(day.date);
  let n = 0;
  const html = items.map((it) => {
    const ps = (it.places || []).map((id) => places[id]).filter(Boolean);
    let num = '';
    if (it.route === false) {
      ps.forEach((p) => addMarker(p, { small: true })); // 동선 제외 (예: B안)
    } else if (ps.length) {
      const main = ps[0];
      const last = route[route.length - 1];
      if (main.lat != null && main.lng != null && (!last || last.id !== main.id)) route.push(main);
      num = ++n;
      addMarker(main, { num });
      ps.slice(1).forEach((p) => addMarker(p, { small: true }));
    }
    const rows = ps.map((p, i) => placeRow(p, i && !it.visitAll ? '<span class="tag alt">대안</span>' : '', wd)).join('');
    return `${legHtml(it.transit)}
      <div class="item${it.fixed ? ' fixed' : ''}${it.route === false ? ' offroute' : ''}" data-time="${esc(it.time)}">
        <div class="item-head">
          <span class="time">${esc(it.time)}</span>
          ${num ? `<span class="num">${num}</span>` : ''}
          <span class="item-title">${esc(it.title)}</span>
          ${it.fixed ? '<span class="fixed-tag">예약 확정</span>' : ''}
        </div>
        ${it.note ? `<div class="item-note">${esc(it.note)}</div>` : ''}
        ${it.planBReason ? `<div class="item-note planb-why">☔ ${esc(it.planBReason)}</div>` : ''}
        ${(it.tips || []).length ? `<ul class="tips">${it.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        ${rows}
      </div>`;
  }).join('');
  $('#content').innerHTML = `<div class="section-title">${esc(day.label)} · ${esc(day.title)}</div>${note ? `<div class="plan-note">${esc(note)}</div>` : ''}${html}`;
  if (route.length > 1 && hasMap()) {
    L.polyline(route.map((p) => [p.lat, p.lng]), { color: '#2e86ab', weight: 4, opacity: 0.8, dashArray: '8 6' }).addTo(layer);
  }
  fit(items.flatMap((it) => (it.places || []).map((id) => places[id]).filter((p) => p && p.lat != null && p.lng != null).map((p) => [p.lat, p.lng])));
}

// 해시 형식: #<탭> 또는 #<날짜>@<시간> (해당 일정으로 스크롤)
const hashParts = () => decodeURIComponent(location.hash.slice(1)).split('@');
const currentTab = () => hashParts()[0] || defaultTab();
const tabKeys = () => ['places', ...plan.days.map((d) => d.date)];
const isWide = () => matchMedia('(min-width: 600px)').matches;

function scrollToEl(el) {
  const mapH = !isWide() && !document.body.classList.contains('map-hidden') ? $('#map').offsetHeight : 0;
  const top = el.getBoundingClientRect().top + window.scrollY - $('header').offsetHeight - mapH - 8;
  window.scrollTo({ top, behavior: 'smooth' });
}

function render(opts = {}) {
  const keepView = !!opts.keepView; // 백그라운드 갱신: 스크롤·지도 화면을 유지
  const key = currentTab();
  const time = hashParts()[1];
  const scrollY = keepView ? window.scrollY : 0;
  const view = keepView && map ? { center: map.getCenter(), zoom: map.getZoom() } : null;
  document.querySelectorAll('#tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === key);
    if (b.dataset.tab === key) b.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });
  if (layer) layer.clearLayers();
  markers = {};
  const day = plan.days.find((d) => d.date === key);
  if (day) renderDay(day);
  else { dayState = null; renderPlaces(); }
  syncHeadTools();
  if (view) {
    map.setView(view.center, view.zoom, { animate: false }); // fit()이 옮긴 화면을 원래대로
    requestAnimationFrame(() => window.scrollTo(0, scrollY));
  } else window.scrollTo(0, 0);
  const target = !keepView && time && document.querySelector(`.item[data-time="${CSS.escape(time)}"]`);
  if (target) {
    target.classList.add('flash');
    const first = target.querySelector('.place');
    if (first) focusPlace(first.dataset.place);
    requestAnimationFrame(() => scrollToEl(target));
  }
}

function defaultTab() {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
  return plan.days.some((d) => d.date === today) ? today : 'places';
}

function onPosition(pos) {
  const first = !here;
  here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
  $('#loc-status').textContent = `📍 현위치 ±${Math.round(pos.coords.accuracy)}m`;
  if (!hereMarker) {
    if (hasMap()) hereMarker = L.circleMarker([here.lat, here.lng], { radius: 7, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }).addTo(map).bindPopup('현위치');
  } else hereMarker.setLatLng([here.lat, here.lng]);
  document.querySelectorAll('[data-dist]').forEach((el) => { el.textContent = fmtDist(distance(places[el.dataset.dist])); });
  if (first && currentTab() === 'places' && (localStorage.getItem('placeSort') || 'dist') === 'dist') render(); // 가까운 순으로 다시 정렬
}

async function init() {
  const main = await fetchJson('plan.json');
  planRaw = main.text;
  let sub = null;
  try { sub = await fetchJson('plan-b.json'); planBRaw = sub.text; } catch (e) { sub = null; }
  buildData(main.data, sub && sub.data);
  buildTabs();
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) location.hash = encodeURIComponent(b.dataset.tab);
  });
  $('#content').addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const sort = e.target.closest('[data-sort]');
    if (sort) { localStorage.setItem('placeSort', sort.dataset.sort); render(); return; }
    const go = e.target.closest('[data-go]');
    if (go) { location.hash = encodeURIComponent(go.dataset.go); return; }
    const el = e.target.closest('.place');
    if (el) focusPlace(el.dataset.place);
  });
  // 헤더 도구줄: Plan A/B 스위치 · 글자 크기 · 상세 숨기기/보기
  $('#head-tools').addEventListener('click', (e) => {
    const pm = e.target.closest('#plan-switch button[data-planmode]');
    if (pm) { setPlanMode(currentTab(), pm.dataset.planmode); return; }
    const fs = e.target.closest('#font-size button[data-font]'); // html[data-font]와 겹치지 않게 버튼으로 한정
    if (fs) { setFontLevel(fs.dataset.font); return; }
    if (e.target.closest('#detail-toggle')) setDetailsHidden(!document.body.classList.contains('details-hidden'));
  });
  setFontLevel(localStorage.getItem('fontLevel') || 'small');
  setDetailsHidden(!!localStorage.getItem('detailsHidden'));

  const syncHeadH = () => document.documentElement.style.setProperty('--head-h', `${$('header').offsetHeight}px`);
  new ResizeObserver(syncHeadH).observe($('header'));
  syncHeadH();

  if (typeof L !== 'undefined') {
    map = L.map('map', { zoomControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
  } else {
    document.body.classList.add('map-hidden');
    $('#map').textContent = '지도를 불러오지 못했습니다. 일정은 그대로 볼 수 있습니다.';
  }

  const setMapHidden = (hidden) => {
    document.body.classList.toggle('map-hidden', hidden);
    $('#map-toggle').textContent = hidden ? '🗺 지도 펴기' : '🗺 지도 접기';
    localStorage.setItem('mapHidden', hidden ? '1' : '');
    if (!hidden && map) { map.invalidateSize(); if (lastBounds) map.fitBounds(lastBounds, { padding: [30, 30], maxZoom: 16 }); }
  };
  $('#map-toggle').addEventListener('click', () => setMapHidden(!document.body.classList.contains('map-hidden')));
  setMapHidden(!!localStorage.getItem('mapHidden'));

  // 좌우 스와이프로 탭 이동 (지도 위 드래그는 제외)
  let touch = null;
  $('#content').addEventListener('touchstart', (e) => {
    touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  $('#content').addEventListener('touchend', (e) => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const keys = tabKeys(), i = keys.indexOf(currentTab()) + (dx < 0 ? 1 : -1);
    if (i >= 0 && i < keys.length) location.hash = encodeURIComponent(keys[i]);
  }, { passive: true });

  window.addEventListener('hashchange', render);
  render();
  // 서비스워커 갱신으로 새로고침된 경우 보던 위치로 되돌린다
  try {
    const y = sessionStorage.getItem('restoreScrollY');
    if (y != null) {
      sessionStorage.removeItem('restoreScrollY');
      requestAnimationFrame(() => window.scrollTo(0, parseInt(y, 10) || 0));
    }
  } catch (e) {}

  // 앱을 다시 열었을 때(닫혀 있던 시간이 30초 이상이면) 일정·서비스워커를 새로 확인한다
  lastVisibleCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastVisibleCheck < REFRESH_MS) return;
    lastVisibleCheck = Date.now();
    refreshData();
    swRegistration?.update().catch(() => {});
  });

  if ('geolocation' in navigator) {
    navigator.geolocation.watchPosition(onPosition, () => { $('#loc-status').textContent = '📍 위치 꺼짐'; },
      { enableHighAccuracy: true, maximumAge: 30000 });
  } else $('#loc-status').textContent = '📍 위치 미지원';
}

init().catch((e) => { $('#content').textContent = `plan.json을 불러오지 못했습니다: ${e.message}`; });

// PWA: 서비스 워커 등록 (실패해도 일정 표시는 그대로 동작)
// updateViaCache:'none' — sw.js 자체가 HTTP 캐시에 묶여 구버전이 계속 도는 일을 막는다
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((reg) => { swRegistration = reg; reg.update().catch(() => {}); })
      .catch(() => {});
  });
  // 새 서비스워커가 활성화되면 앱 셸(HTML/JS/CSS)도 최신으로 — 보던 스크롤 위치는 유지한 채 새로고침
  let hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; } // 첫 설치에는 새로고침하지 않는다
    if (reloading) return;
    reloading = true;
    try { sessionStorage.setItem('restoreScrollY', String(window.scrollY)); } catch (e) {}
    location.reload();
  });
}
