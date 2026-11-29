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
  loadLetters(); // 따로 받는다: 실패해도 책장은 그대로 보인다
}

// 책갈피 편지 (결정 #108): 이웃이 추천 책에 끼운 "N쪽에 열리는" 쪽지. 열림·내용은 서버가 정하고, 열리기 전에는 내용이 오지 않는다.
// 메모리에만 둔다(S·localStorage에 넣지 않는다): 서버가 기준이라 이관할 것도 없다.
let LETTERS = [];
async function loadLetters() {
  if (!API.enabled || !API.token) return;
  try {
    LETTERS = (await API.get('/me/letters')) || [];
  } catch (e) {
    return; // 조용히 넘긴다: 다음 쪽수 저장·새로 고침 때 다시 받는다
  }
  render();
  if (panelOpen) renderPanel();
}
const letterOf = (bookId) => LETTERS.find((l) => l.bookId === bookId) || null;
const letterNew = () => API.enabled && LETTERS.some((l) => l.opened && !l.read);
// 책 상세(소파·책장)의 편지 줄. 열린 편지를 처음 보이면 읽음으로 보내 노란 별을 끈다(이번 화면에는 별을 남긴다)
function letterHtml(book) {
  const l = book && API.enabled ? letterOf(book.id) : null;
  if (!l) return '';
  if (!l.opened)
    return `<div class="letter"><b>📖 ${esc(l.fromNickname)}님의 책갈피 편지</b><p class="muted">${l.page}쪽에서 열려요 (지금 ${book.page || 0}쪽)</p></div>`;
  if (!l.read && !l.sent) {
    l.sent = true;
    API.post('/me/letters/' + l.id + '/read')
      .then(() => {
        l.read = true;
        render();
      })
      .catch(() => (l.sent = false));
  }
  return `<div class="letter"><b>📖 ${esc(l.fromNickname)}님이 ${l.sentPage}쪽에 끼워 둔 편지${l.read ? '' : ' <span class="vstar" aria-label="새 편지">✦</span>'}</b><p class="letter-text">${esc(l.content)}</p></div>`;
}
// 창문 소식 맨 위: 열렸는데 아직 안 읽은 편지
function letterNewsHtml() {
  const books = [S.reading, ...S.finished, ...S.dropped, ...S.later].filter(Boolean);
  return LETTERS.filter((l) => l.opened && !l.read)
    .map((l) => {
      const b = books.find((x) => x.id === l.bookId);
      return b
        ? `<div class="card"><b>책갈피 편지가 열렸어요 <span class="vstar">✦</span></b><div class="row"><span class="grow">『${esc(b.title)}』 · ${esc(l.fromNickname)}님</span><button data-act="letterOpen" data-id="${b.id}">읽기</button></div></div>`
        : '';
    })
    .join('');
}

// 소파에 책 올리기 (제목·저자 확인은 roomAction이 이미 했다)
// later: 책장의 [소파에 올리기]로 올리는 나중에 읽을 책. 서버가 같은 책(id)을 읽는 중으로 바꿔 이어진 책갈피 편지가 따라온다 (결정 #108)
async function serverAddBook(title, author, totalPages, later) {
  if (BOOK_BUSY.add) return;
  BOOK_BUSY.add = true;
  try {
    const b = await API.post('/books', {
      title,
      author,
      isbn: (later ? later.isbn : panelView.isbn) || undefined,
      coverUrl: (later ? later.cover : panelView.cover) || undefined,
      totalPages: totalPages || undefined,
      currentPage: 0,
      laterBookId: later ? later.id : undefined,
    });
    S.reading = bookFromServer(b, []);
    if (later) {
      S.reading.rooms = later.rooms || [];
      S.later = S.later.filter((x) => x.id !== later.id);
    }
    panelView = {};
    if (S.onboard === 1) S.onboard = 2;
    save();
    render();
    if (later) closePanel();
    else renderPanel();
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
function queueBookSave(r) {
  bookSavePending = { id: r.id, currentPage: r.page, totalPages: r.totalPages };
  clearTimeout(bookSaveTimer);
  bookSaveTimer = setTimeout(flushBookSave, BOOK_SAVE_DELAY);
}
async function flushBookSave() {
  clearTimeout(bookSaveTimer);
  const p = bookSavePending;
  bookSavePending = null;
  if (!p) return;
  const body = { totalPages: p.totalPages };
  if (p.currentPage != null) body.currentPage = p.currentPage;
  try {
    await API.patch('/books/' + p.id, body);
    loadLetters(); // 쪽수가 올라 책갈피 편지가 열렸을 수 있다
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
    if (raised) loadLetters();
  } catch (e) {
    toast(e.message);
  } finally {
    BOOK_BUSY.note = false;
  }
}
async function serverDelNote(i) {
  const rd = S.reading,
    n = rd.notes[i];
  if (!n || !n.id) return;
  try {
    await API.del('/books/' + rd.id + '/notes/' + n.id);
    rd.notes.splice(i, 1);
    save();
    renderPanel();
  } catch (e) {
    toast(e.message);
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
    if (S.session) endSession(Date.now(), 'FINISH', true);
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
