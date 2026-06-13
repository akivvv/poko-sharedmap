// ============================================================
// backend.js — ストレージ層(Firebase / ローカルお試し)
// 所有: バックエンド担当エージェント
//
// 【API契約(他モジュールが依存。シグネチャ変更禁止)】
//   PK.makeBackend(roomKey) -> Promise<backend>
//   backend.mode                 'firebase' | 'local'
//   backend.roomExists()         -> Promise<bool>
//   backend.createRoom()         -> Promise
//   backend.watch(onData)        onData({pins} | {drawings} | {baseMap} | {genMap}) を購読開始時+変更時に呼ぶ
//   backend.savePin(pin) / deletePin(id) / clearPins()
//   backend.saveDrawing(drawing) / deleteDrawing(id)
//   backend.setBaseMap(map) / setGenMap(map)   map={dataUrl,width,height,name,updatedBy,updatedAt}
//   backend.appendLog(entry)     entry={ts,who,action,target} 追記専用(仕様書§9)
//   backend.saveDailySnapshot()  当日分が無ければ rooms/<key>/snapshots/<YYYY-MM-DD> に保存、14日分保持(仕様書§9)
//
// 【フェーズ1 TODO(バックエンド担当)】
//   - appendLog / saveDailySnapshot の実装(現状スタブ)。ログは pins/drawings/地図の変更時に
//     main.js から呼ばれる前提で、呼び出し挿入もこのファイル内ラッパーで行ってよい
//   - ローカルモードでも同等機能(localStorage)を実装すること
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
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

// ---- ローカル(お試し)バックエンド ----
function makeLocalBackend(roomKey) {
  const key = 'pokomap-room-' + roomKey;
  let cb = null;
  const load = () => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } };
  const save = d => {
    localStorage.setItem(key, JSON.stringify(d));
    if (cb) { cb({ pins: d.pins || {} }); cb({ drawings: d.drawings || {} }); cb({ baseMap: d.baseMap ?? null }); cb({ genMap: d.genMap ?? null }); }
  };
  window.addEventListener('storage', e => { if (e.key === key && cb) save(load()); });

  // ---- ログ追記(内部用) ----
  function _appendLog(d, entry) {
    if (!d.log) d.log = [];
    d.log.push(entry);
    // 最大500件・古い方から捨てる
    if (d.log.length > 500) d.log = d.log.slice(d.log.length - 500);
  }

  // ---- 書き込み操作をラップしてログを自動付与 ----
  function makeEntry(action, target) {
    return { ts: Date.now(), who: PK.state.myName, action: action, target: target };
  }

  return {
    mode: 'local',
    async roomExists() { return localStorage.getItem(key) !== null; },
    async createRoom() { save({ meta: { createdAt: Date.now(), createdBy: PK.state.myName }, pins: {}, drawings: {} }); },
    watch(onData) { cb = onData; const d = load(); onData({ pins: d.pins || {} }); onData({ drawings: d.drawings || {} }); onData({ baseMap: d.baseMap ?? null }); onData({ genMap: d.genMap ?? null }); },

    async savePin(pin) {
      const d = load();
      (d.pins = d.pins || {})[pin.id] = pin;
      _appendLog(d, makeEntry('savePin', pin.name || pin.id));
      save(d);
    },
    async deletePin(id) {
      const d = load();
      const name = (d.pins && d.pins[id] && d.pins[id].name) || id;
      if (d.pins) delete d.pins[id];
      _appendLog(d, makeEntry('deletePin', name));
      save(d);
    },
    async clearPins() {
      const d = load();
      d.pins = {};
      _appendLog(d, makeEntry('clearPins', ''));
      save(d);
    },
    async saveDrawing(dr) {
      const d = load();
      (d.drawings = d.drawings || {})[dr.id] = dr;
      _appendLog(d, makeEntry('saveDrawing', dr.label || dr.id));
      save(d);
    },
    async deleteDrawing(id) {
      const d = load();
      const label = (d.drawings && d.drawings[id] && d.drawings[id].label) || id;
      if (d.drawings) delete d.drawings[id];
      _appendLog(d, makeEntry('deleteDrawing', label));
      save(d);
    },
    async setBaseMap(m) {
      const d = load();
      d.baseMap = m;
      _appendLog(d, makeEntry('setBaseMap', (m && m.name) || ''));
      save(d);
    },
    async setGenMap(m) {
      const d = load();
      d.genMap = m;
      _appendLog(d, makeEntry('setGenMap', (m && m.name) || ''));
      save(d);
    },

    async appendLog(entry) {
      const d = load();
      _appendLog(d, entry);
      // ログのみの更新なので cb 経由の再描画は不要。localStorage だけ更新
      localStorage.setItem(key, JSON.stringify(d));
    },

    async saveDailySnapshot() {
      const dateKey = todayKey();
      const d = load();
      if (!d.snapshots) d.snapshots = {};
      // 当日分があれば何もしない
      if (d.snapshots[dateKey]) return;
      // 現在の pins/drawings を保存(地図画像は含めない)
      d.snapshots[dateKey] = {
        pins: d.pins || {},
        drawings: d.drawings || {},
        savedAt: Date.now(),
      };
      // 新しい順に並べて14件を超える分を削除
      const allKeys = Object.keys(d.snapshots).sort().reverse();
      if (allKeys.length > 14) {
        const toDelete = allKeys.slice(14);
        for (const k of toDelete) delete d.snapshots[k];
      }
      // スナップショット更新は cb 経由の再描画不要。localStorage だけ更新
      localStorage.setItem(key, JSON.stringify(d));
    },
  };
}

// ---- Firebase バックエンド ----
async function makeFirebaseBackend(roomKey) {
  const { initializeApp } = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js');
  const { getDatabase, ref, onValue, set, remove, get, child, push } =
    await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js');
  const app = initializeApp(window.FIREBASE_CONFIG);
  const db = getDatabase(app);
  const room = ref(db, 'rooms/' + roomKey);

  // ---- ログ追記(内部用) ----
  async function _appendLog(entry) {
    await push(child(room, 'log'), entry);
  }

  // ---- 書き込み操作をラップしてログを自動付与 ----
  function makeEntry(action, target) {
    return { ts: Date.now(), who: PK.state.myName, action: action, target: target };
  }

  return {
    mode: 'firebase',
    async roomExists() { return (await get(child(room, 'meta'))).exists(); },
    async createRoom() { await set(child(room, 'meta'), { createdAt: Date.now(), createdBy: PK.state.myName }); },
    watch(onData) {
      // 大きい画像データと頻繁に変わるピンを分けて購読(無駄な再ダウンロード防止)
      onValue(child(room, 'pins'), s => { onData({ pins: s.val() || {} }); PK.setStatus(true); }, () => PK.setStatus(false));
      onValue(child(room, 'drawings'), s => onData({ drawings: s.val() || {} }), () => PK.setStatus(false));
      onValue(child(room, 'baseMap'), s => onData({ baseMap: s.val() ?? null }), () => PK.setStatus(false));
      onValue(child(room, 'genMap'), s => onData({ genMap: s.val() ?? null }), () => PK.setStatus(false));
    },

    async savePin(pin) {
      await set(child(room, 'pins/' + pin.id), pin);
      await _appendLog(makeEntry('savePin', pin.name || pin.id));
    },
    async deletePin(id) {
      // 削除前に名前を取得する試みは省略し id を記録(DB から先に読むとコストが増す)
      await remove(child(room, 'pins/' + id));
      await _appendLog(makeEntry('deletePin', id));
    },
    async clearPins() {
      await remove(child(room, 'pins'));
      await _appendLog(makeEntry('clearPins', ''));
    },
    async saveDrawing(dr) {
      await set(child(room, 'drawings/' + dr.id), dr);
      await _appendLog(makeEntry('saveDrawing', dr.label || dr.id));
    },
    async deleteDrawing(id) {
      await remove(child(room, 'drawings/' + id));
      await _appendLog(makeEntry('deleteDrawing', id));
    },
    async setBaseMap(m) {
      await set(child(room, 'baseMap'), m);
      await _appendLog(makeEntry('setBaseMap', (m && m.name) || ''));
    },
    async setGenMap(m) {
      await set(child(room, 'genMap'), m);
      await _appendLog(makeEntry('setGenMap', (m && m.name) || ''));
    },

    async appendLog(entry) {
      await push(child(room, 'log'), entry);
    },

    async saveDailySnapshot() {
      const dateKey = todayKey();
      const snapshotRef = child(room, 'snapshots/' + dateKey);
      // 当日分があれば何もしない
      const existing = await get(snapshotRef);
      if (existing.exists()) return;
      // DB から直接 pins/drawings を読む(watch購読直後で state が空の可能性があるため)
      const pinsSnap = await get(child(room, 'pins'));
      const drawSnap = await get(child(room, 'drawings'));
      await set(snapshotRef, {
        pins: pinsSnap.val() || {},
        drawings: drawSnap.val() || {},
        savedAt: Date.now(),
      });
      // キー一覧を取得して14件超過分を削除
      const allSnaps = await get(child(room, 'snapshots'));
      if (allSnaps.exists()) {
        const allKeys = Object.keys(allSnaps.val()).sort().reverse();
        if (allKeys.length > 14) {
          const toDelete = allKeys.slice(14);
          for (const k of toDelete) {
            await remove(child(room, 'snapshots/' + k));
          }
        }
      }
    },
  };
}

PK.makeBackend = async roomKey =>
  window.FIREBASE_CONFIG ? makeFirebaseBackend(roomKey) : makeLocalBackend(roomKey);
