// 每次建置一個版本號：程式裡的 NEXT_PUBLIC_BUILD_ID（next.config 讀 .build-id）和網站上的 /version.json 一樣。
// 開著的分頁會定期比對，不一樣就換新版（components/UpdateWatcher.tsx）。2026-12-17 板橋：早上開著的分頁一整天都跑舊程式。
import { writeFileSync } from "node:fs";

const id = Date.now().toString(36);
writeFileSync(new URL("../.build-id", import.meta.url), id);
writeFileSync(new URL("../public/version.json", import.meta.url), JSON.stringify({ id }) + "\n");
console.log("stamp: " + id);
