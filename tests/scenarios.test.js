// 시나리오 테스트: frontend/index.html을 가상 브라우저(jsdom)에 올려 실제 패널·버튼·로직을 돌린다.
// 3D(three.js)는 올리지 않는다. 화면 그림은 못 보지만 기록·규칙·패널 동작은 확인한다.
// 실행: npm test   (npm install 뒤)
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, closeAll, sleep, kstToday, fakeServer } = require('./load');
test.after(closeAll);

// 페이지에서 오류가 났는지 확인하고 닫는다
const fin = a => { assert.deepEqual(a.errors, [], '페이지에서 오류가 났어요'); a.close(); };
// 종료된 공유방 하나 (가져오기 테스트용)
const room = (id, book, author, text) => `{id:'${id}',kind:'CLOSED',title:'방${id}',book:'${book}',author:'${author}',period:'11.01 ~ 11.08',messages:[{who:'나',text:'${text}'}],deleteAt:Date.now()+5e8,done:false}`;

test('부팅: 오류 없이 열리고 기본 상태가 있다', () => {
  const a = load();
  assert.equal(a.ev('typeof S'), 'object');
  const s = a.state();
  assert.ok(Array.isArray(s.finished) && s.finished.length === 5, '데모 책 5권');
  assert.ok(Array.isArray(s.later) && Array.isArray(s.plaza) && Array.isArray(s.dropped));
  fin(a);
});

test('책 제목 뒤 을/를: 마지막 글자의 받침을 따른다', () => {
  const a = load();
  const t = (s) => a.ev(`eulReul(${JSON.stringify(s)})`);
  assert.equal(t('채식주의자'), '를');
  assert.equal(t('소년이 온다'), '를');
  assert.equal(t('데미안'), '을');
  assert.equal(t('어린 왕자 (개정판)'), '을');
  assert.equal(t('1984'), '를');
  assert.equal(t('2023'), '을');
  assert.equal(t('Dune'), '을(를)');
  fin(a);
});

test('이웃집 추천: 읽는 중·완독만 선택하고, 집마다 한 권을 저장하며 확인 후 다시 꽂는다', () => {
  const a = load();
  a.ev(`S.reading={id:99,title:'읽는 중인 책',author:'저자',notes:[],page:10};
    S.dropped=[{id:100,title:'포기한 책'}];S.later=[{id:101,title:'나중 책'}];
    ROOM_L=L;VIEW='village';openV('neighbor:neighbor-0');openNeighbor('shelf')`);
  assert.equal(a.ev('VIEW'), 'neighbor');
  const text = a.doc.getElementById('panel').textContent;
  assert.match(text, /읽는 중인 책/);
  assert.doesNotMatch(text, /포기한 책|나중 책/);
  assert.equal(a.ev("putRecommendation('finished:100')"), false);
  assert.equal(a.ev("putRecommendation('later:101')"), false);
  a.click('#panel [data-act=giftPut][data-key=reading]');
  assert.equal(a.state().recommendations['neighbor-0'].book.title, '읽는 중인 책');
  assert.equal(a.state().reading.title, '읽는 중인 책', '추천해도 내 책은 그대로 남아야 해요');
  assert.equal(a.ev("putRecommendation('finished:1')"), false);
  const restored = load({ state: a.state() });
  restored.ev("ROOM_L=L;VIEW='village';visitNeighbor('neighbor-0');openNeighbor('shelf')");
  assert.equal(restored.doc.querySelector('[data-act=giftPut]'), null);
  restored.ev("neighborAction('giftRead',{dataset:{house:'neighbor-0'}})");
  assert.ok(restored.state().recommendations['neighbor-0'], '방문자는 집 주인 대신 확인 처리할 수 없어요');
  restored.click('[data-act=giftOwner]');
  restored.click('[data-act=giftRead]');
  assert.equal(restored.state().recommendations['neighbor-0'], undefined);
  assert.ok(restored.doc.querySelector('[data-act=giftPut]'));
  assert.equal(restored.ev("putRecommendation('finished:1')"), true);
  restored.ev("leaveNeighbor();visitNeighbor('neighbor-1')");
  assert.equal(restored.ev("putRecommendation('finished:1')"), true, '다른 집에는 별도로 추천할 수 있어요');
  fin(restored);
  fin(a);
});

test('빈 책장: 읽을 책 올리기 버튼이 소파의 책 등록 창으로 바로 연결된다', () => {
  const a = load();
  a.ev(`S.onboard=0;S.reading=null;S.finished=[];openF('shelf')`);
  const btn = a.doc.querySelector('#panel [data-act="shelfToSofa"]');
  assert.ok(btn, '빈 책장에 버튼이 보여야 한다');
  btn.click();
  assert.equal(a.ev('panelOpen'), 'sofa');
  assert.ok(a.doc.getElementById('bt'), '제목 입력칸이 있는 등록 화면이어야 한다');
  a.ev(`S.reading={id:1,title:'t',author:'a',totalPages:100,page:0,progress:0,notes:[],rooms:[]};openF('shelf')`);
  assert.equal(a.doc.querySelector('#panel [data-act="shelfToSofa"]'), null, '읽는 책이 있으면 버튼을 숨긴다');
});

test('추천받은 책: 내 책장에 표시하고 확인하면 칸을 비우며, 추천할 책이 없으면 빈 안내를 보인다', () => {
  const a = load();
  a.ev(`S.recommendations.me={from:'neighbor-0',book:{title:'추천받은 책',author:'저자'},at:Date.now()};render();openF('shelf')`);
  assert.match(a.doc.getElementById('panel').textContent, /추천받은 책/);
  assert.equal(a.doc.getElementById('giftMark').style.display, 'block');
  a.click('[data-act=giftRead]');
  assert.equal(a.state().recommendations.me, undefined);
  assert.equal(a.doc.getElementById('giftMark').style.display, 'none');
  a.ev("S.finished=[];S.reading=null;closePanel();ROOM_L=L;VIEW='village';visitNeighbor('neighbor-0');openNeighbor('shelf')");
  assert.match(a.doc.getElementById('panel').textContent, /아직 추천할 수 있는 책이 없어요/);
  assert.equal(a.doc.querySelector('[data-act=giftPut]'), null);
  fin(a);
});

test('모닥불 이름: 직접 지은 방 이름이 마을 목록에 책 제목 대신 그대로 보인다', () => {
  const a = load();
  const input = (id, value) => { const el = a.doc.getElementById(id); el.value = value; el.dispatchEvent(new a.w.Event('input', { bubbles: true })); };
  a.ev("VIEW='village';openV('fire:new')");
  a.change('#rbook', 'typed');
  input('rbookt', '읽는 책');
  input('rname', '내가 지은 이름');
  a.click('#panel [data-act=rcreate]');
  assert.ok(a.ev("vilList()").some(r => r.short === '내가 지은 이름'));
  fin(a);
});

test('각자 읽기 방: 부제에 책 제목 대신 "각자 읽기"를, 이름 옆에는 읽는 책을 붙인다', () => {
  const a = load();
  const input = (id, value) => { const el = a.doc.getElementById(id); el.value = value; el.dispatchEvent(new a.w.Event('input', { bubbles: true })); };
  a.ev("VIEW='village';openV('fire:new')");
  a.click('#panel [data-act=rkind][data-v=OWN]');
  a.change('#rbook', 'typed');
  input('rbookt', '데미안');
  input('rname', '책 자랑');
  a.click('#panel [data-act=rcreate]');
  const room = a.state().news.find(n => n.title === '책 자랑');
  assert.equal(a.ev(`rcBookTag(S.news.find(n=>n.id==='${room.id}'),'나')`), ' 『데미안』');
  assert.match(a.ev(`rcBookTag(S.news.find(n=>n.id==='${room.id}'),'나무')`), /^ 『.+』$/);
  a.ev(`S.news.find(n=>n.id==='${room.id}').book='채식주의자 같은 아주 긴 책 제목'`);
  assert.equal(a.ev(`rcBookTag(S.news.find(n=>n.id==='${room.id}'),'나')`), ' 『채식주의자』');
  a.ev(`S.news.find(n=>n.id==='${room.id}').rtype='SAME'`);
  assert.equal(a.ev(`rcBookTag(S.news.find(n=>n.id==='${room.id}'),'나')`), '');
  fin(a);
});

test('분리된 마을·공유방: 개설 입력, 동의, Enter 전송, 장면 나가기와 재입장이 이어진다', () => {
  const a = load();
  const input = (id, value) => {
    const el = a.doc.getElementById(id);
    el.value = value;
    el.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  };
  a.ev("VIEW='village';openV('fire:new')");
  a.change('#rbook', 'typed');
  input('rbookt', '분리 확인 책');
  input('rname', '분리 확인 모닥불');
  input('rmax', '4');
  a.click('#panel [data-act=rcreate]');
  const room = a.state().news.find(n => n.title === '분리 확인 모닥불');
  assert.equal(room.book, '분리 확인 책');
  assert.equal(room.max, 4);
  a.ev(`openV('room:${room.id}')`);
  a.click('#panel [data-act=rcAgree]');
  assert.equal(a.ev('VIEW'), 'shared');
  input('rc', '공유방에 남기는 글');
  a.doc.getElementById('rc').dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(a.state().news.find(n => n.id === room.id).messages.length, 1, '전송 이벤트가 중복 연결되면 안 돼요');
  a.click('#campSide [data-camp=info]');
  assert.ok(a.doc.getElementById('campModal').classList.contains('open'));
  a.click('#campModalPanel [data-act=cmClose]');
  assert.equal(a.ev('VIEW'), 'shared');
  a.click('#campExit');
  a.click('#campModalPanel [data-act=campLeave]');
  assert.equal(a.ev('VIEW'), 'village');
  const restored = load({ state: a.state() });
  restored.ev(`VIEW='village';openV('room:${room.id}')`);
  assert.equal(restored.ev('VIEW'), 'shared');
  assert.match(restored.doc.getElementById('rcLog').textContent, /공유방에 남기는 글/);
  fin(restored);
  fin(a);
});

test('분리된 내 방: 입력 이벤트로 책·메모를 저장하고 다시 열어도 유지된다', () => {
  const a = load();
  const input = (id, value) => {
    const el = a.doc.getElementById(id);
    el.value = value;
    el.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  };
  a.ev("openF('sofa')");
  input('bt', '분리 확인용 책');
  input('ba', '테스트 저자');
  input('btp', '240');
  a.click('#panel [data-act=addBook]');
  input('nc', '다시 열어도 남는 메모');
  a.click('#panel [data-act=addNote]');
  a.ev("openF('lamp')");
  a.click('#panel [data-act=startTimer]');
  assert.equal(a.state().session.status, 'RUNNING');
  const restored = load({ state: a.state() });
  restored.ev("openF('sofa')");
  assert.match(restored.doc.getElementById('panel').textContent, /다시 열어도 남는 메모/);
  assert.equal(restored.state().reading.totalPages, 240);
  restored.ev("VIEW='village';openV('board')");
  assert.ok(restored.doc.querySelector('#panel [data-act=newRoom]'), '내 방 버튼 처리가 마을 버튼을 가로채면 안 돼요');
  restored.click('#panel [data-act=newRoom]');
  assert.equal(restored.ev('panelOpen'), 'fire:new');
  fin(restored);
  fin(a);
});

// ---- 마을 키보드 이동 (결정 #99): 방향키·WASD. 화면이 비스듬히 내려다보므로 화면 위 = 마을 좌표 (-x,-z) 쪽 ----
const key = (a, type, code, target) => (target || a.doc).dispatchEvent(new a.w.KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
const vilAt = async (a) => {
  a.ev('enterVillage()');
  await sleep(350);
  a.ev('Object.assign(sim, { x: 10, z: 12, mode: "idle", after: null })');
};
const pos = (a) => JSON.parse(a.ev('JSON.stringify([sim.x, sim.z])'));

test('키보드 이동: 마을에서 방향키·WASD를 누르는 동안 화면 방향으로 걷고, 떼면 멈추며, 대각선도 같은 속도다', async () => {
  const a = load();
  await vilAt(a);
  key(a, 'keydown', 'ArrowUp');
  a.ev('stepSim(0.5)');
  let [x, z] = pos(a);
  assert.ok(x < 10 && z < 12 && Math.abs(10 - x - (12 - z)) < 1e-6, '화면 위로 = 마을 (-x,-z) 쪽');
  const straight = Math.hypot(10 - x, 12 - z);
  assert.ok(Math.abs(straight - 4.6 * 0.5) < 1e-6, '마을 걷기 속도 그대로');
  key(a, 'keyup', 'ArrowUp');
  a.ev('stepSim(0.5)');
  assert.deepEqual(pos(a), [x, z], '떼면 멈춘다');
  // 대각선(위+오른쪽 = W+D)도 같은 속도
  a.ev('Object.assign(sim, { x: 10, z: 12 })');
  key(a, 'keydown', 'KeyW');
  key(a, 'keydown', 'KeyD');
  a.ev('stepSim(0.5)');
  [x, z] = pos(a);
  assert.ok(Math.abs(Math.hypot(x - 10, z - 12) - straight) < 1e-6, '대각선이 더 빠르지 않다');
  assert.ok(z < 12 && Math.abs(x - 10) < 1e-6, '위+오른쪽 = 마을 -z 쪽');
  key(a, 'keyup', 'KeyW');
  key(a, 'keyup', 'KeyD');
  fin(a);
});

test('키보드 이동: 입력칸·한글 조합 중·창이 열린 동안에는 움직이지 않고, 창을 벗어나면 눌린 키를 잊는다', async () => {
  const a = load();
  await vilAt(a);
  const still = (why) => {
    a.ev('stepSim(0.5)');
    assert.deepEqual(pos(a), [10, 12], why);
  };
  const pz = a.doc.getElementById('pz'); // 마을 어디서나 떠 있는 채팅 입력칸 (결정 #94)
  pz.focus();
  key(a, 'keydown', 'KeyW', pz);
  still('채팅에 w를 쳐도 걷지 않는다');
  key(a, 'keyup', 'KeyW', pz);
  pz.blur();
  a.doc.dispatchEvent(new a.w.KeyboardEvent('keydown', { code: 'KeyA', key: 'ㅁ', isComposing: true, bubbles: true }));
  still('한글 조합 중');
  key(a, 'keyup', 'KeyA');
  a.ev(`openV('board'); Object.assign(sim, { x: 10, z: 12, mode: 'idle', after: null })`); // 게시판을 열면 게시판 앞으로 걸어가므로 멈춰 두고 키만 본다
  key(a, 'keydown', 'ArrowLeft');
  still('창이 열린 동안');
  key(a, 'keyup', 'ArrowLeft');
  a.ev('closePanel()');
  key(a, 'keydown', 'ArrowDown');
  a.w.dispatchEvent(new a.w.Event('blur'));
  still('창을 벗어나면 눌린 키를 잊는다 (keyup을 못 받아도 혼자 걷지 않는다)');
  key(a, 'keyup', 'ArrowDown');
  key(a, 'keydown', 'ArrowDown');
  a.ev(`openV('board'); Object.assign(sim, { x: 10, z: 12, mode: 'idle', after: null })`);
  still('걷던 중에 창이 열리면 멈춘다');
  a.ev('closePanel()');
  still('창을 닫은 뒤에는 키를 새로 눌러야 걷는다');
  key(a, 'keyup', 'ArrowDown');
  fin(a);
});

test('키보드 이동: 글을 보낸 뒤 비어 있는 채팅 입력칸에서는 방향키로 걷고(글이 있으면 안 걷는다), Esc로 입력칸을 빠져나오면 WASD도 된다 (결정 #100)', async () => {
  const a = load();
  await vilAt(a);
  const pz = a.doc.getElementById('pz');
  pz.focus();
  pz.value = '안녕';
  key(a, 'keydown', 'ArrowUp', pz);
  a.ev('stepSim(0.5)');
  key(a, 'keyup', 'ArrowUp', pz);
  assert.deepEqual(pos(a), [10, 12], '쓰던 글이 있으면 방향키는 글자 사이를 옮기는 데 쓴다');
  pz.value = '';
  key(a, 'keydown', 'ArrowUp', pz);
  a.ev('stepSim(0.5)');
  key(a, 'keyup', 'ArrowUp', pz);
  assert.notDeepEqual(pos(a), [10, 12], '비어 있으면 방향키로 걷는다 (보낸 뒤 커서가 남아 있어도)');
  a.ev('Object.assign(sim, { x: 10, z: 12 })');
  key(a, 'keydown', 'KeyW', pz);
  a.ev('stepSim(0.5)');
  key(a, 'keyup', 'KeyW', pz);
  assert.deepEqual(pos(a), [10, 12], 'WASD는 입력칸에서는 글자다');
  pz.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  assert.notEqual(a.doc.activeElement, pz, 'Esc로 입력칸을 빠져나온다');
  key(a, 'keydown', 'KeyW');
  a.ev('stepSim(0.5)');
  key(a, 'keyup', 'KeyW');
  assert.notDeepEqual(pos(a), [10, 12], '빠져나오면 WASD로 걷는다');
  fin(a);
});

test('키보드 이동: 클릭으로 가던 중 키를 누르면 그 이동과 도착 동작을 취소하고, 마을 경계를 넘지 않는다', async () => {
  const a = load();
  await vilAt(a);
  a.ev('window.ARRIVED = 0; walkTo(20, 20, () => { window.ARRIVED++; })');
  key(a, 'keydown', 'ArrowRight');
  a.ev('stepSim(0.3)');
  key(a, 'keyup', 'ArrowRight');
  for (let i = 0; i < 40; i++) a.ev('stepSim(0.1)');
  assert.notEqual(a.ev('sim.mode'), 'walk', '클릭 이동은 취소된다');
  assert.equal(a.ev('window.ARRIVED'), 0, '취소된 이동의 도착 동작(집·게시판 열기)은 실행되지 않는다');
  // 경계: 오래 눌러도 클릭 이동과 같은 경계 안
  key(a, 'keydown', 'ArrowUp');
  for (let i = 0; i < 100; i++) a.ev('stepSim(0.1)');
  key(a, 'keyup', 'ArrowUp');
  const [x, z] = pos(a);
  assert.ok(x >= a.ev('L.minX || 1.1') - 1e-9 && z >= a.ev('L.minZ || 0.8') - 1e-9, '마을 밖으로 나가지 않는다');
  // 다시 클릭하면 클릭 이동으로
  a.ev('walkTo(10, 12)');
  assert.equal(a.ev('sim.mode'), 'walk');
  fin(a);
});

test('키보드 이동(내 방): 방향키·WASD로 걷고 방 바닥 밖으로 나가지 않으며, 소파에 앉아 있으면 일어나서 걷고, 창이 열린 동안은 걷지 않는다 (결정 #102)', async () => {
  const a = load();
  assert.equal(a.ev('VIEW'), 'room');
  const mid = JSON.parse(a.ev('JSON.stringify([((L.minX || 1.1) + L.X - 0.4) / 2, ((L.minZ || 0.8) + L.Y - 0.4) / 2])'));
  a.ev(`Object.assign(sim, { x: ${mid[0]}, z: ${mid[1]}, mode: 'idle', after: null })`);
  key(a, 'keydown', 'ArrowUp');
  a.ev('stepSim(0.2)');
  key(a, 'keyup', 'ArrowUp');
  let [x, z] = pos(a);
  assert.ok(x < mid[0] && z < mid[1], '화면 위로 = (-x,-z) 쪽 (마을과 같은 시점)');
  assert.ok(Math.abs(Math.hypot(mid[0] - x, mid[1] - z) - 3.4 * 0.2) < 1e-6, '방 걷기 속도(클릭 이동과 같음)');
  // 경계: 오래 눌러도 방 바닥 안
  key(a, 'keydown', 'KeyD');
  for (let i = 0; i < 60; i++) a.ev('stepSim(0.1)');
  key(a, 'keyup', 'KeyD');
  [x, z] = pos(a);
  assert.ok(x <= a.ev('L.X - 0.4') + 1e-9 && z >= a.ev('L.minZ || 0.8') - 1e-9, '방 밖으로 나가지 않는다');
  // 소파에 앉아 있으면 일어나서 걷는다
  a.ev(`Object.assign(sim, { mode: 'sit', sit: 1, x: SIT[0], z: SIT[1] })`);
  key(a, 'keydown', 'ArrowDown');
  a.ev('stepSim(0.2)');
  key(a, 'keyup', 'ArrowDown');
  assert.equal(a.ev('isSit()'), false, '일어난다');
  // 창(가구 패널)이 열린 동안은 걷지 않는다
  a.ev(`openF('shelf'); Object.assign(sim, { x: ${mid[0]}, z: ${mid[1]}, mode: 'idle', after: null })`);
  key(a, 'keydown', 'ArrowLeft');
  a.ev('stepSim(0.2)');
  key(a, 'keyup', 'ArrowLeft');
  assert.deepEqual(pos(a), mid, '창이 열린 동안');
  fin(a);
});

test('내가 연 모닥불 표시: 마을 모닥불 이름표 앞에 왕관, 남의 모닥불에는 없다 (결정 #103)', () => {
  const a = load();
  assert.match(a.ev('fireMine({ mine: true })'), /class="crown"/);
  assert.match(a.ev('fireMine({ mine: true })'), /내가 연 모닥불/);
  assert.equal(a.ev('fireMine({ mine: false })'), '');
  fin(a);
});

test('마을 구역: 모닥불 자리 8개는 모두 모닥불 구역 안이고 광장 밖이다', () => {
  const a = load();
  const { VSLOTS, PLAZA, ZONE } = JSON.parse(a.ev('JSON.stringify({VSLOTS,PLAZA,ZONE})'));
  assert.equal(VSLOTS.length, 8);
  for (const [x, z] of VSLOTS) {
    assert.ok(x > ZONE.x0 && x < ZONE.x1 && z > ZONE.z0 && z < ZONE.z1, `모닥불 자리 (${x},${z})가 모닥불 구역 밖`);
    assert.ok(!(x > PLAZA.x0 && x < PLAZA.x1 && z > PLAZA.z0 && z < PLAZA.z1), `모닥불 자리 (${x},${z})가 광장 안`);
  }
  assert.ok(PLAZA.x1 <= ZONE.x0, '광장과 모닥불 구역이 겹침');
  fin(a);
});

test('마을 모닥불 자리: 열린 방 → 곧 열릴 방 순서이고, 종료된 방은 마을에 모닥불이 없다', () => {
  const a = load();
  a.ev(`S.news=[${room('k1', 'a', 'x', '.')},{id:'s1',kind:'SOON',title:'s',opensAt:Date.now()+1e6},{id:'o1',kind:'OPEN',title:'o'},${room('k2', 'b', 'x', '.')}]`);
  assert.equal(a.ev(`vilOrder().map(n=>n.kind).join(',')`), 'OPEN,SOON');
  fin(a);
});

test('모닥불 시간: 1~7시간 진행 시간으로 만들고, 하루 3번까지만 피운다', () => {
  const a = load();
  const make = h => { a.ev("VIEW='village';openV('fire:new')"); a.click('#panel [data-act=rkind][data-v=OWN]'); a.click(`#panel [data-act=rhours][data-v="${h}"]`); a.click('#panel [data-act=rcreate]'); };
  make(5);
  const r = a.state().news.find(n => n.mine);
  assert.equal(Math.round((r.closesAt - r.opensAt) / 36e5), 5);
  a.ev("S.news.forEach(n=>{if(n.mine)n.kind='CLOSED'})");   // 동시 2개 제한에 걸리지 않게 종료로 돌린다
  make(1); make(2);
  assert.equal(a.state().roomLog.length, 3);
  a.ev("S.news.forEach(n=>{if(n.mine)n.kind='CLOSED'})");
  make(3);
  assert.equal(a.state().roomLog.length, 3, '하루 3번이 넘으면 만들어지지 않는다');
  assert.match(a.doc.getElementById('rerr').textContent, /하루에 3번/);
  fin(a);
});

test('모닥불 시간: 장면에 머문 시간이 오늘 읽은 시간에 더해지고, 시간이 다 되면 광장으로 돌아온다', () => {
  const a = load();
  a.ev(`S.news=[{id:'c1',kind:'OPEN',title:'방',book:'책',author:'저자',rtype:'OWN',agreed:true,people:1,max:8,mine:true,opensAt:Date.now()-36e5,closesAt:Date.now()+36e5,members:[],messages:[]}];
        VIEW='village';enterCamp(S.news[0]);campSince=Date.now()-30*60000;`);
  assert.equal(a.ev('VIEW'), 'shared');
  a.ev('leaveCamp()');
  assert.equal(a.ev('todayMin()'), 30);
  a.ev('S.sessions.forEach(x=>{x.startedAt-=4e6;x.endedAt-=4e6})');   // 처음 기록과 겹치지 않게 뒤로 민다
  const base = a.ev('todayMin()');
  a.ev(`enterCamp(S.news[0]);campSince=Date.now()-10*60000-1000;S.news[0].closesAt=Date.now()-1;fireSharedRoomsDue()`);
  assert.equal(a.ev('VIEW'), 'village');
  assert.equal(a.state().news[0].kind, 'CLOSED');
  assert.equal(a.ev('todayMin()') - base, 10);
  fin(a);
});

test('공유방 입력: 폰(터치)에서는 Enter가 줄바꿈이라 보내지 않는다', () => {
  const a = load({ touch: true });
  a.ev(`S.news=[{id:'t1',kind:'OPEN',title:'방',book:'책',author:'저자',rtype:'OWN',agreed:true,people:1,max:8,mine:true,members:[],messages:[]}];VIEW='village';openV('room:t1')`);
  const rc = a.doc.getElementById('rc');
  rc.value = '첫 줄';
  rc.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  const ev = new a.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  rc.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, false);
  assert.equal(a.state().news[0].messages.length, 0);
  fin(a);
});

test('책 검색: ISBN-10은 13자리로 바꾸고 틀린 ISBN은 걸러 낸다', async () => {
  const a = load();
  assert.equal(a.ev(`toIsbn13('8936434128')`), '9788936434120');
  assert.equal(a.ev(`toIsbn13('978-89-364-3412-0')`), '9788936434120');
  assert.equal(a.ev(`toIsbn13('9788936434121')`), '');
  assert.equal(a.ev(`toIsbn13('123')`), '');
  assert.equal(a.ev(`toIsbn13('1234567890')`), '', 'ISBN-10 검사 숫자가 틀리면 거른다');
  const r = await a.ev(`searchBooks('9788936434121')`);
  assert.match(r.err, /ISBN이 올바르지 않아요/);
  fin(a);
});

test('모닥불 인원: 최대 10명까지만 정할 수 있다', () => {
  const a = load();
  const input = (id, value) => { const el = a.doc.getElementById(id); el.value = value; el.dispatchEvent(new a.w.Event('input', { bubbles: true })); };
  a.ev("VIEW='village';openV('fire:new')");
  a.click('#panel [data-act=rkind][data-v=OWN]');
  input('rmax', '11');
  a.click('#panel [data-act=rcreate]');
  assert.match(a.doc.getElementById('rerr').textContent, /2~10명/);
  input('rmax', '10');
  a.click('#panel [data-act=rcreate]');
  assert.equal(a.state().news.filter(n => n.mine).length, 1);
  fin(a);
});

test('공유방 글: 보낸 글은 삭제도 수정도 할 수 없다', () => {
  const a = load();
  a.ev(`S.news=[{id:'d1',kind:'OPEN',title:'방',book:'책',author:'저자',rtype:'OWN',agreed:true,people:1,max:8,mine:true,members:[],messages:[{id:'m1',who:'나',text:'안녕',ts:Date.now()}]}];VIEW='village';openV('room:d1')`);
  assert.equal(a.doc.querySelector('[data-act=rcDelAsk]'), null);
  assert.equal(a.doc.querySelector('.rm-x'), null);
  fin(a);
});

test('스탠드: 3시간 넘긴 "확인 필요" 상태에서 완독을 누르면 먼저 확인 창이 열리고 기록은 남지 않는다', () => {
  const a = load();
  a.ev(`S.reading={id:1,title:'T',author:'a',totalPages:null,page:0,progress:0,notes:[],startedAt:'11.17'};
        const n=Date.now();S.session={startedAt:n-4*36e5,lastCheckAt:n-4*36e5+70*6e4,status:'NEEDS_CONFIRM'};
        openF('sofa');panelView={mode:'finish'};renderPanel()`);
  const before = a.state().finished.length;
  a.click('#panel [data-act=doFinish]');
  const s = a.state();
  assert.equal(a.ev('panelOpen'), 'lamp', '스탠드 확인 창이 열려야 해요');
  assert.equal(s.finished.length, before, '완독 처리되면 안 돼요');
  assert.ok(s.session, '세션이 그대로여야 해요');
  fin(a);
});

test('스탠드: 확인 없이 끝나도 마지막 확인 시각(70분)까지만 기록한다', () => {
  const a = load();
  a.ev(`const n=Date.now();S.session={startedAt:n-4*36e5,lastCheckAt:n-4*36e5+70*6e4,status:'NEEDS_CONFIRM'};endSession(Date.now(),'LAMP',true)`);
  assert.deepEqual(a.state().sessions.map(x => x.minutes), [70]);
  fin(a);
});

test('스탠드: 1분 미만(59초)은 기록하지 않고 61초는 1분으로 기록한다', () => {
  const a = load();
  a.ev(`S.sessions=[];S.session={startedAt:Date.now()-59000,lastCheckAt:Date.now()-59000,status:'RUNNING'};endSession(Date.now(),'LAMP',true)`);
  assert.equal(a.state().sessions.length, 0);
  a.ev(`S.session={startedAt:Date.now()-61000,lastCheckAt:Date.now()-61000,status:'RUNNING'};endSession(Date.now(),'LAMP',true)`);
  assert.deepEqual(a.state().sessions.map(x => x.minutes), [1]);
  fin(a);
});

test('스탠드: 직접 입력은 켠 뒤 지난 시간 안이어야 한다', () => {
  const a = load();
  a.ev(`S.session={startedAt:Date.now()-10*6e4,lastCheckAt:Date.now()-10*6e4,status:'NEEDS_CONFIRM'};openF('lamp');panelView={mode:'cmanual'};renderPanel()`);
  a.doc.getElementById('cm').value = '600';
  a.click('#panel [data-act=confirmManual]');
  assert.match(a.doc.getElementById('cmE').textContent, /지난 시간/);
  assert.ok(a.state().session, '거절되면 세션이 남아야 해요');
  fin(a);
});

test('오늘 읽은 시간: 한국 시간 종료일이 오늘인 세션만 센다', () => {
  const a = load();
  a.ev(`S.sessions=[{startedAt:Date.now()-20*6e4,endedAt:Date.now(),minutes:20,by:'LAMP'},{startedAt:Date.now()-31*36e5,endedAt:Date.now()-30*36e5,minutes:45,by:'LAMP'}]`);
  assert.equal(a.ev('todayMin()'), 20);
  fin(a);
});

test('진행률: 전체 쪽수가 없으면 0, 있으면 퍼센트', () => {
  const a = load();
  assert.equal(a.ev('(()=>{const r={totalPages:null,page:50,progress:50};updProgress(r);return r.progress})()'), 0);
  assert.equal(a.ev('(()=>{const r={totalPages:100,page:50};updProgress(r);return r.progress})()'), 50);
  assert.equal(a.ev('(()=>{const r={totalPages:100,page:150};updProgress(r);return r.progress})()'), 100);
  fin(a);
});

test('책 등록: 전체 쪽수는 꼭 1~9999 (비우거나 음수·0이면 올리지 않고 안내, 9999를 넘으면 자르지 않고 안내) (결정 #134·#148)', () => {
  const cases = [['-10', null], ['0', null], ['', null], ['1e21', 'over'], ['99999', 'over'], ['320', 320]];
  for (const [input, expected] of cases) {
    const a = load();
    a.ev(`S.reading=null;openF('sofa');panelView={t:'책',a:'저자',tp:'${input}'};renderPanel()`);
    a.click('#panel [data-act=addBook]');
    if (expected === null || expected === 'over') {
      assert.equal(a.state().reading, null, `입력 "${input}"은 소파에 올리지 않는다`);
      assert.match(text(a, 'btpE'), expected === 'over' ? /9999쪽까지/ : /전체 쪽수를 먼저 입력해 주세요/);
    } else assert.equal(a.state().reading.totalPages, expected, `입력 "${input}"`);
    fin(a);
  }
});

test('월 목표: 범위를 벗어나면 1~99로 맞추고 빈 값은 이전 값을 유지한다 (이번 달 목표는 S.goals에 달별로 저장)', () => {
  const a = load();
  const goal = () => a.ev('goalFor(curYM()).goal');
  a.ev(`openF('calendar')`);
  a.change('#goal', '0'); assert.equal(goal(), 1);
  a.change('#goal', '500'); assert.equal(goal(), 99);
  assert.equal(a.doc.getElementById('goal').value, '99', '칸 값도 같이 바뀌어야 해요');
  a.change('#goal', ''); assert.equal(goal(), 99);
  fin(a);
});

test('완독일: 연도까지 저장하고, 작년 같은 달 책은 이번 달 완독 수에 세지 않는다', () => {
  const { y, m } = kstToday();
  const a = load();
  a.ev(`S.reading={id:7,title:'신규',author:'a',totalPages:100,page:100,progress:100,notes:[],startedAt:'11.17'};S.session=null;openF('sofa');panelView={mode:'finish',rating:4};renderPanel()`);
  a.click('#panel [data-act=doFinish]');
  const last = a.state().finished.at(-1).finishedAt;
  assert.match(last, /^\d{4}\.\d{1,2}\.\d{2}$/);
  a.ev(`S.finished=[{id:91,title:'a',finishedAt:'${y - 1}.${m}.05',notes:[],rooms:[]},{id:92,title:'b',finishedAt:'${y}.${m}.05',notes:[],rooms:[]}]`);
  assert.equal(a.ev('calData().done'), 1, '작년 같은 달 책을 세면 안 돼요');
  fin(a);
});

test('완독일 이관: 연도 없는 예전 값은 불러올 때 오늘 이전 가장 가까운 날짜로 연도가 붙는다', () => {
  const { y, m, d } = kstToday();
  const s = load().state();
  s.finished = [{ id: 1, title: 'x', finishedAt: '11.01', notes: [], rooms: [] }];
  s.dropped = [{ id: 2, title: 'z', finishedAt: '12.25', notes: [] }];
  const a = load({ state: s });
  const yr = (mo, dd) => ((mo > m || (mo === m && dd > d)) ? y - 1 : y);
  const t = a.state();
  assert.equal(t.finished[0].finishedAt, `${yr(11, 1)}.11.01`);
  assert.equal(t.dropped[0].finishedAt, `${yr(12, 25)}.12.25`);
  fin(a);
});

test('광장 글은 하루가 지나면 불러올 때 지워진다', () => {
  const s = load().state();
  s.plaza = [{ who: '@a', text: '오래됨', ts: Date.now() - 25 * 36e5, mine: false }, { who: '@b', text: '최근', ts: Date.now() - 36e5, mine: false }];
  const a = load({ state: s });
  assert.deepEqual(a.state().plaza.map(p => p.text), ['최근']);
  fin(a);
});

test('저장 실패: 저장소가 막히면 한 번만 알린다', async () => {
  const a = load();
  a.w.Storage.prototype.setItem = () => { throw new Error('quota'); };
  a.ev('save()'); await sleep(20);
  const toast = a.doc.getElementById('toast');
  assert.match(toast.textContent, /저장 공간/);
  toast.textContent = '';
  a.ev('save()'); await sleep(20);
  assert.equal(toast.textContent, '', '연속 실패에는 다시 알리지 않아요');
  fin(a);
});

test('마을 대화: 마을 어디서나 채팅창이 뜨고 보낼 수 있으며(결정 #94), 300자로 자르고(결정 #93), 마을을 떠나면 숨고, 글자는 그대로 보인다(HTML 주입 방지)', async () => {
  const a = load();
  a.ev('enterVillage()'); await sleep(350);
  assert.equal(a.ev('VIEW'), 'village');
  const wrap = a.doc.getElementById('stageWrap');
  // 광장 밖이어도 마을 안이면 채팅창이 뜬다 (결정 #94)
  a.ev(`Object.assign(sim,{x:2,z:5});syncPlazaChat()`);
  assert.ok(!a.ev('inPlaza(2,5)'));
  assert.ok(wrap.classList.contains('pz'), '마을 어디서나 채팅창이 떠야 해요');
  a.doc.getElementById('pz').value = '가'.repeat(310); a.ev('plazaSend()');
  assert.equal(a.state().plaza.at(-1).text.length, 300);
  assert.equal(a.doc.getElementById('pz').maxLength, 300);
  a.doc.getElementById('pz').value = '<img src=x onerror=alert(1)>'; a.ev('plazaSend()');
  assert.equal(a.doc.querySelector('#pzLog img'), null, '태그가 요소로 만들어지면 안 돼요');
  assert.match(a.doc.getElementById('pzLog').textContent, /<img src=x/);
  // 공백만
  const n = a.state().plaza.length;
  a.doc.getElementById('pz').value = '   '; a.ev('plazaSend()');
  assert.equal(a.state().plaza.length, n);
  // 광장 밖에서도 보낸다
  a.doc.getElementById('pz').value = '밖에서'; a.ev('plazaSend()');
  assert.equal(a.state().plaza.at(-1).text, '밖에서', '광장 밖에서도 보낼 수 있어요');
  // 마을을 떠나면 숨는다
  a.ev("VIEW = 'room'; syncPlazaChat()");
  assert.ok(!wrap.classList.contains('pz'), '마을 밖에서는 채팅창이 숨어야 해요');
  fin(a);
});

test('채팅 도배 방지: 3초에 3건까지, 같은 글은 30초 안에 연속 금지, 광장과 공유방은 따로 센다 (결정 #61)', () => {
  const a = load();
  const gate = (k, t, at) => a.ev(`chatGate(${JSON.stringify(k)},${JSON.stringify(t)},${at})`);
  const mark = (k, t, at) => a.ev(`chatMark(${JSON.stringify(k)},${JSON.stringify(t)},${at})`);
  const T = 1_000_000;
  for (const [i, t] of ['하나', '둘', '셋'].entries()) { assert.equal(gate('room', t, T + i * 1000), ''); mark('room', t, T + i * 1000); }
  assert.equal(gate('room', '넷', T + 2999), '조금 뒤에 보내 주세요', '3초 안에 3건이 찼으면 4번째는 막는다');
  assert.equal(gate('plaza', '넷', T + 2999), '', '광장은 따로 센다');
  assert.equal(gate('room', '넷', T + 3000), '', '첫 글이 3초 밖으로 나가면 한 자리가 난다');
  // 빠르고 짧게 치는 사람(1.1초마다 한 줄)은 막지 않는다
  for (let i = 0; i < 12; i++) { const at = T + 100_000 + i * 1100; assert.equal(gate('plaza', '짧은 글 ' + i, at), ''); mark('plaza', '짧은 글 ' + i, at); }
  // 같은 글: 직전 글과 같고 30초 안이면 막는다 (앞뒤 공백 무시), 직전 글이 아니면 된다
  mark('room', 'ㅋㅋ', T + 200_000);
  assert.equal(gate('room', ' ㅋㅋ ', T + 204_000), '같은 말을 연달아 보낼 수 없어요');
  assert.equal(gate('room', 'ㅋㅋㅋ', T + 204_000), '');
  assert.equal(gate('room', 'ㅋㅋ', T + 229_999), '같은 말을 연달아 보낼 수 없어요');
  assert.equal(gate('room', 'ㅋㅋ', T + 230_000), '', '정확히 30초가 지나면 된다');
  fin(a);
});

test('채팅 도배 방지: 시각을 안 주면 지금 시각으로 센다', () => {
  const a = load();
  a.ev(`chatMark('room','안녕',Date.now())`);
  assert.equal(a.ev(`chatGate('room','안녕')`), '같은 말을 연달아 보낼 수 없어요');
  fin(a);
});

test('공유방 가져오기: 내 책에 없으면 "나중에 읽을 책"에 담고 다 읽은 책으로 세지 않는다', () => {
  const a = load();
  a.ev(`S.news=[${room('c1', '미지의책', '저자', '안녕')},${room('c2', '미지의책', '저자', '또')},${room('c3', '아몬드', '손원평', '좋았어')}];openF('window')`);
  const finished0 = a.state().finished.length;
  for (const id of ['c1', 'c2', 'c3']) a.click(`#panel [data-act=import][data-id=${id}]`);
  const s = a.state();
  assert.deepEqual(s.later.map(b => `${b.title}:${b.rooms.length}`), ['미지의책:2'], '같은 책은 한 항목에 공유방이 쌓여야 해요');
  assert.equal(s.finished.length, finished0, '다 읽은 책이 늘면 안 돼요');
  assert.equal(s.finished.find(b => b.title === '아몬드').rooms.length, 2, '이미 읽은 책에는 공유방 탭이 붙어야 해요 (데모 1개 + 가져온 1개)');
  assert.ok(s.news.every(n => n.done));
  fin(a);
});

test('공유방 스포 안내: 안 읽은 책이면 대화는 전부 보이고 띠에서 "나중에 읽을 책"에 담을 수 있다 (#43)', () => {
  const a = load();
  const mk = (id, book) => `{id:'${id}',kind:'OPEN',title:'방${id}',book:'${book}',author:'저자',rtype:'SAME',agreed:true,people:2,max:8,members:['@가'],owner:'@가',messages:[{id:'m${id}',who:'@가',text:'결말이 놀라워요',page:300,ts:Date.now()}],period:'11.01 ~ 11.08'}`;
  a.ev(`S.news=[${mk('o1', '미지의책')},${mk('o2', '아몬드')}];S.news.forEach(rcNorm)`);
  assert.equal(a.ev(`rcSpoil(S.news[0])`), true, '안 읽은 책은 스포 안내');
  assert.equal(a.ev(`rcSpoil(S.news[1])`), false, '다 읽은 책은 안내가 없어요');
  a.ev(`panelOpen='room:o1';panelView={};renderPanel()`);
  assert.ok(a.ev(`document.querySelector('#panel .rspoil.bar')`), '대화 위에 스포 띠');
  assert.ok(a.ev(`document.getElementById('rcLog').textContent.includes('결말이 놀라워요')`), '쪽수가 앞서도 글은 가려지지 않아요');
  a.click('#panel [data-act=rcLater]');
  assert.deepEqual(a.state().later.map(b => b.title), ['미지의책']);
  assert.ok(a.ev(`document.querySelector('#panel .rspoil.bar').textContent.includes('담았어요')`));
  fin(a);
});

test('모닥불 장면 대화창: 대화만 있고 탭이 없으며 책 제목을 반복하지 않는다. 참여자·방 정보는 대화창과 별도 모달로 연다', () => {
  const a = load();
  a.ev(`S.news=[{id:'o1',kind:'OPEN',title:'『미지의책』 같이 읽기',book:'미지의책',author:'저자',rtype:'SAME',agreed:true,people:2,max:8,members:['@가'],owner:'@가',messages:[{id:'m1',who:'@가',text:'안녕하세요',page:null,ts:Date.now()}],period:'11.01 ~ 11.08'}];S.news.forEach(rcNorm);VIEW='shared';CAMP_ID='o1';panelOpen='room:o1';panelView={};renderPanel()`);
  const panel = () => a.ev(`document.querySelector('#panel').textContent`), modal = () => a.ev(`document.querySelector('#campModalPanel').textContent`);
  const isOpen = () => a.ev(`document.querySelector('#campModal').classList.contains('open')`);
  assert.equal(a.ev(`!!document.querySelector('#panel .rtabs')`), false, '장면의 대화창에는 탭이 없어야 해요');
  assert.equal(a.ev(`document.querySelector('#panel .panel-head h2').textContent`), '대화');
  assert.ok(panel().split('미지의책').length - 1 <= 1, '대화창에 책 제목이 반복되면 안 돼요');
  assert.equal(isOpen(), false, '처음에는 모달이 닫혀 있어요');
  a.ev(`panelView.sheet='members';renderPanel()`);
  assert.equal(isOpen(), true);
  assert.equal(a.ev(`document.querySelector('#campModalPanel .panel-head h2').textContent`), '참여자');
  assert.ok(a.ev(`!!document.querySelector('#campModalPanel .cm-body .rgrid .rmem')`), '참여자는 바둑판으로 보여요');
  assert.ok(a.ev(`!!document.getElementById('rcLog')`) && a.ev(`document.querySelector('#panel .panel-head h2').textContent`) === '대화', '모달이 떠도 대화창은 그대로예요');
  a.ev(`panelView.sheet='info';renderPanel()`);
  assert.equal(a.ev(`document.querySelector('#campModalPanel .panel-head h2').textContent`), '방 정보');
  assert.ok(!modal().includes('미지의책'), '방 정보에도 같은 책 방은 책 제목을 다시 쓰지 않아요');
  assert.equal(a.ev(`!!document.querySelector('#campModalPanel [data-act=rcLeaveAsk]')`), false, '방 정보에는 방 나가기 버튼이 없어요');
  a.click('#campModalPanel [data-act=cmClose]');
  assert.equal(isOpen(), false, '모달의 ✕는 모달만 닫아요');
  assert.equal(a.ev(`VIEW`), 'shared', '모달을 닫아도 모닥불 장면에 그대로 있어요');
  fin(a);
});

test('공유방 입력줄: 안 읽은 책이고 내 쪽수가 없으면 쪽수 칸이 없고, 소파에서 읽는 중이면 쪽수 칸이 있다', () => {
  const a = load();
  a.ev(`S.news=[{id:'o1',kind:'OPEN',title:'『미지의책』 같이 읽기',book:'미지의책',author:'저자',rtype:'SAME',agreed:true,people:2,max:8,members:['@가'],owner:'@가',messages:[],period:'11.01 ~ 11.08'}];S.news.forEach(rcNorm);panelOpen='room:o1';panelView={};renderPanel()`);
  assert.equal(a.ev(`!!document.querySelector('#panel [data-act=rcChip]')`), false, '안 읽은 책이고 쪽수가 없으면 쪽수 칸이 없어야 해요');
  assert.ok(a.ev(`!!document.querySelector('#panel #rc')`), '입력칸은 그대로 있어요');
  a.ev(`S.reading={id:1,title:'미지의책',author:'저자',cover:'',isbn:'',totalPages:300,page:50,progress:17,notes:[],startedAt:'2026.11.01'};renderPanel()`);
  assert.ok(a.ev(`document.querySelector('#panel [data-act=rcChip]')?.textContent.includes('50쪽')`), '소파에서 읽는 중이면 내 쪽수가 칸에 보여요');
  fin(a);
});

test('나중에 읽을 책: 소파에 올리면 목록에서 빠지고 공유방 기록이 따라와 완독 후 책장에 남는다', () => {
  const a = load();
  a.ev(`S.news=[${room('c1', '미지의책', '저자', '안녕')}];openF('window')`);
  a.click('#panel [data-act=import][data-id=c1]');
  a.ev(`closePanel();openF('sofa');panelView={t:'미지의책',a:'저자',tp:'200'};renderPanel()`);
  a.click('#panel [data-act=addBook]');
  let s = a.state();
  assert.equal(s.later.length, 0);
  assert.equal(s.reading.rooms.length, 1);
  a.ev(`openF('sofa');panelView={mode:'finish',rating:5};renderPanel()`);
  a.click('#panel [data-act=doFinish]');
  s = a.state();
  assert.equal(s.finished.find(b => b.title === '미지의책').rooms.length, 1);
  fin(a);
});

test('창문: 대화 없는 종료 방은 가져오기 버튼이 없다', () => {
  const a = load();
  a.ev(`S.news=[{id:'e1',kind:'CLOSED',title:'빈',book:'책',messages:[],deleteAt:Date.now()+5e8,done:false}];openF('window')`);
  assert.equal(a.doc.querySelector('#panel [data-act=import]'), null);
  assert.match(a.doc.getElementById('panel').textContent, /대화 없음/, '카드 오른쪽 자리가 좁아 짧게 쓴다 (결정 #123)');
  assert.ok(a.doc.querySelector('#panel [title="가져올 대화가 없어요"]'), '원래 문구는 title에 남는다');
  fin(a);
});

test('거울 셔플: 색은 색 이름이 아니라 색 값(#...)으로 저장된다', () => {
  const a = load();
  a.ev(`openF('mirror')`);
  for (let i = 0; i < 12; i++) { a.click('#panel [data-act=shuffle]'); assert.match(a.ev('tempAvatar.color'), /^#[0-9a-fA-F]{3,8}$/); }
  fin(a);
});

test('키보드: 창을 열면 포커스가 창 제목으로 가고, 닫으면 열었던 버튼으로 돌아온다', () => {
  const a = load();
  const btn = a.doc.querySelector('#srBtns button[data-f=shelf]');
  btn.focus();
  a.ev(`openF('shelf')`);
  assert.equal(a.doc.activeElement.tagName, 'H2');
  assert.ok(a.doc.getElementById('panel').contains(a.doc.activeElement));
  a.ev('closePanel()');
  assert.equal(a.doc.activeElement, btn);
  fin(a);
});

test('동작 줄이기: prefers-reduced-motion 규칙이 애니메이션과 전환을 끈다', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'frontend', 'css', 'common.css'), 'utf8');
  // 공백·줄바꿈이 있어도 같은 규칙이다 (코드 모양을 정리한 뒤에도 깨지지 않게)
  assert.match(
    css,
    /@media \(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*animation:\s*none\s*!important[^}]*transition:\s*none\s*!important/,
  );
});

// ---- 서버 연결 1단계 (주소 끝 ?api=): 로그인·닉네임·내 정보. 서버는 fakeServer()로 흉내 낸다 ----
const settle = () => sleep(40); // 화면의 비동기 서버 호출이 끝나길 기다린다
const val = (a, id, v) => (a.ev(`document.getElementById('${id}').value=${JSON.stringify(v)}`), 0);
const text = (a, id) => a.doc.getElementById(id).textContent;
const TOKEN = 'myroom-token';

test('서버 연결: ?api가 없으면 서버를 부르지 않고 프로토타입 그대로 동작한다', async () => {
  const a = load();
  await settle();
  assert.equal(a.ev('API.enabled'), false);
  assert.equal(a.ev('panelOpen'), null);
  assert.equal(a.doc.getElementById('nickBtn').hidden, true);
  assert.equal(a.doc.getElementById('logoutBtn').hidden, true);
  assert.match(text(a, 'hdrStats'), /^@pebble · 읽은 책/, '프로토타입은 핸들 표시 그대로');
  fin(a);
});

test('서버 연결 첫 화면: 체험판 예시(조약돌·예시 책·예시 공유방) 없이 빈 내 방으로 시작한다 (결정 #96)', async () => {
  const srv = fakeServer();
  srv.down = true; // 서버 응답이 오기 전(또는 닿지 않을 때) 보이는 화면
  const a = load({ api: srv });
  assert.equal(text(a, 'hdrName'), '내 방');
  assert.doesNotMatch(a.doc.querySelector('header, .hdr, #hdrName').parentElement.textContent, /조약돌|@pebble/, '머리말에 예시 이름이 없다');
  const s = a.state();
  assert.equal(s.user.nickname, '');
  assert.equal(s.finished.length, 0, '예시 완독 책이 없다');
  assert.equal(s.news.length, 0, '예시 공유방이 없다');
  assert.equal(s.streak, 0);
  await settle(); // 서버에 닿지 않아 뜨는 안내까지 끝난 뒤 닫는다
  fin(a);
});

test('서버 연결: 토큰이 없으면 로그인 창이 뜨고, 새 계정은 닉네임 정하기로 이어진다', async () => {
  const srv = fakeServer();
  const a = load({ dev: true, api: srv });
  await settle();
  assert.equal(a.ev('API.enabled'), true);
  assert.equal(a.ev('panelOpen'), 'login');
  assert.deepEqual(srv.calls, [], '로그인 전에는 서버를 부르지 않아요');
  val(a, 'loginLabel', 'alice');
  a.click('#panel [data-act=login]');
  await settle();
  assert.equal(srv.calls[0].path, '/dev/login', '처음 부르는 곳은 로그인이에요(이어서 책을 불러와요)');
  assert.equal(srv.calls[0].auth, undefined, '로그인 요청에는 토큰이 없어요');
  assert.ok(a.w.localStorage.getItem(TOKEN), '토큰이 저장돼요');
  assert.equal(a.ev('panelOpen'), 'nickname', '새 계정이라 닉네임부터 정해요');
  assert.match(text(a, 'panel'), /한글·영문·숫자 1~5자/);
  fin(a);
});

test('닉네임 정하기: 규칙에 안 맞으면 서버 문구를 보여 주고 열려 있으며, 맞으면 헤더가 바뀌고 닫힌다', async () => {
  const srv = fakeServer();
  const b = load({ dev: true, api: srv, local: { [TOKEN]: srv.seed('alice') } }); // 닉네임을 아직 안 정한 계정
  await settle();
  assert.equal(b.ev('panelOpen'), 'nickname');
  for (const bad of ['😀', '여섯글자이름이', 'a b', '나무!']) {
    val(b, 'nickInput', bad);
    b.click('#panel [data-act=saveNick]');
    await settle();
    assert.equal(b.ev('panelOpen'), 'nickname', bad + ': 닫히면 안 돼요');
    assert.match(text(b, 'acctErr'), /한글·영문·숫자로 1~5자예요/, '서버가 준 문구를 그대로 보여요');
  }
  assert.equal(srv.users.alice.nickname, '손님', '거절된 값은 저장되지 않아요');
  val(b, 'nickInput', '나무');
  b.click('#panel [data-act=saveNick]');
  await settle();
  assert.equal(b.ev('panelOpen'), null);
  assert.equal(srv.users.alice.nickname, '나무');
  assert.match(srv.calls.at(-1).auth, /^Bearer tok-/, '닉네임 저장에는 Bearer 토큰을 보내요');
  assert.equal(b.ev('S.user.nickname'), '나무');
  assert.equal(text(b, 'hdrName'), '나무의 방');
  assert.doesNotMatch(text(b, 'hdrStats'), /undefined|@/, '서버 모드의 헤더에는 핸들이 없어요');
  assert.equal(b.doc.getElementById('nickBtn').hidden, false);
  assert.equal(b.doc.getElementById('logoutBtn').hidden, false);
  fin(b);
});

test('로그인 창과 닉네임 정하기는 바깥 클릭·Esc로 닫히지 않는다', async () => {
  const srv = fakeServer();
  const a = load({ dev: true, api: srv });
  await settle();
  const esc = () => a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape' }));
  esc();
  a.click('#backdrop');
  assert.equal(a.ev('panelOpen'), 'login');
  assert.equal(a.doc.querySelector('#panel [data-act=close]'), null, '닫기 버튼도 없어요');
  val(a, 'loginLabel', 'bob');
  a.w.document.getElementById('loginLabel').dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle();
  assert.equal(a.ev('panelOpen'), 'nickname', 'Enter로도 로그인돼요');
  esc();
  a.click('#backdrop');
  assert.equal(a.ev('panelOpen'), 'nickname');
  assert.equal(a.doc.querySelector('#panel [data-act=close]'), null);
  fin(a);
});

test('재방문: 저장된 토큰으로 바로 들어가고, 닉네임이 있으면 창이 뜨지 않는다', async () => {
  const srv = fakeServer();
  const token = srv.seed('alice', '나무');
  const a = load({ dev: true, api: srv, local: { [TOKEN]: token } });
  await settle();
  assert.equal(srv.calls[0].path, '/me', '내 정보를 먼저 불러와요(이어서 책을 불러와요)');
  assert.equal(a.ev('panelOpen'), null);
  assert.equal(text(a, 'hdrName'), '나무의 방');
  assert.equal(a.ev('S.user.publicId'), srv.users.alice.publicId);
  assert.equal(a.doc.getElementById('logoutBtn').hidden, false);
  fin(a);
});

test('토큰이 만료·무효면 토큰을 지우고 로그인 창으로 돌아간다', async () => {
  const srv = fakeServer();
  const a = load({ dev: true, api: srv, local: { [TOKEN]: 'tok-없는토큰' } });
  await settle();
  assert.equal(a.ev('panelOpen'), 'login');
  assert.equal(a.w.localStorage.getItem(TOKEN), null);
  assert.match(text(a, 'acctErr'), /다시 로그인/);
  assert.equal(a.doc.getElementById('logoutBtn').hidden, true);
  fin(a);
});

test('닉네임 바꾸기: 헤더 버튼으로 다시 열고(닫을 수 있다) 바꾸면 헤더에 바로 보인다', async () => {
  const srv = fakeServer();
  const a = load({ dev: true, api: srv, local: { [TOKEN]: srv.seed('alice', '나무') } });
  await settle();
  a.click('#nickBtn');
  assert.equal(a.ev('panelOpen'), 'nickname');
  assert.equal(a.doc.getElementById('nickInput').value, '나무', '지금 닉네임이 들어 있어요');
  a.click('#panel [data-act=close]');
  assert.equal(a.ev('panelOpen'), null, '이미 정한 뒤에는 닫을 수 있어요');
  a.click('#nickBtn');
  val(a, 'nickInput', '벚꽃');
  a.click('#panel [data-act=saveNick]');
  await settle();
  assert.equal(srv.users.alice.nickname, '벚꽃');
  assert.equal(text(a, 'hdrName'), '벚꽃의 방');
  fin(a);
});

test('로그아웃: 서버에 알리고 토큰을 지운 뒤 로그인 창으로 돌아간다', async () => {
  const srv = fakeServer();
  const token = srv.seed('alice', '나무');
  const a = load({ dev: true, api: srv, local: { [TOKEN]: token } });
  await settle();
  a.click('#logoutBtn');
  await settle();
  assert.deepEqual(srv.calls.map((c) => c.path).filter((p) => !/^\/(books|sessions|me\/reading-time|me\/calendar|me\/recommendation|plaza|rooms|friends|neighbors)/.test(p)), ['/me', '/auth/logout']);
  assert.equal(srv.tokens[token], undefined, '서버의 토큰도 사라져요');
  assert.equal(a.w.localStorage.getItem(TOKEN), null);
  assert.equal(a.ev('panelOpen'), 'login');
  assert.equal(a.doc.getElementById('nickBtn').hidden, true);
  fin(a);
});

// ---- 서버 연결 2단계: 책·메모·완독/포기 (서버가 기준) ----
const bookApp = async (setup) => {
  const srv = fakeServer();
  const token = srv.seed('alice', '나무');
  if (setup) setup(srv);
  const a = load({ dev: true, api: srv, local: { [TOKEN]: token } });
  a.ev('BOOK_SAVE_DELAY=20'); // 쪽수 저장 대기를 줄인다
  await settle();
  await settle();
  a.ev('S.rulesSeen = true'); // 광장 첫 안내(결정 #144)는 그 테스트에서만 본다
  return { srv, a };
};
const readingSeed = (srv, extra = {}) =>
  srv.seedBook('alice', { title: '데미안', author: '헤세', totalPages: 200, currentPage: 50, ...extra });
const sofa = (a) => a.ev("openF('sofa')");
const calls = (srv, method, re) => srv.calls.filter((c) => c.method === method && re.test(c.path));

test('서버 책 불러오기: 읽는 책·완독·포기와 메모를 서버에서 불러온다(데모 책은 사라진다)', async () => {
  const { a } = await bookApp((srv) => {
    readingSeed(srv, { notes: [{ content: '첫 메모' }, { type: 'QUOTE', content: '새는 알을 깨고', page: 50 }] });
    srv.seedBook('alice', { title: '아몬드', author: '손원평', status: 'DONE', rating: 4, oneLineReview: '좋았다', finishedAt: '2026-10-12T03:00:00Z', notes: [{ content: '끝' }] });
    srv.seedBook('alice', { title: '사피엔스', status: 'DONE', finishedAt: '2026-11-01T03:00:00Z' });
    srv.seedBook('alice', { title: '포기한 책', status: 'DROPPED', finishedAt: '2026-11-05T03:00:00Z' });
  });
  const s = a.state();
  assert.equal(s.reading.title, '데미안');
  assert.equal(s.reading.page, 50);
  assert.equal(s.reading.totalPages, 200);
  assert.equal(s.reading.progress, 25);
  assert.equal(s.reading.startedAt, '2026.11.17');
  assert.deepEqual(s.reading.notes.map((n) => [n.type, n.content, n.page]), [['MEMO', '첫 메모', null], ['QUOTE', '새는 알을 깨고', 50]], '오래된 메모부터');
  assert.deepEqual(s.finished.map((b) => b.title), ['아몬드', '사피엔스'], '완독일 순서');
  assert.equal(s.finished[0].rating, 4);
  assert.equal(s.finished[0].review, '좋았다');
  assert.equal(s.finished[0].finishedAt, '2026.10.12');
  assert.equal(s.finished[0].notes[0].content, '끝');
  assert.deepEqual(s.dropped.map((b) => b.title), ['포기한 책']);
  assert.ok(!s.finished.some((b) => b.title === '불편한 편의점'), '데모 책은 사라져요');
  assert.match(text(a, 'hdrStats'), /읽은 책 2권/);
  sofa(a);
  assert.match(text(a, 'panel'), /새는 알을 깨고/);
  fin(a);
});

test('책 올리기: 서버에 저장하고 서버 번호가 책 번호가 되며, 서버가 거절하면 상태를 바꾸지 않는다', async () => {
  const { srv, a } = await bookApp();
  assert.equal(a.state().reading, null);
  sofa(a);
  a.ev("panelView.t='데미안';panelView.a='헤세';panelView.tp='200'");
  a.click('#panel [data-act=addBook]');
  await settle();
  const post = calls(srv, 'POST', /^\/books$/)[0];
  assert.deepEqual([post.body.title, post.body.author, post.body.totalPages, post.body.currentPage], ['데미안', '헤세', 200, 0]);
  assert.equal(a.state().reading.id, srv.users.alice.books[0].id, '서버 번호를 써요');
  assert.match(text(a, 'toast'), /소파에 『데미안』을 올렸어요/);
  // 서버는 이미 읽는 책이 있다고 거절한다: 화면에는 없는 척하게 만들고 다시 올려 본다
  a.ev('S.reading=null');
  sofa(a);
  a.ev("panelView.t='다른 책';panelView.a='저자';panelView.tp='100'");
  a.click('#panel [data-act=addBook]');
  await settle();
  assert.equal(a.state().reading, null, '거절되면 화면 상태는 그대로예요');
  assert.match(text(a, 'toast'), /소파에 이미 읽는 책이 있어요/);
  assert.equal(srv.users.alice.books.length, 1);
  fin(a);
});

test('쪽수 입력: 멈춘 뒤 한 번만 서버에 저장한다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s, { currentPage: 0 }));
  sofa(a);
  a.ev("(()=>{const i=document.getElementById('pg');for(const v of [10,20,30]){i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))}})()");
  assert.equal(calls(srv, 'PATCH', /^\/books\//).length, 0, '입력하는 동안에는 서버를 부르지 않아요');
  await settle();
  const patches = calls(srv, 'PATCH', /^\/books\//);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].body.currentPage, 30);
  assert.equal(srv.users.alice.books[0].currentPage, 30);
  assert.equal(a.state().reading.page, 30);
  fin(a);
});

test('메모: 추가하면 서버 응답의 쪽수·퍼센트가 반영되고, 삭제하면 서버에서도 지운다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s, { currentPage: 10 }));
  sofa(a);
  a.ev("panelView.draft='좋았다'");
  val(a, 'np', '80');
  a.click('#panel [data-act=addNote]');
  await settle();
  const post = calls(srv, 'POST', /\/notes$/)[0];
  assert.deepEqual([post.body.type, post.body.content, post.body.page], ['MEMO', '좋았다', 80]);
  const s = a.state();
  assert.equal(s.reading.page, 80);
  assert.equal(s.reading.progress, 40);
  assert.equal(s.reading.notes.length, 1);
  assert.ok(s.reading.notes[0].id, '서버가 준 번호가 있어요');
  assert.match(text(a, 'panel'), /좋았다/);
  a.click('#panel [data-act=delNote]');
  await settle();
  assert.equal(calls(srv, 'DELETE', /\/notes\/\d+$/).length, 1);
  assert.equal(srv.users.alice.books[0].notes.length, 0, '서버에서도 지워져요');
  assert.equal(a.state().reading.notes.length, 0);
  assert.equal(a.state().reading.page, 80, '읽은 쪽은 줄지 않아요');
  fin(a);
});

test('완독·포기: 서버에 별점과 한줄평을 보내고 책장으로 옮긴다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s, { notes: [{ content: '메모' }] }));
  sofa(a);
  a.click('#panel [data-act=finish]');
  a.ev("panelView.rating=4;panelView.review='오래 남을 책'");
  a.click('#panel [data-act=doFinish]');
  await settle();
  const post = calls(srv, 'POST', /\/finish$/)[0];
  assert.deepEqual([post.body.rating, post.body.oneLineReview], [4, '오래 남을 책']);
  const s = a.state();
  assert.equal(s.reading, null);
  assert.equal(s.finished.length, 1);
  assert.deepEqual([s.finished[0].title, s.finished[0].rating, s.finished[0].review, s.finished[0].notes.length], ['데미안', 4, '오래 남을 책', 1]);
  assert.equal(srv.users.alice.books[0].status, 'DONE');
  assert.match(text(a, 'hdrStats'), /읽은 책 1권/);
  // 다음 책을 올리고 포기한다
  sofa(a);
  a.ev("panelView.t='포기할 책';panelView.a='저자';panelView.tp='100'");
  a.click('#panel [data-act=addBook]');
  await settle();
  a.click('#panel [data-act=drop]');
  a.click('#panel [data-act=doDrop]');
  await settle();
  assert.equal(calls(srv, 'POST', /\/drop$/).length, 1);
  assert.deepEqual(a.state().dropped.map((b) => b.title), ['포기할 책']);
  assert.equal(a.state().reading, null);
  fin(a);
});

test('완독을 서버가 거절하면 책은 소파에 그대로 있고 서버 문구가 나온다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s));
  srv.users.alice.books[0].status = 'DONE'; // 다른 기기에서 이미 끝낸 책
  sofa(a);
  a.click('#panel [data-act=finish]');
  a.click('#panel [data-act=doFinish]');
  await settle();
  assert.equal(a.state().reading.title, '데미안');
  assert.equal(a.state().finished.length, 0);
  assert.match(text(a, 'toast'), /읽는 중인 책이 아니에요/);
  fin(a);
});

test('다른 계정으로 로그인하면 그 계정의 책으로 바뀐다', async () => {
  const { srv, a } = await bookApp((s) => {
    readingSeed(s);
    s.seed('bob', '밥');
  });
  assert.equal(a.state().reading.title, '데미안');
  a.click('#logoutBtn');
  await settle();
  val(a, 'loginLabel', 'bob');
  a.click('#panel [data-act=login]');
  await settle();
  await settle();
  assert.equal(a.state().reading, null, '밥에게는 읽는 책이 없어요');
  assert.equal(a.state().finished.length, 0);
  assert.equal(text(a, 'hdrName'), '밥의 방');
  fin(a);
});

test('서버에 닿지 않으면 로그인 창에 안내가 나온다', async () => {
  const srv = fakeServer();
  srv.down = true;
  const a = load({ dev: true, api: srv });
  await settle();
  val(a, 'loginLabel', 'alice');
  a.click('#panel [data-act=login]');
  await settle();
  assert.equal(a.ev('panelOpen'), 'login');
  assert.match(text(a, 'acctErr'), /서버에 연결할 수 없어요/);
  srv.down = false;
  a.click('#panel [data-act=login]');
  await settle();
  assert.equal(a.ev('panelOpen'), 'nickname', '다시 누르면 이어져요');
  fin(a);
});

// ---- 서버 연결 2‑2단계: 스탠드 타이머·직접 기록 (서버 시각이 기준) ----
const MIN = 60000;
const lamp = (a) => a.ev("openF('lamp')");

test('서버 스탠드 복원: 켜져 있던 스탠드를 서버에서 불러오고 서버 시계가 달라도 경과 시간이 맞다', async () => {
  const { a } = await bookApp((srv) => {
    readingSeed(srv);
    srv.skew = 5 * MIN; // 서버 시계가 5분 앞서 있다
    srv.seedSession('alice', { startedAt: srv.now() - 20 * MIN });
  });
  const s = a.state().session;
  assert.equal(s.status, 'RUNNING');
  assert.ok(s.id > 0);
  const el = a.ev('elapsed()');
  assert.ok(el > 19.9 * MIN && el < 20.5 * MIN, '경과 시간은 약 20분이에요: ' + el);
  fin(a);
});

test('서버 스탠드 켜기: 서버가 만든 기록 번호로 켜지고, 이미 켜져 있으면 그 스탠드를 이어받는다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s));
  assert.equal(a.state().session, null);
  a.ev('startTimer()');
  await settle();
  assert.equal(calls(srv, 'POST', /^\/sessions\/start$/).length, 1);
  const id = a.state().session.id;
  assert.equal(id, srv.users.alice.sess[0].id);
  // 다른 기기에서 켜 둔 상태로 다시 켜려 하면 이어받는다
  a.ev('S.session = null');
  a.ev('startTimer()');
  await settle();
  assert.equal(a.state().session.id, id);
  fin(a);
});

test('서버 스탠드 켜기 실패: 책이 없으면 서버 문구가 나오고 켜지지 않는다', async () => {
  const { a } = await bookApp();
  a.ev('S.reading = {id: 1, title: "x", notes: [], page: 0, progress: 0}'); // 화면만 어긋난 상태
  a.ev('startTimer()');
  await settle();
  assert.equal(a.state().session, null);
  assert.match(text(a, 'toast'), /소파에 책을 먼저 올려 주세요/);
  fin(a);
});

test('서버 스탠드 끄기: 쪽수·메모와 함께 서버에 보내고, 서버가 센 분을 기록에 넣는다', async () => {
  const { srv, a } = await bookApp((s) => {
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 30 * MIN });
  });
  lamp(a);
  a.click('#panel [data-act=stopAsk]');
  val(a, 'sp', '90');
  a.ev("panelView.memo = '좋은 장면'");
  a.click('#panel [data-act=stopSave]');
  await settle();
  const c = calls(srv, 'POST', /\/sessions\/\d+\/stop$/);
  assert.equal(c.length, 1);
  assert.equal(c[0].body.endPage, 90);
  assert.equal(c[0].body.memo, '좋은 장면');
  assert.equal(c[0].body.endedBy, 'LAMP');
  assert.equal(calls(srv, 'POST', /\/notes$/).length, 0, '메모는 스탠드 끄기에 실려 가고 따로 보내지 않아요');
  const st = a.state();
  assert.equal(st.session, null);
  assert.equal(st.sessions.length, 1);
  assert.equal(st.sessions[0].minutes, 30);
  assert.equal(st.reading.page, 90);
  assert.equal(st.reading.notes.at(-1).content, '좋은 장면');
  assert.equal(srv.users.alice.books[0].currentPage, 90);
  fin(a);
});

test('서버 스탠드 끄기 실패: 서버 문구를 보이고 스탠드는 그대로 켜져 있다', async () => {
  const { srv, a } = await bookApp((s) => {
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 30 * MIN });
  });
  srv.users.alice.sess[0].status = 'DONE'; // 다른 기기에서 먼저 끈 경우도 서버는 200이라 화면은 끝으로 맞춘다
  srv.users.alice.sess[0].endedAt = srv.now();
  lamp(a);
  a.click('#panel [data-act=stopAsk]');
  a.click('#panel [data-act=stopSave]');
  await settle();
  assert.equal(a.state().session, null);
  srv.down = true;
  a.ev('S.session = {id: 999, bookId: 1, startedAt: Date.now() - 600000, lastCheckAt: Date.now(), status: "RUNNING"}');
  lamp(a);
  a.click('#panel [data-act=stopAsk]');
  a.click('#panel [data-act=stopSave]');
  await settle();
  assert.notEqual(a.state().session, null, '서버에 닿지 않으면 끄지 않아요');
  assert.match(text(a, 'toast'), /서버에 연결할 수 없어요/);
  fin(a);
});

test('서버 [계속]: 서버가 받은 확인 시각으로 알림 줄이 사라진다', async () => {
  const { srv, a } = await bookApp((s) => {
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 70 * MIN });
  });
  a.ev('renderNotice()');
  assert.match(a.doc.getElementById('notice').textContent, /아직 읽고 있어요/);
  a.click('#notice [data-n=cont]');
  await settle();
  assert.equal(calls(srv, 'POST', /\/check$/).length, 1);
  assert.ok(Date.now() - a.state().session.lastCheckAt < 5000);
  a.ev('renderNotice()');
  assert.equal(a.doc.getElementById('notice').style.display, 'none');
  fin(a);
});

test('서버 확인 필요: 마지막 확인까지·직접 입력·기록 안 함이 서버 규칙으로 처리된다', async () => {
  const mk = (extra) => bookApp((s) => {
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 4 * 3600000, lastCheckAt: s.now() - 4 * 3600000 + 100 * MIN, status: 'NEEDS_CONFIRM', ...extra });
  });
  {
    const { srv, a } = await mk();
    assert.equal(a.state().session.status, 'NEEDS_CONFIRM');
    lamp(a);
    a.click('#panel [data-act=confirmLast]');
    await settle();
    assert.deepEqual(calls(srv, 'POST', /\/confirm$/)[0].body, { until: 'LAST_CHECK' });
    assert.equal(a.state().session, null);
    assert.equal(a.state().sessions[0].minutes, 100);
    fin(a);
  }
  {
    const { srv, a } = await mk();
    lamp(a);
    a.click('#panel [data-act=cmanual]');
    val(a, 'cm', '45');
    a.click('#panel [data-act=confirmManual]');
    await settle();
    assert.deepEqual(calls(srv, 'POST', /\/confirm$/)[0].body, { until: 'MINUTES', minutes: 45 });
    assert.equal(a.state().sessions[0].minutes, 45);
    fin(a);
  }
  {
    const { srv, a } = await mk();
    lamp(a);
    a.click('#panel [data-act=discard]');
    await settle();
    assert.deepEqual(calls(srv, 'POST', /\/confirm$/)[0].body, { discard: true });
    assert.equal(a.state().session, null);
    assert.equal(a.state().sessions.length, 0);
    fin(a);
  }
});

test('서버 직접 기록: 오늘·어제 분을 서버에 보내고 서버가 만든 기록을 넣는다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s));
  lamp(a);
  a.click('#panel [data-act=manual]');
  a.click('#panel [data-act=mday][data-d="1"]');
  val(a, 'mm', '25');
  a.click('#panel [data-act=manualSave]');
  await settle();
  assert.deepEqual(calls(srv, 'POST', /\/sessions\/manual$/)[0].body, { minutes: 25, daysAgo: 1 });
  assert.equal(a.state().sessions.length, 1);
  assert.equal(a.state().sessions[0].source, 'MANUAL');
  assert.equal(a.state().sessions[0].minutes, 25);
  fin(a);
});

test('서버 오늘 읽은 시간: 로그인하면 서버가 센 오늘 분이 더해진다', async () => {
  const { a } = await bookApp((s) => {
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 90 * MIN, endedAt: s.now() - 30 * MIN, status: 'DONE', endedBy: 'LAMP' });
  });
  assert.equal(a.ev('todayMin()'), 60);
  fin(a);
});

// ---- 서버 연결 3단계: 달력·월 목표 (서버가 독서한 날·연속일·목표를 센다) ----
const kdOf = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
const calCalls = (srv) => calls(srv, 'GET', /^\/me\/calendar/);
const goalInput = (a) => a.doc.getElementById('goal');
const doneToday = (s, minutes = 30) =>
  s.seedSession('alice', { startedAt: s.now() - minutes * MIN - MIN, endedAt: s.now() - MIN, status: 'DONE', endedBy: 'LAMP' });

test('서버 달력: 이번 달 독서한 날·연속일·완독 수를 서버에서 불러와 보여 준다', async () => {
  const { srv, a } = await bookApp((s) => {
    readingSeed(s);
    doneToday(s);
    s.seedBook('alice', { title: '끝낸 책', totalPages: 100, status: 'DONE', finishedAt: new Date().toISOString() });
  });
  assert.equal(calCalls(srv).length, 1, '로그인 때 이번 달을 한 번 불러와요');
  assert.match(a.ev('hdrText()'), /1일 연속 기록/);
  lamp(a);
  a.ev(`openF('calendar')`);
  const today = +kdOf(Date.now()).slice(8);
  const on = [...a.doc.querySelectorAll('#panel .cal i.on')].map((i) => +i.textContent);
  assert.deepEqual(on, [today]);
  assert.match(a.doc.getElementById('panel').textContent, /1일/);
  assert.equal(goalInput(a).value, '1');
  assert.match(text(a, 'goalStat'), /1/);
  fin(a);
});

test('서버 달력: 지난 달로 가면 그 달을 서버에서 불러온다(연속일은 이번 달만)', async () => {
  const { srv, a } = await bookApp((s) => {
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 40 * 86400000, endedAt: s.now() - 40 * 86400000 + 30 * MIN, status: 'DONE', endedBy: 'LAMP' });
  });
  a.ev(`openF('calendar')`);
  a.click('#panel [data-act=calPrev]');
  await settle();
  const prev = calCalls(srv).map((c) => c.path).find((p) => /month=/.test(p));
  assert.ok(prev, '지난 달을 요청해요');
  assert.equal(a.ev('panelView.calOff'), -1);
  assert.ok(a.doc.querySelectorAll('#panel .cal i').length >= 28);
  fin(a);
});

test('서버 월 목표: 칸을 벗어나면 1~99로 맞춰 서버에 보내고, 서버가 준 변경 기록을 보여 준다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s));
  a.ev(`openF('calendar')`);
  a.change('#goal', '5');
  await settle();
  assert.deepEqual(calls(srv, 'PUT', /^\/me\/goal$/)[0].body, { monthlyGoal: 5 });
  assert.equal(goalInput(a).value, '5');
  assert.match(text(a, 'goalNote'), /목표를 바꿨어요 · 1→5권/);
  a.change('#goal', '500');
  await settle();
  assert.equal(calls(srv, 'PUT', /^\/me\/goal$/).at(-1).body.monthlyGoal, 99);
  assert.equal(goalInput(a).value, '99');
  const n = calls(srv, 'PUT', /^\/me\/goal$/).length;
  a.change('#goal', '');
  await settle();
  assert.equal(calls(srv, 'PUT', /^\/me\/goal$/).length, n, '빈 값은 보내지 않아요');
  a.click('#panel [data-act=goalDec]');
  await settle();
  assert.equal(calls(srv, 'PUT', /^\/me\/goal$/).at(-1).body.monthlyGoal, 98);
  assert.equal(goalInput(a).value, '98');
  fin(a);
});

test('서버 월 목표 실패: 서버 문구를 보이고 목표는 그대로다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s));
  a.ev(`openF('calendar')`);
  srv.down = true;
  a.change('#goal', '7');
  await settle();
  assert.match(text(a, 'toast'), /서버에 연결할 수 없어요/);
  assert.equal(goalInput(a).value, '1');
  fin(a);
});

test('서버 달력 새로고침: 스탠드를 끄거나 완독하면 이번 달을 다시 불러와 연속일·완독 수가 바뀐다', async () => {
  const { srv, a } = await bookApp((s) => {
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 30 * MIN });
  });
  assert.equal(a.ev('calData().streak'), 0);
  const before = calCalls(srv).length;
  lamp(a);
  a.click('#panel [data-act=stopAsk]');
  a.click('#panel [data-act=stopSave]');
  await settle();
  await settle();
  assert.ok(calCalls(srv).length > before, '끈 뒤 다시 불러와요');
  assert.equal(a.ev('calData().streak'), 1);
  sofa(a);
  a.click('#panel [data-act=finish]');
  a.click('#panel [data-act=doFinish]');
  await settle();
  await settle();
  assert.equal(a.ev('calData().done'), 1);
  fin(a);
});

// ---- 서버 연결 4단계: 마을 광장 대화 (서버의 글을 나눠 본다. 가짜 이웃의 말은 끈다) ----
const plazaApp = async (setup) => {
  const r = await bookApp((s) => {
    s.seed('bob', '밥');
    if (setup) setup(s);
  });
  r.a.ev('PRESENCE_RETRY = 30'); // 끊긴 연결을 다시 잇는 간격을 줄인다
  return r;
};
const enterPlaza = async (a) => {
  a.ev('enterVillage()');
  await sleep(350);
  a.ev('Object.assign(sim, { x: PLAZA.cx, z: PLAZA.cz }); syncPlazaChat()');
  await settle();
};
const pzLog = (a) => a.doc.getElementById('pzLog');
const say = (a, t) => {
  a.doc.getElementById('pz').value = t;
  a.ev('plazaSend()');
};

test('서버 광장: 들어가면 서버의 최근 글을 불러오고 내 글은 내 말로 보인다(가짜 이웃의 말은 없다)', async () => {
  const { srv, a } = await plazaApp((s) => {
    s.seedPlaza('bob', '안녕하세요', 5000);
    s.seedPlaza('alice', '반가워요', 3000);
  });
  await enterPlaza(a);
  assert.match(pzLog(a).textContent, /밥.*안녕하세요/);
  assert.equal(pzLog(a).querySelectorAll('.msg.me').length, 1);
  assert.match(pzLog(a).querySelector('.msg.me').textContent, /반가워요/);
  assert.ok(calls(srv, 'GET', /^\/plaza\/messages$/).length >= 1, '광장에 들어서면 받아 와요(로그인 때 이웃집 주인을 뽑으며 한 번 더 부른다)');
  assert.ok(!a.state().plaza.some((m) => /^@/.test(m.who)), '가짜 이웃의 말은 서버 연결 모드에 없어요');
  assert.match(a.doc.getElementById('pzHead').textContent, /접속 1명/, '광장 접속 인원은 서버가 센다 (결정 #91)');
  fin(a);
});

test('창문: 테스트 도구(다른 날씨 보기)는 체험판에만 있고 서버 연결 모드에는 없다', async () => {
  const proto = load();
  proto.ev("openF('window')");
  assert.ok(proto.doc.querySelector('[data-act="sceneNext"]'), '체험판에는 있다');
  fin(proto);
  const { a } = await plazaApp();
  a.ev("openF('window')");
  await settle();
  assert.equal(a.doc.querySelector('[data-act="sceneNext"]'), null, '실서버에서는 안 보인다');
  assert.doesNotMatch(a.doc.getElementById('panel').textContent, /테스트 도구/);
  fin(a);
});

test('서버 광장 접속 인원:들어서면 연결해 인원을 보이고, 다른 사람이 오가면 바뀌며, 떠나면 연결을 끊는다 (결정 #91)', async () => {
  const { srv, a } = await plazaApp();
  const head = () => a.doc.getElementById('pzHead').textContent;
  await enterPlaza(a);
  assert.equal(srv.presence.length, 1, '광장에 들어서면 접속으로 센다');
  assert.match(head(), /접속 1명/);
  const bye = srv.joinPlaza('bob');
  await sleep(30);
  assert.match(head(), /접속 2명/);
  assert.equal(a.ev('PZ.people.map((p) => p.nickname).join()'), '밥','나는 빼고 다른 사람만 광장에 세운다');
  bye();
  await sleep(30);
  assert.match(head(), /접속 1명/);
  a.ev('Object.assign(sim, { x: 2, z: 5 }); syncPlazaChat()');
  await settle();
  assert.equal(srv.presence.length, 1, '광장 밖이어도 마을 안이면 접속으로 센다 (결정 #94)');
  const conn = (calls(srv, 'GET', /^\/plaza\/presence\?c=/).at(-1) || { path: '' }).path.split('c=')[1];
  assert.match(conn || '', /^[A-Za-z0-9-]{8,64}$/, '연결마다 이름(c)을 붙여 잇는다');
  a.ev("VIEW = 'room'; syncPlazaChat()");
  await settle();
  assert.equal(srv.presence.length, 0, '마을을 떠나면 연결을 끊는다');
  assert.equal(calls(srv, 'POST', /^\/plaza\/presence\/leave/).at(-1).path, '/plaza/presence/leave?c=' + conn, '떠난다고 서버에 바로 알린다 (결정 #112)');
  assert.equal(a.ev('PZ.people'), null);
  fin(a);
});

test('서버 광장: 새 글은 서버가 밀어 주고, 끊겼다 이으면 빠진 글을 채우며, 마을을 떠나면 멈춘다 (결정 #142)', async () => {
  const { srv, a } = await plazaApp((s) => s.seedPlaza('bob', '첫 글', 2000));
  const count = (re) => [...pzLog(a).querySelectorAll('.msg')].filter((m) => re.test(m.textContent)).length;
  await enterPlaza(a);
  const gets = calls(srv, 'GET', /^\/plaza\/messages/).length;
  srv.sayPlaza('bob', '새로 온 글');
  await sleep(120);
  assert.equal(count(/새로 온 글/), 1);
  assert.equal(calls(srv, 'GET', /^\/plaza\/messages/).length, gets, '새 글을 받으려고 다시 묻지 않아요');
  srv.seedPlaza('bob', '끊긴 사이 글'); // 밀어 주지 못한 글
  srv.dropPlaza();
  await sleep(120);
  assert.equal(count(/끊긴 사이 글/), 1);
  assert.equal(count(/첫 글/), 1, '같은 글이 두 번 보이면 안 돼요');
  assert.deepEqual(a.state().plaza.map((m) => m.id), a.state().plaza.map((m) => m.id).sort((x, y) => x - y), '번호 순서');
  a.ev("VIEW = 'room'; syncPlazaChat()");
  await settle();
  const n = srv.calls.length;
  await sleep(120);
  assert.equal(srv.calls.length, n, '마을 밖에서는 서버에 묻지 않아요');
  fin(a);
});

test('서버 광장: 글을 보내면 서버가 만든 글이 보이고 칸이 비며, 서버가 거절하면 문구를 보이고 글은 남는다', async () => {
  const { srv, a } = await plazaApp();
  await enterPlaza(a);
  say(a, '  안녕  ');
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/plaza\/messages$/)[0].body, { content: '안녕' });
  assert.equal(srv.plaza.at(-1).nickname, '나무');
  assert.match(pzLog(a).querySelector('.msg.me').textContent, /안녕/);
  assert.equal(a.doc.getElementById('pz').value, '');
  say(a, '안녕');
  await settle();
  assert.match(a.doc.getElementById('pzE').textContent, /같은 말을 연달아 보낼 수 없어요/);
  assert.equal(a.doc.getElementById('pz').value, '안녕', '거절되면 쓰던 글이 남아요');
  assert.equal(pzLog(a).querySelectorAll('.msg.me').length, 1);
  a.ev('Object.assign(sim, { x: 2, z: 5 })');
  say(a, '광장 밖에서');
  await settle();
  assert.equal(calls(srv, 'POST', /plaza/).length, 3, '광장 밖이어도 마을 안이면 보낸다 (결정 #94)');
  fin(a);
});

test('서버 광장 첫 안내: 처음 마을에 오면 뜨고, [확인]하면 다시 뜨지 않는다 (결정 #144)', async () => {
  const { a } = await plazaApp();
  a.ev('S.rulesSeen = false');
  await enterPlaza(a);
  await sleep(150);
  assert.equal(a.ev('panelOpen'), 'rules');
  assert.match(text(a, 'panel'), /광장에서 지켜 주세요.*서로 존중하며.*욕설·비하·조롱.*혐오 표현은 금지.*개인정보\(전화번호, 주소 등\)는 적지 마세요.*초대해 준 사람에게 알려 주세요.*운영자에게 전해요/s);
  a.click('#panel [data-act=rulesOk]');
  assert.equal(a.ev('panelOpen'), null);
  a.ev("VIEW = 'room'; syncPlazaChat(); VIEW = 'village'; syncPlazaChat()");
  await settle();
  assert.equal(a.ev('panelOpen'), null);
  fin(a);
});

test('마을의 캐릭터를 누르면 광장 이름을 눌렀을 때와 같은 친구 창이 뜬다 (결정 #145)', async () => {
  const { srv, a } = await plazaApp();
  await enterPlaza(a);
  srv.joinPlaza('bob');
  await sleep(30);
  const pid = srv.users.bob.publicId;
  assert.equal(a.ev(`stateLabel('person:${pid}')`), '밥 · 친구 요청');
  a.ev(`openV('person:${pid}')`);
  await settle();
  assert.equal(a.ev('panelOpen'), 'friends');
  assert.match(text(a, 'panel'), /밥/);
  assert.ok(a.doc.querySelector('#panel [data-act=frAsk]'));
  fin(a);
});

test('서버 광장: 글자는 그대로 보인다(HTML 주입 방지)', async () => {
  const { a } = await plazaApp((s) => s.seedPlaza('bob', '<img src=x onerror=alert(1)>', 1000));
  await enterPlaza(a);
  assert.equal(pzLog(a).querySelector('img'), null);
  assert.match(pzLog(a).textContent, /<img src=x/);
  fin(a);
});

// ---- 서버 연결 5‑1단계: 마을 게시판과 공유방 개설·입장·나가기·닫기 (서버의 방이 기준) ----
const HR = 3600000;
const roomApp = async (setup) => {
  const r = await bookApp((s) => {
    s.seed('bob', '밥');
    if (setup) setup(s);
  });
  return r;
};
const toVillage = async (a) => {
  a.ev('enterVillage()');
  await sleep(350);
};
// alice(나)를 방에 참여시켜 둔다 (agreed: 보관 동의까지)
const joinSeeded = (s, room, agreed) => room.parts.push({ uid: s.users.alice.id, agreed: agreed ? Date.now() : false, left: false });
const newsOf = (a) => a.state().news;

test('서버 마을 게시판: 로그인하면 내가 참여한 서버의 방만 불러오고 체험판 방은 사라진다(가짜 참여자·대화도 없다)', async () => {
  const { a } = await roomApp((s) => {
    joinSeeded(s, s.seedRoom('bob', { title: '『데미안』 같이 읽기', max: 6 }), false);
    const mine = s.seedRoom('alice', { kind: 'OWN', title: '나의 모닥불', openAt: Date.now() + 5 * HR });
    mine.parts.splice(0, 1, { uid: s.users.alice.id, agreed: false, left: false });
  });
  const news = newsOf(a);
  assert.equal(news.length, 2, '서버가 준 두 개뿐이에요');
  const open = news.find((n) => n.kind === 'OPEN'), soon = news.find((n) => n.kind === 'SOON');
  assert.equal(open.title, '『데미안』 같이 읽기');
  assert.equal(open.max, 6);
  assert.equal(open.people, 2);
  assert.equal(open.mine, false);
  assert.equal(open.agreed, false);
  assert.equal(soon.mine, true);
  assert.match(soon.inviteCode, /^INVITE/, '개설자에게는 서버의 초대 코드가 와요');
  assert.deepEqual(open.messages, []);
  assert.deepEqual(open.members, []);
  assert.equal(open.inviteCode, '', '개설자가 아니면 초대 코드가 없고 만들어 채우지 않아요');
  fin(a);
});

test('서버 모닥불 피우기: 서버가 만든 방이 게시판에 생기고, 서버가 거절하면 문구를 보이고 방은 생기지 않는다', async () => {
  const { srv, a } = await roomApp((s) => readingSeed(s, { isbn: '9788937460777' }));
  await toVillage(a);
  a.ev(`openV('fire:new')`);
  a.click('#panel [data-act=rcreate]');
  await settle();
  const c = calls(srv, 'POST', /^\/rooms$/);
  assert.equal(c.length, 1);
  assert.equal(c[0].body.kind, 'SAME');
  assert.equal(c[0].body.isbn, '9788937460777');
  assert.equal(c[0].body.bookId, srv.users.alice.books[0].id);
  assert.equal(c[0].body.maxParticipants, 8);
  assert.equal(c[0].body.hours, 3);
  assert.equal(c[0].body.visibility, 'INVITE');
  assert.equal(c[0].body.title, undefined, '이름을 비우면 서버가 정해요');
  const n = newsOf(a).find((x) => x.mine);
  assert.ok(n && n.kind === 'OPEN');
  assert.match(n.title, /데미안/);
  assert.equal(a.ev('panelView.created'), n.id);
  // 같은 책 방을 더 열어 동시에 열 수 있는 수(2개)를 넘긴다
  a.ev(`openV('fire:new')`);
  a.click('#panel [data-act=rcreate]');
  await settle();
  a.ev(`openV('fire:new')`);
  a.click('#panel [data-act=rcreate]');
  await settle();
  assert.match(a.doc.getElementById('rerr').textContent, /동시에 열 수 있는 모닥불은 2개/);
  assert.equal(newsOf(a).filter((x) => x.mine).length, 2);
  fin(a);
});

test('서버 초대 코드 입장: [초대 코드로 입장] → 확인하면 방 이름·책·진행 시간·인원을 보이고 → [이 방에 입장] → 보관 동의 → 모닥불 (결정 #95)', async () => {
  const { srv, a } = await roomApp((s) => {
    s.seedRoom('bob', { title: '밥의 모닥불', code: 'ABCD2345', max: 3 });
    const full = s.seedRoom('bob', { title: '가득 찬 방', code: 'FULL2345', max: 2 });
    full.parts.push({ uid: 999, agreed: false, left: false });
    s.seedRoom('bob', { title: '끝난 방', code: 'DONE2345', openAt: Date.now() - 5 * 3600e3, hours: 1 });
  });
  await toVillage(a);
  a.ev(`openV('board')`);
  a.click('#panel [data-act=joinOpen]');
  const inp = () => a.doc.getElementById('jl'),
    err = () => a.doc.getElementById('jlE').textContent,
    check = async (v) => {
      inp().value = v;
      a.click('#panel [data-act=joinCheck]');
      await settle();
    };
  assert.equal(inp().placeholder, '8자리 초대 코드를 입력해 주세요');
  await check('123');
  assert.match(err(), /8자리 초대 코드를 입력해 주세요/);
  await check('ZZZZ9999');
  assert.match(err(), /초대 코드를 찾을 수 없어요/);
  await check('done2345');
  assert.match(err(), /이미 끝난 모닥불이에요/);
  assert.equal(a.doc.getElementById('joinPreview'), null);
  assert.equal(calls(srv, 'POST', /^\/rooms\/join$/).length, 0, '확인만으로는 들어가지 않는다');
  // 정원이 찬 방: 미리보기는 보이지만 입장은 서버가 거절하고, 이유를 입력창 아래에 보인다
  await check('https://x.test/#join=FULL2345');
  a.click('#panel [data-act=joinConfirm]');
  await settle();
  assert.match(err(), /정원이 가득 찼어요/);
  assert.equal(newsOf(a).filter((x) => x.joined).length, 0, '들어가지 못했다 (남의 방은 보이기만 한다, 결정 #97)');
  // 정상 코드 (소문자·띄어쓰기·하이픈도 된다)
  await check(' abcd-2345 ');
  const card = a.doc.getElementById('joinPreview').textContent;
  assert.match(card, /밥의 모닥불/);
  assert.match(card, /책: 데미안/);
  assert.match(card, /진행 시간: /);
  assert.match(card, /참여 인원: 1\/3명/);
  a.click('#panel [data-act=joinConfirm]');
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/rooms\/join$/).at(-1).body, { code: 'ABCD2345' });
  const n = newsOf(a).find((x) => x.title === '밥의 모닥불');
  assert.equal(n.joined, true);
  assert.equal(n.locked, false);
  assert.equal(n.people, 2, '참여 인원이 바로 바뀐다');
  assert.equal(n.agreed, false);
  assert.equal(a.ev('panelOpen'), 'room:' + n.id, '들어오면 그 방의 보관 동의 창이 열린다');
  a.click('#panel [data-act=rcAgree]');
  await settle();
  await settle();
  assert.equal(a.ev('VIEW'), 'shared', '동의하면 모닥불로 이동한다');
  assert.ok(calls(srv, 'GET', /\/participants$/).length >= 1, '참여자 목록을 바로 받는다');
  assert.equal(a.ev(`S.news.find((x) => x.id === '${n.id}').parts.map((p) => p.nickname).join()`), '밥');
  fin(a);
});

test('방 정보의 초대 코드: 방을 만든 사람에게 코드와 [코드 복사]가 보이고, 누르면 코드를 복사한다', async () => {
  const { a } = await roomApp((s) => {
    s.seedRoom('alice', { title: '내 모닥불', code: 'MINE2345' }).parts[0].agreed = Date.now();
  });
  await toVillage(a);
  a.ev("navigator.clipboard = { writeText: (t) => { window.COPIED = t; return Promise.resolve(); } }");
  a.ev(`openV('room:${newsOf(a)[0].id}')`); // 동의한 열린 방은 모닥불 장면으로 간다
  await settle();
  a.click('#campSide [data-camp=info]'); // 오른쪽 위 ⓘ 방 정보
  await settle();
  assert.match(a.doc.getElementById('invCode').textContent, /MINE2345/);
  a.click('[data-act=copyCode]');
  await settle();
  assert.equal(a.ev('window.COPIED'), 'MINE2345');
  assert.match(text(a, 'toast'), /초대 코드를 복사했어요/);
  fin(a);
});

test('서버 보관 동의와 나가기: 동의하면 서버에 기록되고, 나가면 서버에서 나온 뒤 게시판에서 사라진다', async () => {
  const { srv, a } = await roomApp((s) => joinSeeded(s, s.seedRoom('bob', { title: '밥의 모닥불' }), false));
  await toVillage(a);
  const id = newsOf(a)[0].id;
  a.ev(`openV('room:${id}')`);
  a.click('#panel [data-act=rcAgree]');
  await settle();
  assert.equal(calls(srv, 'POST', /\/agree$/).length, 1);
  assert.equal(newsOf(a)[0].agreed, true);
  assert.ok(srv.rooms[0].parts.find((p) => p.uid === srv.users.alice.id).agreed);
  // 나가기
  a.ev(`rcAct('rcLeave', { dataset: { id: '${id}' } })`);
  await settle();
  assert.equal(calls(srv, 'DELETE', /\/participants\/me$/).length, 1);
  assert.equal(newsOf(a)[0].joined, false, '나온 방은 참여 중이 아니다');
  assert.equal(newsOf(a)[0].locked, true, '열려 있는 동안은 보이지만 다시 들어가려면 초대 코드가 필요하다 (결정 #97)');
  fin(a);
});

test('서버 모닥불 닫기: 열린 방은 일찍 끄고(종료로 바뀜), 예정 방은 취소하면 사라진다', async () => {
  const { srv, a } = await roomApp((s) => {
    s.seedRoom('alice', { title: '열린 방' });
    s.seedRoom('alice', { title: '예정 방', openAt: Date.now() + 5 * HR });
  });
  await toVillage(a);
  const open = newsOf(a).find((n) => n.title === '열린 방'), soon = newsOf(a).find((n) => n.title === '예정 방');
  a.ev(`sharedRoomAction('closeRoom', { dataset: { id: '${soon.id}' } })`);
  await settle();
  assert.equal(newsOf(a).some((n) => n.title === '예정 방'), false);
  a.ev(`sharedRoomAction('closeRoom', { dataset: { id: '${open.id}' } })`);
  await settle();
  assert.equal(calls(srv, 'POST', /\/close$/).length, 2);
  const closed = newsOf(a).find((n) => n.title === '열린 방');
  assert.equal(closed.kind, 'CLOSED');
  assert.ok(closed.deleteAt > Date.now());
  fin(a);
});

test('서버 모닥불 피우기: ISBN이 없는 책으로는 같은 책 방을 못 열고 서버 문구가 나온다(각자 읽기 방은 열린다)', async () => {
  const { srv, a } = await roomApp((s) => readingSeed(s)); // 직접 적은 책이라 ISBN이 없다
  await toVillage(a);
  a.ev(`openV('fire:new')`);
  a.click('#panel [data-act=rcreate]');
  await settle();
  assert.match(a.doc.getElementById('rerr').textContent, /같은 책 방은 책\(isbn\)이 필요해요/);
  assert.equal(newsOf(a).length, 0);
  a.click('#panel [data-act=rkind][data-v=OWN]');
  a.click('#panel [data-act=rcreate]');
  await settle();
  assert.equal(calls(srv, 'POST', /^\/rooms$/).at(-1).body.kind, 'OWN');
  assert.equal(newsOf(a).length, 1);
  fin(a);
});

test('남의 초대 모닥불: 게시판에 보이고, 카드의 [초대 코드로 입장]은 걸어가지 않고 그 방의 코드 입력 창을 바로 연다. 창문 소식에는 없다 (결정 #97·#101)', async () => {
  const { srv, a } = await roomApp((s) => s.seedRoom('bob', { title: '밥의 모닥불', code: 'BOBS2345' }));
  await toVillage(a);
  const n = newsOf(a)[0];
  assert.equal(n.locked, true);
  a.ev(`openV('board'); Object.assign(sim, { x: 3, z: 3, mode: 'idle', after: null })`);
  assert.match(text(a, 'panel'), /밥의 모닥불/);
  assert.match(text(a, 'panel'), /초대 코드 필요/);
  a.click(`#panel [data-act=joinWithCode][data-id="${n.id}"]`);
  assert.equal(a.ev('panelOpen'), 'room:' + n.id, '그 방의 창이 열린다');
  assert.equal(a.ev('sim.mode'), 'idle', '게시판·광장으로 걸어가지 않는다');
  assert.match(text(a, 'panel'), /초대 코드를 적어 주세요/);
  assert.equal(a.doc.querySelector('#panel [data-act=rcAgree]'), null, '동의하고 들어가기는 없다');
  a.doc.getElementById('jl').value = 'bobs2345';
  a.click('#panel [data-act=joinCheck]');
  await settle();
  assert.ok(a.doc.getElementById('joinPreview'), '입장 전 확인 카드');
  a.click('#panel [data-act=joinConfirm]');
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/rooms\/join$/).at(-1).body, { code: 'BOBS2345' });
  assert.equal(newsOf(a)[0].joined, true);
  a.ev(`closePanel(); openF('window')`);
  assert.match(text(a, 'panel'), /밥의 모닥불/, '참여한 뒤에는 창문 소식에 나온다');
  fin(a);
});

test('내가 연 방 표시와 누구나 들어오는 방: 내 방 카드에 "내가 연 방", 개설 창에서 누구나(코드 없이)를 고르면 PUBLIC으로 열고, 남의 공개 방은 코드 없이 동의만으로 들어간다 (결정 #101)', async () => {
  const { srv, a } = await roomApp((s) => {
    s.seedRoom('bob', { title: '누구나 오세요', code: 'OPEN2345', vis: 'PUBLIC' });
  });
  await toVillage(a);
  a.ev(`openV('fire:new')`);
  a.click('#panel [data-act=rkind][data-v=OWN]');
  a.click('#panel [data-act=rvis][data-v=public]');
  a.click('#panel [data-act=rcreate]');
  await settle();
  assert.equal(calls(srv, 'POST', /^\/rooms$/).at(-1).body.visibility, 'PUBLIC');
  a.ev(`closePanel(); openV('board')`);
  assert.match(text(a, 'panel'), /내가 연 방/);
  const pub = newsOf(a).find((x) => x.title === '누구나 오세요');
  assert.equal(pub.locked, false, '남의 공개 방은 잠겨 있지 않다');
  assert.equal(pub.vis, 'public');
  assert.match(text(a, 'panel'), /누구나/);
  a.ev(`openV('room:${pub.id}')`);
  a.click('#panel [data-act=rcAgree]');
  await settle();
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/rooms\/join$/).at(-1).body, { code: 'OPEN2345' }, '게시판이 준 코드로 입장한다 (사람이 코드를 적지 않는다)');
  assert.equal(calls(srv, 'POST', new RegExp('^/rooms/' + pub.sid + '/agree$')).length, 1);
  assert.equal(a.ev('VIEW'), 'shared', '모닥불로 간다');
  fin(a);
});

test('공개 방을 지금 피우면 초대 창 없이 바로 모닥불로 들어가고, 예약한 공개 방은 창을 닫고 알린다. 초대 방은 그대로 링크·코드 창 (결정 #109)', async () => {
  const { srv, a } = await roomApp();
  await toVillage(a);
  a.ev(`openV('fire:new')`);
  a.click('#panel [data-act=rkind][data-v=OWN]');
  a.click('#panel [data-act=rvis][data-v=public]');
  assert.match(text(a, 'panel'), /종료 후 3일 뒤에 사라지고/, '보관 안내는 피우기 전에 보인다');
  a.click('#panel [data-act=rcreate]');
  await settle();
  await settle();
  assert.equal(calls(srv, 'POST', /\/agree$/).length, 1, '개설자의 보관 동의를 서버에 보낸다');
  assert.equal(a.ev('VIEW'), 'shared', '모닥불로 바로 간다');
  assert.equal(a.ev('panelView.created'), undefined);
  assert.doesNotMatch(text(a, 'panel'), /초대 코드/);
  a.ev(`closePanel()`);
  // 예약한 공개 방: 들어갈 수 없으니 창만 닫는다
  a.ev(`openV('fire:new')`);
  a.click('#panel [data-act=rkind][data-v=OWN]');
  a.click('#panel [data-act=rvis][data-v=public]');
  a.click('#panel [data-act=rstart][data-v=later]');
  a.ev(`panelView.nf.when = new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 16)`);
  a.click('#panel [data-act=rcreate]');
  await settle();
  assert.equal(calls(srv, 'POST', /^\/rooms$/).length, 2);
  assert.equal(a.ev('panelOpen'), null, '예약 방은 창을 닫는다');
  assert.equal(a.ev('VIEW'), 'village');
  fin(a);
});

test('체험판: 공개 방을 지금 피우면 초대 창 없이 바로 모닥불로 들어간다 (결정 #109)', () => {
  const a = load();
  a.ev("VIEW='village';openV('fire:new')");
  a.click('#panel [data-act=rkind][data-v=OWN]');
  a.click('#panel [data-act=rvis][data-v=public]');
  a.click('#panel [data-act=rcreate]');
  const room = a.state().news.find((n) => n.mine);
  assert.equal(room.agreed, true);
  assert.equal(a.ev('VIEW'), 'shared');
  assert.equal(a.ev('panelView.created'), undefined);
  fin(a);
});

test('서버 초대 링크: #join= 코드로 열면 로그인이 끝난 뒤에 그 방에 들어간다', async () => {
  const { srv, a } = await roomApp((s) => s.seedRoom('bob', { title: '밥의 모닥불', code: 'LINK234' }));
  assert.equal(newsOf(a)[0].locked, true, '들어가기 전에는 보이기만 한다 (결정 #97)');
  a.ev(`PENDING_JOIN = 'LINK234'; afterSignIn()`);
  await settle();
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/rooms\/join$/).at(-1).body, { code: 'LINK234' });
  assert.equal(newsOf(a)[0].joined, true);
  assert.equal(a.ev('PENDING_JOIN'), '', '한 번만 들어가요');
  fin(a);
});

// ---- 서버 연결 5‑2단계: 공유방 대화·읽음 (서버의 글을 보고, 보내고, 읽음을 알린다) ----
// 밥의 열린 방에 나(alice)가 보관 동의까지 하고 들어가 있다. 글: 밥(12쪽) · 나 · 나간 사람(다람)
const chatRoom = (s, o = {}) => {
  s.seed('carol', '다람');
  const r = s.seedRoom('bob', { title: '『데미안』 같이 읽기', ...o });
  joinSeeded(s, r, true);
  r.parts.push({ uid: s.users.carol.id, agreed: Date.now(), left: true });
  s.seedRoomMsg(r, 'bob', '안녕하세요', { page: 12, agoMs: 9000 });
  s.seedRoomMsg(r, 'alice', '반가워요', { agoMs: 8000 });
  s.seedRoomMsg(r, 'carol', '저는 나갈게요', { agoMs: 7000 });
  return r;
};
const chatApp = async (setup) => {
  const r = await roomApp(setup);
  r.a.ev('ROOM_POLL = 30'); // 새 글 확인 간격을 줄인다
  return r;
};
const openChat = async (a, n) => {
  await toVillage(a);
  a.ev(`openV('room:${n.id}')`); // 열린 방에 동의했으면 모닥불 장면으로 들어가고 대화창이 뜬다
  await settle();
  await settle();
};

test('서버 공유방 대화: 방을 열면 서버의 글을 불러와 보여 준다(내 글은 나, 나간 사람은 "나간 참여자", 쪽수 표시)', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s));
  const n = newsOf(a)[0];
  await openChat(a, n);
  assert.equal(a.ev('VIEW'), 'shared');
  const msgs = JSON.parse(a.ev(`JSON.stringify(S.news[0].messages.map((m) => [m.who, m.text, m.page, !!m.left]))`));
  assert.deepEqual(msgs, [['밥', '안녕하세요', 12, false], ['나', '반가워요', null, false], ['나간 참여자', '저는 나갈게요', null, true]]);
  const html = a.ev(`rcLogHtml(S.news[0])`);
  assert.match(html, /밥/);
  assert.match(html, /나간 참여자/);
  assert.match(html, /12쪽/);
  assert.ok(calls(srv, 'GET', /\/messages$/).length >= 1);
  fin(a);
});

test('서버 공유방 알림: 새 글은 알림을 받고 가져오며, 늦게 저장된 글도 빠지지 않고, 끊기면 채우고, 나가면 끊는다 (결정 #143)', async () => {
  let room;
  const { srv, a } = await chatApp((s) => (room = chatRoom(s)));
  await openChat(a, newsOf(a)[0]);
  const gets = () => calls(srv, 'GET', /\/messages/).length;
  const texts = () => JSON.parse(a.ev('JSON.stringify(S.news[0].messages.map((m) => m.text))'));
  assert.equal(srv.roomConns.length, 1);
  const idle = gets();
  await sleep(150);
  assert.equal(gets(), idle, '연결된 동안에는 반복해서 묻지 않아요');
  const late = srv.seedRoomMsg(room, 'bob', '먼저 번호를 받은 글');
  room.msgs.pop(); // 아직 저장 중
  srv.sayRoom(room, 'bob', '나중 번호 글');
  await settle();
  await settle();
  assert.ok(texts().includes('나중 번호 글'));
  room.msgs.splice(room.msgs.length - 1, 0, late);
  srv.roomEvent(room, 'message');
  await settle();
  await settle();
  assert.deepEqual(texts().slice(-2), ['먼저 번호를 받은 글', '나중 번호 글'], '번호 순서로 채워요');
  srv.seedRoomMsg(room, 'bob', '끊긴 사이 글');
  srv.dropRooms();
  await sleep(150);
  assert.ok(texts().includes('끊긴 사이 글'));
  assert.equal(srv.roomConns.length, 1, '다시 이어요');
  a.ev("panelOpen = null; VIEW = 'village'");
  await sleep(100);
  assert.equal(srv.roomConns.length, 0, '대화창이 없으면 끊어요');
  fin(a);
});

test('서버 공유방 스포 안내의 [나중에 읽을 책에 담기]: 서버에 LATER로 저장되어 다시 불러와도 남는다', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s));
  const n = newsOf(a)[0];
  await openChat(a, n);
  a.ev(`rcAct('rcLater', { dataset: { id: '${n.id}' } })`);
  await settle();
  const c = calls(srv, 'POST', /^\/books$/).at(-1);
  assert.equal(c.body.status, 'LATER');
  assert.equal(c.body.title, '데미안');
  a.ev('loadBooks()');
  await settle();
  assert.deepEqual(a.state().later.map((b) => b.title), ['데미안'], '다시 불러와도 남는다');
  fin(a);
});

test('서버 모닥불 상태는 서버 값: 화면 시계로 열림·종료를 바꾸지 않고 때가 되면 서버에서 다시 받는다. 내가 있던 모닥불이 꺼지면 광장으로', async () => {
  let room;
  const { srv, a } = await chatApp((s) => {
    room = s.seedRoom('bob', { title: '예정 방', vis: 'PUBLIC', openAt: Date.now() + 3600e3 });
  });
  const n = () => newsOf(a).find((x) => x.title === '예정 방');
  assert.equal(n().kind, 'SOON');
  const before = calls(srv, 'GET', /^\/rooms$/).length;
  // 화면 시계로는 열릴 때가 됐지만 서버는 아직 예정이다
  a.ev(`S.news.find((x) => x.title === '예정 방').opensAt = Date.now() - 1000; fireSharedRoomsDue()`);
  await settle();
  assert.equal(calls(srv, 'GET', /^\/rooms$/).length, before + 1, '때가 되면 서버에서 다시 받는다');
  assert.equal(n().kind, 'SOON', '서버가 예정이라고 하면 예정 그대로');
  a.ev('fireSharedRoomsDue()');
  await settle();
  assert.equal(calls(srv, 'GET', /^\/rooms$/).length, before + 1, '바로 또 묻지 않는다');
  // 서버가 열었다
  room.openAt = Date.now() - 1000; // 시간이 흘러 서버도 열었다
  a.ev(`S.news.find((x) => x.title === '예정 방').opensAt = Date.now() - 1000; ROOMS_DUE_AT = 0; fireSharedRoomsDue()`);
  await settle();
  assert.equal(n().kind, 'OPEN');
  // 들어가 있던 모닥불을 서버가 닫으면 광장으로 나온다. 보관 기한은 서버 값
  await openChat(a, n());
  a.click('#panel [data-act=rcAgree]');
  await settle();
  await settle();
  assert.equal(a.ev('VIEW'), 'shared');
  room.closedAt = Date.now() - 1000;
  a.ev(`S.news.find((x) => x.title === '예정 방').closesAt = Date.now() - 1000; ROOMS_DUE_AT = 0; fireSharedRoomsDue()`);
  await settle();
  await settle();
  assert.equal(n().kind, 'CLOSED');
  assert.equal(a.ev('VIEW'), 'village', '광장으로 돌아온다');
  assert.equal(n().deleteAt, room.closedAt + 3 * 86400e3, '보관 기한은 서버가 준 값');
  fin(a);
});

test('서버 방의 책·가져옴·개설 횟수는 서버 값: 방 이름을 직접 지어도 책은 서버의 bookTitle, 가져옴 표시는 서버의 imported, "오늘 개설 N/3"은 /rooms/quota', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s, { title: '금요일 독서회', bookTitle: '데미안' }));
  const n = newsOf(a)[0];
  assert.equal(n.book, '데미안', '방 이름에서 짐작하지 않는다');
  assert.equal(n.done, false);
  srv.users.alice.imports = [{ roomId: n.sid, bookId: 0, view: {}, msgs: [] }];
  a.ev('loadRooms()');
  await settle();
  assert.equal(newsOf(a)[0].done, true, '가져옴은 서버가 기억한다(다른 기기에서도)');
  await toVillage(a);
  a.ev(`openV('fire:new')`);
  await settle();
  assert.equal(calls(srv, 'GET', /^\/rooms\/quota$/).length, 1);
  assert.match(text(a, 'panel'), /오늘 개설 0\/3 · 동시에 2개까지/);
  fin(a);
});

test('광장 [친구 찾기]: 닉네임으로 찾아 바로 요청하고, 6자리 영문·숫자는 친구 번호로 찾는다 (결정 #115)', async () => {
  const { srv, a } = await plazaApp((s) => {
    s.seed('bobby', '밥밥');
    s.seed('carol', '다람');
    s.seedPlaza('bobby', '안녕', 1000); // 최근 만난 사람에도 들어가는 사람
  });
  await enterPlaza(a);
  const find = a.doc.getElementById('pzFind');
  assert.equal(find.hidden, false, '서버 연결 모드의 광장에 [친구 찾기]가 있다');
  find.click();
  await settle();
  assert.equal(a.ev('panelOpen'), 'friends');
  assert.equal(a.doc.activeElement && a.doc.activeElement.id, 'frPid', '찾는 칸에 커서');
  a.doc.getElementById('frPid').value = '밥';
  a.click('#panel [data-act=frFind]');
  await settle();
  assert.match(calls(srv, 'GET', /^\/friends\/search/).at(-1).path, /nickname=/);
  const rows = [...a.doc.querySelectorAll('#frResults .frrow')].map((r) => r.textContent);
  assert.equal(rows.length, 2);
  assert.equal([...a.doc.querySelectorAll('#panel .frrow')].length, 2, '찾은 사람은 아래 최근 만난 사람 목록에 또 나오지 않는다');
  assert.match(rows[0], /^밥/, '정확히 같은 이름이 먼저');
  assert.equal(a.doc.querySelectorAll('#frResults [data-act=frVisit]').length, 2, '찾은 사람마다 [집 방문]');
  a.click('#frResults [data-act=frAsk]');
  await settle();
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/friends\/requests$/).at(-1).body, { publicId: srv.users.bob.publicId });
  // 6자리 영문·숫자는 친구 번호로 찾는다(닉네임은 5자까지라 겹치지 않는다)
  a.doc.getElementById('frPid').value = srv.users.carol.friendCode;
  a.click('#panel [data-act=frFind]');
  await settle();
  assert.match(calls(srv, 'GET', /^\/friends\/lookup/).at(-1).path, /code=/);
  assert.match(a.doc.getElementById('frFound').textContent, /다람/);
  // 찾은 사람의 집으로 바로 간다(친구가 아니어도, 결정 #115)
  a.click('#frFound [data-act=frVisit]');
  await settle();
  await settle();
  assert.equal(a.ev('VIEW'), 'neighbor');
  assert.equal(text(a, 'hdrName'), '다람의 집');
  fin(a);
});

test('광장 이름·모닥불 명단에서 친구 요청: 광장 글의 이름을 누르면 그 사람 카드가 열리고, 모닥불 참여자 명단에는 사람마다 [친구 요청]이 있다 (결정 #113)', async () => {
  const { srv, a } = await chatApp((s) => {
    const r = chatRoom(s);
    s.seed('dave', '별');
    r.parts.push({ uid: s.users.dave.id, agreed: Date.now(), left: false });
    s.seedPlaza('bob', '안녕하세요', 1000);
  });
  await enterPlaza(a);
  await settle();
  const who = pzLog(a).querySelector('[data-act=frWho]');
  assert.ok(who, '다른 사람의 이름은 누를 수 있다');
  assert.equal(who.textContent, '밥');
  assert.equal(pzLog(a).querySelectorAll('.msg.me [data-act=frWho]').length, 0, '내 이름은 누르지 않는다');
  who.click();
  await settle();
  await settle();
  assert.equal(a.ev('panelOpen'), 'friends');
  assert.match(a.doc.getElementById('frFound').textContent, /밥/);
  assert.equal([...a.doc.querySelectorAll('#panel .frrow')].filter((r) => /밥/.test(r.textContent)).length, 1, '위 카드에 보인 사람은 최근 만난 사람 목록에 또 나오지 않는다');
  a.click('#frFound [data-act=frAsk]');
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/friends\/requests$/).at(-1).body, { publicId: srv.users.bob.publicId });
  a.ev('closePanel()');
  // 모닥불 참여자 명단: 밥은 요청 보냄, 별에게는 [친구 요청]
  const n = newsOf(a)[0];
  await openChat(a, n);
  await settle();
  a.ev(`panelView.sheet = 'members'; renderCampModal()`);
  await settle();
  const modal = a.doc.getElementById('campModalPanel');
  assert.match(modal.textContent, /요청 보냄/);
  const ask = modal.querySelector('[data-act=frAsk]');
  assert.ok(ask, '아직 요청하지 않은 참여자에게는 [친구 요청]');
  assert.equal(ask.dataset.pid, srv.users.dave.publicId);
  ask.click();
  await settle();
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/friends\/requests$/).at(-1).body, { publicId: srv.users.dave.publicId });
  assert.equal(modal.querySelectorAll('[data-act=frAsk]').length, 0, '보낸 뒤 명단도 바로 바뀐다');
  fin(a);
});

test('서버 공유방 대화: 열려 있는 동안 새 글만 받아 보고, 창을 닫으면 묻지 않는다', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s));
  await openChat(a, newsOf(a)[0]);
  srv.sayRoom(srv.rooms[0], 'bob', '새로 온 글');
  await sleep(120);
  const texts = JSON.parse(a.ev(`JSON.stringify(S.news[0].messages.map((m) => m.text))`));
  assert.deepEqual(texts.filter((t) => t === '새로 온 글'), ['새로 온 글'], '한 번만 들어와요');
  assert.ok(calls(srv, 'GET', /\/messages\?after=\d+$/).length >= 1, '그 뒤로는 마지막 글 번호(after)로 물어요');
  a.ev('closePanel()');
  await settle();
  const n = srv.calls.length;
  await sleep(120);
  assert.equal(srv.calls.filter((c, i) => i >= n && /^\/rooms\/\d+\/messages/.test(c.path)).length, 0, '창이 없으면 서버에 묻지 않아요 (마을 대화 /plaza/messages는 따로 센다)');
  fin(a);
});

test('서버 공유방 보내기: 서버가 만든 글이 보이고 칸이 비며, 서버가 거절하면 문구를 보이고 쓰던 글이 남는다', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s));
  await openChat(a, newsOf(a)[0]);
  const ta = a.doc.getElementById('rc');
  ta.value = '  오늘 읽었어요  ';
  a.ev(`panelView.pg = 30; rcAct('rcSend', null)`);
  await settle();
  const c = calls(srv, 'POST', /\/messages$/);
  assert.deepEqual(c[0].body, { content: '오늘 읽었어요', page: 30 });
  assert.equal(a.ev(`S.news[0].messages.at(-1).text`), '오늘 읽었어요');
  assert.equal(a.ev(`rcMine(S.news[0].messages.at(-1))`), true);
  assert.equal(a.doc.getElementById('rc').value, '');
  a.doc.getElementById('rc').value = '오늘 읽었어요';
  a.ev(`rcAct('rcSend', null)`);
  await settle();
  assert.match(a.doc.getElementById('rcE').textContent, /같은 말을 연달아 보낼 수 없어요/);
  assert.equal(a.doc.getElementById('rc').value, '오늘 읽었어요');
  assert.equal(a.ev(`S.news[0].messages.filter((m) => m.text === '오늘 읽었어요').length`), 1);
  fin(a);
});

test('서버 공유방 읽음: 다른 사람의 새 글이 있으면 별이 켜지고, 대화창을 열어 보면 읽음을 서버에 알려 꺼진다', async () => {
  const { srv, a } = await chatApp((s) => {
    const r = chatRoom(s);
    r.parts.find((p) => p.uid === s.users.alice.id).lastRead = Date.now() - 8500; // 밥의 첫 글 뒤에 읽었다
  });
  const n = newsOf(a)[0];
  assert.equal(n.unread, true);
  assert.equal(a.ev(`rcUnread(S.news[0])`), true);
  assert.match(a.ev(`roomCard(S.news[0])`), /새 글/);
  await openChat(a, n);
  assert.ok(calls(srv, 'POST', /\/read$/).length >= 1, '열어 보면 읽음을 알려요');
  await settle();
  assert.equal(a.ev(`rcUnread(S.news[0])`), false);
  fin(a);
});

test('서버 종료된 공유방: 보관 동의한 방은 대화를 읽을 수 있고(보내기 칸은 없다), 열 때만 불러온다', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s));
  srv.rooms[0].closedAt = Date.now() - 1000; // 방이 끝났다
  await srv.fetch('http://api.test/rooms', { headers: {} }).catch(() => {});
  const { a: b } = { a };
  b.ev('loadRooms()');
  await settle();
  const n = newsOf(b)[0];
  assert.equal(n.kind, 'CLOSED');
  await toVillage(b);
  b.ev(`openV('room:${n.id}')`);
  await settle();
  await settle();
  assert.equal(b.ev('VIEW'), 'village', '종료된 방은 모닥불에 들어가지 않고 창으로 읽어요');
  assert.match(b.doc.getElementById('rcLog').textContent, /안녕하세요/);
  assert.equal(b.doc.getElementById('rc'), null, '종료된 방에는 보내기 칸이 없어요');
  fin(b);
});

// ---- 서버 연결 5‑3단계: 공유방 개방 알림·내 서재로 가져오기 (서버가 기록한다) ----
const alarmApp = (setup) => roomApp((s) => joinSeeded(s, s.seedRoom('bob', { title: '『소년이 온다』 이야기방', openAt: Date.now() + 5 * HR }), false) || (setup && setup(s)));

test('서버 개방 알림: 예정 방의 [알림 받기]가 서버에 켜고 끄며, 그 사이 열린 방이면 서버 문구가 나온다', async () => {
  const { srv, a } = await alarmApp();
  const n = () => newsOf(a)[0];
  assert.equal(n().kind, 'SOON');
  assert.match(a.ev(`roomCard(S.news[0])`), /알림 받기/, '서버 연결 모드에서도 알림 버튼이 보여요');
  a.ev(`sharedRoomAction('alarm', { dataset: { id: S.news[0].id } })`);
  await settle();
  assert.equal(calls(srv, 'PUT', /\/alarm$/).length, 1);
  assert.equal(n().alarm, true);
  assert.match(a.ev(`roomCard(S.news[0])`), /알림 받는 중/);
  a.ev(`sharedRoomAction('alarm', { dataset: { id: S.news[0].id } })`);
  await settle();
  assert.equal(calls(srv, 'DELETE', /\/alarm$/).length, 1);
  assert.equal(n().alarm, false);
  srv.rooms[0].openAt = Date.now() - 1000; // 그 사이 방이 열렸다
  a.ev(`sharedRoomAction('alarm', { dataset: { id: S.news[0].id } })`);
  await settle();
  assert.match(text(a, 'toast'), /이미 열린 모닥불이에요/);
  assert.equal(n().kind, 'OPEN', '서버 상태로 다시 맞춰요');
  fin(a);
});

// 밥의 끝난 방: 밥(안녕)·나(반가워요), 나는 보관 동의까지 했다
const closedRoom = (s, o = {}) => {
  const r = s.seedRoom('bob', { title: '『데미안』 같이 읽기', isbn: '9788937460777', ...o });
  r.closedAt = Date.now() - 1000;
  joinSeeded(s, r, true);
  if (!o.empty) {
    s.seedRoomMsg(r, 'bob', '안녕하세요', { page: 12, agoMs: 9000 });
    s.seedRoomMsg(r, 'alice', '반가워요', { agoMs: 8000 });
  }
  return r;
};

test('서버 가져오기: 같은 ISBN의 내 책에 붙고, 책의 공유방 탭에서 다른 참여자는 익명으로 보이며, 다시 열어도 가져옴 표시가 남는다', async () => {
  const { srv, a } = await roomApp((s) => {
    s.seedBook('alice', { title: '데미안', author: '헤세', isbn: '9788937460777', totalPages: 200, status: 'DONE', finishedAt: new Date().toISOString() });
    closedRoom(s);
  });
  const n = newsOf(a)[0];
  assert.equal(n.kind, 'CLOSED');
  assert.equal(n.done, false);
  assert.match(a.ev(`roomCard(S.news[0])`), /내 서재로 가져오기/, '글을 아직 안 불러왔어도 가져오기 버튼이 보여요');
  a.ev(`sharedRoomAction('import', { dataset: { id: S.news[0].id } })`);
  await settle();
  await settle();
  const c = calls(srv, 'POST', /\/import$/);
  assert.equal(c.length, 1);
  assert.equal(newsOf(a)[0].done, true);
  assert.match(text(a, 'toast'), /『데미안』에 공유방 탭이 생겼어요/);
  assert.match(a.ev(`roomCard(S.news[0])`), /내 서재로 가져옴/);
  // 새로 불러와도(다른 화면에서 열어도) 가져옴 표시가 남는다
  a.ev('loadRooms()');
  await settle();
  assert.equal(newsOf(a)[0].done, true);
  // 책장에서 책을 열면 가져온 기록을 서버에서 불러온다
  a.ev(`openF('shelf'); panelView = { book: S.finished[0].id, drop: false, list: 'finished' }; roomAction('openBook', { dataset: { id: String(S.finished[0].id), drop: '0' } })`);
  await settle();
  const rooms = JSON.parse(a.ev(`JSON.stringify(S.finished[0].rooms.map((r) => r.messages.map((m) => [m.who, m.text, m.page])))`));
  assert.deepEqual(rooms, [[['참여자 A', '안녕하세요', 12], ['나', '반가워요', null]]]);
  fin(a);
});

test('서버 가져오기: 내 책에 없으면 나중에 읽을 책으로 담기고, 대화가 없거나 책을 못 정하면 서버 문구가 나온다', async () => {
  const { srv, a } = await roomApp((s) => {
    closedRoom(s, { title: '『모모』 같이 읽기', isbn: '9788937462788' });
    closedRoom(s, { title: '빈 방', empty: true });
  });
  const id = (t) => newsOf(a).find((n) => n.title === t).id;
  a.ev(`sharedRoomAction('import', { dataset: { id: '${id('빈 방')}' } })`);
  await settle();
  assert.match(text(a, 'toast'), /가져올 대화가 없어요/);
  a.ev(`sharedRoomAction('import', { dataset: { id: '${id('『모모』 같이 읽기')}' } })`);
  await settle();
  await settle();
  assert.match(text(a, 'toast'), /"나중에 읽을 책"에 담고 공유방 기록을 같이 넣었어요/);
  assert.equal(a.state().later.length, 1);
  assert.equal(a.state().later[0].title, '모모');
  assert.equal(a.state().finished.length, 0, '나중에 읽을 책은 완독으로 세지 않아요');
  fin(a);
});

test('서버 모닥불 참여자: 들어가면 실제 참여자 명단을 받아 나와 나간 사람을 빼고, 각자 읽기 방은 그 사람의 실제 책을 붙인다 (결정 #92)', async () => {
  const { srv, a } = await chatApp((s) => {
    const r = chatRoom(s, { kind: 'OWN' });
    r.parts[0].bookTitle = '싯다르타';
  });
  await openChat(a, newsOf(a)[0]);
  assert.ok(calls(srv, 'GET', /\/participants$/).length >= 1, '들어가면 명단을 받는다 (그 뒤로는 대화 확인 3번에 1번)');
  assert.equal(a.ev('S.news[0].parts.map((p) => p.nickname).join()'), '밥', '체험판 이웃이 아니라 실제 참여자 (나와 나간 사람은 빠진다)');
  assert.equal(a.ev("rcBookTag(S.news[0], '밥')"), ' 『싯다르타』');
  assert.equal(a.ev("rcBookTag(S.news[0], '모르는')"), '', '서버 연결 모드는 지어낸 책을 붙이지 않는다');
  assert.equal(a.ev("rcBookTag(S.news[0], '나')"), '', '책을 고르지 않았으면 내 이름표에 방 이름을 책처럼 붙이지 않는다');
  const before = a.ev('S.news[0].messages.length');
  a.ev('rcFakeMsg(S.news[0])');
  assert.equal(a.ev('S.news[0].messages.length'), before, '실제 참여자 이름으로 체험판 대사를 지어내지 않는다');
  a.ev('loadRooms()');
  await settle();
  assert.equal(a.ev('S.news[0].parts.length'), 1, '방 목록을 새로 받아도 참여자 명단은 남는다');
  fin(a);
});

test('서버 모닥불 참여 인원: 대화창을 보는 동안 누가 들어오거나 나가면 인원과 참여자 목록이 저절로 바뀌고, 쓰던 입력칸은 그대로다', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s));
  await openChat(a, newsOf(a)[0]);
  assert.equal(a.ev('S.news[0].people'), 2);
  const ta = a.ev(`document.getElementById('rc').value = '쓰는 중'; 'ok'`);
  srv.seed('dave', '다솜');
  srv.rooms[0].parts.push({ uid: srv.users.dave.id, agreed: Date.now(), left: false });
  srv.roomEvent(srv.rooms[0], 'people');
  await sleep(200);
  assert.equal(a.ev('S.news[0].people'), 3, '다른 사람이 들어오면 인원이 늘어요');
  assert.equal(a.ev("S.news[0].members.join()"), '밥,다솜', '참여자 목록에 서버의 실제 참여자가 채워져요');
  assert.match(text(a, 'panel'), /참여 3\/8명/);
  assert.equal(a.ev(`document.getElementById('rc').value`), '쓰는 중', '쓰던 글과 입력칸은 다시 그리지 않아요');
  srv.rooms[0].parts.at(-1).left = true;
  srv.roomEvent(srv.rooms[0], 'people');
  await sleep(200);
  assert.equal(a.ev('S.news[0].people'), 2, '나가면 줄어요');
  assert.equal(a.ev("S.news[0].members.join()"), '밥');
  assert.ok(ta);
  fin(a);
});

test('서버 모닥불 참여 인원: 들어갈 때 명단은 입장과 알림 연결, 두 번까지만 받는다', async () => {
  const { srv, a } = await roomApp((s) => chatRoom(s)); // 확인 간격은 기본(3초)
  await openChat(a, newsOf(a)[0]);
  const n = calls(srv, 'GET', /\/participants$/).length;
  assert.ok(n >= 1 && n <= 2, '연결 직전에 들어온 사람을 놓치지 않게 연결 뒤 한 번 더 받는다: ' + n);
  assert.equal(a.ev("S.news[0].members.join()"), '밥');
  fin(a);
});

// ---- 서버 연결 5‑4단계: 모닥불 머문 시간 (서버가 입장·퇴장 시각으로 센다) ----
test('서버 모닥불 머문 시간: 들어갈 때 서버에 알리고, 나가면 서버가 센 분이 오늘 읽은 시간·달력에 더해진다(화면이 따로 더하지 않는다)', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s));
  await openChat(a, newsOf(a)[0]);
  assert.equal(calls(srv, 'POST', /\/stay$/).length, 1);
  assert.equal(a.ev('VIEW'), 'shared');
  const cal = calCalls(srv).length;
  srv.skew += 20 * MIN; // 서버 시계로 20분이 지났다
  a.ev('leaveCamp()');
  await settle();
  await settle();
  assert.equal(calls(srv, 'POST', /\/stay\/leave$/).length, 1);
  assert.equal(a.ev('VIEW'), 'village');
  assert.equal(a.ev('todayMin()'), 20);
  assert.match(text(a, 'toast'), /20분을 읽은 시간에 더했어요/);
  assert.equal(a.state().sessions.filter((x) => x.source === 'CAMP').length, 0, '화면이 머문 시간을 따로 기록하지 않아요');
  assert.ok(calCalls(srv).length > cal, '달력도 다시 불러와요');
  fin(a);
});

test('서버 모닥불 머문 시간: 1분 미만은 더해지지 않고, 스탠드 기록과 겹쳐 두 번 세지 않는다', async () => {
  const { srv, a } = await chatApp((s) => {
    // 서버 시각을 오늘(한국) 정오로: 자정 가까이에 돌리면 15분 뒤가 내일이 되어 '오늘'이 바뀐다
    s.skew = Date.parse(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }) + 'T12:00:00+09:00') - Date.now();
    chatRoom(s);
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 30 * MIN, endedAt: s.now(), status: 'DONE', endedBy: 'LAMP' }); // 오늘 30분 읽었다
  });
  assert.equal(a.ev('todayMin()'), 30);
  await openChat(a, newsOf(a)[0]);
  a.ev('leaveCamp()');
  await settle();
  await settle();
  assert.equal(a.ev('todayMin()'), 30, '1분 미만은 더하지 않아요');
  assert.doesNotMatch(text(a, 'toast'), /읽은 시간에 더했어요/);
  await openChat(a, newsOf(a)[0]);
  srv.skew += 15 * MIN;
  a.ev('leaveCamp()');
  await settle();
  await settle();
  assert.equal(a.ev('todayMin()'), 45, '서버가 센 값에서 화면에 있는 기록을 빼고 더해요');
  fin(a);
});

test('서버 모닥불 머문 시간: 방을 일찍 끄면 장면에서 광장으로 돌아가며 머문 시간이 서버에 기록된다', async () => {
  const { srv, a } = await chatApp((s) => {
    const r = chatRoom(s);
    r.parts[0] = { uid: s.users.alice.id, agreed: Date.now(), left: false }; // 내가 연 방
    r.parts.splice(1, 1); // 중복 참여 제거
  });
  await openChat(a, newsOf(a)[0]);
  srv.skew += 10 * MIN;
  a.ev(`sharedRoomAction('closeRoom', { dataset: { id: S.news[0].id } })`);
  await settle();
  await settle();
  await settle();
  assert.equal(calls(srv, 'POST', /\/stay\/leave$/).length, 1);
  assert.equal(a.ev('VIEW'), 'village');
  assert.equal(a.ev('todayMin()'), 10);
  fin(a);
});

test('서버 모닥불 입장: 서버가 거절하면(이미 끝난 방) 서버 문구가 나온다', async () => {
  const { srv, a } = await chatApp((s) => chatRoom(s));
  await toVillage(a);
  srv.rooms[0].closedAt = Date.now() - 1000; // 화면은 아직 모르는 사이에 끝났다
  a.ev(`openV('room:${newsOf(a)[0].id}')`);
  await settle();
  assert.match(text(a, 'toast'), /이미 끝난 모닥불이에요/);
  fin(a);
});

// ---- 서버 연결 6단계: 이웃집 책 추천 (마을의 집에는 친구가 친구가 된 순서로 산다, 결정 #107) ----
const nbApp = async (setup) => {
  const r = await bookApp((s) => {
    s.seed('bob', '밥');
    s.seed('carol', '다람');
    readingSeed(s, { isbn: '9788937460777' });
    s.seedBook('carol', { title: '모모', author: '엔데', isbn: '9788937462788', status: 'DONE' });
    s.seedPlaza('bob', '안녕', 3000);
    s.seedPlaza('carol', '반가워요', 2000);
    s.seedPlaza('alice', '나도 말했어요', 1000);
    s.seedFriend('alice', 'bob');
    s.seedFriend('alice', 'carol');
    if (setup) setup(s);
  });
  return r;
};
const houseOf = (a, name) => a.ev(`NEIGHBORS.findIndex((n) => n.name === '${name}')`);
const visit = async (a, i) => {
  a.ev(`visitNeighbor('neighbor-${i}')`);
  await settle();
  await settle();
};

test('서버 이웃집 배정: 친구가 친구가 된 순서로 집에 살고 나머지 집은 빈 집이다', async () => {
  const { a } = await nbApp();
  await toVillage(a);
  const names = JSON.parse(a.ev(`JSON.stringify(NEIGHBORS.map((n) => n.name))`));
  assert.deepEqual(names.slice(0, 2), ['밥', '다람'], '먼저 친구가 된 사람이 앞 집');
  assert.equal(names.filter((n) => n === '나무' || n === '달빛' || n === '구름').length, 0, '체험판 가짜 이웃 이름은 없어요');
  assert.equal(names.filter((n) => n === '빈 집').length, 6);
  assert.equal(names.includes('나무'), false, '나(나무)는 내 집이라 이웃집에 살지 않아요');
  fin(a);
});

test('책 추천: 남긴 문구가 있으면 골라서 함께 보내고, 받은 쪽에 보인다', () => {
  const a = load();
  a.ev(`S.reading={id:1,title:'데미안',author:'헤세',notes:[{type:'QUOTE',content:'새는 알에서 나온다',at:Date.now()}]};
    ROOM_L=L;VIEW='village';openV('neighbor:neighbor-0');openNeighbor('shelf')`);
  a.click('#panel [data-act=giftPut][data-key=reading]');
  assert.equal(a.state().recommendations['neighbor-0'], undefined, '문구를 고르기 전에는 꽂지 않는다');
  a.click('#panel [data-act=giftMsg][data-i="0"]');
  a.click('#panel [data-act=giftSend]');
  assert.equal(a.state().recommendations['neighbor-0'].book.message, '새는 알에서 나온다');
  a.ev("openNeighbor('shelf')");
  assert.match(a.doc.querySelector('#panel .gift-msg').textContent, /새는 알에서 나온다/);
});

test('책장 상세: 한줄평과 기록은 한 화면이고, 공유방이 없으면 탭이 없다 (결정 #136)', () => {
  const a = load();
  a.ev(`S.finished=[{id:1,title:'책',author:'저자',rating:4,review:'좋았다',notes:[{type:'MEMO',content:'밑줄',at:Date.now()}]}];openF('shelf');panelView={book:1};renderPanel()`);
  assert.match(a.doc.getElementById('panel').textContent, /좋았다[sS]*밑줄/);
  assert.equal(a.doc.querySelector('#panel [data-act=tab]'), null);
});

test('받는 사람의 추천 카드: 함께 온 문구는 버튼 줄 아래 전체 폭에 보인다 (결정 #135)', () => {
  const a = load();
  a.ev(`S.recommendations.me={from:'neighbor-0',book:{title:'모모',author:'엔데',message:'<b>시간</b>은 삶이다'},at:Date.now()};openF('shelf')`);
  const msg = a.doc.querySelector('#panel .card > .gift-msg');
  assert.match(msg.textContent, /<b>시간<\/b>은 삶이다/, '문구는 글자 그대로 보인다');
});

test('서버 이웃집 방문·추천: 사는 사람이 있는 집은 서버에서 정보를 받아 들어가고, 책을 꽂으면 서버가 받는다', async () => {
  const { srv, a } = await nbApp();
  await toVillage(a);
  const i = houseOf(a, '밥');
  await visit(a, i);
  assert.equal(a.ev('VIEW'), 'neighbor');
  assert.equal(calls(srv, 'GET', /^\/neighbors\/(?!random)/).length, 1);
  assert.equal(text(a, 'hdrName'), '밥의 집');
  a.ev(`openNeighbor('shelf')`);
  assert.match(a.doc.getElementById('panel').textContent, /데미안/);
  assert.doesNotMatch(a.doc.getElementById('panel').textContent, /테스트 도구/, '집 주인 확인 재현 도구는 체험판에만 있어요');
  a.click('#panel [data-act=giftPut][data-key=reading]');
  await settle();
  const c = calls(srv, 'POST', /\/recommendation$/);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].body, { bookId: srv.users.alice.books[0].id });
  assert.equal(a.ev(`S.recommendations[NEIGHBORS[${i}].pid].book.title`), '데미안', '추천 표시는 집 칸이 아니라 공개 번호 키');
  a.ev(`openNeighbor('shelf')`);
  assert.match(a.doc.getElementById('panel').textContent, /책장 아래 칸에 꽂아 두었어요/);
  fin(a);
});

test('서버 이웃집 방문: 이미 다른 이웃의 책이 꽂힌 집은 새로 꽂을 수 없고, 빈 집·사라진 집은 서버 문구가 나온다', async () => {
  const { srv, a } = await nbApp((s) => s.seedRecommendation('carol', 'bob', '모모'));
  await toVillage(a);
  await visit(a, houseOf(a, '밥'));
  assert.equal(a.ev('VIEW'), 'neighbor');
  a.ev(`openNeighbor('shelf')`);
  assert.match(a.doc.getElementById('panel').textContent, /집 주인이 확인하면 다시 추천할 수 있어요/);
  assert.equal(a.doc.querySelector('#panel [data-act=giftPut]'), null);
  a.ev(`leaveNeighbor()`);
  await settle();
  const empty = a.ev(`NEIGHBORS.findIndex((n) => n.name === '빈 집')`);
  await visit(a, empty);
  assert.equal(a.ev('VIEW'), 'village', '빈 집에는 들어가지 않아요');
  assert.match(text(a, 'toast'), /아직 아무도 살지 않는 집이에요/);
  assert.equal(a.ev('panelOpen'), 'friends', '빈 집을 누르면 친구 창이 열려요');
  a.ev('closePanel()');
  const i = houseOf(a, '다람');
  srv.users.carol.publicId = '99999999-9999-4999-8999-999999999999'; // 그 사이 사라진 집
  await visit(a, i);
  assert.equal(a.ev('VIEW'), 'village');
  assert.match(text(a, 'toast'), /그 집을 찾을 수 없어요/);
  fin(a);
});

test('서버 내 집에 온 추천: 로그인하면 보낸 사람 닉네임과 함께 보이고, 확인하면 서버에 알리고 사라진다', async () => {
  const { srv, a } = await nbApp((s) => s.seedRecommendation('carol', 'alice', '모모'));
  assert.equal(a.ev(`S.recommendations.me.from`), '다람');
  assert.equal(a.ev(`S.recommendations.me.book.title`), '모모');
  assert.match(a.ev('incomingGiftHtml()'), /다람/);
  a.ev(`openF('shelf')`);
  a.click('#panel [data-act=giftRead][data-house=me]');
  await settle();
  assert.equal(calls(srv, 'POST', /\/me\/recommendation\/confirm$/).length, 1);
  assert.equal(a.ev(`S.recommendations.me === undefined`), true);
  assert.equal(a.ev('incomingGiftHtml()'), '');
  fin(a);
});

// ---- 친구 목록과 친구 이웃집 (결정 #107) ----
const panelText = (a) => a.doc.getElementById('panel').textContent;
const frApp = (setup) =>
  bookApp((s) => {
    readingSeed(s);
    s.seed('bob', '밥');
    s.seed('carol', '다람');
    if (setup) setup(s);
  });

test('친구 창: 창문·게시판에서 열고, 받은 요청은 노란 별로만 알리며 수락하면 친구 목록에 들어간다', async () => {
  const { srv, a } = await frApp((s) => s.seedFriendRequest('bob', 'alice'));
  assert.equal(a.ev(`document.getElementById('newMarkWin').style.display`), 'block', '받은 요청은 창문 가구의 노란 별');
  a.ev(`openF('window')`);
  const btn = a.doc.querySelector('#panel [data-act=friends]');
  assert.ok(btn, '창문에 [친구]');
  assert.match(btn.innerHTML, /vstar/);
  assert.doesNotMatch(btn.textContent, /\d/, '숫자 배지는 쓰지 않아요');
  a.click('#panel [data-act=friends]');
  await settle();
  assert.equal(a.ev('panelOpen'), 'friends');
  assert.equal(a.ev('panelView.tab'), 'received', '받은 요청이 있으면 그 탭부터');
  assert.match(panelText(a), /밥/);
  a.click('#panel [data-act=frAccept]');
  await settle();
  assert.equal(calls(srv, 'POST', /^\/friends\/requests\/[^/]+\/accept$/).length, 1);
  assert.equal(a.ev('FR.list.length'), 1);
  assert.equal(a.ev('FR.received.length'), 0);
  assert.equal(a.ev(`document.getElementById('newMarkWin').style.display`), 'none', '처리하면 별이 사라져요');
  a.click('#panel [data-act=frTab][data-tab=list]');
  assert.match(panelText(a), /밥/);
  assert.ok(a.doc.querySelector('#panel [data-act=frVisit]'));
  assert.doesNotMatch(panelText(a), /접속|온라인/, '접속 상태는 보이지 않아요 (#66)');
  fin(a);
});

test('친구 창: 체험판(서버 없음)에는 [친구] 버튼이 없다', () => {
  const a = load();
  a.ev(`openF('window')`);
  assert.equal(a.doc.querySelector('#panel [data-act=friends]'), null);
  fin(a);
});

test('친구 창: 거절·취소·삭제(확인 카드)는 서버가 받아들인 뒤 목록을 다시 받는다', async () => {
  const { srv, a } = await frApp((s) => {
    s.seed('dan', '단');
    s.seedFriendRequest('bob', 'alice');
    s.seedFriendRequest('alice', 'carol');
    s.seedFriend('alice', 'dan');
  });
  a.ev(`openFriends('received')`);
  await settle();
  a.click('#panel [data-act=frReject]');
  await settle();
  assert.equal(a.ev('FR.received.length'), 0);
  a.click('#panel [data-act=frTab][data-tab=sent]');
  assert.match(panelText(a), /요청 보냄/);
  a.click('#panel [data-act=frCancel]');
  await settle();
  assert.equal(a.ev('FR.sent.length'), 0);
  a.click('#panel [data-act=frTab][data-tab=list]');
  a.click('#panel [data-act=frDelAsk]');
  assert.match(panelText(a), /서로의 집 방문과 새 책 추천이 중단돼요/);
  a.click('#panel [data-act=frDelCancel]');
  assert.equal(a.ev('FR.list.length'), 1, '취소하면 그대로');
  a.click('#panel [data-act=frDelAsk]');
  a.click('#panel [data-act=frDelete]');
  await settle();
  assert.equal(calls(srv, 'DELETE', /^\/friends\/[^/]+$/).length, 1);
  assert.equal(a.ev('FR.list.length'), 0);
  assert.match(panelText(a), /아직 등록한 친구가 없어요/);
  // 이미 처리된 요청: 서버 문구를 보이고 목록을 새로 받는다
  srv.seedFriendRequest('bob', 'alice');
  await a.ev('loadFriends()');
  a.click('#panel [data-act=frTab][data-tab=received]');
  srv.pairs.find((p) => p.status === 'PENDING').status = 'ENDED';
  a.click('#panel [data-act=frAccept]');
  await settle();
  assert.match(text(a, 'toast'), /이미 처리된 요청이에요/);
  assert.equal(a.ev('FR.received.length'), 0);
  fin(a);
});

test('친구 추가: 번호를 붙여 넣어 닉네임을 확인한 뒤 요청하고, 최근 광장에서 만난 사람에게도 요청한다', async () => {
  const { srv, a } = await frApp((s) => s.seedPlaza('carol', '안녕하세요', 1000));
  await toVillage(a);
  await settle();
  a.ev(`openV('board')`);
  a.click('#panel [data-act=friends]');
  await settle();
  a.click('#panel [data-act=frTab][data-tab=add]');
  assert.equal(a.doc.getElementById('frMine').value, srv.users.alice.friendCode, '내 친구 번호는 6자리 (결정 #113)');
  assert.match(panelText(a), /계정 복구 코드는 입력하지 마세요/);
  a.doc.getElementById('frPid').value = srv.users.alice.friendCode;
  a.click('#panel [data-act=frFind]');
  await settle();
  assert.match(panelText(a), /내 번호예요/);
  a.doc.getElementById('frPid').value = ' ' + srv.users.bob.friendCode.toLowerCase() + ' ';
  a.click('#panel [data-act=frFind]');
  await settle();
  assert.match(a.doc.getElementById('frFound').textContent, /밥/);
  a.click('#frFound [data-act=frAsk]');
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/friends\/requests$/)[0].body, { publicId: srv.users.bob.publicId });
  assert.match(a.doc.getElementById('frFound').textContent, /요청을 보냈어요/);
  assert.equal(a.ev('FR.sent.length'), 1);
  // 최근 광장에서 만난 사람 (밥은 이미 요청 중이라 빠진다)
  assert.match(panelText(a), /최근 광장·모닥불에서 만난 사람/);
  const rec = [...a.doc.querySelectorAll('#panel .frrow')].filter((r) => r.querySelector('[data-act=frAsk]')).map((r) => r.textContent);
  assert.equal(rec.length, 1);
  assert.match(rec[0], /다람/);
  fin(a);
});

test('친구 이웃집: 친구 0명이면 남는 집에 무작위 이웃(나 빼고)이 살고, 친구가 9명이면 8채에 먼저 친구가 된 8명이 산다 (결정 #113)', async () => {
  const none = await frApp();
  await toVillage(none.a);
  assert.deepEqual(JSON.parse(none.a.ev(`JSON.stringify(NEIGHBORS.filter((n) => n.pid).map((n) => [n.name, n.friend]))`)), [['밥', false], ['다람', false]], '친구가 아닌 무작위 이웃');
  assert.equal(none.a.ev(`NEIGHBORS.filter((n) => n.name === '빈 집').length`), 6, '사람이 모자라면 빈 집');
  assert.match(calls(none.srv, 'GET', /^\/neighbors\/random/)[0].path, /limit=8$/);
  fin(none.a);
  const { srv, a } = await frApp((s) => {
    for (let i = 0; i < 9; i++) {
      s.seed('f' + i, '친구' + i);
      s.seedFriend('alice', 'f' + i);
    }
  });
  await toVillage(a);
  assert.deepEqual(JSON.parse(a.ev('JSON.stringify(NEIGHBORS.map((n) => n.name))')), ['친구0', '친구1', '친구2', '친구3', '친구4', '친구5', '친구6', '친구7']);
  assert.equal(a.ev(`NEIGHBORS[0].pid`), srv.users.f0.publicId, '이름표와 방문 대상이 같은 사람');
  // 9번째 친구는 친구 창에서 방문한다. 집 칸은 바꾸지 않는다
  a.ev(`openFriends('list')`);
  await settle();
  a.click(`#panel [data-act=frVisit][data-pid="${srv.users.f8.publicId}"]`);
  await settle();
  await settle();
  assert.equal(a.ev('VIEW'), 'neighbor');
  assert.equal(text(a, 'hdrName'), '친구8의 집');
  assert.equal(a.ev(`NEIGHBORS.some((n) => n.pid === '${srv.users.f8.publicId}')`), false);
  a.ev(`openNeighbor('shelf')`);
  a.click('#panel [data-act=giftPut][data-key=reading]');
  await settle();
  assert.equal(calls(srv, 'POST', /\/recommendation$/)[0].path, '/neighbors/' + srv.users.f8.publicId + '/recommendation');
  assert.equal(a.ev(`S.recommendations['${srv.users.f8.publicId}'].book.title`), '데미안');
  a.ev('leaveNeighbor()');
  assert.equal(a.ev('VIEW'), 'village', '마을로 돌아온다');
  fin(a);
});

test('친구 이웃집: 로그인한 뒤 상대가 내 요청을 수락해도 다음 마을 입장 때 그 친구가 집에 산다', async () => {
  const { srv, a } = await frApp((s) => s.seedFriendRequest('alice', 'bob'));
  assert.equal(a.ev('HOUSE.next.filter((h) => h && h.friend).length'), 0, '요청만 보낸 사람은 아직 친구가 아니다');
  srv.pairOf(srv.users.alice.id, srv.users.bob.id).status = 'ACCEPTED'; // 다른 기기에서 밥이 수락했다
  srv.pairOf(srv.users.alice.id, srv.users.bob.id).acceptedAt = srv.now();
  await toVillage(a);
  assert.equal(a.ev('NEIGHBORS[0].name'), '밥', '마을에 들어갈 때 친구 목록을 새로 받는다');
  fin(a);
});

test('친구 이웃집: 내 방 창문의 친구 창에서 [집 방문]을 누르면 서버 확인 뒤 마을을 지나 그 집에 들어간다', async () => {
  const { srv, a } = await frApp((s) => s.seedFriend('alice', 'bob'));
  a.ev(`openFriends('list')`);
  await settle();
  a.click('#panel [data-act=frVisit]');
  await sleep(450);
  assert.equal(a.ev('VIEW'), 'neighbor');
  assert.equal(text(a, 'hdrName'), '밥의 집');
  assert.equal(a.ev('NEIGHBORS[0].pid'), srv.users.bob.publicId);
  fin(a);
});

test('친구 이웃집: 그 사이 친구가 아니게 된 집에도 추천은 그대로 되고, 책장에 [친구 요청]이 붙는다 (결정 #114)', async () => {
  const { srv, a } = await frApp((s) => {
    s.seedFriend('alice', 'bob');
    s.seedFriend('alice', 'carol');
  });
  await toVillage(a);
  srv.pairOf(srv.users.alice.id, srv.users.bob.id).status = 'ENDED'; // 그 사이 상대가 친구를 지웠다
  await visit(a, 0);
  assert.equal(a.ev('VIEW'), 'neighbor');
  a.ev(`openNeighbor('shelf')`);
  await settle();
  assert.ok(a.doc.querySelector('#panel [data-act=frAsk]'), '친구 목록을 다시 받아 [친구 요청]을 보인다');
  a.click('#panel [data-act=giftPut][data-key=reading]');
  await settle();
  assert.equal(calls(srv, 'POST', /\/recommendation$/).length, 1);
  assert.equal(a.ev('VIEW'), 'neighbor', '쫓겨나지 않는다');
  fin(a);
});

test('이웃집 책장 구경: 집 주인이 다 읽은 책을 최근 것부터 보여 준다 (결정 #115)', async () => {
  const { a } = await frApp((s) => {
    s.seedBook('bob', { title: '모모', author: '엔데', status: 'DONE', finishedAt: '2026-11-01T03:00:00Z' });
    s.seedBook('bob', { title: '데미안', author: '헤세', status: 'DONE', finishedAt: '2026-11-10T03:00:00Z' });
    s.seedBook('bob', { title: '읽는 중인 책', status: 'READING' });
  });
  await toVillage(a);
  await visit(a, 0);
  a.ev(`openNeighbor('shelf')`);
  assert.match(panelText(a), /밥님이 읽은 책 2권/);
  const titles = [...a.doc.querySelectorAll('#panel .nbread b')].map((b) => b.textContent);
  assert.deepEqual(titles, ['『데미안』', '『모모』'], '최근에 다 읽은 책부터, 읽는 중인 책은 빼고');
  fin(a);
});

test('무작위 이웃집: 친구가 아닌 이웃의 집에도 책을 추천하고, 그 자리에서 친구 요청도 보낸다 (결정 #113·#114)', async () => {
  const { srv, a } = await frApp();
  await toVillage(a);
  await visit(a, 0);
  assert.equal(a.ev('VIEW'), 'neighbor', '친구가 아니어도 들어간다');
  assert.equal(text(a, 'hdrName'), '밥의 집');
  a.ev(`openNeighbor('shelf')`);
  assert.match(panelText(a), /밥님과는 아직 친구가 아니에요/);
  a.click('#panel [data-act=frAsk]');
  await settle();
  await settle();
  assert.deepEqual(calls(srv, 'POST', /^\/friends\/requests$/).at(-1).body, { publicId: srv.users.bob.publicId });
  assert.match(panelText(a), /요청 보냄/, '보낸 뒤에는 요청 보냄');
  a.click('#panel [data-act=giftPut][data-key=reading]');
  await settle();
  assert.equal(calls(srv, 'POST', /\/recommendation$/).at(-1).path, '/neighbors/' + srv.users.bob.publicId + '/recommendation', '친구가 아니어도 추천한다');
  assert.equal(a.ev(`S.recommendations['${srv.users.bob.publicId}'].book.title`), '데미안');
  fin(a);
});

test('친구 이웃집: 친구 목록을 못 받으면 0명으로 보이지 않고, 빈 집을 누르면 실패 문구와 다시 시도가 나온다', async () => {
  const { srv, a } = await frApp((s) => {
    s.seedFriend('alice', 'bob');
    s.friendsDown = true;
  });
  await toVillage(a);
  assert.equal(a.ev('HOUSE.err'), true);
  await visit(a, a.ev(`NEIGHBORS.findIndex((n) => !n.pid)`)); // 무작위 이웃이 산 집이 아니라 빈 집
  assert.match(text(a, 'toast'), /친구 목록을 불러오지 못했어요/);
  assert.equal(a.ev('panelOpen'), 'friends');
  assert.match(panelText(a), /친구 목록을 불러오지 못했어요/);
  assert.doesNotMatch(panelText(a), /아직 등록한 친구가 없어요/);
  srv.friendsDown = false;
  a.click('#panel [data-act=frRetry]');
  await settle();
  assert.match(panelText(a), /밥/);
  assert.ok(a.doc.querySelector('#panel [data-act=frVisit]'), '목록에서 바로 방문할 수 있다');
  fin(a);
});

test('친구 이웃집: 다른 계정으로 로그인하면 이전 계정의 친구·집·추천 표시가 남지 않는다', async () => {
  const { srv, a } = await frApp((s) => s.seedFriend('alice', 'bob'));
  await toVillage(a);
  await visit(a, 0);
  a.ev(`openNeighbor('shelf')`);
  a.click('#panel [data-act=giftPut][data-key=reading]');
  await settle();
  a.ev('leaveNeighbor()');
  assert.equal(a.ev('Object.keys(S.recommendations).length'), 1);
  a.ev(`API.setToken(${JSON.stringify(srv.seed('dave', '데이브'))});afterSignIn()`);
  assert.equal(a.ev('Object.keys(S.recommendations).length'), 0);
  assert.equal(a.ev('FR.list'), null);
  assert.equal(a.ev('HOUSE.next'), null);
  await settle();
  assert.equal(a.ev('FR.list.length'), 0);
  fin(a);
});

// ---- 책 검색 연결: 서버 연결 모드에서는 따로 정하지 않아도 서버(국립중앙도서관)의 검색을 쓴다 ----
const searchOf = async (a, q) => {
  a.ev(`searchBooks(${JSON.stringify(q)}).then((r) => { window.__r = r; })`);
  await settle();
  await settle();
  return JSON.parse(a.ev('JSON.stringify(window.__r)'));
};

test('서버 나중에 읽을 책 → 소파: 서버의 POST /books/{id}/start로 올리고, 다시 불러와도 소파에 있다', async () => {
  const { srv, a } = await bookApp((s) => s.seedBook('alice', { title: '나중 책', status: 'LATER', totalPages: 300 }));
  const later = a.state().later[0];
  a.ev(`roomAction('laterToSofa', { dataset: { id: '${later.id}' } })`);
  await settle();
  assert.equal(calls(srv, 'POST', new RegExp('^/books/' + later.id + '/start$')).length, 1);
  assert.equal(a.state().reading.id, later.id, '서버의 책 번호 그대로 소파에 있다');
  assert.equal(a.state().later.length, 0);
  a.ev('loadBooks()');
  await settle();
  assert.equal(a.state().reading.title, '나중 책', '다시 불러와도 소파에 있다');
  fin(a);
});

test('서버 읽은 시간은 서버 값: 오늘 읽은 시간은 /me/reading-time, 책별 누적·기록 수는 책의 readMinutes·readCount (새로고침해도 같다)', async () => {
  const { srv, a } = await bookApp((s) => s.seedBook('alice', { title: '읽는 책' }));
  const id = a.state().reading.id;
  assert.equal(a.ev(`minOfBook(${id})`), 0);
  await a.ev(`serverManual(45, 0)`);
  await settle();
  await settle();
  assert.equal(a.ev('todayMin()'), 45, '오늘 읽은 시간은 서버가 센 값');
  assert.equal(a.ev(`minOfBook(${id})`), 45);
  assert.equal(a.ev(`countOfBook(${id})`), 1);
  a.ev('loadSession(); loadBooks()');
  await settle();
  await settle();
  assert.equal(a.ev(`minOfBook(${id})`), 45, '새로고침해도 누적이 남는다');
  assert.equal(a.ev('todayMin()'), 45);
  fin(a);
});

test('서버 월 목표: 저장한 목표는 서버가 정한 달(응답의 month)에 넣는다(기기 시계가 다른 달이어도)', async () => {
  const { srv, a } = await bookApp();
  srv.skew = 40 * 86400e3; // 서버는 다음 달
  const next = new Date(Date.now() + srv.skew).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }).slice(0, 7);
  a.ev('serverSetGoal(7)');
  await settle();
  assert.equal(calls(srv, 'PUT', /^\/me\/goal$/).length, 1);
  assert.equal(a.ev(`CAL.months['${next}'] && CAL.months['${next}'].goal`), 7, '서버의 달에 들어간다');
  assert.notEqual(a.ev(`(CAL.months[curYM()] || {}).goal`), 7, '기기 시계의 달은 건드리지 않는다');
  fin(a);
});

test('서버 책 검색: 서버 연결 모드에서는 서버의 /books/search로 찾고 화면 모양으로 바꾼다(로그인 토큰은 필요 없다)', async () => {
  const { srv, a } = await bookApp();
  const r = await searchOf(a, '토지');
  const c = calls(srv, 'GET', /^\/books\/search/);
  assert.equal(c.length, 1);
  assert.equal(c[0].path, '/books/search?q=' + encodeURIComponent('토지'));
  assert.deepEqual(r.items, [{ title: '토지 이야기', author: '박경리', pages: 0, isbn: '9788954439497', cover: '' }], '제목 검색 결과에는 쪽수가 없을 수 있어요(카카오)');
  fin(a);
});

test('서버 책 검색: 서버가 말한 검색 오류(400)는 문구 그대로 보이고, 서버가 준비되지 않았으면(503) 오류 없이 다른 검색으로 넘어간다', async () => {
  const { srv, a } = await bookApp();
  srv.search = { status: 400, body: { error: 'BAD_QUERY', message: '이 링크에서 책을 찾지 못했어요. 제목으로 찾아 보세요' } };
  const bad = await searchOf(a, '토지');
  assert.equal(bad.err, '이 링크에서 책을 찾지 못했어요. 제목으로 찾아 보세요');
  srv.search = { status: 503, body: { error: 'SEARCH_UNAVAILABLE', message: '책 검색이 아직 준비되지 않았어요' } };
  const off = await searchOf(a, '토지');
  assert.notEqual(off.err, '책 검색이 아직 준비되지 않았어요', '서버의 준비 안 됨 문구를 그대로 띄우지 않아요');
  assert.ok(srv.calls.some((c) => /googleapis/.test(c.path)), '대신 구글 북스로 찾아 봐요');
  assert.match(off.err, /직접 적어 주세요/, '그쪽도 안 되면 직접 적으라고 안내해요');
  fin(a);
});

test('서버 책 검색: 찾은 책을 고르면 ISBN으로 쪽수·표지를 채우고, 소파에 올리면 ISBN·표지·쪽수가 서버에 함께 저장된다', async () => {
  const { srv, a } = await bookApp();
  sofa(a);
  a.ev(`panelView.q = '토지'; runSearch()`);
  await settle();
  await settle();
  a.click('#panel [data-act=bpick][data-i="0"]');
  assert.equal(a.ev('panelView.tp'), '', '고른 직후에는 쪽수를 모른다(제목 검색 결과에는 없다)');
  await settle();
  await settle();
  const lookup = calls(srv, 'GET', /^\/books\/search/).at(-1);
  assert.equal(lookup.path, '/books/search?q=9788954439497', '고른 책의 ISBN으로 한 번 더 조회해요');
  assert.equal(a.ev('panelView.tp'), 432);
  assert.equal(a.ev('panelView.cover'), 'https://img.test/nl.jpg');
  a.click('#panel [data-act=addBook]');
  await settle();
  const c = calls(srv, 'POST', /^\/books$/);
  assert.equal(c.length, 1);
  assert.equal(c[0].body.title, '토지 이야기');
  assert.equal(c[0].body.isbn, '9788954439497');
  assert.equal(c[0].body.coverUrl, 'https://img.test/nl.jpg');
  assert.equal(c[0].body.totalPages, 432);
  assert.equal(a.state().reading.isbn, '9788954439497');
  fin(a);
});

test('소파에 올릴 때 전체 쪽수가 9999를 넘으면 9999로 자르지 않고 알려 준다', () => {
  const a = load();
  a.ev(`S.onboard=0;S.reading=null;openF('sofa');panelView={t:'책',a:'저자',tp:'128128'};renderPanel()`);
  a.click('#panel [data-act=addBook]');
  assert.match(a.doc.getElementById('btpE').textContent, /9999쪽까지/);
  assert.equal(a.ev('S.reading'), null);
});

test('서버 책 검색: 검색이 채운 제목·저자·쪽수는 잠기고, [다시 찾기]를 누르면 직접 고칠 수 있다', async () => {
  const { a } = await bookApp();
  sofa(a);
  a.ev(`panelView.q = '토지'; runSearch()`);
  await settle();
  await settle();
  a.click('#panel [data-act=bpick][data-i="0"]');
  await settle();
  await settle();
  for (const id of ['bt', 'ba', 'btp']) assert.equal(a.doc.getElementById(id).disabled, true, id);
  a.click('#panel [data-act=bclear]');
  for (const id of ['bt', 'ba', 'btp']) assert.equal(a.doc.getElementById(id).disabled, false, id);
  fin(a);
});

test('서버 책 검색: 쪽수를 채우지 못해도(조회 실패·이미 직접 적음) 입력은 그대로이고 책을 올릴 수 있다', async () => {
  const { srv, a } = await bookApp();
  sofa(a);
  a.ev(`panelView.q = '토지'; runSearch()`);
  await settle();
  await settle();
  srv.search = { status: 502, body: { error: 'SEARCH_FAILED', message: '책 정보를 가져오지 못했어요' } };
  a.click('#panel [data-act=bpick][data-i="0"]');
  await settle();
  await settle();
  assert.equal(a.ev('panelView.tp'), '', '조회가 실패하면 쪽수는 빈 채로 둬요');
  assert.equal(a.ev('panelView.t'), '토지 이야기');
  a.ev(`panelView.tp = 100`); // 사용자가 직접 적은 쪽수는 덮어쓰지 않는다
  srv.search = null;
  a.ev(`fillBookDetails('9788954439497')`);
  await settle();
  await settle();
  assert.equal(a.ev('panelView.tp'), 100);
  assert.equal(a.ev('panelView.cover'), 'https://img.test/nl.jpg', '쪽수는 그대로 두고 비어 있던 표지만 채워요');
  fin(a);
});

// ---- 게스트로 시작 (결정 #84): 가입·로그인 창 없이 기기 키로 들어간다 ----
const DEVICE = 'myroom-device';
const guestHeader = (a) => text(a, 'hdrName');

test('게스트 시작: 토큰이 없으면 로그인 창 없이 기기 키로 시작하고, 새 계정은 닉네임 정하기로 이어진다', async () => {
  const srv = fakeServer();
  const a = load({ api: srv });
  await settle();
  await settle();
  assert.notEqual(a.ev('panelOpen'), 'login', '이름을 묻는 로그인 창은 없어요');
  assert.equal(a.ev('panelOpen'), 'nickname');
  assert.equal(a.ev('ACCT.locked'), true, '처음 닉네임은 정할 때까지 닫을 수 없어요');
  const key = a.w.localStorage.getItem(DEVICE);
  assert.match(key, /^[A-Za-z0-9_-]{32,128}$/, '기기 키는 서버 규칙에 맞는 무작위 값이에요');
  const c = calls(srv, 'POST', /^\/auth\/guest$/);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].body, { deviceKey: key });
  assert.equal(calls(srv, 'POST', /\/dev\/login$/).length, 0);
  assert.ok(a.w.localStorage.getItem(TOKEN), '받은 토큰을 기기에 둬요');
  assert.equal(a.doc.getElementById('logoutBtn').hidden, true, '게스트는 기기가 곧 계정이라 로그아웃이 없어요');
  assert.equal(a.doc.getElementById('nickBtn').hidden, false);
  val(a, 'nickInput', '나무');
  a.click('#panel [data-act=saveNick]');
  await settle();
  assert.equal(guestHeader(a), '나무의 방');
  fin(a);
});

test('게스트 시작: 같은 기기로 다시 열면(토큰이 없어도) 같은 계정이고, 정해 둔 닉네임이 그대로다', async () => {
  const srv = fakeServer();
  const a = load({ api: srv });
  await settle();
  await settle();
  val(a, 'nickInput', '나무');
  a.click('#panel [data-act=saveNick]');
  await settle();
  const key = a.w.localStorage.getItem(DEVICE);
  a.close();
  const b = load({ api: srv, local: { [DEVICE]: key } }); // 토큰은 잃었지만 기기 키는 남아 있다
  await settle();
  await settle();
  assert.equal(Object.keys(srv.guests).length, 1, '새 계정이 만들어지지 않아요');
  assert.equal(guestHeader(b), '나무의 방');
  assert.notEqual(b.ev('panelOpen'), 'nickname', '닉네임을 이미 정했으니 창이 뜨지 않아요');
  assert.equal(b.w.localStorage.getItem(DEVICE), key, '기기 키는 그대로예요');
  fin(b);
});

test('게스트 시작: 토큰이 만료돼도 로그인 창 없이 같은 기기 키로 조용히 다시 들어온다', async () => {
  const srv = fakeServer();
  const a = load({ api: srv });
  await settle();
  await settle();
  val(a, 'nickInput', '나무');
  a.click('#panel [data-act=saveNick]');
  await settle();
  const key = a.w.localStorage.getItem(DEVICE);
  a.close();
  const b = load({ api: srv, local: { [DEVICE]: key, [TOKEN]: 'tok-만료됐어요' } });
  await settle();
  await settle();
  assert.notEqual(b.ev('panelOpen'), 'login');
  assert.equal(guestHeader(b), '나무의 방');
  assert.equal(Object.keys(srv.guests).length, 1);
  assert.notEqual(b.w.localStorage.getItem(TOKEN), 'tok-만료됐어요', '새 토큰으로 바뀌어요');
  fin(b);
});

test('게스트 시작 실패: 서버에 닿지 않으면 닫을 수 없는 안내와 [다시 시도]가 나오고, 다시 시도하면 이어진다', async () => {
  const srv = fakeServer();
  srv.guestDown = true;
  const a = load({ api: srv });
  await settle();
  await settle();
  assert.equal(a.ev('panelOpen'), 'guestFail');
  assert.match(a.doc.getElementById('panel').textContent, /지금은 시작할 수 없어요/);
  a.ev('closePanel()'); // 바깥 클릭·Esc와 같은 닫기 시도
  assert.equal(a.ev('panelOpen'), 'guestFail', '시작하기 전에는 닫을 수 없어요');
  srv.guestDown = false;
  a.click('#panel [data-act=guestRetry]');
  await settle();
  await settle();
  assert.equal(a.ev('panelOpen'), 'nickname');
  assert.equal(Object.keys(srv.guests).length, 1);
  fin(a);
});

// ---- 내 계정 복구 코드 (결정 #104): 코드를 보관해 두면 기기를 잃어도 기존 계정으로 다시 들어온다 ----
// 창은 두 갈래(보관하기 / 기존 계정으로 로그인하기)로 시작하고 고른 화면 하나만 보인다
const guestDevice = async (srv, nick) => {
  const a = load({ api: srv });
  await settle();
  await settle();
  val(a, 'nickInput', nick);
  a.click('#panel [data-act=saveNick]');
  await settle();
  return a;
};
const shownCode = (a) => [...a.doc.querySelectorAll('#rcode span')].map((s) => s.textContent).join('');
const issueRecovery = async (a) => {
  a.click('#accountBtn');
  a.click('#panel [data-act=acctSave]');
  a.click('#panel [data-act=recIssue]');
  await settle();
  return shownCode(a);
};
// confirm: 지금 계정이 있는 기기라 [계정 바꾸기] 확인을 거친다
const findAccount = async (b, code, confirm) => {
  val(b, 'xin', code);
  b.click('#panel [data-act=findAccount]');
  if (confirm) {
    assert.match(text(b, 'panel'), /지금 계정의 기록과 합쳐지지 않아요/);
    b.click('#panel [data-act=findAccountGo]');
  }
  await settle();
  await settle();
};

test('내 계정: 처음에는 갈래(복구 코드 보관·기존 계정 로그인·책장 백업)만 보이고, 고른 화면 하나만 보인다', async () => {
  const srv = fakeServer();
  const a = await guestDevice(srv, '나무');
  assert.equal(a.doc.getElementById('accountBtn').textContent, '내 계정');
  a.click('#accountBtn');
  assert.equal(a.ev('panelOpen'), 'account');
  const choices = [...a.doc.querySelectorAll('#panel .acct-choice b')].map((b) => b.textContent);
  assert.deepEqual(choices, ['계정 복구 코드 보관하기', '기존 계정으로 로그인하기', '책장 백업']); // 책장 백업은 결정 #106
  assert.match(text(a, 'panel'), /기기를 바꿔도 지금 계정으로 돌아올 수 있어요/);
  assert.match(text(a, 'panel'), /보관해 둔 복구 코드가 있을 때 선택해요/);
  assert.equal(a.doc.getElementById('xin'), null, '처음 화면에는 입력칸이 없어요');
  assert.equal(a.doc.querySelector('#panel [data-act=findAccount]'), null);
  assert.equal(a.doc.querySelector('#panel [data-act=transferIssue]'), null, '이전 코드 만들기는 화면에 없어요');
  a.click('#panel [data-act=acctLogin]');
  assert.ok(a.doc.getElementById('xin'));
  assert.equal(a.doc.querySelector('#panel [data-act=recIssue]'), null, '로그인 화면에는 코드 보관이 없어요');
  assert.doesNotMatch(text(a, 'panel'), /합쳐지지/, '합쳐지지 않는다는 안내는 바꾸기 직전에만');
  a.click('#panel [data-act=acctMenu]');
  assert.equal(a.doc.querySelectorAll('#panel .acct-choice').length, 3);
  fin(a);
});

test('코드 보관: 만들면 4자리씩 보이고, 보관했어요를 누르면 창이 닫히고 다음부터는 보관 완료와 날짜만 보인다', async () => {
  const srv = fakeServer();
  const a = await guestDevice(srv, '나무');
  const code = await issueRecovery(a);
  assert.equal(calls(srv, 'POST', /^\/me\/recovery-code$/).length, 1);
  assert.equal(a.doc.querySelectorAll('#rcode span').length, 7);
  assert.match(code, /^[A-HJ-NP-Z2-9]{26}$/);
  assert.match(text(a, 'panel'), /나만 볼 수 있는 곳에 보관해 주세요/);
  assert.ok(a.doc.querySelector('#panel [data-act=recCopy]') && a.doc.querySelector('#panel [data-act=recSave]'));
  assert.ok(!a.w.localStorage.getItem('myroom-proto-v1').includes(code), '원문은 저장하지 않아요');
  a.click('#panel [data-act=recDone]');
  assert.equal(a.ev('panelOpen'), null, '보관했어요를 누르면 닫혀요');
  assert.ok(!a.doc.body.innerHTML.includes(code));
  a.click('#accountBtn');
  assert.match(text(a, 'panel'), /복구 코드 보관 완료 · \d{4}\.\d{2}\.\d{2}/);
  a.click('#panel [data-act=acctSave]');
  assert.match(text(a, 'panel'), /복구 코드 보관 완료/);
  assert.equal(a.doc.getElementById('rcode'), null, '긴 코드는 다시 보이지 않아요');
  fin(a);
});

test('코드 보관: 새 코드 만들기는 한 번 더 묻고, 취소하면 그대로, 만들면 이전 코드는 못 쓴다', async () => {
  const srv = fakeServer();
  const a = await guestDevice(srv, '나무');
  const first = await issueRecovery(a);
  a.click('#panel [data-act=recDone]');
  a.click('#accountBtn');
  a.click('#panel [data-act=acctSave]');
  a.click('#panel [data-act=recAsk]');
  assert.match(text(a, 'panel'), /새 코드를 만들면 지금 코드는 바로 못 써요/);
  a.click('#panel [data-act=recCancel]');
  assert.match(text(a, 'panel'), /복구 코드 보관 완료/);
  assert.equal(calls(srv, 'POST', /^\/me\/recovery-code$/).length, 1);
  a.click('#panel [data-act=recAsk]');
  a.click('#panel [data-act=recIssue]');
  await settle();
  assert.notEqual(shownCode(a), first);
  assert.equal(srv.recovery[first], undefined);
  fin(a);
});

test('코드 보관: 파일로 저장하면 이름에 코드가 없는 텍스트 파일에 주소·닉네임·코드가 담긴다', async () => {
  const srv = fakeServer();
  const a = await guestDevice(srv, '나무');
  const code = await issueRecovery(a);
  let blob = null, name = '';
  a.w.URL.createObjectURL = (b) => ((blob = b), 'blob:rec');
  a.w.URL.revokeObjectURL = () => {};
  a.w.HTMLAnchorElement.prototype.click = function () { name = this.download; };
  a.click('#panel [data-act=recSave]');
  assert.equal(name, '독서마을-복구코드.txt');
  const body = await new Promise((ok) => {
    const f = new a.w.FileReader(); // jsdom의 Blob에는 text()가 없다
    f.onload = () => ok(f.result);
    f.readAsText(blob);
  });
  assert.match(body, /닉네임: 나무/);
  assert.ok(body.includes(code.match(/.{1,4}/g).join('-')));
  assert.ok(!name.includes(code));
  fin(a);
});

// ---- 책장 백업 (결정 #106): 내려받기와 빈 책장에 가져오기 ----
const signedIn = async (srv, label, nick) => {
  const a = load({ api: srv, local: { [TOKEN]: srv.seed(label, nick) } });
  await settle();
  await settle();
  return a;
};
const openBackup = (a) => {
  a.click('#accountBtn');
  a.click('#panel [data-act=acctBackup]');
};
// 다운로드 링크를 가로채 파일 이름과 내용을 돌려준다
const catchDownload = (a) => {
  const got = {};
  a.w.URL.createObjectURL = (b) => ((got.blob = b), 'blob:bk');
  a.w.URL.revokeObjectURL = () => {};
  a.w.HTMLAnchorElement.prototype.click = function () { got.name = this.download; };
  got.text = () => new Promise((ok) => { const f = new a.w.FileReader(); f.onload = () => ok(f.result); f.readAsText(got.blob); });
  return got;
};
const pickFile = async (a, text) => {
  a.w.__bk = new a.w.File([text], 'backup.json', { type: 'application/json' });
  a.ev('pickBackup(window.__bk)');
  await settle();
  await settle();
};

test('책장 백업: 내려받으면 한국 날짜 이름의 JSON에 내 책이 담기고, 켜 둔 스탠드가 있으면 먼저 끄라고 한다', async () => {
  const srv = fakeServer();
  const a = await signedIn(srv, 'alice', '나무');
  await a.ev("API.post('/books', { title: '토지', totalPages: 100 })");
  const got = catchDownload(a);
  openBackup(a);
  assert.match(a.doc.getElementById('panel').textContent, /복구 코드도 이 파일에 들어가지 않아요/);

  a.ev("S.session = { id: 1 }");
  a.click('#panel [data-act=bkDown]');
  assert.match(a.doc.getElementById('acctErr').textContent, /스탠드를 끄고/);
  assert.equal(calls(srv, 'GET', /^\/me\/backup$/).length, 0);

  a.ev('S.session = null');
  a.click('#panel [data-act=bkDown]');
  await settle();
  assert.match(got.name, /^독서마을_책장_\d{4}-\d{2}-\d{2}\.json$/);
  const file = JSON.parse(await got.text());
  assert.equal(file.format, 'reading-room-backup');
  assert.deepEqual(file.books.map((b) => b.title), ['토지']);
  fin(a);
});

test('책장 백업: 빈 책장에서 파일을 고르면 미리보기를 보이고, 복원하면 책이 불러와진다', async () => {
  const srv = fakeServer();
  const a = await signedIn(srv, 'alice', '나무');
  await a.ev("API.post('/books', { title: '토지', totalPages: 100 })");
  const text = JSON.stringify(await a.ev("API.get('/me/backup')"));
  fin(a);

  const b = await signedIn(srv, 'bob', '바다');
  openBackup(b);
  await pickFile(b, '{깨진');
  assert.match(b.doc.getElementById('acctErr').textContent, /백업 파일을 읽지 못했어요/);
  assert.equal(calls(srv, 'POST', /^\/me\/backup\/preview$/).length, 0);

  await pickFile(b, text);
  assert.match(b.doc.querySelector('#panel .bk-sum').textContent, /책 1권/);
  assert.equal(srv.users.bob.books, undefined, '미리보기는 아무것도 넣지 않는다');
  b.click('#panel [data-act=bkRestore]');
  await settle();
  await settle();
  assert.deepEqual(srv.users.bob.books.map((x) => x.title), ['토지']);
  assert.equal(b.ev('panelOpen'), null);
  assert.equal(b.ev('S.reading && S.reading.title'), '토지');
  fin(b);
});

test('책장 백업: 기록이 있는 책장에는 가져오지 않고 서버의 안내를 보인다', async () => {
  const srv = fakeServer();
  const a = await signedIn(srv, 'alice', '나무');
  await a.ev("API.post('/books', { title: '토지', totalPages: 100 })");
  const text = JSON.stringify(await a.ev("API.get('/me/backup')"));
  openBackup(a);
  await pickFile(a, text);
  assert.equal(a.doc.querySelector('#panel .bk-sum'), null);
  assert.match(a.doc.getElementById('acctErr').textContent, /기록이 있는 책장/);
  assert.equal(calls(srv, 'POST', /^\/me\/backup\/import$/).length, 0);
  fin(a);
});

test('기존 계정으로 로그인: 새 기기(닉네임 정하기 전)는 묻지 않고 바로 그 계정으로 바뀌고 책이 불러와진다', async () => {
  const srv = fakeServer();
  const a = await guestDevice(srv, '나무');
  const keyA = a.w.localStorage.getItem(DEVICE);
  srv.seedBook('guest:' + keyA, { title: '데미안', author: '헤세', totalPages: 200, currentPage: 50 });
  const code = await issueRecovery(a);

  const b = load({ api: srv }); // 새 기기: 먼저 자동으로 빈 게스트 계정을 만든다
  await settle();
  await settle();
  assert.equal(b.ev('panelOpen'), 'nickname');
  assert.match(text(b, 'panel'), /전에 쓰던 계정이 있나요/);
  b.click('#panel [data-act=openFind]');
  assert.equal(b.ev('panelOpen'), 'account');
  assert.ok(b.doc.getElementById('xin'), '바로 입력 화면이에요');
  const typed = ' ' + code.match(/.{1,4}/g).join('-').toLowerCase() + ' ';
  await findAccount(b, typed, false);
  assert.deepEqual(calls(srv, 'POST', /^\/auth\/recovery$/).at(-1).body, { code: typed, deviceKey: b.w.localStorage.getItem(DEVICE) });
  assert.equal(b.state().user.publicId, a.state().user.publicId, '같은 계정이에요');
  assert.equal(b.state().reading.title, '데미안', '그 계정의 책이 불러와져요');
  assert.notEqual(b.ev('panelOpen'), 'account');
  assert.equal(srv.guests[b.w.localStorage.getItem(DEVICE)], srv.guests[keyA], '새 기기 키가 그 계정으로 이어져요');
  assert.match(text(b, 'toast'), /나무님 계정으로 로그인했어요/);
  fin(a);
  fin(b);
});

test('기존 계정으로 로그인: 지금 계정이 있으면 바꾸기 직전에 묻고, 취소·틀린 코드면 지금 계정과 입력이 그대로다. 코드는 여러 번 쓸 수 있다', async () => {
  const srv = fakeServer();
  const a = await guestDevice(srv, '나무');
  const code = await issueRecovery(a);
  const b = await guestDevice(srv, '바람');
  const mine = b.state().user.publicId;
  b.click('#accountBtn');
  b.click('#panel [data-act=acctLogin]');
  b.click('#panel [data-act=findAccount]'); // 비어 있다
  assert.match(text(b, 'acctErr'), /코드를 입력해 주세요/);
  val(b, 'xin', code);
  b.click('#panel [data-act=findAccount]');
  assert.match(text(b, 'panel'), /다른 계정으로 바꿀까요/);
  assert.match(text(b, 'panel'), /복구 코드가 없어서 바꾸면 다시 돌아올 수 없어요/);
  assert.equal(calls(srv, 'POST', /^\/auth\/recovery$/).length, 0, '묻기 전에는 보내지 않아요');
  b.click('#panel [data-act=findCancel]');
  assert.equal(b.doc.getElementById('xin').value, code, '취소하면 입력이 남아요');
  await findAccount(b, 'A'.repeat(26), true); // 없는 코드
  assert.match(text(b, 'acctErr'), /코드를 확인해 주세요/);
  assert.equal(b.doc.getElementById('xin').value, 'A'.repeat(26), '입력은 남아요');
  await findAccount(b, 'ABCD', true); // 모양이 틀림
  assert.match(text(b, 'acctErr'), /복구 코드는 영문·숫자 26자리예요/);
  assert.equal(b.state().user.publicId, mine, '실패하면 지금 계정 그대로예요');
  await findAccount(b, code, true);
  assert.equal(b.state().user.publicId, a.state().user.publicId);
  const c = load({ api: srv });
  await settle();
  await settle();
  c.click('#panel [data-act=openFind]');
  await findAccount(c, code, false); // 같은 코드를 다시
  assert.equal(c.state().user.publicId, a.state().user.publicId);
  fin(a);
  fin(b);
  fin(c);
});

test('기존 계정으로 로그인: 처음 닉네임을 정하는 중이면 닫을 수 없고, [닉네임 정하기로]로 돌아올 수 있다', async () => {
  const srv = fakeServer();
  const b = load({ api: srv });
  await settle();
  await settle();
  b.click('#panel [data-act=openFind]');
  assert.equal(b.ev('panelOpen'), 'account');
  b.ev('closePanel()'); // 바깥 클릭·Esc와 같은 닫기 시도
  assert.equal(b.ev('panelOpen'), 'account', '새 계정이 닉네임을 정하기 전에는 닫을 수 없어요');
  b.click('#panel [data-act=openNickname]');
  assert.equal(b.ev('panelOpen'), 'nickname');
  assert.equal(b.ev('ACCT.locked'), true);
  fin(b);
});

// ---- 창 모양 (구조): 창 맨 아래 고정 버튼 줄(.foot)은 창의 마지막 요소로 한 번만, 카드 안에는 넣지 않는다 ----
test('계정 창의 모양: 버튼 줄(.foot)은 마지막에 하나뿐이고 카드 안에 있지 않다 (내 계정·닉네임·로그인·시작 실패)', async () => {
  const srv = fakeServer();
  const token = srv.seed('alice', '나무');
  const a = load({ dev: true, api: srv, local: { [TOKEN]: token } });
  await settle();
  await settle();
  const states = {
    '닉네임 바꾸기': "ACCT.locked = false; ACCT.nick = '나무'; openAccount('nickname')",
    '처음 닉네임(잠김)': "ACCT.locked = true; ACCT.nick = ''; openAccount('nickname')",
    '내 계정': "ACCT.locked = false; ACCT.view = null; openAccount('account')",
    '코드 보관(막 만듦)': "ACCT.locked = false; ACCT.view = 'save'; ACCT.rec = { code: 'FERYU6BXKQ2MZP7WT3HJ8NVC4D', createdAt: '2026-11-28T03:00:00Z' }; openAccount('account', '코드를 확인해 주세요')",
    '코드 보관(새 코드 물음)': "ACCT.locked = false; ACCT.view = 'save'; ACCT.rec = null; ACCT.recAsk = true; S.user.recoveryCodeAt = '2026-11-28T03:00:00Z'; openAccount('account')",
    '기존 계정 로그인': "ACCT.locked = false; ACCT.view = 'login'; ACCT.confirm = false; openAccount('account', '코드를 확인해 주세요')",
    '계정 바꾸기 확인': "ACCT.locked = false; ACCT.view = 'login'; ACCT.confirm = true; openAccount('account')",
    '책장 백업': "ACCT.locked = false; ACCT.view = 'backup'; ACCT.bk = null; openAccount('account', '켜 둔 스탠드는 담기지 않아요')",
    '책장 백업 미리보기': "ACCT.locked = false; ACCT.view = 'backup'; ACCT.bk = { data: {}, sum: { exportedAt: '2026-11-27T03:00:00Z', books: 3, notes: 2, records: 5, campStays: 1, monthlyGoals: 2, excluded: ['공유방 대화 스냅샷'] } }; openAccount('account')",
    '기존 계정 로그인(잠김)': "ACCT.locked = true; ACCT.view = 'login'; ACCT.confirm = false; ACCT.rec = null; openAccount('account')",
    '개발용 로그인': "ACCT.locked = false; openAccount('login', '로그인이 만료됐어요')",
    '시작 실패': "ACCT.locked = false; openAccount('guestFail', '서버에 연결할 수 없어요')",
  };
  for (const [name, code] of Object.entries(states)) {
    a.ev('panelOpen = null; ACCT.locked = false');
    a.ev(code);
    const panel = a.doc.getElementById('panel');
    const foots = [...panel.querySelectorAll('.foot')];
    assert.ok(foots.length <= 1, name + ': .foot이 둘 이상이에요');
    if (foots.length) assert.equal(panel.lastElementChild, foots[0], name + ': .foot이 마지막 요소가 아니에요');
    assert.equal(panel.querySelectorAll('.card .foot').length, 0, name + ': 카드 안에 .foot이 있어요');
  }
  fin(a);
});

// ---- 릴리스 전 피드백 다듬기: 메모 카드·문구·집 이름·이웃집 머리말·쪽수 칸 ----
test('메모 카드: 빈 쪽수·날짜 뒤에 가운뎃점이 남지 않고, 삭제는 오른쪽 위 휴지통 아이콘이다', () => {
  const a = load();
  a.ev(`S.reading={id:7,title:'책',author:'저자',page:3,notes:[{type:'MEMO',content:'첫 메모'},{type:'QUOTE',content:'문장',page:45}]};openF('sofa')`);
  const metas = [...a.doc.querySelectorAll('#panel .note .meta span')].map((e) => e.textContent);
  assert.deepEqual(metas.sort(), ['메모', '인용구 · 45쪽']);
  const del = a.doc.querySelector('#panel .note > [data-act=delNote]');
  assert.ok(del, '삭제 버튼은 카드 바로 아래 자식(오른쪽 위 고정)이에요');
  assert.equal(del.getAttribute('aria-label'), '메모 삭제');
  assert.ok(del.querySelector('svg'), '글자 대신 휴지통 아이콘');
  assert.equal(del.textContent.trim(), '');
  fin(a);
});

test('집 이름: 닉네임이 "집"으로 끝나면 "의 집"을 또 붙이지 않는다', () => {
  const a = load();
  assert.equal(a.ev(`houseName('햄이짱의집')`), '햄이짱의집');
  assert.equal(a.ev(`houseName('우리집')`), '우리집');
  assert.equal(a.ev(`houseName('밥')`), '밥의 집');
  fin(a);
});

test('이웃집 머리말: 아래 줄이 집 주인이 아니라 내 기록임을 밝힌다', () => {
  const a = load();
  assert.doesNotMatch(text(a, 'hdrStats'), /내 기록/, '내 방에서는 그대로');
  a.ev(`ROOM_L=L;VIEW='village';openV('neighbor:neighbor-0');render()`);
  assert.equal(a.ev('VIEW'), 'neighbor');
  assert.match(text(a, 'hdrStats'), /^내 기록 · /);
  fin(a);
});

test('모닥불 나가기 안내: 방은 계속 열려 있고 다시 들어올 수 있다고 말한다', () => {
  const a = load();
  const room = a.state().news.find((n) => n.kind === 'OPEN' || n.kind === 'LIVE') || a.state().news[0];
  a.ev(`VIEW='village';openV('room:${room.id}')`);
  if (a.doc.querySelector('#panel [data-act=rcAgree]')) a.click('#panel [data-act=rcAgree]');
  assert.equal(a.ev('VIEW'), 'shared');
  a.click('#campExit');
  assert.match(text(a, 'campModalPanel'), /방은 계속 열려 있고 다시 들어올 수 있어요/);
  assert.doesNotMatch(text(a, 'campModalPanel'), /방에서 나가는 건 아니고/);
  fin(a);
});

test('소파 쪽수 칸: 현재 쪽과 전체 쪽수 칸에 각각 이름이 보인다', () => {
  const a = load();
  a.ev(`S.reading={id:7,title:'책',author:'저자',page:20,totalPages:640,progress:3,notes:[]};openF('sofa')`);
  const row = a.doc.getElementById('tp').parentElement.textContent;
  assert.match(row, /현재/);
  assert.match(row, /전체/);
  assert.equal(a.doc.getElementById('pg').getAttribute('aria-label'), '현재 쪽');
  assert.equal(a.doc.getElementById('tp').getAttribute('aria-label'), '전체 쪽수');
  fin(a);
});

// ---- 광클: 같은 동작을 빨리 여러 번 눌러도 한 번만 한다 ----
test('광클 · 마을 들어가기: 페이드 중에 또 불려도 한 번만 들어가고, 돌아온 방은 방 배치 그대로다', async () => {
  const a = load();
  a.ev(`S.onboard=0; enterVillage(); enterVillage(); enterVillage();`);
  await sleep(350);
  assert.equal(a.ev('VIEW'), 'village');
  assert.equal(a.ev('ROOM_L === VIL'), false, '방 배치를 마을 배치로 덮어쓰면 안 돼요');
  a.ev(`leaveVillage(); leaveVillage();`);
  await sleep(350);
  assert.equal(a.ev('VIEW'), 'room');
  assert.equal(a.ev('L === VIL'), false, '방에 돌아왔는데 마을 배치면 안 돼요');
  a.ev(`enterVillage()`);
  await sleep(350);
  assert.equal(a.ev('VIEW'), 'village', '잠금이 풀려 다시 들어갈 수 있어요');
  fin(a);
});

test('광클 · 서버 모드 문: 집 명단을 받는 동안 여러 번 불려도 마을에 한 번만 들어간다', async () => {
  const { a } = await nbApp();
  a.ev(`window.__in = 0; enterVillage(() => __in++); enterVillage(() => __in++); enterVillage(() => __in++);`);
  await sleep(450);
  assert.equal(a.ev('VIEW'), 'village');
  assert.equal(a.ev('__in'), 1);
  assert.equal(a.ev('ROOM_L === VIL'), false);
  fin(a);
});

test('광클 · 메모 삭제: 휴지통을 두 번 눌러도 서버에 한 번만 지우고 다른 메모는 남는다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s, { currentPage: 10 }));
  sofa(a);
  for (const t of ['첫 메모', '둘째 메모']) {
    a.ev(`panelView.draft=${JSON.stringify(t)}`);
    a.click('#panel [data-act=addNote]');
    await settle();
  }
  const btn = a.doc.querySelector('#panel [data-act=delNote]');
  btn.click();
  btn.click();
  await settle();
  await settle();
  assert.equal(calls(srv, 'DELETE', /\/notes\/\d+$/).length, 1);
  assert.equal(a.state().reading.notes.length, 1);
  assert.equal(srv.users.alice.books[0].notes.length, 1);
  fin(a);
});

test('광클 · 책 꽂기와 추천 확인: 두 번 눌러도 서버에 한 번만 보낸다', async () => {
  const { srv, a } = await nbApp((s) => s.seedRecommendation('carol', 'alice', '모모'));
  a.ev(`openF('shelf')`);
  const ok = a.doc.querySelector('#panel [data-act=giftRead][data-house=me]');
  ok.click();
  ok.click();
  await settle();
  assert.equal(calls(srv, 'POST', /\/me\/recommendation\/confirm$/).length, 1);
  assert.deepEqual(a.errors, []);
  await toVillage(a);
  await visit(a, houseOf(a, '밥'));
  a.ev(`openNeighbor('shelf')`);
  const put = a.doc.querySelector('#panel [data-act=giftPut][data-key=reading]');
  put.click();
  put.click();
  await settle();
  assert.equal(calls(srv, 'POST', /\/neighbors\/[^/]+\/recommendation$/).length, 1);
  fin(a);
});

test('누구나 모닥불의 방 정보에는 초대 링크·코드가 없고, 초대 방에는 그대로 있다 (결정 #119)', () => {
  const a = load();
  const html = (vis) => a.ev(`rcInfoHtml({...S.news.find((n) => n.kind === 'OPEN'), vis: '${vis}', inviteCode: 'ABCD2345'})`);
  const pub = html('public');
  assert.match(pub, /누구나 \(초대 코드 없이\)/);
  assert.doesNotMatch(pub, /초대 링크|초대 코드 <b|코드 복사|data-act="copyLink"/);
  const inv = html('invite');
  assert.match(inv, /초대 링크/);
  assert.match(inv, /ABCD2345/);
  fin(a);
});

// 체험판의 테스트 도구는 화면 시계·가짜 상태만 바꾼다. 실서버(서버 연결 모드)에는 하나도 보이면 안 된다
test('테스트 도구: 스탠드·개방 시각·모닥불 방 정보·데모 초기화는 체험판에만 있고 서버 연결 모드에는 없다', async () => {
  const tools = (a) => {
    const r = {};
    a.ev(`S.onboard=0; if(!S.reading) S.reading={id:7,title:'책',author:'저자',notes:[],page:0}; openF('lamp')`);
    if (!a.ev('S.session')) a.click('#panel [data-act=startTimer]'); // 켜져 있어야 시간 앞당기기가 보인다
    r.lamp = !!a.doc.querySelector('#panel [data-act=ff]');
    a.ev(`closePanel(); openF('window')`);
    r.openNow = !!a.doc.querySelector('#panel [data-act=openNow]');
    const open = a.ev(`(S.news.find((n) => n.kind === 'OPEN' && (n.mine || n.agreed)) || {}).id`);
    r.camp = /테스트 도구/.test(a.ev(`rcInfoHtml(S.news.find((n) => n.id === '${open}'))`));
    r.reset = a.doc.getElementById('resetBtn').style.display !== 'none';
    a.ev('closePanel()');
    return r;
  };
  const proto = load();
  proto.ev(`S.news.push({id:'soon1',kind:'SOON',title:'예정',book:'책',opensAt:Date.now()+36e5,max:4,messages:[]});
    const o=S.news.find((n)=>n.kind==='OPEN'); o.mine=true; o.agreed=true;`);
  assert.deepEqual(tools(proto), { lamp: true, openNow: true, camp: true, reset: true }, '체험판에는 네 곳 모두 있어요');
  fin(proto);

  const { a } = await roomApp((s) => {
    readingSeed(s);
    s.seedSession('alice', { startedAt: s.now() - 10 * MIN });
    s.seedRoom('alice', { title: '열린 내 방' });
    s.seedRoom('alice', { title: '예정 방', openAt: Date.now() + 5 * HR });
  });
  assert.ok(a.ev(`S.session && S.news.some((n) => n.kind === 'OPEN' && n.mine) && S.news.some((n) => n.kind === 'SOON')`), '서버에도 같은 조건(켜진 스탠드·열린 내 방·예정 방)이 있어요');
  assert.deepEqual(tools(a), { lamp: false, openNow: false, camp: false, reset: false }, '실서버에는 하나도 없어요');
  fin(a);
});

test('모닥불 나가기 확인은 대화창이 아니라 가운데 모달로 뜬다: [계속 있기]는 닫고, [마을로 나가기]는 마을로 (결정 #120)', () => {
  const a = load();
  const room = a.state().news.find((n) => n.kind === 'OPEN');
  a.ev(`VIEW='village';openV('room:${room.id}')`);
  if (a.doc.querySelector('#panel [data-act=rcAgree]')) a.click('#panel [data-act=rcAgree]');
  assert.equal(a.ev('VIEW'), 'shared');
  const modal = a.doc.getElementById('campModal');
  a.click('#campExit');
  assert.ok(modal.classList.contains('open'), '가운데 모달이 열려요');
  assert.match(text(a, 'campModalPanel'), /모닥불에서 나갈까요\?/);
  assert.doesNotMatch(text(a, 'panel'), /모닥불에서 나갈까요/, '대화창에는 확인이 없어요');
  assert.ok(a.doc.querySelector('#campModalPanel [data-act=campStay]') && a.doc.querySelector('#campModalPanel [data-act=campLeave]'));
  a.click('#campModalPanel [data-act=campStay]');
  assert.equal(modal.classList.contains('open'), false, '[계속 있기]는 모달만 닫아요');
  assert.equal(a.ev('VIEW'), 'shared');
  a.doc.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.match(text(a, 'campModalPanel'), /모닥불에서 나갈까요\?/, 'Esc로도 같은 모달이 떠요');
  a.doc.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(modal.classList.contains('open'), false, 'Esc를 한 번 더 누르면 모달만 닫혀요');
  a.click('#campExit');
  a.click('#campModalPanel [data-act=campLeave]');
  assert.equal(a.ev('VIEW'), 'village');
  assert.equal(modal.classList.contains('open'), false);
  fin(a);
});

// ---- 받은 추천 책을 "나중에 읽을 책"에 담는다 (결정 #121) ----
test('서버 받은 추천: [나중에 읽을 책에 담기]는 내 책에 LATER로 담은 뒤 확인하고, [확인만]은 담지 않는다', async () => {
  const { srv, a } = await nbApp((s) => s.seedRecommendation('carol', 'alice', '모모'));
  a.ev(`openF('shelf')`);
  assert.ok(a.doc.querySelector('#panel [data-act=giftLater][aria-label="나중에 읽을 책에 담기"]'));
  const later = a.doc.querySelector('#panel [data-act=giftLater]');
  later.click();
  later.click(); // 광클해도 한 번만
  await settle();
  await settle();
  const add = calls(srv, 'POST', /^\/books$/);
  assert.equal(add.length, 1);
  assert.deepEqual([add[0].body.status, add[0].body.title, add[0].body.isbn], ['LATER', '모모', '9788937462788']);
  assert.equal(calls(srv, 'POST', /\/me\/recommendation\/confirm$/).length, 1, '담은 뒤 확인까지 해요');
  assert.ok(a.state().later.some((b) => b.title === '모모'), '나중에 읽을 책에 들어가요');
  assert.equal(a.ev('S.recommendations.me === undefined'), true);
  assert.ok(srv.users.alice.books.some((b) => b.title === '모모' && b.status === 'LATER'), '서버에도 담겨요');
  fin(a);

  const r2 = await nbApp((s) => s.seedRecommendation('carol', 'alice', '모모'));
  r2.a.ev(`openF('shelf')`);
  r2.a.click('#panel [data-act=giftRead][data-house=me]');
  await settle();
  assert.equal(calls(r2.srv, 'POST', /^\/books$/).length, 0, '[확인만]은 담지 않아요');
  assert.equal(calls(r2.srv, 'POST', /\/me\/recommendation\/confirm$/).length, 1);
  assert.equal(r2.a.state().later.some((b) => b.title === '모모'), false);
  fin(r2.a);
});

test('받은 추천: 이미 내 책에 있는 책이면 [확인만] 있고, 체험판에서도 나중에 읽을 책에 담긴다', () => {
  const a = load();
  a.ev(`S.recommendations.me = { from: '이웃', book: { title: '모모', author: '엔데', cover: '', isbn: '' }, at: Date.now() }; openF('shelf')`);
  a.click('#panel [data-act=giftLater]');
  assert.ok(a.state().later.some((b) => b.title === '모모'));
  assert.equal(a.ev('S.recommendations.me === undefined'), true);
  a.ev(`S.recommendations.me = { from: '이웃', book: { title: '모모', author: '엔데', cover: '', isbn: '' }, at: Date.now() }; renderPanel()`);
  assert.equal(a.doc.querySelector('#panel [data-act=giftLater]'), null, '이미 담긴 책이면 담기 버튼이 없어요');
  assert.match(text(a, 'panel'), /이미 내 책에 있어요/);
  assert.ok(a.doc.querySelector('#panel [data-act=giftRead][data-house=me]'));
  fin(a);
});

test('받은 추천 카드: 버튼이 책과 같은 줄 오른쪽에 짧은 이름으로 있고, 원래 이름은 aria-label에 둔다 (결정 #121·#123)', () => {
  const a = load();
  a.ev(`S.recommendations.me = { from: '이웃', book: { title: '모모', author: '엔데', cover: '', isbn: '' }, at: Date.now() }; openF('shelf')`);
  const later = a.doc.querySelector('#panel [data-act=giftLater]'),
    read = a.doc.querySelector('#panel [data-act=giftRead][data-house=me]');
  for (const b of [later, read]) {
    const row = b.closest('.gift-row');
    assert.ok(row && row.textContent.includes('모모'), '책과 같은 줄');
  }
  assert.deepEqual([later.textContent.trim(), later.getAttribute('aria-label')], ['담기', '나중에 읽을 책에 담기']);
  assert.deepEqual([read.textContent.trim(), read.getAttribute('aria-label')], ['확인', '담지 않고 확인만']);
  fin(a);
});

test('나중에 읽을 책 상세: [읽기] 버튼이 책 줄 오른쪽에 함께 있고, 저자가 없어도 앞에 "·"가 남지 않는다 (결정 #122)', () => {
  const a = load();
  a.ev(`S.reading=null; S.later=[{id:41,title:'작별하지 않는다',totalPages:300,author:'',cover:'',isbn:'',addedAt:'2026.12.1',notes:[],rooms:[]}]; openF('shelf'); panelView={list:'later',book:41}; renderPanel()`);
  const btn = a.doc.querySelector('#panel [data-act=laterToSofa]');
  assert.ok(btn);
  assert.equal(btn.textContent.trim(), '읽기');
  assert.ok(btn.closest('.row') && btn.closest('.row').textContent.includes('작별하지 않는다'), '책 제목과 같은 줄에 있어요');
  assert.doesNotMatch(text(a, 'panel'), /소파에 올리기/);
  const sub = a.doc.querySelector('#panel .row .muted').textContent;
  assert.equal(sub, '나중에 읽을 책');
  btn.click();
  assert.equal(a.state().reading.title, '작별하지 않는다', '누르면 소파에 올라가요');
  fin(a);
});

test('나중에 읽을 책 상세: 가져온 공유방 기록이 없으면 [공유방 0] 탭을 숨기고, 있으면 [공유방 N]을 보인다 (결정 #122)', () => {
  const a = load();
  const open = (rooms) => {
    a.ev(`S.later=[{id:42,title:'모모',author:'엔데',cover:'',isbn:'',addedAt:'2026.12.1',notes:[],rooms:${JSON.stringify(rooms)}}]; openF('shelf'); panelView={list:'later',book:42}; renderPanel()`);
    return text(a, 'panel');
  };
  const none = open([]);
  assert.doesNotMatch(none, /공유방 0|익명으로 보관/);
  assert.equal(a.doc.querySelector('#panel .tabs'), null, '탭 줄이 없어요');
  const some = open([{ title: '모모 같이 읽기', period: '11.01 ~ 11.08', messages: [{ who: '참여자 A', text: '좋았어요' }] }]);
  assert.match(some, /공유방 1/);
  assert.match(some, /좋았어요/);
  fin(a);
});

// ---- 카드 버튼은 내용과 한 줄에 (결정 #123) ----
test('창문·마을 게시판의 방 카드: 버튼이 제목·설명과 같은 줄 오른쪽에 있다 (결정 #123)', () => {
  const a = load();
  const sameRow = (sel) =>
    [...a.doc.querySelectorAll(sel)].map((btn) => {
      const card = btn.closest('.card');
      const row = btn.closest('.card > .row');
      return !!row && row.parentElement === card && row.querySelector('.grow .muted') !== null;
    });
  a.ev(`openF('window')`);
  const w = sameRow('#panel .card [data-act=goVillage], #panel .card [data-act=import]');
  assert.ok(w.length >= 2 && w.every(Boolean), '창문 카드의 버튼이 내용과 같은 줄');
  a.ev(`closePanel(); ROOM_L=L; VIEW='village'; openV('board')`);
  const b = sameRow('#panel .card [data-act=enterRoom], #panel .card [data-act=import]');
  assert.ok(b.length >= 2 && b.every(Boolean), '게시판 카드의 버튼이 내용과 같은 줄');
  fin(a);
});

test('책장: "포기한 책"을 "하차한 책"으로 부른다 (결정 #123)', () => {
  const a = load();
  a.ev(`S.dropped=[{id:51,title:'모모',author:'엔데',cover:'',isbn:'',notes:[],rooms:[],finishedAt:'2026.11.20'}]; openF('shelf')`);
  assert.match(text(a, 'panel'), /하차 1/);
  assert.doesNotMatch(text(a, 'panel'), /포기한 책/);
  a.ev(`panelView={list:'drop', drop:true, book:51}; renderPanel()`);
  assert.match(a.doc.querySelector('#panel .row .muted').textContent, /엔데 · 하차/);
  fin(a);
});

// ---- 누구나 방에 게시판에서 들어간 뒤 대화창이 닫혀 갇히던 문제 (운영 시험에서 발견) ----
test('누구나 모닥불: 게시판에서 동의하고 들어가면 대화창이 열려 있고, [← 마을로]로 나갈 수 있다', async () => {
  const { a } = await roomApp((s) => {
    s.seedRoom('bob', { title: '누구나 오세요', code: 'OPEN2345', vis: 'PUBLIC' });
  });
  await toVillage(a);
  const pub = newsOf(a).find((x) => x.title === '누구나 오세요');
  assert.doesNotMatch(a.ev(`roomCard(S.news.find((n) => n.id === '${pub.id}'))`), /class="muted" style="margin-top:4px"> · /, '설명이 "·"로 시작하지 않는다');
  a.ev(`openV('room:${pub.id}')`);
  a.click('#panel [data-act=rcAgree]');
  await settle();
  await settle();
  assert.equal(a.ev('VIEW'), 'shared');
  assert.ok(a.ev('panelOpen'), '대화창이 열려 있어요');
  assert.ok(a.doc.getElementById('rc'), '글 입력칸이 있어요');
  a.click('#campExit');
  assert.ok(a.doc.getElementById('campModal').classList.contains('open'), '나가기 확인이 떠요');
  a.click('#campModalPanel [data-act=campLeave]');
  assert.equal(a.ev('VIEW'), 'village', '마을로 나가요');
  fin(a);
});

// ---- 모닥불 참여자 실시간 반영: 내가 들어간 뒤 합류한 사람의 캐릭터·인원이 새로고침 없이 바로 보인다 ----
test('모닥불에 있는 동안 새 참여자가 들어오면 서버 알림에 인원·명단이 바뀌고, 처음 보는 사람이 말하면 그 자리에서 명단을 다시 받는다', async () => {
  let room;
  const { srv, a } = await roomApp((s) => {
    room = s.seedRoom('alice', { kind: 'OWN', title: '실시간 방', vis: 'PUBLIC' });
    room.parts[0].agreed = Date.now();
  });
  await toVillage(a);
  const id = a.ev(`S.news.find((x) => x.title === '실시간 방').id`);
  a.ev(`openV('room:${id}')`);
  await settle();
  await settle();
  assert.equal(a.ev('VIEW'), 'shared');
  const people = () => a.ev(`S.news.find((x) => x.id === '${id}').people`);
  assert.equal(people(), 1);
  // 말없이 들어온 사람: 다음 확인 한 번에 반영 (전에는 확인 3번에 1번)
  room.parts.push({ uid: srv.users.bob.id, agreed: Date.now(), left: false });
  srv.roomEvent(room, 'people');
  await settle();
  await settle();
  assert.equal(people(), 2, '서버 알림 한 번으로 인원이 바뀌어요');
  assert.equal(a.doc.getElementById('rcPeople').textContent, '2');
  // 들어오자마자 말한 사람: 글과 함께 명단도 바로
  srv.seed('carol', '다람');
  room.parts.push({ uid: srv.users.carol.id, agreed: Date.now(), left: false });
  srv.sayRoom(room, 'carol', '안녕하세요'); // 명단 알림 없이 글 알림만: "처음 보는 사람의 글"로 다시 받는지 본다
  await settle();
  await settle();
  assert.match(a.doc.getElementById('rcLog').textContent, /안녕하세요/);
  assert.equal(people(), 3, '처음 보는 사람이 말하면 명단을 바로 다시 받아요');
  assert.ok(a.ev(`S.news.find((x) => x.id === '${id}').members.includes('다람')`));
  fin(a);
});

test('소파: [포기]를 책장과 같은 [하차]로 부른다 (결정 #124)', () => {
  const a = load();
  a.ev(`S.reading={id:7,title:'책',author:'저자',page:3,notes:[]}; openF('sofa')`);
  assert.equal(a.doc.querySelector('#panel [data-act=drop]').textContent.trim(), '하차');
  a.click('#panel [data-act=drop]');
  assert.match(text(a, 'panel'), /하차할까요\?/);
  assert.equal(a.doc.querySelector('#panel [data-act=doDrop]').textContent.trim(), '하차');
  assert.doesNotMatch(text(a, 'panel'), /포기/);
  fin(a);
});

// ---- 스탠드 "최근 기록"은 서버에서 받는다 (결정 #125) ----
test('서버 스탠드: 새로고침 뒤에도 최근 기록을 서버에서 받아 "이 책 누적"과 맞게 보인다', async () => {
  const { srv, a } = await bookApp((s) => {
    readingSeed(s);
    const t = s.now() - 2 * 86400000;
    s.seedSession('alice', { status: 'DONE', source: 'TIMER', startedAt: t, endedAt: t + 25 * MIN, endedBy: 'USER' });
  });
  assert.equal(a.state().sessions.length, 0, '화면에는 끝낸 기록이 없다(새로고침한 상태)');
  lamp(a);
  await settle();
  await settle();
  const t = text(a, 'panel');
  assert.equal(calls(srv, 'GET', /^\/sessions\?bookId=\d+&limit=5$/).length, 1);
  assert.doesNotMatch(t, /아직 기록이 없어요/);
  assert.match(t, /최근 기록[\s\S]*25분/);
  fin(a);
});

// ---- 서버 푸시 받기: 서비스 워커·구독 (결정 #126). jsdom에는 서비스 워커가 없어 페이지 안에 가짜를 심는다 ----
const pushStubs = (a, { perm = 'granted', current = null } = {}) => {
  const st = { registered: [], subscribed: [], unsub: 0, listeners: [], cur: current };
  const mkSub = () => ({
    endpoint: 'https://push.example/dev1',
    toJSON: () => ({ endpoint: 'https://push.example/dev1', expirationTime: null, keys: { p256dh: 'P256', auth: 'AUTH' } }),
    unsubscribe: async () => ((st.unsub += 1), (st.cur = null), true),
  });
  const pm = {
    getSubscription: async () => st.cur,
    subscribe: async (o) => (st.subscribed.push(o), (st.cur = mkSub())),
  };
  Object.defineProperty(a.w.navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: async (p) => (st.registered.push(p), { pushManager: pm }),
      ready: Promise.resolve({ pushManager: pm }),
      getRegistration: async () => ({ pushManager: pm }),
      addEventListener: (t, f) => st.listeners.push([t, f]),
    },
  });
  a.w.PushManager = function () {};
  a.w.Notification = { permission: perm, requestPermission: async () => perm };
  if (current) st.cur = mkSub();
  return st;
};

test('서버 푸시: 알림을 허용했으면 서비스 워커를 등록하고 구독을 서버에 올린다. 다시 불러도 구독은 한 번만 만든다', async () => {
  const { srv, a } = await bookApp();
  const st = pushStubs(a);
  await a.ev('ensurePush()');
  assert.deepEqual(st.registered, ['/sw.js']);
  assert.equal(calls(srv, 'GET', /^\/me\/push-key$/).length, 1);
  assert.equal(st.subscribed.length, 1);
  assert.equal(st.subscribed[0].userVisibleOnly, true);
  assert.ok(st.subscribed[0].applicationServerKey.length > 0, '서버가 준 공개키로 구독한다');
  assert.deepEqual(srv.subs, [{ endpoint: 'https://push.example/dev1', expirationTime: null, keys: { p256dh: 'P256', auth: 'AUTH' } }]);
  await a.ev('ensurePush()'); // 다음 접속: 이미 있는 구독은 그대로 두고 서버에 다시 알린다(다른 계정으로 바뀐 기기도 이 계정으로 옮겨 온다)
  assert.equal(st.subscribed.length, 1);
  assert.equal(srv.subs.length, 2);
  fin(a);
});

test('서버 푸시: 알림을 아직 허용하지 않았거나 막았으면 아무것도 하지 않는다', async () => {
  for (const perm of ['default', 'denied']) {
    const { srv, a } = await bookApp();
    const st = pushStubs(a, { perm });
    await a.ev('ensurePush()');
    assert.deepEqual(st.registered, [], perm);
    assert.equal(calls(srv, 'GET', /push-key/).length, 0, perm);
    assert.equal(srv.subs.length, 0, perm);
    fin(a);
  }
});

test('서버 푸시: 서버에 키가 없으면(503) 조용히 건너뛰고 화면은 그대로다', async () => {
  const { srv, a } = await bookApp((s) => (s.pushKey = null));
  const st = pushStubs(a);
  await a.ev('ensurePush()');
  assert.equal(st.subscribed.length, 0);
  assert.equal(srv.subs.length, 0);
  assert.equal(a.ev('panelOpen'), null, '오류 창이 뜨지 않는다');
  fin(a);
});

test('서버 푸시: 로그아웃하면 이 기기의 구독을 서버와 브라우저에서 지운다 (다음 사람에게 알림이 가지 않게)', async () => {
  const { srv, a } = await bookApp();
  const st = pushStubs(a);
  await a.ev('ensurePush()');
  a.click('#logoutBtn');
  await settle();
  assert.deepEqual(srv.unsubs, ['https://push.example/dev1']);
  assert.equal(st.unsub, 1);
  assert.equal(calls(srv, 'POST', /^\/auth\/logout$/).length, 1);
  fin(a);
});

test('서버 푸시: 알림을 누르면 그 화면(창문·스탠드 창)이 열린다 — 열려 있는 창은 메시지로, 새로 열린 창은 주소 끝 #open=으로', async () => {
  const { a } = await bookApp();
  const st = pushStubs(a);
  await a.ev('ensurePush()');
  const [type, listener] = st.listeners.find(([t]) => t === 'message');
  assert.equal(type, 'message');
  a.ev('S.onboard=0');
  listener({ data: { type: 'open', screen: 'WINDOW' } });
  assert.equal(a.ev('panelOpen'), 'window');
  a.ev('closePanel()');
  listener({ data: { type: 'open', screen: 'LAMP' } });
  assert.equal(a.ev('panelOpen'), 'lamp');
  a.ev('closePanel()');
  listener({ data: { type: 'other', screen: 'WINDOW' } });
  assert.equal(a.ev('panelOpen'), null, '다른 종류의 메시지는 무시한다');
  a.w.location.hash = '#open=WINDOW';
  a.ev('pushOpenFromHash()');
  assert.equal(a.ev('panelOpen'), 'window');
  assert.equal(a.w.location.hash, '', '한 번 열고 주소에서 지운다');
  fin(a);
});

test('서버 푸시: 개발용 정적 서버와 jar가 같은 규칙으로 sw.js를 내준다 — 루트에 있고 푸시·알림 클릭을 처리한다', () => {
  const sw = require('fs').readFileSync(require('path').join(__dirname, '..', 'frontend', 'sw.js'), 'utf8');
  assert.match(sw, /addEventListener\('push'/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /showNotification/);
  assert.match(sw, /openWindow\('\/#open='/);
  const gradle = require('fs').readFileSync(require('path').join(__dirname, '..', 'backend', 'build.gradle'), 'utf8');
  assert.match(gradle, /include 'index.html'[^\n]*'sw\.js'/, 'jar에 sw.js가 들어간다');
});

// ---- 스탠드 알림은 판단을 하나로: 서버 푸시 구독이 올라간 기기는 서버 푸시만 쓴다 (결정 #127) ----
test('스탠드 알림: 서버 푸시 구독이 올라간 기기는 화면이 60분 확인 알림을 따로 띄우지 않고, 구독이 없거나 해제하면 다시 띄운다', async () => {
  const { a } = await bookApp();
  pushStubs(a);
  const made = [];
  const N = function (t) { made.push(t); this.close = () => {}; };
  N.permission = 'granted';
  N.requestPermission = async () => 'granted';
  a.w.Notification = N;
  const due = () => {
    a.ev(`S.session={status:'RUNNING',startedAt:Date.now()-70*60000,lastCheckAt:Date.now()-61*60000}`);
    a.ev('fireDue()');
  };
  assert.equal(a.ev('pushActive'), false);
  due();
  assert.deepEqual(made, ['아직 읽고 있어요?'], '구독이 없으면 화면이 알린다');
  await a.ev('ensurePush()');
  assert.equal(a.ev('pushActive'), true);
  due();
  assert.equal(made.length, 1, '구독이 있으면 서버 푸시가 맡는다(화면은 알리지 않는다)');
  a.click('#logoutBtn');
  await settle();
  assert.equal(a.ev('pushActive'), false);
  due();
  assert.equal(made.length, 2, '구독을 지우면 다시 화면이 알린다');
  fin(a);
});

test('스탠드 알림: 서버에 푸시 키가 없어 구독이 안 올라가면 화면이 계속 알린다', async () => {
  const { a } = await bookApp((s) => (s.pushKey = null));
  pushStubs(a);
  const made = [];
  const N = function (t) { made.push(t); this.close = () => {}; };
  N.permission = 'granted';
  a.w.Notification = N;
  await a.ev('ensurePush()');
  assert.equal(a.ev('pushActive'), false);
  a.ev(`S.session={status:'NEEDS_CONFIRM',startedAt:Date.now()-4*3600000,lastCheckAt:Date.now()-4*3600000}`);
  a.ev('fireDue()');
  assert.deepEqual(made, ['확인이 필요해요']);
  fin(a);
});

test('스탠드 창 알림 문구: 서버 푸시 구독이 올라가면 "창을 닫아도 와요", 아니면 "페이지를 열어 둘 때 와요"로 보인다', async () => {
  const { a } = await bookApp(readingSeed);
  pushStubs(a);
  const N = function () { this.close = () => {}; };
  N.permission = 'granted';
  a.w.Notification = N;
  a.ev(`S.onboard=0; S.session={status:'RUNNING',startedAt:Date.now()-5*60000,lastCheckAt:Date.now()-5*60000}; openF('lamp')`);
  assert.equal(a.ev('panelOpen'), 'lamp');
  assert.match(text(a, 'panel'), /이 페이지를 열어 둘 때 와요/, '구독이 없으면 열어 둘 때만 온다고 알린다');
  await a.ev('ensurePush()');
  assert.match(text(a, 'panel'), /창을 닫아도 와요/, '구독이 올라가면 열려 있는 창이 바로 바뀐다');
  assert.doesNotMatch(text(a, 'panel'), /열어 둘 때 와요/);
  a.ev('pushActive=false; renderPanel()');
  assert.match(text(a, 'panel'), /이 페이지를 열어 둘 때 와요/, '구독이 없어지면 다시 원래 문구');
  fin(a);
});

test('가져오기 마감 띠: 불 크기는 보관 기간(3일) 대비 남은 일수에 비례한다 — 막 끝난 방이 가장 크다 (결정 #128)', () => {
  const a = load();
  assert.equal(a.ev('KEEP_DAYS'), 3, '화면의 보관 일수는 서버(BoardService.KEEP)와 같은 3일');
  const font = (days) => a.ev(`rcBand({kind:'CLOSED',done:true,id:'t',deleteAt:Date.now()+${days}*DAY-1000})`).match(/font-size:(\d+)px/)[1];
  assert.equal(font(3), '30', '3일 남음 = 가장 큰 불');
  assert.equal(font(2), '25');
  assert.equal(font(1), '19', '하루 남으면 가장 작은 쪽');
  fin(a);
});

test('60분 확인 배너: 서버 연결 모드에서는 "(알림 예시)" 설명 문구를 붙이지 않고, 프로토타입은 그대로 둔다', async () => {
  const old = Date.now() - 61 * 60000;
  const proto = load();
  proto.ev(`S.session={status:'RUNNING',startedAt:${old},lastCheckAt:${old}}; renderNotice()`);
  assert.match(text(proto, 'notice'), /아직 읽고 있어요\?.*\(알림 예시\)/, '프로토타입은 알림이 실제로 오지 않을 수 있어 설명을 둔다');
  fin(proto);
  const { a } = await bookApp(readingSeed);
  a.ev(`S.session={status:'RUNNING',startedAt:${old},lastCheckAt:${old}}; renderNotice()`);
  assert.match(text(a, 'notice'), /아직 읽고 있어요\?/);
  assert.doesNotMatch(text(a, 'notice'), /알림 예시/, '서버 연결 모드에는 진짜 알림이 있다');
  assert.ok(a.doc.querySelector('#notice [data-n=cont]') && a.doc.querySelector('#notice [data-n=stop]'), '[계속]·[스탠드 끄기] 버튼은 그대로');
  fin(a);
});

// ===== 앱 UI/UX 점검 12건 =====
test('메모 본문의 "42쪽"을 읽어 현재 쪽을 올린다. 쪽 칸이 있으면 칸이 먼저다', () => {
  const a = load();
  a.ev(`S.reading={id:1,title:'사피엔스',author:'a',page:20,totalPages:640,progress:3,notes:[],startedAt:'2026.12.01'}; openF('sofa')`);
  a.ev(`panelView.draft='42쪽까지 읽음. 인지혁명 부분이 인상적'`);
  a.click('#panel [data-act=addNote]');
  assert.equal(a.ev('S.reading.page'), 42);
  assert.equal(a.ev('S.reading.notes[0].page'), 42);
  a.ev(`panelView.draft='메모'`);
  a.doc.getElementById('np').value = '50';
  a.click('#panel [data-act=addNote]');
  assert.equal(a.ev('S.reading.page'), 50);
  fin(a);
});

test('소파 창 기록 찾기: 종류·검색어로 거르고 삭제 번호는 원래 순서를 지킨다', () => {
  const a = load();
  a.ev(`S.reading={id:1,title:'t',author:'a',page:1,totalPages:100,progress:1,startedAt:'2026.12.01',notes:[{type:'MEMO',content:'사과',at:'2026.12.01'},{type:'QUOTE',content:'바나나',at:'2026.12.01'},{type:'MEMO',content:'포도',at:'2026.12.01'}]}; openF('sofa')`);
  a.click('#panel [data-act=nfilter][data-v=QUOTE]');
  assert.match(text(a, 'nlist'), /바나나/);
  assert.doesNotMatch(text(a, 'nlist'), /사과|포도/);
  assert.equal(a.doc.querySelector('#nlist [data-act=delNote]').dataset.i, '1');
  a.click('#panel [data-act=nfilter][data-v=""]');
  a.doc.getElementById('nq').value = '포도';
  a.doc.getElementById('nq').dispatchEvent(new a.w.Event('input', { bubbles: true }));
  assert.doesNotMatch(text(a, 'nlist'), /사과|바나나/);
  fin(a);
});

test('고르기 버튼은 선택 상태를 aria-pressed로도 낸다', () => {
  const a = load();
  a.ev("VIEW='village';openV('fire:new')");
  a.click('#panel [data-act=rkind][data-v=OWN]');
  assert.equal(a.doc.querySelector('#panel [data-act=rkind][data-v=OWN]').getAttribute('aria-pressed'), 'true');
  assert.equal(a.doc.querySelector('#panel [data-act=rkind][data-v=SAME]').getAttribute('aria-pressed'), 'false');
  fin(a);
});

test('예약 모닥불: 시각 칸에 이름표·기본값(10분 뒤)·안내가 있고 10분 안은 막는다', () => {
  const a = load();
  a.ev("VIEW='village';openV('fire:new')");
  a.click('#panel [data-act=rkind][data-v=OWN]');
  a.click('#panel [data-act=rstart][data-v=later]');
  assert.ok(a.doc.querySelector('label[for=rwhen]'));
  assert.ok(a.doc.getElementById('rwhen').value, '기본값이 채워져 있다');
  assert.match(text(a, 'panel'), /10분 뒤부터/);
  a.ev(`panelView.nf.when = localInput(Date.now() + 5 * 60000)`);
  a.click('#panel [data-act=rcreate]');
  assert.match(text(a, 'rerr'), /10분 뒤부터/);
  fin(a);
});

test('지난 방 카드: 호스트·인원이 붙어 같은 제목이어도 구분되고, 마을 게시판은 열린 방이 없으면 안내한다', () => {
  const a = load();
  const sub = a.ev(`roomSub({kind:'CLOSED',deleteAt:Date.now()+2*DAY,owner:'하늘',people:4,mine:false})`);
  assert.match(sub, /하늘 · 4명 · 가져오기 마감 D-/);
  a.ev(`S.news=[{id:'c1',kind:'CLOSED',title:'사피엔스',deleteAt:Date.now()+2*DAY,messages:[],people:2,owner:'x'}]`);
  assert.match(a.ev('boardPanel()'), /지금은 열린 모닥불이 없어요/);
  fin(a);
});

test('거울 잠금 아이템에 읽은 권수 진행도가 보인다', () => {
  const a = load();
  a.ev(`S.finished=S.finished.slice(0,3); openF('mirror')`);
  assert.match(text(a, 'panel'), /비니 · 3\/10권/);
  fin(a);
});

test('내 방: 머리말 버튼으로 열면 오늘의 독서와 바로가기가 보이고, 바로가기로 간다 (결정 #140)', () => {
  const a = load();
  assert.equal(a.doc.getElementById('todayBtn').textContent, '내 방');
  a.click('#todayBtn');
  assert.equal(a.ev('panelOpen'), 'today');
  assert.match(text(a, 'panel'), /내 방[\s\S]*오늘의 독서[\s\S]*바로가기/);
  a.click('#panel [data-act=home][data-f=sofa]');
  assert.equal(a.ev('panelOpen'), 'sofa');
  fin(a);
});

test('읽는 중인 책으로 연 방은 "아직 다 읽지 않은 책"이라고 안내한다', () => {
  const a = load();
  a.ev(`S.reading={id:1,title:'사피엔스',author:'a',page:20,totalPages:640,progress:3,notes:[],startedAt:'2026.12.01'}; S.finished=[]; S.dropped=[]`);
  const n = `{id:'x',rtype:'SAME',book:'사피엔스',title:'사피엔스 같이 읽기'}`;
  assert.match(a.ev(`rcSpoilBar(${n})`), /다 읽지 않은 책/);
  a.ev(`S.reading=null`);
  assert.match(a.ev(`rcSpoilBar(${n})`), /안 읽은 책/);
  fin(a);
});

test('안내 토스트는 사라진 뒤 문구도 비운다', async () => {
  const a = load();
  a.ev(`toast('임시 안내')`);
  assert.equal(text(a, 'toast'), '임시 안내');
  await new Promise((r) => setTimeout(r, 2700));
  assert.equal(text(a, 'toast'), '');
  fin(a);
});

test('대화 0건인 종료 방은 동의 전에도 가져오기 버튼 대신 "대화 없음"을 보인다 (결정 #130)', async () => {
  const { a } = await roomApp();
  const empty = `{id:'e',kind:'CLOSED',srv:true,sid:9,agreed:false,done:false,hasChat:false,messages:[],deleteAt:Date.now()+2*DAY}`;
  const full = `{id:'f',kind:'CLOSED',srv:true,sid:10,agreed:false,done:false,hasChat:true,messages:[],deleteAt:Date.now()+2*DAY}`;
  assert.match(a.ev(`importAct(${empty})`), /대화 없음/);
  assert.doesNotMatch(a.ev(`importAct(${empty})`), /data-act="import"/);
  assert.match(a.ev(`importAct(${full})`), /동의하고 가져오기/);
  fin(a);
});

test('현재 쪽 입력 방어: 9999쪽으로 자르고, 칸을 비우면 서버에도 0쪽으로 저장해 새로고침과 어긋나지 않는다', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s));
  sofa(a);
  const type = (v) => {
    const pg = a.doc.getElementById('pg');
    pg.value = v;
    pg.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  };
  type('100000');
  assert.equal(a.ev('S.reading.page'), 200, '전체 쪽수(200)까지로 자른다 (결정 #133)');
  assert.equal(a.doc.getElementById('pg').value, '200', '칸에도 잘린 값이 보인다');
  assert.match(a.doc.getElementById('pgHint').textContent, /200쪽으로 맞췄어요/);
  type('30.6');
  assert.equal(a.ev('S.reading.page'), 31, '소수는 반올림');
  type('-5');
  assert.equal(a.ev('S.reading.page'), 0, '음수는 0');
  type('');
  await settle();
  await new Promise((r) => setTimeout(r, 80));
  const last = calls(srv, 'PATCH', /^\/books\/\d+$/).pop();
  assert.equal(last.body.currentPage, 0, '비운 칸은 0쪽으로 보내 서버 값이 남지 않는다');
  fin(a);
});

test('메모 본문의 "N쪽"과 쪽 칸도 9999를 넘지 않는다', () => {
  const a = load();
  a.ev(`S.reading={id:1,title:'t',author:'a',page:20,totalPages:0,progress:0,notes:[],startedAt:'2026.12.01'}; openF('sofa')`);
  a.ev(`panelView.draft='123456쪽까지 읽음'`);
  a.click('#panel [data-act=addNote]');
  assert.equal(a.ev('S.reading.notes[0].page'), 9999);
  fin(a);
});

test('전체 쪽수를 줄여 써도 읽은 쪽은 줄지 않고 서버에는 전체 쪽수만 보낸다 (고치는 도중 기록 보호)', async () => {
  const { srv, a } = await bookApp((s) => readingSeed(s));
  sofa(a);
  const tp = a.doc.getElementById('tp');
  tp.value = '30';
  tp.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  assert.equal(a.ev('S.reading.page'), 50, '읽은 쪽은 그대로');
  await settle();
  await new Promise((r) => setTimeout(r, 80));
  const last = calls(srv, 'PATCH', /^\/books\/\d+$/).pop();
  assert.equal(last.body.totalPages, 30);
  assert.equal(last.body.currentPage, undefined, '쪽 칸을 고치지 않았으면 현재 쪽은 보내지 않는다');
  fin(a);
});

test('전체 쪽수를 모르는 나중에 읽을 책의 [읽기]는 ISBN으로 쪽수를 찾아 채운다', async () => {
  const { srv, a } = await bookApp((s) => s.seedBook('alice', { title: '토지 이야기', status: 'LATER', totalPages: null, isbn: '9788954439497' }));
  a.ev(`roomAction('laterToSofa', { dataset: { id: '${a.state().later[0].id}' } })`);
  await settle();
  await settle();
  assert.equal(calls(srv, 'GET', /^\/books\/search/).at(-1).path, '/books/search?q=9788954439497');
  assert.equal(a.doc.getElementById('btp').value, '432');
  assert.equal(a.state().reading, null, '채우기만 하고 [소파에 두기]는 사람이 누른다');
  fin(a);
});

test('전체 쪽수를 모르는 나중에 읽을 책의 [읽기]는 쪽수부터 받고, 적으면 그 책이 소파에 오른다 (결정 #134)', async () => {
  const { srv, a } = await bookApp((s) => s.seedBook('alice', { title: '쪽수 모름', status: 'LATER', totalPages: null }));
  const later = a.state().later[0];
  a.ev(`roomAction('laterToSofa', { dataset: { id: '${later.id}' } })`);
  assert.equal(a.state().reading, null, '쪽수가 없으면 바로 올리지 않는다');
  assert.equal(a.ev('panelOpen'), 'sofa');
  assert.equal(a.doc.getElementById('bt').value, '쪽수 모름', '책 정보로 채워 연다');
  a.click('#panel [data-act=addBook]');
  assert.match(text(a, 'btpE'), /전체 쪽수를 먼저 입력해 주세요/);
  assert.equal(calls(srv, 'POST', /\/start$/).length, 0);
  a.ev("panelView.tp='320'");
  a.click('#panel [data-act=addBook]');
  await settle();
  const post = calls(srv, 'POST', new RegExp('^/books/' + later.id + '/start$'))[0];
  assert.equal(post.body.totalPages, 320);
  assert.equal(a.state().reading.id, later.id);
  assert.equal(a.state().reading.totalPages, 320);
  assert.equal(a.state().later.length, 0);
  fin(a);
});

test('[내 방]은 마을·이웃집에서는 바로, 모닥불에서는 확인한 뒤 내 방으로 간다 (결정 #141)', async () => {
  const a = load();
  const wait = () => new Promise((r) => setTimeout(r, 350)); // 장면 전환 페이드(260ms)
  const village = async () => {
    a.ev('enterVillage()');
    await wait();
  };
  await village();
  a.click('#todayBtn');
  await wait();
  assert.equal(a.ev('VIEW'), 'room');
  assert.equal(a.ev('panelOpen'), null, '메뉴를 열지 않고 바로 간다');

  await village();
  a.ev("openV('neighbor:neighbor-0')");
  assert.equal(a.ev('VIEW'), 'neighbor');
  a.click('#todayBtn');
  await wait();
  assert.equal(a.ev('VIEW'), 'room');

  await village();
  a.ev("const n = S.news.find((x) => x.kind === 'OPEN'); n.agreed = true; panelOpen = 'room:' + n.id; enterCamp(n)");
  a.click('#todayBtn');
  assert.equal(a.ev('VIEW'), 'shared', '묻기 전에는 나가지 않는다');
  assert.match(a.doc.getElementById('campModalPanel').textContent, /내 방으로 갈까요/);
  a.click('#campModalPanel [data-act=campStay]');
  assert.equal(a.ev('VIEW'), 'shared');
  a.click('#todayBtn');
  a.click('#campModalPanel [data-act=campHome]');
  await wait();
  assert.equal(a.ev('VIEW'), 'room');
  assert.equal(a.ev('panelOpen'), null);
  fin(a);
});

test('사주 계산: 간지·오행·관계·기간', () => {
  const a = load();
  const j = (c) => JSON.parse(a.ev(`JSON.stringify(${c})`));
  assert.deepEqual(j("sajuPillars('2000-01-01',6)"), { year: [5, 3], month: [2, 0], day: [4, 6], hour: [4, 6] });
  assert.equal(j("sajuPillars('2000-01-01',null)").hour, null);
  assert.deepEqual(j("sajuPillars('2027-02-03',null)").year, [2, 6]); // 입춘 전: 丙午
  assert.deepEqual(j("sajuPillars('2027-02-04',null)").year, [3, 7]); // 丁未
  assert.deepEqual(j("sajuResult('2000-01-01',6)"), { day: 'EARTH', lacking: 'METAL' });
  assert.deepEqual(j("['FIRE','WOOD','WATER','METAL','EARTH'].map(sajuRelation)"), ['PEER', 'OUTPUT', 'WEALTH', 'OFFICER', 'RESOURCE']);
  assert.deepEqual(j("sajuMatch({day:'WOOD',lacking:'FIRE'},{day:'FIRE',lacking:'WOOD'})"), { kind: 'I_GIVE', fill: true });
  assert.equal(a.ev("sajuOpen('2027-02-28')"), true);
  assert.equal(a.ev("sajuOpen('2027-03-01')"), false);
  fin(a);
});

// ---- 사주방 (결정 #151) ----
// 이벤트 기간이 지난 뒤에 돌려도 같도록 페이지의 시계를 기간 안으로 고정한다
const sajuNow = (a, iso) =>
  a.ev(`window.__RealDate = window.__RealDate || Date;
    Date = class extends __RealDate {
      constructor(...x) { x.length ? super(...x) : super(${Date.parse(iso)}); }
      static now() { return ${Date.parse(iso)}; }
    };`);
const SAJU_NOW = '2027-01-02T12:00:00+09:00';
const BIRTH = '1999-05-17';
// 시각(밀리초)처럼 긴 숫자 속의 1999·0517은 생년월일이 아니다
const BIRTH_LEAK = /(?<!\d)(1999|0517|19990517|990517)(?!\d)|05-17|5월 ?17/;
const sajuTrial = () => {
  const a = load();
  sajuNow(a, SAJU_NOW);
  a.ev('openSaju()');
  return a;
};
const sajuServer = async () => {
  const srv = fakeServer();
  const token = srv.seed('alice', '나무');
  const a = load({ dev: true, api: srv, local: { [TOKEN]: token } });
  await settle();
  sajuNow(a, SAJU_NOW);
  a.ev('openSaju()');
  return { a, srv };
};
const sajuSubmit = (a, date, hour = '') => {
  a.doc.getElementById('sjDate').value = date;
  a.doc.getElementById('sjHour').value = hour;
  a.click('#panel [data-act=sajuSubmit]');
};
const sajuPuts = (srv) => calls(srv, 'PUT', /^\/me\/saju$/);

test('사주방: 생일 없이 운세를 누르면 입력 화면, 넣으면 결과와 "재미로 보는 운세예요"', () => {
  const a = sajuTrial();
  assert.equal(a.ev('panelOpen'), 'saju');
  assert.match(panelText(a), /재미로 보는 운세예요/);
  assert.deepEqual(
    [...a.doc.querySelectorAll('#panel [data-act=sajuGo]')].map((b) => b.dataset.to),
    ['year', 'rx'],
    '아직 없는 화면의 버튼은 두지 않아요',
  );
  a.click('#panel [data-act=sajuGo][data-to=year]');
  const date = a.doc.getElementById('sjDate');
  assert.equal(date.type, 'date');
  assert.equal(date.min, '1900-01-01');
  assert.equal(date.max, '2027-01-02');
  assert.equal(a.doc.getElementById('sjHour').value, '', '태어난 시간은 모름이 기본');
  assert.equal(a.doc.querySelectorAll('#sjHour option').length, 13);
  assert.match(panelText(a), /생년월일은 저장하지 않아요\. 음력 생일은 양력으로 바꿔 넣어 주세요\./);
  assert.equal(a.doc.querySelector('#panel label[for=sjDate]').textContent, '내 생년월일 (양력)');
  assert.match(panelText(a), /내 생일만 넣어 주세요\./);
  assert.doesNotMatch(panelText(a), /모두에게 보여요|공개된 내 결과/, '체험판에는 공개가 없어요');
  sajuSubmit(a, BIRTH);
  assert.equal(a.ev('SJ.screen'), 'year');
  assert.match(panelText(a), /재미로 보는 운세예요/);
  const rel = a.ev(`sajuRelation(sajuResult('${BIRTH}', null).day)`);
  const want = JSON.parse(a.ev(`JSON.stringify(SAJU_YEAR.${rel})`));
  assert.ok(panelText(a).includes(want.summary));
  assert.ok(panelText(a).includes(want.genre));
  for (const k of want.keywords) assert.ok(panelText(a).includes(k));
  a.click('#panel [data-act=sajuHome]');
  assert.equal(a.ev('SJ.screen'), 'home');
  a.click('#panel [data-act=sajuGo][data-to=year]');
  assert.equal(a.ev('SJ.screen'), 'year', '같은 화면을 열어 둔 동안은 다시 묻지 않아요');
  a.click('#panel [data-act=sajuAgain]');
  assert.equal(a.doc.getElementById('sjDate').value, '', '다시 넣을 때 칸은 비어 있어요');
  assert.equal(a.doc.getElementById('sjHour').value, '');
  fin(a);
});

test('사주방: 관계 다섯 가지 문장이 모두 있고 단정하는 말·점수가 없다', () => {
  const a = load();
  const year = JSON.parse(a.ev('JSON.stringify(SAJU_YEAR)'));
  assert.deepEqual(Object.keys(year), ['PEER', 'OUTPUT', 'WEALTH', 'OFFICER', 'RESOURCE']);
  for (const v of Object.values(year)) {
    assert.ok(v.summary && v.genre);
    assert.equal(v.keywords.length, 3);
    assert.doesNotMatch(v.summary + v.genre + v.keywords.join(), /건강|돈|재물|시험|합격|이별|점수|등급|[0-9]점/);
  }
  fin(a);
});

test('사주방: localStorage·서버 요청 본문·화면 글자에 1999-05-17이 없다', async () => {
  const { a, srv } = await sajuServer();
  a.click('#panel [data-act=sajuGo][data-to=year]');
  assert.match(panelText(a), /내 생일만 넣어 주세요\. 다시 넣으면 공개된 내 결과도 바뀌어요\./);
  assert.match(panelText(a), /올해의 기운과 부족한 기운이 2월 28일까지 내 닉네임과 함께 모두에게 보여요\. 생년월일은 보이지 않아요\./);
  sajuSubmit(a, BIRTH, '6');
  await settle();
  assert.equal(a.ev('SJ.screen'), 'year');
  const puts = sajuPuts(srv);
  assert.equal(puts.length, 1);
  assert.deepEqual(Object.keys(puts[0].body), ['dayElement', 'lackingElement']);
  const r = JSON.parse(a.ev(`JSON.stringify(sajuResult('${BIRTH}', 6))`));
  assert.deepEqual(puts[0].body, { dayElement: r.day, lackingElement: r.lacking });
  const everywhere = [
    JSON.stringify({ ...a.w.localStorage }),
    a.ev('JSON.stringify(S)'),
    JSON.stringify(srv.calls),
    a.doc.getElementById('panel').innerHTML,
    a.doc.getElementById('toast').textContent,
    a.w.location.href,
  ].join('\n');
  assert.doesNotMatch(everywhere, BIRTH_LEAK);
  for (const leak of [BIRTH, '19990517', '"990517"', '5월 17일']) assert.match(leak, BIRTH_LEAK);
  assert.doesNotMatch('1798851999000 · 41799905170', BIRTH_LEAK);
  fin(a);
});

test('사주방: 빈 값·2027-02-30·미래·1899-12-31은 안내만', async () => {
  const { a, srv } = await sajuServer();
  a.click('#panel [data-act=sajuGo][data-to=year]');
  for (const bad of ['', '2027-02-30', '2027-01-03', '1899-12-31']) {
    sajuSubmit(a, bad);
    await settle();
    assert.equal(a.ev('SJ.screen'), 'input', bad);
    assert.equal(a.ev('SJ.birth'), null, bad);
    assert.match(a.doc.getElementById('sjErr').textContent, /생년월일/, bad);
  }
  assert.equal(sajuPuts(srv).length, 0);
  // 날짜 칸이 걸러 주지 않는 브라우저에서도 없는 날짜는 받지 않는다
  assert.deepEqual(
    JSON.parse(a.ev("JSON.stringify(['2025-02-30','2025-13-01','abc','1900-01-01','2027-01-02'].map(sajuDateOk))")),
    [false, false, false, true, true],
  );
  fin(a);
});

test('사주방: 저장 실패 시 결과는 보이고 다시 열면 PUT을 다시 보낸다', async () => {
  const { a, srv } = await sajuServer();
  srv.sajuDown = true;
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuSubmit(a, BIRTH);
  await settle();
  assert.equal(a.ev('SJ.screen'), 'year');
  assert.equal(a.ev('SJ.saved'), false);
  assert.equal(sajuPuts(srv).length, 1);
  srv.sajuDown = false;
  a.click('#panel [data-act=close]');
  a.ev('openSaju()');
  await settle();
  assert.equal(sajuPuts(srv).length, 2);
  assert.equal(a.ev('SJ.saved'), true);
  assert.ok(srv.users.alice.saju);
  a.ev('openSaju()');
  await settle();
  assert.equal(sajuPuts(srv).length, 2, '저장한 뒤에는 다시 보내지 않아요');
  fin(a);
});

test('사주방: 저장 중에 생일을 바꾸면 새 결과가 마지막에 저장된다', async () => {
  const { a, srv } = await sajuServer();
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuSubmit(a, BIRTH);
  a.click('#panel [data-act=sajuAgain]');
  sajuSubmit(a, '2000-01-01', '6');
  await settle();
  await settle();
  assert.deepEqual(srv.users.alice.saju, { dayElement: 'EARTH', lackingElement: 'METAL' });
  assert.equal(a.ev('SJ.saved'), true);
  fin(a);
});

test('사주방: sajuReset·로그아웃 뒤에는 다시 입력 화면', async () => {
  const { a } = await sajuServer();
  const enter = () => {
    a.ev('openSaju()');
    a.click('#panel [data-act=sajuGo][data-to=year]');
  };
  enter();
  sajuSubmit(a, BIRTH);
  a.ev('sajuReset()');
  assert.equal(a.ev('SJ.birth'), null);
  assert.equal(a.ev('SJ.screen'), 'home', '열려 있던 결과 화면도 닫혀요');
  assert.equal(a.doc.querySelector('#panel [data-act=sajuAgain]'), null);
  enter();
  assert.equal(a.ev('SJ.screen'), 'input');
  sajuSubmit(a, BIRTH);
  await settle();
  a.click('#logoutBtn');
  assert.equal(a.ev('SJ.birth'), null, '로그아웃하면 바로 지워요');
  await settle();
  // 계정이 바뀌는 길(로그인·복구 코드·게스트 재시작)은 모두 afterSignIn을 지난다
  a.ev("SJ.birth={ymd:'1999-05-17',hour:null};SJ.saved=true;afterSignIn()");
  assert.equal(a.ev('SJ.birth'), null);
  assert.equal(a.ev('SJ.saved'), false);
  await settle();
  fin(a);
});

test('사주방: 기간이 지나면 openSaju가 열지 않고, 켜 둔 화면의 버튼도 결과를 만들지 않는다', async () => {
  const { a, srv } = await sajuServer();
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuNow(a, '2027-02-28T23:59:00+09:00');
  a.ev('closePanel();openSaju()');
  assert.equal(a.ev('panelOpen'), 'saju', '2월 28일까지는 열려요');
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuNow(a, '2027-03-01T00:00:00+09:00');
  sajuSubmit(a, BIRTH);
  await settle();
  assert.equal(a.ev('panelOpen'), null);
  assert.equal(a.ev('SJ.birth'), null);
  assert.equal(sajuPuts(srv).length, 0);
  a.ev('openSaju()');
  assert.equal(a.ev('panelOpen'), null);
  fin(a);
});

test('사주방: 뒤에서 창을 다시 그려도 입력하던 날짜·시간이 남고, sajuReset은 다시 그린다', async () => {
  const { a } = await sajuServer();
  a.click('#panel [data-act=sajuGo][data-to=year]');
  a.doc.getElementById('sjDate').value = BIRTH;
  a.doc.getElementById('sjHour').value = '6';
  a.ev('renderPanel()');
  await a.ev('loadSession()'); // 탭으로 돌아올 때
  await settle();
  assert.equal(a.doc.getElementById('sjDate').value, BIRTH);
  assert.equal(a.doc.getElementById('sjHour').value, '6');
  assert.equal(a.ev('SJ.birth'), null, '누르기 전에는 따로 담아 두지 않아요');
  a.ev('sajuReset()');
  assert.equal(a.doc.getElementById('sjDate'), null, '계정이 바뀌면 입력하던 칸도 치워요');
  assert.match(panelText(a), /2027 독서 신년 운세/);
  fin(a);
});

test('사주방: 로그인이 만료되면 다시 로그인하기 전에 생년월일을 지운다', async () => {
  const { a } = await sajuServer();
  a.ev("SJ.birth={ymd:'1999-05-17',hour:null};SJ.saved=true");
  a.ev('API.onUnauthorized()');
  assert.equal(a.ev('SJ.birth'), null);
  assert.equal(a.ev('SJ.saved'), false);
  fin(a);
});

// ---- 마을의 사주방 건물 (결정 #151) ----
test('사주방 건물: 마을 버튼과 이름은 기간 안에만 있다', () => {
  const a = load();
  sajuNow(a, '2027-02-28T23:59:00+09:00');
  assert.ok(!a.ev('curOrder()').includes('saju'), '내 방에는 없어요');
  a.ev("VIEW='village';L=VIL;buildSr()");
  assert.ok(a.ev('curOrder()').includes('saju'));
  const b = a.doc.querySelector('#srBtns [data-f=saju]');
  assert.equal(b.textContent, '사주방');
  b.focus();
  assert.match(b.getAttribute('aria-label'), /^사주방 · /);
  sajuNow(a, '2027-03-01T00:00:00+09:00');
  a.ev('buildSr()');
  assert.ok(!a.ev('curOrder()').includes('saju'));
  assert.equal(a.doc.querySelector('#srBtns [data-f=saju]'), null);
  fin(a);
});
test('사주방 건물: 누르면 문 앞으로 걸어가며 창이 열리고, 켜 둔 마을에서 기간이 지나면 안내만 한다', () => {
  const a = load();
  sajuNow(a, SAJU_NOW);
  a.ev("VIEW='village';L=VIL;openV('saju')");
  assert.equal(a.ev('panelOpen'), 'saju');
  assert.ok(a.doc.getElementById('backdrop').classList.contains('open'));
  assert.equal(a.ev('sim.mode'), 'walk');
  const [x, z] = a.ev('[sim.tx, sim.tz]');
  const [hx, hz, w, d] = a.ev('SAJU_HOUSE');
  assert.ok(x > hx && x < hx + w && z > hz + d && z < hz + d + 1.5, '건물 안이 아니라 문 앞에 서요');
  sajuNow(a, '2027-03-01T00:00:00+09:00');
  a.ev("closePanel();sim.mode='idle';openV('saju')");
  assert.equal(a.ev('panelOpen'), null);
  assert.equal(a.ev('sim.mode'), 'idle');
  assert.match(text(a, 'toast'), /사주방 이벤트가 끝났어요/);
  fin(a);
});
test('사주방 건물: 닫을 수 없는 로그인·처음 닉네임 창을 바꿔 버리지 않는다', () => {
  const a = load();
  sajuNow(a, SAJU_NOW);
  a.ev("VIEW='village';L=VIL;sim.mode='idle'");
  for (const f of ['login', 'nickname']) {
    a.ev(`ACCT.locked=true;panelOpen='${f}';renderPanel();openV('saju');openSaju()`);
    assert.equal(a.ev('panelOpen'), f);
    assert.equal(a.ev('sim.mode'), 'idle');
  }
  fin(a);
});

// ---- 사주방 키워드 책 찾기 (결정 #151) ----
const SAJU_HITS = [
  { title: '우정의 책', author: '김벗', pages: 200, isbn: '9788954439497', cover: 'https://img.test/a.jpg' },
  { title: '<img src=x onerror=alert(1)>', author: '<b>저자</b>', pages: 0, isbn: '', cover: '"><script>x</script>' },
];
// 페이지의 searchBooks를 바꿔 끼운다. window.__q에 찾은 말이 쌓이고, window.__res를 바꾸면 결과가 바뀐다
const sajuStub = (a, res = { items: SAJU_HITS }) =>
  a.ev(`window.__q = []; window.__res = ${JSON.stringify(res)};
    searchBooks = async (q) => { window.__q.push(q); return window.__res; };`);
const sajuKeys = (a) => [...a.doc.querySelectorAll('#panel [data-act=sajuKey]')];
const sajuYear = (a) => {
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuSubmit(a, BIRTH);
};
const sajuSearch = async (a, i = 0) => {
  const k = sajuKeys(a)[i];
  k.click();
  await settle();
  return k.dataset.q;
};

test('사주방 책 찾기: 키워드를 누르면 결과를 보이고, 다시 그려도 남고 다시 찾지 않는다', async () => {
  const a = sajuTrial();
  sajuStub(a);
  sajuYear(a);
  assert.equal(sajuKeys(a).length, 3);
  const q = await sajuSearch(a);
  assert.deepEqual(JSON.parse(a.ev('JSON.stringify(__q)')), [q]);
  assert.match(panelText(a), /우정의 책/);
  assert.match(panelText(a), /김벗/);
  // 검색 결과의 글자는 태그가 되지 않는다
  assert.match(panelText(a), /<img src=x onerror=alert\(1\)>/);
  assert.equal(a.doc.querySelector('#panel img[src=x]'), null);
  assert.equal(a.doc.querySelector('#panel script'), null);
  a.ev('renderPanel()');
  a.click(`#panel [data-act=sajuKey][data-q="${q}"]`); // 같은 키워드를 또 눌러도
  await settle();
  assert.match(panelText(a), /우정의 책/);
  assert.equal(a.ev('__q.length'), 1);
  assert.ok(a.doc.querySelector('#panel').lastElementChild.classList.contains('foot'));
  fin(a);
});

test('사주방 책 찾기: 늦게 온 앞 키워드 결과는 버리고, 생일을 다시 넣거나 reset하면 결과를 지운다', async () => {
  const a = sajuTrial();
  a.ev(`window.__wait = {}; searchBooks = (q) => new Promise((ok) => (window.__wait[q] = ok));`);
  sajuYear(a);
  const [k1, k2] = sajuKeys(a).map((b) => b.dataset.q);
  a.click(`#panel [data-act=sajuKey][data-q="${k1}"]`);
  assert.match(panelText(a), /찾는 중/);
  a.click(`#panel [data-act=sajuKey][data-q="${k2}"]`);
  a.ev(`__wait['${k2}']({ items: [{ title: '나중에 누른 결과', author: '' }] })`);
  a.ev(`__wait['${k1}']({ items: [{ title: '먼저 누른 결과', author: '' }] })`);
  await settle();
  assert.match(panelText(a), /나중에 누른 결과/);
  assert.doesNotMatch(panelText(a), /먼저 누른 결과/);
  a.click('#panel [data-act=sajuAgain]');
  sajuSubmit(a, BIRTH);
  assert.doesNotMatch(panelText(a), /나중에 누른 결과/);
  a.ev('sajuReset()');
  assert.equal(a.ev('SJ.find'), null);
  fin(a);
});

test('사주방 책 찾기: 실패·빈 결과는 "지금은 찾지 못했어요"와 다시 시도', async () => {
  const a = sajuTrial();
  sajuStub(a, { err: '책 정보를 가져오지 못했어요. 아래에 직접 적어 주세요' });
  sajuYear(a);
  await sajuSearch(a);
  const retry = () => a.doc.querySelector('#panel .sj-fail [data-act=sajuKey]');
  assert.match(panelText(a), /지금은 찾지 못했어요/);
  assert.doesNotMatch(panelText(a), /직접 적어/);
  a.ev('__res = { items: [] }');
  retry().click();
  await settle();
  assert.match(panelText(a), /지금은 찾지 못했어요/);
  a.ev('searchBooks = async () => { throw new Error("boom") }');
  retry().click();
  await settle();
  assert.match(panelText(a), /지금은 찾지 못했어요/);
  a.ev('searchBooks = async () => ({ items: [{ title: "다시 찾은 책", author: "" }] })');
  retry().click();
  await settle();
  assert.match(panelText(a), /다시 찾은 책/);
  assert.equal(retry(), null);
  fin(a);
});

test('사주방 담기(체험판): 연타해도 나중에 읽을 책은 1권, 가진 책은 "이미 내 책에 있어요"', async () => {
  const a = sajuTrial();
  sajuStub(a);
  sajuYear(a);
  await sajuSearch(a);
  const before = a.state().later.length;
  const add = a.doc.querySelector('#panel [data-act=sajuAdd][data-i="0"]');
  assert.equal(add.textContent, '책장에 담기');
  add.click();
  a.ev(`sajuAction('sajuAdd', { dataset: { i: '0' } })`);
  assert.equal(a.state().later.length, before + 1);
  const got = a.state().later.at(-1);
  assert.equal(got.title, '우정의 책');
  assert.equal(got.isbn, '9788954439497');
  assert.equal(got.cover, 'https://img.test/a.jpg');
  assert.equal(a.doc.querySelector('#panel [data-act=sajuAdd][data-i="0"]'), null);
  assert.match(panelText(a), /이미 내 책에 있어요/);
  fin(a);
});

test('사주방 담기(서버): POST /books status LATER는 한 번, 서버가 안 받는 ISBN·표지는 보내지 않는다', async () => {
  const { a, srv } = await sajuServer();
  sajuStub(a, { items: [SAJU_HITS[0], { title: '번호 없는 책', author: '', isbn: 'OCLC123', cover: 'data:x' }] });
  sajuYear(a);
  await settle();
  await sajuSearch(a);
  const add = a.doc.querySelector('#panel [data-act=sajuAdd][data-i="0"]');
  add.click();
  add.click();
  a.ev(`sajuAction('sajuAdd', { dataset: { i: '0' } })`);
  await settle();
  const posts = () => calls(srv, 'POST', /^\/books$/);
  assert.equal(posts().length, 1);
  assert.deepEqual(posts()[0].body, {
    title: '우정의 책',
    author: '김벗',
    isbn: '9788954439497',
    coverUrl: 'https://img.test/a.jpg',
    status: 'LATER',
  });
  assert.equal(a.state().later.length, 1);
  assert.match(panelText(a), /이미 내 책에 있어요/);
  a.click('#panel [data-act=sajuAdd][data-i="1"]');
  await settle();
  assert.deepEqual(posts()[1].body, { title: '번호 없는 책', status: 'LATER' });
  fin(a);
});

test('사주방 담기: 기간이 지나면 키워드·담기 버튼은 아무것도 하지 않고 창을 닫는다', async () => {
  const a = sajuTrial();
  sajuStub(a);
  sajuYear(a);
  await sajuSearch(a);
  const before = a.state().later.length;
  sajuNow(a, '2027-03-01T00:00:00+09:00');
  a.click('#panel [data-act=sajuAdd][data-i="0"]');
  assert.equal(a.ev('panelOpen'), null);
  assert.equal(a.state().later.length, before);
  fin(a);
});

// ---- 사주방 책 처방전 (결정 #151) ----
const SAJU_ELS = ['WOOD', 'FIRE', 'EARTH', 'METAL', 'WATER'];
const rxTouch = (a, on = true) => {
  a.w.matchMedia = (q) => ({ matches: /pointer: coarse/.test(q) && on, media: q, addEventListener() {}, removeEventListener() {} });
};
// 캔버스·공유·내려받기를 기록용 가짜로 바꾼다. share: 'none'(미지원) | 'ok' | 'AbortError' | 'NotAllowedError'
const rxStub = (a, share = 'none') => {
  const got = { texts: [], shares: [], downloads: [], sizes: [], err: share };
  const ctx = new Proxy(
    { fillText: (t) => got.texts.push(String(t)), measureText: (t) => ({ width: String(t).length * 30 }) },
    { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) },
  );
  a.w.HTMLCanvasElement.prototype.getContext = () => ctx;
  a.w.HTMLCanvasElement.prototype.toBlob = function (done, type) {
    got.sizes.push([this.width, this.height]);
    done(new a.w.Blob(['png'], { type }));
  };
  a.w.URL.createObjectURL = () => 'blob:rx';
  a.w.URL.revokeObjectURL = () => {};
  a.w.HTMLAnchorElement.prototype.click = function () {
    got.downloads.push(this.download);
  };
  if (share !== 'none') {
    rxTouch(a); // 공유 창은 주 입력이 터치인 기기에서만 쓴다 (결정 #153)
    a.w.navigator.canShare = (d) => !!d.files;
    a.w.navigator.share = async (d) => {
      got.shares.push(d);
      if (got.err !== 'ok') throw Object.assign(new Error('x'), { name: got.err });
    };
  }
  return got;
};
const sajuRxOpen = (a, date = BIRTH, hour = '') => {
  a.click('#panel [data-act=sajuGo][data-to=rx]');
  sajuSubmit(a, date, hour);
};
const rxShareClick = async (a) => {
  a.click('#panel [data-act=sajuShare]');
  await settle();
};
const toastText = (a) => a.doc.getElementById('toast').textContent;

test('사주 처방전: 오행 다섯 가지 문장이 있고, 카드 글에 안내·주소가 있으며 단정하는 말이 없다', () => {
  const a = load();
  assert.deepEqual(JSON.parse(a.ev('JSON.stringify(Object.keys(SAJU_RX))')), SAJU_ELS);
  const lines = Object.values(JSON.parse(a.ev('JSON.stringify(rxCardText("METAL"))'))).join('\n');
  assert.match(lines, /재미로 보는 운세/);
  assert.match(lines, /readingroom\.duckdns\.org/);
  assert.match(lines, /부족한 기운/);
  assert.match(lines, /복용법/);
  for (const el of SAJU_ELS) {
    const rx = JSON.parse(a.ev(`JSON.stringify(SAJU_RX.${el})`));
    assert.ok(rx.line && rx.dose);
    assert.ok(rx.keywords.length >= 2);
    const text = Object.values(JSON.parse(a.ev(`JSON.stringify(rxCardText('${el}'))`))).join('\n');
    assert.ok(text.includes(rx.dose));
    for (const k of rx.keywords) assert.ok(text.includes(k));
    assert.doesNotMatch(text, /건강|치료|증상|질병|돈|재물|시험|합격|이별|점수|등급|[0-9]점/);
  }
  fin(a);
});

test('사주 처방전: 홈의 버튼은 생일 입력을 거쳐 카드를 보이고 결과 두 코드를 저장한다', async () => {
  const { a, srv } = await sajuServer();
  a.click('#panel [data-act=sajuGo][data-to=rx]');
  assert.equal(a.ev('SJ.screen'), 'input');
  sajuSubmit(a, BIRTH);
  await settle();
  assert.equal(a.ev('SJ.screen'), 'rx');
  const r = JSON.parse(a.ev(`JSON.stringify(sajuResult('${BIRTH}', null))`));
  const rx = JSON.parse(a.ev(`JSON.stringify(SAJU_RX.${r.lacking})`));
  for (const t of [rx.line, rx.dose, ...rx.keywords, '부족한 기운', '재미로 보는 운세예요'])
    assert.ok(panelText(a).includes(t), t);
  assert.equal(sajuPuts(srv).length, 1);
  assert.deepEqual(sajuPuts(srv)[0].body, { dayElement: r.day, lackingElement: r.lacking });
  assert.doesNotMatch(a.doc.getElementById('panel').innerHTML, BIRTH_LEAK);
  assert.ok(a.doc.querySelector('#panel').lastElementChild.classList.contains('foot'));
  a.click('#panel [data-act=sajuAgain]');
  sajuSubmit(a, '2000-01-01');
  assert.equal(a.ev('SJ.screen'), 'rx', '생일을 다시 넣으면 처방전으로 돌아와요');
  a.click('#panel [data-act=sajuHome]');
  assert.equal(a.ev('SJ.screen'), 'home');
  fin(a);
});

test('사주 처방전 이미지: 1080x1350, 카드 글에 생년월일·닉네임이 없고, 공유를 못 하면 한 번 내려받는다', async () => {
  const { a } = await sajuServer();
  const got = rxStub(a);
  a.ev("S.user.nickname = 'ZQXNICK'");
  sajuRxOpen(a, BIRTH, '6');
  await rxShareClick(a);
  assert.deepEqual(got.sizes, [[1080, 1350]]);
  assert.equal(got.downloads.length, 1);
  assert.match(got.downloads[0], /\.png$/);
  const drawn = got.texts.join('\n');
  assert.match(drawn, /재미로 보는 운세/);
  assert.match(drawn, /readingroom\.duckdns\.org/);
  assert.doesNotMatch(drawn + got.downloads[0], /ZQXNICK|5월|오시/);
  assert.doesNotMatch(drawn + got.downloads[0], BIRTH_LEAK);
  fin(a);
});

test('사주 처방전 이미지: 파일 공유를 지원하면 share 한 번, 내려받기는 없다. 연타해도 한 번', async () => {
  const a = sajuTrial();
  const got = rxStub(a, 'ok');
  sajuRxOpen(a);
  const btn = a.doc.querySelector('#panel [data-act=sajuShare]');
  btn.click();
  btn.click();
  a.ev(`sajuAction('sajuShare')`);
  await settle();
  assert.equal(got.shares.length, 1);
  assert.equal(got.shares[0].files.length, 1);
  assert.equal(got.shares[0].files[0].type, 'image/png');
  assert.equal(got.downloads.length, 0);
  await rxShareClick(a); // 끝난 뒤에는 다시 할 수 있다
  assert.equal(got.shares.length, 2);
  fin(a);
});

test('사주 처방전 이미지: 내려받기도 연타는 한 번', async () => {
  const a = sajuTrial();
  const got = rxStub(a);
  sajuRxOpen(a);
  const btn = a.doc.querySelector('#panel [data-act=sajuShare]');
  btn.click();
  btn.click();
  await settle();
  assert.equal(got.downloads.length, 1);
  fin(a);
});

test('사주 처방전 이미지: 공유를 취소하면 조용하고, 공유가 막히면 내려받는다', async () => {
  const a = sajuTrial();
  const got = rxStub(a, 'AbortError');
  sajuRxOpen(a);
  await rxShareClick(a);
  assert.equal(got.shares.length, 1);
  assert.equal(got.downloads.length, 0);
  assert.equal(toastText(a), '');
  got.err = 'NotAllowedError';
  await rxShareClick(a);
  assert.equal(got.downloads.length, 1);
  fin(a);
});

test('사주 처방전 이미지: 그림을 못 만들면 알려 주고 다시 누를 수 있다', async () => {
  const a = sajuTrial();
  const got = rxStub(a);
  a.w.HTMLCanvasElement.prototype.toBlob = (done) => done(null);
  sajuRxOpen(a);
  await rxShareClick(a);
  assert.match(toastText(a), /이미지를 저장하지 못했어요/);
  assert.equal(got.downloads.length, 0);
  a.w.HTMLCanvasElement.prototype.toBlob = (done) => done(new a.w.Blob(['png']));
  await rxShareClick(a);
  assert.equal(got.downloads.length, 1);
  fin(a);
});

// 사주방: 다른 사람의 결과와 친구 독서 궁합 (결정 #151)
const sajuFr = async (setup) => {
  const { srv, a } = await frApp((s) => {
    s.seedFriend('alice', 'bob');
    s.seedFriend('alice', 'carol');
    if (setup) setup(s);
  });
  sajuNow(a, SAJU_NOW);
  return { srv, a };
};
const SJ_MINE = { dayElement: 'WOOD', lackingElement: 'FIRE' };
const SJ_BOB = { dayElement: 'FIRE', lackingElement: 'WATER' };
const sajuRow = (a, name) => [...a.doc.querySelectorAll('#panel .frrow')].find((r) => r.textContent.includes(name));
const openMatch = async (a, pid) => {
  a.click(`#panel [data-act=frMatch][data-pid="${pid}"]`);
  await settle();
};
const noSajuInput = (a) => assert.equal(a.doc.querySelectorAll('#panel input, #panel select').length, 0);
const matchLines = (a) => JSON.parse(a.ev('JSON.stringify(Object.values(SAJU_MATCH))'));

// 저장에 실패한 내 결과가 있는 채로 친구 창을 연다. 서버에는 예전 결과(SJ_MINE)가 남아 있다
const sajuUnsavedMatch = async () => {
  const { srv, a } = await sajuFr();
  srv.users.alice.saju = SJ_MINE;
  srv.users.bob.saju = SJ_BOB;
  srv.sajuDown = true;
  a.ev('openSaju()');
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuSubmit(a, '2000-01-01', '6'); // EARTH·METAL
  await settle();
  a.ev("openFriends('list')");
  await settle();
  return { srv, a, open: () => sajuRow(a, '밥').querySelector('[data-act=frMatch]').click() };
};

test('사주방 궁합: 저장에 실패한 내 결과가 있으면 다시 저장한 뒤에 내 결과를 받는다', async () => {
  const { srv, a, open } = await sajuUnsavedMatch();
  srv.sajuDown = false;
  const from = srv.calls.length;
  open();
  await settle();
  await settle();
  const seq = srv.calls.slice(from).filter((c) => c.path === '/me/saju').map((c) => c.method);
  assert.deepEqual(seq, ['PUT', 'GET']);
  assert.equal(a.ev('panelView.match.mine.day'), 'EARTH', '예전 결과가 아니라 새 결과');
  fin(a);
});

test('사주방 궁합: 다시 저장도 실패하면 예전 결과로 궁합을 보이지 않고, 다시 시도하면 된다', async () => {
  const { srv, a, open } = await sajuUnsavedMatch();
  open();
  await settle();
  await settle();
  assert.equal(a.doc.querySelector('#panel .card'), null, '궁합이 없어요');
  assert.match(a.doc.querySelector('#panel .err').textContent, /저장하지 못했어요/);
  srv.sajuDown = false;
  a.click('#panel .err + [data-act=frMatch]');
  await settle();
  await settle();
  assert.equal(a.doc.querySelector('#panel .err'), null);
  assert.ok(a.doc.querySelector('#panel .card'));
  assert.equal(a.ev('panelView.match.mine.day'), 'EARTH');
  fin(a);
});

test('사주방 궁합: 저장을 보내는 중이면 끝나기를 기다린다', async () => {
  const { srv, a, open } = await sajuUnsavedMatch();
  srv.sajuDown = false;
  const from = srv.calls.length;
  // PUT이 서버에 닿기 전에 붙잡아 둔다
  const send = a.w.fetch;
  let release;
  const gate = new Promise((r) => (release = r));
  a.w.fetch = async (url, init) => {
    if (init.method === 'PUT') await gate;
    return send(url, init);
  };
  a.ev('sajuSave()'); // 응답이 오기 전
  open();
  await settle();
  assert.equal(a.doc.querySelector('#panel .card'), null, '저장이 끝나기 전에는 궁합이 없어요');
  release();
  await settle();
  await settle();
  const seq = srv.calls.slice(from).filter((c) => c.path === '/me/saju').map((c) => c.method);
  assert.deepEqual(seq, ['PUT', 'GET'], '겹쳐 보내지 않고 기다려요');
  assert.equal(a.ev('panelView.match.mine.day'), 'EARTH');
  fin(a);
});

test('사주방 궁합: 저장을 기다리는 동안 계정이 바뀌면 앞사람의 궁합을 그리지 않는다', async () => {
  const { srv, a, open } = await sajuUnsavedMatch();
  const from = srv.calls.length;
  open();
  a.ev('frReset(); sajuReset()'); // afterSignIn이 하는 일
  await settle();
  await settle();
  assert.equal(a.ev('!!panelView.match'), false);
  assert.equal(a.doc.querySelector('#panel .err'), null);
  assert.equal(srv.calls.slice(from).filter((c) => c.method === 'GET' && c.path === '/me/saju').length, 0);
  fin(a);
});

test('사주 궁합: 문장은 관계 5개와 채움 1줄이고 점수·나쁜 말이 없다', () => {
  const a = load();
  const m = JSON.parse(a.ev('JSON.stringify(SAJU_MATCH)'));
  assert.deepEqual(Object.keys(m), ['SAME', 'I_GIVE', 'I_RULE', 'THEY_RULE', 'THEY_GIVE', 'fill']);
  assert.equal(new Set(Object.values(m)).size, 6);
  assert.equal(m.fill, '서로 채워 주는 사이');
  const lines = Object.values(JSON.parse(a.ev('JSON.stringify(SAJU_YEAR)'))).map((y) => y.line);
  assert.equal(new Set(lines).size, 5);
  for (const t of [...Object.values(m), ...lines])
    assert.doesNotMatch(t, /건강|돈|재물|시험|합격|이별|점수|등급|[0-9]점|최악|나쁜|안 맞|다툼|갈등|싸우|극/);
  fin(a);
});

test('사주 궁합: 친구 목록·찾기 카드·광장 카드·닉네임 찾기에 상대 결과가 보이고 없는 사람은 표시가 없다', async () => {
  const { srv, a } = await sajuFr();
  srv.users.bob.saju = SJ_BOB;
  a.ev(`openFriends('list')`);
  await settle();
  const line = a.ev(`SAJU_YEAR[sajuRelation('FIRE')].line`);
  const bob = sajuRow(a, '밥').querySelector('.sj-badge').textContent;
  assert.ok(bob.includes(line), bob);
  assert.match(bob, /부족한 기운.*물/);
  assert.equal(sajuRow(a, '다람').querySelector('.sj-badge'), null);
  assert.match(panelText(a), /재미로 보는 운세예요/);
  // 광장에서 눌러 여는 카드
  await a.ev(`frOpenPerson('${srv.users.bob.publicId}')`);
  await settle();
  assert.ok(a.doc.querySelector('#frFound .sj-badge').textContent.includes(line));
  assert.ok(a.doc.querySelector('#frFound [data-act=frMatch]'));
  // 닉네임으로 찾기
  a.doc.getElementById('frPid').value = '밥';
  a.click('#panel [data-act=frFind]');
  await settle();
  assert.ok(a.doc.querySelector('#frResults .sj-badge').textContent.includes(line));
  assert.ok(a.doc.querySelector('#frResults [data-act=frMatch]'));
  // 결과가 없는 사람의 카드
  await a.ev(`frOpenPerson('${srv.users.carol.publicId}')`);
  await settle();
  assert.equal(a.doc.querySelector('#frFound .sj-badge'), null);
  assert.doesNotMatch(panelText(a), /재미로 보는 운세예요/);
  fin(a);
});

test('사주 궁합: 모르는 오행 코드는 그리지 않는다', async () => {
  const { srv, a } = await sajuFr();
  srv.users.alice.saju = SJ_MINE;
  srv.users.bob.saju = { dayElement: '<img src=x>', lackingElement: 'WATER' };
  srv.users.carol.saju = { dayElement: 'FIRE', lackingElement: '__proto__' };
  a.ev(`openFriends('list')`);
  await settle();
  assert.equal(a.doc.querySelector('#panel .sj-badge'), null);
  await openMatch(a, srv.users.bob.publicId);
  assert.match(panelText(a), /아직 운세를 보지 않았어요/);
  assert.equal(a.doc.querySelector('#panel img'), null);
  fin(a);
});

test('사주 궁합: 둘 다 결과가 있으면 한 줄이 바로 보이고 입력칸이 없다. 누를 때마다 새로 받는다', async () => {
  const { srv, a } = await sajuFr();
  srv.users.alice.saju = SJ_MINE;
  srv.users.bob.saju = SJ_BOB;
  a.ev(`openFriends('list')`);
  await settle();
  const pid = srv.users.bob.publicId;
  await openMatch(a, pid);
  const m = JSON.parse(a.ev('JSON.stringify(SAJU_MATCH)'));
  assert.ok(panelText(a).includes(m.I_GIVE), panelText(a));
  assert.ok(panelText(a).includes(m.fill), '친구의 일간 오행이 내 부족한 기운');
  assert.match(panelText(a), /밥/);
  assert.match(panelText(a), /재미로 보는 운세예요/);
  noSajuInput(a);
  assert.equal(calls(srv, 'GET', /^\/friends\/lookup\?publicId=/).length, 1);
  assert.equal(calls(srv, 'GET', /^\/me\/saju$/).length, 1);
  a.click('#panel [data-act=frMatchBack]');
  assert.ok(sajuRow(a, '밥'), '친구 목록으로 돌아온다');
  // 상대가 결과를 바꾸면 다음에 누를 때 반영된다. 채움이 아니면 그 줄이 없다
  srv.users.bob.saju = { dayElement: 'WOOD', lackingElement: 'WATER' };
  await openMatch(a, pid);
  assert.ok(panelText(a).includes(m.SAME));
  assert.ok(!panelText(a).includes(m.fill));
  fin(a);
});

test('사주 궁합: 상대 결과가 없으면 안내만 있고 입력칸도 궁합 문장도 없다', async () => {
  const { srv, a } = await sajuFr();
  srv.users.alice.saju = SJ_MINE;
  a.ev(`openFriends('list')`);
  await settle();
  await openMatch(a, srv.users.carol.publicId);
  assert.match(panelText(a), /아직 운세를 보지 않았어요/);
  noSajuInput(a);
  for (const line of matchLines(a)) assert.ok(!panelText(a).includes(line), line);
  assert.equal(a.doc.querySelector('#panel [data-act=sajuMine]'), null);
  fin(a);
});

test('사주 궁합: 나만 결과가 없으면 내 운세 안내와 [운세 보러 가기]', async () => {
  const { srv, a } = await sajuFr();
  srv.users.bob.saju = SJ_BOB;
  a.ev(`openFriends('list')`);
  await settle();
  await openMatch(a, srv.users.bob.publicId);
  assert.match(panelText(a), /내 운세를 먼저/);
  noSajuInput(a);
  for (const line of matchLines(a)) assert.ok(!panelText(a).includes(line), line);
  a.click('#panel [data-act=sajuMine]');
  assert.equal(a.ev('panelOpen'), 'saju');
  assert.equal(a.ev('SJ.screen'), 'input');
  assert.ok(a.doc.getElementById('sjDate'));
  fin(a);
});

test('사주 궁합: 사주방 [친구 독서 궁합]은 친구 창을 열고, 체험판에는 버튼이 없다', async () => {
  const trial = sajuTrial();
  assert.equal(trial.doc.querySelector('#panel [data-act=sajuFriends]'), null);
  fin(trial);
  const { a } = await sajuFr();
  a.ev('openSaju()');
  assert.equal(a.doc.querySelector('#panel [data-act=sajuFriends]').textContent, '친구 독서 궁합');
  a.click('#panel [data-act=sajuFriends]');
  await settle();
  assert.equal(a.ev('panelOpen'), 'friends');
  assert.ok(sajuRow(a, '밥'));
  fin(a);
});

test('사주 궁합: 2월 28일이 지나면 표시와 [궁합] 버튼이 없고, 켜 둔 버튼은 요청하지 않는다', async () => {
  const { srv, a } = await sajuFr();
  srv.users.alice.saju = SJ_MINE;
  srv.users.bob.saju = SJ_BOB;
  a.ev(`openFriends('list')`);
  await settle();
  sajuNow(a, '2027-03-01T00:00:00+09:00');
  await openMatch(a, srv.users.bob.publicId);
  assert.equal(calls(srv, 'GET', /^\/friends\/lookup/).length, 0);
  assert.match(text(a, 'toast'), /사주방 이벤트가 끝났어요/);
  assert.equal(a.doc.querySelector('#panel [data-act=frMatch]'), null);
  assert.equal(a.doc.querySelector('#panel .sj-badge'), null);
  fin(a);
});

test('사주 궁합: 계정이 바뀌면 앞 계정의 궁합이 남지 않고, 늦게 온 응답도 버린다', async () => {
  const { srv, a } = await sajuFr();
  srv.users.alice.saju = SJ_MINE;
  srv.users.bob.saju = SJ_BOB;
  a.ev(`openFriends('list')`);
  await settle();
  await openMatch(a, srv.users.bob.publicId);
  const gave = a.ev('SAJU_MATCH.I_GIVE');
  assert.ok(panelText(a).includes(gave));
  a.ev('frReset(); sajuReset()'); // afterSignIn이 하는 일
  assert.equal(a.ev('panelView.match'), undefined);
  assert.ok(!panelText(a).includes(gave));
  a.ev(`openFriends('list')`);
  await settle();
  a.click(`#panel [data-act=frMatch][data-pid="${srv.users.bob.publicId}"]`);
  a.ev('frReset(); sajuReset()'); // 응답이 오기 전에 바뀜
  await settle();
  assert.ok(!panelText(a).includes(gave));
  fin(a);
});

// ---- 사주방: 응답이 없을 때·다시 그릴 때 (결정 #151) ----
const never = 'new Promise(() => {})';
const sleepMs = (ms) => new Promise((ok) => setTimeout(ok, ms));
const active = (a) => a.doc.activeElement;
const press = (a, sel) => {
  const el = a.doc.querySelector(sel);
  if (!el) throw new Error('요소 없음: ' + sel);
  el.focus();
  el.click();
};
const onHeading = (a, title) => {
  assert.equal(active(a).tagName, 'H2');
  assert.equal(active(a).textContent, title);
};

test('사주방 책 찾기: 답이 없으면 시간이 지나 "지금은 찾지 못했어요", 늦은 답은 버리고 다시 시도할 수 있다', async () => {
  const a = sajuTrial();
  a.ev(`window.__wait = []; searchBooks = () => new Promise((ok) => window.__wait.push(ok)); SAJU_SEARCH_MS = 30;`);
  sajuYear(a);
  sajuKeys(a)[0].click();
  assert.match(panelText(a), /찾는 중/);
  await sleepMs(80);
  assert.match(panelText(a), /지금은 찾지 못했어요/);
  a.ev(`__wait[0]({ items: [{ title: '너무 늦은 결과', author: '' }] })`);
  await settle();
  assert.doesNotMatch(panelText(a), /너무 늦은 결과/);
  a.click('#panel .sj-fail [data-act=sajuKey]');
  a.ev(`__wait[1]({ items: [{ title: '다시 찾은 책', author: '' }] })`);
  await settle();
  assert.match(panelText(a), /다시 찾은 책/);
  fin(a);
});

test('사주 처방전 이미지: 내려받은 뒤에는 알려 주고, 잠깐 동안은 또 받지 않는다', async () => {
  const a = sajuTrial();
  const got = rxStub(a);
  sajuRxOpen(a);
  await rxShareClick(a);
  assert.match(toastText(a), /이미지를 저장했어요/);
  await sleepMs(200);
  await rxShareClick(a);
  assert.equal(got.downloads.length, 1);
  await sleepMs(1500);
  await rxShareClick(a);
  assert.equal(got.downloads.length, 2, '조금 뒤에는 다시 받을 수 있어요');
  fin(a);
});

test('사주 처방전 이미지: 공유 창이 끝나지 않아도 얼마 뒤 다시 누를 수 있고, 저절로 내려받거나 알리지 않는다', async () => {
  const a = sajuTrial();
  const got = rxStub(a, 'ok');
  a.ev(`window.__shares = []; navigator.share = () => new Promise((ok, no) => window.__shares.push({ ok, no })); SAJU_SHARE_LOCK_MS = 300;`);
  sajuRxOpen(a);
  await rxShareClick(a);
  await rxShareClick(a);
  assert.equal(a.ev('__shares.length'), 1, '처음에는 연타를 막아요');
  await sleepMs(300);
  assert.equal(got.downloads.length, 0);
  assert.equal(toastText(a), '');
  await rxShareClick(a);
  assert.equal(a.ev('__shares.length'), 2);
  // 버려 둔 앞 공유가 뒤늦게 실패해도 새로 누른 것과 겹쳐 내려받지 않고, 새 실행의 잠금도 풀지 않는다
  a.ev(`__shares[0].no(Object.assign(new Error('x'), { name: 'NotAllowedError' }))`);
  await settle();
  assert.equal(got.downloads.length, 0);
  await rxShareClick(a);
  assert.equal(a.ev('__shares.length'), 2);
  // 앞 공유 창이 아직 열려 있다고 브라우저가 거절하면(InvalidStateError) 사용자가 누른 것은 내려받기로 돕는다
  a.ev(`__shares[1].no(Object.assign(new Error('x'), { name: 'InvalidStateError' }))`);
  await settle();
  assert.equal(got.downloads.length, 1);
  fin(a);
});

test('사주방 초점: 키워드를 누르고 다시 그려도 그 버튼에, 담아서 버튼이 없어지면 창 제목에 둔다', async () => {
  const a = sajuTrial();
  sajuStub(a);
  sajuYear(a);
  const q = sajuKeys(a)[1].dataset.q;
  press(a, `#panel [data-act=sajuKey][data-q="${q}"]`);
  assert.equal(active(a).dataset.q, q, '찾는 중');
  await settle();
  assert.equal(active(a).dataset.q, q, '결과를 그린 뒤');
  press(a, '#panel [data-act=sajuAdd][data-i="0"]');
  onHeading(a, '사주방');
  a.ev('renderPanel()');
  onHeading(a, '사주방');
  fin(a);
});

test('사주방 초점: 창 밖에 있던 초점은 뒤에서 다시 그려도 가져오지 않고, 입력하던 칸은 그대로다', async () => {
  const a = sajuTrial();
  a.click('#panel [data-act=sajuGo][data-to=year]');
  const date = a.doc.getElementById('sjDate');
  date.value = BIRTH;
  date.focus();
  a.ev('renderPanel()');
  assert.equal(active(a), date);
  assert.equal(date.value, BIRTH);
  a.click('#panel [data-act=sajuSubmit]');
  a.doc.activeElement.blur();
  a.ev('renderPanel()');
  assert.equal(active(a), a.doc.body);
  fin(a);
});

test('사주방 초점: 서버에 담은 뒤에도 창 안에 남는다', async () => {
  const { a } = await sajuServer();
  sajuStub(a);
  sajuYear(a);
  await settle();
  await sajuSearch(a);
  press(a, '#panel [data-act=sajuAdd][data-i="0"]');
  await settle();
  onHeading(a, '사주방');
  fin(a);
});

test('사주 궁합 초점: 결과가 그려진 뒤에도 제목에, [친구 창으로]를 누르면 그 [궁합] 버튼에 둔다', async () => {
  const { srv, a } = await sajuFr();
  a.ev(`openFriends('list')`);
  await settle();
  const pid = srv.users.bob.publicId;
  press(a, `#panel [data-act=frMatch][data-pid="${pid}"]`);
  await settle();
  onHeading(a, '친구 독서 궁합');
  press(a, '#panel [data-act=frMatchBack]');
  assert.equal(active(a).dataset.act, 'frMatch');
  assert.equal(active(a).dataset.pid, pid);
  fin(a);
});

test('사주 궁합: 기간이 지난 뒤 오류 화면의 [다시 시도]를 누르면 안내하고 친구 목록으로 나온다', async () => {
  const { a, open } = await sajuUnsavedMatch();
  open();
  await settle();
  await settle();
  assert.ok(a.doc.querySelector('#panel .err'));
  sajuNow(a, '2027-03-01T00:00:00+09:00');
  press(a, '#panel .err + [data-act=frMatch]');
  assert.match(toastText(a), /사주방 이벤트가 끝났어요/);
  assert.equal(a.ev('!!panelView.match'), false);
  assert.equal(a.doc.querySelector('#panel .err'), null);
  assert.ok(sajuRow(a, '밥'));
  onHeading(a, '친구');
  fin(a);
});

// PUT /me/saju의 첫 요청만 답이 오지 않게 한다. 보낸 토큰과 본문을 돌려준다
const sajuHangPut = (a) => {
  const send = a.w.fetch;
  const hung = [];
  a.w.fetch = (url, init) => {
    if (init.method === 'PUT' && url.endsWith('/me/saju') && !hung.length) {
      hung.push({ auth: init.headers.Authorization, body: JSON.parse(init.body) });
      return new Promise(() => {});
    }
    return send(url, init);
  };
  return hung;
};

test('사주방: 저장 답이 오지 않으면 시간이 지나 풀리고, 창을 다시 열면 또 보낸다', async () => {
  const { a, srv } = await sajuServer();
  a.ev('SAJU_WAIT_MS = 30');
  sajuHangPut(a);
  sajuYear(a);
  await sleepMs(80);
  assert.equal(a.ev('SJ.saving'), null);
  assert.equal(a.ev('SJ.saved'), false);
  a.ev('openSaju()');
  await settle();
  assert.equal(a.ev('SJ.saved'), true);
  assert.ok(srv.users.alice.saju);
  fin(a);
});

test('사주방: 답 없는 저장 중에 계정이 바뀌면 새 계정에는 새 계정의 결과만 보낸다', async () => {
  const { a, srv } = await sajuServer();
  const bob = srv.seed('bob', '밥');
  a.ev('SAJU_WAIT_MS = 30');
  const hung = sajuHangPut(a);
  sajuYear(a);
  a.ev(`sajuReset(); API.setToken('${bob}'); openSaju()`);
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuSubmit(a, '2000-01-01', '6');
  await sleepMs(80);
  assert.deepEqual(srv.users.bob.saju, { dayElement: 'EARTH', lackingElement: 'METAL' });
  assert.equal(srv.users.alice.saju, undefined);
  assert.notEqual(hung[0].auth, 'Bearer ' + bob);
  assert.equal(a.ev('SJ.saved'), true);
  fin(a);
});

test('사주방 궁합: 저장 답이 오지 않으면 시간이 지나 오류와 [다시 시도]', async () => {
  const { a, open } = await sajuUnsavedMatch();
  a.ev('SAJU_WAIT_MS = 30');
  sajuHangPut(a);
  open();
  await sleepMs(80);
  assert.match(a.doc.querySelector('#panel .err').textContent, /저장하지 못했어요/);
  fin(a);
});

test('사주 계산: 관계 다섯·채움 없음·시간 모름·월 경계(1/6, 12/7)·오늘 기준 기간', () => {
  const a = load();
  const j = (c) => JSON.parse(a.ev(`JSON.stringify(${c})`));
  const match = (day) => j(`sajuMatch({day:'WOOD',lacking:'FIRE'},{day:'${day}',lacking:'FIRE'})`);
  for (const [day, kind] of [['WOOD', 'SAME'], ['EARTH', 'I_RULE'], ['METAL', 'THEY_RULE'], ['WATER', 'THEY_GIVE']])
    assert.deepEqual(match(day), { kind, fill: false }, day);
  assert.deepEqual(j("sajuResult('2000-01-01',null)"), { day: 'EARTH', lacking: 'METAL' });
  assert.deepEqual(j("sajuPillars('2027-01-05',null)").month, [6, 0]);
  assert.deepEqual(j("sajuPillars('2027-01-06',null)").month, [7, 1]);
  assert.deepEqual(j("sajuPillars('2027-12-06',null)").month, [7, 11]);
  assert.deepEqual(j("sajuPillars('2027-12-07',null)").month, [8, 0]);
  sajuNow(a, '2027-02-28T23:59:00+09:00');
  assert.equal(a.ev('sajuOpen()'), true);
  sajuNow(a, '2027-03-01T00:00:00+09:00');
  assert.equal(a.ev('sajuOpen()'), false);
  fin(a);
});

test('사주방 담기(서버): 저장에 실패하면 서버 문구를 알리고 책을 담지 않으며 다시 누를 수 있다', async () => {
  const { a, srv } = await sajuServer();
  sajuStub(a);
  sajuYear(a);
  await settle();
  await sajuSearch(a);
  srv.down = true;
  a.click('#panel [data-act=sajuAdd][data-i="0"]');
  await settle();
  assert.match(toastText(a), /서버에 연결할 수 없어요/);
  assert.equal(a.state().later.length, 0);
  srv.down = false;
  a.click('#panel [data-act=sajuAdd][data-i="0"]');
  await settle();
  assert.equal(a.state().later.length, 1);
  fin(a);
});

test('사주 궁합: 다른 사람으로 바꾸거나 창을 닫은 뒤에 온 답은 버린다', async () => {
  const { srv, a } = await sajuFr();
  srv.users.alice.saju = SJ_MINE;
  srv.users.bob.saju = SJ_BOB;
  a.ev(`openFriends('list')`);
  await settle();
  const send = a.w.fetch;
  let release;
  const gate = new Promise((r) => (release = r));
  a.w.fetch = async (url, init) => {
    if (url.includes(srv.users.bob.publicId)) await gate;
    return send(url, init);
  };
  a.click(`#panel [data-act=frMatch][data-pid="${srv.users.bob.publicId}"]`);
  a.click('#panel [data-act=frMatchBack]');
  await openMatch(a, srv.users.carol.publicId);
  release();
  await settle();
  assert.match(panelText(a), /다람/);
  assert.match(panelText(a), /아직 운세를 보지 않았어요/);
  a.click('#panel [data-act=frMatchBack]');
  let release2;
  const gate2 = new Promise((r) => (release2 = r));
  a.w.fetch = async (url, init) => (url.includes('/lookup') && (await gate2), send(url, init));
  a.click(`#panel [data-act=frMatch][data-pid="${srv.users.bob.publicId}"]`);
  a.click('#panel [data-act=close]');
  release2();
  await settle();
  assert.equal(a.ev('panelOpen'), null);
  assert.equal(a.doc.getElementById('panel').textContent, '');
  fin(a);
});

test('사주 처방전 카드: 위에서 아래로 그리는 글과 한자', async () => {
  const a = sajuTrial();
  const got = rxStub(a);
  sajuRxOpen(a);
  await rxShareClick(a);
  const lacking = a.ev(`sajuResult('${BIRTH}', null).lacking`);
  const rx = JSON.parse(a.ev(`JSON.stringify(SAJU_RX.${lacking})`));
  const name = a.ev(`SAJU_EL_NAME.${lacking}`);
  assert.deepEqual(got.texts, [
    '책 처방전', '부족한 기운', name.at(-2), name, rx.line, '복용법', rx.dose, '추천 키워드',
    rx.keywords.map((k) => '#' + k).join('  '), '재미로 보는 운세예요', 'readingroom.duckdns.org',
  ].flatMap((t) => (t === rx.line || t === rx.dose ? wrap(t) : [t])));
  fin(a);
});
// rxStub의 measureText(글자당 30)로 800을 넘으면 낱말 단위로 줄이 바뀐다
const wrap = (text) =>
  text.split(' ').reduce((lines, w) => {
    const last = lines.at(-1);
    if (last && (last + ' ' + w).length * 30 > 800) lines.push(w);
    else lines[lines.length - 1] = last ? last + ' ' + w : w;
    return lines;
  }, ['']);

test('사주방 책 찾기: 시간 한도는 예비 검색(7초 + 7초)보다 길다', () => {
  const a = load();
  assert.ok(a.ev('SAJU_SEARCH_MS') >= 15000);
  fin(a);
});

// PUT /me/saju의 첫 요청을 붙잡아 둔다. release(): 늦게 서버에 닿는다
const sajuSlowPut = (a) => {
  const send = a.w.fetch;
  let release,
    held = false;
  const gate = new Promise((ok) => (release = ok));
  a.w.fetch = async (url, init) => {
    if (init.method === 'PUT' && url.endsWith('/me/saju') && !held) {
      held = true;
      await gate;
    }
    return send(url, init);
  };
  return () => release();
};
const SJ_NEW = { dayElement: 'EARTH', lackingElement: 'METAL' }; // 2000-01-01 오시

test('사주방: 시간이 지난 저장이 늦게 서버에 닿으면 지금 결과를 다시 보낸다', async () => {
  const { a, srv } = await sajuServer();
  a.ev('SAJU_WAIT_MS = 30');
  const release = sajuSlowPut(a);
  sajuYear(a);
  await sleepMs(80);
  a.click('#panel [data-act=sajuAgain]');
  sajuSubmit(a, '2000-01-01', '6');
  await settle();
  assert.deepEqual(srv.users.alice.saju, SJ_NEW);
  release(); // 옛 결과가 새 결과를 덮는다
  await settle();
  await settle();
  assert.deepEqual(srv.users.alice.saju, SJ_NEW);
  assert.equal(a.ev('SJ.saved'), true);
  assert.equal(sajuPuts(srv).length, 3);
  fin(a);
});

test('사주방: 새 저장을 보내는 중에 옛 저장이 닿으면 끝난 뒤 한 번 더 보낸다', async () => {
  const { a, srv } = await sajuServer();
  a.ev('SAJU_WAIT_MS = 300');
  const release = sajuSlowPut(a);
  sajuYear(a);
  await sleepMs(350);
  // 새 요청은 서버에 먼저 적히고 답만 늦게 온다
  const send = a.w.fetch;
  let answer,
    held = false;
  const gate = new Promise((ok) => (answer = ok));
  a.w.fetch = async (url, init) => {
    const res = await send(url, init);
    if (init.method === 'PUT' && !held) {
      held = true;
      await gate;
    }
    return res;
  };
  a.click('#panel [data-act=sajuAgain]');
  sajuSubmit(a, '2000-01-01', '6');
  await settle();
  release();
  await settle();
  answer();
  await settle();
  await settle();
  assert.deepEqual(srv.users.alice.saju, SJ_NEW);
  assert.equal(a.ev('SJ.saved'), true);
  fin(a);
});

test('사주방: 답만 늦은 저장은 되풀이해 보내지 않고, 계정이 바뀐 뒤에 닿아도 다시 보내지 않는다', async () => {
  const { a, srv } = await sajuServer();
  a.ev('SAJU_WAIT_MS = 30');
  let release = sajuSlowPut(a);
  sajuYear(a);
  await sleepMs(80);
  release(); // 지금 결과와 같은 값
  await settle();
  assert.equal(sajuPuts(srv).length, 1);
  a.ev('sajuReset(); openSaju()');
  release = sajuSlowPut(a);
  sajuYear(a);
  await sleepMs(80);
  const bob = srv.seed('bob', '밥');
  a.ev(`sajuReset(); API.setToken('${bob}'); openSaju()`);
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuSubmit(a, '2000-01-01', '6');
  await settle();
  const n = sajuPuts(srv).length;
  release();
  await settle();
  assert.equal(sajuPuts(srv).length, n + 1, '붙잡혀 있던 요청만 닿아요');
  assert.deepEqual(srv.users.bob.saju, SJ_NEW);
  fin(a);
});

for (const path of ['/friends/lookup', '/me/saju']) {
  test(`사주방 궁합: ${path} 답이 오지 않으면 시간이 지나 오류와 [다시 시도]`, async () => {
    const { srv, a } = await sajuFr();
    srv.users.alice.saju = SJ_MINE;
    srv.users.bob.saju = SJ_BOB;
    a.ev(`openFriends('list'); SAJU_WAIT_MS = 30`);
    await settle();
    const send = a.w.fetch;
    a.w.fetch = (url, init) => (url.includes(path) ? new Promise(() => {}) : send(url, init));
    a.click(`#panel [data-act=frMatch][data-pid="${srv.users.bob.publicId}"]`);
    await sleepMs(80);
    assert.match(a.doc.querySelector('#panel .err').textContent, /답이 없어요/);
    a.w.fetch = send;
    a.click('#panel .err + [data-act=frMatch]');
    await settle();
    assert.ok(a.doc.querySelector('#panel .card'));
    fin(a);
  });
}

// ---- 사주방 의견 반영 (결정 #153) ----
test('사주 처방전 이미지: 마우스를 쓰는 기기는 공유를 지원해도 바로 내려받고 알린다', async () => {
  const a = sajuTrial();
  const got = rxStub(a, 'AbortError');
  rxTouch(a, false);
  sajuRxOpen(a);
  assert.equal(a.doc.querySelector('#panel [data-act=sajuShare]').textContent, '이미지 저장');
  await rxShareClick(a);
  assert.equal(got.shares.length, 0);
  assert.equal(got.downloads.length, 1);
  assert.match(toastText(a), /이미지를 저장했어요/);
  fin(a);
});

test('사주 처방전 이미지: 터치 기기의 버튼은 [이미지 저장·공유]', () => {
  const a = sajuTrial();
  rxTouch(a);
  sajuRxOpen(a);
  assert.equal(a.doc.querySelector('#panel [data-act=sajuShare]').textContent, '이미지 저장·공유');
  fin(a);
});

const sajuFinds = (a, items) => {
  a.w.__items = items;
  a.ev('searchBooks = async () => ({ items: __items })');
};
const sajuBookOf = (title) => ({ title, author: '지은이', isbn: '', cover: '' });

test('사주 처방전: 키워드를 누르면 책을 찾아 담을 수 있고, 운세에서 찾은 다른 키워드 결과는 보이지 않는다', async () => {
  const a = sajuTrial();
  sajuFinds(a, [sajuBookOf('숲의 하루')]);
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuSubmit(a, BIRTH);
  const rxKeys = JSON.parse(a.ev(`JSON.stringify(SAJU_RX[sajuResult('${BIRTH}', null).lacking].keywords)`));
  const other = [...a.doc.querySelectorAll('#panel [data-act=sajuKey]')].find((b) => !rxKeys.includes(b.dataset.q));
  other.click();
  await settle();
  assert.match(panelText(a), /숲의 하루/);
  a.click('#panel [data-act=sajuHome]');
  a.click('#panel [data-act=sajuGo][data-to=rx]');
  assert.doesNotMatch(panelText(a), /숲의 하루/);
  const keys = [...a.doc.querySelectorAll('#panel [data-act=sajuKey]')];
  assert.deepEqual(keys.map((b) => b.dataset.q), rxKeys);
  keys[0].click();
  await settle();
  a.click('#panel [data-act=sajuAdd][data-i="0"]');
  assert.equal(a.state().later.length, 1);
  assert.equal(a.state().later[0].title, '숲의 하루');
  fin(a);
});

test('사주방 책 찾기: 교재·수험서는 빼고, 비슷한 글자의 일반 책은 남긴다. 다 빠지면 다시 시도', async () => {
  const a = sajuTrial();
  a.click('#panel [data-act=sajuGo][data-to=year]');
  sajuSubmit(a, BIRTH);
  const drop = [
    '어린이를 위한 초등 매일 글쓰기의 힘: 영어한줄쓰기',
    '2026 시대에듀 한국실용글쓰기 실제 기출로 끝내기',
    '표현력 문제집',
    '한식조리 실기 한 권',
  ].map(sajuBookOf);
  const keep = ['글쓰기의 최전선', '고등어를 금하노라', '사실기록의 즐거움', '이야기출판사의 하루', '필기구 산책'];
  sajuFinds(a, [...drop, ...keep.map(sajuBookOf)]);
  const key = () => a.doc.querySelector('#panel [data-act=sajuKey]');
  key().click();
  await settle();
  assert.deepEqual([...a.doc.querySelectorAll('#panel .sj-book b')].map((b) => b.textContent), keep);
  a.ev('SJ.find = null');
  sajuFinds(a, drop);
  key().click();
  await settle();
  assert.match(panelText(a), /지금은 찾지 못했어요/);
  assert.equal(a.doc.querySelector('#panel .sj-fail [data-act=sajuKey]').textContent, '다시 시도');
  fin(a);
});

test('사주 결과 배지: 글자만 읽어도 두 항목이 붙지 않는다', () => {
  const a = sajuTrial();
  a.ev(`document.body.insertAdjacentHTML('beforeend', '<div id="bt">' + sajuBadge({ saju: { dayElement: 'WOOD', lackingElement: 'FIRE' } }) + '</div>')`);
  assert.match(a.doc.getElementById('bt').textContent, /\S\s+부족한 기운/);
  fin(a);
});
