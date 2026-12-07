// 이웃집 책 추천 · 서버 연결 모드(?api=)에서는 마을의 집에 친구가 살고, 추천은 서버가 친구에게만 허용한다 (결정 #107).
// 친구가 8명보다 적으면 남는 집에 무작위 이웃(GET /neighbors/random)이 살고, 마을에 들어올 때마다 새로 섞는다.
// 친구가 아닌 이웃의 집에도 들어가 보고 [친구 요청]을 보낼 수 있다 (결정 #113).
// ?api가 없으면 아무것도 하지 않는다(체험판 이웃·추천이 그대로 동작).
// 집 8채의 주인은 친구가 된 순서(서버 GET /friends 순서)의 앞 8명이다. 친구가 적으면 남는 집은 빈 집이다.
// 마을에 들어갈 때마다 친구 목록을 새로 받아 집에 적용하고(장면의 이름표와 같은 사람이어야 해서), 마을에 있는 동안에는 바꾸지 않는다.
// 9번째 이후 친구는 친구 창의 [집 방문]으로 간다(집 칸을 바꿔 끼우지 않는다). 방문은 지도 집과 목록 모두 공개 번호로 serverVisitHouse를 지난다.
// 내 집에 온 추천은 서버에서 받아 와 보여 주고, [확인했어요]는 서버가 받아들인 뒤 지운다. 친구를 지워도 이미 받은 추천은 남는다.
const HOUSE = { next: null, at: 0, err: false, p: null }; // at: 마지막으로 명단을 받은 시각
const NB_EMPTY = '빈 집';
let incomingTimer = null;

// 다음에 마을에 들어갈 때 쓸 집 주인 명단을 서버의 친구 목록에서 받아 둔다
function refreshNeighborHouses() {
  if (HOUSE.p) return HOUSE.p;
  HOUSE.p = pickNeighborHouses().finally(() => {
    HOUSE.p = null;
  });
  return HOUSE.p;
}
async function pickNeighborHouses() {
  if (!API.token || !S.user) return;
  await loadFriends(); // friends.js
  HOUSE.err = FR.err || FR.list === null; // 못 받았으면 0명이 아니라 "불러오지 못함"이다
  let others = [];
  const empty = HOUSE.err ? NEIGHBORS.length : Math.max(0, NEIGHBORS.length - FR.list.length);
  if (empty) others = await API.get('/neighbors/random?limit=' + empty).catch(() => []); // 못 받으면 빈 집으로
  const friends = HOUSE.err ? [] : FR.list.slice(0, NEIGHBORS.length).map((p) => ({ pid: p.publicId, name: p.nickname, friend: true }));
  const rest = others.map((p) => ({ pid: p.publicId, name: p.nickname, friend: false }));
  HOUSE.next = NEIGHBORS.map((_, i) => friends.concat(rest)[i] || null);
  HOUSE.at = Date.now(); // 못 받아도 마을은 열린다(빈 집으로 보이고, 누르면 친구 창에서 다시 시도한다)
}
// 마을 장면을 만들기 직전에 부른다: 명단을 집에 적용한다 (village.js의 enterVillage)
function applyNeighborHouses() {
  const list = HOUSE.next || NEIGHBORS.map(() => null);
  NEIGHBORS.forEach((n, i) => {
    n.pid = list[i] ? list[i].pid : null;
    n.name = list[i] ? list[i].name : NB_EMPTY;
    n.friend = !!(list[i] && list[i].friend);
    n.gone = false;
  });
}
// 친구를 지웠거나 서버가 친구가 아니라고 했다: 그 집은 이름표가 남아도 바로 방문할 수 없고, 다음 입장 때 다시 배치한다
function markHouseGone(pid) {
  NEIGHBORS.forEach((n) => {
    if (n.pid === pid) {
      n.pid = null;
      n.gone = true;
    }
  });
}

const bookFromRec = (b) => ({ title: b.title, author: b.author || '', cover: b.coverUrl || '', isbn: b.isbn || '', message: b.message || '' });

// 지도의 집을 눌렀다: 친구가 사는 집만 들어간다
function serverVisitNeighbor(id) {
  const n = NEIGHBORS.find((x) => x.id === id);
  if (!n) return;
  if (n.pid) return visitFriend(n.pid);
  if (n.gone) return toast('친구 목록에서 삭제한 이웃이에요');
  if (HOUSE.err) {
    toast('친구 목록을 불러오지 못했어요');
    return openFriends('list'); // 친구 창의 [다시 시도]와 [집 방문]
  }
  toast('아직 아무도 살지 않는 집이에요'); // 사는 사람이 있는 집(친구가 아니어도)은 위에서 방문으로 간다
  openFriends(FR.list && FR.list.length ? 'add' : 'list');
}
// 서버에 그 집을 묻는다(친구가 아니면 403, 없는 번호는 404). 실패하면 문구를 보이고 null
async function serverHouseInfo(pid) {
  try {
    return await API.get('/neighbors/' + encodeURIComponent(pid));
  } catch (e) {
    toast(e.message);
    if (e.status === 403 || e.status === 404) {
      markHouseGone(pid);
      loadFriends();
    }
    return null;
  }
}
// 방문 대상은 집 칸이 아니라 공개 번호로 정한다: 추천 표시도 공개 번호 키로 둔다
function enterFriendHouse(pid, info) {
  const slot = NEIGHBORS.find((x) => x.pid === pid);
  NB_GUEST = { id: pid, pid, name: info.nickname, occupied: !!info.occupied, house: slot ? slot.house : null, friend: info.friend !== false, books: info.books || [] };
  if (!NB_GUEST.friend && frRelation(pid) === 'FRIEND') loadFriends(); // 그 사이 친구가 아니게 됐다: [친구 요청] 자리를 맞춘다
  if (info.mine && info.book) S.recommendations[pid] = { from: 'me', book: bookFromRec(info.book), at: Date.now() };
  else delete S.recommendations[pid];
  enterNeighborHouse(pid);
}
// 친구 집 방문(지도 집·친구 창의 [집 방문] 공통). 내 방에서는 서버에 먼저 확인한 뒤 마을에 들어가 그 집으로 간다
let visitBusy = false;
async function visitFriend(pid) {
  if (visitBusy || !pid || (VIEW !== 'village' && VIEW !== 'room')) return;
  visitBusy = true;
  try {
    const from = VIEW,
      info = await serverHouseInfo(pid);
    if (!info || VIEW !== from) return;
    if (from === 'village') return enterFriendHouse(pid, info);
    closePanel();
    enterVillage(() => enterFriendHouse(pid, info));
  } finally {
    visitBusy = false;
  }
}

// 책 꽂기: 서버가 받아들이면(한 집에 하나, 읽는 중·완독만) 아래 칸에 보인다
let recBusy = false; // 책 꽂기·추천 확인을 또 누르면 무시한다 (광클, 결정 #118)
async function serverPutRecommendation(n, book, message) {
  if (recBusy) return;
  recBusy = true;
  try {
    const r = await API.post('/neighbors/' + encodeURIComponent(n.pid) + '/recommendation', { bookId: book.id, message: message || undefined });
    S.recommendations[n.id] = { from: 'me', book: bookFromRec(r.book), at: Date.now() };
    n.occupied = true;
    save();
    closePanel();
    render();
    if (G3) G3.animateGift();
    toast('책장 아래 칸에 책을 꽂아 두었어요');
  } catch (e) {
    toast(e.message);
    if (e.status === 403) {
      // 그 사이 친구가 아니게 됐다: 추천 창을 닫고 마을로 돌아간다
      markHouseGone(n.pid);
      closePanel();
      leaveNeighbor();
      loadFriends();
      return;
    }
    if (e.status === 409) {
      n.occupied = true; // 그 사이 다른 이웃이 먼저 꽂았다
      renderPanel();
    }
  } finally {
    recBusy = false;
  }
}

// 내 집에 도착한 추천을 서버에서 받아 온다 (없으면 204)
async function loadIncomingRecommendation() {
  if (!API.enabled || !API.token) return;
  try {
    const r = await API.get('/me/recommendation');
    if (!r) delete S.recommendations.me;
    else S.recommendations.me = { from: r.fromNickname, book: bookFromRec(r.book), at: Date.parse(r.createdAt) };
    save();
    render();
    if (panelOpen === 'shelf') renderPanel();
  } catch (e) {
    // 조용히 넘긴다: 다음에 다시 확인한다
  }
}
// 집 주인이 [확인했어요]: 서버가 받아들인 뒤 아래 칸을 비운다
async function serverConfirmRecommendation() {
  if (recBusy) return;
  recBusy = true;
  try {
    await API.post('/me/recommendation/confirm');
    delete S.recommendations.me;
    save();
    render();
    renderPanel();
    toast('추천받은 책을 확인했어요. 아래 칸을 비웠어요');
  } catch (e) {
    toast(e.message);
    if (e.status === 404) loadIncomingRecommendation(); // 이미 확인된 추천이었다
  } finally {
    recBusy = false;
  }
}
// 받은 추천을 "나중에 읽을 책"에 담고 확인한다 (결정 #121). 담기가 실패하면 확인하지 않아 추천이 그대로 남는다.
// 서버는 같은 ISBN의 나중에 읽을 책이 있으면 그 책을 돌려주므로 다시 눌러도 겹치지 않는다
async function serverRecommendationToLater() {
  const g = S.recommendations.me;
  if (recBusy || !g) return;
  recBusy = true;
  try {
    const bk = g.book,
      b = await API.post('/books', { title: bk.title, author: bk.author || undefined, isbn: bk.isbn || undefined, coverUrl: bk.cover || undefined, status: 'LATER' });
    if (!S.later.some((x) => x.id === b.id)) S.later.push({ ...bookFromServer(b, []), addedAt: kstYmd(b.startedAt) });
    save();
    try {
      await API.post('/me/recommendation/confirm');
    } catch (e) {
      if (e.status !== 404) throw e; // 이미 확인된 추천이었다: 담은 것으로 충분하다
    }
    delete S.recommendations.me;
    save();
    render();
    renderPanel();
    toast('『' + b.title + '』' + eulReul(b.title) + ' "나중에 읽을 책"에 담았어요');
  } catch (e) {
    toast(e.message);
  } finally {
    recBusy = false;
  }
}
// 내 방에 있는 동안 이웃이 책을 꽂았는지 가끔 확인한다
function startIncomingWatch() {
  if (incomingTimer) return;
  incomingTimer = setInterval(() => {
    if (VIEW === 'room') loadIncomingRecommendation();
  }, 30000);
}
document.addEventListener('visibilitychange', () => {
  if (API.enabled && document.visibilityState === 'visible') loadIncomingRecommendation();
});
