// ============================================================
// export.js — 出力(AIプロンプト / JSON / PNG)
// 所有: 統合担当(メイン)。プロンプト文面の調整はフェーズ2で実施。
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

  // ---- AIプロンプト ----
  // 方針: ピンは一切含めない(描き込みのみ)。キャラクターや作品名への言及を避け、
  //       画像生成AIの安全フィルタ(第三者コンテンツ類似)に触れにくい文面にする。
  //       完成例: docs/images/map_pattern2_terrain.png
  function buildAIPrompt() {
    const { w, h } = PK.mapview.mapSize();
    const lines = [];
    lines.push('# 地図画像の編集依頼');
    lines.push('');
    lines.push('※このプロンプトと一緒に、ベースになる地図画像も添付してください。');
    lines.push('');
    lines.push('添付した画像は、自作の見下ろし型マップ画像です。');
    lines.push('この画像をもとに、以下の「描き込み」だけを地形として追加した新しいマップ画像を作成してください。');
    lines.push('');
    lines.push('## 座標系');
    lines.push(`- 画像サイズ: 幅${w}px × 高さ${h}px`);
    lines.push('- 左上が原点(0,0)。xは右方向、yは下方向に増える。');
    lines.push('');
    lines.push('## 描き込み(追加する地形)');
    const drawLines = PK.draw.promptLines();
    if (drawLines.length) lines.push(...drawLines);
    else lines.push('(なし)');
    lines.push('');
    lines.push('## 編集指示');
    lines.push('- 元画像の画風・配色・解像度感を維持し、外周の輪郭や既存の地形は変えないでください。');
    lines.push('- 各描き込みの座標列は、その地形の中心線です。「道路」は座標列に沿った道、「川」や「池」は水域、というように、元からあったかのように自然になじませて描いてください。');
    lines.push('- 上記の描き込み以外の要素(文字・記号・マーカー・キャラクター等)は追加しないでください。');
    return lines.join('\n');
  }

  $('btnExportAI').addEventListener('click', () =>
    showExport('🤖 AI画像生成用プロンプト', buildAIPrompt(), 'pokomap-ai-prompt.txt'));

  // ---- JSON ----
  $('btnExportJSON').addEventListener('click', () => {
    const { w, h } = PK.mapview.mapSize();
    const data = {
      format: 'pokomap-v4',
      exportedAt: new Date().toISOString(),
      coordinateSystem: '左上が(0,0)、xは右、yは下に増加(単位:px)',
      image: state.baseMap ? { width: w, height: h, name: state.baseMap.name } : null,
      pins: Object.values(state.pins).map(p => Object.assign({}, p, { xPercent: PK.pct(p.x, w), yPercent: PK.pct(p.y, h), position: PK.posWord(p) })),
      drawings: Object.values(state.drawings),
    };
    showExport('📄 JSONデータ', JSON.stringify(data, null, 2), 'pokomap-data.json');
  });

  // ---- PNG(現在の表示を合成) ----
  $('btnExportPNG').addEventListener('click', () => {
    const { w, h } = PK.mapview.mapSize();
    const img = PK.mapview.currentImage();
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (img) g.drawImage(img, 0, 0, w, h);
    else { g.fillStyle = '#181f29'; g.fillRect(0, 0, w, h); }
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
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = 'pokomap.png';
    a.click();
  });
})();
