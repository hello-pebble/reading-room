// 사주방 창 (결정 #151): 홈 · 생년월일 입력 · 2027 독서 신년 운세 · 키워드 책 찾기 · 책 처방전. 계산은 saju.js, 카드는 saju-card.js가 한다.
// 생년월일·태어난 시간은 SJ.birth(메모리)에만 둔다. S, localStorage, 서버 요청, 주소, 로그, 화면 글자에 넣지 않는다.
// 서버 연결 모드에서는 일간 오행·부족한 오행 두 코드만 보낸다. 저장에 실패하면 창이나 결과를 다시 열 때 또 보낸다.
// find: 키워드 책 찾기 {q, items(찾는 중이면 null)}. 창을 다시 그려도 결과가 남고 다시 찾지 않게 여기에 둔다
const SJ = { screen: 'home', next: null, birth: null, saved: false, saving: false, find: null };
const SAJU_NOTE = '<p class="muted sj-note">재미로 보는 운세예요</p>';
const SAJU_HOURS = ['자시', '축시', '인시', '묘시', '진시', '사시', '오시', '미시', '신시', '유시', '술시', '해시'];
// 올해의 기운: 내 일간 오행과 2027년 천간 丁(화)의 관계별 문장 (sajuRelation)
const SAJU_YEAR = {
  PEER: {
    summary:
      '올해는 나와 닮은 불의 기운이 곁에 있어요. 내 취향을 믿고 책을 골라 보세요. 마음 맞는 사람과 같은 책을 펼치면 이야기가 더 즐거워져요.',
    genre: '에세이',
    keywords: ['우정', '취향', '나답게'],
  },
  OUTPUT: {
    summary:
      '내 안의 이야기가 밖으로 피어나기 좋은 해예요. 읽다가 마음에 든 문장을 한 줄씩 남겨 보세요. 친구에게 건네면 즐거움이 두 배가 돼요.',
    genre: '시',
    keywords: ['글쓰기', '상상력', '표현'],
  },
  WEALTH: {
    summary:
      '손 닿는 곳의 이야기를 알차게 모으기 좋은 해예요. 미뤄 둔 책을 한 권씩 천천히 만나 보세요. 작은 한 걸음이 차곡차곡 쌓일 거예요.',
    genre: '인문 교양',
    keywords: ['습관', '기록', '일상'],
  },
  OFFICER: {
    summary:
      '차분한 흐름이 나를 잡아 주는 해예요. 읽는 시간을 정해 두면 책장이 편안하게 넘어가요. 오래 사랑받은 이야기에 천천히 들어가 보세요.',
    genre: '고전',
    keywords: ['고전', '성장', '용기'],
  },
  RESOURCE: {
    summary:
      '새로운 이야기가 스며들듯 다가오는 해예요. 궁금했던 분야의 첫 책을 골라 보세요. 따뜻한 문장이 든든한 친구가 되어 줄 거예요.',
    genre: '인문학',
    keywords: ['철학', '위로', '배움'],
  },
};

const sajuToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
// 실제로 있는 날짜이고 1900-01-01부터 오늘(한국)까지인지
function sajuDateOk(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s < '1900-01-01' || s > sajuToday()) return false;
  const t = new Date(s + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().slice(0, 10) === s;
}

function openSaju() {
  if (!sajuOpen()) return;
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
  SJ.screen = 'home';
  SJ.next = null;
  SJ.birth = null;
  SJ.saved = false;
  SJ.find = null;
  if (panelOpen === 'saju') renderPanel();
}

async function sajuSave() {
  const birth = SJ.birth;
  if (!API.enabled || !birth || SJ.saved || SJ.saving || !sajuOpen()) return;
  SJ.saving = true;
  const r = sajuResult(birth.ymd, birth.hour);
  try {
    await API.put('/me/saju', { dayElement: r.day, lackingElement: r.lacking });
    if (SJ.birth === birth) SJ.saved = true;
  } catch (e) {}
  SJ.saving = false;
  if (SJ.birth && SJ.birth !== birth) sajuSave(); // 보내는 동안 다시 넣은 값
}

const sajuAgainBtn = '<button class="ghost" data-act="sajuAgain">생일 다시 넣기</button>';
const sajuHomeBtn = '<button data-act="sajuHome">처음으로</button>';

function sajuHomeHtml() {
  return (
    SAJU_NOTE +
    '<button class="sj-menu" data-act="sajuGo" data-to="year">2027 독서 신년 운세</button>' +
    '<button class="sj-menu" data-act="sajuGo" data-to="rx">책 처방전</button>' +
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
    `<label for="sjDate">생년월일 (양력)</label>
   <input type="date" id="sjDate" min="1900-01-01" max="${sajuToday()}" autocomplete="off">
   <label for="sjHour">태어난 시간</label>
   <select id="sjHour"><option value="">모름</option>${hours}</select>
   <p class="muted">생년월일은 저장하지 않아요. 음력 생일은 양력으로 바꿔 넣어 주세요.</p>
   <p class="muted" id="sjErr" role="alert"></p>
   ${API.enabled ? '<p class="muted">결과는 2월 28일까지 모두에게 보여요. 생년월일은 보이지 않아요.</p>' : ''}` +
    `<div class="foot">${sajuHomeBtn}<button class="primary grow" data-act="sajuSubmit">운세 보기</button></div>`
  );
}
function sajuKeyBtn(k) {
  const on = !!SJ.find && SJ.find.q === k;
  return `<button data-act="sajuKey" data-q="${k}" class="${on ? 'on' : ''}" aria-pressed="${on}">${k}</button>`;
}
// 검색 결과는 바깥에서 온 글자라 모두 esc로 그린다
function sajuFindHtml() {
  const f = SJ.find;
  if (!f) return '';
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
    const r = await searchBooks(q);
    items = (r.items || []).map(sajuBook).filter((b) => b.title);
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
    sajuFindHtml() +
    `<div class="foot">${sajuHomeBtn}${sajuAgainBtn}</div>`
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
   <p class="muted">추천 키워드</p><p>${rx.keywords.map((k) => '#' + k).join(' ')}</p></div>
   <button class="primary sj-share" data-act="sajuShare">이미지 저장·공유</button>` +
    `<div class="foot">${sajuHomeBtn}${sajuAgainBtn}</div>`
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
  if (!['sajuGo', 'sajuSubmit', 'sajuHome', 'sajuAgain', 'sajuKey', 'sajuAdd', 'sajuShare'].includes(act)) return false;
  // 창을 켜 둔 채 마지막 날이 지난 경우
  if (!sajuOpen()) {
    closePanel();
    toast('사주방 이벤트가 끝났어요');
  } else if (act === 'sajuGo') {
    SJ.next = el.dataset.to;
    sajuShow(SJ.birth ? SJ.next : 'input');
    sajuSave();
  } else if (act === 'sajuSubmit') sajuSubmit();
  else if (act === 'sajuHome') sajuShow('home');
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
