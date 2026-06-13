// ============================================================
// clip.js — スクショ取り込み・切り抜き・ベース地図管理
//
// 【仕様(仕様書§7)】
//   - スクショは一律解像度(1920×1080想定、レイアウト例: docs/images/input_image.jpg)
//     ミニマップは左下の角丸パネル内。プリセット枠でワンタップ切り抜き(微調整UI不要)
//   - 切り抜き結果= ベース地図(マスタ)。backend.setBaseMap() で保存
//   - ベース地図はダウンロードできる(完成マップは PNG出力で取得)
//   - 画像は最大辺1600px・JPEG圧縮(約1.4MB以下)に自動変換してから保存
//
// 【切り抜き枠の根拠】
//   input_image.jpg(1920×1080)の海ピクセル解析で x=32, y=562, 一辺=484px の正方形。
//   入力解像度が異なる場合は比率でスケールする。
// ============================================================

(() => {
  const $ = PK.$, state = PK.state;

  // ---- プリセット切り抜き枠(1920×1080基準の相対比率) ----
  const CLIP_PRESET = { rx: 32 / 1920, ry: 562 / 1080, rSize: 484 / 1920 };

  // ---- 画像を縮小・JPEG圧縮して保存用オブジェクトにする ----
  function compressImage(img, name) {
    const MAX = 1600;
    const sc = Math.min(1, MAX / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    const w = Math.round((img.naturalWidth || img.width) * sc);
    const h = Math.round((img.naturalHeight || img.height) * sc);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    let q = 0.85, dataUrl = c.toDataURL('image/jpeg', q);
    while (dataUrl.length > 1.4e6 && q > 0.4) { q -= 0.1; dataUrl = c.toDataURL('image/jpeg', q); }
    return { dataUrl, width: w, height: h, name, updatedBy: state.myName, updatedAt: Date.now() };
  }

  // ---- 指定矩形を切り抜いて圧縮オブジェクトを返す ----
  function cropAndCompress(img, cx, cy, cSize, name) {
    const c = document.createElement('canvas');
    c.width = cSize; c.height = cSize;
    c.getContext('2d').drawImage(img, cx, cy, cSize, cSize, 0, 0, cSize, cSize);
    const MAX = 1600;
    const sc = Math.min(1, MAX / cSize);
    const w = Math.round(cSize * sc), h = Math.round(cSize * sc);
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    out.getContext('2d').drawImage(c, 0, 0, w, h);
    let q = 0.85, dataUrl = out.toDataURL('image/jpeg', q);
    while (dataUrl.length > 1.4e6 && q > 0.4) { q -= 0.1; dataUrl = out.toDataURL('image/jpeg', q); }
    return { dataUrl, width: w, height: h, name, updatedBy: state.myName, updatedAt: Date.now() };
  }

  function saveBaseMap(mapObj) {
    state.backend.setBaseMap(mapObj);
    PK.mapview.resetViewFlag();
    PK.toast('ベース地図を設定しました');
  }

  // ---- #clipDialog を組み立ててプレビューを表示 ----
  function openClipDialog(img, fileName) {
    const dlg = $('clipDialog');
    const iw = img.naturalWidth, ih = img.naturalHeight;

    const clipX    = Math.round(CLIP_PRESET.rx    * iw);
    const clipY    = Math.round(CLIP_PRESET.ry    * ih);
    const clipSize = Math.round(CLIP_PRESET.rSize * iw);

    // プレビュー(最大540px)に枠を描く
    const MAX_PREVIEW = 540;
    const scale = Math.min(1, MAX_PREVIEW / iw, MAX_PREVIEW / ih);
    const pw = Math.round(iw * scale), ph = Math.round(ih * scale);
    const canvas = document.createElement('canvas');
    canvas.width = pw; canvas.height = ph;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, pw, ph);

    const fx = Math.round(clipX * scale), fy = Math.round(clipY * scale), fs = Math.round(clipSize * scale);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, pw, fy);
    ctx.fillRect(0, fy, fx, fs);
    ctx.fillRect(fx + fs, fy, pw - fx - fs, fs);
    ctx.fillRect(0, fy + fs, pw, ph - fy - fs);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(fx, fy, fs, fs);
    ctx.setLineDash([]);

    dlg.innerHTML = `
      <div class="clip-dlg-inner">
        <h3 style="margin:0 0 8px">📷 切り抜き範囲を確認</h3>
        <p style="font-size:12px;color:var(--sub);margin:0 0 8px">
          白枠の範囲がミニマップとして取り込まれます
        </p>
        <div style="overflow:auto;max-height:60vh;text-align:center">
          <img src="${canvas.toDataURL('image/jpeg', 0.92)}" style="max-width:100%;border-radius:6px">
        </div>
        <div class="row" style="margin-top:12px;gap:8px">
          <button id="clipBtnFull">全体をそのまま使う</button>
          <button id="clipBtnCancel">キャンセル</button>
          <button id="clipBtnCrop" class="primary">✂️ この範囲で取り込む</button>
        </div>
      </div>
    `;

    $('clipBtnCrop').addEventListener('click', () => {
      if (state.baseMap && !confirm('すでにベース地図があります。置き換えますか?(ピンとドットはそのまま残ります)')) return;
      saveBaseMap(cropAndCompress(img, clipX, clipY, clipSize, fileName));
      dlg.close();
    });
    $('clipBtnFull').addEventListener('click', () => {
      if (state.baseMap && !confirm('すでにベース地図があります。置き換えますか?(ピンとドットはそのまま残ります)')) return;
      saveBaseMap(compressImage(img, fileName));
      dlg.close();
    });
    $('clipBtnCancel').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }, { once: true });
    dlg.showModal();
  }

  // ---- 「📷 スクショを取り込む」 ----
  const bgFile = $('bgFile');
  $('btnUploadBg').addEventListener('click', () => bgFile.click());
  bgFile.addEventListener('change', e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 20e6) { PK.toast('画像が大きすぎます(20MBまで)'); return; }
    const img = new Image();
    img.onload = () => openClipDialog(img, file.name);
    img.onerror = () => PK.toast('画像を読み込めませんでした');
    img.src = URL.createObjectURL(file);
  });

  // ---- 「💾 ベース地図を保存」(actionsに動的追加) ----
  const btnDownload = document.createElement('button');
  btnDownload.id = 'btnDownloadMap';
  btnDownload.textContent = '💾 ベース地図を保存';
  $('btnUploadBg').insertAdjacentElement('afterend', btnDownload);
  btnDownload.addEventListener('click', () => {
    if (!state.baseMap || !state.baseMap.dataUrl) { PK.toast('ベース地図がありません'); return; }
    const a = document.createElement('a');
    a.href = state.baseMap.dataUrl;
    a.download = 'basemap.jpg';
    a.click();
    PK.toast('ベース地図をダウンロードしました');
  });

  PK.clip = { compressImage };
})();
