/* global window, document */
(function () {
  'use strict';

  function routeToLogin() {
    if (!window.appRouter || typeof window.appRouter.go !== 'function') return;
    if (window.appRouter.currentPage() === 'onboarding') return;
    window.appRouter.go('onboarding', {
      replace: true,
      params: { auth: '1' },
    });
  }

  function shouldBlock(state) {
    state = state || {};
    return state.enabled === true && state.ready === true && state.status === 'signed-out';
  }

  function check(state) {
    if (shouldBlock(state)) routeToLogin();
  }

  function init() {
    if (!window.cloudSync || typeof window.cloudSync.subscribe !== 'function') return;
    window.cloudSync.subscribe(check);
    document.addEventListener('mainsite:route', function () {
      if (typeof window.cloudSync.getState === 'function') {
        check(window.cloudSync.getState());
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
