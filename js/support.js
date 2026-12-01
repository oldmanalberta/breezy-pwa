/* "Support the developer" in Settings.

   Apple only allows tips inside an iPhone app through its own in-app purchase
   (App Review guideline 3.1.1), so the two builds differ:
   - In the iPhone app, three tip buttons buy consumable in-app purchases
     through the TipJar plugin in AppDelegate.swift. Prices come from the App
     Store, already in the buyer's currency.
   - On the web, one button opens DONATE_URL. Never shown in the iPhone app,
     where an outside payment link gets the app rejected. Leave it empty and
     the web build hides the section. */

import { isNative, callNative } from './native.js';

export const DONATE_URL = '';

export const TIP_IDS = [
  'ca.oldmanalberta.breezy.tip.small',
  'ca.oldmanalberta.breezy.tip.medium',
  'ca.oldmanalberta.breezy.tip.large',
];
const TIP_NAMES = ['Small tip', 'Medium tip', 'Large tip'];

export async function initSupport(toast) {
  const box = document.querySelector('#support');
  const row = document.querySelector('#support-buttons');
  if (!box || !row) return;

  if (!isNative()) {
    if (!DONATE_URL) return;                       // nothing to offer yet
    row.innerHTML = `<a class="support-btn" href="${DONATE_URL}" target="_blank" rel="noopener">Donate to the developer</a>`;
    box.hidden = false;
    return;
  }

  let products = [];
  try {
    products = (await callNative('TipJar', 'products', { ids: TIP_IDS }))?.products ?? [];
  } catch (e) {
    console.warn('tip products unavailable', e);
  }
  if (!products.length) return;                    // App Store unreachable or tips not set up

  products.sort((a, b) => TIP_IDS.indexOf(a.id) - TIP_IDS.indexOf(b.id));
  row.innerHTML = products.map((p) =>
    `<button data-tip="${p.id}">${TIP_NAMES[TIP_IDS.indexOf(p.id)] ?? p.title}<em>${p.price}</em></button>`).join('');
  box.hidden = false;

  row.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-tip]');
    if (!btn || row.classList.contains('busy')) return;
    row.classList.add('busy');
    try {
      const { status } = await callNative('TipJar', 'purchase', { id: btn.dataset.tip });
      if (status === 'success') toast('Thank you for supporting Maple Weather!', 4000);
      else if (status === 'pending') toast('Your tip is waiting for approval.');
    } catch (err) {
      toast('The tip didn’t go through. Please try again.');
    } finally {
      row.classList.remove('busy');
    }
  });
}
