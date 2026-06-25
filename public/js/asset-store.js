/* global window, indexedDB, Blob, FileReader, URL */
(function () {
  'use strict';

  var DB_NAME = 'mainsite.assets.v1';
  var STORE = 'assets';
  var dbPromise = null;
  var objectUrls = Object.create(null);

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('IndexedDB open failed'));
      };
    });
    return dbPromise;
  }

  function tx(mode, run) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode);
        var store = t.objectStore(STORE);
        var result;
        t.oncomplete = function () {
          resolve(result);
        };
        t.onerror = function () {
          reject(t.error || new Error('IndexedDB transaction failed'));
        };
        result = run(store);
      });
    });
  }

  function dataUrlToBlob(dataUrl) {
    var m = String(dataUrl || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/);
    if (!m) return Promise.reject(new Error('A data URL is required.'));
    var mime = m[1] || 'application/octet-stream';
    var payload = m[3] || '';
    var binary = m[2] ? atob(payload) : decodeURIComponent(payload);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return Promise.resolve(new Blob([bytes], { type: mime }));
  }

  function putBlob(key, blob, meta) {
    if (!key || !blob) return Promise.reject(new Error('Asset key/blob is required.'));
    if (objectUrls[key]) {
      URL.revokeObjectURL(objectUrls[key]);
      delete objectUrls[key];
    }
    var row = Object.assign({}, meta || {}, {
      key: key,
      blob: blob,
      contentType: blob.type || (meta && meta.contentType) || '',
      size: blob.size || 0,
      updatedAt: new Date().toISOString(),
    });
    return tx('readwrite', function (store) {
      store.put(row);
      return row;
    });
  }

  function get(key) {
    if (!key) return Promise.resolve(null);
    return tx('readonly', function (store) {
      return new Promise(function (resolve, reject) {
        var req = store.get(key);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          reject(req.error || new Error('IndexedDB get failed'));
        };
      });
    });
  }

  function getObjectUrl(key) {
    if (!key) return Promise.resolve('');
    if (objectUrls[key]) return Promise.resolve(objectUrls[key]);
    return get(key).then(function (row) {
      if (!row || !row.blob) return '';
      var u = URL.createObjectURL(row.blob);
      objectUrls[key] = u;
      return u;
    });
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(String(reader.result || ''));
      };
      reader.onerror = function () {
        reject(reader.error || new Error('FileReader failed'));
      };
      reader.readAsDataURL(blob);
    });
  }

  function remove(key) {
    if (!key) return Promise.resolve();
    if (objectUrls[key]) {
      URL.revokeObjectURL(objectUrls[key]);
      delete objectUrls[key];
    }
    return tx('readwrite', function (store) {
      store.delete(key);
    });
  }

  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(function () {});
  }

  window.assetStore = {
    putBlob: putBlob,
    putDataUrl: function (key, dataUrl, meta) {
      return dataUrlToBlob(dataUrl).then(function (blob) {
        return putBlob(key, blob, meta);
      });
    },
    get: get,
    getDataUrl: function (key) {
      return get(key).then(function (row) {
        if (!row || !row.blob) return '';
        return blobToDataUrl(row.blob);
      });
    },
    getObjectUrl: getObjectUrl,
    delete: remove,
  };
  if (window.dispatchEvent && window.CustomEvent) {
    window.dispatchEvent(new CustomEvent('mainsite:asset-store-ready'));
  }
})();
