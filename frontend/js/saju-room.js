// 사주방 창 (결정 #151): 홈 · 생년월일 입력 · 2027 독서 신년 운세 · 키워드 책 찾기 · 책 처방전. 계산은 saju.js, 카드는 saju-card.js가 한다.
// 생년월일·태어난 시간은 SJ.birth(메모리)에만 둔다. S, localStorage, 서버 요청, 주소, 로그, 화면 글자에 넣지 않는다.
// 서버 연결 모드에서는 일간 오행·부족한 오행 두 코드만 보낸다. 저장에 실패하면 창이나 결과를 다시 열 때 또 보낸다.
// 다른 사람의 공개 결과 표시(sajuBadge)와 친구 독서 궁합도 여기서 만든다(친구 창에 그린다). 남의 생년월일을 넣는 곳은 없다.
// find: 키워드 책 찾기 {q, items(찾는 중이면 null)}. 창을 다시 그려도 결과가 남고 다시 찾지 않게 여기에 둔다
// account: sajuReset마다 올린다(늦게 온 저장이 같은 계정 것인지 본다). stale: 늦게 닿은 저장이 서버 값을 덮었을 수 있는 횟수
const SJ = { screen: 'home', next: null, birth: null, saved: false, saving: null, find: null, account: 0, stale: 0 };
const SAJU_NOTE = '<p class="muted sj-note">재미로 보는 운세예요</p>';
const SAJU_HOURS = ['자시', '축시', '인시', '묘시', '진시', '사시', '오시', '미시', '신시', '유시', '술시', '해시'];
// 올해의 기운: 내 일간 오행과 2027년 천간 丁(화)의 관계별 문장 (sajuRelation). line은 다른 사람에게 보이는 한 줄
const SAJU_YEAR = {
  PEER: {
    line: '마음 맞는 사람과 함께 읽기 좋은 해',
    summary:
      '올해는 나와 닮은 불의 기운이 곁에 있어요. 내 취향을 믿고 책을 골라 보세요. 마음 맞는 사람과 같은 책을 펼치면 이야기가 더 즐거워져요.',
    genre: '에세이',
    keywords: ['우정', '취향', '나답게'],
  },
  OUTPUT: {
    line: '이야기를 밖으로 피워 내기 좋은 해',
    summary:
      '내 안의 이야기가 밖으로 피어나기 좋은 해예요. 읽다가 마음에 든 문장을 한 줄씩 남겨 보세요. 친구에게 건네면 즐거움이 두 배가 돼요.',
    genre: '시',
    keywords: ['글쓰기', '상상력', '표현'],
  },
  WEALTH: {
    line: '이야기를 알차게 모으기 좋은 해',
    summary:
      '손 닿는 곳의 이야기를 알차게 모으기 좋은 해예요. 미뤄 둔 책을 한 권씩 천천히 만나 보세요. 작은 한 걸음이 차곡차곡 쌓일 거예요.',
    genre: '인문 교양',
    keywords: ['습관', '기록', '일상'],
  },
  OFFICER: {
    line: '차분하게 오래 읽기 좋은 해',
    summary:
      '차분한 흐름이 나를 잡아 주는 해예요. 읽는 시간을 정해 두면 책장이 편안하게 넘어가요. 오래 사랑받은 이야기에 천천히 들어가 보세요.',
    genre: '고전',
    keywords: ['고전', '성장', '용기'],
  },
  RESOURCE: {
    line: '새 이야기가 스며드는 해',
    summary:
      '새로운 이야기가 스며들듯 다가오는 해예요. 궁금했던 분야의 첫 책을 골라 보세요. 따뜻한 문장이 든든한 친구가 되어 줄 거예요.',
    genre: '인문학',
    keywords: ['철학', '위로', '배움'],
  },
};

// 친구 독서 궁합: 두 일간 오행의 관계 5가지(sajuMatch)와 채움 한 줄
const SAJU_MATCH = {
  SAME: '같은 기운을 가진 사이예요. 같은 책을 나란히 읽으면 고개가 절로 끄덕여져요.',
  I_GIVE: '내가 이야기를 건네면 친구의 책장이 환해지는 사이예요. 재미있게 읽은 책을 먼저 건네 보세요.',
  I_RULE: '내가 함께 읽는 길을 잡아 주기 좋은 사이예요. 같이 읽을 책을 먼저 골라 보세요.',
  THEY_RULE: '친구가 읽는 리듬을 잡아 주기 좋은 사이예요. 친구가 고른 책을 따라 펼쳐 보세요.',
  THEY_GIVE: '친구의 이야기가 나에게 힘이 되는 사이예요. 친구에게 아끼는 책을 물어보세요.',
  fill: '서로 채워 주는 사이',
};

// 사주방에서 기다리는 서버 답의 시간 한도. 지나면 실패로 보고 다시 할 수 있게 한다(오류에 timedOut을 단다)
let SAJU_WAIT_MS = 10000, // 결과 저장, 궁합에 쓰는 조회
  SAJU_SEARCH_MS = 16000; // 책 찾기: searchBooks의 예비 검색(7초 + 7초)보다 길게
function sajuWithin(promise, ms = SAJU_WAIT_MS) {
  let timer;
  const late = new Promise((_, no) => {
    const err = Object.assign(new Error('서버 답이 없어요. 잠시 뒤 다시 시도해 주세요'), { timedOut: true });
    timer = setTimeout(() => no(err), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// 사주방 창과 궁합 화면은 다시 그리면 누르던 버튼이 사라진다. 초점이 창 안에 있었을 때만(renderPanel)
// 같은 버튼으로, 없어졌으면 창 제목으로 되돌린다. 창 밖의 초점은 건드리지 않는다
function sajuFocusMark() {
  const a = document.activeElement;
  return a && a !== panel && panel.contains(a) ? { ...a.dataset } : null;
}
function sajuRefocus(mark) {
  const same =
    mark.act &&
    [...panel.querySelectorAll('[data-act]')].find((b) =>
      ['act', 'q', 'i', 'pid', 'to'].every((k) => b.dataset[k] === mark[k]),
    );
  if (same) same.focus({ preventScroll: true });
  else focusPanel();
}

// 서버가 준 결과는 바깥 값이다: 아는 오행 코드 두 개일 때만 {day, lacking}으로 바꿔 쓴다
const sajuCodes = (s) =>
  s && SAJU_EL.includes(s.dayElement) && SAJU_EL.includes(s.lackingElement)
    ? { day: s.dayElement, lacking: s.lackingElement }
    : null;
// 다른 사람 줄에 붙는 올해의 기운 한 줄과 부족한 기운. 결과가 없거나 기간이 끝났으면 ''
function sajuBadge(person) {
  const c = sajuOpen() && sajuCodes(person && person.saju);
  return c
    ? `<p class="muted sj-badge">올해의 기운 · ${SAJU_YEAR[sajuRelation(c.day)].line} <br>부족한 기운 · ${SAJU_EL_NAME[c.lacking]}</p>`
    : '';
}

// 누를 때마다 상대 결과와 내 결과를 새로 받는다. 결과는 panelView에만 두고, 계정이 바뀌면 지운다(sajuReset)
async function openSajuMatch(pid) {
  if (!API.enabled || !pid) return;
  if (!sajuOpen()) {
    toast('사주방 이벤트가 끝났어요');
    if (!panelView.match) return renderPanel();
    // 궁합 화면의 [다시 시도]: 같은 오류를 다시 그리지 않고 친구 창으로 나간다
    delete panelView.match;
    renderPanel();
    return focusPanel();
  }
  const match = (panelView.match = { pid });
  renderPanel();
  panel.scrollTop = 0;
  focusPanel();
  try {
    // 저장하지 못한 내 결과가 있으면 먼저 보낸다. 서버의 예전 결과로 궁합을 보이지 않는다
    if (sajuUnsaved()) {
      await sajuSave();
      if (panelView.match !== match) return; // 그 사이 계정이 바뀌었거나 다른 궁합을 열었다
      if (sajuUnsaved()) throw new Error('내 운세 결과를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요');
    }
    const [person, mine] = await sajuWithin(
      Promise.all([API.get('/friends/lookup?publicId=' + encodeURIComponent(pid)), API.get('/me/saju')]),
    );
    match.person = person;
    match.mine = sajuCodes(mine.saju);
  } catch (e) {
    match.err = e.message;
  }
  if (panelOpen === 'friends' && panelView.match === match) renderPanel();
}

function sajuMatchBody({ pid, person, mine, err }) {
  if (err)
    return `<p class="err" role="alert">${esc(err)}</p><button data-act="frMatch" data-pid="${esc(pid)}">다시 시도</button>`;
  if (!person) return '<p class="muted" role="status">불러오는 중이에요…</p>';
  const name = `<p><b>${esc(person.nickname)}</b>님</p>`,
    theirs = sajuCodes(person.saju);
  if (!theirs) return name + '<p>아직 운세를 보지 않았어요</p>';
  if (!mine)
    return (
      name +
      '<p>내 운세를 먼저 보면 궁합을 알 수 있어요.</p><button class="primary" data-act="sajuMine">운세 보러 가기</button>'
    );
  const m = sajuMatch(mine, theirs);
  return (
    SAJU_NOTE +
    name +
    `<div class="card"><p>${SAJU_MATCH[m.kind]}</p>${m.fill ? `<p><b>${SAJU_MATCH.fill}</b></p>` : ''}</div>`
  );
}
const sajuMatchHtml = () =>
  head('친구 독서 궁합') +
  sajuMatchBody(panelView.match) +
  '<div class="foot"><button data-act="frMatchBack">친구 창으로</button></div>';

const sajuToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
// 실제로 있는 날짜이고 1900-01-01부터 오늘(한국)까지인지
function sajuDateOk(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s < '1900-01-01' || s > sajuToday()) return false;
  const t = new Date(s + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().slice(0, 10) === s;
}

function openSaju() {
  if (!sajuOpen() || accountLocked()) return; // 닫을 수 없는 로그인·닉네임 창을 바꾸지 않는다
  if (panelOpen === 'mirror') cancelMirror();
  SJ.screen = 'home';
  SJ.next = null;
  panelOpen = 'saju';
  panelView = {};
  renderPanel();
  backdrop.classList.add('open');
  panel.scrollTop = 0;
  focusPanel();
  sajuSave();
}

// 계정이 바뀌거나 로그아웃하면 앞사람의 생년월일을 지운다 (account.js)
function sajuReset() {
  SJ.account++;
  SJ.screen = 'home';
  SJ.next = null;
  SJ.birth = null;
  SJ.saved = false;
  SJ.find = null;
  if (panelOpen === 'saju') renderPanel();
  // 열려 있던 궁합에는 앞사람의 결과가 들어 있다
  if (panelOpen === 'friends' && panelView.match) {
    delete panelView.match;
    renderPanel();
    loadFriends(); // 목록도 방금 비웠을 수 있다
  }
}

const sajuUnsaved = () => !!(API.enabled && SJ.birth && !SJ.saved && sajuOpen());
// 저장이 끝나면 풀리는 약속을 돌려준다. 보내는 중이면 그 약속을 그대로 준다. 실패해도 거절하지 않는다(SJ.saved로 본다)
function sajuSave() {
  if (!SJ.saving && sajuUnsaved()) SJ.saving = sajuSend();
  return SJ.saving || Promise.resolve();
}
function sajuCodesOf({ ymd, hour }) {
  const r = sajuResult(ymd, hour);
  return { dayElement: r.day, lackingElement: r.lacking };
}
async function sajuSend() {
  let birth, stale;
  do {
    birth = SJ.birth;
    stale = SJ.stale;
    const body = sajuCodesOf(birth),
      put = API.put('/me/saju', body);
    try {
      await sajuWithin(put);
      if (SJ.birth === birth && SJ.stale === stale) SJ.saved = true;
    } catch (e) {
      if (e.timedOut) {
        const account = SJ.account,
          settled = () => sajuLate(account, body);
        put.then(settled, settled);
      }
    }
  } while (sajuUnsaved() && (SJ.birth !== birth || SJ.stale !== stale)); // 보내는 동안 다시 넣은 값, 늦게 닿은 옛 값
  SJ.saving = null;
}
// 시간이 지난 저장이 뒤늦게 끝났다. 지금 값과 다르면 서버 값을 덮었을 수 있으니 지금 값을 다시 보낸다.
// 값이 같으면 보내지 않는다(답이 늘 늦은 서버에 되풀이해 보내지 않게). 계정이 바뀌었으면 아무것도 하지 않는다
function sajuLate(account, sent) {
  if (account !== SJ.account || !SJ.birth) return;
  const now = sajuCodesOf(SJ.birth);
  if (now.dayElement === sent.dayElement && now.lackingElement === sent.lackingElement) return;
  SJ.saved = false;
  SJ.stale++;
  sajuSave();
}

const sajuAgainBtn = '<button class="ghost" data-act="sajuAgain">생일 다시 넣기</button>';
const sajuHomeBtn = '<button data-act="sajuHome">처음으로</button>';

function sajuHomeHtml() {
  return (
    SAJU_NOTE +
    '<button class="sj-menu" data-act="sajuGo" data-to="year">2027 독서 신년 운세</button>' +
    '<button class="sj-menu" data-act="sajuGo" data-to="rx">책 처방전</button>' +
    (API.enabled ? '<button class="sj-menu" data-act="sajuFriends">친구 독서 궁합</button>' : '') +
    (SJ.birth ? sajuAgainBtn : '')
  );
}
// 입력한 값은 다시 그리지 않는다: 칸은 언제나 비어 있다
function sajuInputHtml() {
  const hours = SAJU_HOURS.map((n, i) => {
    const from = String((i * 2 + 23) % 24).padStart(2, '0'),
      to = String((i * 2 + 1) % 24).padStart(2, '0');
    return `<option value="${i}">${n} (${from}~${to}시)</option>`;
  }).join('');
  return (
    `<label for="sjDate">내 생년월일 (양력)</label>
   <input type="date" id="sjDate" min="1900-01-01" max="${sajuToday()}" autocomplete="off">
   <label for="sjHour">태어난 시간</label>
   <select id="sjHour"><option value="">모름</option>${hours}</select>
   <p class="muted">내 생일만 넣어 주세요.${API.enabled ? ' 다시 넣으면 공개된 내 결과도 바뀌어요.' : ''}</p>
   <p class="muted">생년월일은 저장하지 않아요. 음력 생일은 양력으로 바꿔 넣어 주세요.</p>
   <p class="muted" id="sjErr" role="alert"></p>
   ${API.enabled ? '<p class="muted">올해의 기운과 부족한 기운이 2월 28일까지 내 닉네임과 함께 모두에게 보여요. 생년월일은 보이지 않아요.</p>' : ''}` +
    `<div class="row foot">${sajuHomeBtn}<button class="primary grow" data-act="sajuSubmit">운세 보기</button></div>`
  );
}
function sajuKeyBtn(k) {
  const on = !!SJ.find && SJ.find.q === k;
  return `<button data-act="sajuKey" data-q="${k}" class="${on ? 'on' : ''}" aria-pressed="${on}">${k}</button>`;
}
// 검색 결과는 바깥에서 온 글자라 모두 esc로 그린다. 지금 화면의 키워드(keywords)로 찾은 것만 보인다
function sajuFindHtml(keywords) {
  const f = SJ.find;
  if (!f || !keywords.includes(f.q)) return '';
  if (!f.items) return '<p class="muted" role="status">찾는 중…</p>';
  if (!f.items.length)
    return `<div class="card sj-fail"><p role="status">지금은 찾지 못했어요</p><button data-act="sajuKey" data-q="${f.q}">다시 시도</button></div>`;
  return f.items
    .map((b, i) => {
      const action = ownsBook(b)
        ? '<p class="muted">이미 내 책에 있어요</p>'
        : `<button data-act="sajuAdd" data-i="${i}">책장에 담기</button>`;
      const cover = b.cover ? `<img src="${esc(b.cover)}" alt="">` : '';
      return `<div class="card sj-book">${cover}<div><b>${esc(b.title)}</b><p class="muted">${esc(b.author)}</p>${action}</div></div>`;
    })
    .join('');
}
// 교재·수험서로 보이는 제목. 검색 응답에 분야가 없어 제목으로만 거른다 (결정 #153)
// 고등어, 필기구, 사실기록, 이야기출판처럼 다른 낱말 속의 글자는 걸리지 않게 한다
const SAJU_TEXTBOOK =
  /기출문제|수험|자격증|문제집|모의고사|초등|중등|고등(?!어)|워크북|시대에듀|에듀윌|(?<![가-힣])(기출|(필기|실기)(?![가-힣]))/;
// 서버가 받는 모양만 남긴다: 제목·저자 200자, ISBN 10·13자리, 표지는 http(s) 주소 (BookService.create)
function sajuBook(x) {
  const isbn = String(x.isbn || '').replace(/[-\s]/g, '');
  return {
    title: String(x.title || '')
      .trim()
      .slice(0, 200),
    author: String(x.author || '').slice(0, 200),
    isbn: /^(\d{9}[\dXx]|\d{13})$/.test(isbn) ? isbn : '',
    cover: /^https?:\/\/\S+$/i.test(x.cover || '') && x.cover.length <= 1000 ? x.cover : '',
  };
}
async function sajuSearch(q) {
  if (SJ.find && SJ.find.q === q && (!SJ.find.items || SJ.find.items.length)) return; // 찾는 중이거나 이미 찾았다
  const find = (SJ.find = { q, items: null });
  renderPanel();
  let items = [];
  try {
    const r = await sajuWithin(searchBooks(q), SAJU_SEARCH_MS);
    items = (r.items || []).map(sajuBook).filter((b) => b.title && !SAJU_TEXTBOOK.test(b.title));
  } catch (e) {}
  if (SJ.find !== find) return; // 그 사이 다른 키워드를 눌렀거나 지워졌다
  find.items = items;
  if (panelOpen === 'saju') renderPanel();
}
function sajuAdd(i) {
  const book = SJ.find && SJ.find.items && SJ.find.items[i];
  if (!book || ownsBook(book)) return;
  if (API.enabled) {
    serverAddLaterBook(book); // 연타는 books.js가 막는다
    return;
  }
  S.later.push({ id: Date.now(), ...book, addedAt: ymd(), notes: [], rooms: [] });
  save();
  render();
  renderPanel();
  toast('『' + book.title + '』' + eulReul(book.title) + ' "나중에 읽을 책"에 담았어요');
}
function sajuYearHtml() {
  const y = SAJU_YEAR[sajuRelation(sajuResult(SJ.birth.ymd, SJ.birth.hour).day)];
  return (
    SAJU_NOTE +
    `<div class="card"><b>올해의 기운</b><p>${y.summary}</p></div>
   <div class="card"><b>어울리는 장르</b><p>${y.genre}</p></div>
   <div class="card"><b>키워드</b><p class="muted">누르면 책을 찾아 드려요</p><p class="sj-keys">${y.keywords.map(sajuKeyBtn).join('')}</p></div>` +
    sajuFindHtml(y.keywords) +
    `<div class="row foot">${sajuHomeBtn}${sajuAgainBtn}</div>`
  );
}
function sajuRxHtml() {
  const lacking = sajuResult(SJ.birth.ymd, SJ.birth.hour).lacking,
    rx = SAJU_RX[lacking];
  return (
    SAJU_NOTE +
    `<div class="card sj-rx"><b>책 처방전</b>
   <p class="muted">부족한 기운</p><p class="sj-el" style="color:${SAJU_EL_COLOR[lacking]}">${SAJU_EL_NAME[lacking]}</p>
   <p>${rx.line}</p>
   <p class="muted">복용법</p><p>${rx.dose}</p>
   <p class="muted">추천 키워드</p><p class="sj-keys">${rx.keywords.map(sajuKeyBtn).join('')}</p></div>
   <button class="primary sj-share" data-act="sajuShare">${rxTouchDevice() ? '이미지 저장·공유' : '이미지 저장'}</button>` +
    sajuFindHtml(rx.keywords) +
    `<div class="row foot">${sajuHomeBtn}${sajuAgainBtn}</div>`
  );
}
function sajuPanel() {
  let body = sajuHomeHtml();
  if (SJ.screen === 'input') body = sajuInputHtml();
  else if (SJ.screen === 'year' && SJ.birth) body = sajuYearHtml();
  else if (SJ.screen === 'rx' && SJ.birth) body = sajuRxHtml();
  return head('사주방') + body;
}

function sajuShow(screen) {
  SJ.screen = screen;
  renderPanel();
  panel.scrollTop = 0;
  focusPanel();
}
function sajuSubmit() {
  const ymdValue = document.getElementById('sjDate').value,
    hour = document.getElementById('sjHour').value;
  if (!sajuDateOk(ymdValue)) {
    // 다시 그리지 않고 문구만 바꿔, 고른 값이 지워지지 않게 한다
    document.getElementById('sjErr').textContent = '생년월일을 1900년 1월 1일부터 오늘 사이의 날짜로 넣어 주세요';
    return;
  }
  SJ.birth = { ymd: ymdValue, hour: hour === '' ? null : Number(hour) };
  SJ.saved = false;
  SJ.find = null; // 생일이 바뀌면 키워드도 바뀔 수 있다
  sajuShow(SJ.next || 'year');
  sajuSave();
}
function sajuAction(act, el) {
  if (
    ![
      'sajuGo',
      'sajuSubmit',
      'sajuHome',
      'sajuAgain',
      'sajuKey',
      'sajuAdd',
      'sajuShare',
      'sajuFriends',
      'sajuMine',
    ].includes(act)
  )
    return false;
  // 창을 켜 둔 채 마지막 날이 지난 경우
  if (!sajuOpen()) {
    closePanel();
    toast('사주방 이벤트가 끝났어요');
  } else if (act === 'sajuGo') {
    SJ.next = el.dataset.to;
    sajuShow(SJ.birth ? SJ.next : 'input');
    sajuSave();
  } else if (act === 'sajuSubmit') sajuSubmit();
  else if (act === 'sajuFriends') openFriends('list');
  else if (act === 'sajuMine') {
    openSaju();
    SJ.next = 'year';
    sajuShow(SJ.birth ? 'year' : 'input');
  } else if (act === 'sajuHome') sajuShow('home');
  else if (act === 'sajuKey') sajuSearch(el.dataset.q);
  else if (act === 'sajuAdd') sajuAdd(+el.dataset.i);
  else if (act === 'sajuShare') {
    if (SJ.screen === 'rx' && SJ.birth) shareRxCard(sajuResult(SJ.birth.ymd, SJ.birth.hour).lacking);
  } else {
    SJ.next = SJ.screen === 'home' ? 'year' : SJ.screen;
    sajuShow('input');
  }
  return true;
}
