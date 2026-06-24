/* global window, document */
(function () {
  'use strict';

  /**
   * 범용 SWR(Stale-While-Revalidate) 캐시.
   *
   *   var resource = swr.create({
   *     key: 'mainsite.bootstrap.v1',
   *     fetcher: function () { return api.getBootstrap(); },
   *     revalidateOnFocus: true,
   *   });
   *   resource.subscribe(function (state) {
   *     // state.data: 마지막으로 알려진 값 (캐시 또는 신선)
   *     // state.stale: true면 캐시(혹은 폴백), false면 방금 fetch 성공
   *     // state.error: 에러가 있으면 그 객체
   *     // state.loading: 진행 중인 revalidate가 있으면 true
   *   });
   *   resource.revalidate();           // 강제 재요청
   *   resource.mutate(newValue);       // 즉시 캐시 갱신 + 알림
   *   resource.mutate(fn(prev) -> next);
   *   resource.invalidate();           // 캐시 제거
   */

  var STORAGE_PREFIX = 'mainsite.swr.';

  function readCache(key) {
    try {
      var raw = localStorage.getItem(STORAGE_PREFIX + key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_e) {
      return null;
    }
  }

  function writeCache(key, value) {
    try {
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    } catch (_e) {
      // quota / 비활성화 시 무시
    }
  }

  function removeCache(key) {
    try {
      localStorage.removeItem(STORAGE_PREFIX + key);
    } catch (_e) {
      // 무시
    }
  }

  function create(options) {
    var key = options.key;
    var fetcher = options.fetcher;
    // 로컬-우선 정책: focus / visibilitychange 시 자동 refetch를 기본적으로 끈다.
    // (서버 응답이 늦게 도착해 사용자가 막 변경한 로컬 UI를 다시 옛 값으로
    // 덮어쓰는 케이스를 차단하기 위함. 명시적으로 true 를 준 호출만 활성화.)
    var revalidateOnFocus = options.revalidateOnFocus === true;

    if (!key || typeof fetcher !== 'function') {
      throw new Error('swr.create requires { key, fetcher }');
    }

    var listeners = [];
    var state = {
      data: null,
      stale: true,
      error: null,
      loading: false,
      fetchedAt: 0,
    };

    var inFlight = null;

    var cached = readCache(key);
    if (cached && 'data' in cached) {
      state.data = cached.data;
      state.fetchedAt = cached.fetchedAt || 0;
    }

    function emit() {
      var snapshot = {
        data: state.data,
        stale: state.stale,
        error: state.error,
        loading: state.loading,
        fetchedAt: state.fetchedAt,
      };
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i](snapshot);
        } catch (e) {
          console.error('[swr:' + key + '] listener failed', e);
        }
      }
    }

    function revalidate() {
      if (inFlight) return inFlight;
      state.loading = true;
      emit();
      inFlight = Promise.resolve()
        .then(fetcher)
        .then(
          function (data) {
            state.data = data;
            state.stale = false;
            state.error = null;
            state.loading = false;
            state.fetchedAt = Date.now();
            writeCache(key, { data: data, fetchedAt: state.fetchedAt });
            emit();
          },
          function (err) {
            state.error = err;
            state.loading = false;
            // data는 그대로 두고 stale만 유지.
            state.stale = true;
            emit();
          },
        )
        .then(function () {
          inFlight = null;
        });
      return inFlight;
    }

    function mutate(updater, opts) {
      // 로컬-우선 정책: 명시적으로 opts.revalidate === true 를 줄 때만 서버 재요청.
      // (호출자가 보낸 변경을 서버 응답이 다시 덮어쓰는 시퀀스를 막기 위함.)
      var revalidateAfter = !!(opts && opts.revalidate === true);
      var next =
        typeof updater === 'function'
          ? updater(state.data)
          : updater;
      state.data = next;
      state.stale = true;
      state.fetchedAt = Date.now();
      writeCache(key, { data: next, fetchedAt: state.fetchedAt });
      emit();
      if (revalidateAfter) revalidate();
    }

    function invalidate() {
      removeCache(key);
      state.data = null;
      state.stale = true;
      state.fetchedAt = 0;
      emit();
    }

    function subscribe(fn) {
      listeners.push(fn);
      // 초기 상태를 한 번 전달.
      try {
        fn({
          data: state.data,
          stale: state.stale,
          error: state.error,
          loading: state.loading,
          fetchedAt: state.fetchedAt,
        });
      } catch (e) {
        console.error('[swr:' + key + '] initial emit failed', e);
      }
      return function unsubscribe() {
        listeners = listeners.filter(function (l) {
          return l !== fn;
        });
      };
    }

    if (revalidateOnFocus && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') revalidate();
      });
      window.addEventListener('focus', function () {
        revalidate();
      });
    }

    return {
      key: key,
      subscribe: subscribe,
      revalidate: revalidate,
      mutate: mutate,
      invalidate: invalidate,
      get: function () {
        return state.data;
      },
    };
  }

  function clearAll() {
    try {
      var toRemove = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(STORAGE_PREFIX) === 0) toRemove.push(k);
      }
      toRemove.forEach(function (k) {
        localStorage.removeItem(k);
      });
    } catch (_e) {
      // 무시
    }
  }

  window.swr = {
    create: create,
    clearAll: clearAll,
    STORAGE_PREFIX: STORAGE_PREFIX,
  };
})();
