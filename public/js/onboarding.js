/* global window, document */
(function () {
  'use strict';

  var $ = window.utils.$;
  var $$ = window.utils.$$;

  var TOTAL_STEPS = 5;

  var state = {
    step: 0,
    user: null,
    cloud: {
      enabled: false,
      ready: false,
      status: 'disabled',
      user: null,
      message: '',
    },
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
    bindCloudLogin();
    bindFinish();
    bindCloudState();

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
      state.step =
        window.appRouter && window.appRouter.getParam('auth') === '1' ? 1 : 0;
      state.saving = false;
      var btn = $('[data-finish]');
      if (btn) {
        btn.disabled = false;
        btn.textContent = '시작하기';
      }
      render();
    });
  }

  function bindCloudState() {
    if (!window.cloudSync || typeof window.cloudSync.subscribe !== 'function') {
      syncCloudLoginUI();
      return;
    }
    window.cloudSync.subscribe(function (cloud) {
      state.cloud = Object.assign({}, state.cloud, cloud || {});
      if (state.cloud.user) {
        state.user = Object.assign({}, state.user || {}, {
          email: state.cloud.user.email || state.cloud.user.uid || '',
          displayName:
            state.cloud.user.displayName ||
            (state.user && state.user.displayName) ||
            '',
        });
        fillAccount(
          state.user,
        );
      }
      syncCloudLoginUI();
    });
    if (typeof window.cloudSync.init === 'function') {
      window.cloudSync.init().catch(function () {
        syncCloudLoginUI();
      });
    }
  }

  function cloudNeedsLogin() {
    if (!state.cloud || state.cloud.enabled !== true) return false;
    if (state.cloud.status === 'disabled' || state.cloud.status === 'not-configured') {
      return false;
    }
    return !state.cloud.user;
  }

  function cloudReadyForNext() {
    if (!state.cloud || state.cloud.enabled !== true) return true;
    if (state.cloud.status === 'disabled' || state.cloud.status === 'not-configured') {
      return true;
    }
    return !!state.cloud.user;
  }

  function cloudAuthApplies() {
    var cloud = state.cloud || {};
    return cloud.enabled === true &&
      cloud.status !== 'disabled' &&
      cloud.status !== 'not-configured';
  }

  function syncCloudLoginUI() {
    var panel = $('[data-cloud-login-panel]');
    var status = $('[data-cloud-login-status]');
    var login = $('[data-cloud-login]');
    var next = $('[data-cloud-account-next]');
    var accountBox = $('[data-cloud-account-box]');
    var title = $('[data-cloud-account-title]');
    var copy = $('[data-cloud-account-copy]');
    var cloud = state.cloud || {};
    var enabled = cloudAuthApplies();
    var signedIn = !!(cloud.user && (cloud.user.email || cloud.user.uid));
    var ready = cloudReadyForNext();

    if (title) {
      title.textContent =
        enabled && !signedIn ? '로그인이 필요해요.' : '이 계정으로 시작할게요.';
    }
    if (copy) {
      copy.textContent =
        enabled && !signedIn
          ? '같은 Google 계정으로 로그인하면 저장된 화면을 불러올 수 있어요.'
          : '아래 계정에 화면 설정을 연결합니다.';
    }

    if (accountBox) accountBox.hidden = enabled && !signedIn;
    if (panel) panel.hidden = !enabled || signedIn;
    if (status && enabled) {
      if (signedIn) {
        status.textContent =
          'Google 계정으로 로그인됨: ' + (cloud.user.email || cloud.user.uid);
      } else if (cloud.status === 'not-configured') {
        status.textContent = cloud.message || 'Firebase 설정을 먼저 완료해야 합니다.';
      } else if (!cloud.ready || cloud.status === 'initializing') {
        status.textContent = cloud.message || '로그인 상태를 확인하고 있어요.';
      } else if (cloud.status === 'syncing') {
        status.textContent = cloud.message || '로그인 처리 중입니다.';
      } else {
        status.textContent = cloud.message || 'Google 로그인이 필요해요.';
      }
    }
    if (login) {
      login.hidden = !enabled || signedIn;
      login.disabled = cloud.status === 'syncing' || cloud.status === 'initializing';
      login.textContent =
        cloud.status === 'syncing' || cloud.status === 'initializing'
          ? '확인 중...'
          : 'Google 로그인';
    }
    if (next) {
      next.disabled = !ready;
      next.textContent = ready ? '맞아요, 계속하기' : '로그인 후 계속';
    }
  }

  function onBootstrap(data) {
    var user = data.user || {};
    state.user = user;
    var isActiveOnboarding =
      window.appRouter &&
      typeof window.appRouter.currentPage === 'function' &&
      window.appRouter.currentPage() === 'onboarding';

    // 이미 온보딩 완료된 사용자가 다시 들어오면 그냥 메인으로 보낸다.
    // (단, 설정 페이지에서 "온보딩 다시 실행" 시 ?force=1 로 들어오므로 이때는 통과)
    var force =
      (window.appRouter && window.appRouter.getParam('force') === '1') ||
      new URLSearchParams(location.search).get('force') === '1';
    if (user.onboarded && !force && isActiveOnboarding) {
      if (window.appRouter && typeof window.appRouter.go === 'function') {
        window.appRouter.go('index', { replace: true });
      } else {
        window.location.replace(window.utils.pageHref('index'));
      }
      return;
    }
    if (!isActiveOnboarding) return;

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
    if (cloudNeedsLogin()) {
      avatar.textContent = '?';
      name.textContent = 'Google 로그인이 필요합니다';
      email.textContent = '';
      return;
    }
    avatar.textContent = window.utils.initials(user.displayName || user.email);
    name.textContent = user.displayName || user.email || '게스트';
    email.textContent = user.email || '';
  }

  function bindNav() {
    $$('[data-next]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.step === 1 && !cloudReadyForNext()) {
          alert('Google 로그인 후 계속할 수 있습니다.');
          return;
        }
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

  function bindCloudLogin() {
    var btn = $('[data-cloud-login]');
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (!window.cloudSync || typeof window.cloudSync.signIn !== 'function') {
        alert('클라우드 로그인 모듈을 불러오지 못했습니다.');
        return;
      }
      btn.disabled = true;
      btn.textContent = '로그인 중...';
      window.cloudSync.signIn().catch(function (err) {
        btn.disabled = false;
        btn.textContent = 'Google 로그인';
        alert('로그인에 실패했어요.\n' + ((err && err.message) || '다시 시도해 주세요.'));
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
      if (cloudNeedsLogin()) {
        alert('Google 로그인 후 온보딩을 완료할 수 있습니다.');
        state.step = 1;
        render();
        syncCloudLoginUI();
        return;
      }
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
          btn.textContent = '시작하기';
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
    syncCloudLoginUI();
  }

  if (window.appRouter && typeof window.appRouter.register === 'function') {
    window.appRouter.register('onboarding', init);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
