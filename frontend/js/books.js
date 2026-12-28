// 책 · 서버 연결 모드(?api=)의 책·메모·완독/포기 불러오기와 저장 (서버 연결 2단계). ?api가 없으면 아무것도 하지 않는다.
// 서버가 기준이다: 저장이 실패하면 화면 상태는 바꾸지 않고 서버가 준 문구를 보여 준다. 스탠드 타이머(시간 기록)는 다음 단계다.
let BOOK_SAVE_DELAY = 600; // 쪽수 입력은 멈춘 뒤 이만큼(ms) 기다렸다가 한 번만 서버에 저장한다
const BOOK_BUSY = {};

// 서버의 시각(UTC)을 화면의 날짜 모양('2026.11.05', 한국 시간)으로
function kstYmd(iso) {
  if (!iso) return '';
  const [y, m, d] = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }).split('-');
  return y + '.' + +m + '.' + d;
}
const noteFromServer = (n) => ({ id: n.id, type: n.type, content: n.content, page: n.page, at: kstYmd(n.createdAt) });
// 서버의 책 → 화면 상태 S의 책 모양. 공유방 기록(rooms)은 공유방 연결 단계에서 채운다.
function bookFromServer(b, notes) {
  const book = {
    id: b.id,
    title: b.title,
    author: b.author || '',
    cover: b.coverUrl || '',
    isbn: b.isbn || '',
    totalPages: b.totalPages || null,
    page: b.currentPage,
    progress: b.percent == null ? 0 : b.percent,
    notes: notes || [],
    rooms: [],
    startedAt: kstYmd(b.startedAt),
    readMinutes: b.readMinutes || 0, // 이 책에 읽은 시간과 기록 수는 서버가 센다
    readCount: b.readCount || 0,
  };
  if (b.status !== 'READING')
    Object.assign(book, { rating: b.rating || 0, review: b.oneLineReview || '', finishedAt: kstYmd(b.finishedAt) });
  return book;
}

// 로그인한 뒤(와 새로고침 때) 서버의 책·메모로 화면 상태를 채운다. 데모 책은 사라진다.
async function loadBooks() {
  const [reading, done, dropped, later] = await Promise.all(
    ['READING', 'DONE', 'DROPPED', 'LATER'].map((s) => API.get('/books?status=' + s)),
  );
  const withNotes = async (b) => bookFromServer(b, (await API.get('/books/' + b.id + '/notes')).slice().reverse()); // 서버는 새 메모부터 준다
  const byDate = (x, y) => new Date(x.finishedAt) - new Date(y.finishedAt);
  S.reading = reading[0] ? await withNotes(reading[0]) : null;
  S.finished = await Promise.all(done.sort(byDate).map(withNotes));
  S.dropped = await Promise.all(dropped.sort(byDate).map(withNotes));
  S.later = later.map((b) => ({ ...bookFromServer(b, []), addedAt: kstYmd(b.startedAt) }));
  save();
  render();
  if (panelOpen) renderPanel();
}

// 나중에 읽을 책을 소파에 올린다. 서버가 같은 책(번호)을 읽는 중으로 바꾸고, 공유방 기록은 그 책에 그대로 남는다
async function serverLaterToSofa(lb) {
  if (BOOK_BUSY.start) return;
  BOOK_BUSY.start = true;
  try {
    const b = await API.post('/books/' + lb.id + '/start');
    S.later = S.later.filter((x) => x.id !== lb.id);
    S.reading = { ...bookFromServer(b, lb.notes || []), rooms: lb.rooms || [] };
    save();
    closePanel();
    render();
    toast('소파에 『' + b.title + '』' + eulReul(b.title) + ' 올렸어요');
  } catch (e) {
    toast(e.message);
  } finally {
    BOOK_BUSY.start = false;
  }
}

// 책 한 권을 "나중에 읽을 책"에 담는다(공유방 기록·사주방 검색 결과). 서버가 같은 ISBN이면 이미 담긴 책을 돌려준다.
// 같은 책을 담는 중에 또 누르면 무시한다 (광클, 결정 #118)
async function serverAddLaterBook({ title, author, isbn, cover }) {
  const key = 'later:' + (isbn || title);
  if (BOOK_BUSY[key]) return;
  BOOK_BUSY[key] = true;
  try {
    const b = await API.post('/books', {
      title,
      author: author || undefined,
      isbn: isbn || undefined,
      coverUrl: cover || undefined,
      status: 'LATER',
    });
    if (!S.later.some((x) => x.id === b.id)) S.later.push({ ...bookFromServer(b, []), addedAt: kstYmd(b.startedAt) });
    save();
    toast('『' + b.title + '』' + eulReul(b.title) + ' "나중에 읽을 책"에 담았어요');
    renderPanel();
  } catch (e) {
    toast(e.message);
  } finally {
    BOOK_BUSY[key] = false;
  }
}
// 공유방 기록의 책
const serverAddLater = (n) =>
  serverAddLaterBook({ title: roomBook(n), author: n.author, isbn: n.isbn, cover: n.cover });

// 소파에 책 올리기 (제목·저자 확인은 roomAction이 이미 했다)
async function serverAddBook(title, author, totalPages) {
  if (BOOK_BUSY.add) return;
  BOOK_BUSY.add = true;
  try {
    const lb = panelView.laterId ? S.later.find((x) => x.id === panelView.laterId) : null; // 나중에 읽을 책에서 쪽수를 받으러 온 경우
    const b = lb
      ? await API.post('/books/' + lb.id + '/start', { totalPages })
      : await API.post('/books', {
          title,
          author,
          isbn: panelView.isbn || undefined,
          coverUrl: panelView.cover || undefined,
          totalPages,
          currentPage: 0,
        });
    if (lb) S.later = S.later.filter((x) => x.id !== lb.id);
    S.reading = lb ? { ...bookFromServer(b, lb.notes || []), rooms: lb.rooms || [] } : bookFromServer(b, []);
    panelView = {};
    if (S.onboard === 1) S.onboard = 2;
    save();
    render();
    renderPanel();
    toast('소파에 『' + title + '』' + eulReul(title) + ' 올렸어요');
  } catch (e) {
    toast(e.message);
  } finally {
    BOOK_BUSY.add = false;
  }
}

// 현재 쪽·전체 쪽: 입력이 멈추면 한 번만 저장한다
let bookSaveTimer = null,
  bookSavePending = null;
function queueBookSave(r, pageEdited) {
  // 전체 쪽수만 고쳤으면 현재 쪽은 보내지 않는다: 서버가 현재 쪽을 전체 쪽수까지로 자르므로, 전체 쪽수를 한 글자씩 고쳐 쓰는 도중에 읽은 기록이 줄지 않게
  const again = bookSavePending && bookSavePending.id === r.id && bookSavePending.pageEdited;
  bookSavePending = { id: r.id, currentPage: r.page, totalPages: r.totalPages, pageEdited: !!(pageEdited || again) };
  clearTimeout(bookSaveTimer);
  bookSaveTimer = setTimeout(flushBookSave, BOOK_SAVE_DELAY);
}
async function flushBookSave() {
  clearTimeout(bookSaveTimer);
  const p = bookSavePending;
  bookSavePending = null;
  if (!p) return;
  const body = { totalPages: p.totalPages };
  if (p.pageEdited) body.currentPage = p.currentPage == null ? 0 : p.currentPage; // 칸을 비우면 0쪽: 안 보내면 서버에 예전 값이 남아 새로고침하면 되살아난다
  try {
    await API.patch('/books/' + p.id, body);
  } catch (e) {
    toast(e.message);
    return false; // 책장 백업은 저장에 실패하면 내려받지 않는다 (account.js)
  }
}

// 메모·인용구 추가: 서버가 정한 현재 쪽·퍼센트를 따른다
async function serverAddNote(content, page) {
  const rd = S.reading;
  if (BOOK_BUSY.note) return;
  BOOK_BUSY.note = true;
  try {
    const n = await API.post('/books/' + rd.id + '/notes', {
      type: panelView.type || 'MEMO',
      content,
      page: page || undefined,
    });
    const raised = page && n.currentPage > (rd.page || 0);
    rd.notes.push(noteFromServer(n));
    rd.page = n.currentPage;
    rd.progress = n.percent == null ? 0 : n.percent;
    panelView.draft = '';
    if (raised) toast(page + '쪽까지 읽은 걸로 기록했어요' + (rd.totalPages ? ' (' + rd.progress + '%)' : ''));
    save();
    render();
    renderPanel();
  } catch (e) {
    toast(e.message);
  } finally {
    BOOK_BUSY.note = false;
  }
}
async function serverDelNote(i) {
  const rd = S.reading,
    n = rd.notes[i];
  if (!n || !n.id || BOOK_BUSY.delNote) return; // 휴지통을 또 누르면 무시한다 (광클, 결정 #118)
  BOOK_BUSY.delNote = true;
  try {
    await API.del('/books/' + rd.id + '/notes/' + n.id);
    rd.notes.splice(rd.notes.indexOf(n), 1); // 지우는 사이 목록이 바뀌어도 그 메모를 뺀다
    save();
    renderPanel();
  } catch (e) {
    toast(e.message);
  } finally {
    BOOK_BUSY.delNote = false;
  }
}
// 완독·포기: 서버가 먼저 받아들여야 소파에서 책장으로 옮긴다
async function serverEndBook(kind, rating, review) {
  const r = S.reading;
  if (!r || BOOK_BUSY.end) return;
  BOOK_BUSY.end = true;
  try {
    await flushBookSave(); // 입력 중이던 쪽수를 먼저 저장한다
    const b = await API.post(
      '/books/' + r.id + (kind === 'finish' ? '/finish' : '/drop'),
      kind === 'finish' ? { rating: rating || undefined, oneLineReview: review || undefined } : {},
    );
    if (S.session) {
      if (pipWin) pipDone(Math.floor((Date.now() - S.session.startedAt) / 60000));
      S.session = null; // 켜져 있던 스탠드는 서버가 같이 껐다. 시간은 서버 값으로 다시 받는다
    }
    refreshToday().catch(() => {});
    (kind === 'finish' ? S.finished : S.dropped).push({ ...bookFromServer(b, r.notes), rooms: r.rooms || [] });
    S.reading = null;
    panelView = {};
    calRefresh(); // 완독 수·독서한 날이 바뀐다 (calendar.js)
    save();
    closePanel();
    render();
    if (kind === 'finish') {
      if (G3) G3.flash('shelf');
      toast('『' + r.title + '』' + eulReul(r.title) + ' 책장에 꽂았어요');
    } else toast('소파를 비웠어요');
  } catch (e) {
    toast(e.message);
  } finally {
    BOOK_BUSY.end = false;
  }
}
