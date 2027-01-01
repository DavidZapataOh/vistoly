/* Vistoly service worker: offline shell and static public assets only.
 * Sensitive visa routes, APIs, and authenticated responses are never cached.
 */
const CACHE_VERSION = "vistoly-pwa-v1";
const PRECACHE_URLS = [
  "/offline",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

const EXCLUDED_PREFIXES = [
  "/api/",
  "/cuenta",
  "/entrar",
  "/pasaporte",
  "/expediente",
  "/ds160",
  "/grupo",
  "/radar",
  "/checkout",
  "/agencia",
  "/a/",
  "/auth/",
  "/ingest/",
];

function isExcludedPath(pathname) {
  return EXCLUDED_PREFIXES.some((prefix) => {
    if (prefix.endsWith("/")) return pathname.startsWith(prefix);
    return pathname === prefix || pathname.startsWith(prefix + "/");
  });
}

function isStaticAsset(pathname) {
  return pathname.startsWith("/_next/static/") || pathname.startsWith("/icons/");
}

function isSensitiveResponse(response) {
  if (!response) return true;
  const cacheControl = response.headers.get("Cache-Control") || "";
  if (/private|no-store/i.test(cacheControl)) return true;
  if (response.headers.has("Set-Cookie")) return true;
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (isExcludedPath(url.pathname)) return;
  if (request.headers.has("Authorization")) return;

  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(request);
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok && !isSensitiveResponse(response)) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      }),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match("/offline");
        return cached || Response.error();
      }),
    );
  }
});
