// ============================================================
// mapview.js — キャンバス描画・ズーム/パン・入力ルーティング
// 所有: 統合担当(メイン)。フェーズ1エージェントは原則変更禁止。
//
// 【提供API】
//   PK.mapview.mapSize()            -> {w,h} 現在の地図サイズ(px)
//   PK.mapview.currentImage()       -> 表示中の Image(なければ null)
//   PK.mapview.toScreen({x,y}) / toImage({x,y})
//   PK.mapview.render() / fitView() / resetViewFlag()
//   PK.mapview.jumpTo({x,y})        指定座標へズーム&センタリング
//
// 【入力ルーティング】
//   表示/ピンモード: タップ → PK.emit('map:tap', {x,y}(画像px))
//   お絵描きモード(PK.draw.ready=true のとき):
//     1本指ドラッグ → PK.draw.onStrokeStart/Move/End(画像px)
//     2本指 → ピンチズーム/パン(常に有効)
//   描き込みオーバーレイ: PK.state.showDrawings のとき PK.draw.renderOverlay(ctx, helpers) を呼ぶ
// ============================================================

(() => {
  const canvas = PK.$('map');
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, ox: 0, oy: 0 };
  let viewInited = false;

  function mapSize() {
    const m = PK.state.baseMap;
    return m ? { w: m.width, h: m.height } : { w: 1200, h: 800 };
  }

  function currentImage() { return PK.state.baseImage; }

  function fitView() {
    const { w, h } = mapSize();
    const s = Math.min(canvas.width / w, canvas.height / h) * 0.97;
    view.scale = s;
    view.ox = (canvas.width - w * s) / 2;
    view.oy = (canvas.height - h * s) / 2;
    viewInited = true;
    render();
  }

  function resizeCanvas() {
    const r = PK.$('maparea').getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(r.width));
    canvas.height = Math.max(1, Math.round(r.height));
    if (!viewInited) fitView(); else render();
  }
  new ResizeObserver(resizeCanvas).observe(PK.$('maparea'));
  window.addEventListener('resize', resizeCanvas);

  const toScreen = p => ({ x: p.x * view.scale + view.ox, y: p.y * view.scale + view.oy });
  const toImage = s => ({ x: (s.x - view.ox) / view.scale, y: (s.y - view.oy) / view.scale });

  function zoomAt(sx, sy, factor) {
    const { w, h } = mapSize();
    const fit = Math.min(canvas.width / w, canvas.height / h) * 0.97;
    const ns = Math.min(Math.max(view.scale * factor, fit * 0.4), fit * 20);
    const f = ns / view.scale;
    view.ox = sx - (sx - view.ox) * f;
    view.oy = sy - (sy - view.oy) * f;
    view.scale = ns;
    render();
  }

  // ---- 描画 ----
  function pinIcon(p) { return p.emoji || (PK.KINDS[p.kind] || PK.KINDS.item).icon; }

  function render() {
    ctx.fillStyle = '#141a23';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const { w, h } = mapSize();
    const img = currentImage();
    ctx.save();
    ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
    if (img) {
      ctx.drawImage(img, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#181f29'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#56657d'; ctx.font = `${Math.round(w / 40)}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('📷「スクショを取り込む」でマップを設定してください', w / 2, h / 2);
    }
    ctx.restore();

    // ピクセルアートレイヤー(標準表示・仕様書§6)
    if ((PK.state.showPixels || PK.state.mode === 'draw') && PK.draw && PK.draw.renderOverlay) {
      PK.draw.renderOverlay(ctx, { view, toScreen, mapSize });
    }

    // ピン(画面上で一定サイズ)
    const r = 15;
    for (const p of Object.values(PK.state.pins)) {
      const kind = PK.KINDS[p.kind] || PK.KINDS.item;
      const s = toScreen(p);
      if (s.x < -60 || s.y < -60 || s.x > canvas.width + 60 || s.y > canvas.height + 60) continue;
      if (PK.state.highlightPin === p.id) {
        ctx.beginPath(); ctx.arc(s.x, s.y, r * 1.8, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffcb05'; ctx.lineWidth = 4; ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fillStyle = kind.color; ctx.fill();
      ctx.strokeStyle = '#222'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.font = `${Math.round(r * 1.2)}px serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(pinIcon(p), s.x, s.y + 1);
      ctx.font = 'bold 12px sans-serif';
      ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = 3;
      ctx.strokeText(p.name, s.x, s.y - r * 1.5);
      ctx.fillText(p.name, s.x, s.y - r * 1.5);
    }
  }

  // ---- 入力(タップ/パン/ピンチ/ストローク) ----
  const pointers = new Map();
  let dragInfo = null;
  let stroking = false;

  const drawModeActive = () => PK.state.mode === 'draw' && PK.draw && PK.draw.ready;

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pointers.size === 1) {
      if (drawModeActive()) {
        stroking = true;
        PK.draw.onStrokeStart(toImage({ x: e.offsetX, y: e.offsetY }));
      } else {
        dragInfo = { moved: false, lastX: e.offsetX, lastY: e.offsetY };
      }
    }
    if (pointers.size === 2) {
      if (stroking) { stroking = false; PK.draw.onStrokeCancel && PK.draw.onStrokeCancel(); }
      const [a, b] = [...pointers.values()];
      dragInfo = { moved: true, pinchDist: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  });

  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pointers.size === 1) {
      if (stroking) { PK.draw.onStrokeMove(toImage({ x: e.offsetX, y: e.offsetY })); return; }
      if (!dragInfo) return;
      const dx = e.offsetX - dragInfo.lastX, dy = e.offsetY - dragInfo.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragInfo.moved = true;
      if (dragInfo.moved) { view.ox += dx; view.oy += dy; render(); }
      dragInfo.lastX = e.offsetX; dragInfo.lastY = e.offsetY;
    } else if (pointers.size === 2 && dragInfo) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (dragInfo.pinchDist) zoomAt(mid.x, mid.y, dist / dragInfo.pinchDist);
      dragInfo.pinchDist = dist;
    }
  });

  canvas.addEventListener('pointerup', e => {
    const wasTap = pointers.size === 1 && dragInfo && !dragInfo.moved && !stroking;
    if (stroking && pointers.size === 1) { stroking = false; PK.draw.onStrokeEnd(); }
    pointers.delete(e.pointerId);
    if (wasTap) {
      const ip = toImage({ x: e.offsetX, y: e.offsetY });
      PK.emit('map:tap', { x: Math.round(ip.x), y: Math.round(ip.y) });
    }
    if (pointers.size === 0) dragInfo = null;
    if (pointers.size === 1 && dragInfo) {
      const [p] = [...pointers.values()];
      dragInfo = { moved: false, lastX: p.x, lastY: p.y };
    }
  });
  canvas.addEventListener('pointercancel', e => {
    pointers.delete(e.pointerId);
    if (stroking) { stroking = false; PK.draw.onStrokeCancel && PK.draw.onStrokeCancel(); }
    if (!pointers.size) dragInfo = null;
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    zoomAt(e.offsetX, e.offsetY, Math.pow(1.0015, -e.deltaY));
  }, { passive: false });

  PK.$('zoomIn').addEventListener('click', () => zoomAt(canvas.width / 2, canvas.height / 2, 1.4));
  PK.$('zoomOut').addEventListener('click', () => zoomAt(canvas.width / 2, canvas.height / 2, 1 / 1.4));
  PK.$('zoomFit').addEventListener('click', fitView);

  function jumpTo(p) {
    const { w, h } = mapSize();
    const fit = Math.min(canvas.width / w, canvas.height / h) * 0.97;
    if (view.scale < fit * 2) view.scale = fit * 2.5;
    view.ox = canvas.width / 2 - p.x * view.scale;
    view.oy = canvas.height / 2 - p.y * view.scale;
    render();
  }

  PK.mapview = {
    mapSize, currentImage, toScreen, toImage, render, fitView, jumpTo,
    resize: resizeCanvas,
    resetViewFlag() { viewInited = false; },
    get view() { return view; },
  };
  PK.on('refresh', render);
  resizeCanvas();
})();
