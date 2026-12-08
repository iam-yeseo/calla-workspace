import assert from 'node:assert/strict';
import { devices } from 'playwright-core';
import { runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';

const historicalSales = '견적서의 장비 구성과 납기 안내를 같은 버전으로 맞췄습니다.';
const historicalRental = '3번 랙의 무선 수신기 네 대를 점검하고 안테나 케이블까지 묶어 두었습니다.';
const privateMessage = '스튜디오 B 신호 분배 구성을 확인해 주실 수 있나요?';
const taskTitle = '스튜디오 B 음향 패키지 견적 정리';
const oldChannel = '#messenger/channel-sales?message=msg-sales-history';
const newChannel = '#messenger/channel-rental?message=msg-rental-history';
const salesDm = '#messenger/dm-sales-tech?message=msg-dm-spec';
const retainedTask = '#tasks/task-sales-quote';

async function go(page, hash) {
  await page.goto(new URL(hash, target).href);
}

async function switchTo(page, from, to) {
  const header = page.locator('body');
  await header.getByRole('button', { name: `${from} 계정 메뉴` }).click();
  await page.getByRole('button', { name: '계정 전환' }).click();
  await selectAccount(page, to, true);
  await page.getByRole('heading', { name: new RegExp(to), level: 1 }).waitFor();
}

async function denied(page, hash, privateText) {
  await go(page, hash);
  await page.getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
  if (privateText) assert.equal(await page.getByText(privateText, { exact: true }).count(), 0);
}

async function expectMessage(page, id, body) {
  await page.locator(`article[data-message-id="${id}"]:visible`).getByText(body, { exact: true }).waitFor();
}

export async function transferSalesEmployee(page) {
  const main = page.getByRole('main');
  const nav = page.getByRole('navigation', { name: '메인 메뉴' });
  await nav.getByRole('link', { name: '관리자' }).click();
  await main.getByRole('button', { name: '한서윤 계정 수정' }).click();
  const editor = page.getByRole('dialog', { name: '직원 계정 수정' });
  await editor.getByRole('combobox', { name: '부서', exact: true }).selectOption({ label: '렌탈팀' });
  await editor.getByRole('combobox', { name: '직급', exact: true }).selectOption({ label: '과장' });
  await editor.getByRole('button', { name: '저장', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await main.getByRole('row', { name: /한서윤.*렌탈팀.*과장/ }).waitFor();
}

async function transfer(page) {
  await page.goto(target);
  await selectAccount(page, '한서윤');
  const main = page.getByRole('main');
  // 홈은 내 담당 5건 중 완료 1건을 뺀 미완료 4건을 센다.
  await main.getByRole('link', { name: '내 미완료 업무 4건' }).waitFor();
  await main.getByRole('link', { name: '오늘 마감 1건' }).waitFor();
  await main.getByRole('link', { name: '기한 지남 1건' }).waitFor();
  await main.getByRole('link', { name: '읽지 않은 메시지 4개' }).waitFor();
  await page.getByRole('navigation', { name: '메인 메뉴' }).getByRole('link', { name: '메신저', exact: true, description: '읽지 않은 메시지 4개' }).waitFor();
  await go(page, oldChannel);
  await expectMessage(page, 'msg-sales-history', historicalSales);
  await denied(page, newChannel, historicalRental);
  await go(page, retainedTask);
  await main.getByRole('heading', { name: taskTitle }).waitFor();
  await main.getByText('task-sales-quote', { exact: true }).waitFor();
  await switchTo(page, '한서윤', '이정민');
  await denied(page, salesDm, privateMessage);
  const nav = page.getByRole('navigation', { name: '메인 메뉴' });
  await transferSalesEmployee(page);
  await switchTo(page, '이정민', '한서윤');
  await main.getByRole('link', { name: '읽지 않은 메시지 5개' }).waitFor();
  assert.equal(await nav.getByRole('link', { name: '관리자' }).count(), 0);
  await denied(page, '#admin');
  await denied(page, oldChannel, historicalSales);
  await go(page, '#messenger');
  assert.equal(await main.locator('a[href="#messenger/channel-sales"]').count(), 0);
  await main.locator('a[href="#messenger/channel-rental"]').click();
  await expectMessage(page, 'msg-rental-history', historicalRental);
  await main.locator('a[href="#messenger/channel-rental"] [aria-label="읽지 않은 메시지 3개"]').waitFor({state:'hidden'});
  await go(page, newChannel);
  await page.reload();
  await expectMessage(page, 'msg-rental-history', historicalRental);
  await go(page, '#home');
  // 렌탈팀의 실제로 표시된 메시지가 읽히면 전입 직후의 5개에서 줄어든다.
  await main.getByRole('link', { name: /^읽지 않은 메시지 [0-4]개$/ }).waitFor();
  await denied(page, oldChannel, historicalSales);
  await nav.getByRole('link', { name: '조직' }).click();
  await main.getByRole('link', { name: '렌탈팀 직원 목록' }).click();
  await main.getByRole('link', { name: '한서윤 프로필 보기' }).click();
  await main.getByRole('heading', { name: '한서윤', exact: true }).waitFor();
  await main.getByRole('definition').filter({ hasText: /^렌탈팀$/ }).waitFor();
  await main.getByRole('definition').filter({ hasText: /^과장$/ }).waitFor();
  await main.getByRole('link', { name: '관련 업무 보기' }).click();
  await main.getByRole('region', { name:'업무 목록', exact:true }).locator('a[href^="#tasks/task-sales-quote"]').click();
  await main.getByText('task-sales-quote', { exact: true }).waitFor();
  await main.getByRole('definition').filter({ hasText: /^영업팀$/ }).waitFor();
  assert.equal(await main.getByRole('link', { name: /원본 메시지/ }).count(), 0);
  await go(page, salesDm);
  await expectMessage(page, 'msg-dm-spec', privateMessage);
}

async function saveDialog(page, name, fill) {
  const editor = page.getByRole('dialog', { name, exact: true });
  await fill(editor);
  await editor.getByRole('button', { name: '저장', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
}

async function administration(page) {
  await page.goto(target);
  await selectAccount(page, '이정민');
  await go(page, '#admin');
  const main = page.getByRole('main');
  const tabs = main.getByRole('group', { name: '관리 메뉴' });
  await tabs.getByRole('button', { name: '부서', exact: true }).click();
  await main.getByRole('button', { name: '부서 추가' }).click();
  await saveDialog(page, '부서 추가', editor => editor.getByLabel('이름').fill('테스트 장비팀'));
  await main.getByRole('button', { name: '테스트 장비팀 이름 수정' }).click();
  await saveDialog(page, '부서 이름 수정', editor => editor.getByLabel('이름').fill('시연 장비팀'));
  await tabs.getByRole('button', { name: '직급·직책' }).click();
  await main.getByRole('button', { name: '직책 추가' }).click();
  await saveDialog(page, '직책 추가', editor => editor.getByLabel('이름').fill('장비 조정 담당'));
  await tabs.getByRole('button', { name: '직원 계정' }).click();
  await main.getByRole('button', { name: '직원 추가' }).click();
  await saveDialog(page, '직원 추가', async editor => {
    await editor.getByLabel('이름', { exact: true }).fill('시연직원');
    await editor.getByLabel('사내 내선').fill('8912');
    await editor.getByRole('combobox', { name: '부서', exact: true }).selectOption({ label: '시연 장비팀' });
    await editor.getByRole('combobox', { name: '직책', exact: true }).selectOption({ label: '장비 조정 담당' });
  });
  await main.getByRole('button', { name: '시연직원 계정 수정' }).click();
  await saveDialog(page, '직원 계정 수정', editor => editor.getByLabel('계정 상태').selectOption('inactive'));
  await main.getByRole('row', { name: /시연직원.*비활성/ }).waitFor();
  await tabs.getByRole('button', { name: '접근 권한' }).click();
  await main.getByLabel('설정할 역할').selectOption({ label: '부서 책임자' });
  await main.getByLabel('직원 계정 관리 허용').check();
  await main.getByLabel('직원 계정 관리 적용 범위').selectOption('departments');
  await main.getByLabel('직원 계정 관리 · 영업팀', { exact: true }).check();
  await main.getByRole('button', { name: '권한 저장' }).click();
  await main.getByText('역할의 접근 권한을 저장했습니다.').waitFor();
  await switchTo(page, '이정민', '서지우');
  await go(page, '#admin');
  await main.getByRole('button', { name: '한서윤 계정 수정' }).waitFor();
  assert.equal(await main.getByRole('button', { name: '김도현 계정 수정' }).count(), 0);
  assert.equal(await tabs.getByRole('button', { name: '접근 권한' }).count(), 0);
  const header = page.locator('body');
  await page.getByRole('button', { name: '서지우 계정 메뉴' }).click();
  await page.getByRole('button', { name: '로그아웃' }).click();
  const login = page.getByRole('form', { name: '데모 계정 선택' });
  await login.getByLabel('직원 이름 검색').fill('시연직원');
  await login.getByText('조건에 맞는 직원이 없습니다.').waitFor();
}

async function mobileOrganization(page) {
  await page.goto(target);
  await selectAccount(page, '한서윤');
  const main = page.getByRole('main');
  const nav = page.getByRole('navigation', { name: '모바일 하단 메뉴' });
  const myTasks = main.getByRole('region', { name: '내 업무', exact: true });
  assert.equal(await myTasks.locator('a[href^="#tasks/task-"]').count(), 4);
  await main.getByRole('link', { name: '내 미완료 업무 4건' }).tap();
  await main.getByRole('heading', { name: '업무', exact: true }).waitFor();
  const taskList = main.getByRole('region', { name:'업무 목록', exact:true });
  assert.equal(await main.getByRole('combobox', { name: '상태 필터' }).inputValue(), 'open');
  assert.equal(await taskList.locator('a[href^="#tasks/task-"]').count(), 4);
  assert.equal(await taskList.locator('a[href^="#tasks/task-"]').getByText('완료', { exact: true }).count(), 0);
  // 업무 화면의 '내게 배정된 업무' 전체는 완료를 포함해 5건이다.
  await main.getByRole('combobox', { name: '상태 필터' }).selectOption('');
  await taskList.getByRole('link', { name: '내게 배정된 업무 5건' }).waitFor();
  assert.equal(await taskList.locator('a[href^="#tasks/task-"]').count(), 5);
  await nav.getByRole('link', { name: '홈', exact: true }).tap();
  await myTasks.getByRole('link', { name: /내가 요청/ }).tap();
  await myTasks.locator('a[href^="#tasks/task-"][href*="filter=requested"]').first().waitFor();
  assert.equal(await myTasks.locator('a[href^="#tasks/task-"]').count(), 2);
  assert.equal(await myTasks.getByText('김도현').count() > 0, true);
  await nav.getByRole('link', { name: '더보기' }).tap();
  await main.getByRole('link', { name: '직원 목록' }).tap();
  await main.getByLabel('직원 검색').fill('김도현');
  await main.getByLabel('부서 필터').selectOption({ label: '기술영업팀' });
  await main.getByRole('link', { name: '김도현 프로필 보기' }).tap();
  await main.getByRole('link', { name: '1:1 대화 보기' }).tap();
  await main.locator('a[href="#messenger/dm-sales-tech"]').tap();
  await expectMessage(page, 'msg-dm-spec', privateMessage);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // 대화 화면에는 하단 탭 대신 뒤로 가기가 있다.
  assert.equal(await nav.isVisible(), false);
  await main.getByRole('link', { name: '대화 목록으로' }).tap();
  await nav.getByRole('link', { name: '홈', exact: true }).tap();
  await main.getByRole('heading', { name: '오늘 일정' }).waitFor();
  const event = main.locator('a[href^="#calendar/"]').first();
  const destination = await event.getAttribute('href');
  await event.tap();
  assert.equal(new URL(page.url()).hash, destination);
  await main.getByRole('region', { name: '일정 상세' }).getByText(/^(개인|부서|전사) 일정$/).waitFor();
  await main.getByRole('link', { name: '홈으로 돌아가기' }).first().tap();
  await main.getByRole('heading', { name: '오늘 일정' }).waitFor();
}

const scenarios = [
  ['영업→렌탈 인사이동, 계정 전환, 이전 주소 차단·과거 이력·기존 업무 보존', { viewport: { width: 1440, height: 900 } }, transfer],
  ['관리자 부서·직책·계정·역할 권한 편집 및 부서 한정 관리', { viewport: { width: 1280, height: 850 } }, administration],
  ['모바일 업무 지표·직원 검색·DM·홈 일정 이동', devices['Pixel 7'], mobileOrganization],
];
await runBrowserScenarios(import.meta.url, scenarios);
