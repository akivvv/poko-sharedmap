// ============================================================
// draw.js — お絵描き機能(セッション・ストローク・消しゴム)
// 所有: お絵描き担当エージェント
//
// 【仕様(仕様書§6)】
//   - ベクター方式。描画セッション(ラベル・色を選んで描き始め〜「完了」)が1オブジェクト
//     drawing = { id, label, color, strokes: [[x,y,x,y,...], ...], hidden, author, authorId, createdAt }
//   - ストローク座標は画像px。前点から5px以上のときだけ追加(間引き)
//   - 消しゴムはストローク単位の削除(ラスター消しではない)
//   - 標準では非表示(PK.state.showDrawings)。お絵描きモード中は自動で表示ON
//   - 色はカラーピッカーで自由選択(プロンプト出力時は最も近い基本色名に丸める)
//   - ツールはフリーハンドのみ
//
// 【提供API】
//   PK.draw.ready                      true でmapviewがストロークイベントを流す
//   PK.draw.renderOverlay(ctx, {view, toScreen})
//   PK.draw.onStrokeStart/Move/End/Cancel(画像px)
//   PK.draw.promptLines()              AIプロンプト用の行配列(hidden含む全描き込み)
//   PK.draw.renderListItems(container) ピン一覧の末尾に描き込みカードを追加(冪等)
// ============================================================

(() => {
  const $ = PK.$, state = PK.state;

  // ---- 色 → 日本語名(プロンプト用に最も近い基本色名へ丸める) ----
  const COLOR_NAMES = [
    ['茶色', '#a0744a'], ['青', '#4a90d9'], ['水色', '#7fd4e8'], ['黄緑', '#7ec850'], ['深緑', '#2e7d32'],
    ['赤', '#d94a4a'], ['オレンジ', '#e8943a'], ['黄色', '#e8d44a'], ['ピンク', '#e87fb0'], ['紫', '#9b59b6'],
    ['白', '#f0f0f0'], ['グレー', '#9aa0a8'], ['黒', '#202020'],
  ];
  const hex2rgb = h => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [v >> 16 & 255, v >> 8 & 255, v & 255];
  };
  const colorName = hex => {
    const c = hex2rgb(hex);
    if (!c) return hex || '?';
    let best = '?', bd = Infinity;
    for (const [name, ref] of COLOR_NAMES) {
      const r = hex2rgb(ref);
      const d = (c[0] - r[0]) ** 2 + (c[1] - r[1]) ** 2 + (c[2] - r[2]) ** 2;
      if (d < bd) { bd = d; best = name; }
    }
    return best;
  };

  const MIN_DIST = 5; // 間引き: 前点から画像pxでこの距離以上のときだけ追加

  // ---- 編集中セッション ----
  const session = {
    color: '#a0744a', // 初期色: 道路向けの茶色
    eraser: false,
    strokes: [],     // 確定前ストローク [[x,y,...], ...]
    current: null,   // 描画中ストローク [x,y,...]
  };

  // ---- ツールバーUI(#drawbar に動的生成) ----
  let labelInput, eraserBtn, showChk, colorInput;

  function buildBar() {
    const bar = $('drawbar');
    bar.innerHTML = '';

    // ラベル入力
    labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.value = '道路';
    labelInput.maxLength = 30;
    labelInput.placeholder = 'ラベル(例: 道路)';
    labelInput.style.cssText = 'width:110px;font-size:13px';
    bar.appendChild(labelInput);

    // 色(カラーピッカーで自由選択)
    colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.value = session.color;
    colorInput.title = '線の色';
    colorInput.style.cssText = 'width:38px;height:30px;padding:1px;border:1px solid #4a5870;border-radius:6px;background:var(--panel2);cursor:pointer';
    colorInput.addEventListener('input', () => { session.color = colorInput.value; setEraser(false); });
    bar.appendChild(colorInput);

    // 消しゴム
    eraserBtn = document.createElement('button');
    eraserBtn.textContent = '🩹 消しゴム';
    eraserBtn.style.cssText = 'font-size:12px;padding:6px 10px;min-height:0;border-radius:8px';
    eraserBtn.addEventListener('click', () => setEraser(!session.eraser));
    bar.appendChild(eraserBtn);

    // 完了
    const doneBtn = document.createElement('button');
    doneBtn.textContent = '✅ 完了';
    doneBtn.className = 'primary';
    doneBtn.style.cssText = 'font-size:12px;padding:6px 10px;min-height:0;border-radius:8px';
    doneBtn.addEventListener('click', finishSession);
    bar.appendChild(doneBtn);

    // モードを抜けた後の表示トグル(標準は非表示)
    const lbl = document.createElement('label');
    lbl.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:12px;color:var(--sub);margin:0;white-space:nowrap';
    showChk = document.createElement('input');
    showChk.type = 'checkbox';
    showChk.style.cssText = 'width:15px;height:15px;accent-color:var(--accent)';
    showChk.addEventListener('change', () => {
      // お絵描きモード中は常に表示(完了確認のため)。モード外への持ち越し設定
      if (state.mode !== 'draw') { state.showDrawings = showChk.checked; PK.refresh(); }
    });
    lbl.appendChild(showChk);
    lbl.appendChild(document.createTextNode('👁 描き込みを表示'));
    bar.appendChild(lbl);

    updateBar();
  }

  function setEraser(on) {
    session.eraser = on;
    updateBar();
  }

  function updateBar() {
    if (eraserBtn) {
      eraserBtn.style.background = session.eraser ? 'var(--accent)' : '';
      eraserBtn.style.color = session.eraser ? '#1e2530' : '';
    }
    if (colorInput) colorInput.style.opacity = session.eraser ? '0.4' : '1';
  }

  // ---- モード連動 ----
  PK.on('mode', m => {
    if (m === 'draw') {
      state.showDrawings = true; // モード中は自動表示
      PK.refresh();
    } else {
      // 描きかけのセッションは破棄せず保存(データ消失防止)
      if (session.strokes.length) finishSession(true);
      session.current = null;
      setEraser(false);
      state.showDrawings = showChk ? showChk.checked : false; // 標準は非表示
      PK.refresh();
    }
  });

  // ---- セッション確定 ----
  function finishSession(auto) {
    if (!session.strokes.length) {
      if (auto !== true) PK.toast('まだ何も描かれていません');
      return;
    }
    const drawing = {
      id: PK.uid(),
      label: labelInput.value.trim() || '描き込み',
      color: session.color,
      strokes: session.strokes,
      hidden: false,
      author: state.myName,
      authorId: state.deviceId,
      createdAt: Date.now(),
    };
    session.strokes = [];
    session.current = null;
    state.drawings[drawing.id] = drawing;
    state.backend.saveDrawing(drawing);
    PK.refresh();
    PK.toast(`✏️「${drawing.label}」を保存しました`);
  }

  // ---- ストローク入力(mapview から画像px座標で届く) ----
  function onStrokeStart(p) {
    if (session.eraser) { eraseAt(p); return; }
    session.current = [r1(p.x), r1(p.y)];
    PK.mapview.render();
  }

  function onStrokeMove(p) {
    if (session.eraser) { eraseAt(p); return; }
    const c = session.current;
    if (!c) return;
    const lx = c[c.length - 2], ly = c[c.length - 1];
    if (Math.hypot(p.x - lx, p.y - ly) >= MIN_DIST) { // 間引き
      c.push(r1(p.x), r1(p.y));
      PK.mapview.render();
    }
  }

  function onStrokeEnd() {
    if (session.current && session.current.length >= 4) {
      session.strokes.push(session.current);
    }
    session.current = null;
    PK.mapview.render();
  }

  function onStrokeCancel() {
    session.current = null;
    PK.mapview.render();
  }

  const r1 = v => Math.round(v * 10) / 10;

  // ---- 消しゴム(触れたストローク単位で削除) ----
  function eraseAt(p) {
    const hitR = 12 / PK.mapview.view.scale; // 画面12px相当
    // 1) 編集中セッションのストローク
    for (let i = session.strokes.length - 1; i >= 0; i--) {
      if (strokeHit(session.strokes[i], p, hitR)) {
        session.strokes.splice(i, 1);
        PK.mapview.render();
      }
    }
    // 2) 確定済み drawing のストローク
    for (const dr of Object.values(state.drawings)) {
      if (!Array.isArray(dr.strokes)) continue;
      const rest = dr.strokes.filter(s => !strokeHit(s, p, hitR));
      if (rest.length === dr.strokes.length) continue;
      if (rest.length === 0) {
        delete state.drawings[dr.id];
        state.backend.deleteDrawing(dr.id);
        PK.toast(`✏️「${dr.label}」を消しました`);
      } else {
        dr.strokes = rest;
        state.backend.saveDrawing(dr);
      }
      PK.refresh();
    }
  }

  // 点pがストローク(折れ線)から距離r以内か
  function strokeHit(stroke, p, r) {
    if (!stroke || stroke.length < 2) return false;
    if (stroke.length === 2) return Math.hypot(stroke[0] - p.x, stroke[1] - p.y) <= r;
    for (let i = 0; i + 3 < stroke.length; i += 2) {
      if (segDist(p, stroke[i], stroke[i + 1], stroke[i + 2], stroke[i + 3]) <= r) return true;
    }
    return false;
  }

  function segDist(p, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((p.x - x1) * dx + (p.y - y1) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (x1 + dx * t), p.y - (y1 + dy * t));
  }

  // ---- オーバーレイ描画(ctxは画面座標系。toScreenで変換) ----
  function renderOverlay(ctx, { view, toScreen }) {
    const lw = Math.max(3, 6 * view.scale);

    const drawStroke = (stroke, color, alpha, dashed) => {
      if (!stroke || stroke.length < 2) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash(dashed ? [lw * 2, lw * 1.5] : []);
      ctx.beginPath();
      const s0 = toScreen({ x: stroke[0], y: stroke[1] });
      ctx.moveTo(s0.x, s0.y);
      if (stroke.length === 2) ctx.lineTo(s0.x + 0.1, s0.y); // 1点ストロークは点として
      for (let i = 2; i + 1 < stroke.length; i += 2) {
        const s = toScreen({ x: stroke[i], y: stroke[i + 1] });
        ctx.lineTo(s.x, s.y);
      }
      ctx.stroke();
      ctx.restore();
    };

    // 確定済み: 通常=実線 / hidden=半透明点線
    for (const dr of Object.values(state.drawings)) {
      if (!Array.isArray(dr.strokes)) continue;
      for (const s of dr.strokes) drawStroke(s, dr.color || '#e57373', dr.hidden ? 0.3 : 0.85, !!dr.hidden);
    }

    // 編集中セッション(お絵描きモード中のみ。少し明るめに)
    if (state.mode === 'draw') {
      for (const s of session.strokes) drawStroke(s, session.color, 0.95, false);
      if (session.current) drawStroke(session.current, session.color, 0.95, false);
    }
  }

  // ---- AIプロンプト出力 ----
  function promptLines() {
    const lines = [];
    const arr = Object.values(state.drawings).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    for (const dr of arr) {
      if (!Array.isArray(dr.strokes) || !dr.strokes.length) continue;
      const parts = dr.strokes.map(s => samplePoints(s, 12)
        .map(pt => `(${pt[0]},${pt[1]})`).join('→'));
      lines.push(`描き込み「${dr.label}」: ${parts.join(' / ')}(${colorName(dr.color)})`);
    }
    return lines;
  }

  // ストロークを最大n点に等間隔サンプリング
  function samplePoints(stroke, n) {
    const cnt = Math.floor(stroke.length / 2);
    const out = [];
    if (cnt <= 0) return out;
    const take = Math.min(n, cnt);
    for (let i = 0; i < take; i++) {
      const idx = take === 1 ? 0 : Math.round(i * (cnt - 1) / (take - 1));
      out.push([Math.round(stroke[idx * 2]), Math.round(stroke[idx * 2 + 1])]);
    }
    return out;
  }

  // ---- ピン一覧への表示(冪等: 既存の描き込みカードを消してから追加) ----
  function renderListItems(container) {
    if (!container) return;
    for (const el of container.querySelectorAll('[data-drawitem]')) el.remove();
    const arr = Object.values(state.drawings).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    for (const dr of arr) {
      const n = Array.isArray(dr.strokes) ? dr.strokes.length : 0;
      const mine = state.forceDelete || dr.authorId === state.deviceId;
      const div = document.createElement('div');
      div.className = 'pin-item';
      div.dataset.drawitem = dr.id;
      div.style.borderLeftColor = dr.color || '#e57373';
      if (dr.hidden) div.style.opacity = '0.6';
      div.innerHTML = `
        <div class="name"><span>✏️ ${PK.escapeHtml(dr.label || '描き込み')}(${n}ストローク)</span>
          <button class="dr-vis" style="padding:2px 8px;font-size:12px">${dr.hidden ? '🙈 非表示' : '👁 表示'}</button>
          <button class="dr-del" style="padding:2px 8px;font-size:12px" ${mine ? '' : 'disabled title="あなたの描き込みではありません(強制削除モードでON)"'}>🗑️</button>
        </div>
        <div class="meta">${colorName(dr.color)} ・ by ${PK.escapeHtml(dr.author || '?')}${dr.hidden ? ' ・ 非表示中' : ''}</div>`;
      // カードタップで先頭座標へジャンプ(表示ONにして見えるように)
      div.addEventListener('click', () => {
        if (!n) return;
        state.showDrawings = true;
        if (showChk && state.mode !== 'draw') showChk.checked = true;
        PK.openSheet && PK.openSheet(false);
        PK.mapview.jumpTo({ x: dr.strokes[0][0], y: dr.strokes[0][1] });
      });
      // 表示/非表示切替(誰でも可)
      div.querySelector('.dr-vis').addEventListener('click', e => {
        e.stopPropagation();
        dr.hidden = !dr.hidden;
        state.backend.saveDrawing(dr);
        PK.refresh();
      });
      // 削除(作者のみ。forceDeleteなら誰でも)
      div.querySelector('.dr-del').addEventListener('click', e => {
        e.stopPropagation();
        if (!(state.forceDelete || dr.authorId === state.deviceId)) return;
        if (!confirm(`描き込み「${dr.label}」を削除しますか?\n(AI生成に使う場合は削除せず「非表示」がおすすめです)`)) return;
        delete state.drawings[dr.id];
        state.backend.deleteDrawing(dr.id);
        PK.refresh();
      });
      container.appendChild(div);
    }
  }

  // ピン一覧の再描画後に描き込みカードを末尾へ追加
  // (pins.js の renderList が先に登録済みのため、この refresh 購読は常に後で走る)
  PK.on('refresh', () => renderListItems($('pinlist')));

  buildBar();

  PK.draw = {
    ready: true, // 実装完了。mapview がストロークイベントを流し始める
    renderOverlay,
    onStrokeStart,
    onStrokeMove,
    onStrokeEnd,
    onStrokeCancel,
    promptLines,
    renderListItems,
  };
})();
