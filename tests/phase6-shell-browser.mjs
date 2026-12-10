import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';

const require = createRequire(import.meta.url);
const desktop = { viewport: { width: 1440, height: 900 } };
const phone = { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true };
const banner = page => page.getByRole('banner');
const main = page => page.getByRole('main');

async function login(page, name) {
  await page.goto(target);
  await selectAccount(page, name);
  await main(page).getByRole('heading', {level:1, name:new RegExp(name)}).waitFor();
}

async function delayedStorage(page) {
  await login(page, '한서윤');
  const lock = await page.context().newPage();
  try {
    await lock.goto(new URL('favicon.ico', target.endsWith('/') ? target : target+'/').href);
    await lock.evaluate(() => new Promise((resolve, reject) => {
      const open = indexedDB.open('work-os-demo');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('configuration', 'readwrite');
        let held = true;
        window.releaseWorkspace = () => { held = false; };
        tx.oncomplete = () => db.close();
        function hold() {
          tx.objectStore('configuration').get('workspace').onsuccess = () => {
            resolve();
            if (held) hold();
          };
        }
        hold();
      };
    }));
    await page.reload();
    await main(page).getByRole('status').filter({hasText:'불러오는 중'}).waitFor();
    assert.equal(await page.getByRole('navigation').count(), 0);
    assert.equal(await main(page).getByText(/한서윤/).count(), 0);
    await lock.evaluate(() => window.releaseWorkspace());
    await main(page).getByRole('heading', {level:1, name:/한서윤/}).waitFor();
  } finally {
    await lock.close();
  }
}

async function damagedActivity(page) {
  await login(page, '이정민');
  function savedDate(write) {
    return page.evaluate(write => new Promise((resolve, reject) => {
      const open = indexedDB.open('work-os-demo');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('activity', write ? 'readwrite' : 'readonly');
        const store = tx.objectStore('activity');
        const read = store.get('workspace');
        read.onsuccess = () => {
          if (write) {
            read.result.value.events[0].startAt = '잘못된 일정 날짜';
            store.put(read.result);
          }
        };
        tx.oncomplete = () => { db.close(); resolve(read.result.value.events[0].startAt); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    }), write);
  }
  await savedDate(true);
  await page.reload();
  await main(page).getByRole('alert').filter({hasText:'기존 데이터는 유지'}).waitFor();
  assert.equal(await page.getByRole('navigation').count(), 0);
  const reset = main(page).getByRole('button', {name:'데모 초기화'});
  await reset.click();
  const dialog = page.getByRole('dialog', {name:'데모 초기화'});
  await dialog.getByRole('button', {name:'취소'}).click();
  assert.equal(await savedDate(false), '잘못된 일정 날짜');
  await reset.click();
  await dialog.getByRole('button', {name:'초기화하기'}).click();
  await page.getByRole('form', {name:'데모 계정 선택'}).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'login-welcome');
  assert.ok(Number.isFinite(Date.parse(await savedDate(false))));

  await selectAccount(page, '한서윤');
  await savedDate(true);
  await page.reload();
  await main(page).getByRole('alert').filter({hasText:'기존 데이터는 유지'}).waitFor();
  await main(page).getByRole('button', {name:'다시 시도'}).click();
  await main(page).getByRole('alert').filter({hasText:'기존 데이터는 유지'}).waitFor();
  assert.equal(await reset.count(), 0);
  assert.equal(await savedDate(false), '잘못된 일정 날짜');
}

async function keyboardNavigation(page) {
  await login(page, '한서윤');
  const nav = page.getByRole('navigation', {name:'모바일 하단 메뉴'});
  const calendar = nav.getByRole('link', {name:'캘린더', exact:true});
  await calendar.focus();
  await calendar.press('Enter');
  await page.waitForFunction(() => document.activeElement?.id === 'ws-content' && document.title === '캘린더 · Work OS');
  assert.equal(await calendar.getAttribute('aria-current'), 'page');
  await page.keyboard.press('Tab');
  assert.ok(await main(page).evaluate(el => el.contains(document.activeElement) && el !== document.activeElement));

  const bell = banner(page).getByRole('link', {name:/알림 센터/});
  await bell.focus();
  await bell.press('Enter');
  await main(page).getByRole('heading', {name:'알림 센터', level:1}).waitFor();
  assert.equal(await bell.getAttribute('aria-current'), 'page');
  assert.equal(await nav.locator('[aria-current]').count(), 0);
  const row = main(page).locator('[data-notification-id]').last();
  await row.focus();
  const id = await row.getAttribute('data-notification-id');
  const y = await page.evaluate(() => window.scrollY);
  await row.press('Enter');
  await page.waitForURL(url => /^#(messenger|tasks)\//.test(url.hash));
  await page.goBack();
  await page.waitForFunction(id => document.activeElement?.dataset.notificationId === id, id);
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - y) < 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

async function accessibility(page) {
  await page.goto(target);
  await page.getByRole('form', {name:'데모 계정 선택'}).waitFor();
  await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  const problems = [];
  async function check(screen) {
    const violations = await page.evaluate(async () => {
      await document.fonts.ready;
      // 등장 모션(패널·메뉴의 투명도 전환)이 끝난 뒤의 화면을 검사한다. 무한 반복하는 로딩 표시는 기다리지 않는다.
      await Promise.all(document.getAnimations()
        .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => {})));
      const result = await window.axe.run({exclude:[['nextjs-portal']]}, {
        runOnly:{type:'tag', values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},
      });
      return result.violations.map(rule => [rule.id, rule.nodes.map(node => node.target.join(' '))]);
    });
    if (violations.length) problems.push({screen, violations});
  }
  await check('데모 로그인');
  await selectAccount(page, '한서윤');
  const destinations = [
    ['home', '.db-home'], ['messenger/channel-sales', 'textarea'], ['tasks', '.tk-list-side'],
    ['tasks/task-sales-quote', '.tk-detail'], ['tasks/new', 'form'], ['tasks/journal', '.wl-history-heading'],
    ['calendar', '.cl-grid'], ['organization', '.org-department'], ['directory', 'table'],
    ['notices', '.nt-list-label'], ['notifications', '.nc-page'], ['more', '.ws-more'],
  ];
  for (const [hash, selector] of destinations) {
    await page.goto(new URL('#'+hash, target).href);
    await main(page).locator(selector).first().waitFor({state:'visible'});
    await check(hash);
  }
  // PC의 계정 메뉴는 사이드바 아래에 있다.
  const side = page.getByRole('complementary');
  await side.getByRole('button', {name:'한서윤 계정 메뉴'}).click();
  await side.getByRole('button', {name:'계정 전환'}).click();
  await page.getByRole('dialog', {name:'계정 전환'}).waitFor();
  await check('계정 전환');
  await selectAccount(page, '이정민', true);
  await page.goto(new URL('#admin', target).href);
  await main(page).getByRole('heading', {name:'관리자', level:1}).waitFor();
  await check('관리자');
  await page.setViewportSize({width:390, height:844});
  // 모바일 상단에는 계정 버튼이 없고 프로필은 더보기에서 연다.
  await page.goto(new URL('#more', target).href);
  await main(page).getByRole('button', {name:'내 프로필'}).click();
  const profile = page.getByRole('dialog', {name:'내 프로필'});
  await profile.waitFor();
  await check('390px 프로필 편집');
  await profile.getByRole('button', {name:'닫기'}).click();
  for (const [hash, selector] of [['home','.db-home'], ['calendar','.cl-grid'], ['notifications','.nc-page']]) {
    await page.goto(new URL('#'+hash, target).href);
    await main(page).locator(selector).waitFor();
    await check('390px '+hash);
  }
  assert.deepEqual(problems, [], '화면별 자동 접근성 검사');
}

await runBrowserScenarios(import.meta.url, [
  ['저장소 읽기 대기와 로그인 세션 복구', desktop, delayedStorage],
  ['손상된 일정 보존·관리자 초기화 확인과 일반 계정 제한', desktop, damagedActivity],
  ['320px 하단 탭·키보드 이동·알림 원문에서 복귀', phone, keyboardNavigation],
  ['로그인·직원·관리자 19개 화면 상태의 WCAG A/AA 자동 검사', desktop, accessibility],
]);
