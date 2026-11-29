// 이웃집 방문과 책 추천. 실제 계정 간 전송은 서버 연결 뒤 제공한다.
const NEIGHBORS = [
  ['나무', 7.2, 0.6, 1.8, 1.6, 1.4, '#d8b27a', '#7d9a6a', 2, 43],
  ['달빛', 11, 0.5, 1.5, 1.3, 1.3, '#caa070', '#a8663d', 1, 47],
  ['구름', 14.6, 0.6, 1.9, 1.7, 1.5, '#d3ad78', '#6f8fa8', 2, 53],
  ['바다', 18.4, 0.5, 1.6, 1.4, 1.3, '#c99e68', '#a85d4a', 1, 59],
  ['모래', 22, 0.6, 1.8, 1.6, 1.4, '#d8b27a', '#8a7aa8', 2, 61],
  ['하늘', 25.8, 0.6, 1.7, 1.5, 1.4, '#d3ad78', '#7a9a6a', 2, 67],
  ['바람', 29.6, 0.5, 1.5, 1.4, 1.3, '#c99e68', '#a8663d', 1, 71],
  ['여울', 33.2, 0.6, 1.7, 1.5, 1.4, '#d8b27a', '#6f8fa8', 2, 73],
].map(([name, ...house], i) => ({ id: 'neighbor-' + i, name, house }));
let visitingNeighbor = null;
let NB_GUEST = null; // 서버 연결 모드에서 방문 중인 친구 {id: 공개 번호, pid, name, occupied, house(지도 집이 없으면 null)} (neighbor-server.js)
const nbFind = (id) => (NB_GUEST && NB_GUEST.id === id ? NB_GUEST : NEIGHBORS.find((n) => n.id === id));
const neighborNow = () => nbFind(visitingNeighbor);
const recommendedBooks = () => [
  ...(S.reading ? [{ key: 'reading', book: S.reading, status: '읽는 중' }] : []),
  ...S.finished.map((b) => ({ key: 'finished:' + b.id, book: b, status: '완독' })),
];
const currentGift = () => S.recommendations[VIEW === 'neighbor' ? visitingNeighbor : 'me'] || null;

function visitNeighbor(id) {
  if (API.enabled) {
    if (VIEW === 'village') serverVisitNeighbor(id); // 사는 사람이 있는 집만, 서버에서 집 정보를 받은 뒤 들어간다 (neighbor-server.js)
    return;
  }
  enterNeighborHouse(id);
}
function enterNeighborHouse(id) {
  const n = nbFind(id);
  if (!n || VIEW !== 'village') return;
  closePanel();
  visitingNeighbor = id;
  VIEW = 'neighbor';
  L = ROOM_L || LAY[MQ.matches ? 'tall' : 'wide'];
  Object.assign(sim, { x: 2.3, z: 1.1, y: 0, rot: Math.PI / 4, mode: 'idle', after: null, mv: 0, sit: 0, k: 0 });
  if (G3) G3.setView('neighbor');
  buildSr();
  render();
}
function leaveNeighbor() {
  if (VIEW !== 'neighbor') return;
  const n = neighborNow();
  closePanel();
  VIEW = 'village';
  L = VIL;
  visitingNeighbor = null;
  Object.assign(sim, {
    x: n.house ? n.house[0] + n.house[2] / 2 : VIL.start[0], // 지도에 집이 없는 친구(9번째 이후)는 마을 입구로 나온다
    z: n.house ? n.house[1] + n.house[3] + 0.8 : VIL.start[1],
    y: 0,
    mode: 'idle',
    after: null,
    mv: 0,
    sit: 0,
    k: 0,
  });
  if (G3) G3.setView('village');
  buildSr();
  render();
}
function openNeighbor(f) {
  if (f === 'door') {
    leaveNeighbor();
    return;
  }
  if (f !== 'shelf') {
    toast('이웃집 책장을 눌러 책을 추천해 보세요');
    return;
  }
  panelOpen = 'neighborShelf';
  panelView = {};
  renderPanel();
  backdrop.classList.add('open');
  focusPanel();
  walkTo(2, 1.1);
}
function giftCard(g) {
  return (
    `<div class="neighbor-gift">${bthumb(g.book)}<div><b>『${esc(g.book.title)}』</b><p class="muted">${esc(g.book.author || '')}</p></div></div>` +
    (g.letterPage ? `<p class="muted">📖 ${g.letterPage}쪽에 열리는 책갈피 편지가 끼워져 있어요</p>` : '')
  );
}
// 책갈피 편지 상자 (결정 #108, 서버 연결 모드만): 비워 두면 편지 없이 꽂는다. 아래 [책 꽂기]가 이 칸을 함께 보낸다
const letterBoxHtml = () =>
  API.enabled
    ? `<details class="letter-box"${panelView.letterOpen ? ' open' : ''}><summary>책갈피 편지 끼우기 (선택)</summary>
       <p class="muted">친구가 이 쪽까지 읽으면 열려요. 그 전에는 쪽수만 보여요. 보낸 뒤에는 고칠 수 없어요.</p>
       <div class="row"><input id="lpPage" type="number" min="1" inputmode="numeric" placeholder="열릴 쪽" style="width:96px"><span class="muted">쪽에 도착하면</span></div>
       <textarea id="lpText" maxlength="300" placeholder="그 쪽을 읽은 친구에게 남길 말 (300자까지)" style="margin-top:6px"></textarea></details>`
    : '';
function neighborShelfPanel() {
  const n = neighborNow();
  if (!n) return head('이웃집');
  const gift = S.recommendations[n.id];
  if (API.enabled && n.occupied && !gift)
    return head(esc(n.name) + '의 책장') + '<p>이미 책이 꽂혀 있어요. 집 주인이 확인하면 다시 추천할 수 있어요.</p>';
  if (gift)
    return (
      head(esc(n.name) + '의 책장') +
      giftCard(gift) +
      `<p class="muted">책장 아래 칸에 꽂아 두었어요. 집 주인이 확인하면 다시 한 권을 추천할 수 있어요.</p>` +
      (API.enabled
        ? '' // 집 주인 확인을 재현하는 도구는 체험판에만 있다
        : panelView.ownerPreview
          ? `<div class="card"><b>집 주인이 되어 책 확인하기</b><p>추천받은 책을 확인했어요. 아래 칸을 비울까요?</p><button class="primary" data-act="giftRead" data-house="${n.id}">확인했어요</button></div>`
          : `<details class="neighbor-demo"><summary>테스트 도구</summary><p class="muted">체험판에서는 집 주인의 확인을 직접 재현할 수 있어요.</p><button data-act="giftOwner">집 주인 시점으로 보기</button></details>`)
    );
  const books = recommendedBooks();
  return (
    head(esc(n.name) + '의 책장') +
    `<p>추천하고 싶은 책을 아래 칸에 꽂아 두세요. 집 주인에게 내 닉네임이 함께 보여요.</p><p class="muted">읽는 중이거나 다 읽은 책만 추천할 수 있어요. 한 집에 확인 전까지 한 권만 둘 수 있어요.</p>` +
    (books.length ? letterBoxHtml() : '') +
    (books.length
      ? books
          .map(
            ({ key, book, status }) =>
              `<div class="neighbor-choice">${bthumb(book)}<div class="grow"><b>『${esc(book.title)}』</b><div class="muted">${esc(book.author || '')} · ${status}</div></div><button data-act="giftPut" data-key="${esc(key)}">책 꽂기</button></div>`,
          )
          .join('')
      : '<p class="muted">아직 추천할 수 있는 책이 없어요. 내 방 소파에 책을 올리거나 한 권을 완독해 주세요.</p>')
  );
}
function putRecommendation(key) {
  const n = neighborNow(),
    chosen = recommendedBooks().find((b) => b.key === key);
  if (VIEW !== 'neighbor' || !n) return false;
  if (S.recommendations[n.id]) {
    toast('아직 집 주인이 책을 확인하지 않았어요');
    return false;
  }
  if (!chosen) {
    toast('읽는 중이거나 다 읽은 책만 추천할 수 있어요');
    return false;
  }
  if (API.enabled) {
    const pg = document.getElementById('lpPage'),
      tx = document.getElementById('lpText');
    const page = pg && pg.value.trim() ? Math.round(+pg.value) : null,
      text = tx ? tx.value.trim() : '';
    if (!!text !== (page != null)) {
      panelView.letterOpen = true;
      toast('편지와 열릴 쪽수를 함께 적어 주세요');
      return true;
    }
    serverPutRecommendation(n, chosen.book, text ? { letter: text, letterPage: page } : null); // 서버가 받아들이면 아래 칸에 보인다
    return true;
  }
  const b = chosen.book;
  S.recommendations[n.id] = {
    from: 'me',
    book: { title: b.title, author: b.author || '', cover: b.cover || '', isbn: b.isbn || '' },
    at: Date.now(),
  };
  save();
  closePanel();
  render();
  if (G3) G3.animateGift();
  toast('책장 아래 칸에 책을 꽂아 두었어요');
  return true;
}
function incomingGiftHtml() {
  const g = S.recommendations.me;
  return g
    ? `<div class="card"><b>${API.enabled && g.from ? esc(g.from) + '님이 꽂아 둔 책' : '이웃이 꽂아 둔 책'} ✦</b>${giftCard(g)}` +
        (API.enabled
          ? // [나중에 읽을 책에 담기]는 내 책장에 잇고 확인까지 한 번에(결정 #108). 편지는 담아야 열 수 있다
            `<button class="primary" data-act="giftShelve" style="width:100%">나중에 읽을 책에 담기</button>` +
            (g.letterPage ? '<p class="muted">담지 않고 확인하면 편지를 열 수 없어요.</p>' : '') +
            '<button data-act="giftRead" data-house="me" style="width:100%;margin-top:6px">확인했어요</button>'
          : '<button data-act="giftRead" data-house="me">확인했어요</button>') +
        '</div>'
    : '';
}
function neighborAction(act, b) {
  if (act === 'giftPut') {
    putRecommendation(b.dataset.key);
    return true;
  }
  if (act === 'giftShelve') {
    serverShelveRecommendation(); // neighbor-server.js
    return true;
  }
  if (act === 'giftOwner') {
    if (VIEW === 'neighbor' && panelOpen === 'neighborShelf') {
      panelView.ownerPreview = true;
      renderPanel();
    }
    return true;
  }
  if (act === 'giftRead') {
    if (API.enabled && b.dataset.house === 'me') {
      serverConfirmRecommendation(); // 서버가 받아들인 뒤 아래 칸을 비운다
      return true;
    }
    const id = b.dataset.house,
      own = id === 'me' && VIEW === 'room' && panelOpen === 'shelf';
    const preview =
      VIEW === 'neighbor' && id === visitingNeighbor && panelOpen === 'neighborShelf' && panelView.ownerPreview;
    if ((own || preview) && S.recommendations[id]) {
      delete S.recommendations[id];
      save();
      render();
      renderPanel();
      toast('추천받은 책을 확인했어요. 아래 칸을 비웠어요');
    }
    return true;
  }
  return false;
}
function bindNeighborEvents() {
  document.getElementById('neighborExit').addEventListener('click', leaveNeighbor);
}
