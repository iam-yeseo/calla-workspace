// PR 검토에서 나온 지적을 다시 확인한다: 체크 항목 재시도·동시 수정, 좁은 화면의 달력과 체크리스트,
// 일정 직접 링크의 월 이동, 목록·필터 복귀, 직원별 사이드바, 내가 보낸 메시지 표시,
// 완료·삭제 확인 도중 다른 창에서 값이 바뀌거나 변경 알림을 놓친 경우,
// 저장소가 일시적으로 실패했을 때 입력하던 체크 항목 문구의 보존, 계정이 바뀐 뒤 이전 직원 화면의 닫힘.
import assert from 'node:assert/strict';
import { runBrowserScenarios, selectAccount, settled, target } from './browser-helpers.mjs';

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
  await settled(page);
  let [left, right] = [await board.boundingBox(), await panel.boundingBox()];
  assert.ok(right.x >= left.x + left.width, '사이드바를 접은 768px에서는 일정 패널이 달력 옆에 있다');

  // 사이드바를 펼쳐 본문이 좁아지면 패널이 달력 아래로 내려가 달력 조작부를 가리지 않는다.
  await page.getByRole('button', { name: '사이드바 펼치기' }).click();
  await page.getByRole('button', { name: '다음 달' }).click();
  await main(page).getByRole('heading', { level: 2, name: seoulMonth(1) }).waitFor();
  await main(page).getByRole('button', { name: '오늘', exact: true }).click();
  await main(page).getByRole('heading', { level: 2, name: seoulMonth(0) }).waitFor();
  await settled(page);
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

  // 메신저에서 ‘안 읽음’과 함께 고른 대화 종류는 DM에서 업무 작성을 열었다가 취소하고 돌아온 목록에 남는다.
  await go(page, '#messenger?filter=unread');
  const list = main(page).getByRole('complementary', { name: '대화 목록' });
  const chat = main(page).getByRole('region', { name: '대화', exact: true });
  const kind = list.getByRole('combobox', { name: '대화 종류 필터' });
  await kind.selectOption('dm');
  await page.waitForURL(/#messenger\?filter=unread&kind=dm$/);
  assert.equal(await list.locator('.ms-channel-link').count(), await list.locator('.ms-channel-link[href^="#messenger/dm-"]').count());
  await list.locator('.ms-channel-link').first().click();
  await chat.waitFor();
  const dm = hash(page);
  assert.match(dm, /^#messenger\/dm-/);
  await chat.getByRole('button', { name: '메시지 메뉴' }).last().click();
  await page.getByRole('button', { name: '업무 생성' }).click();
  await main(page).getByRole('heading', { level: 1, name: '업무 요청 작성' }).waitFor();
  await main(page).getByRole('link', { name: '취소하고 대화로 돌아가기' }).click();
  await page.waitForURL(url => url.hash.startsWith(dm));
  await main(page).getByRole('link', { name: '대화 목록으로' }).click();
  await page.waitForURL(/#messenger\?filter=unread&kind=dm$/);
  assert.equal(await kind.inputValue(), 'dm');
  assert.equal(await list.getByRole('link', { name: '안 읽음' }).getAttribute('aria-current'), 'page');
  // ‘전체’로 바꿔도 고른 종류는 그대로고, ‘모든 종류’를 고르면 주소에서도 빠진다.
  await list.getByRole('link', { name: '전체', exact: true }).click();
  await page.waitForURL(/#messenger\?kind=dm$/);
  assert.equal(await kind.inputValue(), 'dm');
  await kind.selectOption('all');
  await page.waitForURL(/#messenger$/);

  // ‘안 읽음’에서 대화를 열었다가 돌아오면 같은 필터의 목록이 열린다.
  await go(page, '#messenger?filter=unread');
  await list.locator('.ms-channel-link').first().click();
  await main(page).getByRole('region', { name: '대화', exact: true }).waitFor();
  assert.match(hash(page), /^#messenger\/[^?]+$/);
  await main(page).getByRole('link', { name: '대화 목록으로' }).click();
  await page.waitForURL(/#messenger\?filter=unread$/);
  assert.equal(await list.getByRole('link', { name: '안 읽음' }).getAttribute('aria-current'), 'page');

  // 메시지에서 업무 작성을 열었다가 취소해도 대화를 거쳐 ‘안 읽음’ 목록으로 돌아온다.
  await list.locator('.ms-channel-link').first().click();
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

// 저장은 되지만 다른 창에 변경을 알리는 신호가 한 번 빠지는 상황을 만든다.
async function dropNextChangeSignal(page) {
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, ...rest) {
      if (this === window.localStorage && key === 'work-os.revision') {
        Storage.prototype.setItem = original;
        throw new DOMException('quota', 'QuotaExceededError');
      }
      return original.call(this, key, ...rest);
    };
  });
}

async function confirmAgainstOtherWindow(page) {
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
  const confirm = ask.getByRole('button', { name: '남은 항목 두고 완료' });
  const focusOn = label => page.waitForFunction(text => document.activeElement?.textContent === text, label);
  const idle = () => page.waitForFunction(() => !document.querySelector('.tk-check input:disabled'));
  const unchanged = async (read, expected, label) => {
    await page.waitForTimeout(400);
    assert.deepEqual(await read(), expected, label);
  };

  for (const text of ['수량 확인', '주파수 설정', '현장 테스트']) {
    await checks.getByRole('textbox', { name: '추가할 체크 항목' }).fill(text);
    await checks.getByRole('button', { name: '추가', exact: true }).click();
    await checks.getByRole('checkbox', { name: text, exact: true }).waitFor();
    await checks.getByRole('status').filter({ hasText: '체크 항목을 추가했습니다.' }).waitFor({ state: 'attached' });
  }
  await checks.getByRole('checkbox', { name: '수량 확인', exact: true }).check();
  await detail.getByText('3개 중 1개 완료 · 33%', { exact: true }).waitFor();
  await idle();

  // 두 번째 창은 앞으로 가져오지 않는다. 첫 창이 키보드 초점을 쥔 채 다른 창의 저장만 반영되는 상황이다.
  const other = await page.context().newPage();
  other.setDefaultTimeout(10000);
  await go(other, '#tasks/' + task);
  const otherChecks = other.getByRole('main').getByRole('region', { name: '체크리스트' });
  await otherChecks.getByRole('checkbox', { name: '수량 확인', exact: true }).waitFor();
  const otherIdle = () => other.waitForFunction(() => !document.querySelector('.tk-check input:disabled'));
  const toggleElsewhere = async (name, checked, progress) => {
    await otherChecks.getByRole('checkbox', { name, exact: true }).setChecked(checked);
    await assert.doesNotReject(async () => {
      for (let attempt = 0; attempt < 50 && (await savedTask(other, task))[1] !== progress; attempt += 1) await other.waitForTimeout(100);
      assert.equal((await savedTask(other, task))[1], progress);
    });
    await otherIdle();
  };
  const renameElsewhere = async (from, to) => {
    await otherChecks.getByRole('button', { name: `‘${from}’ 수정` }).click();
    await otherChecks.getByRole('textbox', { name: '체크 항목 내용' }).fill(to);
    await otherChecks.getByRole('button', { name: '저장', exact: true }).click();
    await otherChecks.getByRole('checkbox', { name: to, exact: true }).waitFor();
    await assert.doesNotReject(async () => {
      for (let attempt = 0; attempt < 50 && !(await savedChecklist(other, task)).includes(to); attempt += 1) await other.waitForTimeout(100);
      assert.ok((await savedChecklist(other, task)).includes(to));
    });
    await otherIdle();
  };

  // 1. 확인 버튼에서 Space를 누르고 있는 동안 남은 개수가 바뀌면, 키를 떼도 저장하지 않고 새 값으로 다시 확인받는다.
  await status.selectOption('완료');
  await save.click();
  await ask.getByText('체크하지 않은 항목이 3개 중 2개 남아 있습니다.', { exact: false }).waitFor();
  await focusOn('남은 항목 두고 완료');
  await page.keyboard.down('Space');
  await toggleElsewhere('수량 확인', false, 0);
  await ask.getByText('체크하지 않은 항목이 3개 중 3개 남아 있습니다.', { exact: false }).waitFor();
  await page.keyboard.up('Space');
  await unchanged(() => savedTask(page, task), ['진행 중', 0], '누르던 확인은 새 개수를 승인하지 않는다');
  await ask.getByText('확인하는 동안 체크 항목이 바뀌었습니다. 남은 개수와 진행률을 다시 확인해 주세요.', { exact: false }).waitFor();
  await ask.getByText('진행률은 0%로 남습니다.', { exact: false }).waitFor();
  // 마우스로 누르고 있던 경우도 같다.
  await confirm.hover();
  await page.mouse.down();
  await toggleElsewhere('주파수 설정', true, 33);
  await ask.getByText('체크하지 않은 항목이 3개 중 2개 남아 있습니다.', { exact: false }).waitFor();
  await page.mouse.up();
  await unchanged(() => savedTask(page, task), ['진행 중', 33], '누르던 클릭은 새 개수를 승인하지 않는다');
  // 새 개수를 본 뒤 다시 누르면 완료한다.
  await confirm.focus();
  await page.keyboard.press('Space');
  await done.waitFor();
  assert.deepEqual(await savedTask(page, task), ['완료', 33]);
  await status.selectOption('진행 중');
  await save.click();
  await done.waitFor();

  // 2. ‘최신 내용 확인하고 삭제’를 누르고 있는 동안 문구가 또 바뀌면, 새 문구를 보여 주고 다시 확인받는다.
  const notice = checks.getByRole('status').filter({ hasText: '이 항목을 삭제할까요?' });
  await renameElsewhere('현장 테스트', '현장 수신 테스트');
  await checks.getByRole('button', { name: '‘현장 수신 테스트’ 삭제' }).click();
  await notice.getByText('다른 창에서 이 항목이 ‘현장 수신 테스트’(으)로 수정되었습니다.', { exact: false }).waitFor();
  await focusOn('최신 내용 확인하고 삭제');
  await page.keyboard.down('Space');
  await renameElsewhere('현장 수신 테스트', '현장 송수신 테스트');
  await notice.getByText('확인하는 동안 다른 창에서 이 항목이 다시 ‘현장 송수신 테스트’(으)로 수정되었습니다.', { exact: false }).waitFor();
  await page.keyboard.up('Space');
  await unchanged(() => savedChecklist(page, task), ['수량 확인', '주파수 설정', '현장 송수신 테스트'], '누르던 확인은 새 문구의 삭제를 승인하지 않는다');
  await notice.getByRole('button', { name: '최신 내용 확인하고 삭제' }).click();
  await saved(page, task, ['수량 확인', '주파수 설정']);
  await idle();

  // 3. 다른 창의 변경 알림을 놓쳐도, 거절된 저장 뒤에는 다시 읽은 체크리스트와 진행률로 확인받는다.
  // 지금은 2개 중 1개 완료(주파수 설정)다. 알림 없이 체크를 풀어 남은 항목을 1개에서 2개로 만든다.
  await detail.getByText('2개 중 1개 완료 · 50%', { exact: true }).waitFor();
  await dropNextChangeSignal(other);
  await toggleElsewhere('주파수 설정', false, 0);
  await page.waitForTimeout(300);
  await detail.getByText('2개 중 1개 완료 · 50%', { exact: true }).waitFor();
  await status.selectOption('완료');
  await save.click();
  await ask.getByText('체크하지 않은 항목이 2개 중 1개 남아 있습니다.', { exact: false }).waitFor();
  await confirm.click();
  await form.getByRole('alert').filter({ hasText: '다른 창에서 수정되었습니다.' }).waitFor();
  await detail.getByText('2개 중 0개 완료 · 0%', { exact: true }).waitFor();
  assert.deepEqual(await savedTask(page, task), ['진행 중', 0]);
  await save.click();
  await ask.getByText('체크하지 않은 항목이 2개 중 2개 남아 있습니다.', { exact: false }).waitFor();
  await ask.getByText('진행률은 0%로 남습니다.', { exact: false }).waitFor();
  await confirm.click();
  await done.waitFor();
  assert.deepEqual(await savedTask(page, task), ['완료', 0]);
  await status.selectOption('진행 중');
  await save.click();
  await done.waitFor();

  // 남은 항목이 1개에서 0개가 된 경우: ‘1개 남음’을 확인한 채 ‘완료 · 100%’가 저장되지 않는다.
  await checks.getByRole('checkbox', { name: '수량 확인', exact: true }).check();
  await detail.getByText('2개 중 1개 완료 · 50%', { exact: true }).waitFor();
  await idle();
  await otherChecks.getByRole('checkbox', { name: '수량 확인', exact: true, checked: true }).waitFor();
  await dropNextChangeSignal(other);
  await toggleElsewhere('주파수 설정', true, 100);
  await page.waitForTimeout(300);
  await detail.getByText('2개 중 1개 완료 · 50%', { exact: true }).waitFor();
  await status.selectOption('완료');
  await save.click();
  await ask.getByText('체크하지 않은 항목이 2개 중 1개 남아 있습니다.', { exact: false }).waitFor();
  await confirm.click();
  await form.getByRole('alert').filter({ hasText: '다른 창에서 수정되었습니다.' }).waitFor();
  await detail.getByText('2개 중 2개 완료 · 100%', { exact: true }).waitFor();
  assert.deepEqual(await savedTask(page, task), ['진행 중', 100]);
  // 다시 읽은 화면에는 남은 항목이 없으므로 묻지 않고 완료한다.
  await save.click();
  await done.waitFor();
  assert.equal(await ask.count(), 0);
  assert.deepEqual(await savedTask(page, task), ['완료', 100]);

  // 알림 없이 문구가 바뀐 항목의 삭제는 거절되고, ‘다시 시도’는 최신 문구를 보여 준 뒤 확인받는다.
  await dropNextChangeSignal(other);
  await renameElsewhere('수량 확인', '케이블 수량');
  await page.waitForTimeout(300);
  await checks.getByRole('button', { name: '‘수량 확인’ 삭제' }).click();
  const failed = checks.getByRole('alert').filter({ hasText: '다른 창에서 이 항목이 수정되었습니다.' });
  await failed.waitFor();
  await failed.getByRole('button', { name: '다시 시도' }).click();
  await notice.getByText('다른 창에서 이 항목이 ‘케이블 수량’(으)로 수정되었습니다.', { exact: false }).waitFor();
  await checks.getByRole('checkbox', { name: '케이블 수량', exact: true }).waitFor();
  assert.deepEqual(await savedChecklist(page, task), ['케이블 수량', '주파수 설정']);
  await notice.getByRole('button', { name: '최신 내용 확인하고 삭제' }).click();
  await saved(page, task, ['주파수 설정']);
  await other.close();
}

// IndexedDB 열기를 InvalidStateError로 실패시킨다. 앞의 skip번은 그대로 두고 그다음 count번만 실패한다.
// window.restoreStorage()를 부르면 남은 실패 없이 저장소가 복구된다.
async function failOpens(page, count, skip = 0) {
  await page.evaluate(([count, skip]) => {
    const original = IDBFactory.prototype.open;
    let pass = skip;
    let left = count;
    window.restoreStorage = () => { left = 0; IDBFactory.prototype.open = original; };
    window.openFailuresLeft = () => Math.max(left, 0);
    IDBFactory.prototype.open = function (...args) {
      if (args[0] !== 'work-os-demo') return original.apply(this, args);
      if (pass > 0) { pass -= 1; return original.apply(this, args); }
      left -= 1;
      if (left <= 0) IDBFactory.prototype.open = original;
      throw new DOMException('Storage unavailable in this test', 'InvalidStateError');
    };
  }, [count, skip]);
}

/** 저장소를 복구하고, 전체 오류 화면이 떠 있다면 ‘다시 시도’로 워크스페이스에 돌아온다. */
async function recoverStorage(page) {
  // 실패한 저장에 이어지는 자동 재조회까지 끝나도록 잠시 둔다.
  await page.waitForTimeout(500);
  await page.evaluate(() => window.restoreStorage());
  const wholePage = page.locator('main.load-state');
  if (await wholePage.count()) await wholePage.getByRole('button', { name: '다시 시도' }).click();
  await main(page).getByRole('region', { name: '체크리스트' }).waitFor();
}

/**
 * skip번 뒤의 저장소 열기를 응답 없이 붙잡아 둔다. 읽는 중인 화면을 확인한 뒤 window.failHeldOpens()를 부르면
 * 붙잡은 열기와 그 뒤의 열기가 모두 실패하고, window.restoreStorage()를 부르면 저장소가 다시 열린다.
 */
async function holdOpens(page, skip = 0) {
  await page.evaluate(skip => {
    const original = IDBFactory.prototype.open;
    const denied = () => new DOMException('Storage unavailable in this test', 'InvalidStateError');
    const held = [];
    let pass = skip;
    let failing = false;
    window.heldOpens = () => held.length;
    window.failHeldOpens = () => {
      failing = true;
      for (const request of held.splice(0)) request.onerror?.(new Event('error'));
    };
    window.restoreStorage = () => { IDBFactory.prototype.open = original; };
    IDBFactory.prototype.open = function (...args) {
      if (args[0] !== 'work-os-demo') return original.apply(this, args);
      if (pass > 0) { pass -= 1; return original.apply(this, args); }
      if (failing) throw denied();
      const request = { error: denied() };
      held.push(request);
      return request;
    };
  }, skip);
}

const storageDenied = '이 브라우저에서 사이트 저장소에 접근할 수 없습니다.';

async function draftSurvivesStorageFailure(page) {
  await login(page, '한서윤');
  const task = 'task-sales-quote';
  await go(page, '#tasks/' + task);
  const detail = main(page).getByRole('region', { name: '업무 상세' });
  const checks = detail.getByRole('region', { name: '체크리스트' });
  const draft = checks.getByRole('textbox', { name: '추가할 체크 항목' });
  const add = checks.getByRole('button', { name: '추가', exact: true });
  const retry = checks.getByRole('button', { name: '다시 시도' });
  const field = checks.getByRole('textbox', { name: '체크 항목 내용' });
  const denied = page.getByRole('alert').filter({ hasText: storageDenied });
  const idle = () => page.waitForFunction(() => !document.querySelector('.tk-check input:disabled'));
  await checks.getByText('등록된 체크 항목이 없습니다.').waitFor();

  // 1. 새 항목: 저장과 직후의 재조회가 연달아 실패해도, 같은 업무로 돌아오면 입력하던 문구가 남아 있다.
  await draft.fill('무선 마이크 4대 수량 확인');
  await failOpens(page, 2);
  await add.click();
  await denied.first().waitFor();
  await recoverStorage(page);
  assert.equal(hash(page), '#tasks/' + task);
  assert.equal(await draft.inputValue(), '무선 마이크 4대 수량 확인', '실패 직전에 입력하던 문구가 남는다');
  assert.deepEqual(await savedChecklist(page, task), []);
  // 문구를 고쳐 다시 시도하면 고친 문구로 한 건만 저장된다.
  await draft.fill('무선 마이크 4대 수량·주파수 확인');
  await retry.click();
  await checks.getByRole('checkbox', { name: '무선 마이크 4대 수량·주파수 확인', exact: true }).waitFor();
  await saved(page, task, ['무선 마이크 4대 수량·주파수 확인']);
  await idle();
  assert.equal(await draft.inputValue(), '');
  assert.equal(await checks.getByRole('checkbox').count(), 1);
  await page.waitForTimeout(300);
  assert.deepEqual(await savedChecklist(page, task), ['무선 마이크 4대 수량·주파수 확인']);

  // 2. 기존 항목 수정: 같은 실패에서도 수정 중이던 문구와 입력란이 남는다.
  await checks.getByRole('button', { name: '‘무선 마이크 4대 수량·주파수 확인’ 수정' }).click();
  await field.fill('무선 마이크 수량 1차 확인');
  await failOpens(page, 2);
  await checks.getByRole('button', { name: '저장', exact: true }).click();
  await denied.first().waitFor();
  await recoverStorage(page);
  assert.equal(await field.count(), 1, '수정 입력란이 그대로 열려 있다');
  assert.equal(await field.inputValue(), '무선 마이크 수량 1차 확인', '수정하던 문구가 남는다');
  assert.deepEqual(await savedChecklist(page, task), ['무선 마이크 4대 수량·주파수 확인']);
  // 저장소가 복구되기 전에 다시 시도해 또 실패해도 고친 문구와 입력란은 남는다.
  await field.fill('무선 마이크 4대·수신기 확인');
  await failOpens(page, 1);
  await retry.click();
  await page.waitForFunction(() => window.openFailuresLeft() === 0);
  await denied.first().waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('main.load-state').count(), 0, '다시 실패해도 업무 화면에 머문다');
  assert.equal(await field.inputValue(), '무선 마이크 4대·수신기 확인');
  assert.deepEqual(await savedChecklist(page, task), ['무선 마이크 4대 수량·주파수 확인']);
  await field.fill('무선 마이크 4대·수신기 1대 확인');
  await retry.click();
  await checks.getByRole('checkbox', { name: '무선 마이크 4대·수신기 1대 확인', exact: true }).waitFor();
  await saved(page, task, ['무선 마이크 4대·수신기 1대 확인']);
  await idle();

  // 3. 실제 충돌로 거절된 저장 뒤의 재조회가 실패해도 수정하던 문구는 남고, 복구 뒤에는 최신 문구를 확인받는다.
  const other = await page.context().newPage();
  other.setDefaultTimeout(10000);
  await go(other, '#tasks/' + task);
  const otherChecks = other.getByRole('main').getByRole('region', { name: '체크리스트' });
  await otherChecks.getByRole('checkbox', { name: '무선 마이크 4대·수신기 1대 확인', exact: true }).waitFor();
  await dropNextChangeSignal(other);
  await otherChecks.getByRole('button', { name: '‘무선 마이크 4대·수신기 1대 확인’ 수정' }).click();
  await otherChecks.getByRole('textbox', { name: '체크 항목 내용' }).fill('무선 마이크 4대·수신기 2대 확인');
  await otherChecks.getByRole('button', { name: '저장', exact: true }).click();
  await saved(other, task, ['무선 마이크 4대·수신기 2대 확인']);
  await other.close();
  await page.waitForTimeout(300);
  await checks.getByRole('button', { name: '‘무선 마이크 4대·수신기 1대 확인’ 수정' }).click();
  await field.fill('무선 마이크 4대·수신기·안테나 확인');
  await failOpens(page, 1, 1);
  await checks.getByRole('button', { name: '저장', exact: true }).click();
  await checks.getByRole('alert').filter({ hasText: '다른 창에서' }).waitFor();
  await recoverStorage(page);
  assert.equal(await field.inputValue(), '무선 마이크 4대·수신기·안테나 확인', '충돌 뒤 재조회가 실패해도 수정하던 문구가 남는다');
  await retry.click();
  const conflict = checks.getByRole('status').filter({ hasText: '다른 창에서 이 항목이 ‘무선 마이크 4대·수신기 2대 확인’' });
  await conflict.waitFor();
  assert.equal(await field.inputValue(), '무선 마이크 4대·수신기·안테나 확인');
  await conflict.getByRole('button', { name: '최신 내용 확인하고 계속 수정' }).click();
  await checks.getByRole('button', { name: '저장', exact: true }).click();
  await saved(page, task, ['무선 마이크 4대·수신기·안테나 확인']);
}

async function draftStaysWithItsAuthor(page) {
  // 나중에 이 탭만 변경 신호를 받지 못하게 할 수 있도록, 앱이 등록하는 신호 수신기를 적어 둔다.
  await page.addInitScript(() => {
    const add = window.addEventListener.bind(window);
    const held = [];
    window.addEventListener = (type, listener, options) => {
      if (type === 'storage' || type === 'focus') held.push([type, listener, options]);
      return add(type, listener, options);
    };
    window.muteChangeSignals = () => { for (const [type, listener, options] of held) window.removeEventListener(type, listener, options); };
  });
  // 담당자 김도현과 요청자 한서윤이 모두 열 수 있는 업무에서 확인한다.
  await login(page, '김도현');
  const task = 'task-tech-check';
  await go(page, '#tasks/' + task);
  const checks = main(page).getByRole('region', { name: '업무 상세' }).getByRole('region', { name: '체크리스트' });
  const draft = checks.getByRole('textbox', { name: '추가할 체크 항목' });
  const add = checks.getByRole('button', { name: '추가', exact: true });
  const denied = checks.getByRole('alert').filter({ hasText: storageDenied });
  const before = await savedChecklist(page, task);
  const secret = '분배기 출력 2번 단자 재확인';
  const shows = text => page.evaluate(text => document.body.innerText.includes(text)
    || Array.from(document.querySelectorAll('input, textarea')).some(input => input.value.includes(text)), text);
  const failAdd = async () => {
    await draft.fill(secret);
    await failOpens(page, 2);
    await add.click();
    await denied.waitFor();
    await recoverStorage(page);
    assert.equal(await draft.inputValue(), secret);
  };

  // 저장에 실패한 초안이 남은 채 같은 탭에서 계정을 바꾸면, 같은 업무를 여는 다른 직원에게 보이지 않는다.
  await failAdd();
  await switchAccount(page, '김도현', '한서윤');
  await go(page, '#tasks/' + task);
  await main(page).getByRole('region', { name: '업무 상세' }).waitFor();
  assert.equal(await shows(secret), false, '다른 직원에게 초안이 보이지 않는다');
  assert.equal(await draft.count(), 0, '요청자에게는 편집기가 없다');
  // 원래 담당자로 돌아와도 이전 초안을 되살리지 않고, 저장된 것도 없다.
  await switchAccount(page, '한서윤', '김도현');
  await go(page, '#tasks/' + task);
  await draft.waitFor();
  assert.equal(await draft.inputValue(), '');
  assert.equal(await shows(secret), false);
  assert.deepEqual(await savedChecklist(page, task), before);

  // 다른 탭에서 이 업무를 볼 수 없는 직원으로 계정이 바뀐 것을 이 탭이 모르는 채 저장하면, 저장 단계가 계정
  // 불일치를 확인하는 즉시 이전 직원의 화면을 닫는다. 새 계정을 읽지 못해도, 다시 시도를 누르기 전에도 닫혀 있다.
  const title = '스튜디오 B 신호 분배 구성 확인';
  await draft.fill(secret);
  // 다른 탭의 계정 변경 신호와 창 복귀 때의 재조회를 끊어, 이 탭이 계정 변경을 모르는 상태를 만든다.
  await page.evaluate(() => window.muteChangeSignals());
  const other = await page.context().newPage();
  other.setDefaultTimeout(10000);
  await other.goto(target);
  await other.getByRole('heading', { name: /김도현/, level: 1 }).waitFor();
  await switchAccount(other, '김도현', '조아영');
  await other.close();
  await page.waitForTimeout(300);
  assert.equal(await draft.inputValue(), secret);
  assert.equal(await shows(title), true);
  await page.getByRole('button', { name: '김도현 계정 메뉴' }).first().waitFor();

  const wholePage = page.locator('main.load-state');
  const screen = async () => ({
    detail: await page.getByRole('region', { name: '업무 상세' }).count(),
    editor: await page.getByRole('region', { name: '체크리스트' }).count(),
    draft: await shows(secret),
    title: await shows(title),
    account: await shows('김도현'),
    loading: await wholePage.getByRole('status').filter({ hasText: '불러오는 중' }).count(),
    failed: await wholePage.getByRole('alert').filter({ hasText: storageDenied }).count(),
    retry: await wholePage.getByRole('button', { name: '다시 시도' }).count(),
  });
  const closed = { detail: 0, editor: 0, draft: false, title: false, account: false };
  // 저장 단계의 열기만 통과시키고, 거절 뒤에 이어지는 재조회는 붙잡아 둔다.
  await holdOpens(page, 1);
  await add.click();
  await page.waitForFunction(() => window.heldOpens() > 0);
  await page.waitForTimeout(300);
  const whileReading = await screen();
  // 붙잡아 둔 재조회를 실패시킨다. 사용자는 아직 ‘다시 시도’를 누르지 않았다.
  await page.evaluate(() => window.failHeldOpens());
  await page.waitForTimeout(500);
  const afterFailure = await screen();
  assert.deepEqual(afterFailure, { ...closed, loading: 0, failed: 1, retry: 1 },
    '거절 뒤의 재조회가 실패해도 이전 직원의 업무 본문·편집기·초안·계정 메뉴가 남지 않고 오류·재시도 화면이 보인다');
  assert.deepEqual(whileReading, { ...closed, loading: 1, failed: 0, retry: 0 },
    '새 계정을 읽는 동안에는 이전 직원의 화면 대신 로딩 화면이 보인다');

  // 저장소가 복구되면 현재 계정의 권한으로 열린다. 조아영은 이 업무를 열 수 없고, 초안은 저장되지 않았다.
  await page.evaluate(() => window.restoreStorage());
  assert.deepEqual(await savedChecklist(page, task), before);
  assert.deepEqual(await screen(), afterFailure, '저장소가 복구되어도 다시 시도를 누르기 전에는 화면이 그대로다');
  await wholePage.getByRole('button', { name: '다시 시도' }).click();
  await page.getByRole('heading', { name: /조아영/, level: 1 }).waitFor();
  assert.equal(hash(page), '');
  assert.equal(await shows(secret), false);
  await go(page, '#tasks/' + task);
  await main(page).getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
  assert.equal(await page.getByRole('region', { name: '업무 상세' }).count(), 0);
  assert.equal(await shows(title), false, '바뀐 계정은 같은 업무에 접근할 수 없다');
  assert.equal(await shows(secret), false, '바뀐 계정에 초안이 보이지 않는다');
  assert.deepEqual(await savedChecklist(page, task), before);
}

const scenarios = [
  ['체크 항목 재시도는 고친 글로 한 건만 저장, 두 창 동시 수정은 덮어쓰기 전에 확인', desktop, checklistRetryAndConflict],
  ['768px 캘린더: 사이드바를 펼쳐도 달력 조작 가능, 지난달 일정 링크의 월 이동 기준', tablet, calendarOnTablet],
  ['320px: 달력 날짜 칸 44px, 체크 항목 수정 폼이 화면 안에 표시', narrow, narrowPhone],
  ['모바일 복귀: 업무일지 목록의 하단 탭, 메신저 ‘안 읽음’·대화 종류 필터 유지', phone, returnToLists],
  ['업무 요청 취소 시 탭·필터·상세 복귀, 내가 보낸 DM 표시, 직원별 사이드바 선택', desktop, requestCancelSidebarAndOwnMessage],
  ['320px: 남은 체크 항목이 있는 완료는 개수 확인 후 저장, 다른 창에서 문구가 바뀐 항목은 확인 후 삭제', narrow, completionAndRemovalConfirm],
  ['두 창: 누르던 확인은 바뀐 값을 승인하지 않음, 변경 알림을 놓쳐도 다시 읽은 값으로 확인', desktop, confirmAgainstOtherWindow],
  ['저장소 오류: 저장과 재조회가 연달아 실패해도 추가·수정 초안 유지, 고친 문구로 한 건만 저장', desktop, draftSurvivesStorageFailure],
  ['계정이 바뀌면 초안이 다른 직원에게 보이거나 저장되지 않고, 저장 단계가 확인하는 즉시 이전 직원의 화면을 닫음', desktop, draftStaysWithItsAuthor],
];
await runBrowserScenarios(import.meta.url, scenarios);
