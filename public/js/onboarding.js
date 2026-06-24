/* global window, document */
(function () {
  'use strict';

  var $ = window.utils.$;
  var $$ = window.utils.$$;

  var TOTAL_STEPS = 5;

  var state = {
    step: 0,
    user: null,
    pick: {
      displayName: '',
      theme: 'light',
    },
    saving: false,
  };

  function init() {
    bindRouteReset();
    bindNav();
    bindThemeToggle();
    bindFinish();

    window.boot.subscribe(function (s) {
      if (s.error && !s.data) {
        alert(
          '연결에 실패했어요. 새로고침 하거나 Apps Script 배포 URL에서 다시 열어 주세요.',
        );
        return;
      }
      if (!s.data) return;
      onBootstrap(s.data);
    });
    window.utils.patchNavigationAnchors(document);
    window.boot.load();

    render();
  }

  function bindRouteReset() {
    document.addEventListener('mainsite:route', function (e) {
      if (!e.detail || e.detail.page !== 'onboarding') return;
      state.step = 0;
      state.saving = false;
      var btn = $('[data-finish]');
      if (btn) {
        btn.disabled = false;
        btn.textContent = '메인사이트로 이동';
      }
      render();
    });
  }

  function onBootstrap(data) {
    var user = data.user || {};
    state.user = user;

    // 이미 온보딩 완료된 사용자가 다시 들어오면 그냥 메인으로 보낸다.
    // (단, 설정 페이지에서 "온보딩 다시 실행" 시 ?force=1 로 들어오므로 이때는 통과)
    var force =
      (window.appRouter && window.appRouter.getParam('force') === '1') ||
      new URLSearchParams(location.search).get('force') === '1';
    if (user.onboarded && !force) {
      if (window.appRouter && typeof window.appRouter.go === 'function') {
        window.appRouter.go('index', { replace: true });
      } else {
        window.location.replace(window.utils.pageHref('index'));
      }
      return;
    }

    var nameInput = $('[data-name]');
    if (nameInput && !nameInput.value) {
      nameInput.value = user.displayName || '';
      state.pick.displayName = nameInput.value;
      nameInput.addEventListener('input', function () {
        state.pick.displayName = nameInput.value.trim();
      });
    }

    if (user.theme && window.theme.valid.indexOf(user.theme) >= 0) {
      state.pick.theme = user.theme;
    }
    syncThemeToggleUI();
    if (window.theme) window.theme.set(state.pick.theme);

    fillAccount(user);
  }

  function fillAccount(user) {
    var avatar = $('[data-account-avatar]');
    var name = $('[data-account-name]');
    var email = $('[data-account-email]');
    if (!avatar || !name || !email) return;
    avatar.textContent = window.utils.initials(user.displayName || user.email);
    name.textContent = user.displayName || user.email || '게스트';
    email.textContent = user.email || '';
  }

  function bindNav() {
    $$('[data-next]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.step < TOTAL_STEPS - 1) {
          state.step++;
          render();
        }
      });
    });
    $$('[data-prev]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.step > 0) {
          state.step--;
          render();
        }
      });
    });
  }

  function bindThemeToggle() {
    var toggle = $('[data-theme-toggle]');
    if (!toggle) return;
    toggle.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-theme-value]');
      if (!btn) return;
      var value = btn.dataset.themeValue;
      if (window.theme.valid.indexOf(value) < 0) return;
      state.pick.theme = value;
      window.theme.set(value);
      syncThemeToggleUI();
    });
  }

  function syncThemeToggleUI() {
    $$('[data-theme-value]').forEach(function (btn) {
      var active = btn.dataset.themeValue === state.pick.theme;
      btn.classList.toggle('theme-toggle__btn--active', active);
    });
  }

  function bindFinish() {
    var btn = $('[data-finish]');
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (state.saving) return;
      if (!state.user || !state.user.email) {
        alert(
          (state.user && state.user.authMessage) ||
            '현재 접속한 사용자의 이메일을 확인할 수 없습니다. Apps Script 웹앱 배포 설정을 확인해 주세요.',
        );
        return;
      }
      state.saving = true;
      btn.textContent = '저장 중…';
      btn.disabled = true;

      var payload = {};
      if (state.pick.displayName) payload.displayName = state.pick.displayName;
      if (state.pick.theme) payload.theme = state.pick.theme;

      window.api.completeOnboarding(payload).then(
        function () {
          // 부트스트랩 캐시를 무효화해 다음 페이지에서 새 사용자 정보로 시작.
          window.boot.invalidate();
          if (window.boot && window.boot.revalidate) window.boot.revalidate();
          if (window.appRouter && typeof window.appRouter.go === 'function') {
            window.appRouter.go('index', { replace: true });
          } else {
            window.location.replace(window.utils.pageHref('index'));
          }
        },
        function (err) {
          state.saving = false;
          btn.disabled = false;
          btn.textContent = '메인사이트로 이동';
          alert(
            '저장에 실패했어요. 잠시 후 다시 시도해 주세요.\n' +
              (err && err.message ? err.message : ''),
          );
        },
      );
    });
  }

  function render() {
    $$('[data-step]').forEach(function (sec) {
      var idx = Number(sec.dataset.step);
      sec.classList.toggle('onb-step--active', idx === state.step);
    });
    $$('[data-dot]').forEach(function (dot) {
      var idx = Number(dot.dataset.dot);
      dot.classList.toggle('onb-progress__dot--active', idx === state.step);
      dot.classList.toggle('onb-progress__dot--done', idx < state.step);
    });
  }

  if (window.appRouter && typeof window.appRouter.register === 'function') {
    window.appRouter.register('onboarding', init);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
