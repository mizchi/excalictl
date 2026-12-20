import { spawnSync } from "node:child_process";

const site = "https://excalidraw.com/";

// Excalidraw は #url= の値を fetch する。検証済みのシーンを data URL として渡す。
export function openExcalidraw(json?: string, out?: string) {
  let url = site;
  if (json !== undefined) {
    const scene = JSON.stringify(JSON.parse(json));
    url += "#url=data:application/json;base64," + Buffer.from(scene).toString("base64");
  }
  openInBrowser(url, out);
}

export function openInBrowser(url: string, out?: string) {
  const [command, ...args] =
    process.platform === "darwin"
      ? ["open"]
      : process.platform === "win32"
        ? ["rundll32.exe", "url.dll,FileProtocolHandler"]
        : ["xdg-open"];
  // 起動コマンドの出力や例外には図全体が含まれる可能性がある。
  const result = spawnSync(command, [...args, url], {
    stdio: "ignore",
    windowsHide: true,
    timeout: 15000,
  });
  if (result.status !== 0) {
    const reason =
      result.error && "code" in result.error && result.error.code === "E2BIG"
        ? "図が大きすぎて URL を渡せません"
        : command + " で既定のブラウザを起動できませんでした";
    throw new Error(
      reason + (out ? "。保存済みの " + out + " を Excalidraw で開いてください" : ""),
    );
  }
}
