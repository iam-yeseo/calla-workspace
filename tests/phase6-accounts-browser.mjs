import assert from 'node:assert/strict';
import { exerciseBrowser, launchBrowser, selectAccount, target } from './browser-helpers.mjs';

function active(locator) {
  return locator.evaluate(el => el === document.activeElement);
}

async function fits(page, dialog) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '가로 스크롤 없는 화면');
  if (dialog) assert.ok(await dialog.evaluate(el =>
    el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1), '대화상자 내용도 가로 폭 안에 표시');
}

async function touchSize(locator) {
  const size = await locator.boundingBox();
  assert.ok(size && size.width >= 44 && size.height >= 44, '터치 영역 44×44 이상 ' + JSON.stringify(size));
}

async function more(page) {
  await page.getByRole('navigation', { name: '모바일 하단 메뉴' }).getByRole('link', { name: '더보기' }).tap();
  await page.getByRole('heading', { name: '더보기', level: 1, exact: true }).waitFor();
}

async function route(page, hash) {
  await page.evaluate(value => { window.location.hash = value; }, hash);
}

async function chooseFromHeader(page, from, to) {
  const banner = page.getByRole('banner');
  const toggle = banner.getByRole('button', { name: from + ' 계정 메뉴' });
  await toggle.focus();
  await toggle.press('Enter');
  await banner.getByRole('button', { name: '계정 전환', exact: true }).press('Enter');
  await selectAccount(page, to, true);
}

async function accountDialogs(page) {
  await page.goto(target);
  const login = page.getByRole('form', { name: '데모 계정 선택' });
  await login.waitFor();
  const search = login.getByLabel('직원 이름 검색');
  await touchSize(search);
  await touchSize(login.getByLabel('부서 필터'));
  await search.fill('없는 가상 계정');
  assert.ok(await login.getByRole('button', { name: '선택한 계정으로 로그인' }).isDisabled());
  await login.getByRole('button', { name: '검색 조건 지우기' }).press('Enter');
  assert.ok(await active(search));
  const first = login.getByRole('radio', { name: /한서윤/ });
  await first.focus();
  await first.press('ArrowDown');
  assert.ok(await login.getByRole('radio', { name: /김도현/ }).isChecked());
  await fits(page);
  await selectAccount(page, '이정민');
  await page.waitForFunction(() => document.activeElement?.tagName === 'MAIN');
  const banner = page.getByRole('banner');
  const account = banner.getByRole('button', { name: '이정민 계정 메뉴' });
  await account.press('Enter');
  await banner.getByRole('button', { name: '내 프로필' }).press('Enter');
  const profile = page.getByRole('dialog', { name: '내 프로필' });
  await profile.waitFor();
  await fits(page, profile);
  const save = profile.getByRole('button', { name: '변경 사항 저장' });
  const close = profile.getByRole('button', { name: '닫기' });
  await save.focus();
  await page.keyboard.press('Tab');
  assert.ok(await active(close), '마지막 입력 뒤 첫 버튼으로 순환');
  await page.keyboard.press('Shift+Tab');
  assert.ok(await active(save), '첫 버튼 앞에서 마지막 버튼으로 순환');
  await page.keyboard.press('Escape');
  await profile.waitFor({ state: 'hidden' });
  assert.ok(await active(account), '키보드로 펼친 계정 메뉴 버튼에 초점 복귀');
  await account.press('Enter');
  await banner.getByRole('button', { name: '계정 전환' }).press('Enter');
  const picker = page.getByRole('dialog', { name: '계정 전환' });
  await fits(page, picker);
  await page.keyboard.press('Escape');
  assert.ok(await active(account));

  await more(page);
  const main = page.getByRole('main');
  const openProfile = main.getByRole('button', { name: '내 프로필' });
  await openProfile.tap();
  const color = profile.getByRole('radio', { name: '파랑' });
  await touchSize(color);
  await color.focus();
  await color.press('Space');
  await profile.getByLabel('사내 내선번호').fill('7813');
  await save.press('Enter');
  await profile.waitFor({ state: 'hidden' });
  assert.ok(await active(openProfile));
  await main.getByRole('link', { name: '관리자' }).tap();
  const tabs = main.getByRole('group', { name: '관리 메뉴' });
  for (const tab of await tabs.getByRole('button').all()) await touchSize(tab);
  const add = main.getByRole('button', { name: '직원 추가' });
  await add.press('Enter');
  const form = page.getByRole('dialog', { name: '직원 추가' });
  await fits(page, form);
  await page.keyboard.press('Escape');
  assert.ok(await active(add));
  const openReset = main.getByRole('button', { name: /데모 초기화/ });
  await openReset.press('Enter');
  const reset = page.getByRole('dialog', { name: '데모 초기화' });
  await reset.getByRole('button', { name: '취소', exact: true }).press('Enter');
  assert.ok(await active(openReset));
  await openReset.press('Enter');
  await reset.getByRole('button', { name: '초기화하기' }).press('Enter');
  await login.waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'login-welcome');
  await selectAccount(page, '이정민');
  await more(page);
  await openProfile.tap();
  assert.notEqual(await profile.getByLabel('사내 내선번호').inputValue(), '7813');
  await page.keyboard.press('Escape');
  await chooseFromHeader(page, '이정민', '한서윤');
  await more(page);
  assert.equal(await main.getByRole('link', { name: '관리자' }).count(), 0);
  await main.getByRole('button', { name: '로그아웃' }).press('Enter');
  await login.waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'login-welcome');
  await page.reload();
  await login.waitFor();
  assert.equal(await page.getByRole('navigation', { name: '모바일 하단 메뉴' }).count(), 0);
}

async function directoryAndAccess(page) {
  await page.goto(target);
  await selectAccount(page, '한서윤');
  const main = page.getByRole('main');
  await more(page);
  await main.getByRole('link', { name: '조직도' }).tap();
  await touchSize(main.getByRole('navigation', { name: '조직 하위 메뉴' }).getByRole('link', { name: '조직도' }));
  await main.getByRole('link', { name: '직원 목록', exact: true }).tap();
  const search = main.getByLabel('직원 검색');
  await search.fill('검색 결과 없음');
  await main.getByRole('button', { name: '검색어 지우기' }).press('Enter');
  assert.ok(await active(search));
  await search.fill('강이준');
  const person = main.getByRole('link', { name: '강이준 프로필 보기' });
  await person.press('Enter');
  await fits(page);
  await main.getByRole('link', { name: '업무 요청하기' }).press('Enter');
  await main.getByRole('textbox', { name: '업무 제목' }).waitFor();
  assert.equal(await main.getByRole('combobox', { name: /^담당자/ }).inputValue(), 'emp-tech-member');
  await route(page, '#directory/emp-tech-member');
  await main.getByRole('link', { name: '1:1 대화 보기' }).press('Enter');
  await main.getByRole('button', { name: '개인 대화 시작' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: '새 대화' });
  await dialog.getByRole('button', { name: '대화 시작', exact: true }).press('Enter');
  const composer = main.getByRole('textbox', { name: '메시지 작성' });
  await composer.waitFor();
  await composer.fill('전환 후 타인에게 노출되면 안 되는 임시 입력');
  const dmHash = await page.evaluate(() => location.hash);
  const sibling = await page.context().newPage();
  try {
    await sibling.goto(target);
    await chooseFromHeader(sibling, '한서윤', '이정민');
    await page.getByRole('banner').getByRole('button', { name: '이정민 계정 메뉴' }).waitFor();
    await route(page, dmHash);
    await main.getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
    assert.equal(await main.getByRole('textbox', { name: '메시지 작성' }).count(), 0);
    assert.ok(!(await main.innerText()).includes('전환 후 타인에게 노출되면 안 되는 임시 입력'));
    await route(page, '#admin');
    const edit = main.getByRole('button', { name: '강이준 계정 수정' });
    await edit.press('Enter');
    const editor = page.getByRole('dialog', { name: '직원 계정 수정' });
    await editor.getByLabel('이름', { exact: true }).fill('저장하지 않은 관리 입력');
    await chooseFromHeader(sibling, '이정민', '김도현');
    await page.getByRole('banner').getByRole('button', { name: '김도현 계정 메뉴' }).waitFor();
    await editor.waitFor({ state: 'hidden' });
    await route(page, '#admin');
    await main.getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
    assert.equal(await main.getByRole('button', { name: '직원 추가' }).count(), 0);
    await route(page, '#directory/emp-tech-member');
    await main.getByRole('heading', { name: '강이준', exact: true }).waitFor();

    await chooseFromHeader(sibling, '김도현', '한서윤');
    await page.getByRole('banner').getByRole('button', { name: '한서윤 계정 메뉴' }).waitFor();
    await route(page, dmHash);
    assert.equal(await composer.inputValue(), '', '계정 전환으로 이전 임시 작성 내용 삭제');

    await chooseFromHeader(sibling, '한서윤', '이정민');
    await page.getByRole('banner').getByRole('button', { name: '이정민 계정 메뉴' }).waitFor();
    await route(page, '#admin');
    await edit.press('Enter');
    await editor.getByLabel('계정 상태').selectOption('inactive');
    await editor.getByRole('button', { name: '저장', exact: true }).press('Enter');
    await editor.waitFor({ state: 'hidden' });
    await chooseFromHeader(sibling, '이정민', '김도현');
    await page.getByRole('banner').getByRole('button', { name: '김도현 계정 메뉴' }).waitFor();
    await route(page, '#directory/emp-tech-member');
    assert.ok(await main.getByRole('button', { name: '1:1 대화 보기' }).isDisabled(), '기존 대화 없는 비활성 직원');
    assert.ok(await main.getByRole('button', { name: '업무 요청하기' }).isDisabled());
    await chooseFromHeader(sibling, '김도현', '한서윤');
    await page.getByRole('banner').getByRole('button', { name: '한서윤 계정 메뉴' }).waitFor();
    await route(page, '#directory/emp-tech-member');
    await main.getByRole('link', { name: '1:1 대화 보기' }).press('Enter');
    await main.locator('a').filter({ hasText: '강이준' }).first().press('Enter');
    await main.getByText('비활성 직원에게 새 메시지를 보낼 수 없습니다.', { exact: true }).waitFor();
    assert.equal(await composer.count(), 0);
  } finally { await sibling.close(); }
}

const browser = await launchBrowser();
try {
  const options = { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true };
  await exerciseBrowser(browser, '320px 로그인·프로필·관리자 대화상자의 키보드 순환과 초점 복귀·초기화·로그아웃', options, accountDialogs);
  await exerciseBrowser(browser, '320px 조직 검색·직원 프로필 DM/업무·다른 탭의 계정 전환과 권한 회수', options, directoryAndAccess);
} finally { await browser.close(); }
