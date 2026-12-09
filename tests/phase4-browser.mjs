import assert from 'node:assert/strict';
import { devices } from 'playwright-core';
import { runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';

const dm = '#messenger/dm-sales-tech';
const today = '2026-12-07';
const go = (page, hash) => page.goto(new URL(hash, target).href);
const rows = (page, text) => page.locator('article[data-message-id]:visible').filter({ hasText: text });
const taskList = page => page.getByRole('region', { name: '업무 목록', exact: true });

async function start(page, name) {
  await page.clock.setFixedTime(new Date(today + 'T00:30:00Z'));
  await page.goto(target);
  await selectAccount(page, name);
  await page.getByRole('heading', { name: new RegExp(name), level: 1 }).waitFor();
}

async function switchTo(page, from, to) {
  await go(page, '#home');
  const banner = page.locator('body');
  await banner.getByRole('button', { name: `${from} 계정 메뉴` }).click();
  await page.getByRole('button', { name: '계정 전환' }).click();
  await selectAccount(page, to, true);
  await page.getByRole('heading', { name: new RegExp(to), level: 1 }).waitFor();
}

async function deny(page, hash, protectedText) {
  await go(page, hash);
  await page.getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
  assert.ok(!(await page.getByRole('main').innerText()).includes(protectedText));
}

async function requestFromDm(page, message, attachment) {
  await go(page, dm);
  const composer = page.getByRole('form', { name: '메시지 작성 도구' });
  await composer.getByRole('textbox', { name: '메시지 작성', exact: true }).fill(message);
  if (attachment) {
    await composer.getByLabel('첨부파일 선택').setInputFiles({
      name: attachment, mimeType: 'text/plain', buffer: Buffer.from('비공개 원본 대화의 첨부'),
    });
  }
  await composer.getByRole('button', { name: '메시지 전송' }).click();
  const sent = rows(page, message);
  await sent.waitFor();
  const id = await sent.getAttribute('data-message-id');
  if (attachment) await sent.getByText(attachment, { exact: true }).waitFor();
  await sent.getByRole('button', { name: '메시지 메뉴' }).click();
  await sent.getByRole('button', { name: '업무 생성' }).click();
  await page.getByRole('heading', { name: '업무 요청 작성' }).waitFor();
  assert.equal(await page.getByLabel('업무 제목', { exact: true }).inputValue(), '');
  assert.equal(await page.getByLabel('공유할 내용', { exact: true }).inputValue(), '');
  const original = await page.getByRole('link', { name: '원본 메시지 열기' }).getAttribute('href');
  assert.ok(original.includes(id));
  return { id, original, handoff: new URL(page.url()).hash };
}

async function submitTask(page, { title, body, department, assignee, priority = '높음', dueDate = today, checklist = [] }) {
  await page.getByLabel('업무 제목', { exact: true }).fill(title);
  await page.getByLabel('공유할 내용', { exact: true }).fill(body);
  await page.getByRole('combobox', { name: '담당 부서', exact: true }).selectOption({ label: department });
  await page.getByRole('combobox', { name: '담당자', exact: true }).selectOption(assignee);
  await page.getByLabel('마감일', { exact: true }).fill(dueDate);
  await page.getByRole('combobox', { name: '우선순위', exact: true }).selectOption({ label: priority });
  for (const item of checklist) {
    await page.getByRole('textbox', { name: '추가할 체크 항목' }).fill(item);
    await page.getByRole('button', { name: '항목 추가' }).click();
    await page.getByRole('button', { name: `‘${item}’ 항목 빼기` }).waitFor();
  }
  await page.getByRole('button', { name: '업무 요청 보내기' }).click();
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
  const hash = new URL(page.url()).hash;
  assert.match(hash, /^#tasks\/(?!new\b)[^?]+\?filter=requested/);
  const path = hash.split('?')[0];
  const id = decodeURIComponent(path.slice('#tasks/'.length));
  assert.ok(id);
  return { id, path };
}

export async function lifecycle(page) {
  await start(page, '한서윤');
  const source = await requestFromDm(page, '별관 공연장 무선 레벨 검토 A-401');
  const title = '별관 랙 송신 레벨 확인 A-402';
  const body = '현장 담당자에게 전달할 테스트 전압과 레벨을 기록해 주세요.';
  const checklist = ['수량 확인', '주파수 설정', '현장 테스트'];
  const task = await submitTask(page, { title, body, department: '기술영업팀', assignee: 'emp-tech', checklist });
  const main = page.getByRole('main');
  const panel = main.getByRole('region', { name: '업무 상세' });
  const row = taskList(page).getByRole('link').filter({ hasText: title });
  const box = name => panel.getByRole('checkbox', { name, exact: true });
  await panel.getByText(body, { exact: true }).waitFor();
  await panel.getByText(task.id, { exact: true }).waitFor();
  assert.equal(await taskList(page).isVisible(), true);
  // 요청자는 체크리스트와 진행률을 읽기만 한다.
  await panel.getByText('3개 중 0개 완료 · 0%', { exact: true }).waitFor();
  for (const item of checklist) await panel.getByText(item, { exact: true }).waitFor();
  assert.equal(await panel.getByRole('checkbox').count(), 0);
  assert.equal(await panel.getByRole('textbox', { name: '추가할 체크 항목' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: '상태 저장' }).count(), 0);
  await main.getByRole('link', { name: '원본 메시지 열기' }).click();
  const origin = page.locator(`article[data-message-id="${source.id}"]:visible`);
  await origin.getByRole('button', { name: new RegExp(title) }).click();
  await main.getByRole('heading', { name: title }).waitFor();
  assert.equal(new URL(page.url()).hash.split('?')[0], task.path);
  await switchTo(page, '한서윤', '김도현');
  const bell = page.getByRole('banner').getByRole('link', { name: /^알림 센터, 미확인/ });
  await bell.click();
  const notification = main.getByRole('button', { name: new RegExp(title) });
  await notification.getByText('미확인', { exact: true }).waitFor();
  assert.match(await notification.innerText(), /업무 요청/);
  await notification.click();
  await panel.getByText(task.id, { exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash.split('?')[0], task.path);
  await bell.click();
  await notification.getByText('확인함', { exact: true }).waitFor();
  await page.getByRole('navigation', { name: '메인 메뉴' }).getByRole('link', { name: '업무', exact: true }).click();
  await row.click();
  const state = page.getByRole('combobox', { name: '업무 상태', exact: true });
  assert.equal(await state.inputValue(), '대기');
  assert.equal(await page.getByRole('spinbutton').count(), 0, '진행률을 직접 입력하는 칸은 없다');
  // 담당자가 3개 중 2개를 체크하면 목록과 상세가 함께 67%가 된다.
  await box('수량 확인').check();
  await box('주파수 설정').check();
  await panel.getByText('3개 중 2개 완료 · 67%', { exact: true }).waitFor();
  await row.getByText('67%', { exact: true }).waitFor();
  assert.equal(await state.inputValue(), '대기', '체크만으로 상태가 바뀌지 않는다');
  await page.reload();
  await panel.getByText('3개 중 2개 완료 · 67%', { exact: true }).waitFor();
  assert.equal(await box('수량 확인').isChecked(), true);
  assert.equal(await box('현장 테스트').isChecked(), false);
  await switchTo(page, '김도현', '한서윤');
  await go(page, '#tasks?filter=requested');
  await row.getByText('67%', { exact: true }).waitFor();
  await row.click();
  await panel.getByText('3개 중 2개 완료 · 67%', { exact: true }).waitFor();
  assert.equal(await panel.getByRole('checkbox').count(), 0);
  await switchTo(page, '한서윤', '김도현');
  await go(page, task.path);
  await box('주파수 설정').uncheck();
  await panel.getByText('3개 중 1개 완료 · 33%', { exact: true }).waitFor();
  await row.getByText('33%', { exact: true }).waitFor();
  // 담당자는 항목을 추가·수정·삭제할 수 있다.
  await panel.getByRole('textbox', { name: '추가할 체크 항목' }).fill('예비 배터리');
  await panel.getByRole('button', { name: '추가', exact: true }).click();
  await panel.getByText('4개 중 1개 완료 · 25%', { exact: true }).waitFor();
  await panel.getByRole('button', { name: '‘예비 배터리’ 수정' }).click();
  await panel.getByRole('textbox', { name: '체크 항목 내용' }).fill('예비 배터리 확인');
  await panel.getByRole('button', { name: '저장', exact: true }).click();
  await box('예비 배터리 확인').waitFor();
  await panel.getByRole('button', { name: '‘예비 배터리 확인’ 삭제' }).click();
  await panel.getByText('3개 중 1개 완료 · 33%', { exact: true }).waitFor();
  await state.selectOption({ label: '진행 중' });
  await page.getByRole('button', { name: '상태 저장' }).click();
  await page.getByText('업무 상태를 저장했습니다.', { exact: true }).waitFor();
  await panel.getByText('3개 중 1개 완료 · 33%', { exact: true }).waitFor();
  await page.reload();
  await state.waitFor();
  assert.equal(await state.inputValue(), '진행 중');
  await box('주파수 설정').check();
  await box('현장 테스트').check();
  await panel.getByText('3개 중 3개 완료 · 100%', { exact: true }).waitFor();
  assert.equal(await state.inputValue(), '진행 중', '100%가 되어도 완료는 담당자가 직접 고른다');
  await state.selectOption({ label: '완료' });
  await page.getByRole('button', { name: '상태 저장' }).click();
  await page.getByText('업무 상태를 저장했습니다.', { exact: true }).waitFor();
  await switchTo(page, '김도현', '한서윤');
  await go(page, '#tasks');
  await main.getByRole('link', { name: /^내가 요청한 업무 \d+건$/ }).click();
  await main.getByRole('combobox', { name: '상태 필터' }).selectOption({ label: '완료' });
  await main.getByRole('combobox', { name: '우선순위 필터' }).selectOption({ label: '높음' });
  await main.getByRole('combobox', { name: '마감일 필터' }).selectOption({ label: '날짜 지정' });
  await main.getByLabel('마감 날짜').fill('2026-12-08');
  await taskList(page).getByRole('link').filter({ hasText: title }).waitFor({ state: 'hidden' });
  await main.getByLabel('마감 날짜').fill(today);
  const completed = taskList(page).getByRole('link').filter({ hasText: title });
  await completed.waitFor();
  assert.match(await completed.innerText(), /완료/);
  await completed.click();
  await main.getByText(task.id, { exact: true }).waitFor();
  await panel.getByText('3개 중 3개 완료 · 100%', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '상태 저장' }).count(), 0);
  await panel.getByRole('link', { name: '업무 목록으로' }).click();
  const filteredList = new URL(page.url()).hash;
  await page.getByRole('link', { name: '업무 요청', exact: true }).click();
  await main.getByRole('heading', { name: '업무 요청 작성' }).waitFor();
  assert.equal(await main.getByRole('link', { name: '원본 메시지 열기' }).count(), 0);
  assert.equal(await main.getByRole('combobox', { name: '담당자', exact: true }).isDisabled(), true);
  await main.getByRole('link', { name: '취소', exact: true }).click();
  await completed.waitFor();
  assert.equal(new URL(page.url()).hash, filteredList);
  return { task, source };
}

async function separatedAccess(page) {
  await start(page, '한서윤');
  const secret = '협력사 한정 할인 협의 P4-701';
  const file = '제한된-협력조건.txt';
  const title = '반출 장비 수량 확인 P4-702';
  const body = '보관 중인 무선 수신기 수량만 회신해 주세요.';
  const source = await requestFromDm(page, secret, file);
  const task = await submitTask(page, { title, body, department: '렌탈팀', assignee: 'emp-rental-member' });
  const main = page.getByRole('main');
  await switchTo(page, '한서윤', '조아영');
  await go(page, task.path);
  await main.getByRole('heading', { name: title }).waitFor();
  await main.getByText(body, { exact: true }).waitFor();
  assert.equal(await main.getByRole('link', { name: '원본 메시지 열기' }).count(), 0);
  for (const value of [secret, file, source.id, 'dm-sales-tech']) {
    assert.ok(!(await main.innerHTML()).includes(value), `업무 화면에서 비공개 정보 제외: ${value}`);
  }
  await deny(page, source.original, secret);
  await deny(page, source.handoff, file);
  await go(page, '#messenger?search=1');
  await page.getByLabel('메시지 검색어').fill('P4-701');
  await page.getByText('일치하는 메시지가 없습니다.', { exact: true }).waitFor();
  await switchTo(page, '조아영', '김도현');
  await go(page, source.original);
  const row = page.locator(`article[data-message-id="${source.id}"]:visible`);
  await row.getByText(secret, { exact: true }).waitFor();
  await row.getByText(file, { exact: true }).waitFor();
  assert.ok(!(await row.innerText()).includes(title));
  await deny(page, task.path, title);
  await switchTo(page, '김도현', '한서윤');
  await go(page, source.original);
  await row.getByRole('button', { name: '메시지 메뉴' }).click();
  await row.getByRole('button', { name: '삭제', exact: true }).click();
  await page.getByRole('dialog', { name: '메시지 삭제' }).getByRole('button', { name: '삭제', exact: true }).click();
  await page.getByRole('dialog', { name: '메시지 삭제' }).waitFor({ state: 'hidden' });
  await go(page, task.path);
  await main.getByRole('heading', { name: title }).waitFor();
  assert.equal(await main.getByRole('link', { name: '원본 메시지 열기' }).count(), 0);
  await main.getByText(task.id, { exact: true }).waitFor();
}

async function mobileProfileRequest(page) {
  await start(page, '한서윤');
  const main = page.getByRole('main');
  await page.getByRole('navigation', { name: '모바일 하단 메뉴' }).getByRole('link', { name: '더보기' }).tap();
  await main.getByRole('link', { name: '직원 목록' }).tap();
  await main.getByLabel('직원 검색').fill('김도현');
  await main.getByRole('link', { name: '김도현 프로필 보기' }).tap();
  await main.getByRole('link', { name: '업무 요청하기' }).tap();
  const dept = page.getByRole('combobox', { name: '담당 부서', exact: true });
  const assignee = page.getByRole('combobox', { name: '담당자', exact: true });
  assert.equal(await dept.inputValue(), 'tech');
  assert.equal(await assignee.inputValue(), 'emp-tech');
  assert.equal(await page.getByRole('combobox', { name: '우선순위', exact: true }).inputValue(), '보통');
  await main.getByRole('button', { name: '업무 요청 보내기' }).tap();
  assert.equal(await main.getByRole('textbox', { name: '업무 제목' }).evaluate(input => input.validity.valueMissing), true);
  assert.equal(await main.getByRole('heading', { name: '업무 요청 작성' }).isVisible(), true);
  await dept.selectOption('rental');
  assert.notEqual(await assignee.inputValue(), 'emp-tech');
  const title = '모바일 현장 케이블 점검 P4-801';
  await submitTask(page, { title, body: '', department: '기술영업팀', assignee: 'emp-tech', dueDate: '2026-12-06' });
  await main.getByRole('region', { name: '업무 상세' }).getByText('지연', { exact: true }).waitFor();
  assert.equal(await taskList(page).isVisible(), false);
  await main.getByRole('link', { name: '업무 목록으로' }).tap();
  await taskList(page).getByRole('link').filter({ hasText: title }).waitFor();
  await switchTo(page, '한서윤', '김도현');
  await go(page, '#tasks');
  await taskList(page).getByRole('link').filter({ hasText: title }).tap();
  const state = main.getByRole('combobox', { name: '업무 상태', exact: true });
  await state.selectOption({ label: '검토' });
  await main.getByRole('button', { name: '상태 저장' }).tap();
  await main.getByText('업무 상태를 저장했습니다.', { exact: true }).waitFor();
  // 체크 항목 없이 요청한 업무도 담당자가 항목을 넣으면 그때부터 계산한다.
  await main.getByText('체크 항목 없음 · 0%', { exact: true }).waitFor();
  await main.getByRole('textbox', { name: '추가할 체크 항목' }).fill('케이블 길이 확인');
  await main.getByRole('button', { name: '추가', exact: true }).tap();
  await main.getByRole('checkbox', { name: '케이블 길이 확인', exact: true }).check();
  await main.getByText('1개 중 1개 완료 · 100%', { exact: true }).waitFor();
  assert.equal(await state.inputValue(), '검토');
  // 모바일 에뮬레이션은 넘친 만큼 innerWidth도 늘어나므로 기기 폭과 직접 비교한다.
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
  const edge = await main.getByRole('button', { name: '‘케이블 길이 확인’ 삭제' }).boundingBox();
  assert.ok(edge.x + edge.width <= page.viewportSize().width, '체크 항목 삭제 버튼이 화면 안에 표시');
}

async function journals(page) {
  await start(page, '한서윤');
  const main = page.getByRole('main');
  const tabs = page.getByRole('navigation', { name: '모바일 하단 메뉴' });
  await tabs.getByRole('link', { name: '업무', exact: true }).tap();
  await main.getByRole('link', { name: '업무일지', exact: true }).tap();
  await main.getByRole('link', { name: '일지 작성' }).tap();
  const form = main.getByRole('form', { name: '업무일지 작성' });
  await form.getByLabel('작성일').fill(today);
  const detailArticle = main.getByRole('article', { name:'업무일지 상세' });
  const initialWork = '신규 무선 시스템 시연 P4-901';
  const updatedWork = '신규 무선 시스템 검수 완료 P4-902';
  await form.getByLabel('오늘 진행한 업무').fill(initialWork);
  await form.getByLabel('특이사항').fill('예비 배터리 교체');
  await form.getByLabel('다음 업무 계획').fill('방송실 재점검');
  await form.getByRole('button', { name: '저장', exact: true }).tap();
  await detailArticle.getByText(initialWork, { exact: true }).waitFor();
  const detail = new URL(page.url()).hash;
  assert.match(detail, /^#tasks\/journal\?log=/);
  await main.getByRole('link', { name: '일지 수정' }).tap();
  const editUrl = new URL(page.url()).hash;
  const edit = main.getByRole('form', { name: '업무일지 수정' });
  await edit.getByLabel('오늘 진행한 업무').fill(updatedWork);
  await edit.getByRole('button', { name: '저장', exact: true }).tap();
  await detailArticle.getByText(updatedWork, { exact: true }).waitFor();
  await page.reload();
  await detailArticle.getByText(updatedWork, { exact: true }).waitFor();
  await main.getByText('예비 배터리 교체', { exact: true }).waitFor();
  await main.getByRole('link', { name: '일지 목록으로' }).tap();
  const previous = main.locator('a[href*="log-sales-yesterday"]');
  await previous.tap();
  await main.getByRole('link', { name: '일지 수정' }).waitFor();
  assert.equal(await detailArticle.getByText(updatedWork, { exact: true }).count(), 0);
  await switchTo(page, '한서윤', '이정민');
  await go(page, '#tasks/journal');
  assert.ok(!(await main.innerText()).includes(updatedWork));
  await deny(page, detail, updatedWork);
  await deny(page, editUrl, updatedWork);
  await switchTo(page, '이정민', '한서윤');
  await go(page, detail);
  await detailArticle.getByText(updatedWork, { exact: true }).waitFor();
}

const desktop = { viewport: { width: 1440, height: 900 } };
const scenarios = [
  ['시나리오 A · DM에서 요청, 담당자 알림·진행·완료, 요청자의 필터와 결과 확인', desktop, lifecycle],
  ['3자 권한 · DM·첨부·검색과 업무 양방향 접근 분리, 출처 삭제 후 업무 보존', desktop, separatedAccess],
  ['모바일 프로필에서 업무 요청, 배정과 지연 표시, 담당자의 상태 변경', devices['Pixel 7'], mobileProfileRequest],
  ['모바일 일지 작성·수정·이전 조회와 관리자 직접 조회·편집 차단', devices['Pixel 7'], journals],
];
await runBrowserScenarios(import.meta.url, scenarios);
