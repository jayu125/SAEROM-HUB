/* global window */
(function () {
  'use strict';

  /**
   * bootstrap 리소스: 메인 진입에 필요한 데이터를 한 번에 불러오는 SWR 캐시.
   *
   * 범용 swr.create 위에 얇게 래핑해 다음을 추가한다:
   * - 캐시/신선 데이터에서 사용자 테마를 자동으로 <html data-theme>에 반영
   * - load(): 첫 호출 시 자동 revalidate
   *
   * 다른 페이지(설정/관리자/온보딩)도 동일 부트스트랩 캐시를 공유한다.
   */

  var resource = window.swr.create({
    key: 'bootstrap',
    fetcher: function () {
      return window.api.getBootstrap();
    },
    // 로컬-우선 정책: 사용자가 막 변경한 로컬 UI를 백그라운드 fetch 결과로
    // 다시 덮어쓰지 않도록 focus/visibility 자동 재요청을 끈다. 새로고침
    // 또는 페이지 전환 시점에만 fresh 데이터를 받는다.
    revalidateOnFocus: false,
  });

  function syncTheme(data) {
    if (!data) return;
    var theme =
      (data.user && data.user.theme) ||
      (data.site && data.site.defaultTheme) ||
      'light';
    if (window.theme) window.theme.set(theme);
  }

  // 캐시/신선 데이터 도착 시 항상 테마 동기화.
  resource.subscribe(function (state) {
    if (state.data) syncTheme(state.data);
  });

  var didLoad = false;

  function load() {
    if (didLoad) {
      resource.revalidate();
      return;
    }
    didLoad = true;
    // 캐시가 있으면 즉시 알림이 가 있다(swr.create의 초기 emit). 신선 데이터는 revalidate.
    resource.revalidate();
  }

  window.boot = {
    resource: resource,
    subscribe: resource.subscribe,
    load: load,
    revalidate: resource.revalidate,
    /**
     * 사용자 객체만 부분 갱신하고 싶을 때(낙관적 업데이트 등).
     * opts.revalidate === false 이면 즉시 서버 재요청을 하지 않습니다.
     * (서버에 아직 반영 전인 값이 덮어씌워지는 것을 막을 때 사용)
     */
    mutateUser: function (patch, opts) {
      resource.mutate(
        function (prev) {
          if (!prev) return prev;
          return Object.assign({}, prev, {
            user: Object.assign({}, prev.user || {}, patch || {}),
          });
        },
        opts,
      );
    },
    invalidate: resource.invalidate,
  };
})();
