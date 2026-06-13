// ============================================================
// pins.js — ピンCRUD・編集ダイアログ・ピン一覧
// 所有: ピン拡張担当エージェント
//
// 【提供API(他モジュールが依存)】
//   PK.pins.openDialog(x, y, pin|null, presetPokemon|null)
//   PK.pins.pokemonLocOf(no) -> {pin, via:'self'|'resident'} | null   ポケモンの住処所在
//   PK.pins.renderList()
//   PK.pins.jumpToPin(pin)
//   PK.kanaNorm(str)  ひらがな→カタカナ変換+trim(dex.js でも共用)
// ============================================================

// ---- かな正規化ヘルパー(グローバル PK に登録) ----
PK.kanaNorm = function(str) {
  return String(str || '').trim().replace(/[ぁ-ゖ]/g, function(c) {
    return String.fromCharCode(c.charCodeAt(0) + 0x60);
  });
};

(() => {
  const $ = PK.$, KINDS = PK.KINDS, state = PK.state;
  const pinDialog = $('pinDialog');
  let editingPin = null, dialogPos = { x: 0, y: 0 };
  let selectedPokemon = null;
  // 建物ピン編集時の住民(図鑑No配列)
  let editingResidents = [];

  // ---- ポケモン住処の所在を返す ----
  // 単独住処ピン(kind=pokemon)または建物ピンの residents 両方を横断する
  function pokemonLocOf(no) {
    for (const p of Object.values(state.pins)) {
      if (p.kind === 'pokemon' && p.no === no) return { pin: p, via: 'self' };
      if (p.kind === 'landmark' && Array.isArray(p.residents) && p.residents.includes(no)) {
        return { pin: p, via: 'resident' };
      }
    }
    return null;
  }

  const canDelete = p => state.forceDelete || p.authorId === state.deviceId;

  // ---- 種別のデフォルト絵文字 ----
  function kindDefaultEmoji(kind) {
    if (kind === 'landmark') return '🏛️';
    if (kind === 'item') return '🎁';
    return '🐾'; // pokemon (図鑑絵文字で上書き)
  }

  // ---- マップタップ(表示/ピンモード) ----
  PK.on('map:tap', ip => {
    const hit = pinAt(ip);
    if (state.mode === 'view') {
      if (hit) openDialog(hit.x, hit.y, hit);
      return;
    }
    if (state.mode !== 'pin') return;
    if (hit) { openDialog(hit.x, hit.y, hit); return; }
    if (!state.baseMap && !state.genMap) { PK.toast('先に「📷 スクショを取り込む」でマップを設定してください'); return; }
    const { w, h } = PK.mapview.mapSize();
    if (ip.x < 0 || ip.y < 0 || ip.x > w || ip.y > h) return;
    openDialog(ip.x, ip.y, null, state.pendingPokemon);
    state.pendingPokemon = null;
  });

  function pinAt(ip) {
    const hitR = 22 / PK.mapview.view.scale;
    return Object.values(state.pins).find(p => (p.x - ip.x) ** 2 + (p.y - ip.y) ** 2 <= hitR * hitR);
  }

  // ---- 閲覧専用モードの切替 ----
  function applyViewMode(isView) {
    // すべての入力要素を disabled/enabled
    for (const el of pinDialog.querySelectorAll('input, select, textarea, button')) {
      if (el.id === 'pinCancel' || el.id === 'pinDelete') continue; // キャンセル/削除は別制御
      el.disabled = isView;
    }
    $('pinSave').style.display = isView ? 'none' : '';
    $('pinCancel').textContent = isView ? '閉じる' : 'キャンセル';
    $('pinDialogTitle').textContent = isView ? 'ピンの詳細' : (editingPin ? 'ピンを編集' : 'ピンを立てる');
    if (isView) {
      $('pinDelete').style.display = 'none';
    }
  }

  // ---- ダイアログ ----
  function openDialog(x, y, pin, presetPokemon) {
    editingPin = pin;
    dialogPos = { x, y };
    $('pinX').textContent = x; $('pinY').textContent = y;
    const kind = pin ? pin.kind : 'pokemon';
    $('pinKind').value = kind;
    $('pinName').value = pin && pin.kind !== 'pokemon' ? pin.name : '';
    $('pinDesc').value = pin ? (pin.desc || '') : '';
    selectedPokemon = null;
    if (pin && pin.kind === 'pokemon') selectedPokemon = { no: pin.no, name: pin.name, emoji: pin.emoji };
    if (presetPokemon) selectedPokemon = presetPokemon;

    // 絵文字欄
    if (pin) {
      $('pinEmoji').value = pin.emoji || '';
      $('pinEmojiHint').textContent = '(空欄=種類デフォルト)';
    } else {
      $('pinEmoji').value = '';
      const defEmoji = kind === 'pokemon' && presetPokemon ? presetPokemon.emoji : kindDefaultEmoji(kind);
      $('pinEmojiHint').textContent = '初期値: ' + defEmoji;
    }

    // residents
    editingResidents = (pin && Array.isArray(pin.residents)) ? pin.residents.slice() : [];

    const del = $('pinDelete');
    del.style.display = pin ? '' : 'none';
    if (pin) {
      del.disabled = !canDelete(pin);
      del.title = del.disabled ? 'あなたのピンではありません(強制削除モードでON)' : '';
    }

    updateKindSections();
    renderPicker();
    renderResidents();
    renderResidentPicker();

    // 閲覧専用モード適用(最後に)
    const isView = state.mode === 'view';
    applyViewMode(isView);

    pinDialog.showModal();
  }

  function updateKindSections() {
    const k = $('pinKind').value;
    const isPoke = k === 'pokemon';
    $('pokeSection').style.display = isPoke ? '' : 'none';
    $('nameSection').style.display = isPoke ? 'none' : '';
    $('residentsSection').style.display = k === 'landmark' ? '' : 'none';
    // 絵文字欄は常時表示(ただしpokemonは図鑑絵文字が自動セットされるのでヒント変える)
    if (isPoke) {
      $('pinEmojiHint').textContent = '(空欄=図鑑の絵文字)';
    } else {
      if (!$('pinEmoji').value) {
        $('pinEmojiHint').textContent = '初期値: ' + kindDefaultEmoji(k);
      }
    }
  }
  $('pinKind').addEventListener('change', function() {
    updateKindSections();
    renderResidents();
    renderResidentPicker();
  });

  // ---- ポケモン選択ピッカー(住処ピン用) ----
  function renderPicker() {
    const q = PK.kanaNorm($('pokeSearch').value);
    const listEl = $('pokePickList');
    listEl.innerHTML = '';
    const matches = state.pokemonList.filter(p => {
      if (!q) return true;
      return PK.kanaNorm(p.name).includes(q);
    }).slice(0, 30);
    for (const p of matches) {
      const loc = pokemonLocOf(p.no);
      const isSelf = editingPin && editingPin.kind === 'pokemon' && editingPin.no === p.no;
      const div = document.createElement('div');
      div.className = 'pick-item' + (loc && !isSelf ? ' taken' : '');
      div.innerHTML = '<span>' + p.emoji + '</span><span>' + PK.escapeHtml(p.name) + '</span><span class="who">' +
        (loc && !isSelf ? '🏠 ' + PK.escapeHtml(loc.pin.name || loc.pin.author) + 'に登録済み' : '') + '</span>';
      div.addEventListener('click', function() {
        if (loc && !isSelf) { PK.toast(p.name + 'の住処は ' + (loc.pin.name || loc.pin.author) + ' に登録済みです'); return; }
        selectedPokemon = p;
        // 絵文字欄が空のとき図鑑絵文字をヒントに反映
        $('pinEmojiHint').textContent = '(空欄=' + p.emoji + ')';
        renderPicker();
      });
      listEl.appendChild(div);
    }
    $('pokeSelected').textContent = selectedPokemon ? '選択中: ' + selectedPokemon.emoji + ' ' + selectedPokemon.name : '(未選択)';
  }
  $('pokeSearch').addEventListener('input', renderPicker);

  // ---- 住民(residents)一覧レンダリング ----
  function renderResidents() {
    const listEl = $('residentsList');
    listEl.innerHTML = '';
    $('residentsCount').textContent = '(' + editingResidents.length + '/20)';
    const isView = state.mode === 'view';
    for (const no of editingResidents) {
      const poke = state.pokemonList.find(function(p) { return p.no === no; });
      if (!poke) continue;
      const span = document.createElement('span');
      span.className = 'resident-badge';
      span.style.cssText = 'display:inline-flex;align-items:center;gap:3px;background:var(--bg2,#222);border:1px solid var(--border,#444);border-radius:12px;padding:2px 8px;font-size:13px;cursor:' + (isView ? 'default' : 'pointer');
      span.title = isView ? poke.name : poke.name + ' (タップで削除)';
      span.textContent = poke.emoji + ' ' + poke.name;
      if (!isView) {
        span.addEventListener('click', function() {
          editingResidents = editingResidents.filter(function(n) { return n !== no; });
          renderResidents();
          renderResidentPicker();
        });
      }
      listEl.appendChild(span);
    }
  }

  // ---- 住民追加ピッカー ----
  function renderResidentPicker() {
    const listEl = $('residentPickList');
    listEl.innerHTML = '';
    if (state.mode === 'view') return; // 閲覧専用では追加UI非表示
    const q = PK.kanaNorm($('residentSearch').value);
    if (!q) return; // 空のときは一覧非表示
    const matches = state.pokemonList.filter(function(p) {
      return PK.kanaNorm(p.name).includes(q);
    }).slice(0, 20);
    for (const p of matches) {
      // 既にeditingResidentsにいるかチェック
      const alreadyResident = editingResidents.includes(p.no);
      // 他のピンに住処があるかチェック(編集中ピン自身のresidentsはalreadyResidentで判定済み)
      const loc = pokemonLocOf(p.no);
      const isInEditingPin = editingPin && loc && loc.pin.id === editingPin.id;
      const taken = loc && !isInEditingPin;
      const div = document.createElement('div');
      div.className = 'pick-item' + (alreadyResident || taken ? ' taken' : '');
      div.innerHTML = '<span>' + p.emoji + '</span><span>' + PK.escapeHtml(p.name) + '</span>' +
        '<span class="who">' +
        (alreadyResident ? '✓ 追加済み' : taken ? '🏠 ' + PK.escapeHtml(loc.pin.name || loc.pin.author) + 'に登録済み' : '') +
        '</span>';
      div.addEventListener('click', function() {
        if (alreadyResident) { PK.toast(p.name + 'はすでに追加されています'); return; }
        if (taken) { PK.toast(p.name + 'の住処は ' + (loc.pin.name || loc.pin.author) + ' に登録済みです'); return; }
        if (editingResidents.length >= 20) { PK.toast('住民は最大20匹までです'); return; }
        editingResidents.push(p.no);
        $('residentSearch').value = '';
        listEl.innerHTML = '';
        renderResidents();
      });
      listEl.appendChild(div);
    }
  }
  $('residentSearch').addEventListener('input', renderResidentPicker);

  $('pinCancel').addEventListener('click', function() { pinDialog.close(); });

  $('pinSave').addEventListener('click', function() {
    const kind = $('pinKind').value;
    const emojiInput = $('pinEmoji').value.trim();
    const pin = {
      id: editingPin ? editingPin.id : PK.uid(),
      x: dialogPos.x, y: dialogPos.y,
      kind: kind,
      desc: $('pinDesc').value.trim(),
      author: editingPin ? editingPin.author : state.myName,
      authorId: editingPin ? editingPin.authorId : state.deviceId,
      createdAt: editingPin ? editingPin.createdAt : Date.now(),
    };
    if (kind === 'pokemon') {
      if (!selectedPokemon) { PK.toast('ポケモンを選んでください'); return; }
      const loc = pokemonLocOf(selectedPokemon.no);
      if (loc && loc.pin.id !== pin.id) { PK.toast(selectedPokemon.name + 'の住処は ' + (loc.pin.name || loc.pin.author) + ' に登録済みです'); return; }
      pin.no = selectedPokemon.no;
      pin.name = selectedPokemon.name;
      // 絵文字: 入力あればそれ、なければ図鑑絵文字
      pin.emoji = emojiInput || selectedPokemon.emoji;
    } else {
      const name = $('pinName').value.trim();
      if (!name) { $('pinName').focus(); return; }
      pin.name = name;
      // 絵文字: 入力あればそれ、なければ種類デフォルト
      pin.emoji = emojiInput || kindDefaultEmoji(kind);
      // residents(建物のみ)
      if (kind === 'landmark') {
        if (editingResidents.length > 20) { PK.toast('住民は最大20匹までです'); return; }
        pin.residents = editingResidents.slice();
      }
    }
    state.pins[pin.id] = pin;
    state.backend.savePin(pin);
    PK.refresh();
    pinDialog.close();
  });

  $('pinDelete').addEventListener('click', function() {
    if (!editingPin || !canDelete(editingPin)) return;
    delete state.pins[editingPin.id];
    state.backend.deletePin(editingPin.id);
    PK.refresh();
    pinDialog.close();
  });

  // ---- 強制削除モード/全消去 ----
  $('forceDelete').addEventListener('change', function(e) {
    state.forceDelete = e.target.checked;
    $('btnClearPins').style.display = state.forceDelete ? '' : 'none';
  });
  $('btnClearPins').addEventListener('click', function() {
    if (!confirm('ピンをすべて消去します。全員のマップに反映されます。よろしいですか?')) return;
    state.pins = {};
    state.backend.clearPins();
    PK.refresh();
  });

  // ---- ピン一覧 ----
  function jumpToPin(p) {
    state.highlightPin = p.id;
    PK.openSheet && PK.openSheet(false);
    PK.mapview.jumpTo(p);
  }

  function renderList() {
    const list = $('pinlist');
    const arr = Object.values(state.pins).sort(function(a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    $('pinCount').textContent = arr.length;
    list.innerHTML = '';
    for (const p of arr) {
      const kind = KINDS[p.kind] || KINDS.item;
      const icon = p.emoji || kind.icon;
      const div = document.createElement('div');
      div.className = 'pin-item';
      div.style.borderLeftColor = kind.color;

      // 住民サマリー(建物ピンで住民がいる場合)
      let residentSummary = '';
      if (p.kind === 'landmark' && Array.isArray(p.residents) && p.residents.length > 0) {
        const firstNo = p.residents[0];
        const firstPoke = state.pokemonList.find(function(pk) { return pk.no === firstNo; });
        const rest = p.residents.length - 1;
        if (firstPoke) {
          residentSummary = '<div class="desc" style="color:var(--sub,#aaa);font-size:12px">🐾 ' +
            PK.escapeHtml(firstPoke.emoji + ' ' + firstPoke.name) +
            (rest > 0 ? ' ほか' + rest + '匹' : '') + '</div>';
        }
      }

      div.innerHTML =
        '<div class="name"><span>' + icon + ' ' + PK.escapeHtml(p.name) + '</span>' +
        '<button class="pin-edit" style="padding:2px 8px;font-size:12px">✏️</button></div>' +
        '<div class="meta">(' + p.x + ', ' + p.y + ') ・ ' + PK.posWord(p) + ' ・ ' + kind.label + ' ・ by ' + PK.escapeHtml(p.author || '?') + '</div>' +
        (p.desc ? '<div class="desc">' + PK.escapeHtml(p.desc) + '</div>' : '') +
        residentSummary;
      div.addEventListener('click', function() { jumpToPin(p); });
      div.querySelector('.pin-edit').addEventListener('click', function(e) { e.stopPropagation(); openDialog(p.x, p.y, p); });
      list.appendChild(div);
    }
    // お絵描きオブジェクト一覧との連携契約
    PK.draw && PK.draw.renderListItems && PK.draw.renderListItems(list);
  }
  PK.on('refresh', renderList);

  PK.pins = { openDialog: openDialog, pokemonLocOf: pokemonLocOf, renderList: renderList, jumpToPin: jumpToPin };
})();
