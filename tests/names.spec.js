// Unit checks for the name reader, through the read-only window.classboardTest hook.
const { test, expect } = require('@playwright/test');
const { openApp, stored, board, widget } = require('./helpers');

test('reads names from messy text', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(() => {
    const T = window.classboardTest, f = t => T.namesFromText(t).map(n => n.first + '|' + n.last);
    return {
      list: f("1. Maya Rodriguez\n2. Leo Chen\n3) Sam\n- Ava-Marie O'Neil\n• Noah Smith"),
      lastFirst: f('Smith, John\nGARCIA, MARIA\nLee, Ana Sofia'),
      junk: f('English 9 - Period 2\nName\nStudent\nPage 1 of 2\nZoe Park  zpark@school.org  10\n12345\nTeacher: Ms Borden'),
      tsv: f('First Name\tLast Name\tGrade\nMaya\tRodriguez\t9\nLeo\tChen\t9'),
    };
  });
  expect(r.list).toEqual(['Maya|Rodriguez', 'Leo|Chen', 'Sam|', "Ava-Marie|O'Neil", 'Noah|Smith']);
  expect(r.lastFirst).toEqual(['John|Smith', 'Maria|Garcia', 'Ana Sofia|Lee']);
  expect(r.junk).toEqual(['Zoe|Park']);
  expect(r.tsv).toEqual(['Maya|Rodriguez', 'Leo|Chen']);
});

test('reads spreadsheet columns, preferring a preferred name', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(() => {
    const T = window.classboardTest;
    return T.namesFromRows(T.parseCSV('Student ID,Last Name,First Name,Preferred Name\n1,Smith,Jonathan,Jon\n2,"Garcia, Jr.",Maria,\n', ',')).map(n => n.first + '|' + n.last);
  });
  expect(r).toEqual(['Jon|Smith', 'Maria|Garcia, Jr.']);
});

test('formats names three ways, adding an initial when first names repeat', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(() => ['full', 'initial', 'first'].map(k =>
    window.classboardTest.formatNames([{ first: 'Sam', last: 'Lee' }, { first: 'Sam', last: 'Ortiz' }, { first: 'Ava', last: 'Park' }], k).join(', ')));
  expect(r).toEqual(['Sam Lee, Sam Ortiz, Ava Park', 'Sam L, Sam O, Ava P', 'Sam L, Sam O, Ava']);
});

test('a class can be added from the names and groups widget', async ({ page }) => {
  await openApp(page, board([widget('picker', { classId: 'c1', mode: 'one', size: 3, used: [], result: null })]));
  const before = (await stored(page)).classes.length;
  await page.click('.pk-top >> text=+ Add a class');
  await expect(page.locator('#clName')).toBeFocused();
  await page.fill('#clName', 'Period 8');
  await page.click('.modal >> text=Done');
  expect((await stored(page)).classes.length).toBe(before + 1);
});

const TEN = ['Ada', 'Ben', 'Chloe', 'Dev', 'Elena', 'Femi', 'Grace', 'Hiro', 'Isla', 'Jamal'];
const groupsOf = async page => page.$$eval('.pk-card', cs => cs.map(c => [...c.querySelectorAll('.pk-nm')].map(b => b.textContent)));

test('names can be dragged or tapped to change groups', async ({ page }) => {
  await openApp(page, board([widget('picker', { classId: 'c1', mode: 'pairs', size: 3, used: [],
    result: [['Maya R', 'Leo C'], ['Ada O', 'Sam N']] })]));
  // Drag Maya onto Sam: they swap.
  const from = await page.locator('.pk-nm', { hasText: 'Maya R' }).boundingBox();
  const to = await page.locator('.pk-nm', { hasText: 'Sam N' }).boundingBox();
  await page.mouse.move(from.x + 10, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
  await page.mouse.move(to.x + 10, to.y + 8, { steps: 4 });
  await page.mouse.up();
  expect(await groupsOf(page)).toEqual([['Sam N', 'Leo C'], ['Ada O', 'Maya R']]);
  // Tap Leo, then tap Ada: they swap.
  await page.click('.pk-nm >> text=Leo C');
  await expect(page.locator('.pk-nm.on')).toHaveText('Leo C');
  await page.click('.pk-nm >> text=Ada O');
  expect(await groupsOf(page)).toEqual([['Sam N', 'Ada O'], ['Leo C', 'Maya R']]);
  // Tap a name, then Move here on the other card.
  await page.click('.pk-nm >> text=Sam N');
  await page.click('text=Move Sam N here');
  expect(await groupsOf(page)).toEqual([['Ada O'], ['Leo C', 'Maya R', 'Sam N']]);
  expect((await stored(page)).screens[0].widgets[0].data.result).toEqual([['Ada O'], ['Leo C', 'Maya R', 'Sam N']]);
});

test('students on the Keep apart list are never put together', async ({ page }) => {
  await openApp(page, board([widget('picker', { classId: 'c1', mode: 'groups', size: 3, used: [], result: null })],
    { classes: [{ id: 'c1', name: 'Period 2', students: TEN, absent: [] }] }));
  await page.click('text=Keep apart');
  await page.click('.pk-here .chip >> text=Ada');
  await page.click('.pk-here .chip >> text=Ben');
  await page.click('.pk-here .chip >> text=Ada');
  await page.click('.pk-here .chip >> text=Chloe');
  await expect(page.locator('.pk-apart li')).toHaveCount(2);
  await page.click('.pk-here >> text=Done');
  await expect(page.locator('.pk-bot >> text=Keep apart (2)')).toBeVisible();
  expect((await stored(page)).classes[0].apart).toEqual([['Ada', 'Ben'], ['Ada', 'Chloe']]);
  for (let i = 0; i < 15; i++) {
    await page.click('.pk-bot .btn.primary');
    for (const g of await groupsOf(page)) {
      expect(g.includes('Ada') && (g.includes('Ben') || g.includes('Chloe'))).toBe(false);
    }
  }
  // Putting them together by hand is allowed, with a note on the card.
  const gs = await groupsOf(page);
  const adaCard = gs.findIndex(g => g.includes('Ada'));
  const other = gs.find((g, i) => i !== adaCard && !g.includes('Ben'));
  await page.click('.pk-nm >> text=Ben');
  await page.click('.pk-nm >> text="' + gs[adaCard].find(n => n !== 'Ada') + '"');
  await expect(page.locator('.pk-warn')).toHaveText(/Keep apart: .*Ada.*Ben|Keep apart: .*Ben.*Ada/);
  expect(other).toBeTruthy();
});

test('No repeats gives new partners every round until none are left', async ({ page }) => {
  await openApp(page, board([widget('picker', { classId: 'c1', mode: 'pairs', size: 3, used: [], result: null })],
    { classes: [{ id: 'c1', name: 'Period 2', students: TEN, absent: [] }] }));
  await page.click('.pk-norep');
  await expect(page.locator('.pk-norep')).toHaveAttribute('aria-pressed', 'true');
  const seen = new Set();
  // Ten students can have nine rounds of all-new partners.
  for (let r = 1; r <= 9; r++) {
    await page.click('.pk-bot .btn.primary');
    await expect(page.locator('.pk-info')).toContainText('Round ' + r);
    for (const g of await groupsOf(page)) {
      expect(g.length).toBe(2);
      const k = [...g].sort().join('+');
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  }
  await expect(page.locator('.pk-bot .btn.primary')).toHaveText('Next round');
  // The tenth round has nobody new for anyone, so a fresh set starts.
  await page.click('.pk-bot .btn.primary');
  await expect(page.locator('.toast')).toContainText('fresh set of rounds');
  await expect(page.locator('.pk-info')).toContainText('Round 1');
});

test('No repeats handles an odd class with one trio', async ({ page }) => {
  await openApp(page, board([widget('picker', { classId: 'c1', mode: 'pairs', size: 3, used: [], result: null, noRepeat: true })],
    { classes: [{ id: 'c1', name: 'Period 2', students: TEN.slice(0, 7), absent: [] }] }));
  const seen = new Set();
  for (let r = 1; r <= 2; r++) {
    await page.click('.pk-bot .btn.primary');
    const gs = await groupsOf(page);
    expect(gs.map(g => g.length).sort()).toEqual([2, 2, 3]);
    for (const g of gs) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const k = [g[i], g[j]].sort().join('+');
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  }
});
