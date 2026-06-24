(function () {
  'use strict';

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shouldAutoFocusSearch() {
    try {
      if (window.matchMedia('(pointer: coarse)').matches) return false;
      if (navigator.maxTouchPoints > 0 && window.innerWidth < 900) return false;
      return window.innerWidth >= 640;
    } catch (_e) {
      return false;
    }
  }

  function norm(s) {
    return String(s || '')
      .trim()
      .toLowerCase();
  }

  function usableHttpUrl(value) {
    var raw = String(value || '').trim();
    if (!raw || raw.indexOf('...') >= 0 || raw.indexOf('…') >= 0) return '';
    try {
      var u = new URL(raw, window.location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.href;
    } catch (_e) {
      return '';
    }
  }

  function appMatchesQuery(app, q) {
    if (!q) return false;
    var n = norm(app.name);
    var id = norm(app.appId);
    if (n.indexOf(q) >= 0 || id.indexOf(q) >= 0) return true;
    var cat = norm(app.category);
    if (cat.indexOf(q) >= 0) return true;
    var tags = Array.isArray(app.tags) ? app.tags : [];
    for (var i = 0; i < tags.length; i++) {
      if (norm(tags[i]).indexOf(q) >= 0) return true;
    }
    return false;
  }

  function sortAppsForSearch(apps, counts, q) {
    var list = apps.filter(function (a) {
      return a && a.enabled !== false && appMatchesQuery(a, q);
    });
    list.sort(function (a, b) {
      var ca = Number(counts[a.appId]) || 0;
      var cb = Number(counts[b.appId]) || 0;
      if (cb !== ca) return cb - ca;
      return String(a.name || a.appId).localeCompare(
        String(b.name || b.appId),
        'ko',
      );
    });
    return list;
  }

  /** 한 줄에 들어갈 최대 앱 수 (칩 최소 너비·간격 기준) */
  function maxHitsForWidth(containerWidthPx, chipMinPx, gapPx) {
    var w = Number(containerWidthPx);
    if (!Number.isFinite(w) || w <= 0) return 0;
    var chip = Math.max(40, chipMinPx);
    var g = Math.max(0, gapPx);
    return Math.max(0, Math.floor((w + g) / (chip + g)));
  }

  window.registerDesktopWidgets(function register(api) {
    api.register({
      id: 'search',
      title: '검색',
      hideCardContext: true,
      defaultGrid: { colSpan: 5, rowSpan: 1 },
      renderBody: function renderBody(el, _data, ctx) {
        var boot = (ctx && ctx.bootstrap) || {};
        var apps = Array.isArray(boot.apps) ? boot.apps : [];
        var user = boot.user || {};
        var counts =
          user.appLaunchCounts &&
          typeof user.appLaunchCounts === 'object' &&
          !Array.isArray(user.appLaunchCounts)
            ? user.appLaunchCounts
            : {};

        var root = document.createElement('div');
        root.className = 'search-widget';
        root.innerHTML =
          '<input type="search" class="search-widget__input" autocomplete="off" spellcheck="false" placeholder="앱 검색…" aria-label="앱 검색" />' +
          '<div class="search-widget__panel" hidden>' +
          '<div class="search-widget__row" role="list"></div>' +
          '</div>';

        var input = root.querySelector('.search-widget__input');
        var panel = root.querySelector('.search-widget__panel');
        var row = root.querySelector('.search-widget__row');

        var CHIP_MIN = 72;
        var GAP = 6;

        function layoutHits(q) {
          if (!row || !panel) return;
          var qn = norm(q);
          if (!qn) {
            panel.hidden = true;
            row.innerHTML = '';
            return;
          }
          var hits = sortAppsForSearch(apps, counts, qn);
          var w = root.getBoundingClientRect().width;
          var maxN = maxHitsForWidth(w, CHIP_MIN, GAP);
          if (maxN < 1 && hits.length) maxN = 1;
          var slice = hits.slice(0, maxN > 0 ? maxN : hits.length);
          row.innerHTML = '';
          slice.forEach(function (app) {
            var href = usableHttpUrl(app.url) || '#';
            var btn = document.createElement('a');
            btn.className = 'search-widget__hit';
            btn.href = href;
            btn.target = '_blank';
            btn.rel = 'noopener noreferrer';
            btn.setAttribute('role', 'listitem');
            btn.dataset.appId = app.appId || '';
            var thumb = document.createElement('div');
            thumb.className = 'search-widget__hit-thumb';
            var resolvedIcon =
              window.appIconPack &&
              typeof window.appIconPack.resolveAppIcon === 'function'
                ? window.appIconPack.resolveAppIcon(app)
                : usableHttpUrl(app.iconUrl);
            if (resolvedIcon) {
              var img = document.createElement('img');
              img.alt = '';
              img.loading = 'lazy';
              img.referrerPolicy = 'no-referrer';
              var onSearchIconErr = function () {
                thumb.textContent = (app.name || '?').slice(0, 1);
              };
              if (resolvedIcon.indexOf('data:') === 0) {
                img.src = resolvedIcon;
                img.addEventListener('error', onSearchIconErr);
              } else if (window.iconSwr && typeof window.iconSwr.attach === 'function') {
                window.iconSwr.attach(img, resolvedIcon, {
                  onerror: onSearchIconErr,
                });
              } else {
                img.src = resolvedIcon;
                img.addEventListener('error', onSearchIconErr);
              }
              thumb.appendChild(img);
            } else {
              thumb.textContent = (app.name || '?').slice(0, 1);
            }
            var name = document.createElement('div');
            name.className = 'search-widget__hit-name';
            name.textContent = app.name || app.appId || '';
            btn.appendChild(thumb);
            btn.appendChild(name);
            btn.addEventListener('click', function (e) {
              var u = usableHttpUrl(app.url);
              if (
                u &&
                window.utils &&
                typeof window.utils.isGasHtmlServiceIframe === 'function' &&
                window.utils.isGasHtmlServiceIframe()
              ) {
                e.preventDefault();
                window.open(u, '_blank', 'noopener,noreferrer');
              }
              if (app.appId && window.api && window.api.recordAppLaunch) {
                window.api.recordAppLaunch(app.appId).then(
                  function (next) {
                    if (
                      next &&
                      typeof next === 'object' &&
                      window.boot &&
                      window.boot.mutateUser
                    ) {
                      window.boot.mutateUser(
                        { appLaunchCounts: next },
                        { revalidate: false },
                      );
                      counts = next;
                    }
                  },
                  function () {},
                );
              }
            });
            row.appendChild(btn);
          });
          panel.hidden = slice.length === 0;
        }

        input.addEventListener('input', function () {
          layoutHits(input.value);
        });

        input.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter') return;
          if (!row || !panel || panel.hidden) return;
          var first = row.querySelector('.search-widget__hit');
          if (!first || !first.getAttribute('href')) return;
          var href = String(first.getAttribute('href') || '');
          if (href === '#' || href === '') return;
          e.preventDefault();
          first.click();
        });

        var ro =
          typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(function () {
                layoutHits(input.value);
              })
            : null;
        if (ro) ro.observe(root);

        el.appendChild(root);

        if (shouldAutoFocusSearch()) {
          requestAnimationFrame(function () {
            requestAnimationFrame(function () {
              try {
                input.focus({ preventScroll: true });
              } catch (_e) {
                input.focus();
              }
            });
          });
        }
      },
    });
  });
})();
