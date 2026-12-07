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
// 추천에 붙일 수 있는 내 문구: 한줄평, 그다음 새 기록부터
const myPhrases = (b) => [
  ...(b.review ? [['한줄평', b.review]] : []),
  ...(b.notes || []).slice().reverse().map((n) => [n.type === 'QUOTE' ? '인용구' : '메모', n.content]),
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
  return `<div class="neighbor-gift">${bthumb(g.book)}<div><b>『${esc(g.book.title)}』</b><p class="muted">${esc(g.book.author || '')}</p></div></div>`;
}
// 함께 보낸 문구. 버튼 옆 좁은 칸이 아니라 카드 전체 폭에 둔다
const giftMessage = (g) => (g.book.message ? `<p class="gift-msg">“${esc(g.book.message)}”</p>` : '');
function neighborShelfPanel() {
  const n = neighborNow();
  if (!n) return head('이웃집');
  // 친구가 아닌 이웃의 집에도 책을 추천할 수 있고(결정 #114), 아래에 그 자리에서 보내는 [친구 요청]이 붙는다 (결정 #113)
  const fr =
    API.enabled && NB_GUEST && NB_GUEST.friend === false
      ? `<div class="row nbfr"><span class="muted grow">${esc(n.name)}님과는 아직 친구가 아니에요</span>${frAskButton(NB_GUEST.pid, '친구 요청 보내기')}</div>`
      : '';
  return neighborShelfBody(n) + fr;
}
// 집 주인이 다 읽은 책 구경 (서버 연결 모드, 결정 #115). 추천 칸 위에 둔다
function nbOwnerBooks(n) {
  const list = API.enabled && NB_GUEST && NB_GUEST.books;
  if (!list) return '';
  if (!list.length) return `<p class="muted">${esc(n.name)}님은 아직 다 읽은 책이 없어요.</p>`;
  return (
    `<label>${esc(n.name)}님이 읽은 책 ${list.length}권</label><div class="nbread">` +
    list
      .map((b) => `<div class="nbrow">${bthumb(bookFromRec(b))}<div class="grow"><b>『${esc(b.title)}』</b><div class="muted">${esc(b.author || '')}</div></div></div>`)
      .join('') +
    '</div>'
  );
}
function neighborShelfBody(n) {
  const gift = S.recommendations[n.id];
  if (API.enabled && n.occupied && !gift)
    return head(esc(n.name) + '의 책장') + nbOwnerBooks(n) + '<p>이미 책이 꽂혀 있어요. 집 주인이 확인하면 다시 추천할 수 있어요.</p>';
  if (gift)
    return (
      head(esc(n.name) + '의 책장') + nbOwnerBooks(n) +
      giftCard(gift) +
      giftMessage(gift) +
      `<p class="muted">책장 아래 칸에 꽂아 두었어요. 집 주인이 확인하면 다시 한 권을 추천할 수 있어요.</p>` +
      (API.enabled
        ? '' // 집 주인 확인을 재현하는 도구는 체험판에만 있다
        : panelView.ownerPreview
          ? `<div class="card"><b>집 주인이 되어 책 확인하기</b><p>추천받은 책을 확인했어요. 아래 칸을 비울까요?</p><button class="primary" data-act="giftRead" data-house="${n.id}">확인했어요</button></div>`
          : `<details class="neighbor-demo"><summary>테스트 도구</summary><p class="muted">체험판에서는 집 주인의 확인을 직접 재현할 수 있어요.</p><button data-act="giftOwner">집 주인 시점으로 보기</button></details>`)
    );
  const books = recommendedBooks();
  const pick = books.find((b) => b.key === panelView.pick);
  if (pick) {
    const phrases = myPhrases(pick.book);
    const opt = (i, label, text) =>
      `<button class="phrase${(panelView.msg ?? -1) === i ? ' on' : ''}" data-act="giftMsg" data-i="${i}" aria-pressed="${(panelView.msg ?? -1) === i}"><span class="muted">${label}</span>${text}</button>`;
    return (
      head(esc(n.name) + '의 책장') +
      `<div class="neighbor-choice">${bthumb(pick.book)}<div class="grow"><b>『${esc(pick.book.title)}』</b><div class="muted">${esc(pick.book.author || '')}</div></div></div>` +
      `<label>함께 보낼 문구</label>` +
      opt(-1, '', '문구 없이 책만') +
      phrases.map(([label, text], i) => opt(i, label, esc(text))).join('') +
      `<div class="row foot" style="margin-top:14px"><button data-act="giftBack">뒤로</button><button class="primary grow" data-act="giftSend">책 꽂기</button></div>`
    );
  }
  return (
    head(esc(n.name) + '의 책장') + nbOwnerBooks(n) +
    `<p>추천하고 싶은 책을 아래 칸에 꽂아 두세요. 집 주인에게 내 닉네임이 함께 보여요.</p><p class="muted">읽는 중이거나 다 읽은 책만 추천할 수 있어요. 한 집에 확인 전까지 한 권만 둘 수 있어요.</p>` +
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
function putRecommendation(key, message) {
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
    serverPutRecommendation(n, chosen.book, message); // 서버가 받아들이면 아래 칸에 보인다
    return true;
  }
  const b = chosen.book;
  S.recommendations[n.id] = {
    from: 'me',
    book: { title: b.title, author: b.author || '', cover: b.cover || '', isbn: b.isbn || '', message: message || '' },
    at: Date.now(),
  };
  save();
  closePanel();
  render();
  if (G3) G3.animateGift();
  toast('책장 아래 칸에 책을 꽂아 두었어요');
  return true;
}
// 추천받은 책이 이미 내 책(소파·책장·나중에 읽을 책)에 있는가: 같은 ISBN이나 같은 제목
const ownsBook = (bk) =>
  [S.reading, ...S.finished, ...S.dropped, ...S.later].some(
    (x) => x && ((bk.isbn && x.isbn === bk.isbn) || rcKey(x.title) === rcKey(bk.title)),
  );
// 받은 추천은 확인할 때 "나중에 읽을 책"에 담을 수 있다. 그냥 확인하면 사라진다 (결정 #121)
function incomingGiftHtml() {
  const g = S.recommendations.me;
  if (!g) return '';
  const mine = ownsBook(g.book);
  // 책(표지·제목·저자)과 같은 줄 오른쪽에 버튼을 세로로 둔다. 자리가 좁아 짧게 쓰고 원래 이름은 aria-label·title에 (결정 #123)
  const btn = (attrs, short, full) => `<button ${attrs} aria-label="${full}" title="${full}">${short}</button>`;
  return `<div class="card"><b>${API.enabled && g.from ? esc(g.from) + '님이 꽂아 둔 책' : '이웃이 꽂아 둔 책'} ✦</b><div class="row gift-row"><div class="grow">${giftCard(g)}${mine ? '<p class="muted" style="margin:0">이미 내 책에 있어요.</p>' : ''}</div><div class="gift-acts">${mine ? '' : btn('class="primary" data-act="giftLater"', '담기', '나중에 읽을 책에 담기')}${btn('data-act="giftRead" data-house="me"', '확인', mine ? '확인했어요' : '담지 않고 확인만')}</div></div>${giftMessage(g)}</div>`;
}
function neighborAction(act, b) {
  if (act === 'giftPut') {
    const chosen = recommendedBooks().find((x) => x.key === b.dataset.key);
    if (chosen && myPhrases(chosen.book).length) {
      panelView = { pick: chosen.key }; // 남긴 문구가 있으면 고르는 화면을 먼저 보여 준다 (결정 #135)
      renderPanel();
    } else putRecommendation(b.dataset.key);
    return true;
  }
  if (act === 'giftMsg') {
    panelView.msg = Number(b.dataset.i);
    renderPanel();
    return true;
  }
  if (act === 'giftBack') {
    panelView = {};
    renderPanel();
    return true;
  }
  if (act === 'giftSend') {
    const chosen = recommendedBooks().find((x) => x.key === panelView.pick);
    const phrase = chosen && myPhrases(chosen.book)[panelView.msg ?? -1];
    putRecommendation(panelView.pick, phrase ? phrase[1] : '');
    return true;
  }
  if (act === 'giftOwner') {
    if (VIEW === 'neighbor' && panelOpen === 'neighborShelf') {
      panelView.ownerPreview = true;
      renderPanel();
    }
    return true;
  }
  if (act === 'giftLater') {
    const g = S.recommendations.me;
    if (!g || !(VIEW === 'room' && panelOpen === 'shelf')) return true;
    if (API.enabled) {
      serverRecommendationToLater(); // 서버의 내 책에 LATER로 담고 나서 확인한다 (neighbor-server.js)
      return true;
    }
    S.later.push({ id: Date.now(), ...g.book, addedAt: ymd(), notes: [], rooms: [] });
    delete S.recommendations.me;
    save();
    render();
    renderPanel();
    toast('『' + g.book.title + '』' + eulReul(g.book.title) + ' "나중에 읽을 책"에 담았어요');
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
