import assert from 'node:assert/strict';
import { devices } from 'playwright-core';
import { runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';

const go = (page, hash) => page.goto(new URL(hash, target).href);
const main = page => page.getByRole('main');

async function login(page, who) {
  await page.goto(target);
  await selectAccount(page, who);
  await page.getByRole('heading', { name: new RegExp(who), level: 1 }).waitFor();
}

async function switchInPlace(page, from, to) {
  const header = page.locator('body');
  await page.getByRole('button', { name: from + ' 계정 메뉴' }).click();
  await page.getByRole('button', { name: '계정 전환', exact: true }).click();
  await selectAccount(page, to, true);
  await page.getByRole('heading', { name: new RegExp(to), level: 1 }).waitFor();
}

// 한 번의 정상 쓰기 뒤 동일 키를 add한다. Chromium의 실제 ConstraintError로
// 트랜잭션 전체가 롤백되며, 이전 값과 다음 정상 저장을 그대로 검증할 수 있다.
async function failNextWrite(page, storeName = 'activity') {
  await page.evaluate(name => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name !== name || this.transaction.db.name !== 'work-os-demo' || this.transaction.mode !== 'readwrite') {
        return original.apply(this, args);
      }
      IDBObjectStore.prototype.put = original;
      const normalWrite = original.apply(this, args);
      this.add(...args);
      return normalWrite;
    };
  }, storeName);
}

function storedRecords(page, taskId = '') {
  return page.evaluate(selected => new Promise((resolve, reject) => {
    const open = indexedDB.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('activity', 'readonly');
      const read = tx.objectStore('activity').get('workspace');
      tx.onabort = () => { db.close(); reject(tx.error); };
      tx.oncomplete = () => {
        const data = read.result.value;
        const task = data.tasks.find(row => row.id === selected);
        db.close();
        resolve({
          tasks: data.tasks.length,
          notifications: data.taskNotifications.length,
          workLogs: data.workLogs.length,
          notices: data.notices.length,
          task: task ? { status: task.status, progress: task.progress, updatedAt: task.updatedAt,
            checklist: (task.checklist ?? []).map(item => [item.text, item.done]) } : null,
        });
      };
    };
  }), taskId);
}

async function taskRecovery(page) {
  await login(page, '한서윤');
  await go(page, '#tasks/new');
  const scope = main(page);
  const title = '복구 검수 무선 랙';
  const body = '예비 앰프의 배선을 점검해 주세요.';
  const fields = {
    title: scope.getByRole('textbox', { name: '업무 제목' }),
    body: scope.getByRole('textbox', { name: '공유할 내용' }),
    department: scope.getByRole('combobox', { name: '담당 부서', exact: true }),
    assignee: scope.getByRole('combobox', { name: '담당자', exact: true }),
    date: scope.getByLabel('마감일', { exact: true }),
    priority: scope.getByRole('combobox', { name: '우선순위', exact: true }),
  };
  await fields.title.fill(title);
  await fields.body.fill(body);
  await fields.department.selectOption('tech');
  await fields.assignee.selectOption('emp-tech');
  await fields.date.fill('2027-02-12');
  await fields.priority.selectOption('긴급');
  for (const item of ['배선 점검', '출력 확인']) {
    await scope.getByRole('textbox', { name: '추가할 체크 항목' }).fill(item);
    await scope.getByRole('button', { name: '항목 추가' }).click();
  }
  const before = await storedRecords(page);
  await failNextWrite(page);
  const send = scope.getByRole('button', { name: '업무 요청 보내기' });
  await send.click();
  await scope.getByRole('alert').filter({ hasText: '다시 시도' }).waitFor();
  assert.deepEqual(await Promise.all(Object.values(fields).map(field => field.inputValue())),
    [title, body, 'tech', 'emp-tech', '2027-02-12', '긴급']);
  assert.deepEqual(await storedRecords(page), before, '실패한 요청과 알림은 함께 롤백');
  for (const item of ['배선 점검', '출력 확인']) await scope.getByRole('button', { name: `‘${item}’ 항목 빼기` }).waitFor();
  await send.click();
  await scope.getByRole('heading', { name: title, exact: true }).waitFor();
  const path = new URL(page.url()).hash.split('?')[0];
  const id = decodeURIComponent(path.slice('#tasks/'.length));
  assert.deepEqual(await storedRecords(page), { ...before, tasks: before.tasks + 1, notifications: before.notifications + 1 });
  await switchInPlace(page, '한서윤', '김도현');
  await go(page, path);
  assert.deepEqual((await storedRecords(page, id)).task.checklist, [['배선 점검', false], ['출력 확인', false]], '재시도해도 체크 항목까지 한 번만 저장');
  const edit = scope.getByRole('form', { name: '업무 상태 변경' });
  const status = edit.getByRole('combobox', { name: '업무 상태' });
  const save = edit.getByRole('button', { name: '상태 저장' });
  const checks = scope.getByRole('region', { name: '체크리스트' });
  const detail = scope.getByRole('region', { name: '업무 상세' });

  // 체크 저장 실패: 선택은 되돌리고 같은 변경을 다시 보낼 수 있다.
  let previous = await storedRecords(page, id);
  await failNextWrite(page);
  await checks.getByRole('checkbox', { name: '배선 점검', exact: true }).click();
  await checks.getByRole('alert').getByRole('button', { name: '다시 시도' }).waitFor();
  assert.deepEqual(await storedRecords(page, id), previous);
  await detail.getByText('2개 중 0개 완료 · 0%', { exact: true }).waitFor();
  await checks.getByRole('alert').getByRole('button', { name: '다시 시도' }).click();
  await detail.getByText('2개 중 1개 완료 · 50%', { exact: true }).waitFor();
  assert.deepEqual((await storedRecords(page, id)).task.checklist, [['배선 점검', true], ['출력 확인', false]]);

  // 항목 추가 실패: 입력한 글이 남고, 재시도해도 한 건만 추가된다.
  const draft = checks.getByRole('textbox', { name: '추가할 체크 항목' });
  await draft.fill('예비 앰프 전원 확인');
  previous = await storedRecords(page, id);
  await failNextWrite(page);
  await checks.getByRole('button', { name: '추가', exact: true }).click();
  await checks.getByRole('alert').getByRole('button', { name: '다시 시도' }).waitFor();
  assert.equal(await draft.inputValue(), '예비 앰프 전원 확인');
  assert.deepEqual(await storedRecords(page, id), previous);
  await checks.getByRole('alert').getByRole('button', { name: '다시 시도' }).click();
  await detail.getByText('3개 중 1개 완료 · 33%', { exact: true }).waitFor();
  // 진행률은 저장 직후 갱신되고 입력란은 저장 호출이 끝난 다음 비워지므로, 비워질 때까지 기다린 뒤 확인한다.
  await draft.evaluate(input => new Promise(resolve => {
    const started = Date.now();
    const check = () => !input.value || Date.now() - started > 3000 ? resolve() : requestAnimationFrame(check);
    check();
  }));
  assert.equal(await draft.inputValue(), '');
  assert.deepEqual((await storedRecords(page, id)).task.checklist.map(row => row[0]), ['배선 점검', '출력 확인', '예비 앰프 전원 확인']);

  // 상태 저장 실패: 고른 상태가 남고 재시도하면 상태만 바뀐다.
  await status.selectOption('진행 중');
  previous = await storedRecords(page, id);
  await failNextWrite(page);
  await save.click();
  await edit.getByRole('alert').filter({ hasText: '다시 시도' }).waitFor();
  assert.equal(await status.inputValue(), '진행 중');
  assert.deepEqual(await storedRecords(page, id), previous);
  await save.click();
  await edit.getByText('업무 상태를 저장했습니다.', { exact: true }).waitFor();
  const persisted = await storedRecords(page, id);
  assert.equal(persisted.task.progress, 33); assert.equal(persisted.task.status, '진행 중');
  assert.equal(persisted.tasks, previous.tasks); assert.equal(persisted.notifications, previous.notifications);
  await page.reload();
  await edit.waitFor();
  assert.equal(await status.inputValue(), '진행 중');
  await status.selectOption('완료');
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    const theirs = main(other);
    // 다른 탭의 체크는 충돌이 아니다. 상태가 바뀌었을 때만 다시 확인받는다.
    await theirs.getByRole('checkbox', { name: '출력 확인', exact: true }).check();
    await theirs.getByText('3개 중 2개 완료 · 67%', { exact: true }).waitFor();
    await detail.getByText('3개 중 2개 완료 · 67%', { exact: true }).waitFor();
    assert.equal(await save.isDisabled(), false);
    assert.equal(await status.inputValue(), '완료');
    const theirEdit = theirs.getByRole('form', { name: '업무 상태 변경' });
    await theirEdit.getByRole('combobox', { name: '업무 상태' }).selectOption('검토');
    await theirEdit.getByRole('button', { name: '상태 저장' }).click();
    await theirEdit.getByText('업무 상태를 저장했습니다.', { exact: true }).waitFor();
    const conflict = edit.getByRole('status').filter({ hasText: '검토' });
    await conflict.waitFor();
    assert.equal(await save.isDisabled(), true);
    assert.equal(await status.inputValue(), '완료');
    assert.equal((await storedRecords(page, id)).task.status, '검토');
    await conflict.getByRole('button', { name: '최신값 확인하고 계속 편집' }).click();
    await save.click();
    // 체크하지 않은 항목이 하나 남아 있어 완료 전에 한 번 확인받는다.
    await edit.getByRole('group', { name: '완료 확인' }).getByText(/3개 중 1개 남아 있습니다/).waitFor();
    assert.equal((await storedRecords(page, id)).task.status, '검토');
    await edit.getByRole('button', { name: '남은 항목 두고 완료' }).click();
    await edit.getByText('업무 상태를 저장했습니다.', { exact: true }).waitFor();
    const final = (await storedRecords(page, id)).task;
    assert.deepEqual([final.status, final.progress], ['완료', 67]);
  } finally { await other.close(); }
}

async function journalRecovery(page) {
  await login(page, '한서윤');
  await go(page, '#tasks/journal?new=1');
  const initial = await storedRecords(page);
  const form = main(page).getByRole('form', { name: '업무일지 작성' });
  const today = form.getByLabel('작성일');
  await today.fill('2027-02-10');
  await form.getByLabel('오늘 진행한 업무').fill('스피커 케이블 정리');
  await form.getByLabel('특이사항').fill('색상표 수정');
  await form.getByLabel('다음 업무 계획').fill('출고 점검');
  const submit = form.getByRole('button', { name: '저장', exact: true });
  await failNextWrite(page);
  await submit.click();
  await form.getByRole('alert').filter({ hasText: '다시 시도' }).waitFor();
  assert.equal(await today.inputValue(), '2027-02-10');
  assert.deepEqual(await Promise.all(['오늘 진행한 업무', '특이사항', '다음 업무 계획'].map(name => form.getByLabel(name).inputValue())),
    ['스피커 케이블 정리', '색상표 수정', '출고 점검']);
  assert.deepEqual(await storedRecords(page), initial);
  await submit.click();
  const detail = main(page).getByRole('article', { name: '업무일지 상세' });
  await detail.getByText('스피커 케이블 정리', {exact: true}).waitFor();
  const after = { ...initial, workLogs: initial.workLogs + 1 };
  assert.deepEqual(await storedRecords(page), after);

  await main(page).getByRole('link', { name: '일지 수정' }).click();
  const edit = main(page).getByRole('form', { name: '업무일지 수정' });
  const plan = edit.getByLabel('다음 업무 계획');
  await plan.fill('내일의 수정 초안');
  const save = edit.getByRole('button', { name: '저장', exact: true });
  await failNextWrite(page);
  await save.click();
  await edit.getByRole('alert').filter({ hasText: '다시 시도' }).waitFor();
  assert.equal(await plan.inputValue(), '내일의 수정 초안');
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    const theirEdit = main(other).getByRole('form', { name: '업무일지 수정' });
    assert.equal(await theirEdit.getByLabel('다음 업무 계획').inputValue(), '출고 점검');
    await theirEdit.getByLabel('다음 업무 계획').fill('다른 탭의 출고 일정');
    await theirEdit.getByRole('button', { name: '저장', exact: true }).click();
    await main(other).getByRole('article', { name: '업무일지 상세' }).getByText('다른 탭의 출고 일정', {exact:true}).waitFor();
    await save.click();
    await edit.getByRole('alert').filter({ hasText: /다른 창|다른 곳/ }).waitFor();
    assert.equal(await plan.inputValue(), '내일의 수정 초안');
    await edit.getByRole('link', { name: '최신 저장본 보기' }).click();
    await detail.getByText('다른 탭의 출고 일정', {exact:true}).waitFor();
    assert.deepEqual(await storedRecords(page), after);
  } finally { await other.close(); }
}

async function switchDrafts(page) {
  await login(page, '한서윤');
  const before = await storedRecords(page);
  await go(page, '#tasks/new');
  const title = main(page).getByRole('textbox', { name: '업무 제목' });
  await title.fill('다른 계정에 보이면 안 되는 업무 초안');
  await switchInPlace(page, '한서윤', '김도현');
  await go(page, '#tasks/new');
  assert.equal(await title.inputValue(), '');
  await go(page, '#tasks/journal?new=1');
  const note = main(page).getByLabel('오늘 진행한 업무');
  await note.fill('기술영업 계정의 미저장 일지');
  await switchInPlace(page, '김도현', '한서윤');
  await go(page, '#tasks/journal?new=1');
  assert.equal(await note.inputValue(), '');
  assert.deepEqual(await storedRecords(page), before);
}

async function noticeRecovery(page) {
  await login(page, '서지우');
  await go(page, '#notices/new');
  const form = main(page).getByRole('form', { name: '공지 작성' });
  const title = '공지 복구 검수';
  await form.getByLabel('제목', {exact:true}).fill(title);
  await form.getByLabel('본문', {exact:true}).fill('설치팀에도 변경한 시간을 공유합니다.');
  const pin = form.getByRole('checkbox', { name: '중요 공지로 고정' });
  await pin.check();
  const before = await storedRecords(page);
  await failNextWrite(page);
  const publish = form.getByRole('button', { name: '게시', exact: true });
  await publish.click();
  await form.getByRole('alert').filter({ hasText: '다시 시도' }).waitFor();
  assert.equal(await form.getByLabel('제목', {exact:true}).inputValue(), title);
  assert.equal(await form.getByLabel('본문', {exact:true}).inputValue(), '설치팀에도 변경한 시간을 공유합니다.');
  assert.equal(await pin.isChecked(), true);
  assert.deepEqual(await storedRecords(page), before);
  await publish.click();
  await main(page).getByRole('article', { name: '공지 상세' }).getByText(title, {exact:true}).waitFor();
  assert.deepEqual(await storedRecords(page), { ...before, notices: before.notices + 1 });
}

async function newEmployeeEmptyState(page) {
  await login(page, '이정민');
  await go(page, '#admin');
  await main(page).getByRole('button', { name: '직원 추가', exact: true }).click();
  const editor = page.getByRole('dialog', { name: '직원 추가' });
  const name = '빈기록직원';
  await editor.getByLabel('이름', { exact: true }).fill(name);
  await editor.getByLabel('사내 내선').fill('7891');
  await editor.getByRole('button', { name: '저장', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await switchInPlace(page, '이정민', name);
  await page.setViewportSize({ width: 320, height: 780 });
  await go(page, '#tasks');
  const list = main(page).getByRole('region', { name: '업무 목록', exact: true });
  const scopes = list.getByRole('navigation', { name: '업무 목록 선택' });
  for (const scope of ['내게 배정된 업무', '내가 요청한 업무', '관련 업무 전체']) {
    const tab = scopes.getByRole('link', { name: scope + ' 0건', exact: true });
    await tab.click();
    await list.getByText('표시할 업무가 없습니다.', { exact: true }).waitFor();
    await tab.and(page.locator('[aria-current="page"]')).waitFor();
    const size = await tab.boundingBox();
    assert.ok(size && size.width >= 44 && size.height >= 44);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await main(page).getByRole('link', { name: '업무 요청', exact: true }).click();
  await main(page).getByRole('textbox', { name: '업무 제목' }).waitFor();
  await go(page, '#tasks/journal');
  await main(page).getByRole('heading', { name: '작성한 업무일지가 없습니다' }).waitFor();
  await main(page).getByRole('link', { name: '일지 작성', exact: true }).click();
  await main(page).getByRole('form', { name: '업무일지 작성' }).waitFor();
}

async function shortcutRecovery(page) {
  await login(page, '이정민');
  await go(page, '#admin');
  await main(page).getByRole('button', { name: '외부 프로그램', exact: true }).click();
  const form = main(page).getByRole('form', { name: 'ERP 바로가기 설정' });
  const address = form.getByRole('textbox', { name: 'ERP 주소' });
  const url = 'https://erp.example.invalid/demo';
  await address.fill(url);
  await failNextWrite(page, 'configuration');
  const save = form.getByRole('button', { name: '저장', exact: true });
  await save.click();
  await form.getByRole('alert').filter({ hasText: '다시 시도' }).waitFor();
  assert.equal(await address.inputValue(), url);
  await page.getByRole('button', { name: 'ERP 바로가기', exact: true }).waitFor();
  await save.click();
  const link = page.getByRole('link', { name: 'ERP 바로가기', exact: true });
  await link.waitFor();
  assert.equal(await link.getAttribute('href'), url);
  await page.reload();
  await link.waitFor();
  assert.equal(await link.getAttribute('href'), url);
}

const desktop = { viewport: { width: 1280, height: 860 } };
const checks = [
  ['업무 요청·알림 롤백과 재시도 한 건, 진행률 실패·동시 변경 복구', desktop, taskRecovery],
  ['모바일 일지 작성 재시도, 수정 실패·다른 탭 충돌에서 초안 보존', devices['Pixel 7'], journalRecovery],
  ['업무·일지 작성 중 계정 전환 시 미저장 초안 초기화', desktop, switchDrafts],
  ['중요 공지 게시 실패 후 초안·고정 여부 보존과 한 건 재저장', desktop, noticeRecovery],
  ['신규 직원의 세 업무 탭 건수와 빈 목록에서 첫 업무·일지 작성', desktop, newEmployeeEmptyState],
  ['ERP 바로가기 저장 오류에서 설정값 유지, 재시도와 새로고침', desktop, shortcutRecovery],
];
await runBrowserScenarios(import.meta.url, checks);
