// IEP 的公開填寫頁（家長、老師掃 QR 打開的 iep.html）：舊 GitHub 網站關掉後改放在新網址。
// 只保留一份原始檔（repo 根目錄的 iep.html、iep.js、firebase-config.js），建置時複製到 out/。
import { copyFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const out = new URL("../out/", import.meta.url);
for (const f of ["iep.html", "iep.js", "firebase-config.js"]) copyFileSync(new URL(f, root), new URL(f, out));
console.log("copy-iep: iep.html, iep.js, firebase-config.js");
