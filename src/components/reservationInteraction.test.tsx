import assert from 'node:assert/strict';
import { test } from 'node:test';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import ReservedWarehouse from './ReservedWarehouse';
import { loadReservations, reservationWaybillCatalog } from './reservationData';
import { INITIAL_WAYBILLS } from '../data';

test('the warehouse screen wires waybill search, details, editing, and independent batch cards', async () => {
  const dom = new JSDOM('<div id="host"></div>', { url: 'http://localhost:4246/' });
  // jsdom renders dialog elements but does not implement their native open/close methods.
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  const globals = {
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value });
  const { createRoot } = await import('react-dom/client');
  const host = document.getElementById('host')!;
  const root = createRoot(host);
  const button = (name: string, scope: ParentNode = host) => {
    const node = [...scope.querySelectorAll('button')].find(element => element.textContent?.trim() === name);
    assert.ok(node, `missing button ${name}`);
    return node;
  };
  const click = (element: HTMLElement) => act(async () => element.click());
  const setValue = (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => act(async () => {
    const prototype = Object.getPrototypeOf(element);
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new dom.window.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const dialog = () => host.querySelector('dialog[open]')!;
  const closeDialog = async () => click(dialog().querySelector('button[aria-label="关闭弹窗"]')!);
  const business = { ...INITIAL_WAYBILLS[0], customerOrderNo: 'CUSTOMER-REF-101' };

  try {
    await act(async () => root.render(<ReservedWarehouse waybills={[business]} />));
    assert.match(host.textContent!, /已预约 \(12\).*已完成 \(44\).*已取消 \(95\)/);
    const order = loadReservations().find(item => item.status === '已预约' && item.pickedVolume > 0 && item.waybillLinks?.length)!;
    const stored = order.waybillLinks![0];
    const waybill = reservationWaybillCatalog.find(item => item.number === stored.waybillNumbers[0])!;
    await setValue(host.querySelector('.rw-waybill-search')!, waybill.customerNumber.toLowerCase());
    assert.ok(host.querySelector<HTMLElement>('#rw-extra-filters')!.hidden);
    await click(button('展开'));
    assert.equal(host.querySelector<HTMLElement>('#rw-extra-filters')!.hidden, false);
    await setValue(host.querySelector('input[aria-label="国内送仓开始日期"]')!, '2026-12-31');
    await setValue(host.querySelector('input[aria-label="国内送仓结束日期"]')!, '2026-12-01');
    await click(button('收起'));
    await click(button('查询'));
    assert.match(host.querySelector('[role="alert"]')!.textContent!, /开始日期不能晚于结束日期/);
    assert.equal(host.querySelector<HTMLElement>('#rw-extra-filters')!.hidden, false);
    await click(button('重置'));
    await setValue(host.querySelector('.rw-waybill-search')!, waybill.customerNumber.toLowerCase());
    await click(button('收起'));
    await click(button('查询'));
    const rows = host.querySelectorAll<HTMLTableRowElement>('tbody tr');
    assert.equal(rows.length, 1);
    assert.match(rows[0].textContent!, new RegExp(order.number));

    await click(button('明细', rows[0]));
    assert.equal(dialog().getAttribute('aria-label'), '拣货明细');
    assert.match(dialog().textContent!, /普通匹配/);
    assert.match(dialog().textContent!, /预留运单拣货方数/);
    assert.match(dialog().textContent!, new RegExp(waybill.number));
    await closeDialog();

    await click(button('编辑', rows[0]));
    assert.ok(dialog().classList.contains('rw-edit-modal'));
    assert.match(dialog().textContent!, new RegExp(stored.number));
    assert.equal(dialog().querySelector<HTMLSelectElement>('#rw-form-salesperson')!.value, order.salesperson);
    assert.equal(dialog().querySelector<HTMLInputElement>('#rw-form-product')!.value, order.product);
    assert.equal(dialog().querySelector('.rw-waybill-field')?.nextElementSibling?.classList.contains('rw-remark'), true);
    await setValue(dialog().querySelector('.rw-remark textarea')!, '编辑后保留运单');
    await click(button('保存', dialog()));
    assert.equal(host.querySelector('dialog[open]'), null);
    const edited = loadReservations().find(item => item.number === order.number)!;
    assert.equal(edited.remark, '编辑后保留运单');
    assert.deepEqual(edited.waybillLinks, order.waybillLinks);
    await click(button('重置'));

    await click(button('新增预留'));
    assert.ok(dialog().classList.contains('rw-create-modal'));
    assert.equal(dialog().classList.contains('rw-drawer'), false);
    assert.equal(dialog().getAttribute('aria-label'), '新建预留单');
    const createForm = dialog().querySelector('form')!;
    const [customer, channel, warehouse, salesperson] = createForm.querySelectorAll('select');
    await setValue(customer, '演示客户 A');
    await setValue(channel, '英国专线');
    await setValue(warehouse, '中山仓');
    await setValue(salesperson, '演示业务员 A');
    await setValue(createForm.querySelector('input[type="datetime-local"]')!, '2026-12-04T14:30');
    await setValue(createForm.querySelector('input[type="number"]')!, '1.75');
    await setValue(createForm.querySelector('textarea[id^="reserved-waybill-numbers-"]')!, 'DEMO-WB-A1');
    await click(button('提交', createForm));
    assert.equal(host.querySelector('dialog[open]'), null);
    assert.deepEqual(loadReservations()[0].waybillLinks, [{ number: 'DEMO-WB-A1', waybillNumbers: ['DEMO-WB-A1'] }]);

    await click(button('批量预留'));
    assert.ok(dialog().classList.contains('rw-batch-drawer'));
    const cards = () => dialog().querySelectorAll<HTMLFieldSetElement>('.rw-batch-card');
    const customerSelect = (card: HTMLFieldSetElement) => card.querySelector<HTMLSelectElement>('select[aria-label="客户"]')!;
    await setValue(customerSelect(cards()[0]), '演示客户 A');
    await click(button('新增', dialog()));
    assert.equal(cards().length, 2);
    assert.equal(customerSelect(cards()[1]).value, '');
    await setValue(customerSelect(cards()[1]), '演示客户 B');
    assert.equal(customerSelect(cards()[0]).value, '演示客户 A');
    const editors = dialog().querySelectorAll<HTMLTextAreaElement>('textarea[id^="reserved-waybill-numbers-"]');
    assert.equal(editors.length, 2);
    assert.notEqual(editors[0].id, editors[1].id);
    const paste = new dom.window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'DEMO-REF-A1' } });
    await act(async () => { editors[0].dispatchEvent(paste); });
    const tag = dialog().querySelector<HTMLButtonElement>('button[aria-label="查看编号 DEMO-REF-A1 关联信息"]')!;
    await click(tag);
    assert.equal(dialog().querySelector('.rw-waybill-candidates')!.parentElement, dialog());
    assert.equal(dialog().querySelectorAll('input[aria-label^="关联运单 DEMO-WB-A"]').length, 2);
    assert.ok(dialog().querySelector<HTMLInputElement>('input[aria-label="关联运单 DEMO-WB-A1"]')!.disabled);
    await click(dialog().querySelector('input[aria-label="关联运单 DEMO-WB-A2"]')!);
    assert.match(tag.closest('span')!.className, /is-linked/);
    assert.equal(editors[1].closest('.rw-batch-card')!.querySelectorAll('.rw-waybill-tag').length, 0);
    await click(button('新增', dialog()));
    await click(dialog().querySelector('button[aria-label="删除第 3 条预留单"]')!);
    assert.equal(cards().length, 2);
    const fillCard = async (card: HTMLFieldSetElement, channel: string, warehouse: string, remark: string) => {
      await setValue(card.querySelector('select[aria-label="渠道"]')!, channel);
      await setValue(card.querySelector('select[aria-label="预留仓位"]')!, warehouse);
      await setValue(card.querySelector('select[aria-label="业务员"]')!, '演示业务员 A');
      await setValue(card.querySelector('input[aria-label="预留方数"]')!, '1.8');
      await setValue(card.querySelector('input[type="datetime-local"]')!, '2026-12-04T09:00');
      await setValue(card.querySelector('textarea[aria-label="备注"]')!, remark);
    };
    await fillCard(cards()[0], '英国专线', '金华仓', '批量第一条');
    await fillCard(cards()[1], '欧洲铁路', '塘厦仓', '批量第二条');
    await click(button('提交', dialog()));
    assert.equal(host.querySelector('dialog[open]'), null);
    const batchSaved = loadReservations().filter(item => item.remark.startsWith('批量第'));
    assert.equal(batchSaved.length, 2);
    assert.equal(batchSaved.find(item => item.remark === '批量第二条')!.customer, '演示客户 B');
    assert.deepEqual(batchSaved.find(item => item.remark === '批量第一条')!.waybillLinks,
      [{ number: 'DEMO-REF-A1', waybillNumbers: ['DEMO-WB-A2'] }]);

    await click(button('新增预留'));
    const businessForm = dialog().querySelector('form')!;
    const [businessCustomer, businessChannel, businessWarehouse] = businessForm.querySelectorAll('select');
    await setValue(businessCustomer, business.clientName);
    await setValue(businessChannel, business.channel);
    await setValue(businessWarehouse, '塘厦仓');
    await setValue(businessForm.querySelector('input[type="datetime-local"]')!, '2026-12-04T16:45');
    await setValue(businessForm.querySelector('input[type="number"]')!, '2.5');
    const editor = businessForm.querySelector<HTMLTextAreaElement>('textarea[id^="reserved-waybill-numbers-"]')!;
    await setValue(editor, business.waybillNo);
    await act(async () => editor.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    await click(businessForm.querySelector('.rw-waybill-tag-number')!);
    const popup = dialog().querySelector('.rw-waybill-candidates')!;
    assert.match(popup.textContent!, /识别成功，可关联/);
    assert.deepEqual([...popup.querySelectorAll('dl dd')].map(item => item.textContent), [business.waybillNo, business.customerOrderNo, business.fbaNo]);
    await click(popup.querySelector('button[aria-label="关闭编号详情"]')!);
    assert.equal(dialog().querySelector('.rw-waybill-candidates'), null);
    await click(button('提交', businessForm));
    assert.equal(host.querySelector('dialog[open]'), null);
    const saved = loadReservations()[0];
    assert.equal(saved.salesperson, business.salesman);
    assert.equal(saved.deliveryDate, '2026-12-04 16:45');
    assert.deepEqual(saved.waybillLinks, [{ number: business.waybillNo, waybillNumbers: [`business:${business.id}`] }]);

    await setValue(host.querySelector('.rw-waybill-search')!, business.customerOrderNo);
    await click(button('查询'));
    const businessRow = host.querySelector('tbody tr')!;
    assert.match(businessRow.textContent!, new RegExp(business.waybillNo));
    await click(button('明细', businessRow));
    assert.match(dialog().textContent!, new RegExp(business.productName.split(' ')[0]));
    assert.match(dialog().textContent!, /暂无拣货方数/);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  }
});
