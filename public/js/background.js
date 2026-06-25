/* global window, document */
(function () {
  'use strict';

  /**
   * 사용자 배경 레이어를 관리한다.
   * - theme.js와 같이 부팅 시 캐시에서 즉시 적용해 FOUC 방지.
   * - bootstrap 데이터가 도착하면 신선 값으로 동기화.
   * - settings 페이지에서 라이브 미리보기 시 apply(...) 를 직접 호출 가능.
   *
   * <html data-theme>와 같은 위치에 <body data-bg="1|0"> 으로 적용 상태 표시.
   */

  var CACHE_KEY = 'mainsite.background.v1';
  var IDB_PREFIX = 'idb:';
  var pendingState = null;

  // 캐시 형식: { url, blur, brightness, overlay }
  function readCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_e) {
      return null;
    }
  }
  function writeCache(state) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(state));
    } catch (_e) {
      /* ignore */
    }
  }

  function ensureLayers() {
    if (!document.body) return;
    if (!document.body.querySelector('.bg-layer')) {
      var l = document.createElement('div');
      l.className = 'bg-layer';
      l.setAttribute('data-bg-layer', '');
      document.body.insertBefore(l, document.body.firstChild);
    }
    if (!document.body.querySelector('.bg-overlay')) {
      var o = document.createElement('div');
      o.className = 'bg-overlay';
      o.setAttribute('data-bg-overlay', '');
      var layer = document.body.querySelector('[data-bg-layer]');
      document.body.insertBefore(o, layer.nextSibling);
    }
  }

  function assetStoreReady() {
    return !!(
      window.assetStore && typeof window.assetStore.getObjectUrl === 'function'
    );
  }

  function isIdbRef(url) {
    return String(url || '').indexOf(IDB_PREFIX) === 0;
  }

  function stripIdbRef(url) {
    return String(url || '').slice(IDB_PREFIX.length);
  }

  /** GAS HtmlService iframe + cross-origin URL 이면 서버 프록시로 dataURL 변환 후 적용. */
  var proxyPromises = Object.create(null);

  function isCrossOriginHttpUrl(u) {
    try {
      return new URL(u).origin !== window.location.origin;
    } catch (_e) {
      return false;
    }
  }

  function shouldProxyThroughGas(u) {
    if (
      !window.utils ||
      typeof window.utils.isGasHtmlServiceIframe !== 'function' ||
      !window.utils.isGasHtmlServiceIframe()
    ) {
      return false;
    }
    return isCrossOriginHttpUrl(u);
  }

  /**
   * url 을 적용 가능한 형태(data URL 또는 동일 출처 URL)로 풀어 콜백한다.
   * GAS 환경에서는 외부 https URL이 iframe 정책으로 막히므로 fetchIconData 로 우회한다.
   */
  function resolveUsableUrl(url, cb) {
    if (!url) return cb('');
    if (isIdbRef(url)) {
      if (!window.assetStore || typeof window.assetStore.getObjectUrl !== 'function') {
        return cb('');
      }
      window.assetStore.getObjectUrl(stripIdbRef(url)).then(
        function (resolved) {
          cb(resolved || '');
        },
        function () {
          cb('');
        },
      );
      return;
    }
    if (!shouldProxyThroughGas(url)) return cb(url);

    if (!window.api || typeof window.api.fetchIconData !== 'function') {
      return cb(url);
    }
    if (!proxyPromises[url]) {
      proxyPromises[url] = window.api.fetchIconData(url).then(
        function (r) {
          if (!r || !r.data || !r.mimeType) throw new Error('no data');
          return 'data:' + r.mimeType + ';base64,' + r.data;
        },
        function () {
          // 실패 시 원본 URL 유지 (캐시는 만들지 않음 → 다음 호출에 재시도 가능).
          delete proxyPromises[url];
          return url;
        },
      );
    }
    proxyPromises[url].then(cb);
  }

  function applyComputed(usableUrl, s) {
    var blur = Number.isFinite(s.blur) ? s.blur : 0;
    var brightness = Number.isFinite(s.brightness) ? s.brightness : 1;
    var overlay = Number.isFinite(s.overlay) ? s.overlay : 0;

    ensureLayers();
    var root = document.documentElement;
    root.style.setProperty(
      '--bg-image',
      usableUrl ? 'url("' + usableUrl + '")' : 'none',
    );
    root.style.setProperty('--bg-blur', blur + 'px');
    root.style.setProperty('--bg-brightness', String(brightness));
    root.style.setProperty('--bg-overlay', String(overlay));

    if (document.body) {
      document.body.setAttribute('data-bg', usableUrl ? '1' : '0');
      var layer = document.body.querySelector('[data-bg-layer]');
      if (layer) {
        layer.classList.toggle('bg-layer--ready', !!usableUrl);
        // blur 가 실제로 0보다 클 때만 fullscreen blur 패스를 활성화한다.
        layer.classList.toggle('bg-layer--blurred', !!usableUrl && blur > 0);
      }
    }
  }

  function apply(state) {
    var s = state || {};
    var url = s.url || '';
    if (isIdbRef(url) && !assetStoreReady()) {
      pendingState = s;
      return;
    }
    pendingState = null;
    // GAS 환경에서는 cross-origin 외부 URL을 그대로 쓸 수 없으므로 우회 경로 적용.
    resolveUsableUrl(url, function (resolved) {
      applyComputed(resolved, s);
    });
  }

  function fromUser(user) {
    if (!user || typeof user !== 'object') return null;
    return {
      url: user.backgroundUrl || '',
      blur: Number.isFinite(user.backgroundBlur) ? user.backgroundBlur : 0,
      brightness: Number.isFinite(user.backgroundBrightness)
        ? user.backgroundBrightness
        : 1,
      overlay: Number.isFinite(user.backgroundOverlay)
        ? user.backgroundOverlay
        : 0,
    };
  }

  /**
   * 즉시 캐시 적용. body가 아직 없으면 DOMContentLoaded 시점에 다시 적용.
   */
  function applyFromCache() {
    var cached = readCache();
    if (!cached) return;
    if (document.body) {
      apply(cached);
    } else {
      document.addEventListener('DOMContentLoaded', function () {
        apply(cached);
      });
    }
  }

  applyFromCache();

  window.addEventListener('mainsite:asset-store-ready', function () {
    var next = pendingState || readCache();
    if (next) apply(next);
  });

  // bootstrap 데이터가 도착하면 신선 값으로 갱신.
  function syncFromUser(user) {
    var s = fromUser(user);
    if (!s) return;
    apply(s);
    writeCache(s);
  }

  // boot이 늦게 로드될 수도 있어 잠시만 대기. boot이 없는 페이지(예: admin)에서는
  // 캐시 적용만으로 충분하므로 일정 시간 후 깨끗하게 포기한다.
  function whenReady(fn) {
    if (window.boot && window.boot.subscribe) return fn();
    var attempts = 0;
    var t = setInterval(function () {
      attempts++;
      if (window.boot && window.boot.subscribe) {
        clearInterval(t);
        fn();
      } else if (attempts > 60) {
        // ~1.8s 대기 후 포기
        clearInterval(t);
      }
    }, 30);
  }

  whenReady(function () {
    window.boot.subscribe(function (state) {
      if (state && state.data && state.data.user) {
        syncFromUser(state.data.user);
      }
    });
  });

  window.background = {
    apply: apply,
    fromUser: fromUser,
    cache: function () {
      return readCache();
    },
    /**
     * 라이브 미리보기용. 캐시에는 쓰지 않는다.
     */
    preview: function (state) {
      apply(state);
    },
    /**
     * 명시적으로 사용자 객체로 동기화 (캐시 기록 포함).
     */
    sync: syncFromUser,
  };
})();
