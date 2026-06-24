/* global window */
(function () {
  'use strict';

  /**
   * 기본 앱 아이콘 팩 (인라인 SVG · data URL).
   *
   * 목적: GAS HtmlService iframe / 일반 브라우저 모두에서 외부 네트워크 fetch 없이
   * 즉시 아이콘이 그려지도록 한다. apps.json/시트의 iconUrl 이 어떤 값이든,
   * appId 가 이 팩에 등록되어 있으면 팩 쪽을 최우선으로 사용한다.
   *
   * 추가 / 교체: 아래 SVG 문자열만 갈아끼우면 됨. 24px 그리드에 맞춰 그려지면 자연스러움.
   */

  function svg(inner, bg) {
    // 28px round-rect 배경 안에 24px 글리프. 대부분의 브랜드 아이콘은 화이트/단색이라 가독성 좋음.
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="64" height="64">' +
      (bg
        ? '<rect x="0" y="0" width="28" height="28" rx="6" fill="' + bg + '"/>'
        : '') +
      '<g transform="translate(2 2)">' + inner + '</g>' +
      '</svg>'
    );
  }

  function dataUrl(s) {
    return 'data:image/svg+xml;base64,' + window.btoa(unescape(encodeURIComponent(s)));
  }

  /** 모노그램(첫 글자) 폴백. 글로벌·유저 앱 모두 이 함수로 fallback 가능. */
  function monogram(label, bg, fg) {
    var ch = (label || '?').trim().charAt(0).toUpperCase() || '?';
    var inner =
      '<text x="12" y="17" text-anchor="middle" font-family="Inter, Pretendard, -apple-system, system-ui, sans-serif" font-size="14" font-weight="700" fill="' +
      (fg || '#fff') +
      '">' +
      ch +
      '</text>';
    return dataUrl(svg(inner, bg || '#536b8a'));
  }

  var ICONS = {
    drive: dataUrl(
      svg(
        '<g transform="translate(2.5 3)"><polygon points="6.4,0 12.6,0 19,11 12.8,11" fill="#FBBC04"/><polygon points="6.4,0 0,11 3.2,16.5 9.6,5.5" fill="#34A853"/><polygon points="3.2,16.5 9.6,16.5 19,16.5 15.8,11 12.6,11 6.4,11" fill="#4285F4"/></g>',
        '#fff',
      ),
    ),
    classroom: dataUrl(
      svg(
        '<g><rect x="2" y="2" width="20" height="20" rx="2" fill="#0F9D58"/><circle cx="12" cy="11" r="2.4" fill="#fff"/><path d="M7.5 18c0-2.2 2-3.2 4.5-3.2s4.5 1 4.5 3.2v.5h-9V18z" fill="#fff"/><rect x="4.5" y="9" width="2.4" height="2.4" rx="1.2" fill="#57BB8A"/><rect x="17.1" y="9" width="2.4" height="2.4" rx="1.2" fill="#57BB8A"/></g>',
      ),
    ),
    gmail: dataUrl(
      svg(
        '<g><rect x="2" y="5" width="20" height="14" rx="2" fill="#fff"/><path d="M2 5l10 8 10-8" fill="none" stroke="#EA4335" stroke-width="2.4" stroke-linejoin="round"/><path d="M2 7v12h4V9z" fill="#4285F4"/><path d="M22 7v12h-4V9z" fill="#34A853"/><path d="M2 5l10 8 10-8h-2.5L12 11 4.5 5z" fill="#EA4335"/><path d="M22 5l-4 3v3l4-3z" fill="#FBBC04"/></g>',
        '#fff',
      ),
    ),
    calendar: dataUrl(
      svg(
        '<g><rect x="3" y="4" width="18" height="17" rx="2" fill="#fff"/><rect x="3" y="4" width="18" height="4" fill="#4285F4"/><text x="12" y="18" text-anchor="middle" font-family="Inter, sans-serif" font-size="9" font-weight="700" fill="#4285F4">31</text><rect x="6.5" y="2.5" width="1.6" height="3.5" rx="0.4" fill="#1A73E8"/><rect x="15.9" y="2.5" width="1.6" height="3.5" rx="0.4" fill="#1A73E8"/></g>',
        '#fff',
      ),
    ),
    chatgpt: dataUrl(
      svg(
        '<g><circle cx="12" cy="12" r="10" fill="#10A37F"/><path d="M12 7l4 2.3v5.4L12 17l-4-2.3V9.3z" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="1.6" fill="#fff"/></g>',
      ),
    ),
    gemini: dataUrl(
      svg(
        '<g><path d="M12 2c.6 4.2 3.8 7.4 8 8-4.2.6-7.4 3.8-8 8-.6-4.2-3.8-7.4-8-8 4.2-.6 7.4-3.8 8-8z" fill="url(#gemg)"/><defs><linearGradient id="gemg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4796E3"/><stop offset=".5" stop-color="#7C5AC5"/><stop offset="1" stop-color="#E76F51"/></linearGradient></defs></g>',
        '#fff',
      ),
    ),
    canva: dataUrl(
      svg(
        '<g><circle cx="12" cy="12" r="10" fill="url(#cvg)"/><path d="M14.5 9.5c-1.2-.8-3.3-.7-4.5.9-1.2 1.6-1.3 4.4.1 5.5.9.7 2.6.6 3.7-.4.8-.7 1.1-1.7.9-2.3-.3-.7-1.2-.4-1.6.1-.4.5-.8.9-1.3.9-.7 0-1.2-.6-1.2-1.7 0-1.4.7-2.5 1.7-2.5.6 0 .9.3 1 .7.1.5.5 1 1.1.9.7-.1 1-.6 1-1 .1-.6-.1-.9-.4-1.1z" fill="#fff"/><defs><linearGradient id="cvg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#00C4CC"/><stop offset=".5" stop-color="#7D2AE8"/><stop offset="1" stop-color="#FF0080"/></linearGradient></defs></g>',
      ),
    ),
    ebsi: dataUrl(
      svg(
        '<g><rect x="2" y="3" width="20" height="14" rx="2" fill="#0066B3"/><text x="12" y="13.5" text-anchor="middle" font-family="Inter, sans-serif" font-size="7.5" font-weight="800" fill="#fff" letter-spacing="-0.5">EBSi</text><rect x="9" y="19" width="6" height="1.6" rx="0.8" fill="#0066B3"/><rect x="6" y="20.5" width="12" height="1.6" rx="0.8" fill="#0066B3"/></g>',
        '#fff',
      ),
    ),
    school: dataUrl(
      svg(
        '<g><path d="M12 3l9 4-9 4-9-4 9-4z" fill="#3F51B5"/><path d="M5 9v3.5c0 2 3.1 3.5 7 3.5s7-1.5 7-3.5V9" fill="#5C6BC0"/><rect x="19.5" y="6.8" width="1.1" height="6" rx="0.4" fill="#3F51B5"/></g>',
        '#fff',
      ),
    ),
    youtube: dataUrl(
      svg(
        '<g><rect x="2" y="5" width="20" height="14" rx="3.6" fill="#FF0000"/><polygon points="10,9 16,12 10,15" fill="#fff"/></g>',
        '#fff',
      ),
    ),
  };

  /**
   * appId 또는 임의 키로 팩에서 아이콘을 찾는다.
   * @returns {string} data URL (없으면 빈 문자열)
   */
  function getById(id) {
    if (!id) return '';
    var key = String(id).toLowerCase();
    return ICONS[key] || '';
  }

  /**
   * "이 앱의 최종 아이콘 URL"을 결정한다.
   * 우선순위:
   *   1) 팩에 등록된 appId  → 인라인 data URL (즉시 로드 + 외부 fetch 없음)
   *   2) iconUrl 그대로
   *   3) iconUrl 도 없고 팩에도 없으면 모노그램 fallback
   */
  function resolveAppIcon(app) {
    if (!app) return '';
    var packed = getById(app.appId || app.id);
    if (packed) return packed;
    var raw = String(app.iconUrl || '').trim();
    if (raw) return raw;
    return monogram(app.name || app.appId || '?');
  }

  window.appIconPack = {
    getById: getById,
    resolveAppIcon: resolveAppIcon,
    monogram: monogram,
  };
})();
