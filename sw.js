// Keeps a copy of the page so that it opens quickly, also on a weak connection.
const CACHE = 'qrstudio-v4';
// What is needed to open a code. Other pages and pictures are kept as they are visited.
const SHELL = [
  './', 'assets/styles.css', 'assets/app.js', 'assets/unlock.js', 'assets/online.js', 'assets/content.js', 'assets/release.js',
  'assets/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

/** The network answer, or a rejection after a few seconds so a silent server cannot stall the page. */
function fromNetwork(request) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 4000);
    fetch(request).then((response) => {
      clearTimeout(timer);
      if (response.ok) resolve(response);
      else reject(new Error('status ' + response.status));
    }, (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/download/')) return;
  // Online codes are never kept on the device: a withdrawn code must stay closed.
  if (url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fromNetwork(request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
      return response;
    }).catch(async () => {
      const saved = await caches.match(request, { ignoreSearch: true });
      if (saved) return saved;
      if (request.mode === 'navigate') return (await caches.match('./')) || Response.error();
      return fetch(request);
    }),
  );
});
