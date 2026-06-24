/* global window */
(function (global) {
  'use strict';

  /** 배경 프리셋: 앱은 아이콘(img) 뒤 영역, 위젯은 카드에 적용. 반투명 그라데이션 + custom 시 HEX 기반 */
  var BG_PRESETS = [
    { id: 'clear', label: '기본', css: 'transparent' },
    {
      id: 'dusk',
      label: '더스크',
      css:
        'linear-gradient(145deg, rgba(99,102,241,.24) 0%, rgba(168,85,247,.16) 55%, rgba(236,72,153,.12) 100%)',
    },
    {
      id: 'aurora',
      label: '오로라',
      css:
        'linear-gradient(135deg, rgba(56,189,248,.22) 0%, rgba(129,140,248,.22) 45%, rgba(192,132,252,.16) 100%)',
    },
    {
      id: 'sunset',
      label: '선셋',
      css:
        'linear-gradient(135deg, rgba(251,113,133,.24) 0%, rgba(251,191,36,.16) 50%, rgba(244,114,182,.14) 100%)',
    },
    {
      id: 'mint',
      label: '민트',
      css:
        'linear-gradient(140deg, rgba(52,211,153,.2) 0%, rgba(45,212,191,.15) 45%, rgba(56,189,248,.12) 100%)',
    },
    {
      id: 'ocean',
      label: '오션',
      css:
        'linear-gradient(145deg, rgba(14,165,233,.22) 0%, rgba(79,70,229,.18) 100%)',
    },
    {
      id: 'ember',
      label: '앰버',
      css:
        'linear-gradient(145deg, rgba(251,146,60,.22) 0%, rgba(239,68,68,.15) 65%, rgba(234,179,8,.12) 100%)',
    },
    {
      id: 'mono',
      label: '모노',
      css:
        'linear-gradient(145deg, rgba(255,255,255,.12) 0%, rgba(148,163,184,.1) 100%)',
    },
  ];

  /** 앱 이름 색 — 단색만 */
  var NAME_COLOR_PRESETS = [
    { id: 'theme', label: '테마', mode: 'theme' },
    { id: 'snow', label: '스노우', css: '#e2e8f0' },
    { id: 'amber', label: '앰버', css: '#fbbf24' },
    { id: 'violet', label: '바이올렛', css: '#a78bfa' },
    { id: 'rose', label: '로즈', css: '#fb7185' },
    { id: 'cyan', label: '시안', css: '#22d3ee' },
    { id: 'emerald', label: '에메랄드', css: '#34d399' },
    { id: 'slate', label: '슬레이트', css: '#94a3b8' },
  ];

  var WEIGHTS = [400, 500, 600, 700];

  var DEFAULT_HEX_APP_BG = '#6366f1';
  var DEFAULT_HEX_WIDGET_BG = '#0ea5e9';
  var DEFAULT_HEX_NAME = '#e2e8f0';
  var DEFAULT_HEX_WIDGET_TEXT = '#e2e8f0';

  /** 위젯 타일 배경만 알파 강화 (1.2~1.5 권장 구간의 중간값) */
  var WIDGET_TILE_BG_ALPHA_MULT = 1.35;

  /**
   * linear-gradient 등 문자열 속 rgba(..., α) 알파만 배수 적용 (상한 1).
   * 위젯 카드 배경 가시성 보강용.
   */
  function scaleCssRgbaAlphas(css, mult) {
    if (!css || css === 'transparent' || typeof css !== 'string') return css;
    return css.replace(
      /rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)/gi,
      function (_m, r, g, b, aStr) {
        var na = Math.min(1, parseFloat(aStr) * mult);
        var frac = na % 1;
        var rounded =
          frac === 0 ? String(na) : String(Math.round(na * 1000) / 1000);
        return 'rgba(' + r + ',' + g + ',' + b + ',' + rounded + ')';
      },
    );
  }

  function widgetTileBgCss(cssOrHexGradient) {
    return scaleCssRgbaAlphas(cssOrHexGradient, WIDGET_TILE_BG_ALPHA_MULT);
  }

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function normalizeHex6(v, fallback) {
    var fb = fallback || '#6366f1';
    if (!v || typeof v !== 'string') return fb;
    var s = v.trim();
    if (/^#[0-9A-Fa-f]{6}$/.test(s)) return s.toLowerCase();
    if (/^#[0-9A-Fa-f]{3}$/.test(s)) {
      return (
        '#' +
        s[1] +
        s[1] +
        s[2] +
        s[2] +
        s[3] +
        s[3]
      ).toLowerCase();
    }
    return fb;
  }

  function hexToRgb(hex) {
    var h = normalizeHex6(hex, '#000000');
    var n = parseInt(h.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  /** 커스텀 배경: 선택 색을 살짝 투명하게 얹은 그라데이션 */
  function tileBgFromHex(hex) {
    var rgb = hexToRgb(hex);
    return (
      'linear-gradient(145deg, rgba(' +
      rgb.r +
      ',' +
      rgb.g +
      ',' +
      rgb.b +
      ',.30) 0%, rgba(' +
      rgb.r +
      ',' +
      rgb.g +
      ',' +
      rgb.b +
      ',.14) 100%)'
    );
  }

  function setWidgetTextVars(rootEl, fillCss) {
    rootEl.style.setProperty('--desktop-widget-text-fill', fillCss);
    rootEl.style.setProperty(
      '--desktop-widget-text-muted',
      'color-mix(in srgb, ' + fillCss + ' 74%, transparent)',
    );
    rootEl.style.setProperty(
      '--desktop-widget-text-dim',
      'color-mix(in srgb, ' + fillCss + ' 52%, transparent)',
    );
  }

  function clearWidgetTextVars(rootEl) {
    rootEl.style.removeProperty('--desktop-widget-text-fill');
    rootEl.style.removeProperty('--desktop-widget-text-muted');
    rootEl.style.removeProperty('--desktop-widget-text-dim');
  }

  function defaultChrome() {
    return {
      appBg: 'clear',
      appBgCustom: DEFAULT_HEX_APP_BG,
      widgetBg: 'clear',
      widgetBgCustom: DEFAULT_HEX_WIDGET_BG,
      appNameWeight: 600,
      appNameColor: 'theme',
      appNameColorCustom: DEFAULT_HEX_NAME,
      widgetTextColor: 'theme',
      widgetTextColorCustom: DEFAULT_HEX_WIDGET_TEXT,
    };
  }

  /**
   * 사용자 객체의 desktopChrome 과 CSS 변수 적용 대상(root)을 받아 스타일 반영.
   */
  function applyToRoot(user, rootEl) {
    rootEl = rootEl || document.documentElement;
    var raw = user && user.desktopChrome;
    var dc =
      raw && typeof raw === 'object'
        ? Object.assign(defaultChrome(), raw)
        : defaultChrome();

    rootEl.style.removeProperty('--desktop-app-tile-bg');
    if (dc.appBg === 'custom') {
      rootEl.style.setProperty(
        '--desktop-app-icon-bg',
        tileBgFromHex(dc.appBgCustom),
      );
    } else {
      var appPreset = byId(BG_PRESETS, dc.appBg) || BG_PRESETS[0];
      if (appPreset.id === 'clear') {
        rootEl.style.removeProperty('--desktop-app-icon-bg');
      } else {
        rootEl.style.setProperty(
          '--desktop-app-icon-bg',
          appPreset.css || 'transparent',
        );
      }
    }

    var widgetBgCss;
    if (dc.widgetBg === 'custom') {
      widgetBgCss = widgetTileBgCss(tileBgFromHex(dc.widgetBgCustom));
    } else {
      var widgetPreset = byId(BG_PRESETS, dc.widgetBg) || BG_PRESETS[0];
      widgetBgCss = widgetTileBgCss(widgetPreset.css || 'transparent');
    }

    var w = Number(dc.appNameWeight);
    if (WEIGHTS.indexOf(w) < 0) w = 600;

    rootEl.style.setProperty('--desktop-widget-tile-bg', widgetBgCss);
    rootEl.style.setProperty('--desktop-app-name-weight', String(w));

    clearWidgetTextVars(rootEl);
    if (dc.widgetTextColor === 'custom') {
      setWidgetTextVars(
        rootEl,
        normalizeHex6(dc.widgetTextColorCustom, DEFAULT_HEX_WIDGET_TEXT),
      );
    } else {
      var widgetTextPreset =
        byId(NAME_COLOR_PRESETS, dc.widgetTextColor) || NAME_COLOR_PRESETS[0];
      if (widgetTextPreset.mode !== 'theme') {
        setWidgetTextVars(
          rootEl,
          widgetTextPreset.css || DEFAULT_HEX_WIDGET_TEXT,
        );
      }
    }

    rootEl.style.removeProperty('--desktop-app-name-gradient');
    if (dc.appNameColor === 'custom') {
      rootEl.style.setProperty(
        '--desktop-app-name-fill',
        normalizeHex6(dc.appNameColorCustom, DEFAULT_HEX_NAME),
      );
    } else {
      var namePreset = byId(NAME_COLOR_PRESETS, dc.appNameColor) || NAME_COLOR_PRESETS[0];
      if (namePreset.mode === 'theme') {
        rootEl.style.setProperty('--desktop-app-name-fill', 'var(--fg)');
      } else {
        rootEl.style.setProperty('--desktop-app-name-fill', namePreset.css || '#e2e8f0');
      }
    }
  }

  global.desktopChromePresets = {
    BG_PRESETS: BG_PRESETS,
    NAME_COLOR_PRESETS: NAME_COLOR_PRESETS,
    WEIGHTS: WEIGHTS,
    CUSTOM_ID: 'custom',
    DEFAULT_HEX_APP_BG: DEFAULT_HEX_APP_BG,
    DEFAULT_HEX_WIDGET_BG: DEFAULT_HEX_WIDGET_BG,
    DEFAULT_HEX_NAME: DEFAULT_HEX_NAME,
    DEFAULT_HEX_WIDGET_TEXT: DEFAULT_HEX_WIDGET_TEXT,
    defaultChrome: defaultChrome,
    normalizeHex6: normalizeHex6,
    tileBgFromHex: tileBgFromHex,
    applyToRoot: applyToRoot,
    byBgId: function (id) {
      return byId(BG_PRESETS, id);
    },
    byNameColorId: function (id) {
      return byId(NAME_COLOR_PRESETS, id);
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
