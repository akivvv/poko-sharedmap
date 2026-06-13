// ============================================================
// main.js — 起動・ログイン・モード管理・共通UI配線
// 所有: 統合担当(メイン)。フェーズ1エージェントは原則変更禁止。
// ============================================================

(() => {
  const $ = PK.$, state = PK.state;

  // ---- モード管理(👁️表示 / 📍ピン / ✏️お絵描き) ----
  PK.setMode = m => {
    state.mode = m;
    document.querySelectorAll('#modebar button').forEach(b =>
      b.classList.toggle('active', b.dataset.mode === m));
    $('drawbar').style.display = m === 'draw' ? '' : 'none';
    if (m === 'draw' && !PK.draw.ready) PK.toast('お絵描き機能は準備中です');
    PK.emit('mode', m);
  };
  document.querySelectorAll('#modebar button').forEach(b =>
    b.addEventListener('click', () => PK.setMode(b.dataset.mode)));

  // ---- 共通UI: メニュー / ボトムシート / タブ ----
  $('menuBtn').addEventListener('click', e => { e.stopPropagation(); $('actions').classList.toggle('open'); });
  $('actions').addEventListener('click', () => $('actions').classList.remove('open'));
  document.addEventListener('click', e => {
    if (!$('actions').contains(e.target) && e.target !== $('menuBtn')) $('actions').classList.remove('open');
  });

  PK.openSheet = open => $('sidebar').classList.toggle('open', open);
  $('sheetHandle').addEventListener('click', () => PK.openSheet(!$('sidebar').classList.contains('open')));

  PK.switchTab = t => {
    for (const x of ['Pins', 'Dex']) {
      $('tab' + x).classList.toggle('active', x === t);
      $('body' + x).classList.toggle('active', x === t);
    }
  };
  $('tabPins').addEventListener('click', () => { PK.switchTab('Pins'); PK.openSheet(true); });
  $('tabDex').addEventListener('click', () => { PK.switchTab('Dex'); PK.openSheet(true); });

  // ---- ログイン ----
  const loginEl = $('login');
  $('loginModeNote').textContent = window.FIREBASE_CONFIG
    ? 'あいことばを知っているメンバーだけが同じマップに入れます。'
    : '⚠️ Firebase未設定のため「ローカルお試しモード」で起動します(この端末内だけで動作し、他の人とは共有されません)。';
  $('loginName').value = localStorage.getItem('pokomap-name') || '';

  function loadMapImage(slot, m) {
    const imgKey = slot === 'baseMap' ? 'baseImage' : 'genImage';
    if (!m || !m.dataUrl) { state[imgKey] = null; PK.refresh(); return; }
    const img = new Image();
    img.onload = () => {
      state[imgKey] = img;
      if (slot === 'baseMap' && !state._viewInitDone) { state._viewInitDone = true; PK.mapview.fitView(); }
      PK.refresh();
    };
    img.src = m.dataUrl;
  }

  async function doLogin(pass, name, interactive) {
    const err = $('loginErr');
    err.textContent = '';
    if (!pass) { err.textContent = 'あいことばを入れてください'; return; }
    if (!name) { err.textContent = '名前を入れてください'; return; }
    state.myName = name;
    localStorage.setItem('pokomap-name', name);

    const roomKey = await PK.sha256hex('pokomap:' + pass);
    let backend;
    try {
      backend = await PK.makeBackend(roomKey);
    } catch (e) {
      err.textContent = 'Firebase への接続に失敗しました: ' + e.message;
      loginEl.style.display = 'flex';
      return;
    }

    const exists = await backend.roomExists().catch(() => false);
    if (!exists) {
      if (!interactive || !confirm('このあいことばのマップはまだありません。\n新しいマップを作りますか?\n(あいことばの打ち間違いの場合は「キャンセル」)')) {
        loginEl.style.display = 'flex';
        return;
      }
      await backend.createRoom();
    }

    state.backend = backend;
    localStorage.setItem('pokomap-pass', pass);
    loginEl.style.display = 'none';
    $('whoami').textContent = '👤 ' + state.myName;
    PK.setStatus(true);

    backend.watch(data => {
      if ('pins' in data) state.pins = data.pins || {};
      if ('drawings' in data) state.drawings = data.drawings || {};
      if ('baseMap' in data) { state.baseMap = data.baseMap; loadMapImage('baseMap', data.baseMap); }
      if ('genMap' in data) { state.genMap = data.genMap; loadMapImage('genMap', data.genMap); }
      PK.refresh();
    });

    backend.saveDailySnapshot().catch(() => {});
  }

  $('loginBtn').addEventListener('click', () => doLogin($('loginPass').value.trim(), $('loginName').value.trim(), true));
  $('loginPass').addEventListener('keydown', e => { if (e.key === 'Enter') $('loginBtn').click(); });
  $('loginName').addEventListener('keydown', e => { if (e.key === 'Enter') $('loginBtn').click(); });
  $('btnLogout').addEventListener('click', () => { localStorage.removeItem('pokomap-pass'); location.reload(); });

  const savedPass = localStorage.getItem('pokomap-pass');
  if (savedPass && localStorage.getItem('pokomap-name')) {
    loginEl.style.display = 'none';
    doLogin(savedPass, localStorage.getItem('pokomap-name'), false);
  }

  // ---- 図鑑データ読み込み ----
  fetch('pokemon-list.json').then(r => r.json()).then(list => {
    state.pokemonList = list;
    $('dexCount').textContent = list.length;
    PK.refresh();
  }).catch(() => { $('dexCount').textContent = '!'; });

  // ---- 図鑑タブの件数表示 ----
  PK.on('refresh', () => { $('pinCount').textContent = Object.keys(state.pins).length; });

  // ---- 初期モード: 表示(誤タップ防止・仕様書§3) ----
  PK.setMode('view');
})();
