/* global window, document */
(function () {
  'use strict';

  var VALID_PAGES = ['index', 'settings', 'admin', 'onboarding'];
  var callbacks = Object.create(null);
  var initialized = Object.create(null);
  var activePage = '';
  var activeParams = new URLSearchParams();
  var domReady = false;

  function normalizePage(page) {
    page = String(page || 'index').replace(/^\//, '').replace(/\.html$/i, '');
    if (page === '' || page === 'home') page = 'index';
    return VALID_PAGES.indexOf(page) >= 0 ? page : 'index';
  }

  function legacyPageFromPath() {
    var path = String(window.location.pathname || '');
    var m = path.match(/\/(index)(?:\.html)?$/i);
    return m ? normalizePage(m[1]) : '';
  }

  function parseHashRoute() {
    var raw = String(window.location.hash || '').replace(/^#/, '');
    if (!raw) return null;
    raw = raw.replace(/^\//, '');
    if (!raw) return null;

    var qIndex = raw.indexOf('?');
    var pagePart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
    var queryPart = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
    var page = normalizePage(pagePart);
    return { page: page, params: new URLSearchParams(queryPart) };
  }

  function currentRoute() {
    var hashRoute = parseHashRoute();
    if (hashRoute) return hashRoute;

    var qs = new URLSearchParams(window.location.search || '');
    var queryPage = qs.get('page');
    var page = queryPage ? normalizePage(queryPage) : legacyPageFromPath();
    if (!page) page = 'index';

    qs.delete('page');
    return { page: page, params: qs };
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

  function routeHash(page, params) {
    page = normalizePage(page);
    return page === 'index'
      ? '#/' + paramsToSearch(params)
      : '#/' + page + paramsToSearch(params);
  }

  function href(page, params) {
    return routeBaseHref() + routeHash(page, params);
  }

  function setSections(page) {
    var sections = document.querySelectorAll('[data-spa-page]');
    sections.forEach(function (section) {
      var on = section.getAttribute('data-spa-page') === page;
      if (!on && section.contains(document.activeElement)) {
        try {
          document.activeElement.blur();
        } catch (_err) {}
      }
      section.hidden = !on;
      section.setAttribute('aria-hidden', on ? 'false' : 'true');
      if ('inert' in section) section.inert = !on;
    });
    if (document.body) document.body.setAttribute('data-page', page);
  }

  function runPageInit(page) {
    if (initialized[page]) return;
    var list = callbacks[page] || [];
    if (!list.length) return;
    initialized[page] = true;
    list.forEach(function (fn) {
      try {
        fn();
      } catch (err) {
        console.error('[spa-router] init failed for ' + page, err);
      }
    });
  }

  function activate() {
    if (!domReady || !document.body) return;
    var route = currentRoute();
    activePage = route.page;
    activeParams = route.params || new URLSearchParams();
    setSections(activePage);
    runPageInit(activePage);
    document.dispatchEvent(
      new CustomEvent('mainsite:route', {
        detail: { page: activePage, params: new URLSearchParams(activeParams) },
      }),
    );
  }

  function go(page, options) {
    options = options || {};
    page = normalizePage(page);
    var hash = routeHash(page, options.params || {});
    if (window.location.hash === hash) {
      activate();
      return;
    }
    if (options.replace) {
      window.history.replaceState(null, '', hash);
    } else {
      window.history.pushState(null, '', hash);
    }
    activate();
  }

  function register(page, initFn) {
    page = normalizePage(page);
    if (!callbacks[page]) callbacks[page] = [];
    callbacks[page].push(initFn);
    if (domReady && activePage === page) runPageInit(page);
  }

  function getParam(name) {
    return activeParams.get(name);
  }

  function onReady() {
    domReady = true;
    activate();
  }

  window.addEventListener('hashchange', activate);
  window.addEventListener('popstate', activate);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady, { once: true });
  } else {
    onReady();
  }

  window.appRouter = {
    href: href,
    go: go,
    register: register,
    currentPage: function () {
      return activePage || currentRoute().page;
    },
    getParam: getParam,
    normalizePage: normalizePage,
  };
})();
