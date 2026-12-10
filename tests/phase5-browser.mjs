import assert from 'node:assert/strict';
import { devices } from 'playwright-core';
import { openAccountSwitch, openMessageMenu, runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';

const desktop = { viewport: { width: 1440, height: 940 } };
const mobile = devices['Pixel 7'];
const go = (page, hash) => page.goto(new URL(hash, target).href);
const main = page => page.getByRole('main');
const bell = page => page.getByRole('banner').getByRole('link', { name: /^알림 센터, 미확인/ });
const notificationRow = (page, preview) => main(page).getByRole('button').filter({ hasText: preview });
const message = (page, id) => page.locator(`article[data-message-id="${id}"]:visible`);
const tab = (page, name) => page.getByRole('navigation', { name: '모바일 하단 메뉴' }).getByRole('link', { name, exact: true });

async function start(page, name) {
  // 이 시각에 서울은 월요일, 브라우저에 설정한 로스앤젤레스는 일요일이다.
  await page.clock.setFixedTime(new Date('2026-12-07T00:30:00Z'));
  await page.goto(target);
  await selectAccount(page, name);
  await page.getByRole('heading', { name: new RegExp(name), level: 1 }).waitFor();
}

export async function switchTo(page, from, to) {
  await go(page, '#home');
  await openAccountSwitch(page, from);
  await selectAccount(page, to, true);
  await page.getByRole('heading', { name: new RegExp(to), level: 1 }).waitFor();
}

async function unreadCount(page) {
  const label = await bell(page).getByText(/^알림 센터, 미확인/).textContent();
  const match = label?.match(/^알림 센터, 미확인 (\d+)개$/);
  assert.ok(match, '헤더에 미확인 알림 수가 있다');
  return Number(match[1]);
}

async function expectCount(page, count) {
  await page.getByRole('banner').getByRole('link', { name: `알림 센터, 미확인 ${count}개`, exact: true }).waitFor();
}

async function openCenter(page) {
  await bell(page).click();
  await main(page).getByRole('heading', { name: '알림 센터', exact: true }).waitFor();
}

async function post(page, text, reply = false) {
  await page.getByRole('textbox', { name: reply ? '스레드 답글 작성' : '메시지 작성', exact: true }).fill(text);
  await page.getByRole('button', { name: reply ? '답글 전송' : '메시지 전송', exact: true }).click();
  const sent = page.locator('article[data-message-id]:visible').filter({ has: page.getByText(text, { exact: true }) });
  await sent.waitFor();
  const id = await sent.getAttribute('data-message-id');
  assert.ok(id);
  return id;
}

async function deny(page, hash, protectedText) {
  await go(page, hash);
  await main(page).getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
  assert.ok(!(await main(page).innerText()).includes(protectedText));
}

async function threadNotifications(page) {
  const top = '현장 스피커 출고 P5-101';
  const reply = '앰프 채널 번호 확인 P5-102';
  await start(page, '최민재');
  const before = await unreadCount(page);
  await switchTo(page, '최민재', '한서윤');
  const senderBefore = await unreadCount(page);
  await go(page, '#messenger/channel-sales');
  const rootId = await post(page, top);
  const root = message(page, rootId);
  await openMessageMenu(root);
  await root.getByRole('button', { name: '스레드 열기' }).click();
  const replyId = await post(page, reply, true);
  await expectCount(page, senderBefore);
  await switchTo(page, '한서윤', '최민재');
  await expectCount(page, before + 2);
  await openCenter(page);
  await expectCount(page, before + 2);
  const rootNotice = notificationRow(page, top);
  const replyNotice = notificationRow(page, reply);
  await rootNotice.getByText('미확인', { exact: true }).waitFor();
  await replyNotice.getByText('미확인', { exact: true }).waitFor();
  assert.match(await replyNotice.innerText(), /영업팀/);
  await replyNotice.click();
  await message(page, replyId).getByText(reply, { exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, '#messenger/channel-sales?message=' + replyId);
  await expectCount(page, before + 1);
  await openCenter(page);
  await rootNotice.getByText('미확인', { exact: true }).waitFor();
  await replyNotice.getByText('확인함', { exact: true }).waitFor();
  await replyNotice.click();
  await message(page, replyId).waitFor();
  await expectCount(page, before + 1);
  await openCenter(page);
  await rootNotice.click();
  await message(page, rootId).getByText(top, { exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, '#messenger/channel-sales?message=' + rootId);
  await openCenter(page);
  await page.reload();
  await rootNotice.getByText('확인함', { exact: true }).waitFor();
  await replyNotice.getByText('확인함', { exact: true }).waitFor();
  await expectCount(page, before);
  await switchTo(page, '최민재', '김도현');
  await openCenter(page);
  assert.equal(await notificationRow(page, top).count(), 0);
  assert.equal(await notificationRow(page, reply).count(), 0);
}

async function transferredNotifications(page) {
  const previouslyOpened = '견적 요청서 검토 P5-201';
  const unchecked = '영업 담당자 미팅 P5-202';
  const dm = '공통 마이크 케이블 확인 P5-203';
  await start(page, '서지우');
  await go(page, '#messenger/channel-sales');
  const oldId = await post(page, previouslyOpened);
  await post(page, unchecked);
  await switchTo(page, '서지우', '김도현');
  await go(page, '#messenger/dm-sales-tech');
  const dmId = await post(page, dm);
  await switchTo(page, '김도현', '한서윤');
  await openCenter(page);
  await notificationRow(page, unchecked).getByText('미확인', { exact: true }).waitFor();
  await notificationRow(page, dm).getByText('미확인', { exact: true }).waitFor();
  // 알림을 열면 배지가 한 건 줄어든다. 갱신 전 값을 기준으로 삼지 않도록 줄어든 뒤의 수를 쓴다.
  const countBeforeOpen = await unreadCount(page);
  const [oldNotificationHash] = await Promise.all([
    page.waitForEvent('framenavigated', frame => frame === page.mainFrame() && new URL(frame.url()).hash.startsWith('#notifications/')).then(frame => new URL(frame.url()).hash),
    notificationRow(page, previouslyOpened).click(),
  ]);
  assert.match(oldNotificationHash, /^#notifications\/.+/);
  await message(page, oldId).waitFor();
  const countBeforeTransfer = countBeforeOpen - 1;
  await expectCount(page, countBeforeTransfer);
  await switchTo(page, '한서윤', '이정민');
  await go(page, '#admin');
  await main(page).getByRole('button', { name: '한서윤 계정 수정' }).click();
  const editor = page.getByRole('dialog', { name: '직원 계정 수정' });
  await editor.getByRole('combobox', { name: '부서', exact: true }).selectOption({ label: '렌탈팀' });
  await editor.getByRole('button', { name: '저장', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await switchTo(page, '이정민', '한서윤');
  await expectCount(page, countBeforeTransfer - 1);
  await openCenter(page);
  await page.reload();
  await notificationRow(page, dm).getByText('미확인', { exact: true }).waitFor();
  for (const old of [previouslyOpened, unchecked]) assert.ok(!(await main(page).innerText()).includes(old));
  await deny(page, oldNotificationHash, previouslyOpened);
  await deny(page, '#messenger/channel-sales?message=' + oldId, previouslyOpened);
  await deny(page, '#calendar/event-sales-round', '영업팀 견적 리뷰');
  await go(page, '#calendar/event-rental-check');
  await main(page).getByRole('heading', { name: '렌탈 장비 출고 점검' }).waitFor();
  await openCenter(page);
  await notificationRow(page, dm).click();
  await message(page, dmId).getByText(dm, { exact: true }).waitFor();
}

async function mobileCalendar(page) {
  await start(page, '한서윤');
  await reviewDayOnMobile(page, 'msg-dm-spec', '영업팀 견적 리뷰', '미팅룸 A');
}

export async function reviewDayOnMobile(page, dmMessageId, departmentEvent, location) {
  await tab(page, '메신저').tap();
  await main(page).locator('a[href="#messenger/dm-sales-tech"]').tap();
  await message(page, dmMessageId).waitFor();
  await main(page).getByRole('link', { name: '대화 목록으로' }).tap();
  await tab(page, '업무').tap();
  await main(page).getByRole('region', { name: '업무 목록' }).locator('a[href^="#tasks/task-sales-quote"]').tap();
  await main(page).getByRole('combobox', { name: '업무 상태' }).selectOption({ label: '검토' });
  await main(page).getByText('이전 진행률 65%', { exact: true }).waitFor();
  await main(page).getByRole('button', { name: '상태 저장' }).tap();
  await main(page).getByText('업무 상태를 저장했습니다.').waitFor();
  await main(page).getByText('이전 진행률 65%', { exact: true }).waitFor();
  await main(page).getByRole('link', { name: '업무 목록으로' }).tap();
  await tab(page, '캘린더').tap();
  const selected = main(page).getByRole('region', { name: '선택한 날짜 일정' });
  const checkbox = type => main(page).getByRole('checkbox', { name: type + ' 일정' });
  const deptEvent = selected.getByRole('link').filter({ hasText: departmentEvent });
  await main(page).getByRole('heading', { name: '2026년 12월', exact: true }).waitFor();
  const day = main(page).getByRole('button', { name: '2026년 12월 7일 월요일, 일정 3개', exact: true });
  assert.equal(await day.getAttribute('aria-pressed'), 'true');
  assert.equal(await selected.getByRole('link').count(), 3);
  await checkbox('개인').tap();
  await checkbox('전사').tap();
  await selected.getByText('일정 1개', { exact: true }).waitFor();
  assert.equal(await selected.getByRole('link').count(), 1);
  await deptEvent.tap();
  await main(page).getByRole('heading', { name: departmentEvent, exact: true }).waitFor();
  await main(page).getByText(location, { exact: true }).waitFor();
  await page.reload();
  await main(page).getByRole('link', { name: '캘린더로 돌아가기' }).tap();
  await deptEvent.waitFor();
  assert.equal(await checkbox('부서').isChecked(), true);
  assert.equal(await checkbox('개인').isChecked(), false);
  assert.equal(await checkbox('전사').isChecked(), false);
  await main(page).getByRole('button', { name: '다음 달' }).tap();
  await main(page).getByRole('heading', { name: '2027년 1월', exact: true }).waitFor();
  await main(page).getByRole('button', { name: '이전 달' }).tap();
  await main(page).getByRole('heading', { name: '2026년 12월', exact: true }).waitFor();
  await main(page).getByRole('button', { name: '오늘', exact: true }).tap();
  await deptEvent.waitFor();
  await checkbox('부서').tap();
  await selected.getByText('선택한 일정 유형이 없습니다.', { exact: true }).waitFor();
  assert.equal(await selected.getByRole('link').count(), 0);
  await checkbox('개인').tap();
  await selected.getByRole('link', { name: /쇼룸 시연 사전 미팅/ }).waitFor();
  assert.equal(await selected.getByRole('link').count(), 1);
  await checkbox('개인').tap();
  await checkbox('전사').tap();
  await selected.getByRole('link', { name: /신규 콘솔 사내 시연/ }).waitFor();
  await main(page).getByRole('button', { name: /^2026년 12월 31일 목요일, 일정/ }).tap();
  const yearEnd = selected.getByRole('link', { name: /월말 송출 장비 점검/ });
  await yearEnd.waitFor();
  assert.match(await yearEnd.innerText(), /오후 8:00/);
  await main(page).getByRole('button', { name: '다음 달' }).tap();
  await main(page).getByRole('button', { name: /^2027년 1월 1일 금요일, 일정/ }).tap();
  await yearEnd.waitFor();
  assert.match(await yearEnd.innerText(), /오전 2:00/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await deny(page, '#calendar/event-tech-personal', '신호 분배 도면 확인');
}

async function notices(page) {
  const title = '전시 장비 대여 안내 P5-401';
  const body = '마이크 세트는 행사 하루 전 출고합니다.';
  const revision = '행사 전날 오후 2시까지 렌탈팀에 요청하세요.';
  await start(page, '서지우');
  await go(page, '#notices');
  await page.getByRole('banner').getByRole('link', { name: '공지 작성' }).click();
  const form = main(page).getByRole('form', { name: '공지 작성' });
  await form.getByLabel('제목', { exact: true }).fill(title);
  await form.getByRole('textbox', { name: '본문', exact: true }).fill(body);
  await form.getByLabel('중요 공지로 고정').check();
  await form.getByRole('button', { name: '게시', exact: true }).click();
  const detail = main(page).getByRole('article', { name: '공지 상세' });
  await detail.getByRole('heading', { name: title }).waitFor();
  await detail.getByText('중요 공지', { exact: true }).waitFor();
  const path = new URL(page.url()).hash;
  assert.match(path, /^#notices\/(?!new$).+/);
  await main(page).getByRole('link', { name: '공지 목록으로' }).click();
  const list = main(page).getByRole('list', { name: '공지 목록' });
  assert.ok((await list.getByRole('link').first().innerText()).includes(title));
  await go(page, '#home');
  await main(page).getByRole('link').filter({ hasText: title }).click();
  await detail.getByRole('link', { name: '공지 수정' }).click();
  const editPath = new URL(page.url()).hash;
  const edit = main(page).getByRole('form', { name: '공지 수정' });
  await edit.getByRole('textbox', { name: '본문', exact: true }).fill(revision);
  await edit.getByLabel('중요 공지로 고정').uncheck();
  await edit.getByRole('button', { name: '수정 저장' }).click();
  await detail.getByText(revision, { exact: true }).waitFor();
  assert.equal(await detail.getByText('중요 공지', { exact: true }).count(), 0);
  await page.reload();
  await detail.getByText(revision, { exact: true }).waitFor();
  await switchTo(page, '서지우', '문지안');
  await go(page, '#notices');
  await page.getByRole('banner').getByRole('link', { name: '공지 작성' }).waitFor();
  await list.getByRole('link').filter({ hasText: title }).click();
  await detail.getByText(revision, { exact: true }).waitFor();
  assert.equal(await detail.getByRole('link', { name: '공지 수정' }).count(), 0);
  await deny(page, editPath, revision);
  await switchTo(page, '문지안', '한서윤');
  await go(page, '#notices');
  await list.getByRole('link').filter({ hasText: title }).waitFor();
  assert.equal(await page.getByRole('link', { name: '공지 작성' }).count(), 0);
  await deny(page, '#notices/new', title);
  await deny(page, editPath, revision);
}

async function shortcuts(page) {
  const erp = 'https://erp.example.invalid/local-demo';
  const chat = 'https://chat.example.invalid/support';
  const requested = [];
  await page.context().route(url => url.hostname.endsWith('.invalid'), async route => {
    requested.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'Work OS local test' });
  });
  await start(page, '한서윤');
  for (const name of ['ERP', '채널톡']) {
    await page.getByRole('button', { name: name + ' 바로가기', exact: true }).click();
    await page.getByText(name + ' 주소가 설정되지 않았습니다.', { exact: true }).waitFor();
  }
  await switchTo(page, '한서윤', '이정민');
  await go(page, '#admin');
  await main(page).getByRole('button', { name: '외부 프로그램', exact: true }).click();
  async function save(name, value) {
    const form = main(page).getByRole('form', { name: name + ' 바로가기 설정' });
    await form.getByRole('textbox', { name: name + ' 주소' }).fill(value);
    await form.getByRole('button', { name: '저장', exact: true }).click();
    const label = name + ' 바로가기';
    if (value) {
      await page.getByRole('link', { name: label, exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: label, exact: true }).getAttribute('href'), value);
    } else {
      await page.getByRole('button', { name: label, exact: true }).waitFor();
    }
  }
  const erpForm = main(page).getByRole('form', { name: 'ERP 바로가기 설정' });
  await erpForm.getByRole('textbox', { name: 'ERP 주소' }).fill('http://erp.example.invalid/unsupported');
  await erpForm.getByRole('button', { name: '저장', exact: true }).click();
  await erpForm.getByRole('alert').filter({ hasText: 'HTTPS' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'ERP 바로가기', exact: true }).count(), 0);
  await save('ERP', erp);
  await save('채널톡', chat);
  await page.reload();
  await switchTo(page, '이정민', '한서윤');
  await page.setViewportSize({ width: 390, height: 844 });
  await tab(page, '더보기').click();
  for (const [name, url] of [['ERP', erp], ['채널톡', chat]]) {
    const link = main(page).getByRole('link', { name: name + ' 바로가기', exact: true });
    assert.equal(await link.getAttribute('href'), url);
    assert.equal(await link.getAttribute('target'), '_blank');
    const [external] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await external.waitForLoadState('domcontentloaded');
    assert.equal(external.url(), url);
    assert.equal(await external.locator('body').innerText(), 'Work OS local test');
    await external.close();
  }
  assert.deepEqual(requested, [erp, chat]);
  assert.equal(await main(page).getByRole('link', { name: '관리자' }).count(), 0);
  await page.setViewportSize(desktop.viewport);
  await switchTo(page, '한서윤', '이정민');
  await go(page, '#admin');
  await main(page).getByRole('button', { name: '외부 프로그램', exact: true }).click();
  await save('ERP', '');
  const chatLink = page.getByRole('link', { name: '채널톡 바로가기', exact: true });
  assert.equal(await chatLink.getAttribute('href'), chat);
  const openReset = main(page).getByRole('button', { name: /데모 초기화/ });
  const reset = page.getByRole('dialog', { name: '데모 초기화' });
  await openReset.click();
  await reset.getByRole('button', { name: '취소', exact: true }).click();
  await reset.waitFor({ state: 'hidden' });
  assert.equal(await chatLink.getAttribute('href'), chat);
  await openReset.click();
  await reset.getByRole('button', { name: '초기화하기' }).click();
  await selectAccount(page, '한서윤');
  await page.getByRole('heading', { level: 1, name: /한서윤/ }).waitFor();
  for (const name of ['ERP', '채널톡']) await page.getByRole('button', { name: name + ' 바로가기', exact: true }).waitFor();
}

// 시각 표시는 기본이 오전/오후이고, 직원이 내 프로필에서 24시간을 고르면 그 직원의 화면에만 적용된다.
async function timeFormat(page) {
  await start(page, '한서윤');
  const schedule = main(page).getByRole('region', { name: '오늘 일정' });
  await schedule.getByText('오전 9:30 – 10:00', { exact: true }).waitFor();
  await schedule.getByText('오후 3:00 – 4:00', { exact: true }).waitFor();
  await page.getByRole('complementary').getByRole('button', { name: '한서윤 계정 메뉴' }).click();
  await page.getByRole('button', { name: '내 프로필' }).click();
  const profile = page.getByRole('dialog', { name: '내 프로필' });
  const group = profile.getByRole('group', { name: '시각 표시' });
  assert.equal(await group.getByRole('radio', { name: /오전\/오후/ }).isChecked(), true, '기본은 오전/오후');
  await group.getByRole('radio', { name: /24시간/ }).check();
  await profile.getByRole('button', { name: '변경 사항 저장' }).click();
  await profile.waitFor({ state: 'hidden' });
  await schedule.getByText('09:30 – 10:00', { exact: true }).waitFor();
  await schedule.getByText('15:00 – 16:00', { exact: true }).waitFor();
  await go(page, '#calendar/event-company-demo');
  await main(page).getByText(/15:00/).first().waitFor();
  assert.equal(await main(page).getByText(/오후 3:00/).count(), 0);
  await page.reload();
  await go(page, '#home');
  await schedule.getByText('09:30 – 10:00', { exact: true }).waitFor();
  await switchTo(page, '한서윤', '김도현');
  await go(page, '#calendar/event-company-demo');
  await main(page).getByText(/오후 3:00/).first().waitFor();
}

const scenarios = [
  ['원문·스레드별 알림, 미확인 개수와 계정 분리, 확인함 유지', desktop, threadNotifications],
  ['시나리오 C · 부서 이동 후 이전 알림과 일정 차단, DM 수신 유지', desktop, transferredNotifications],
  ['시나리오 D · 모바일 메시지 확인, 업무 변경, 부서 달력과 서울 날짜 필터', mobile, mobileCalendar],
  ['전사 공지 작성·고정·편집, 다른 게시자와 일반 직원의 직접 편집 차단', desktop, notices],
  ['ERP·채널톡 미설정 안내, 관리자 설정, 사용자 모바일 링크 및 설정 해제', desktop, shortcuts],
  ['시각 표시 기본 오전/오후, 내 프로필의 24시간 선택·새로고침 유지·다른 직원 분리', desktop, timeFormat],
];
await runBrowserScenarios(import.meta.url, scenarios);
