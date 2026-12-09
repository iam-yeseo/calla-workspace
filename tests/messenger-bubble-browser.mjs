import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runBrowserScenarios, selectAccount, settled, target } from './browser-helpers.mjs';
import { transferSalesEmployee } from './phase2-browser.mjs';

const require = createRequire(import.meta.url);
const group = '#messenger/group-field-demo';
const go = (page, hash) => page.goto(new URL(hash, target).href);
const chatOf = page => page.getByRole('region', { name: '대화', exact: true });
const rowOf = (page, text) => chatOf(page).locator('article[data-message-id]').filter({ hasText: text });
const corner = { position: { x: 8, y: 8 } };

async function switchTo(page, from, to) {
  await go(page, '#home');
  await page.getByRole('button', { name: `${from} 계정 메뉴` }).click();
  await page.getByRole('button', { name: '계정 전환' }).click();
  await selectAccount(page, to, true);
  await page.getByRole('heading', { name: new RegExp(to), level: 1 }).waitFor();
}

async function isFocused(locator) {
  await locator.page().waitForFunction(element => document.activeElement === element, await locator.elementHandle());
}

async function send(page, text) {
  const composer = chatOf(page).getByRole('textbox', { name: '메시지 작성', exact: true });
  await composer.fill(text);
  await composer.press('Enter');
  await rowOf(page, text).waitFor();
}

function place(row) {
  return row.locator('.mr-bubble').evaluate(bubble => {
    const feed = bubble.closest('.ms-feed').getBoundingClientRect();
    const rect = bubble.getBoundingClientRect();
    const style = getComputedStyle(bubble);
    return {
      fromLeft: rect.left - feed.left, fromRight: feed.right - rect.right, share: rect.width / feed.width,
      background: style.backgroundColor, color: style.color,
      primary: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim().toLowerCase(),
    };
  });
}

async function accessible(page, screen) {
  if (!await page.evaluate(() => 'axe' in window)) await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  await settled(page);
  const violations = await page.evaluate(async () => {
    await document.fonts.ready;
    const result = await window.axe.run({ exclude: [['nextjs-portal']] }, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map(rule => [rule.id, rule.nodes.map(node => node.target.join(' '))]);
  });
  assert.deepEqual(violations, [], screen + ' 접근성 검사');
}

async function bubblesAndMembers(page) {
  await page.goto(target);
  await selectAccount(page, '한서윤');
  await go(page, group);
  const chat = chatOf(page);
  await chat.getByText('한서윤님이 김도현님, 임현우님, 권태준님을 초대했습니다.', { exact: true }).waitFor();

  // 내 말풍선은 오른쪽·강조색·흰 글자, 동료 말풍선은 왼쪽에 이름과 함께 놓인다.
  await send(page, '시연 순서를 공유합니다 BB-01');
  await send(page, '리허설은 오후 두 시입니다 BB-02');
  const mine = rowOf(page, 'BB-01');
  const theirs = rowOf(page, '쇼룸 바닥 케이블 덮개');
  await mine.getByText('읽음 0명', { exact: true }).waitFor();
  const own = await place(mine);
  const other = await place(theirs);
  assert.ok(own.fromRight < 40 && own.fromLeft > own.fromRight, '내 말풍선은 오른쪽 ' + JSON.stringify(own));
  assert.ok(other.fromLeft < 80 && other.fromRight > other.fromLeft, '동료 말풍선은 왼쪽 ' + JSON.stringify(other));
  assert.equal(own.primary, '#5b6dd6');
  assert.equal(own.background, 'rgb(91, 109, 214)');
  assert.equal(own.color, 'rgb(255, 255, 255)');
  assert.notEqual(other.background, own.background);
  assert.equal(await theirs.locator('.mr-byline strong').innerText(), '권태준');
  assert.equal(await mine.locator('.mr-byline').count(), 0);
  // 같은 사람이 이어 보낸 메시지는 한 묶음이다.
  assert.equal(await rowOf(page, 'BB-02').getAttribute('data-grouped'), 'true');
  assert.equal(await mine.getAttribute('data-grouped'), null);
  await accessible(page, '그룹 대화');

  // 이름 옆 직급·소속 부서는 직원이 켜고, 닫으면 설정 버튼으로 초점이 돌아온다. 새로고침 뒤에도 남는다.
  const settings = chat.getByRole('button', { name: '대화 설정' });
  await settings.focus();
  await settings.press('Enter');
  const dialog = page.getByRole('dialog', { name: '대화 설정' });
  await dialog.getByRole('heading', { name: '참여자 4명' }).waitFor();
  assert.equal(await theirs.locator('.mr-author-detail').count(), 0);
  await dialog.getByRole('checkbox', { name: '이름 옆에 직급 표시' }).check();
  assert.equal(await theirs.locator('.mr-author-detail').innerText(), '과장');
  await dialog.getByRole('checkbox', { name: '이름 옆에 소속 부서 표시' }).check();
  assert.equal(await theirs.locator('.mr-author-detail').innerText(), '과장 · 시공팀');
  await accessible(page, '대화 설정');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await isFocused(settings);
  await page.reload();
  assert.equal(await rowOf(page, '쇼룸 바닥 케이블 덮개').locator('.mr-author-detail').innerText(), '과장 · 시공팀');

  // 참여자가 직원을 초대하면 안내가 남고 참여자 수가 늘어난다.
  await chat.getByRole('button', { name: '대화 설정' }).click();
  await dialog.getByRole('button', { name: '직원 초대' }).click();
  const invite = page.getByRole('dialog', { name: '직원 초대' });
  const search = invite.getByRole('searchbox', { name: '직원 검색' });
  await isFocused(search);
  assert.equal(await invite.getByRole('checkbox', { name: /김도현/ }).count(), 0);
  assert.equal(await invite.getByRole('button', { name: '초대', exact: true }).isDisabled(), true);
  await search.fill('최민재');
  await invite.getByRole('checkbox', { name: /최민재/ }).check();
  await accessible(page, '직원 초대');
  await invite.getByRole('button', { name: '초대', exact: true }).click();
  await dialog.getByRole('heading', { name: '참여자 5명' }).waitFor();
  await page.keyboard.press('Escape');
  await chat.getByText('한서윤님이 최민재님을 초대했습니다.', { exact: true }).waitFor();
  await chat.getByText('그룹 채팅 · 참여자 5명', { exact: true }).waitFor();
  await send(page, '초대 뒤 반입 시간 안내 BB-03');

  // 초대된 직원은 초대 전의 대화와 안내까지 모두 본다. 이름 표시 설정은 직원마다 따로다.
  await switchTo(page, '한서윤', '최민재');
  await go(page, '#messenger');
  await page.locator(`a[href="${group}"]`).click();
  await chat.getByText('한서윤님이 최민재님을 초대했습니다.', { exact: true }).waitFor();
  const received = rowOf(page, 'BB-03');
  await received.waitFor();
  assert.equal(await received.locator('.mr-byline strong').innerText(), '한서윤');
  assert.equal(await received.locator('.mr-author-detail').count(), 0);
  assert.ok((await place(received)).fromLeft < 80);
  for (const earlier of ['BB-01', 'BB-02', '쇼룸 바닥 케이블 덮개']) await rowOf(page, earlier).waitFor();
  await chat.getByText('한서윤님이 김도현님, 임현우님, 권태준님을 초대했습니다.', { exact: true }).waitFor();

  // 대화방을 나가면 목록으로 돌아가고 대화방이 사라진다. 남은 참여자에게 나감 안내가 보인다.
  await chat.getByRole('button', { name: '대화 설정' }).click();
  await dialog.getByRole('button', { name: '대화방 나가기' }).click();
  const leave = page.getByRole('dialog', { name: '대화방 나가기' });
  await isFocused(leave.getByRole('button', { name: '취소' }));
  await leave.getByText('‘쇼룸 장비 시연’ 대화방에서 나갈까요?').waitFor();
  await leave.getByRole('button', { name: '나가기', exact: true }).click();
  await page.waitForURL(url => url.hash === '#messenger');
  await page.getByRole('complementary', { name: '대화 목록' }).locator('.ms-channel-link').first().waitFor();
  assert.equal(await page.locator(`a[href="${group}"]`).count(), 0);
  await switchTo(page, '최민재', '한서윤');
  await go(page, group);
  await chat.getByText('최민재님이 나갔습니다.', { exact: true }).waitFor();
  await chat.getByText('그룹 채팅 · 참여자 4명', { exact: true }).waitFor();
}

async function mobileBubbleTap(page) {
  await page.goto(target);
  await selectAccount(page, '한서윤');
  await go(page, '#messenger/dm-sales-tech');
  const chat = chatOf(page);
  const theirs = rowOf(page, '콘솔 출력은 여유가 있습니다');
  // 같은 문장이 동료 메시지의 답장 인용에도 있으므로 내 메시지로 좁힌다.
  const mine = rowOf(page, '스튜디오 B 신호 분배 구성을 확인해 주실 수').and(page.locator('[data-own]'));
  await theirs.waitFor();
  // 1:1 대화의 읽음 표시는 인원수 없이 보여 준다.
  await mine.getByText('읽음', { exact: true }).waitFor();

  // ‘메시지 메뉴’ 버튼은 화면에 보이지 않고, 말풍선을 한 번 누르면 같은 메뉴가 열린다.
  const more = theirs.getByRole('button', { name: '메시지 메뉴' });
  const hidden = await more.boundingBox();
  assert.ok(!hidden || hidden.width <= 1 && hidden.height <= 1, '숨겨진 메시지 메뉴 버튼');
  await theirs.locator('.mr-bubble').tap(corner);
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  const menu = theirs.getByRole('group', { name: '메시지 동작' });
  await menu.waitFor();
  await settled(page);
  for (const name of ['답장', '스레드 열기', '이모지 반응', '업무 생성']) {
    const item = await menu.getByRole('button', { name, exact: true }).boundingBox();
    assert.ok(item.width >= 44 && item.height >= 44 && item.x >= 0 && item.x + item.width <= 390, name + ' 터치 영역 ' + JSON.stringify(item));
  }
  for (const name of ['수정', '삭제']) assert.equal(await menu.getByRole('button', { name, exact: true }).count(), 0);
  // 같은 말풍선을 다시 누르거나 바깥을 누르면 닫힌다.
  await theirs.locator('.mr-bubble').tap(corner);
  await menu.waitFor({ state: 'hidden' });
  await mine.locator('.mr-bubble').tap(corner);
  const ownMenu = mine.getByRole('group', { name: '메시지 동작' });
  await ownMenu.getByRole('button', { name: '삭제', exact: true }).waitFor();
  await chat.getByRole('heading', { name: '김도현' }).tap();
  await ownMenu.waitFor({ state: 'hidden' });
  // 메뉴에서 고른 동작이 그대로 이어진다. 답장은 스레드에서 원문을 인용해 쓴다.
  await theirs.locator('.mr-bubble').tap(corner);
  await menu.getByRole('button', { name: '답장', exact: true }).tap();
  const thread = page.getByRole('region', { name: '스레드', exact: true });
  await thread.getByText('답장할 메시지', { exact: true }).waitFor();
  await thread.getByRole('link', { name: '대화로 돌아가기' }).tap();
  await chat.getByRole('textbox', { name: '메시지 작성', exact: true }).fill('확인했습니다. 도면 기다리겠습니다 BB-11');
  await chat.getByRole('button', { name: '메시지 전송' }).tap();
  const sent = rowOf(page, 'BB-11');
  await sent.getByText('안 읽음', { exact: true }).waitFor();
  assert.ok((await place(sent)).fromRight < 24);

  // 1:1 대화의 설정에는 이름 표시와 참여자만 있다.
  const settings = chat.getByRole('button', { name: '대화 설정' });
  const size = await settings.boundingBox();
  assert.ok(size.width >= 44 && size.height >= 44, '대화 설정 터치 영역');
  await settings.tap();
  const dialog = page.getByRole('dialog', { name: '대화 설정' });
  await dialog.getByRole('heading', { name: '참여자 2명' }).waitFor();
  for (const name of ['직원 초대', '대화방 나가기']) assert.equal(await dialog.getByRole('button', { name }).count(), 0);
  await dialog.getByRole('checkbox', { name: '이름 옆에 직급 표시' }).check();
  await dialog.getByRole('checkbox', { name: '이름 옆에 소속 부서 표시' }).check();
  await dialog.getByRole('button', { name: '닫기' }).tap();
  assert.equal(await theirs.locator('.mr-author-detail').innerText(), '대리 · 기술영업팀');

  // 좁은 화면에서도 가로로 넘치지 않고, 긴 이름 표시와 말풍선이 화면 안에 있다.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    for (const hash of ['#messenger/dm-sales-tech', group, '#messenger/channel-sales']) {
      await go(page, hash);
      await chat.locator('article[data-message-id]').first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, hash + ' ' + width);
      const overflow = await chat.locator('.mr-bubble, .mr-byline, .ms-system').evaluateAll((nodes, limit) =>
        nodes.filter(node => { const rect = node.getBoundingClientRect(); return rect.left < 0 || rect.right > limit; }).length, width);
      assert.equal(overflow, 0, hash + ' ' + width + ' 넘침');
    }
  }
  await go(page, group);
  await chat.getByRole('button', { name: '대화 설정' }).tap();
  for (const name of ['직원 초대', '대화방 나가기']) {
    const box = await dialog.getByRole('button', { name }).boundingBox();
    assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 320, name + ' 터치 영역');
  }
}

async function departmentNotice(page) {
  await page.goto(target);
  await selectAccount(page, '이정민');
  await transferSalesEmployee(page);
  await switchTo(page, '이정민', '최민재');
  await go(page, '#messenger/channel-sales');
  await chatOf(page).getByText('한서윤님이 나갔습니다.', { exact: true }).waitFor();
  await switchTo(page, '최민재', '임현우');
  await go(page, '#messenger/channel-rental');
  await chatOf(page).getByText('한서윤님이 들어왔습니다.', { exact: true }).waitFor();
  // 안내만 생긴 채널은 읽지 않은 메시지로 세지 않는다.
  await go(page, '#messenger');
  assert.equal(await page.locator('a[href="#messenger/channel-rental"] [aria-label^="읽지 않은 메시지"]').count(), 0);
}

const scenarios = [
  ['말풍선 배치·묶음, 이름 옆 직급·부서 옵션, 그룹 초대·이전 대화 열람·나가기 안내', { viewport: { width: 1440, height: 900 } }, bubblesAndMembers],
  ['모바일에서 말풍선 한 번 누르기로 메뉴 열기·닫기·답장, 1:1 설정, 390·320px 넘침', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, mobileBubbleTap],
  ['부서 이동 뒤 이전·새 부서 채널의 나감·들어옴 안내', { viewport: { width: 1440, height: 900 } }, departmentNotice],
];
await runBrowserScenarios(import.meta.url, scenarios);
