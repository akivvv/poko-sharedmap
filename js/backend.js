// ============================================================
// backend.js — ストレージ層(Firebase / ローカルお試し)
//
// 【API契約(他モジュールが依存)】
//   PK.makeBackend(roomKey) -> Promise<backend>
//   backend.mode                 'firebase' | 'local'
//   backend.roomExists()         -> Promise<bool>
//   backend.createRoom()         -> Promise
//   backend.watch(onData)        onData({pins} | {pixels} | {baseMap}) を購読開始時+変更時に呼ぶ
//   backend.savePin(pin) / deletePin(id) / clearPins()
//   backend.savePixels(patch)    patch = { "gx,gy": "#rrggbb" | null } (null=セル消去)。まとめて適用
//   backend.clearPixels()
//   backend.setBaseMap(map)      map={dataUrl,width,height,name,updatedBy,updatedAt}
//   backend.appendLog(entry)     entry={ts,who,action,target} 追記専用(仕様書§9)
//   backend.saveDailySnapshot()  当日分が無ければ snapshots/<YYYY-MM-DD> に保存、14日分保持(仕様書§9)
// ============================================================

PK.setStatus = ok => {
  const el = PK.$('status');
  if (ok) {
    el.textContent = PK.state.backend && PK.state.backend.mode === 'local' ? 'ローカルお試しモード' : '同期中';
    el.className = 'status ok';
  } else {
    el.textContent = '接続エラー';
    el.className = 'status ng';
  }
};

// ---- ローカル日付文字列(YYYY-MM-DD) ----
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// ---- ローカル(お試し)バックエンド ----
function makeLocalBackend(roomKey) {
  const key = 'pokomap-room-' + roomKey;
  let cb = null;
  const load = () => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } };
  const save = d => {
    localStorage.setItem(key, JSON.stringify(d));
    if (cb) { cb({ pins: d.pins || {} }); cb({ pixels: d.pixels || {} }); cb({ baseMap: d.baseMap ?? null }); }
  };
  window.addEventListener('storage', e => { if (e.key === key && cb) save(load()); });

  function _appendLog(d, action, target) {
    if (!d.log) d.log = [];
    d.log.push({ ts: Date.now(), who: PK.state.myName, action, target });
    if (d.log.length > 500) d.log = d.log.slice(d.log.length - 500); // 最大500件
  }

  return {
    mode: 'local',
    async roomExists() { return localStorage.getItem(key) !== null; },
    async createRoom() { save({ meta: { createdAt: Date.now(), createdBy: PK.state.myName }, pins: {}, pixels: {} }); },
    watch(onData) { cb = onData; const d = load(); onData({ pins: d.pins || {} }); onData({ pixels: d.pixels || {} }); onData({ baseMap: d.baseMap ?? null }); },

    async savePin(pin) {
      const d = load();
      (d.pins = d.pins || {})[pin.id] = pin;
      _appendLog(d, 'savePin', pin.name || pin.id);
      save(d);
    },
    async deletePin(id) {
      const d = load();
      const name = (d.pins && d.pins[id] && d.pins[id].name) || id;
      if (d.pins) delete d.pins[id];
      _appendLog(d, 'deletePin', name);
      save(d);
    },
    async clearPins() {
      const d = load();
      d.pins = {};
      _appendLog(d, 'clearPins', '');
      save(d);
    },
    async savePixels(patch) {
      const d = load();
      d.pixels = d.pixels || {};
      let n = 0;
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined) delete d.pixels[k];
        else d.pixels[k] = v;
        n++;
      }
      _appendLog(d, 'paint', n + 'セル');
      save(d);
    },
    async clearPixels() {
      const d = load();
      d.pixels = {};
      _appendLog(d, 'clearPixels', '');
      save(d);
    },
    async setBaseMap(m) {
      const d = load();
      d.baseMap = m;
      _appendLog(d, 'setBaseMap', (m && m.name) || '');
      save(d);
    },

    async appendLog(entry) {
      const d = load();
      if (!d.log) d.log = [];
      d.log.push(entry);
      if (d.log.length > 500) d.log = d.log.slice(d.log.length - 500);
      localStorage.setItem(key, JSON.stringify(d)); // ログのみ。再描画不要
    },

    async saveDailySnapshot() {
      const dateKey = todayKey();
      const d = load();
      if (!d.snapshots) d.snapshots = {};
      if (d.snapshots[dateKey]) return; // 当日分があれば何もしない
      d.snapshots[dateKey] = { pins: d.pins || {}, pixels: d.pixels || {}, savedAt: Date.now() }; // 地図画像は含めない
      const allKeys = Object.keys(d.snapshots).sort().reverse();
      for (const k of allKeys.slice(14)) delete d.snapshots[k]; // 14日分保持
      localStorage.setItem(key, JSON.stringify(d));
    },
  };
}

// ---- Firebase バックエンド ----
async function makeFirebaseBackend(roomKey) {
  const { initializeApp } = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js');
  const { getDatabase, ref, onValue, set, remove, get, child, push, update } =
    await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js');
  const app = initializeApp(window.FIREBASE_CONFIG);
  const db = getDatabase(app);
  const room = ref(db, 'rooms/' + roomKey);

  const _appendLog = (action, target) =>
    push(child(room, 'log'), { ts: Date.now(), who: PK.state.myName, action, target });

  return {
    mode: 'firebase',
    async roomExists() { return (await get(child(room, 'meta'))).exists(); },
    async createRoom() { await set(child(room, 'meta'), { createdAt: Date.now(), createdBy: PK.state.myName }); },
    watch(onData) {
      // 大きい画像データと頻繁に変わるデータを分けて購読(無駄な再ダウンロード防止)
      onValue(child(room, 'pins'), s => { onData({ pins: s.val() || {} }); PK.setStatus(true); }, () => PK.setStatus(false));
      onValue(child(room, 'pixels'), s => onData({ pixels: s.val() || {} }), () => PK.setStatus(false));
      onValue(child(room, 'baseMap'), s => onData({ baseMap: s.val() ?? null }), () => PK.setStatus(false));
    },

    async savePin(pin) {
      await set(child(room, 'pins/' + pin.id), pin);
      await _appendLog('savePin', pin.name || pin.id);
    },
    async deletePin(id) {
      await remove(child(room, 'pins/' + id));
      await _appendLog('deletePin', id);
    },
    async clearPins() {
      await remove(child(room, 'pins'));
      await _appendLog('clearPins', '');
    },
    async savePixels(patch) {
      // RTDB の update は null 値でキー削除になる
      await update(child(room, 'pixels'), patch);
      await _appendLog('paint', Object.keys(patch).length + 'セル');
    },
    async clearPixels() {
      await remove(child(room, 'pixels'));
      await _appendLog('clearPixels', '');
    },
    async setBaseMap(m) {
      await set(child(room, 'baseMap'), m);
      await _appendLog('setBaseMap', (m && m.name) || '');
    },

    async appendLog(entry) { await push(child(room, 'log'), entry); },

    async saveDailySnapshot() {
      const dateKey = todayKey();
      const snapshotRef = child(room, 'snapshots/' + dateKey);
      if ((await get(snapshotRef)).exists()) return; // 当日分があれば何もしない
      // watch購読直後で state が空の可能性があるため DB から直接読む
      const pinsSnap = await get(child(room, 'pins'));
      const pixSnap = await get(child(room, 'pixels'));
      await set(snapshotRef, { pins: pinsSnap.val() || {}, pixels: pixSnap.val() || {}, savedAt: Date.now() });
      const allSnaps = await get(child(room, 'snapshots'));
      if (allSnaps.exists()) {
        const allKeys = Object.keys(allSnaps.val()).sort().reverse();
        for (const k of allKeys.slice(14)) await remove(child(room, 'snapshots/' + k));
      }
    },
  };
}

PK.makeBackend = async roomKey =>
  window.FIREBASE_CONFIG ? makeFirebaseBackend(roomKey) : makeLocalBackend(roomKey);
