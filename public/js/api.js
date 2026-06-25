/* global window, google */
(function () {
  'use strict';

  /**
   * google.script.run을 Promise로 감싼 헬퍼.
   * - GAS / 로컬 shim 어느 쪽이든 동일하게 동작.
   */
  function call(fnName, args) {
    return new Promise(function (resolve, reject) {
      function invoke() {
        try {
          var runner = google.script.run
            .withSuccessHandler(resolve)
            .withFailureHandler(reject);
          runner[fnName].apply(runner, args || []);
        } catch (e) {
          reject(e);
        }
      }
      if (window.utils && typeof window.utils.whenGoogleScriptReady === 'function') {
        window.utils.whenGoogleScriptReady(invoke);
      } else {
        invoke();
      }
    });
  }

  function notifyBootstrap(data) {
    if (window.cloudSync && typeof window.cloudSync.onBootstrap === 'function') {
      window.cloudSync.onBootstrap(data);
    }
    return data;
  }

  function notifyLocalWrite(fnName, result, options) {
    if (window.cloudSync && typeof window.cloudSync.onLocalWrite === 'function') {
      window.cloudSync.onLocalWrite(fnName, options || {});
    }
    return result;
  }

  function syncedCall(fnName, args, options) {
    return call(fnName, args).then(function (result) {
      return notifyLocalWrite(fnName, result, options);
    });
  }

  var api = {
    getBootstrap: function () {
      return call('getBootstrap').then(notifyBootstrap);
    },
    listApps: function () {
      return call('listApps');
    },
    searchApps: function (query) {
      return call('searchApps', [query]);
    },
    getAppById: function (appId) {
      return call('getAppById', [appId]);
    },
    fetchIconData: function (iconUrl) {
      return call('fetchIconData', [iconUrl]);
    },
    createUserApp: function (input) {
      return syncedCall('createUserApp', [input || {}]);
    },

    getCurrentUser: function () {
      return call('getCurrentUser');
    },
    recordAppLaunch: function (appId) {
      return call('recordAppLaunch', [appId]);
    },
    updateUserSettings: function (patch, options) {
      return syncedCall('updateUserSettings', [patch], options);
    },
    completeOnboarding: function (initial) {
      return syncedCall('completeOnboarding', [initial]);
    },
    resetOnboarding: function () {
      return syncedCall('resetOnboarding');
    },

    getUserLayout: function () {
      return call('getUserLayout');
    },
    saveUserLayout: function (items, options) {
      return syncedCall('saveUserLayout', [items], options);
    },

    adminListApps: function () {
      return call('adminListApps');
    },
    adminCreateApp: function (input) {
      return call('adminCreateApp', [input]);
    },
    adminUpdateApp: function (appId, patch) {
      return call('adminUpdateApp', [appId, patch]);
    },
    adminDeleteApp: function (appId) {
      return call('adminDeleteApp', [appId]);
    },
    adminListUsers: function () {
      return call('adminListUsers');
    },
    adminGetSiteConfig: function () {
      return call('adminGetSiteConfig');
    },
    adminSetSiteConfig: function (key, value) {
      return call('adminSetSiteConfig', [key, value]);
    },

    listWidgetCatalog: function () {
      return call('listWidgetCatalog');
    },
    getMealData: function (opts) {
      return call('getMealData', [opts || {}]);
    },
    getMealWeekData: function () {
      return call('getMealWeekData', []);
    },
    setWidgetVisibility: function (widgetId, visible) {
      return call('setWidgetVisibility', [widgetId, visible]);
    },

    uploadBackground: function (dataUrl, name, originalDataUrl) {
      if (dataUrl && typeof dataUrl === 'object') {
        return syncedCall('uploadBackground', [dataUrl]);
      }
      return syncedCall('uploadBackground', [
        {
          dataUrl: dataUrl,
          name: name || '',
          originalDataUrl: originalDataUrl || '',
        },
      ]);
    },
    removeBackground: function () {
      return syncedCall('removeBackground');
    },
    setCurrentUserEmail: function (email) {
      return call('setCurrentUserEmail', [email]);
    },
    exportCloudManifest: function () {
      return call('exportCloudManifest');
    },
    importCloudManifest: function (manifest) {
      return call('importCloudManifest', [manifest]);
    },
  };

  window.api = api;
})();
