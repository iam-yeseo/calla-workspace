// PR 검토에서 나온 지적을 다시 확인한다: 체크 항목 재시도·동시 수정, 좁은 화면의 달력과 체크리스트,
// 일정 직접 링크의 월 이동, 목록·필터 복귀, 직원별 사이드바, 내가 보낸 메시지 표시.
import assert from 'node:assert/strict';
import { runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';

const desktop = { viewport: { width: 1440, height: 900 } };
const tablet = { viewport: { width: 768, height: 1024 } };
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const narrow = { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true };
const go = (page, hash) => page.goto(new URL(hash, target).href);
const main = page => page.getByRole('main');
const hash = page => new URL(page.url()).hash;
const fits = async (page, label) => assert.equal(
  await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width, label + ' 가로 넘침');

async function login(page, who) {
  await page.goto(target);
  await selectAccount(page, who);
  await page.getByRole('heading', { name: new RegExp(who), level: 1 }).waitFor();
}

async function switchAccount(page, from, to) {
  await page.getByRole('button', { name: from + ' 계정 메뉴' }).first().click();
  await page.getByRole('button', { name: '계정 전환', exact: true }).click();
  await selectAccount(page, to, true);
  await page.getByRole('heading', { name: new RegExp(to), level: 1 }).waitFor();
}

// 정상 쓰기 뒤 같은 키를 add해 Chromium의 실제 ConstraintError로 트랜잭션 전체를 되돌린다.
async function failNextWrite(page) {
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name !== 'activity' || this.transaction.db.name !== 'work-os-demo' || this.transaction.mode !== 'readwrite') {
        return original.apply(this, args);
      }
      IDBObjectStore.prototype.put = original;
      const normalWrite = original.apply(this, args);
      this.add(...args);
      return normalWrite;
    };
  });
}

function savedChecklist(page, taskId) {
  return page.evaluate(id => new Promise((resolve, reject) => {
    const open = indexedDB.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('activity', 'readonly');
      const read = tx.objectStore('activity').get('workspace');
      tx.onabort = () => { db.close(); reject(tx.error); };
      tx.oncomplete = () => {
        db.close();
        resolve((read.result.value.tasks.find(row => row.id === id)?.checklist ?? []).map(item => item.text));
      };
    };
  }), taskId);
}

/** 화면에 먼저 반영된 변경이 실제로 저장될 때까지 기다린다. */
async function saved(page, taskId, expected) {
  await assert.doesNotReject(async () => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (JSON.stringify(await savedChecklist(page, taskId)) === JSON.stringify(expected)) return;
      await page.waitForTimeout(100);
    }
    assert.deepEqual(await savedChecklist(page, taskId), expected);
  });
}

const month = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long' });
const seoulMonth = offset => {
  const [year, number] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()).split('-').map(Number);
  return month.format(new Date(Date.UTC(year, number - 1 + offset, 15, 3)));
};

async function checklistRetryAndConflict(page) {
  await login(page, '한서윤');
  const task = 'task-sales-quote';
  await go(page, '#tasks/' + task);
  const checks = main(page).getByRole('region', { name: '체크리스트' });
  const draft = checks.getByRole('textbox', { name: '추가할 체크 항목' });

  // 추가에 실패한 뒤 글을 고치고 다시 시도하면 고친 글이 한 건만 저장된다.
  await draft.fill('출고 확인 A');
  await failNextWrite(page);
  await checks.getByRole('button', { name: '추가', exact: true }).click();
  const retry = checks.getByRole('alert').getByRole('button', { name: '다시 시도' });
  await retry.waitFor();
  assert.deepEqual(await savedChecklist(page, task), []);
  await draft.fill('출고 확인 B');
  await retry.click();
  await checks.getByRole('checkbox', { name: '출고 확인 B', exact: true }).waitFor();
  await saved(page, task, ['출고 확인 B']);
  await checks.getByRole('status').filter({ hasText: '체크 항목을 추가했습니다.' }).waitFor({ state: 'attached' });
  assert.equal(await draft.inputValue(), '');

  // 저장이 끝나기 전에 이어서 적은 글은 지우지 않는다.
  await draft.fill('수량 확인');
  const gate = await page.context().newPage();
  await gate.goto(new URL('favicon.ico', target.endsWith('/') ? target : target + '/').href);
  await gate.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('activity', 'readwrite');
      let held = true;
      window.release = () => { held = false; };
      tx.oncomplete = () => db.close();
      const hold = () => { tx.objectStore('activity').get('workspace').onsuccess = () => { resolve(); if (held) hold(); }; };
      hold();
    };
  }));
  await checks.getByRole('button', { name: '추가', exact: true }).click();
  await draft.fill('수량 확인 후 사진 첨부');
  await gate.evaluate(() => window.release());
  await gate.close();
  await saved(page, task, ['출고 확인 B', '수량 확인']);
  await checks.getByRole('status').filter({ hasText: '체크 항목을 추가했습니다.' }).waitFor({ state: 'attached' });
  assert.equal(await draft.inputValue(), '수량 확인 후 사진 첨부');
  await draft.fill('');

  // 수정에 실패한 뒤 글을 고치고 다시 시도해도 고친 글로 저장된다.
  await checks.getByRole('button', { name: '‘수량 확인’ 수정' }).click();
  const field = checks.getByRole('textbox', { name: '체크 항목 내용' });
  await field.fill('수량 확인 1차');
  await failNextWrite(page);
  await checks.getByRole('button', { name: '저장', exact: true }).click();
  await retry.waitFor();
  await field.fill('수량·구성품 확인');
  await retry.click();
  await checks.getByRole('checkbox', { name: '수량·구성품 확인', exact: true }).waitFor();
  await saved(page, task, ['출고 확인 B', '수량·구성품 확인']);

  // 두 창에서 같은 항목을 고치면 나중 창은 덮어쓰기 전에 최신 문구를 확인한다.
  await checks.getByRole('button', { name: '‘출고 확인 B’ 수정' }).click();
  await field.fill('출고 수량 확인');
  const other = await page.context().newPage();
  other.setDefaultTimeout(10000);
  await go(other, '#tasks/' + task);
  const otherChecks = other.getByRole('main').getByRole('region', { name: '체크리스트' });
  await otherChecks.getByRole('button', { name: '‘출고 확인 B’ 수정' }).click();
  await otherChecks.getByRole('textbox', { name: '체크 항목 내용' }).fill('출고 일정 확인');
  await otherChecks.getByRole('button', { name: '저장', exact: true }).click();
  await otherChecks.getByRole('checkbox', { name: '출고 일정 확인', exact: true }).waitFor();
  await saved(other, task, ['출고 일정 확인', '수량·구성품 확인']);
  await other.close();
  await page.bringToFront();
  const conflict = checks.getByRole('status').filter({ hasText: '다른 창에서 이 항목이 ‘출고 일정 확인’' });
  await conflict.waitFor();
  assert.equal(await field.inputValue(), '출고 수량 확인', '입력하던 글은 그대로 남는다');
  assert.equal(await checks.getByRole('button', { name: '저장', exact: true }).isDisabled(), true);
  assert.deepEqual(await savedChecklist(page, task), ['출고 일정 확인', '수량·구성품 확인']);
  await conflict.getByRole('button', { name: '최신 내용 확인하고 계속 수정' }).click();
  await checks.getByRole('button', { name: '저장', exact: true }).click();
  await checks.getByRole('checkbox', { name: '출고 수량 확인', exact: true }).waitFor();
  await saved(page, task, ['출고 수량 확인', '수량·구성품 확인']);
}

async function calendarOnTablet(page) {
  await login(page, '한서윤');
  await go(page, '#calendar');
  const board = page.locator('.cl-board');
  const panel = main(page).getByRole('region', { name: '선택한 날짜 일정' });
  await panel.waitFor();
  let [left, right] = [await board.boundingBox(), await panel.boundingBox()];
  assert.ok(right.x >= left.x + left.width, '사이드바를 접은 768px에서는 일정 패널이 달력 옆에 있다');

  // 사이드바를 펼쳐 본문이 좁아지면 패널이 달력 아래로 내려가 달력 조작부를 가리지 않는다.
  await page.getByRole('button', { name: '사이드바 펼치기' }).click();
  await page.getByRole('button', { name: '다음 달' }).click();
  await main(page).getByRole('heading', { level: 2, name: seoulMonth(1) }).waitFor();
  await main(page).getByRole('button', { name: '오늘', exact: true }).click();
  await main(page).getByRole('heading', { level: 2, name: seoulMonth(0) }).waitFor();
  [left, right] = [await board.boundingBox(), await panel.boundingBox()];
  assert.ok(right.y >= left.y + left.height, '일정 패널이 달력 아래에 있다');
  const today = await main(page).getByRole('button', { name: '오늘', exact: true }).boundingBox();
  assert.ok(today.x + today.width <= left.x + left.width, '‘오늘’ 버튼이 달력 영역 안에 있다');
  await fits(page, '사이드바를 펼친 768px 캘린더');

  // 날짜 없이 지난달 일정 링크로 들어와도 화면에 보이는 달을 기준으로 옮긴다.
  await go(page, '#calendar/event-previous-training');
  await main(page).getByRole('region', { name: '일정 상세' }).getByRole('heading', { name: '현장 장비 인수인계 교육' }).waitFor();
  await main(page).getByRole('heading', { level: 2, name: seoulMonth(-1) }).waitFor();
  await page.getByRole('button', { name: '다음 달' }).click();
  await main(page).getByRole('heading', { level: 2, name: seoulMonth(0) }).waitFor();
  await go(page, '#calendar/event-previous-training');
  await main(page).getByRole('heading', { level: 2, name: seoulMonth(-1) }).waitFor();
  await page.getByRole('checkbox', { name: '개인 일정' }).click();
  await main(page).getByRole('heading', { level: 2, name: seoulMonth(-1) }).waitFor();
  assert.match(hash(page), /types=department%2Ccompany/);

  // 낮은 화면에서 달력 아래에 상세가 열려도 패널 머리글이 보이고, 닫으면 같은 날짜의 그 일정으로 돌아온다.
  await page.setViewportSize({ width: 768, height: 550 });
  await go(page, '#calendar');
  await main(page).getByRole('button', { name: '다음 달' }).click();
  await main(page).getByRole('button', { name: '오늘', exact: true }).click();
  const agenda = main(page).getByRole('region', { name: '선택한 날짜 일정' });
  const link = agenda.getByRole('link').first();
  const title = (await link.locator('strong').innerText()).trim();
  const selected = hash(page);
  await link.click();
  const detail = main(page).getByRole('region', { name: '일정 상세' });
  await detail.getByRole('heading', { level: 2, name: title }).waitFor();
  await page.waitForFunction(() => document.activeElement?.tagName === 'H2' && window.scrollY > 0);
  const head = await detail.locator('.cl-panel-head').boundingBox();
  const bar = await page.getByRole('banner').boundingBox();
  assert.ok(head.y >= bar.y + bar.height && head.y + head.height <= 550 / 2, `상세 머리글 위치 ${Math.round(head.y)}px`);
  assert.ok(await detail.getByRole('heading', { level: 2, name: title }).isVisible());
  await detail.getByRole('link', { name: '캘린더로 돌아가기' }).last().click();
  await page.waitForURL(url => url.hash === selected);
  await page.waitForFunction(text => document.activeElement?.closest('.cl-agenda-list') && document.activeElement.textContent.includes(text), title);
  const origin = await agenda.getByRole('link').first().boundingBox();
  assert.ok(origin.y >= 0 && origin.y + origin.height <= 550, '닫은 뒤 눌렀던 일정 링크가 화면 안에 있다');
}

async function narrowPhone(page) {
  await login(page, '한서윤');

  // 320px에서도 달력의 날짜 칸은 44px보다 좁지 않다.
  await go(page, '#calendar');
  await main(page).getByRole('region', { name: '선택한 날짜 일정' }).waitFor();
  const widths = await page.locator('.cl-day').evaluateAll(days => days.map(day => day.getBoundingClientRect().width));
  assert.ok(widths.length >= 28 && Math.min(...widths) >= 44, `날짜 칸 최소 폭 ${Math.min(...widths)}px`);
  const heights = await page.locator('.cl-day').evaluateAll(days => days.map(day => day.getBoundingClientRect().height));
  assert.ok(Math.min(...heights) >= 44);
  await fits(page, '320px 캘린더');

  // 체크 항목 수정 폼의 저장·취소가 화면 안에 있다.
  await go(page, '#tasks/task-sales-quote');
  const checks = main(page).getByRole('region', { name: '체크리스트' });
  await checks.getByRole('textbox', { name: '추가할 체크 항목' }).fill('운반비와 현장 설치비를 별도 항목으로 표시했는지 확인');
  await checks.getByRole('button', { name: '추가', exact: true }).click();
  await checks.getByRole('button', { name: /수정$/ }).click();
  const cancel = checks.getByRole('button', { name: '취소', exact: true });
  await cancel.waitFor();
  const edge = await cancel.boundingBox();
  assert.ok(edge.x >= 0 && edge.x + edge.width <= page.viewportSize().width, '취소 버튼이 화면 안에 있다');
  await fits(page, '320px 체크 항목 수정');
  await cancel.tap();
  await checks.getByRole('checkbox').first().waitFor();

  // 다른 창이 공백 없는 긴 문구로 바꾸거나 항목을 지워도 충돌 안내와 버튼이 화면 안에 있다.
  // 줄바꿈 기회가 없는 영문·숫자 72자(하이픈·빗금이 있으면 브라우저가 그 자리에서 줄을 바꾼다).
  const model = 'WIRELESSMICRECEIVER4CHMODELX2026'.repeat(3).slice(0, 72);
  assert.equal(model.length, 72);
  const field = checks.getByRole('textbox', { name: '체크 항목 내용' });
  const other = await page.context().newPage();
  other.setDefaultTimeout(10000);
  await go(other, '#tasks/task-sales-quote');
  const otherChecks = other.getByRole('main').getByRole('region', { name: '체크리스트' });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 640 });
    await page.bringToFront();
    await checks.getByRole('button', { name: /수정$/ }).click();
    await field.fill('LONGDRAFTTEXT'.repeat(6).slice(0, 72));
    await other.bringToFront();
    await otherChecks.getByRole('button', { name: /수정$/ }).click();
    await otherChecks.getByRole('textbox', { name: '체크 항목 내용' }).fill(model + width);
    await otherChecks.getByRole('button', { name: '저장', exact: true }).click();
    await otherChecks.getByRole('checkbox', { name: model + width, exact: true }).waitFor();
    await otherChecks.getByRole('status').filter({ hasText: '체크 항목을 수정했습니다.' }).waitFor({ state: 'attached' });
    await page.bringToFront();
    const notice = checks.getByRole('status').filter({ hasText: '다른 창에서 이 항목이' });
    await notice.waitFor();
    const confirm = notice.getByRole('button', { name: '최신 내용 확인하고 계속 수정' });
    for (const box of [await notice.boundingBox(), await confirm.boundingBox()]) {
      assert.ok(box.x >= 0 && box.x + box.width <= width, `${width}px 충돌 안내가 화면 안에 있다`);
    }
    await fits(page, `${width}px 체크 항목 충돌 안내`);
    await confirm.tap();
    await notice.waitFor({ state: 'detached' });
    if (width === 320) { await checks.getByRole('button', { name: '취소', exact: true }).tap(); continue; }
    // 수정하던 항목을 다른 창이 지운 경우
    await other.bringToFront();
    await otherChecks.getByRole('button', { name: /삭제$/ }).click();
    await otherChecks.getByText('등록된 체크 항목이 없습니다.').waitFor();
    await page.bringToFront();
    const removed = checks.getByRole('status').filter({ hasText: '수정하던 항목이 다른 창에서 삭제되었습니다.' });
    await removed.waitFor();
    const ok = removed.getByRole('button', { name: '확인', exact: true });
    for (const box of [await removed.boundingBox(), await ok.boundingBox()]) {
      assert.ok(box.x >= 0 && box.x + box.width <= width, '삭제 안내가 화면 안에 있다');
    }
    await fits(page, `${width}px 삭제 안내`);
    await ok.tap();
    await removed.waitFor({ state: 'detached' });
  }
  await other.close();
}

async function returnToLists(page) {
  await login(page, '한서윤');
  const tabs = page.getByRole('navigation', { name: '모바일 하단 메뉴' });

  // 업무일지 목록은 하단 탭을 유지하고, 작성·상세에서만 뒤로 가기를 쓴다.
  await go(page, '#tasks/journal');
  await main(page).getByRole('link', { name: '일지 작성' }).waitFor();
  assert.equal(await tabs.isVisible(), true);
  assert.equal(await tabs.getByRole('link', { name: '업무' }).getAttribute('aria-current'), 'page');
  await main(page).getByRole('link', { name: '일지 작성' }).click();
  await main(page).getByRole('link', { name: '일지 목록으로' }).waitFor();
  assert.equal(await tabs.isVisible(), false);
  await main(page).getByRole('link', { name: '일지 목록으로' }).click();
  await tabs.waitFor();

  // 메신저의 ‘안 읽음’에서 대화를 열었다가 돌아오면 같은 필터의 목록이 열린다.
  await go(page, '#messenger?filter=unread');
  const list = main(page).getByRole('complementary', { name: '대화 목록' });
  await list.locator('.ms-channel-link').first().click();
  await main(page).getByRole('region', { name: '대화', exact: true }).waitFor();
  assert.match(hash(page), /^#messenger\/[^?]+$/);
  await main(page).getByRole('link', { name: '대화 목록으로' }).click();
  await page.waitForURL(/#messenger\?filter=unread$/);
  assert.equal(await list.getByRole('link', { name: '안 읽음' }).getAttribute('aria-current'), 'page');

  // 메시지에서 업무 작성을 열었다가 취소해도 대화를 거쳐 ‘안 읽음’ 목록으로 돌아온다.
  await list.locator('.ms-channel-link').first().click();
  const chat = main(page).getByRole('region', { name: '대화', exact: true });
  await chat.waitFor();
  const conversation = hash(page);
  await chat.getByRole('button', { name: '메시지 메뉴' }).last().click();
  await page.getByRole('button', { name: '업무 생성' }).click();
  await main(page).getByRole('heading', { level: 1, name: '업무 요청 작성' }).waitFor();
  await main(page).getByRole('link', { name: '취소하고 대화로 돌아가기' }).click();
  await page.waitForURL(url => url.hash.startsWith(conversation));
  await main(page).getByRole('link', { name: '대화 목록으로' }).click();
  await page.waitForURL(/#messenger\?filter=unread$/);
  assert.equal(await list.getByRole('link', { name: '안 읽음' }).getAttribute('aria-current'), 'page');
  // 새로고침한 뒤 대화에서 돌아와도 같은 목록이다.
  await go(page, conversation);
  await page.reload();
  await main(page).getByRole('link', { name: '대화 목록으로' }).click();
  await page.waitForURL(/#messenger\?filter=unread$/);
}

async function requestCancelSidebarAndOwnMessage(page) {
  await login(page, '한서윤');
  const header = page.getByRole('banner');

  // 상단 ‘업무 요청’을 열었다가 취소하면 보던 탭·필터·상세로 돌아간다.
  for (const origin of ['#home?tab=requested', '#tasks?filter=requested&status=open', '#tasks/task-sales-quote?status=open']) {
    await go(page, origin);
    await header.getByRole('link', { name: '업무 요청' }).click();
    await main(page).getByRole('heading', { level: 1, name: '업무 요청 작성' }).waitFor();
    await main(page).getByRole('link', { name: '취소', exact: true }).click();
    await page.waitForURL(url => url.hash === origin);
  }
  await main(page).getByRole('region', { name: '업무 상세' }).waitFor();
  assert.equal(await main(page).getByRole('combobox', { name: '상태 필터' }).inputValue(), 'open');
  // 허용하지 않는 주소는 업무 목록으로 돌린다.
  await go(page, '#tasks/new?back=' + encodeURIComponent('#admin'));
  assert.equal(await main(page).getByRole('link', { name: '취소', exact: true }).getAttribute('href'), '#tasks');

  // 내가 보낸 DM은 홈의 최근 메시지에서 ‘나:’로 구별된다.
  await go(page, '#messenger/dm-sales-tech');
  const composer = main(page).getByRole('textbox', { name: /메시지/ }).first();
  await composer.fill('마이크 4대 동시 사용 가능 여부 확인 부탁드립니다');
  await composer.press('Enter');
  await main(page).getByRole('region', { name: '대화', exact: true }).getByText('마이크 4대 동시 사용 가능 여부 확인 부탁드립니다').first().waitFor();
  await go(page, '#home');
  await main(page).locator('.db-message').filter({ hasText: '김도현' }).filter({ hasText: '나: 마이크 4대 동시 사용 가능 여부 확인 부탁드립니다' }).waitFor();

  // 사이드바를 접은 선택은 그 직원에게만 적용된다.
  const shell = page.locator('.ws-shell');
  assert.equal(await shell.getAttribute('data-sidebar'), 'expanded');
  await page.getByRole('button', { name: '사이드바 접기' }).click();
  assert.equal(await shell.getAttribute('data-sidebar'), 'collapsed');
  await switchAccount(page, '한서윤', '김도현');
  assert.equal(await shell.getAttribute('data-sidebar'), 'expanded', '다른 직원에게는 앞사람의 선택이 넘어가지 않는다');
  await switchAccount(page, '김도현', '한서윤');
  assert.equal(await shell.getAttribute('data-sidebar'), 'collapsed', '같은 직원이 돌아오면 고른 상태를 다시 쓴다');
  await page.reload();
  await page.getByRole('heading', { name: /한서윤/, level: 1 }).waitFor();
  assert.equal(await shell.getAttribute('data-sidebar'), 'collapsed');
}

function savedTask(page, taskId) {
  return page.evaluate(id => new Promise((resolve, reject) => {
    const open = indexedDB.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('activity', 'readonly');
      const read = tx.objectStore('activity').get('workspace');
      tx.onabort = () => { db.close(); reject(tx.error); };
      tx.oncomplete = () => {
        db.close();
        const task = read.result.value.tasks.find(row => row.id === id);
        resolve([task.status, task.progress]);
      };
    };
  }), taskId);
}

async function completionAndRemovalConfirm(page) {
  await login(page, '한서윤');
  const task = 'task-sales-quote';
  await go(page, '#tasks/' + task);
  const detail = main(page).getByRole('region', { name: '업무 상세' });
  const checks = detail.getByRole('region', { name: '체크리스트' });
  const form = detail.getByRole('form', { name: '업무 상태 변경' });
  const status = form.getByRole('combobox', { name: '업무 상태' });
  const save = form.getByRole('button', { name: '상태 저장' });
  const done = form.getByText('업무 상태를 저장했습니다.', { exact: true });
  const ask = form.getByRole('group', { name: '완료 확인' });
  const inside = async (locator, label) => {
    const box = await locator.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= page.viewportSize().width, label + '이 화면 안에 있다');
    await fits(page, label);
  };

  // 체크 항목이 없는 업무는 묻지 않고 바로 완료한다.
  const before = (await savedTask(page, task))[0];
  assert.notEqual(before, '완료');
  await status.selectOption('완료');
  await save.click();
  await done.waitFor();
  assert.equal(await ask.count(), 0);
  assert.equal((await savedTask(page, task))[0], '완료');
  await status.selectOption('진행 중');
  await save.click();
  await done.waitFor();

  for (const text of ['수량 확인', '주파수 설정', '현장 테스트']) {
    await checks.getByRole('textbox', { name: '추가할 체크 항목' }).fill(text);
    await checks.getByRole('button', { name: '추가', exact: true }).click();
    await checks.getByRole('checkbox', { name: text, exact: true }).waitFor();
    await checks.getByRole('status').filter({ hasText: '체크 항목을 추가했습니다.' }).waitFor({ state: 'attached' });
  }
  await checks.getByRole('checkbox', { name: '수량 확인', exact: true }).check();
  await detail.getByText('3개 중 1개 완료 · 33%', { exact: true }).waitFor();
  await saved(page, task, ['수량 확인', '주파수 설정', '현장 테스트']);
  await page.waitForFunction(() => !document.querySelector('.tk-check input:disabled'));

  // 체크하지 않은 항목이 남았으면 남은 개수를 보여 주고 확인받는다. 취소하면 저장하지 않고 고른 상태는 남는다.
  await status.selectOption('완료');
  await save.click();
  await ask.getByText('체크하지 않은 항목이 3개 중 2개 남아 있습니다.', { exact: false }).waitFor();
  await ask.getByText('진행률은 33%로 남습니다.', { exact: false }).waitFor();
  const confirm = ask.getByRole('button', { name: '남은 항목 두고 완료' });
  await page.waitForFunction(() => document.activeElement?.textContent === '남은 항목 두고 완료');
  await inside(ask, '완료 확인');
  await inside(confirm, '완료 확인 버튼');
  assert.deepEqual(await savedTask(page, task), ['진행 중', 33]);
  await ask.getByRole('button', { name: '취소', exact: true }).click();
  await ask.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.textContent === '상태 저장');
  assert.equal(await status.inputValue(), '완료');
  assert.deepEqual(await savedTask(page, task), ['진행 중', 33]);

  // 키보드로 확인하면 완료로 저장하고, 진행률은 체크한 비율 그대로다.
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.textContent === '남은 항목 두고 완료');
  await page.keyboard.press('Enter');
  await done.waitFor();
  assert.deepEqual(await savedTask(page, task), ['완료', 33]);
  await detail.getByText('3개 중 1개 완료 · 33%', { exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.tagName === 'SELECT');
  // 이미 완료한 업무에서 다른 상태로 바꿀 때는 묻지 않는다.
  await status.selectOption('검토');
  await save.click();
  await done.waitFor();
  assert.equal(await ask.count(), 0);

  // 다른 창에서 문구가 바뀐 항목은 삭제 전에 최신 문구를 한 번 보여 준다.
  const other = await page.context().newPage();
  other.setDefaultTimeout(10000);
  await go(other, '#tasks/' + task);
  const otherChecks = other.getByRole('main').getByRole('region', { name: '체크리스트' });
  const renameElsewhere = async (from, to) => {
    await other.bringToFront();
    await otherChecks.getByRole('button', { name: `‘${from}’ 수정` }).click();
    await otherChecks.getByRole('textbox', { name: '체크 항목 내용' }).fill(to);
    await otherChecks.getByRole('button', { name: '저장', exact: true }).click();
    await otherChecks.getByRole('checkbox', { name: to, exact: true }).waitFor();
    await page.bringToFront();
    await checks.getByRole('checkbox', { name: to, exact: true }).waitFor();
  };
  const model = 'WIRELESSMICRECEIVER4CHMODELX2026'.repeat(3).slice(0, 72);
  await renameElsewhere('현장 테스트', model);
  const remove = checks.getByRole('button', { name: `‘${model}’ 삭제` });
  await remove.click();
  const notice = checks.getByRole('status').filter({ hasText: '이 항목을 삭제할까요?' });
  await notice.getByText(`다른 창에서 이 항목이 ‘${model}’(으)로 수정되었습니다.`, { exact: false }).waitFor();
  await inside(notice, '삭제 확인');
  await inside(notice.getByRole('button', { name: '최신 내용 확인하고 삭제' }), '삭제 확인 버튼');
  assert.equal((await savedChecklist(page, task)).length, 3);
  // 취소하면 지우지 않고 삭제 버튼으로 돌아온다. 최신 문구를 본 뒤에는 다시 묻지 않는다.
  await notice.getByRole('button', { name: '삭제 취소' }).click();
  await notice.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('title') === '삭제');
  assert.equal((await savedChecklist(page, task)).length, 3);
  await remove.click();
  await saved(page, task, ['수량 확인', '주파수 설정']);
  assert.equal(await notice.count(), 0);

  await renameElsewhere('주파수 설정', '주파수 재설정');
  await checks.getByRole('button', { name: '‘주파수 재설정’ 삭제' }).click();
  await notice.getByRole('button', { name: '최신 내용 확인하고 삭제' }).click();
  await saved(page, task, ['수량 확인']);
  // 이 창에서 본 문구 그대로인 항목은 묻지 않고 지운다.
  await checks.getByRole('button', { name: '‘수량 확인’ 삭제' }).click();
  await saved(page, task, []);
  await other.close();
}

const scenarios = [
  ['체크 항목 재시도는 고친 글로 한 건만 저장, 두 창 동시 수정은 덮어쓰기 전에 확인', desktop, checklistRetryAndConflict],
  ['768px 캘린더: 사이드바를 펼쳐도 달력 조작 가능, 지난달 일정 링크의 월 이동 기준', tablet, calendarOnTablet],
  ['320px: 달력 날짜 칸 44px, 체크 항목 수정 폼이 화면 안에 표시', narrow, narrowPhone],
  ['모바일 복귀: 업무일지 목록의 하단 탭, 메신저 ‘안 읽음’ 필터 유지', phone, returnToLists],
  ['업무 요청 취소 시 탭·필터·상세 복귀, 내가 보낸 DM 표시, 직원별 사이드바 선택', desktop, requestCancelSidebarAndOwnMessage],
  ['320px: 남은 체크 항목이 있는 완료는 개수 확인 후 저장, 다른 창에서 문구가 바뀐 항목은 확인 후 삭제', narrow, completionAndRemovalConfirm],
];
await runBrowserScenarios(import.meta.url, scenarios);
