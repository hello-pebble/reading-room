// 친구 목록 (결정 #107) · 서버 연결 모드(?api=)에서만 쓴다. 체험판에는 [친구] 버튼이 없다.
// 친구 요청 → 상대 수락 → 친구. 사람은 공개 번호(publicId)로 가리킨다. 접속 상태는 보이지 않는다(#66).
// 목록은 로그인 직후·창을 열 때·화면으로 돌아올 때·요청/수락/거절/취소/삭제 뒤에 다시 받는다(열린 창 폴링 없음).
// 받은 요청이 있으면 [친구] 버튼·받은 요청 탭·창문 가구에 노란 별만 단다(숫자·빨간 점 없음).
const FR = { list: null, received: [], sent: [], err: false, p: null, busy: false };

function frReset() {
  FR.list = null;
  FR.received = [];
  FR.sent = [];
  FR.err = false;
}
const frHasNew = () => API.enabled && FR.received.length > 0;
// 그 사람과 나의 관계 (친구 창 밖의 [친구 요청] 버튼이 쓴다, 결정 #113)
const frRelation = (pid) =>
  (FR.list || []).some((p) => p.publicId === pid) ? 'FRIEND' : FR.sent.some((p) => p.publicId === pid) ? 'SENT' : FR.received.some((p) => p.publicId === pid) ? 'RECEIVED' : 'NONE';
// 광장의 [친구 찾기]: 친구 추가 탭을 열고 찾는 칸에 커서를 둔다 (결정 #115)
function frOpenSearch() {
  openFriends('add');
  const i = document.getElementById('frPid');
  if (i) i.focus();
}
// 광장 이름을 눌렀을 때: 친구 창의 친구 추가 탭에 그 사람 카드를 띄운다(번호 없이 찾기와 같은 카드)
async function frOpenPerson(pid) {
  if (!API.enabled || !pid) return;
  openFriends('add');
  try {
    const found = await API.get('/friends/lookup?publicId=' + encodeURIComponent(pid));
    if (panelOpen === 'friends') {
      panelView.found = found;
      renderPanel();
    }
  } catch (e) {
    toast(e.message);
  }
}
// 찾은 사람의 집으로 바로 가기(친구가 아니어도 들어갈 수 있다, 결정 #114·#115)
// 아이콘만 있는 버튼: 이름은 aria-label·title에 (결정 #137)
const frIconButton = (attrs, name, path) =>
  `<button ${attrs} aria-label="${name}" title="${name}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg></button>`;
const frVisitButton = (pid, cls = 'ibtn') =>
  frIconButton(`class="${cls}" data-act="frVisit" data-pid="${esc(pid)}"`, '집 방문', 'M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6');
// 친구 창 밖에서 쓰는 [친구 요청] 자리: 관계에 맞는 버튼이나 문구
function frAskButton(pid, label) {
  if (!API.enabled || !pid || (S.user && pid === S.user.publicId)) return '';
  const r = frRelation(pid);
  if (r === 'FRIEND') return '<span class="muted">친구</span>';
  if (r === 'SENT') return '<span class="muted">요청 보냄</span>';
  if (r === 'RECEIVED') return `<button data-act="frAccept" data-pid="${esc(pid)}">요청 수락</button>`;
  return `<button data-act="frAsk" data-pid="${esc(pid)}">${label || '친구 요청'}</button>`;
}
const frStar = () => (frHasNew() ? ' <span class="vstar" aria-label="새 친구 요청">✦</span>' : '');

// 서버의 친구·받은 요청·보낸 요청을 한 번에 받는다. 실패하면 err(0명으로 보이지 않게 한다)
function loadFriends() {
  if (!API.enabled || !API.token) return Promise.resolve();
  if (FR.p) return FR.p;
  FR.p = API.get('/friends')
    .then(
      (r) => {
        FR.list = r.friends || [];
        FR.received = r.received || [];
        FR.sent = r.sent || [];
        FR.err = false;
      },
      () => {
        FR.err = true;
      },
    )
    .finally(() => {
      FR.p = null;
      render();
      if (panelOpen === 'friends' || panelOpen === 'neighborShelf') {
        const typing = document.activeElement && document.activeElement.id; // 다시 그려도 입력하던 칸에 커서를 둔다
        renderPanel(); // 이웃집의 [친구 요청]도 관계를 다시 그린다
        const el = typing && document.getElementById(typing);
        if (el && el.tagName === 'INPUT') el.focus();
      }
      if (typeof renderCampModal === 'function') renderCampModal(); // 모닥불 참여자 명단의 [친구 요청]
    });
  return FR.p;
}

function openFriends(tab) {
  if (!API.enabled) return;
  panelOpen = 'friends';
  panelView = { tab: tab || 'list' };
  renderPanel();
  backdrop.classList.add('open');
  focusPanel();
  loadFriends();
}

// 아바타 색 점 (색이 아니면 기본색)
const frDot = (p) => {
  const c = p && p.avatar && /^#[0-9a-fA-F]{6}$/.test(p.avatar.color || '') ? p.avatar.color : '#f6f3ff';
  return `<i class="frdot" style="background:${c}"></i>`;
};
// 사주방 결과가 있는 사람은 아래에 한 줄이 붙는다 (saju-room.js의 sajuBadge)
const frRow = (p, right) =>
  `<div class="frrow">${frDot(p)}<b class="grow">${esc(p.nickname)}</b>${right}${sajuBadge(p)}</div>`;
// 친구 독서 궁합: 사주방 이벤트 기간에만
const frMatchButton = (pid) => (sajuOpen() ? `<button data-act="frMatch" data-pid="${esc(pid)}">궁합</button>` : '');

// 최근 광장·모닥불에서 만난 사람(나·이미 친구·요청 중인 사람·나간 참여자 제외)
function frRecent() {
  const known = new Set([
    S.user && S.user.publicId,
    ...(FR.list || []).map((p) => p.publicId),
    ...FR.received.map((p) => p.publicId),
    ...FR.sent.map((p) => p.publicId),
    panelView.found && panelView.found.publicId, // 위 카드·찾은 목록에 이미 보인 사람은 다시 나열하지 않는다
    ...(panelView.results || []).map((p) => p.publicId),
  ]);
  const seen = new Map();
  const add = (pid, name, ts) => {
    if (pid && name && !known.has(pid) && !seen.has(pid)) seen.set(pid, { name, ts });
  };
  for (const m of S.plaza.slice().reverse()) add(m.publicId, m.who, m.ts); // 광장 말은 마지막으로 본 때를 안다
  for (const n of S.news) for (const p of n.parts || []) add(p.publicId, p.nickname);
  const list = [...seen].slice(0, 10).map(([publicId, v]) => ({ publicId, nickname: v.name, ts: v.ts }));
  // 같은 닉네임이 둘 이상이면 공개 번호 끝 4자리로 구분한다
  const dup = new Set(list.map((p) => p.nickname).filter((x, i, a) => a.indexOf(x) !== i));
  return list.map((p) => ({ ...p, tag: dup.has(p.nickname) ? '#' + String(p.publicId).slice(-4) : '' }));
}

function friendsPanel() {
  if (panelView.match) return sajuMatchHtml();
  const tab = panelView.tab || 'list';
  const tabs = [
    ['list', '친구'],
    ['received', '받은 요청' + frStar()],
    ['sent', '보낸 요청'],
    ['add', '친구 추가'],
  ];
  let body = '';
  if (FR.err && FR.list === null)
    body = `<p>친구 목록을 불러오지 못했어요.</p><button data-act="frRetry" style="width:100%">다시 시도</button>`;
  else if (FR.list === null && tab !== 'add') body = '<p class="muted">친구 목록을 불러오는 중이에요…</p>';
  else if (tab === 'list') body = frListHtml();
  else if (tab === 'received')
    body = FR.received.length
      ? FR.received
          .map((p) =>
            frRow(
              p,
              `<button class="primary" data-act="frAccept" data-pid="${esc(p.publicId)}">수락</button><button data-act="frReject" data-pid="${esc(p.publicId)}">거절</button>`,
            ),
          )
          .join('') + '<p class="muted">거절해도 상대에게 알리지 않아요.</p>'
      : '<p class="muted">받은 친구 요청이 없어요.</p>';
  else if (tab === 'sent')
    body = FR.sent.length
      ? FR.sent
          .map((p) =>
            frRow(p, `<span class="muted">요청 보냄</span><button data-act="frCancel" data-pid="${esc(p.publicId)}">취소</button>`),
          )
          .join('') + '<p class="muted">상대가 수락하면 친구 목록에 나타나요.</p>'
      : '<p class="muted">보낸 요청이 없어요.</p>';
  else body = frAddHtml();
  if (FR.err && FR.list !== null) body = '<p class="muted">친구 목록을 새로 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>' + body;
  if (frShown(tab).some((p) => sajuBadge(p))) body = SAJU_NOTE + body;
  return (
    head('친구') +
    `<div class="tabs">${tabs.map(([k, l]) => `<button data-act="frTab" data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>` +
    body
  );
}
// 지금 탭에 줄로 보이는 사람 (운세 결과가 보이면 안내를 붙이는 데 쓴다). 최근 만난 사람 줄에는 결과가 없다
function frShown(tab) {
  if (FR.list === null && (FR.err || tab !== 'add')) return [];
  if (tab === 'list') return panelView.del && FR.list.some((p) => p.publicId === panelView.del) ? [] : FR.list;
  if (tab === 'received') return FR.received;
  if (tab === 'sent') return FR.sent;
  return [...(panelView.results || []), panelView.found];
}
function frListHtml() {
  const del = panelView.del && FR.list.find((p) => p.publicId === panelView.del);
  if (del)
    return `<div class="card"><b>${esc(del.nickname)}님을 친구 목록에서 삭제할까요?</b><p>서로의 집 방문과 새 책 추천이 중단돼요.</p><div class="row"><button class="primary" data-act="frDelete" data-pid="${esc(del.publicId)}">삭제</button><button data-act="frDelCancel">취소</button></div></div>`;
  if (!FR.list.length)
    return '<p>아직 등록한 친구가 없어요. 함께 읽는 사람에게 친구 요청을 보내 보세요.</p><button class="primary" data-act="frTab" data-tab="add" style="width:100%">친구 추가</button>';
  return (
    FR.list
      .map((p) =>
        frRow(
          p,
          frMatchButton(p.publicId) +
            frVisitButton(p.publicId, 'ibtn primary') +
            frIconButton(`class="ibtn" data-act="frDelAsk" data-pid="${esc(p.publicId)}"`, '친구 삭제', 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3'),
        ),
      )
      .join('') + '<p class="muted">마을의 집에는 먼저 친구가 된 8명이 살아요. 모든 친구는 여기서 집 모양 버튼으로 갈 수 있어요.</p>'
  );
}
function frAddHtml() {
  const f = panelView.found;
  const recent = FR.list === null ? [] : frRecent();
  return (
    `<label>내 친구 번호</label><div class="row"><input id="frMine" readonly value="${esc((S.user && (S.user.friendCode || S.user.publicId)) || '')}" aria-label="내 친구 번호"><button data-act="frCopy">복사</button></div>` +
    '<p class="muted">이 번호를 친구에게 알려 주세요. 번호로는 로그인할 수 없어요.</p>' +
    `<label for="frPid">친구 번호 또는 닉네임</label><div class="row"><input id="frPid" autocomplete="off" spellcheck="false" placeholder="6자리 번호 또는 닉네임" maxlength="40" value="${esc(panelView.q || '')}"><button data-act="frFind">찾기</button></div>` +
    '<p class="muted">친구가 알려 준 6자리 번호나 닉네임으로 찾아요. 닉네임을 바꿔도 친구는 그대로예요. 계정 복구 코드는 입력하지 마세요.</p>' +
    (panelView.err ? `<p class="err" role="alert">${esc(panelView.err)}</p>` : '') +
    (panelView.results
      ? panelView.results.length
        ? '<div id="frResults">' + panelView.results.map((p) => frRow(p, frMatchButton(p.publicId) + frVisitButton(p.publicId) + frAskButton(p.publicId))).join('') + '</div>'
        : '<p class="muted">그 닉네임의 이웃을 찾지 못했어요.</p>'
      : '') +
    (f
      ? `<div class="card" id="frFound">${frRow(f, frMatchButton(f.publicId) + frVisitButton(f.publicId))}${
          f.relation === 'NONE'
            ? `<button class="primary" data-act="frAsk" data-pid="${esc(f.publicId)}" style="width:100%">친구 요청 보내기</button>`
            : `<p class="muted">${{ FRIEND: '이미 친구예요.', SENT: '요청을 보냈어요. 상대가 수락하면 친구가 돼요.', RECEIVED: '이 사람이 먼저 요청을 보냈어요. 받은 요청에서 수락해 주세요.' }[f.relation] || ''}</p>`
        }</div>`
      : '') +
    (recent.length
      ? '<label>최근 광장·모닥불에서 만난 사람</label>' +
        recent
          .map((p) => ({ ...p, nickname: p.nickname + (p.tag ? ' ' + p.tag : '') + (p.ts ? ' · ' + mmdd(p.ts) + ' ' + fmtClock(p.ts) : '') }))
          .map((p) => frRow(p,`<button data-act="frAsk" data-pid="${esc(p.publicId)}">친구 요청</button>`)).join('')
      : '')
  );
}

async function frFind() {
  const inp = document.getElementById('frPid'),
    q = inp ? inp.value.trim() : '';
  panelView.q = q;
  panelView.found = null;
  panelView.results = null;
  panelView.err = '';
  if (!q) {
    panelView.err = '친구 번호를 적어 주세요';
    return renderPanel();
  }
  try {
    // 6자리 영문·숫자면 친구 번호(결정 #113, 닉네임은 5자까지라 겹치지 않는다), 공개 번호 모양이면 그 번호, 나머지는 닉네임으로 찾는다(결정 #115)
    if (/^[A-Za-z0-9]{6}$/.test(q)) panelView.found = await API.get('/friends/lookup?code=' + encodeURIComponent(q));
    else if (/^[0-9a-f-]{36}$/i.test(q)) panelView.found = await API.get('/friends/lookup?publicId=' + encodeURIComponent(q));
    else panelView.results = await API.get('/friends/search?nickname=' + encodeURIComponent(q));
  } catch (e) {
    panelView.err = e.message;
  }
  if (panelOpen === 'friends') renderPanel();
}
// 요청·수락·거절·취소·삭제: 서버가 받아들인 뒤 목록을 다시 받는다. 이미 처리된 요청(404)도 목록을 새로 받는다
async function frDo(fn, ok) {
  if (FR.busy) return;
  FR.busy = true;
  try {
    await fn();
    toast(ok); // 집 주인은 다음 마을 입장 때 새 목록으로 정한다 (village.js의 enterVillage)
  } catch (e) {
    toast(e.message);
  } finally {
    FR.busy = false;
    await loadFriends();
  }
}
function frCopy() {
  const pid = (S.user && (S.user.friendCode || S.user.publicId)) || '';
  const manual = () => {
    const i = document.getElementById('frMine');
    if (i) i.select();
    toast('번호를 길게 눌러 복사해 주세요');
  };
  if (navigator.clipboard && navigator.clipboard.writeText)
    navigator.clipboard.writeText(pid).then(() => toast('내 친구 번호를 복사했어요'), manual);
  else manual();
}

function friendAction(act, b) {
  if (act === 'friends') {
    openFriends(frHasNew() ? 'received' : 'list');
    return true;
  }
  if (!act.startsWith('fr')) return false;
  const pid = b.dataset.pid,
    enc = encodeURIComponent(pid || '');
  if (act === 'frTab') {
    panelView = { tab: b.dataset.tab };
    renderPanel();
  } else if (act === 'frRetry') loadFriends();
  else if (act === 'frCopy') frCopy();
  else if (act === 'frMatch') openSajuMatch(pid);
  else if (act === 'frMatchBack') {
    const from = panelView.match && panelView.match.pid;
    delete panelView.match;
    renderPanel();
    sajuRefocus({ act: 'frMatch', pid: from });
  }
  else if (act === 'frFind') frFind();
  else if (act === 'frAsk')
    frDo(async () => {
      await API.post('/friends/requests', { publicId: pid });
      if (panelView.found && panelView.found.publicId === pid) panelView.found.relation = 'SENT';
    }, '친구 요청을 보냈어요');
  else if (act === 'frAccept')
    frDo(() => API.post('/friends/requests/' + enc + '/accept'), '친구가 되었어요');
  else if (act === 'frReject') frDo(() => API.post('/friends/requests/' + enc + '/reject'), '요청을 거절했어요');
  else if (act === 'frCancel') frDo(() => API.del('/friends/requests/' + enc), '요청을 취소했어요');
  else if (act === 'frDelAsk') {
    panelView.del = pid;
    renderPanel();
  } else if (act === 'frDelCancel') {
    panelView.del = null;
    renderPanel();
  } else if (act === 'frDelete') {
    panelView.del = null;
    frDo(async () => {
      await API.del('/friends/' + enc);
      markHouseGone(pid); // 지금 마을의 그 집은 바로 방문할 수 없다 (neighbor-server.js)
    }, '친구 목록에서 삭제했어요');
  } else if (act === 'frVisit') visitFriend(pid);
  else return false;
  return true;
}
function friendsButtonHtml() {
  return API.enabled ? `<button data-act="friends" style="width:100%;margin-top:10px">친구${frStar()}</button>` : '';
}
function bindFriendEvents() {
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'frPid' && !e.isComposing) frFind();
  });
  document.addEventListener('visibilitychange', () => {
    if (API.enabled && document.visibilityState === 'visible') loadFriends();
  });
}
