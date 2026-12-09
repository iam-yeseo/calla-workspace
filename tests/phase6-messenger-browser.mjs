import assert from 'node:assert/strict';
import { runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';

const channel = '#messenger/channel-sales';
const go = (page, hash) => page.goto(new URL(hash, target).href);

async function salesChannel(page) {
  await page.goto(target);
  await selectAccount(page, '한서윤');
  await go(page, '#messenger');
  const link = page.locator('a[href="' + channel + '"]');
  await link.focus();
  await link.press('Enter');
  await page.getByRole('region', {name:'대화', exact:true}).waitFor();
  return link;
}

async function isFocused(locator) {
  await locator.page().waitForFunction(element => document.activeElement === element, await locator.elementHandle());
}

async function visibleControl(locator, touch = false) {
  const target = await locator.elementHandle();
  await locator.page().waitForFunction(({el, touch}) => {
    const rect = el.getBoundingClientRect();
    const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return rect.x >= 0 && rect.y >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight &&
      el.contains(center) && (!touch || (rect.width >= 44 && rect.height >= 44));
  }, {el:target, touch});
}

async function mobileComposer(page) {
  const listLink = await salesChannel(page);
  const chat = page.getByRole('region', {name:'대화', exact:true});
  const textbox = chat.getByRole('textbox', {name:'메시지 작성'});
  await isFocused(chat.getByRole('heading', {name:'영업팀'}));

  const longName = 'FIELD-MIXER-CONNECTION-'.repeat(9);
  const attachments = [1,2,3].map(n => ({name:longName + n + '.txt',mimeType:'text/plain',buffer:Buffer.from('배선도')}));
  await chat.getByLabel('첨부파일 선택').setInputFiles(attachments);
  const marker = '추가 납품 확인 P6-M01';
  const body = marker + '\n' + 'STAGE-CABLE-'.repeat(120);
  await textbox.fill(body);
  const send = chat.getByRole('button', {name:'메시지 전송'});
  for (const viewport of [{width:390,height:440},{width:320,height:354},{width:667,height:320}]) {
    await page.setViewportSize(viewport);
    await visibleControl(send, true);
    await visibleControl(textbox);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
  }
  await page.setViewportSize({width:320,height:354});
  const lastFile = chat.getByRole('button', {name: attachments[2].name + ' 첨부 제거'});
  await lastFile.scrollIntoViewIfNeeded();
  await visibleControl(lastFile, true);
  await lastFile.tap();
  assert.equal(await lastFile.count(), 0);
  await send.tap();
  const posted = chat.locator('article').filter({hasText:marker});
  await posted.getByText(attachments[1].name, {exact:true}).waitFor();
  assert.equal(await posted.getByText(attachments[2].name, {exact:true}).count(), 0);
  // 모바일에서는 말풍선을 한 번 눌러 메뉴를 연다. ‘메시지 메뉴’ 버튼은 화면 판독기·키보드용으로 남아 초점이 돌아올 자리가 된다.
  const trigger = posted.getByRole('button', {name:'메시지 메뉴'});
  const bubble = posted.locator('.mr-bubble');
  await bubble.tap({position:{x:8,y:8}});
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  await bubble.tap({position:{x:8,y:8}});
  await posted.getByRole('button', {name:'스레드 열기'}).waitFor({state:'hidden'});
  await bubble.tap({position:{x:8,y:8}});
  const openThread = posted.getByRole('button', {name:'스레드 열기'});
  await visibleControl(openThread, true);
  await openThread.tap();
  const thread = page.getByRole('region', {name:'스레드',exact:true});
  await isFocused(thread.getByRole('heading', {name:'스레드'}));
  const reply = thread.getByRole('textbox', {name:'스레드 답글 작성'});
  await reply.fill('무대 매핑 결과 P6-M02');
  await thread.getByRole('button', {name:'답글 전송'}).tap();
  await thread.locator('article').filter({hasText:'P6-M02'}).waitFor();
  await thread.getByRole('link', {name:'대화로 돌아가기'}).tap();
  await isFocused(trigger);
  await chat.getByRole('link', {name:'대화 목록으로'}).tap();
  await isFocused(listLink);
}

async function keyboardAndNamesakes(page) {
  await page.goto(target);
  await selectAccount(page, '이정민');
  await go(page, '#admin');
  await page.getByRole('button', {name:'윤서진 계정 수정'}).click();
  const editor = page.getByRole('dialog', {name:'직원 계정 수정'});
  await editor.getByLabel('이름', {exact:true}).fill('최민재');
  await editor.getByRole('button', {name:'저장',exact:true}).click();
  await editor.waitFor({state:'hidden'});
  const header = page.locator('body');
  await page.getByRole('button', {name:'이정민 계정 메뉴'}).click();
  await page.getByRole('button', {name:'계정 전환'}).click();
  await selectAccount(page, '한서윤', true);
  await go(page, channel);
  const chat = page.getByRole('region', {name:'대화',exact:true});
  const input = chat.getByRole('textbox', {name:'메시지 작성'});
  await input.fill('@최민재');
  const options = page.getByRole('listbox', {name:'멘션할 직원'});
  await options.getByRole('option', {name:/최민재.*영업팀.*내선 203/}).waitFor();
  const peer = options.getByRole('option', {name:/최민재.*영업팀.*내선 204/});
  await peer.click();

  await input.press('End');
  await input.press('Shift+Enter');
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.imeSetComposition', {text:'장비',selectionStart:2,selectionEnd:2});
    await input.dispatchEvent('keydown',{key:'Enter',code:'Enter',keyCode:229,isComposing:true});
    assert.match(await input.inputValue(), /@최민재 \n장비$/);
    assert.equal(await chat.locator('article').filter({hasText:'장비 P6-M03'}).count(),0);
    await session.send('Input.insertText',{text:'장비 P6-M03'});
  } finally { await session.detach(); }
  await input.press('Enter');
  const sent = chat.locator('article').filter({hasText:'장비 P6-M03'});
  await sent.waitFor();
  await sent.getByTitle('최민재 · 영업팀 · 내선 204').waitFor();
  assert.equal(await sent.getByTitle('최민재 · 영업팀 · 내선 203').count(), 0);
  const trigger = sent.getByRole('button', {name:'메시지 메뉴'});
  await trigger.focus();
  await trigger.press('Enter');
  await isFocused(sent.getByRole('button', {name:'답장',exact:true}));
  await page.keyboard.press('ArrowDown');
  await isFocused(sent.getByRole('button', {name:'스레드 열기'}));
  await page.keyboard.press('Escape');
  await isFocused(trigger);
  await trigger.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const thread = page.getByRole('region', {name:'스레드',exact:true});
  await isFocused(thread.getByRole('heading', {name:'스레드'}));
  assert.equal(await chat.isVisible(),true);
  await thread.getByRole('link', {name:'스레드 닫기'}).press('Enter');
  await isFocused(trigger);
}

const scenarios = [
  ['320/390px 및 가로 화면에서 긴 메시지·첨부, 전송·답글·목록 초점 복귀', {viewport:{width:320,height:650},hasTouch:true,isMobile:true}, mobileComposer],
  ['동명이인 멘션의 내선 식별, 한글 조합·줄바꿈·전송, 메신저 키보드 메뉴와 스레드', {viewport:{width:1440,height:850}}, keyboardAndNamesakes],
];
await runBrowserScenarios(import.meta.url, scenarios);
