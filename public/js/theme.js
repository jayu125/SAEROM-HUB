/* global window, document */
(function () {
  'use strict';

  /**
   * 테마 적용.
   * - 모든 페이지가 가장 먼저 이 스크립트를 로드해 FOUC를 방지한다.
   * - localStorage에 캐시된 부트스트랩에서 사용자 테마를 즉시 읽어 <html data-theme>에 반영.
   * - 이후 SWR로 신선한 사용자 데이터가 도착하면 setTheme(...)로 갱신.
   */

  var THEME_KEY = 'mainsite.theme.v1'; // 로컬 우선 적용용 별도 키
  var VALID = ['dark', 'light'];

  function normalize(theme) {
    return VALID.indexOf(theme) >= 0 ? theme : 'light';
  }

  function setTheme(theme) {
    var t = normalize(theme);
    if (document.documentElement.getAttribute('data-theme') !== t) {
      document.documentElement.setAttribute('data-theme', t);
    }
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch (_e) {
      // 무시
    }
  }

  function getTheme() {
    return document.documentElement.getAttribute('data-theme') || 'light';
  }

  function applyFromCache() {
    var theme = null;

    // 1) 빠른 경로: 직접 캐시한 테마 키
    try {
      var direct = localStorage.getItem(THEME_KEY);
      if (direct) theme = direct;
    } catch (_e) {
      /* ignore */
    }

    // 2) 부트스트랩 SWR 캐시에서도 한 번 시도 (없을 때만)
    if (!theme) {
      try {
        var raw = localStorage.getItem('mainsite.swr.bootstrap');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && parsed.data && parsed.data.user && parsed.data.user.theme) {
            theme = parsed.data.user.theme;
          } else if (
            parsed &&
            parsed.data &&
            parsed.data.site &&
            parsed.data.site.defaultTheme
          ) {
            theme = parsed.data.site.defaultTheme;
          }
        }
      } catch (_e) {
        /* ignore */
      }
    }

    setTheme(theme || 'light');
  }

  // 즉시 적용 (FOUC 방지)
  applyFromCache();

  window.theme = {
    set: setTheme,
    get: getTheme,
    valid: VALID,
  };
})();
