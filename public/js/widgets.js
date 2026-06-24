(function () {
  'use strict';

  /** @type {Record<string, object>} */
  var specs = Object.create(null);

  function ensureWidgetBridge() {
    if (!window.registerDesktopWidgets) {
      window.registerDesktopWidgets = function registerDesktopWidgets(fn) {
        fn({
          register: function register(spec) {
            if (spec && spec.id) specs[spec.id] = spec;
          },
        });
      };
    }
    if (!window.widgets) {
      window.widgets = {
        get: function get(id) {
          var spec = specs[id];
          if (!spec) return null;
          return {
            render: function render(card, data, opts) {
              card.innerHTML = '';
              var body = document.createElement('div');
              body.className =
                'widget-card__body widget-card__body--' + spec.id;
              body.style.flex = '1';
              body.style.minHeight = '0';
              body.style.display = 'flex';
              body.style.flexDirection = 'column';
              if (spec.hideCardContext !== true) {
                var ctx = document.createElement('p');
                ctx.className = 'widget-card__context';
                ctx.textContent = spec.title || id;
                card.appendChild(ctx);
              }
              card.appendChild(body);
              if (typeof spec.renderBody === 'function') {
                spec.renderBody(body, data || {}, opts || {});
              }
            },
          };
        },
      };
    }
  }

  ensureWidgetBridge();

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** YYYY-MM-DD → '2026년 5월 17일 (토)' */
  function formatKoreanDateLine(iso, wdChar) {
    var parts = iso.split('-');
    if (parts.length < 3) return escapeHtml(iso);
    var y = parts[0];
    var mo = String(Number(parts[1]));
    var da = String(Number(parts[2]));
    var w = wdChar != null ? String(wdChar) : '';
    return (
      escapeHtml(y) +
      '년 ' +
      escapeHtml(mo) +
      '월 ' +
      escapeHtml(da) +
      '일 (' +
      escapeHtml(w) +
      ')'
    );
  }

  /** 오늘·내일은 라벨만, 그 외는 전체 날짜 */
  function buildDayTitle(dayIndex, iso, weekday) {
    if (dayIndex === 0) return escapeHtml('오늘');
    if (dayIndex === 1) return escapeHtml('내일');
    return formatKoreanDateLine(iso, weekday);
  }

  /**
   * 급식 SWR — 하루 한 번만 NEIS API 호출.
   *
   * 캐시 키에 오늘 날짜(KST)를 포함하므로 자정이 지나면 자동으로 키가 바뀌어
   * 다음 방문 시 fresh 데이터를 가져온다.
   * revalidateOnFocus: false → 탭 전환 때마다 재호출하지 않는다.
   */
  (function () {
    function todayKST() {
      return new Date().toLocaleString('en-CA', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    }

    var today = todayKST();
    var mealKey = 'meal.' + today;

    // 오래된 meal.* 항목 정리 (날짜 변경 시 전날 캐시 제거)
    try {
      var prefix = window.swr.STORAGE_PREFIX;
      var toRemove = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(prefix + 'meal.') === 0 && k !== prefix + mealKey) {
          toRemove.push(k);
        }
      }
      toRemove.forEach(function (k) {
        localStorage.removeItem(k);
      });
    } catch (_) {}

    window.mealSwr = window.swr.create({
      key: mealKey,
      fetcher: function () {
        return window.api.getMealWeekData();
      },
      revalidateOnFocus: false,
    });
  })();

  window.registerDesktopWidgets(function register(api) {
    api.register({
      id: 'meal',
      title: '급식',
      hideCardContext: true,
      defaultGrid: { colSpan: 3, rowSpan: 4 },
      renderBody: function renderBody(el, data) {
        var d = data || {};
        var globalErr =
          typeof d.fetchError === 'string' && d.fetchError ? d.fetchError : '';

        var days = Array.isArray(d.days) ? d.days.slice(0, 7) : [];
        if (!days.length) {
          days.push({
            date: d.date || '',
            weekday: d.weekday || '',
            lunch: Array.isArray(d.lunch) ? d.lunch : [],
            dinner: Array.isArray(d.dinner) ? d.dinner : [],
            lunchCalories:
              typeof d.lunchCalories === 'number' &&
              Number.isFinite(d.lunchCalories)
                ? d.lunchCalories
                : null,
            dinnerCalories:
              typeof d.dinnerCalories === 'number' &&
              Number.isFinite(d.dinnerCalories)
                ? d.dinnerCalories
                : null,
          });
        }

        var mealTab = 'lunch';

        function renderMealBlock(items, calories) {
          var parts = [];
          if (items.length) {
            parts.push(
              '<ul class="meal-list" aria-label="메뉴 목록">' +
                items
                  .map(function (item) {
                    return (
                      '<li class="meal-list__item">' +
                      escapeHtml(item) +
                      '</li>'
                    );
                  })
                  .join('') +
                '</ul>',
            );
          } else {
            parts.push(
              '<div class="meal-empty">표시할 급식 정보가 없습니다.</div>',
            );
          }
          if (calories != null) {
            parts.push(
              '<div class="meal-calories">칼로리: ' +
                escapeHtml(String(calories)) +
                ' kcal</div>',
            );
          }
          return parts.join('');
        }

        function syncMealNav() {
          var tabs = el.querySelectorAll('.meal-widget__tab');
          tabs.forEach(function (btn) {
            var isActive = btn.dataset.mealTab === mealTab;
            btn.classList.toggle('meal-widget__tab--active', isActive);
            btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
          });
        }

        function renderScrollContent() {
          var scroll = el.querySelector('.meal-widget__scroll');
          if (!scroll) return;
          if (globalErr) {
            scroll.innerHTML =
              '<div class="meal-empty">' + escapeHtml(globalErr) + '</div>';
            return;
          }

          var sectionsHtml = '';
          for (var di = 0; di < days.length; di++) {
            var day = days[di];
            if (!day) continue;
            var iso = day.date != null ? String(day.date) : '';
            var wd = day.weekday != null ? String(day.weekday) : '';
            var titleText = buildDayTitle(di, iso, wd);

            var lunch = Array.isArray(day.lunch) ? day.lunch : [];
            var dinner = Array.isArray(day.dinner) ? day.dinner : [];
            var lunchCal =
              typeof day.lunchCalories === 'number' &&
              Number.isFinite(day.lunchCalories)
                ? day.lunchCalories
                : null;
            var dinnerCal =
              typeof day.dinnerCalories === 'number' &&
              Number.isFinite(day.dinnerCalories)
                ? day.dinnerCalories
                : null;
            var isLunch = mealTab === 'lunch';
            var blockHtml = renderMealBlock(
              isLunch ? lunch : dinner,
              isLunch ? lunchCal : dinnerCal,
            );

            var headingId = 'meal-widget-day-' + di;
            sectionsHtml +=
              '<section class="meal-widget__day" aria-labelledby="' +
              headingId +
              '">' +
              '<h3 class="meal-widget__day-title" id="' +
              headingId +
              '">' +
              titleText +
              '</h3>' +
              '<div class="meal-widget__day-body">' +
              blockHtml +
              '</div>' +
              '</section>';
          }

          if (!sectionsHtml) {
            sectionsHtml =
              '<div class="meal-empty">표시할 급식 정보가 없습니다.</div>';
          }
          scroll.innerHTML = sectionsHtml;
        }

        el.innerHTML =
          '<div class="meal-widget">' +
          '<nav class="meal-widget__nav" aria-label="급식 종류">' +
          '<button type="button" class="meal-widget__tab meal-widget__tab--active" data-meal-tab="lunch" aria-selected="true">중식</button>' +
          '<button type="button" class="meal-widget__tab" data-meal-tab="dinner" aria-selected="false">석식</button>' +
          '</nav>' +
          '<div class="meal-widget__body" role="region" aria-label="일주일 급식">' +
          '<div class="meal-widget__scroll"></div>' +
          '</div>' +
          '</div>';

        var nav = el.querySelector('.meal-widget__nav');
        if (nav) {
          nav.addEventListener('click', function (e) {
            var btn = e.target.closest('.meal-widget__tab');
            if (!btn || !el.contains(btn)) return;
            var next = btn.dataset.mealTab;
            if (next !== 'lunch' && next !== 'dinner') return;
            mealTab = next;
            syncMealNav();
            renderScrollContent();
          });
        }

        syncMealNav();
        renderScrollContent();
      },
    });
  });
})();
