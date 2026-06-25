/* global window, google */
(function () {
  'use strict';

  var cfg = window.mainSiteCloudConfig || {};
  var state = {
    enabled: !!cfg.enabled,
    ready: false,
    status: cfg.enabled ? 'initializing' : 'disabled',
    user: null,
    message: cfg.enabled ? '클라우드 동기화를 준비하고 있어요.' : '클라우드 동기화가 꺼져 있어요.',
    lastSyncedAt: '',
    pending: false,
    syncing: false,
  };
  var listeners = [];
  var firebase = null;
  var initPromise = null;
  var syncTimer = null;
  var lastLocalBootstrap = null;

  function missingConfigKeys() {
    var f = cfg.firebase || {};
    return ['apiKey', 'authDomain', 'projectId', 'appId'].filter(function (key) {
      return !String(f[key] || '').trim();
    });
  }

  function emit() {
    var snap = Object.assign({}, state);
    listeners.slice().forEach(function (fn) {
      try {
        fn(snap);
      } catch (_) {}
    });
  }

  function setState(patch) {
    Object.assign(state, patch || {});
    emit();
  }

  function hasConfig() {
    return missingConfigKeys().length === 0;
  }

  function localCall(fnName, args) {
    return new Promise(function (resolve, reject) {
      function invoke() {
        try {
          var runner = google.script.run
            .withSuccessHandler(resolve)
            .withFailureHandler(reject);
          runner[fnName].apply(runner, args || []);
        } catch (err) {
          reject(err);
        }
      }
      if (window.utils && typeof window.utils.whenGoogleScriptReady === 'function') {
        window.utils.whenGoogleScriptReady(invoke);
      } else {
        invoke();
      }
    });
  }

  function loadFirebase() {
    if (!state.enabled) return Promise.reject(new Error('Cloud sync is disabled.'));
    if (!hasConfig()) {
      var missing = missingConfigKeys();
      setState({
        ready: false,
        status: 'not-configured',
        message: 'Firebase 설정값이 부족해요: ' + missing.join(', '),
      });
      return Promise.reject(new Error('Firebase config is missing.'));
    }
    if (initPromise) return initPromise;

    var version = cfg.firebase.sdkVersion || '10.14.1';
    var base = 'https://www.gstatic.com/firebasejs/' + version + '/';
    initPromise = Promise.all([
      import(base + 'firebase-app.js'),
      import(base + 'firebase-auth.js'),
      import(base + 'firebase-firestore.js'),
    ]).then(function (mods) {
      var appMod = mods[0];
      var authMod = mods[1];
      var fsMod = mods[2];
      var app = appMod.initializeApp(cfg.firebase);
      var auth = authMod.getAuth(app);
      var db = fsMod.getFirestore(app);
      firebase = {
        app: app,
        auth: auth,
        db: db,
        authMod: authMod,
        fsMod: fsMod,
      };
      authMod
        .setPersistence(auth, authMod.browserLocalPersistence)
        .catch(function () {});
      authMod
        .getRedirectResult(auth)
        .catch(function (err) {
          setState({
            status: 'error',
            message: '로그인 복귀 처리 실패: ' + ((err && err.message) || ''),
          });
        });
      authMod.onAuthStateChanged(auth, function (user) {
        state.user = user
          ? {
              uid: user.uid,
              email: user.email || '',
              displayName: user.displayName || '',
            }
          : null;
        if (!user) {
          setState({
            ready: true,
            status: 'signed-out',
            message: '로그인이 필요해요.',
            user: null,
          });
          return;
        }
        setState({
          ready: true,
          status: 'signed-in',
          message: '클라우드 계정에 연결됐어요.',
        });
        localCall('setCurrentUserEmail', [user.email || user.uid])
          .then(function () {
            return reconcileWithRemote('auth');
          })
          .then(function () {
            if (window.boot && window.boot.revalidate) window.boot.revalidate();
          })
          .catch(function (err) {
            setState({
              status: 'error',
              message: '클라우드 불러오기 실패: ' + ((err && err.message) || ''),
            });
          });
      });
      if (!state.ready) {
        setState({
          ready: false,
          status: 'checking-auth',
          message: '로그인 상태를 확인하고 있어요.',
        });
      }
      return firebase;
    }, function (err) {
      setState({
        ready: false,
        status: 'error',
        message: 'Firebase SDK 로드 실패: ' + ((err && err.message) || ''),
      });
      throw err;
    });
    return initPromise;
  }

  function manifestDocRef() {
    var fs = firebase.fsMod;
    return fs.doc(
      firebase.db,
      'users',
      firebase.auth.currentUser.uid,
      'manifests',
      'current',
    );
  }

  function readRemoteManifest() {
    if (!firebase || !firebase.auth.currentUser) return Promise.resolve(null);
    var fs = firebase.fsMod;
    return fs.getDoc(manifestDocRef()).then(function (snap) {
      if (!snap.exists()) return null;
      return snap.data();
    });
  }

  function compareManifest(localManifest, remoteDoc) {
    var localTime = Date.parse((localManifest && localManifest.updatedAt) || '') || 0;
    var remoteTime = Date.parse((remoteDoc && remoteDoc.updatedAt) || '') || 0;
    if (remoteTime > localTime) return 'remote';
    if (localTime > remoteTime) return 'local';
    return 'same';
  }

  function pushNow(reason) {
    if (!state.enabled) return Promise.resolve(null);
    return loadFirebase()
      .then(function () {
        if (!firebase.auth.currentUser) {
          setState({ status: 'signed-out', message: '로그인이 필요해요.' });
          return null;
        }
        setState({ pending: false, syncing: true, status: 'syncing', message: '클라우드에 저장 중...' });
        return localCall('exportCloudManifest').then(function (manifest) {
          var fs = firebase.fsMod;
          var doc = {
            schemaVersion: manifest.schemaVersion,
            updatedAt: manifest.updatedAt,
            savedAt: new Date().toISOString(),
            reason: reason || 'local-write',
            payload: manifest,
          };
          return fs.setDoc(manifestDocRef(), doc, { merge: true }).then(function () {
            setState({
              syncing: false,
              status: 'synced',
              message: '클라우드에 저장됐어요.',
              lastSyncedAt: doc.savedAt,
            });
            return doc;
          });
        });
      })
      .catch(function (err) {
        setState({
          pending: true,
          syncing: false,
          status: 'error',
          message: '클라우드 저장 실패: ' + ((err && err.message) || ''),
        });
        throw err;
      });
  }

  function schedulePush(reason) {
    if (!state.enabled) return;
    if (!state.user) {
      setState({ pending: true, status: 'signed-out', message: '로그인하면 동기화돼요.' });
      return;
    }
    clearTimeout(syncTimer);
    setState({ pending: true, message: '클라우드 동기화 대기 중...' });
    var delay = (cfg.sync && Number(cfg.sync.debounceMs)) || 1500;
    syncTimer = setTimeout(function () {
      syncTimer = null;
      pushNow(reason).catch(function () {});
    }, delay);
  }

  function reconcileWithRemote(reason) {
    if (!state.enabled) return Promise.resolve(lastLocalBootstrap);
    return loadFirebase().then(function () {
      if (!firebase.auth.currentUser) return lastLocalBootstrap;
      return Promise.all([localCall('exportCloudManifest'), readRemoteManifest()]).then(
        function (results) {
          var localManifest = results[0];
          var remoteDoc = results[1];
          if (!remoteDoc || !remoteDoc.payload) {
            return pushNow(reason || 'initial-push').then(function () {
              return lastLocalBootstrap;
            });
          }
          var winner = compareManifest(localManifest, remoteDoc);
          if (winner === 'remote') {
            return localCall('importCloudManifest', [remoteDoc.payload]).then(function () {
              setState({
                status: 'synced',
                message: '서버 명세서를 로컬에 적용했어요.',
                lastSyncedAt: new Date().toISOString(),
              });
              return lastLocalBootstrap;
            });
          }
          if (winner === 'local') {
            return pushNow(reason || 'local-newer').then(function () {
              return lastLocalBootstrap;
            });
          }
          setState({
            status: 'synced',
            message: '로컬과 클라우드가 동기화됐어요.',
            lastSyncedAt: new Date().toISOString(),
          });
          return lastLocalBootstrap;
        },
      );
    });
  }

  function signIn() {
    return loadFirebase().then(function () {
      var provider = new firebase.authMod.GoogleAuthProvider();
      return firebase.authMod.signInWithPopup(firebase.auth, provider).catch(function (err) {
        var code = String((err && err.code) || '');
        if (
          code === 'auth/popup-blocked' ||
          code === 'auth/web-storage-unsupported' ||
          code === 'auth/operation-not-supported-in-this-environment'
        ) {
          setState({
            status: 'syncing',
            message: '팝업이 불가능해서 리디렉션 로그인으로 전환해요.',
          });
          return firebase.authMod.signInWithRedirect(firebase.auth, provider);
        }
        throw err;
      });
    });
  }

  function signOut() {
    return loadFirebase().then(function () {
      return firebase.authMod.signOut(firebase.auth);
    });
  }

  function onBootstrap(data) {
    lastLocalBootstrap = data;
    if (!state.enabled) return;
    loadFirebase().catch(function () {});
  }

  window.cloudSync = {
    subscribe: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      fn(Object.assign({}, state));
      return function () {
        listeners = listeners.filter(function (x) {
          return x !== fn;
        });
      };
    },
    getState: function () {
      return Object.assign({}, state);
    },
    init: loadFirebase,
    signIn: signIn,
    signOut: signOut,
    pushNow: pushNow,
    pullNow: function () {
      return reconcileWithRemote('manual-pull').then(function () {
        if (window.boot && window.boot.revalidate) window.boot.revalidate();
      });
    },
    onBootstrap: onBootstrap,
    onLocalWrite: function (name, options) {
      if (options && options.skipCloudSync) return;
      var syncable = {
        updateUserSettings: true,
        completeOnboarding: true,
        resetOnboarding: true,
        saveUserLayout: true,
        createUserApp: true,
        uploadBackground: true,
        removeBackground: true,
      };
      if (syncable[name]) schedulePush(name);
    },
  };
})();
