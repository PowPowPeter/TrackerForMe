
Значок JS-файла
sw

const CACHE_NAME = 'gyllenhaal-protocol-v4';
const APP_SHELL = [
    './',
    './index.html',
    './manifest.json'
];
const EXTERNAL_PRECACHE = [
    'https://cdn.tailwindcss.com',
    'https://fonts.googleapis.com/css2?family=Inter:wght@100;400;500;600;700;800&family=JetBrains+Mono:wght@100;300;400;500;600;700&display=swap'
];

// Установка: кэшируем свежую оболочку приложения (в обход HTTP-кэша браузера) и внешнюю статику
self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        await Promise.all(
            APP_SHELL.map(async url => {
                const res = await fetch(new Request(url, { cache: 'reload' }));
                if (res && res.ok) {
                    await cache.put(url, res);
                }
            })
        );
        await Promise.allSettled(
            EXTERNAL_PRECACHE.map(async url => {
                try {
                    const req = new Request(url, { mode: 'no-cors' });
                    const res = await fetch(req);
                    if (res && (res.ok || res.type === 'opaque')) {
                        await cache.put(url, res);
                    }
                } catch (e) {}
            })
        );
        await self.skipWaiting();
    })());
});

// Активация: удаляем все старые версии кэша (включая v3) и сразу берём управление открытыми вкладками
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(
            keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
        );
        await self.clients.claim();
    })());
});

// Поддержка немедленной активации нового воркера со стороны страницы
self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// Перехват запросов: Network-first (no-cache) для HTML, Cache-first с обновлением для статики
self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // Не перехватываем GitHub API (облачная синхронизация Gist) и служебные схемы
    if (url.hostname === 'api.github.com') return;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    // 1. HTML-навигация (index.html): Network-first -> при офлайне мгновенно отдаём кэш
    if (req.mode === 'navigate' || (url.origin === self.location.origin && (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')))) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE_NAME);
            try {
                const netRes = await fetch(new Request(req, { cache: 'no-cache' }));
                if (netRes && netRes.ok) {
                    cache.put('./index.html', netRes.clone());
                }
                return netRes;
            } catch (e) {
                return (await cache.match(req))
                    || (await cache.match('./index.html'))
                    || (await cache.match('./'));
            }
        })());
        return;
    }

    // 2. Своя статика и CDN (Tailwind, Google Fonts): Cache-first + фоновое обновление
    const isSameOrigin = url.origin === self.location.origin;
    const isTrustedCdn = url.hostname === 'cdn.tailwindcss.com'
        || url.hostname === 'fonts.googleapis.com'
        || url.hostname === 'fonts.gstatic.com';

    if (isSameOrigin || isTrustedCdn) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE_NAME);
            const cached = await cache.match(req, { ignoreSearch: false });

            const fetchPromise = fetch(req).then(netRes => {
                if (netRes && (netRes.ok || netRes.type === 'opaque')) {
                    cache.put(req, netRes.clone());
                }
                return netRes;
            }).catch(() => null);

            if (cached) {
                event.waitUntil(fetchPromise);
                return cached;
            }

            const netRes = await fetchPromise;
            if (netRes) return netRes;
            return new Response('', { status: 504, statusText: 'Offline' });
        })());
    }
});
