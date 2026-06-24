/* global window, caches, fetch */
(function () {
  'use strict';

  /**
   * 앱 아이콘 이미지용 SWR( stale-while-revalidate ).
   * 동일 출처 URL만 Cache API + fetch 로 캐시한다. 외부 URL은 브라우저 기본 로딩.
   */

  var CACHE_NAME = 'mainsite.iconSwr.v1';

  /** GAS HtmlService iframe에서는 교차 출처 img 가 막히므로 서버 프록시 결과(data URL)를 쓴다. */
  var gasIconPromises = Object.create(null);

  function isCrossOriginHttpIcon(absUrl) {
    try {
      return new URL(absUrl).origin !== window.location.origin;
    } catch (_e) {
      return false;
    }
  }

  function shouldProxyIconThroughGas(absUrl) {
    if (
      !window.utils ||
      typeof window.utils.isGasHtmlServiceIframe !== 'function' ||
      !window.utils.isGasHtmlServiceIframe()
    ) {
      return false;
    }
    return isCrossOriginHttpIcon(absUrl);
  }

  function attachViaGasProxy(img, logical, userOnError) {
    var p = gasIconPromises[logical];
    if (!p) {
      if (!window.api || typeof window.api.fetchIconData !== 'function') {
        p = Promise.reject(new Error('no fetchIconData'));
      } else {
        p = window.api.fetchIconData(logical).then(function (r) {
          return 'data:' + r.mimeType + ';base64,' + r.data;
        });
      }
      gasIconPromises[logical] = p;
    }
    p.then(function (dataUrl) {
      if (img.dataset.iconLogicalUrl !== logical) return;
      revokePrev(img);
      img.onerror =
        typeof userOnError === 'function' ? userOnError : null;
      img.src = dataUrl;
    }).catch(function () {
      if (img.dataset.iconLogicalUrl !== logical) return;
      revokePrev(img);
      img.removeAttribute('src');
      if (typeof userOnError === 'function') userOnError({});
    });
  }

  function normalizeUrl(url) {
    var raw = String(url || '').trim();
    if (!raw || raw.indexOf('...') >= 0 || raw.indexOf('…') >= 0) return '';
    try {
      var parsed = new URL(raw, window.location.href);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.href;
    } catch (_e) {
      return '';
    }
  }

  function canUseCaches() {
    return typeof caches !== 'undefined';
  }

  /** http(s) 이고 현재 페이지와 같은 origin 일 때만 캐시 시도 */
  function shouldUseIconCache(absUrl) {
    if (!absUrl || !canUseCaches()) return false;
    try {
      var u = new URL(absUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      return u.origin === window.location.origin;
    } catch (_e) {
      return false;
    }
  }

  function revokePrev(img) {
    var prev = img._iconSwrBlobUrl;
    if (prev) {
      try {
        URL.revokeObjectURL(prev);
      } catch (_e) {}
      img._iconSwrBlobUrl = null;
    }
  }

  function bindError(img, logical, userOnError) {
    img.onerror = function (ev) {
      if (logical && String(img.src || '').indexOf('blob:') === 0) {
        img.onerror =
          typeof userOnError === 'function' ? userOnError : null;
        revokePrev(img);
        img.src = logical;
        return;
      }
      if (typeof userOnError === 'function') userOnError(ev);
    };
  }

  function assignBlob(img, logical, blobUrl) {
    revokePrev(img);
    img._iconSwrBlobUrl = blobUrl;
    img.dataset.iconLogicalUrl = logical;
    img.src = blobUrl;
  }

  function fetchNetwork(img, logical) {
    return fetch(logical, { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) throw new Error('bad status');
        return caches.open(CACHE_NAME).then(function (c) {
          return c.put(logical, res.clone()).then(function () {
            return res.blob();
          });
        });
      })
      .then(function (blob) {
        if (!blob) throw new Error('no blob');
        if (img.dataset.iconLogicalUrl !== logical) return;
        assignBlob(img, logical, URL.createObjectURL(blob));
      })
      .catch(function () {
        if (img.dataset.iconLogicalUrl !== logical) return;
        revokePrev(img);
        img.src = logical;
      });
  }

  function revalidate(logical, img) {
    fetch(logical, { credentials: 'same-origin', cache: 'reload' })
      .then(function (res) {
        if (!res.ok) return null;
        return caches.open(CACHE_NAME).then(function (c) {
          return c.put(logical, res.clone()).then(function () {
            return res.blob();
          });
        });
      })
      .then(function (blob) {
        if (!blob) return;
        if (img.dataset.iconLogicalUrl !== logical) return;
        var nextUrl = URL.createObjectURL(blob);
        var prevBlob = img._iconSwrBlobUrl;
        img._iconSwrBlobUrl = nextUrl;
        img.src = nextUrl;
        if (prevBlob && String(prevBlob).indexOf('blob:') === 0) {
          img.onload = function () {
            img.onload = null;
            try {
              URL.revokeObjectURL(prevBlob);
            } catch (_e) {}
          };
        }
      })
      .catch(function () {});
  }

  /**
   * img 에 아이콘을 붙인다. opts.onerror 로 최종 실패 시 처리.
   */
  function attach(img, url, opts) {
    if (!img) return;
    opts = opts || {};
    var logical = normalizeUrl(url);
    var userOnError = opts.onerror;

    if (!logical) {
      revokePrev(img);
      img.removeAttribute('src');
      img.dataset.iconLogicalUrl = '';
      img.onerror = typeof userOnError === 'function' ? userOnError : null;
      return;
    }

    img.dataset.iconLogicalUrl = logical;

    if (shouldProxyIconThroughGas(logical)) {
      revokePrev(img);
      img.onerror =
        typeof userOnError === 'function' ? userOnError : null;
      attachViaGasProxy(img, logical, userOnError);
      return;
    }

    if (!shouldUseIconCache(logical)) {
      revokePrev(img);
      img.onerror =
        typeof userOnError === 'function' ? userOnError : null;
      img.src = logical;
      return;
    }

    bindError(img, logical, userOnError);

    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return cache.match(logical);
      })
      .then(function (hit) {
        if (hit && hit.ok) {
          return hit.blob().then(function (blob) {
            var bUrl = URL.createObjectURL(blob);
            assignBlob(img, logical, bUrl);
            revalidate(logical, img);
          });
        }
        return fetchNetwork(img, logical);
      })
      .catch(function () {
        if (img.dataset.iconLogicalUrl !== logical) return;
        revokePrev(img);
        img.src = logical;
      });
  }

  function clearAll() {
    if (!canUseCaches()) return Promise.resolve(false);
    return caches.delete(CACHE_NAME);
  }

  window.iconSwr = {
    attach: attach,
    clearAll: clearAll,
    CACHE_NAME: CACHE_NAME,
  };
})();
