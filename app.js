/* ═══════════════════════════════════════════════
   라지오피스 통합관리 — 프론트
   화면은 이 페이지에서 그리고, 데이터만 GAS에 요청한다.
   ═══════════════════════════════════════════════ */

var S = { token: null, me: null, db: null, branch: 'all', screen: 'home', rentYear: null };

/* ── 판 확인 ───────────────────────────────────
   이 앱은 홈 화면에 추가하면 «앱»으로 뜬다(manifest display: standalone).
   그러면 한 번 연 화면이 계속 살아 있어, 새로고침 단추로 «자료»를 다시 받아도
   **코드는 처음 열었을 때 것 그대로**다. 고친 화면이 배포돼도 폰에는 오지 않는다.
   그래서 앱이 스스로 판을 확인하고, 새 판이 나왔으면 다시 불러오게 한다.       */

var APP_VER = '20260826a';           // ← docs/version.json·index.html의 ?v= 와 같은 값이어야 한다
var _verChecking = false;

/** 새 판이 나왔는지 확인하고, 나왔으면 다시 불러온다. 조용히 실패한다(오프라인 등). */
function checkVersion(알림) {
  if (_verChecking) return Promise.resolve();
  _verChecking = true;
  return fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      if (!j || !j.v || j.v === APP_VER) return;

      // 다시 불러왔는데도 판이 그대로면(캐시가 끝내 안 비워지거나 판 번호를 잘못 올린 경우)
      // 무한히 새로고침하게 된다. 같은 판으로는 한 번만 시도한다.
      var 표 = 'lo_reloaded_' + j.v;
      try {
        if (sessionStorage.getItem(표)) {
          console.warn('새 판 ' + j.v + '을 받지 못했습니다(현재 ' + APP_VER + '). 다시 시도하지 않습니다.');
          return;
        }
        sessionStorage.setItem(표, '1');
      } catch (e) {}

      if (알림) toast('새 판이 나왔습니다. 다시 불러옵니다…');
      // index.html까지 확실히 새로 받도록 주소에 표를 붙인다
      setTimeout(function () {
        location.replace(location.pathname + '?r=' + Date.now() + location.hash);
      }, 알림 ? 900 : 0);
    })
    .catch(function () {})
    .finally(function () { _verChecking = false; });
}

// 앱을 다시 앞으로 가져올 때마다 확인한다 — 폰에서 앱을 껐다 켜는 것과 같은 효과
document.addEventListener('visibilitychange', function () {
  if (document.hidden || !S.token) return;
  checkVersion(true);
  // 자정을 넘겨 다시 열었으면 «오늘»부터 고쳐 잡는다(안 그러면 지난달 기준으로 계산한다)
  if (refreshToday() && S.db) { paintChrome(); go(S.screen); }
});

/* ── API ─────────────────────────────────────── */

/** GAS 호출. text/plain으로 보내 프리플라이트를 피하고, 302를 따라간다. */
var _inflight = {};   // 같은 쓰기 요청 연타(더블클릭) 방지

// 방금 누른 버튼을 기억해 뒀다가, 그 클릭이 실제로 서버 요청을 냈으면
// 응답이 올 때까지 그 버튼만 "처리 중" 표시로 바꾼다(개별 저장 코드를 건드리지 않고 전부 적용).
var _lastClickedBtn = null;
document.addEventListener('click', function (e) {
  var b = e.target.closest('.btn');
  if (b) _lastClickedBtn = b;
}, true);

function api(action, payload) {
  // 조회는 중복 허용, 쓰기는 응답이 오기 전 재호출을 막는다 — GAS는 1~3초 걸려 더블클릭이 흔하다.
  //
  // 잠그는 단위는 «액션 + 보내는 내용»이다. 예전에는 액션 이름만으로 잠갔는데,
  // 검침값 저장처럼 **같은 액션을 여러 계약에 대해 한꺼번에 부르는** 화면에서
  // 첫 건만 나가고 나머지가 전부 «처리 중입니다»로 거부됐다 — 호실 두 개 이상의
  // 검침값을 넣으면 하나만 저장되던 것이 이 때문이다.
  var 쓰기 = ['bootstrap', 'login', 'tenant'].indexOf(action) < 0;
  var 키 = action;
  if (쓰기) {
    try { 키 = action + '|' + JSON.stringify(payload || {}); } catch (e) { 키 = action; }
  }
  if (쓰기 && _inflight[키]) {
    return Promise.reject(new Error('처리 중입니다. 잠시만 기다려 주세요.'));
  }
  if (쓰기) _inflight[키] = true;
  var 누른버튼 = 쓰기 ? _lastClickedBtn : null;
  if (누른버튼) { 누른버튼.classList.add('loading'); 누른버튼.disabled = true; }
  document.body.classList.add('busy');
  return fetch(CONFIG.API_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: action, token: S.token, payload: payload || {} })
  }).then(function (r) {
      // GAS가 할당량 초과·스크립트 오류로 HTML을 돌려주면 r.json()이 «Unexpected token '<'»를
      // 던져 그대로 화면에 뜬다. 사람이 읽을 수 있는 말로 바꿔 준다.
      if (!r.ok) throw new Error('서버에 연결하지 못했습니다(' + r.status + '). 잠시 후 다시 시도해 주세요.');
      return r.json().catch(function () {
        throw new Error('서버 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.');
      });
    })
    .then(function (j) {
      if (!j.ok) throw new Error(j.error || '요청을 처리하지 못했습니다.');
      return j.data;
    })
    .catch(function (e) {
      // 토큰은 6시간이면 끊긴다. 예전에는 loadAll에서만 로그아웃 처리를 해서,
      // 아침에 열어 둔 화면으로 오후에 저장하면 빨간 토스트만 뜨고 입력한 내용은
      // 그대로 남은 채 아무 일도 안 일어났다. 어디서 났든 로그인 화면으로 돌려보낸다.
      if (/로그인/.test(e.message) && S.token) {
        logout();
        toast('로그인이 풀렸습니다. 다시 로그인해 주세요.', true);
      }
      throw e;
    })
    .finally(function () {
      if (쓰기) delete _inflight[키];
      if (누른버튼) { 누른버튼.classList.remove('loading'); 누른버튼.disabled = false; }
      if (!Object.keys(_inflight).length) document.body.classList.remove('busy');
    });
}

/* ── 화면 도구 ───────────────────────────────── */

var $ = function (s) { return document.querySelector(s); };
var won = function (n) { return (Number(n) || 0).toLocaleString('ko-KR'); };
var esc = function (s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};
var pad2 = function (n) { return ('0' + n).slice(-2); };
var ymOf = function (d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1); };
/** '2026-03-01'·Date 무엇이 와도 'YYYY-MM'만 떼어 낸다 (없으면 빈 문자열) */
var ymStr = function (v) {
  if (!v) return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : ymOf(v);
  var m = String(v).match(/^(\d{4})-(\d{2})/);
  return m ? m[1] + '-' + m[2] : '';
};
var today = new Date();
var YM = ymOf(today);

/**
 * 오늘 날짜를 다시 잡는다.
 *
 * 홈 화면에 추가한 앱은 껐다 켜도 화면이 계속 살아 있어서, 8월 31일에 열어 둔 채
 * 9월 1일에 다시 보면 **여전히 «8월»로 계산한다** — 수금률·미납 판정·마감+N일·
 * 만기 D-day가 전부 어긋난다. 새로고침을 눌러도 자료만 새로 받을 뿐이었다.
 * 날짜가 실제로 바뀌었을 때만 true를 준다(그때만 다시 그리면 된다).
 */
function refreshToday() {
  var 이제 = new Date();
  if (ymOf(이제) === YM && 이제.toDateString() === today.toDateString()) return false;
  today = 이제;
  YM = ymOf(이제);
  return true;
}

function toast(msg, isErr) {
  var t = $('#toast');
  t.textContent = msg;
  t.className = 'on' + (isErr ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { t.className = ''; }, 2600);
}

function skeleton(n) {
  var out = '';
  for (var i = 0; i < (n || 3); i++) out += '<div class="card sk-card"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>';
  return '<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">' + out + '</div>';
}

/* ── 데이터 헬퍼 ─────────────────────────────── */

function branches() {
  return (S.db.호점 || []).slice().sort(function (a, b) { return (a.순서 || 0) - (b.순서 || 0); });
}
function inBranch(branchId) { return S.branch === 'all' || S.branch === branchId; }

/** 호점 순서 → 호실 순서. 호점별로 묶이지 않으면 "구평 1호실 → 형곡 1호실"처럼 섞인다. */
function rooms() {
  var ord = {};
  branches().forEach(function (b, i) { ord[b.id] = i; });
  return (S.db.호실 || []).filter(function (r) { return inBranch(r.호점id); })
    .sort(function (a, b) {
      var d = (ord[a.호점id] || 0) - (ord[b.호점id] || 0);
      return d !== 0 ? d : (a.순서 || 0) - (b.순서 || 0);
    });
}
function roomById(id) {
  return (S.db.호실 || []).filter(function (r) { return r.id === id; })[0] || null;
}
function branchById(id) {
  return (S.db.호점 || []).filter(function (b) { return b.id === id; })[0] || null;
}
function branchName(id) { var b = branchById(id); return b ? b.이름 : ''; }

/** 현재 호점 필터에 걸리는 입주중 계약. 호실 목록과 같은 순서로 돌려준다. */
function activeContracts() {
  var pos = {};
  rooms().forEach(function (r, i) { pos[r.id] = i; });
  return (S.db.계약 || []).filter(function (c) {
    return c.상태 === '입주중' && pos[c.호실id] !== undefined;
  }).sort(function (a, b) { return pos[a.호실id] - pos[b.호실id]; });
}
function contractOfRoom(roomId) {
  return (S.db.계약 || []).filter(function (c) {
    return c.호실id === roomId && c.상태 === '입주중';
  })[0] || null;
}
function ctxOf(c) {
  var r = roomById(c.호실id) || {};
  return { 호실: r.호실명 || '', 호점: branchName(r.호점id), 호점id: r.호점id };
}

function roomPrefix(r) {
  return S.branch === 'all' && branches().length > 1 ? branchName(r.호점id) + ' ' : '';
}

/**
 * 화면 안에 두는 호점 선택 드롭다운.
 *
 * 위쪽 호점 탭과 같은 값(S.branch)을 쓰므로 어느 쪽으로 골라도 결과가 같다.
 * 탭은 화면이 좁으면 밀려 안 보이는 데다, 표를 보다가 호점을 바꾸려면
 * 눈을 위로 올려야 해서 화면 안에도 둔다.
 */
function branchSelect(id, 전체라벨) {
  var bs = branches();
  if (bs.length < 2) return '';
  return '<label class="bsel"><span>호점</span><select id="' + id + '">' +
    '<option value="all"' + (S.branch === 'all' ? ' selected' : '') + '>' +
    esc(전체라벨 || '전체') + '</option>' +
    bs.map(function (b) {
      return '<option value="' + esc(b.id) + '"' + (b.id === S.branch ? ' selected' : '') + '>' +
        esc(b.이름) + '</option>';
    }).join('') + '</select></label>';
}

function wireBranchSelect(id) {
  var el = $('#' + id);
  if (!el) return;
  el.addEventListener('change', function () {
    S.branch = this.value;
    paintChrome();       // 위쪽 탭 강조도 같이 옮긴다
    go(S.screen);
  });
}

/**
 * 전체 보기일 때는 호점명을 앞에 붙인다 — 호점마다 "1호실"이 있어 구분이 안 되기 때문.
 * 호점명은 따로 감싸 둔다. 폰의 월별 표에서는 이 접두사가 칸을 다 먹어
 * "구평본점 1 / 호실"처럼 끊기므로 그때만 감춘다(위에 호점 탭이 있어 맥락은 남는다).
 */
function roomLabel(c) {
  var t = ctxOf(c);
  return S.branch === 'all' && branches().length > 1
    ? '<span class="bpre">' + esc(t.호점) + ' </span>' + esc(t.호실)
    : esc(t.호실);
}

/**
 * 청구액 = 이용료 + 부가세 + 관리비 — 서버 calcCharge_와 같은 규칙.
 * 부가세 칸이 비어 있으면 이용료의 10%로 본다(이용료를 바꾸면 같이 따라간다).
 */
function chargeOf(c) {
  return (Number(c.월세) || 0) + vatOf(c) + (Number(c.관리비) || 0);
}

function vatOf(c) {
  return isBlank(c.부가세) ? autoVat(c.월세) : (Number(c.부가세) || 0);
}

function isBlank(v) { return v === '' || v === null || v === undefined; }

/** 이용료의 10% */
function autoVat(이용료) {
  return Math.round((Number(이용료) || 0) * (Number((S.db.설정 || {}).부가세율 || 10)) / 100);
}
/**
 * 이 년월이 계약 기간 안인가 — 서버 inPeriod_와 같은 규칙.
 *
 * 계약을 갱신해 기간을 옮기면 **옛 기간의 월세 행이 그대로 남는다**. 돈이 오간
 * 기록이라 지울 수는 없지만, 그걸 미납으로 세면 이미 끝난 기간을 걸고 독촉하게 된다.
 * 기간을 못 읽으면 true — 자료가 부실하다고 미납을 통째로 놓치는 쪽이 더 위험하다.
 */
function inPeriod(c, ym) {
  if (!c) return false;
  var s = ymStr(c.시작일), e = ymStr(c.종료일);
  if (!s || !e) return true;
  var m = String(ym);
  return m >= s && m <= e;
}

/** 로드된 범위 안에서 이 계약의 가장 오래된 미납(청구>0·미완료·당월 이하·계약기간 안) 행 */
function oldestDue(contractId) {
  var c = (S.db.계약 || []).filter(function (x) { return String(x.id) === String(contractId); })[0];
  var best = null;
  (S.db.월세 || []).forEach(function (r) {
    if (String(r.계약id) !== String(contractId) || r.상태 === '완료') return;
    if (!(Number(r.청구액) > 0) || String(r.년월) > YM) return;
    if (!inPeriod(c, r.년월)) return;   // 갱신 전 옛 기간은 독촉 대상이 아니다
    if (!best || String(r.년월) < String(best.년월)) best = r;
  });
  return best;
}

function rentOf(contractId, ym) {
  return (S.db.월세 || []).filter(function (r) {
    return r.계약id === contractId && r.년월 === ym;
  })[0] || null;
}
function daysLeft(dateStr) {
  if (!dateStr) return null;
  var d = new Date(dateStr);
  if (isNaN(d)) return null;
  return Math.round((d - today) / 86400000);
}

var ST_BADGE = {
  완료: ['b-ok', '납부완료'], 부분: ['b-warn', '부분납부'], 미납: ['b-err', '미납']
};

/* ═══════════════════════════════════════════════
   화면: 홈
   ═══════════════════════════════════════════════ */

function renderHome() {
  var all = rooms();
  var act = activeContracts();
  var 입주율 = all.length ? Math.round(act.length / all.length * 1000) / 10 : 0;

  var 청구 = 0, 수납 = 0, 미납 = [], 부분 = [], 완료 = 0;
  act.forEach(function (c) {
    var r = rentOf(c.id, YM);
    if (!r) return;
    청구 += Number(r.청구액) || 0;
    수납 += Number(r.입금액) || 0;
    if (r.상태 === '완료') 완료++;
    else if (r.상태 === '부분') 부분.push({ c: c, r: r });
    else 미납.push({ c: c, r: r });
  });
  var 수금률 = 청구 ? Math.round(수납 / 청구 * 1000) / 10 : 0;
  var 미납액 = 미납.concat(부분).reduce(function (a, x) {
    return a + ((Number(x.r.청구액) || 0) - (Number(x.r.입금액) || 0));
  }, 0);

  var 만기 = act.map(function (c) { return { c: c, d: daysLeft(c.종료일) }; })
    .filter(function (x) { return x.d !== null && x.d >= 0 && x.d <= 60; })
    .sort(function (a, b) { return a.d - b.d; });

  var 미매칭 = (S.db.입금 || []).filter(function (d) { return d.매칭상태 === '미매칭'; });
  var 미발송오더 = (S.db.오더 || []).filter(function (o) { return !o.발송일 && inBranch(o.호점id); });

  var 마감일 = Number((S.db.설정 || {}).월세마감일 || 1);
  var 경과 = Math.floor((today - new Date(today.getFullYear(), today.getMonth(), 마감일)) / 86400000);

  /* 통계 4종 */
  var stats = [
    ['ic-p', '<path d="M3 21h18M5 21V8l7-5 7 5v13"/><path d="M9 21v-6h6v6"/>', '입주율',
      입주율 + '<small>%</small>',
      all.length + '실 중 <b>' + act.length + '실</b> 입주 · 공실 ' + (all.length - act.length)],
    ['ic-g', '<path d="M20 6 9 17l-5-5"/>', monthLabel() + ' 수금률',
      수금률 + '<small>%</small>',
      won(수납) + ' / <b>' + won(청구) + '원</b>'],
    ['ic-r', '<path d="M12 8v5"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/>', '미납',
      (미납.length + 부분.length) + '<small>건</small>',
      '합계 <b>' + won(미납액) + '원</b>' + (경과 >= 0 ? ' · 마감+' + 경과 + '일' : '')],
    ['ic-w', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', '계약 만기 임박',
      만기.length + '<small>실</small>',
      만기.length ? '60일 이내 · 최단 <b>D-' + 만기[0].d + '</b>' : '60일 이내 없음']
  ].map(function (s) {
    return '<div class="card stat"><span class="ic ' + s[0] + '"><svg viewBox="0 0 24 24">' + s[1] +
      '</svg></span><div><div class="lb">' + s[2] + '</div><div class="v">' + s[3] +
      '</div><div class="d">' + s[4] + '</div></div></div>';
  }).join('');

  /* 오늘 처리할 일 */
  var todo = [];
  if (미납.length + 부분.length) {
    todo.push(['al', 'ic-r', '<path d="M8 2v4M16 2v4M3 10h18"/><rect x="3" y="4" width="18" height="17" rx="2"/>',
      '미납 ' + (미납.length + 부분.length) + '건 — 문자 발송 대상',
      미납.concat(부분).slice(0, 4).map(function (x) {
        return ctxOf(x.c).호점 + ' ' + ctxOf(x.c).호실;
      }).join(', ') || '—', 'rent']);
  }
  if (미매칭.length) {
    todo.push(['al', 'ic-r', '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>',
      '입금 매칭 실패 ' + 미매칭.length + '건',
      '입금자명이 계약자와 달라 자동 매칭되지 않았습니다', 'deposit']);
  }
  만기.slice(0, 2).forEach(function (x) {
    var t = ctxOf(x.c);
    todo.push(['wn', 'ic-w', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      '계약 만기 D-' + x.d + ' · ' + t.호점 + ' ' + t.호실 + ' ' + (x.c.업체명 || ''),
      '만기일 ' + fmtD(x.c.종료일) + ' · 연장 안내 대상', 'expire']);
  });
  if (미발송오더.length) {
    todo.push(['', 'ic-p', '<path d="M4 7h16l-1 4a3 3 0 0 1-3 2H8a3 3 0 0 1-3-2z"/><path d="M6 13v7h12v-7"/>',
      '매장 오더 ' + 미발송오더.length + '건 미발송',
      미발송오더.slice(0, 3).map(function (o) { return o.내용; }).join(' · '), 'store']);
  }

  var todoHtml = todo.length ? todo.map(function (t) {
    return '<div class="tr ' + t[0] + '" data-go="' + t[5] + '">' +
      '<span class="ti ' + t[1] + '"><svg viewBox="0 0 24 24">' + t[2] + '</svg></span>' +
      '<span class="tx"><b>' + esc(t[3]) + '</b><span>' + esc(t[4]) + '</span></span>' +
      '<span class="go"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span></div>';
  }).join('') : '<div class="empty">오늘 처리할 일이 없습니다.</div>';

  /* 호점별 입주 막대 */
  var barHtml = branches().map(function (b) {
    var rs = (S.db.호실 || []).filter(function (r) { return r.호점id === b.id; });
    var oc = rs.filter(function (r) { return !!contractOfRoom(r.id); }).length;
    var pct = rs.length ? oc / rs.length * 100 : 0;
    var types = {};
    rs.forEach(function (r) { types[r.유형 || '상주'] = (types[r.유형 || '상주'] || 0) + 1; });
    var typeTxt = Object.keys(types).map(function (k) { return k + ' ' + types[k]; }).join(' · ');
    return '<div class="brow"><div class="t"><b>' + esc(b.이름) + '</b>' +
      '<span class="mini">' + esc(typeTxt) + '</span>' +
      '<span class="r"><em>' + oc + '</em> / ' + rs.length + '실</span></div>' +
      '<div class="bar"><i style="width:' + pct.toFixed(1) + '%;background:' +
      (pct >= 60 ? 'var(--point)' : 'var(--warn)') + '"></i></div></div>';
  }).join('') || '<div class="empty">등록된 호점이 없습니다. 설정에서 호점을 추가해 주세요.</div>';

  /* 수금 도넛 */
  var 건수 = 완료 + 부분.length + 미납.length;
  var p완료 = 건수 ? 완료 / 건수 * 100 : 0;
  var p부분 = 건수 ? 부분.length / 건수 * 100 : 0;
  var p미납 = 건수 ? 미납.length / 건수 * 100 : 0;
  var donut = 건수
    ? '<div class="donut-wrap"><div class="donut">' + donutSvg([
        [p완료, 'var(--ok)'], [p부분, 'var(--warn)'], [p미납, 'var(--err)']
      ]) + '<div class="ctr"><b>' + 수금률 + '%</b><span>수금률</span></div></div>' +
      '<div class="legend">' +
      lg('var(--ok)', '납부완료', 완료, 수납) +
      lg('var(--warn)', '부분납부', 부분.length,
         부분.reduce(function (a, x) { return a + (Number(x.r.입금액) || 0); }, 0)) +
      lg('var(--err)', '미납', 미납.length,
         미납.reduce(function (a, x) { return a + (Number(x.r.청구액) || 0); }, 0)) +
      '</div></div>'
    : '<div class="empty">이번 달 청구 내역이 없습니다.</div>';

  /* 최근 입금 */
  var feed = (S.db.입금 || []).slice().reverse().slice(0, 6).map(function (d) {
    var ok = d.매칭상태 === '자동매칭' || d.매칭상태 === '수동매칭';
    var c = d.매칭계약id ? (S.db.계약 || []).filter(function (x) { return x.id === d.매칭계약id; })[0] : null;
    var sub = ok && c ? (ctxOf(c).호점 + ' ' + ctxOf(c).호실 + ' · ' + esc(d.매칭항목 || ''))
                      : (d.매칭상태 === '월세아님' ? '월세 아님으로 처리' : '매칭 실패 · 수동 지정 필요');
    return '<div class="fr"><span class="av"' + (ok ? '' : ' style="background:var(--err-bg);color:var(--err)"') + '>' +
      (ok && c ? esc(String(ctxOf(c).호실).replace(/[^0-9]/g, '').slice(0, 2) || '·') : '?') + '</span>' +
      '<span class="fx"><b>' + esc(d.입금자명 || '—') + '</b><span>' + sub + '</span></span>' +
      '<span class="fm"><b>' + won(d.금액) + '</b><span>' + esc(shortTime(d.수신일시)) + '</span></span></div>';
  }).join('') || '<div class="empty">아직 수신된 입금 내역이 없습니다.</div>';

  $('#s-home').innerHTML =
    '<h1>오늘 현황</h1>' +
    '<p class="lead">' + esc(leadText(미납.length + 부분.length, 경과, 마감일)) + '</p>' +
    '<div class="stats">' + stats + '</div>' +
    '<div class="dash"><div class="col">' +
      '<div class="card"><div class="card-h"><b>오늘 처리할 일</b><span class="sp">' + todo.length + '건</span></div>' +
      '<div class="todo">' + todoHtml + '</div></div>' +
      '<div class="card"><div class="card-h"><b>호점별 입주 현황</b></div>' + barHtml + '</div>' +
    '</div><div class="col">' +
      '<div class="card"><div class="card-h"><b>' + monthLabel() + ' 수금 현황</b><span class="sp">청구 ' + 건수 + '건</span></div>' + donut + '</div>' +
      '<div class="card"><div class="card-h"><b>최근 입금</b><span class="sp"><span class="badge b-ok">자동 인식 중</span></span></div><div class="feed">' + feed + '</div></div>' +
    '</div></div>';

  function lg(color, name, cnt, amt) {
    return '<div class="lg"><i style="background:' + color + '"></i><span class="nm">' + name +
      '</span><span class="cn">' + cnt + '건</span><span class="vl">' + won(amt) + '</span></div>';
  }
}

function leadText(미납건, 경과, 마감일) {
  var b = S.branch === 'all' ? '전체 ' + branches().length + '개 호점' : branchName(S.branch);
  if (미납건 === 0) return b + ' · 이번 달 미납이 없습니다.';
  if (경과 < 0) return b + ' · 월세 마감일(매월 ' + 마감일 + '일)까지 ' + (-경과) + '일 남았습니다. 미납 ' + 미납건 + '건.';
  return b + ' · 월세 마감일이 ' + 경과 + '일 지났습니다. 미납 ' + 미납건 + '건입니다.';
}

/** 도넛 — [비율%, 색] 배열을 12시 방향부터 이어 그린다 */
function donutSvg(parts) {
  var acc = 0;
  var arcs = parts.filter(function (p) { return p[0] > 0; }).map(function (p) {
    var s = '<circle cx="21" cy="21" r="15.9" fill="none" stroke="' + p[1] + '" stroke-width="6" ' +
      'stroke-dasharray="' + p[0].toFixed(2) + ' ' + (100 - p[0]).toFixed(2) + '" ' +
      'stroke-dashoffset="' + (25 - acc).toFixed(2) + '" stroke-linecap="butt"></circle>';
    acc += p[0];
    return s;
  }).join('');
  return '<svg viewBox="0 0 42 42" aria-hidden="true">' +
    '<circle cx="21" cy="21" r="15.9" fill="none" stroke="var(--track)" stroke-width="6"></circle>' +
    arcs + '</svg>';
}

function monthLabel() { return Number(YM.slice(5, 7)) + '월'; }
/**
 * 날짜로 못 읽으면 원래 값을 그대로 돌려주는데, 그 값이 화면 여기저기서
 * innerHTML과 value="…" 속성에 **이스케이프 없이** 들어간다. 따옴표 하나만 섞여도
 * 입력칸이 조용히 빈 값으로 그려진다. 호출부가 20곳 가까이 흩어져 있어
 * 하나씩 감싸는 대신 **여기서 한 번에** 안전하게 만든다(정상 날짜는 그대로다).
 */
function fmtD(v) {
  if (!v) return '';
  var d = new Date(v);
  return isNaN(d) ? esc(v) : (d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()));
}
function shortD(v) {
  if (!v) return '';
  // 날짜로 못 읽은 값은 자르지 않는다 — 이스케이프한 문자열을 중간에서 자르면
  // &amp; 같은 것이 반쪽만 남아 오히려 깨진다. 앞 두 자(19·20)만 떼는 건 정상 날짜일 때다.
  var d = new Date(v);
  if (isNaN(d)) return esc(v);
  return fmtD(v).slice(2);
}
function shortTime(v) {
  if (!v) return '';
  var d = new Date(v);
  if (isNaN(d)) return esc(v);
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/* ═══════════════════════════════════════════════
   화면: 계약현황
   ═══════════════════════════════════════════════ */

function renderContract() {
  // 호점이 여럿이고 "전체"를 보는 중이면, 표를 바로 던지지 않고
  // 호점별 요약 카드를 먼저 보여준다. 호점 하나를 고르면 그 호점의 표로 넘어간다.
  if (S.branch === 'all' && branches().length > 1) return renderContractOverview();

  var rs = rooms();
  var 관리자 = S.me && S.me.권한 === '관리자';
  // 드래그는 관리자만 — 매니저는 서버에서도 막히니 손잡이 자체를 안 보여준다
  var 손잡이 = 관리자
    ? '<span class="drag-handle" title="눌러서 끌면 순서를 바꿀 수 있습니다">⠿</span>' : '';

  var body = rs.map(function (r) {
    var c = contractOfRoom(r.id);
    var 앞칸 = '<td>' + 손잡이 + '<b>' + esc(roomPrefix(r) + r.호실명) + '</b></td>';
    if (!c) {
      return '<tr' + (관리자 ? ' draggable="true"' : '') + ' data-roomrow="' + esc(r.id) + '">' +
        앞칸 +
        // 입주 행이 12칸이므로 여기도 12칸이어야 한다(1+9+1+1). 예전엔 8이라 한 칸이
        // 모자랐고, fitTables가 열 이름을 순서대로 붙이는 바람에 「공실」 배지와
        // 「입주 등록」 버튼에 data-opt(폰에서 숨김)가 잘못 붙어 **폰에서 버튼이 사라졌다.**
        '<td colspan="9" class="sub" style="text-align:center">— 공실 —</td>' +
        '<td><span class="badge b-gray">공실</span></td>' +
        '<td><button class="btn sm" data-newc="' + esc(r.id) + '">입주 등록</button></td></tr>';
    }
    var d = daysLeft(c.종료일);
    var rent = rentOf(c.id, YM);
    var st = (rent && rent.상태 !== '완료') ? ST_BADGE[rent.상태]
           : (d !== null && d <= 60 && d >= 0) ? ['b-warn', '만기임박']
           : ['b-ok', '입주중'];
    return '<tr' + (관리자 ? ' draggable="true"' : '') + ' data-roomrow="' + esc(r.id) + '">' +
      앞칸 +
      '<td>' + esc(c.업체명) + '</td>' +
      '<td>' + esc(c.계약자명) + '</td>' +
      '<td class="sub">' + esc(c.연락처) + '</td>' +
      '<td class="sub">' + shortD(c.시작일) + ' ~ ' + shortD(c.종료일) + '</td>' +
      '<td class="num">' + (Number(c.예치금) ? won(c.예치금) : '<span class="sub">—</span>') + '</td>' +
      '<td class="num">' + (Number(c.기타예치금) ? won(c.기타예치금) : '<span class="sub">—</span>') + '</td>' +
      '<td class="num">' + won(c.월세) + '</td>' +
      '<td class="num' + (isBlank(c.부가세) ? ' sub' : '') + '">' +
        (vatOf(c) ? won(vatOf(c)) : '<span class="sub">—</span>') + '</td>' +
      '<td class="num">' + (Number(c.관리비) ? won(c.관리비) : '<span class="sub">—</span>') + '</td>' +
      '<td class="num"><b>' + won(chargeOf(c)) + '</b></td>' +
      '<td><button class="btn sm" data-editc="' + esc(c.id) + '">상세</button></td></tr>';
  }).join('');

  $('#s-contract').innerHTML =
    '<h1>계약현황 및 정보</h1>' +
    '<p class="lead">호실별 계약 정보입니다. 상세에서 퇴실 체크를 하면 모든 정보가 퇴실관리로 넘어갑니다.' +
    (관리자 ? ' <b>⠿</b> 손잡이를 끌면 호실 순서를 바꿀 수 있습니다(검색 중에는 못 바꿉니다).' : '') + '</p>' +
    '<div class="card"><div class="filters">' +
      branchSelect('ctBranch', '전체 호점') +
      '<label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
      '<input type="text" id="ctQ" placeholder="업체명·계약자·호실 검색"></label>' +
      '<div class="spacer"></div>' +
      '<button class="btn sm" data-xls="contract"><svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/></svg>엑셀</button>' +
      '<button class="btn sm pri" data-newc=""><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>계약 등록</button>' +
    '</div><div class="tbl-wrap"><table><thead><tr>' +
      '<th>호실</th><th>업체명</th><th data-opt>계약자</th><th data-opt>연락처</th>' +
      '<th data-opt>계약기간</th>' +
      '<th class="num" data-opt>예치금</th><th class="num" data-opt>기타예치금</th>' +
      '<th class="num" data-opt>이용료</th><th class="num" data-opt>부가세</th>' +
      '<th class="num" data-opt>관리비</th><th class="num">청구액</th>' +
      '<th></th></tr></thead><tbody id="ctBody">' +
      (body || '<tr><td colspan="12" class="empty">등록된 호실이 없습니다. 설정에서 호점·호실을 먼저 추가해 주세요.</td></tr>') +
      '</tbody></table></div></div>';

  wireBranchSelect('ctBranch');

  var q = $('#ctQ');
  if (q) q.addEventListener('input', function () {
    var v = q.value.trim();
    [].forEach.call($('#ctBody').rows, function (tr) {
      tr.style.display = !v || tr.textContent.indexOf(v) >= 0 ? '' : 'none';
    });
  });

  if (관리자) wireRoomDrag();
}

/**
 * 호실 줄을 끌어다 놓으면 순서를 바꾼다(HTML5 드래그 — 별도 라이브러리 없이).
 *
 * 검색 중일 때는 막는다 — 숨겨진 줄 사이로 끌어다 놓으면 어디에 놓이는 건지
 * 눈에 안 보여 순서가 뒤죽박죽될 수 있다.
 */
function wireRoomDrag() {
  var tbody = $('#ctBody');
  if (!tbody) return;
  var 끄는중 = null;

  tbody.addEventListener('dragstart', function (e) {
    var tr = e.target.closest('tr[data-roomrow]');
    if (!tr) return;
    var q = $('#ctQ');
    if (q && q.value.trim()) { e.preventDefault(); toast('검색 중에는 순서를 바꿀 수 없습니다. 검색어를 지워 주세요.', true); return; }
    끄는중 = tr;
    tr.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });

  tbody.addEventListener('dragover', function (e) {
    if (!끄는중) return;
    e.preventDefault();
    var 대상 = e.target.closest('tr[data-roomrow]');
    if (!대상 || 대상 === 끄는중) return;
    var 박스 = 대상.getBoundingClientRect();
    var 위쪽 = (e.clientY - 박스.top) < 박스.height / 2;
    tbody.insertBefore(끄는중, 위쪽 ? 대상 : 대상.nextSibling);
  });

  tbody.addEventListener('drop', function (e) { e.preventDefault(); });

  tbody.addEventListener('dragend', function () {
    if (!끄는중) return;
    끄는중.classList.remove('dragging');
    끄는중 = null;
    var ids = [].map.call(tbody.querySelectorAll('tr[data-roomrow]'), function (tr) { return tr.dataset.roomrow; });
    api('reorderRooms', { ids: ids })
      .then(function () { toast('순서를 저장했습니다.'); loadAll(true); })
      .catch(function (e2) { toast(e2.message, true); loadAll(true); });
  });
}

/* ═══════════════════════════════════════════════
   화면: 월세 체크
   ═══════════════════════════════════════════════ */

function rentYearOptions() {
  // 계약이 걸쳐 있는 모든 연도를 고를 수 있게 한다(최소 올해 앞뒤 1년은 보장)
  var 연들 = {};
  연들[today.getFullYear() - 1] = 1; 연들[today.getFullYear()] = 1; 연들[today.getFullYear() + 1] = 1;
  (S.db.계약 || []).forEach(function (c) {
    [c.시작일, c.종료일].forEach(function (d) {
      var y = Number(String(d || '').slice(0, 4));
      if (y) 연들[y] = 1;
    });
  });
  return Object.keys(연들).map(Number).sort(function (a, b) { return a - b; });
}

/**
 * 무상(렌트프리)인 달들 — 만기일에서 거꾸로 N개월.
 * 서버 generateRentRows_와 같은 규칙이다(마지막 달부터 센다).
 */
function freeMonthsOf(c) {
  var n = Number(c.렌트프리) || 0;
  if (!n || !c.종료일) return [];
  var d = new Date(c.종료일);
  if (isNaN(d.getTime())) return [];
  var out = [];
  for (var i = 0; i < n; i++) {
    out.push(ymOf(new Date(d.getFullYear(), d.getMonth() - i, 1)));
  }
  return out.reverse();
}

function renderRent() {
  if (!S.rentYear) S.rentYear = today.getFullYear();
  var 연 = S.rentYear;
  var act = activeContracts();

  // 고른 해의 1~12월만 보여준다. 지난해 미납이 남아 있어도 앞에 끌어다 붙이지 않는다 —
  // "2026년"을 골랐는데 25년 10~12월이 섞여 나오면 어느 해를 보는 건지 헷갈린다.
  // 지난해 미납은 연도를 그 해로 바꿔서 본다.
  var months = [];
  for (var m = 1; m <= 12; m++) months.push(연 + '-' + pad2(m));

  // 이 표만 «wide» — 세로로 세우면 호실 하나가 15줄이 된다.
  // 대신 좁은 화면에서 첫 열(호실·업체명)을 붙박이로 두어 옆으로 밀어도 누구 건지 보이게 한다.
  var head = '<th>호실 / 업체명</th><th data-opt>계약자</th><th data-opt>연락처</th>' +
    '<th class="num">청구액</th>' + months.map(function (ym) {
    return '<th class="mon' + (ym === YM ? ' cur' : '') + '">' +
      Number(ym.slice(5, 7)) + '월</th>';
  }).join('');

  var body = act.map(function (c) {
    var t = ctxOf(c), 청구 = chargeOf(c);
    // 누르는 자리는 «칸 전체»다. 예전에는 26px 마커에만 data-rent를 걸어 두어
    // 52×58 칸의 3분의 1만 살아 있었다 — 금액 숫자를 눌러도 아무 일이 없었고,
    // 대표님 눈에는 «어떤 칸은 되고 어떤 칸은 안 된다»로 보였다.
    var cells = months.map(function (ym) {
      var r = rentOf(c.id, ym);
      var 기간안 = inPeriod(c, ym);
      if (!r) {
        // 행이 없는 달. 계약 기간 안이면 눌러서 만들 수 있게 «＋»로 두고,
        // 기간 밖이면 애초에 만들 것이 없으므로 «·» 그대로 둔다.
        return 기간안 && ymStr(c.시작일)
          ? '<td class="mon can" data-mkrent="' + esc(c.id) + '" title="' + esc(ym) +
            ' 월세 항목이 없습니다 — 누르면 만듭니다"><span class="mk add">＋</span></td>'
          : '<td class="mon"><span class="mk n">·</span></td>';
      }
      var 입금 = Number(r.입금액) || 0, 액 = Number(r.청구액) || 0;

      // 계약을 나중에 갱신하면 **옛 기간의 행이 그대로 남는다**. 그게 X(미납)로 보이면
      // 입주도 하기 전 달을 안 낸 것처럼 읽혀(형곡 1·3호실이 그랬다) 미수금도 부풀어 보인다.
      // 받은 돈이 없는 기간 밖 달은 애초에 청구한 적이 없는 셈이니 빈칸으로 둔다.
      // 다만 **입금이 찍힌 달은 숨기지 않는다** — 실제로 돈이 오간 기록을 지우면 안 된다.
      if (!기간안 && 입금 <= 0) {
        return '<td class="mon"><span class="mk n">·</span></td>';
      }

      // 렌트프리로 청구액이 0인 달 — 받을 돈이 없으니 «납부완료»로 보이면 안 된다
      if (!액) {
        return '<td class="mon can" data-rent="' + esc(r.id) + '">' +
          '<span class="mk free">무상</span>' +
          (입금 > 0 ? '<span class="cell-amt bad">' + won(입금) + '</span>' : '') + '</td>';
      }

      var k = r.상태 === '완료' ? 'o' : r.상태 === '부분' ? 'p' : 'x';
      var diff = k === 'o' && 입금 !== 액;
      var sub = 입금 > 0
        ? '<span class="cell-amt' + (diff || k === 'p' ? ' bad' : '') + '">' + won(입금) + '</span>' : '';
      return '<td class="mon can" data-rent="' + esc(r.id) + '">' +
        '<span class="mk ' + k + (diff ? ' diff' : '') + '">' +
        (k === 'o' ? 'O' : k === 'p' ? '△' : 'X') + '</span>' + sub + '</td>';
    }).join('');
    // 렌트프리는 **만기일 기준 끝에서부터**라, 무상인 달이 다른 해에 있는 일이 흔하다.
    // 배지에 언제가 무상인지 적어 둔다 — 안 그러면 "렌트프리를 넣었는데 표시가 없다"고 보인다.
    var 무상들 = freeMonthsOf(c);
    var 배지 = 무상들.length
      ? ' <span class="badge b-blue">렌트프리 ' + 무상들.length + '개월 · ' +
        무상들[0].slice(2).replace('-', '.') +
        (무상들.length > 1 ? '~' + 무상들[무상들.length - 1].slice(2).replace('-', '.') : '') +
        '</span>' : '';
    return '<tr><td><b>' + roomLabel(c) + '</b> <span class="sub">' + esc(c.업체명) + '</span>' + 배지 + '</td>' +
      '<td class="sub">' + esc(c.계약자명 || '') + '</td>' +
      '<td class="sub">' + esc(c.연락처 || '') + '</td>' +
      '<td class="num">' + won(청구) + '</td>' + cells + '</tr>';
  }).join('');

  var 미납수 = act.filter(function (c) { return !!oldestDue(c.id); }).length;
  var 연옵션 = rentYearOptions().map(function (y) {
    return '<option value="' + y + '"' + (y === 연 ? ' selected' : '') + '>' + y + '년</option>';
  }).join('');

  $('#s-rent').innerHTML =
    '<h1>월세 체크</h1>' +
    '<p class="lead">입금 문자가 들어오면 해당 칸이 자동으로 채워집니다. 칸을 누르면 ' +
    '납부완료 · 부분납부 · 미납 · 청구액과불일치를 직접 고칠 수 있습니다.</p>' +
    '<div class="card"><div class="filters">' +
      branchSelect('rtBranch', '전체 호점') +
      '<select id="rentYearSel" class="mini-sel" style="width:88px">' + 연옵션 + '</select>' +
      '<div class="spacer"></div>' +
      '<button class="btn sm" data-xls="rent"><svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/></svg>엑셀</button>' +
      '<button class="btn sm pri" id="sendLate"' + (미납수 ? '' : ' disabled') + '>' +
      '<svg viewBox="0 0 24 24"><path d="M8 10h8M8 14h5"/><path d="M21 12a9 9 0 1 1-3.2-6.9L21 8"/></svg>미납 문자 발송 (' + 미납수 + ')</button>' +
    '</div><div class="tbl-wrap"><table class="pay-tbl wide"><thead><tr>' + head + '</tr></thead>' +
    '<tbody>' + (body || '<tr><td colspan="' + (months.length + 4) + '" class="empty">입주중인 계약이 없습니다.</td></tr>') + '</tbody></table></div>' +
    '<div class="legend-row">' +
      '<span><i class="mk o" style="width:18px;height:18px;font-size:10px">O</i> 납부완료</span>' +
      '<span><i class="mk p" style="width:18px;height:18px;font-size:10px">△</i> 부분납부</span>' +
      '<span><i class="mk x" style="width:18px;height:18px;font-size:10px">X</i> 미납</span>' +
      '<span><i class="mk o diff" style="width:18px;height:18px;font-size:10px">O</i> 청구액과 입금액 불일치</span>' +
      '<span><i class="mk free" style="height:18px;font-size:9.5px">무상</i> 렌트프리</span>' +
      '<span style="margin-left:auto">마감일 매월 ' + ((S.db.설정 || {}).월세마감일 || 1) + '일 · 마감+' +
      ((S.db.설정 || {}).독촉시작일 || 3) + '일부터 ' + ((S.db.설정 || {}).독촉간격일 || 2) + '일 간격 자동 발송</span>' +
    '</div></div>';

  wireBranchSelect('rtBranch');
  $('#rentYearSel').addEventListener('change', function () {
    S.rentYear = Number(this.value);
    renderRent();
    fitTables($('#s-rent'));
  });
}

/* ═══════════════════════════════════════════════
   화면: 입금 관리
   ═══════════════════════════════════════════════ */

/**
 * 문자 전달 앱이 발신번호·필터이름 같은 잡동사니를 앞에 붙여 보낼 때가 있다
 * (예: "15993333...필터1...[카카오뱅크]\n..."). 화면에는 실제 은행 문자만
 * 보이게, 첫 「은행명」 대괄호 앞부분을 잘라낸다. 저장된 원문 자체는
 * 안 건드린다 — 나중에 문제가 생기면 원본 그대로 대조해야 하니까.
 */
function cleanSmsText(원문) {
  var s = String(원문 || '');
  var i = s.indexOf('[');
  return i > 0 ? s.slice(i) : s;
}

function renderDeposit() {
  var list = (S.db.입금 || []).slice().reverse();
  var 미매칭 = list.filter(function (d) { return d.매칭상태 === '미매칭'; });
  var 자동 = list.filter(function (d) { return d.매칭상태 === '자동매칭'; });
  var 월세아님 = list.filter(function (d) { return d.매칭상태 === '월세아님'; });

  // 40장만 그리던 탓에, 두 달 전 미매칭 1건이 있으면 홈에는 «매칭 실패 1건»이 뜨는데
  // 목록에도 없고 검색해도 안 나왔다(검색이 그려진 카드만 훑는다). **처리해야 할 것은
  // 언제 온 것이든 반드시 보이게** 미매칭을 먼저 붙이고, 나머지를 최근 순으로 채운다.
  var 보여줄 = 미매칭.concat(list.filter(function (d) { return d.매칭상태 !== '미매칭'; }).slice(0, 40));

  var cards = 보여줄.map(function (d) {
    var ok = d.매칭상태 === '자동매칭' || d.매칭상태 === '수동매칭';
    var none = d.매칭상태 === '미매칭';
    var ic = none ? 'ic-r' : ok ? 'ic-g' : 'ic-w';
    var icon = ok ? '<path d="M20 6 9 17l-5-5"/>'
                  : '<path d="M12 8v5"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/>';
    var c = d.매칭계약id ? (S.db.계약 || []).filter(function (x) { return x.id === d.매칭계약id; })[0] : null;

    // 월세에 붙이지 않은 것(미매칭·월세아님)은 목록에서 지울 수 있다 —
    // 시험 문자나 월세와 무관한 입금이 계속 쌓이면 볼 게 묻힌다.
    var 지움버튼 = '<button class="btn sm" data-deldep="' + esc(d.id) +
      '" style="color:var(--err)">삭제</button>';

    var mt = none
      ? '<div class="mt"><span class="badge b-err">매칭 실패</span>' +
        '<span class="sub">계약자 명단에서 “' + esc(d.입금자명) + '”을 찾지 못했습니다</span></div>' +
        '<div class="mt">' + rentSelect(d.id) +
        '<button class="btn sm pri" data-match="' + esc(d.id) + '">지정</button>' +
        '<button class="btn sm" data-notrent="' + esc(d.id) + '">월세 아님</button>' +
        지움버튼 + '</div>'
      : d.매칭상태 === '월세아님'
      ? '<div class="mt"><span class="badge b-gray">월세 아님</span>' + 지움버튼 + '</div>'
      : '<div class="mt"><span class="badge b-ok">' + esc(d.매칭상태) + '</span>' +
        (c ? '<span class="sub">' + esc(ctxOf(c).호점 + ' ' + ctxOf(c).호실 + ' ' + (c.업체명 || '')) + '</span>' +
             '<span class="ar">→</span><span><b>' + esc(d.매칭항목 || '') + '</b></span>' : '') + '</div>';

    // 검색은 카드에 찍힌 글자 전부가 아니라, 실제로 뜻이 있는 값만 모아서 대상으로 삼는다
    // (버튼 라벨·안내문 같은 UI 텍스트가 섞이면 엉뚱하게 걸리거나, 반대로 «가온테크»처럼
    // 원문엔 없고 매칭된 계약에만 있는 이름은 못 찾는다). 금액은 콤마를 떼고 넣어
    // "450000"으로 검색해도 "450,000원" 카드가 걸리게 한다.
    var 검색대상 = [d.입금자명, d.은행, String(d.금액 || ''), c && c.업체명, c && ctxOf(c).호실,
      c && ctxOf(c).호점, d.매칭항목].filter(Boolean).join(' ');

    return '<div class="sms" data-search="' + esc(검색대상.toLowerCase()) + '">' +
      '<span class="st ' + ic + '"><svg viewBox="0 0 24 24">' + icon + '</svg></span>' +
      '<div class="bd"><div class="amt">' + won(d.금액) + '원 <span class="tm">' +
      esc(shortTime(d.수신일시)) + (d.은행 ? ' · ' + esc(d.은행) : '') + '</span></div>' +
      '<div class="raw">' + esc(cleanSmsText(d.원문)) + '</div>' + mt + '</div></div>';
  }).join('') || '<div class="empty">아직 수신된 입금 문자가 없습니다.<br>관리자 폰의 문자 전달 앱 설정을 확인해 주세요.</div>';

  var 합계 = list.reduce(function (a, d) { return a + (Number(d.금액) || 0); }, 0);
  var 성공률 = list.length ? Math.round(자동.length / list.length * 1000) / 10 : 0;

  $('#s-deposit').innerHTML =
    '<h1>입금 관리</h1>' +
    '<p class="lead">관리자 휴대폰에 도착한 은행 입금 문자를 읽어 입금자명과 금액으로 호실을 자동 매칭합니다.</p>' +
    '<div class="dep"><div class="card">' +
      '<div class="card-h"><b>수신된 입금 문자</b><span class="sp">' +
      (미매칭.length ? '<span class="badge b-err">미매칭 ' + 미매칭.length + '</span>' : '') +
      '<span class="badge b-ok">자동매칭 ' + 자동.length + '</span></span>' +
      (월세아님.length ? '<button class="btn sm" id="delNotRent" style="margin-left:auto">' +
        '「월세 아님」 ' + 월세아님.length + '건 지우기</button>' : '') +
      '</div><div style="padding:12px 18px 0">' +
      '<label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
      '<input type="text" id="depQ" placeholder="입금자명·업체명·금액·은행으로 검색"></label></div>' +
      cards +
    '</div><div class="col">' +
      '<div class="card"><div class="card-h"><b>요약</b></div>' +
        kv('수신 문자', list.length + '건') +
        kv('자동 매칭 성공', '<span style="color:var(--ok)">' + 자동.length + '건 (' + 성공률 + '%)</span>') +
        kv('수동 지정 필요', '<span style="color:var(--err)">' + 미매칭.length + '건</span>') +
        kv('입금 합계', won(합계) + '원') +
      '</div>' +
      '<div class="card"><div class="card-h"><b>매칭 규칙</b></div><div class="rule">' +
        '아래 순서로 자동 판정하고, 어느 것에도 걸리지 않으면 여기에 쌓입니다.<ol>' +
        '<li>입금자명 = <b>업체명</b> 또는 <b>계약자명</b></li>' +
        '<li>금액 = <b>전기료 청구액</b>과 일치 → 전기료 납부완료</li>' +
        '<li>금액 = 월세 <b>청구액</b>과 일치 → 납부완료</li>' +
        '<li>금액이 부족 → <b>부분납부</b>로 기록</li>' +
        '<li>모두 불일치 → <b>매칭 실패</b></li></ol></div></div>' +
    '</div></div>';

  function rentSelect(depId) {
    var opts = '';
    activeContracts().forEach(function (c) {
      var t = ctxOf(c);
      (S.db.월세 || []).filter(function (r) {
        return r.계약id === c.id && r.상태 !== '완료' &&
               Number(r.청구액) > 0 && String(r.년월) <= YM;
      }).sort(function (a, b) { return String(a.년월) < String(b.년월) ? -1 : 1; })
        .forEach(function (r) {
          opts += '<option value="' + esc(r.id) + '">' +
            esc(t.호점 + ' ' + t.호실 + ' ' + (c.업체명 || '')) +
            ' — ' + esc(String(r.년월)) + ' (' + esc(r.상태) + ')</option>';
        });
    });
    return '<select data-rentsel="' + esc(depId) + '" style="height:32px">' +
      '<option value="">호실 직접 지정…</option>' + opts + '</select>';
  }

  var dq = $('#depQ');
  if (dq) dq.addEventListener('input', function () {
    // 콤마를 떼고 소문자로 맞춰서 비교한다 — "450,000"이든 "450000"이든,
    // 은행 이름을 영문으로 치든 다 걸리게.
    var v = dq.value.trim().replace(/,/g, '').toLowerCase();
    [].forEach.call(document.querySelectorAll('#s-deposit .sms'), function (el) {
      var 대상 = (el.dataset.search || '').replace(/,/g, '');
      el.style.display = !v || 대상.indexOf(v) >= 0 ? '' : 'none';
    });
  });
}

function kv(k, v) {
  return '<div class="kv"><span class="k">' + k + '</span><span class="v">' + v + '</span></div>';
}

/* ═══════════════════════════════════════════════
   화면: 출금 관리 (가계부)
   ═══════════════════════════════════════════════ */

function renderOutflow() {
  var list = (S.db.출금 || []).slice().reverse();
  var 이번달 = list.filter(function (d) { return String(d.수신일시 || '').slice(0, 7) === YM; });
  var 합계 = list.reduce(function (a, d) { return a + (Number(d.금액) || 0); }, 0);
  var 이번달합계 = 이번달.reduce(function (a, d) { return a + (Number(d.금액) || 0); }, 0);

  var rows = list.map(function (d) {
    var 내용 = d.내용 || cleanSmsText(d.원문).slice(0, 60);
    return '<tr><td class="sub">' + esc(shortTime(d.수신일시)) + '</td>' +
      '<td class="sub">' + esc(d.은행 || '') + '</td>' +
      '<td>' + esc(내용) + '</td>' +
      '<td class="num" style="color:var(--err)">' + won(d.금액) + '원</td>' +
      '<td><input type="text" class="mini-inp" data-outflownote="' + esc(d.id) +
        '" value="' + esc(d.비고 || '') + '" placeholder="메모" style="width:170px"></td>' +
      '<td><button class="btn sm" data-deloutflow="' + esc(d.id) + '" style="color:var(--err)">삭제</button></td></tr>';
  }).join('');

  $('#s-outflow').innerHTML =
    '<h1>출금 관리</h1>' +
    '<p class="lead">관리자 휴대폰에 도착한 카드결제·ATM출금·이체 문자를 그대로 모아 두는 가계부입니다. ' +
    '입금 관리와는 섞이지 않습니다. 비고 칸에 메모를 적어 두면 나중에 알아보기 쉽습니다.</p>' +
    '<div class="stats" style="grid-template-columns:repeat(2,1fr)">' +
      statCard('ic-r', '<path d="M12 8v5"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
        monthLabel() + ' 출금', won(이번달합계) + '<small>원</small>', 이번달.length + '건') +
      statCard('ic-w', '<path d="M3 21h18M5 21V8l7-5 7 5v13"/>',
        '전체 출금', won(합계) + '<small>원</small>', list.length + '건') +
    '</div>' +
    '<div class="card"><div class="card-h"><b>출금 내역</b><span class="sp">' + list.length + '건</span>' +
    '<button class="btn sm" style="margin-left:auto" data-xls="outflow">엑셀</button></div>' +
    '<div class="tbl-wrap"><table><thead><tr><th>일시</th><th data-opt>은행</th><th>내용</th>' +
    '<th class="num">금액</th><th>비고</th><th></th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="6" class="empty">아직 수신된 출금 문자가 없습니다.</td></tr>') +
    '</tbody></table></div></div>';

  wireOutflowNotes();
}

/** 출금 비고는 칸에서 바로 고치고 손을 떼면 저장한다(만기도래 비고와 같은 방식) */
function wireOutflowNotes() {
  document.querySelectorAll('#s-outflow [data-outflownote]').forEach(function (inp) {
    var 원값 = inp.value;
    inp.addEventListener('blur', function () {
      if (inp.value === 원값) return;
      var 새값 = inp.value;
      // 저장이 **끝난 뒤에** 기준값을 옮긴다. 예전엔 보내기 전에 옮겨서,
      // 실패해도 화면 값은 그대로 남고 같은 칸을 다시 눌렀다 떼도 «안 바뀜»으로
      // 판정돼 재시도조차 안 됐다 — 토스트가 사라지면 저장된 것과 구별이 안 갔다.
      api('saveOutflowNote', { id: inp.dataset.outflownote, 비고: 새값 })
        .then(function () {
          원값 = 새값;
          // 로컬 자료도 맞춰 둔다. 안 그러면 다른 화면 갔다 오면 옛 메모로 되돌아간다.
          var row = (S.db.출금 || []).filter(function (x) {
            return String(x.id) === String(inp.dataset.outflownote);
          })[0];
          if (row) row.비고 = 새값;
          toast('저장했습니다.');
        })
        .catch(function (e) { inp.value = 원값; toast(e.message, true); });
    });
  });
}

/* ═══════════════════════════════════════════════
   화면: 부가세신고관리
   ═══════════════════════════════════════════════ */

function vatFilingOf(계약id, ym) {
  return (S.db.부가세신고 || []).filter(function (x) {
    return x.계약id === 계약id && x.년월 === ym;
  })[0];
}

/** 월세체크와 같은 틀 — 연도 고르고 1~12월을 한 화면에, 칸을 누르면 입력창이 열린다 */
function renderVatManage() {
  if (!S.vatManageYear) S.vatManageYear = today.getFullYear();
  var 연 = S.vatManageYear;
  var act = activeContracts();
  var months = [];
  for (var m = 1; m <= 12; m++) months.push(연 + '-' + pad2(m));

  var head = '<th>호실 / 업체명</th><th data-opt>계약자</th><th data-opt>연락처</th>' +
    months.map(function (ym) {
      return '<th class="mon' + (ym === YM ? ' cur' : '') + '">' + Number(ym.slice(5, 7)) + '월</th>';
    }).join('');

  var body = act.map(function (c) {
    var 비과세 = !vatOf(c);
    var cells = months.map(function (ym) {
      if (비과세) return '<td class="mon"><span class="badge b-gray">비과세</span></td>';
      var rec = vatFilingOf(c.id, ym);
      var 완료 = rec && rec.완료 === 'Y';
      // 누르는 자리는 «칸 전체»다 — 26px 마커에만 걸어 두면 52×58 칸의 3분의 1만
      // 살아 있어, 날짜 글씨나 여백을 누르면 아무 일도 안 난다(월세체크에서 이미
      // 겪은 「어떤 칸은 되고 어떤 칸은 안 된다」와 같은 자리다).
      return '<td class="mon can" data-vf="' + esc(c.id) + '|' + ym + '">' +
        '<span class="mk ' + (완료 ? 'o' : 'x') + '">' + (완료 ? 'O' : 'X') + '</span>' +
        (완료 && rec.완료일 ? '<span class="cell-amt">' + esc(shortD(rec.완료일)) + '</span>' : '') + '</td>';
    }).join('');
    return '<tr><td><b>' + roomLabel(c) + '</b> <span class="sub">' + esc(c.업체명) + '</span></td>' +
      '<td class="sub">' + esc(c.계약자명 || '') + '</td>' +
      '<td class="sub">' + esc(c.연락처 || '') + '</td>' + cells + '</tr>';
  }).join('');

  var 연옵션 = yearOptions().map(function (y) {
    return '<option value="' + y + '"' + (y === 연 ? ' selected' : '') + '>' + y + '년</option>';
  }).join('');

  $('#s-vatmanage').innerHTML =
    '<h1>부가세신고관리</h1>' +
    '<p class="lead">달마다 세금계산서·증빙을 정리했는지 표시해 두는 곳입니다. 칸을 누르면 완료 여부·날짜·메모를 적을 수 있습니다. ' +
    '비과세 업체는 낼 부가세가 없어 «비과세»로만 표시됩니다.</p>' +
    '<div class="card"><div class="filters">' +
      branchSelect('vmBranch', '전체 호점') +
      '<select id="vmYearSel" class="mini-sel" style="width:88px">' + 연옵션 + '</select>' +
      '<div class="spacer"></div>' +
      '<button class="btn sm" data-xls="vatmanage">엑셀</button>' +
    '</div><div class="tbl-wrap"><table class="pay-tbl wide"><thead><tr>' + head + '</tr></thead>' +
    '<tbody>' + (body || '<tr><td colspan="' + (months.length + 3) + '" class="empty">입주중인 계약이 없습니다.</td></tr>') +
    '</tbody></table></div>' +
    '<div class="legend-row"><span><i class="mk o" style="width:18px;height:18px;font-size:10px">O</i> 완료</span>' +
    '<span><i class="mk x" style="width:18px;height:18px;font-size:10px">X</i> 미완료</span>' +
    '<span><span class="badge b-gray">비과세</span> 부가세 대상 아님</span></div></div>';

  wireBranchSelect('vmBranch');
  $('#vmYearSel').addEventListener('change', function () {
    S.vatManageYear = Number(this.value);
    renderVatManage();
    fitTables($('#s-vatmanage'));
  });
}

/** 부가세신고관리 칸을 누르면 여는 입력창 — 완료 여부·날짜·메모를 한 번에 저장한다 */
function vatFilingModal(계약id, ym) {
  var c = (S.db.계약 || []).filter(function (x) { return x.id === 계약id; })[0] || {};
  var rec = vatFilingOf(계약id, ym) || {};
  var 완료 = rec.완료 === 'Y';

  openModal(ym + ' 부가세 확인 — ' + ctxOf(c).호실 + ' ' + (c.업체명 || ''),
    '<div class="fgrid">' +
    '<label class="fld"><span>상태</span><select id="vfDone">' +
    '<option value="0"' + (완료 ? '' : ' selected') + '>미완료</option>' +
    '<option value="1"' + (완료 ? ' selected' : '') + '>완료</option>' +
    '</select></label>' +
    '<label class="fld"><span>완료일</span><input type="date" id="vfDate" value="' +
    (fmtD(rec.완료일) || fmtD(today)) + '"></label>' +
    '<label class="fld full"><span>메모</span><input type="text" id="vfNote" value="' +
    esc(rec.비고 || '') + '" placeholder="세무사 접수, 증빙 첨부 등"></label>' +
    '</div>',
    [{ label: '취소', on: closeModal },
     { label: '저장', pri: true, on: function () {
        var 체크 = $('#vfDone').value === '1';
        api('saveVatFiling', {
          계약id: 계약id, 년월: ym, 완료: 체크,
          완료일: $('#vfDate').value, 비고: $('#vfNote').value
        }).then(function () { closeModal(); toast('저장했습니다.'); loadAll(true); })
          .catch(function (e) { toast(e.message, true); });
     } }]);
}

/* ═══════════════════════════════════════════════
   화면: 냉난방기 정산
   ═══════════════════════════════════════════════ */

/** 전기검침 맵에서 값을 꺼낸다 — 계약id+년월 */
function readingOf(계약id, ym) {
  var r = (S.db.전기검침 || []).filter(function (x) { return x.계약id === 계약id && x.년월 === ym; })[0];
  return r ? r.검침값 : '';
}

/** 전기분기 레코드 — 계약id+년+분기 */
function quarterOf(계약id, 연, 분기) {
  return (S.db.전기분기 || []).filter(function (x) {
    return x.계약id === 계약id && Number(x.년) === 연 && Number(x.분기) === 분기;
  })[0];
}

function renderPower() {
  if (!S.powerYear) S.powerYear = today.getFullYear();
  var 연 = S.powerYear;
  var 단가 = Number((S.db.설정 || {}).전기단가 || 200);
  var act = activeContracts();

  // ── 카드 1: 검침값 입력 (전년 12월 기준값 + 1~12월) ──
  var readHead = '<th>호실 / 업체명</th><th class="mon">전년 12월</th>' +
    Array.from({ length: 12 }, function (_, i) { return '<th class="mon">' + (i + 1) + '월</th>'; }).join('');

  var readBody = act.map(function (c) {
    var cell = function (ym) {
      var v = readingOf(c.id, ym);
      return '<td class="mon"><input type="number" step="0.1" class="pw-read" ' +
        'data-cid="' + esc(c.id) + '" data-ym="' + esc(ym) + '" data-orig="' + esc(v) + '" value="' + esc(v) + '"></td>';
    };
    var cells = [cell((연 - 1) + '-12')];
    for (var m = 1; m <= 12; m++) cells.push(cell(연 + '-' + pad2(m)));
    return '<tr><td><b>' + roomLabel(c) + '</b> <span class="sub">' + esc(c.업체명) + '</span></td>' +
      cells.join('') + '</tr>';
  }).join('');

  // ── 카드 2: 분기별 청구·납부 ──
  var 상태라벨 = { 완료: '납부완료', 부분: '부분납부', 미납: '미납', 불일치: '청구액과불일치' };
  var qHead = '<th>호실 / 업체명</th>' + [1, 2, 3, 4].map(function (q) {
    return '<th colspan="3">' + q + '분기</th>';
  }).join('');
  var qSubhead = '<th></th>' + [1, 2, 3, 4].map(function () {
    return '<th class="num">사용량</th><th class="num">청구액</th><th>상태 · 문자</th>';
  }).join('');

  var qBody = act.map(function (c) {
    var cells = [1, 2, 3, 4].map(function (q) {
      var x = quarterOf(c.id, 연, q);
      // 아직 청구액이 없다 — 두 달치 검침이 다 있어야 계산된다.
      // 어느 쪽이 비었는지 딱 집어 알려 준다("자동계산이 안 된다"의 대부분이 이것이다).
      if (!x) {
        var 끝월 = q * 3;
        var 끝있 = String(readingOf(c.id, 연 + '-' + pad2(끝월))) !== '';
        var 시작이름 = q === 1 ? '전년 12월' : (끝월 - 3) + '월';
        var 시작있 = String(readingOf(c.id, q === 1 ? (연 - 1) + '-12' : 연 + '-' + pad2(끝월 - 3))) !== '';
        // 입주도 하기 전 기간은 청구하지 않는다 — 언제부터인지 같이 알려 준다
        var 시작일 = c.시작일 ? shortD(c.시작일) : '';
        var 안내 = !끝있 ? 끝월 + '월 검침 필요'
                 : !시작있 ? 시작이름 + ' 검침 필요'
                 : '입주 전' + (시작일 ? ' (' + 시작일 + ' 시작)' : '');
        return '<td class="num sub">—</td><td class="num sub">—</td>' +
          '<td class="sub mini">' + esc(안내) +
          ' <button class="btn sm" data-pwmanual="' + esc(c.id) + '|' + 연 + '|' + q +
          '" style="margin-left:4px">수기입력</button></td>';
      }
      var 자동상태 = x.상태 === '완료' && Number(x.입금액) !== Number(x.청구액) ? '불일치' : x.상태;
      var st = 자동상태 === '완료' ? 'b-ok' : 자동상태 === '부분' ? 'b-warn' : 자동상태 === '불일치' ? 'b-blue' : 'b-err';
      // 상태 배지도 칸 전체를 누를 수 있게 한다 — 22px 배지에만 걸면 손가락으로 못 맞춘다
      return '<td class="num">' + (Number(x.사용량).toFixed(1)) + ' <span class="mini">KW</span></td>' +
        '<td class="num"><b>' + won(x.청구액) + '</b></td>' +
        '<td class="can" data-pq="' + esc(x.id) + '"><span class="badge ' + st + '">' +
        esc(상태라벨[자동상태] || 자동상태) + '</span> ' +
        '<button class="btn sm" data-powerbill="' + esc(x.id) + '">' +
        (x.문자발송일 ? '재발송' : '문자') + '</button></td>';
    });
    return '<tr><td><b>' + roomLabel(c) + '</b> <span class="sub">' + esc(c.업체명) + '</span></td>' + cells.join('') + '</tr>';
  }).join('');

  var 연옵션 = yearOptions().map(function (y) {
    return '<option value="' + y + '"' + (y === 연 ? ' selected' : '') + '>' + y + '년</option>';
  }).join('');

  $('#s-power').innerHTML =
    '<h1>냉난방기 정산관리</h1>' +
    '<p class="lead">검침값만 넣으면 3개월 단위(분기) 사용량과 청구액이 자동 계산됩니다. ' +
    '1분기는 전년 12월, 2~4분기는 3개월 전 검침값을 기준으로 계산됩니다.</p>' +

    '<div class="card" style="margin-bottom:16px"><div class="filters">' +
      branchSelect('pwBranch', '전체 호점') +
      '<select id="pwYearSel" class="mini-sel" style="width:88px">' + 연옵션 + '</select>' +
      '<span class="sub" style="font-size:12.5px">단가 ' + won(단가) + '원/KW · 설정에서 바꿀 수 있습니다</span>' +
      '<div class="spacer"></div>' +
      '<button class="btn sm pri" id="pwSave">검침값 저장</button>' +
    '</div><div class="tbl-wrap"><table class="pay-tbl wide"><thead><tr>' + readHead + '</tr></thead>' +
    '<tbody id="pwReadBody">' + (readBody || '<tr><td colspan="14" class="empty">입주중인 계약이 없습니다.</td></tr>') +
    '</tbody></table></div></div>' +

    '<div class="card"><div class="card-h"><b>분기별 청구 현황</b>' +
      '<span class="sp">상태를 누르면 직접 고칠 수 있습니다</span>' +
      '<button class="btn sm pri" style="margin-left:auto" id="pwBillAll">' +
      '<svg viewBox="0 0 24 24"><path d="M8 10h8M8 14h5"/>' +
      '<path d="M21 12a9 9 0 1 1-3.2-6.9L21 8"/></svg>청구 문자 보내기</button>' +
      '<button class="btn sm" style="margin-left:6px" data-xls="power">엑셀</button></div>' +
    '<div class="tbl-wrap"><table class="pay-tbl wide"><thead><tr>' + qHead + '</tr><tr>' + qSubhead + '</tr></thead>' +
    '<tbody>' + (qBody || '<tr><td colspan="13" class="empty">입주중인 계약이 없습니다.</td></tr>') + '</tbody></table></div></div>';

  wireBranchSelect('pwBranch');
  $('#pwYearSel').addEventListener('change', function () {
    S.powerYear = Number(this.value);
    renderPower();
    fitTables($('#s-power'));
  });
}

function yearOptions() {
  // 계약이 걸쳐 있는 모든 연도를 고를 수 있게 한다(최소 올해 앞뒤 1년은 보장)
  var 연들 = {};
  연들[today.getFullYear() - 1] = 1; 연들[today.getFullYear()] = 1; 연들[today.getFullYear() + 1] = 1;
  (S.db.계약 || []).forEach(function (c) {
    [c.시작일, c.종료일].forEach(function (d) {
      var y = Number(String(d || '').slice(0, 4));
      if (y) 연들[y] = 1;
    });
  });
  return Object.keys(연들).map(Number).sort(function (a, b) { return a - b; });
}

/* ═══════════════════════════════════════════════
   화면: 만기도래 / 부가세 / 매장 / 퇴실 / 고객 / 설정
   ═══════════════════════════════════════════════ */


/** "전체" 상태에서 계약현황을 열면 나오는 호점별 요약 화면 */
function renderContractOverview() {
  var cards = branches().map(function (b) {
    var rs = (S.db.호실 || []).filter(function (r) { return r.호점id === b.id; })
      .sort(function (x, y) { return (x.순서 || 0) - (y.순서 || 0); });
    var 입주 = 0;
    var rows = rs.map(function (r) {
      var c = contractOfRoom(r.id);
      if (!c) {
        return '<tr><td>' + esc(r.호실명) + '</td>' +
          '<td colspan="3" class="sub" style="text-align:center">— 공실 —</td></tr>';
      }
      입주++;
      var d = daysLeft(c.종료일);
      return '<tr class="rowlink" data-editc="' + esc(c.id) + '">' +
        '<td>' + esc(r.호실명) + '</td>' +
        '<td>' + esc(c.업체명) + ' <span class="sub">' + esc(c.계약자명 || '') + '</span></td>' +
        '<td class="num">' + won(chargeOf(c)) + '</td>' +
        '<td class="sub">' + (d === null ? '—' : shortD(c.종료일) +
          (d < 0 ? ' · 지남' : d <= 60 ? ' · ' + d + '일' : '')) + '</td>' +
        '</tr>';
    }).join('') || '<tr><td colspan="4" class="empty">등록된 호실이 없습니다.</td></tr>';

    return '<div class="card" style="margin-bottom:16px">' +
      '<div class="card-h" data-gob="' + esc(b.id) + '" style="cursor:pointer">' +
        '<b>' + esc(b.이름) + '</b>' +
        '<span class="sp">입주 ' + 입주 + ' / 전체 ' + rs.length + '실</span>' +
      '</div>' +
      '<div style="padding:0 16px 4px"><div class="bar"><i style="width:' +
        (rs.length ? Math.round(입주 / rs.length * 100) : 0) + '%;background:var(--point)"></i></div></div>' +
      '<div class="tbl-wrap"><table><thead><tr>' +
        '<th>호실</th><th>계약자</th><th class="num">청구액</th><th>만기</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div style="padding:12px 16px"><button class="btn sm" data-gob="' + esc(b.id) +
        '">' + esc(b.이름) + ' 전체 보기</button></div>' +
    '</div>';
  }).join('');

  $('#s-contract').innerHTML =
    '<h1>계약현황 및 정보</h1>' +
    '<p class="lead">호점별 계약 현황입니다. 호점을 고르면 그 호점의 계약을 자세히 볼 수 있습니다.</p>' +
    '<div class="card" style="margin-bottom:16px"><div class="filters">' +
      branchSelect('ctBranchTop', '전체 호점') +
      '<div class="spacer"></div>' +
      '<button class="btn sm pri" data-newc=""><svg viewBox="0 0 24 24">' +
      '<path d="M12 5v14M5 12h14"/></svg>계약 등록</button>' +
    '</div></div>' +
    cards;

  wireBranchSelect('ctBranchTop');
}

function renderExpire() {
  var d1 = Number((S.db.설정 || {}).만기알림1 || 60);
  var list = activeContracts().map(function (c) { return { c: c, d: daysLeft(c.종료일) }; })
    .filter(function (x) { return x.d !== null && x.d >= 0 && x.d <= d1; })
    .sort(function (a, b) { return a.d - b.d; });

  var PROG = { 문의중: 'b-blue', '재계약 진행중': 'b-warn', 퇴거예정: 'b-err' };
  var progOpts = function (cur) {
    return ['', '문의중', '재계약 진행중', '퇴거예정'].map(function (v) {
      return '<option value="' + esc(v) + '"' + (v === (cur || '') ? ' selected' : '') + '>' +
        (v || '—') + '</option>';
    }).join('');
  };

  var body = list.map(function (x) {
    var t = ctxOf(x.c);
    var cls = x.d <= 14 ? 'b-err' : x.d <= 30 ? 'b-warn' : 'b-blue';
    return '<tr><td><span class="badge ' + cls + '">D-' + x.d + '</span></td>' +
      '<td>' + esc(t.호점) + '</td><td><b>' + esc(t.호실) + '</b></td>' +
      '<td>' + esc(x.c.업체명) + '</td><td>' + esc(x.c.계약자명) + '</td>' +
      '<td class="sub">' + esc(x.c.연락처 || '') + '</td>' +
      '<td class="sub">' + fmtD(x.c.종료일) + '</td>' +
      '<td class="num">' + won(x.c.월세) + '</td>' +
      '<td><select class="mini-sel" data-exp="' + esc(x.c.id) + '">' + progOpts(x.c.진행현황) + '</select></td>' +
      '<td><input type="text" class="mini-inp" data-expn="' + esc(x.c.id) +
        '" value="' + esc(x.c.만기비고 || '') + '" placeholder="메모"></td>' +
      '<td><button class="btn sm" data-expsave="' + esc(x.c.id) + '" disabled>저장</button></td>' +
      '<td><button class="btn sm pri" data-editc="' + esc(x.c.id) + '">연장 등록</button></td></tr>';
  }).join('');

  $('#s-expire').innerHTML =
    '<h1>만기도래 현황판</h1>' +
    '<p class="lead">만기 ' + d1 + '일 전과 ' + ((S.db.설정 || {}).만기알림2 || 45) +
    '일 전에 임차인 문자가 자동으로 나갑니다. 계약을 연장하면 목록에서 자동으로 빠집니다. ' +
    '만기일이 가까운 순서로 나열됩니다.</p>' +
    '<div class="card"><div class="card-h"><b>' + d1 + '일 이내 만기</b><span class="sp">' + list.length + '실</span></div>' +
    '<div class="tbl-wrap"><table><thead><tr><th>남은 기간</th><th data-opt>호점</th><th>호실</th><th>업체명</th>' +
    '<th data-opt>계약자</th><th data-opt>연락처</th><th>만기일</th><th class="num">월세</th>' +
    '<th>진행현황</th><th>비고</th><th></th><th></th></tr></thead><tbody>' +
    (body || '<tr><td colspan="12" class="empty">만기가 임박한 계약이 없습니다.</td></tr>') +
    '</tbody></table></div></div>';

  wireExpireEdits();
}

/**
 * 진행현황·비고는 표에서 바로 고치고, 그 줄의 «저장»을 눌러 확정한다.
 *
 * 예전에는 칸에서 손을 떼면 알아서 저장했는데, 저장됐는지 알 수 없어
 * 같은 걸 몇 번씩 고치게 됐다. 그래서 줄마다 버튼을 두고
 * 고친 게 있을 때만 버튼이 살아나게 했다 — 무엇이 안 저장됐는지 눈에 보인다.
 */
function wireExpireEdits() {
  document.querySelectorAll('#s-expire [data-expsave]').forEach(function (btn) {
    var 계약id = btn.dataset.expsave;
    var 줄 = btn.closest('tr');
    var sel = 줄.querySelector('[data-exp]'), inp = 줄.querySelector('[data-expn]');
    var 원래 = { 진행현황: sel ? sel.value : '', 만기비고: inp ? inp.value : '' };
    var 방금저장함 = false;

    var 살피기 = function () {
      var 바뀜 = (sel && sel.value !== 원래.진행현황) || (inp && inp.value !== 원래.만기비고);
      btn.disabled = !바뀜;
      btn.classList.toggle('pri', !!바뀜);
      // 아직 아무것도 안 했는데 «저장됨»이라고 하면 저장한 줄 오해한다
      btn.textContent = 바뀜 || !방금저장함 ? '저장' : '저장됨';
    };
    살피기();

    if (sel) sel.addEventListener('change', 살피기);
    if (inp) inp.addEventListener('input', 살피기);

    btn.addEventListener('click', function () {
      btn.disabled = true; btn.textContent = '저장 중…';
      api('updateExpireInfo', {
        계약id: 계약id,
        진행현황: sel ? sel.value : '',
        만기비고: inp ? inp.value : ''
      }).then(function () {
        원래 = { 진행현황: sel ? sel.value : '', 만기비고: inp ? inp.value : '' };
        방금저장함 = true;
        toast('저장했습니다.');
        살피기();
        // 화면 데이터도 맞춰 둔다 — 다른 화면으로 갔다 와도 고친 값이 남는다
        var c = (S.db.계약 || []).filter(function (x) { return x.id === 계약id; })[0];
        if (c) { c.진행현황 = 원래.진행현황; c.만기비고 = 원래.만기비고; }
      }).catch(function (e) {
        toast(e.message, true);
        살피기();
      });
    });
  });
}

function renderVat() {
  var rate = Number((S.db.설정 || {}).부가세율 || 10);
  var byMonth = {};
  (S.db.월세 || []).forEach(function (r) {
    var c = (S.db.계약 || []).filter(function (x) { return x.id === r.계약id; })[0];
    if (!c) return;
    var room = roomById(c.호실id);
    if (!room || !inBranch(room.호점id)) return;
    var m = byMonth[r.년월] || (byMonth[r.년월] = { 과세: 0, 공급: 0, 부가: 0, 비과세: 0 });
    var 청구 = Number(r.청구액) || 0;
    if (!청구) return;                       // 렌트프리로 0원인 달
    // 부가세는 이용료에만 붙는다 — 관리비는 과세 매출에서 뺀다
    var 이용료 = Number(c.월세) || 0, 관리비 = Number(c.관리비) || 0, 부가 = vatOf(c);
    if (부가 > 0) { m.과세++; m.공급 += 이용료; m.부가 += 부가; }
    else m.비과세 += 이용료;
    m.비과세 += 관리비;
  });

  var keys = Object.keys(byMonth).sort();
  var body = keys.map(function (ym) {
    var m = byMonth[ym];
    var 지남 = ym < YM;
    return '<tr><td><b>' + ym + '</b></td><td class="num">' + m.과세 + '실</td>' +
      '<td class="num">' + won(m.공급) + '</td><td class="num"><b>' + won(m.부가) + '</b></td>' +
      '<td class="num">' + won(m.공급 + m.부가) + '</td><td class="num sub">' + won(m.비과세) + '</td>' +
      '<td>' + (지남 ? '<span class="badge b-ok">확정</span>' : '<span class="badge b-warn">집계중</span>') + '</td></tr>';
  }).join('');

  var 올해 = keys.filter(function (k) { return k.slice(0, 4) === String(today.getFullYear()); });
  var 상반기 = 올해.filter(function (k) { return Number(k.slice(5, 7)) <= 6; })
    .reduce(function (a, k) { return a + byMonth[k].부가; }, 0);
  var 하반기 = 올해.filter(function (k) { return Number(k.slice(5, 7)) >= 7; })
    .reduce(function (a, k) { return a + byMonth[k].부가; }, 0);

  $('#s-vat').innerHTML =
    '<h1>부가세 신고</h1>' +
    '<p class="lead">과세 호실의 월별 부가세를 자동으로 합산합니다. 세금계산서 발행 참고용입니다.</p>' +
    '<div class="stats" style="grid-template-columns:repeat(2,1fr)">' +
      statCard('ic-p', '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/>', today.getFullYear() + '년 1기 (1~6월)', won(상반기) + '<small>원</small>', '') +
      statCard('ic-g', '<path d="M3 17l6-6 4 4 7-7"/><path d="M14 8h6v6"/>', today.getFullYear() + '년 2기 (7~12월)', won(하반기) + '<small>원</small>', '') +
    '</div>' +
    '<div class="card"><div class="card-h"><b>월별 부가세 집계</b>' +
    '<button class="btn sm" style="margin-left:auto" data-xls="vat">엑셀</button></div>' +
    '<div class="tbl-wrap"><table><thead><tr><th>월</th><th class="num">과세 호실</th>' +
    '<th class="num">공급가액</th><th class="num">부가세</th><th class="num">합계</th>' +
    '<th class="num">비과세 매출</th><th>상태</th></tr></thead><tbody>' +
    (body || '<tr><td colspan="7" class="empty">집계할 월세 내역이 없습니다.</td></tr>') +
    '</tbody></table></div></div>';
}

function statCard(ic, path, lb, v, d) {
  return '<div class="card stat"><span class="ic ' + ic + '"><svg viewBox="0 0 24 24">' + path +
    '</svg></span><div><div class="lb">' + lb + '</div><div class="v">' + v + '</div>' +
    (d ? '<div class="d">' + d + '</div>' : '') + '</div></div>';
}

function renderStore() {
  var list = (S.db.오더 || []).filter(function (o) { return inBranch(o.호점id); }).slice().reverse();
  var body = list.map(function (o) {
    return '<tr><td class="sub">' + esc(shortTime(o.작성일)) + '</td>' +
      '<td>' + esc(branchName(o.호점id)) + '</td><td>' + esc(o.내용) + '</td>' +
      '<td>' + esc(o.담당자명) + '</td>' +
      '<td>' + (o.발송일 ? '<span class="badge b-blue">발송됨</span>' :
        '<button class="btn sm pri" data-sendorder="' + esc(o.id) + '">알림 발송</button>') + '</td>' +
      '<td>' + (o.완료일 ? '<span class="badge b-ok">완료 ' + esc(shortTime(o.완료일)) + '</span>' :
        (o.발송일 ? '<button class="btn sm" data-doneorder="' + esc(o.id) + '">완료 체크</button>' :
                    '<span class="badge b-gray">대기</span>')) + '</td></tr>';
  }).join('');
  var 완료 = list.filter(function (o) { return !!o.완료일; }).length;

  $('#s-store').innerHTML =
    '<h1>매장관리</h1>' +
    '<p class="lead">청소·비품 오더를 작성해 담당자에게 문자로 보내고, 처리 완료를 확인합니다.</p>' +
    '<div class="card"><div class="card-h"><b>오더 목록</b>' +
    '<span class="sp">완료 ' + 완료 + ' / ' + list.length + '건</span>' +
    '<button class="btn sm pri" id="newOrder"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>오더 작성</button></div>' +
    '<div class="tbl-wrap"><table><thead><tr><th>일시</th><th>호점</th><th>내용</th><th>담당</th>' +
    '<th>발송</th><th>처리</th></tr></thead><tbody>' +
    (body || '<tr><td colspan="6" class="empty">등록된 오더가 없습니다.</td></tr>') +
    '</tbody></table></div></div>';
}

function renderOut() {
  var list = (S.db.계약 || []).filter(function (c) {
    var r = roomById(c.호실id);
    return c.상태 === '퇴실' && r && inBranch(r.호점id);
  }).sort(function (a, b) { return (b.퇴실일 || '') > (a.퇴실일 || '') ? 1 : -1; });

  var body = list.map(function (c) {
    var t = ctxOf(c);
    var s = (S.db.퇴실정산 || []).filter(function (x) { return x.계약id === c.id; })[0];
    return '<tr><td class="sub">' + fmtD(c.퇴실일) + '</td><td>' + esc(t.호점) + '</td>' +
      '<td><b>' + esc(t.호실) + '</b></td><td>' + esc(c.업체명) + '</td><td>' + esc(c.계약자명) + '</td>' +
      '<td class="sub">' + esc(c.연락처 || '') + '</td>' +
      '<td class="sub">' + shortD(c.시작일) + ' ~ ' + shortD(c.종료일) + '</td>' +
      '<td class="num">' + won(c.예치금) + '</td>' +
      '<td class="num">' + (Number(c.기타예치금) ? won(c.기타예치금) : '<span class="sub">—</span>') + '</td>' +
      '<td class="num">' + (Number(c.퇴거청소비) ? won(c.퇴거청소비) : '<span class="sub">—</span>') + '</td>' +
      '<td><input type="text" class="mini-inp" data-outn="' + esc(c.id) +
        '" value="' + esc(c.비고 || '') + '" placeholder="메모"></td>' +
      '<td>' + (s ? '<span class="badge b-ok">반환 ' + won(s.반환액) + '원</span> ' +
          '<button class="btn sm" data-settle="' + esc(c.id) + '">수정</button>'
        : '<button class="btn sm pri" data-settle="' + esc(c.id) + '">정산</button>') + '</td>' +
      '<td>' +
        '<button class="btn sm" data-editc="' + esc(c.id) + '">상세</button> ' +
        '<button class="btn sm" data-restore="' + esc(c.id) + '">복원</button> ' +
        '<button class="btn sm" data-delc="' + esc(c.id) + '" style="color:var(--err)">완전삭제</button>' +
      '</td></tr>';
  }).join('');

  $('#s-out').innerHTML =
    '<h1>퇴실관리</h1>' +
    '<p class="lead">계약현황에서 퇴실 체크를 하면 이곳으로 넘어옵니다. 예치금에서 차감할 항목을 넣으면 반환액이 계산됩니다. ' +
    '«상세»는 계약현황과 같은 정보를 보여줍니다. «복원»은 실수로 퇴실 처리했을 때 입주중으로 되돌립니다.</p>' +
    '<div class="card"><div class="card-h"><b>퇴실자 목록</b><span class="sp">' + list.length + '건</span>' +
    '<button class="btn sm" style="margin-left:auto" data-xls="out">엑셀</button></div>' +
    '<div class="tbl-wrap"><table class="pay-tbl wide"><thead><tr><th>퇴실일</th><th data-opt>호점</th><th>호실</th><th>업체명</th>' +
    '<th data-opt>계약자</th><th data-opt>연락처</th><th data-opt>계약기간</th><th class="num">예치금</th>' +
    '<th class="num">기타예치금</th><th class="num">퇴거청소비</th><th>비고</th><th>정산</th><th></th></tr></thead><tbody>' +
    (body || '<tr><td colspan="13" class="empty">퇴실 처리된 계약이 없습니다.</td></tr>') +
    '</tbody></table></div></div>';

  document.querySelectorAll('#s-out [data-outn]').forEach(function (inp) {
    var 원값 = inp.value;
    inp.addEventListener('blur', function () {
      if (inp.value === 원값) return;
      var 새값 = inp.value;
      // 성공한 뒤에 기준값을 옮긴다(출금 비고와 같은 이유 — 실패해도 재시도가 되게)
      api('updateExpireInfo', { 계약id: inp.dataset.outn, 비고: 새값 })
        .then(function () {
          원값 = 새값;
          var row = (S.db.계약 || []).filter(function (x) {
            return String(x.id) === String(inp.dataset.outn);
          })[0];
          if (row) row.비고 = 새값;
          toast('저장했습니다.');
        })
        .catch(function (e) { inp.value = 원값; toast(e.message, true); });
    });
  });
}

function renderCust() {
  var notices = (S.db.공지 || []).filter(function (n) { return !n.호점id || inBranch(n.호점id); })
    .slice().reverse();
  var nBody = notices.map(function (n) {
    // 예전엔 목록이 읽기 전용이라, 임시로 저장된 공지를 게시할 방법이 아예 없었다.
    return '<tr><td class="sub">' + shortD(n.작성일) + '</td>' +
      '<td>' + (n.호점id ? '<span class="badge b-blue">' + esc(branchName(n.호점id)) + '</span>' :
        '<span class="badge b-gray">전체</span>') + '</td>' +
      '<td>' + esc(n.제목) + '</td>' +
      '<td>' + (n.발송여부 === 'Y' ? '<span class="badge b-ok">게시중</span>' :
        '<span class="badge b-gray">임시</span>') + '</td>' +
      '<td style="text-align:right"><button class="btn sm" data-editnotice="' + esc(n.id) + '">수정</button></td></tr>';
  }).join('');

  var links = activeContracts().map(function (c) {
    var url = c.입주자토큰 ? CONFIG.TENANT_BASE + '?t=' + c.입주자토큰 : '';
    return '<tr><td><b>' + roomLabel(c) + '</b></td>' +
      '<td>' + esc(c.업체명) + '</td>' +
      '<td>' + (url ? '<span class="badge b-ok">발급됨</span>' : '<span class="badge b-gray">없음</span>') + '</td>' +
      '<td style="text-align:right">' + (url
        ? '<button class="btn sm" data-copylink="' + esc(url) + '">링크 복사</button>' +
          '<button class="btn sm" data-revoke="' + esc(c.id) + '" style="margin-left:6px">차단</button>'
        : '<button class="btn sm pri" data-issue="' + esc(c.id) + '">링크 발급</button>') + '</td></tr>';
  }).join('');

  var 예약 = (S.db.예약 || []).filter(function (r) {
    return inBranch(r.호점id) && r.날짜 >= fmtD(today) && r.상태 !== '취소';
  }).sort(function (a, b) { return (a.날짜 + a.시작) < (b.날짜 + b.시작) ? -1 : 1; }).slice(0, 10);
  var bBody = 예약.map(function (r) {
    return '<tr><td class="sub">' + esc(r.날짜) + '</td><td>' + esc(r.시작) + ' ~ ' + esc(r.종료) + '</td>' +
      '<td>' + esc(r.회의실) + '</td></tr>';
  }).join('');

  $('#s-cust').innerHTML =
    '<h1>고객·공지</h1>' +
    '<p class="lead">입주자는 로그인 없이 호실 링크로 들어옵니다. 퇴실하면 링크를 차단하세요.</p>' +
    '<div class="dep"><div class="col">' +
      '<div class="card"><div class="card-h"><b>공지사항</b>' +
      '<button class="btn sm pri" style="margin-left:auto" id="newNotice">공지 작성</button></div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>등록일</th><th>대상</th><th>제목</th><th>상태</th><th></th></tr></thead>' +
      '<tbody>' + (nBody || '<tr><td colspan="5" class="empty">등록된 공지가 없습니다.</td></tr>') + '</tbody></table></div></div>' +
      '<div class="card"><div class="card-h"><b>입주자 링크</b>' +
      '<span class="sp">문자로 보내면 됩니다. 퇴실 시 차단하세요.</span></div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>호실</th><th>업체명</th><th>상태</th><th></th></tr></thead>' +
      '<tbody>' + (links || '<tr><td colspan="4" class="empty">입주중인 계약이 없습니다.</td></tr>') + '</tbody></table></div></div>' +
    '</div><div class="col">' +
      '<div class="card"><div class="card-h"><b>미팅룸 예약</b><span class="sp">다가오는 예약</span></div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>날짜</th><th>시간</th><th>회의실</th></tr></thead>' +
      '<tbody>' + (bBody || '<tr><td colspan="3" class="empty">예약이 없습니다.</td></tr>') + '</tbody></table></div></div>' +
    '</div></div>';
}

function renderSetting() {
  var s = S.db.설정 || {};
  var FIELDS = [
    ['월세마감일', '월세 마감일 (매월 며칠)'], ['독촉시작일', '1차 안내 (마감 +N일)'],
    ['독촉간격일', '재발송 간격 (일)'], ['독촉최대횟수', '최대 발송 횟수'],
    ['발송금지시작시', '야간 발송 차단 시작 (시)'], ['발송금지종료시', '야간 발송 차단 종료 (시)'],
    ['만기알림1', '만기 1차 알림 (N일 전)'], ['만기알림2', '만기 2차 알림 (N일 전)'],
    ['전기단가', '전기 단가 (원/KW)'], ['전기독촉간격일', '전기료 재발송 간격 (일)'],
    ['부가세율', '부가세율 (%)'], ['입금계좌', '문자에 넣을 입금계좌'],
    ['문의번호', '문자에 넣을 문의 번호'], ['문자발송사용', '실제 문자 발송 (Y / N)'],
    ['문자서비스', '문자 서비스 (solapi / aligo)'],
    ['AI자동인식사용', '계약서 AI 자동 인식 (Y / N)']
  ];
  var form = FIELDS.map(function (f) {
    return '<label class="fld"><span>' + f[1] + '</span>' +
      '<input type="text" data-set="' + f[0] + '" value="' + esc(s[f[0]] || '') + '"></label>';
  }).join('');

  var bList = branches().map(function (b) {
    var rs = (S.db.호실 || []).filter(function (r) { return r.호점id === b.id; });
    var 입주 = rs.filter(function (r) { return !!contractOfRoom(r.id); }).length;
    return '<tr><td><b>' + esc(b.이름) + '</b>' +
      (b.사용여부 === 'N' ? ' <span class="badge b-gray">미사용</span>' : '') +
      (b.담당자명 ? '<span class="mini" style="display:block">담당 ' + esc(b.담당자명) + '</span>' : '') +
      '</td>' +
      '<td class="num">' + rs.length + '실</td>' +
      '<td class="num sub">입주 ' + 입주 + '</td>' +
      '<td style="text-align:right">' +
      '<button class="btn sm" data-rooms="' + esc(b.id) + '">호실 관리</button>' +
      '<button class="btn sm" data-editb="' + esc(b.id) + '" style="margin-left:6px">수정</button>' +
      '</td></tr>';
  }).join('') || '<tr><td colspan="4" class="empty">등록된 호점이 없습니다. 아래 «호점 추가»부터 시작하세요.</td></tr>';

  $('#s-setting').innerHTML =
    '<h1>설정</h1><p class="lead">납부 마감일·알림 주기·문자 문구를 관리합니다.</p>' +
    '<div class="dep"><div class="col">' +
      '<div class="card"><div class="card-h"><b>납부 및 알림</b>' +
      '<button class="btn sm pri" style="margin-left:auto" id="saveSet">저장</button></div>' +
      '<div class="modal-b"><div class="fgrid">' + form + '</div>' +
      '<p class="mini" style="margin-top:14px;line-height:1.8">' +
      '문자발송사용을 <b>N</b>으로 두면 실제 문자는 나가지 않고 기록만 남습니다. ' +
      '문구와 대상이 맞는지 확인한 뒤 <b>Y</b>로 바꾸세요.<br>' +
      '문자 서비스는 <b>solapi</b>(솔라피)를 씁니다. 발송이 안 되면 문자 기록의 «결과»에 이유가 남습니다.' +
      '</p></div></div>' +
    '</div><div class="col">' +
      '<div class="card"><div class="card-h"><b>호점 · 호실</b>' +
      '<button class="btn sm pri" style="margin-left:auto" data-editb=""><svg viewBox="0 0 24 24">' +
      '<path d="M12 5v14M5 12h14"/></svg>호점 추가</button></div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>호점</th><th class="num">호실</th>' +
      '<th class="num">현황</th><th></th></tr></thead><tbody>' + bList + '</tbody></table></div></div>' +
      '<div class="card"><div class="card-h"><b>내 계정</b></div>' +
      kv('이름', esc(S.me.이름)) + kv('권한', esc(S.me.권한)) +
      '<div style="padding:13px 16px"><button class="btn sm" id="pwChange">비밀번호 변경</button></div></div>' +
    '</div></div>';
}

/* ═══════════════════════════════════════════════
   라우팅
   ═══════════════════════════════════════════════ */

var TITLES = {
  home: '홈', contract: '계약현황', expire: '만기도래', rent: '월세 체크',
  deposit: '입금 관리', outflow: '출금 관리', power: '냉난방기 정산',
  vat: '부가세 신고', vatmanage: '부가세신고관리',
  store: '매장관리', out: '퇴실관리', cust: '고객·공지', setting: '설정'
};
var RENDER = {
  home: renderHome, contract: renderContract, expire: renderExpire, rent: renderRent,
  deposit: renderDeposit, outflow: renderOutflow, power: renderPower,
  vat: renderVat, vatmanage: renderVatManage,
  store: renderStore, out: renderOut, cust: renderCust, setting: renderSetting
};

function go(s) {
  if (!TITLES[s]) return;
  S.screen = s;
  history.replaceState(null, '', '#' + s);
  document.querySelectorAll('.screen').forEach(function (el) {
    el.classList.toggle('on', el.id === 's-' + s);
  });
  document.querySelectorAll('#nav a').forEach(function (a) {
    a.classList.toggle('on', a.dataset.s === s);
  });
  document.querySelectorAll('#tabbar a').forEach(function (a) {
    a.classList.toggle('on', a.dataset.s === s);
  });
  $('#topTitle').textContent = TITLES[s];
  try { RENDER[s](); } catch (err) {
    $('#s-' + s).innerHTML = '<div class="card"><div class="empty">화면을 그리지 못했습니다.<br>' +
      esc(err.message) + '</div></div>';
  }
  fitTables($('#s-' + s));
  $('#content').scrollTop = 0;
  closeSide();
}

/**
 * 폰에서 표를 읽을 수 있게 만든다.
 *
 * 계약·월세처럼 열이 많은 표는 375px 화면에서 700px 넘게 잘려 나가, 옆으로 계속
 * 밀지 않으면 금액도 상태도 안 보인다. 그래서 **화면에 실제로 안 들어가는 표에만**
 * .stack을 붙여 한 줄을 카드 한 장으로 세운다(스타일은 style.css의 max-width:760px 안).
 *
 * 각 칸에는 머리글 이름을 data-l로 달아 둔다. 카드가 되면 그 값이 «열이름  값» 의
 * 왼쪽 라벨로 나온다. 넓은 화면에서는 아무 일도 일어나지 않는다.
 */
var STACK_MAX = 760;      // style.css의 미디어쿼리와 같은 값이어야 한다

function fitTables(root) {
  var host = root || document;
  var 좁음 = window.innerWidth <= STACK_MAX;
  host.querySelectorAll('.tbl-wrap > table').forEach(function (t) {
    t.classList.remove('stack');           // 폭을 다시 재려면 원래 모습이어야 한다

    var heads = [].map.call(t.querySelectorAll('thead th'), function (th) {
      return { 이름: th.textContent.trim(), 접기: th.hasAttribute('data-opt') };
    });
    if (heads.length) {
      [].forEach.call(t.querySelectorAll('tbody tr'), function (tr) {
        if (tr.children.length === 1 && tr.children[0].hasAttribute('colspan')) return;
        // 열 번호는 **colspan만큼 건너뛴다.** 예전엔 칸 순서를 그대로 열 번호로 써서,
        // 여러 열을 묶은 칸이 있는 행(공실 행 등)은 그 뒤 칸들이 통째로 밀렸다.
        // 밀린 칸에 data-opt가 잘못 붙으면 폰에서 그 칸이 아예 사라진다.
        var col = 0;
        [].forEach.call(tr.children, function (td) {
          var h = heads[col];
          if (h && h.이름) td.setAttribute('data-l', h.이름); else td.removeAttribute('data-l');
          // 여러 열을 묶은 칸은 접기 대상이 아니다 — 묶인 열 중 하나만 «접기»여도 통째로 숨으면 안 된다
          if (h && h.접기 && td.colSpan <= 1) td.setAttribute('data-opt', ''); else td.removeAttribute('data-opt');
          col += td.colSpan || 1;
        });
      });
    }

    // «wide»로 표시한 표(월별 그리드)는 세우면 오히려 못 읽는다 — 가로로 둔다
    if (!좁음 || t.classList.contains('wide')) return;

    var 여유 = t.parentNode.clientWidth;
    if (여유 && t.scrollWidth > 여유 + 8) t.classList.add('stack');
  });
}

// 가로로 돌리거나 창을 줄이면 다시 판단한다.
// 폭이 실제로 달라졌을 때만 — 안 그러면 카드로 세운 탓에 세로가 길어져 스크롤바가
// 생기고, 그 때문에 또 resize가 나면서 표가 계속 뒤집히는 진동에 빠진다.
var _fitTimer, _fitW = window.innerWidth;
window.addEventListener('resize', function () {
  if (window.innerWidth === _fitW) return;
  _fitW = window.innerWidth;
  clearTimeout(_fitTimer);
  _fitTimer = setTimeout(function () { fitTables($('#s-' + S.screen)); }, 150);
});

function paintChrome() {
  $('#meName').textContent = S.me.이름;
  $('#meRole').textContent = S.me.권한 + (S.me.담당호점id ? ' · ' + branchName(S.me.담당호점id) : ' · 전체') +
    ' · 판 ' + APP_VER;   // 화면 사진만 봐도 어느 판을 쓰고 있는지 알 수 있게
  $('#topDate').textContent = today.getFullYear() + '년 ' + (today.getMonth() + 1) + '월 ' +
    today.getDate() + '일 (' + '일월화수목금토'[today.getDay()] + ')';

  var bs = branches();
  if (bs.length === 1) S.branch = bs[0].id;
  else if (S.branch !== 'all' && !bs.some(function (b) { return b.id === S.branch; })) S.branch = 'all';
  // 다시 그릴 때 선택 상태를 잃지 않도록 S.branch 기준으로 강조한다
  $('#branchSeg').innerHTML =
    (bs.length > 1 ? '<button data-b="all"' + (S.branch === 'all' ? ' class="on"' : '') + '>전체</button>' : '') +
    bs.map(function (b) {
      return '<button data-b="' + esc(b.id) + '"' + (b.id === S.branch ? ' class="on"' : '') + '>' +
        esc(b.이름) + '</button>';
    }).join('');

  var act = activeContracts();
  var 미납 = act.filter(function (c) { var r = rentOf(c.id, YM); return r && r.상태 !== '완료'; }).length;
  var 미매칭 = (S.db.입금 || []).filter(function (d) { return d.매칭상태 === '미매칭'; }).length;
  var 만기 = act.filter(function (c) { var d = daysLeft(c.종료일); return d !== null && d >= 0 && d <= 60; }).length;
  var 오더 = (S.db.오더 || []).filter(function (o) { return !o.발송일 && inBranch(o.호점id); }).length;

  setCnt('#cntContract', act.length, false);
  setCnt('#cntExpire', 만기, false);
  setCnt('#cntRent', 미납, true);
  setCnt('#cntDeposit', 미매칭, true);
  setCnt('#cntStore', 오더, false);
  setBdg('#bdgRent', 미납);
  setBdg('#bdgDeposit', 미매칭);

  function setCnt(sel, n, alert) {
    var el = $(sel); if (!el) return;
    el.textContent = n || '';
    el.className = 'cnt' + (alert && n ? ' al' : '');
    el.hidden = !n;
  }
  function setBdg(sel, n) { var el = $(sel); if (el) { el.textContent = n; el.hidden = !n; } }
}

/* ═══════════════════════════════════════════════
   동작
   ═══════════════════════════════════════════════ */

var _loadGen = 0;   // 연타 시 낡은 응답이 새 응답을 덮지 않게

function loadAll(quiet) {
  var g = ++_loadGen;
  refreshToday();   // 오래 열어 둔 화면에서 새로고침을 눌렀을 때도 날짜부터 맞춘다
  if (!quiet) $('#s-' + S.screen).innerHTML = skeleton(4);
  return api('bootstrap').then(function (d) {
    if (g !== _loadGen) return;   // 더 새 요청이 이미 나갔다 — 이 응답은 버린다
    S.db = d; S.me = d.me;
    paintChrome();
    go(S.screen);
  }).catch(function (e) {
    if (/로그인/.test(e.message)) return;   // api()가 이미 로그인 화면으로 돌려보냈다
    // 통신이 나쁜 곳에서 첫 로딩이 실패하면 예전에는 뼈대 카드만 남아 갇혔다.
    // 무엇이 잘못됐는지와 다시 시도할 방법을 화면에 남긴다.
    toast(e.message, true);
    var 화면 = $('#s-' + S.screen);
    if (화면 && 화면.querySelector('.sk-card')) {
      화면.innerHTML = '<div class="card" style="padding:28px;text-align:center">' +
        '<b style="display:block;margin-bottom:6px">자료를 불러오지 못했습니다</b>' +
        '<span class="sub" style="display:block;margin-bottom:16px">' + esc(e.message) + '</span>' +
        '<button class="btn pri" id="retryLoad">다시 시도</button></div>';
      var b = $('#retryLoad');
      if (b) b.addEventListener('click', function () { loadAll(); });
    }
  });
}

function login(id, pw) {
  return api('login', { id: id, pw: pw }).then(function (d) {
    S.token = d.token; S.me = d.user;
    try { localStorage.setItem('lo_token', d.token); } catch (e) {}
    $('#gate').classList.add('hide');
    $('#app').style.display = '';

    // 서버가 화면 데이터를 함께 보냈으면 그대로 쓴다 (왕복 한 번 절약)
    if (d.db) {
      _loadGen++;
      S.db = d.db; S.me = d.db.me || d.user;
      paintChrome();
      go(S.screen);
      return;
    }
    return loadAll();
  });
}

function logout() {
  S.token = null; S.me = null; S.db = null;
  try { localStorage.removeItem('lo_token'); } catch (e) {}
  $('#app').style.display = 'none';
  $('#gate').classList.remove('hide');
}

/* ── 모달 ─────────────────────────────────────── */

function openModal(title, bodyHtml, buttons) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = bodyHtml;
  $('#modalFoot').innerHTML = '';
  (buttons || []).forEach(function (b) {
    var el = document.createElement('button');
    el.className = 'btn' + (b.pri ? ' pri' : '');
    el.textContent = b.label;
    el.onclick = b.on;
    $('#modalFoot').appendChild(el);
  });
  $('#modal').classList.add('on');
}
function closeModal() { $('#modal').classList.remove('on'); }

function contractModal(contractId, roomId) {
  var c = contractId ? (S.db.계약 || []).filter(function (x) { return x.id === contractId; })[0] : null;
  c = c || { 호실id: roomId || '' };

  // 호실은 목록에서 고르는 select가 아니라 "호점 + 이름 직접입력"이다.
  // 편집 화면을 열 때는 지금 호실이 속한 호점·이름으로 미리 채운다.
  var curRoom = roomById(c.호실id);
  var curBranchId = curRoom ? curRoom.호점id : (S.branch !== 'all' ? S.branch : '');
  var curRoomName = curRoom ? curRoom.호실명 : '';
  var curBranch = branchById(curBranchId);

  var f = function (key, label, type, extra) {
    var val = c[key] == null ? '' : c[key];
    // 서버가 ISO 문자열("2026-01-01T00:00:00.000Z")을 주면 date 입력칸은 빈값이 된다 → YYYY-MM-DD로 정리
    if (type === 'date') val = fmtD(val);
    return '<label class="fld"><span>' + label + '</span><input type="' + (type || 'text') +
      '" data-c="' + key + '" value="' + esc(val) + '" ' + (extra || '') + '></label>';
  };

  openModal(contractId ? '계약 상세' : '계약 등록',
    '<div class="fgrid">' +
      '<label class="fld"><span>호점</span>' +
        '<select id="branchPick"></select>' +
        '<input type="hidden" id="branchIdForRooms" value="' + esc(curBranchId) + '">' +
        '<input type="text" data-c="호점명" id="branchName" value="' + esc(curBranch ? curBranch.이름 : '') +
        '" placeholder="예: 진평점" style="margin-top:6px">' +
        '<span class="mini" id="branchHint" style="display:block;margin-top:4px"></span>' +
      '</label>' +
      '<label class="fld"><span>호실</span>' +
        '<select id="roomPick"></select>' +
        '<input type="text" data-c="호실명" id="roomName" value="' + esc(curRoomName) +
        '" placeholder="예: 3호실, 전용석2" style="margin-top:6px">' +
        '<span class="mini" id="roomHint" style="display:block;margin-top:4px"></span>' +
      '</label>' +
      f('업체명', '업체명') + f('사업자번호', '사업자번호') +
      f('계약자명', '계약자명') + f('연락처', '연락처') +
      f('시작일', '계약 시작일', 'date') + f('종료일', '계약 종료일', 'date') +
      f('월세', '이용료', 'number') + f('부가세', '부가세', 'number') +
      f('관리비', '관리비 (부가세 없음)', 'number') +
      f('예치금', '예치금', 'number') + f('기타예치금', '기타 예치금', 'number') +
      f('퇴거청소비', '퇴거 청소비', 'number') +
      f('렌트프리', '렌트프리(개월)', 'number') +
      f('이메일', '이메일') +
      '<label class="fld full"><span>특약·비고</span><textarea data-c="비고">' + esc(c.비고 || '') + '</textarea></label>' +
      '<input type="hidden" data-c="계약서파일id" value="' + esc(c.계약서파일id || '') + '">' +
    '</div>' +
    /* 계약서 PDF — 올리면 보관되고, 설정이 켜져 있으면 AI가 항목을 채워 준다 */
    '<div class="card" style="margin-top:16px"><div class="card-h"><b>계약서 파일</b>' +
      (c.계약서파일id ? '<button class="btn sm" style="margin-left:auto" id="ctOpen">원본 보기</button>' : '') +
    '</div><div style="padding:14px 16px">' +
      '<input type="file" id="ctFile" accept="application/pdf,image/*">' +
      '<div id="ctStat" class="mini" style="margin-top:10px;line-height:1.7">' +
        (c.계약서파일id ? '<span class="badge b-ok">첨부됨</span> 새 파일을 고르면 교체됩니다.'
                       : 'PDF를 올리면 보관되고, 자동 인식이 켜져 있으면 아래 항목을 채워 줍니다.') +
      '</div>' +
    '</div></div>' +
    (contractId ? '<p class="mini" style="margin-top:14px">계약 기간을 저장하면 그 기간의 월세 항목이 자동으로 만들어집니다.</p>' : ''),
    [
      contractId ? { label: '퇴실 처리', on: function () {
        if (!confirm('퇴실 처리하면 퇴실관리로 넘어갑니다. 진행할까요?')) return;
        api('checkoutContract', { 계약id: contractId }).then(function () {
          closeModal(); toast('퇴실 처리했습니다.'); loadAll(true);
        }).catch(function (e) { toast(e.message, true); });
      } } : null,
      { label: '취소', on: closeModal },
      { label: '저장', pri: true, on: function () {
        var obj = { id: contractId || '' };
        document.querySelectorAll('#modalBody [data-c]').forEach(function (el) {
          obj[el.dataset.c] = el.value;
        });
        api('saveContract', { 계약: obj, 월세생성: true }).then(function (res) {
          closeModal();
          // 렌트프리를 나중에 넣으면 지난 달까지 무상으로 바뀐다 — 몇 달이 바뀌었는지 알려 준다.
          var 전환 = res && res.무상전환 ? res.무상전환 : 0;
          var 보류 = (res && res.무상보류) || [];
          toast('저장했습니다.' + (전환 ? ' 렌트프리로 ' + 전환 + '개월을 무상으로 바꿨습니다.' : ''));
          if (보류.length) {
            // 무상이어야 하는데 이미 입금이 찍힌 달 — 장부라 손대지 않고 사람에게 넘긴다
            setTimeout(function () {
              toast(보류.join(', ') + '은(는) 입금이 있어 무상으로 바꾸지 않았습니다. 확인해 주세요.', true);
            }, 2600);
          }
          loadAll(true);
        }).catch(function (e) { toast(e.message, true); });
      } }
    ].filter(Boolean));

  wireContractFile(contractId);
  wireVatHint();
  wireBranchPicker(curBranchId);
  wireRoomPicker(c.호실id || '');
  wireCompanyAutoFill(c);
}

/**
 * 호점도 호실과 같은 방식 — 목록에서 고르거나 이름을 직접 적는다.
 *
 * 다만 새 호점은 관리자만 만들 수 있어(담당 호점으로 매니저를 묶어 둔 뜻이 없어지므로),
 * 매니저에게는 «새 호점 직접 입력» 선택지를 아예 보여주지 않는다.
 * 실제로 저장되는 값은 항상 이름(호점명)이고, 목록 선택은 그 이름을 채워 주는 도우미다.
 */
function wireBranchPicker(현재호점id) {
  var 목록 = $('#branchPick'), 이름칸 = $('#branchName'), 안내 = $('#branchHint');
  var 아이디칸 = $('#branchIdForRooms');
  if (!목록 || !이름칸) return;

  var NEW = '__직접입력__';
  var 관리자 = S.me && S.me.권한 === '관리자';
  var bs = branches();

  var 그리기 = function () {
    var 직접 = 목록.value === NEW;
    이름칸.style.display = 직접 ? '' : 'none';
    if (!직접) {
      var b = bs.filter(function (x) { return x.id === 목록.value; })[0];
      이름칸.value = b ? b.이름 : '';
      아이디칸.value = 목록.value;
    } else {
      아이디칸.value = '';
    }
    if (안내) {
      안내.textContent = !관리자 ? ''
        : 직접 ? '없는 이름을 적으면 그 호점이 새로 만들어집니다.'
        : '목록에 없으면 «＋ 새 호점 직접 입력»을 고르세요.';
    }
  };

  목록.innerHTML = bs.map(function (b) {
    return '<option value="' + esc(b.id) + '"' + (b.id === 현재호점id ? ' selected' : '') + '>' +
      esc(b.이름) + '</option>';
  }).join('') + (관리자 ? '<option value="' + NEW + '"' + (!현재호점id ? ' selected' : '') +
    '>＋ 새 호점 직접 입력</option>' : '');

  목록.addEventListener('change', 그리기);
  그리기();
}

/**
 * 호실은 두 가지로 넣을 수 있다 — 이미 있는 호실을 목록에서 고르거나, 이름을 직접 적거나.
 *
 * 예전에는 자동완성 딸린 글상자 하나였는데, 눌러도 목록만 뜨는 탓에
 * "고르는 것만 되고 직접 못 쓴다"고 오해하기 쉬웠다. 그래서 목록과 글상자를
 * 따로 두고, «직접 입력»을 고르면 글상자가 열리게 했다.
 */
function wireRoomPicker(현재호실id) {
  var 호점아이디칸 = $('#branchIdForRooms');
  var 목록 = $('#roomPick'), 이름칸 = $('#roomName'), 안내 = $('#roomHint');
  if (!호점아이디칸 || !목록 || !이름칸) return;

  var NEW = '__직접입력__';

  var 채우기 = function (고를이름) {
    var rs = (S.db.호실 || []).filter(function (r) { return r.호점id === 호점아이디칸.value; })
      .sort(function (a, b) { return (a.순서 || 0) - (b.순서 || 0); });
    var 있음 = rs.some(function (r) { return r.호실명 === 고를이름; });
    목록.innerHTML =
      rs.map(function (r) {
        // 이미 다른 업체가 든 호실은 미리 알려 준다(고르면 저장할 때 막힌다)
        var c = r.id === 현재호실id ? null : contractOfRoom(r.id);
        return '<option value="' + esc(r.호실명) + '"' +
          (r.호실명 === 고를이름 ? ' selected' : '') + '>' + esc(r.호실명) +
          (c ? ' — 입주중 (' + esc(c.업체명) + ')' : '') + '</option>';
      }).join('') +
      '<option value="' + NEW + '"' + (있음 ? '' : ' selected') + '>＋ 새 호실 직접 입력</option>';
    그리기();
  };

  var 그리기 = function () {
    var 직접 = 목록.value === NEW;
    이름칸.style.display = 직접 ? '' : 'none';
    if (!직접) 이름칸.value = 목록.value;
    if (안내) {
      안내.textContent = 직접
        ? '없는 이름을 적으면 그 호실이 새로 만들어집니다.'
        : '목록에 없으면 «＋ 새 호실 직접 입력»을 고르세요.';
    }
  };

  var branchPick = $('#branchPick');
  if (branchPick) branchPick.addEventListener('change', function () { 채우기(''); });
  목록.addEventListener('change', function () {
    그리기();
    if (목록.value === NEW) { 이름칸.value = ''; 이름칸.focus(); }
  });

  채우기(이름칸.value);
}

/**
 * 계약자명을 적으면 업체명 칸을 그대로 채워 준다(개인 임차인은 업체명이 곧 이름인 경우가 많다).
 * 나중에 정식 상호로 손으로 고칠 수 있고, 한 번 고치면 다시는 덮어쓰지 않는다.
 */
function wireCompanyAutoFill(c) {
  var 계약자 = document.querySelector('#modalBody [data-c="계약자명"]');
  var 업체 = document.querySelector('#modalBody [data-c="업체명"]');
  if (!계약자 || !업체) return;

  var 손댐 = String(업체.value || '') !== '';
  업체.addEventListener('input', function () { 손댐 = true; });
  계약자.addEventListener('input', function () {
    if (손댐) return;
    업체.value = 계약자.value;
  });
}

/**
 * 부가세 칸을 비워 두면 이용료의 10%가 붙는다는 걸 눈으로 알려 준다.
 * 값을 채워 넣지는 않는다 — 비워 두어야 이용료를 바꿀 때 부가세가 따라간다.
 */
function wireVatHint() {
  var 이용료 = document.querySelector('#modalBody [data-c="월세"]');
  var 부가세 = document.querySelector('#modalBody [data-c="부가세"]');
  if (!이용료 || !부가세) return;

  var 안내 = document.createElement('span');
  안내.className = 'mini';
  안내.style.cssText = 'display:block;margin-top:4px';
  부가세.parentNode.appendChild(안내);

  var 그리기 = function () {
    안내.textContent = String(부가세.value || '') === ''
      ? '비워 두면 ' + won(autoVat(이용료.value)) + '원 (이용료의 10%)'
      : '적어 넣은 금액을 씁니다';
  };
  이용료.addEventListener('input', 그리기);
  부가세.addEventListener('input', 그리기);
  그리기();
}

/** 계약서 파일 올리기 · 원본 열기 */
function wireContractFile(contractId) {
  var open = $('#ctOpen');
  if (open) open.addEventListener('click', function () {
    api('contractFileUrl', { 계약id: contractId })
      .then(function (d) { window.open(d.url, '_blank'); })
      .catch(function (e) { toast(e.message, true); });
  });

  var input = $('#ctFile'), stat = $('#ctStat');
  if (!input) return;

  input.addEventListener('change', function () {
    var f = input.files && input.files[0];
    if (!f) return;
    if (f.size > 12 * 1024 * 1024) { stat.innerHTML = '<span style="color:var(--err)">파일이 너무 큽니다(12MB 이하).</span>'; return; }

    stat.innerHTML = '<span class="badge b-blue">올리는 중…</span> 파일 크기에 따라 10초쯤 걸릴 수 있어요.';
    input.disabled = true;

    var reader = new FileReader();
    reader.onload = function () {
      var base64 = String(reader.result).split(',')[1];
      api('uploadContract', { 파일명: f.name, mime: f.type || 'application/pdf', data: base64 })
        .then(function (d) {
          var hid = document.querySelector('#modalBody [data-c="계약서파일id"]');
          if (hid) hid.value = d.파일id;

          if (!d.추출) {
            stat.innerHTML = '<span class="badge b-ok">첨부됨</span> ' + esc(d.안내 || '');
            return;
          }
          var 채움 = applyExtract(d.추출);
          stat.innerHTML = '<span class="badge b-ok">첨부됨</span> ' +
            (채움.length
              ? '<span class="badge b-blue">' + 채움.length + '개 항목 자동 입력</span><br>' +
                '<b>' + esc(채움.join(', ')) + '</b> 을(를) 채웠습니다. <u>맞는지 확인하고 저장</u>해 주세요.'
              : 'AI가 읽을 수 있는 항목이 없었습니다. 직접 입력해 주세요.');
        })
        .catch(function (e) {
          stat.innerHTML = '<span style="color:var(--err)">' + esc(e.message) + '</span>';
        })
        .then(function () { input.disabled = false; });
    };
    reader.onerror = function () {
      stat.innerHTML = '<span style="color:var(--err)">파일을 읽지 못했습니다.</span>';
      input.disabled = false;
    };
    reader.readAsDataURL(f);
  });
}

/** 호실 이름을 채운 뒤, 그 이름이 목록에 있으면 선택도 맞춰 둔다 */
function syncRoomPick(이름) {
  var 목록 = $('#roomPick'), 이름칸 = $('#roomName');
  if (!목록 || !이름칸) return;
  var 있음 = [].some.call(목록.options, function (o) { return o.value === 이름; });
  목록.value = 있음 ? 이름 : '__직접입력__';
  이름칸.style.display = 있음 ? 'none' : '';
  이름칸.value = 이름;
}

/** AI가 뽑은 값을 입력칸에 채운다. 비어 있는 칸만 건드린다. */
function applyExtract(x) {
  var 채움 = [];
  Object.keys(x).forEach(function (k) {
    if (k.charAt(0) === '_') return;
    var v = x[k];
    if (v === '' || v === null || v === undefined) return;

    if (k === '호점명') return;                 // 호실명과 함께 처리한다
    if (k === '호실명') {
      // 이미 뭔가 적혀 있으면 손대지 않는다 — 사람이 고른 값이 우선이다.
      var input = document.querySelector('#modalBody [data-c="호실명"]');
      if (!input || input.value.trim()) return;

      // 호점명도 함께 왔으면 호점 선택을 **먼저** 맞춘다(이름이 겹치지 않게 확실할 때만).
      // 순서가 뒤바뀌면 호점을 바꾸는 순간 호실 목록이 새로 채워지며 방금 넣은 값이 지워진다.
      if (x.호점명) {
        var bsel = document.querySelector('#modalBody #branchPick');
        if (bsel) {
          var norm = function (t) { return String(t || '').replace(/\s/g, ''); };
          var 후보 = [].filter.call(bsel.options, function (o) {
            return o.value && norm(o.textContent).indexOf(norm(x.호점명)) >= 0;
          });
          if (후보.length === 1) {
            bsel.value = 후보[0].value;
            bsel.dispatchEvent(new Event('change'));   // 호실 목록도 새로 채운다
          }
        }
      }

      input.value = v;
      채움.push('호실');
      syncRoomPick(v);   // 목록에 있는 이름이면 목록 쪽도 그 호실로 맞춘다
      return;
    }
    if (k === '특약') {                         // 특약은 비고칸으로
      var memo = document.querySelector('#modalBody [data-c="비고"]');
      if (memo && !memo.value.trim()) { memo.value = v; 채움.push('특약'); }
      return;
    }
    var el = document.querySelector('#modalBody [data-c="' + k + '"]');
    if (!el) return;
    if (el.tagName === 'SELECT') { el.value = v; 채움.push(k); return; }
    if (String(el.value).trim() !== '') return; // 이미 쓴 값은 덮어쓰지 않는다
    el.value = v;
    채움.push(k);
  });
  return 채움;
}

/** 퇴실 처리를 되돌린다 */
function restoreContract(contractId) {
  if (!confirm('입주중 상태로 되돌립니다. 진행할까요?')) return;
  api('restoreContract', { 계약id: contractId })
    .then(function () { toast('복원했습니다.'); loadAll(true); })
    .catch(function (e) { toast(e.message, true); });
}

/** 계약과 딸린 기록을 완전히 지운다 — 되돌릴 수 없다 */
function deleteContractForever(contractId) {
  var c = (S.db.계약 || []).filter(function (x) { return x.id === contractId; })[0];
  var 이름 = c ? c.업체명 : '이 계약';
  if (!confirm('「' + 이름 + '」 계약과 월세·전기·정산 기록을 전부 지웁니다.\n되돌릴 수 없습니다. 정말 지울까요?')) return;
  if (!confirm('한 번 더 확인합니다 — 정말 완전히 삭제할까요?')) return;
  api('deleteContractPermanently', { 계약id: contractId })
    .then(function () { toast('완전히 삭제했습니다.'); loadAll(true); })
    .catch(function (e) { toast(e.message, true); });
}

function settleModal(contractId) {
  var c = (S.db.계약 || []).filter(function (x) { return x.id === contractId; })[0];
  if (!c) return;
  var s = (S.db.퇴실정산 || []).filter(function (x) { return x.계약id === contractId; })[0] || {};
  var f = function (k, l, 기본) {
    var val = s.id ? (s[k] || 0) : (s[k] !== undefined ? s[k] : (기본 !== undefined ? 기본 : 0));
    return '<label class="fld"><span>' + l + '</span><input type="number" data-s="' + k + '" value="' + val + '"></label>';
  };

  // 아직 안 낸 월세·전기료는 미리 더해 둔다 — 손으로 세다 빠뜨리기 쉬운 자리다.
  // 처음 정산할 때만 채우고(이미 저장된 정산은 그때 확정한 값을 그대로 쓴다), 고칠 수 있다.
  // 아직 오지 않은 달까지 세면 안 된다 — 이번 달까지 청구된 것만 미납이다
  var 미납월세 = (S.db.월세 || []).filter(function (r) {
    return r.계약id === contractId && r.상태 !== '완료' && String(r.년월) <= YM;
  }).reduce(function (a, r) {
    return a + Math.max(0, (Number(r.청구액) || 0) - (Number(r.입금액) || 0));
  }, 0);
  var 미납전기 = (S.db.전기분기 || []).filter(function (x) {
    return x.계약id === contractId && x.상태 !== '완료';
  }).reduce(function (a, x) {
    return a + Math.max(0, (Number(x.청구액) || 0) - (Number(x.입금액) || 0));
  }, 0);

  openModal('계약 종료 정산 — ' + ctxOf(c).호실 + ' ' + (c.업체명 || ''),
    '<div class="fgrid">' +
    f('예치금', '예치금', c.예치금 || 0) +
    f('기타예치금', '기타 예치금', c.기타예치금 || 0) +
    f('미납월세', '미납 월세', 미납월세) +
    f('전기료', '미납 전기료(냉난방기)', 미납전기) +
    f('훼손차감', '호실 훼손 차감') +
    f('청소비', '청소비', c.퇴거청소비 || 0) +
    f('기타차감', '기타 차감') +
    '<label class="fld full"><span>기타 내용</span><input type="text" data-s="기타내용" value="' +
    esc(s.기타내용 || '') + '"></label></div>' +
    (s.id ? '' : '<p class="mini" style="margin-top:10px">예치금·기타예치금·청소비는 계약에서, ' +
      '미납 월세·전기료는 실제 미납 내역에서 자동으로 채웠습니다. 맞는지 보고 고쳐 주세요.</p>') +
    '<div class="kv" style="margin-top:14px;border-top:1px solid var(--border)"><span class="k">받은 돈</span>' +
    '<span class="v" id="stIn">—</span></div>' +
    '<div class="kv"><span class="k">차감 합계</span><span class="v" id="stCut">—</span></div>' +
    '<div class="kv"><span class="k">반환 금액</span>' +
    '<span class="v" id="stOut" style="font-size:17px;color:var(--point);font-weight:700">—</span></div>',
    [{ label: '취소', on: closeModal },
     { label: '저장', pri: true, on: function () {
        var o = { id: s.id || '', 계약id: contractId };
        document.querySelectorAll('#modalBody [data-s]').forEach(function (el) { o[el.dataset.s] = el.value; });
        api('saveSettlement', { 정산: o }).then(function (d) {
          closeModal(); toast('정산 저장 · 반환액 ' + won(d.반환액) + '원'); loadAll(true);
        }).catch(function (e) { toast(e.message, true); });
     } }]);

  var calc = function () {
    var out = $('#stOut');
    if (!out) return;   // 모달이 바뀐 뒤 남은 옛 리스너가 터지지 않게
    var v = {};
    document.querySelectorAll('#modalBody [data-s]').forEach(function (el) { v[el.dataset.s] = Number(el.value) || 0; });
    // 맡아 둔 돈(예치금 + 기타예치금)에서 차감을 뺀 것이 돌려줄 돈 — 서버 계산과 같은 식이다
    var 받은돈 = (v.예치금 || 0) + (v.기타예치금 || 0);
    var 차감 = v.미납월세 + v.훼손차감 + v.청소비 + v.전기료 + v.기타차감;
    $('#stIn').textContent = won(받은돈) + '원';
    $('#stCut').textContent = '− ' + won(차감) + '원';
    out.textContent = won(받은돈 - 차감) + '원';
    out.style.color = 받은돈 - 차감 < 0 ? 'var(--err)' : 'var(--point)';
  };
  $('#modalBody').addEventListener('input', calc);
  calc();
}

function orderModal() {
  var bOpts = branches().map(function (b) {
    return '<option value="' + esc(b.id) + '">' + esc(b.이름) + '</option>';
  }).join('');
  openModal('오더 작성',
    '<div class="fgrid">' +
    '<label class="fld"><span>호점</span><select data-o="호점id">' + bOpts + '</select></label>' +
    '<label class="fld"><span>담당자명</span><input type="text" data-o="담당자명"></label>' +
    '<label class="fld full"><span>담당자 연락처</span><input type="text" data-o="담당자연락처" placeholder="010-0000-0000"></label>' +
    '<label class="fld full"><span>오더 내용</span><textarea data-o="내용" placeholder="예) 2층 탕비실 정수기 필터 교체"></textarea></label>' +
    '</div>',
    [{ label: '저장만', on: function () { saveOrder(false); } },
     { label: '저장 후 알림 발송', pri: true, on: function () { saveOrder(true); } }]);

  function saveOrder(send) {
    var o = {};
    document.querySelectorAll('#modalBody [data-o]').forEach(function (el) { o[el.dataset.o] = el.value; });
    if (!o.내용) return toast('오더 내용을 입력해 주세요.', true);
    api('saveOrder', { 오더: o, 발송: send }).then(function () {
      closeModal(); toast(send ? '저장하고 알림을 보냈습니다.' : '저장했습니다.'); loadAll(true);
    }).catch(function (e) { toast(e.message, true); });
  }
}

function noticeModal(noticeId) {
  var n0 = noticeId
    ? (S.db.공지 || []).filter(function (x) { return String(x.id) === String(noticeId); })[0]
    : null;
  var 현재호점 = n0 ? String(n0.호점id || '') : '';
  var bOpts = '<option value=""' + (현재호점 === '' ? ' selected' : '') + '>전체 호점</option>' +
    branches().map(function (b) {
      return '<option value="' + esc(b.id) + '"' + (String(b.id) === 현재호점 ? ' selected' : '') + '>' +
        esc(b.이름) + '</option>';
    }).join('');
  var 게시중 = n0 && n0.발송여부 === 'Y';
  openModal(n0 ? '공지 수정' : '공지 작성',
    '<div class="fgrid">' +
    '<label class="fld full"><span>대상</span><select data-n="호점id">' + bOpts + '</select></label>' +
    '<label class="fld full"><span>제목</span><input type="text" data-n="제목" value="' +
      esc(n0 ? n0.제목 || '' : '') + '"></label>' +
    '<label class="fld full"><span>내용</span><textarea data-n="내용" style="min-height:120px">' +
      esc(n0 ? n0.내용 || '' : '') + '</textarea></label>' +
    '<label class="fld full"><span>게시</span><select data-n="발송여부">' +
    '<option value="Y"' + (게시중 ? ' selected' : '') + '>바로 게시</option>' +
    '<option value="N"' + (게시중 ? '' : ' selected') + '>임시 저장</option></select></label></div>' +
    '<p class="mini" style="margin-top:10px">«바로 게시»로 두어야 입주자 링크 화면에 나타납니다.</p>',
    [{ label: '취소', on: closeModal },
     { label: '저장', pri: true, on: function () {
        var n = {};
        document.querySelectorAll('#modalBody [data-n]').forEach(function (el) { n[el.dataset.n] = el.value; });
        if (!n.제목) return toast('제목을 입력해 주세요.', true);
        if (n0) n.id = n0.id;
        api('saveNotice', { 공지: n }).then(function () {
          closeModal();
          toast(n.발송여부 === 'Y' ? '저장했습니다. 입주자 화면에 게시됩니다.' : '임시 저장했습니다.');
          loadAll(true);
        }).catch(function (e) { toast(e.message, true); });
     } }]);
}

/**
 * 납부 상태 수동 수정 — 칸을 누르면 입력창(모달)을 연다.
 *
 * 예전엔 칸 자리에 드롭다운이 바로 열리는 방식이었는데, 일부 폰에서
 * change보다 blur가 먼저 와 고른 값이 저장 전에 사라지는 일이 실제로
 * 있었다(대표님이 두 번 겪었다). «저장» 버튼이 있는 입력창은 그런
 * 이벤트 순서를 안 타서 훨씬 안전하다 — 조금 느려도 확실한 쪽을 택했다.
 */
/**
 * 계약 기간 안인데 비어 있는 달의 월세 항목을 만든다 — «＋» 칸을 눌렀을 때.
 * 서버가 계약 기간 전체를 다시 훑으므로 여러 달이 빠져 있어도 한 번에 채워진다.
 */
function makeRentRows(계약id) {
  api('fixRentRows', { 계약id: 계약id }).then(function (res) {
    toast((res && res.추가 ? res.추가 : 0) + '개 달의 월세 항목을 만들었습니다.');
    loadAll(true);
  }).catch(function (e) { toast(e.message, true); });
}

function rentModal(rentId) {
  var r = (S.db.월세 || []).filter(function (x) { return x.id === rentId; })[0];
  if (!r) return;
  var c = (S.db.계약 || []).filter(function (x) { return x.id === r.계약id; })[0] || {};
  var 자동상태 = r.상태 === '완료' && Number(r.입금액) !== Number(r.청구액) ? '불일치' : r.상태;
  var 상태라벨 = { 완료: '납부완료', 부분: '부분납부', 미납: '미납', 불일치: '청구액과불일치' };
  var 상태옵션 = ['', '완료', '부분', '미납', '불일치'].map(function (v) {
    return '<option value="' + v + '"' + (v === '' ? ' selected' : '') + '>' +
      (v === '' ? '자동 (입금액 기준)' : 상태라벨[v]) + '</option>';
  }).join('');

  openModal(r.년월 + ' 월세 — ' + ctxOf(c).호실 + ' ' + (c.업체명 || ''),
    '<div class="fgrid">' +
    '<label class="fld"><span>청구액</span><input type="number" id="rtChg" value="' + (Number(r.청구액) || 0) + '"></label>' +
    '<label class="fld"><span>입금액</span><input type="number" id="rtAmt" value="' + (Number(r.입금액) || 0) + '"></label>' +
    '<label class="fld"><span>입금일</span><input type="date" id="rtDate" value="' + (fmtD(r.입금일) || fmtD(today)) + '"></label>' +
    '<label class="fld"><span>상태</span><select id="rtStatus">' + 상태옵션 + '</select></label>' +
    '<label class="fld full"><span>비고</span><input type="text" id="rtMemo" value="' + esc(r.비고 || '') + '"></label>' +
    '</div><p class="mini" style="margin-top:12px">보통은 입금액만 넣으면 됩니다 — 같으면 납부완료, 적으면 부분납부, 0이면 미납으로 자동 계산됩니다. ' +
    '청구액은 계약을 고치면 앞으로의 달은 자동으로 따라가지만, 이미 지난 달·입금된 달은 안전을 위해 자동으로 안 바뀝니다 — 필요하면 여기서 직접 고치세요. ' +
    '상태를 직접 고르면 그 값을 그대로 씁니다.</p>',
    [{ label: '취소', on: closeModal },
     { label: '저장', pri: true, on: function () {
        var 선택 = $('#rtStatus').value;
        api('setRent', {
          id: rentId, 청구액: $('#rtChg').value, 입금액: $('#rtAmt').value,
          입금일: $('#rtDate').value, 비고: $('#rtMemo').value,
          상태: 선택 === '불일치' ? '완료' : 선택
        }).then(function () {
          closeModal(); toast('저장했습니다.'); loadAll(true);
        }).catch(function (e) { toast(e.message, true); });
     } }]);

  // 상태를 «납부완료·미납»으로 직접 고르면 입금액도 그에 맞게 같이 채운다.
  // 안 그러면 상태만 완료로 바꾸고 입금액은 0인 채로 저장돼 버릴 수 있다.
  $('#rtStatus').addEventListener('change', function () {
    if (this.value === '완료') $('#rtAmt').value = Number($('#rtChg').value) || 0;
    else if (this.value === '미납') $('#rtAmt').value = 0;
  });
}

/* ── 엑셀 내려받기 ────────────────────────────── */

function downloadCsv(name, 버튼) {
  // 누른 버튼이 있으면 그 카드 안의 표를, 없으면 화면의 첫 표를 쓴다
  var table = (버튼 && 버튼.closest('.card') && 버튼.closest('.card').querySelector('table')) ||
    document.querySelector('#s-' + S.screen + ' table');
  if (!table) return toast('내려받을 표가 없습니다.', true);

  // 제목이 없는 열은 버튼 칸이므로 통째로 뺀다
  var heads = [].map.call(table.querySelectorAll('thead th'), function (th) {
    return (th.innerText || '').replace(/\s+/g, ' ').trim();
  });
  var keep = heads.map(function (h) { return h !== ''; });

  var 값 = function (td) {
    var inp = td.querySelector('input, select');
    if (inp) return inp.value || '';          // 검침값처럼 입력칸에 든 자료는 살린다
    var c = td.cloneNode(true);
    [].forEach.call(c.querySelectorAll('button'), function (b) { b.remove(); });
    return (c.innerText || '').replace(/\s+/g, ' ').trim();
  };

  var rows = [].map.call(table.querySelectorAll('tr'), function (tr) {
    var out = [];
    // 「— 공실 —」처럼 여러 칸을 합친 셀이 있으면 그만큼 빈 칸을 채워 열을 맞춘다
    [].forEach.call(tr.cells, function (td) {
      var span = td.colSpan || 1, v = 값(td);
      for (var k = 0; k < span; k++) out.push(k === 0 ? v : '');
    });
    while (out.length < heads.length) out.push('');
    return out.filter(function (_, i) { return keep[i] !== false; })
      .map(function (t) { return '"' + String(t).replace(/"/g, '""') + '"'; }).join(',');
  }).join('\r\n');
  var blob = new Blob(['﻿' + rows], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '라지오피스_' + name + '_' + fmtD(today) + '.csv';
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}

/* ═══════════════════════════════════════════════
   이벤트 배선
   ═══════════════════════════════════════════════ */

$('#loginForm').addEventListener('submit', function (e) {
  e.preventDefault();
  var btn = $('#lgBtn');
  btn.disabled = true; btn.textContent = '확인 중…';
  $('#lgErr').textContent = '';
  login($('#lgId').value.trim(), $('#lgPw').value)
    .catch(function (err) { $('#lgErr').textContent = err.message; })
    .then(function () { btn.disabled = false; btn.textContent = '로그인'; });
});

$('#nav').addEventListener('click', function (e) {
  var a = e.target.closest('a[data-s]'); if (a) go(a.dataset.s);
});
$('#tabbar').addEventListener('click', function (e) {
  var a = e.target.closest('a[data-s]'); if (a) go(a.dataset.s);
});
$('#moreTab').addEventListener('click', openSide);
$('#reloadBtn').addEventListener('click', function () {
  checkVersion(true);                 // 새 판이 나왔으면 여기서 다시 불러온다
  loadAll().then(function () { toast('새로 불러왔습니다.'); });
});
$('#logoutBtn').addEventListener('click', function () { if (confirm('로그아웃할까요?')) logout(); });

$('#branchSeg').addEventListener('click', function (e) {
  var b = e.target.closest('button'); if (!b) return;
  S.branch = b.dataset.b;
  document.querySelectorAll('#branchSeg button').forEach(function (x) { x.classList.toggle('on', x === b); });
  paintChrome();
  go(S.screen);
});

/* 화면 안 클릭은 한 곳에서 받는다 */
$('#content').addEventListener('click', function (e) {
  var t = e.target;
  var go_ = t.closest('[data-go]');       if (go_) return go(go_.dataset.go);
  var ec = t.closest('[data-editc]');     if (ec) return contractModal(ec.dataset.editc);
  var nc = t.closest('[data-newc]');      if (nc) return contractModal(null, nc.dataset.newc);
  var gb = t.closest('[data-gob]');       if (gb) {
    S.branch = gb.dataset.gob;
    document.querySelectorAll('#branchSeg button').forEach(function (x) {
      x.classList.toggle('on', x.dataset.b === S.branch);
    });
    return go('contract');
  }
  var rt = t.closest('[data-rent]');      if (rt) return rentModal(rt.dataset.rent);
  var mr = t.closest('[data-mkrent]');    if (mr) return makeRentRows(mr.dataset.mkrent);
  var st = t.closest('[data-settle]');    if (st) return settleModal(st.dataset.settle);
  // 어느 표를 받을지는 «버튼이 속한 카드»로 정한다. 화면의 첫 표를 집으면
  // 냉난방기처럼 표가 둘인 화면에서 엉뚱한 표(검침값)가 내려받아진다.
  var xl = t.closest('[data-xls]');       if (xl) return downloadCsv(xl.dataset.xls, xl);
  var rs = t.closest('[data-restore]');   if (rs) return restoreContract(rs.dataset.restore);
  var dc = t.closest('[data-delc]');      if (dc) return deleteContractForever(dc.dataset.delc);

  var mt = t.closest('[data-match]');
  if (mt) {
    // 같은 줄에 있는 선택상자를 DOM으로 찾는다 — id를 선택자에 끼워 넣으면 따옴표에 깨진다
    var sel = mt.closest('.mt').querySelector('[data-rentsel]');
    if (!sel || !sel.value) return toast('지정할 호실을 선택해 주세요.', true);
    return api('matchDeposit', { 입금id: mt.dataset.match, 월세id: sel.value })
      .then(function () { toast('매칭했습니다.'); loadAll(true); })
      .catch(function (e2) { toast(e2.message, true); });
  }
  var nr = t.closest('[data-notrent]');
  if (nr) return api('matchDeposit', { 입금id: nr.dataset.notrent, 월세아님: true })
    .then(function () { toast('월세 아님으로 처리했습니다.'); loadAll(true); })
    .catch(function (e2) { toast(e2.message, true); });

  var dd = t.closest('[data-deldep]');
  if (dd) {
    if (!confirm('이 입금 내역을 목록에서 지웁니다. 진행할까요?')) return;
    return api('deleteDeposit', { ids: [dd.dataset.deldep] })
      .then(function () { toast('지웠습니다.'); loadAll(true); })
      .catch(function (e2) { toast(e2.message, true); });
  }
  if (t.closest('#delNotRent')) {
    var 대상 = (S.db.입금 || []).filter(function (d) { return d.매칭상태 === '월세아님'; })
      .map(function (d) { return d.id; });
    if (!대상.length) return toast('지울 내역이 없습니다.', true);
    if (!confirm('「월세 아님」으로 처리한 ' + 대상.length + '건을 목록에서 지웁니다. 진행할까요?')) return;
    return api('deleteDeposit', { ids: 대상 })
      .then(function (d) { toast(d.지움 + '건 지웠습니다.'); loadAll(true); })
      .catch(function (e2) { toast(e2.message, true); });
  }

  var dof = t.closest('[data-deloutflow]');
  if (dof) {
    if (!confirm('이 출금 내역을 목록에서 지웁니다. 진행할까요?')) return;
    return api('deleteOutflow', { ids: [dof.dataset.deloutflow] })
      .then(function () { toast('지웠습니다.'); loadAll(true); })
      .catch(function (e2) { toast(e2.message, true); });
  }

  var vf = t.closest('[data-vf]');
  if (vf) {
    var vfp = vf.dataset.vf.split('|');
    return vatFilingModal(vfp[0], vfp[1]);
  }

  var pwm = t.closest('[data-pwmanual]');
  if (pwm) return powerQuarterManualModal(pwm.dataset.pwmanual);

  var so = t.closest('[data-sendorder]');
  if (so) {
    var o = (S.db.오더 || []).filter(function (x) { return x.id === so.dataset.sendorder; })[0];
    return api('saveOrder', { 오더: o, 발송: true })
      .then(function () { toast('알림을 보냈습니다.'); loadAll(true); })
      .catch(function (e2) { toast(e2.message, true); });
  }
  var doo = t.closest('[data-doneorder]');
  if (doo) return api('completeOrder', { id: doo.dataset.doneorder })
    .then(function () { toast('완료 처리했습니다.'); loadAll(true); })
    .catch(function (e2) { toast(e2.message, true); });

  var iss = t.closest('[data-issue]');
  if (iss) return api('issueTenantLink', { 계약id: iss.dataset.issue })
    .then(function () { toast('링크를 발급했습니다.'); loadAll(true); })
    .catch(function (e2) { toast(e2.message, true); });
  var rv = t.closest('[data-revoke]');
  if (rv) {
    if (!confirm('이 호실의 링크를 차단합니다. 기존 링크로는 더 이상 들어올 수 없습니다.')) return;
    return api('revokeTenantLink', { 계약id: rv.dataset.revoke })
      .then(function () { toast('차단했습니다.'); loadAll(true); })
      .catch(function (e2) { toast(e2.message, true); });
  }
  var cp = t.closest('[data-copylink]');
  if (cp) {
    var url = cp.dataset.copylink;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
      .then(function () { toast('링크를 복사했습니다.'); })
      .catch(function () { prompt('아래 링크를 복사해 문자로 보내세요', url); });
    return;
  }

  var eb = t.closest('[data-editb]');
  if (eb) return branchModal(eb.dataset.editb || null);
  var rm = t.closest('[data-rooms]');
  if (rm) return roomsModal(rm.dataset.rooms);

  if (t.closest('#newOrder')) return orderModal();
  if (t.closest('#newNotice')) return noticeModal();
  var en = t.closest('[data-editnotice]'); if (en) return noticeModal(en.dataset.editnotice);
  if (t.closest('#pwChange')) return passwordModal();

  if (t.closest('#saveSet')) {
    var v = {};
    document.querySelectorAll('[data-set]').forEach(function (el) { v[el.dataset.set] = el.value; });
    return api('saveSetting', { 값: v })
      .then(function () { toast('설정을 저장했습니다.'); loadAll(true); })
      .catch(function (e2) { toast(e2.message, true); });
  }

  if (t.closest('#pwSave')) return savePower();
  if (t.closest('#sendLate')) return sendLateSms();
  // 문자 버튼이 상태 칸(data-pq) **안에** 있으므로 버튼을 먼저 가려내야 한다.
  // 순서가 뒤집히면 「문자」를 눌렀는데 상태 입력창이 열린다.
  if (t.closest('#pwBillAll')) return powerBillPickModal();
  var pb = t.closest('[data-powerbill]'); if (pb) return powerBillModal(pb.dataset.powerbill);
  var pq = t.closest('[data-pq]');        if (pq) return powerQuarterModal(pq.dataset.pq);
});

/** 검침값 입력 표에서 바뀐 칸만 모아, 계약별로 한 번씩 저장한다 */
function savePower() {
  var byContract = {};
  document.querySelectorAll('#pwReadBody .pw-read').forEach(function (inp) {
    if (inp.value === '' && !inp.dataset.orig) return;   // 원래도 비었고 그대로면 건너뜀
    if (inp.value === (inp.dataset.orig || '')) return;   // 안 바뀐 칸은 안 보낸다
    var cid = inp.dataset.cid;
    (byContract[cid] = byContract[cid] || {})[inp.dataset.ym] = inp.value;
  });
  var ids = Object.keys(byContract);
  if (!ids.length) return toast('바뀐 검침값이 없습니다.', true);

  Promise.all(ids.map(function (cid) {
    return api('saveElectric', { 계약id: cid, 검침: byContract[cid] });
  })).then(function () {
    toast(ids.length + '개 계약의 검침값을 저장했습니다.'); loadAll(true);
  }).catch(function (e) { toast(e.message, true); });
}

/** 분기 정산 — 월세체크의 상태 수동 지정과 같은 방식 */
function powerQuarterModal(qid) {
  var x = (S.db.전기분기 || []).filter(function (r) { return r.id === qid; })[0];
  if (!x) return;
  var c = (S.db.계약 || []).filter(function (r) { return r.id === x.계약id; })[0] || {};
  var 상태라벨 = { 완료: '납부완료', 부분: '부분납부', 미납: '미납', 불일치: '청구액과불일치' };
  var 상태옵션 = ['', '완료', '부분', '미납', '불일치'].map(function (v) {
    return '<option value="' + v + '"' + (v === '' ? ' selected' : '') + '>' +
      (v === '' ? '자동 (입금액 기준)' : 상태라벨[v]) + '</option>';
  }).join('');

  openModal(x.년 + '년 ' + x.분기 + '분기 전기료 — ' + ctxOf(c).호실 + ' ' + (c.업체명 || ''),
    '<div class="fgrid">' +
    '<label class="fld"><span>청구액</span><input type="number" id="pqChg" value="' + (Number(x.청구액) || 0) + '"></label>' +
    '<label class="fld"><span>입금액</span><input type="number" id="pqAmt" value="' + (Number(x.입금액) || 0) + '"></label>' +
    '<label class="fld full"><span>상태</span><select id="pqStatus">' + 상태옵션 + '</select></label>' +
    '</div><p class="mini" style="margin-top:12px">입금액을 청구액과 같게 넣으면 납부완료, 적게 넣으면 부분납부, 0이면 미납으로 자동 계산됩니다. ' +
    '청구액은 검침값으로 자동 계산되지만, 입금이 찍힌 뒤에는 자동으로 안 바뀝니다 — 잘못된 값이면 여기서 직접 고치세요. ' +
    '상태를 직접 고르면 그 값을 그대로 씁니다.</p>',
    [{ label: '취소', on: closeModal },
     { label: '저장', pri: true, on: function () {
        var 선택 = $('#pqStatus').value;
        api('setElectricQuarter', {
          id: qid, 청구액: $('#pqChg').value, 입금액: $('#pqAmt').value,
          상태: 선택 === '불일치' ? '완료' : 선택
        }).then(function () { closeModal(); toast('저장했습니다.'); loadAll(true); })
          .catch(function (e) { toast(e.message, true); });
     } }]);

  $('#pqStatus').addEventListener('change', function () {
    if (this.value === '완료') $('#pqAmt').value = Number($('#pqChg').value) || 0;
    else if (this.value === '미납') $('#pqAmt').value = 0;
  });
}

/**
 * 계약기간 밖이라 자동계산이 안 되는 분기를, 사용량·청구액을 직접 넣어 만든다.
 * data-pwmanual="계약id|년|분기" 에서 바로 연다.
 */
function powerQuarterManualModal(key) {
  var parts = key.split('|'), 계약id = parts[0], 연 = Number(parts[1]), 분기 = Number(parts[2]);
  var c = (S.db.계약 || []).filter(function (r) { return r.id === 계약id; })[0] || {};
  var 단가 = Number((S.db.설정 || {}).전기단가 || 200);

  openModal(연 + '년 ' + 분기 + '분기 전기료 수기입력 — ' + ctxOf(c).호실 + ' ' + (c.업체명 || ''),
    '<p class="mini" style="margin-bottom:14px">계약기간 밖이라 검침값으로는 자동 계산이 안 되는 분기입니다. ' +
    '사용량과 청구액을 직접 넣어 주세요.</p>' +
    '<div class="fgrid">' +
    '<label class="fld"><span>사용량 (KW)</span><input type="number" step="0.1" id="pmUsage" value="0"></label>' +
    '<label class="fld"><span>청구액</span><input type="number" id="pmAmt" value="0"></label>' +
    '</div><p class="mini" style="margin-top:10px">단가 ' + won(단가) + '원/KW 기준이면 사용량 × 단가를 넣으시면 됩니다.</p>',
    [{ label: '취소', on: closeModal },
     { label: '저장', pri: true, on: function () {
        api('saveElectricQuarterManual', {
          계약id: 계약id, 년: 연, 분기: 분기,
          사용량: $('#pmUsage').value, 청구액: $('#pmAmt').value
        }).then(function () { closeModal(); toast('저장했습니다.'); loadAll(true); })
          .catch(function (e) { toast(e.message, true); });
     } }]);

  var 채우기 = function () {
    $('#pmAmt').value = Math.round((Number($('#pmUsage').value) || 0) * 단가);
  };
  $('#pmUsage').addEventListener('input', 채우기);
}

/**
 * 청구 문자 보내기 — 분기를 고르면 그 분기에 청구액이 있는 호실이 다 나온다.
 * 체크한 호실만 보내고, 문구는 호실마다 자동으로 만들어진다.
 * (한 건씩 문구를 고쳐 보내려면 표에서 그 줄의 «문자» 버튼을 쓴다)
 */
function powerBillPickModal() {
  var 연 = S.powerYear || today.getFullYear();
  var 분기 = Math.min(4, Math.max(1, Math.ceil((today.getMonth() + 1) / 3)));

  openModal('냉난방기 청구 문자',
    '<div class="fgrid">' +
      '<label class="fld"><span>연도</span><select id="pbYear">' +
      yearOptions().map(function (y) {
        return '<option value="' + y + '"' + (y === 연 ? ' selected' : '') + '>' + y + '년</option>';
      }).join('') + '</select></label>' +
      '<label class="fld"><span>분기</span><select id="pbQ">' +
      [1, 2, 3, 4].map(function (q) {
        return '<option value="' + q + '"' + (q === 분기 ? ' selected' : '') + '>' + q + '분기</option>';
      }).join('') + '</select></label>' +
    '</div><div id="pbList" style="margin-top:14px"></div>',
    [{ label: '취소', on: closeModal },
     { label: '선택한 곳에 발송', pri: true, on: function () { 보내기(); } }]);

  var 대상 = [];

  var 그리기 = function () {
    var y = Number($('#pbYear').value), q = Number($('#pbQ').value);
    대상 = activeContracts().map(function (c) {
      var x = quarterOf(c.id, y, q);
      return x && Number(x.청구액) > 0 ? { c: c, x: x } : null;
    }).filter(Boolean);

    $('#pbList').innerHTML = 대상.length
      ? '<div class="tbl-wrap"><table><thead><tr><th style="width:34px"></th><th>호실</th>' +
        '<th>업체명</th><th class="num">사용량</th><th class="num">청구액</th><th>발송</th></tr></thead><tbody>' +
        대상.map(function (o, i) {
          return '<tr><td><input type="checkbox" class="pb-ck" data-i="' + i + '" checked></td>' +
            '<td><b>' + esc(ctxOf(o.c).호실) + '</b></td><td>' + esc(o.c.업체명 || '') + '</td>' +
            '<td class="num">' + Number(o.x.사용량).toFixed(1) + ' <span class="mini">KW</span></td>' +
            '<td class="num"><b>' + won(o.x.청구액) + '</b></td>' +
            '<td class="sub">' + (o.x.문자발송일 ? shortD(o.x.문자발송일) + ' 보냄' : '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty">' + y + '년 ' + q + '분기에 청구할 내역이 없습니다.<br>' +
        '검침값을 먼저 넣어 주세요 — 분기 끝 달(' + (q * 3) + '월) 검침이 있어야 청구액이 계산됩니다.</div>';
  };

  var 보내기 = function () {
    var 고른 = [].filter.call(document.querySelectorAll('#pbList .pb-ck'), function (ck) { return ck.checked; })
      .map(function (ck) { return 대상[Number(ck.dataset.i)]; });
    if (!고른.length) return toast('보낼 호실을 골라 주세요.', true);
    if (!confirmSend(고른.length, '냉난방기 청구')) return;
    api('sendManual', {
      대상: 고른.map(function (o) {
        return { 계약id: o.c.id, 전기id: o.x.id, 유형: '전기료', 내용: powerBillText(o.x, o.c) };
      })
    }).then(function (d) { closeModal(); sentToast(d); loadAll(true); })
      .catch(function (e) { toast(e.message, true); });
  };

  $('#pbYear').addEventListener('change', 그리기);
  $('#pbQ').addEventListener('change', 그리기);
  그리기();
}

/** 분기 청구 문자 문구 — 한 건씩 보낼 때도, 한꺼번에 보낼 때도 같은 문구를 쓴다 */
function powerBillText(x, c) {
  if (x.문자내용) return x.문자내용;
  var t = ctxOf(c), s = S.db.설정 || {};
  var 끝월 = x.분기 * 3;
  var 시작월표시 = Number(x.분기) === 1 ? (x.년 - 1) + '.12' : x.년 + '.' + pad2(끝월 - 3);
  return '[라지오피스 ' + t.호점 + ']\n' + x.년 + '년 ' + x.분기 + '분기 냉난방기 사용료 안내드립니다.\n\n' +
    '· 호실: ' + t.호실 + ' (' + (c.업체명 || '') + ')\n' +
    '· 검침기간: ' + 시작월표시 + ' ~ ' + x.년 + '.' + pad2(끝월) + '\n' +
    '· 사용량: ' + x.사용량 + ' KW\n· 단가: ' + won(x.단가) + '원\n· 청구액: ' + won(x.청구액) + '원\n\n' +
    '입금계좌: ' + (s.입금계좌 || '') + '\n문의: ' + (s.문의번호 || '');
}

/** 분기 청구 문자 — 발송 전에 내용을 고칠 수 있다 */
function powerBillModal(qid) {
  var x = (S.db.전기분기 || []).filter(function (r) { return r.id === qid; })[0];
  if (!x) return;
  var c = (S.db.계약 || []).filter(function (r) { return r.id === x.계약id; })[0] || {};
  var t = ctxOf(c);
  var 기본문구 = powerBillText(x, c);

  openModal('청구 문자 — ' + x.년 + '년 ' + x.분기 + '분기 · ' + t.호실 + ' ' + (c.업체명 || ''),
    '<label class="fld full"><span>문자 내용 (고칠 수 있습니다)</span>' +
    '<textarea id="pbMsg" style="min-height:220px">' + esc(기본문구) + '</textarea></label>',
    [{ label: '취소', on: closeModal },
     { label: '발송', pri: true, on: function () {
        var 내용 = $('#pbMsg').value.trim();
        if (!내용) return toast('문자 내용을 입력해 주세요.', true);
        if (!confirmSend(1, '전기료 안내')) return;
        api('sendManual', { 대상: [{ 계약id: c.id, 전기id: qid, 유형: '전기료', 내용: 내용 }] })
          .then(function (d) { closeModal(); sentToast(d); loadAll(true); })
          .catch(function (e) { toast(e.message, true); });
     } }]);
}

/**
 * 문자를 보내기 전에 한 번 더 확인받는다.
 *
 * 두 가지를 분명히 알려 준다.
 *  · 지금이 «시험» 상태인지 — 시험 상태면 기록만 남고 임차인에게는 안 간다.
 *  · 밤에 누르는 건 아닌지 — 수동 발송은 야간 차단을 타지 않아서 바로 나간다.
 */
function confirmSend(건수, 무엇) {
  var 실제 = String((S.db.설정 || {}).문자발송사용 || '').trim().toUpperCase() === 'Y';
  var 시각 = new Date().getHours();
  var s = S.db.설정 || {};
  var 밤 = 시각 >= Number(s.발송금지시작시 || 21) || 시각 < Number(s.발송금지종료시 || 8);

  var 말 = 건수 + '건에 ' + 무엇 + ' 문자를 보냅니다.\n\n';
  말 += 실제 ? '임차인 휴대폰으로 실제 발송됩니다.\n'
             : '지금은 «실제 문자 발송»이 꺼져 있어(설정 → N)\n임차인에게는 가지 않고 기록만 남습니다.\n';
  if (실제 && 밤) 말 += '\n지금은 ' + 시각 + '시입니다. 자동 발송이라면 쉬는 시간이지만,\n직접 누르신 것은 지금 바로 나갑니다.\n';
  return confirm(말 + '\n진행할까요?');
}

/** 발송 결과를 사실대로 알린다 — 시험 상태에서 "보냈습니다"는 오해를 부른다 */
function sentToast(d) {
  if (d.실제발송 === false) {
    toast(d.보냄 + '건 기록했습니다 (실제 발송은 꺼져 있음)');
  } else {
    toast(d.보냄 + '건 발송했습니다.');
  }
}

function sendLateSms() {
  var s = S.db.설정 || {};
  var 대상 = activeContracts().map(function (c) {
    var r = oldestDue(c.id);   // 달이 바뀌어도 밀린 달부터
    if (!r) return null;
    var 월 = String(r.년월);
    return { 계약id: c.id, 유형: r.상태 === '부분' ? '부분납부' : '미납',
      값: { 년: 월.slice(0, 4), 월: String(Number(월.slice(5, 7))),
            청구액: won(r.청구액), 입금액: won(r.입금액),
            부족액: won((Number(r.청구액) || 0) - (Number(r.입금액) || 0)),
            마감일: 월 + '-' + pad2(Number(s.월세마감일 || 1)) } };
  }).filter(Boolean);
  if (!대상.length) return toast('미납 건이 없습니다.', true);
  if (!confirmSend(대상.length, '미납 안내')) return;
  api('sendManual', { 대상: 대상 })
    .then(function (d) { sentToast(d); loadAll(true); })
    .catch(function (e) { toast(e.message, true); });
}

/* ── 호점 · 호실 ─────────────────────────────── */

function branchModal(id) {
  var b = id ? branches().filter(function (x) { return x.id === id; })[0] : null;
  b = b || { 사용여부: 'Y', 순서: branches().length + 1 };
  var f = function (k, label, type) {
    return '<label class="fld"><span>' + label + '</span><input type="' + (type || 'text') +
      '" data-b="' + k + '" value="' + esc(b[k] == null ? '' : b[k]) + '"></label>';
  };
  var rooms = id ? (S.db.호실 || []).filter(function (r) { return r.호점id === id; }) : [];

  openModal(id ? '호점 수정' : '호점 추가',
    '<div class="fgrid">' +
      f('이름', '호점 이름') + f('순서', '표시 순서', 'number') +
      '<label class="fld full"><span>주소</span><input type="text" data-b="주소" value="' +
        esc(b.주소 || '') + '"></label>' +
      f('담당자명', '매장 담당자 (여사님)') + f('담당자연락처', '담당자 연락처') +
      '<label class="fld"><span>사용 여부</span><select data-b="사용여부">' +
        '<option value="Y"' + (b.사용여부 !== 'N' ? ' selected' : '') + '>사용중</option>' +
        '<option value="N"' + (b.사용여부 === 'N' ? ' selected' : '') + '>미사용(숨김)</option>' +
      '</select></label>' +
    '</div>' +
    (id ? '<p class="mini" style="margin-top:14px">호실 ' + rooms.length + '개가 등록돼 있습니다.</p>' : ''),
    [
      (id && !rooms.length) ? { label: '호점 삭제', on: function () {
        if (!confirm('이 호점을 삭제합니다. 진행할까요?')) return;
        api('deleteBranch', { id: id }).then(function () {
          closeModal(); toast('삭제했습니다.'); loadAll(true);
        }).catch(function (e) { toast(e.message, true); });
      } } : null,
      { label: '취소', on: closeModal },
      { label: '저장', pri: true, on: function () {
        var o = { id: id || '' };
        document.querySelectorAll('#modalBody [data-b]').forEach(function (el) { o[el.dataset.b] = el.value; });
        api('saveBranch', { 호점: o }).then(function (d) {
          closeModal(); toast('저장했습니다.');
          loadAll(true).then(function () { if (!id) roomsModal(d.id); });
        }).catch(function (e) { toast(e.message, true); });
      } }
    ].filter(Boolean));
}

function roomsModal(branchId) {
  var b = branches().filter(function (x) { return x.id === branchId; })[0];
  if (!b) return;
  var list = (S.db.호실 || []).filter(function (r) { return r.호점id === branchId; })
    .sort(function (x, y) { return (x.순서 || 0) - (y.순서 || 0); });

  var rowsHtml = list.map(function (r) {
    var c = contractOfRoom(r.id);
    return '<tr><td><b>' + esc(r.호실명) + '</b></td>' +
      '<td><span class="badge b-gray">' + esc(r.유형 || '상주') + '</span></td>' +
      '<td class="sub">' + (c ? esc(c.업체명) + ' 입주중' : '공실') + '</td>' +
      '<td style="text-align:right">' + (c ? '<span class="mini">삭제 불가</span>' :
        '<button class="btn sm" data-delroom="' + esc(r.id) + '">삭제</button>') + '</td></tr>';
  }).join('') || '<tr><td colspan="4" class="empty">등록된 호실이 없습니다.</td></tr>';

  openModal(b.이름 + ' — 호실 관리',
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><b>호실 한 번에 만들기</b></div>' +
      '<div style="padding:14px 16px">' +
      '<div class="fgrid">' +
        '<label class="fld"><span>시작 번호</span><input type="number" id="rmFrom" value="1" min="0"></label>' +
        '<label class="fld"><span>끝 번호</span><input type="number" id="rmTo" value="13" min="0"></label>' +
        '<label class="fld"><span>유형</span><select id="rmType">' +
          '<option>상주</option><option>전용석</option><option>비상주</option></select></label>' +
        '<label class="fld"><span>이름 형식</span><input type="text" id="rmSuf" value="호실"></label>' +
      '</div>' +
      '<p class="mini" id="rmPreview" style="margin:10px 0 12px"></p>' +
      '<button class="btn pri sm" id="rmMake">만들기</button>' +
      '</div></div>' +
    '<div class="card"><div class="card-h"><b>호실 목록</b><span class="sp">' + list.length + '개</span>' +
      '<button class="btn sm" style="margin-left:auto" id="rmOne">하나만 추가</button></div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>호실</th><th>유형</th><th>상태</th><th></th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table></div></div>',
    [{ label: '닫기', on: closeModal }]);

  var preview = function () {
    if (!$('#rmFrom')) return;   // 모달이 바뀐 뒤 남은 옛 리스너 방어
    var f = Number($('#rmFrom').value) || 0, t = Number($('#rmTo').value) || 0;
    var suf = $('#rmSuf').value;
    $('#rmPreview').textContent = t < f ? '끝 번호가 시작보다 작습니다.'
      : '예) ' + f + suf + ', ' + (f + 1) + suf + ' … ' + t + suf + ' — 모두 ' + (t - f + 1) + '개';
  };
  $('#modalBody').addEventListener('input', function (e) {
    if (e.target.matches('#rmFrom,#rmTo,#rmSuf')) preview();
  });
  preview();

  $('#rmMake').addEventListener('click', function () {
    var btn = this; btn.disabled = true;
    api('addRooms', { 호점id: branchId, 시작: $('#rmFrom').value, 끝: $('#rmTo').value,
      유형: $('#rmType').value, 접미: $('#rmSuf').value })
      .then(function (d) {
        toast(d.만듦 + '개 생성' + (d.건너뜀 ? ' · 중복 ' + d.건너뜀 + '개 건너뜀' : ''));
        loadAll(true).then(function () { roomsModal(branchId); });
      })
      .catch(function (e) { toast(e.message, true); btn.disabled = false; });
  });

  $('#rmOne').addEventListener('click', function () {
    var name = prompt('호실 이름을 입력하세요 (예: 전용석1)');
    if (!name) return;
    api('saveRoom', { 호실: { 호점id: branchId, 호실명: name, 유형: '상주' } })
      .then(function () { toast('추가했습니다.'); loadAll(true).then(function () { roomsModal(branchId); }); })
      .catch(function (e) { toast(e.message, true); });
  });
}

function passwordModal() {
  openModal('비밀번호 변경',
    '<div class="fgrid"><label class="fld full"><span>현재 비밀번호</span><input type="password" id="pwOld"></label>' +
    '<label class="fld full"><span>새 비밀번호 (8자 이상)</span><input type="password" id="pwNew"></label></div>',
    [{ label: '취소', on: closeModal },
     { label: '변경', pri: true, on: function () {
        api('changePassword', { old: $('#pwOld').value, next: $('#pwNew').value })
          .then(function () { closeModal(); toast('변경했습니다.'); })
          .catch(function (e) { toast(e.message, true); });
     } }]);
}

/* ── 사이드바 · 테마 · 모달 ───────────────────── */

function openSide() { $('#side').classList.add('open'); $('#scrim').classList.add('on'); }
function closeSide() { $('#side').classList.remove('open'); $('#scrim').classList.remove('on'); }
$('#burger').addEventListener('click', openSide);
$('#scrim').addEventListener('click', closeSide);
/* 모달 안에서 벌어지는 클릭 (모달은 #content 밖이라 따로 받는다) */
$('#modalBody').addEventListener('click', function (e) {
  var dr = e.target.closest('[data-delroom]');
  if (dr) {
    if (!confirm('이 호실을 삭제할까요?')) return;
    var branchId = (S.db.호실 || []).filter(function (r) { return r.id === dr.dataset.delroom; })[0];
    branchId = branchId ? branchId.호점id : null;
    api('deleteRoom', { id: dr.dataset.delroom })
      .then(function () {
        toast('삭제했습니다.');
        loadAll(true).then(function () { if (branchId) roomsModal(branchId); });
      })
      .catch(function (e2) { toast(e2.message, true); });
  }
});

$('#modalX').addEventListener('click', closeModal);
$('#modal').addEventListener('click', function (e) { if (e.target === this) closeModal(); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

function toggleTheme() {
  var r = document.documentElement;
  r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('lo_theme', r.dataset.theme); } catch (e) {}
}
$('#themeBtn').addEventListener('click', toggleTheme);
$('#themeBtn2').addEventListener('click', toggleTheme);

/* ── 시작 ─────────────────────────────────────── */

(function start() {
  try {
    var th = localStorage.getItem('lo_theme');
    if (th) document.documentElement.dataset.theme = th;
  } catch (e) {}

  if (location.hash && TITLES[location.hash.slice(1)]) S.screen = location.hash.slice(1);

  if (/여기에_배포주소/.test(CONFIG.API_URL)) {
    $('#lgErr').textContent = 'config.js의 API_URL을 아직 넣지 않았습니다.';
    return;
  }
  var saved = null;
  try { saved = localStorage.getItem('lo_token'); } catch (e) {}
  if (!saved) return;
  S.token = saved;
  $('#gate').classList.add('hide');
  $('#app').style.display = '';
  loadAll();
})();
