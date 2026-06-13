// ============================================================
// clip.js — スクショ取り込み・切り抜き・地図2スロット管理
// 所有: 地図取込担当エージェント
//
// 【仕様(仕様書§7)】
//   - スクショは一律解像度(1920×1080想定、レイアウト例: docs/images/input_image.jpg)
//     ミニマップは左下の角丸パネル内の円形マップ。プリセット枠でワンタップ切り抜き(微調整UI不要)
//   - 切り抜き結果= ベース地図(マスタ)。backend.setBaseMap() で保存
//   - 生成地図のアップロード: backend.setGenMap() で保存。
//     ★アップロード成功時に「描き込みを非表示にしますか?」と確認(confirm)し、
//       OKなら全 drawings の hidden=true にして保存(削除はしない・仕様書§6)
//   - ベース地図/生成地図それぞれダウンロードできる
//   - 表示レイヤー切替UI(ベース/生成、生成があればデフォルト生成)→ PK.state.mapLayer を変更して PK.refresh()
//   - 画像は最大辺1600px・JPEG圧縮(約1.4MB以下)に自動変換してから保存(現実装の compressImage を流用可)
//
// 【フェーズ1 TODO(地図取込担当)】
//   1. プリセット枠の座標決定: docs/images/input_image.jpg を解析し、1920×1080 における
//      ミニマップ(円形地図を含む正方形領域)の px 範囲を定数化。解像度が違う入力は比率でスケール
//   2. 取り込みフロー: ファイル選択 → プレビューに切り抜き枠を重ねて表示 → 「この範囲で取り込む」ワンタップ確定
//      (index.html に #clipDialog を用意済み)
//   3. 生成地図アップロード+非表示確認、ダウンロード(ベース/生成)、レイヤー切替UI(#layerToggle)
//
// 【切り抜き枠の根拠】
//   docs/images/input_image.jpg (1920×1080) を目視解析:
//   左下の「まんまる最果ての島」角丸パネル内の円形ミニマップを包む正方形領域を計測。
//   パネル左端 x≈34px / 上端 y≈534px / 一辺≈317px
//   → 比率: rx=0.018, ry=0.494, rSize=0.165 (幅に対する比)
//   入力解像度が異なる場合は幅・高さそれぞれにこの比率をかけてスケールする。
// ============================================================

(() => {
  const $ = PK.$, state = PK.state;

  // ---- プリセット切り抜き枠(1920×1080基準の相対比率) ----
  // rx, ry: 左上角の (x/width, y/height)
  // rSize: 一辺の長さ / width  (正方形なので幅基準。高さ方向は rSize * (width/height) でスケール)
  // 実測値: input_image.jpg(1920×1080)の海ピクセル解析で x=32, y=562, 一辺=484px の正方形
  const CLIP_PRESET = { rx: 32 / 1920, ry: 562 / 1080, rSize: 484 / 1920 };

  // ============================================================
  // 画像を縮小・JPEG圧縮して保存用オブジェクトにする
  // ============================================================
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

  // ============================================================
  // canvas から指定矩形を切り抜いて圧縮オブジェクトを返す
  // ============================================================
  function cropAndCompress(img, cx, cy, cSize, name) {
    const c = document.createElement('canvas');
    c.width = cSize; c.height = cSize;
    c.getContext('2d').drawImage(img, cx, cy, cSize, cSize, 0, 0, cSize, cSize);
    // compressImage に渡すため、canvas を Image に見せかけるラッパー
    const fake = { naturalWidth: cSize, naturalHeight: cSize, width: cSize, height: cSize };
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

  // ============================================================
  // ベース地図を保存して地図表示をリセット
  // ============================================================
  function saveBaseMap(mapObj) {
    state.backend.setBaseMap(mapObj);
    PK.mapview.resetViewFlag();
    PK.toast('ベース地図を設定しました');
  }

  // ============================================================
  // #clipDialog を組み立ててプレビューを表示
  // ============================================================
  function openClipDialog(img, fileName) {
    const dlg = $('clipDialog');
    const iw = img.naturalWidth, ih = img.naturalHeight;

    // プリセット枠の px 座標計算
    const clipX    = Math.round(CLIP_PRESET.rx    * iw);
    const clipY    = Math.round(CLIP_PRESET.ry    * ih);
    const clipSize = Math.round(CLIP_PRESET.rSize * iw);

    // プレビュー表示サイズ(ダイアログ内に収まるよう最大 540px 幅)
    const MAX_PREVIEW = 540;
    const scale = Math.min(1, MAX_PREVIEW / iw, MAX_PREVIEW / ih);
    const pw = Math.round(iw * scale), ph = Math.round(ih * scale);

    // canvas に枠を描く
    const canvas = document.createElement('canvas');
    canvas.width = pw; canvas.height = ph;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, pw, ph);

    // 枠外を半透明暗く
    const fx = Math.round(clipX * scale);
    const fy = Math.round(clipY * scale);
    const fs = Math.round(clipSize * scale);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0,  0,  pw, fy);                    // 上
    ctx.fillRect(0,  fy, fx, fs);                    // 左
    ctx.fillRect(fx + fs, fy, pw - fx - fs, fs);     // 右
    ctx.fillRect(0,  fy + fs, pw, ph - fy - fs);     // 下

    // 切り抜き枠(白破線 + 角)
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(fx, fy, fs, fs);
    ctx.setLineDash([]);

    const previewUrl = canvas.toDataURL('image/jpeg', 0.92);

    // dialog の中身を組み立て
    dlg.innerHTML = `
      <div class="clip-dlg-inner">
        <h3 style="margin:0 0 8px">📷 切り抜き範囲を確認</h3>
        <p style="font-size:12px;color:var(--sub);margin:0 0 8px">
          白枠の範囲がミニマップとして取り込まれます
        </p>
        <div style="overflow:auto;max-height:60vh;text-align:center">
          <img id="clipPreviewImg" src="${previewUrl}" style="max-width:100%;border-radius:6px">
        </div>
        <div class="row" style="margin-top:12px;gap:8px">
          <button id="clipBtnFull">全体をそのまま使う</button>
          <button id="clipBtnCancel">キャンセル</button>
          <button id="clipBtnCrop" class="primary">✂️ この範囲で取り込む</button>
        </div>
      </div>
    `;

    $('clipBtnCrop').addEventListener('click', () => {
      if (state.baseMap && !confirm('すでにベース地図があります。置き換えますか?(ピンはそのまま残ります)')) return;
      const m = cropAndCompress(img, clipX, clipY, clipSize, fileName);
      saveBaseMap(m);
      dlg.close();
    });

    $('clipBtnFull').addEventListener('click', () => {
      if (state.baseMap && !confirm('すでにベース地図があります。置き換えますか?(ピンはそのまま残ります)')) return;
      const m = compressImage(img, fileName);
      saveBaseMap(m);
      dlg.close();
    });

    $('clipBtnCancel').addEventListener('click', () => dlg.close());

    // backdrop クリックでも閉じる
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }, { once: true });

    dlg.showModal();
  }

  // ============================================================
  // 「📷 スクショを取り込む」ボタン (既存 #btnUploadBg を付け替え)
  // ============================================================
  const btnUploadBg = $('btnUploadBg');
  btnUploadBg.textContent = '📷 スクショを取り込む';

  // 既存 <input#bgFile> を流用
  const bgFile = $('bgFile');

  btnUploadBg.addEventListener('click', () => bgFile.click());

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

  // ============================================================
  // 「🎨 生成マップを取り込む」ボタン (DOM動的生成・actionsに追加)
  // ============================================================
  const btnUploadGen = document.createElement('button');
  btnUploadGen.id = 'btnUploadGen';
  btnUploadGen.textContent = '🎨 生成マップを取り込む';

  const genFile = document.createElement('input');
  genFile.type = 'file';
  genFile.accept = 'image/png,image/jpeg,image/webp';
  genFile.style.display = 'none';
  genFile.id = 'genFile';

  const actions = $('actions');
  // btnUploadBg の直後に挿入
  btnUploadBg.insertAdjacentElement('afterend', btnUploadGen);
  actions.appendChild(genFile);

  btnUploadGen.addEventListener('click', () => genFile.click());

  genFile.addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 20e6) { PK.toast('画像が大きすぎます(20MBまで)'); return; }
    const img = new Image();
    img.onerror = () => PK.toast('画像を読み込めませんでした');
    img.onload = async () => {
      const m = compressImage(img, file.name);
      await state.backend.setGenMap(m);
      PK.toast('生成マップを設定しました');

      // §6: 描き込みを非表示にするか確認
      const drawings = state.drawings || {};
      const hasVisible = Object.values(drawings).some(d => !d.hidden);
      if (hasVisible && confirm('描き込みを非表示にしますか?\n(データは保持されます。AIプロンプト生成に引き続き利用できます)')) {
        for (const d of Object.values(drawings)) {
          if (!d.hidden) {
            const upd = Object.assign({}, d, { hidden: true });
            state.drawings[d.id] = upd;
            state.backend.saveDrawing(upd); // 契約: saveDrawing(drawing) 1引数
          }
        }
        PK.refresh();
        PK.toast('描き込みを非表示にしました');
      }
    };
    img.src = URL.createObjectURL(file);
  });

  // ============================================================
  // 「💾 地図を保存」ボタン (DOM動的生成・actionsに追加)
  // ============================================================
  const btnDownload = document.createElement('button');
  btnDownload.id = 'btnDownloadMap';
  btnDownload.textContent = '💾 地図を保存';
  btnUploadGen.insertAdjacentElement('afterend', btnDownload);

  btnDownload.addEventListener('click', () => {
    let downloaded = 0;

    function dlUrl(dataUrl, filename) {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    if (state.baseMap && state.baseMap.dataUrl) {
      const ext = state.baseMap.name
        ? state.baseMap.name.replace(/.*\./, '.').toLowerCase().replace(/[^.a-z0-9]/, '') || '.jpg'
        : '.jpg';
      dlUrl(state.baseMap.dataUrl, 'basemap' + ext);
      downloaded++;
    }
    if (state.genMap && state.genMap.dataUrl) {
      const ext = state.genMap.name
        ? state.genMap.name.replace(/.*\./, '.').toLowerCase().replace(/[^.a-z0-9]/, '') || '.jpg'
        : '.jpg';
      dlUrl(state.genMap.dataUrl, 'genmap' + ext);
      downloaded++;
    }
    if (downloaded === 0) {
      PK.toast('保存できる地図がありません');
    } else {
      PK.toast(`${downloaded}枚の地図をダウンロードしました`);
    }
  });

  // ============================================================
  // 「🗺」レイヤー切替トグル (#mapcontrols に追加)
  // ============================================================
  const btnLayerToggle = document.createElement('button');
  btnLayerToggle.id = 'layerToggle';
  btnLayerToggle.title = 'レイヤー切替';
  btnLayerToggle.textContent = '🗺';

  const mapcontrols = $('mapcontrols');
  mapcontrols.appendChild(btnLayerToggle);

  const LAYER_ORDER = ['auto', 'base', 'gen'];
  const LAYER_LABELS = {
    auto: '自動(生成優先)',
    base: 'ベース地図',
    gen:  '生成地図',
  };

  btnLayerToggle.addEventListener('click', () => {
    const hasGen = !!(state.genMap && state.genMap.dataUrl);

    if (!hasGen) {
      // 生成地図がない場合は base 固定でトースト案内
      state.mapLayer = 'base';
      PK.toast('表示: ベース地図(生成地図がありません)');
      PK.refresh();
      return;
    }

    // auto → base → gen → auto と巡回
    const cur = state.mapLayer || 'auto';
    const idx = LAYER_ORDER.indexOf(cur);
    const next = LAYER_ORDER[(idx + 1) % LAYER_ORDER.length];
    state.mapLayer = next;
    PK.toast('表示レイヤー: ' + LAYER_LABELS[next]);
    PK.refresh();
  });

  // ============================================================
  // 公開API
  // ============================================================
  PK.clip = { compressImage };
})();
