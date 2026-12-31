// 테스트용 로더: frontend/index.html을 jsdom(가상 브라우저)에 올린다.
// 3D 라이브러리(three.js)는 올리지 않는다 → 페이지 안에서 G3가 null이 되고, 3D 없이 로직과 패널만 돈다.
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const FILE = process.env.RR_HTML || path.join(__dirname, '..', 'frontend', 'index.html'); // RR_HTML: 테스트가 정말 결함을 잡는지 확인할 때 다른 파일을 가리킨다
const KEY = 'myroom-proto-v1';

// 캔버스 2D 컨텍스트 대용: 무엇을 호출해도 조용히 넘어간다
const noopCtx = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k, v) => ((t[k] = v), true) });

// 테스트가 중간에 실패해도 창(과 페이지의 타이머)을 모두 닫아 프로세스가 끝나게 한다
const opened = [];
const closeAll = () => { for (const w of opened.splice(0)) { try { w.close(); } catch (e) {} } };

// api: fakeServer()를 주면 주소에 ?api=가 붙은 서버 연결 모드로 열고, 페이지의 fetch를 그 가짜 서버로 바꾼다. local: 열기 전에 localStorage에 미리 넣을 값
function load({ state, touch, api, local, dev } = {}) {
  const html = fs.readFileSync(FILE, 'utf8')
    .replace(/<script src="([^"]+)"><\/script>/g, (_, src) => {
      if (src.startsWith('vendor/') || /^https?:/.test(src)) return ''; // 3D 라이브러리 제외
      return '<script>\n' + fs.readFileSync(path.join(path.dirname(FILE), src), 'utf8') + '</script>';
    }) // 실제 HTML의 스크립트 순서대로 읽는다 (파일을 하나라도 빠뜨리면 실패한다)
    .replace(/<script>window\.THREE\|\|document\.write[\s\S]*?<\/script>/, ''); // CDN 대체 로더 제외
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String((e && e.stack) || e)));
  vc.on('error', m => errors.push('console.error: ' + m));
  const dom = new JSDOM(html, {
    // dev: 이름으로 로그인하는 개발용 로그인(&dev=1). 기본은 게스트로 시작
    url: 'http://localhost/' + (api ? '?api=http://api.test' + (dev ? '&dev=1' : '') : ''), runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      if (state) w.localStorage.setItem(KEY, JSON.stringify(state));
      if (local) for (const [k, v] of Object.entries(local)) w.localStorage.setItem(k, v);
      if (api) w.fetch = (url, init) => api.fetch(url, init);
      w.matchMedia = q => ({ matches: /hover: hover/.test(q) && !touch, media: q, addEventListener() {}, removeEventListener() {} });
      w.ResizeObserver = class { observe() {} disconnect() {} };
      if (!w.TextDecoder) w.TextDecoder = TextDecoder; // 접속 인원 스트림(SSE)을 읽을 때 쓴다
      w.HTMLCanvasElement.prototype.getContext = () => noopCtx();
    },
  });
  const w = dom.window;
  opened.push(w);
  return {
    w, doc: w.document, errors,
    ev: code => w.eval(code),                       // 페이지 안의 변수·함수(S, openF, ...)를 직접 읽고 부른다
    click: sel => { const el = w.document.querySelector(sel); if (!el) throw new Error('요소 없음: ' + sel); el.click(); },
    change: (sel, value) => { const el = w.document.querySelector(sel); if (!el) throw new Error('요소 없음: ' + sel); el.value = value; el.dispatchEvent(new w.Event('change', { bubbles: true })); },
    state: () => JSON.parse(w.eval('JSON.stringify(S)')),
    close: () => w.close(),
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
// 한국 시간 기준 오늘 (앱의 달력·완독일과 같은 기준)
const kstToday = () => { const [y, m, d] = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }).split('-').map(Number); return { y, m, d }; };

// 서버를 흉내 낸다. 화면이 서버 응답을 어떻게 다루는지만 본다(진짜 규칙은 백엔드 테스트가 본다). 닉네임 규칙은 서버와 같은 문구를 돌려준다.
const API_BASE = 'http://api.test';
const NICK_RULE = /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9]{1,5}$/;
function fakeServer() {
  const users = {}, tokens = {}, calls = [];
  let seq = 0;
  const res = (status, data) => ({ ok: status < 400, status, json: async () => { if (data === undefined) throw new Error('본문 없음'); return data; } });
  const mk = (label, nickname) => {
    const u = { id: ++seq, publicId: '00000000-0000-4000-8000-' + String(seq).padStart(12, '0'), friendCode: ('CODE' + seq).slice(-6).padStart(6, 'K'), nickname: nickname || '손님', needsNickname: !nickname };
    return (users[label] = u);
  };
  const issue = (u) => { const t = 'tok-' + ++seq; tokens[t] = u; return t; };
  // 책·메모 (서버 규칙을 화면 테스트에 필요한 만큼만 흉내 낸다: 소파는 한 권, 제목 필수, 쪽수는 올라가기만 한다)
  const pct = (b) => (b.totalPages ? Math.min(100, Math.floor((b.currentPage / b.totalPages) * 100)) : null);
  const bookView = (b) => {
    const { notes, ...rest } = b;
    const done = Object.values(users).flatMap((u) => u.sess || []).filter((s) => s.bookId === b.id && s.status === 'DONE');
    return { ...rest, percent: pct(b), readMinutes: done.reduce((a, s) => a + Math.floor((s.endedAt - s.startedAt) / 60000), 0), readCount: done.length };
  };
  const mkBook = (u, o) => {
    const b = { id: ++seq, isbn: o.isbn || null, title: o.title, author: o.author || null, coverUrl: o.coverUrl || null, totalPages: o.totalPages || null,
      currentPage: o.currentPage || 0, status: o.status || 'READING', rating: o.rating || null, oneLineReview: o.oneLineReview || null,
      startedAt: o.startedAt || '2026-11-17T03:00:00Z', finishedAt: o.finishedAt || null, notes: [] };
    (u.books = u.books || []).push(b);
    return b;
  };
  const raise = (b, page) => { if (page != null && page > b.currentPage) b.currentPage = b.totalPages ? Math.min(page, b.totalPages) : page; };
  const srv = {
    calls, users, tokens, down: false,
    guests: {}, // 기기 키 → 계정 (게스트 로그인)
    codes: {}, // 이전 코드 → {user, expires(서버 시각 ms)}
    recovery: {}, // 복구 코드 → 계정 (계정마다 하나, 만료 없음, 결정 #104)
    recs: {}, // 집 주인 번호(user.id) → 확인 전 추천 {id, fromUid, book, at}
    // 친구 관계 (결정 #107): 두 사람 사이 하나 {lo, hi, requester, status: PENDING|ACCEPTED|ENDED, at, acceptedAt, endedAt}
    pairs: [],
    friendsDown: false, // true면 GET /friends가 서버 오류
    pairOf(u1, u2) { const lo = Math.min(u1, u2), hi = Math.max(u1, u2); return srv.pairs.find((p) => p.lo === lo && p.hi === hi); },
    // 두 계정을 친구로 만들어 둔다 (나중에 부른 쪽이 마을의 뒤 집)
    seedFriend(l1, l2) {
      const a = users[l1], b = users[l2], t = srv.now() + srv.pairs.length;
      srv.pairs.push({ lo: Math.min(a.id, b.id), hi: Math.max(a.id, b.id), requester: a.id, status: 'ACCEPTED', at: t, acceptedAt: t });
    },
    seedFriendRequest(fromLabel, toLabel) {
      const a = users[fromLabel], b = users[toLabel];
      srv.pairs.push({ lo: Math.min(a.id, b.id), hi: Math.max(a.id, b.id), requester: a.id, status: 'PENDING', at: srv.now() });
    },
    // fromLabel 계정이 toLabel 계정의 집에 그 계정의 책을 꽂아 둔다
    seedRecommendation(fromLabel, toLabel, bookTitle) {
      const from = users[fromLabel], to = users[toLabel], bk = (from.books || []).find((b) => b.title === bookTitle);
      srv.recs[to.id] = { id: ++seq, fromUid: from.id, book: bk, at: Date.now() + srv.skew };
    },
    rooms: [], // 공유방 (오래된 것부터). parts[0]이 개설자
    // 그 계정이 개설자인 방을 미리 만들어 둔다. o: {kind, title, isbn, max, openAt, hours} (시각은 서버 시각 ms)
    seedRoom(label, o = {}) {
      const u = users[label], open = o.openAt == null ? Date.now() + srv.skew : o.openAt;
      const r = { id: ++seq, kind: o.kind || 'SAME', title: o.title || '같이 읽기', isbn: o.isbn || '9780000000001', openAt: open, closeAt: open + (o.hours || 3) * 3600000, closedAt: null,
        max: o.max || 8, code: o.code || 'INVITE' + seq, vis: o.vis || 'INVITE', bookTitle: o.bookTitle || null, parts: [{ uid: u.id, agreed: false, left: false }] };
      srv.rooms.push(r);
      return r;
    },
    // 그 방에 그 계정의 글을 미리 넣어 둔다 (보관 동의한 참여자여야 함). agoMs: 몇 ms 전
    seedRoomMsg(room, label, content, o = {}) {
      const u = users[label], msg = { id: ++seq, uid: u.id, content, page: o.page == null ? null : o.page, at: Date.now() + srv.skew - (o.agoMs || 0) };
      (room.msgs = room.msgs || []).push(msg);
      return msg;
    },
    // 광장 접속 인원 (GET /plaza/presence, SSE): 연결마다 {user, send}. 누가 오가면 모두에게 명단을 보낸다
    presence: [],
    presenceList() {
      const seen = new Map();
      for (const c of srv.presence) if (!seen.has(c.user.publicId)) seen.set(c.user.publicId, { publicId: c.user.publicId, nickname: c.user.nickname, avatar: {} });
      return [...seen.values()];
    },
    presenceBroadcast() {
      const list = srv.presenceList();
      for (const c of srv.presence) c.send('event:presence\ndata:' + JSON.stringify(list) + '\n\n');
    },
    // 다른 사람이 광장에 들어온 것처럼 연결을 하나 만든다. 돌려준 함수를 부르면 나간다
    joinPlaza(label) {
      const c = { user: users[label], send() {} };
      srv.presence.push(c);
      srv.presenceBroadcast();
      return () => { srv.presence = srv.presence.filter((x) => x !== c); srv.presenceBroadcast(); };
    },
    plaza: [], // 광장 글 (오래된 것부터)
    // 새 광장 글을 연결된 모두에게 밀어 준다 (event: message, 결정 #142)
    plazaPush(msg) {
      for (const c of srv.presence) c.send('event:message\ndata:' + JSON.stringify(msg) + '\n\n');
    },
    // 다른 사람이 지금 말한 것처럼
    sayPlaza(label, content) { srv.plazaPush(srv.seedPlaza(label, content)); },
    // 공유방 알림 연결 (GET /rooms/{id}/events, 결정 #143): 바뀌었다는 것만 보낸다
    roomConns: [],
    roomEvent(room, name) { for (const c of srv.roomConns) if (c.roomId === room.id) c.send('event:' + name + '\ndata:' + room.id + '\n\n'); },
    sayRoom(room, label, content) { const m = srv.seedRoomMsg(room, label, content); srv.roomEvent(room, 'message'); return m; },
    dropRooms() { for (const c of [...srv.roomConns]) c.close(); },
    // 서버가 SSE 연결을 모두 끝낸다 (재시작·30분 만료)
    dropPlaza() { for (const c of [...srv.presence]) if (c.close) c.close(); },
    // 그 계정이 쓴 광장 글을 미리 만들어 둔다. agoMs: 몇 ms 전에 썼는지
    seedPlaza(label, content, agoMs = 0) {
      const u = users[label];
      const msg = { id: ++seq, publicId: u.publicId, nickname: u.nickname, avatar: {}, content, createdAt: new Date(Date.now() + srv.skew - agoMs).toISOString() };
      srv.plaza.push(msg);
      return msg;
    },
    pushKey: 'AQIDBAUGBwgJCgsMDQ4P', // VAPID 공개키(base64url). null이면 서버에 키가 없는 것
    subs: [], // 올라온 푸시 구독
    unsubs: [], // 해제한 구독의 endpoint
    skew: 0, // 서버 시계가 화면 시계보다 앞선 만큼(ms)
    now() { return Date.now() + srv.skew; },
    // 그 계정의 스탠드 세션을 미리 만들어 둔다. startedAt·lastCheckAt·endedAt은 서버 시각(ms), 책은 그 계정의 읽는 책
    seedSession(label, o) {
      const u = users[label], b = (u.books || []).find((x) => x.status === 'READING');
      const s = { id: ++seq, bookId: b.id, status: 'RUNNING', lastCheckAt: o.startedAt, ...o };
      (u.sess = u.sess || []).push(s);
      return s;
    },
    // 이미 가입한 계정과 그 토큰을 만들어 둔다 (재방문·토큰 만료 시나리오용)
    seed(label, nickname) { return issue(mk(label, nickname)); },
    // 그 계정에 책을 미리 만들어 둔다. notes: [{type, content, page}] (오래된 것부터)
    seedBook(label, o) {
      const b = mkBook(users[label], o);
      let n = 0;
      for (const m of o.notes || []) b.notes.push({ id: ++seq, bookId: b.id, type: m.type || 'MEMO', content: m.content, page: m.page == null ? null : m.page, createdAt: '2026-11-17T0' + (n++ % 10) + ':00:00Z' });
      return b;
    },
    async fetch(url, init = {}) {
      const method = init.method || 'GET', path = url.replace(API_BASE, '');
      const body = init.body ? JSON.parse(init.body) : {};
      const auth = (init.headers || {}).Authorization;
      calls.push({ method, path, body: init.body ? body : undefined, auth });
      if (srv.down) throw new TypeError('Failed to fetch');
      if (method === 'POST' && path === '/dev/login') {
        const label = String(body.label == null ? '' : body.label).trim();
        if (!label || label.length > 40) return res(400, { error: 'BAD_LABEL', message: '이름은 1~40자로 적어 주세요' });
        const created = !users[label], u = users[label] || mk(label);
        return res(200, { token: issue(u), expiresAt: '2099-01-01T00:00:00Z', newUser: created, user: { ...u } });
      }
      // 게스트 로그인: 기기 키가 같으면 같은 계정, 처음이면 만든다(srv.guestDown이면 서버 오류, srv.guests로 이미 만든 기기를 볼 수 있다)
      if (method === 'POST' && path === '/auth/guest') {
        if (srv.guestDown) return res(503, { error: 'AUTH_UNAVAILABLE', message: '지금은 시작할 수 없어요' });
        const key = String(body.deviceKey == null ? '' : body.deviceKey);
        if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) return res(400, { error: 'BAD_DEVICE_KEY', message: '기기 키가 올바르지 않아요' });
        const created = !srv.guests[key], u = srv.guests[key] || (srv.guests[key] = mk('guest:' + key));
        return res(200, { token: issue(u), expiresAt: '2099-01-01T00:00:00Z', newUser: created, user: { ...u } });
      }
      // 기기 이전 코드로 들어오기: 코드는 한 번만, 10분 안에. 이 기기 키가 코드의 계정으로 옮겨 온다 (srv.codes: 코드 → {user, expires})
      if (method === 'POST' && path === '/auth/transfer') {
        const code = String(body.code == null ? '' : body.code).toUpperCase().replace(/[\s-]/g, '');
        const key = String(body.deviceKey == null ? '' : body.deviceKey);
        if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) return res(400, { error: 'BAD_CODE', message: '코드는 영문·숫자 8자리예요' });
        if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) return res(400, { error: 'BAD_DEVICE_KEY', message: '기기 키가 올바르지 않아요' });
        const e = srv.codes[code];
        if (!e || e.expires < srv.now()) return res(404, { error: 'INVALID_CODE', message: '코드가 없거나 만료됐어요' });
        delete srv.codes[code];
        srv.guests[key] = e.user;
        return res(200, { token: issue(e.user), expiresAt: '2099-01-01T00:00:00Z', newUser: false, user: { ...e.user } });
      }
      // 복구 코드로 들어오기: 코드는 여러 번 쓸 수 있다. 이 기기 키가 코드의 계정으로 옮겨 온다
      if (method === 'POST' && path === '/auth/recovery') {
        const code = String(body.code == null ? '' : body.code).toUpperCase().replace(/[\s-]/g, '');
        const key = String(body.deviceKey == null ? '' : body.deviceKey);
        if (!/^[A-HJ-NP-Z2-9]{26}$/.test(code)) return res(400, { error: 'BAD_CODE', message: '복구 코드는 영문·숫자 26자리예요' });
        if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) return res(400, { error: 'BAD_DEVICE_KEY', message: '기기 키가 올바르지 않아요' });
        const u = srv.recovery[code];
        if (!u) return res(404, { error: 'INVALID_CODE', message: '코드를 확인해 주세요. 새로 만든 코드가 있다면 가장 최근 코드를 입력해 주세요.' });
        srv.guests[key] = u;
        return res(200, { token: issue(u), expiresAt: '2099-01-01T00:00:00Z', newUser: false, user: { ...u } });
      }
      // 책 검색 (로그인 없이 열려 있다). srv.search = {status, body}를 정해 두면 그대로 답한다
      if (method === 'GET' && path.startsWith('/books/search')) {
        const q = decodeURIComponent((path.split('?q=')[1] || '').trim());
        if (srv.search) return res(srv.search.status, srv.search.body);
        if (!q) return res(400, { error: 'BAD_QUERY', message: '검색어를 적어 주세요' });
        // ISBN 조회는 국립중앙도서관처럼 쪽수·표지까지, 제목 검색은 카카오처럼 쪽수 없이 준다
        if (/^\d{13}$/.test(q)) return res(200, [{ title: '토지 이야기', author: '박경리', totalPages: 432, isbn: q, coverUrl: 'https://img.test/nl.jpg' }]);
        return res(200, [{ title: q + ' 이야기', author: '박경리', totalPages: null, isbn: '9788954439497', coverUrl: '' }]);
      }
      const user = auth && tokens[auth.replace('Bearer ', '')];
      if (!user) return res(401, { error: 'UNAUTHORIZED', message: '로그인이 필요해요' });
      // 책장 백업 (결정 #106): 책만 흉내 낸다. 기록이 있는 책장에는 가져올 수 없다
      if (method === 'GET' && path === '/me/backup') {
        const books = (user.books || []).map(({ id, percent, notes, ...b }) => ({ ...b, notes: [], records: [] }));
        return res(200, { format: 'reading-room-backup', version: 1, backupId: '11111111-1111-4111-8111-111111111111', exportedAt: new Date(srv.now()).toISOString(), timezone: 'Asia/Seoul', books, campStays: [], monthlyGoals: [], excluded: ['공유방 대화 스냅샷'] });
      }
      if (method === 'POST' && (path === '/me/backup/preview' || path === '/me/backup/import')) {
        if (body.format !== 'reading-room-backup') return res(400, { error: 'BAD_BACKUP', message: '독서 마을 책장 백업 파일이 아니에요' });
        if ((user.books || []).length) return res(409, { error: 'NOT_EMPTY', message: '기록이 있는 책장에는 가져올 수 없어요' });
        const sum = { exportedAt: body.exportedAt, books: body.books.length, notes: 0, records: 0, campStays: 0, monthlyGoals: 0, excluded: body.excluded };
        if (path === '/me/backup/import') for (const b of body.books) mkBook(user, b);
        return res(200, sum);
      }
      if (method === 'POST' && path === '/me/recovery-code') {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        for (const k of Object.keys(srv.recovery)) if (srv.recovery[k] === user) delete srv.recovery[k]; // 계정마다 하나
        let code = '';
        for (let i = 0; i < 26; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
        srv.recovery[code] = user;
        user.recoveryCodeAt = new Date(srv.now()).toISOString();
        return res(200, { code, createdAt: user.recoveryCodeAt });
      }
      if (method === 'POST' && path === '/me/transfer-code') {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        for (const k of Object.keys(srv.codes)) if (srv.codes[k].user === user) delete srv.codes[k]; // 계정마다 하나
        let code = '';
        for (let i = 0; i < 8; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
        const expires = srv.now() + 10 * 60000;
        srv.codes[code] = { user, expires };
        return res(200, { code, expiresAt: new Date(expires).toISOString() });
      }
      if (method === 'GET' && path === '/me') return res(200, { ...user });
      // 사주방 결과 (결정 #151): 일간 오행·부족한 오행 코드 두 개만. srv.sajuDown이면 저장이 서버 오류
      if (path === '/me/saju') {
        if (method === 'GET') return res(200, { saju: user.saju || null });
        if (srv.sajuDown) return res(500, { error: 'INTERNAL', message: '잠시 뒤 다시 시도해 주세요' });
        const codes = ['WOOD', 'FIRE', 'EARTH', 'METAL', 'WATER'];
        if (!codes.includes(body.dayElement) || !codes.includes(body.lackingElement)) return res(400, { error: 'BAD_SAJU', message: '운세 결과 값이 올바르지 않아요' });
        user.saju = { dayElement: body.dayElement, lackingElement: body.lackingElement };
        return res(200, { saju: user.saju });
      }
      if (method === 'PUT' && path === '/me/nickname') {
        if (!NICK_RULE.test(body.nickname == null ? '' : body.nickname))
          return res(400, { error: 'BAD_NICKNAME', message: '닉네임은 한글·영문·숫자로 1~5자예요. 이모티콘·특수문자·공백은 쓸 수 없어요' });
        user.nickname = body.nickname; user.needsNickname = false;
        return res(200, { ...user });
      }
      if (method === 'POST' && path === '/auth/logout') { delete tokens[auth.replace('Bearer ', '')]; return res(204); }
      const books = user.books || [];
      let m;
      if (method === 'GET' && (m = path.match(/^\/books\?status=(\w+)$/))) return res(200, books.filter((b) => b.status === m[1]).map(bookView));
      if (method === 'POST' && path === '/books') {
        const title = String(body.title == null ? '' : body.title).trim();
        if (!title || title.length > 200) return res(400, { error: 'BAD_TITLE', message: '제목은 1~200자로 적어 주세요' });
        if (body.status === 'LATER') {
          const had = body.isbn && books.find((b) => b.status === 'LATER' && b.isbn === body.isbn);
          return res(201, bookView(had || mkBook(user, { ...body, title, status: 'LATER' })));
        }
        if (!(body.totalPages >= 1)) return res(400, { error: 'PAGES_REQUIRED', message: '전체 쪽수를 먼저 입력해 주세요 (1~9999쪽)' }); // 결정 #134
        if (books.some((b) => b.status === 'READING')) return res(409, { error: 'ALREADY_READING', message: '소파에 이미 읽는 책이 있어요. 먼저 완독하거나 하차해 주세요' });
        return res(201, bookView(mkBook(user, { ...body, title })));
      }
      // 스탠드 세션 (서버 시각 srv.now()를 기준으로, 3시간 규칙·1분 미만 버림만 흉내 낸다)
      const ss = (user.sess = user.sess || []);
      const iso = (t) => (t == null ? null : new Date(t).toISOString());
      const sv = (s) => ({ id: s.id, bookId: s.bookId, status: s.status, source: s.source || 'TIMER', startedAt: iso(s.startedAt), endedAt: iso(s.endedAt),
        lastCheckAt: iso(s.lastCheckAt), endedBy: s.endedBy || null, endPage: s.endPage == null ? null : s.endPage, memo: s.memo || null,
        minutes: s.endedAt == null ? null : Math.floor((s.endedAt - s.startedAt) / 60000) });
      const live = () => { const s = ss.find((x) => x.status === 'RUNNING' || x.status === 'NEEDS_CONFIRM'); if (s && s.status === 'RUNNING' && srv.now() - s.startedAt > 3 * 3600000) s.status = 'NEEDS_CONFIRM'; return s; };
      const closeS = (s, end, by, b) => {
        s.endedAt = end; s.endedBy = by; s.status = end - s.startedAt < 60000 ? 'DISCARDED' : 'DONE';
        const bk = books.find((x) => x.id === s.bookId);
        if (b && b.totalPages && !bk.totalPages) bk.totalPages = b.totalPages;
        if (b && b.endPage != null) { s.endPage = b.endPage; raise(bk, b.endPage); }
        if (b && b.memo) { s.memo = b.memo; bk.notes.push({ id: ++seq, bookId: bk.id, type: 'MEMO', content: b.memo, page: null, createdAt: iso(end) }); }
        return res(200, sv(s));
      };
      // 책별 최근 기록 (결정 #125): 끝난 것(DONE)만 최근에 끝난 것부터
      if (method === 'GET' && (m = path.match(/^\/sessions\?bookId=(\d+)(?:&limit=(\d+))?$/)))
        return res(200, ss.filter((s) => s.status === 'DONE' && s.bookId === +m[1]).sort((x, y) => y.endedAt - x.endedAt || y.id - x.id).slice(0, +(m[2] || 5)).map(sv));
      if (method === 'GET' && path === '/sessions/current') { const s = live(); return res(200, { session: s ? sv(s) : null, serverNow: iso(srv.now()) }); }
      if (method === 'GET' && path === '/me/reading-time') {
        const day = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
        const min = ss.filter((s) => s.status === 'DONE' && day(s.endedAt) === day(srv.now())).reduce((a, s) => a + Math.floor((s.endedAt - s.startedAt) / 60000), 0);
        return res(200, { date: day(srv.now()), minutes: min, serverNow: iso(srv.now()) });
      }
      // 공유방 (개설·초대 입장·보관 동의·나가기·닫기. 상태는 서버 시각으로 계산하고 규칙은 화면 테스트에 필요한 만큼만 흉내 낸다)
      const roomStatus = (r) => (r.closedAt || srv.now() >= r.closeAt ? 'CLOSED' : srv.now() < r.openAt ? 'SCHEDULED' : 'OPEN');
      const roomRow = (r) => {
        const me = r.parts.find((p) => p.uid === user.id), live = r.parts.filter((p) => !p.left);
        const closed = r.closedAt || r.closeAt;
        return { id: r.id, kind: r.kind, title: r.title, isbn: r.isbn || null, status: roomStatus(r), openAt: iso(r.openAt), closeAt: iso(r.closeAt), closedAt: iso(r.closedAt),
          deleteAt: roomStatus(r) === 'CLOSED' ? iso(closed + 3 * 86400000) : null, participants: live.length, maxParticipants: r.max, mine: r.parts[0].uid === user.id,
          joined: !!me && !me.left, agreed: !!me && !me.left && !!me.agreed,
          unread: !!me && !me.left && !!me.agreed && (r.msgs || []).some((x) => x.uid !== user.id && x.at > (me.lastRead || 0)), alarm: !!(me && !me.left && me.alarm),
          ownerNickname: Object.values(users).find((u) => u.id === r.parts[0].uid).nickname, visibility: r.vis || 'INVITE',
          inviteCode: r.parts[0].uid === user.id || r.vis === 'PUBLIC' ? r.code : null, // 공개 방은 코드를 누구에게나 (결정 #101)
          ...(r.kind === 'SAME' && r.bookTitle ? { bookTitle: r.bookTitle } : {}), imported: (user.imports || []).some((x) => x.roomId === r.id) };
      };
      const mineRooms = () => srv.rooms.filter((r) => { const p = r.parts.find((x) => x.uid === user.id); return p && !p.left; });
      // 모닥불 참여자 명단 (참여 중이면 동의 전에도. 들어온 순, 나간 사람 제외, 결정 #92)
      if (method === 'GET' && (m = path.match(/^\/rooms\/(\d+)\/participants$/))) {
        const r = srv.rooms.find((x) => x.id === +m[1]), me = r && r.parts.find((p) => p.uid === user.id);
        if (!r) return res(404, { error: 'NOT_FOUND', message: '모닥불을 찾을 수 없어요' });
        if (!me || me.left) return res(403, { error: 'NOT_PARTICIPANT', message: '참여 중인 모닥불이 아니에요' });
        return res(200, r.parts.filter((p) => !p.left).map((p, i) => {
          const u = Object.values(users).find((q) => q.id === p.uid);
          return { publicId: u.publicId, nickname: u.nickname, avatar: {}, ...(p.bookTitle ? { bookTitle: p.bookTitle } : {}), owner: i === 0, mine: p.uid === user.id };
        }));
      }
      if (method === 'GET' && (m = path.match(/^\/rooms\/(\d+)\/events$/))) {
        const r = srv.rooms.find((x) => x.id === +m[1]), me = r && r.parts.find((p) => p.uid === user.id);
        if (!me || me.left || !me.agreed) return res(403, { error: 'NOT_PARTICIPANT', message: '참여 중인 모닥불이 아니에요' });
        const q = [], wait = [], enc = new TextEncoder();
        const c = { roomId: r.id, send(t) { const v = enc.encode(t); wait.length ? wait.shift().ok({ value: v, done: false }) : q.push(v); } };
        const remove = () => { srv.roomConns = srv.roomConns.filter((x) => x !== c); };
        c.close = () => { remove(); while (wait.length) wait.shift().ok({ done: true }); };
        if (init.signal) init.signal.addEventListener('abort', () => { remove(); while (wait.length) wait.shift().no(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
        srv.roomConns.push(c);
        c.send('event:ready\ndata:' + r.id + '\n\n');
        return { ok: true, status: 200, body: { getReader: () => ({ read: () => (q.length ? Promise.resolve({ value: q.shift(), done: false }) : new Promise((ok, no) => wait.push({ ok, no }))) }) } };
      }
      // 공유방 대화·읽음 (참여 중 + 보관 동의 뒤에만. 글은 번호 순, after는 마지막으로 본 글 번호)
      if ((m = path.match(/^\/rooms\/(\d+)\/(messages|read)(?:\?after=(\d+))?$/))) {
        const r = srv.rooms.find((x) => x.id === +m[1]), me = r && r.parts.find((p) => p.uid === user.id);
        if (!r) return res(404, { error: 'NOT_FOUND', message: '모닥불을 찾을 수 없어요' });
        if (!me || me.left) return res(403, { error: 'NOT_PARTICIPANT', message: '참여 중인 모닥불이 아니에요' });
        r.msgs = r.msgs || [];
        if (m[2] === 'read' && method === 'POST') { me.lastRead = srv.now(); return res(200, { roomId: r.id, lastReadAt: iso(me.lastRead) }); }
        if (!me.agreed) return res(403, { error: 'AGREE_REQUIRED', message: '보관 동의가 필요해요' });
        if (method === 'GET') {
          const view = (x) => { const who = r.parts.find((p) => p.uid === x.uid), left = !!who.left, u = Object.values(users).find((q) => q.id === x.uid);
            return { id: x.id, publicId: left ? null : u.publicId, nickname: left ? '나간 참여자' : u.nickname, avatar: left ? null : {}, content: x.content, page: x.page, createdAt: iso(x.at), mine: x.uid === user.id, left }; };
          const after = m[3] ? +m[3] : null;
          return res(200, (after == null ? r.msgs.slice(-100) : r.msgs.filter((x) => x.id > after).slice(0, 100)).map(view));
        }
        if (method === 'POST') {
          if (roomStatus(r) !== 'OPEN') return res(409, { error: 'ROOM_NOT_OPEN', message: '지금은 글을 보낼 수 없는 모닥불이에요' });
          const content = String(body.content == null ? '' : body.content);
          if (!content.trim() || [...content].length > 300) return res(400, { error: 'BAD_CONTENT', message: '글은 1~300자로 적어 주세요' });
          if (body.page != null && r.kind === 'OWN') return res(400, { error: 'PAGE_NOT_ALLOWED', message: '각자 읽기 방에서는 쪽수를 적을 수 없어요' });
          const t = srv.now(), mine = srv.rooms.flatMap((x) => x.msgs || []).filter((x) => x.uid === user.id);
          if (mine.filter((x) => t - x.at < 3000).length >= 3) return res(429, { error: 'TOO_FAST', message: '조금 뒤에 보내 주세요' });
          const last = mine[mine.length - 1];
          if (last && last.content === content && t - last.at < 30000) return res(409, { error: 'DUPLICATE_MESSAGE', message: '같은 말을 연달아 보낼 수 없어요' });
          const msg = { id: ++seq, uid: user.id, content, page: body.page == null ? null : body.page, at: t };
          r.msgs.push(msg);
          return res(201, { id: msg.id, publicId: user.publicId, nickname: user.nickname, avatar: {}, content, page: msg.page, createdAt: iso(t), mine: true, left: false });
        }
      }
      // 친구 (결정 #107): 사람과 요청은 상대 공개 번호로 가리킨다
      if (path.startsWith('/friends')) {
        const byPid = (pid) => Object.values(users).find((u) => u.publicId === String(pid || '').toLowerCase());
        const person = (u) => ({ publicId: u.publicId, nickname: u.nickname, avatar: {}, saju: u.saju || null });
        const rel = (p) => (!p || p.status === 'ENDED' ? 'NONE' : p.status === 'ACCEPTED' ? 'FRIEND' : p.requester === user.id ? 'SENT' : 'RECEIVED');
        const otherOf = (p) => Object.values(users).find((u) => u.id === (p.lo === user.id ? p.hi : p.lo));
        const mine = srv.pairs.filter((p) => p.lo === user.id || p.hi === user.id);
        if (method === 'GET' && path === '/friends') {
          if (srv.friendsDown) return res(500, { error: 'INTERNAL', message: '잠시 뒤 다시 시도해 주세요' });
          const pend = (sent) => mine.filter((p) => p.status === 'PENDING' && (p.requester === user.id) === sent).map((p) => ({ ...person(otherOf(p)), saju: undefined, requestedAt: iso(p.at) }));
          return res(200, { friends: mine.filter((p) => p.status === 'ACCEPTED').sort((x, y) => x.acceptedAt - y.acceptedAt).map((p) => ({ ...person(otherOf(p)), since: iso(p.acceptedAt) })),
            received: pend(false), sent: pend(true) });
        }
        if (method === 'GET' && path.startsWith('/friends/search?')) {
          const q = decodeURIComponent(path.split('nickname=')[1] || '').trim();
          if (!q) return res(400, { error: 'BAD_NICKNAME', message: '찾을 닉네임을 1~20자로 적어 주세요' });
          const hit = Object.values(users).filter((u) => u.id !== user.id && !u.needsNickname && u.nickname.toLowerCase().includes(q.toLowerCase()))
            .sort((x, y) => (y.nickname.toLowerCase() === q.toLowerCase()) - (x.nickname.toLowerCase() === q.toLowerCase()) || x.nickname.length - y.nickname.length);
          return res(200, hit.slice(0, 10).map((o) => ({ ...person(o), relation: rel(srv.pairOf(user.id, o.id)) })));
        }
        const pid = path === '/friends/requests' ? body.publicId : path === '/friends/lookup' || path.startsWith('/friends/lookup?') ? decodeURIComponent((path.split('publicId=')[1] || '')) : path.split('/')[path.startsWith('/friends/requests/') ? 3 : 2];
        const code = path.startsWith('/friends/lookup?code=') ? decodeURIComponent(path.split('code=')[1]).trim().toUpperCase() : null;
        const o = code ? Object.values(users).find((u) => u.friendCode === code) : byPid(pid);
        if (!o) return res(404, { error: 'USER_NOT_FOUND', message: '그 번호의 사람을 찾을 수 없어요. 친구 번호를 다시 확인해 주세요' });
        if (o.id === user.id) return res(400, { error: 'SELF_FRIEND', message: '내 번호예요. 친구의 번호를 넣어 주세요' });
        const p = srv.pairOf(user.id, o.id), t = srv.now();
        if (method === 'GET') return res(200, { ...person(o), relation: rel(p) });
        if (method === 'POST' && path === '/friends/requests') {
          if (rel(p) === 'SENT') return res(200, { ...person(o), relation: 'SENT' });
          if (rel(p) === 'FRIEND') return res(409, { error: 'ALREADY_FRIENDS', message: '이미 친구예요' });
          if (rel(p) === 'RECEIVED') return res(409, { error: 'REQUEST_RECEIVED', message: '상대가 먼저 친구 요청을 보냈어요. 받은 요청에서 수락해 주세요' });
          if (p && t - p.endedAt < 86400000) return res(429, { error: 'FRIEND_COOLDOWN', message: '지금은 친구 요청을 보낼 수 없어요. 내일 다시 시도해 주세요' });
          if (p) Object.assign(p, { requester: user.id, status: 'PENDING', at: t, acceptedAt: null, endedAt: null });
          else srv.pairs.push({ lo: Math.min(user.id, o.id), hi: Math.max(user.id, o.id), requester: user.id, status: 'PENDING', at: t });
          return res(201, { ...person(o), relation: 'SENT' });
        }
        const gone = () => res(404, { error: 'REQUEST_NOT_FOUND', message: '이미 처리된 요청이에요. 목록을 새로 확인해 주세요' });
        if (method === 'POST' && /\/accept$/.test(path)) {
          if (rel(p) !== 'RECEIVED') return gone();
          Object.assign(p, { status: 'ACCEPTED', acceptedAt: t });
          return res(200, { ...person(o), since: iso(t) });
        }
        if (method === 'POST' && /\/reject$/.test(path)) { if (rel(p) !== 'RECEIVED') return gone(); Object.assign(p, { status: 'ENDED', endedAt: t }); return res(204); }
        if (method === 'DELETE' && path.startsWith('/friends/requests/')) { if (rel(p) !== 'SENT') return gone(); Object.assign(p, { status: 'ENDED', endedAt: t }); return res(204); }
        if (method === 'DELETE') {
          if (rel(p) !== 'FRIEND') return res(404, { error: 'FRIEND_NOT_FOUND', message: '친구 목록에 없는 사람이에요' });
          Object.assign(p, { status: 'ENDED', endedAt: t });
          return res(204);
        }
      }
      // 이웃집 책 추천 (집은 공개 번호로 가리킨다. 한 집에 확인 전 추천은 하나, 꽂은 책은 꽂은 사람에게만 보인다)
      const recBook = (b) => ({ isbn: b.isbn, title: b.title, author: b.author, coverUrl: b.coverUrl, message: b.message });
      if (method === 'GET' && (m = path.match(/^\/neighbors\/random\?limit=(\d+)$/))) {
        if (srv.randomDown) return res(500, { error: 'INTERNAL', message: '잠시 뒤 다시 시도해 주세요' });
        // 닉네임을 정한 다른 사람 중 나와 친구를 뺀다(진짜 서버는 섞지만 테스트는 만든 순서)
        const out = Object.values(users).filter((u) => u.id !== user.id && !u.needsNickname && !((p) => p && p.status === 'ACCEPTED')(srv.pairOf(user.id, u.id)));
        return res(200, out.slice(0, Math.min(8, +m[1])).map((u) => ({ publicId: u.publicId, nickname: u.nickname, avatar: {} })));
      }
      if ((m = path.match(/^\/neighbors\/([^/]+)(\/recommendation)?$/))) {
        const house = Object.values(users).find((u) => u.publicId === m[1].toLowerCase());
        if (!house) return res(404, { error: 'HOUSE_NOT_FOUND', message: '그 집을 찾을 수 없어요' });
        if (house.id === user.id) return res(400, { error: 'OWN_HOUSE', message: '내 집에는 추천할 수 없어요' });
        const fp = srv.pairOf(user.id, house.id), friend = !!fp && fp.status === 'ACCEPTED';
        const rec = srv.recs[house.id];
        const shelf = (house.books || []).filter((x) => x.status === 'DONE').sort((x, y) => (y.finishedAt || '').localeCompare(x.finishedAt || '')).slice(0, 28)
          .map((x) => ({ title: x.title, author: x.author, coverUrl: x.coverUrl, isbn: x.isbn, finishedAt: x.finishedAt }));
        if (method === 'GET' && !m[2]) return res(200, { publicId: house.publicId, nickname: house.nickname, occupied: !!rec, mine: !!rec && rec.fromUid === user.id, book: rec && rec.fromUid === user.id ? recBook(rec.book) : null, friend, books: shelf });
        if (method === 'POST' && m[2]) {
          if (!Number.isInteger(body.bookId)) return res(400, { error: 'BAD_BOOK_ID', message: '책 번호가 올바르지 않아요' });
          const bk = books.find((x) => x.id === body.bookId);
          if (!bk) return res(404, { error: 'BOOK_NOT_FOUND', message: '책을 찾을 수 없어요' });
          if (bk.status !== 'READING' && bk.status !== 'DONE') return res(400, { error: 'BOOK_NOT_ELIGIBLE', message: '읽는 중이거나 다 읽은 책만 추천할 수 있어요' });
          if (rec) return res(409, { error: 'HOUSE_OCCUPIED', message: '아직 집 주인이 책을 확인하지 않았어요' });
          const made = (srv.recs[house.id] = { id: ++seq, fromUid: user.id, book: { ...bk, message: body.message }, at: srv.now() });
          return res(201, { id: made.id, fromNickname: '나', book: recBook(made.book), createdAt: iso(made.at) });
        }
      }
      if (method === 'GET' && path === '/me/recommendation') {
        const rec = srv.recs[user.id];
        if (!rec) return res(204);
        return res(200, { id: rec.id, fromNickname: Object.values(users).find((u) => u.id === rec.fromUid).nickname, book: recBook(rec.book), createdAt: iso(rec.at) });
      }
      if (method === 'POST' && path === '/me/recommendation/confirm') {
        if (!srv.recs[user.id]) return res(404, { error: 'NO_RECOMMENDATION', message: '확인할 추천이 없어요' });
        delete srv.recs[user.id];
        return res(204);
      }
      // 모닥불 머문 시간 (들어갈 때 서버 시각을 적고, 나갈 때 1분 이상이면 끝난 기록으로 쳐서 읽은 시간·달력에 더한다)
      if ((m = path.match(/^\/rooms\/(\d+)\/stay(\/leave)?$/)) && method === 'POST') {
        const r = srv.rooms.find((x) => x.id === +m[1]), me = r && r.parts.find((p) => p.uid === user.id);
        if (!r) return res(404, { error: 'NOT_FOUND', message: '모닥불을 찾을 수 없어요' });
        if (m[2]) {
          const st = user.stay;
          if (!st || st.roomId !== r.id) return res(404, { error: 'NO_OPEN_STAY', message: '열린 입장이 없어요' });
          user.stay = null;
          const end = Math.min(srv.now(), r.closedAt || r.closeAt), minutes = Math.floor((end - st.at) / 60000);
          if (minutes < 1) return res(200, { roomId: r.id, enteredAt: iso(st.at), leftAt: iso(end), minutes: 0, credited: false });
          (user.sess = user.sess || []).push({ id: ++seq, bookId: null, status: 'DONE', source: 'CAMP', startedAt: st.at, endedAt: end, endedBy: 'CAMP' });
          return res(200, { roomId: r.id, enteredAt: iso(st.at), leftAt: iso(end), minutes, credited: true });
        }
        if (!me || me.left) return res(403, { error: 'NOT_PARTICIPANT', message: '참여 중인 모닥불이 아니에요' });
        if (!me.agreed) return res(403, { error: 'AGREE_REQUIRED', message: '보관 동의가 필요해요' });
        if (roomStatus(r) === 'CLOSED') return res(410, { error: 'ROOM_CLOSED', message: '이미 끝난 모닥불이에요' });
        if (roomStatus(r) !== 'OPEN') return res(409, { error: 'ROOM_NOT_OPEN', message: '아직 열리지 않은 모닥불이에요' });
        user.stay = { roomId: r.id, at: srv.now() };
        return res(201, { roomId: r.id, enteredAt: iso(srv.now()) });
      }
      // 개방 알림·내 서재로 가져오기
      if ((m = path.match(/^\/rooms\/(\d+)\/(alarm|import)$/))) {
        const r = srv.rooms.find((x) => x.id === +m[1]), me = r && r.parts.find((p) => p.uid === user.id);
        if (!r) return res(404, { error: 'NOT_FOUND', message: '모닥불을 찾을 수 없어요' });
        if (m[2] === 'alarm' && method === 'DELETE') { (me || {}).alarm = false; return res(204); }
        if (!me || me.left) return res(403, { error: 'NOT_PARTICIPANT', message: '참여 중인 모닥불이 아니에요' });
        if (m[2] === 'alarm' && method === 'PUT') {
          if (roomStatus(r) === 'OPEN') return res(409, { error: 'ROOM_ALREADY_OPEN', message: '이미 열린 모닥불이에요' });
          if (roomStatus(r) === 'CLOSED') return res(410, { error: 'ROOM_CLOSED', message: '이미 끝난 모닥불이에요' });
          const fresh = !me.alarm; me.alarm = true;
          return res(fresh ? 201 : 200, { roomId: r.id, alarm: true });
        }
        if (m[2] === 'import' && method === 'POST') {
          if (roomStatus(r) !== 'CLOSED') return res(409, { error: 'ROOM_NOT_CLOSED', message: '끝난 모닥불만 가져올 수 있어요' });
          if (!me.agreed) return res(403, { error: 'AGREE_REQUIRED', message: '보관 동의가 필요해요' });
          const imports = (user.imports = user.imports || []), done = imports.find((x) => x.roomId === r.id);
          if (done) return res(200, done.view);
          if (!(r.msgs || []).length) return res(409, { error: 'NOTHING_TO_IMPORT', message: '가져올 대화가 없어요' });
          let bk = body.bookId ? books.find((x) => x.id === body.bookId) : books.filter((x) => r.isbn && x.isbn === r.isbn).sort((a, b) => (a.status === 'LATER') - (b.status === 'LATER'))[0], created = false;
          if (!bk && r.kind === 'OWN') return res(400, { error: 'BOOK_REQUIRED', message: '붙일 책을 골라 주세요' });
          if (!bk) { bk = mkBook(user, { title: r.title.replace(/[『』]| 같이 읽기/g, ''), isbn: r.isbn, status: 'LATER' }); created = true; }
          const view = { id: ++seq, bookId: bk.id, bookStatus: bk.status, bookCreated: created, roomId: r.id, roomTitle: r.title, kind: r.kind, openedAt: iso(r.openAt), closedAt: iso(r.closedAt || r.closeAt), messageCount: r.msgs.length, importedAt: iso(srv.now()) };
          imports.push({ roomId: r.id, bookId: bk.id, view, msgs: r.msgs.map((x) => ({ uid: x.uid, page: x.page, content: x.content, at: x.at })) });
          return res(201, view);
        }
      }
      // 게시판: 내가 만들었거나 참여 중인 방 + 아직 끝나지 않은 남의 방 (결정 #97)
      if (method === 'GET' && path === '/rooms/quota') {
        const own = srv.rooms.filter((r) => r.parts[0].uid === user.id);
        return res(200, { madeToday: own.length, maxPerDay: 3, live: own.filter((r) => roomStatus(r) !== 'CLOSED').length, maxLive: 2 });
      }
      if (method === 'GET' && path === '/rooms') return res(200, srv.rooms.filter((r) => mineRooms().includes(r) || roomStatus(r) !== 'CLOSED').map(roomRow));
      if (method === 'POST' && path === '/rooms') {
        if (body.kind !== 'SAME' && body.kind !== 'OWN') return res(400, { error: 'BAD_KIND', message: '방 종류를 골라 주세요' });
        if (!Number.isInteger(body.maxParticipants) || body.maxParticipants < 2 || body.maxParticipants > 10) return res(400, { error: 'BAD_MAX', message: '최대 인원은 2~10명이에요' });
        if (body.kind === 'SAME' && !body.isbn) return res(400, { error: 'BAD_ISBN', message: '같은 책 방은 책(isbn)이 필요해요' });
        const open = body.openAt ? Date.parse(body.openAt) : srv.now();
        if (open < srv.now() - 60000) return res(400, { error: 'BAD_OPEN_AT', message: '시작 시각은 지금보다 뒤로 정해 주세요' });
        const mineLive = srv.rooms.filter((r) => r.parts[0].uid === user.id && roomStatus(r) !== 'CLOSED').length;
        if (mineLive >= 2) return res(409, { error: 'ROOM_LIMIT_LIVE', message: '동시에 열 수 있는 모닥불은 2개예요. 하나를 끝낸 뒤에 다시 피워 주세요' });
        if (srv.rooms.filter((r) => r.parts[0].uid === user.id).length >= 3) return res(409, { error: 'ROOM_LIMIT_DAILY', message: '모닥불은 하루에 3번까지 피울 수 있어요. 내일 다시 피워 주세요' });
        const bk = body.bookId && books.find((b) => b.id === body.bookId);
        const r = { id: ++seq, bookTitle: bk ? bk.title : null, kind: body.kind, title: body.title || (body.kind === 'OWN' ? user.nickname + '의 모닥불' : '『' + (bk ? bk.title : '책') + '』 같이 읽기'), isbn: body.kind === 'SAME' ? body.isbn : null,
          openAt: open, closeAt: open + (body.hours || 3) * 3600000, closedAt: null, max: body.maxParticipants, code: 'CODE' + String(seq).padStart(4, '0'), vis: body.visibility || 'INVITE', parts: [{ uid: user.id, agreed: false, left: false }] };
        srv.rooms.push(r);
        return res(201, roomRow(r));
      }
      if (method === 'GET' && (m = path.match(/^\/rooms\/invite\/([A-Za-z0-9]+)$/))) {
        const r = srv.rooms.find((x) => x.code === m[1].toUpperCase());
        if (!r) return res(404, { error: 'ROOM_NOT_FOUND', message: '모닥불을 찾을 수 없어요' });
        const owner = Object.values(users).find((u) => u.id === r.parts[0].uid);
        return res(200, { title: r.title, kind: r.kind, isbn: r.kind === 'OWN' ? null : r.isbn, bookTitle: r.kind === 'OWN' ? null : r.bookTitle || '데미안', status: roomStatus(r),
          ownerNickname: owner.nickname, participants: r.parts.filter((p) => !p.left).length, maxParticipants: r.max, openAt: iso(r.openAt), closeAt: iso(r.closeAt), closedAt: r.closedAt ? iso(r.closedAt) : null });
      }
      if (method === 'POST' && path === '/rooms/join') {
        const code = String(body.code == null ? '' : body.code).trim().toUpperCase();
        if (!code) return res(400, { error: 'BAD_CODE', message: '초대 코드를 적어 주세요' });
        const r = srv.rooms.find((x) => x.code === code);
        if (!r) return res(404, { error: 'NOT_FOUND', message: '초대 코드를 찾을 수 없어요' });
        const me = r.parts.find((p) => p.uid === user.id);
        if (me && !me.left) return res(200, roomRow(r));
        if (roomStatus(r) === 'CLOSED') return res(410, { error: 'ROOM_CLOSED', message: '이미 끝난 모닥불이에요' });
        if (r.parts.filter((p) => !p.left).length >= r.max) return res(409, { error: 'ROOM_FULL', message: '정원이 가득 찼어요' });
        if (me) { me.left = false; me.agreed = false; } else r.parts.push({ uid: user.id, agreed: false, left: false });
        return res(201, roomRow(r));
      }
      if ((m = path.match(/^\/rooms\/(\d+)\/(agree|close)$/)) && method === 'POST') {
        const r = srv.rooms.find((x) => x.id === +m[1]), me = r && r.parts.find((p) => p.uid === user.id);
        if (!r) return res(404, { error: 'NOT_FOUND', message: '모닥불을 찾을 수 없어요' });
        if (m[2] === 'agree') {
          if (!me || me.left) return res(403, { error: 'NOT_PARTICIPANT', message: '참여 중인 모닥불이 아니에요' });
          me.agreed = me.agreed || srv.now();
          return res(200, { roomId: r.id, agreedAt: iso(me.agreed) });
        }
        if (r.parts[0].uid !== user.id) return res(403, { error: 'NOT_OWNER', message: '방을 연 사람만 끝낼 수 있어요' });
        if (roomStatus(r) === 'CLOSED') return res(409, { error: 'ROOM_ALREADY_CLOSED', message: '이미 끝난 모닥불이에요' });
        const sched = roomStatus(r) === 'SCHEDULED';
        if (sched) srv.rooms.splice(srv.rooms.indexOf(r), 1); else r.closedAt = srv.now(); // 취소는 방이 사라진다
        return res(200, { id: r.id, result: sched ? 'CANCELED' : 'CLOSED', closedAt: iso(srv.now()) });
      }
      if ((m = path.match(/^\/rooms\/(\d+)\/participants\/me$/)) && method === 'DELETE') {
        const r = srv.rooms.find((x) => x.id === +m[1]), me = r && r.parts.find((p) => p.uid === user.id);
        if (!r || !me || me.left) return res(404, { error: 'NOT_FOUND', message: '참여 중인 모닥불이 아니에요' });
        if (r.parts[0].uid === user.id) return res(409, { error: 'OWNER_CANNOT_LEAVE', message: '방을 연 사람은 나갈 수 없어요' });
        me.left = true;
        return res(204);
      }
      // 마을 광장 대화 (모든 계정이 한 줄을 나눠 쓴다. 300자·같은 글 연속 금지·3초 3건만 흉내 낸다)
      if (method === 'POST' && path.startsWith('/plaza/presence/leave')) return res(204);
      if (method === 'GET' && path.split('?')[0] === '/plaza/presence') {
        const q = [], wait = [], enc = new TextEncoder();
        const c = { user, send(t) { const v = enc.encode(t); wait.length ? wait.shift().ok({ value: v, done: false }) : q.push(v); } };
        const end = () => { srv.presence = srv.presence.filter((x) => x !== c); srv.presenceBroadcast(); while (wait.length) wait.shift().no(Object.assign(new Error('aborted'), { name: 'AbortError' })); };
        c.close = () => { srv.presence = srv.presence.filter((x) => x !== c); while (wait.length) wait.shift().ok({ done: true }); };
        if (init.signal) init.signal.addEventListener('abort', end);
        srv.presence.push(c);
        srv.presenceBroadcast();
        return { ok: true, status: 200, body: { getReader: () => ({ read: () => (q.length ? Promise.resolve({ value: q.shift(), done: false }) : new Promise((ok, no) => wait.push({ ok, no }))) }) } };
      }
      if (method === 'GET' && (m = path.match(/^\/plaza\/messages(?:\?since=(.+))?$/))) {
        const since = m[1] ? Date.parse(decodeURIComponent(m[1])) : null;
        const out = since == null ? srv.plaza.slice(-30) : srv.plaza.filter((x) => Date.parse(x.createdAt) >= since).slice(0, 30);
        return res(200, out);
      }
      if (method === 'POST' && path === '/plaza/messages') {
        const content = String(body.content == null ? '' : body.content).trim();
        if (!content || [...content].length > 300) return res(400, { error: 'BAD_CONTENT', message: '한 줄은 1~300자로 적어 주세요' });
        const mine = srv.plaza.filter((x) => x.publicId === user.publicId), t = srv.now();
        if (mine.filter((x) => t - Date.parse(x.createdAt) < 3000).length >= 3) return res(429, { error: 'TOO_FAST', message: '조금 뒤에 보내 주세요' });
        const last = mine[mine.length - 1];
        if (last && last.content === content && t - Date.parse(last.createdAt) < 30000) return res(409, { error: 'DUPLICATE_MESSAGE', message: '같은 말을 연달아 보낼 수 없어요' });
        const msg = { id: ++seq, publicId: user.publicId, nickname: user.nickname, avatar: {}, content, createdAt: new Date(t).toISOString() };
        srv.plaza.push(msg);
        srv.plazaPush(msg);
        return res(201, msg);
      }
      // 달력·월 목표 (독서한 날 = 끝난 스탠드·직접 기록과 완독한 날, 한국 날짜. 목표는 달별, 없으면 앞선 달에서 이어받음)
      const kd = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
      const goals = (user.goals = user.goals || {});
      const nowYm = kd(srv.now()).slice(0, 7);
      const goalOf = (ym) => {
        if (goals[ym]) return { goal: goals[ym].goal, changes: goals[ym].changes, inherited: false };
        const ks = Object.keys(goals).filter((k) => k < ym).sort();
        return ks.length ? { goal: goals[ks.pop()].goal, changes: [], inherited: true } : { goal: null, changes: [], inherited: false };
      };
      if (method === 'GET' && (m = path.match(/^\/me\/calendar(?:\?month=(\d{4}-\d{2}))?$/))) {
        const ym = m[1] || nowYm;
        if (ym > nowYm) return res(400, { error: 'FUTURE', message: '이번 달보다 뒤는 볼 수 없어요' });
        const all = new Set([...ss.filter((s) => s.status === 'DONE').map((s) => kd(s.endedAt)), ...books.filter((b) => b.status === 'DONE').map((b) => kd(b.finishedAt))]);
        let streak = null;
        if (ym === nowYm) {
          streak = 0;
          const d = new Date(kd(srv.now()) + 'T00:00:00Z');
          if (!all.has(kd(srv.now()))) d.setUTCDate(d.getUTCDate() - 1);
          while (all.has(d.toISOString().slice(0, 10))) { streak++; d.setUTCDate(d.getUTCDate() - 1); }
        }
        const g = goalOf(ym);
        return res(200, { month: ym, days: [...all].filter((x) => x.startsWith(ym)).sort(), streak, finishedCount: books.filter((b) => b.status === 'DONE' && kd(b.finishedAt).startsWith(ym)).length,
          goal: g.goal, goalChanges: g.changes, goalInherited: g.inherited, serverNow: iso(srv.now()) });
      }
      if (method === 'PUT' && path === '/me/goal') {
        const v = body.monthlyGoal;
        if (!Number.isInteger(v) || v < 1 || v > 99) return res(400, { error: 'BAD_GOAL', message: '목표는 1~99권으로 정해 주세요' });
        const cur = goalOf(nowYm), e = goals[nowYm] || (goals[nowYm] = { goal: cur.goal == null ? 1 : cur.goal, changes: [] });
        if (e.goal !== v) { e.changes.push({ at: kd(srv.now()), from: e.goal, to: v }); e.goal = v; }
        return res(200, { month: nowYm, goal: e.goal, goalChanges: e.changes, goalInherited: false });
      }
      if (method === 'POST' && path === '/sessions/start') {
        const bk = books.find((x) => x.status === 'READING');
        if (!bk) return res(400, { error: 'NO_READING_BOOK', message: '소파에 책을 먼저 올려 주세요' });
        const cur = live();
        if (cur) return res(409, { error: 'ALREADY_RUNNING', message: '이미 스탠드가 켜져 있어요', session: sv(cur), serverNow: iso(srv.now()) });
        const s = { id: ++seq, bookId: bk.id, status: 'RUNNING', startedAt: srv.now(), lastCheckAt: srv.now() };
        ss.push(s);
        return res(201, sv(s));
      }
      if (method === 'POST' && path === '/sessions/manual') {
        const bk = books.find((x) => x.status === 'READING');
        if (!bk) return res(400, { error: 'NO_READING_BOOK', message: '소파에 책을 먼저 올려 주세요' });
        if (!(body.minutes >= 1 && body.minutes <= 600)) return res(400, { error: 'BAD_MINUTES', message: '1~600분 사이로 입력해 주세요' });
        // 진짜 서버처럼 고른 한국 날짜의 정오에 둔다(지금 시각에 두면 밤에는 끝이 다음 날로 넘어간다)
        const kd = new Date(srv.now() - (body.daysAgo || 0) * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
        const start = Date.parse(kd + 'T12:00:00+09:00');
        const s = { id: ++seq, bookId: bk.id, status: 'DONE', source: 'MANUAL', startedAt: start, endedAt: start + body.minutes * 60000, endedBy: 'MANUAL' };
        ss.push(s);
        return res(201, sv(s));
      }
      if ((m = path.match(/^\/sessions\/(\d+)\/(stop|check|confirm)$/))) {
        const s = ss.find((x) => x.id === +m[1]);
        if (!s) return res(404, { error: 'NOT_FOUND', message: '기록을 찾을 수 없어요' });
        live();
        if (m[2] === 'stop') return s.endedAt ? res(200, sv(s)) : closeS(s, s.status === 'NEEDS_CONFIRM' ? s.lastCheckAt : srv.now(), body.endedBy || 'LAMP', body);
        if (m[2] === 'check') {
          if (s.status !== 'RUNNING') return res(409, { error: 'NOT_RUNNING', message: '켜져 있는 스탠드에서만 [계속]을 누를 수 있어요' });
          s.lastCheckAt = srv.now();
          return res(200, sv(s));
        }
        if (s.status !== 'NEEDS_CONFIRM') return res(409, { error: 'NOT_NEEDS_CONFIRM', message: '확인이 필요한 스탠드가 아니에요' });
        if (body.discard) { s.status = 'DISCARDED'; s.endedAt = srv.now(); return res(200, sv(s)); }
        if (body.until === 'LAST_CHECK') return closeS(s, s.lastCheckAt - s.startedAt >= 60000 ? s.lastCheckAt : s.startedAt + 3600000, 'CONFIRM');
        if (body.until === 'MINUTES') return closeS(s, s.startedAt + body.minutes * 60000, 'CONFIRM');
        return res(400, { error: 'BAD_UNTIL', message: 'until은 LAST_CHECK 또는 MINUTES예요' });
      }
      if ((m = path.match(/^\/books\/(\d+)(\/.*)?$/))) {
        const b = books.find((x) => x.id === +m[1]);
        if (!b) return res(404, { error: 'NOT_FOUND', message: '책을 찾을 수 없어요' });
        const sub = m[2] || '';
        if (method === 'POST' && sub === '/start') {
          if (b.status !== 'LATER') return res(409, { error: 'NOT_LATER', message: '나중에 읽을 책만 소파에 올릴 수 있어요' });
          if (books.some((x) => x.status === 'READING')) return res(409, { error: 'ALREADY_READING', message: '소파에 이미 읽는 책이 있어요. 먼저 완독하거나 하차해 주세요' });
          if (body && body.totalPages >= 1) b.totalPages = Math.min(9999, body.totalPages);
          else if (!b.totalPages) return res(400, { error: 'PAGES_REQUIRED', message: '전체 쪽수를 먼저 입력해 주세요 (1~9999쪽)' });
          Object.assign(b, { status: 'READING', currentPage: 0, startedAt: new Date(srv.now()).toISOString() });
          return res(200, bookView(b));
        }
        if (method === 'PATCH' && !sub) {
          if (body.totalPages !== undefined) b.totalPages = body.totalPages >= 1 ? Math.min(9999, body.totalPages) : null;
          if (body.currentPage !== undefined) b.currentPage = Math.min(Math.max(0, Math.round(body.currentPage) || 0), b.totalPages || 9999); // 전체 쪽수까지로 자른다 (결정 #133)
          return res(200, bookView(b));
        }
        if (method === 'GET' && sub === '/rooms') {
          let k = 0; const names = {};
          return res(200, (user.imports || []).filter((x) => x.bookId === b.id).reverse().map((x) => ({ ...x.view, messages: x.msgs.map((g) => ({ mine: g.uid === user.id,
            author: g.uid === user.id ? '나' : names[g.uid] || (names[g.uid] = '참여자 ' + String.fromCharCode(65 + k++)), page: g.page, content: g.content, createdAt: iso(g.at) })) })));
        }
        if (method === 'GET' && !sub) return res(200, bookView(b));
        if (method === 'GET' && sub === '/notes') return res(200, b.notes.slice().reverse());
        if (method === 'POST' && sub === '/notes') {
          const content = String(body.content == null ? '' : body.content);
          if (!content.trim()) return res(400, { error: 'BAD_CONTENT', message: '내용은 1~2000자로 적어 주세요' });
          const n = { id: ++seq, bookId: b.id, type: body.type || 'MEMO', content, page: body.page == null ? null : body.page, createdAt: '2026-11-17T03:00:00Z' };
          b.notes.push(n);
          raise(b, n.page);
          return res(201, { ...n, currentPage: b.currentPage, percent: pct(b) });
        }
        if (method === 'DELETE' && (m = sub.match(/^\/notes\/(\d+)$/))) {
          const i = b.notes.findIndex((n) => n.id === +m[1]);
          if (i < 0) return res(404, { error: 'NOTE_NOT_FOUND', message: '메모를 찾을 수 없어요' });
          b.notes.splice(i, 1);
          return res(204);
        }
        if (method === 'POST' && (sub === '/finish' || sub === '/drop')) {
          if (b.status !== 'READING') return res(409, { error: 'NOT_READING', message: '읽는 중인 책이 아니에요' });
          b.status = sub === '/finish' ? 'DONE' : 'DROPPED';
          b.finishedAt = new Date(srv.now()).toISOString(); // 고정 날짜면 달이 바뀐 뒤 '이번 달 완독' 검사가 깨진다
          if (sub === '/finish') { b.rating = body.rating || null; b.oneLineReview = body.oneLineReview || null; }
          return res(200, bookView(b));
        }
      }
      // 푸시 구독: 공개키(srv.pushKey가 null이면 키 미설정 503)와 올라온 구독(srv.subs), 해제 요청(srv.unsubs)
      if (method === 'GET' && path === '/me/push-key') {
        if (srv.pushKey == null) return res(503, { error: 'PUSH_NOT_CONFIGURED', message: '알림 서버 설정이 아직 없어요' });
        return res(200, { publicKey: srv.pushKey });
      }
      if (method === 'POST' && path === '/me/push-subscription') {
        srv.subs.push(body);
        return res(200, { id: ++seq, endpoint: body.endpoint });
      }
      if (method === 'DELETE' && path.startsWith('/me/push-subscription')) {
        srv.unsubs.push(decodeURIComponent((path.split('endpoint=')[1] || '')));
        return res(204);
      }
      return res(404, { error: 'NOT_FOUND', message: '없는 주소예요' });
    },
  };
  return srv;
}

module.exports = { load, closeAll, sleep, kstToday, fakeServer, KEY };
