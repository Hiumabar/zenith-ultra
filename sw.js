
const VERSION = 'v4';

const CACHE = {
    CORE: `zenith-core-${VERSION}`,
    STATIC: `zenith-static-${VERSION}`,
    API: `zenith-api-${VERSION}`
};

const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json'
];

// Domain eksternal yang memang digunakan Zenith.
const ALLOWED_EXTERNAL_HOSTS = [
    'cdnjs.cloudflare.com',
    'cdn.jsdelivr.net',
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'i.ibb.co.com'
];

const MAX_STATIC_ENTRIES = 80;
const MAX_API_ENTRIES = 10;

// ==========================================
// 1. INSTALL
// ==========================================

self.addEventListener('install', event => {
    event.waitUntil(
        (async () => {
            const cache = await caches.open(CACHE.CORE);

            await cache.addAll(CORE_ASSETS);

            await self.skipWaiting();

            console.log('[Zenith] Core installed.');
        })()
    );
});

// ==========================================
// 2. ACTIVATE
// ==========================================

self.addEventListener('activate', event => {
    event.waitUntil(
        (async () => {
            const keys = await caches.keys();

            await Promise.all(
                keys.map(key => {
                    // Hanya hapus cache milik Zenith.
                    if (
                        key.startsWith('zenith-') &&
                        !Object.values(CACHE).includes(key)
                    ) {
                        return caches.delete(key);
                    }
                })
            );

            await self.clients.claim();

            console.log('[Zenith] Service Worker activated.');
        })()
    );
});

// ==========================================
// 3. CACHE MANAGEMENT
// ==========================================

async function limitCache(cacheName, maxEntries) {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();

    if (keys.length > maxEntries) {
        const excess = keys.length - maxEntries;

        await Promise.all(
            keys.slice(0, excess).map(request =>
                cache.delete(request)
            )
        );
    }
}

async function saveCache(cacheName, request, response, limit) {
    if (
        !response ||
        !response.ok ||
        response.type === 'opaque' ||
        response.type === 'opaqueredirect'
    ) {
        return;
    }

    const cache = await caches.open(cacheName);

    await cache.put(request, response.clone());

    await limitCache(cacheName, limit);
}

// ==========================================
// 4. CACHE FIRST
// ==========================================

async function cacheFirst(request) {
    const cached = await caches.match(request);

    if (cached) return cached;

    const response = await fetch(request);

    if (response.ok) {
        await saveCache(
            CACHE.STATIC,
            request,
            response,
            MAX_STATIC_ENTRIES
        );
    }

    return response;
}

// ==========================================
// 5. NETWORK FIRST
// ==========================================

async function networkFirst(request, cacheName, limit) {
    try {
        const response = await fetch(request);

        if (response.ok) {
            await saveCache(
                cacheName,
                request,
                response,
                limit
            );
        }

        return response;

    } catch (error) {
        const cached = await caches.match(request);

        if (cached) return cached;

        throw error;
    }
}

// ==========================================
// 6. NAVIGATION FALLBACK
// ==========================================

async function navigationHandler(request) {
    try {
        const response = await fetch(request);

        if (response.ok) {
            const cache = await caches.open(CACHE.CORE);

            await cache.put(
                './index.html',
                response.clone()
            );
        }

        return response;

    } catch (error) {
        const cached = await caches.match('./index.html');

        if (cached) return cached;

        return new Response(
            'Zenith Ultra is currently unavailable offline.',
            {
                status: 503,
                headers: {
                    'Content-Type': 'text/plain; charset=utf-8'
                }
            }
        );
    }
}

// ==========================================
// 7. FETCH ROUTER
// ==========================================

self.addEventListener('fetch', event => {
    const request = event.request;

    // Hanya tangani GET.
    // POST Contact Form tidak boleh masuk cache.
    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    // Jangan tangani extension atau protokol non-HTTP.
    if (
        url.protocol !== 'http:' &&
        url.protocol !== 'https:'
    ) return;

    // Navigasi halaman.
    if (request.mode === 'navigate') {
        event.respondWith(navigationHandler(request));
        return;
    }

    // Same-origin resources.
    if (url.origin === self.location.origin) {
        event.respondWith(
            cacheFirst(request).catch(async () => {
                return new Response(
                    'Resource unavailable offline.',
                    { status: 503 }
                );
            })
        );

        return;
    }

    // External API.
    if (url.hostname === 'open.er-api.com') {
        event.respondWith(
            networkFirst(
                request,
                CACHE.API,
                MAX_API_ENTRIES
            ).catch(() => {
                return new Response(
                    JSON.stringify({
                        result: 'error',
                        error: 'offline'
                    }),
                    {
                        status: 503,
                        headers: {
                            'Content-Type': 'application/json'
                        }
                    }
                );
            })
        );

        return;
    }

    // Whitelisted external assets.
    if (ALLOWED_EXTERNAL_HOSTS.includes(url.hostname)) {
        event.respondWith(
            cacheFirst(request).catch(() => {
                return new Response('', {
                    status: 503
                });
            })
        );

        return;
    }

    // External domains lain dibiarkan menggunakan browser.
});

console.log('[Zenith] Optimized SW loaded:', VERSION);
