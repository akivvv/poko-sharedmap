// ============================================================
// core.js — 共有コア(状態・イベント・ユーティリティ)
// 所有: 統合担当(メイン)。フェーズ1エージェントは原則変更禁止。
// 他モジュールは window.PK 経由で連携する。
// ============================================================

window.PK = {
  // ---- 共有状態 ----
  state: {
    mode: 'view',            // 'view' | 'pin' | 'draw'
    myName: '',
    deviceId: '',
    pins: {},                // id -> pin {x,y,kind,name,emoji,desc,residents?,author,authorId,createdAt}
    drawings: {},            // id -> drawing {label,color,strokes:[[x,y,...]...],hidden,author,authorId,createdAt}
    baseMap: null,           // {dataUrl,width,height,name,updatedBy,updatedAt} ベース地図(切り抜き済みマスタ)
    genMap: null,            // 同上。AI生成地図
    baseImage: null,         // 読み込み済み Image
    genImage: null,
    mapLayer: 'auto',        // 'auto'(生成があれば生成) | 'base' | 'gen'
    showDrawings: false,     // 描き込みの表示トグル(標準非表示)
    highlightPin: null,
    pendingPokemon: null,    // 図鑑から「住処を置く」で選択中のポケモン
    pokemonList: [],         // [{no,name,emoji}]
    forceDelete: false,
    backend: null,
  },

  // ---- ピン種別(ラベルは仕様書§4) ----
  KINDS: {
    pokemon:  { label: 'ポケモン生息地', icon: '🐾', color: '#ff7043' },
    landmark: { label: '建物・名所', icon: '🏛️', color: '#ffcb05' },
    item:     { label: 'アイテム・便利設備', icon: '🎁', color: '#4dd0e1' },
  },

  // ---- pub/sub ----
  _subs: {},
  on(ev, fn) { (this._subs[ev] = this._subs[ev] || []).push(fn); },
  emit(ev, data) { for (const fn of (this._subs[ev] || [])) fn(data); },
  // 主なイベント:
  //   'map:tap'    {x, y}(画像px座標) — 表示/ピンモードでのタップ
  //   'refresh'    再描画要求(map+一覧)
};

// ---- ユーティリティ ----
PK.$ = id => document.getElementById(id);

PK.escapeHtml = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

PK.uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

let _toastTimer;
PK.toast = msg => {
  const t = PK.$('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
};

PK.refresh = () => PK.emit('refresh');

// 位置のことば(左上、中央など)
PK.posWord = p => {
  const { w, h } = PK.mapview.mapSize();
  const cols = ['左', '中央', '右'], rows = ['上', '中央', '下'];
  const cx = Math.min(2, Math.floor(p.x / w * 3)), cy = Math.min(2, Math.floor(p.y / h * 3));
  if (cols[cx] === '中央' && rows[cy] === '中央') return '中央';
  if (rows[cy] === '中央') return cols[cx];
  if (cols[cx] === '中央') return rows[cy];
  return cols[cx] + rows[cy];
};

PK.pct = (v, total) => Math.round(v / total * 1000) / 10;

// 端末固有ID(ピン所有判定)
{
  let id = localStorage.getItem('pokomap-device');
  if (!id) { id = PK.uid(); localStorage.setItem('pokomap-device', id); }
  PK.state.deviceId = id;
}

// あいことば→ルームキー
PK.sha256hex = async text => {
  if (crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (const ch of text) { const c = ch.codePointAt(0); h1 = ((h1 ^ c) * 0x01000193) >>> 0; h2 = ((h2 + c) * 0x85ebca6b) >>> 0; }
  return 'fnv' + h1.toString(16) + h2.toString(16);
};
