import assert from 'node:assert/strict';
import { test } from 'node:test';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { INITIAL_WAYBILLS } from '../data';
import WaybillTable from './WaybillTable';

test('the waybill number copies directly, with text selection when clipboard access is denied', async () => {
  const dom = new JSDOM('<div id="host"></div>', { url: 'http://localhost:4246/' });
  const copied: string[] = [];
  let clipboardDenied = false;
  Object.defineProperty(dom.window.navigator, 'clipboard', { value: {
    async writeText(value: string) {
      if (clipboardDenied) throw new Error('Clipboard unavailable');
      copied.push(value);
    },
  } });

  const globals = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value });
  const { createRoot } = await import('react-dom/client');
  const host = document.getElementById('host')!;
  const root = createRoot(host);
  const waybill = INITIAL_WAYBILLS[0];
  const noop = () => {};

  try {
    await act(async () => root.render(<WaybillTable waybills={[waybill]} selectedIds={[]} setSelectedIds={noop}
      onEdit={noop} onDelete={noop} onBulkUpdateStatus={noop} onBulkUpdateTradeMode={noop} onBulkUpdateRemark={noop}
      onOpenStats={noop} currentStatusTab="全部" setCurrentStatusTab={noop} onMakeInvoice={noop} />));

    const copy = host.querySelector<HTMLButtonElement>(`button[aria-label="复制运单号 ${waybill.waybillNo}"]`)!;
    await act(async () => copy.click());
    assert.deepEqual(copied, [waybill.waybillNo]);
    assert.equal(copy.title, '已复制');

    const number = host.querySelector<HTMLElement>('[title="双击复制运单号"]')!;
    await act(async () => { number.dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true })); });
    assert.deepEqual(copied, [waybill.waybillNo, waybill.waybillNo]);
    assert.equal(host.querySelector('h3'), null);

    clipboardDenied = true;
    await act(async () => copy.click());
    assert.equal(window.getSelection()!.toString(), waybill.waybillNo);
    assert.match(host.textContent!, /已选中，按 Ctrl\+C 复制/);

    const row = number.closest('tr')!;
    await act(async () => { row.dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true })); });
    assert.match(host.querySelector('h3')!.textContent!, /查看/);
    assert.equal(host.querySelectorAll(`button[aria-label="复制运单号 ${waybill.waybillNo}"]`).length, 2);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  }
});
