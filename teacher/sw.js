// Service worker of the teacher app (/teacher/): push notifications for new official results + offline shell.
const CACHE = 'ict-teacher-v1';
const SHELL = ['/teacher/', '/teacher/manifest.webmanifest', '/teacher/icons/icon-192.png', '/teacher/icons/badge-96.png', '/favicon.svg'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// The page always comes from the network when online (so updates show at once) and from the cache when offline.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).then(res => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put('/teacher/', copy)); }
      return res;
    }).catch(() => caches.match('/teacher/')));
    return;
  }
  if (SHELL.includes(url.pathname)) event.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});

const num = v => (v == null ? '–' : String(+(+v).toFixed(2)));
function render(d) {
  const score = num(d.total20), pct = (+d.total20 || 0) / 20;
  const medal = pct >= 0.9 ? '🏆' : pct >= 0.75 ? '🌟' : pct >= 0.5 ? '✅' : '📉';
  const time = new Date(d.ts || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const lines = [];
  if (d.type === 'test') lines.push('🔔 Test: this is how results will arrive.');
  if (d.again) lines.push('🔁 Submitted again (new mark)');
  lines.push(`From Grade ${d.grade} · ${d.cls} · at ${time}`);
  lines.push(`MCQ ${num(d.sm)}/5 · T/F ${num(d.st)}/4 · Opinion ${num(d.so)}/3 · Practical ${num(d.sp)}/4`);
  const flags = [];
  if (d.exits) flags.push(`left full screen ${d.exits}×`);
  if (d.away) flags.push(`left the page ${d.away}×`);
  if (flags.length) lines.push('⚠ ' + flags.join(' · '));
  return { title: `${medal} ${d.name} got ${score}/20`, body: lines.join('\n') };
}
async function updateBadge() {
  try {
    const open = await self.registration.getNotifications();
    if (!self.navigator.setAppBadge) return;
    if (open.length) await self.navigator.setAppBadge(open.length); else await self.navigator.clearAppBadge();
  } catch (e) {}
}

self.addEventListener('push', event => {
  let d;
  try { d = event.data ? event.data.json() : null } catch (e) { d = null }
  if (!d || !d.name) d = { type: 'result', name: 'A student', grade: '', cls: '', total20: null, ts: Date.now() };
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const watching = windows.some(c => c.visibilityState === 'visible');
    const { title, body } = render(d);
    const options = {
      body, tag: 'ict-' + (d.id || Date.now()), renotify: true, timestamp: d.ts || Date.now(),
      icon: '/teacher/icons/icon-192.png', badge: '/teacher/icons/badge-96.png',
      data: { url: '/teacher/' + (d.id && d.type !== 'test' ? '?r=' + encodeURIComponent(d.id) : ''), id: d.id },
      actions: [{ action: 'open', title: 'Open results' }]
    };
    // Every push must show a notification (Safari cancels the subscription otherwise). It is quiet when the app is open.
    if (watching) options.silent = true; else options.vibrate = [120, 60, 120];
    await self.registration.showNotification(title, options);
    windows.forEach(c => c.postMessage({ type: 'ict-result', id: d.id }));
    await updateBadge();
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = new URL(data.url || '/teacher/', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = windows.find(c => new URL(c.url).pathname.startsWith('/teacher/'));
    if (app) { await app.focus(); app.postMessage({ type: 'ict-open', id: data.id }); }
    else await self.clients.openWindow(url);
    await updateBadge();
  })());
});
self.addEventListener('notificationclose', event => { event.waitUntil(updateBadge()) });

// The browser can renew a subscription by itself: send the new one, using the old endpoint as proof.
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    const old = event.oldSubscription;
    let sub = event.newSubscription;
    if (!sub) {
      const info = await fetch('/api/push').then(r => r.json());
      if (!info.publicKey) return;
      const raw = atob(info.publicKey.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((info.publicKey.length + 3) % 4));
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0)) });
    }
    if (old && old.endpoint) {
      await fetch('/api/push?action=rotate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oldEndpoint: old.endpoint, subscription: sub.toJSON() }) });
    }
  })());
});
