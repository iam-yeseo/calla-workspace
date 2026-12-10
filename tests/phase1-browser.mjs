import assert from 'node:assert/strict';
import { devices } from 'playwright-core';
import { launchBrowser, selectAccount, exerciseBrowser, target } from './browser-helpers.mjs';

async function desktop(page) {
  await page.clock.setFixedTime(new Date('2026-12-07T15:01:00Z'));
  await page.goto(target);
  const login = page.getByRole('form', { name: '데모 계정 선택' });
  await login.waitFor();
  assert.equal(await login.getByRole('radio').count(), 15);
  const search = login.getByLabel('직원 이름 검색');
  await search.fill('없는가상직원');
  await login.getByText('조건에 맞는 직원이 없습니다.').waitFor();
  assert.equal(await login.getByRole('button', { name: '선택한 계정으로 로그인' }).isDisabled(), true);
  await login.getByRole('button', { name: '검색 조건 지우기' }).click();
  await login.getByLabel('부서 필터').selectOption({ label: '영업팀' });
  assert.equal(await login.getByRole('radio').count(), 4);
  await selectAccount(page, '한서윤');

  await page.getByRole('heading', { level: 1, name: /한서윤/ }).waitFor();
  // 홈 인사말은 Figma 홈 B처럼 연도 없이 서울 날짜만 보이고, 기계가 읽는 값에는 연도가 있다.
  const seoulToday = page.getByRole('main').locator('.db-greeting time');
  await page.getByText('12월 8일 화요일', { exact: true }).waitFor();
  assert.equal(await seoulToday.getAttribute('datetime'), '2026-12-08');
  const nav = page.getByRole('navigation', { name: '메인 메뉴' });
  assert.equal(await nav.getByRole('link', { name: '관리자', exact: true }).count(), 0);
  await page.goto(new URL('#admin', target).href);
  await page.getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
  await nav.getByRole('link', { name: '홈', exact: true }).click();
  // B타입 홈에는 프로필 카드가 없어 사이드바 계정 메뉴에서 프로필을 연다.
  const account = page.getByRole('button', { name: '한서윤 계정 메뉴' });
  await account.click();
  await page.getByRole('button', { name: '내 프로필' }).click();
  const profile = page.getByRole('dialog', { name: '내 프로필' });
  await profile.getByLabel('사내 내선번호').fill('9191');
  await profile.getByRole('button', { name: '변경 사항 저장' }).click();
  await profile.waitFor({ state: 'hidden' });
  await page.reload();
  await page.getByRole('heading', { level: 1, name: /한서윤/ }).waitFor();
  await account.click();
  await page.getByRole('button', { name: '내 프로필' }).click();
  assert.equal(await profile.getByLabel('사내 내선번호').inputValue(), '9191');
  await profile.getByRole('button', { name: '취소' }).click();
  await profile.waitFor({ state: 'hidden' });

  await account.click();
  await page.getByRole('button', { name: '계정 전환' }).click();
  await selectAccount(page, '김도현', true);
  await page.getByRole('heading', { level: 1, name: /김도현/ }).waitFor();
  await page.getByRole('button', { name: '김도현 계정 메뉴' }).click();
  await page.getByRole('button', { name: '내 프로필' }).click();
  assert.notEqual(await profile.getByLabel('사내 내선번호').inputValue(), '9191');
  await profile.getByRole('button', { name: '취소' }).click();
  await page.getByRole('button', { name: '김도현 계정 메뉴' }).click();
  await page.getByRole('button', { name: '로그아웃' }).click();
  await login.waitFor();
  await page.reload();
  await login.waitFor();
}

async function mobile(page) {
  await page.goto(target);
  await selectAccount(page, '이정민');
  const nav = page.getByRole('navigation', { name: '모바일 하단 메뉴' });
  await nav.waitFor();
  assert.deepEqual(await nav.locator('a .ws-tab-label').allTextContents(), ['홈', '메신저', '업무', '캘린더', '더보기']);
  assert.equal(await page.getByRole('navigation', { name: '메인 메뉴' }).count(), 0);
  for (const name of ['메신저', '업무', '캘린더', '더보기']) {
    await nav.getByRole('link', { name, exact: true }).tap();
    await page.getByRole('heading', { name, exact: true, level: 1 }).waitFor();
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const main = page.getByRole('main');
  await main.getByRole('button', { name: '내 프로필' }).tap();
  const profile = page.getByRole('dialog', { name: '내 프로필' });
  const field = profile.getByLabel('사내 내선번호');
  const seedExtension = await field.inputValue();
  await field.fill('9192');
  await profile.getByRole('button', { name: '변경 사항 저장' }).tap();
  await profile.waitFor({ state: 'hidden' });
  await main.getByRole('link', { name: '관리자' }).tap();
  const openReset = main.getByRole('button', { name: /데모 초기화/ });
  const reset = page.getByRole('dialog', { name: '데모 초기화' });
  await openReset.tap();
  await reset.getByRole('button', { name: '취소' }).tap();
  await reset.waitFor({ state: 'hidden' });
  await nav.getByRole('link', { name: '더보기' }).tap();
  await main.getByRole('button', { name: '내 프로필' }).tap();
  assert.equal(await field.inputValue(), '9192');
  await profile.getByRole('button', { name: '취소' }).tap();
  await main.getByRole('link', { name: '관리자' }).tap();
  await openReset.tap();
  await reset.getByRole('button', { name: '초기화하기' }).tap();
  await page.getByRole('form', { name: '데모 계정 선택' }).waitFor();
  await selectAccount(page, '이정민');
  await nav.getByRole('link', { name: '더보기' }).tap();
  await main.getByRole('button', { name: '내 프로필' }).tap();
  assert.equal(await field.inputValue(), seedExtension);
}

async function storageRecovery(page) {
  await page.addInitScript(() => {
    const database = window.indexedDB;
    Object.defineProperty(window, 'indexedDB', { configurable: true, get() {
      if (sessionStorage.getItem('phase1-storage-test') === 'restored') return database;
      throw new DOMException('Site data disabled in this test', 'SecurityError');
    } });
  });
  await page.goto(target);
  await page.getByRole('alert').filter({ hasText: '사이트 저장소' }).waitFor();
  assert.equal(await page.getByRole('radio').count(), 0);
  await page.evaluate(() => sessionStorage.setItem('phase1-storage-test', 'restored'));
  await page.getByRole('button', { name: '다시 시도' }).click();
  await page.getByRole('form', { name: '데모 계정 선택' }).waitFor();
  assert.equal(await page.getByRole('radio').count(), 15);
}

const browser = await launchBrowser();
const scenarios = [
  ['데스크톱 로그인·서울 날짜·접근 거부·프로필·전환·로그아웃', { viewport: { width: 1440, height: 900 } }, desktop],
  ['모바일 하단 메뉴·프로필 저장·초기화 취소 및 복원', devices['Pixel 7'], mobile],
  ['사이트 저장소 접근 오류와 재시도 복구', {}, storageRecovery],
];
try {
  for (const [name, options, scenario] of scenarios) {
    try {
      await exerciseBrowser(browser, name, options, scenario);
    } catch (error) {
      console.error(`✗ ${name}`, error);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
