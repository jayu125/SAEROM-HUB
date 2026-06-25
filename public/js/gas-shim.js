/* global window, localStorage, fetch, FileReader, crypto */
(function () {
  'use strict';

  var STORAGE_KEY = 'mainsite.frontend.store.v1';
  var USER_KEY = 'mainsite.frontend.currentUserEmail';
  var ADMIN_EMAILS = ['admin@school.test'];

  function layoutDebugEnabled() {
    return window.DEBUG_LAYOUT !== false;
  }

  function layoutDebugRow(row) {
    if (!row) return row;
    return {
      key: row.itemType + ':' + row.itemId,
      pageIndex: row.pageIndex,
      col: row.col,
      row: row.row,
      x: row.x,
      y: row.y,
      visible: row.visible,
      sortOrder: row.sortOrder,
    };
  }

  function layoutDebugRows(rows) {
    return (Array.isArray(rows) ? rows : []).map(layoutDebugRow);
  }

  function layoutDebug(label, payload) {
    if (!layoutDebugEnabled()) return;
    if (!window.console || !window.console.debug) return;
    window.console.debug('[layout-store]', label, payload || '');
  }

  var GRID = {
    wMin: 96,
    wMax: 136,
    wDef: 112,
    hMin: 104,
    hMax: 152,
    hDef: 120,
    pageCountMin: 1,
    pageCountMax: 6,
    pageCountDef: 1,
    pageGapMin: 0,
    pageGapMax: 64,
    pageGapDef: 16,
    pageIndexMax: 5,
    canvasPadX: 8,
    canvasPadY: 8,
  };

  var CHROME_DEFAULTS = {
    appBg: 'clear',
    appBgCustom: '#6366f1',
    widgetBg: 'clear',
    widgetBgCustom: '#0ea5e9',
    appNameWeight: 600,
    appNameColor: 'theme',
    appNameColorCustom: '#e2e8f0',
    widgetTextColor: 'theme',
    widgetTextColorCustom: '#e2e8f0',
  };

  var WIDGET_CATALOG = [
    {
      id: 'search',
      title: 'Search',
      defaultVisible: true,
      defaultCol: 0,
      defaultRow: 0,
      colSpan: 5,
      rowSpan: 1,
      minColSpan: 3,
      maxColSpan: 16,
      minRowSpan: 1,
      maxRowSpan: 3,
      defaultX: 8,
      defaultY: 8,
      width: 560,
      height: 120,
    },
    {
      id: 'meal',
      title: 'Meal',
      defaultVisible: true,
      defaultCol: 0,
      defaultRow: 1,
      colSpan: 3,
      rowSpan: 4,
      minColSpan: 2,
      maxColSpan: 14,
      minRowSpan: 2,
      maxRowSpan: 14,
      defaultX: 8,
      defaultY: 128,
      width: 336,
      height: 480,
    },
  ];

  var SEED = {
    version: 1,
    sheets: {
      adminConfig: [
        { key: 'siteTitle', value: 'MainSite', updatedAt: '2026-06-23T00:00:00.000Z' },
        { key: 'maintenanceMode', value: false, updatedAt: '2026-06-23T00:00:00.000Z' },
        { key: 'announcement', value: '', updatedAt: '2026-06-23T00:00:00.000Z' },
        { key: 'defaultTheme', value: 'light', updatedAt: '2026-06-23T00:00:00.000Z' },
      ],
      apps: [
        appSeed('drive', 'Google Drive', 'https://drive.google.com', 'google', ['drive', 'files'], true, 10, 'drive.google.com'),
        appSeed('classroom', 'Google Classroom', 'https://classroom.google.com', 'google', ['classroom', 'assignments'], true, 20, 'classroom.google.com'),
        appSeed('gmail', 'Gmail', 'https://mail.google.com', 'google', ['mail', 'gmail'], true, 30, 'mail.google.com'),
        appSeed('calendar', 'Google Calendar', 'https://calendar.google.com', 'google', ['calendar'], false, 40, 'calendar.google.com'),
        appSeed('chatgpt', 'ChatGPT', 'https://chat.openai.com', 'ai', ['ai', 'chatgpt', 'openai'], true, 50, 'openai.com'),
        appSeed('gemini', 'Gemini', 'https://gemini.google.com', 'ai', ['ai', 'gemini', 'google'], true, 60, 'gemini.google.com'),
        appSeed('canva', 'Canva', 'https://www.canva.com', 'creative', ['design', 'canva'], false, 70, 'canva.com'),
        appSeed('ebsi', 'EBSi', 'https://www.ebsi.co.kr', 'study', ['study', 'ebs'], false, 80, 'ebsi.co.kr'),
        appSeed('school', 'School Website', 'https://school.example.kr', 'school', ['school'], true, 90, ''),
        appSeed('youtube', 'YouTube', 'https://www.youtube.com', 'media', ['video', 'youtube'], false, 100, 'youtube.com'),
      ],
      userApps: [
        {
          userEmail: 'admin@school.test',
          appId: 'u_notion_seed',
          name: 'Notion',
          url: 'https://www.notion.so/',
          iconUrl: 'https://www.google.com/s2/favicons?sz=64&domain=notion.so',
          tags: ['notes'],
          enabled: true,
          sortOrder: 5000,
          createdAt: '2026-06-23T00:00:00.000Z',
          updatedAt: '2026-06-23T00:00:00.000Z',
        },
      ],
      users: [
        {
          userEmail: 'admin@school.test',
          displayName: 'Local Admin',
          role: 'admin',
          onboarded: true,
          theme: 'dark',
          backgroundFileId: '',
          backgroundOriginalFileId: '',
          backgroundBlur: 0,
          backgroundBrightness: 1,
          backgroundOverlay: 0,
          desktopGridW: 96,
          desktopGridH: 104,
          desktopPageCount: 1,
          desktopPageGap: 16,
          desktopChrome: {
            appBg: 'custom',
            appBgCustom: '#8f8fc7',
            widgetBg: 'clear',
            widgetBgCustom: '#5e5e5e',
            appNameWeight: 600,
            appNameColor: 'custom',
            appNameColorCustom: '#828282',
            widgetTextColor: 'custom',
            widgetTextColorCustom: '#e8e8e8',
          },
          appLaunchCounts: {},
          createdAt: '2026-06-23T00:00:00.000Z',
          updatedAt: '2026-06-23T00:00:00.000Z',
        },
      ],
      userLayout: defaultLayoutRows('admin@school.test'),
    },
    backgrounds: {},
  };

  function appSeed(appId, name, url, category, tags, pinned, sortOrder, iconDomain) {
    return {
      appId: appId,
      name: name,
      url: url,
      iconUrl: iconDomain ? 'https://www.google.com/s2/favicons?sz=64&domain=' + iconDomain : '',
      category: category,
      tags: tags,
      enabled: true,
      defaultPinned: pinned,
      sortOrder: sortOrder,
      createdAt: '2026-06-23T00:00:00.000Z',
      updatedAt: '2026-06-23T00:00:00.000Z',
    };
  }

  function defaultLayoutRows(email) {
    var ids = ['drive', 'classroom', 'gmail', 'calendar', 'chatgpt', 'gemini', 'canva', 'ebsi', 'school', 'youtube'];
    var rows = ids.map(function (id, idx) {
      return {
        userEmail: email,
        itemType: 'app',
        itemId: id,
        pageIndex: 0,
        col: idx,
        row: 0,
        x: GRID.canvasPadX + idx * GRID.wDef,
        y: GRID.canvasPadY,
        visible: true,
        sortOrder: (idx + 1) * 10,
        updatedAt: '2026-06-23T00:00:00.000Z',
      };
    });
    rows.push({
      userEmail: email,
      itemType: 'widget',
      itemId: 'search',
      pageIndex: 0,
      col: 0,
      row: 1,
      x: GRID.canvasPadX,
      y: GRID.canvasPadY + GRID.hDef,
      visible: true,
      sortOrder: 1000,
      colSpan: 4,
      rowSpan: 1,
      updatedAt: '2026-06-23T00:00:00.000Z',
    });
    rows.push({
      userEmail: email,
      itemType: 'widget',
      itemId: 'meal',
      pageIndex: 0,
      col: 1,
      row: 2,
      x: GRID.canvasPadX + GRID.wDef,
      y: GRID.canvasPadY + GRID.hDef * 2,
      visible: true,
      sortOrder: 1001,
      colSpan: 3,
      rowSpan: 4,
      updatedAt: '2026-06-23T00:00:00.000Z',
    });
    return rows;
  }

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function readStore() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.sheets && parsed.backgrounds) return parsed;
      }
    } catch (_) {}
    var fresh = clone(SEED);
    saveStore(fresh);
    return fresh;
  }

  function saveStore(store) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  }

  function maxIso(values) {
    var max = 0;
    (values || []).forEach(function (v) {
      var t = Date.parse(v || '');
      if (Number.isFinite(t) && t > max) max = t;
    });
    return max ? new Date(max).toISOString() : nowIso();
  }

  function withStore(mutator) {
    var store = readStore();
    var result = mutator(store);
    saveStore(store);
    return clone(result);
  }

  function sheet(store, name) {
    store.sheets[name] = Array.isArray(store.sheets[name]) ? store.sheets[name] : [];
    return store.sheets[name];
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function currentEmail() {
    return normalizeEmail(localStorage.getItem(USER_KEY)) || 'admin@school.test';
  }

  function setCurrentEmail(email) {
    var n = normalizeEmail(email);
    if (!n) throw statusError('userEmail is required.', 400);
    localStorage.setItem(USER_KEY, n);
    return n;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function clampNumber(n, min, max, def) {
    var x = Number(n);
    if (!Number.isFinite(x)) return def;
    return Math.round(Math.min(max, Math.max(min, x)));
  }

  function clampFloat(n, min, max, def) {
    var x = Number(n);
    if (!Number.isFinite(x)) return def;
    return Math.min(max, Math.max(min, x));
  }

  function gridLimitsPublic() {
    return {
      wMin: GRID.wMin,
      wMax: GRID.wMax,
      wDef: GRID.wDef,
      hMin: GRID.hMin,
      hMax: GRID.hMax,
      hDef: GRID.hDef,
      pageCountMin: GRID.pageCountMin,
      pageCountMax: GRID.pageCountMax,
      pageCountDef: GRID.pageCountDef,
      pageGapMin: GRID.pageGapMin,
      pageGapMax: GRID.pageGapMax,
      pageGapDef: GRID.pageGapDef,
    };
  }

  function cleanOptionalHttpUrl(raw) {
    var url = String(raw || '').trim();
    if (!url || url.indexOf('...') !== -1) return '';
    try {
      var u = new URL(url);
      return u.protocol === 'http:' || u.protocol === 'https:' ? url : '';
    } catch (_) {
      return '';
    }
  }

  function validateHttpUrl(raw) {
    var url = cleanOptionalHttpUrl(raw);
    if (!url) throw statusError('A valid http(s) URL is required.', 400);
    return url;
  }

  function statusError(message, status) {
    var err = new Error(message);
    err.status = status || 500;
    return err;
  }

  function sortByOrder(a, b) {
    return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
  }

  function cleanAppRow(row) {
    var out = clone(row || {});
    out.url = cleanOptionalHttpUrl(out.url);
    out.iconUrl = cleanOptionalHttpUrl(out.iconUrl);
    return out;
  }

  function listAppsFromStore(store, opts) {
    opts = opts || {};
    return sheet(store, 'apps')
      .filter(function (r) {
        return opts.includeDisabled || r.enabled !== false;
      })
      .map(cleanAppRow)
      .sort(sortByOrder);
  }

  function getAppByIdFromStore(store, appId) {
    var row = sheet(store, 'apps').find(function (r) {
      return r.appId === appId;
    });
    return row ? cleanAppRow(row) : null;
  }

  function parseTags(input) {
    if (Array.isArray(input)) {
      return input.map(function (t) { return String(t || '').trim(); }).filter(Boolean);
    }
    var text = String(input || '').trim();
    return text ? text.split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean) : [];
  }

  function rowToUserApp(row) {
    return {
      appId: row.appId,
      name: row.name,
      url: cleanOptionalHttpUrl(row.url),
      iconUrl: cleanOptionalHttpUrl(row.iconUrl),
      category: 'user',
      tags: Array.isArray(row.tags) ? row.tags : [],
      enabled: row.enabled !== false,
      defaultPinned: false,
      sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 5000,
      isUserApp: true,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  function listUserAppsFromStore(store, email) {
    var n = normalizeEmail(email);
    return sheet(store, 'userApps')
      .filter(function (r) {
        return normalizeEmail(r.userEmail) === n && r.enabled !== false;
      })
      .map(rowToUserApp);
  }

  function getConfigMap(store) {
    return sheet(store, 'adminConfig').reduce(function (acc, row) {
      if (row && row.key) acc[row.key] = row.value;
      return acc;
    }, {});
  }

  function getUserRow(store, email) {
    var n = normalizeEmail(email);
    return sheet(store, 'users').find(function (r) {
      return normalizeEmail(r.userEmail) === n;
    }) || null;
  }

  function sanitizeDesktopChrome(input) {
    if (!input || typeof input !== 'object') return clone(CHROME_DEFAULTS);
    var weights = { 400: true, 500: true, 600: true, 700: true };
    var bgIds = { clear: true, dusk: true, aurora: true, sunset: true, mint: true, ocean: true, ember: true, mono: true, custom: true };
    var colorIds = { theme: true, snow: true, amber: true, violet: true, rose: true, cyan: true, emerald: true, slate: true, custom: true };
    function hex(v, fallback) {
      return /^#[0-9a-fA-F]{6}$/.test(String(v || '').trim()) ? String(v).trim().toLowerCase() : fallback;
    }
    var w = Number(input.appNameWeight);
    return {
      appBg: bgIds[input.appBg] ? input.appBg : CHROME_DEFAULTS.appBg,
      appBgCustom: hex(input.appBgCustom, CHROME_DEFAULTS.appBgCustom),
      widgetBg: bgIds[input.widgetBg] ? input.widgetBg : CHROME_DEFAULTS.widgetBg,
      widgetBgCustom: hex(input.widgetBgCustom, CHROME_DEFAULTS.widgetBgCustom),
      appNameWeight: weights[w] ? w : CHROME_DEFAULTS.appNameWeight,
      appNameColor: colorIds[input.appNameColor] ? input.appNameColor : CHROME_DEFAULTS.appNameColor,
      appNameColorCustom: hex(input.appNameColorCustom, CHROME_DEFAULTS.appNameColorCustom),
      widgetTextColor: colorIds[input.widgetTextColor] ? input.widgetTextColor : CHROME_DEFAULTS.widgetTextColor,
      widgetTextColorCustom: hex(input.widgetTextColorCustom, CHROME_DEFAULTS.widgetTextColorCustom),
    };
  }

  function upsertUser(store, email, patch) {
    var n = normalizeEmail(email);
    if (!n) throw statusError('userEmail is required.', 400);
    var users = sheet(store, 'users');
    var row = getUserRow(store, n);
    var at = nowIso();
    if (!row) {
      row = {
        userEmail: n,
        displayName: patch.displayName || n,
        role: patch.role || 'student',
        onboarded: patch.onboarded === true,
        theme: patch.theme || 'light',
        backgroundFileId: patch.backgroundFileId || '',
        backgroundOriginalFileId: patch.backgroundOriginalFileId || '',
        backgroundBlur: Number.isFinite(patch.backgroundBlur) ? patch.backgroundBlur : 0,
        backgroundBrightness: Number.isFinite(patch.backgroundBrightness) ? patch.backgroundBrightness : 1,
        backgroundOverlay: Number.isFinite(patch.backgroundOverlay) ? patch.backgroundOverlay : 0,
        desktopGridW: clampNumber(patch.desktopGridW, GRID.wMin, GRID.wMax, GRID.wDef),
        desktopGridH: clampNumber(patch.desktopGridH, GRID.hMin, GRID.hMax, GRID.hDef),
        desktopPageCount: clampNumber(patch.desktopPageCount, GRID.pageCountMin, GRID.pageCountMax, GRID.pageCountDef),
        desktopPageGap: clampNumber(patch.desktopPageGap, GRID.pageGapMin, GRID.pageGapMax, GRID.pageGapDef),
        desktopChrome: sanitizeDesktopChrome(patch.desktopChrome),
        appLaunchCounts: patch.appLaunchCounts && typeof patch.appLaunchCounts === 'object' ? clone(patch.appLaunchCounts) : {},
        createdAt: at,
        updatedAt: at,
      };
      users.push(row);
      return row;
    }
    Object.assign(row, patch, { userEmail: n, updatedAt: at });
    if (patch.desktopChrome != null) row.desktopChrome = sanitizeDesktopChrome(patch.desktopChrome);
    return row;
  }

  function currentUserFromStore(store) {
    var email = currentEmail();
    var row = getUserRow(store, email) || upsertUser(store, email, {});
    var isAdmin = ADMIN_EMAILS.indexOf(email) !== -1;
    var originalFileId = row.backgroundOriginalFileId || '';
    var bgFileId = row.backgroundFileId || '';
    var bgUrl = bgFileId ? 'idb:' + bgFileId : '';
    var originalUrl = originalFileId ? 'idb:' + originalFileId : '';
    return {
      email: email,
      displayName: row.displayName || email,
      role: row.role || (isAdmin ? 'admin' : 'student'),
      isAdmin: isAdmin,
      onboarded: row.onboarded === true,
      theme: row.theme || 'light',
      backgroundFileId: bgFileId,
      backgroundUrl: bgUrl,
      backgroundOriginalFileId: originalFileId,
      backgroundOriginalUrl: originalUrl,
      backgroundBlur: Number.isFinite(row.backgroundBlur) ? row.backgroundBlur : 0,
      backgroundBrightness: Number.isFinite(row.backgroundBrightness) ? row.backgroundBrightness : 1,
      backgroundOverlay: Number.isFinite(row.backgroundOverlay) ? row.backgroundOverlay : 0,
      desktopGridW: clampNumber(row.desktopGridW, GRID.wMin, GRID.wMax, GRID.wDef),
      desktopGridH: clampNumber(row.desktopGridH, GRID.hMin, GRID.hMax, GRID.hDef),
      desktopPageCount: clampNumber(row.desktopPageCount, GRID.pageCountMin, GRID.pageCountMax, GRID.pageCountDef),
      desktopPageGap: clampNumber(row.desktopPageGap, GRID.pageGapMin, GRID.pageGapMax, GRID.pageGapDef),
      desktopChrome: sanitizeDesktopChrome(row.desktopChrome),
      appLaunchCounts: row.appLaunchCounts && typeof row.appLaunchCounts === 'object' ? clone(row.appLaunchCounts) : {},
    };
  }

  function userSettingsForManifest(store, email) {
    var row = getUserRow(store, email) || upsertUser(store, email, {});
    return {
      userEmail: normalizeEmail(row.userEmail || email),
      displayName: row.displayName || '',
      role: row.role || 'student',
      onboarded: row.onboarded === true,
      theme: row.theme || 'light',
      hasLocalBackground: !!row.backgroundFileId,
      backgroundBlur: Number.isFinite(row.backgroundBlur) ? row.backgroundBlur : 0,
      backgroundBrightness: Number.isFinite(row.backgroundBrightness) ? row.backgroundBrightness : 1,
      backgroundOverlay: Number.isFinite(row.backgroundOverlay) ? row.backgroundOverlay : 0,
      desktopGridW: clampNumber(row.desktopGridW, GRID.wMin, GRID.wMax, GRID.wDef),
      desktopGridH: clampNumber(row.desktopGridH, GRID.hMin, GRID.hMax, GRID.hDef),
      desktopPageCount: clampNumber(row.desktopPageCount, GRID.pageCountMin, GRID.pageCountMax, GRID.pageCountDef),
      desktopPageGap: clampNumber(row.desktopPageGap, GRID.pageGapMin, GRID.pageGapMax, GRID.pageGapDef),
      desktopChrome: sanitizeDesktopChrome(row.desktopChrome),
      appLaunchCounts: row.appLaunchCounts && typeof row.appLaunchCounts === 'object' ? clone(row.appLaunchCounts) : {},
      updatedAt: row.updatedAt || nowIso(),
    };
  }

  function exportCloudManifestFromStore(store, email) {
    var n = normalizeEmail(email || currentEmail());
    var settings = userSettingsForManifest(store, n);
    var layout = getUserLayoutFromStore(store, n);
    var userApps = listUserAppsFromStore(store, n);
    var times = [settings.updatedAt]
      .concat(layout.map(function (r) { return r.updatedAt; }))
      .concat(userApps.map(function (r) { return r.updatedAt; }));
    return {
      schemaVersion: 1,
      exportedAt: nowIso(),
      updatedAt: maxIso(times),
      userEmail: n,
      userSettings: settings,
      layout: layout,
      userApps: userApps,
    };
  }

  function importCloudManifestIntoStore(store, manifest) {
    if (!manifest || typeof manifest !== 'object') {
      throw statusError('Invalid cloud manifest.', 400);
    }
    var n = normalizeEmail(manifest.userEmail || currentEmail());
    if (!n) throw statusError('Cloud manifest userEmail is required.', 400);
    var settings = manifest.userSettings || {};
    var patch = {
      userEmail: n,
      displayName: String(settings.displayName || n),
      role: settings.role === 'admin' ? 'admin' : 'student',
      onboarded: settings.onboarded === true,
      theme: settings.theme === 'dark' ? 'dark' : 'light',
      backgroundBlur: clampFloat(settings.backgroundBlur, 0, 30, 0),
      backgroundBrightness: clampFloat(settings.backgroundBrightness, 0.2, 1.2, 1),
      backgroundOverlay: clampFloat(settings.backgroundOverlay, 0, 0.85, 0),
      desktopGridW: clampNumber(settings.desktopGridW, GRID.wMin, GRID.wMax, GRID.wDef),
      desktopGridH: clampNumber(settings.desktopGridH, GRID.hMin, GRID.hMax, GRID.hDef),
      desktopPageCount: clampNumber(settings.desktopPageCount, GRID.pageCountMin, GRID.pageCountMax, GRID.pageCountDef),
      desktopPageGap: clampNumber(settings.desktopPageGap, GRID.pageGapMin, GRID.pageGapMax, GRID.pageGapDef),
      desktopChrome: sanitizeDesktopChrome(settings.desktopChrome),
      appLaunchCounts: settings.appLaunchCounts && typeof settings.appLaunchCounts === 'object' ? clone(settings.appLaunchCounts) : {},
      updatedAt: settings.updatedAt || manifest.updatedAt || nowIso(),
    };
    upsertUser(store, n, patch);
    replaceUserLayoutInStore(store, n, Array.isArray(manifest.layout) ? manifest.layout : []);

    var allUserApps = sheet(store, 'userApps').filter(function (r) {
      return normalizeEmail(r.userEmail) !== n;
    });
    (Array.isArray(manifest.userApps) ? manifest.userApps : []).forEach(function (raw) {
      if (!raw || !raw.name || !raw.url) return;
      allUserApps.push({
        userEmail: n,
        appId: String(raw.appId || randomId('u_')),
        name: String(raw.name || '').slice(0, 120),
        url: cleanOptionalHttpUrl(raw.url),
        iconUrl: cleanOptionalHttpUrl(raw.iconUrl),
        tags: parseTags(raw.tags),
        enabled: raw.enabled !== false,
        sortOrder: Number.isFinite(Number(raw.sortOrder)) ? Number(raw.sortOrder) : 9999,
        createdAt: raw.createdAt || nowIso(),
        updatedAt: raw.updatedAt || manifest.updatedAt || nowIso(),
      });
    });
    store.sheets.userApps = allUserApps;
    setCurrentEmail(n);
    return exportCloudManifestFromStore(store, n);
  }

  function requireAdmin(store) {
    var user = currentUserFromStore(store);
    if (!user.isAdmin) throw statusError('Admin permission is required.', 403);
    return user;
  }

  function gridDimsForUser(store, email) {
    var row = getUserRow(store, email) || {};
    return {
      gridW: clampNumber(row.desktopGridW, GRID.wMin, GRID.wMax, GRID.wDef),
      gridH: clampNumber(row.desktopGridH, GRID.hMin, GRID.hMax, GRID.hDef),
    };
  }

  function normalizeLayoutItem(item, dims) {
    var gw = dims.gridW || GRID.wDef;
    var gh = dims.gridH || GRID.hDef;
    var col = Number(item.col);
    var row = Number(item.row);
    if (!Number.isFinite(col) || !Number.isFinite(row)) {
      col = Math.max(0, Math.round(((Number(item.x) || 0) - GRID.canvasPadX) / gw));
      row = Math.max(0, Math.round(((Number(item.y) || 0) - GRID.canvasPadY) / gh));
    } else {
      col = Math.max(0, Math.round(col));
      row = Math.max(0, Math.round(row));
    }
    var pageIndex = clampNumber(item.pageIndex, 0, GRID.pageIndexMax, 0);
    return Object.assign({}, item, {
      col: col,
      row: row,
      x: GRID.canvasPadX + col * gw,
      y: GRID.canvasPadY + row * gh,
      pageIndex: pageIndex,
    });
  }

  function getUserLayoutFromStore(store, email) {
    var n = normalizeEmail(email);
    var dims = gridDimsForUser(store, n);
    return sheet(store, 'userLayout')
      .filter(function (r) {
        return normalizeEmail(r.userEmail) === n;
      })
      .sort(sortByOrder)
      .map(function (r) {
        return normalizeLayoutItem(r, dims);
      });
  }

  function replaceUserLayoutInStore(store, email, items) {
    var n = normalizeEmail(email);
    var dims = gridDimsForUser(store, n);
    var rows = sheet(store, 'userLayout');
    store.sheets.userLayout = rows.filter(function (r) {
      return normalizeEmail(r.userEmail) !== n;
    });
    (Array.isArray(items) ? items : []).forEach(function (raw) {
      if (!raw || !raw.itemId || !raw.itemType) return;
      var item = normalizeLayoutItem(raw, dims);
      var row = {
        userEmail: n,
        itemType: item.itemType,
        itemId: item.itemId,
        pageIndex: clampNumber(item.pageIndex, 0, GRID.pageIndexMax, 0),
        col: item.col,
        row: item.row,
        x: item.x,
        y: item.y,
        visible: item.visible !== false,
        sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : 0,
        updatedAt: nowIso(),
      };
      if (item.itemType === 'widget' && Number.isFinite(Number(item.colSpan))) row.colSpan = Math.round(Number(item.colSpan));
      if (item.itemType === 'widget' && Number.isFinite(Number(item.rowSpan))) row.rowSpan = Math.round(Number(item.rowSpan));
      store.sheets.userLayout.push(row);
    });
    return getUserLayoutFromStore(store, n);
  }

  function randomId(prefix) {
    var bytes = new Uint8Array(10);
    var webCrypto = window.crypto;
    if (webCrypto && webCrypto.getRandomValues) {
      webCrypto.getRandomValues(bytes);
      return prefix + Array.prototype.map.call(bytes, function (b) {
        return b.toString(16).padStart(2, '0');
      }).join('');
    }
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  function dataUrlMeta(dataUrl) {
    var m = String(dataUrl || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/);
    if (!m) throw statusError('A data URL is required.', 400);
    var encoded = m[3] || '';
    return {
      mimeType: m[1] || 'application/octet-stream',
      size: Math.floor(encoded.length * 0.75),
    };
  }

  function normalizeUploadInput(input) {
    if (input && typeof input.dataUrl === 'object' && input.dataUrl) {
      return input.dataUrl;
    }
    return input || {};
  }

  function stripIdbRef(url) {
    var s = String(url || '');
    return s.indexOf('idb:') === 0 ? s.slice(4) : s;
  }

  function addDaysIso(iso, delta) {
    var p = iso.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + delta));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }

  function todayKST() {
    return new Date().toLocaleString('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }

  function weekdayKo(iso) {
    var p = iso.split('-').map(Number);
    return ['일', '월', '화', '수', '목', '금', '토'][new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()];
  }

  function emptyMealDay(iso) {
    return {
      date: iso,
      weekday: weekdayKo(iso),
      lunch: [],
      dinner: [],
      lunchCalories: null,
      dinnerCalories: null,
    };
  }

  function mealWeekData() {
    var start = todayKST();
    var days = [];
    for (var i = 0; i < 7; i++) days.push(emptyMealDay(addDaysIso(start, i)));
    return Object.assign({
      schoolName: 'Saerom High School',
      weekStart: start,
      weekEnd: addDaysIso(start, 6),
      selectedDate: start,
      fetchError: 'Frontend-only mode: meal API is not connected.',
    }, days[0], { days: days });
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        resolve(dataUrl.split(',')[1] || '');
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  var registry = {
    setCurrentUserEmail: function (email) {
      return withStore(function (store) {
        var n = setCurrentEmail(email);
        upsertUser(store, n, {});
        return currentUserFromStore(store);
      });
    },
    exportCloudManifest: function () {
      return withStore(function (store) {
        return exportCloudManifestFromStore(store, currentEmail());
      });
    },
    importCloudManifest: function (manifest) {
      return withStore(function (store) {
        return importCloudManifestIntoStore(store, manifest);
      });
    },
    getBootstrap: function () {
      return withStore(function (store) {
        var user = currentUserFromStore(store);
        var siteConfig = getConfigMap(store);
        var layout = getUserLayoutFromStore(store, user.email);
        var boot = {
          fetchedAt: nowIso(),
          user: user,
          apps: listAppsFromStore(store).concat(listUserAppsFromStore(store, user.email)).sort(sortByOrder),
          layout: layout,
          site: {
            title: siteConfig.siteTitle || 'MainSite',
            announcement: siteConfig.announcement || '',
            maintenanceMode: siteConfig.maintenanceMode === true,
            defaultTheme: siteConfig.defaultTheme || 'light',
            desktopGridLimits: gridLimitsPublic(),
          },
          widgetCatalog: clone(WIDGET_CATALOG),
          widgetData: { search: {}, meal: null },
        };
        layoutDebug('getBootstrap', {
          email: user.email,
          desktopPageCount: user.desktopPageCount,
          layout: layoutDebugRows(layout),
        });
        return boot;
      });
    },
    listApps: function () {
      return withStore(function (store) {
        return listAppsFromStore(store);
      });
    },
    searchApps: function (query) {
      return withStore(function (store) {
        var q = String(query || '').trim().toLowerCase();
        return listAppsFromStore(store).filter(function (app) {
          if (!q) return true;
          if (String(app.name || '').toLowerCase().indexOf(q) !== -1) return true;
          if (String(app.category || '').toLowerCase().indexOf(q) !== -1) return true;
          return (Array.isArray(app.tags) ? app.tags : []).some(function (t) {
            return String(t).toLowerCase().indexOf(q) !== -1;
          });
        });
      });
    },
    getAppById: function (appId) {
      return withStore(function (store) {
        return getAppByIdFromStore(store, appId);
      });
    },
    createUserApp: function (input) {
      return withStore(function (store) {
        var email = currentEmail();
        var name = String(input && input.name || '').trim();
        if (!name) throw statusError('App name is required.', 400);
        var url = validateHttpUrl(input && input.url);
        var mine = sheet(store, 'userApps').filter(function (r) {
          return normalizeEmail(r.userEmail) === email;
        });
        var maxOrder = mine.reduce(function (m, r) {
          return Math.max(m, Number(r.sortOrder) || 0);
        }, 4999);
        var row = {
          userEmail: email,
          appId: randomId('u_'),
          name: name,
          url: url,
          iconUrl: cleanOptionalHttpUrl(input && input.iconUrl),
          tags: parseTags(input && input.tags),
          enabled: true,
          sortOrder: maxOrder + 1,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        sheet(store, 'userApps').push(row);
        return rowToUserApp(row);
      });
    },
    getCurrentUser: function () {
      return withStore(function (store) {
        return currentUserFromStore(store);
      });
    },
    recordAppLaunch: function (appId) {
      return withStore(function (store) {
        var user = currentUserFromStore(store);
        var row = getUserRow(store, user.email) || upsertUser(store, user.email, {});
        var counts = row.appLaunchCounts && typeof row.appLaunchCounts === 'object' ? row.appLaunchCounts : {};
        var id = String(appId || '').trim();
        if (id) counts[id] = (Number(counts[id]) || 0) + 1;
        row.appLaunchCounts = counts;
        row.updatedAt = nowIso();
        return counts;
      });
    },
    updateUserSettings: function (patch) {
      return withStore(function (store) {
        patch = patch || {};
        var safe = {};
        ['displayName', 'theme', 'backgroundFileId', 'backgroundOriginalFileId', 'desktopGridW', 'desktopGridH', 'desktopPageCount', 'desktopPageGap'].forEach(function (k) {
          if (k in patch) safe[k] = patch[k];
        });
        if ('backgroundBlur' in patch) safe.backgroundBlur = clampFloat(patch.backgroundBlur, 0, 30, 0);
        if ('backgroundBrightness' in patch) safe.backgroundBrightness = clampFloat(patch.backgroundBrightness, 0.2, 1.2, 1);
        if ('backgroundOverlay' in patch) safe.backgroundOverlay = clampFloat(patch.backgroundOverlay, 0, 0.85, 0);
        if ('desktopGridW' in safe) safe.desktopGridW = clampNumber(safe.desktopGridW, GRID.wMin, GRID.wMax, GRID.wDef);
        if ('desktopGridH' in safe) safe.desktopGridH = clampNumber(safe.desktopGridH, GRID.hMin, GRID.hMax, GRID.hDef);
        if ('desktopPageCount' in safe) safe.desktopPageCount = clampNumber(safe.desktopPageCount, GRID.pageCountMin, GRID.pageCountMax, GRID.pageCountDef);
        if ('desktopPageGap' in safe) safe.desktopPageGap = clampNumber(safe.desktopPageGap, GRID.pageGapMin, GRID.pageGapMax, GRID.pageGapDef);
        if (patch.desktopChrome != null) safe.desktopChrome = sanitizeDesktopChrome(patch.desktopChrome);
        upsertUser(store, currentEmail(), safe);
        var user = currentUserFromStore(store);
        layoutDebug('updateUserSettings', {
          patch: patch,
          safe: safe,
          desktopPageCount: user.desktopPageCount,
        });
        return user;
      });
    },
    completeOnboarding: function (initial) {
      return withStore(function (store) {
        initial = initial || {};
        upsertUser(store, currentEmail(), {
          displayName: initial.displayName,
          theme: initial.theme,
          backgroundFileId: initial.backgroundFileId,
          backgroundOriginalFileId: initial.backgroundOriginalFileId,
          onboarded: true,
        });
        return currentUserFromStore(store);
      });
    },
    resetOnboarding: function () {
      return withStore(function (store) {
        upsertUser(store, currentEmail(), { onboarded: false });
        return currentUserFromStore(store);
      });
    },
    getUserLayout: function () {
      return withStore(function (store) {
        return getUserLayoutFromStore(store, currentEmail());
      });
    },
    saveUserLayout: function (items) {
      return withStore(function (store) {
        var result = replaceUserLayoutInStore(store, currentEmail(), items || []);
        layoutDebug('saveUserLayout', {
          email: currentEmail(),
          input: layoutDebugRows(items || []),
          stored: layoutDebugRows(result),
        });
        return result;
      });
    },
    adminListApps: function () {
      return withStore(function (store) {
        requireAdmin(store);
        return listAppsFromStore(store, { includeDisabled: true });
      });
    },
    adminCreateApp: function (input) {
      return withStore(function (store) {
        requireAdmin(store);
        input = input || {};
        if (!input.appId) throw statusError('appId is required.', 400);
        if (getAppByIdFromStore(store, input.appId)) throw statusError('appId already exists.', 409);
        var row = {
          appId: input.appId,
          name: input.name || input.appId,
          url: cleanOptionalHttpUrl(input.url),
          iconUrl: cleanOptionalHttpUrl(input.iconUrl),
          category: input.category || 'misc',
          tags: parseTags(input.tags),
          enabled: input.enabled !== false,
          defaultPinned: input.defaultPinned === true,
          sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 999,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        sheet(store, 'apps').push(row);
        return row;
      });
    },
    adminUpdateApp: function (appId, patch) {
      return withStore(function (store) {
        requireAdmin(store);
        var row = sheet(store, 'apps').find(function (r) { return r.appId === appId; });
        if (!row) throw statusError('appId not found: ' + appId, 404);
        ['name', 'url', 'iconUrl', 'category', 'tags', 'enabled', 'defaultPinned', 'sortOrder'].forEach(function (k) {
          if (patch && k in patch) row[k] = patch[k];
        });
        row.url = cleanOptionalHttpUrl(row.url);
        row.iconUrl = cleanOptionalHttpUrl(row.iconUrl);
        row.tags = parseTags(row.tags);
        row.updatedAt = nowIso();
        return row;
      });
    },
    adminDeleteApp: function (appId) {
      return withStore(function (store) {
        requireAdmin(store);
        var rows = sheet(store, 'apps');
        var idx = rows.findIndex(function (r) { return r.appId === appId; });
        if (idx < 0) throw statusError('appId not found: ' + appId, 404);
        rows.splice(idx, 1);
        return { appId: appId };
      });
    },
    adminListUsers: function () {
      return withStore(function (store) {
        requireAdmin(store);
        return sheet(store, 'users').slice().sort(function (a, b) {
          return String(a.userEmail).localeCompare(String(b.userEmail));
        });
      });
    },
    adminGetSiteConfig: function () {
      return withStore(function (store) {
        requireAdmin(store);
        return getConfigMap(store);
      });
    },
    adminSetSiteConfig: function (key, value) {
      return withStore(function (store) {
        requireAdmin(store);
        var rows = sheet(store, 'adminConfig');
        var row = rows.find(function (r) { return r.key === key; });
        if (!row) {
          row = { key: key, value: value, updatedAt: nowIso() };
          rows.push(row);
        } else {
          row.value = value;
          row.updatedAt = nowIso();
        }
        return { key: key, value: value };
      });
    },
    listWidgetCatalog: function () {
      return clone(WIDGET_CATALOG);
    },
    getMealData: function () {
      return mealWeekData();
    },
    getMealWeekData: function () {
      return mealWeekData();
    },
    setWidgetVisibility: function (widgetId, visible) {
      return withStore(function (store) {
        var spec = WIDGET_CATALOG.find(function (w) { return w.id === widgetId; });
        if (!spec) throw statusError('Unknown widgetId: ' + widgetId, 400);
        var email = currentEmail();
        var current = getUserLayoutFromStore(store, email);
        var found = false;
        var next = current.map(function (row) {
          if (row.itemType === 'widget' && row.itemId === widgetId) {
            found = true;
            return Object.assign({}, row, { visible: !!visible });
          }
          return row;
        });
        if (!found) {
          next.push({
            itemType: 'widget',
            itemId: widgetId,
            col: Number.isFinite(spec.defaultCol) ? spec.defaultCol : 0,
            row: Number.isFinite(spec.defaultRow) ? spec.defaultRow : 0,
            visible: !!visible,
            sortOrder: 1000,
            colSpan: spec.colSpan,
            rowSpan: spec.rowSpan,
          });
        }
        return replaceUserLayoutInStore(store, email, next);
      });
    },
    uploadBackground: function (input) {
      return withStore(function (store) {
        input = normalizeUploadInput(input);
        var ref = String(input.dataUrl || '');
        var meta = {
          mimeType: String(input.contentType || 'application/octet-stream'),
          size: Number.isFinite(Number(input.size)) ? Number(input.size) : 0,
        };
        var fileId = ref ? stripIdbRef(ref) : '';
        var prev = getUserRow(store, currentEmail());
        var originalRef = String(input.originalDataUrl || '');
        var originalFileId = originalRef ? stripIdbRef(originalRef) : '';
        if (!fileId) throw statusError('background image reference is required.', 400);
        if (originalRef) {
          if (
            prev &&
            prev.backgroundOriginalFileId &&
            prev.backgroundOriginalFileId !== originalFileId
          ) {
            delete store.backgrounds[prev.backgroundOriginalFileId];
          }
        }
        if (prev && prev.backgroundFileId && prev.backgroundFileId !== fileId) {
          delete store.backgrounds[prev.backgroundFileId];
        }
        upsertUser(store, currentEmail(), {
          backgroundFileId: fileId,
          backgroundOriginalFileId: originalFileId,
        });
        return {
          fileId: fileId,
          url: 'idb:' + fileId,
          originalFileId: originalFileId,
          originalUrl: originalFileId ? 'idb:' + originalFileId : '',
          contentType: meta.mimeType,
          size: meta.size,
          user: currentUserFromStore(store),
        };
      });
    },
    removeBackground: function () {
      return withStore(function (store) {
        var row = getUserRow(store, currentEmail());
        upsertUser(store, currentEmail(), {
          backgroundFileId: '',
          backgroundOriginalFileId: '',
        });
        return { user: currentUserFromStore(store) };
      });
    },
    fetchIconData: function (iconUrl) {
      return fetch(iconUrl, { credentials: 'omit', cache: 'force-cache' })
        .then(function (res) {
          if (!res.ok) throw statusError('Icon fetch failed.', res.status);
          return res.blob();
        })
        .then(function (blob) {
          return blobToBase64(blob).then(function (data) {
            return { data: data, mimeType: blob.type || 'image/png' };
          });
        });
    },
  };

  function makeRunner(chain) {
    chain = chain || { success: null, failure: null };
    return new Proxy(function () {}, {
      get: function (_target, prop) {
        if (prop === 'withSuccessHandler') {
          return function (cb) {
            return makeRunner({ success: cb, failure: chain.failure });
          };
        }
        if (prop === 'withFailureHandler') {
          return function (cb) {
            return makeRunner({ success: chain.success, failure: cb });
          };
        }
        if (prop === Symbol.toPrimitive || prop === 'then' || typeof prop === 'symbol') {
          return undefined;
        }
        return function () {
          var args = Array.prototype.slice.call(arguments);
          var fn = registry[String(prop)];
          if (!fn) {
            if (typeof chain.failure === 'function') chain.failure(statusError('Unknown function: ' + String(prop), 404));
            return;
          }
          Promise.resolve()
            .then(function () {
              return fn.apply(null, args);
            })
            .then(
              function (result) {
                if (typeof chain.success === 'function') chain.success(result);
              },
              function (err) {
                if (typeof chain.failure === 'function') chain.failure(err);
                else console.error('[frontend-runtime] ' + String(prop) + ' failed:', err);
              },
            );
        };
      },
    });
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  window.google.script.run = makeRunner();
  window.mainSiteLocalRuntime = {
    reset: function () {
      localStorage.removeItem(STORAGE_KEY);
      return readStore();
    },
    getStore: readStore,
    setCurrentUser: function (email) {
      localStorage.setItem(USER_KEY, normalizeEmail(email));
    },
  };
})();
