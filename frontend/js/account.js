// 계정 · 서버 연결 모드(?api=)의 시작·닉네임 창과 시작 순서 (서버 연결 1단계). ?api가 없으면 아무것도 하지 않는다.
// 기본은 게스트로 시작이다(결정 #84): 가입 없이 기기가 만든 무작위 키로 서버(POST /auth/guest)에 들어가고, 같은 기기는 같은 계정이다.
// 주소 끝에 &dev=1을 붙이면 예전처럼 이름으로 로그인하는 개발용 로그인(서버의 dev 프로파일 POST /dev/login)과 로그아웃을 쓴다.
const ACCT = { err: '', busy: false, locked: false, label: '', nick: '', view: null, rec: null, recAsk: false, confirm: false, xin: '', bk: null };
const DEV_LOGIN = (() => {
  try {
    return new URLSearchParams(location.search).has('dev');
  } catch (e) {
    return false;
  }
})();
// 로그인 창과 처음 닉네임 정하기는 끝낼 때까지 바깥 클릭·Esc로 닫을 수 없다
const accountLocked = () =>
  panelOpen === 'login' ||
  panelOpen === 'guestFail' ||
  ((panelOpen === 'nickname' || panelOpen === 'account') && ACCT.locked);

function acctHead(title, closable) {
  return `<div class="panel-head"><h2>${title}</h2>${closable ? '<button class="ghost" data-act="close" aria-label="닫기">✕</button>' : ''}</div>`;
}
const acctErr = () =>
  `<p class="muted" id="acctErr" role="alert" style="color:var(--danger);min-height:1.3em">${esc(ACCT.err)}</p>`;
function loginPanel() {
  return (
    acctHead('로그인', false) +
    `<p class="muted">서버(${esc(API.base)})에 이름으로 들어가요. 같은 이름으로 다시 들어오면 같은 계정이에요. (개발용 로그인)</p>
   <label class="muted" for="loginLabel">이름</label>
   <input id="loginLabel" maxlength="40" value="${esc(ACCT.label)}" autocomplete="off">
   ${acctErr()}
   <div class="foot"><button class="primary" style="width:100%" data-act="login"${ACCT.busy ? ' disabled' : ''}>로그인</button></div>`
  );
}
// 게스트로 시작하지 못했을 때(서버에 닿지 않음 등): 닫을 수 없고 다시 시도만 할 수 있다
function guestFailPanel() {
  return (
    acctHead('시작하지 못했어요', false) +
    `<p class="muted">서버(${esc(API.base)})에 연결해 시작하는 중에 문제가 생겼어요.</p>
   ${acctErr()}
   <div class="foot"><button class="primary" style="width:100%" data-act="guestRetry">다시 시도</button></div>`
  );
}
// 내 계정(결정 #104): 처음에는 두 갈래(코드 보관하기 / 기존 계정으로 로그인하기)만 보이고, 고른 화면 하나만 보인다(ACCT.view).
// 코드 원문은 막 만들었을 때만 메모리(ACCT.rec)에 있고 S·localStorage에는 넣지 않는다. 보관했어요를 누르면 지우고 창을 닫는다.
// 10분짜리 이전 코드(결정 #85)는 서버 API만 남기고 화면에서는 복구 코드로 대신한다.
const fmtRec = (c) => c.match(/.{1,4}/g).join('-');
const kdate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }).replace(/-/g, '.');
const acctBack = '<button class="ghost" data-act="acctMenu" style="width:100%;margin-top:8px">← 내 계정</button>';
const acctChoice = (act, title, sub) => `<button class="acct-choice" data-act="${act}"><b>${title}</b><span>${sub}</span></button>`;
function accountMenu() {
  const at = S.user && S.user.recoveryCodeAt;
  return (
    acctHead('내 계정', true) +
    acctChoice('acctSave', '계정 복구 코드 보관하기', at ? '복구 코드 보관 완료 · ' + kdate(at) : '기기를 바꿔도 지금 계정으로 돌아올 수 있어요.') +
    acctChoice('acctLogin', '기존 계정으로 로그인하기', '보관해 둔 복구 코드가 있을 때 선택해요.') +
    acctChoice('acctBackup', '책장 백업', '책·메모·독서 기록을 파일로 보관하고 새 책장에 가져와요.')
  );
}
// 책장 백업(결정 #106): 내려받기와 빈 책장에 가져오기. ACCT.bk = {data, sum}은 고른 파일과 서버 미리보기
function accountBackup() {
  const dis = ACCT.busy ? ' disabled' : '';
  const s = ACCT.bk && ACCT.bk.sum;
  if (s)
    return (
      acctHead('이 백업으로 복원할까요?', true) +
      `<ul class="bk-sum">
       <li>백업한 날 <b>${esc(kdate(s.exportedAt))}</b></li>
       <li>책 <b>${s.books}</b>권 · 메모 <b>${s.notes}</b>개 · 독서 기록 <b>${s.records}</b>개</li>
       <li>모닥불 시간 <b>${s.campStays}</b>개 · 월 목표 <b>${s.monthlyGoals}</b>달</li>
     </ul>
     <p class="muted">담기지 않는 것: ${esc((s.excluded || []).join(', '))}. 닉네임·아바타는 지금 그대로예요.</p>
     ${ACCT.err ? acctErr() : ''}
     <div class="row"><button class="primary" data-act="bkRestore"${dis}>이 책장에 복원</button><button data-act="bkCancel"${dis}>취소</button></div>`
    );
  return (
    acctHead('책장 백업', true) +
    `<p class="muted">책·메모·독서 기록·월 목표를 파일로 보관해요. 나만 볼 수 있는 곳에 보관해 주세요.</p>
     <button class="primary" data-act="bkDown" style="width:100%"${dis}>내 책장 다운로드</button>
     <button data-act="bkPick" style="width:100%;margin-top:8px"${dis}>백업 파일 가져오기</button>
     <input type="file" id="bkFile" accept=".json,application/json" hidden>
     <p class="muted bk-note">켜 둔 스탠드와 모닥불에 머무는 중인 시간은 담기지 않아요. 복구 코드도 이 파일에 들어가지 않아요. 가져오기는 기록이 없는 새 책장에서만 돼요.</p>
     ${ACCT.err ? acctErr() : ''}` +
    acctBack
  );
}
function accountSave() {
  const r = ACCT.rec, at = S.user && S.user.recoveryCodeAt;
  const dis = ACCT.busy ? ' disabled' : '';
  let body;
  if (r)
    body = `<div class="rec-card" aria-label="계정 복구 코드">
       <p class="rec-title">계정 복구 코드</p>
       <div id="rcode" class="rec-code">${fmtRec(r.code)
         .split('-')
         .map((g) => `<span>${esc(g)}</span>`)
         .join('')}</div>
       <p class="rec-stamp">만든 날 ${kdate(r.createdAt)}</p>
     </div>
     <p class="muted">이 코드를 아는 사람은 내 계정에 로그인할 수 있어요. 나만 볼 수 있는 곳에 보관해 주세요.</p>
     <div class="row"><button data-act="recCopy">코드 복사</button><button data-act="recSave">파일로 저장</button></div>
     <button class="primary" data-act="recDone" style="width:100%;margin-top:8px">보관했어요</button>`;
  else if (at && ACCT.recAsk)
    body = `<p class="muted">새 코드를 만들면 지금 코드는 바로 못 써요. 이미 로그인한 다른 기기는 그대로예요.</p>
     <div class="row"><button class="primary" data-act="recIssue"${dis}>새 코드 만들기</button><button data-act="recCancel">취소</button></div>`;
  else if (at)
    body = `<p class="rec-done">복구 코드 보관 완료</p>
     <p class="muted">${kdate(at)}에 만들었어요. 코드는 다시 볼 수 없어요.</p>
     <button class="ghost" data-act="recAsk">코드를 잃어버렸나요? 새 코드 만들기</button>`;
  else
    body = `<p class="muted">휴대폰을 바꾸거나 브라우저 기록이 지워져도, 이 코드로 지금 계정에 다시 로그인할 수 있어요.</p>
     <button class="primary" data-act="recIssue" style="width:100%"${dis}>복구 코드 만들기</button>`;
  const title = at && ACCT.recAsk && !r ? '새 복구 코드를 만들까요?' : '계정 복구 코드';
  return acctHead(title, true) + body + (ACCT.err ? acctErr() : '') + (r ? '' : acctBack);
}
// 기존 계정으로 로그인: 입력칸과 버튼만. 지금 계정이 있으면 바꾸기 직전에 한 번 확인한다(기록은 합쳐지지 않는다)
function accountLogin() {
  const dis = ACCT.busy ? ' disabled' : '';
  const hasCode = !!(S.user && S.user.recoveryCodeAt);
  if (ACCT.confirm)
    return (
      acctHead('다른 계정으로 바꿀까요?', true) +
      `<p class="muted">지금 계정의 기록과 합쳐지지 않아요.${hasCode ? ' 지금 계정에는 보관한 복구 코드로 다시 돌아올 수 있어요.' : ' 지금 계정은 복구 코드가 없어서 바꾸면 다시 돌아올 수 없어요.'}</p>
     <div class="row"><button class="primary" data-act="findAccountGo"${dis}>계정 바꾸기</button><button data-act="findCancel">취소</button></div>
     ${hasCode ? '' : '<button class="ghost" data-act="acctSave" style="width:100%;margin-top:8px">지금 계정의 복구 코드 먼저 보관하기</button>'}`
    );
  return (
    acctHead('기존 계정으로 로그인', !ACCT.locked) +
    `<input id="xin" maxlength="40" value="${esc(ACCT.xin)}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="보관한 복구 코드를 붙여 넣어 주세요" aria-label="복구 코드">
   ${acctErr()}
   <button class="primary" data-act="findAccount" style="width:100%"${dis}>로그인</button>
   ${ACCT.locked ? '<button class="ghost" data-act="openNickname" style="width:100%;margin-top:8px">← 닉네임 정하기로</button>' : acctBack}`
  );
}
function accountPanel() {
  if (ACCT.locked || ACCT.view === 'login') return accountLogin();
  if (ACCT.view === 'save') return accountSave();
  if (ACCT.view === 'backup') return accountBackup();
  return accountMenu();
}
function nicknamePanel() {
  return (
    acctHead(ACCT.locked ? '닉네임 정하기' : '닉네임 바꾸기', !ACCT.locked) +
    `<p class="muted">다른 사람에게 보이는 이름이에요. 한글·영문·숫자 1~5자이고 공백·이모티콘·특수문자는 쓸 수 없어요. 나중에 언제든 바꿀 수 있어요.</p>
   <input id="nickInput" maxlength="5" value="${esc(ACCT.nick)}" autocomplete="off" aria-label="닉네임">
   ${acctErr()}
   ${ACCT.locked ? '<div style="margin-top:14px"><p class="muted" style="margin:0 0 6px">전에 쓰던 계정이 있나요?</p><button data-act="openFind" style="width:100%">기존 계정 찾기</button></div>' : ''}
   <div class="foot"><button class="primary" style="width:100%" data-act="saveNick"${ACCT.busy ? ' disabled' : ''}>저장</button></div>`
  );
}

function openAccount(name, err = '') {
  ACCT.err = err;
  ACCT.busy = false;
  panelOpen = name;
  panelView = {};
  renderPanel();
  backdrop.classList.add('open');
  panel.scrollTop = 0;
  const input = panel.querySelector('input');
  if (input) input.focus({ preventScroll: true });
}
// 잠긴 창도 우리가 끝낼 때는 닫는다 (panelOpen을 먼저 비워 잠금 확인을 건너뛴다)
function finishAccountPanel() {
  panelOpen = null;
  closePanel();
}
const acctBtn = (id) => document.getElementById(id);
function showAccountButtons(on) {
  acctBtn('nickBtn').hidden = !on;
  acctBtn('accountBtn').hidden = !on;
  acctBtn('logoutBtn').hidden = !on || !DEV_LOGIN; // 게스트는 기기가 곧 계정이라 로그아웃이 없다
}
function applyUser(u) {
  S.user = { nickname: u.nickname, publicId: u.publicId, friendCode: u.friendCode || '', recoveryCodeAt: u.recoveryCodeAt || null }; // 핸들은 없다 (결정 #69). 다른 사람에게 보이는 번호는 publicId. 복구 코드는 만든 날만(결정 #104)
  save();
  render();
}

// 로그인한 직후와 새로고침 때: 서버의 책·메모(books.js)와 켜진 스탠드·오늘 읽은 시간(sessions.js)을 불러온다
const afterSignIn = () => {
  HOUSE.at = 0; // 계정이 바뀌면 마을의 집을 다시 정한다 (neighbor-server.js)
  HOUSE.next = null;
  frReset(); // 다른 계정의 친구 명단이 남지 않게 (friends.js)
  sajuReset(); // 앞사람의 생년월일이 남지 않게 (saju-room.js)
  S.recommendations = {}; // 서버 연결 모드의 추천 표시는 모두 서버에서 다시 받는 값이다 (내 집 me·방문한 집 공개 번호 키)
  refreshNeighborHouses();
  loadIncomingRecommendation();
  startIncomingWatch();
  plazaReset(); // 다른 계정의 광장 글 표시가 남지 않게 (plaza.js)
  calReset(); // 다른 계정의 달력이 남지 않게. 이번 달은 다음 화면 그리기 때 서버에서 받는다 (calendar.js)
  return Promise.all([loadBooks(), loadSession(), loadRooms()])
    .then(() => {
      ensurePush(); // 알림을 허용한 기기면 서버 푸시를 받게 구독을 올린다 (push.js)
      pushOpenFromHash(); // 알림을 눌러 새로 열린 창이면 그 화면을 연다
      if (!PENDING_JOIN) return;
      const code = PENDING_JOIN;
      PENDING_JOIN = '';
      serverJoin(code);
    })
    .catch((e) => toast(e.message));
};

// 게스트로 시작: 기기 키(처음 한 번 만들어 이 기기에만 저장)로 서버에 들어간다. 토큰이 만료돼도 같은 키로 조용히 다시 들어온다.
const DEVICE_KEY = 'myroom-device';
function deviceKey() {
  try {
    let k = localStorage.getItem(DEVICE_KEY);
    if (k && /^[A-Za-z0-9_-]{32,128}$/.test(k)) return k;
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    k = btoa(String.fromCharCode(...b))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    localStorage.setItem(DEVICE_KEY, k);
    return k;
  } catch (e) {
    return null;
  }
}
let guestBusy = false;
async function guestStart() {
  if (guestBusy) return;
  guestBusy = true;
  try {
    const key = deviceKey();
    if (!key) throw new Error('이 브라우저에서는 기기 키를 저장할 수 없어요');
    const r = await API.post('/auth/guest', { deviceKey: key });
    API.setToken(r.token);
    applyUser(r.user);
    showAccountButtons(true);
    afterSignIn();
    if (r.user.needsNickname) {
      ACCT.locked = true;
      ACCT.nick = '';
      openAccount('nickname');
    } else {
      ACCT.locked = false;
      finishAccountPanel();
    }
  } catch (e) {
    openAccount('guestFail', e.message);
  } finally {
    guestBusy = false;
  }
}

async function doLogin() {
  if (ACCT.busy) return;
  ACCT.label = document.getElementById('loginLabel').value.trim();
  ACCT.busy = true;
  try {
    const r = await API.post('/dev/login', { label: ACCT.label });
    API.setToken(r.token);
    applyUser(r.user);
    showAccountButtons(true);
    afterSignIn();
    if (r.user.needsNickname) {
      ACCT.locked = true;
      ACCT.nick = '';
      openAccount('nickname');
    } else {
      ACCT.locked = false;
      finishAccountPanel();
    }
  } catch (e) {
    ACCT.busy = false;
    ACCT.err = e.message;
    renderPanel();
  }
}
async function doSaveNick() {
  if (ACCT.busy) return;
  ACCT.nick = document.getElementById('nickInput').value; // 다듬지 않는다: 공백도 서버 규칙으로 거절된다
  ACCT.busy = true;
  try {
    const u = await API.put('/me/nickname', { nickname: ACCT.nick });
    applyUser(u);
    ACCT.locked = false;
    ACCT.busy = false;
    finishAccountPanel();
    toast('닉네임을 ' + u.nickname + '(으)로 정했어요');
  } catch (e) {
    ACCT.busy = false;
    if (panelOpen !== 'nickname') return; // 만료돼 로그인 창으로 바뀐 경우
    ACCT.err = e.message;
    renderPanel();
  }
}
async function doRecIssue() {
  if (ACCT.busy) return;
  ACCT.busy = true;
  ACCT.err = '';
  try {
    const r = await API.post('/me/recovery-code');
    ACCT.rec = { code: r.code, createdAt: r.createdAt };
    S.user.recoveryCodeAt = r.createdAt;
    save();
  } catch (e) {
    ACCT.err = e.message;
  }
  ACCT.busy = false;
  ACCT.recAsk = false;
  if (panelOpen === 'account') renderPanel();
}
async function copyRecCode() {
  if (!ACCT.rec) return;
  try {
    await navigator.clipboard.writeText(fmtRec(ACCT.rec.code));
    toast('코드를 복사했어요');
  } catch (e) {
    toast('코드를 길게 눌러 복사해 주세요');
  }
}
// 파일 이름에는 코드를 넣지 않는다
function saveRecFile() {
  const r = ACCT.rec;
  if (!r) return;
  const text = [
    '독서 마을 계정 복구 코드',
    '',
    '주소: ' + location.origin,
    '닉네임: ' + ((S.user && S.user.nickname) || ''),
    '만든 날: ' + kdate(r.createdAt),
    '',
    fmtRec(r.code),
    '',
    '쓰는 법: 독서 마을의 [내 계정] → [기존 계정 찾기]에 위 코드를 붙여 넣으세요.',
    '이 코드를 아는 사람은 내 계정에 로그인할 수 있어요. 나만 볼 수 있는 곳에 보관해 주세요.',
    '',
  ].join('\r\n');
  if (!downloadFile('독서마을-복구코드.txt', text, 'text/plain;charset=utf-8')) toast('파일로 저장하지 못했어요. 코드를 복사해 보관해 주세요');
}
// 브라우저가 내려받기를 시작했는지까지만 안다(실제로 저장됐는지는 모른다)
function downloadFile(name, text, type) {
  try {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch (e) {
    return false;
  }
}
// 책장 백업 내려받기: 켜진 스탠드는 담기지 않으니 먼저 끄게 하고, 기다리던 쪽수 저장을 끝낸 뒤 받는다
async function doBackupDown() {
  if (ACCT.busy) return;
  ACCT.err = '';
  if (S.session) {
    ACCT.err = '켜 둔 스탠드는 담기지 않아요. 스탠드를 끄고 받아 주세요';
    return renderPanel();
  }
  ACCT.busy = true;
  renderPanel();
  try {
    if ((await flushBookSave()) === false) throw new Error('쪽수를 저장하지 못했어요. 잠시 뒤 다시 받아 주세요');
    const data = await API.get('/me/backup');
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    if (!downloadFile('독서마을_책장_' + day + '.json', JSON.stringify(data, null, 2), 'application/json;charset=utf-8'))
      throw new Error('파일로 저장하지 못했어요');
    toast('파일을 내려받기 시작했어요');
  } catch (e) {
    ACCT.err = e.message;
  }
  ACCT.busy = false;
  if (panelOpen === 'account') renderPanel();
}
const readText = (f) =>
  new Promise((ok, no) => {
    const r = new FileReader(); // Blob.text()가 없는 브라우저도 있다
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsText(f);
  });
// 파일을 고르면 쓰기 없이 서버에서 검사해 미리보기를 보인다
async function pickBackup(file) {
  if (!file || ACCT.busy) return;
  ACCT.err = '';
  ACCT.bk = null;
  if (file.size > 10 * 1024 * 1024) {
    ACCT.err = '백업 파일이 너무 커요(10MB까지)';
    return renderPanel();
  }
  ACCT.busy = true;
  renderPanel();
  try {
    let data;
    try {
      data = JSON.parse(await readText(file));
    } catch (e) {
      throw new Error('백업 파일을 읽지 못했어요. 내려받은 파일 그대로인지 확인해 주세요');
    }
    ACCT.bk = { data, sum: await API.post('/me/backup/preview', data) };
  } catch (e) {
    ACCT.bk = null;
    ACCT.err = e.message;
  }
  ACCT.busy = false;
  if (panelOpen === 'account') renderPanel();
}
// 복원: 같은 파일을 다시 보내도 서버가 한 번만 넣으므로, 실패하면 그대로 다시 누르면 된다
async function doBackupRestore() {
  if (ACCT.busy || !ACCT.bk) return;
  ACCT.busy = true;
  ACCT.err = '';
  renderPanel();
  try {
    const r = await API.post('/me/backup/import', ACCT.bk.data);
    ACCT.bk = null;
    ACCT.busy = false;
    calReset(); // 달력·목표는 다음 그리기 때 서버에서 다시 받는다 (calendar.js)
    await Promise.all([loadBooks(), loadSession()]);
    finishAccountPanel();
    toast('책 ' + r.books + '권을 복원했어요');
  } catch (e) {
    ACCT.busy = false;
    ACCT.err = e.message;
    if (panelOpen === 'account') renderPanel();
  }
}
// go: 계정 바꾸기 확인을 마쳤다. 처음 닉네임을 정하는 새 계정(잠김)은 잃을 기록이 없어 묻지 않는다
async function doFindAccount(go) {
  if (ACCT.busy) return;
  const el = document.getElementById('xin');
  ACCT.xin = el ? el.value : ACCT.xin;
  if (!ACCT.xin.trim()) {
    ACCT.err = '코드를 입력해 주세요';
    return renderPanel();
  }
  if (!go && !ACCT.locked) {
    ACCT.err = '';
    ACCT.confirm = true;
    return renderPanel();
  }
  const key = deviceKey();
  if (!key) {
    ACCT.err = '이 브라우저에서는 기기 키를 저장할 수 없어요';
    return renderPanel();
  }
  ACCT.busy = true;
  ACCT.err = '';
  try {
    const r = await API.post('/auth/recovery', { code: ACCT.xin, deviceKey: key });
    API.setToken(r.token);
    applyUser(r.user);
    showAccountButtons(true);
    afterSignIn();
    ACCT.xin = '';
    ACCT.rec = null;
    ACCT.view = null;
    ACCT.confirm = false;
    ACCT.busy = false;
    if (r.user.needsNickname) {
      ACCT.locked = true;
      ACCT.nick = '';
      openAccount('nickname');
    } else {
      ACCT.locked = false;
      finishAccountPanel();
      toast(r.user.nickname + '님 계정으로 로그인했어요');
    }
  } catch (e) {
    ACCT.busy = false;
    ACCT.confirm = false; // 입력 화면으로 돌아가 문구를 보인다. 지금 계정은 그대로다
    if (panelOpen !== 'account') return;
    ACCT.err = e.message;
    renderPanel();
  }
}
async function doLogout() {
  sajuReset();
  await dropPush(); // 토큰을 지우기 전에: 이 기기의 푸시 구독을 지운다 (push.js)
  try {
    await API.post('/auth/logout');
  } catch (e) {}
  API.setToken(null);
  showAccountButtons(false);
  ACCT.label = '';
  openAccount('login');
}
function accountAction(act) {
  if (act === 'login') doLogin();
  else if (act === 'guestRetry') guestStart();
  else if (act === 'openFind') {
    ACCT.view = 'login';
    openAccount('account');
  } else if (act === 'acctMenu' || act === 'acctSave' || act === 'acctLogin' || act === 'acctBackup') {
    ACCT.view = { acctSave: 'save', acctLogin: 'login', acctBackup: 'backup' }[act] || null;
    ACCT.err = '';
    ACCT.bk = null;
    ACCT.recAsk = false;
    ACCT.confirm = false;
    renderPanel();
    const input = panel.querySelector('input');
    if (input) input.focus({ preventScroll: true });
  }
  else if (act === 'openNickname') openAccount('nickname');
  else if (act === 'recIssue') doRecIssue();
  else if (act === 'recCopy') copyRecCode();
  else if (act === 'recSave') saveRecFile();
  else if (act === 'recDone') {
    ACCT.rec = null; // 보관했어요: 원문을 지우고 닫는다
    ACCT.view = null;
    finishAccountPanel();
  } else if (act === 'recAsk' || act === 'recCancel') {
    ACCT.recAsk = act === 'recAsk';
    renderPanel();
  } else if (act === 'findAccount') doFindAccount(false);
  else if (act === 'findAccountGo') doFindAccount(true);
  else if (act === 'findCancel') {
    ACCT.confirm = false;
    renderPanel();
  }
  else if (act === 'saveNick') doSaveNick();
  else if (act === 'bkDown') doBackupDown();
  else if (act === 'bkPick') {
    const f = document.getElementById('bkFile');
    f.value = ''; // 같은 파일을 다시 골라도 change가 일어나게
    f.click();
  } else if (act === 'bkRestore') doBackupRestore();
  else if (act === 'bkCancel') {
    ACCT.bk = null;
    ACCT.err = '';
    renderPanel();
  }
  else return false;
  return true;
}

// 시작 순서: 토큰이 없으면 로그인 창, 있으면 내 정보를 불러온다. 닉네임을 아직 안 정했으면 닉네임 정하기가 먼저다.
async function bootAccount() {
  if (!API.enabled) return;
  acctBtn('nickBtn').onclick = () => {
    ACCT.locked = false;
    ACCT.nick = S.user.nickname || '';
    openAccount('nickname');
  };
  acctBtn('logoutBtn').onclick = doLogout;
  acctBtn('accountBtn').onclick = () => {
    ACCT.locked = false;
    ACCT.view = null;
    ACCT.rec = null;
    ACCT.recAsk = false;
    ACCT.confirm = false;
    ACCT.xin = '';
    ACCT.bk = null;
    openAccount('account');
  };
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'loginLabel') doLogin();
    else if (e.target.id === 'nickInput') doSaveNick();
    else if (e.target.id === 'xin') doFindAccount(false);
  });
  panel.addEventListener('change', (e) => {
    if (e.target.id === 'bkFile') pickBackup(e.target.files && e.target.files[0]);
  });
  API.onUnauthorized = () => {
    sajuReset(); // 다시 로그인하지 못해도 앞사람의 생년월일이 남지 않게
    showAccountButtons(false);
    if (DEV_LOGIN) openAccount('login', '로그인이 만료됐어요. 다시 로그인해 주세요');
    else guestStart(); // 토큰이 만료돼도 같은 기기 키로 조용히 다시 들어온다
  };
  if (!API.token) return DEV_LOGIN ? openAccount('login') : guestStart();
  try {
    const u = await API.get('/me');
    applyUser(u);
    showAccountButtons(true);
    afterSignIn();
    if (u.needsNickname) {
      ACCT.locked = true;
      ACCT.nick = '';
      openAccount('nickname');
    }
  } catch (e) {
    if (e.status !== 401) openAccount(DEV_LOGIN ? 'login' : 'guestFail', e.message); // 401은 onUnauthorized가 이미 처리했다
  }
}
