import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import {
  cancelReservations, channels, createReservationCatalog, customers, emptyDraft, loadReservations, salespeople,
  reservationCatalogForOrder, reservationWaybillCatalog, saveDrafts, storageKey, updateReservations, warehouses,
} from './reservationData';
import {
  findWaybillCandidates, matchesReservedWaybill, reservedPickingVolume, resolveWaybillLinks,
} from './reservationWaybills';
import type { ReservationWaybill } from './reservationWaybills';
import { INITIAL_WAYBILLS } from '../data';

async function withReservationStorage(run: () => void | Promise<void>) {
  const dom = new JSDOM('', { url: 'http://localhost/' });
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: dom.window.localStorage, configurable: true });
  try {
    await run();
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else Reflect.deleteProperty(globalThis, 'navigator');
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
    dom.window.close();
  }
}

test('duplicate batch writes are atomic, and saved reservations keep their numbers and logs', async () => {
  await withReservationStorage(async () => {
    const draft = {
      ...emptyDraft, customer: customers[1], channel: channels[0], warehouse: warehouses[0],
      salesperson: salespeople[1], volume: '2.345', pieces: '3', deliveryDate: '2026-12-01',
    };
    await assert.rejects(updateReservations(orders => saveDrafts(orders, [draft, draft])), /第 2 行.*已有一条/);
    assert.equal(localStorage.getItem(storageKey), null);

    const otherDraft = { ...draft, warehouse: warehouses[1] };
    const [first, second] = await updateReservations(orders => saveDrafts(orders, [draft, otherDraft]));
    assert.match(first.number, /^ASYL\d{10}$/);
    assert.notEqual(first.number, second.number);
    assert.equal(loadReservations()[0].volume, 2.345);

    await updateReservations(orders => saveDrafts(orders, [{ ...draft, product: '测试配件' }], first.number));
    assert.equal(loadReservations()[0].logs[0].action, '编辑预留单');
    await updateReservations(orders => cancelReservations(orders, [first.number]));
    const [cancelled, remaining] = loadReservations();
    assert.equal(cancelled.status, '已取消');
    assert.equal(cancelled.logs[0].action, '取消预留单');
    assert.equal(remaining.status, '已预约');

    await updateReservations(orders => saveDrafts(orders, [draft]));
    assert.notEqual(loadReservations()[0].number, first.number);
  });
});

test('waybill aliases resolve by customer, preserve explicit selections, and count each waybill once', () => {
  const firstDetail = ['SYSTEM-101', 'CLIENT-501', '客户甲', '渠道', '1', '10', '1.5', '1.25', '商品', '', '', '', ''];
  const catalog: ReservationWaybill[] = [
    { number: 'SYSTEM-101', customerNumber: 'CLIENT-501', customer: '客户甲', detail: firstDetail },
    { number: 'SYSTEM-102', customerNumber: 'CLIENT-501', customer: '客户甲', detail: [] },
    { number: 'SYSTEM-103', customerNumber: 'CLIENT-501', customer: '客户乙', detail: [] },
  ];
  const [first, second] = catalog;

  assert.deepEqual(findWaybillCandidates('客户甲', 'client-501', catalog), [first, second]);
  assert.deepEqual(findWaybillCandidates('客户甲', 'FBA-SHARED', catalog), []);
  assert.deepEqual(findWaybillCandidates('客户甲', 'SYSTEM-103', catalog), []);
  assert.deepEqual(resolveWaybillLinks('客户甲', 'CLIENT-501', [], catalog)[0].waybillNumbers, []);

  const selections = [{ number: 'CLIENT-501', waybillNumbers: [first.number] }];
  const links = resolveWaybillLinks('客户甲', 'client-501，\nSYSTEM-101; system-101', selections, catalog);
  assert.equal(links.length, 2);
  assert.ok(links.every(link => link.waybillNumbers.length === 1 && link.waybillNumbers[0] === first.number));
  assert.equal(reservedPickingVolume(links, catalog), 1.25);

  assert.ok(matchesReservedWaybill(selections, 'client-50', catalog));
  assert.ok(matchesReservedWaybill(selections, 'unmatched, client-501', catalog));
  assert.ok(matchesReservedWaybill(selections, 'unmatched\nSYSTEM-101', catalog));
  assert.equal(matchesReservedWaybill(selections, 'FBA-SHARED', catalog), false);
  assert.equal(matchesReservedWaybill(selections, 'unmatched, client-50', catalog), false);
  assert.equal(matchesReservedWaybill(selections, second.number, catalog), false);
});

test('save validates waybill choices and prevents the same waybill in an atomic batch or another order', async () => {
  await withReservationStorage(async () => {
    const draft = {
      ...emptyDraft, customer: customers[1], channel: channels[0], warehouse: warehouses[0],
      salesperson: salespeople[0], volume: '2', pieces: '3', deliveryDate: '2026-12-01',
    };
    const catalog = reservationWaybillCatalog;
    const waybill = catalog.find(item => item.customer === draft.customer && item.customerNumber &&
      findWaybillCandidates(draft.customer, item.customerNumber, catalog).length === 1);
    assert.ok(waybill);
    const byNumber = { ...draft, waybillDraft: waybill.number };
    const byAlias = { ...draft, warehouse: warehouses[1], waybillDraft: waybill.customerNumber };
    const ambiguous = catalog.find(item => item.customerNumber &&
      findWaybillCandidates(item.customer, item.customerNumber, catalog).length > 1);
    assert.ok(ambiguous);

    assert.throws(() => saveDrafts([], [{ ...draft, waybillDraft: 'NO-MOCK-MATCH' }]), /未匹配/);
    assert.throws(() => saveDrafts([], [{ ...draft, customer: '演示客户 A', waybillDraft: 'FBA-MOCK-GROUP-01' }]), /未匹配/);
    assert.throws(() => saveDrafts([], [{ ...draft, customer: ambiguous.customer, waybillDraft: ambiguous.customerNumber }]), /选择|勾选/);
    await assert.rejects(updateReservations(() => saveDrafts([], [byNumber, byAlias])), /关联.*预留|重复预留/);
    assert.equal(localStorage.getItem(storageKey), null);

    const [created] = saveDrafts([], [byNumber]);
    assert.deepEqual(created.waybillLinks, [{ number: waybill.number, waybillNumbers: [waybill.number] }]);
    const [edited] = saveDrafts([created], [{ ...byNumber, remark: '保留原运单关联' }], created.number);
    assert.deepEqual(edited.waybillLinks, created.waybillLinks);
    for (const status of ['已预约', '已完成', '已取消'] as const) {
      assert.throws(() => saveDrafts([{ ...edited, status }], [byAlias]), /关联.*预留|重复预留/);
    }
  });
});

test('new mock reservations fill all status tabs and preserve saved legacy records', async () => {
  await withReservationStorage(async () => {
    const fresh = loadReservations();
    assert.equal(fresh.filter(order => order.status === '已预约').length, 12);
    assert.equal(fresh.filter(order => order.status === '已完成').length, 44);
    assert.equal(fresh.filter(order => order.status === '已取消').length, 95);
    assert.equal(new Set(fresh.map(order => order.number)).size, fresh.length);

    const [first, completed, cancelled] = fresh;
    const savedOrder = { ...first, remark: '保留的旧备注', status: '已取消' };
    const userOrder = { ...first, number: 'LOCAL-RESERVATION', remark: '保留的用户记录', waybillLinks: [
      { number: 'FBA-MOCK-GROUP-01', waybillNumbers: ['DEMO-WB-A1', 'DEMO-WB-A2'] },
      { number: 'DEMO-WB-A1', waybillNumbers: ['DEMO-WB-A1'] },
    ] };
    localStorage.setItem(storageKey, JSON.stringify([userOrder, savedOrder, completed, cancelled]));

    const restored = loadReservations();
    assert.equal(restored.length, fresh.length + 1);
    assert.ok(restored.some(order => order.number === userOrder.number && order.remark === userOrder.remark));
    const migrated = restored.find(order => order.number === userOrder.number)!;
    assert.deepEqual(migrated.waybillLinks, [
      { number: 'DEMO-WB-A1', waybillNumbers: ['DEMO-WB-A1'] },
      { number: 'DEMO-WB-A2', waybillNumbers: ['DEMO-WB-A2'] },
    ]);
    assert.ok(matchesReservedWaybill(migrated.waybillLinks, 'demo-wb-a2', reservationWaybillCatalog));
    assert.equal(matchesReservedWaybill(migrated.waybillLinks, 'FBA-MOCK-GROUP-01', reservationWaybillCatalog), false);
    assert.ok(restored.some(order => order.number === savedOrder.number &&
      order.remark === savedOrder.remark && order.status === savedOrder.status));
    assert.equal(new Set(restored.map(order => order.number)).size, restored.length);
    assert.deepEqual(loadReservations(), restored);
  });
});

test('business waybills stay linked by identity across renames and retain historical details', async () => {
  await withReservationStorage(async () => {
    const business = { ...INITIAL_WAYBILLS[0], customerOrderNo: 'REF-BUSINESS' };
    const catalog = createReservationCatalog([business]);
    const draft = { ...emptyDraft, customer: business.clientName, channel: business.channel, warehouse: warehouses[0],
      salesperson: business.salesman, volume: '2', deliveryDate: '2026-12-01', waybillDraft: business.waybillNo };
    assert.throws(() => saveDrafts([], [{ ...draft, customer: customers[0] }], undefined, catalog), /未匹配/);
    assert.throws(() => saveDrafts([], [{ ...draft, waybillDraft: business.fbaNo }], undefined, catalog), /未匹配/);
    await updateReservations(orders => saveDrafts(orders, [draft], undefined, catalog), catalog);

    const renamed = { ...business, waybillNo: 'ANSU-RENAMED' };
    const updatedCatalog = createReservationCatalog([renamed]);
    const [order] = loadReservations(updatedCatalog);
    assert.deepEqual(order.waybillLinks, [{ number: renamed.waybillNo, waybillNumbers: [`business:${business.id}`] }]);
    assert.throws(() => saveDrafts([order], [{ ...draft, warehouse: warehouses[1], waybillDraft: business.customerOrderNo }], undefined, updatedCatalog), /重复预留/);

    const [historical] = loadReservations(createReservationCatalog([]));
    const historicalCatalog = reservationCatalogForOrder(reservationWaybillCatalog, historical);
    assert.ok(matchesReservedWaybill(historical.waybillLinks, business.waybillNo, historicalCatalog));
    assert.equal(reservedPickingVolume(historical.waybillLinks, historicalCatalog), 0);
  });
});
