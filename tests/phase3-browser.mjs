import assert from 'node:assert/strict';
import { devices } from 'playwright-core';
import { runBrowserScenarios, selectAccount, target } from './browser-helpers.mjs';

const channel = 'channel-sales';
const rootText = '무선 마이크 납품 시연 B-301';
const replyText = '예비 송신기 점검 완료 B-302';
const channelLink = '#messenger/' + channel;
const go = (page, hash) => page.goto(new URL(hash, target).href);
const rows = page => page.locator('article[data-message-id]:visible');
const byId = (page, id) => rows(page).and(page.locator(`[data-message-id="${id}"]`));
const byText = (page, text) => rows(page).filter({ hasText: text });

async function action(row, name) {
  await row.getByRole('button', { name: '메시지 메뉴' }).click();
  await row.getByRole('button', { name, exact: true }).click();
}

async function switchTo(page, from, to) {
  await go(page, '#home');
  const banner = page.locator('body');
  await banner.getByRole('button', { name: `${from} 계정 메뉴` }).click();
  await page.getByRole('button', { name: '계정 전환' }).click();
  await selectAccount(page, to, true);
  await page.getByRole('heading', { name: new RegExp(to), level: 1 }).waitFor();
}

async function find(page, query) {
  await go(page, '#messenger');
  await page.getByRole('link', { name: '메시지 검색', exact: true }).click();
  await page.getByLabel('메시지 검색어').fill(query);
}

async function threadScenario(page) {
  await page.goto(target);
  await selectAccount(page, '한서윤');
  await runSalesThread(page);
}

export async function runSalesThread(page) {
  await go(page, '#messenger');
  await page.getByRole('link').and(page.locator(`a[href="${channelLink}"]`)).click();
  const composer = page.getByRole('textbox', { name: '메시지 작성', exact: true });
  await composer.fill(rootText);
  await composer.press('Enter');
  const mine = byText(page, rootText);
  await mine.getByText('읽음 0명', { exact: true }).waitFor();
  const rootId = await mine.getAttribute('data-message-id');
  assert.ok(rootId);
  // 목록의 미리보기만 본 경우와 대화의 메시지 행을 본 경우를 구분한다.
  await switchTo(page, '한서윤', '최민재');
  await go(page, '#messenger');
  const channelUnread = page.locator(`a[href="${channelLink}"] [aria-label^="읽지 않은 메시지"]`);
  await channelUnread.waitFor();
  const beforeOpening = await channelUnread.getAttribute('aria-label');
  assert.match(beforeOpening, /[1-9]\d*개/);
  await switchTo(page, '최민재', '한서윤');
  await go(page, channelLink);
  await byId(page, rootId).getByText('읽음 0명', {exact:true}).waitFor();
  await switchTo(page, '한서윤', '최민재');
  await go(page, channelLink);
  const received = byId(page, rootId);
  await received.getByText(rootText, { exact: true }).waitFor();
  await channelUnread.and(page.getByLabel(beforeOpening, {exact:true})).waitFor({state:'hidden'});
  await received.getByRole('button', { name: '메시지 메뉴' }).click();
  for (const name of ['수정', '삭제']) {
    assert.equal(await received.getByRole('button', { name, exact: true }).count(), 0);
  }
  await received.getByRole('button', { name: '이모지 반응' }).click();
  await received.getByRole('button', { name: /^반응 👍/ }).click();
  const reaction = received.getByRole('button', { name: /^👍\s+1명.*반응/ });
  await reaction.waitFor();
  assert.equal(await reaction.getAttribute('aria-pressed'), 'true');
  await reaction.click();
  await reaction.waitFor({ state: 'hidden' });
  await action(received, '이모지 반응');
  await received.getByRole('button', { name: /^반응 👍/ }).click();
  await reaction.waitFor();
  await action(received, '답장');
  const replyBox = page.getByRole('textbox', { name: '스레드 답글 작성' });
  await replyBox.fill(replyText);
  await page.getByRole('button', { name: '답글 전송' }).click();
  const reply = byText(page, replyText);
  await reply.waitFor();
  const replyId = await reply.getAttribute('data-message-id');
  assert.ok(replyId);

  await switchTo(page, '최민재', '한서윤');
  await go(page, channelLink);
  const sent = byId(page, rootId);
  const receipt = sent.getByText('읽음 1명', { exact: true });
  await receipt.waitFor();
  assert.equal(await receipt.getAttribute('title'), '최민재');
  assert.equal(await sent.getByRole('button', { name: /^👍\s+1명.*반응/ }).getAttribute('aria-pressed'), 'false');
  assert.equal(await byId(page, replyId).count(), 0);
  await find(page, 'B-302');
  const result = page.getByRole('region', {name:'메시지 검색'}).getByRole('link').filter({ hasText: replyText });
  await result.click();
  await byId(page, replyId).waitFor();
  assert.ok(new URL(page.url()).hash.includes(channel));
  await page.reload();
  await byId(page, replyId).waitFor();
  await find(page, 'B-301');
  await page.getByRole('region', {name:'메시지 검색'}).getByRole('link').filter({ hasText: rootText }).click();
  await action(byId(page, rootId), '업무 생성');
  await page.getByRole('heading', { name: '업무 요청 작성' }).waitFor();
  const handoff = new URL(page.url()).hash;
  assert.ok(handoff.startsWith('#tasks/new?'));
  for (const name of ['업무 제목', '공유할 내용']) {
    assert.equal(await page.getByRole('textbox', { name }).inputValue(), '');
  }
  await page.getByRole('link', { name: '취소하고 대화로 돌아가기' }).click();
  await byId(page, rootId).waitFor();
  await find(page, '스튜디오 B 신호 분배 구성을');
  const dmResult = page.getByRole('region', {name:'메시지 검색'}).getByRole('link').filter({hasText:'스튜디오 B 신호 분배 구성을'});
  assert.match(await dmResult.getAttribute('href'), /dm-sales-tech.*msg-dm-spec/);
  await switchTo(page, '한서윤', '이정민');
  for (const term of ['B-301', '스튜디오 B 신호 분배 구성을']) {
    await find(page, term);
    await page.getByText(/검색 결과가 없|일치하는 메시지가 없/).waitFor();
    assert.equal(await page.getByRole('link').filter({hasText: term}).count(), 0);
  }
  await go(page, handoff);
  await page.getByRole('heading', { name: '이 화면을 열 수 없습니다' }).waitFor();
  return { rootId, replyId, rootText, replyText };
}

async function composeAndEdit(page) {
  await page.goto(target);
  await selectAccount(page, '한서윤');
  await go(page, '#messenger');
  async function openDirect() {
    await page.getByRole('button', {name:'새 대화', exact:true}).click();
    const picker = page.getByRole('dialog', {name:'새 대화'});
    await picker.getByRole('searchbox', {name:'직원 검색'}).fill('강이준');
    await picker.getByRole('radio', {name:/강이준/}).check();
    await picker.getByRole('button', {name:'대화 시작'}).click();
    await page.getByRole('textbox', {name:'메시지 작성', exact:true}).waitFor();
    return new URL(page.url()).hash;
  }
  const directHash = await openDirect();
  await go(page, '#messenger');
  assert.equal(await openDirect(), directHash);
  const field = page.getByRole('textbox', { name: '메시지 작성', exact: true });
  await field.fill('한글 조합 중');
  await field.dispatchEvent('compositionstart');
  await field.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
  await field.dispatchEvent('compositionend');
  assert.equal(await field.inputValue(), '한글 조합 중');
  assert.equal(await byText(page, '한글 조합 중').count(), 0);
  await field.fill('@이정민');
  await page.getByText('일치하는 대화 참여자가 없습니다.').waitFor();
  await field.fill('@강');
  const mentions = page.getByRole('listbox', { name: '멘션할 직원' });
  const colleague = mentions.getByRole('option', { name: /강이준/ });
  await colleague.click();
  assert.match(await field.inputValue(), /@강이준/);
  await field.press('End');
  await field.press('Shift+Enter');
  await field.pressSequentially('P3-401');
  assert.match(await field.inputValue(), /\nP3-401/);
  const file = page.getByLabel('첨부파일 선택');
  await file.setInputFiles([1, 2, 3, 4].map(number => ({
    name: `시연-${number}.txt`, mimeType: 'text/plain', buffer: Buffer.from('확인'),
  })));
  await page.getByRole('alert').filter({hasText:'최대 3개'}).waitFor();
  assert.match(await field.inputValue(), /P3-401/);
  // 이미 3개를 붙인 뒤 네 번째를 고르면 기존 3개와 입력은 그대로 두고 개수 제한만 안내한다.
  const kept = [1, 2, 3].map(number => `기존-${number}.txt`);
  await file.setInputFiles(kept.map(name => ({ name, mimeType: 'text/plain', buffer: Buffer.from('확인') })));
  for (const name of kept) await page.getByRole('button', { name: `${name} 첨부 제거` }).waitFor();
  assert.equal(await page.getByRole('alert').filter({hasText:'최대 3개'}).count(), 0);
  await file.setInputFiles({ name: '네번째.txt', mimeType: 'text/plain', buffer: Buffer.from('확인') });
  await page.getByRole('alert').filter({hasText:'최대 3개'}).waitFor();
  for (const name of kept) assert.equal(await page.getByRole('button', { name: `${name} 첨부 제거` }).count(), 1);
  assert.equal(await page.getByRole('button', { name: '네번째.txt 첨부 제거' }).count(), 0);
  assert.match(await field.inputValue(), /P3-401/);
  for (const name of kept) await page.getByRole('button', { name: `${name} 첨부 제거` }).click();
  await file.setInputFiles({ name:'배선검사.txt', mimeType:'text/plain', buffer:Buffer.from('시연 문서') });
  await page.getByRole('button', { name:'배선검사.txt 첨부 제거' }).click();
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG5sAAAAASUVORK5CYII=', 'base64');
  await file.setInputFiles([
    { name:'시연도면.png', mimeType:'image/png', buffer:tinyPng },
    { name:'배선검사.txt', mimeType:'text/plain', buffer:Buffer.from('시연 문서') },
  ]);
  await page.getByRole('button', { name:'시연도면.png 첨부 제거' }).waitFor();
  await page.getByRole('button', { name:'메시지 전송' }).click();
  const sent = byText(page, 'P3-401');
  await sent.waitFor();
  const id = await sent.getAttribute('data-message-id');
  await page.reload();
  const persisted = byId(page, id);
  await persisted.waitFor();
  assert.match(await persisted.innerText(), /@강이준/);
  await persisted.getByText('배선검사.txt', { exact: true }).waitFor();
  await page.waitForFunction(messageId => Array.from(document.querySelectorAll('article[data-message-id]')).find(row => row.dataset.messageId === messageId)?.querySelector('img')?.naturalWidth > 0, id);
  await action(persisted, '수정');
  await page.getByRole('textbox', { name:'메시지 수정' }).fill('케이블 수량을 바로잡았습니다 P3-402');
  await page.getByRole('button', { name:'수정 저장' }).click();
  await persisted.getByText('케이블 수량을 바로잡았습니다 P3-402', { exact:true }).waitFor();
  await action(persisted, '스레드 열기');
  await page.getByRole('textbox', {name:'스레드 답글 작성'}).fill('수정한 수량대로 점검합니다.');
  await page.getByRole('button', {name:'답글 전송'}).click();
  await byText(page, '수정한 수량대로 점검합니다.').waitFor();
  await go(page, directHash);
  await action(persisted, '삭제');
  const dialog = page.getByRole('dialog', { name:'메시지 삭제' });
  await dialog.getByRole('button', { name:'삭제', exact:true }).click();
  await dialog.waitFor({state:'hidden'});
  await persisted.getByText(/삭제된 메시지/).waitFor();
  assert.ok(!(await persisted.innerText()).includes('배선검사'));
  await find(page, 'P3-402');
  await page.getByText(/검색 결과가 없|일치하는 메시지가 없/).waitFor();
}

async function mobileGroup(page) {
  await page.goto(target);
  await selectAccount(page,'한서윤');
  await page.getByRole('navigation', {name:'모바일 하단 메뉴'}).getByRole('link', { name:'메신저' }).tap();
  await page.getByRole('button', {name:'새 대화', exact:true}).tap();
  const create = page.getByRole('dialog', {name:'새 대화'});
  await create.getByRole('button', {name:'그룹 채팅', exact:true}).tap();
  await create.getByRole('textbox', {name:'그룹 이름'}).fill('무대 음향 검수');
  for (const name of ['김도현', '조아영']) {
    await create.getByRole('searchbox', {name:'직원 검색'}).fill(name);
    await create.getByRole('checkbox', {name:new RegExp(name)}).check();
  }
  await create.getByRole('button', {name:'대화 시작'}).tap();
  const field = page.getByRole('textbox', {name:'메시지 작성',exact:true});
  await field.fill('모바일 그룹 메신저 P3-501');
  await page.getByRole('button', {name:'메시지 전송'}).tap();
  const root = byText(page, '모바일 그룹 메신저 P3-501');
  await root.waitFor();
  const id = await root.getAttribute('data-message-id');
  const groupHash = new URL(page.url()).hash;
  await action(root,'스레드 열기');
  const replyBox = page.getByRole('textbox',{name:'스레드 답글 작성'});
  await replyBox.fill('모바일 답글 P3-502');
  await page.getByRole('button',{name:'답글 전송'}).tap();
  await byText(page, '모바일 답글 P3-502').waitFor();
  assert.equal(await field.isVisible(), false);
  await page.goBack();
  await field.waitFor();
  assert.equal(await byText(page,'모바일 답글 P3-502').count(), 0);
  await switchTo(page,'한서윤','김도현');
  await go(page,groupHash);
  await byId(page,id).waitFor();
  await switchTo(page,'김도현','최민재');
  await go(page,groupHash);
  await page.getByRole('heading',{name:'이 화면을 열 수 없습니다'}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
}

const scenarios = [
  ['시나리오 B · 계정 전환, 읽음·답장·반응, 스레드 검색, 원문 권한과 업무 인계', {viewport:{width:1440,height:940}}, threadScenario],
  ['새 DM 생성·재사용, 한글 멘션·줄바꿈·파일 첨부·새로고침·수정·삭제', {viewport:{width:1280,height:880}}, composeAndEdit],
  ['모바일 그룹 초대·대화·스레드·뒤로가기와 비참여자 차단', devices['Pixel 7'], mobileGroup],
];
await runBrowserScenarios(import.meta.url, scenarios);
