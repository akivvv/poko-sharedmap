// ============================================================
// draw.js — ピクセルアートエディタ(共有ドットレイヤー)
//
// 【仕様(仕様書§6)】
//   - ベース地図を 46×46(PK.GRID)の論理ドット格子として扱い、
//     ✏️モード中のタップ/ドラッグでセルを直接塗る(消しゴムはセルを消す)
//   - データは PK.state.pixels = { "gx,gy": "#rrggbb" } の共有1レイヤー。
//     ラベル・作者・オブジェクトの概念はなし。塗った結果=完成マップ
//   - 色はカラーピッカーで自由選択
//   - レイヤーは標準表示。ツールバーのチェックで非表示にできる(端末ごとの表示設定)
//   - 同期: ストローク終了時にまとめて backend.savePixels(patch) を送る
//
// 【mapview.js との契約】
//   PK.draw.ready = true で✏️モード中の1本指ドラッグが onStrokeStart/Move/End に届く
//   renderOverlay(ctx, {view, toScreen}) で セル+(✏️モード中のみ)格子線 を描画
// ============================================================

(() => {
  const $ = PK.$, state = PK.state;

  const cellSize = () => PK.mapview.mapSize().w / PK.GRID;

  // ---- 編集状態 ----
  let color = '#a0744a';   // 初期色: 道路向けの茶色
  let eraser = false;
  let pending = {};        // ストローク中の未送信パッチ { "gx,gy": color|null }

  // ---- ツールバーUI(#drawbar に動的生成) ----
  let eraserBtn, showChk, colorInput;

  function buildBar() {
    const bar = $('drawbar');
    bar.innerHTML = '';

    // 色(カラーピッカーで自由選択)
    colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.value = color;
    colorInput.title = '塗る色';
    colorInput.style.cssText = 'width:38px;height:30px;padding:1px;border:1px solid #4a5870;border-radius:6px;background:var(--panel2);cursor:pointer';
    colorInput.addEventListener('input', () => { color = colorInput.value; setEraser(false); });
    bar.appendChild(colorInput);

    // 消しゴム
    eraserBtn = document.createElement('button');
    eraserBtn.textContent = '🩹 消しゴム';
    eraserBtn.style.cssText = 'font-size:12px;padding:6px 10px;min-height:0;border-radius:8px';
    eraserBtn.addEventListener('click', () => setEraser(!eraser));
    bar.appendChild(eraserBtn);

    // 表示トグル(標準ON。端末ごとの設定)
    const lbl = document.createElement('label');
    lbl.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:12px;color:var(--sub);margin:0;white-space:nowrap';
    showChk = document.createElement('input');
    showChk.type = 'checkbox';
    showChk.checked = state.showPixels;
    showChk.style.cssText = 'width:15px;height:15px;accent-color:var(--accent)';
    showChk.addEventListener('change', () => { state.showPixels = showChk.checked; PK.refresh(); });
    lbl.appendChild(showChk);
    lbl.appendChild(document.createTextNode('👁 ドットを表示'));
    bar.appendChild(lbl);

    // 全消去(強制削除モード中のみ表示)
    const clearBtn = document.createElement('button');
    clearBtn.textContent = '🗑️ ドット全消去';
    clearBtn.className = 'danger';
    clearBtn.style.cssText = 'font-size:12px;padding:6px 10px;min-height:0;border-radius:8px';
    clearBtn.addEventListener('click', () => {
      if (!state.forceDelete) { PK.toast('全消去は「強制削除モード」をONにしてから'); return; }
      if (!confirm('ドットレイヤーをすべて消去します。全員のマップに反映されます。よろしいですか?')) return;
      state.pixels = {};
      state.backend.clearPixels();
      PK.refresh();
    });
    bar.appendChild(clearBtn);

    updateBar();
  }

  function setEraser(on) {
    eraser = on;
    updateBar();
  }

  function updateBar() {
    if (eraserBtn) {
      eraserBtn.style.background = eraser ? 'var(--accent)' : '';
      eraserBtn.style.color = eraser ? '#1e2530' : '';
    }
    if (colorInput) colorInput.style.opacity = eraser ? '0.4' : '1';
  }

  // ---- セル塗り(画像px → 格子セル) ----
  function paintAt(p) {
    if (!state.baseMap) return;
    const cs = cellSize();
    const gx = Math.floor(p.x / cs), gy = Math.floor(p.y / cs);
    if (gx < 0 || gy < 0 || gx >= PK.GRID || gy >= PK.GRID) return;
    const key = gx + ',' + gy;
    const val = eraser ? null : color;
    if (pending[key] === val) return;
    if (eraser && !(key in state.pixels) && !(key in pending)) return; // 何もない所の消去は無視
    pending[key] = val;
    // ローカル即時反映
    if (val === null) delete state.pixels[key];
    else state.pixels[key] = val;
    PK.mapview.render();
  }

  function flush() {
    const keys = Object.keys(pending);
    if (!keys.length) return;
    state.backend.savePixels(pending);
    pending = {};
  }

  // ---- ストローク入力(mapview から画像px座標で届く) ----
  function onStrokeStart(p) { paintAt(p); lastP = p; }
  function onStrokeMove(p) {
    // 速いドラッグでセルを飛ばさないよう前回点から補間
    if (lastP) {
      const cs = cellSize();
      const steps = Math.ceil(Math.hypot(p.x - lastP.x, p.y - lastP.y) / (cs / 3)) || 1;
      for (let t = 1; t <= steps; t++) {
        paintAt({ x: lastP.x + (p.x - lastP.x) * t / steps, y: lastP.y + (p.y - lastP.y) * t / steps });
      }
    } else {
      paintAt(p);
    }
    lastP = p;
  }
  function onStrokeEnd() { lastP = null; flush(); }
  function onStrokeCancel() { lastP = null; flush(); }
  let lastP = null;

  // ---- 描画(セル+✏️モード中は格子線) ----
  function renderOverlay(ctx, { view, toScreen }) {
    const cs = cellSize();
    const csScr = cs * view.scale; // 画面上のセルサイズ

    // セル
    for (const [key, col] of Object.entries(state.pixels)) {
      const [gx, gy] = key.split(',').map(Number);
      const s = toScreen({ x: gx * cs, y: gy * cs });
      if (s.x < -csScr || s.y < -csScr || s.x > ctx.canvas.width || s.y > ctx.canvas.height) continue;
      ctx.fillStyle = col;
      ctx.fillRect(s.x, s.y, csScr + 0.5, csScr + 0.5);
    }

    // ✏️モード中: 格子線をうっすら表示
    if (state.mode === 'draw' && csScr >= 5) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1;
      const o = toScreen({ x: 0, y: 0 });
      const end = toScreen({ x: PK.GRID * cs, y: PK.GRID * cs });
      for (let i = 0; i <= PK.GRID; i++) {
        const x = o.x + i * csScr, y = o.y + i * csScr;
        ctx.beginPath(); ctx.moveTo(x, Math.max(0, o.y)); ctx.lineTo(x, Math.min(ctx.canvas.height, end.y)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(Math.max(0, o.x), y); ctx.lineTo(Math.min(ctx.canvas.width, end.x), y); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // ---- モード連動 ----
  PK.on('mode', m => {
    if (m !== 'draw') { setEraser(false); flush(); }
    PK.refresh();
  });

  buildBar();

  PK.draw = {
    ready: true,
    renderOverlay,
    onStrokeStart,
    onStrokeMove,
    onStrokeEnd,
    onStrokeCancel,
  };
})();
