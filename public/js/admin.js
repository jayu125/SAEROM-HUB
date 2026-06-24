/* global window, document */
(function () {
  'use strict';

  var els = {
    guard: null,
    content: null,
    userEmail: null,
    siteTitle: null,
    announcement: null,
    defaultTheme: null,
    maintenanceMode: null,
    btnSiteSave: null,
    appsBody: null,
    usersBody: null,
    toast: null,
    pendingBar: null,
    btnCatalogSave: null,
    btnCatalogCancel: null,
    btnAddRow: null,
  };

  /** @type {{ rows: object[], baselineSigs: Record<string, string>, baselineRows: object[] }} */
  var catalogState = {
    rows: [],
    baselineSigs: {},
    baselineRows: [],
  };

  function parseTags(str) {
    return String(str || '')
      .split(/[,，]/)
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
  }

  function tagsDisplay(tags) {
    return Array.isArray(tags) ? tags.join(', ') : '';
  }

  function serializeComparable(r) {
    var tags = Array.isArray(r.tags) ? r.tags.slice().sort() : [];
    return JSON.stringify({
      appId: String(r.appId || '').trim(),
      name: String(r.name || '').trim(),
      url: String(r.url || '').trim(),
      iconUrl: String(r.iconUrl || '').trim(),
      category: String(r.category || 'misc').trim(),
      tags: tags,
      enabled: r.enabled !== false,
      defaultPinned: r.defaultPinned === true,
      sortOrder: Number.isFinite(r.sortOrder) ? r.sortOrder : 999,
    });
  }

  var EMPTY_NEW_SIG = serializeComparable({
    appId: '',
    name: '',
    url: '',
    iconUrl: '',
    category: 'misc',
    tags: [],
    enabled: true,
    defaultPinned: false,
    sortOrder: 999,
  });

  var PLACEHOLDER_ICON =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect fill="%232a2f45" width="36" height="36" rx="8"/></svg>',
    );

  /** 카탈로그 변경 시 1회 안내 토스트 */
  var catalogDirtyToastShown = false;

  function toast(msg, isError) {
    var el = els.toast;
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('toast--error', !!isError);
    el.classList.add('toast--show');
    window.clearTimeout(toast._t);
    toast._t = window.setTimeout(function () {
      el.classList.remove('toast--show');
    }, 2800);
  }

  function cloneRowModel(r) {
    return {
      appId: r.appId,
      name: r.name,
      url: r.url,
      iconUrl: r.iconUrl || '',
      category: r.category || 'misc',
      tags: Array.isArray(r.tags) ? r.tags.slice() : [],
      enabled: r.enabled !== false,
      defaultPinned: r.defaultPinned === true,
      sortOrder: Number.isFinite(r.sortOrder) ? r.sortOrder : 999,
      _isNew: !!r._isNew,
    };
  }

  function snapshotBaseline() {
    catalogState.baselineRows = catalogState.rows.map(cloneRowModel);
    catalogState.baselineSigs = {};
    catalogState.rows.forEach(function (r) {
      if (!r._isNew && r.appId) {
        catalogState.baselineSigs[r.appId] = serializeComparable(r);
      }
    });
  }

  function restoreCatalogBaseline() {
    catalogState.rows = catalogState.baselineRows.map(cloneRowModel);
    catalogDirtyToastShown = false;
    renderCatalogRows();
    refreshPendingBar();
    toast('변경을 취소했습니다.');
  }

  function rowDirty(r) {
    var sig = serializeComparable(r);
    if (r._isNew) return sig !== EMPTY_NEW_SIG;
    var base = catalogState.baselineSigs[r.appId];
    return base !== sig;
  }

  function anyCatalogDirty() {
    return catalogState.rows.some(rowDirty);
  }

  function refreshPendingBar() {
    var bar = els.pendingBar;
    if (!bar) return;
    var dirty = anyCatalogDirty();
    if (dirty && !catalogDirtyToastShown) {
      catalogDirtyToastShown = true;
      toast('저장되지 않은 변경이 있습니다. 저장 또는 취소를 선택하세요.');
    }
    if (!dirty) catalogDirtyToastShown = false;
    bar.hidden = !dirty;
    bar.classList.toggle('admin-pending-bar--show', dirty);
  }

  function bindEls() {
    els.guard = document.querySelector('[data-admin-guard]');
    els.content = document.querySelector('[data-admin-content]');
    els.userEmail = document.querySelector('[data-admin-user-email]');
    els.siteTitle = document.querySelector('[data-field-site-title]');
    els.announcement = document.querySelector('[data-field-announcement]');
    els.defaultTheme = document.querySelector('[data-field-default-theme]');
    els.maintenanceMode = document.querySelector('[data-field-maintenance]');
    els.btnSiteSave = document.querySelector('[data-action-site-save]');
    els.appsBody = document.querySelector('[data-apps-tbody]');
    els.usersBody = document.querySelector('[data-users-tbody]');
    els.toast = document.querySelector('[data-admin-toast]');
    els.pendingBar = document.querySelector('[data-admin-pending]');
    els.btnCatalogSave = document.querySelector('[data-action-catalog-save]');
    els.btnCatalogCancel = document.querySelector('[data-action-catalog-cancel]');
    els.btnAddRow = document.querySelector('[data-action-catalog-add-row]');
  }

  function fillSiteForm(site) {
    if (!site) return;
    if (els.siteTitle) els.siteTitle.value = site.siteTitle != null ? site.siteTitle : '';
    if (els.announcement)
      els.announcement.value =
        site.announcement != null ? String(site.announcement) : '';
    if (els.defaultTheme)
      els.defaultTheme.value =
        site.defaultTheme === 'dark' ? 'dark' : 'light';
    if (els.maintenanceMode)
      els.maintenanceMode.checked = site.maintenanceMode === true;
  }

  function sitePayloadFromForm() {
    return {
      siteTitle: (els.siteTitle && els.siteTitle.value.trim()) || '메인사이트',
      announcement:
        els.announcement && els.announcement.value != null
          ? els.announcement.value
          : '',
      defaultTheme:
        els.defaultTheme && els.defaultTheme.value === 'dark'
          ? 'dark'
          : 'light',
      maintenanceMode: !!(els.maintenanceMode && els.maintenanceMode.checked),
    };
  }

  function saveSiteConfig() {
    var p = sitePayloadFromForm();
    els.btnSiteSave.disabled = true;
    Promise.all([
      window.api.adminSetSiteConfig('siteTitle', p.siteTitle),
      window.api.adminSetSiteConfig('announcement', p.announcement),
      window.api.adminSetSiteConfig('defaultTheme', p.defaultTheme),
      window.api.adminSetSiteConfig('maintenanceMode', p.maintenanceMode),
    ])
      .then(function () {
        toast('사이트 설정을 저장했습니다.');
      })
      .catch(function (err) {
        toast((err && err.message) || '저장 실패', true);
      })
      .finally(function () {
        els.btnSiteSave.disabled = false;
      });
  }

  function rowFromServer(app) {
    return {
      appId: app.appId || '',
      name: app.name || '',
      url: app.url || '',
      iconUrl: app.iconUrl || '',
      category: app.category || 'misc',
      tags: Array.isArray(app.tags) ? app.tags.slice() : [],
      enabled: app.enabled !== false,
      defaultPinned: app.defaultPinned === true,
      sortOrder: Number.isFinite(app.sortOrder) ? app.sortOrder : 999,
      _isNew: false,
    };
  }

  function newBlankRow() {
    return {
      appId: '',
      name: '',
      url: '',
      iconUrl: '',
      category: 'misc',
      tags: [],
      enabled: true,
      defaultPinned: false,
      sortOrder: 999,
      _isNew: true,
    };
  }

  function syncIconImg(img, url) {
    if (!img) return;
    var u = String(url || '').trim();
    img.onerror = null;
    if (u) {
      var onIconFail = function () {
        img.onerror = null;
        img.src = PLACEHOLDER_ICON;
        img.classList.add('admin-app-icon-img--empty');
      };
      img.classList.toggle('admin-app-icon-img--empty', false);
      if (window.iconSwr && typeof window.iconSwr.attach === 'function') {
        window.iconSwr.attach(img, u, { onerror: onIconFail });
      } else {
        img.onerror = onIconFail;
        img.src = u;
      }
    } else {
      if (window.iconSwr && typeof window.iconSwr.attach === 'function') {
        window.iconSwr.attach(img, '');
      }
      img.src = PLACEHOLDER_ICON;
      img.classList.add('admin-app-icon-img--empty');
    }
  }

  function input(className, type, value, placeholder) {
    var inp = document.createElement('input');
    inp.className = 'admin-inline-input' + (className ? ' ' + className : '');
    inp.type = type || 'text';
    inp.value = value != null ? String(value) : '';
    if (placeholder) inp.placeholder = placeholder;
    inp.autocomplete = 'off';
    return inp;
  }

  /** 포커스 전에는 텍스트처럼 보이는 입력 */
  function ghostInput(extraClass, type, value, placeholder) {
    var cls =
      'admin-inline-input--ghost' + (extraClass ? ' ' + extraClass : '');
    return input(cls, type, value, placeholder);
  }

  function renderCatalogRows() {
    var body = els.appsBody;
    if (!body) return;
    body.innerHTML = '';
    var sorted = catalogState.rows
      .map(function (r, i) {
        return { r: r, i: i };
      })
      .sort(function (a, b) {
        var so = (a.r.sortOrder ?? 999) - (b.r.sortOrder ?? 999);
        if (so !== 0) return so;
        return String(a.r.appId || '').localeCompare(String(b.r.appId || ''));
      });

    sorted.forEach(function (ref) {
      var r = ref.r;
      var tr = document.createElement('tr');

      var tdIcon = document.createElement('td');
      tdIcon.className = 'admin-app-icon-cell';
      var wrap = document.createElement('span');
      wrap.className = 'admin-app-icon-wrap';
      var img = document.createElement('img');
      img.className = 'admin-app-icon-img';
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      syncIconImg(img, r.iconUrl);
      wrap.appendChild(img);
      tdIcon.appendChild(wrap);
      tr.appendChild(tdIcon);

      var tdId = document.createElement('td');
      if (r._isNew) {
        var idInp = ghostInput('', 'text', r.appId, '고유 ID');
        idInp.spellcheck = false;
        idInp.addEventListener('input', function () {
          r.appId = idInp.value;
          refreshPendingBar();
        });
        tdId.appendChild(idInp);
      } else {
        var code = document.createElement('code');
        code.textContent = r.appId || '';
        tdId.appendChild(code);
      }
      tr.appendChild(tdId);

      var tdName = document.createElement('td');
      var nameInp = ghostInput('', 'text', r.name, '이름');
      nameInp.addEventListener('input', function () {
        r.name = nameInp.value;
        refreshPendingBar();
      });
      tdName.appendChild(nameInp);
      tr.appendChild(tdName);

      var tdUrl = document.createElement('td');
      var urlInp = ghostInput('', 'text', r.url, 'https://…');
      urlInp.addEventListener('input', function () {
        r.url = urlInp.value;
        refreshPendingBar();
      });
      tdUrl.appendChild(urlInp);
      tr.appendChild(tdUrl);

      var tdIconUrl = document.createElement('td');
      var iconInp = ghostInput('', 'text', r.iconUrl, '아이콘 URL');
      iconInp.addEventListener('input', function () {
        r.iconUrl = iconInp.value;
        syncIconImg(img, r.iconUrl);
        refreshPendingBar();
      });
      tdIconUrl.appendChild(iconInp);
      tr.appendChild(tdIconUrl);

      var tdCat = document.createElement('td');
      var catInp = ghostInput('admin-inline-input--narrow', 'text', r.category, '');
      catInp.addEventListener('input', function () {
        r.category = catInp.value;
        refreshPendingBar();
      });
      tdCat.appendChild(catInp);
      tr.appendChild(tdCat);

      var tdTags = document.createElement('td');
      var tagsInp = ghostInput('', 'text', tagsDisplay(r.tags), '쉼표 구분');
      tagsInp.addEventListener('input', function () {
        r.tags = parseTags(tagsInp.value);
        refreshPendingBar();
      });
      tdTags.appendChild(tagsInp);
      tr.appendChild(tdTags);

      var tdSort = document.createElement('td');
      tdSort.className = 'admin-table__col-sort';
      var sortInp = ghostInput(
        'admin-inline-input--narrow',
        'number',
        String(Number.isFinite(r.sortOrder) ? r.sortOrder : 999),
        '',
      );
      sortInp.addEventListener('input', function () {
        var n = parseInt(sortInp.value, 10);
        r.sortOrder = Number.isFinite(n) ? n : 999;
        refreshPendingBar();
      });
      sortInp.addEventListener('change', function () {
        renderCatalogRows();
        refreshPendingBar();
      });
      tdSort.appendChild(sortInp);
      tr.appendChild(tdSort);

      var tdEn = document.createElement('td');
      tdEn.className = 'admin-table__col-check';
      var lblEn = document.createElement('label');
      lblEn.className = 'admin-catalog-check';
      var enCb = document.createElement('input');
      enCb.type = 'checkbox';
      enCb.className = 'admin-catalog-checkbox';
      enCb.checked = r.enabled !== false;
      enCb.title = '메인에 표시';
      enCb.addEventListener('change', function () {
        r.enabled = enCb.checked;
        refreshPendingBar();
      });
      lblEn.appendChild(enCb);
      tdEn.appendChild(lblEn);
      tr.appendChild(tdEn);

      var tdPin = document.createElement('td');
      tdPin.className = 'admin-table__col-check';
      var lblPin = document.createElement('label');
      lblPin.className = 'admin-catalog-check';
      var pinCb = document.createElement('input');
      pinCb.type = 'checkbox';
      pinCb.className = 'admin-catalog-checkbox';
      pinCb.checked = r.defaultPinned === true;
      pinCb.title = '기본 고정';
      pinCb.addEventListener('change', function () {
        r.defaultPinned = pinCb.checked;
        refreshPendingBar();
      });
      lblPin.appendChild(pinCb);
      tdPin.appendChild(lblPin);
      tr.appendChild(tdPin);

      var tdAct = document.createElement('td');
      tdAct.className = 'cell-actions admin-table__col-actions';
      var btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn btn--admin-delete';
      btnDel.textContent = '삭제';
      btnDel.addEventListener('click', function () {
        if (r._isNew) {
          catalogState.rows = catalogState.rows.filter(function (x) {
            return x !== r;
          });
          renderCatalogRows();
          refreshPendingBar();
          return;
        }
        if (
          !window.confirm(
            '앱 「' + r.appId + '」을(를) 삭제할까요? 되돌릴 수 없습니다.',
          )
        ) {
          return;
        }
        window.api
          .adminDeleteApp(r.appId)
          .then(function () {
            toast('삭제했습니다.');
            return reloadApps();
          })
          .catch(function (err) {
            toast((err && err.message) || '삭제 실패', true);
          });
      });
      tdAct.appendChild(btnDel);
      tr.appendChild(tdAct);

      body.appendChild(tr);
    });
  }

  function saveCatalog() {
    var creates = [];
    var updates = [];
    var seenNew = {};

    try {
      catalogState.rows.forEach(function (r) {
        if (r._isNew) {
          if (serializeComparable(r) === EMPTY_NEW_SIG) return;
          var nid = String(r.appId || '').trim();
          if (!nid) {
            toast('새 행의 앱 ID를 입력하세요.', true);
            throw new Error('validation');
          }
          if (seenNew[nid]) {
            toast('같은 화면에 중복된 새 앱 ID가 있습니다.', true);
            throw new Error('validation');
          }
          seenNew[nid] = true;
          if (catalogState.baselineSigs[nid]) {
            toast('이미 존재하는 ID입니다: ' + nid, true);
            throw new Error('validation');
          }
          creates.push(r);
        } else if (rowDirty(r)) {
          updates.push(r);
        }
      });
    } catch (e) {
      if (e.message !== 'validation') throw e;
      return;
    }

    if (!creates.length && !updates.length) {
      refreshPendingBar();
      return;
    }

    var btn = els.btnCatalogSave;
    var btnCancel = els.btnCatalogCancel;
    if (btn) btn.disabled = true;
    if (btnCancel) btnCancel.disabled = true;

    Promise.all(
      creates
        .map(function (r) {
          return window.api.adminCreateApp({
            appId: String(r.appId).trim(),
            name: String(r.name || '').trim() || String(r.appId).trim(),
            url: String(r.url || '').trim(),
            iconUrl: String(r.iconUrl || '').trim(),
            category: String(r.category || '').trim() || 'misc',
            tags: Array.isArray(r.tags) ? r.tags : [],
            enabled: r.enabled !== false,
            defaultPinned: r.defaultPinned === true,
            sortOrder: Number.isFinite(r.sortOrder) ? r.sortOrder : 999,
          });
        })
        .concat(
          updates.map(function (r) {
            return window.api.adminUpdateApp(r.appId, {
              name: String(r.name || '').trim() || r.appId,
              url: String(r.url || '').trim(),
              iconUrl: String(r.iconUrl || '').trim(),
              category: String(r.category || '').trim() || 'misc',
              tags: Array.isArray(r.tags) ? r.tags : [],
              enabled: r.enabled !== false,
              defaultPinned: r.defaultPinned === true,
              sortOrder: Number.isFinite(r.sortOrder) ? r.sortOrder : 999,
            });
          }),
        ),
    )
      .then(function () {
        toast('앱 카탈로그를 저장했습니다.');
        return reloadApps();
      })
      .catch(function (err) {
        toast((err && err.message) || '저장 실패', true);
      })
      .finally(function () {
        if (btn) btn.disabled = false;
        if (btnCancel) btnCancel.disabled = false;
      });
  }

  function reloadApps() {
    return window.api.adminListApps().then(function (apps) {
      catalogState.rows = (Array.isArray(apps) ? apps : []).map(rowFromServer);
      snapshotBaseline();
      renderCatalogRows();
      refreshPendingBar();
    });
  }

  function td(text, className) {
    var cell = document.createElement('td');
    cell.textContent = text == null ? '' : String(text);
    if (className) cell.className = className;
    return cell;
  }

  function renderUsersTable(users) {
    var body = els.usersBody;
    if (!body) return;
    body.innerHTML = '';
    var list = Array.isArray(users) ? users : [];
    list.forEach(function (u) {
      var tr = document.createElement('tr');
      tr.appendChild(td(u.userEmail || ''));
      tr.appendChild(td(u.displayName || ''));
      tr.appendChild(td(u.role || ''));
      tr.appendChild(td(u.onboarded === true ? '완료' : '대기'));
      tr.appendChild(td(u.theme || ''));
      body.appendChild(tr);
    });
  }

  function showAdmin(user) {
    if (els.userEmail) els.userEmail.textContent = user.email || '';
    els.guard.hidden = true;
    els.content.hidden = false;
    Promise.all([
      window.api.adminGetSiteConfig(),
      window.api.adminListApps(),
      window.api.adminListUsers(),
    ])
      .then(function (results) {
        var site = results[0] || {};
        fillSiteForm({
          siteTitle: site.siteTitle,
          announcement: site.announcement,
          defaultTheme: site.defaultTheme,
          maintenanceMode: site.maintenanceMode === true,
        });
        catalogState.rows = (Array.isArray(results[1]) ? results[1] : []).map(
          rowFromServer,
        );
        snapshotBaseline();
        renderCatalogRows();
        refreshPendingBar();
        renderUsersTable(results[2]);
      })
      .catch(function (err) {
        toast((err && err.message) || '데이터를 불러오지 못했습니다.', true);
      });
  }

  function showGuard() {
    els.guard.hidden = false;
    els.content.hidden = true;
  }

  function init() {
    bindEls();
    window.utils.patchNavigationAnchors(document);
    if (els.btnSiteSave)
      els.btnSiteSave.addEventListener('click', function () {
        saveSiteConfig();
      });
    if (els.btnCatalogSave)
      els.btnCatalogSave.addEventListener('click', function () {
        saveCatalog();
      });
    if (els.btnCatalogCancel)
      els.btnCatalogCancel.addEventListener('click', function () {
        if (!anyCatalogDirty()) return;
        restoreCatalogBaseline();
      });
    if (els.btnAddRow)
      els.btnAddRow.addEventListener('click', function () {
        catalogState.rows.push(newBlankRow());
        renderCatalogRows();
        refreshPendingBar();
      });

    window.api
      .getCurrentUser()
      .then(function (user) {
        if (!user || !user.isAdmin) {
          showGuard();
          return;
        }
        showAdmin(user);
      })
      .catch(function () {
        showGuard();
      });
  }

  if (window.appRouter && typeof window.appRouter.register === 'function') {
    window.appRouter.register('admin', init);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
