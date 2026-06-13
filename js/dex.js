// ============================================================
// dex.js — ポケモン図鑑タブ
// 所有: ピン拡張担当エージェント
//
// ひらがな/カタカナ同一視検索: PK.kanaNorm() (pins.js で定義)
// 建物内包(residents)の表示: 「🏠 建物名」バッジで表示、タップで建物ピンへジャンプ
// ============================================================

(() => {
  const $ = PK.$, state = PK.state;

  function render() {
    const q = PK.kanaNorm($('dexSearch').value);
    const onlyTaken = $('dexOnlyTaken').checked;
    const list = $('dexlist');
    list.innerHTML = '';
    let shown = 0;
    for (const p of state.pokemonList) {
      // ひらがな/カタカナ同一視マッチ
      if (q && !PK.kanaNorm(p.name).includes(q)) continue;
      const loc = PK.pins.pokemonLocOf(p.no);
      if (onlyTaken && !loc) continue;
      if (++shown > 350) break;
      const div = document.createElement('div');
      div.className = 'dex-item ' + (loc ? 'taken' : 'free');

      // バッジテキスト: residents経由か自身の住処ピンかで表示を分ける
      let badgeHtml;
      if (loc) {
        if (loc.via === 'resident') {
          // 建物内包: 「🏠 建物名」バッジ
          badgeHtml = '<span class="badge">🏠 ' + PK.escapeHtml(loc.pin.name || '建物') + '</span>';
        } else {
          // 単独住処ピン
          badgeHtml = '<span class="badge">🏠 ' + PK.escapeHtml(loc.pin.author) + '</span>';
        }
      } else {
        badgeHtml = '<span class="badge free">未登録</span>';
      }

      div.innerHTML =
        '<span class="emoji">' + p.emoji + '</span>' +
        '<span class="dname">' + PK.escapeHtml(p.name) + ' <span class="dno">No.' + p.no + '</span></span>' +
        badgeHtml;

      div.addEventListener('click', function() {
        if (loc) {
          // 建物ピンへジャンプ(residents経由でも単独でも同じくピンへ)
          PK.switchTab('Pins');
          PK.pins.jumpToPin(loc.pin);
        } else {
          state.pendingPokemon = p;
          PK.setMode('pin'); // 誤タップ防止: 図鑑から置くときはピンモードへ自動切替
          PK.openSheet && PK.openSheet(false);
          PK.toast(p.emoji + ' ' + p.name + ' の住処にする場所をマップでタップ');
        }
      });
      list.appendChild(div);
    }
  }

  $('dexSearch').addEventListener('input', render);
  $('dexOnlyTaken').addEventListener('change', render);
  PK.on('refresh', render);

  PK.dex = { render: render };
})();
