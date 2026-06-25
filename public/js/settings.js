/* global window, document */
(function () {
  'use strict';

  var $ = window.utils.$;
  var $$ = window.utils.$$;
  var debounce = window.utils.debounce;

  var state = {
    user: null,
    /**
     * 현재 폼에서 수정 중인 값들 (서버 아직 미저장).
     * 여기 값이 하나라도 있으면 pending bar 표시.
     */
    draft: {},
    /**
     * 저장 직전 user 값 스냅샷 (취소 시 롤백용).
     */
    baseline: null,
    /** 앱/위젯 스타일 (desktopChrome 복사본) */
    chromeDraft: null,
  };

  function init() {
    bindNameField();
    bindThemeToggle();
    bindSettingsTabs();
    bindCloudSyncSection();
    bindDesktopChromeSection();
    bindPendingBar();
    bindActions();
    bindSettingsBackupFile();
    bindBackground();
    bindRouteRefresh();

    window.boot.subscribe(function (s) {
      if (s.error && !s.data) {
        alert('설정을 불러오지 못했어요. 새로고침 해 주세요.');
        return;
      }
      if (!s.data) return;
      // dirty 상태에서 서버 데이터가 다시 들어와도 폼을 덮어쓰지 않는다.
      if (isDirty()) return;
      onBootstrap(s.data);
    });
    window.utils.patchNavigationAnchors(document);
    window.boot.load();
  }

  function bindRouteRefresh() {
    document.addEventListener('mainsite:route', function (e) {
      if (!e.detail || e.detail.page !== 'settings') return;
      if (state.user && !isDirty()) onBootstrap({ user: state.user });
    });
  }

  function onBootstrap(data) {
    var user = data.user || {};
    state.user = user;
    state.baseline = Object.assign({}, user);
    state.draft = {};
    refreshPendingBar();

    fillAccount(user);

    var nameInput = $('[data-name]');
    if (nameInput && nameInput !== document.activeElement) {
      nameInput.value = user.displayName || '';
    }

    var theme = user.theme || 'light';
    syncThemeToggleUI(theme);

    renderBackgroundUI(user);
    syncChromeDraftFromUser(user);
    // 라우팅으로 재방문 시 팔레트가 이미 빌드돼 있으므로 active 만 갱신한다.
    // 첫 방문이면 _buildOrUpdatePalette 가 자동으로 빌드한다.
    renderDesktopChromeControls();
  }

  // ---------- Dirty / Pending Bar ----------

  function isDirty() {
    return Object.keys(state.draft).length > 0;
  }

  /** draft에 값을 적고 pending bar 갱신. */
  function setDraft(patch) {
    Object.assign(state.draft, patch);
    // boot 캐시에는 즉시 반영해 다른 페이지에서도 일관성 유지.
    if (window.boot && window.boot.mutateUser) {
      window.boot.mutateUser(patch, { revalidate: false });
    }
    if (state.user) Object.assign(state.user, patch);
    refreshPendingBar();
  }

  function refreshPendingBar() {
    var bar = $('[data-settings-pending]');
    if (!bar) return;
    var dirty = isDirty();
    bar.hidden = !dirty;
    bar.classList.toggle('settings-pending-bar--show', dirty);
  }

  function bindPendingBar() {
    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.dataset.action;

      if (action === 'settings-save') {
        commitDraft();
        return;
      }
      if (action === 'settings-cancel') {
        cancelDraft();
        return;
      }
    });
  }

  function commitDraft() {
    if (!isDirty()) return;
    var patch = Object.assign({}, state.draft);
    state.draft = {};
    state.baseline = Object.assign({}, state.user);
    refreshPendingBar();

    if (!state.user || !state.user.email) {
      toast(
        (state.user && state.user.authMessage) ||
          '이메일을 확인할 수 없습니다. 앱스 스크립트 배포 설정을 확인해 주세요.',
        true,
      );
      return;
    }
    window.api.updateUserSettings(patch).then(
      function () {
        toast('설정을 저장했어요');
      },
      function (err) {
        toast(
          '저장 실패: ' + ((err && err.message) || '알 수 없는 오류'),
          true,
        );
      },
    );
  }

  function cancelDraft() {
    if (!state.baseline) return;
    var rollback = Object.assign({}, state.baseline);
    state.draft = {};
    state.user = rollback;
    if (window.boot && window.boot.mutateUser) {
      window.boot.mutateUser(rollback, { revalidate: false });
    }
    refreshPendingBar();
    // 폼 원상복구
    var nameInput = $('[data-name]');
    if (nameInput) nameInput.value = rollback.displayName || '';
    syncThemeToggleUI(rollback.theme || 'light');
    window.theme && window.theme.set(rollback.theme || 'light');
    syncChromeDraftFromUser(rollback);
    renderDesktopChromeControls();
    toast('변경을 취소했어요');
  }

  // ---------- 설정 탭 (일반 / 앱·위젯 스타일) ----------

  function bindSettingsTabs() {
    var tabs = $$('[data-settings-tab]');
    var panels = $$('[data-settings-panel]');
    if (!tabs.length || !panels.length) return;

    tabs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-settings-tab');
        tabs.forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('settings-tab--active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        panels.forEach(function (pane) {
          pane.hidden = pane.getAttribute('data-settings-panel') !== id;
        });
      });
    });
  }

  function bindCloudSyncSection() {
    var card = $('[data-cloud-sync-card]');
    if (!card) return;
    var enabledInput = $('[data-cloud-config-enabled]', card);
    var fieldNames = [
      'apiKey',
      'authDomain',
      'projectId',
      'appId',
      'storageBucket',
    ];

    function formatStamp(iso) {
      if (!iso) return '';
      var d = new Date(iso);
      if (!Number.isFinite(d.getTime())) return '';
      return d.toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    }

    function readConfigDraft() {
      var firebase = {};
      fieldNames.forEach(function (name) {
        var input = $('[data-cloud-config-field="' + name + '"]', card);
        firebase[name] = input ? String(input.value || '').trim() : '';
      });
      return {
        enabled: !!(enabledInput && enabledInput.checked),
        provider: 'firebase',
        firebase: firebase,
      };
    }

    function renderConfigForm() {
      if (!window.cloudConfigStore || typeof window.cloudConfigStore.getConfig !== 'function') {
        return;
      }
      var cfg = window.cloudConfigStore.getConfig();
      if (enabledInput) enabledInput.checked = !!cfg.enabled;
      fieldNames.forEach(function (name) {
        var input = $('[data-cloud-config-field="' + name + '"]', card);
        if (input) input.value = (cfg.firebase && cfg.firebase[name]) || '';
      });
    }

    function renderCloudState(s) {
      s = s || {};
      var status = s.status || 'disabled';
      card.dataset.status = status;
      var title = $('[data-cloud-sync-title]');
      var message = $('[data-cloud-sync-message]');
      var user = s.user;
      if (title) {
        if (status === 'disabled') title.textContent = '로컬 전용';
        else if (status === 'not-configured') title.textContent = '설정 필요';
        else if (status === 'signed-out') title.textContent = '로그인 필요';
        else if (status === 'syncing') title.textContent = '동기화 중';
        else if (user && user.email) title.textContent = user.email;
        else title.textContent = '클라우드 연결됨';
      }
      if (message) {
        var text = s.message || '';
        var stamp = formatStamp(s.lastSyncedAt);
        if (stamp) text += (text ? ' ' : '') + '마지막 동기화 ' + stamp;
        message.textContent = text;
      }
      var disabled = status === 'disabled' || status === 'not-configured';
      ['cloud-signin', 'cloud-pull', 'cloud-push', 'cloud-signout'].forEach(function (action) {
        var btn = card.querySelector('[data-action="' + action + '"]');
        if (btn) btn.disabled = disabled || status === 'syncing';
      });
    }

    if (window.cloudSync && typeof window.cloudSync.subscribe === 'function') {
      window.cloudSync.subscribe(renderCloudState);
    } else {
      renderCloudState({ status: 'disabled', message: '클라우드 모듈을 불러오지 못했어요.' });
    }

    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn || !card.contains(btn)) return;
      var action = btn.dataset.action;
      if (action === 'cloud-signin') {
        if (!window.cloudSync) return;
        window.cloudSync.signIn().catch(function (err) {
          toast('로그인 실패: ' + ((err && err.message) || ''), true);
        });
      } else if (action === 'cloud-signout') {
        if (!window.cloudSync) return;
        window.cloudSync.signOut().catch(function (err) {
          toast('로그아웃 실패: ' + ((err && err.message) || ''), true);
        });
      } else if (action === 'cloud-push') {
        if (!window.cloudSync) return;
        window.cloudSync.pushNow('manual').then(
          function () { toast('클라우드에 저장했어요'); },
          function (err) { toast('동기화 실패: ' + ((err && err.message) || ''), true); },
        );
      } else if (action === 'cloud-pull') {
        if (!window.cloudSync) return;
        window.cloudSync.pullNow().then(
          function () { toast('서버 명세서를 확인했어요'); },
          function (err) { toast('가져오기 실패: ' + ((err && err.message) || ''), true); },
        );
      } else if (action === 'cloud-config-save') {
        if (!window.cloudConfigStore || typeof window.cloudConfigStore.saveConfig !== 'function') {
          toast('클라우드 설정 저장기를 찾지 못했어요.', true);
          return;
        }
        window.cloudConfigStore.saveConfig(readConfigDraft());
        toast('클라우드 설정을 저장했어요. 다시 불러옵니다.');
        setTimeout(function () {
          window.location.reload();
        }, 300);
      } else if (action === 'cloud-config-reset') {
        if (!window.cloudConfigStore || typeof window.cloudConfigStore.resetConfig !== 'function') {
          toast('클라우드 설정 초기화기를 찾지 못했어요.', true);
          return;
        }
        window.cloudConfigStore.resetConfig();
        toast('클라우드 설정을 초기화했어요. 다시 불러옵니다.');
        setTimeout(function () {
          window.location.reload();
        }, 300);
      }
    });

    renderConfigForm();
  }

  // ---------- 앱/위젯 스타일 ----------

  function syncChromeDraftFromUser(user) {
    var P = window.desktopChromePresets;
    if (!P) return;
    var raw = user && user.desktopChrome;
    state.chromeDraft = Object.assign(
      P.defaultChrome(),
      raw && typeof raw === 'object' ? raw : {},
    );
  }

  function applyChromePreview() {
    var P = window.desktopChromePresets;
    if (!P || !state.chromeDraft) return;
    $$('[data-chrome-preview-root]').forEach(function (stage) {
      P.applyToRoot({ desktopChrome: state.chromeDraft }, stage);
    });
  }

  function persistChrome() {
    if (!state.chromeDraft) return;
    // chrome draft 변경은 setDraft 로 pending bar에 올린다.
    setDraft({ desktopChrome: Object.assign({}, state.chromeDraft) });
  }

  /**
   * 팔레트/토글 컨트롤 렌더링.
   * - 처음 호출 시: DOM을 생성하고 이벤트 리스너를 연결한다.
   * - 이후 호출(chromeDraft 변경): active 상태만 in-place 업데이트 — DOM 재생성 없음.
   */
  function renderDesktopChromeControls() {
    var P = window.desktopChromePresets;
    if (!P || !state.chromeDraft) return;

    _buildOrUpdatePalette(
      $('[data-chrome-palette="appBg"]'),
      P.BG_PRESETS, 'bg',
      state.chromeDraft.appBg,
      function (id) { state.chromeDraft.appBg = id; _onChromePick(); },
      'appBg', 'appBgCustom', P.DEFAULT_HEX_APP_BG,
    );
    _buildOrUpdatePalette(
      $('[data-chrome-palette="widgetBg"]'),
      P.BG_PRESETS, 'bg',
      state.chromeDraft.widgetBg,
      function (id) { state.chromeDraft.widgetBg = id; _onChromePick(); },
      'widgetBg', 'widgetBgCustom', P.DEFAULT_HEX_WIDGET_BG,
    );
    _buildOrUpdatePalette(
      $('[data-chrome-palette="widgetTextColor"]'),
      P.NAME_COLOR_PRESETS, 'name',
      state.chromeDraft.widgetTextColor,
      function (id) { state.chromeDraft.widgetTextColor = id; _onChromePick(); },
      'widgetTextColor', 'widgetTextColorCustom', P.DEFAULT_HEX_WIDGET_TEXT,
    );
    _buildOrUpdatePalette(
      $('[data-chrome-palette="appNameColor"]'),
      P.NAME_COLOR_PRESETS, 'name',
      state.chromeDraft.appNameColor,
      function (id) { state.chromeDraft.appNameColor = id; _onChromePick(); },
      'appNameColor', 'appNameColorCustom', P.DEFAULT_HEX_NAME,
    );
    _buildOrUpdateWeightToggle(
      $('[data-chrome-weight]'),
      P.WEIGHTS,
      state.chromeDraft.appNameWeight,
      function (w) { state.chromeDraft.appNameWeight = w; _onChromePick(); },
    );

    applyChromePreview();
  }

  function _onChromePick() {
    applyChromePreview();
    persistChrome();
    // active 상태만 재동기화 — DOM 재생성 X
    _syncAllPaletteActive();
  }

  /**
   * 팔레트 컨테이너를 처음 방문 시 빌드하고, 이미 빌드됐으면 active 상태만 갱신.
   * data-palette-built 속성을 sentinel 로 사용.
   */
  function _buildOrUpdatePalette(container, presets, type, selectedId, onPick, idField, hexField, defaultHex) {
    if (!container) return;
    var P = window.desktopChromePresets;
    var draft = state.chromeDraft;

    if (!container.dataset.paletteBuilt) {
      // ─ 최초 빌드
      container.innerHTML = '';
      presets.forEach(function (p) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = type === 'bg' ? 'chrome-swatch' : 'chrome-swatch chrome-swatch--name';
        btn.dataset.id = p.id;
        btn.title = p.label;
        btn.setAttribute('aria-label', p.label);
        if (type === 'bg') {
          if (p.id === 'clear') btn.classList.add('chrome-swatch--clear');
          else btn.style.background = p.css;
        } else {
          if (p.mode === 'theme') btn.classList.add('chrome-swatch--theme-fg');
          else btn.style.background = p.css;
        }
        btn.addEventListener('click', function () { onPick(p.id); });
        container.appendChild(btn);
      });
      // 커스텀 컬러 셀
      _appendCustomColorSwatchOnce(container, idField, hexField, defaultHex);
      container.dataset.paletteBuilt = '1';
    }

    // active 상태 갱신 (매번)
    var btns = container.querySelectorAll('.chrome-swatch[data-id]');
    for (var i = 0; i < btns.length; i++) {
      var active = selectedId !== 'custom' && btns[i].dataset.id === selectedId;
      btns[i].classList.toggle('chrome-swatch--active', active);
      btns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    // 커스텀 버튼
    var customBtn = container.querySelector('.chrome-swatch--custom');
    if (customBtn) {
      var customActive = draft[idField] === P.CUSTOM_ID;
      customBtn.classList.toggle('chrome-swatch--active', customActive);
      customBtn.setAttribute('aria-pressed', customActive ? 'true' : 'false');
      var hx = P.normalizeHex6(draft[hexField] || defaultHex, defaultHex);
      customBtn.style.setProperty('--chrome-custom-fill', hx);
      var inp = container.querySelector('.chrome-color-input');
      if (inp && inp !== document.activeElement) inp.value = hx;
    }
  }

  function _appendCustomColorSwatchOnce(container, idField, hexField, defaultHex) {
    if (!container || !state.chromeDraft) return;
    var P = window.desktopChromePresets;
    var customId = P.CUSTOM_ID;

    var wrap = document.createElement('div');
    wrap.className = 'chrome-custom-cell';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chrome-swatch chrome-swatch--custom';
    btn.title = '사용자 지정 색';
    btn.setAttribute('aria-label', '사용자 지정 색');
    var hx = P.normalizeHex6(
      state.chromeDraft[hexField] || defaultHex,
      defaultHex,
    );
    btn.style.setProperty('--chrome-custom-fill', hx);

    var input = document.createElement('input');
    input.type = 'color';
    input.className = 'chrome-color-input';
    input.value = hx;
    input.setAttribute('aria-label', '색 선택');

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      input.click();
    });

    function syncCustomFromPicker(shouldPersist) {
      if (!state.chromeDraft) return;
      state.chromeDraft[idField] = customId;
      state.chromeDraft[hexField] = P.normalizeHex6(input.value, defaultHex);
      btn.style.setProperty(
        '--chrome-custom-fill',
        state.chromeDraft[hexField],
      );
      applyChromePreview();
      if (shouldPersist) {
        persistChrome();
        _syncAllPaletteActive();
      }
    }

    input.addEventListener('input', function () {
      syncCustomFromPicker(true);
    });
    input.addEventListener('change', function () {
      syncCustomFromPicker(true);
    });

    wrap.appendChild(btn);
    wrap.appendChild(input);
    container.appendChild(wrap);
  }

  function _buildOrUpdateWeightToggle(container, weights, selected, onPick) {
    if (!container) return;
    if (!container.dataset.paletteBuilt) {
      container.innerHTML = '';
      weights.forEach(function (w) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chrome-weight-btn';
        btn.dataset.weight = String(w);
        btn.textContent = String(w);
        btn.addEventListener('click', function () { onPick(w); });
        container.appendChild(btn);
      });
      container.dataset.paletteBuilt = '1';
    }
    var btns = container.querySelectorAll('.chrome-weight-btn');
    for (var i = 0; i < btns.length; i++) {
      var active = Number(btns[i].dataset.weight) === selected;
      btns[i].classList.toggle('chrome-weight-btn--active', active);
      btns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  /** 모든 팔레트의 active 상태를 현재 chromeDraft 기준으로 동기화 (DOM 재생성 없음). */
  function _syncAllPaletteActive() {
    if (!state.chromeDraft) return;
    var P = window.desktopChromePresets;
    if (!P) return;

    function syncPal(attr, selectedId, idField, hexField, defaultHex) {
      var container = $('[data-chrome-palette="' + attr + '"]');
      if (!container) return;
      var btns = container.querySelectorAll('.chrome-swatch[data-id]');
      for (var i = 0; i < btns.length; i++) {
        var active = selectedId !== 'custom' && btns[i].dataset.id === selectedId;
        btns[i].classList.toggle('chrome-swatch--active', active);
        btns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      var customBtn = container.querySelector('.chrome-swatch--custom');
      if (customBtn) {
        var customActive = state.chromeDraft[idField] === P.CUSTOM_ID;
        customBtn.classList.toggle('chrome-swatch--active', customActive);
        customBtn.setAttribute('aria-pressed', customActive ? 'true' : 'false');
        var hx = P.normalizeHex6(state.chromeDraft[hexField] || defaultHex, defaultHex);
        customBtn.style.setProperty('--chrome-custom-fill', hx);
      }
    }

    syncPal('appBg', state.chromeDraft.appBg, 'appBg', 'appBgCustom', P.DEFAULT_HEX_APP_BG);
    syncPal('widgetBg', state.chromeDraft.widgetBg, 'widgetBg', 'widgetBgCustom', P.DEFAULT_HEX_WIDGET_BG);
    syncPal('widgetTextColor', state.chromeDraft.widgetTextColor, 'widgetTextColor', 'widgetTextColorCustom', P.DEFAULT_HEX_WIDGET_TEXT);
    syncPal('appNameColor', state.chromeDraft.appNameColor, 'appNameColor', 'appNameColorCustom', P.DEFAULT_HEX_NAME);

    var wt = $('[data-chrome-weight]');
    if (wt) {
      var wBtns = wt.querySelectorAll('.chrome-weight-btn');
      for (var j = 0; j < wBtns.length; j++) {
        var wa = Number(wBtns[j].dataset.weight) === state.chromeDraft.appNameWeight;
        wBtns[j].classList.toggle('chrome-weight-btn--active', wa);
        wBtns[j].setAttribute('aria-pressed', wa ? 'true' : 'false');
      }
    }
  }

  // (구형 함수 이름으로 내부 호환 — 지금은 _buildOrUpdatePalette 로 통합됨)
  function fillBgPalette() {}
  function fillNamePalette() {}
  function fillWeightToggle() {}
  function appendCustomColorSwatch() {}

  function bindDesktopChromeSection() {
    /* 렌더는 onBootstrap 에서 */
  }

  function fillAccount(user) {
    var avatar = $('[data-account-avatar]');
    var name = $('[data-account-name]');
    var email = $('[data-account-email]');
    if (!avatar || !name || !email) return;
    avatar.textContent = window.utils.initials(user.displayName || user.email);
    name.textContent = user.displayName || user.email || '게스트';
    email.textContent = user.email || '';
  }

  // ---------- 표시 이름 ----------

  function bindNameField() {
    var input = $('[data-name]');
    if (!input) return;
    var markDirty = debounce(function () {
      var value = input.value.trim();
      var current = (state.user && state.user.displayName) || '';
      var baseline = (state.baseline && state.baseline.displayName) || '';
      // baseline 과 같으면 draft 에서 제거(취소 효과), 다르면 등록.
      if (value === baseline) {
        delete state.draft.displayName;
        if (state.user) state.user.displayName = value;
        if (window.boot && window.boot.mutateUser) {
          window.boot.mutateUser({ displayName: value }, { revalidate: false });
        }
        refreshPendingBar();
      } else {
        setDraft({ displayName: value });
      }
      void current;
    }, 250);
    input.addEventListener('input', markDirty);
    input.addEventListener('blur', markDirty.flush ? markDirty.flush : markDirty);
  }

  // ---------- 테마 ----------

  function bindThemeToggle() {
    var toggle = $('[data-theme-toggle]');
    if (!toggle) return;
    toggle.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-theme-value]');
      if (!btn) return;
      var value = btn.dataset.themeValue;
      if (window.theme.valid.indexOf(value) < 0) return;
      // 즉시 미리보기
      window.theme.set(value);
      syncThemeToggleUI(value);
      var baselineTheme = (state.baseline && state.baseline.theme) || 'light';
      if (value === baselineTheme) {
        delete state.draft.theme;
        if (state.user) state.user.theme = value;
        if (window.boot && window.boot.mutateUser) {
          window.boot.mutateUser({ theme: value }, { revalidate: false });
        }
        refreshPendingBar();
      } else {
        setDraft({ theme: value });
      }
    });
  }

  function syncThemeToggleUI(activeValue) {
    $$('[data-theme-value]').forEach(function (btn) {
      btn.classList.toggle(
        'theme-toggle__btn--active',
        btn.dataset.themeValue === activeValue,
      );
    });
  }

  // ---------- 직접 저장 (배경·백업 복구 등 확인 후 즉시 서버 저장이 필요한 경로) ----------

  function saveSettingsDirect(patch, successMessage) {
    if (!state.user || !state.user.email) {
      toast(
        (state.user && state.user.authMessage) ||
          '현재 접속한 사용자의 이메일을 확인할 수 없습니다. Apps Script 웹앱 배포 설정을 확인해 주세요.',
        true,
      );
      return;
    }
    var prevUser = state.user ? Object.assign({}, state.user) : null;
    window.boot.mutateUser(patch, { revalidate: false });
    if (state.user) Object.assign(state.user, patch);

    window.api.updateUserSettings(patch).then(
      function () {
        if (successMessage) toast(successMessage);
      },
      function (err) {
        if (prevUser) {
          window.boot.mutateUser(prevUser, { revalidate: false });
          state.user = prevUser;
        }
        toast(
          '저장 실패: ' + ((err && err.message) || '알 수 없는 오류'),
          true,
        );
      },
    );
  }

  // ---------- 배경화면 ----------

  function renderBackgroundUI(user) {
    var url = user.backgroundUrl || '';
    var thumbBtn = $('[data-bg-card-thumb]');
    var thumbImg = $('[data-bg-thumb-img]');
    var hint = document.querySelector('[data-bg-edit-hint]');
    var actions = $('[data-bg-card-actions]');

    if (thumbBtn) {
      thumbBtn.hidden = false;
      thumbBtn.classList.toggle('bg-card__thumb--empty', !url);
    }
    if (thumbImg) {
      if (url) {
        if (
          isIdbRef(url) &&
          window.assetStore &&
          typeof window.assetStore.getObjectUrl === 'function'
        ) {
          window.assetStore.getObjectUrl(stripIdbRef(url)).then(function (resolved) {
            if (!resolved) {
              thumbImg.removeAttribute('src');
              thumbImg.hidden = true;
              return;
            }
            thumbImg.src = resolved;
            thumbImg.hidden = false;
          });
        } else {
          thumbImg.src = url;
          thumbImg.hidden = false;
        }
      } else {
        thumbImg.removeAttribute('src');
        thumbImg.hidden = true;
      }
    }
    if (hint) {
      hint.textContent = url ? '편집' : '+';
      hint.classList.toggle('bg-card__edit-hint--plus', !url);
    }
    if (actions) actions.hidden = !url;
  }

  /**
   * 배경 편집 모달 (자르기 · 효과).
   *
   * 모델:
   *   - iw,ih   : 이미지 자연 크기 (px)
   *   - sw,sh   : 모달 안에서 이미지가 표시되는 크기 (px) — 이미지의 원본 비율 유지
   *   - rx,ry   : 자르기 사각형의 stage 내 좌상단 위치 (px)
   *   - rw,rh   : 자르기 사각형 크기 (px) — vRatio 비율 고정
   *   - vRatio  : 뷰포트 비율 (window.innerWidth / window.innerHeight)
   *
   * 출력 (canvas):
   *   scale = iw / sw
   *   sx = rx * scale, sy = ry * scale
   *   sw_src = rw * scale, sh_src = rh * scale
   */
  var bgEditor = (function () {
    var bge = {
      open: false,
      fileForUpload: null,
      blobUrl: '',
      onClose: null,
      img: null,
      imgSrc: '',
      iw: 0,
      ih: 0,
      sw: 0,
      sh: 0,
      rx: 0,
      ry: 0,
      rw: 0,
      rh: 0,
      rectMaxW: 0,
      rectMaxH: 0,
      rectMinW: 0,
      rectMinH: 0,
      sizeFactor: 1,
      vRatio: 16 / 9,
      imageDirty: false,
      cropDirty: false,
      busy: false,
      blur: 0,
      brightness: 1,
      overlay: 0,
      drag: null,
      keyHandler: null,
      resizeRaf: 0,
    };

    function el(sel) {
      return document.querySelector(sel);
    }

    function clamp(n, a, b) {
      return n < a ? a : n > b ? b : n;
    }

    function gcd(a, b) {
      while (b) {
        var t = b;
        b = a % b;
        a = t;
      }
      return a;
    }

    // ---------- 렌더 ----------

    function applyRect() {
      var rect = el('[data-bg-editor-crop-rect]');
      if (!rect) return;
      rect.style.left = bge.rx + 'px';
      rect.style.top = bge.ry + 'px';
      rect.style.width = bge.rw + 'px';
      rect.style.height = bge.rh + 'px';
      var preview = el('[data-bg-editor-preview]');
      if (preview) {
        // 사각형 안에 이미지의 해당 부위만 보이도록 background-position 음수 오프셋
        preview.style.backgroundSize = bge.sw + 'px ' + bge.sh + 'px';
        preview.style.backgroundPosition = -bge.rx + 'px ' + -bge.ry + 'px';
      }
    }

    function clampRect() {
      bge.rw = clamp(bge.rw, bge.rectMinW, bge.rectMaxW);
      bge.rh = clamp(bge.rh, bge.rectMinH, bge.rectMaxH);
      bge.rx = clamp(bge.rx, 0, Math.max(0, bge.sw - bge.rw));
      bge.ry = clamp(bge.ry, 0, Math.max(0, bge.sh - bge.rh));
    }

    function applyEffects() {
      var rect = el('[data-bg-editor-crop-rect]');
      if (!rect) return;
      rect.style.setProperty('--bge-blur', bge.blur + 'px');
      rect.style.setProperty('--bge-brightness', String(bge.brightness));
      rect.style.setProperty('--bge-overlay', String(bge.overlay));
      rect.setAttribute('data-blurred', bge.blur > 0 ? '1' : '0');
      el('[data-bg-editor-blur-value]').textContent = String(bge.blur);
      el('[data-bg-editor-brightness-value]').textContent =
        bge.brightness.toFixed(2);
      el('[data-bg-editor-overlay-value]').textContent = bge.overlay.toFixed(2);
    }

    function updateSizeUI() {
      var label = el('[data-bg-editor-size-value]');
      var slider = el('[data-bg-editor-size]');
      if (label) label.textContent = Math.round(bge.sizeFactor * 100) + '%';
      if (slider && document.activeElement !== slider) {
        slider.value = String(bge.sizeFactor);
      }
    }

    function setBusy(busy) {
      bge.busy = !!busy;
      var modal = el('[data-bg-editor]');
      var applyBtn = el('[data-action="bg-editor-apply"]');
      var cancelBtn = el('[data-action="bg-editor-cancel"]');
      var pickBtn = el('[data-action="bg-editor-pick"]');
      if (modal) modal.setAttribute('data-busy', bge.busy ? '1' : '0');
      if (applyBtn) {
        if (!applyBtn.dataset.defaultLabel) {
          applyBtn.dataset.defaultLabel = applyBtn.textContent || '완료';
        }
        applyBtn.disabled = bge.busy;
        applyBtn.classList.toggle('is-loading', bge.busy);
        applyBtn.textContent = bge.busy
          ? '저장 중'
          : applyBtn.dataset.defaultLabel;
      }
      if (cancelBtn) cancelBtn.disabled = bge.busy;
      if (pickBtn) pickBtn.disabled = bge.busy;
    }

    function setSizeFactor(f, anchor) {
      var newFactor = clamp(f, 0.2, 1);
      var newW = bge.rectMaxW * newFactor;
      var newH = bge.rectMaxH * newFactor;
      // anchor (커서) 위치를 화면 좌표에 고정한 채 크기 변경 (없으면 중심 고정)
      var ax =
        anchor && Number.isFinite(anchor.x) ? anchor.x : bge.rx + bge.rw / 2;
      var ay =
        anchor && Number.isFinite(anchor.y) ? anchor.y : bge.ry + bge.rh / 2;
      var fx = (ax - bge.rx) / Math.max(bge.rw, 1);
      var fy = (ay - bge.ry) / Math.max(bge.rh, 1);
      bge.rw = newW;
      bge.rh = newH;
      bge.rx = ax - newW * fx;
      bge.ry = ay - newH * fy;
      bge.sizeFactor = newFactor;
      clampRect();
      applyRect();
      updateSizeUI();
    }

    function pickRatio() {
      var w = window.innerWidth;
      var h = window.innerHeight;
      bge.vRatio = w / h;
      var label = el('[data-bg-editor-ratio]');
      if (label) {
        var g = gcd(w, h);
        label.textContent = w / g + ':' + h / g;
      }
    }

    /**
     * stage 표시 크기를 이미지의 자연 비율에 맞추되, 모달 폭/높이 한도 안에 들어가게 한다.
     */
    function fitStageToImage() {
      var stage = el('[data-bg-editor-stage]');
      var wrap = stage.parentElement;
      var maxW = wrap.clientWidth;
      var maxH = Math.min(window.innerHeight * 0.6, 520);
      var aspect = bge.iw / bge.ih;
      var w = maxW;
      var h = w / aspect;
      if (h > maxH) {
        h = maxH;
        w = h * aspect;
      }
      bge.sw = Math.max(1, Math.floor(w));
      bge.sh = Math.max(1, Math.floor(h));
      stage.style.width = bge.sw + 'px';
      stage.style.height = bge.sh + 'px';
    }

    function computeRectMax() {
      // 뷰포트 비율로 stage 안에 들어가는 최대 사각형
      if (bge.sw / bge.sh >= bge.vRatio) {
        bge.rectMaxH = bge.sh;
        bge.rectMaxW = bge.sh * bge.vRatio;
      } else {
        bge.rectMaxW = bge.sw;
        bge.rectMaxH = bge.sw / bge.vRatio;
      }
      bge.rectMinW = bge.rectMaxW * 0.2;
      bge.rectMinH = bge.rectMaxH * 0.2;
    }

    function initLayout(resetRect) {
      pickRatio();
      fitStageToImage();
      computeRectMax();
      var preview = el('[data-bg-editor-preview]');
      if (preview) {
        preview.style.backgroundImage = 'url("' + bge.imgSrc + '")';
      }
      if (resetRect) {
        bge.sizeFactor = 1;
        bge.rw = bge.rectMaxW;
        bge.rh = bge.rectMaxH;
        bge.rx = (bge.sw - bge.rw) / 2;
        bge.ry = (bge.sh - bge.rh) / 2;
      } else {
        bge.rw = bge.rectMaxW * bge.sizeFactor;
        bge.rh = bge.rectMaxH * bge.sizeFactor;
      }
      clampRect();
      applyRect();
      applyEffects();
      updateSizeUI();
    }

    function bindEvents() {
      var rect = el('[data-bg-editor-crop-rect]');
      rect.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);

      var stage = el('[data-bg-editor-stage]');
      stage.addEventListener('wheel', onWheel, { passive: false });

      el('[data-bg-editor-size]').addEventListener('input', function (e) {
        setSizeFactor(Number(e.target.value));
        bge.cropDirty = true;
      });
      el('[data-bg-editor-blur]').addEventListener('input', function (e) {
        bge.blur = clamp(Number(e.target.value) | 0, 0, 20);
        applyEffects();
      });
      el('[data-bg-editor-brightness]').addEventListener('input', function (e) {
        bge.brightness = clamp(Number(e.target.value), 0.3, 1.2);
        applyEffects();
      });
      el('[data-bg-editor-overlay]').addEventListener('input', function (e) {
        bge.overlay = clamp(Number(e.target.value), 0, 0.85);
        applyEffects();
      });

      bge.keyHandler = function (ev) {
        if (ev.key === 'Escape' && !bge.busy) close(false);
      };
      window.addEventListener('keydown', bge.keyHandler);
      window.addEventListener('resize', onResize);
    }

    function unbindEvents() {
      var rect = el('[data-bg-editor-crop-rect]');
      if (rect) rect.removeEventListener('pointerdown', onPointerDown);
      var stage = el('[data-bg-editor-stage]');
      if (stage) stage.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (bge.keyHandler) {
        window.removeEventListener('keydown', bge.keyHandler);
        bge.keyHandler = null;
      }
      window.removeEventListener('resize', onResize);
    }

    function onResize() {
      cancelAnimationFrame(bge.resizeRaf);
      bge.resizeRaf = requestAnimationFrame(function () {
        if (!bge.open || !bge.iw) return;
        var oldSw = bge.sw;
        var oldSh = bge.sh;
        fitStageToImage();
        computeRectMax();
        var rxRatio = oldSw ? bge.rx / oldSw : 0;
        var ryRatio = oldSh ? bge.ry / oldSh : 0;
        bge.rw = bge.rectMaxW * bge.sizeFactor;
        bge.rh = bge.rectMaxH * bge.sizeFactor;
        bge.rx = rxRatio * bge.sw;
        bge.ry = ryRatio * bge.sh;
        clampRect();
        applyRect();
        updateSizeUI();
      });
    }

    function onPointerDown(e) {
      if (bge.busy) return;
      var rect = el('[data-bg-editor-crop-rect]');
      var handle = e.target.closest('[data-bg-editor-crop-handle]');
      rect.setAttribute('data-dragging', '1');
      rect.setPointerCapture && rect.setPointerCapture(e.pointerId);
      e.preventDefault();
      if (handle && rect.contains(handle)) {
        bge.drag = {
          mode: 'resize',
          centerX: bge.rx + bge.rw / 2,
          centerY: bge.ry + bge.rh / 2,
        };
      } else {
        bge.drag = {
          mode: 'move',
          sx: e.clientX,
          sy: e.clientY,
          baseRx: bge.rx,
          baseRy: bge.ry,
        };
      }
    }

    function onPointerMove(e) {
      if (!bge.drag) return;
      if (bge.drag.mode === 'resize') {
        resizeFromPointer(e);
      } else {
        bge.rx = bge.drag.baseRx + (e.clientX - bge.drag.sx);
        bge.ry = bge.drag.baseRy + (e.clientY - bge.drag.sy);
        clampRect();
        applyRect();
      }
      bge.cropDirty = true;
    }

    function resizeFromPointer(e) {
      var stage = el('[data-bg-editor-stage]');
      var stageRect = stage.getBoundingClientRect();
      var px = clamp(e.clientX - stageRect.left, 0, bge.sw);
      var py = clamp(e.clientY - stageRect.top, 0, bge.sh);
      var cx = bge.drag.centerX;
      var cy = bge.drag.centerY;
      var desiredW = Math.max(
        Math.abs(px - cx) * 2,
        Math.abs(py - cy) * 2 * bge.vRatio,
      );
      var maxByCenter = Math.min(
        cx * 2,
        (bge.sw - cx) * 2,
        cy * 2 * bge.vRatio,
        (bge.sh - cy) * 2 * bge.vRatio,
        bge.rectMaxW,
      );
      var maxW = Math.max(bge.rectMinW, maxByCenter);
      bge.rw = clamp(desiredW, bge.rectMinW, maxW);
      bge.rh = bge.rw / bge.vRatio;
      bge.rx = cx - bge.rw / 2;
      bge.ry = cy - bge.rh / 2;
      bge.sizeFactor = clamp(bge.rw / bge.rectMaxW, 0.2, 1);
      clampRect();
      applyRect();
      updateSizeUI();
    }

    function onPointerUp() {
      if (!bge.drag) return;
      bge.drag = null;
      var rect = el('[data-bg-editor-crop-rect]');
      if (rect) rect.removeAttribute('data-dragging');
    }

    function onWheel(e) {
      e.preventDefault();
      // 휠로 자르기 사각형 크기 조절. 커서 위치를 stage 내 좌표로 anchor.
      var stage = el('[data-bg-editor-stage]');
      var r = stage.getBoundingClientRect();
      var ax = e.clientX - r.left;
      var ay = e.clientY - r.top;
      var step = e.deltaY > 0 ? -0.06 : 0.06;
      setSizeFactor(bge.sizeFactor + step, { x: ax, y: ay });
      bge.cropDirty = true;
    }

    function loadImageAndInit(src, resetRect) {
      bge.imgSrc = src;
      bge.img = el('[data-bg-editor-img]');
      bge.img.onload = function () {
        bge.iw = bge.img.naturalWidth;
        bge.ih = bge.img.naturalHeight;
        requestAnimationFrame(function () {
          initLayout(resetRect);
        });
      };
      bge.img.onerror = function () {
        toast('이미지를 불러올 수 없어요', true);
        close(false);
      };
      bge.img.src = src;
    }

    function showModalAndSeedEffects() {
      var u = state.user || {};
      bge.blur = Number.isFinite(u.backgroundBlur) ? u.backgroundBlur : 0;
      bge.brightness = Number.isFinite(u.backgroundBrightness)
        ? u.backgroundBrightness
        : 1;
      bge.overlay = Number.isFinite(u.backgroundOverlay)
        ? u.backgroundOverlay
        : 0;
      el('[data-bg-editor-blur]').value = String(bge.blur);
      el('[data-bg-editor-brightness]').value = String(bge.brightness);
      el('[data-bg-editor-overlay]').value = String(bge.overlay);
      setBusy(false);
      var modal = el('[data-bg-editor]');
      modal.hidden = false;
      modal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
    }

    function openWithFile(file, onClose) {
      if (bge.open) {
        // 이미 열려있으면 이미지만 교체 (모달 내 "다른 이미지" 흐름)
        replaceFile(file);
        return;
      }
      bge.open = true;
      bge.fileForUpload = file;
      bge.onClose = onClose || null;
      bge.imageDirty = true;
      bge.cropDirty = false;
      showModalAndSeedEffects();
      bge.blobUrl = URL.createObjectURL(file);
      bindEvents();
      loadImageAndInit(bge.blobUrl, true);
    }

    function openExisting(onClose) {
      if (bge.open) return;
      var url =
        state.user && (state.user.backgroundOriginalUrl || state.user.backgroundUrl)
          ? state.user.backgroundOriginalUrl || state.user.backgroundUrl
          : '';
      if (!url) return;
      bge.open = true;
      bge.fileForUpload = null;
      bge.onClose = onClose || null;
      bge.imageDirty = false;
      bge.cropDirty = false;
      showModalAndSeedEffects();
      bindEvents();
      resolveBackgroundDataUrl(url).then(
        function (resolved) {
          if (!resolved) {
            toast('원본 배경 이미지를 찾을 수 없어요', true);
            close(false);
            return;
          }
          loadImageAndInit(resolved, true);
        },
        function () {
          toast('원본 배경 이미지를 불러올 수 없어요', true);
          close(false);
        },
      );
    }

    function replaceFile(file) {
      if (bge.blobUrl) {
        URL.revokeObjectURL(bge.blobUrl);
        bge.blobUrl = '';
      }
      bge.fileForUpload = file;
      bge.imageDirty = true;
      bge.cropDirty = false;
      bge.blobUrl = URL.createObjectURL(file);
      loadImageAndInit(bge.blobUrl, true);
    }

    function close(applied) {
      if (!bge.open) return;
      unbindEvents();
      if (bge.blobUrl) {
        URL.revokeObjectURL(bge.blobUrl);
        bge.blobUrl = '';
      }
      var modal = el('[data-bg-editor]');
      modal.hidden = true;
      modal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      var cb = bge.onClose;
      bge.open = false;
      bge.fileForUpload = null;
      bge.imageDirty = false;
      bge.cropDirty = false;
      setBusy(false);
      bge.onClose = null;
      if (cb) cb(applied);
    }

    /**
     * 현재 자르기 사각형으로 캔버스에 렌더해서 WebP dataURL 로 반환.
     * 효과(blur/brightness/overlay)는 이미지에 굽지 않는다 - 사용자 설정으로 유지.
     */
    function renderCroppedDataUrl() {
      // stage 좌표를 자연 이미지 좌표로 환산
      var scale = bge.iw / bge.sw;
      var sx = bge.rx * scale;
      var sy = bge.ry * scale;
      var sw = bge.rw * scale;
      var sh = bge.rh * scale;
      sx = clamp(sx, 0, bge.iw - 1);
      sy = clamp(sy, 0, bge.ih - 1);
      sw = Math.min(sw, bge.iw - sx);
      sh = Math.min(sh, bge.ih - sy);

      // 산출물 긴 변 상한: QHD(2560×1440) — 그 이상 해상도 텍스처는 만들지 않음
      var maxEdge = 2560;
      var dw, dh;
      if (sw >= sh) {
        dw = Math.min(sw, maxEdge);
        dh = (dw * sh) / sw;
      } else {
        dh = Math.min(sh, maxEdge);
        dw = (dh * sw) / sh;
      }
      dw = Math.round(dw);
      dh = Math.round(dh);

      var canvas = document.createElement('canvas');
      canvas.width = dw;
      canvas.height = dh;
      var ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bge.img, sx, sy, sw, sh, 0, 0, dw, dh);

      return new Promise(function (resolve, reject) {
        var encode = function (mime, q) {
          return new Promise(function (res, rej) {
            canvas.toBlob(
              function (blob) {
                if (!blob) return rej(new Error('인코딩 실패: ' + mime));
                var fr = new FileReader();
                fr.onload = function () {
                  res(String(fr.result || ''));
                };
                fr.onerror = function () {
                  rej(new Error('FileReader 실패'));
                };
                fr.readAsDataURL(blob);
              },
              mime,
              q,
            );
          });
        };
        encode('image/webp', 0.88)
          .then(function (dataUrl) {
            if (!dataUrl.startsWith('data:image/webp')) {
              return encode('image/jpeg', 0.9);
            }
            return dataUrl;
          })
          .then(resolve, reject);
      });
    }

    function getOriginalDataUrlForSave() {
      if (bge.fileForUpload) {
        return blobToDataUrl(bge.fileForUpload);
      }
      var user = state.user || {};
      if (user.backgroundOriginalUrl) {
        return resolveBackgroundDataUrl(user.backgroundOriginalUrl);
      }
      if (user.backgroundUrl) {
        return resolveBackgroundDataUrl(user.backgroundUrl);
      }
      return Promise.resolve('');
    }

    function apply() {
      if (!bge.open || !bge.img || !bge.iw || bge.busy) return;
      setBusy(true);
      var effectsPatch = {
        backgroundBlur: bge.blur,
        backgroundBrightness: bge.brightness,
        backgroundOverlay: bge.overlay,
      };
      var needsUpload = bge.imageDirty || bge.cropDirty;

      if (!needsUpload) {
        toast('저장 중...');
        // 효과만 바뀐 경우: 업로드 없이 settings 만 저장
        // 로컬 즉시 반영 후 서버 백업. 응답을 기다려 화면을 다시 그리지 않는다.
        window.boot.mutateUser(effectsPatch, { revalidate: false });
        state.user = Object.assign({}, state.user || {}, effectsPatch);
        if (window.background) window.background.sync(state.user);
        window.api.updateUserSettings(effectsPatch).then(
          function () {
            toast('적용되었어요');
            close(true);
          },
          function (err) {
            setBusy(false);
            toast('실패: ' + ((err && err.message) || ''), true);
          },
        );
        return;
      }

      var fileName = bge.fileForUpload
        ? bge.fileForUpload.name
        : 'background';
      toast('저장 중...');
      renderCroppedDataUrl()
        .then(function (dataUrl) {
          // 잘린 결과를 메인 배경에 즉시 미리보기
          if (window.background) {
            window.background.preview({
              url: dataUrl,
              blur: bge.blur,
              brightness: bge.brightness,
              overlay: bge.overlay,
            });
          }
          return getOriginalDataUrlForSave().then(function (originalDataUrl) {
            return Promise.all([
              putBackgroundAssetFromDataUrl('bg_', dataUrl, { name: fileName }),
              originalDataUrl
                ? putBackgroundAssetFromDataUrl('bg_src_', originalDataUrl, {
                    name: fileName,
                  })
                : Promise.resolve(''),
            ]).then(function (keys) {
              return Promise.all([
                window.api.uploadBackground({
                  dataUrl: 'idb:' + keys[0],
                  name: fileName,
                  originalDataUrl: keys[1] ? 'idb:' + keys[1] : '',
                  originalName: fileName,
                  size: 0,
                  contentType: '',
                }),
                window.api.updateUserSettings(effectsPatch),
                deleteBackgroundAssetRef((state.user || {}).backgroundUrl),
                deleteBackgroundAssetRef((state.user || {}).backgroundOriginalUrl),
              ]);
            });
          });
        })
        .then(
          function (results) {
            var res = results[0];
            var merged = Object.assign({}, state.user || {}, effectsPatch, {
              backgroundFileId: res.fileId,
              backgroundUrl: res.url,
              backgroundOriginalFileId: res.originalFileId || '',
              backgroundOriginalUrl: res.originalUrl || '',
            });
            if (window.background) window.background.sync(merged);
            window.boot.mutateUser(
              {
                backgroundFileId: res.fileId,
                backgroundUrl: res.url,
                backgroundOriginalFileId: res.originalFileId || '',
                backgroundOriginalUrl: res.originalUrl || '',
                backgroundBlur: bge.blur,
                backgroundBrightness: bge.brightness,
                backgroundOverlay: bge.overlay,
              },
              { revalidate: false },
            );
            state.user = merged;
            renderBackgroundUI(state.user);
            toast('배경을 적용했어요');
            close(true);
          },
          function (err) {
            setBusy(false);
            toast(
              '업로드 실패: ' + ((err && err.message) || '알 수 없는 오류'),
              true,
            );
          },
        );
    }

    document.addEventListener('click', function (e) {
      if (!bge.open) return;
      if (e.target.closest('[data-action="bg-editor-cancel"]')) {
        if (bge.busy) return;
        close(false);
        return;
      }
      if (e.target.closest('[data-action="bg-editor-apply"]')) {
        apply();
        return;
      }
      if (e.target.closest('[data-action="bg-editor-pick"]')) {
        if (bge.busy) return;
        var input = $('[data-bg-file]');
        if (input) input.click();
      }
    });

    return {
      openWithFile: openWithFile,
      openExisting: openExisting,
      close: close,
    };
  })();

  function bindBackground() {
    // 썸네일/placeholder 클릭 → 모달 오픈
    document.addEventListener('click', function (e) {
      var thumb = e.target.closest('[data-bg-card-thumb]');
      if (thumb && !thumb.hidden) {
        var bgUrl =
          state.user && state.user.backgroundUrl ? state.user.backgroundUrl : '';
        if (bgUrl) {
          bgEditor.openExisting();
        } else {
          var inputPick = $('[data-bg-file]');
          if (inputPick) inputPick.click();
        }
        return;
      }
      var remove = e.target.closest('[data-action="bg-remove"]');
      if (remove) {
        if (!window.confirm('현재 배경 이미지를 제거할까요?')) return;
        var prevBgUrl = state.user && state.user.backgroundUrl;
        var prevOriginalUrl = state.user && state.user.backgroundOriginalUrl;
        window.api.removeBackground().then(
          function (res) {
            if (res && res.user) {
              deleteBackgroundAssetRef(prevBgUrl);
              deleteBackgroundAssetRef(prevOriginalUrl);
              window.boot.mutateUser(
                {
                  backgroundFileId: '',
                  backgroundUrl: '',
                  backgroundOriginalFileId: '',
                  backgroundOriginalUrl: '',
                },
                { revalidate: false },
              );
              if (window.background) {
                window.background.sync(
                  Object.assign({}, state.user || {}, {
                    backgroundFileId: '',
                    backgroundUrl: '',
                    backgroundOriginalFileId: '',
                    backgroundOriginalUrl: '',
                  }),
                );
              }
              state.user = Object.assign({}, state.user || {}, {
                backgroundFileId: '',
                backgroundUrl: '',
                backgroundOriginalFileId: '',
                backgroundOriginalUrl: '',
              });
              renderBackgroundUI(state.user);
              toast('배경 이미지를 제거했어요');
            }
          },
          function (err) {
            toast('실패: ' + ((err && err.message) || '알 수 없는 오류'), true);
          },
        );
      }
    });

    // 파일 선택: 빈 상태 버튼 · 모달 「다른 이미지」가 공유
    var fileInput = $('[data-bg-file]');
    if (fileInput) {
      fileInput.addEventListener('change', function () {
        var f = fileInput.files && fileInput.files[0];
        // 같은 파일을 다시 선택해도 change 가 발화하도록 즉시 초기화
        fileInput.value = '';
        if (!f) return;
        if (f.size > 15 * 1024 * 1024) {
          toast('파일이 너무 커요. 15MB 이하만 가능해요.', true);
          return;
        }
        bgEditor.openWithFile(f);
      });
    }
  }

  // ---------- 설정 백업·복구 ----------

  var SETTINGS_BACKUP_VERSION = 1;

  function pickUserSettingsForBackup(user) {
    var P = window.desktopChromePresets;
    var chrome = P
      ? Object.assign(P.defaultChrome(), (user && user.desktopChrome) || {})
      : {};
    var u = user || {};
    return {
      displayName: u.displayName != null ? String(u.displayName) : '',
      theme: u.theme === 'light' ? 'light' : 'dark',
      desktopChrome: chrome,
      backgroundBlur: Number.isFinite(u.backgroundBlur) ? u.backgroundBlur : 0,
      backgroundBrightness: Number.isFinite(u.backgroundBrightness)
        ? u.backgroundBrightness
        : 1,
      backgroundOverlay: Number.isFinite(u.backgroundOverlay)
        ? u.backgroundOverlay
        : 0,
      desktopGridW: u.desktopGridW,
      desktopGridH: u.desktopGridH,
    };
  }

  function guessBgFileName(mime) {
    if (mime === 'image/png') return 'background.png';
    if (mime === 'image/webp') return 'background.webp';
    if (mime === 'image/gif') return 'background.gif';
    return 'background.jpg';
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () {
        resolve(r.result);
      };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  function isIdbRef(url) {
    return String(url || '').indexOf('idb:') === 0;
  }

  function stripIdbRef(url) {
    return String(url || '').slice(4);
  }

  function putBackgroundAssetFromDataUrl(prefix, dataUrl, meta) {
    if (!window.assetStore || typeof window.assetStore.putDataUrl !== 'function') {
      return Promise.reject(new Error('Asset store is unavailable.'));
    }
    var key =
      prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return window.assetStore.putDataUrl(key, dataUrl, meta).then(function () {
      return key;
    });
  }

  function deleteBackgroundAssetRef(url) {
    if (
      !isIdbRef(url) ||
      !window.assetStore ||
      typeof window.assetStore.delete !== 'function'
    ) {
      return Promise.resolve();
    }
    return window.assetStore.delete(stripIdbRef(url)).catch(function () {});
  }

  function resolveBackgroundDataUrl(url) {
    if (!url) return Promise.resolve('');
    if (isIdbRef(url)) {
      if (
        !window.assetStore ||
        typeof window.assetStore.getDataUrl !== 'function'
      ) {
        return Promise.resolve('');
      }
      return window.assetStore.getDataUrl(stripIdbRef(url));
    }
    if (String(url).indexOf('data:') === 0) return Promise.resolve(String(url));
    return fetch(url, { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) throw new Error('배경 이미지를 불러오지 못했습니다');
        return res.blob();
      })
      .then(blobToDataUrl);
  }

  function buildBackupPayload(user) {
    var payload = {
      chromebookMainSiteSettingsBackup: true,
      version: SETTINGS_BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      userSettings: pickUserSettingsForBackup(user),
    };

    var url = (user && user.backgroundUrl) || '';
    if (!url) {
      payload.backgroundImage = { present: false };
      return Promise.resolve(payload);
    }

    return resolveBackgroundDataUrl(url)
      .then(function (dataUrl) {
        if (!dataUrl) throw new Error('배경 이미지를 불러오지 못했습니다');
        payload.backgroundImage = {
          present: true,
          dataUrl: dataUrl,
          fileName: guessBgFileName(''),
        };
        return payload;
      })
      .catch(function () {
        /* 이미지 포함 실패 시: 파일 필드 생략 → 가져오기 시 배경 파일은 건드리지 않음 */
        return payload;
      });
  }

  function downloadJsonFile(obj, filename) {
    var text = JSON.stringify(obj, null, 2);
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    var u = URL.createObjectURL(blob);
    a.href = u;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(u);
  }

  function exportSettingsBackup() {
    var user = state.user;
    if (!user || !user.email) {
      toast('계정 정보를 불러온 뒤 다시 시도해 주세요', true);
      return;
    }
    buildBackupPayload(user).then(
      function (payload) {
        var safe =
          String(user.email || 'user')
            .replace(/@/g, '_at_')
            .replace(/[^a-zA-Z0-9._-]+/g, '_')
            .slice(0, 48) || 'user';
        downloadJsonFile(
          payload,
          'chromebook-main-settings-' + safe + '.json',
        );
        toast('백업 파일을 다운로드했어요');
      },
      function (err) {
        toast(
          '내보내기 실패: ' + ((err && err.message) || '알 수 없는 오류'),
          true,
        );
      },
    );
  }

  function sanitizeImportPatch(us) {
    if (!us || typeof us !== 'object') return {};
    var patch = {};
    if (typeof us.displayName === 'string') {
      patch.displayName = us.displayName.trim().slice(0, 240);
    }
    if (us.theme === 'dark' || us.theme === 'light') patch.theme = us.theme;
    if (us.desktopChrome != null && typeof us.desktopChrome === 'object') {
      patch.desktopChrome = us.desktopChrome;
    }
    [
      'backgroundBlur',
      'backgroundBrightness',
      'backgroundOverlay',
      'desktopGridW',
      'desktopGridH',
    ].forEach(function (k) {
      if (us[k] !== undefined && us[k] !== null && Number.isFinite(Number(us[k]))) {
        patch[k] = Number(us[k]);
      }
    });
    return patch;
  }

  function confirmAndImportBackup(data) {
    if (!data || data.chromebookMainSiteSettingsBackup !== true) {
      toast('이 사이트에서 만든 설정 백업 파일이 아니에요', true);
      return;
    }
    if (data.version !== SETTINGS_BACKUP_VERSION) {
      toast(
        '지원하지 않는 백업 버전이에요 (v' + String(data.version) + ')',
        true,
      );
      return;
    }

    var bg = data.backgroundImage;
    var patch = sanitizeImportPatch(data.userSettings || {});
    var touchedBg =
      bg &&
      ((bg.present === true &&
        typeof bg.dataUrl === 'string' &&
        bg.dataUrl.indexOf('data:') === 0) ||
        bg.present === false);
    if (!touchedBg && Object.keys(patch).length === 0) {
      toast('적용할 설정이 없습니다', true);
      return;
    }

    if (
      !window.confirm(
        '선택한 백업을 이 계정에 적용할까요? 기존 설정이 덮어씌워집니다.',
      )
    ) {
      return;
    }

    toast('복구 중…');
    Promise.resolve()
      .then(function () {
        if (bg && bg.present === true && bg.dataUrl) {
          var importedName =
            (typeof bg.fileName === 'string' && bg.fileName) ||
            'imported-background.png';
          return Promise.all([
            putBackgroundAssetFromDataUrl('bg_', bg.dataUrl, { name: importedName }),
            putBackgroundAssetFromDataUrl('bg_src_', bg.dataUrl, { name: importedName }),
          ]).then(function (keys) {
            return window.api.uploadBackground({
              dataUrl: 'idb:' + keys[0],
              name: importedName,
              originalDataUrl: 'idb:' + keys[1],
              originalName: importedName,
              size: 0,
              contentType: '',
            });
          });
        }
        if (bg && bg.present === false) {
          return window.api.removeBackground();
        }
      })
      .then(function () {
        if (Object.keys(patch).length > 0) {
          return window.api.updateUserSettings(patch);
        }
      })
      .then(function () {
        window.boot.revalidate();
        toast('설정을 복구했어요');
      })
      .catch(function (err) {
        toast(
          '복구 실패: ' + ((err && err.message) || '알 수 없는 오류'),
          true,
        );
        window.boot.revalidate();
      });
  }

  function bindSettingsBackupFile() {
    var input = $('[data-settings-backup-file]');
    if (!input) return;
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var data = JSON.parse(reader.result);
          confirmAndImportBackup(data);
        } catch (err) {
          toast(
            'JSON을 읽을 수 없어요: ' +
              ((err && err.message) || '형식 오류'),
            true,
          );
        }
      };
      reader.onerror = function () {
        toast('파일을 읽지 못했어요', true);
      };
      reader.readAsText(f, 'utf-8');
    });
  }

  // ---------- 액션 (온보딩 재실행 / 캐시 비우기) ----------

  function bindActions() {
    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.dataset.action;

      if (action === 'settings-export-backup') {
        exportSettingsBackup();
        return;
      }
      if (action === 'settings-import-backup') {
        var fin = $('[data-settings-backup-file]');
        if (fin) fin.click();
        return;
      }

      if (action === 'restart-onboarding') {
        window.api.resetOnboarding().then(
          function () {
            window.boot.invalidate();
            if (window.boot && window.boot.revalidate) window.boot.revalidate();
            if (window.appRouter && typeof window.appRouter.go === 'function') {
              window.appRouter.go('onboarding', {
                params: { force: '1' },
              });
            } else {
              window.location.assign(
                window.utils.pageHref('onboarding', { force: '1' }),
              );
            }
          },
          function (err) {
            toast(
              '실패: ' + ((err && err.message) || '알 수 없는 오류'),
              true,
            );
          },
        );
        return;
      }

      if (action === 'clear-cache') {
        if (
          !window.confirm(
            '이 브라우저에 저장된 메인사이트 캐시를 모두 지울까요?',
          )
        ) {
          return;
        }
        window.swr.clearAll();
        if (window.iconSwr && typeof window.iconSwr.clearAll === 'function') {
          window.iconSwr.clearAll();
        }
        try {
          localStorage.removeItem('mainsite.theme.v1');
        } catch (_e) {
          /* ignore */
        }
        toast('캐시를 비웠어요. 새로 불러올게요…');
        setTimeout(function () {
          window.location.reload();
        }, 600);
      }
    });
  }

  // ---------- 토스트 ----------

  var toastTimer = null;

  function toast(message, isError) {
    var el = $('[data-toast]');
    if (!el) return;
    el.hidden = false;
    el.textContent = message;
    el.classList.toggle('toast--error', !!isError);
    // 다음 프레임에서 show 클래스 추가 (트랜지션 트리거)
    requestAnimationFrame(function () {
      el.classList.add('toast--show');
    });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('toast--show');
      setTimeout(function () {
        el.hidden = true;
      }, 240);
    }, 1800);
  }

  if (window.appRouter && typeof window.appRouter.register === 'function') {
    window.appRouter.register('settings', init);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
