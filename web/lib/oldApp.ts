/* 舊版的網址。切換到新版（schools/{sid}.mode=='native'）之後只剩兩個用途：
   1. IEP 的公開填答頁（iep.html，家長與老師填空堂的連結；iepGetSurvey／iepSubmit 仍是那一套）
   2. 還在過渡期（mode=='legacy'）的學校：唯讀提示旁邊的「到舊版修改」——native 模式不會出現 */
export const OLD_APP = "https://johnlai900816-afk.github.io/special-exam-room-planner/";

/** 新版網站的根網址（IEP 公開填寫頁 iep.html 放這裡）：瀏覽器裡用目前的網址，沒有視窗時（測試）用正式網址 */
export const PUBLIC_SITE = (): string =>
  typeof window !== "undefined" && /^https?:/.test(window.location.origin) ? window.location.origin + (process.env.NEXT_PUBLIC_BASE_PATH || "") + "/" : "https://special-exam-rooms.web.app/";

/** 只能看的時候的一句話：過渡期指到舊版；切換後（native）或管理者的唯讀預覽，不再提舊版 */
export const roText = (legacy: boolean): string => (legacy ? "過渡期請在舊版修改" : "這裡只能看");
