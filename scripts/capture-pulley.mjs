import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/timer-entrainement/';
const OUT = process.argv[2] || 'before';
const root = path.resolve('docs/screenshots/pulley', OUT);
fs.mkdirSync(root, { recursive: true });
const art = '/opt/cursor/artifacts';

const BLOCK = `Tirage poulie haute : 3x12 (17.5kg)
Extensions triceps poulie : 3x12 (22kg)
Développé incliné : 3x12 (2x15kg)`;

/** Kit with pulley + plates for after shots. Before: default (no pulley). */
const KIT_WITH_PULLEY = {
  bars: [
    { id: 'h', name: 'Manche', kind: 'haltère', weightKg: 2.5, sleeveCm: 8.3, quantity: 2 },
  ],
  plates: [
    { id: 'p1', weightKg: 1.25, quantity: 4, thicknessCm: 2 },
    { id: 'p2', weightKg: 2.5, quantity: 8, thicknessCm: 2.3 },
    { id: 'p3', weightKg: 5, quantity: 6, thicknessCm: 2.8 },
    { id: 'p4', weightKg: 10, quantity: 4, thicknessCm: 3.1 },
  ],
  kettlebells: [],
  pulleys: [
    { id: 'pulley-1', name: 'Poulie', pinLengthCm: 25, pinWeightKg: 0, quantity: 1 },
  ],
};

async function shot(page, name) {
  await page.waitForTimeout(280);
  const file = `${name}.png`;
  const p1 = path.join(root, file);
  await page.screenshot({ path: p1, fullPage: false, animations: 'disabled' });
  fs.copyFileSync(p1, path.join(art, `pulley-${OUT}-${file}`));
  console.log('saved', p1);
}

async function assertNoHOverflow(page, label) {
  const o = await page.evaluate(() => {
    const d = document.documentElement;
    const b = document.body;
    return { dsw: d.scrollWidth, dcw: d.clientWidth, bsw: b.scrollWidth, bcw: b.clientWidth };
  });
  if (o.dsw > o.dcw || o.bsw > o.bcw) {
    throw new Error(`h-overflow ${label}: doc ${o.dsw}/${o.dcw} body ${o.bsw}/${o.bcw}`);
  }
}

async function gotoEquipment(page, { withPulley }) {
  await page.addInitScript(
    ({ kit, useKit }) => {
      document.startViewTransition = undefined;
      try {
        localStorage.removeItem('muscu-timer-session');
        localStorage.removeItem('muscu-timer-equipment-types');
        if (useKit) localStorage.setItem('muscu-timer-equipment', JSON.stringify(kit));
        else localStorage.removeItem('muscu-timer-equipment');
      } catch (_) {}
    },
    { kit: KIT_WITH_PULLEY, useKit: withPulley }
  );
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Matériel' }).first().click();
  await page.locator('.equipment-screen').waitFor();
}

async function gotoSession(page, { withPulley, weightLine }) {
  await page.addInitScript(
    ({ kit, useKit }) => {
      document.startViewTransition = undefined;
      try {
        localStorage.removeItem('muscu-timer-session');
        localStorage.removeItem('muscu-timer-equipment-types');
        if (useKit) localStorage.setItem('muscu-timer-equipment', JSON.stringify(kit));
        else localStorage.removeItem('muscu-timer-equipment');
      } catch (_) {}
    },
    { kit: KIT_WITH_PULLEY, useKit: withPulley }
  );
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.fill('#block', weightLine || BLOCK);
  await page.fill('#rest', '45');
  await page.getByRole('button', { name: 'Charger la séance' }).click();
  await page.getByRole('button', { name: /Démarrer|Commencer/ }).click();
  await page.locator('.session-screen').waitFor();
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM || '/usr/local/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  const viewports = [
    { w: 390, h: 844, prefix: '390x844' },
    { w: 1440, h: 900, prefix: '1440x900' },
  ];

  for (const vp of viewports) {
    const page = await browser.newPage({
      viewport: { width: vp.w, height: vp.h },
      deviceScaleFactor: 1,
    });

    if (OUT === 'before') {
      await gotoEquipment(page, { withPulley: false });
      await assertNoHOverflow(page, `${vp.prefix}-equip`);
      await shot(page, `${vp.prefix}-equipment`);

      await gotoSession(page, {
        withPulley: false,
        weightLine: `Développé incliné : 3x12 (2x15kg)`,
      });
      await assertNoHOverflow(page, `${vp.prefix}-session`);
      await shot(page, `${vp.prefix}-session`);
    } else {
      await gotoEquipment(page, { withPulley: true });
      // Bring the Poulie card into the viewport (section is below the fold on 390)
      const pulleyCard = page.locator('.equipment-section').filter({ hasText: 'Poulie' }).locator('.equipment-row').first();
      await pulleyCard.waitFor();
      await pulleyCard.scrollIntoViewIfNeeded();
      await assertNoHOverflow(page, `${vp.prefix}-equip`);
      await shot(page, `${vp.prefix}-equipment`);

      // Exact 17.5 kg with Poulie
      await gotoSession(page, {
        withPulley: true,
        weightLine: `Tirage poulie haute : 3x12 (17.5kg)\nDéveloppé incliné : 3x12 (2x15kg)`,
      });
      const picker = page.locator('.equip-picker');
      if (await picker.count()) {
        await page.getByRole('radio', { name: 'Poulie' }).click();
        await page.getByText(/Tige|17[,.]5/).first().waitFor({ timeout: 5000 });
      }
      await assertNoHOverflow(page, `${vp.prefix}-exact`);
      await shot(page, `${vp.prefix}-session-exact`);

      // Unreachable weight (e.g. 16.1 with 1.25 steps but odd / pin length)
      await gotoSession(page, {
        withPulley: true,
        weightLine: `Tirage : 3x12 (16.1kg)\nCurl : 3x10 (2x10kg)`,
      });
      if (await page.locator('.equip-picker').count()) {
        await page.getByRole('radio', { name: 'Poulie' }).click();
        await page.waitForTimeout(400);
      }
      await assertNoHOverflow(page, `${vp.prefix}-inexact`);
      await shot(page, `${vp.prefix}-session-inexact`);
    }

    await page.close();
  }
} finally {
  await browser.close();
}
