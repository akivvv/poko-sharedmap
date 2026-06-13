// ============================================================
// export.js — 出力(JSON / PNG)
// PNG = ベース地図+ドットレイヤー+ピンを合成した「完成マップ」
// ============================================================

(() => {
  const $ = PK.$, state = PK.state, KINDS = PK.KINDS;
  const exportDialog = $('exportDialog');
  let exportFilename = 'export.txt';

  function showExport(title, text, filename) {
    $('exportTitle').textContent = title;
    $('exportText').value = text;
    exportFilename = filename;
    exportDialog.showModal();
  }
  $('exportClose').addEventListener('click', () => exportDialog.close());
  $('exportCopy').addEventListener('click', () => {
    const ta = $('exportText');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ta.value);
    else { ta.select(); document.execCommand('copy'); }
  });
  $('exportDownload').addEventListener('click', () => {
    const blob = new Blob([$('exportText').value], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = exportFilename;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // ---- JSON ----
  $('btnExportJSON').addEventListener('click', () => {
    const { w, h } = PK.mapview.mapSize();
    const data = {
      format: 'pokomap-v5',
      exportedAt: new Date().toISOString(),
      coordinateSystem: '左上が(0,0)、xは右、yは下に増加(単位:px)。pixelsは46×46格子のセル座標"gx,gy"',
      grid: PK.GRID,
      image: state.baseMap ? { width: w, height: h, name: state.baseMap.name } : null,
      pins: Object.values(state.pins).map(p => Object.assign({}, p, { xPercent: PK.pct(p.x, w), yPercent: PK.pct(p.y, h), position: PK.posWord(p) })),
      pixels: state.pixels,
    };
    showExport('📄 JSONデータ', JSON.stringify(data, null, 2), 'pokomap-data.json');
  });

  // ---- 合成キャンバスを作る(PNG出力用) ----
  function buildComposite(withPins) {
    const { w, h } = PK.mapview.mapSize();
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (state.baseImage) g.drawImage(state.baseImage, 0, 0, w, h);
    else { g.fillStyle = '#181f29'; g.fillRect(0, 0, w, h); }

    // ドットレイヤー
    const cs = w / PK.GRID;
    for (const [key, col] of Object.entries(state.pixels)) {
      const [gx, gy] = key.split(',').map(Number);
      g.fillStyle = col;
      g.fillRect(Math.round(gx * cs), Math.round(gy * cs), Math.ceil(cs), Math.ceil(cs));
    }

    // ピン
    if (withPins) {
      const r = Math.max(12, Math.round(w / 70));
      for (const p of Object.values(state.pins)) {
        const kind = KINDS[p.kind] || KINDS.item;
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2);
        g.fillStyle = kind.color; g.fill();
        g.strokeStyle = '#222'; g.lineWidth = Math.max(2, r / 6); g.stroke();
        g.font = `${Math.round(r * 1.2)}px serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(p.emoji || kind.icon, p.x, p.y + 1);
        const fs = Math.max(12, Math.round(r * 0.9));
        g.font = `bold ${fs}px sans-serif`;
        g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.85)'; g.lineWidth = Math.max(3, fs / 4);
        g.strokeText(p.name, p.x, p.y - r * 1.6);
        g.fillText(p.name, p.x, p.y - r * 1.6);
      }
    }
    return c;
  }

  // ---- PNG(完成マップ) ----
  $('btnExportPNG').addEventListener('click', () => {
    const withPins = confirm('ピンも画像に含めますか?\n(OK=ピンあり / キャンセル=地図+ドットのみ)');
    const a = document.createElement('a');
    a.href = buildComposite(withPins).toDataURL('image/png');
    a.download = 'pokomap.png';
    a.click();
  });
})();
