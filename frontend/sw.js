// 서비스 워커: 서버 푸시(웹 푸시)를 받아 알림을 띄우고, 알림을 누르면 그 화면(스탠드 창·창문)을 연다 (결정 #126).
// 본문은 서버가 {type, title, body, screen, refId}로 보낸다 (docs/DATA_API.md). 이 파일은 사이트 루트(/sw.js)에 있어야 모든 화면을 다룬다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// 페이지가 열려 있을 때 띄우는 알림(app.js notify)과 같은 tag를 써서 같은 알림이 두 번 뜨지 않게 한다
const TAGS = { CHECK: () => 'check', CONFIRM: () => 'confirm', ROOM_OPEN: (id) => 'room-' + id, ROOM_EXPIRE: (id) => 'expire-' + id };

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch (err) {}
  const tag = (TAGS[d.type] || (() => d.type || 'rr'))(d.refId);
  e.waitUntil(self.registration.showNotification(d.title || '독서 공유방', { body: d.body || '', tag, data: { screen: d.screen || '' } }));
});

// 열려 있는 창이 있으면 그 창에 알리고, 없으면 새 창을 연다(주소 끝 #open=화면 으로 push.js가 연다)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const screen = (e.notification.data && e.notification.data.screen) || '';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      if (list.length) {
        list[0].postMessage({ type: 'open', screen });
        return list[0].focus();
      }
      return self.clients.openWindow('/#open=' + screen);
    }),
  );
});
