/* 星奇伙伴 Xingqi Buddy — Service Worker
 * 缓存策略：
 *   - install 预缓存核心文件（容错，非核心图片失败不中断安装）
 *   - assets/audio/manifest.json  Stale-While-Revalidate
 *   - assets/audio/*.mp3          Cache-First（首次播放后离线可听）
 *   - 其余同源 GET                Network-First 失败回退缓存
 *   - 导航请求                     Network-First 失败回退缓存的 index.html
 */
'use strict';

var CACHE_VERSION = 'xingqi-v3.2';
var CACHE_NAME = CACHE_VERSION;
var AUDIO_CACHE = 'xingqi-audio-v3';
var MANIFEST_CACHE = 'xingqi-manifest-v3';
var AUDIO_MANIFEST = 'assets/audio/manifest.json';

var SCOPE = self.registration.scope; // 例如 https://zaleqzzhang.github.io/xingqi-buddy/
var SCOPE_PATH = new URL(SCOPE).pathname; // 例如 /xingqi-buddy/

function absUrl(rel) {
  return new URL(rel, SCOPE).href;
}

var PRECACHE = [
  './',
  './index.html',
  './widget.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/knowledge.js',
  './js/engine.js',
  './js/voice.js',
  './js/app.js',
  './js/widget.js',
  './assets/images/hero-panorama.webp',
  './assets/images/mascot-main.webp',
  './assets/images/app-icon.webp',
  './assets/images/mode-explore.webp',
  './assets/images/mode-english.webp',
  './assets/images/mode-tutor.webp',
  './assets/images/mode-buddy.webp',
  './assets/images/topic-solar.webp',
  './assets/images/topic-blackhole.webp',
  './assets/images/topic-dinosaur.webp',
  './assets/images/topic-ocean.webp',
  './assets/images/topic-greatwall.webp',
  './assets/images/topic-volcano.webp',
  './assets/images/topic-rainforest.webp',
  './assets/images/topic-pyramid.webp',
  './assets/images/en-greeting.webp',
  './assets/images/en-restaurant.webp',
  './assets/images/en-zoo.webp',
  './assets/images/en-space.webp',
  './assets/images/en-shopping.webp',
  './assets/images/en-weather.webp'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    (function () {
      return caches.open(CACHE_NAME).then(function (cache) {
        return Promise.allSettled(
          PRECACHE.map(function (rel) {
            return cache.add(new Request(absUrl(rel), { cache: 'reload' }));
          })
        ).then(function (results) {
          var failed = results.filter(function (r) { return r.status === 'rejected'; });
          if (failed.length) {
            console.warn('[SW] 部分资源预缓存失败（非核心资源可忽略）:', failed.length, '项');
          }
          return self.skipWaiting();
        });
      });
    })()
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (key) {
            return key.indexOf('xingqi-') === 0 && key !== CACHE_NAME && key !== AUDIO_CACHE;
          })
          .map(function (key) { return caches.delete(key); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isCacheable(res) {
  return !!res && (res.status === 200 || res.status === 0 || res.type === 'opaque');
}

function cacheFirst(req, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(req).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (res) {
        if (isCacheable(res)) {
          cache.put(req, res.clone());
        }
        return res;
      }).catch(function () {
        return cached || Response.error();
      });
    });
  });
}

function staleWhileRevalidate(req, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(req).then(function (cached) {
      var network = fetch(req).then(function (res) {
        if (isCacheable(res)) {
          cache.put(req, res.clone());
        }
        return res;
      }).catch(function () {
        return cached;
      });
      return cached || network;
    });
  });
}

function networkFirst(req, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return fetch(req).then(function (res) {
      if (isCacheable(res)) {
        cache.put(req, res.clone());
      }
      return res;
    }).catch(function () {
      return cache.match(req).then(function (cached) {
        return cached || Response.error();
      });
    });
  });
}

function navigationFallback(req) {
  return caches.open(CACHE_NAME).then(function (cache) {
    return fetch(req).then(function (res) {
      if (isCacheable(res)) {
        cache.put(req, res.clone());
      }
      return res;
    }).catch(function () {
      return cache.match(req).then(function (cached) {
        if (cached) return cached;
        return cache.match(absUrl('./index.html'));
      });
    });
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 跨域请求直接放行

  // 相对路径：去掉 scope path 前缀后匹配（兼容 GitHub Pages 子路径与根路径部署）
  var rel = url.pathname;
  if (SCOPE_PATH.length > 1 && rel.indexOf(SCOPE_PATH) === 0) {
    rel = rel.slice(SCOPE_PATH.length);
  } else if (rel.charAt(0) === '/') {
    rel = rel.slice(1);
  }

  if (rel === AUDIO_MANIFEST) {
    event.respondWith(networkFirst(req, MANIFEST_CACHE));
    return;
  }
  if (rel.indexOf('assets/audio/') === 0 && rel.slice(-4) === '.mp3') {
    event.respondWith(cacheFirst(req, AUDIO_CACHE));
    return;
  }
  if (req.mode === 'navigate') {
    event.respondWith(navigationFallback(req));
    return;
  }
  event.respondWith(networkFirst(req, CACHE_NAME));
});
