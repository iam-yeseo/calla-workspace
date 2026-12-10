import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';

export const target = process.env.BASE_URL || 'http://localhost:3000';
/** 배치를 재기 전에 진행 중인 전환(사이드바 폭, 화면·패널 등장)이 끝나기를 기다린다. 무한 반복 표시는 기다리지 않는다. */
export function settled(page) {
  return page.evaluate(() => Promise.all(document.getAnimations()
    .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => {}))));
}
export function launchBrowser() {
  return chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
    headless: true,
  });
}

/**
 * 메시지 메뉴를 연다. 767px 이하에서는 말풍선을 한 번 누르고, 넓은 화면에서는 말풍선 옆 ‘메시지 메뉴’ 버튼을 누른다.
 * scope는 메시지 행이나 대화 영역이다. 영역을 넘기면 마지막 메시지의 메뉴를 연다.
 */
export async function openMessageMenu(scope) {
  const narrow = await scope.page().evaluate(() => matchMedia('(max-width: 767px)').matches);
  const control = narrow ? scope.locator('.mr-bubble') : scope.getByRole('button', { name: '메시지 메뉴' });
  // 말풍선 안의 첨부나 링크가 아니라 여백을 누른다.
  await control.last().click(narrow ? { position: { x: 8, y: 8 } } : {});
}

export async function selectAccount(page, name, switching = false) {
  const form = page.getByRole('form', { name: switching ? '전환할 직원 선택' : '데모 계정 선택' });
  await form.getByLabel('직원 이름 검색').fill(name);
  const radio = form.getByRole('radio', { name: new RegExp(name) });
  assert.equal(await radio.count(), 1);
  await radio.focus();
  await radio.press('Space');
  assert.equal(await radio.isChecked(), true);
  await form.getByRole('button', { name: switching ? '선택한 계정으로 전환' : '선택한 계정으로 로그인' }).click();
  await form.waitFor({ state: 'hidden' });
}

export async function exerciseBrowser(browser, name, options, scenario) {
  const context = await browser.newContext({ ...options, locale: 'ko-KR', timezoneId: 'America/Los_Angeles' });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url})`);
  });
  try {
    await scenario(page);
    assert.deepEqual(errors, [], '브라우저 콘솔 및 처리되지 않은 예외');
    console.log(`✓ ${name}`);
  } finally {
    await context.close();
  }
}


export async function runBrowserScenarios(scriptUrl, scenarios) {
  if (!process.argv[1] || pathToFileURL(process.argv[1]).href !== scriptUrl) return;
  const browser = await launchBrowser();
  try {
    for (const [name, options, scenario] of scenarios) {
      try { await exerciseBrowser(browser, name, options, scenario); }
      catch (error) { console.error(`✗ ${name}`, error); process.exitCode = 1; }
    }
  } finally {
    await browser.close();
  }
}

/**
 * 계정 전환 창을 연다. PC는 사이드바 아래 계정 메뉴에서, 767px 이하 모바일은 상단에 계정 버튼이 없으므로
 * 더보기 화면의 ‘계정 전환’에서 연다.
 */
export async function openAccountSwitch(page, from) {
  const narrow = await page.evaluate(() => matchMedia('(max-width: 767px)').matches);
  if (narrow) {
    await page.goto(new URL('#more', page.url()).href);
    await page.getByRole('main').getByRole('button', { name: '계정 전환', exact: true }).click();
  } else {
    await page.getByRole('button', { name: from + ' 계정 메뉴' }).click();
    await page.getByRole('button', { name: '계정 전환', exact: true }).click();
  }
}
