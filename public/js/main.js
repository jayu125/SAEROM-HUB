/* global window, document */
(function () {
  'use strict';

  var $ = window.utils.$;
  var $$ = window.utils.$$;
  var el = window.utils.el;
  var debounce = window.utils.debounce;

  function layoutDebugEnabled() {
    return window.DEBUG_LAYOUT !== false;
  }

  function layoutDebugRow(row) {
    if (!row) return row;
    return {
      key: (row.itemType || row.kind) + ':' + row.itemId,
      pageIndex: row.pageIndex,
      col: row.col,
      row: row.row,
      x: row.x,
      y: row.y,
      visible: row.visible,
      fixed: row.fixed,
      removed: row.removed,
    };
  }

  function layoutDebugItem(item) {
    if (!item) return item;
    return {
      key: itemKey(item),
      pageIndex: item.pageIndex,
      col: item.col,
      row: item.row,
      fixed: item.fixed,
      removed: item.removed,
      displayPage: item.displayPage,
      canonicalPage: item.canonicalPage,
    };
  }

  function layoutDebugRows(rows) {
    return (Array.isArray(rows) ? rows : []).map(layoutDebugRow);
  }

  function layoutDebugItems(items) {
    return (Array.isArray(items) ? items : []).map(layoutDebugItem);
  }

  function layoutDebug(label, payload) {
    if (!layoutDebugEnabled()) return;
    if (!window.console || !window.console.debug) return;
    window.console.debug('[layout]', label, payload || '');
  }

  /**
   * 데스크톱 캔버스 렌더러 + 편집 모드.
   *
   * - 헤더 아래는 영역 구분 없는 단일 캔버스.
   * - 모든 아이템은 공통 .desktop-item 컨테이너 안에 절대 좌표로 배치된다.
   * - 사용자가 저장한 layout이 있으면 그 격자 좌표(col, row)를 우선 사용하고,
   *   레거시 데이터만 (x, y) 픽셀을 격자에 스냅한다.
   *   없으면 기본 자동 격자로 (x, y)를 계산한다.
   * - 검색은 매칭되지 않는 아이템을 hidden 처리(좌표는 그대로)한다.
   * - 편집 모드: 드래그로 아이콘 이동 → 셀 단위 스냅 → 저장 시 layout으로 영속화.
   * - 일반(비편집) 모드: 저장 좌표가 현재 화면 가로 폭 안에 들어가면 그대로 렌더한다.
   *   들어가지 않을 때만, 같은 순서로 빈 칸을 채우며 줄바꿈 리플로우(displayCol/Row)를 쓴다.
   */

  // ---- 격자 ----
  // 레거시 레이아웃(x/y만 있는 저장값) 해석용 — 과거 기본 칸 크기.
  var LEGACY_GRID_W = 112;
  var LEGACY_GRID_H = 120;
  var APP_COLS = 1;
  var APP_ROWS = 1;
  /** 서버·저장 layout 의 x·와 레거시 px→col 해석용 — 항상 고정 (layoutGrid.js 과 동일). */
  var LEGACY_CANVAS_PAD_X = 8;
  var CANVAS_PAD_Y = 8;
  /** 페이지(바탕화면 분할) 한도 — 백엔드 desktopGrid 와 동기. */
  var PAGE_COUNT_MIN = 1;
  var PAGE_COUNT_MAX = 6;
  var PAGE_GAP_MIN = 0;
  var PAGE_GAP_MAX = 64;
  /** 페이지 헤더(라벨) 높이 (px). 시각적 구분 + 페이지 정렬 기준. */
  var PAGE_HEADER_H = 28;
  /** 편집 모드 캔버스 하단 +버튼 영역(px) — 페이지 추가 트리거. */
  var ADD_PAGE_BTN_H = 56;
  /**
   * 편집 모드의 최소 논리 작업대 크기.
   * 창을 좁힌 상태에서도 크롬북급 격자를 유지하고, 부족한 영역은 스크롤로 접근한다.
   */
  var EDIT_GRID_MIN_VIEWPORT_W = 1024;
  var EDIT_GRID_MIN_VIEWPORT_H = 720;
  var EDIT_GRID_SAFE_GAP_X = 48;
  var EDIT_GRID_SAFE_GAP_Y = 96;

  function clampPageIndex(n) {
    var x = Number(n);
    if (!isFinite(x)) return 0;
    return Math.max(0, Math.min(PAGE_COUNT_MAX - 1, Math.round(x)));
  }

  /**
   * 현재 페이지 헤더 영역 높이(px).
   * 평상 모드에서는 0 — 페이지 간격이 0이면 페이지가 시각적으로 완전히 붙는다.
   * 편집 모드에서는 PAGE_HEADER_H 만큼 본문 위에 헤더 영역이 잡힌다.
   */
  function currentPageHeaderH() {
    return state.editMode ? PAGE_HEADER_H : 0;
  }

  /** 한 페이지 본문 영역의 높이(px) — pageRowsBase * gridCellH. */
  function pageBodyHeightPx() {
    return state.pageRowsBase * state.gridCellH;
  }

  /** 페이지 i 시작 Y (절대 캔버스 좌표 · 헤더 포함 시작). */
  function pageStartY(pageIndex) {
    var i = clampPageIndex(pageIndex);
    return CANVAS_PAD_Y + i * (currentPageHeaderH() + pageBodyHeightPx() + state.pageGap);
  }

  /** 페이지 i 본문 시작 Y (헤더 아래) — 아이템 row=0 이 놓이는 절대 y. */
  function pageBodyStartY(pageIndex) {
    return pageStartY(pageIndex) + currentPageHeaderH();
  }

  function colToPx(col) {
    return state.canvasPadX + col * state.gridCellW;
  }
  /** 로컬 row(페이지 내) → 절대 캔버스 y (페이지 보정 포함). */
  function rowToPx(row, pageIndex) {
    return pageBodyStartY(pageIndex || 0) + row * state.gridCellH;
  }
  /** 캔버스 로컬 좌표 → 열 (현재 화면의 대칭 패딩 반영). */
  function pxToCol(px) {
    return Math.max(0, Math.round((px - state.canvasPadX) / state.gridCellW));
  }
  /** 예전에 저장된 x 픽셀만 해석할 때 (고정 8px 기준 · 고정 112px 칸 너비). */
  function pxToColLegacy(px) {
    return Math.max(0, Math.round((px - LEGACY_CANVAS_PAD_X) / LEGACY_GRID_W));
  }
  /** 절대 캔버스 y → (pageIndex, localRow). 페이지 갭/헤더 영역은 가까운 페이지로 흡수. */
  function pxToPageRow(py) {
    var pageH = currentPageHeaderH() + pageBodyHeightPx() + state.pageGap;
    var rawY = py - CANVAS_PAD_Y;
    var pIdx = Math.floor(rawY / pageH);
    if (pIdx < 0) pIdx = 0;
    if (pIdx > state.pageCount - 1) pIdx = state.pageCount - 1;
    var localY = py - pageBodyStartY(pIdx);
    var row = Math.round(localY / state.gridCellH);
    if (row < 0) row = 0;
    return { pageIndex: pIdx, row: row };
  }
  /** 절대 캔버스 y → 로컬 row만 (현재 아이템의 pageIndex 기준). 드래그 미사용 시. */
  function pxToRow(py, pageIndex) {
    return Math.max(0, Math.round((py - pageBodyStartY(pageIndex || 0)) / state.gridCellH));
  }
  /** 레거시 y 픽셀·카탈로그 defaultY 해석용 (과거 120px 행 높이, 페이지 무시). */
  function pxToRowLegacy(px) {
    return Math.max(0, Math.round((px - CANVAS_PAD_Y) / LEGACY_GRID_H));
  }

  /** 두 격자 사각형 영역의 충돌 검사 (열린 구간 비교) */
  function rectsOverlap(a, b) {
    return !(
      a.col + a.colSpan <= b.col ||
      b.col + b.colSpan <= a.col ||
      a.row + a.rowSpan <= b.row ||
      b.row + b.rowSpan <= a.row
    );
  }

  var state = {
    items: [], // [{ kind, id, view, node, _wrap, sortOrder, fixed, col, row, colSpan, rowSpan, removed, x, y }]
    query: '',
    bootstrapData: null,
    redirected: false,
    editMode: false,
    /** 편집 시작 시점의 (col, row, fixed, removed) 백업. itemKey -> {...} */
    snapshot: null,
    /** 캔버스에서 격자로 들어갈 수 있는 가용 열 수 (리사이즈 때 갱신) */
    canvasCols: 1,
    /** 한 페이지 행 수 (= pageRowsBase 의 alias — 충돌 회피 후보 탐색 한도) */
    canvasRows: 8,
    /** 선택된 아이템 키 집합 (편집 모드 한정) */
    selection: Object.create(null), // { key: true }
    /** Undo / Redo 스택 (편집 모드 한정, 종료 시 비움) */
    history: [],
    future: [],
    /** 마퀴(드래그 선택) 상태 */
    marquee: null,
    /** 평상 모드 long press 컨텍스트 */
    pressCtx: null,
    /** 가로: 그리드 블록을 캔버스 안에서 좌우 대칭 여백으로 띄운 픽셀 오프셋 */
    canvasPadX: LEGACY_CANVAS_PAD_X,
    /** 사용자 설정 격자 칸 크기(px) — 앱·위젯 간 간격 기준 */
    gridCellW: 112,
    gridCellH: 120,
    /** 사용자가 보유한 페이지 개수 (1~6). */
    pageCount: 1,
    /** 페이지 사이 픽셀 갭 (0~64). 0이면 페이지가 자연 스크롤로 이어진다. */
    pageGap: 16,
    /** 한 페이지가 가지는 row 수 (현재 viewport 에 맞춰 자동 계산). */
    pageRowsBase: 8,
    layoutSync: {
      timer: null,
      inFlight: false,
      queued: null,
      version: 0,
    },
  };

  // ── DOM 캐시 ───────────────────────────────────────────────────────────
  // 매 이벤트마다 querySelector 를 반복하지 않도록 자주 쓰는 요소를 여기에 보관한다.
  var _dom = {
    canvas: null,           // [data-canvas]
    badge: null,            // [data-selection-badge]
    selCount: null,         // [data-selection-count]
    onlyEls: null,          // NodeList [data-selection-only]  (정적 캐시)
    pageBgs: [],            // [data-page-bg]  배열
    pageHeaders: [],        // [data-page-header] 배열
    pageAddBtn: null,       // [data-page-add]
  };

  function _cacheCanvas() {
    _dom.canvas = $('[data-canvas]') || null;
    return _dom.canvas;
  }

  function _getCanvas() {
    return _dom.canvas || _cacheCanvas();
  }

  /** rebuildItems / renderPageChrome 호출 직후 크롬 요소 캐시 갱신 */
  function _cachePageChromeRefs() {
    var cv = _getCanvas();
    if (!cv) return;
    _dom.pageBgs = Array.prototype.slice.call(cv.querySelectorAll('[data-page-bg]'));
    _dom.pageHeaders = Array.prototype.slice.call(cv.querySelectorAll('[data-page-header]'));
    _dom.pageAddBtn = cv.querySelector('[data-page-add]') || null;
  }

  function _cacheSelectionRefs() {
    _dom.badge = $('[data-selection-badge]') || null;
    _dom.selCount = _dom.badge ? $('[data-selection-count]', _dom.badge) : null;
    // NodeList 는 live 이지만 querySelectorAll 결과를 배열로 정적 캐시한다.
    _dom.onlyEls = Array.prototype.slice.call(
      document.querySelectorAll('[data-selection-only]')
    );
  }

  // ── 아이템 키 맵 ─────────────────────────────────────────────────────────
  // findItemByKey 를 O(1) 으로 만든다. rebuildItems 에서 갱신.
  var _itemByKey = Object.create(null);

  function itemKey(it) {
    return it.kind + ':' + it.id;
  }

  function findItemByKey(key) {
    return _itemByKey[key] || null;
  }

  function _rebuildItemKeyMap() {
    _itemByKey = Object.create(null);
    for (var i = 0; i < state.items.length; i++) {
      _itemByKey[itemKey(state.items[i])] = state.items[i];
    }
  }

  function selectionSize() {
    return Object.keys(state.selection).length;
  }

  function clampDesktopSpan(v, min, max, def) {
    var n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.round(Math.min(max, Math.max(min, n)));
  }

  function syncGridFromBootstrap(data) {
    data = data || {};
    var site = data.site || {};
    var user = data.user || {};
    var L = site.desktopGridLimits;
    if (!L) {
      L = {
        wMin: 96,
        wMax: 136,
        wDef: 112,
        hMin: 104,
        hMax: 152,
        hDef: 120,
        pageCountMin: PAGE_COUNT_MIN,
        pageCountMax: PAGE_COUNT_MAX,
        pageCountDef: 1,
        pageGapMin: PAGE_GAP_MIN,
        pageGapMax: PAGE_GAP_MAX,
        pageGapDef: 16,
      };
    }
    state.gridCellW = clampDesktopSpan(
      user.desktopGridW,
      L.wMin,
      L.wMax,
      L.wDef,
    );
    state.gridCellH = clampDesktopSpan(
      user.desktopGridH,
      L.hMin,
      L.hMax,
      L.hDef,
    );
    state.pageCount = clampDesktopSpan(
      user.desktopPageCount,
      L.pageCountMin || PAGE_COUNT_MIN,
      L.pageCountMax || PAGE_COUNT_MAX,
      L.pageCountDef || 1,
    );
    state.pageGap = clampDesktopSpan(
      user.desktopPageGap,
      L.pageGapMin != null ? L.pageGapMin : PAGE_GAP_MIN,
      L.pageGapMax != null ? L.pageGapMax : PAGE_GAP_MAX,
      L.pageGapDef != null ? L.pageGapDef : 16,
    );
  }

  function init() {
    bindResize();
    bindEditActions();
    bindKeyboard();
    bindCanvasMarquee();
    bindSpacingModal();
    bindLauncherModal();
    bindRouteRefresh();
    bindDesktopContextMenuGuard();
    window.utils.patchNavigationAnchors(document);
    window.boot.subscribe(onBootstrap);
    window.boot.load();
  }

  /**
   * 데스크탑 페이지의 캔버스/액션 영역에서 우클릭 컨텍스트 메뉴를 막는다.
   * 설정/관리자/온보딩 등 입력이 필요한 영역에는 적용하지 않는다.
   */
  function bindDesktopContextMenuGuard() {
    document.addEventListener(
      'contextmenu',
      function (e) {
        if (e.target.closest('input,textarea,[contenteditable="true"]')) return;
        var desktop = e.target.closest('[data-desktop]');
        if (!desktop) return;
        e.preventDefault();
      },
      { capture: true },
    );
  }

  function spacingFallbackLimits() {
    return {
      wMin: 96,
      wMax: 136,
      wDef: 112,
      hMin: 104,
      hMax: 152,
      hDef: 120,
    };
  }

  function getSpacingLimits() {
    var site = (state.bootstrapData && state.bootstrapData.site) || {};
    return site.desktopGridLimits || spacingFallbackLimits();
  }

  function fillSpacingModalControls() {
    var wInput = $('[data-spacing-w]');
    var hInput = $('[data-spacing-h]');
    var wVal = $('[data-spacing-w-value]');
    var hVal = $('[data-spacing-h-value]');
    if (!wInput || !hInput) return;
    var L = getSpacingLimits();
    var u = (state.bootstrapData && state.bootstrapData.user) || {};
    wInput.min = String(L.wMin);
    wInput.max = String(L.wMax);
    hInput.min = String(L.hMin);
    hInput.max = String(L.hMax);
    var w = Number(u.desktopGridW);
    var h = Number(u.desktopGridH);
    if (!Number.isFinite(w)) w = L.wDef;
    if (!Number.isFinite(h)) h = L.hDef;
    w = Math.min(L.wMax, Math.max(L.wMin, Math.round(w)));
    h = Math.min(L.hMax, Math.max(L.hMin, Math.round(h)));
    wInput.value = String(w);
    hInput.value = String(h);
    if (wVal) wVal.textContent = w + 'px';
    if (hVal) hVal.textContent = h + 'px';

    var gapInput = $('[data-spacing-page-gap]');
    var gapVal = $('[data-spacing-page-gap-value]');
    if (gapInput) {
      var gMin = Number.isFinite(L.pageGapMin) ? L.pageGapMin : PAGE_GAP_MIN;
      var gMax = Number.isFinite(L.pageGapMax) ? L.pageGapMax : PAGE_GAP_MAX;
      var gDef = Number.isFinite(L.pageGapDef) ? L.pageGapDef : 16;
      var g = Number(u.desktopPageGap);
      if (!Number.isFinite(g)) g = gDef;
      g = Math.min(gMax, Math.max(gMin, Math.round(g)));
      gapInput.min = String(gMin);
      gapInput.max = String(gMax);
      gapInput.value = String(g);
      if (gapVal) gapVal.textContent = g + 'px';
    }
  }

  function applySpacingPreview(w, h, gap) {
    var L = getSpacingLimits();
    state.gridCellW = clampDesktopSpan(w, L.wMin, L.wMax, L.wDef);
    state.gridCellH = clampDesktopSpan(h, L.hMin, L.hMax, L.hDef);
    if (gap != null) {
      state.pageGap = clampDesktopSpan(
        gap,
        L.pageGapMin != null ? L.pageGapMin : PAGE_GAP_MIN,
        L.pageGapMax != null ? L.pageGapMax : PAGE_GAP_MAX,
        L.pageGapDef != null ? L.pageGapDef : 16,
      );
    }
    layoutAndRender();
  }

  var spacingSaveQueued = null;

  function flushSpacingSave() {
    spacingSaveQueued = null;
    var wInput = $('[data-spacing-w]');
    var hInput = $('[data-spacing-h]');
    var gapInput = $('[data-spacing-page-gap]');
    if (!wInput || !hInput || !state.bootstrapData || !state.bootstrapData.user) return;
    var uw = Number(wInput.value);
    var uh = Number(hInput.value);
    var ug = gapInput ? Number(gapInput.value) : null;
    var u = state.bootstrapData.user;
    var cw = Number(u.desktopGridW);
    var ch = Number(u.desktopGridH);
    var cg = Number(u.desktopPageGap);
    var L = getSpacingLimits();
    if (!Number.isFinite(cw)) cw = L.wDef;
    if (!Number.isFinite(ch)) ch = L.hDef;
    if (!Number.isFinite(cg))
      cg = L.pageGapDef != null ? L.pageGapDef : 16;
    var nothingChanged =
      uw === cw &&
      uh === ch &&
      (ug == null || ug === cg);
    if (nothingChanged) return;

    var prevPatch = { desktopGridW: cw, desktopGridH: ch, desktopPageGap: cg };
    var nextPatch = { desktopGridW: uw, desktopGridH: uh };
    if (ug != null) nextPatch.desktopPageGap = ug;
    Object.assign(u, nextPatch);
    window.boot.mutateUser(nextPatch);

    window.api.updateUserSettings(nextPatch).then(
      function () {
        showHint('바탕화면 간격을 저장했어요');
        // 로컬-우선: 서버 재요청으로 사용자 화면을 다시 그리지 않는다.
      },
      function (err) {
        Object.assign(u, prevPatch);
        window.boot.mutateUser(prevPatch, { revalidate: false });
        syncGridFromBootstrap(state.bootstrapData);
        layoutAndRender();
        fillSpacingModalControls();
        showHint(
          '저장 실패: ' + ((err && err.message) || '알 수 없는 오류'),
          true,
        );
      },
    );
  }

  function scheduleSpacingPersist() {
    if (spacingSaveQueued) clearTimeout(spacingSaveQueued);
    spacingSaveQueued = setTimeout(flushSpacingSave, 450);
  }

  function spacingPopoverIsOpen() {
    var pop = $('[data-spacing-popover]');
    return !!(pop && pop.classList.contains('spacing-popover--open'));
  }

  function openSpacingPopover() {
    var pop = $('[data-spacing-popover]');
    var toggle = $('[data-spacing-toggle]');
    if (!pop) return;
    fillSpacingModalControls();
    pop.classList.add('spacing-popover--open');
    pop.setAttribute('aria-hidden', 'false');
    if (toggle) toggle.setAttribute('aria-expanded', 'true');
  }

  function closeSpacingPopover() {
    var pop = $('[data-spacing-popover]');
    var toggle = $('[data-spacing-toggle]');
    if (!pop) return;
    pop.classList.remove('spacing-popover--open');
    pop.setAttribute('aria-hidden', 'true');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }

  function toggleSpacingPopover() {
    if (spacingPopoverIsOpen()) closeSpacingPopover();
    else openSpacingPopover();
  }

  function bindSpacingModal() {
    if (!$('[data-spacing-popover]')) return;

    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-action="spacing-modal-open"]')) {
        e.preventDefault();
        toggleSpacingPopover();
      }
    });

    document.addEventListener(
      'pointerdown',
      function (e) {
        if (!spacingPopoverIsOpen()) return;
        var p = $('[data-spacing-popover]');
        var t = $('[data-spacing-toggle]');
        if (p && p.contains(e.target)) return;
        if (t && t.contains(e.target)) return;
        closeSpacingPopover();
      },
      true,
    );

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var launcherEl = $('[data-launcher-modal]');
      if (launcherEl && !launcherEl.hidden) return;
      if (!spacingPopoverIsOpen()) return;
      closeSpacingPopover();
    });

    var wInput = $('[data-spacing-w]');
    var hInput = $('[data-spacing-h]');
    var wVal = $('[data-spacing-w-value]');
    var hVal = $('[data-spacing-h-value]');
    var gapInput = $('[data-spacing-page-gap]');
    var gapVal = $('[data-spacing-page-gap-value]');
    if (!wInput || !hInput) return;

    function syncLabels() {
      if (wVal) wVal.textContent = wInput.value + 'px';
      if (hVal) hVal.textContent = hInput.value + 'px';
      if (gapInput && gapVal) gapVal.textContent = gapInput.value + 'px';
    }

    function onRangeInput() {
      syncLabels();
      applySpacingPreview(
        Number(wInput.value),
        Number(hInput.value),
        gapInput ? Number(gapInput.value) : null,
      );
      scheduleSpacingPersist();
    }

    wInput.addEventListener('input', onRangeInput);
    hInput.addEventListener('input', onRangeInput);
    if (gapInput) gapInput.addEventListener('input', onRangeInput);
  }

  // ---------- 런처(홈에 숨긴 앱·위젯 다시 추가) ----------

  var launcherPickState = {
    tab: 'apps',
    selection: Object.create(null),
    composerOpen: false,
  };

  function cloneLayoutRows(layout) {
    try {
      return JSON.parse(JSON.stringify(Array.isArray(layout) ? layout : []));
    } catch (_e) {
      return [];
    }
  }

  function layoutRowKey(itemType, itemId) {
    return itemType + ':' + itemId;
  }

  /** 레이아웃 행이 사용자에 의해 숨김/삭제 처리된 경우 (시트 등에서 문자열로 올 수 있음) */
  function layoutRowExplicitlyHidden(row) {
    if (!row) return false;
    if (row.visible === false) return true;
    if (row.visible === 'false') return true;
    return false;
  }

  /**
   * saveUserLayout 전체 치환 시, 현재 편집 중인 아이템만 덮어쓰고
   * 캔버스에 없는(숨김) 앱·위젯 행은 이전 레이아웃에서 유지한다.
   */
  function mergeLayoutForSave(payloadRows) {
    var prev = cloneLayoutRows(
      state.bootstrapData && state.bootstrapData.layout,
    );
    layoutDebug('mergeLayoutForSave:start', {
      pageCount: state.pageCount,
      prev: layoutDebugRows(prev),
      payload: layoutDebugRows(payloadRows),
    });
    var payloadByKey = Object.create(null);
    for (var i = 0; i < payloadRows.length; i++) {
      var p = payloadRows[i];
      if (!p || !p.itemType || !p.itemId) continue;
      payloadByKey[layoutRowKey(p.itemType, p.itemId)] = p;
    }
    var merged = [];
    var seenPayload = Object.create(null);

    for (var j = 0; j < prev.length; j++) {
      var r = prev[j];
      if (!r || !r.itemType || !r.itemId) continue;
      var k = layoutRowKey(r.itemType, r.itemId);
      if (payloadByKey[k]) {
        merged.push(payloadByKey[k]);
        seenPayload[k] = true;
      } else {
        merged.push(r);
      }
    }

    for (var pk in payloadByKey) {
      if (!Object.prototype.hasOwnProperty.call(payloadByKey, pk)) continue;
      if (seenPayload[pk]) continue;
      merged.push(payloadByKey[pk]);
    }

    layoutDebug('mergeLayoutForSave:result', {
      pageCount: state.pageCount,
      merged: layoutDebugRows(merged),
    });
    return merged;
  }

  function copyLayoutRows(rows) {
    try {
      return JSON.parse(JSON.stringify(Array.isArray(rows) ? rows : []));
    } catch (_e) {
      return [];
    }
  }

  function applyLayoutLocally(rows) {
    var next = copyLayoutRows(rows);
    layoutDebug('applyLayoutLocally', {
      pageCount: state.pageCount,
      rows: layoutDebugRows(next),
    });
    if (state.bootstrapData) {
      state.bootstrapData = Object.assign({}, state.bootstrapData, {
        layout: next,
      });
    }
    if (window.boot && window.boot.resource) {
      window.boot.resource.mutate(
        function (prev) {
          if (!prev) return prev;
          return Object.assign({}, prev, { layout: next });
        },
        { revalidate: false },
      );
    }
  }

  function flushLayoutSync() {
    var sync = state.layoutSync;
    if (sync.inFlight || !sync.queued) return;

    var payload = copyLayoutRows(sync.queued.rows);
    var version = sync.queued.version;
    var quiet = !!sync.queued.quiet;
    layoutDebug('flushLayoutSync:payload', {
      version: version,
      quiet: quiet,
      pageCount: state.pageCount,
      rows: layoutDebugRows(payload),
    });
    sync.queued = null;
    sync.inFlight = true;

    window.api.saveUserLayout(payload).then(
      function () {
        layoutDebug('flushLayoutSync:success', {
          version: version,
          pageCount: state.pageCount,
          rows: layoutDebugRows(payload),
        });
        sync.inFlight = false;
        if (sync.queued) {
          flushLayoutSync();
          return;
        }
        if (!quiet && version === sync.version) {
          showHint('레이아웃이 저장되었어요');
        }
        // 로컬-우선 정책: 서버 응답을 받아 다시 fresh 데이터로 덮어쓰지 않는다.
        // (이미 캐시에 우리가 보낸 로컬 상태가 있고, 사용자는 그 화면을 본다.)
      },
      function (err) {
        layoutDebug('flushLayoutSync:error', {
          version: version,
          message: err && err.message,
          rows: layoutDebugRows(payload),
        });
        sync.inFlight = false;
        if (sync.queued) {
          flushLayoutSync();
          return;
        }
        showHint(
          '서버 저장 실패: ' + ((err && err.message) || '알 수 없는 오류'),
          true,
        );
      },
    );
  }

  function saveLayoutEventually(rows, opts) {
    opts = opts || {};
    var sync = state.layoutSync;
    var delay = Number.isFinite(opts.delay) ? opts.delay : 900;
    sync.version += 1;
    var version = sync.version;
    layoutDebug('saveLayoutEventually:queue', {
      version: version,
      delay: delay,
      pageCount: state.pageCount,
      rows: layoutDebugRows(rows),
    });

    applyLayoutLocally(rows);
    sync.queued = {
      rows: copyLayoutRows(rows),
      version: version,
      quiet: !!opts.quiet,
    };

    if (sync.timer) clearTimeout(sync.timer);
    if (delay <= 0) {
      sync.timer = null;
      flushLayoutSync();
      return;
    }
    sync.timer = setTimeout(function () {
      sync.timer = null;
      flushLayoutSync();
    }, delay);
  }

  function findLayoutRowIndex(rows, itemType, itemId) {
    var k = layoutRowKey(itemType, itemId);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r) continue;
      if (layoutRowKey(r.itemType, r.itemId) === k) return i;
    }
    return -1;
  }

  function defaultWidgetSpansFromSpec(spec) {
    var colSpan =
      Number.isFinite(spec.colSpan) && spec.colSpan > 0
        ? spec.colSpan
        : Math.max(1, Math.ceil((spec.width || 256) / state.gridCellW));
    var rowSpan =
      Number.isFinite(spec.rowSpan) && spec.rowSpan > 0
        ? spec.rowSpan
        : Math.max(1, Math.ceil((spec.height || 200) / state.gridCellH));
    return { colSpan: colSpan, rowSpan: rowSpan };
  }

  /** 저장값·카탈로그 min/max 로 위젯 격자 크기 결정 */
  function clampWidgetSpans(spec, saved) {
    saved = saved || {};
    var def = defaultWidgetSpansFromSpec(spec);
    var minCS = Number.isFinite(spec.minColSpan) ? spec.minColSpan : def.colSpan;
    var maxCS = Number.isFinite(spec.maxColSpan) ? spec.maxColSpan : def.colSpan;
    var minRS = Number.isFinite(spec.minRowSpan) ? spec.minRowSpan : def.rowSpan;
    var maxRS = Number.isFinite(spec.maxRowSpan) ? spec.maxRowSpan : def.rowSpan;
    minCS = Math.min(minCS, maxCS);
    minRS = Math.min(minRS, maxRS);
    var cs = Number.isFinite(saved.colSpan) ? saved.colSpan : def.colSpan;
    var rs = Number.isFinite(saved.rowSpan) ? saved.rowSpan : def.rowSpan;
    cs = Math.round(cs);
    rs = Math.round(rs);
    cs = Math.min(maxCS, Math.max(minCS, cs));
    rs = Math.min(maxRS, Math.max(minRS, rs));
    cs = Math.max(1, cs);
    rs = Math.max(1, rs);
    return { colSpan: cs, rowSpan: rs };
  }

  function widgetSpansForSpec(spec) {
    return clampWidgetSpans(spec, {});
  }

  function buildOccupiedByPage(rows, catalogById) {
    var byPage = Object.create(null);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || layoutRowExplicitlyHidden(r)) continue;
      var col = Number.isFinite(r.col) ? r.col : pxToColLegacy(r.x);
      var gridRow = Number.isFinite(r.row) ? r.row : pxToRowLegacy(r.y);
      var pi = clampPageIndex(r.pageIndex);
      var rect;
      if (r.itemType === 'app') {
        rect = { col: col, row: gridRow, colSpan: APP_COLS, rowSpan: APP_ROWS };
      } else if (r.itemType === 'widget') {
        var spec = catalogById[r.itemId];
        if (!spec) continue;
        var sp = clampWidgetSpans(spec, r);
        rect = { col: col, row: gridRow, colSpan: sp.colSpan, rowSpan: sp.rowSpan };
      } else {
        continue;
      }
      if (!byPage[pi]) byPage[pi] = [];
      byPage[pi].push(rect);
    }
    return byPage;
  }

  /** 페이지를 순회하면서 빈 슬롯 탐색. 없으면 한도 내에서 새 페이지를 채워가며 시도. */
  function findFreeSlotAcrossPages(mover, preferPage, byPage, currentPageCount) {
    var total = currentPageCount;
    for (var p = preferPage; p < total; p++) {
      var slot = findFreeSlot(mover, { col: 0, row: 0 }, byPage[p] || [], null);
      if (slot) return { pageIndex: p, col: slot.col, row: slot.row, addedPages: 0 };
    }
    // 한도 안에서 새 페이지를 만들며 다시 시도.
    var addedPages = 0;
    while (total + addedPages < PAGE_COUNT_MAX) {
      addedPages += 1;
      var newPage = total + addedPages - 1;
      // 새 빈 페이지에서는 항상 (0, 0)에 들어갈 수 있다.
      return {
        pageIndex: newPage,
        col: 0,
        row: 0,
        addedPages: addedPages,
      };
    }
    return null;
  }

  function layoutXYForCell(col, row, pageIndex) {
    return {
      col: col,
      row: row,
      x: LEGACY_CANVAS_PAD_X + col * state.gridCellW,
      y: rowToPx(row, pageIndex || 0),
    };
  }

  function appVisibleOnDesktop(layout, appId) {
    for (var i = 0; i < layout.length; i++) {
      var row = layout[i];
      if (
        row &&
        row.itemType === 'app' &&
        row.itemId === appId &&
        !layoutRowExplicitlyHidden(row)
      ) {
        return true;
      }
    }
    return false;
  }

  function getLauncherAvailableApps(data) {
    data = data || {};
    var apps = Array.isArray(data.apps) ? data.apps : [];
    var layout = Array.isArray(data.layout) ? data.layout : [];
    return apps.filter(function (a) {
      if (!a || a.enabled === false) return false;
      if (a.isUserApp) {
        return !appVisibleOnDesktop(layout, a.appId);
      }
      for (var i = 0; i < layout.length; i++) {
        var row = layout[i];
        if (
          row &&
          row.itemType === 'app' &&
          row.itemId === a.appId &&
          layoutRowExplicitlyHidden(row)
        ) {
          return true;
        }
      }
      return false;
    });
  }

  function getLauncherAvailableWidgets(data) {
    data = data || {};
    var catalog = Array.isArray(data.widgetCatalog) ? data.widgetCatalog : [];
    var layout = Array.isArray(data.layout) ? data.layout : [];
    var savedById = Object.create(null);
    for (var i = 0; i < layout.length; i++) {
      var row = layout[i];
      if (row && row.itemType === 'widget' && row.itemId) {
        savedById[row.itemId] = row;
      }
    }
    return catalog.filter(function (spec) {
      if (!spec || !spec.id) return false;
      var saved = savedById[spec.id];
      if (saved) return layoutRowExplicitlyHidden(saved);
      return spec.defaultVisible === false;
    });
  }

  function syncLauncherTabUI() {
    var tab = launcherPickState.tab || 'apps';
    $$('[data-launcher-tab]').forEach(function (btn) {
      var t = btn.getAttribute('data-launcher-tab');
      btn.classList.toggle('launcher-modal__tab--active', t === tab);
    });
    $$('[data-launcher-pane]').forEach(function (pane) {
      var p = pane.getAttribute('data-launcher-pane');
      pane.hidden = p !== tab;
    });
  }

  function clearLauncherComposeForm() {
    var n = $('[data-launcher-compose-name]');
    var ic = $('[data-launcher-compose-icon]');
    var u = $('[data-launcher-compose-url]');
    var t = $('[data-launcher-compose-tags]');
    if (n) n.value = '';
    if (ic) ic.value = '';
    if (u) u.value = '';
    if (t) t.value = '';
  }

  function submitLauncherUserApp() {
    var n = $('[data-launcher-compose-name]');
    var ic = $('[data-launcher-compose-icon]');
    var u = $('[data-launcher-compose-url]');
    var t = $('[data-launcher-compose-tags]');
    var sub = $('[data-launcher-compose-submit]');
    var can = $('[data-launcher-compose-cancel]');
    var name = n && String(n.value || '').trim();
    var url = u && String(u.value || '').trim();
    var iconUrl = ic && String(ic.value || '').trim();
    var tags = t && String(t.value || '').trim();
    if (!name) {
      showHint('앱 이름을 입력해 주세요', true);
      if (n) n.focus();
      return;
    }
    if (!url) {
      showHint('리다이렉트 URL을 입력해 주세요', true);
      if (u) u.focus();
      return;
    }
    function setBusy(busy) {
      if (sub) sub.disabled = busy;
      if (can) can.disabled = busy;
    }
    setBusy(true);
    window.api
      .createUserApp({
        name: name,
        url: url,
        iconUrl: iconUrl,
        tags: tags,
      })
      .then(
        function () {
          launcherPickState.composerOpen = false;
          clearLauncherComposeForm();
          showHint('앱을 만들었어요');
          if (window.boot && window.boot.revalidate) window.boot.revalidate();
          else renderLauncherGrids();
          setBusy(false);
        },
        function (err) {
          showHint(
            '만들기 실패: ' + ((err && err.message) || '알 수 없는 오류'),
            true,
          );
          setBusy(false);
        },
      );
  }

  function renderLauncherGrids() {
    var data = state.bootstrapData || {};
    var appsPane = $('[data-launcher-grid-apps]');
    var widgetsPane = $('[data-launcher-grid-widgets]');
    if (!appsPane || !widgetsPane) return;

    var compose = $('[data-launcher-compose]');
    if (compose) compose.hidden = !launcherPickState.composerOpen;

    var availApps = getLauncherAvailableApps(data);
    appsPane.innerHTML = '';

    function appendLauncherCreateTile(container) {
      var dimmed = launcherPickState.composerOpen;
      var btn = el('button', {
        type: 'button',
        class:
          'launcher-tile launcher-tile--create' +
          (dimmed ? ' launcher-tile--create-dim' : ''),
      });
      if (!dimmed) btn.dataset.launcherOpenCompose = '1';
      else btn.disabled = true;
      var thumb = el('div', {
        class: 'launcher-tile__thumb launcher-tile__thumb--plus',
      });
      thumb.textContent = '+';
      btn.appendChild(thumb);
      btn.appendChild(
        el('div', { class: 'launcher-tile__name' }, '앱 만들기'),
      );
      container.appendChild(btn);
    }

    appendLauncherCreateTile(appsPane);

    availApps.forEach(function (app) {
      var id = app.appId;
      var key = layoutRowKey('app', id);
      var picked = !!launcherPickState.selection[key];
      var card = el('button', {
        type: 'button',
        class: 'launcher-tile' + (picked ? ' launcher-tile--picked' : ''),
        dataset: {
          launcherPick: '1',
          kind: 'app',
          id: id,
        },
      });
      var thumb = el('div', { class: 'launcher-tile__thumb' });
      var launcherIcon =
        window.appIconPack &&
        typeof window.appIconPack.resolveAppIcon === 'function'
          ? window.appIconPack.resolveAppIcon(app)
          : app.iconUrl || '';
      if (launcherIcon) {
        var im = el('img', {
          alt: '',
          loading: 'lazy',
          referrerpolicy: 'no-referrer',
        });
        if (launcherIcon.indexOf('data:') === 0) {
          im.src = launcherIcon;
        } else if (window.iconSwr && typeof window.iconSwr.attach === 'function') {
          window.iconSwr.attach(im, launcherIcon, {});
        } else {
          im.src = launcherIcon;
        }
        thumb.appendChild(im);
      } else {
        thumb.textContent = (app.name || '?').slice(0, 1);
      }
      card.appendChild(thumb);
      card.appendChild(
        el('div', { class: 'launcher-tile__name' }, app.name || id),
      );
      appsPane.appendChild(card);
    });

    if (!availApps.length && !launcherPickState.composerOpen) {
      appsPane.appendChild(
        el(
          'p',
          { class: 'launcher-modal__empty launcher-modal__empty--fullrow dim' },
          [
            '숨긴 앱이 없어요. 편집 모드에서 Delete로 삭제하거나 바탕화면 밖으로 끌어 제거한 앱은 여기서 다시 추가할 수 있어요. 위쪽에서 새 앱을 만들 수도 있어요.',
          ],
        ),
      );
    }

    var availWidgets = getLauncherAvailableWidgets(data);
    widgetsPane.innerHTML = '';
    if (!availWidgets.length) {
      widgetsPane.appendChild(
        el('p', { class: 'launcher-modal__empty dim' }, [
          '추가할 위젯이 없어요. 바탕화면에서 숨긴 위젯만 목록에 표시됩니다.',
        ]),
      );
    } else {
      availWidgets.forEach(function (spec) {
        var id = spec.id;
        var key = layoutRowKey('widget', id);
        var picked = !!launcherPickState.selection[key];
        var card = el('button', {
          type: 'button',
          class: 'launcher-tile launcher-tile--widget' + (picked ? ' launcher-tile--picked' : ''),
          dataset: {
            launcherPick: '1',
            kind: 'widget',
            id: id,
          },
        });
        card.appendChild(
          el(
            'div',
            { class: 'launcher-tile__thumb launcher-tile__thumb--widget' },
            (spec.title || id).slice(0, 2),
          ),
        );
        card.appendChild(
          el('div', { class: 'launcher-tile__name' }, spec.title || id),
        );
        widgetsPane.appendChild(card);
      });
    }
  }

  function renderLauncherChips() {
    var wrap = $('[data-launcher-selected]');
    if (!wrap) return;
    wrap.innerHTML = '';
    var keys = Object.keys(launcherPickState.selection);
    if (!keys.length) {
      wrap.appendChild(
        el('span', { class: 'launcher-modal__selected-hint dim' }, [
          '선택한 항목이 여기 표시됩니다. 타일을 눌러 선택하거나 선택을 해제하세요.',
        ]),
      );
      return;
    }
    keys.forEach(function (k) {
      var entry = launcherPickState.selection[k];
      if (!entry) return;
      var chip = el('div', { class: 'launcher-chip' });
      var rm = el('button', {
        type: 'button',
        class: 'launcher-chip__remove',
        title: '선택 해제',
        'aria-label': '선택 해제',
        dataset: { launcherRemove: k },
      });
      rm.textContent = '×';
      var iconWrap = el('span', { class: 'launcher-chip__icon' });
      var chipResolved =
        entry.kind === 'app' &&
        window.appIconPack &&
        typeof window.appIconPack.resolveAppIcon === 'function'
          ? window.appIconPack.resolveAppIcon({
              appId: entry.id,
              name: entry.label,
              iconUrl: entry.iconUrl,
            })
          : entry.iconUrl || '';
      if (entry.kind === 'app' && chipResolved) {
        var img = el('img', { alt: '', loading: 'lazy' });
        if (chipResolved.indexOf('data:') === 0) {
          img.src = chipResolved;
        } else if (window.iconSwr && typeof window.iconSwr.attach === 'function') {
          window.iconSwr.attach(img, chipResolved, {});
        } else {
          img.src = chipResolved;
        }
        iconWrap.appendChild(img);
      } else if (entry.kind === 'app') {
        iconWrap.textContent = (entry.label || '?').slice(0, 1);
      } else {
        iconWrap.textContent = 'W';
        iconWrap.classList.add('launcher-chip__icon--widget');
      }
      chip.appendChild(rm);
      chip.appendChild(iconWrap);
      chip.appendChild(
        el('span', { class: 'launcher-chip__label' }, entry.label || entry.id),
      );
      wrap.appendChild(chip);
    });
  }

  function toggleLauncherPick(kind, id) {
    var key = layoutRowKey(kind, id);
    if (launcherPickState.selection[key]) {
      delete launcherPickState.selection[key];
    } else {
      var data = state.bootstrapData || {};
      var label = id;
      var iconUrl = '';
      var sortOrder = 0;
      if (kind === 'app') {
        var apps = Array.isArray(data.apps) ? data.apps : [];
        for (var i = 0; i < apps.length; i++) {
          if (apps[i] && apps[i].appId === id) {
            label = apps[i].name || id;
            iconUrl = apps[i].iconUrl || '';
            sortOrder = Number.isFinite(apps[i].sortOrder)
              ? apps[i].sortOrder
              : i * 10;
            break;
          }
        }
      } else {
        var cat = Array.isArray(data.widgetCatalog) ? data.widgetCatalog : [];
        for (var j = 0; j < cat.length; j++) {
          if (cat[j] && cat[j].id === id) {
            label = cat[j].title || id;
            break;
          }
        }
      }
      launcherPickState.selection[key] = {
        kind: kind,
        id: id,
        label: label,
        iconUrl: iconUrl,
        sortOrder: sortOrder,
      };
    }
    renderLauncherGrids();
    renderLauncherChips();
  }

  function removeLauncherPick(key) {
    if (launcherPickState.selection[key]) {
      delete launcherPickState.selection[key];
      renderLauncherGrids();
      renderLauncherChips();
    }
  }

  var launcherModalCloseTimer = null;
  var LAUNCHER_MODAL_CLOSE_MS = 320;

  function openLauncherModal() {
    var modal = $('[data-launcher-modal]');
    if (!modal) return;
    if (launcherModalCloseTimer) {
      clearTimeout(launcherModalCloseTimer);
      launcherModalCloseTimer = null;
    }
    launcherPickState.tab = 'apps';
    launcherPickState.selection = Object.create(null);
    launcherPickState.composerOpen = false;
    clearLauncherComposeForm();
    layoutAndRender();
    renderLauncherGrids();
    syncLauncherTabUI();
    renderLauncherChips();
    modal.classList.remove('launcher-modal--open');
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        modal.classList.add('launcher-modal--open');
      });
    });
  }

  function closeLauncherModal() {
    var modal = $('[data-launcher-modal]');
    if (!modal || modal.hidden) return;
    launcherPickState.composerOpen = false;
    clearLauncherComposeForm();
    modal.classList.remove('launcher-modal--open');
    if (launcherModalCloseTimer) clearTimeout(launcherModalCloseTimer);
    launcherModalCloseTimer = setTimeout(function () {
      launcherModalCloseTimer = null;
      modal.hidden = true;
      modal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    }, LAUNCHER_MODAL_CLOSE_MS);
  }

  function applyLauncherPicks() {
    var keys = Object.keys(launcherPickState.selection);
    if (!keys.length) {
      showHint('추가할 항목을 선택해 주세요', true);
      return;
    }

    layoutAndRender();

    var data = state.bootstrapData || {};
    var rows = cloneLayoutRows(data.layout);
    var catalog = Array.isArray(data.widgetCatalog) ? data.widgetCatalog : [];
    var catalogById = Object.create(null);
    for (var c = 0; c < catalog.length; c++) {
      var sp = catalog[c];
      if (sp && sp.id) catalogById[sp.id] = sp;
    }

    var picks = keys.map(function (k) {
      return launcherPickState.selection[k];
    });
    var widgets = picks.filter(function (p) {
      return p && p.kind === 'widget';
    });
    var apps = picks.filter(function (p) {
      return p && p.kind === 'app';
    });

    var byPage = buildOccupiedByPage(rows, catalogById);
    var pageCountWorking = state.pageCount;

    function reserveSlot(mover, preferPage) {
      var res = findFreeSlotAcrossPages(mover, preferPage, byPage, pageCountWorking);
      if (!res) return null;
      pageCountWorking += res.addedPages || 0;
      if (!byPage[res.pageIndex]) byPage[res.pageIndex] = [];
      byPage[res.pageIndex].push({
        col: res.col,
        row: res.row,
        colSpan: mover.colSpan,
        rowSpan: mover.rowSpan,
      });
      return res;
    }

    for (var wi = 0; wi < widgets.length; wi++) {
      var wp = widgets[wi];
      var spec = catalogById[wp.id];
      if (!spec) continue;
      var widx = findLayoutRowIndex(rows, 'widget', wp.id);
      var spans = widgetSpansForSpec(spec);

      if (widx >= 0) {
        var wrow = rows[widx];
        wrow.visible = true;
        var wc = Number.isFinite(wrow.col) ? wrow.col : pxToColLegacy(wrow.x);
        var wr = Number.isFinite(wrow.row) ? wrow.row : pxToRowLegacy(wrow.y);
        var wp0 = clampPageIndex(wrow.pageIndex);
        if (!byPage[wp0]) byPage[wp0] = [];
        byPage[wp0].push({
          col: wc,
          row: wr,
          colSpan: spans.colSpan,
          rowSpan: spans.rowSpan,
        });
      } else {
        // 빈 격자에 맞춰 크기 조정: 기본 크기 → 미니멈까지 점진적으로 줄이며 빈 슬롯 탐색.
        var def = defaultWidgetSpansFromSpec(spec);
        var minCS = Number.isFinite(spec.minColSpan) ? spec.minColSpan : def.colSpan;
        var minRS = Number.isFinite(spec.minRowSpan) ? spec.minRowSpan : def.rowSpan;
        minCS = Math.max(1, Math.min(minCS, spans.colSpan));
        minRS = Math.max(1, Math.min(minRS, spans.rowSpan));
        var resW = null;
        var chosenSpans = null;
        // 크기를 줄이는 순서: 원본 → 행 -1 → 열 -1 → (1,1)
        var candidates = [];
        for (var cs = spans.colSpan; cs >= minCS; cs--) {
          for (var rs = spans.rowSpan; rs >= minRS; rs--) {
            candidates.push({ colSpan: cs, rowSpan: rs });
          }
        }
        for (var ci = 0; ci < candidates.length; ci++) {
          var cand = candidates[ci];
          var tryRes = reserveSlot(cand, 0);
          if (tryRes) {
            resW = tryRes;
            chosenSpans = cand;
            break;
          }
        }
        if (!resW) {
          showHint(
            '페이지가 가득 찼고 더 만들 수 없어요. 페이지를 정리하거나 다른 아이템을 삭제해 주세요.',
            true,
          );
          return;
        }
        var finalSpans = chosenSpans || spans;
        var wxy = layoutXYForCell(resW.col, resW.row, resW.pageIndex);
        rows.push({
          itemType: 'widget',
          itemId: wp.id,
          pageIndex: resW.pageIndex,
          col: resW.col,
          row: resW.row,
          colSpan: finalSpans.colSpan,
          rowSpan: finalSpans.rowSpan,
          x: wxy.x,
          y: wxy.y,
          visible: true,
          sortOrder: 1000,
        });
      }
    }

    for (var ai = 0; ai < apps.length; ai++) {
      var ap = apps[ai];
      var aidx = findLayoutRowIndex(rows, 'app', ap.id);
      var moverA = { colSpan: APP_COLS, rowSpan: APP_ROWS };

      if (aidx >= 0) {
        var arow = rows[aidx];
        arow.visible = true;
        var resA = reserveSlot(moverA, clampPageIndex(arow.pageIndex));
        if (!resA) {
          showHint(
            '페이지가 가득 찼고 더 만들 수 없어요. 페이지를 정리해 주세요.',
            true,
          );
          return;
        }
        var axy = layoutXYForCell(resA.col, resA.row, resA.pageIndex);
        arow.pageIndex = resA.pageIndex;
        arow.col = resA.col;
        arow.row = resA.row;
        arow.x = axy.x;
        arow.y = axy.y;
        arow.sortOrder = Number.isFinite(ap.sortOrder) ? ap.sortOrder : 0;
      } else {
        var resAN = reserveSlot(moverA, 0);
        if (!resAN) {
          showHint(
            '페이지가 가득 찼고 더 만들 수 없어요. 페이지를 정리해 주세요.',
            true,
          );
          return;
        }
        var axyNew = layoutXYForCell(resAN.col, resAN.row, resAN.pageIndex);
        rows.push({
          itemType: 'app',
          itemId: ap.id,
          pageIndex: resAN.pageIndex,
          col: resAN.col,
          row: resAN.row,
          x: axyNew.x,
          y: axyNew.y,
          visible: true,
          sortOrder: Number.isFinite(ap.sortOrder) ? ap.sortOrder : 0,
        });
      }
    }

    // 새로 늘어난 페이지가 있으면 사용자 설정에도 반영.
    if (pageCountWorking > state.pageCount) {
      state.pageCount = pageCountWorking;
      if (state.bootstrapData && state.bootstrapData.user) {
        state.bootstrapData.user.desktopPageCount = pageCountWorking;
        if (window.boot && window.boot.mutateUser) {
          window.boot.mutateUser(
            { desktopPageCount: pageCountWorking },
            { revalidate: false },
          );
        }
      }
      if (window.api && window.api.updateUserSettings) {
        window.api
          .updateUserSettings({ desktopPageCount: pageCountWorking })
          .then(function () {}, function () {});
      }
    }

    closeLauncherModal();
    saveLayoutEventually(rows, { quiet: true, delay: 700 });
    showHint('홈에 추가했어요');
  }

  function bindLauncherModal() {
    if (!$('[data-launcher-modal]')) return;

    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-action="launcher-open"]')) {
        e.preventDefault();
        openLauncherModal();
        return;
      }
      if (e.target.closest('[data-launcher-close]')) {
        e.preventDefault();
        closeLauncherModal();
        return;
      }
      var tabBtn = e.target.closest('[data-launcher-tab]');
      if (tabBtn) {
        e.preventDefault();
        var t = tabBtn.getAttribute('data-launcher-tab');
        if (t === 'apps' || t === 'widgets') {
          launcherPickState.tab = t;
          if (t !== 'apps') launcherPickState.composerOpen = false;
          syncLauncherTabUI();
          renderLauncherGrids();
        }
        return;
      }
      var openCompose = e.target.closest('[data-launcher-open-compose]');
      if (openCompose) {
        e.preventDefault();
        launcherPickState.composerOpen = true;
        renderLauncherGrids();
        var nameInput = $('[data-launcher-compose-name]');
        if (nameInput) nameInput.focus();
        return;
      }
      var cc = e.target.closest('[data-launcher-compose-cancel]');
      if (cc) {
        e.preventDefault();
        launcherPickState.composerOpen = false;
        clearLauncherComposeForm();
        renderLauncherGrids();
        return;
      }
      var cs = e.target.closest('[data-launcher-compose-submit]');
      if (cs) {
        e.preventDefault();
        submitLauncherUserApp();
        return;
      }
      var pick = e.target.closest('[data-launcher-pick]');
      if (pick) {
        e.preventDefault();
        toggleLauncherPick(pick.dataset.kind, pick.dataset.id);
        return;
      }
      var rm = e.target.closest('[data-launcher-remove]');
      if (rm) {
        e.preventDefault();
        removeLauncherPick(rm.getAttribute('data-launcher-remove'));
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var lm = $('[data-launcher-modal]');
      if (!lm || lm.hidden) return;
      if (launcherPickState.composerOpen) {
        launcherPickState.composerOpen = false;
        clearLauncherComposeForm();
        renderLauncherGrids();
        return;
      }
      closeLauncherModal();
    });

    var applyBtn = $('[data-launcher-apply]');
    if (applyBtn) {
      applyBtn.addEventListener('click', function () {
        applyLauncherPicks();
      });
    }
  }

  function bindCanvasMarquee() {
    // 캔버스 자체의 빈 곳을 pointerdown 하면 마퀴(드래그) 선택 시작.
    // 아이템 위에서는 wrap 핸들러가 stopPropagation 으로 이를 막는다.
    var canvas = $('[data-canvas]');
    if (!canvas) {
      // 캔버스가 아직 없을 수 있으니 약간 늦게 한 번 더 시도.
      setTimeout(bindCanvasMarquee, 0);
      return;
    }
    canvas.addEventListener('pointerdown', function (e) {
      if (!state.editMode) return;
      if (e.button != null && e.button !== 0) return;
      // 페이지 헤더, 페이지 추가 버튼, 페이지 삭제 버튼 위에서는 마퀴 시작 안 함.
      if (e.target.closest('[data-page-header],[data-page-add],[data-page-delete]')) {
        return;
      }
      startMarquee(e, canvas);
    });
  }

  function onBootstrap(snap) {
    if (!snap) return;

    var loadingEl = $('[data-loading]', $('[data-canvas]'));

    if (snap.error && !snap.data) {
      if (loadingEl) {
        loadingEl.textContent =
          '데이터를 불러오지 못했어요. 새로고침 하거나 잠시 후 다시 시도해 주세요.';
      }
      console.error('[bootstrap]', snap.error);
      return;
    }

    if (!snap.data) return;

    var data = snap.data;

    // 미온보딩 사용자는 온보딩 페이지로 보낸다.
    var user = data.user || {};
    if (user.onboarded === false && !state.redirected) {
      state.redirected = true;
      if (window.appRouter && typeof window.appRouter.go === 'function') {
        window.appRouter.go('onboarding', { replace: true });
      } else {
        window.location.replace(window.utils.pageHref('onboarding'));
      }
      return;
    }

    state.bootstrapData = data;
    renderHomeFromState();
  }

  function renderHomeFromState() {
    var data = state.bootstrapData;
    if (!data) return;

    syncGridFromBootstrap(data);

    if (window.desktopChromePresets && data.user) {
      window.desktopChromePresets.applyToRoot(
        data.user,
        document.documentElement,
      );
    }

    renderSiteMeta(data.site);
    renderUser(data.user);

    // 편집 중에는 외부에서 들어온 갱신으로 사용자가 이동 중이던 아이템을 덮어쓰지 않는다.
    if (!state.editMode) {
      clearEditEntryTransition();
      rebuildItems();
      layoutAndRender();
    }

    var lm = $('[data-launcher-modal]');
    if (lm && !lm.hidden) {
      renderLauncherGrids();
      renderLauncherChips();
    }
  }

  function bindRouteRefresh() {
    document.addEventListener('mainsite:route', function (e) {
      if (!e.detail || e.detail.page !== 'index') return;
      renderHomeFromState();
    });
  }

  // ---------- 헤더/메타 ----------

  function renderSiteMeta(site) {
    if (!site) return;
    document.title = (site.title || '메인사이트') + ' · 학교';

    var announceEl = $('[data-announcement]');
    if (announceEl) {
      if (site.announcement) {
        announceEl.textContent = site.announcement;
        announceEl.hidden = false;
      } else {
        announceEl.hidden = true;
      }
    }
  }

  function renderUser(user) {
    var block = $('[data-user-block]');
    if (!block || !user) return;
    block.hidden = false;
    $('[data-user-avatar]', block).textContent = window.utils.initials(
      user.displayName || user.email,
    );
    $('[data-user-name]', block).textContent =
      user.displayName || user.email || '게스트';
    $('[data-user-email]', block).textContent = user.email || '';
    var roleEl = $('[data-user-role]', block);
    if (roleEl) {
      roleEl.textContent = user.isAdmin ? '관리자' : '학생';
      roleEl.classList.toggle('user-role--admin', !!user.isAdmin);
    }
    var adminLink = $('[data-admin-link]', block);
    if (adminLink) adminLink.hidden = !user.isAdmin;
    $$('[data-admin-link]', document).forEach(function (link) {
      link.hidden = !user.isAdmin;
    });
    $$('[data-user-role]', document).forEach(function (role) {
      role.remove();
    });
  }

  // ---------- 아이템 모델 ----------

  function rebuildItems() {
    var data = state.bootstrapData || {};
    var apps = Array.isArray(data.apps) ? data.apps : [];
    var savedLayout = Array.isArray(data.layout) ? data.layout : [];
    var widgetCatalog = Array.isArray(data.widgetCatalog)
      ? data.widgetCatalog
      : [];
    var widgetData = data.widgetData || {};
    layoutDebug('rebuildItems:start', {
      pageCount: state.pageCount,
      savedLayout: layoutDebugRows(savedLayout),
    });

    var savedByKey = {};
    for (var i = 0; i < savedLayout.length; i++) {
      var s = savedLayout[i];
      if (!s || !s.itemId || !s.itemType) continue;
      savedByKey[s.itemType + ':' + s.itemId] = s;
    }

    /** 저장행이 가지고 있는 pageIndex 를 안전하게 추출(없으면 0). */
    function readPageIndex(saved) {
      if (!saved) return 0;
      return clampPageIndex(saved.pageIndex);
    }

    /**
     * 저장행에 pageIndex 가 "명시"되었는지 (legacy 데이터 식별용).
     * 명시되지 않은 행은 사용자가 페이지 개념을 모르던 시절 데이터로 간주하고,
     * 자동 격자에서 다시 분배해 페이지 분할을 받을 수 있도록 fixed=false 로 둔다.
     */
    function savedHasExplicitPage(saved) {
      if (!saved) return false;
      if (!('pageIndex' in saved)) return false;
      var raw = saved.pageIndex;
      if (raw == null) return false;
      return Number.isFinite(Number(raw));
    }

    var items = [];

    // --- 앱 ---
    var sortIdx = 0;
    apps
      .filter(function (a) {
        return a && a.enabled !== false;
      })
      .sort(function (a, b) {
        return (a.sortOrder || 0) - (b.sortOrder || 0);
      })
      .forEach(function (app) {
        var saved = savedByKey['app:' + app.appId];
        // 유저가 만든 앱은 레이아웃에 올려 둔 경우에만 홈에 표시 (없으면 런처에서만 추가).
        if (app.isUserApp) {
          if (!saved || layoutRowExplicitlyHidden(saved)) return;
        } else if (saved && layoutRowExplicitlyHidden(saved)) {
          // 글로벌 앱: 사용자가 명시적으로 hide한 앱은 캔버스에서 제외.
          return;
        }
        // saved 가 있어도 pageIndex 가 명시되지 않은 legacy 행은 자동 격자 대상.
        var hasPage = savedHasExplicitPage(saved);
        var item = {
          kind: 'app',
          id: app.appId,
          view: app,
          node: buildAppNode(app),
          colSpan: APP_COLS,
          rowSpan: APP_ROWS,
          sortOrder: Number.isFinite(app.sortOrder)
            ? app.sortOrder
            : sortIdx * 10,
          fixed: !!saved && hasPage,
          pageIndex: readPageIndex(saved),
          col: 0,
          row: 0,
          x: 0,
          y: 0,
          removed: false,
        };
        if (saved && hasPage) {
          if (
            Number.isFinite(saved.col) &&
            Number.isFinite(saved.row)
          ) {
            item.col = saved.col;
            item.row = saved.row;
          } else {
            item.col = pxToColLegacy(saved.x);
            item.row = pxToRowLegacy(saved.y);
          }
        }
        items.push(item);
        sortIdx++;
      });

    // --- 위젯 ---
    widgetCatalog.forEach(function (spec, idx) {
      var saved = savedByKey['widget:' + spec.id];
      var visible = saved
        ? !layoutRowExplicitlyHidden(saved)
        : spec.defaultVisible !== false;
      if (!visible) return; // 숨김 처리된 위젯은 캔버스에 만들지 않는다.
      var renderer = window.widgets && window.widgets.get(spec.id);
      var spanned = clampWidgetSpans(spec, saved);
      var colSpan = spanned.colSpan;
      var rowSpan = spanned.rowSpan;

      var col;
      var row;
      if (saved) {
        if (Number.isFinite(saved.col) && Number.isFinite(saved.row)) {
          col = saved.col;
          row = saved.row;
        } else {
          col = pxToColLegacy(saved.x);
          row = pxToRowLegacy(saved.y);
        }
      } else if (
        Number.isFinite(spec.defaultCol) &&
        Number.isFinite(spec.defaultRow)
      ) {
        col = spec.defaultCol;
        row = spec.defaultRow;
      } else {
        col = pxToColLegacy(Number.isFinite(spec.defaultX) ? spec.defaultX : 8);
        row = pxToRowLegacy(
          Number.isFinite(spec.defaultY) ? spec.defaultY : 128,
        );
      }

      items.push({
        kind: 'widget',
        id: spec.id,
        view: spec,
        node: buildWidgetNode(
          spec,
          widgetData[spec.id],
          renderer,
          state.bootstrapData,
        ),
        colSpan: colSpan,
        rowSpan: rowSpan,
        sortOrder:
          saved && Number.isFinite(saved.sortOrder)
            ? saved.sortOrder
            : 1000 + idx,
        // 위젯은 카탈로그에 기본 위치가 있으므로, 저장된 layout이 없어도 그 위치를 사용.
        // (앱과 달리 위젯은 크기·역할상 자동 재배치하지 않는다.)
        fixed: true,
        pageIndex: readPageIndex(saved),
        col: col,
        row: row,
        x: 0,
        y: 0,
        removed: false,
      });
    });

    state.items = items;
    _rebuildItemKeyMap();
    layoutDebug('rebuildItems:items', {
      pageCount: state.pageCount,
      items: layoutDebugItems(items),
    });

    // 저장 의도 좌표(서버와 동기되는 논리 그리드). 리플로우는 이 값을 바꾸지 않는다.
    items.forEach(function (it) {
      it.canonicalCol = it.col;
      it.canonicalRow = it.row;
      it.canonicalPage = it.pageIndex;
    });

    var canvas = _getCanvas() || $('[data-canvas]');
    if (canvas) _dom.canvas = canvas;
    if (!canvas) return;
    var loading = $('[data-loading]', canvas);
    if (loading) loading.remove();

    canvas.innerHTML = '';
    renderPageChrome(canvas);
    _cachePageChromeRefs();
    _cacheSelectionRefs();
    items.forEach(function (item) {
      item.pageIndex = clampPageIndex(item.pageIndex);
      if (item.pageIndex > state.pageCount - 1) item.pageIndex = state.pageCount - 1;
      var wrap = el('div', {
        class: 'desktop-item desktop-item--' + item.kind,
        dataset: { itemKind: item.kind, itemId: item.id, pageIndex: String(item.pageIndex) },
      });
      // 모든 아이템 크기는 격자 cell 의 정수 배수로 강제한다.
      wrap.style.width = item.colSpan * state.gridCellW + 'px';
      wrap.style.height = item.rowSpan * state.gridCellH + 'px';
      wrap.appendChild(item.node);
      if (item.kind === 'widget') {
        var resizeEdges =
          item.id === 'search' ? ['e', 'w'] : ['n', 'e', 's', 'w'];
        resizeEdges.forEach(function (edge) {
          wrap.appendChild(
            el('div', {
              class:
                'desktop-item__resize-handle desktop-item__resize-handle--' +
                edge,
              dataset: { resizeEdge: edge },
              'aria-hidden': 'true',
            }),
          );
        });
      }
      wrap.addEventListener('pointerdown', onPointerDown);
      item._wrap = wrap;
      canvas.appendChild(wrap);
    });
  }

  // ---------- 페이지 헤더/추가 버튼/배경 ----------

  /**
   * 캔버스 안에 페이지 시각 요소(헤더 라벨 + 배경 박스 + 편집모드 +버튼)를 그린다.
   * canvas.innerHTML = '' 직후 호출되어, 매 렌더마다 새로 만든다.
   */
  function renderPageChrome(canvas) {
    var count = clampDesktopSpan(state.pageCount, PAGE_COUNT_MIN, PAGE_COUNT_MAX, 1);
    for (var i = 0; i < count; i++) {
      var bg = el('div', {
        class: 'desktop__page-bg',
        dataset: { pageBg: '1', pageIndex: String(i) },
      });
      canvas.appendChild(bg);

      var header = el('div', {
        class: 'desktop__page-header',
        dataset: { pageHeader: '1', pageIndex: String(i) },
      });
      var label = el(
        'span',
        { class: 'desktop__page-label' },
        '페이지 ' + (i + 1) + ' / ' + count,
      );
      header.appendChild(label);
      if (count > 1) {
        var del = el('button', {
          type: 'button',
          class: 'desktop__page-delete',
          title: '이 페이지 삭제',
          'aria-label': '페이지 ' + (i + 1) + ' 삭제',
          dataset: { pageDelete: String(i) },
        });
        del.textContent = '×';
        header.appendChild(del);
      }
      canvas.appendChild(header);
    }

    if (count < PAGE_COUNT_MAX) {
      var btn = el('button', {
        type: 'button',
        class: 'desktop__page-add',
        dataset: { pageAdd: '1' },
        title: '아래에 페이지 추가',
        'aria-label': '아래에 페이지 추가',
      });
      btn.textContent = '＋ 페이지 추가';
      canvas.appendChild(btn);
    }
  }

  // 마지막으로 적용한 layoutPageChrome 파라미터 캐시 (값 바뀌지 않으면 style 스킵)
  var _lpcCache = { padX: -1, width: -1, pagePx: -1, pageGap: -1, editMode: null };

  function layoutPageChrome() {
    var canvas = _getCanvas();
    if (!canvas) return;
    var width = canvas.clientWidth;
    var pagePx = pageBodyHeightPx();
    var padX = state.canvasPadX;
    var innerW = Math.max(0, width - padX * 2);
    var bgs = _dom.pageBgs;
    var headers = _dom.pageHeaders;

    for (var i = 0; i < bgs.length; i++) {
      var pi = Number(bgs[i].dataset.pageIndex) || 0;
      var bgTop = pageBodyStartY(pi);
      // 개별 값이 바뀐 경우만 write
      if (bgs[i]._lcLeft !== padX) { bgs[i].style.left = padX + 'px'; bgs[i]._lcLeft = padX; }
      if (bgs[i]._lcTop !== bgTop) { bgs[i].style.top = bgTop + 'px'; bgs[i]._lcTop = bgTop; }
      if (bgs[i]._lcW !== innerW) { bgs[i].style.width = innerW + 'px'; bgs[i]._lcW = innerW; }
      if (bgs[i]._lcH !== pagePx) { bgs[i].style.height = pagePx + 'px'; bgs[i]._lcH = pagePx; }
    }
    for (var j = 0; j < headers.length; j++) {
      var pj = Number(headers[j].dataset.pageIndex) || 0;
      var hTop = pageStartY(pj);
      if (headers[j]._lcLeft !== padX) { headers[j].style.left = padX + 'px'; headers[j]._lcLeft = padX; }
      if (headers[j]._lcTop !== hTop) { headers[j].style.top = hTop + 'px'; headers[j]._lcTop = hTop; }
      if (headers[j]._lcW !== innerW) { headers[j].style.width = innerW + 'px'; headers[j]._lcW = innerW; }
      if (headers[j]._lcH !== PAGE_HEADER_H) { headers[j].style.height = PAGE_HEADER_H + 'px'; headers[j]._lcH = PAGE_HEADER_H; }
    }
    var addBtn = _dom.pageAddBtn;
    if (addBtn) {
      var lastBottom = pageBodyStartY(state.pageCount - 1) + pagePx;
      var addTop = lastBottom + Math.max(8, state.pageGap);
      if (addBtn._lcLeft !== padX) { addBtn.style.left = padX + 'px'; addBtn._lcLeft = padX; }
      if (addBtn._lcTop !== addTop) { addBtn.style.top = addTop + 'px'; addBtn._lcTop = addTop; }
      if (addBtn._lcW !== innerW) { addBtn.style.width = innerW + 'px'; addBtn._lcW = innerW; }
      if (addBtn._lcH !== ADD_PAGE_BTN_H) { addBtn.style.height = ADD_PAGE_BTN_H + 'px'; addBtn._lcH = ADD_PAGE_BTN_H; }
    }
    _lpcCache.padX = padX;
    _lpcCache.width = width;
    _lpcCache.pagePx = pagePx;
    _lpcCache.editMode = state.editMode;
  }

  // ---------- 기본 자동 격자 ----------

  /** 논리 격자상 두 축 정렬 사각형이 겹치는지 (col, row, colSpan, rowSpan). */
  function gridRectsOverlap(a, b) {
    return !(
      a.c + a.w <= b.c ||
      b.c + b.w <= a.c ||
      a.r + a.h <= b.r ||
      b.r + b.h <= a.r
    );
  }

  /**
   * fixed 아이템(위젯 등)이 차지하는 칸을 피해 자동 격자 앱을 채운다.
   * 페이지가 여러 개일 때는 각 페이지를 독립 격자로 보고, 페이지 한 개가 가득 차면
   * 다음 페이지로 흘려보낸다 (모든 페이지가 차면 마지막 페이지 끝에 적층).
   */
  function layoutAutoItemsAvoidingFixed() {
    var auto = state.items.filter(function (it) {
      return !it.fixed && !it.removed;
    });
    // 페이지별 점유 격자 초기화.
    var occupiedByPage = [];
    for (var p = 0; p < state.pageCount; p++) occupiedByPage.push([]);
    state.items.forEach(function (it) {
      if (!it.fixed || it.removed) return;
      var pi = clampPageIndex(it.pageIndex);
      if (pi > state.pageCount - 1) pi = state.pageCount - 1;
      if (!occupiedByPage[pi]) occupiedByPage[pi] = [];
      occupiedByPage[pi].push({
        c: it.col,
        r: it.row,
        w: it.colSpan,
        h: it.rowSpan,
      });
    });

    var colsFit = Math.max(1, state.canvasCols);
    var rowsFit = Math.max(1, state.pageRowsBase);

    function tryPlace(occupied, w, h) {
      var cMax = Math.max(0, colsFit - w);
      for (var r = 0; r <= rowsFit - h; r++) {
        for (var c = 0; c <= cMax; c++) {
          var cand = { c: c, r: r, w: w, h: h };
          var hit = false;
          for (var i = 0; i < occupied.length; i++) {
            if (gridRectsOverlap(cand, occupied[i])) {
              hit = true;
              break;
            }
          }
          if (!hit) return cand;
        }
      }
      return null;
    }

    var pageCountGrown = false;
    auto
      .sort(function (a, b) {
        return a.sortOrder - b.sortOrder;
      })
      .forEach(function (item) {
        var w = APP_COLS;
        var h = APP_ROWS;
        var preferStart = clampPageIndex(item.pageIndex);
        if (preferStart > state.pageCount - 1)
          preferStart = state.pageCount - 1;

        var placed = null;
        for (var pi = preferStart; pi < state.pageCount && !placed; pi++) {
          var slot = tryPlace(occupiedByPage[pi], w, h);
          if (slot) {
            item.pageIndex = pi;
            item.col = slot.c;
            item.row = slot.r;
            item.canonicalCol = slot.c;
            item.canonicalRow = slot.r;
            item.canonicalPage = pi;
            occupiedByPage[pi].push(slot);
            placed = slot;
          }
        }
        // 모든 현존 페이지가 가득 → 한도(PAGE_COUNT_MAX) 안에서 새 페이지를 늘려 다시 시도.
        while (!placed && state.pageCount < PAGE_COUNT_MAX) {
          var newIdx = state.pageCount;
          occupiedByPage.push([]);
          state.pageCount += 1;
          pageCountGrown = true;
          var slot2 = tryPlace(occupiedByPage[newIdx], w, h);
          if (slot2) {
            item.pageIndex = newIdx;
            item.col = slot2.c;
            item.row = slot2.r;
            item.canonicalCol = slot2.c;
            item.canonicalRow = slot2.r;
            item.canonicalPage = newIdx;
            occupiedByPage[newIdx].push(slot2);
            placed = slot2;
          }
        }
        if (!placed) {
          // 페이지를 더 만들 수 없음 — 마지막 페이지 아래로 적층 (잘림 가능).
          var lastIdx = state.pageCount - 1;
          var occ = occupiedByPage[lastIdx];
          var fallbackR = 0;
          if (occ && occ.length) {
            fallbackR = occ.reduce(function (acc, q) {
              return Math.max(acc, q.r + q.h);
            }, 0);
          }
          item.pageIndex = lastIdx;
          item.col = 0;
          item.row = fallbackR;
          item.canonicalCol = 0;
          item.canonicalRow = fallbackR;
          item.canonicalPage = lastIdx;
          occupiedByPage[lastIdx].push({ c: 0, r: fallbackR, w: w, h: h });
        }
      });

    // 페이지 수 증가가 있었으면 사용자 설정도 업데이트(부팅 직후 첫 입장 케이스).
    if (
      pageCountGrown &&
      !state.editMode &&
      state.bootstrapData &&
      state.bootstrapData.user
    ) {
      var u = state.bootstrapData.user;
      if (u.desktopPageCount !== state.pageCount) {
        u.desktopPageCount = state.pageCount;
        if (window.boot && window.boot.mutateUser) {
          window.boot.mutateUser(
            { desktopPageCount: state.pageCount },
            { revalidate: false },
          );
        }
        if (window.api && window.api.updateUserSettings) {
          window.api
            .updateUserSettings({ desktopPageCount: state.pageCount })
            .then(function () {}, function () {});
        }
      }
    }
  }

  // rAF 배치: 같은 프레임 안에 여러 번 layoutAndRender 가 호출돼도 실제 DOM 갱신은 한 번만.
  var _rafPending = null;
  function layoutAndRender() {
    if (_rafPending) return;
    _rafPending = requestAnimationFrame(function () {
      _rafPending = null;
      _layoutAndRenderSync();
    });
  }

  /** 즉시 동기 렌더가 필요한 경우(startEdit, cancelEdit, saveEdit 직후 등). */
  function layoutAndRenderFlush() {
    if (_rafPending) {
      cancelAnimationFrame(_rafPending);
      _rafPending = null;
    }
    _layoutAndRenderSync();
  }

  function _layoutAndRenderSync() {
    var canvas = _getCanvas();
    if (!canvas) return;

    if (!state.editMode && canvas.style.minWidth) {
      canvas.style.minWidth = '';
    }
    var viewportWidth = canvas.clientWidth;
    var viewportH = currentVisualViewportH(720);
    var requiredCols = state.editMode ? requiredEditCols(viewportWidth) : 1;
    var requiredWidth = requiredCols * state.gridCellW + LEGACY_CANVAS_PAD_X * 2;
    if (state.editMode) {
      canvas.style.minWidth = requiredWidth + 'px';
    }
    var width = Math.max(viewportWidth, state.editMode ? requiredWidth : 0);
    state.canvasCols = Math.max(
      1,
      requiredCols,
      Math.floor((width - LEGACY_CANVAS_PAD_X * 2) / state.gridCellW),
    );
    var slackX = width - state.canvasCols * state.gridCellW;
    state.canvasPadX = slackX / 2;
    canvas.style.setProperty('--canvas-grid-pad-x', state.canvasPadX + 'px');
    canvas.style.setProperty('--grid-cell-w', state.gridCellW + 'px');
    canvas.style.setProperty('--grid-cell-h', state.gridCellH + 'px');
    canvas.style.setProperty('--desktop-page-gap', state.pageGap + 'px');
    canvas.style.setProperty('--desktop-page-header-h', PAGE_HEADER_H + 'px');

    // 한 페이지의 row 수: 보기 모드는 현재 뷰포트, 편집 모드는 기기 기준 논리 작업대를 유지.
    state.pageRowsBase = state.editMode
      ? requiredEditRows(viewportH)
      : rowsForViewportHeight(viewportH);
    state.canvasRows = state.pageRowsBase;

    state.pageCount = clampDesktopSpan(
      state.pageCount,
      PAGE_COUNT_MIN,
      PAGE_COUNT_MAX,
      1,
    );

    // 페이지 크롬: 캐시된 refs 를 먼저 확인. 없거나 페이지 수가 달라진 경우만 재생성.
    if (_dom.pageBgs.length === 0) {
      renderPageChrome(canvas);
      _cachePageChromeRefs();
    } else if (_dom.pageBgs.length !== state.pageCount) {
      // 페이지 수 변경 — 크롬 요소 제거 후 재생성
      _dom.pageBgs.concat(_dom.pageHeaders).forEach(function (el2) { el2.remove(); });
      if (_dom.pageAddBtn) _dom.pageAddBtn.remove();
      renderPageChrome(canvas);
      _cachePageChromeRefs();
    }

    if (!state.items.length) {
      layoutPageChrome();
      syncCanvasReflowHeight();
      applyFilter();
      return;
    }

    // 자동 격자: 저장 레이아웃이 없는 앱만 배치한다. fixed 위젯 영역은 피한다.
    if (!state.editMode) {
      layoutAutoItemsAvoidingFixed();
    }

    if (state.editMode) {
      // 편집 중: 페이지 폭/페이지 수 안으로 클램프 (저장값과 무관한 임시 조정).
      state.items.forEach(function (it) {
        if (it.pageIndex > state.pageCount - 1) it.pageIndex = state.pageCount - 1;
        if (it.pageIndex < 0) it.pageIndex = 0;
        var maxCol = Math.max(0, state.canvasCols - it.colSpan);
        if (it.col > maxCol) it.col = maxCol;
        if (it.col < 0) it.col = 0;
        if (it.row < 0) it.row = 0;
      });
      // clamp 가 여러 아이템을 같은 col 로 압축해 겹친 경우, 가까운 빈 슬롯으로 옮겨
      // 저장 시 같은 자리에 다중 행이 영속화되는 버그를 막는다.
      resolveEditCollisions();
      state.items.forEach(function (it) {
        it.displayCol = undefined;
        it.displayRow = undefined;
        it.displayPage = undefined;
      });
    } else {
      // 보기 전용: 페이지별로 좌표가 들어가면 그대로, 안 들어갈 때만 줄바꿈 리플로우.
      if (canonicalLayoutFitsViewportWidth()) {
        state.items.forEach(function (it) {
          it.displayCol = undefined;
          it.displayRow = undefined;
          it.displayPage = undefined;
        });
      } else {
        computeVisualReflow();
      }
    }

    state.items.forEach(function (it) {
      syncWrapSize(it);
      applyItemPosition(it);
    });
    layoutPageChrome();
    syncCanvasReflowHeight();
    applyFilter();
  }

  /**
   * 편집 모드에서 clamp 직후 호출. 같은 페이지 안에서 사각형 겹침이 생기면
   * (예: 원래 col 5 에 있던 아이템 두 개가 좁아진 폭으로 둘 다 col 3 으로 clamp 된 경우)
   * 뒤늦게 오는 아이템을 가장 가까운 빈 슬롯으로 옮긴다. 우선순위: pageIndex -> row -> col.
   */
  function resolveEditCollisions() {
    var occByPage = [];
    for (var p = 0; p < state.pageCount; p++) occByPage.push([]);

    var sorted = state.items
      .filter(function (it) {
        return !it.removed;
      })
      .slice()
      .sort(function (a, b) {
        var pa = clampPageIndex(a.pageIndex);
        var pb = clampPageIndex(b.pageIndex);
        if (pa !== pb) return pa - pb;
        if (a.row !== b.row) return a.row - b.row;
        if (a.col !== b.col) return a.col - b.col;
        return (a.sortOrder || 0) - (b.sortOrder || 0);
      });

    function collides(arr, c, r, w, h) {
      for (var i = 0; i < arr.length; i++) {
        var q = arr[i];
        if (
          !(
            c + w <= q.c ||
            q.c + q.w <= c ||
            r + h <= q.r ||
            q.r + q.h <= r
          )
        ) {
          return true;
        }
      }
      return false;
    }

    function findClosestSlot(arr, w, h, startC, startR) {
      var maxCols = Math.max(1, state.canvasCols);
      // BFS-스러운 탐색: row 우선 확장.
      var rowLimit = Math.max(startR + 60, state.pageRowsBase * 4);
      for (var r = 0; r <= rowLimit; r++) {
        for (var c = 0; c <= maxCols - w; c++) {
          if (!collides(arr, c, r, w, h)) return { c: c, r: r };
        }
      }
      return null;
    }

    sorted.forEach(function (it) {
      var pi = clampPageIndex(it.pageIndex);
      var arr = occByPage[pi];
      var w = it.colSpan;
      var h = it.rowSpan;
      if (collides(arr, it.col, it.row, w, h)) {
        var slot = findClosestSlot(arr, w, h, it.col, it.row);
        if (slot) {
          it.col = slot.c;
          it.row = slot.r;
        }
      }
      arr.push({ c: it.col, r: it.row, w: w, h: h });
    });
  }

  /** 저장된 격자(canonical) 그대로면 모두 캔버스 가로 칸 수 안에 들어가는지 */
  function canonicalLayoutFitsViewportWidth() {
    var colsFit = Math.max(1, state.canvasCols);
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      if (it.removed) continue;
      if (it.canonicalCol + it.colSpan > colsFit) return false;
      if (it.canonicalCol < 0) return false;
    }
    return true;
  }

  function requiredCanonicalCols() {
    var maxCols = 1;
    state.items.forEach(function (it) {
      if (!it || it.removed) return;
      var col = Number.isFinite(it.canonicalCol) ? it.canonicalCol : it.col;
      var span = Number.isFinite(it.colSpan) ? it.colSpan : APP_COLS;
      maxCols = Math.max(maxCols, Math.ceil(col + span));
    });
    return Math.max(1, maxCols);
  }

  function requiredCanonicalRows() {
    var maxRows = 1;
    state.items.forEach(function (it) {
      if (!it || it.removed) return;
      var row = Number.isFinite(it.canonicalRow) ? it.canonicalRow : it.row;
      var span = Number.isFinite(it.rowSpan) ? it.rowSpan : APP_ROWS;
      maxRows = Math.max(maxRows, Math.ceil(row + span));
    });
    return Math.max(1, maxRows);
  }

  function currentVisualViewportW(fallback) {
    var vv = window.visualViewport;
    var w = vv && Number.isFinite(vv.width) ? vv.width : window.innerWidth;
    if (!Number.isFinite(w) || w <= 0) w = fallback || EDIT_GRID_MIN_VIEWPORT_W;
    return w;
  }

  function currentVisualViewportH(fallback) {
    var vv = window.visualViewport;
    var h = vv && Number.isFinite(vv.height) ? vv.height : window.innerHeight;
    if (!Number.isFinite(h) || h <= 0) h = fallback || EDIT_GRID_MIN_VIEWPORT_H;
    return h;
  }

  function deviceViewportW(fallback) {
    var s = window.screen || {};
    var w = Number(s.availWidth) || Number(s.width) || 0;
    if (!Number.isFinite(w) || w <= 0) w = fallback || currentVisualViewportW();
    return w;
  }

  function deviceViewportH(fallback) {
    var s = window.screen || {};
    var h = Number(s.availHeight) || Number(s.height) || 0;
    if (!Number.isFinite(h) || h <= 0) h = fallback || currentVisualViewportH();
    return h;
  }

  function colsForViewportWidth(width) {
    return Math.max(
      1,
      Math.floor((Math.max(0, width) - LEGACY_CANVAS_PAD_X * 2) / state.gridCellW),
    );
  }

  function rowsForViewportHeight(height) {
    var pageBodyTarget = Math.max(360, height - 220);
    return Math.max(4, Math.floor(pageBodyTarget / state.gridCellH));
  }

  function editReferenceWidth(viewportWidth) {
    var viewport = Math.max(
      EDIT_GRID_MIN_VIEWPORT_W,
      currentVisualViewportW(viewportWidth),
      deviceViewportW(viewportWidth),
    );
    return Math.max(
      state.gridCellW + LEGACY_CANVAS_PAD_X * 2,
      viewport - EDIT_GRID_SAFE_GAP_X,
    );
  }

  function editReferenceHeight(viewportHeight) {
    var viewport = Math.max(
      EDIT_GRID_MIN_VIEWPORT_H,
      currentVisualViewportH(viewportHeight),
      deviceViewportH(viewportHeight),
    );
    return Math.max(state.gridCellH + 360, viewport - EDIT_GRID_SAFE_GAP_Y);
  }

  function requiredEditCols(viewportWidth) {
    var referenceW = editReferenceWidth(viewportWidth);
    return Math.max(requiredCanonicalCols(), colsForViewportWidth(referenceW));
  }

  function requiredEditRows(viewportHeight) {
    var referenceH = editReferenceHeight(viewportHeight);
    return Math.max(requiredCanonicalRows(), rowsForViewportHeight(referenceH));
  }

  function itemDisplayPage(it) {
    if (Number.isFinite(it.displayPage)) return it.displayPage;
    return clampPageIndex(it.pageIndex);
  }

  /**
   * canonical 순으로 아이템을 넣을 수 있는 가장 위·왼쪽 빈 칸에 채운다 (flex-wrap 유사).
   * 서버/저장 좌표는 변경하지 않는다.
   * 호출 시점: 보기 모드에서 가로 공간 부족으로 저장 레이아웃을 그대로 두면 잘릴 때만.
   */
  /**
   * 페이지별로 canonical 순으로 빈 칸을 채워 잘림을 피한다.
   * 한 페이지가 가득 차면 다음 페이지로 넘어간다.
   */
  function computeVisualReflow() {
    state.items.forEach(function (it) {
      it.displayCol = undefined;
      it.displayRow = undefined;
      it.displayPage = undefined;
    });

    var colsFit = Math.max(1, state.canvasCols);
    var rowsFit = Math.max(1, state.pageRowsBase);
    var sorted = state.items
      .filter(function (it) {
        return !it.removed;
      })
      .slice()
      .sort(function (a, b) {
        if (a.canonicalPage !== b.canonicalPage) {
          return (a.canonicalPage || 0) - (b.canonicalPage || 0);
        }
        if (a.canonicalRow !== b.canonicalRow) return a.canonicalRow - b.canonicalRow;
        if (a.canonicalCol !== b.canonicalCol) return a.canonicalCol - b.canonicalCol;
        return (a.sortOrder || 0) - (b.sortOrder || 0);
      });

    var placedByPage = [];
    for (var p = 0; p < state.pageCount; p++) placedByPage.push([]);

    function overlapsAny(arr, cand) {
      for (var i = 0; i < arr.length; i++) {
        var p = arr[i];
        if (
          !(
            cand.c + cand.w <= p.c ||
            p.c + p.w <= cand.c ||
            cand.r + cand.h <= p.r ||
            p.r + p.h <= cand.r
          )
        ) {
          return true;
        }
      }
      return false;
    }

    function placeOnPage(pi, w, h) {
      var arr = placedByPage[pi];
      var maxR = Math.max(0, rowsFit - h);
      if (w > colsFit) {
        for (var r = 0; r <= maxR; r++) {
          var candWide = { c: 0, r: r, w: w, h: h };
          if (!overlapsAny(arr, candWide)) return candWide;
        }
        return null;
      }
      for (var r2 = 0; r2 <= maxR; r2++) {
        for (var c = 0; c <= colsFit - w; c++) {
          var cand = { c: c, r: r2, w: w, h: h };
          if (!overlapsAny(arr, cand)) return cand;
        }
      }
      return null;
    }

    sorted.forEach(function (it) {
      var w = it.colSpan;
      var h = it.rowSpan;
      var start = clampPageIndex(it.canonicalPage || 0);
      if (start > state.pageCount - 1) start = state.pageCount - 1;
      var placed = null;
      for (var pi = start; pi < state.pageCount && !placed; pi++) {
        var slot = placeOnPage(pi, w, h);
        if (slot) {
          it.displayCol = slot.c;
          it.displayRow = slot.r;
          it.displayPage = pi;
          placedByPage[pi].push(slot);
          placed = slot;
        }
      }
      if (!placed) {
        // 모든 페이지가 가득 차면 마지막 페이지 아래로 적층 (잘릴 수 있음).
        var last = state.pageCount - 1;
        var fallbackR = 0;
        var arr = placedByPage[last];
        if (arr.length) {
          fallbackR = arr.reduce(function (acc, q) {
            return Math.max(acc, q.r + q.h);
          }, 0);
        }
        it.displayCol = 0;
        it.displayRow = fallbackR;
        it.displayPage = last;
        arr.push({ c: 0, r: fallbackR, w: w, h: h });
      }
    });
  }

  /** 페이지 전체가 들어가도록 캔버스 최소 높이를 키워 스크롤 가능하게 한다. */
  function syncCanvasReflowHeight() {
    var canvas = _getCanvas();
    if (!canvas) return;
    var count = state.pageCount;
    var pageH = pageBodyHeightPx();
    var lastPageBottom = pageBodyStartY(count - 1) + pageH;
    var bottomPad = state.editMode ? ADD_PAGE_BTN_H + 24 : 24;
    canvas.style.minHeight = Math.max(320, lastPageBottom + bottomPad) + 'px';
  }

  function syncWrapSize(item) {
    if (!item || !item._wrap || item.removed) return;
    var w = item.colSpan * state.gridCellW;
    var h = item.rowSpan * state.gridCellH;
    if (item._lastW === w && item._lastH === h) return;
    item._lastW = w;
    item._lastH = h;
    item._wrap.style.width = w + 'px';
    item._wrap.style.height = h + 'px';
  }

  function applyItemPosition(item, force) {
    if (!item._wrap) return;
    var col = item.col;
    var row = item.row;
    var pageIndex = clampPageIndex(item.pageIndex);
    if (
      !state.editMode &&
      Number.isFinite(item.displayCol) &&
      Number.isFinite(item.displayRow)
    ) {
      col = item.displayCol;
      row = item.displayRow;
      if (Number.isFinite(item.displayPage)) pageIndex = item.displayPage;
    }
    var x = colToPx(col);
    var y = rowToPx(row, pageIndex);
    // 값이 바뀌지 않았으면 DOM 조작 생략 (style 쓰기는 layout invalidation 을 유발).
    if (
      !force &&
      item._lastX === x &&
      item._lastY === y &&
      item._lastPage === pageIndex
    ) {
      return;
    }
    item._lastX = x;
    item._lastY = y;
    item._lastPage = pageIndex;
    item.x = x;
    item.y = y;
    item._wrap.dataset.pageIndex = String(pageIndex);
    item._wrap.style.setProperty(
      '--pos',
      'translate3d(' + x + 'px, ' + y + 'px, 0)',
    );
  }

  function matches(item, q) {
    if (!q) return true;
    if (item.kind !== 'app') return true;
    var v = item.view || {};
    if ((v.name || '').toLowerCase().indexOf(q) >= 0) return true;
    if ((v.category || '').toLowerCase().indexOf(q) >= 0) return true;
    var tags = Array.isArray(v.tags) ? v.tags : [];
    for (var i = 0; i < tags.length; i++) {
      if (String(tags[i]).toLowerCase().indexOf(q) >= 0) return true;
    }
    return false;
  }

  function applyFilter() {
    var q = state.query;
    var visibleCount = 0;
    state.items.forEach(function (item) {
      if (!item._wrap) return;
      var ok = matches(item, q);
      item._wrap.hidden = !ok;
      if (ok) visibleCount++;
    });
    var desktopEl = $('[data-desktop]');
    if (desktopEl) {
      var hasItems = state.items.length > 0;
      desktopEl.classList.toggle(
        'desktop--filtered-empty',
        hasItems && visibleCount === 0 && !!q,
      );
    }
  }

  // ---------- 리사이즈 ----------

  function bindResize() {
    var handler = debounce(function () {
      // 사용자가 저장한 fixed 아이템은 그대로, 자동 격자 아이템만 재배치.
      if (state.editMode) return; // 편집 중에는 리사이즈로 위치를 흔들지 않는다.
      layoutAndRender();
    }, 120);
    window.addEventListener('resize', handler);
    // 창 크기는 안 바뀌어도 캔버스 폭이 바뀌는 경우 (사이드 패널·flex·줌 등)
    var canvas = $('[data-canvas]');
    if (canvas && typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () {
        handler();
      });
      ro.observe(canvas);
    }
    // 모바일/태블릿: 주소창 표시·숨김, 핀치 줌 등으로 실제 보이는 뷰포트만 변함
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handler);
      window.visualViewport.addEventListener('scroll', handler);
    }
  }

  // ---------- 편집 모드 ----------

  function bindEditActions() {
    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (btn) {
        var action = btn.dataset.action;
        if (action === 'edit-start') startEdit();
        else if (action === 'edit-save') saveEdit();
        else if (action === 'edit-cancel') cancelEdit();
        else if (action === 'edit-reset') resetEdit();
        else if (action === 'selection-clear') clearSelection();
        else if (action === 'selection-delete') deleteSelected();
        return;
      }
      // 페이지 추가 (편집 모드에서만)
      var addBtn = e.target.closest('[data-page-add]');
      if (addBtn) {
        e.preventDefault();
        if (state.editMode) addEmptyPage();
        return;
      }
      // 페이지 삭제 (편집 모드에서만)
      var delBtn = e.target.closest('[data-page-delete]');
      if (delBtn) {
        e.preventDefault();
        if (state.editMode) {
          var pi = Number(delBtn.dataset.pageDelete);
          deletePage(clampPageIndex(pi));
        }
        return;
      }
    });
  }

  /**
   * 편집 모드 중 현재 캔버스에 빈 페이지를 한 장 추가한다.
   * 사용자 페이지 한도(6장)에 도달하면 무시.
   */
  function addEmptyPage() {
    if (state.pageCount >= PAGE_COUNT_MAX) {
      showHint('페이지는 최대 ' + PAGE_COUNT_MAX + '장까지 만들 수 있어요', true);
      return;
    }
    state.pageCount += 1;
    layoutDebug('page:add', {
      pageCount: state.pageCount,
      items: layoutDebugItems(state.items),
    });
    layoutAndRender();
  }

  /**
   * 편집 모드 중 특정 페이지를 삭제한다.
   * - 해당 페이지에 있던 아이템은 다음 페이지로 이동(자동 격자에서 자리 잡음).
   * - 페이지 수가 1로 줄어들기 직전이면 막는다.
   */
  function deletePage(pageIndex) {
    var idx = clampPageIndex(pageIndex);
    layoutDebug('page:delete:start', {
      requested: pageIndex,
      idx: idx,
      pageCount: state.pageCount,
      items: layoutDebugItems(state.items),
    });
    if (state.pageCount <= 1) {
      showHint('마지막 페이지는 삭제할 수 없어요', true);
      return;
    }

    // 해당 페이지에 있는 아이템들. 비어있지 않으면 사용자에게 확인.
    var occupants = state.items.filter(function (it) {
      return !it.removed && clampPageIndex(it.pageIndex) === idx;
    });
    if (occupants.length > 0) {
      var msg =
        '이 페이지에 ' +
        occupants.length +
        '개의 항목이 있어요. 페이지를 지우면 항목들이 다른 페이지로 자동 이동합니다. 계속할까요?';
      if (!window.confirm(msg)) return;
    }

    state.items.forEach(function (it) {
      var pi = clampPageIndex(it.pageIndex);
      if (pi === idx) {
        // 다음 페이지로 옮긴다 (없으면 한 칸 위로).
        var next = idx < state.pageCount - 1 ? idx : idx - 1;
        it.pageIndex = next;
        it.fixed = false; // 자동 격자에서 다시 배치되도록.
      } else if (pi > idx) {
        it.pageIndex = pi - 1;
      }
    });
    layoutDebug('page:delete:after-items', {
      idx: idx,
      pageCount: state.pageCount,
      items: layoutDebugItems(state.items),
    });
    state.pageCount -= 1;
    layoutDebug('page:delete:after-count', {
      idx: idx,
      pageCount: state.pageCount,
      items: layoutDebugItems(state.items),
    });
    layoutAndRender();
  }

  function bindKeyboard() {
    document.addEventListener('keydown', function (e) {
      if (!state.editMode) return;

      var isMod = e.ctrlKey || e.metaKey;
      // 입력창 안에서는 단축키 가로채지 않음
      var t = e.target;
      var inEditable =
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.isContentEditable);

      if (e.key === 'Escape') {
        e.preventDefault();
        if (selectionSize() > 0) {
          clearSelection();
        } else {
          cancelEdit();
        }
        return;
      }

      if ((e.key === 's' || e.key === 'S') && isMod) {
        e.preventDefault();
        saveEdit();
        return;
      }

      if (isMod && (e.key === 'z' || e.key === 'Z')) {
        if (inEditable) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (isMod && (e.key === 'y' || e.key === 'Y')) {
        if (inEditable) return;
        e.preventDefault();
        redo();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectionSize() > 0) {
        if (inEditable) return;
        e.preventDefault();
        deleteSelected();
        return;
      }

      if (isMod && (e.key === 'a' || e.key === 'A')) {
        if (inEditable) return;
        e.preventDefault();
        // 모두 선택
        state.selection = Object.create(null);
        state.items.forEach(function (it) {
          if (!it.removed) state.selection[itemKey(it)] = true;
        });
        updateSelectionUI();
      }
    });
  }

  var editEntryTransitionTimer = null;
  var editExitTransitionTimer = null;

  function clearEditEntryTransition() {
    if (editEntryTransitionTimer) {
      clearTimeout(editEntryTransitionTimer);
      editEntryTransitionTimer = null;
    }
    if (editExitTransitionTimer) {
      clearTimeout(editExitTransitionTimer);
      editExitTransitionTimer = null;
    }
    var desktop = $('[data-desktop]');
    if (desktop) {
      desktop.classList.remove('desktop--edit-entering');
      desktop.classList.remove('desktop--edit-exiting');
    }
  }

  function startEditEntryTransition() {
    var desktop = $('[data-desktop]');
    if (!desktop) return;
    if (editEntryTransitionTimer) clearTimeout(editEntryTransitionTimer);
    desktop.classList.add('desktop--edit-entering');
    void desktop.offsetWidth;
    editEntryTransitionTimer = setTimeout(function () {
      editEntryTransitionTimer = null;
      desktop.classList.remove('desktop--edit-entering');
    }, 260);
  }

  function startEditExitTransition() {
    var desktop = $('[data-desktop]');
    if (!desktop) return;
    if (editExitTransitionTimer) clearTimeout(editExitTransitionTimer);
    desktop.classList.add('desktop--edit-exiting');
    void desktop.offsetWidth;
    editExitTransitionTimer = setTimeout(function () {
      editExitTransitionTimer = null;
      desktop.classList.remove('desktop--edit-exiting');
    }, 260);
    startEditEntryTransition();
  }

  function setEditMode(on) {
    state.editMode = !!on;
    var desktop = $('[data-desktop]');
    if (desktop) desktop.classList.toggle('desktop--editing', state.editMode);
    var view = $('[data-actions-view]');
    var edit = $('[data-actions-edit]');
    if (view) view.hidden = state.editMode;
    if (edit)
      edit.setAttribute('aria-hidden', state.editMode ? 'false' : 'true');

    if (!state.editMode) {
      // 편집 모드 종료 시 선택/히스토리/마퀴 모두 정리
      clearSelection();
      state.history = [];
      state.future = [];
      removeMarqueeEl();
    }
    updateSelectionUI();
  }

  function snapshotItems() {
    var snap = {
      _meta: {
        pageCount: state.pageCount,
        pageGap: state.pageGap,
      },
      items: {},
    };
    state.items.forEach(function (item) {
      var row = {
        pageIndex: clampPageIndex(item.pageIndex),
        col: item.col,
        row: item.row,
        fixed: item.fixed,
        removed: item.removed,
      };
      if (item.kind === 'widget') {
        row.colSpan = item.colSpan;
        row.rowSpan = item.rowSpan;
      }
      snap.items[itemKey(item)] = row;
    });
    state.snapshot = snap;
  }

  function restoreFromSnapshot() {
    if (!state.snapshot) return;
    var meta = state.snapshot._meta;
    if (meta) {
      state.pageCount = clampDesktopSpan(
        meta.pageCount,
        PAGE_COUNT_MIN,
        PAGE_COUNT_MAX,
        1,
      );
      state.pageGap = clampDesktopSpan(
        meta.pageGap,
        PAGE_GAP_MIN,
        PAGE_GAP_MAX,
        16,
      );
    }
    var byKey = state.snapshot.items || {};
    state.items.forEach(function (item) {
      var s = byKey[itemKey(item)];
      if (!s) return;
      item.col = s.col;
      item.row = s.row;
      item.pageIndex = clampPageIndex(s.pageIndex);
      item.canonicalCol = s.col;
      item.canonicalRow = s.row;
      item.canonicalPage = item.pageIndex;
      item.fixed = s.fixed;
      item.removed = !!s.removed;
      if (typeof s.colSpan === 'number') item.colSpan = s.colSpan;
      if (typeof s.rowSpan === 'number') item.rowSpan = s.rowSpan;
      if (item._wrap) item._wrap.hidden = item.removed;
      syncWrapSize(item);
      applyItemPosition(item);
    });
  }

  function startEdit() {
    if (state.editMode) return;
    // 현재 가시 화면 폭이 canonical 좌표를 수용하지 못해 줄바꿈 리플로우(display*)가
    // 적용된 상태라면, 사용자가 보고 있는 그 화면을 그대로 편집 시작점으로 채택한다.
    // (안 그러면 큰 화면용 canonical 좌표가 좁은 화면에 clamp 되며 같은 col 로 압축돼
    // 여러 아이템이 같은 위치에 겹친 채 저장되는 버그가 발생.)
    state.items.forEach(function (it) {
      it.col = Number.isFinite(it.canonicalCol) ? it.canonicalCol : it.col;
      it.row = Number.isFinite(it.canonicalRow) ? it.canonicalRow : it.row;
      if (Number.isFinite(it.canonicalPage)) {
        it.pageIndex = clampPageIndex(it.canonicalPage);
      }
      it.displayCol = undefined;
      it.displayRow = undefined;
      it.displayPage = undefined;
    });
    snapshotItems();
    state.history = [];
    state.future = [];
    _resetSelectionUICache();
    clearSelection();
    setEditMode(true);
    startEditEntryTransition();
    layoutAndRenderFlush();
    showHint(
      '드래그로 이동 · 길게 눌러 선택 · 페이지 밖으로 끌면 삭제 · 아래 + 로 페이지 추가',
    );
  }

  function cancelEdit() {
    if (!state.editMode) return;
    restoreFromSnapshot();
    state.history = [];
    state.future = [];
    clearSelection();
    startEditExitTransition();
    setEditMode(false);
    layoutAndRenderFlush();
    hideHint();
  }

  /**
   * 기본 자동 격자로 되돌린다. 편집 모드 안에서만 사용 가능 → 저장해야 영속화.
   */
  function resetEdit() {
    if (!state.editMode) return;
    state.items.forEach(function (item) {
      if (item.kind === 'app') {
        item.fixed = false;
      }
    });
    layoutAndRender();
    showHint('기본 레이아웃으로 미리 돌렸어요. 저장하면 적용됩니다.');
  }

  function saveEdit() {
    if (!state.editMode) return;
    var pageCountToSave = state.pageCount;
    var items = state.items.map(function (item) {
      var pi = clampPageIndex(item.pageIndex);
      var row = {
        itemType: item.kind,
        itemId: item.id,
        pageIndex: pi,
        col: item.col,
        row: item.row,
        x: LEGACY_CANVAS_PAD_X + item.col * state.gridCellW,
        y: rowToPx(item.row, pi),
        // removed 아이템은 visible:false 로 영속화 → 다음 부트스트랩 때 캔버스에서 제외됨.
        visible: !item.removed,
        sortOrder: item.sortOrder,
      };
      if (item.kind === 'widget') {
        row.colSpan = item.colSpan;
        row.rowSpan = item.rowSpan;
      }
      return row;
    });

    var mergedLayout = mergeLayoutForSave(items);
    layoutDebug('saveEdit:rows', {
      pageCount: pageCountToSave,
      items: layoutDebugRows(items),
      mergedLayout: layoutDebugRows(mergedLayout),
    });

    // 낙관적 업데이트: 부트스트랩 캐시의 layout을 즉시 갱신.
    if (state.bootstrapData && state.bootstrapData.user) {
      state.bootstrapData = Object.assign({}, state.bootstrapData, {
        layout: mergedLayout,
        user: Object.assign({}, state.bootstrapData.user, {
          desktopPageCount: pageCountToSave,
        }),
      });
    }
    if (window.boot && window.boot.resource) {
      window.boot.resource.mutate(
        function (prev) {
          if (!prev) return prev;
          return Object.assign({}, prev, {
            layout: mergedLayout,
            user: Object.assign({}, prev.user || {}, {
              desktopPageCount: pageCountToSave,
            }),
          });
        },
        { revalidate: false },
      );
    }

    state.items.forEach(function (item) {
      if (!item.removed) {
        item.fixed = true;
        item.canonicalCol = item.col;
        item.canonicalRow = item.row;
        item.canonicalPage = clampPageIndex(item.pageIndex);
      }
    });

    // 편집 중 페이지 수가 바뀌었으면 사용자 설정도 같이 영속화.
    var snapMeta = state.snapshot && state.snapshot._meta;
    var pageCountChanged =
      snapMeta && snapMeta.pageCount !== pageCountToSave;
    if (state.bootstrapData && state.bootstrapData.user) {
      state.bootstrapData.user.desktopPageCount = pageCountToSave;
      if (window.boot && window.boot.mutateUser) {
        window.boot.mutateUser(
          { desktopPageCount: pageCountToSave },
          { revalidate: false },
        );
      }
      if (pageCountChanged && window.api && window.api.updateUserSettings) {
        window.api
          .updateUserSettings(
            { desktopPageCount: pageCountToSave },
            { skipCloudSync: true }
          )
          .then(function () {}, function () {});
      }
    }

    startEditExitTransition();
    setEditMode(false);
    layoutAndRenderFlush();
    setTimeout(function () {
      saveLayoutEventually(mergedLayout, { delay: 0 });
    }, 260);
    showHint('저장했어요');
  }

  // ---------- 선택 (selection) ----------

  function isSelected(item) {
    return !!state.selection[itemKey(item)];
  }

  function selectItem(item, additive) {
    if (!additive) state.selection = Object.create(null);
    state.selection[itemKey(item)] = true;
    updateSelectionUI();
  }

  function deselectItem(item) {
    delete state.selection[itemKey(item)];
    updateSelectionUI();
  }

  function toggleSelection(item, additive) {
    if (isSelected(item)) {
      delete state.selection[itemKey(item)];
    } else {
      if (!additive) state.selection = Object.create(null);
      state.selection[itemKey(item)] = true;
    }
    updateSelectionUI();
  }

  function clearSelection() {
    state.selection = Object.create(null);
    updateSelectionUI();
  }

  // 선택 UI: 이전 선택 상태를 기억해 변경된 항목만 classList 를 건드린다.
  var _prevSelection = Object.create(null);
  var _selectionUIRaf = null;

  function updateSelectionUI() {
    if (_selectionUIRaf) return; // 같은 프레임 안에서 중복 호출 무시
    _selectionUIRaf = requestAnimationFrame(_flushSelectionUI);
  }

  function _flushSelectionUI() {
    _selectionUIRaf = null;
    var cur = state.selection;
    var prev = _prevSelection;

    // 변경된 키만 처리
    var changed = Object.create(null);
    var k;
    for (k in cur) if (!prev[k]) changed[k] = true;
    for (k in prev) if (!cur[k]) changed[k] = true;

    for (k in changed) {
      var it = findItemByKey(k);
      if (it && it._wrap) {
        it._wrap.classList.toggle('desktop-item--selected', !!cur[k]);
      }
    }
    _prevSelection = Object.assign(Object.create(null), cur);

    // 배지/액션 버튼
    var n = selectionSize();
    var badge = _dom.badge || $('[data-selection-badge]');
    if (badge !== _dom.badge) { _dom.badge = badge; _dom.selCount = badge ? $('[data-selection-count]', badge) : null; }
    if (badge) {
      badge.hidden = n === 0;
      if (_dom.selCount) _dom.selCount.textContent = String(n);
    }
    var onlyEls = _dom.onlyEls;
    if (!onlyEls) {
      _dom.onlyEls = onlyEls = Array.prototype.slice.call(document.querySelectorAll('[data-selection-only]'));
    }
    for (var i = 0; i < onlyEls.length; i++) onlyEls[i].hidden = n === 0;
  }

  /** 편집 모드 진입/종료 시 이전 선택 상태 리셋 */
  function _resetSelectionUICache() {
    _prevSelection = Object.create(null);
    _dom.onlyEls = null; // 라우팅 후 DOM 이 바뀔 수 있으므로 재탐색
  }

  // ---------- Undo / Redo (편집 모드 한정) ----------

  function pushAction(action) {
    state.history.push(action);
    state.future.length = 0;
    if (state.history.length > 200) state.history.shift();
  }

  function applyMoveChanges(changes, dir) {
    // dir === 'redo' : c.to, 'undo' : c.from
    changes.forEach(function (c) {
      var it = findItemByKey(c.key);
      if (!it) return;
      var target = dir === 'redo' ? c.to : c.from;
      it.col = target.col;
      it.row = target.row;
      it.fixed = target.fixed;
      if (target.pageIndex != null) it.pageIndex = clampPageIndex(target.pageIndex);
      if (target.colSpan != null) it.colSpan = target.colSpan;
      if (target.rowSpan != null) it.rowSpan = target.rowSpan;
      syncWrapSize(it);
      applyItemPosition(it);
    });
  }

  function applyDeleteChange(snaps, dir) {
    // dir === 'redo' : 다시 삭제 / 'undo' : 복구
    snaps.forEach(function (snap) {
      var it = findItemByKey(snap.key);
      if (!it) return;
      if (dir === 'redo') {
        it.removed = true;
        if (it._wrap) it._wrap.hidden = true;
        delete state.selection[itemKey(it)];
      } else {
        it.removed = false;
        if (it._wrap) it._wrap.hidden = false;
        it.col = snap.snapshot.col;
        it.row = snap.snapshot.row;
        it.fixed = snap.snapshot.fixed;
        if (snap.snapshot.pageIndex != null) {
          it.pageIndex = clampPageIndex(snap.snapshot.pageIndex);
        }
        it.canonicalCol = snap.snapshot.col;
        it.canonicalRow = snap.snapshot.row;
        it.canonicalPage = clampPageIndex(it.pageIndex);
        applyItemPosition(it);
      }
    });
    updateSelectionUI();
  }

  function undo() {
    if (!state.editMode) return;
    var action = state.history.pop();
    if (!action) return;
    if (action.type === 'move') applyMoveChanges(action.changes, 'undo');
    else if (action.type === 'delete') applyDeleteChange(action.items, 'undo');
    state.future.push(action);
  }

  function redo() {
    if (!state.editMode) return;
    var action = state.future.pop();
    if (!action) return;
    if (action.type === 'move') applyMoveChanges(action.changes, 'redo');
    else if (action.type === 'delete') applyDeleteChange(action.items, 'redo');
    state.history.push(action);
  }

  // ---------- 삭제 ----------

  function deleteItems(items) {
    if (!items || !items.length) return;
    var snaps = items.map(function (it) {
      return {
        key: itemKey(it),
        snapshot: {
          col: it.col,
          row: it.row,
          fixed: it.fixed,
          pageIndex: clampPageIndex(it.pageIndex),
        },
      };
    });
    items.forEach(function (it) {
      it.removed = true;
      if (it._wrap) it._wrap.hidden = true;
      delete state.selection[itemKey(it)];
    });
    pushAction({ type: 'delete', items: snaps });
    updateSelectionUI();
  }

  function deleteSelected() {
    if (!state.editMode) return;
    var targets = state.items.filter(function (it) {
      return !it.removed && isSelected(it);
    });
    deleteItems(targets);
  }

  // ---------- 마퀴(드래그) 선택 ----------

  function ensureMarqueeEl(canvas) {
    var m = canvas.querySelector('[data-marquee]');
    if (m) return m;
    m = el('div', { class: 'marquee', dataset: { marquee: '1' } });
    canvas.appendChild(m);
    return m;
  }

  function removeMarqueeEl() {
    var canvas = $('[data-canvas]');
    var m = canvas && canvas.querySelector('[data-marquee]');
    if (m && m.parentNode) m.parentNode.removeChild(m);
  }

  function updateMarqueeEl() {
    var mq = state.marquee;
    if (!mq || !mq.el) return;
    var x = Math.min(mq.sx, mq.ex);
    var y = Math.min(mq.sy, mq.ey);
    var w = Math.abs(mq.ex - mq.sx);
    var h = Math.abs(mq.ey - mq.sy);
    mq.el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    mq.el.style.width = w + 'px';
    mq.el.style.height = h + 'px';
  }

  function startMarquee(e, canvas) {
    var rect = canvas.getBoundingClientRect();
    var sx = e.clientX - rect.left;
    var sy = e.clientY - rect.top;
    var additive = e.shiftKey;
    if (!additive) clearSelection();
    state.marquee = {
      sx: sx,
      sy: sy,
      ex: sx,
      ey: sy,
      additive: additive,
      baseSelection: Object.assign(Object.create(null), state.selection),
      canvasRect: rect,
      el: ensureMarqueeEl(canvas),
      pointerId: e.pointerId,
    };
    updateMarqueeEl();
    document.addEventListener('pointermove', onMarqueeMove);
    document.addEventListener('pointerup', onMarqueeUp, { once: true });
    document.addEventListener('pointercancel', onMarqueeUp, { once: true });
    e.preventDefault();
  }

  var _marqueeRaf = null;

  function onMarqueeMove(e) {
    var mq = state.marquee;
    if (!mq) return;
    e.preventDefault();
    // 포인터 좌표를 즉시 기록 (updateMarqueeEl 은 rAF 에서 처리)
    mq.ex = e.clientX - mq.canvasRect.left;
    mq.ey = e.clientY - mq.canvasRect.top;
    if (_marqueeRaf) return;
    _marqueeRaf = requestAnimationFrame(_flushMarquee);
  }

  function _flushMarquee() {
    _marqueeRaf = null;
    var mq = state.marquee;
    if (!mq) return;
    updateMarqueeEl();
    var x1 = Math.min(mq.sx, mq.ex);
    var y1 = Math.min(mq.sy, mq.ey);
    var x2 = Math.max(mq.sx, mq.ex);
    var y2 = Math.max(mq.sy, mq.ey);
    state.selection = Object.assign(Object.create(null), mq.baseSelection);
    state.items.forEach(function (it) {
      if (it.removed) return;
      var ix1 = colToPx(it.col);
      var iy1 = rowToPx(it.row, it.pageIndex);
      var ix2 = ix1 + it.colSpan * state.gridCellW;
      var iy2 = iy1 + it.rowSpan * state.gridCellH;
      if (!(ix2 < x1 || ix1 > x2 || iy2 < y1 || iy1 > y2)) {
        state.selection[itemKey(it)] = true;
      }
    });
    updateSelectionUI();
  }

  function onMarqueeUp() {
    var mq = state.marquee;
    if (!mq) return;
    document.removeEventListener('pointermove', onMarqueeMove);
    if (mq.el && mq.el.parentNode) mq.el.parentNode.removeChild(mq.el);
    state.marquee = null;
  }

  // ---------- 드래그 + 격자 스냅 + 충돌 회피 ----------

  var dragCtx = null;
  var resizeCtx = null;

  function snapMoveGeom(it) {
    var g = {
      pageIndex: clampPageIndex(it.pageIndex),
      col: it.col,
      row: it.row,
      fixed: it.fixed,
    };
    if (it.kind === 'widget') {
      g.colSpan = it.colSpan;
      g.rowSpan = it.rowSpan;
    }
    return g;
  }

  function widgetTrialOverlapsOthers(trial, excludeKey, pageIndex) {
    var pi = clampPageIndex(pageIndex);
    for (var i = 0; i < state.items.length; i++) {
      var o = state.items[i];
      if (!o || o.removed || itemKey(o) === excludeKey) continue;
      if (clampPageIndex(o.pageIndex) !== pi) continue;
      var occ = {
        col: o.col,
        row: o.row,
        colSpan: o.colSpan || 1,
        rowSpan: o.rowSpan || 1,
      };
      if (
        rectsOverlap(
          {
            col: trial.col,
            row: trial.row,
            colSpan: trial.colSpan,
            rowSpan: trial.rowSpan,
          },
          occ,
        )
      ) {
        return true;
      }
    }
    return false;
  }

  function probeWidgetResizeGeometry(edge, clientX, clientY) {
    var ctx = resizeCtx;
    var spec = ctx.spec;
    var g0 = ctx.g0;
    var gw = state.gridCellW;
    var gh = state.gridCellH;
    var def = defaultWidgetSpansFromSpec(spec);
    var minCS = Number.isFinite(spec.minColSpan) ? spec.minColSpan : def.colSpan;
    var maxCS = Number.isFinite(spec.maxColSpan) ? spec.maxColSpan : def.colSpan;
    var minRS = Number.isFinite(spec.minRowSpan) ? spec.minRowSpan : def.rowSpan;
    var maxRS = Number.isFinite(spec.maxRowSpan) ? spec.maxRowSpan : def.rowSpan;
    minCS = Math.min(minCS, maxCS);
    minRS = Math.min(minRS, maxRS);

    var col = g0.col;
    var row = g0.row;
    var cs = g0.cs;
    var rs = g0.rs;

    if (edge === 'e') {
      var dxe = Math.round((clientX - ctx.sx) / gw);
      cs = Math.min(maxCS, Math.max(minCS, g0.cs + dxe));
      cs = Math.min(cs, state.canvasCols - col);
    } else if (edge === 's') {
      var dye = Math.round((clientY - ctx.sy) / gh);
      rs = Math.min(maxRS, Math.max(minRS, g0.rs + dye));
    } else if (edge === 'w') {
      var right = g0.col + g0.cs;
      var dw = Math.round((ctx.sx - clientX) / gw);
      cs = Math.min(maxCS, Math.max(minCS, g0.cs + dw));
      cs = Math.min(cs, right);
      col = right - cs;
      cs = Math.min(cs, state.canvasCols - col);
    } else if (edge === 'n') {
      var bottom = g0.row + g0.rs;
      var dn = Math.round((ctx.sy - clientY) / gh);
      rs = Math.min(maxRS, Math.max(minRS, g0.rs + dn));
      rs = Math.min(rs, bottom);
      row = bottom - rs;
      if (row < 0) {
        row = 0;
        rs = Math.min(maxRS, Math.max(minRS, bottom));
      }
    }

    cs = Math.max(1, Math.round(cs));
    rs = Math.max(1, Math.round(rs));
    col = Math.max(0, Math.round(col));
    row = Math.max(0, Math.round(row));
    if (col + cs > state.canvasCols) {
      cs = Math.max(minCS, state.canvasCols - col);
    }
    return { col: col, row: row, colSpan: cs, rowSpan: rs };
  }

  function onResizeMove(e) {
    if (!resizeCtx || e.pointerId !== resizeCtx.pointerId) return;
    e.preventDefault();
    var item = resizeCtx.item;
    var geom = probeWidgetResizeGeometry(
      resizeCtx.edge,
      e.clientX,
      e.clientY,
    );
    var trial = {
      col: geom.col,
      row: geom.row,
      colSpan: geom.colSpan,
      rowSpan: geom.rowSpan,
    };
    if (widgetTrialOverlapsOthers(trial, itemKey(item), item.pageIndex)) return;
    item.col = geom.col;
    item.row = geom.row;
    item.colSpan = geom.colSpan;
    item.rowSpan = geom.rowSpan;
    syncWrapSize(item);
    applyItemPosition(item);
  }

  function onResizeUp(_e) {
    if (!resizeCtx) return;
    document.removeEventListener('pointermove', onResizeMove);
    var wrap = resizeCtx.wrap;
    try {
      try {
        wrap.releasePointerCapture(resizeCtx.pointerId);
      } catch (_e2) {
        /* ignore */
      }
    } finally {
      var item = resizeCtx.item;
      var fromG = resizeCtx.startGeom;
      var toG = snapMoveGeom(item);
      var changed =
        fromG.col !== toG.col ||
        fromG.row !== toG.row ||
        (item.kind === 'widget' &&
          (fromG.colSpan !== toG.colSpan || fromG.rowSpan !== toG.rowSpan));
      if (changed) {
        pushAction({
          type: 'move',
          changes: [
            {
              key: itemKey(item),
              from: fromG,
              to: toG,
            },
          ],
        });
      }
      resizeCtx = null;
      unlockDesktopDragScroll();
    }
  }

  function startWidgetResize(e, wrap, item, edge) {
    if (!state.editMode || item.kind !== 'widget') return;
    e.preventDefault();
    e.stopPropagation();
    if (resizeCtx || dragCtx) return;
    selectItem(item, false);
    resizeCtx = {
      item: item,
      wrap: wrap,
      edge: edge,
      pointerId: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      g0: {
        col: item.col,
        row: item.row,
        cs: item.colSpan,
        rs: item.rowSpan,
      },
      spec: item.view || {},
      startGeom: snapMoveGeom(item),
    };
    try {
      wrap.setPointerCapture(e.pointerId);
    } catch (_err) {
      /* ignore */
    }
    document.addEventListener('pointermove', onResizeMove);
    document.addEventListener('pointerup', onResizeUp, { once: true });
    document.addEventListener('pointercancel', onResizeUp, { once: true });
    lockDesktopDragScroll();
  }

  /** 아이템 드래그 중(삭제 영역으로 밀 때 등) 문서 스크롤이 생기지 않도록 */
  var DESKTOP_DRAG_SCROLL_LOCK_CLASS = 'desktop-drag-scroll-lock';

  function lockDesktopDragScroll() {
    document.documentElement.classList.add(DESKTOP_DRAG_SCROLL_LOCK_CLASS);
  }

  function unlockDesktopDragScroll() {
    document.documentElement.classList.remove(DESKTOP_DRAG_SCROLL_LOCK_CLASS);
  }

  /**
   * 한 아이템(`mover`)을 격자 위에서 충돌 없이 놓을 수 있는 위치를 찾는다.
   *
   * @param {object} mover      이동시키려는 아이템 (col/row 미반영, colSpan/rowSpan 사용).
   * @param {{col, row}} target 원래 가고자 하는 위치 (선호 위치).
   * @param {Array} occupied    이미 점유 중인 다른 아이템 배열 (mover 자신은 제외해서 넘긴다).
   *                            각 원소는 {col, row, colSpan, rowSpan}.
   * @param {Array<{dCol,dRow}>=} bias  탐색 방향 가중치 (앞쪽일수록 우선).
   * @returns {{col, row}|null} 가능한 위치. 못 찾으면 null.
   */
  function findFreeSlot(mover, target, occupied, bias) {
    var maxCol = Math.max(1, state.canvasCols - mover.colSpan);
    var maxRow = state.canvasRows - mover.rowSpan;

    function fits(col, row) {
      if (col < 0 || row < 0 || col > maxCol || row > maxRow) return false;
      var probe = {
        col: col,
        row: row,
        colSpan: mover.colSpan,
        rowSpan: mover.rowSpan,
      };
      for (var i = 0; i < occupied.length; i++) {
        if (rectsOverlap(probe, occupied[i])) return false;
      }
      return true;
    }

    if (fits(target.col, target.row)) return { col: target.col, row: target.row };

    // 우선순위: bias 방향 → 동심형 BFS (가까운 거리부터 탐색)
    var biasDirs = bias && bias.length ? bias : [];
    for (var b = 0; b < biasDirs.length; b++) {
      var nc = target.col + biasDirs[b].dCol;
      var nr = target.row + biasDirs[b].dRow;
      if (fits(nc, nr)) return { col: nc, row: nr };
    }

    // BFS: 거리 1, 2, 3 ... 점차 확장 (체비셰프 거리 기준)
    var maxDist = Math.max(state.canvasCols, state.canvasRows);
    for (var d = 1; d <= maxDist; d++) {
      for (var dc = -d; dc <= d; dc++) {
        for (var dr = -d; dr <= d; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== d) continue;
          var c2 = target.col + dc;
          var r2 = target.row + dr;
          if (fits(c2, r2)) return { col: c2, row: r2 };
        }
      }
    }
    return null;
  }

  /**
   * 드래그 중인 아이템이 (col, row) 에 들어갈 때 충돌하는 다른 아이템들을
   * 빈 주위 칸으로 밀어내는 가상 배치를 계산한다.
   *
   * @returns {{plan: {itemKey,col,row}[], allValid: boolean}}
   *   plan = 드래그 중 아이템 본인 포함, 각 아이템의 새 (col,row).
   *   allValid = 모든 충돌 아이템에 빈 자리를 찾았는지.
   */
  function planDrop(dragItem, target) {
    var targetPage = clampPageIndex(
      target.pageIndex != null ? target.pageIndex : dragItem.pageIndex,
    );
    var plan = [
      {
        itemKey: dragItem.kind + ':' + dragItem.id,
        pageIndex: targetPage,
        col: target.col,
        row: target.row,
      },
    ];
    var occupied = [];
    var dragKey = dragItem.kind + ':' + dragItem.id;
    state.items.forEach(function (it) {
      var k = it.kind + ':' + it.id;
      if (k === dragKey) return;
      if (it.removed) return;
      // 대상 페이지 안의 아이템만 충돌 후보.
      if (clampPageIndex(it.pageIndex) !== targetPage) return;
      occupied.push({
        ref: it,
        col: it.col,
        row: it.row,
        colSpan: it.colSpan,
        rowSpan: it.rowSpan,
      });
    });

    var dragRect = {
      col: target.col,
      row: target.row,
      colSpan: dragItem.colSpan,
      rowSpan: dragItem.rowSpan,
    };

    var conflicts = occupied.filter(function (o) {
      return rectsOverlap(o, dragRect);
    });

    if (!conflicts.length) {
      return { plan: plan, allValid: true };
    }

    var newOccupied = [dragRect].concat(
      occupied.filter(function (o) {
        return !rectsOverlap(o, dragRect);
      }),
    );

    var allValid = true;
    conflicts.forEach(function (c) {
      var bias = [
        { dCol: dragRect.col + dragRect.colSpan - c.col, dRow: 0 },
        { dCol: 0, dRow: dragRect.row + dragRect.rowSpan - c.row },
        { dCol: -(c.col - dragRect.col) - c.colSpan, dRow: 0 },
        { dCol: 0, dRow: -(c.row - dragRect.row) - c.rowSpan },
        { dCol: 1, dRow: 0 },
        { dCol: -1, dRow: 0 },
        { dCol: 0, dRow: 1 },
        { dCol: 0, dRow: -1 },
      ];
      var slot = findFreeSlot(
        { colSpan: c.colSpan, rowSpan: c.rowSpan },
        { col: c.col, row: c.row },
        newOccupied,
        bias,
      );
      if (slot) {
        plan.push({
          itemKey: c.ref.kind + ':' + c.ref.id,
          pageIndex: targetPage,
          col: slot.col,
          row: slot.row,
        });
        newOccupied.push({
          ref: c.ref,
          col: slot.col,
          row: slot.row,
          colSpan: c.colSpan,
          rowSpan: c.rowSpan,
        });
      } else {
        allValid = false;
      }
    });

    return { plan: plan, allValid: allValid };
  }

  /** 다중 선택 드래그: 전체가 같은 (dCol,dRow) 만큼 이동하는 배치를 캔버스 안에 맞춘 뒤, 비선택 충돌은 planDrop 과 같이 밀어낸다. */
  function clampGroupProposals(proposals) {
    function bbox() {
      var minC = Infinity;
      var maxR = -Infinity;
      var minR = Infinity;
      var maxB = -Infinity;
      for (var i = 0; i < proposals.length; i++) {
        var p = proposals[i];
        minC = Math.min(minC, p.col);
        maxR = Math.max(maxR, p.col + p.colSpan);
        minR = Math.min(minR, p.row);
        maxB = Math.max(maxB, p.row + p.rowSpan);
      }
      return { minC: minC, maxR: maxR, minR: minR, maxB: maxB };
    }
    var b = bbox();
    var dx = 0;
    if (b.minC < 0) dx = -b.minC;
    var maxR2 = b.maxR + dx;
    if (maxR2 > state.canvasCols) dx += state.canvasCols - maxR2;
    if (dx !== 0) {
      for (var i = 0; i < proposals.length; i++) proposals[i].col += dx;
    }
    b = bbox();
    var dy = 0;
    if (b.minR < 0) dy = -b.minR;
    var maxB2 = b.maxB + dy;
    if (maxB2 > state.canvasRows) dy += state.canvasRows - maxB2;
    if (dy !== 0) {
      for (var j = 0; j < proposals.length; j++) proposals[j].row += dy;
    }
  }

  function planDropGroup(groupItems, primaryItem, targetPrimary) {
    var targetPage = clampPageIndex(
      targetPrimary.pageIndex != null
        ? targetPrimary.pageIndex
        : primaryItem.pageIndex,
    );
    var primaryPage = clampPageIndex(primaryItem.pageIndex);
    var pageDelta = targetPage - primaryPage;
    var dCol = targetPrimary.col - primaryItem.col;
    var dRow = targetPrimary.row - primaryItem.row;

    var proposals = groupItems.map(function (it) {
      var cs = it.colSpan || 1;
      var rs = it.rowSpan || 1;
      var pi = clampPageIndex(clampPageIndex(it.pageIndex) + pageDelta);
      return {
        itemKey: itemKey(it),
        item: it,
        pageIndex: pi,
        col: it.col + dCol,
        row: it.row + dRow,
        colSpan: cs,
        rowSpan: rs,
      };
    });

    clampGroupProposals(proposals);

    var groupKeySet = Object.create(null);
    for (var gi = 0; gi < groupItems.length; gi++) {
      groupKeySet[itemKey(groupItems[gi])] = true;
    }

    // 한 페이지 단위 충돌 검사로 단순화 — 그룹이 여러 페이지에 걸칠 때는 각 페이지에서 따로 본다.
    var occupied = [];
    state.items.forEach(function (it) {
      if (it.removed) return;
      var k = itemKey(it);
      if (groupKeySet[k]) return;
      occupied.push({
        ref: it,
        pageIndex: clampPageIndex(it.pageIndex),
        col: it.col,
        row: it.row,
        colSpan: it.colSpan || 1,
        rowSpan: it.rowSpan || 1,
      });
    });

    var propRects = proposals.map(function (p) {
      return {
        pageIndex: p.pageIndex,
        col: p.col,
        row: p.row,
        colSpan: p.colSpan,
        rowSpan: p.rowSpan,
      };
    });

    var conflicts = occupied.filter(function (o) {
      for (var ri = 0; ri < propRects.length; ri++) {
        var pr = propRects[ri];
        if (pr.pageIndex !== o.pageIndex) continue;
        if (rectsOverlap(o, pr)) return true;
      }
      return false;
    });

    var plan = proposals.map(function (p) {
      return {
        itemKey: p.itemKey,
        pageIndex: p.pageIndex,
        col: p.col,
        row: p.row,
      };
    });

    if (!conflicts.length) {
      return { plan: plan, allValid: true };
    }

    var newOccupied = propRects.slice();
    occupied.forEach(function (o) {
      if (conflicts.indexOf(o) >= 0) return;
      newOccupied.push({
        pageIndex: o.pageIndex,
        col: o.col,
        row: o.row,
        colSpan: o.colSpan,
        rowSpan: o.rowSpan,
      });
    });

    var primaryKey = itemKey(primaryItem);
    var primProposal = null;
    for (var pi = 0; pi < proposals.length; pi++) {
      if (proposals[pi].itemKey === primaryKey) {
        primProposal = proposals[pi];
        break;
      }
    }
    var dragRect = primProposal
      ? {
          pageIndex: primProposal.pageIndex,
          col: primProposal.col,
          row: primProposal.row,
          colSpan: primProposal.colSpan,
          rowSpan: primProposal.rowSpan,
        }
      : {
          pageIndex: targetPage,
          col: targetPrimary.col,
          row: targetPrimary.row,
          colSpan: primaryItem.colSpan || 1,
          rowSpan: primaryItem.rowSpan || 1,
        };

    var allValid = true;
    conflicts.forEach(function (c) {
      var bias = [
        { dCol: dragRect.col + dragRect.colSpan - c.col, dRow: 0 },
        { dCol: 0, dRow: dragRect.row + dragRect.rowSpan - c.row },
        { dCol: -(c.col - dragRect.col) - c.colSpan, dRow: 0 },
        { dCol: 0, dRow: -(c.row - dragRect.row) - c.rowSpan },
        { dCol: 1, dRow: 0 },
        { dCol: -1, dRow: 0 },
        { dCol: 0, dRow: 1 },
        { dCol: 0, dRow: -1 },
      ];
      var pageOccupied = newOccupied.filter(function (no) {
        return no.pageIndex === c.pageIndex;
      });
      var slot = findFreeSlot(
        { colSpan: c.colSpan, rowSpan: c.rowSpan },
        { col: c.col, row: c.row },
        pageOccupied,
        bias,
      );
      if (slot) {
        plan.push({
          itemKey: c.ref.kind + ':' + c.ref.id,
          pageIndex: c.pageIndex,
          col: slot.col,
          row: slot.row,
        });
        newOccupied.push({
          pageIndex: c.pageIndex,
          col: slot.col,
          row: slot.row,
          colSpan: c.colSpan,
          rowSpan: c.rowSpan,
        });
      } else {
        allValid = false;
      }
    });

    return { plan: plan, allValid: allValid };
  }

  /**
   * plan 결과를 화면에 미리보기 적용 (드래그 중에만).
   * 본인은 인디케이터 표시만 따로 하고, 다른 아이템은 transform 으로 슬쩍 이동시킨다.
   */
  // plan 을 키 → 항목 맵으로 바꿔 O(1) 조회
  function _planToMap(plan) {
    var m = Object.create(null);
    for (var i = 0; i < plan.length; i++) m[plan[i].itemKey] = plan[i];
    return m;
  }

  function applyDropPreview(plan, dragKey) {
    var planMap = _planToMap(plan);
    state.items.forEach(function (it) {
      var key = it.kind + ':' + it.id;
      if (key === dragKey) return;
      if (!it._wrap) return;
      var p = planMap[key] || null;
      var col = p ? p.col : it.col;
      var row = p ? p.row : it.row;
      var pi = p && p.pageIndex != null
        ? clampPageIndex(p.pageIndex)
        : clampPageIndex(it.pageIndex);
      var x = colToPx(col);
      var y = rowToPx(row, pi);
      // 위치가 바뀌지 않았으면 style 갱신을 생략한다
      if (it._dragPrevX === x && it._dragPrevY === y) return;
      it._dragPrevX = x;
      it._dragPrevY = y;
      it._wrap.style.setProperty(
        '--pos',
        'translate3d(' + x + 'px, ' + y + 'px, 0)',
      );
    });
  }

  /** 드래그 종료 시 캐시 초기화 */
  function _clearDropPreviewCache() {
    state.items.forEach(function (it) {
      it._dragPrevX = undefined;
      it._dragPrevY = undefined;
    });
  }

  // ---------- 드롭 인디케이터 (들어갈 격자 하이라이트) ----------

  function ensureDropIndicator(canvas) {
    var ind = canvas.querySelector('[data-drop-indicator]');
    if (ind) return ind;
    ind = el('div', {
      class: 'drop-indicator',
      dataset: { dropIndicator: '1' },
    });
    canvas.appendChild(ind);
    return ind;
  }

  function showDropIndicator(canvas, item, col, row, invalid, pageIndex) {
    var ind = ensureDropIndicator(canvas);
    ind.style.width = item.colSpan * state.gridCellW + 'px';
    ind.style.height = item.rowSpan * state.gridCellH + 'px';
    var pi = clampPageIndex(pageIndex != null ? pageIndex : item.pageIndex);
    ind.style.transform =
      'translate3d(' + colToPx(col) + 'px, ' + rowToPx(row, pi) + 'px, 0)';
    ind.classList.toggle('drop-indicator--invalid', !!invalid);
    ind.classList.add('drop-indicator--show');
  }

  function hideDropIndicator(canvas) {
    var ind = canvas && canvas.querySelector('[data-drop-indicator]');
    if (ind) ind.classList.remove('drop-indicator--show');
  }

  /** 캔버스 밖 드롭 = 삭제 안내용 전역 붉은 프린지 (캔버스 구멍 clip-path) */
  var dragDeleteShadeEl = null;
  var dragDeleteShadeKey = '';
  var dragDeleteShadeHideTimer = null;

  function hideDragDeleteShade() {
    dragDeleteShadeKey = '';
    if (!dragDeleteShadeEl) return;
    dragDeleteShadeEl.classList.remove('desktop-drag-delete-shade--show');
    if (dragDeleteShadeHideTimer) clearTimeout(dragDeleteShadeHideTimer);
    dragDeleteShadeHideTimer = setTimeout(function () {
      dragDeleteShadeHideTimer = null;
      if (
        dragDeleteShadeEl &&
        !dragDeleteShadeEl.classList.contains('desktop-drag-delete-shade--show')
      ) {
        dragDeleteShadeEl.hidden = true;
      }
    }, 160);
  }

  function ensureDragDeleteShade() {
    if (dragDeleteShadeEl) return dragDeleteShadeEl;
    dragDeleteShadeEl = el('div', {
      class: 'desktop-drag-delete-shade',
      hidden: true,
      'aria-hidden': 'true',
    });
    document.body.appendChild(dragDeleteShadeEl);
    return dragDeleteShadeEl;
  }

  function updateDragDeleteShade(show, canvasRect) {
    if (!show) {
      hideDragDeleteShade();
      return;
    }
    if (!canvasRect) return;
    var node = ensureDragDeleteShade();
    if (dragDeleteShadeHideTimer) {
      clearTimeout(dragDeleteShadeHideTimer);
      dragDeleteShadeHideTimer = null;
    }
    var vw = window.innerWidth || 1;
    var vh = window.innerHeight || 1;
    var bodyH = pageBodyHeightPx();
    var leftPx = canvasRect.left + state.canvasPadX;
    var rightPx = canvasRect.right - state.canvasPadX;
    var safeRects = [];

    for (var i = 0; i < state.pageCount; i++) {
      var topPx = canvasRect.top + pageBodyStartY(i);
      var bottomPx = canvasRect.top + pageBodyStartY(i) + bodyH;
      var safe = {
        left: Math.max(0, Math.min(vw, leftPx)),
        right: Math.max(0, Math.min(vw, rightPx)),
        top: Math.max(0, Math.min(vh, topPx)),
        bottom: Math.max(0, Math.min(vh, bottomPx)),
      };
      if (safe.right > safe.left && safe.bottom > safe.top) {
        safeRects.push(safe);
      }
    }

    var rects = [];

    function addRect(left, top, right, bottom) {
      left = Math.max(0, Math.min(vw, left));
      right = Math.max(0, Math.min(vw, right));
      top = Math.max(0, Math.min(vh, top));
      bottom = Math.max(0, Math.min(vh, bottom));
      if (right <= left || bottom <= top) return;
      rects.push({
        left: left,
        top: top,
        width: right - left,
        height: bottom - top,
      });
    }

    safeRects.sort(function (a, b) {
      return a.top - b.top;
    });

    var cursorY = 0;
    for (var j = 0; j < safeRects.length; j++) {
      var r = safeRects[j];
      addRect(0, cursorY, vw, r.top);
      addRect(0, r.top, r.left, r.bottom);
      addRect(r.right, r.top, vw, r.bottom);
      cursorY = Math.max(cursorY, r.bottom);
    }
    addRect(0, cursorY, vw, vh);

    var key = rects.map(function (r) {
      return [r.left, r.top, r.width, r.height].map(Math.round).join(':');
    }).join('|');

    if (key !== dragDeleteShadeKey) {
      dragDeleteShadeKey = key;
      while (node.children.length < rects.length) {
        node.appendChild(el('div', { class: 'desktop-drag-delete-zone' }));
      }
      while (node.children.length > rects.length) {
        node.removeChild(node.lastChild);
      }
      for (var k = 0; k < rects.length; k++) {
        var child = node.children[k];
        var rr = rects[k];
        child.style.left = rr.left + 'px';
        child.style.top = rr.top + 'px';
        child.style.width = rr.width + 'px';
        child.style.height = rr.height + 'px';
      }
    }
    node.hidden = false;
    requestAnimationFrame(function () {
      node.classList.add('desktop-drag-delete-shade--show');
    });
  }

  function onPointerDown(e) {
    // 좌클릭/주 포인터만 허용
    if (e.button != null && e.button !== 0) return;

    var wrap = e.currentTarget;
    var canvas = $('[data-canvas]');
    if (!wrap || !canvas) return;

    var item = state.items.find(function (it) {
      return it._wrap === wrap;
    });
    if (!item || item.removed) return;

    // 캔버스의 마퀴 핸들러로 버블링되지 않도록.
    e.stopPropagation();

    if (!state.editMode) {
      // 평상 모드: LONG_PRESS_ENTER_EDIT_MS 동안 길게 누르면 편집 모드로 진입 + 해당 아이템 선택.
      startLongPress(e, wrap, item);
      return;
    }

    e.preventDefault();
    var handleEl = e.target.closest('.desktop-item__resize-handle');
    if (handleEl && item.kind === 'widget') {
      var edge = handleEl.dataset && handleEl.dataset.resizeEdge;
      if (edge === 'n' || edge === 'e' || edge === 's' || edge === 'w') {
        startWidgetResize(e, wrap, item, edge);
        return;
      }
    }
    startItemDrag(e, wrap, item, canvas);
  }

  // ---------- 평상 모드 long press → 편집 모드 진입 + 선택 ----------

  var LONG_PRESS_ENTER_EDIT_MS = 500;

  function startLongPress(e, wrap, item) {
    cancelLongPress();
    state.pressCtx = {
      pointerId: e.pointerId,
      wrap: wrap,
      item: item,
      startX: e.clientX,
      startY: e.clientY,
      lifted: false,
      origEvent: { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, button: 0 },
      timer: setTimeout(function () {
        onLongPressFired();
      }, LONG_PRESS_ENTER_EDIT_MS),
    };
    document.addEventListener('pointermove', onLongPressMove);
    document.addEventListener('pointerup', onLongPressEnd, { once: true });
    document.addEventListener('pointercancel', onLongPressEnd, { once: true });
  }

  function onLongPressMove(e) {
    var ctx = state.pressCtx;
    if (!ctx || ctx.lifted) return;
    var dx = e.clientX - ctx.startX;
    var dy = e.clientY - ctx.startY;
    if (Math.hypot(dx, dy) > 6) {
      // 움직임 감지 → long press 캔슬 (일반 스크롤/클릭 의도)
      cancelLongPress();
    }
  }

  function onLongPressEnd() {
    cancelLongPress();
  }

  function cancelLongPress() {
    if (!state.pressCtx) return;
    if (state.pressCtx.timer) clearTimeout(state.pressCtx.timer);
    document.removeEventListener('pointermove', onLongPressMove);
    state.pressCtx = null;
  }

  function onLongPressFired() {
    var ctx = state.pressCtx;
    if (!ctx) return;
    ctx.lifted = true;
    if (ctx.timer) {
      clearTimeout(ctx.timer);
      ctx.timer = null;
    }
    document.removeEventListener('pointermove', onLongPressMove);
    document.removeEventListener('pointerup', onLongPressEnd);
    document.removeEventListener('pointercancel', onLongPressEnd);
    // 진동(가능하면)
    if (navigator.vibrate) {
      try { navigator.vibrate(15); } catch (_e) {}
    }
    // 편집 모드 진입 + 해당 아이템 선택
    startEdit();
    selectItem(ctx.item, false);
    // 같은 포인터 세션을 그대로 드래그로 승격 (사용자가 손을 떼지 않았다면 이어서 이동 가능)
    var canvas = $('[data-canvas]');
    if (canvas) {
      startItemDrag(ctx.origEvent, ctx.wrap, ctx.item, canvas);
      if (dragCtx) dragCtx.justLongPressed = true;
    }
    state.pressCtx = null;
  }

  // ---------- 아이템 드래그 시작 ----------

  function startItemDrag(e, wrap, item, canvas) {
    var canvasRect = canvas.getBoundingClientRect();
    var wrapRect = wrap.getBoundingClientRect();

    var groupItems;
    if (selectionSize() > 1 && isSelected(item)) {
      groupItems = state.items.filter(function (it) {
        return !it.removed && isSelected(it);
      });
      if (!groupItems.length) groupItems = [item];
    } else {
      groupItems = [item];
    }

    dragCtx = {
      item: item,
      wrap: wrap,
      canvas: canvas,
      canvasRect: canvasRect,
      groupItems: groupItems,
      offsetX: e.clientX - wrapRect.left,
      offsetY: e.clientY - wrapRect.top,
      itemW: wrapRect.width,
      itemH: wrapRect.height,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      pointerId: e.pointerId,
      startGridCol: item.col,
      startGridRow: item.row,
      startGridPage: clampPageIndex(item.pageIndex),
      lastPlan: null,
      lastTarget: {
        pageIndex: clampPageIndex(item.pageIndex),
        col: item.col,
        row: item.row,
      },
      lastValid: true,
      outside: false,
    };

    try {
      wrap.setPointerCapture(e.pointerId);
    } catch (_e) {
      /* ignore */
    }

    wrap.classList.add('desktop-item--dragging');
    for (var gi = 0; gi < groupItems.length; gi++) {
      var gw = groupItems[gi]._wrap;
      if (gw && gw !== wrap) gw.classList.add('desktop-item--dragging');
    }
    hideDragDeleteShade();
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp, { once: true });
    document.addEventListener('pointercancel', onPointerUp, { once: true });
    lockDesktopDragScroll();
  }

  function onPointerMove(e) {
    if (!dragCtx) return;
    e.preventDefault();

    dragCtx.canvasRect = dragCtx.canvas.getBoundingClientRect();

    if (!dragCtx.moved) {
      var dx0 = e.clientX - dragCtx.startX;
      var dy0 = e.clientY - dragCtx.startY;
      if (Math.hypot(dx0, dy0) < 4) {
        return; // 작은 떨림은 무시 → 클릭으로 처리
      }
      dragCtx.moved = true;
    }

    var cx = e.clientX - dragCtx.canvasRect.left - dragCtx.offsetX;
    var cy = e.clientY - dragCtx.canvasRect.top - dragCtx.offsetY;

    // 포인터가 모든 페이지 박스의 합집합 밖이면 "삭제 후보".
    var pX = e.clientX;
    var pY = e.clientY;
    var rect = dragCtx.canvasRect;
    var outside = !pointerInsideAnyPage(pX, pY, rect);
    if (outside !== dragCtx.outside) {
      dragCtx.outside = outside;
      dragCtx.wrap.classList.toggle('desktop-item--dragging-out', outside);
      if (outside) hideDropIndicator(dragCtx.canvas);
    }
    updateDragDeleteShade(outside, dragCtx.canvasRect);

    if (outside) {
      dragCtx.wrap.style.setProperty(
        '--pos',
        'translate3d(' + cx + 'px, ' + cy + 'px, 0)',
      );
      for (var oi = 0; oi < dragCtx.groupItems.length; oi++) {
        var git = dragCtx.groupItems[oi];
        if (git !== dragCtx.item && !git.removed) applyItemPosition(git);
      }
      return;
    }

    var ccx = Math.max(0, Math.min(rect.width, cx));
    var ccy = Math.max(0, Math.min(rect.height, cy));
    dragCtx.wrap.style.setProperty(
      '--pos',
      'translate3d(' + ccx + 'px, ' + ccy + 'px, 0)',
    );

    // 격자 스냅 후보 (드롭 인디케이터가 가리키는 위치) — 페이지 인덱스 포함
    var target = dragTargetFromCanvasPoint(ccx, ccy, dragCtx.item);
    var needReplan =
      !dragCtx.lastPlan ||
      target.col !== dragCtx.lastTarget.col ||
      target.row !== dragCtx.lastTarget.row ||
      target.pageIndex !== dragCtx.lastTarget.pageIndex;
    var planned;
    if (needReplan) {
      planned =
        dragCtx.groupItems.length > 1
          ? planDropGroup(dragCtx.groupItems, dragCtx.item, target)
          : planDrop(dragCtx.item, target);
      dragCtx.lastPlan = planned.plan;
      dragCtx.lastTarget = target;
      dragCtx.lastValid = planned.allValid;
      applyDropPreview(planned.plan, itemKey(dragCtx.item));
    } else {
      planned = { plan: dragCtx.lastPlan, allValid: dragCtx.lastValid };
    }
    var indCol = target.col;
    var indRow = target.row;
    var indPage = target.pageIndex;
    if (
      dragCtx.groupItems.length > 1 &&
      planned.allValid &&
      planned.plan
    ) {
      var pk = itemKey(dragCtx.item);
      for (var ij = 0; ij < planned.plan.length; ij++) {
        if (planned.plan[ij].itemKey === pk) {
          indCol = planned.plan[ij].col;
          indRow = planned.plan[ij].row;
          if (planned.plan[ij].pageIndex != null) {
            indPage = planned.plan[ij].pageIndex;
          }
          break;
        }
      }
    }
    showDropIndicator(
      dragCtx.canvas,
      dragCtx.item,
      indCol,
      indRow,
      !planned.allValid,
      indPage,
    );
  }

  /**
   * 캔버스 바깥/페이지 사이 갭/페이지 헤더 영역 등 "배치 불가" 영역을 모두
   * 삭제 후보로 간주한다 — 어떤 페이지 본문 박스의 안쪽에 들어와야만 false.
   */
  function dragTargetFromCanvasPoint(canvasX, canvasY, item) {
    var snapCol = pxToCol(canvasX);
    var pageRow = pxToPageRow(canvasY);
    snapCol = Math.max(
      0,
      Math.min(snapCol, Math.max(0, state.canvasCols - item.colSpan)),
    );
    var snapRow = Math.max(
      0,
      Math.min(pageRow.row, Math.max(0, state.pageRowsBase - item.rowSpan)),
    );
    return {
      pageIndex: pageRow.pageIndex,
      col: snapCol,
      row: snapRow,
    };
  }

  function dragTargetFromPointerEvent(e) {
    if (!dragCtx || !e) return null;
    dragCtx.canvasRect = dragCtx.canvas.getBoundingClientRect();
    var cx = e.clientX - dragCtx.canvasRect.left - dragCtx.offsetX;
    var cy = e.clientY - dragCtx.canvasRect.top - dragCtx.offsetY;
    var rect = dragCtx.canvasRect;
    var ccx = Math.max(0, Math.min(rect.width, cx));
    var ccy = Math.max(0, Math.min(rect.height, cy));
    return dragTargetFromCanvasPoint(ccx, ccy, dragCtx.item);
  }

  function pointerInsideAnyPage(clientX, clientY, canvasRect) {
    var localX = clientX - canvasRect.left;
    var localY = clientY - canvasRect.top;
    if (localX < state.canvasPadX) return false;
    if (localX > canvasRect.width - state.canvasPadX) return false;
    var bodyH = pageBodyHeightPx();
    // 헤더 영역도 페이지 안쪽으로 본다 — 페이지 간 이동 시 의도치 않은 삭제 트리거 방지.
    for (var i = 0; i < state.pageCount; i++) {
      var top = pageBodyStartY(i);
      var bottom = pageBodyStartY(i) + bodyH;
      if (localY >= top && localY <= bottom) return true;
    }
    return false;
  }

  /**
   * 평상 모드 롱프레스로 편집에 들어온 뒤, 같은 제스처의 pointerup 시:
   * 롱프레스했던 아이템이 여전히 같은 격자 칸에 있으면 편집 유지,
   * 칸이 바뀌었거나 삭제된 경우에는 즉시 저장하고 편집 종료.
   */
  function maybeSaveEditAfterLongPressGesture(
    justLongPressed,
    pressedKey,
    startGridCol,
    startGridRow,
  ) {
    if (!justLongPressed || !state.editMode) return;
    var still = findItemByKey(pressedKey);
    var sameGrid =
      still &&
      !still.removed &&
      still.col === startGridCol &&
      still.row === startGridRow;
    if (!sameGrid) saveEdit();
  }

  function onPointerUp(_e) {
    if (!dragCtx) return;

    var justLP = !!dragCtx.justLongPressed;
    var startGC = dragCtx.startGridCol;
    var startGR = dragCtx.startGridRow;
    var pressedKey = itemKey(dragCtx.item);

    document.removeEventListener('pointermove', onPointerMove);

    try {
      try {
        dragCtx.wrap.releasePointerCapture(dragCtx.pointerId);
      } catch (_e2) {
        /* ignore */
      }
      hideDragDeleteShade();
      for (var ri = 0; ri < dragCtx.groupItems.length; ri++) {
        var rw = dragCtx.groupItems[ri]._wrap;
        if (!rw) continue;
        rw.classList.remove('desktop-item--dragging');
        rw.classList.remove('desktop-item--dragging-out');
      }
      hideDropIndicator(dragCtx.canvas);

      var item = dragCtx.item;

      if (!dragCtx.moved) {
        // ─ 클릭 (이동 없음): 편집 모드에서 선택 토글.
        // 단, 방금 long press 로 이미 선택된 세션이면 토글 X (선택 그대로 유지).
        if (!dragCtx.justLongPressed) {
          var additive = (_e && (_e.shiftKey || _e.metaKey || _e.ctrlKey)) === true;
          toggleSelection(item, additive);
        }
        applyItemPosition(item);
        maybeSaveEditAfterLongPressGesture(justLP, pressedKey, startGC, startGR);
        _clearDropPreviewCache();
        dragCtx = null;
        return;
      }

      if (dragCtx.outside) {
        // ─ 캔버스 밖에서 손을 뗌 → 삭제 (다중 선택 시 전부)
        var toDel = dragCtx.groupItems.filter(function (it) {
          return !it.removed;
        });
        deleteItems(toDel);
        state.items.forEach(function (it) {
          if (!it.removed) applyItemPosition(it);
        });
        maybeSaveEditAfterLongPressGesture(justLP, pressedKey, startGC, startGR);
        _clearDropPreviewCache();
        dragCtx = null;
        return;
      }

      // ─ 캔버스 안 정상 드롭: plan 적용 + undo 기록
      var finalTarget = dragTargetFromPointerEvent(_e);
      var target = finalTarget || dragCtx.lastTarget;
      layoutDebug('drop:pointerup-target', {
        item: layoutDebugItem(item),
        start: dragCtx.startGrid,
        lastTarget: dragCtx.lastTarget,
        finalTarget: finalTarget,
        chosenTarget: target,
        outside: dragCtx.outside,
      });
      if (
        finalTarget &&
        (!dragCtx.lastTarget ||
          finalTarget.col !== dragCtx.lastTarget.col ||
          finalTarget.row !== dragCtx.lastTarget.row ||
          finalTarget.pageIndex !== dragCtx.lastTarget.pageIndex)
      ) {
        var finalPlanned =
          dragCtx.groupItems.length > 1
            ? planDropGroup(dragCtx.groupItems, item, finalTarget)
            : planDrop(item, finalTarget);
        dragCtx.lastPlan = finalPlanned.plan;
        dragCtx.lastTarget = finalTarget;
        dragCtx.lastValid = finalPlanned.allValid;
      }
      var planned =
        dragCtx.lastPlan && dragCtx.lastValid
          ? { plan: dragCtx.lastPlan, allValid: true }
          : dragCtx.groupItems.length > 1
            ? planDropGroup(dragCtx.groupItems, item, target)
            : planDrop(item, target);
      layoutDebug('drop:planned', {
        allValid: planned.allValid,
        plan: planned.plan,
        group: layoutDebugItems(dragCtx.groupItems),
      });

      if (planned.allValid) {
        var byKey = {};
        planned.plan.forEach(function (p) {
          byKey[p.itemKey] = p;
        });
        var changes = [];
        state.items.forEach(function (it) {
          var p = byKey[itemKey(it)];
          if (p) {
            var fromSnap = snapMoveGeom(it);
            var newPage = p.pageIndex != null
              ? clampPageIndex(p.pageIndex)
              : clampPageIndex(it.pageIndex);
            if (
              it.col !== p.col ||
              it.row !== p.row ||
              clampPageIndex(it.pageIndex) !== newPage ||
              !it.fixed
            ) {
              changes.push({
                key: itemKey(it),
                from: fromSnap,
                to: {
                  pageIndex: newPage,
                  col: p.col,
                  row: p.row,
                  fixed: true,
                  colSpan: fromSnap.colSpan,
                  rowSpan: fromSnap.rowSpan,
                },
              });
            }
            it.col = p.col;
            it.row = p.row;
            it.pageIndex = newPage;
            it.fixed = true;
          }
          syncWrapSize(it);
          applyItemPosition(it, !!p);
        });
        if (changes.length) pushAction({ type: 'move', changes: changes });
        layoutDebug('drop:applied', {
          changes: changes,
          items: layoutDebugItems(state.items),
        });
      } else {
        state.items.forEach(function (it) {
          if (!it.removed) applyItemPosition(it);
        });
      }

      maybeSaveEditAfterLongPressGesture(justLP, pressedKey, startGC, startGR);
      _clearDropPreviewCache();
      dragCtx = null;
    } finally {
      unlockDesktopDragScroll();
    }
  }

  // ---------- 힌트(토스트) ----------

  var hintEl = null;
  var hintTimer = null;
  function ensureHint() {
    if (hintEl) return hintEl;
    hintEl = el('div', { class: 'edit-hint', dataset: { editHint: '1' } });
    document.body.appendChild(hintEl);
    return hintEl;
  }

  /**
   * 토스트를 띄운다. 호출 시점부터 일정 시간 후 자동으로 사라진다.
   * 호출자가 별도 setTimeout(hideHint) 를 빼먹어도 토스트가 영원히 남는 일이 없도록 안전망.
   */
  function showHint(text, isError, duration) {
    var node = ensureHint();
    node.textContent = text;
    node.classList.toggle('toast--error', !!isError);
    requestAnimationFrame(function () {
      node.classList.add('edit-hint--show');
    });
    if (hintTimer) clearTimeout(hintTimer);
    var timeout = Number.isFinite(duration)
      ? duration
      : isError
        ? 4000
        : 2800;
    hintTimer = setTimeout(hideHint, timeout);
  }

  function hideHint() {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    if (!hintEl) return;
    hintEl.classList.remove('edit-hint--show');
  }

  // ---------- 노드 빌더 ----------

  function buildAppNode(app) {
    var iconNode;
    var resolvedIcon =
      window.appIconPack && typeof window.appIconPack.resolveAppIcon === 'function'
        ? window.appIconPack.resolveAppIcon(app)
        : app.iconUrl || '';
    if (resolvedIcon) {
      var imgEl = el('img', {
        alt: '',
        loading: 'lazy',
        referrerpolicy: 'no-referrer',
      });
      function onIconErr(e) {
        var parent = e.currentTarget.parentNode;
        parent.textContent = (app.name || '?').slice(0, 1);
      }
      // data:URL 은 즉시 src 로, 그 외는 SWR 캐시/프록시 경로.
      if (resolvedIcon.indexOf('data:') === 0) {
        imgEl.src = resolvedIcon;
        imgEl.addEventListener('error', onIconErr);
      } else if (window.iconSwr && typeof window.iconSwr.attach === 'function') {
        window.iconSwr.attach(imgEl, resolvedIcon, { onerror: onIconErr });
      } else {
        imgEl.src = resolvedIcon;
        imgEl.addEventListener('error', onIconErr);
      }
      iconNode = el('div', { class: 'app-card__icon' }, [imgEl]);
    } else {
      iconNode = el(
        'div',
        { class: 'app-card__icon' },
        (app.name || '?').slice(0, 1),
      );
    }

    return el(
      'a',
      {
        class: 'app-card',
        href: app.url || '#',
        target: '_blank',
        rel: 'noopener noreferrer',
        title: app.name,
        draggable: 'false',
        ondragstart: function (e) {
          // 네이티브 link drag 차단 (편집 드래그와 충돌 방지)
          e.preventDefault();
        },
        onclick: function (e) {
          if (state.editMode) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          var rawUrl = String(app.url || '').trim();
          var gasIframe =
            window.utils &&
            typeof window.utils.isGasHtmlServiceIframe === 'function' &&
            window.utils.isGasHtmlServiceIframe();
          if (gasIframe && /^https?:\/\//i.test(rawUrl)) {
            e.preventDefault();
            e.stopPropagation();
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
                }
              },
              function () {},
            );
          }
          if (gasIframe && /^https?:\/\//i.test(rawUrl)) {
            window.open(rawUrl, '_blank', 'noopener,noreferrer');
          }
        },
      },
      [iconNode, el('div', { class: 'app-card__name' }, app.name || app.id)],
    );
  }

  function buildWidgetNode(spec, data, renderer, bootstrapData) {
    var card = el('div', {
      class: 'widget-card widget-card--' + spec.id,
      draggable: 'false',
    });

    function doRender(renderData) {
      if (renderer && typeof renderer.render === 'function') {
        try {
          renderer.render(card, renderData || {}, {
            spec: spec,
            bootstrap: bootstrapData || {},
          });
        } catch (e) {
          console.error('[widget:' + spec.id + '] render error', e);
          card.innerHTML = '';
          card.appendChild(
            el(
              'div',
              { class: 'widget-card__placeholder' },
              '위젯을 표시할 수 없어요',
            ),
          );
        }
      } else {
        card.appendChild(
          el(
            'div',
            { class: 'widget-card__placeholder' },
            '위젯 렌더러가 등록되지 않았어요',
          ),
        );
      }
    }

    // bootstrap에 meal 데이터가 없으면(NEIS 분리) mealSwr 캐시 활용
    if (data === null && spec.id === 'meal') {
      // 캐시가 이미 있으면 즉시 렌더
      var cachedMeal = window.mealSwr && window.mealSwr.get();
      if (cachedMeal) {
        doRender(cachedMeal);
      } else {
        card.appendChild(
          el('div', { class: 'widget-card__placeholder' }, '급식 정보 불러오는 중…'),
        );
        if (window.mealSwr) {
          // subscribe: 초기 emit(data=null, loading=false) 은 건너뛰고
          // 로딩 완료 시점에만 렌더링한다.
          var unsubMeal = window.mealSwr.subscribe(function (state) {
            // 아직 fetch 결과가 없으면(= 최초 동기 emit 또는 loading 중) 대기
            if (state.loading || (!state.data && !state.error)) return;
            if (unsubMeal) {
              unsubMeal();
              unsubMeal = null;
            }
            card.innerHTML = '';
            doRender(
              state.data || { fetchError: '급식 정보를 불러오지 못했어요.' },
            );
          });
          // 캐시 miss 이므로 fetch 시작 (이미 진행 중이면 inFlight 재사용)
          window.mealSwr.revalidate();
        } else {
          // mealSwr 미초기화 시 fallback
          window.api.getMealWeekData().then(
            function (fresh) {
              card.innerHTML = '';
              doRender(fresh);
            },
            function () {
              card.innerHTML = '';
              doRender({ fetchError: '급식 정보를 불러오지 못했어요.' });
            },
          );
        }
      }
    } else {
      doRender(data);
    }

    return card;
  }

  if (window.appRouter && typeof window.appRouter.register === 'function') {
    window.appRouter.register('index', init);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
