/* 連結的鑰匙存雲端（staff/iepkeys）：兩台電腦（各自的 localStorage）、同一份調查單。
   2026-12-16 板橋：A 幫一位家長換了新連結，別台一直看不到（舊版只在「連結數量」變了才同步）；
   而且畫面還沒更新的 B 不能拿舊的雜湊把雲端的新鑰匙蓋掉。要 Firestore＋Auth 模擬器：npm run test:e2e */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Round } from "../lib/iep";
import { keySigOf, localTokens, saveTokens, syncKeys } from "../lib/nx/iepOnline";

const PROJECT = "demo-rc";
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const FS = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const SID = "s9";
const T = `schools/${SID}/terms/t1`;
const scope = { sid: SID, termId: "t1" } as Parameters<typeof syncKeys>[0];

class Mem {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}
const pcA = { localStorage: new Mem(), sessionStorage: new Mem() };
const pcB = { localStorage: new Mem(), sessionStorage: new Mem() };
const on = (pc: typeof pcA) => ((globalThis as unknown as { window: unknown }).window = pc);

let env: RulesTestEnvironment;
let app: FirebaseApp;
let via: { db: Firestore; uid: string };

async function authRest(path: string, body: unknown, owner = false) {
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/${path}?key=fake`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(owner ? { Authorization: "Bearer owner" } : {}) },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(path + " " + r.status + " " + (await r.text()));
  return r.json() as Promise<{ localId: string }>;
}
const putRound = (R: Partial<Round>) =>
  env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), T + "/iep/" + R.id), { ord: 0, name: "", due: "", stuIds: [], readers: [], json: JSON.stringify(R), rev: 1, updatedBy: "seed", updatedAt: new Date(0) });
  });
const cloud = async () => {
  let j: { rounds?: Record<string, Record<string, [string, string]>> } = {};
  await env.withSecurityRulesDisabled(async (c) => {
    const s = await getDoc(doc(c.firestore(), T + "/staff/iepkeys"));
    j = JSON.parse(String(s.data()?.json || "{}"));
  });
  return j.rounds || {};
};

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, "../firestore.rules.next"), "utf8"), host: FS[0], port: +FS[1] },
  });
  await env.clearFirestore();
  await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), "schools/" + SID), { name: "測試國中九", currentTerm: "t1", mode: "native" });
  });
  const u = await authRest("accounts:signUp", { email: "keys@school.test", password: "pass1234", returnSecureToken: true });
  await authRest(`projects/${PROJECT}/accounts:update`, { localId: u.localId, emailVerified: true, customAttributes: JSON.stringify({ sid: SID, role: "editor" }) }, true);
  app = initializeApp({ projectId: PROJECT, apiKey: "fake", authDomain: "localhost" }, "keys");
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://" + AUTH, { disableWarnings: true });
  const cred = await signInWithEmailAndPassword(auth, "keys@school.test", "pass1234");
  await cred.user.getIdToken(true);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, FS[0], +FS[1]);
  via = { db, uid: cred.user.uid };
});
afterAll(async () => {
  delete (globalThis as unknown as { window?: unknown }).window;
  if (app) await deleteApp(app);
  await env?.cleanup();
});

describe("連結的鑰匙：兩台電腦互補", () => {
  it("A 發布 → 雲端有；B 打開就拿到", async () => {
    const R0 = { id: "r1", tokH: { "t:a": "h1", "x:b": "h2" } } as unknown as Round;
    await putRound(R0);
    on(pcA);
    saveTokens("r1", { "t:a": ["k1", "h1"], "x:b": ["k2", "h2"] });
    expect(await syncKeys(scope, [R0], via)).toBe(0);
    expect(Object.keys((await cloud()).r1)).toEqual(["t:a", "x:b"]);
    on(pcB);
    expect(await syncKeys(scope, [R0], via)).toBe(2);
    expect(localTokens("r1")["x:b"]).toEqual(["k2", "h2"]);
  });

  it("A 幫一位換新連結（數量不變也要同步）；B 的畫面還是舊的，不會把雲端的新鑰匙蓋掉，而且拿得到新的", async () => {
    const R0 = { id: "r1", tokH: { "t:a": "h1", "x:b": "h2" } } as unknown as Round;
    const R1 = { id: "r1", tokH: { "t:a": "h1", "x:b": "h3" } } as unknown as Round;
    expect(keySigOf([R1])).not.toBe(keySigOf([R0]));
    await putRound(R1);
    on(pcA);
    saveTokens("r1", { "t:a": ["k1", "h1"], "x:b": ["k3", "h3"] });
    await syncKeys(scope, [R1], via);
    expect((await cloud()).r1["x:b"]).toEqual(["k3", "h3"]);
    on(pcB);
    expect(await syncKeys(scope, [R0], via)).toBe(1);
    expect((await cloud()).r1["x:b"]).toEqual(["k3", "h3"]);
    expect(localTokens("r1")["x:b"]).toEqual(["k3", "h3"]);
  });

  it("調查單刪掉了：雲端那份也拿掉", async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const { deleteDoc } = await import("firebase/firestore");
      await deleteDoc(doc(c.firestore(), T + "/iep/r1"));
    });
    on(pcA);
    await syncKeys(scope, [{ id: "r1", tokH: { "t:a": "h1", "x:b": "h3" } } as unknown as Round], via);
    expect((await cloud()).r1).toBeUndefined();
  });
});
