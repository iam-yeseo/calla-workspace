import assert from 'node:assert/strict';
import { runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';
import { transferSalesEmployee } from './phase2-browser.mjs';
import { runSalesThread } from './phase3-browser.mjs';
import { lifecycle } from './phase4-browser.mjs';
import { reviewDayOnMobile, switchTo } from './phase5-browser.mjs';

const go = (page, hash) => page.goto(new URL(hash, target).href);
const main = page => page.getByRole('main');
const message = (page, id) => main(page).locator(`article[data-message-id="${id}"]:visible`);
const otherDepartmentMembers = {
  경영지원팀: ['박시온', '유하린', '이정민'],
  영업팀: ['서지우', '윤서진', '최민재'],
  기술영업팀: ['강이준', '김도현', '문지안'],
  렌탈팀: ['임현우', '조아영'],
  시공팀: ['권태준', '송나은'],
};

async function checkPriorityFilters(page) {
  await go(page, '#tasks?filter=all');
  const list = main(page).getByRole('region', { name: '업무 목록', exact: true });
  const rows = list.locator('a[href^="#tasks/task-"]');
  await rows.first().waitFor();
  const total = await rows.count();
  const priorities = ['낮음', '보통', '높음', '긴급'];
  const expected = new Map();
  for (const value of priorities) {
    const matching = rows.filter({ has: page.getByText(value, { exact: true }) });
    expected.set(value, await matching.count());
    assert.ok(expected.get(value) > 0, value + ' 비교 대상 업무가 있다');
  }
  for (const value of priorities) {
    await main(page).getByRole('combobox', { name: '우선순위 필터' }).selectOption({ label: value });
    const count = expected.get(value);
    await list.getByText(`업무 ${count}건`, { exact: true }).waitFor();
    await rows.filter({ hasNot: page.getByText(value, { exact: true }) }).first().waitFor({ state: 'hidden' });
    assert.equal(await rows.count(), count);
    const row = rows.first();
    const dueDate = await row.locator('time').getAttribute('datetime');
    await row.click();
    const detail = main(page).getByRole('region', { name: '업무 상세' });
    await detail.getByRole('definition').getByText(value, { exact: true }).waitFor();
    await detail.locator('time[datetime="' + dueDate + '"]').waitFor();
    await detail.getByRole('link', { name: '업무 목록으로' }).click();
  }
  await main(page).getByRole('combobox', { name: '상태 필터' }).selectOption({ label: '완료' });
  await main(page).getByRole('combobox', { name: '마감일 필터' }).selectOption({ label: '오늘 마감' });
  await list.getByText('업무 0건', { exact: true }).waitFor();
  await list.getByText('조건에 맞는 업무가 없습니다.', { exact: true }).waitFor();
  await main(page).getByRole('link', { name: '필터 초기화' }).click();
  await list.getByText(`업무 ${total}건`, { exact: true }).waitFor();
  for (const name of ['상태 필터', '우선순위 필터', '마감일 필터']) {
    assert.equal(await main(page).getByRole('combobox', { name }).inputValue(), '');
  }
}

async function checkOrganization(page, salesDepartment) {
  await go(page, '#organization');
  const chart = main(page).getByRole('list', { name: '부서 조직도' });
  const branches = chart.getByRole('listitem');
  await chart.waitFor();
  assert.equal(await branches.count(), Object.keys(otherDepartmentMembers).length);
  for (const [name, coworkers] of Object.entries(otherDepartmentMembers)) {
    const members = name === salesDepartment ? [...coworkers, '한서윤'] : coworkers;
    const branch = branches.filter({ has: page.getByRole('link', { name: name + ' 직원 목록', exact: true }) });
    await branch.getByText(`직원 ${members.length}명`, { exact: true }).waitFor();
    const links = branch.getByRole('link', { name: / 프로필 보기$/ });
    assert.equal(await links.count(), members.length);
    for (const employee of members) await branch.getByRole('link', { name: employee + ' 프로필 보기', exact: true }).waitFor();
    await branch.getByRole('link', { name: name + ' 직원 목록', exact: true }).click();
    await main(page).getByRole('heading', { name: '직원 목록', exact: true }).waitFor();
    const visible = main(page).getByRole('link', { name: / 프로필 보기$/ });
    assert.equal(await visible.count(), members.length);
    for (const employee of members) await main(page).getByRole('link', { name: employee + ' 프로필 보기', exact: true }).waitFor();
    await go(page, '#organization');
  }
  await chart.getByRole('link', { name: '한서윤 프로필 보기' }).click();
  await main(page).getByRole('definition').filter({ hasText: new RegExp('^' + salesDepartment + '$') }).waitFor();
}

async function denied(page, route) {
  await go(page, route);
  await main(page).getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
}

async function companyEvent(page) {
  await go(page, '#calendar/event-company-demo');
  await main(page).getByRole('heading', { name: '신규 콘솔 사내 시연', exact: true }).waitFor();
  return main(page).getByRole('region', { name: '일정 상세' }).innerText();
}

async function continuousDay(page) {
  // 하나의 context에서 A가 만든 실제 ID를 인사이동·모바일 로그인 뒤에도 따라간다.
  const { task, source } = await lifecycle(page);
  await checkPriorityFilters(page);
  const thread = await runSalesThread(page);

  await denied(page, source.original);
  await checkOrganization(page, '영업팀');
  await transferSalesEmployee(page);
  await switchTo(page, '이정민', '한서윤');
  await checkOrganization(page, '렌탈팀');
  await main(page).getByRole('definition').filter({ hasText: /^과장$/ }).waitFor();
  const oldThread = '#messenger/channel-sales?message=' + thread.replyId;
  await denied(page, oldThread);
  await denied(page, '#admin');
  await go(page, '#messenger/channel-rental?message=msg-rental-history');
  await message(page, 'msg-rental-history').getByText(/3번 랙의 무선 수신기/).waitFor();
  await go(page, task.path);
  const taskDetail = main(page).getByRole('region', { name: '업무 상세' });
  await taskDetail.getByText(task.id, { exact: true }).waitFor();
  await taskDetail.getByText('100%', { exact: true }).waitFor();

  // 같은 탭을 좁힌 후 로그아웃·로그인한다. 계정 포인터만 바뀌고 IndexedDB는 유지된다.
  await page.setViewportSize({ width: 390, height: 844 });
  // 모바일 상세 화면에는 계정 메뉴가 없으므로 홈으로 나온다.
  await go(page, '#home');
  const banner = page.locator('body');
  await page.getByRole('button', { name: '한서윤 계정 메뉴' }).tap();
  await page.getByRole('button', { name: '로그아웃' }).tap();
  await selectAccount(page, '한서윤');
  await main(page).getByRole('heading', { name: /한서윤/, level: 1 }).waitFor();
  await reviewDayOnMobile(page, source.id, '렌탈 장비 출고 점검', '렌탈 출고장');
  const companyDetails = await companyEvent(page);
  await page.reload();
  await main(page).getByRole('heading', { name: '신규 콘솔 사내 시연', exact: true }).waitFor();
  await go(page, '#tasks/task-sales-quote');
  // 모바일에서 바꾼 상태는 남고, 체크리스트 이전의 진행률은 이전 값으로 그대로 보인다.
  await main(page).getByText('이전 진행률 65%', { exact: true }).waitFor();
  assert.equal(await main(page).getByRole('combobox', { name: '업무 상태' }).inputValue(), '검토');
  await switchTo(page, '한서윤', '최민재');
  assert.equal(await companyEvent(page), companyDetails);
  await go(page, oldThread);
  await message(page, thread.replyId).getByText(thread.replyText, { exact: true }).waitFor();
  await go(page, '#messenger/channel-sales?message=' + thread.rootId);
  const original = message(page, thread.rootId);
  await original.getByText(thread.rootText, { exact: true }).waitFor();
  const reaction = original.getByRole('button', { name: /^👍 1명 · 좋아요 반응/ });
  assert.equal(await reaction.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

await runBrowserScenarios(import.meta.url, [
  ['A→B→C→D 연속 시연 · 같은 저장소의 업무·스레드·부서 이전·모바일 재로그인', { viewport: { width: 1440, height: 940 }, hasTouch: true }, continuousDay],
]);
