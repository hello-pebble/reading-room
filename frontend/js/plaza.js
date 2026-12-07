// 마을 광장 대화 · 서버 연결 모드(?api=)에서는 서버에 쌓인 글을 함께 본다 (서버 연결 4단계). ?api가 없으면 아무것도 하지 않는다.
// 마을에 있는 동안 접속 인원과 같은 SSE 연결(GET /plaza/presence)로 새 글을 받는다. 연결될 때마다 최근 글을 다시 받아 빠진 글을 채운다(결정 #142).
// 글을 보내면 서버가 만든 글을 받은 뒤에 보여 준다: 글자 수·도배·같은 글 규칙은 서버가 정하고, 거절 문구를 그대로 보인다.
// 가짜 이웃(NPC)의 대사는 서버 연결 모드에 없다. 접속 인원은 광장에 있는 동안 GET /plaza/presence(SSE)로 받아 다른 사람을 광장에 세운다(결정 #91).
const PZ = { sending: false, ctl: null, people: null }; // people: 나를 뺀 접속자 (모르면 null)
let PRESENCE_RETRY = 3000; // 접속 인원 연결이 끊기면 다시 잇는 간격(ms)

const plazaFromServer = (m) => ({
  id: m.id,
  who: m.nickname,
  publicId: m.publicId, // 광장에 서 있는 사람 위에 말풍선을 띄울 때 찾는다 (결정 #91)
  text: m.content,
  ts: Date.parse(m.createdAt),
  at: m.createdAt,
  mine: !!S.user && m.publicId === S.user.publicId,
});
// 새로 온 글만 덧붙이고(번호로 거른다) 보이는 대화창을 맨 아래로 맞춘다
function plazaMerge(list, bubble = PZ.loaded) { // 광장에 들어서며 처음 받는 지난 글은 말풍선으로 다시 띄우지 않는다
  const fresh = list.map(plazaFromServer).filter((m) => !S.plaza.some((x) => x.id === m.id));
  if (!fresh.length) return;
  S.plaza = S.plaza.concat(fresh).sort((a, b) => a.id - b.id).slice(-60); // 밀어 준 글이 지난 글보다 먼저 올 수 있다
  if (bubble)
    fresh.forEach((m) => {
      if (!G3) return;
      if (m.mine) G3.say(-1, m.text);
      else {
        const i = (PZ.people || []).findIndex((p) => p.publicId === m.publicId);
        if (i >= 0) G3.say(i, m.text); // 광장에 서 있는 사람만 말풍선이 뜬다
      }
    });
  const lg = document.getElementById('pzLog');
  if (pzShown && lg) {
    const atEnd = lg.scrollHeight - lg.scrollTop - lg.clientHeight < 40 || fresh.some((m) => m.mine);
    lg.innerHTML = plazaLogHtml();
    if (atEnd) lg.scrollTop = lg.scrollHeight;
  }
}
// 최근 30개를 통째로 받는다. "마지막 글 이후"로 물으면 동시에 보낸 글 중 늦게 저장된 것을 놓칠 수 있다
async function plazaFetch() {
  if (!API.token) return;
  try {
    plazaMerge(await API.get('/plaza/messages'));
    PZ.loaded = true; // 첫 응답(지난 글) 뒤로 오는 글부터 말풍선을 띄운다 (광장이 비어 있었어도)
  } catch (e) {
    if (e.status !== 401) toastOnce(e.message); // 401은 로그인 창이 이미 처리한다
  }
}
// 같은 오류가 몇 초마다 계속 뜨지 않게 한 번만 알린다
let lastPlazaErr = '';
function toastOnce(msg) {
  if (msg === lastPlazaErr) return;
  lastPlazaErr = msg;
  toast(msg);
}

function plazaStart() {
  if (PZ.ctl) return;
  S.plaza = []; // 체험판 대사·지난 글 대신 서버의 글만 보인다
  PZ.loaded = false;
  lastPlazaErr = '';
  presenceConnect();
  document.getElementById('pzFind').hidden = false; // 닉네임으로 친구 찾기 (결정 #115)
}
function plazaStop() {
  presenceLeave();
  if (PZ.ctl) PZ.ctl.abort();
  PZ.ctl = null;
  presenceApply(null);
}

// 광장 접속 인원: 광장에 있는 동안 연결을 유지하고, 끊기면 잠시 뒤 다시 잇는다. 연결 자체가 "나는 광장에 있다"는 표시다.
// 연결마다 이름(c)을 붙여, 떠날 때 그 연결만 바로 빼 달라고 알린다(결정 #112). 끊긴 것을 서버가 알아챌 때까지 기다리면 수십 초가 걸린다
const presenceName = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
function presenceLeave() {
  if (PZ.conn && API.token) API.notify('/plaza/presence/leave?c=' + PZ.conn);
  PZ.conn = null;
}
window.addEventListener('pagehide', presenceLeave); // 탭을 닫거나 다른 주소로 갈 때
async function presenceConnect() {
  const ctl = (PZ.ctl = new AbortController());
  while (PZ.ctl === ctl && API.token) {
    try {
      PZ.conn = presenceName();
      let synced = false;
      await API.stream(
        '/plaza/presence?c=' + PZ.conn,
        (name, data) => {
          if (name === 'message') plazaMerge([data], true);
          if (name !== 'presence') return;
          presenceApply(data);
          if (!synced) plazaFetch(); // 연결된 뒤에 받아야 그 사이의 글이 빠지지 않는다
          synced = true;
        },
        ctl.signal,
      );
    } catch (e) {
      if (ctl.signal.aborted || e.status === 401) return; // 광장을 떠났거나 로그인 창이 처리한다
    }
    if (PZ.ctl === ctl) plazaFetch(); // 연결이 안 되는 동안에도 다시 잇는 간격마다 글은 보인다
    await new Promise((r) => setTimeout(r, PRESENCE_RETRY));
  }
}
// 명단(나 포함)을 받으면 나를 빼고 광장에 세우고, 대화창 제목의 인원을 맞춘다. null이면 비운다.
function presenceApply(list) {
  PZ.people = list ? list.filter((p) => !S.user || p.publicId !== S.user.publicId) : null;
  if (G3) G3.setPeople(PZ.people || []);
  if (typeof pzHeadText === 'function' && document.getElementById('pzHead')) pzHeadText();
}
// 로그인·계정을 바꿀 때: 다른 계정의 글 표시가 남지 않게 다시 시작한다
function plazaReset() {
  plazaStop();
  S.plaza = [];
  PZ.loaded = false;
  if (pzShown) plazaStart();
}

// 광장 안에서 보내기 (village.js의 plazaSend가 부른다)
async function serverPlazaSend(text) {
  if (PZ.sending) return;
  PZ.sending = true;
  const inp = document.getElementById('pz'),
    err = document.getElementById('pzE');
  try {
    plazaMerge([await API.post('/plaza/messages', { content: text })], true);
    err.textContent = '';
    inp.value = '';
    inp.focus();
  } catch (e) {
    err.textContent = e.message; // 쓰던 글은 그대로 둔다
  } finally {
    PZ.sending = false;
  }
}
