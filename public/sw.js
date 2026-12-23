// Heroes of Madness - PWA Service Worker
const CACHE_NAME = "hom-cache-v2";
const STATIC_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];

const OFFLINE_FALLBACK_HTML = `<!doctype html>
<html lang="th">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#050508" />
    <title>Offline - Heroes of Madness</title>
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100dvh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: calc(1.5rem + env(safe-area-inset-top, 0px)) calc(1.5rem + env(safe-area-inset-right, 0px)) calc(1.5rem + env(safe-area-inset-bottom, 0px)) calc(1.5rem + env(safe-area-inset-left, 0px));
        background: #050508;
        color: #f1f5f9;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        text-align: center;
      }
      .card {
        max-width: 380px;
        width: 100%;
        padding: 2rem 1.5rem;
        background: #101016;
        border: 2px solid #00d2ff;
        border-radius: 12px;
        box-shadow: 0 0 30px rgba(0, 210, 255, 0.2);
      }
      .icon { font-size: 2.5rem; margin-bottom: 0.75rem; }
      h1 {
        margin: 0 0 0.5rem;
        font-size: 1.25rem;
        letter-spacing: 0.05em;
        color: #ffd200;
      }
      p {
        margin: 0 0 1.5rem;
        font-size: 0.9rem;
        line-height: 1.6;
        color: #94a3b8;
      }
      button {
        min-height: 44px;
        padding: 0.75rem 1.5rem;
        border: 2px solid #00d2ff;
        border-radius: 8px;
        background: rgba(0, 210, 255, 0.14);
        color: #00d2ff;
        font-weight: 700;
        font-size: 0.9rem;
        cursor: pointer;
      }
      button:active { transform: scale(0.97); }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="icon" aria-hidden="true">📡</div>
      <h1>ไม่มีการเชื่อมต่ออินเทอร์เน็ต</h1>
      <p>ไม่สามารถโหลดหน้าเว็บได้ในขณะนี้ กรุณาตรวจสอบสัญญาณเน็ตแล้วลองกดรีโหลดอีกครั้ง</p>
      <button type="button" onclick="window.location.reload()">🔄 รีโหลดหน้า</button>
    </main>
  </body>
</html>`;

// 1. Install Event - Cache Core Assets
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        return cache.addAll(STATIC_ASSETS).catch((err) => {
          console.warn("[SW] Cache addAll warning:", err);
        });
      })
      .then(() => {
        // Activate immediately only on first-time install; otherwise wait for user/reload
        if (!self.registration.active) {
          return self.skipWaiting();
        }
      }),
  );
});

// 2. Activate Event - Clean Up Old Caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name)),
        );
      })
      .then(() => self.clients.claim()),
  );
});

// 3. Fetch Event - Same-Origin Strategies Only
self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Only intercept same-origin requests (skip Firestore, Auth, Fonts, external CDNs)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Skip API routes, Firebase auth handlers, HMR, and the service worker script itself
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/__/auth/") ||
    url.pathname.startsWith("/_next/webpack-hmr") ||
    url.pathname === "/sw.js"
  ) {
    return;
  }

  // Navigation requests (HTML): Network-first, fallback to cache or offline page
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedPage = await caches.match(request);
        if (cachedPage) return cachedPage;
        const cachedHome = await caches.match("/");
        if (cachedHome) return cachedHome;
        return new Response(OFFLINE_FALLBACK_HTML, {
          status: 503,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }),
    );
    return;
  }

  // Next.js hashed static assets: Cache-first
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(request).then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            networkResponse.type === "basic"
          ) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return networkResponse;
        });
      }),
    );
    return;
  }

  // Other same-origin static assets: Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.ok &&
            networkResponse.type === "basic"
          ) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    }),
  );
});

// 4. Push Event - Web Push Notification
self.addEventListener("push", (event) => {
  let data = {
    title: "⚔️ HEROES OF MADNESS",
    body: "มีอัปเดตใหม่ในสังเวียน!",
    url: "/",
    tag: "hom-general-notification",
  };

  if (event.data) {
    try {
      data = Object.assign(data, event.data.json());
    } catch {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    vibrate: [200, 100, 200, 100, 200],
    tag: data.tag || "hom-notification",
    renotify: true,
    data: {
      url: data.url || "/",
      timestamp: Date.now(),
    },
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

// 5. Notification Click Event - Focus or Open Window
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = event.notification.data?.url || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        // If an app window is already open, focus it
        for (const client of clientList) {
          if (client.url.includes(self.location.origin) && "focus" in client) {
            client.focus();
            if ("navigate" in client) {
              return client.navigate(targetUrl);
            }
            return client;
          }
        }
        // Otherwise open a new window
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      }),
  );
});

// 6. Message Event - Handle client commands (notifications, update, cache clear)
self.addEventListener("message", (event) => {
  if (!event.data) return;

  if (event.data.type === "SHOW_NOTIFICATION") {
    const { title, options } = event.data;
    self.registration.showNotification(title, {
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      vibrate: [200, 100, 200],
      ...options,
    });
  } else if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (event.data.type === "CLEAR_CACHE") {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .then(() => {
          if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ cleared: true });
          }
        }),
    );
  }
});
