/* global window */
(function () {
  'use strict';

  function defaultQueryRoot() {
    if (!document || !document.querySelector) return document;
    return document.querySelector('[data-spa-page]:not([hidden])') || document;
  }

  function $(selector, root) {
    return (root || defaultQueryRoot()).querySelector(selector);
  }

  function $$(selector, root) {
    return Array.from((root || defaultQueryRoot()).querySelectorAll(selector));
  }

  function createEl(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
      for (var key in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, key)) continue;
        var value = attrs[key];
        if (key === 'class' || key === 'className') {
          el.className = value;
        } else if (key === 'dataset') {
          for (var dk in value) {
            if (Object.prototype.hasOwnProperty.call(value, dk)) {
              el.dataset[dk] = value[dk];
            }
          }
        } else if (key.startsWith('on') && typeof value === 'function') {
          el.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (key === 'text') {
          el.textContent = value;
        } else if (key === 'html') {
          el.innerHTML = value;
        } else if (value === false || value === null || value === undefined) {
          // skip
        } else if (value === true) {
          el.setAttribute(key, '');
        } else {
          el.setAttribute(key, value);
        }
      }
    }
    if (Array.isArray(children)) {
      for (var i = 0; i < children.length; i++) {
        var c = children[i];
        if (c == null) continue;
        el.appendChild(
          typeof c === 'string' ? document.createTextNode(c) : c,
        );
      }
    } else if (typeof children === 'string') {
      el.textContent = children;
    }
    return el;
  }

  function debounce(fn, ms) {
    var timer = null;
    var lastArgs = null;
    var lastSelf = null;
    function wrapped() {
      lastArgs = arguments;
      lastSelf = this;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        fn.apply(lastSelf, lastArgs);
      }, ms);
    }
    wrapped.flush = function () {
      if (timer) {
        clearTimeout(timer);
        timer = null;
        fn.apply(lastSelf, lastArgs);
      }
    };
    wrapped.cancel = function () {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    return wrapped;
  }

  function initials(name) {
    if (!name) return '?';
    var trimmed = String(name).trim();
    if (!trimmed) return '?';
    var parts = trimmed.split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  /** GAS 웹앱 배포 URL (/.../exec) 인지 */
  function isGasWebApp() {
    try {
      return String(window.location.pathname || '').indexOf('/exec') !== -1;
    } catch (_e) {
      return false;
    }
  }

  /** GAS 런타임(직접 /exec 또는 userCodeAppPanel iframe)인지 */
  function isGasRuntime() {
    return isGasWebApp() || isGasHtmlServiceIframe();
  }

  /**
   * HtmlService가 띄우는 script.googleusercontent.com iframe(userCodeAppPanel).
   * 여기서는 외부 img·target=_blank 링크가 깨지는 경우가 많다.
   */
  function isGasHtmlServiceIframe() {
    try {
      var p = String(window.location.pathname || '');
      if (p.indexOf('userCodeAppPanel') !== -1) return true;
      var h = String(window.location.hostname || '');
      if (h.indexOf('script.googleusercontent.com') !== -1) return true;
      return false;
    } catch (_e) {
      return false;
    }
  }

  function normalizePage(page) {
    page = String(page || 'index').replace(/^\//, '').replace(/\.html$/i, '');
    if (!page || page === 'home') page = 'index';
    return ['index', 'settings', 'admin', 'onboarding'].indexOf(page) >= 0
      ? page
      : 'index';
  }

  function routeBaseHref() {
    var loc = window.location;
    var path = String(loc.pathname || '/');
    path = path.replace(/\/index(?:\.html)?$/i, '/');
    if (!path) path = '/';
    return loc.origin + path;
  }

  function paramsToSearch(params) {
    if (!params) return '';
    var usp = params instanceof URLSearchParams ? params : new URLSearchParams(params);
    var text = usp.toString();
    return text ? '?' + text : '';
  }

  /**
   * 단일 HTML SPA 라우트 href.
   * 로컬/GAS 모두 같은 index.html 안에서 #/settings 형태로 화면만 전환한다.
   * @param {string} page index | settings | admin | onboarding
   * @param {Object|URLSearchParams=} params optional route params
   */
  function pageHref(page, params) {
    if (window.appRouter && typeof window.appRouter.href === 'function') {
      return window.appRouter.href(page, params);
    }
    page = normalizePage(page);
    return (
      routeBaseHref() +
      (page === 'index' ? '#/' : '#/' + page) +
      paramsToSearch(params)
    );
  }

  /**
   * HtmlService 샌드박스에서 google.script.run 주입이 한 틱 늦을 때 대기.
   * 로컬(Express·gas-shim)에서는 즉시 콜백.
   */
  function whenGoogleScriptReady(cb, opts) {
    opts = opts || {};
    var timeoutMs =
      typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0
        ? opts.timeoutMs
        : 20000;
    if (!isGasRuntime()) {
      cb();
      return;
    }
    function ready() {
      return (
        typeof google !== 'undefined' &&
        google.script &&
        google.script.run
      );
    }
    if (ready()) {
      cb();
      return;
    }
    var start = Date.now();
    var id = setInterval(function () {
      if (ready()) {
        clearInterval(id);
        cb();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(id);
        console.error('[whenGoogleScriptReady] google.script.run 타임아웃');
        cb();
      }
    }, 30);
  }

  /** 정적 HTML의 /foo.html 링크를 단일 HTML SPA 라우트로 고친다. */
  function patchNavigationAnchors(root) {
    root = root || document;

    root.querySelectorAll('a[href]').forEach(function (a) {
      var raw = a.getAttribute('href');
      if (!raw || /^(https?:|mailto:|javascript:|#)/i.test(raw)) return;

      var path = raw;
      var extra = '';
      var qPos = raw.indexOf('?');
      if (qPos >= 0) {
        path = raw.slice(0, qPos);
        extra = raw.slice(qPos + 1);
      }

      var page = null;
      if (path === '/' || path === '' || path === '/index.html' || path === 'index.html') {
        page = 'index';
      }
      if (!page) return;

      var target = pageHref(page, extra ? new URLSearchParams(extra) : null);
      a.setAttribute('href', target);
    });
  }

  // localStorage 기반 캐시 (SWR용)
  var storage = {
    get: function (key) {
      try {
        var raw = localStorage.getItem(key);
        if (!raw) return null;
        return JSON.parse(raw);
      } catch (_e) {
        return null;
      }
    },
    set: function (key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (_e) {
        // quota or disabled storage -> 무시
      }
    },
    remove: function (key) {
      try {
        localStorage.removeItem(key);
      } catch (_e) {
        // 무시
      }
    },
  };

  window.utils = {
    $: $,
    $$: $$,
    el: createEl,
    debounce: debounce,
    initials: initials,
    storage: storage,
    isGasWebApp: isGasWebApp,
    isGasHtmlServiceIframe: isGasHtmlServiceIframe,
    isGasRuntime: isGasRuntime,
    normalizePage: normalizePage,
    pageHref: pageHref,
    whenGoogleScriptReady: whenGoogleScriptReady,
    patchNavigationAnchors: patchNavigationAnchors,
  };
})();
