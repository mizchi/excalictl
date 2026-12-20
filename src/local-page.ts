// 図やファイル名は HTML に埋め込まず、同じセッションの JSON として読む。
export const page = `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>excalictl · ローカル</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="index.css">
<style>
  body{margin:0;height:100dvh;display:flex;flex-direction:column;background:#fff;color:#202235;font:14px system-ui,sans-serif}
  #toolbar,#info,.file,.actions,.mode,:where(#toolbar) button{display:flex;align-items:center;gap:10px}
  #toolbar{padding:12px 20px;justify-content:space-between;border-bottom:1px solid #e6e6ee}
  .file{min-width:0;flex:1}.file strong{font-size:17px;letter-spacing:-.6px}
  #name{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#56576b;border-left:1px solid #dddde8;padding-left:12px;margin-left:3px}
  .actions{flex:1;justify-content:end;gap:8px}
  .mode{padding:4px;background:#f1f1f7;border-radius:10px;gap:2px}
  :where(#toolbar) button{font:600 13px system-ui,sans-serif;padding:0 14px;gap:7px;color:#535467;white-space:nowrap;height:34px;background:transparent;border-radius:7px;border:0;cursor:pointer;justify-content:center}
  :where(#toolbar) button:hover{background:#e7e7f4}
  :where(#toolbar) button[aria-pressed=true]{background:white;color:#4941b7;box-shadow:0 1px 4px #2c285825}
  :where(#toolbar) button:disabled{opacity:.5;cursor:wait}
  :where(#toolbar) svg{flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;width:17px;height:17px}
  .file svg{color:#6259cd;width:26px;height:26px;stroke-width:2}
  .actions button{border:1px solid #d7d7e4;height:38px}
  #json{background:#5950bf;color:white;border-color:#5950bf}
  #json:hover{background:#4238a5}
  #app{flex:1;min-height:0;position:relative}
  #info{border-top:1px solid #e6e6ee;padding:8px 20px;font-size:12px;color:#66677a}
  #info::before{content:"";width:7px;height:7px;border-radius:50%;background:#188760}
  #status{margin-left:auto}
  #dirty{color:#984e12}
  details{font-size:13px;line-height:1.6;background:#fff6e3;color:#794407;padding:7px 20px;overflow:auto;max-height:25dvh}
  summary{cursor:pointer}#messages{white-space:pre-wrap;overflow-wrap:anywhere}
  #backup{background:white;border:1px solid #d3ab68;border-radius:6px;color:inherit;padding:5px 10px;margin:6px 0;cursor:pointer}
  @media(max-width:880px){#toolbar{flex-wrap:wrap;padding:9px 12px}.file{flex-basis:100%}.actions{flex:auto}.mode button,.actions button{padding:0 10px}#info{padding:7px 12px}}
  @media(max-width:510px){#toolbar,.actions{gap:4px}:where(#toolbar) button svg{display:none}.mode button,.actions button{padding:0 8px;font-size:12px}#info{font-size:11px;gap:6px}}
</style>
<header id="toolbar">
  <div class="file">
    <svg viewBox="0 0 28 28" aria-hidden="true"><rect x="2" y="4" width="10" height="9" rx="2"/><path d="M7 14v6h8m-3-3 3 3-3 3"/><rect x="17" y="15" width="9" height="10" rx="2" fill="#e7e4ff"/></svg>
    <strong>excalictl</strong><span id="name"></span>
  </div>
  <div class="mode" role="group" aria-label="表示モード">
    <button id="preview"><svg viewBox="0 0 24 24"><path d="M2 12Q12-4 22 12 12 28 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>プレビュー</button>
    <button id="edit"><svg viewBox="0 0 24 24"><path d="M4 16 17 3 21 7 8 20 3 21Z M14 6 18 10"/></svg>編集</button>
  </div>
  <div class="actions">
    <button id="svg" disabled title="編集用シーンを含む SVG を保存">SVG 保存</button>
    <button id="json" disabled><svg viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>.excalidraw 保存</button>
  </div>
</header>
<details hidden><summary></summary><div id="messages"></div>
  <button id="backup" hidden>未検証のコピーを退避</button>
</details>
<main id="app"></main>
<footer id="info">ローカル<span id="count"></span><span id="dirty"></span><span id="status" role="status">読み込み中…</span></footer>
<script src="app.js"></script>
</html>`;
