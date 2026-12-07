import test from "node:test";
import assert from "node:assert/strict";
import { mockBrowser } from "./mock-browser";
import { createActivityData, type ActivityData } from "../lib/activity";
import { createDemoData } from "../lib/workspace-data";
import { getRecoveryAccount, loadWorkspace, resetDemo, resolveTaskSource, signIn, signOut } from "../lib/workspace";

const sessionKey = "work-os.session";
const activityError = /저장된 활동 데이터의 형식/;

function open(factory: IDBFactory, version?: number, setup?: (db: IDBDatabase) => void) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open("work-os-demo", version);
    request.onupgradeneeded = () => setup?.(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function changeFixture(factory: IDBFactory, change: (data: ActivityData) => void) {
  const db = await open(factory);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("activity", "readwrite");
      const store = tx.objectStore("activity");
      const read = store.get("workspace");
      read.onsuccess = () => {
        change(read.result.value);
        store.put(read.result);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

test("저장소가 차단된 상태에서도 로그아웃하고 재접속 시 이전 계정을 복원하지 않는다", async t => {
  const { database, storage } = mockBrowser();
  const original = await signIn("emp-sales");
  const blocked = t.mock.method(database, "open", () => { throw new DOMException("blocked", "SecurityError"); });
  await assert.rejects(loadWorkspace(), /사이트 저장소에 접근/);
  await assert.rejects(signOut(), /사이트 저장소에 접근/);
  assert.equal(storage.getItem(sessionKey), null);
  blocked.mock.restore();
  const resumed = await loadWorkspace();
  assert.equal(resumed.current, null);
  assert.deepEqual(resumed.activity.messages, []);
  assert.deepEqual((await signIn("emp-sales")).activity.tasks, original.activity.tasks);
});

test("실패한 로그인 및 로그아웃 전에 시작한 계정 전환이 세션 포인터를 덮어쓰지 않는다", async t => {
  const { storage } = mockBrowser();
  await signIn("emp-sales");
  const before = storage.getItem(sessionKey);
  const get = IDBObjectStore.prototype.get;
  const injected = t.mock.method(IDBObjectStore.prototype, "get", function (this: IDBObjectStore, key: IDBValidKey) {
    const request = get.call(this, key);
    if (this.name === "activity") {
      const tx = this.transaction;
      request.addEventListener("success", () => queueMicrotask(() => tx.abort()), { once: true });
    }
    return request;
  });
  await assert.rejects(signIn("emp-tech"));
  assert.equal(storage.getItem(sessionKey), before);
  injected.mock.restore();
  await Promise.all([signIn("emp-tech"), signOut()]);
  assert.equal((await loadWorkspace()).current, null);
});

test("손상된 대화 참여자 형식은 목록과 직접 진입에서 거절하고 복원 뒤 같은 데이터로 재시도한다", async () => {
  const { database, storage } = mockBrowser();
  await signIn("emp-sales");
  const before = storage.getItem(sessionKey);
  await changeFixture(database, data => {
    Object.assign(data.conversations.find(item => item.id === "dm-leads-only")!, { memberIds: "잘못된 목록 형식" });
  });
  await assert.rejects(loadWorkspace(), activityError);
  await assert.rejects(resolveTaskSource("emp-sales", "msg-private-origin"), activityError);
  assert.equal(storage.getItem(sessionKey), before);
  await changeFixture(database, data => {
    const channel = data.conversations.find(item => item.id === "dm-leads-only")!;
    assert.equal((channel as { memberIds?: unknown }).memberIds, "잘못된 목록 형식");
    Object.assign(channel, { memberIds: ["emp-sales-lead", "emp-tech-lead"] });
  });
  assert.equal((await loadWorkspace()).current?.id, "emp-sales");
  await assert.rejects(resolveTaskSource("emp-sales", "msg-private-origin"), /현재 계정/);
});

test("현재 형식의 손상 데이터는 검증된 초기화 권한자만 복구할 수 있다", async () => {
  const { database, storage } = mockBrowser();
  await signIn("emp-sales");
  const salesSession = storage.getItem(sessionKey)!;
  await signIn("emp-admin");
  const adminSession = storage.getItem(sessionKey)!;
  await changeFixture(database, data => { data.events[0].startAt = "손상된 날짜"; });
  const failure = await loadWorkspace().then(() => assert.fail("손상을 감지해야 합니다"), error => error);
  assert.match(String(failure), activityError);
  assert.equal(await getRecoveryAccount(failure), "emp-admin");
  storage.setItem(sessionKey, salesSession);
  assert.equal(await getRecoveryAccount(failure), null);
  await assert.rejects(resetDemo("emp-admin"));
  await assert.rejects(resetDemo("emp-sales"));
  storage.setItem(sessionKey, adminSession);
  const restored = await resetDemo("emp-admin");
  assert.equal(restored.current, null);
  assert.equal(await getRecoveryAccount(failure), null);
  assert.ok((await signIn("emp-sales")).activity.todayEvents.length > 0);
});

test("이전 데이터의 잘못된 날짜는 이관을 중단하고 기존 버전·기록을 보존한다", async t => {
  const { database } = mockBrowser();
  const { configuration, employees } = createDemoData();
  const data = createActivityData(configuration.seededAt);
  const date = data.notices[0].createdAt;
  data.notices[0].createdAt = "날짜 손상";
  const old = await open(database, 4, db => {
    db.createObjectStore("configuration", { keyPath: "id" }).add(configuration);
    const staff = db.createObjectStore("employees", { keyPath: "id" });
    for (const employee of employees) staff.add(employee);
    db.createObjectStore("activity", { keyPath: "id" }).add({ id: "workspace", value: data });
    db.createObjectStore("attachmentBlobs", { keyPath: "id" });
  });
  await assert.rejects(loadWorkspace(), /다른 탭에서 이전 버전/);
  old.close();
  const failure = await loadWorkspace().then(() => assert.fail("이관이 중단되어야 합니다"), error => error);
  assert.match(String(failure), activityError);
  const spy = t.mock.method(database, "open");
  assert.equal(await getRecoveryAccount(failure), null);
  assert.equal(spy.mock.callCount(), 0);
  spy.mock.restore();
  const same = await open(database);
  assert.equal(same.version, 4);
  same.close();
  await changeFixture(database, saved => {
    assert.equal(saved.notices[0].createdAt, "날짜 손상");
    saved.notices[0].createdAt = date;
  });
  const restored = await signIn("emp-sales");
  assert.equal(restored.activity.notices.find(item => item.id === data.notices[0].id)?.createdAt, date);
});
