/* global window, localStorage */
(function () {
  'use strict';

  var STORAGE_KEY = 'mainsite.cloud-config.v1';
  var DEFAULTS = {
    enabled: false,
    provider: 'firebase',
    firebase: {
      apiKey: '',
      authDomain: '',
      projectId: '',
      appId: '',
      storageBucket: '',
    },
    sync: {
      manifestSchemaVersion: 1,
      debounceMs: 1500,
    },
  };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function mergeConfig(base, extra) {
    var next = clone(base || DEFAULTS);
    extra = extra && typeof extra === 'object' ? extra : {};
    if (extra.enabled != null) next.enabled = !!extra.enabled;
    if (extra.provider) next.provider = String(extra.provider);
    if (extra.firebase && typeof extra.firebase === 'object') {
      Object.keys(next.firebase).forEach(function (key) {
        if (extra.firebase[key] != null) {
          next.firebase[key] = String(extra.firebase[key] || '').trim();
        }
      });
    }
    if (extra.sync && typeof extra.sync === 'object') {
      if (extra.sync.manifestSchemaVersion != null) {
        next.sync.manifestSchemaVersion =
          Number(extra.sync.manifestSchemaVersion) || 1;
      }
      if (extra.sync.debounceMs != null) {
        next.sync.debounceMs = Math.max(
          250,
          Number(extra.sync.debounceMs) || DEFAULTS.sync.debounceMs,
        );
      }
    }
    return next;
  }

  function readStored() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_err) {
      return {};
    }
  }

  function writeStored(config) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  }

  function readConfig() {
    return mergeConfig(
      mergeConfig(DEFAULTS, window.mainSiteCloudConfig || {}),
      readStored(),
    );
  }

  function applyConfig(next) {
    var resolved = readConfig();
    Object.keys(window.mainSiteCloudConfig || {}).forEach(function (key) {
      delete window.mainSiteCloudConfig[key];
    });
    Object.assign(window.mainSiteCloudConfig || (window.mainSiteCloudConfig = {}), resolved);
    return window.mainSiteCloudConfig;
  }

  var initial = readConfig();
  window.mainSiteCloudConfig = initial;

  window.cloudConfigStore = {
    storageKey: STORAGE_KEY,
    getConfig: function () {
      return clone(window.mainSiteCloudConfig || initial);
    },
    saveConfig: function (patch) {
      var next = mergeConfig(DEFAULTS, patch || {});
      writeStored(next);
      Object.keys(window.mainSiteCloudConfig).forEach(function (key) {
        delete window.mainSiteCloudConfig[key];
      });
      Object.assign(window.mainSiteCloudConfig, next);
      return clone(next);
    },
    resetConfig: function () {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch (_err) {}
      var next = mergeConfig(DEFAULTS, {});
      Object.keys(window.mainSiteCloudConfig).forEach(function (key) {
        delete window.mainSiteCloudConfig[key];
      });
      Object.assign(window.mainSiteCloudConfig, next);
      return clone(next);
    },
    reload: function () {
      return applyConfig(readConfig());
    },
  };
})();
