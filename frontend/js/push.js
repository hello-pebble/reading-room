// 서버 푸시 받기 (결정 #126): 알림을 허용한 기기를 서비스 워커(sw.js)에 등록하고 그 구독을 서버에 올린다.
// 서버 연결 모드에서만 하고, 브라우저가 지원하지 않거나 서버에 키가 없으면(503) 조용히 건너뛴다.
// 페이지를 열어 둔 동안의 알림은 app.js의 notify()가 그대로 맡는다.
const PUSH_SCREENS = { LAMP: 'lamp', WINDOW: 'window' }; // 서버 push의 screen → 열 창 (docs/DATA_API.md)
let pushListening = false;
// 이 기기의 구독이 서버에 올라가 있으면 true. 그동안 스탠드 알림(60분 확인·확인 필요)은 서버 푸시가 맡고 화면은 따로 띄우지 않는다
// (판단을 서버 하나로: 화면의 시계로 따로 알리면 어긋나거나 두 번 뜬다, 결정 #127). 구독이 없거나 서버에 키가 없으면 false라 화면이 그대로 알린다.
let pushActive = false;

function pushSupported() {
  return API.enabled && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
// 서버가 주는 공개키(base64url)를 구독에 쓰는 바이트로
function pushKeyBytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
function pushOpen(screen) {
  const f = PUSH_SCREENS[String(screen).toUpperCase()];
  if (f) openF(f);
}
// 알림을 눌러 새로 열린 창: 주소 끝 #open=창문 같은 표시를 한 번 열고 지운다
function pushOpenFromHash() {
  const m = /^#open=(\w+)$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  pushOpen(m[1]);
}
// 로그인할 때마다 부른다: 이미 있는 구독은 그대로 두고 서버에 다시 알린다 (같은 기기에서 계정이 바뀌면 이 계정으로 옮겨 온다)
async function ensurePush() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  try {
    if (!pushListening) {
      pushListening = true;
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'open') pushOpen(e.data.screen); // 열려 있는 창에서 알림을 눌렀을 때
      });
    }
    await navigator.serviceWorker.register('/sw.js');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { publicKey } = await API.get('/me/push-key');
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKeyBytes(publicKey) });
    }
    await API.post('/me/push-subscription', sub.toJSON());
    pushActive = true;
    if (panelOpen === 'lamp') renderPanel(); // 열려 있는 스탠드 창의 알림 문구를 바로 바꾼다
  } catch (e) {} // 키 없음·거절·오프라인: 다음 접속 때 다시 한다
}
// 로그아웃 때: 이 기기의 구독을 서버와 브라우저에서 지운다 (다음에 쓰는 사람에게 이 계정 알림이 가지 않게). 토큰을 지우기 전에 부른다
async function dropPush() {
  pushActive = false;
  if (!pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && (await reg.pushManager.getSubscription());
    if (!sub) return;
    await API.del('/me/push-subscription?endpoint=' + encodeURIComponent(sub.endpoint));
    await sub.unsubscribe();
  } catch (e) {}
}
