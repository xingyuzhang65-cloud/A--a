import { createReservationMocks, extraMockCustomers } from './reservationMocks';
import { findWaybillCandidates, linkedWaybillNumbers, linkedWaybills, resolveWaybillLinks, validateWaybillLinks, waybillKey } from './reservationWaybills';
import type { ReservationWaybill, ReservationWaybillLink } from './reservationWaybills';
import type { Waybill } from '../types';

export const statuses = ['已预约', '已完成', '已取消'] as const;
export type ReservationStatus = typeof statuses[number];
export const customers = ['演示客户 A', '演示客户 B', '演示客户 C', ...extraMockCustomers];
export const channels = ['美西海运', '英国专线', '欧洲铁路'];
export const warehouses = ['塘厦仓', '中山仓', '金华仓'];
export const salespeople = ['演示业务员 A', '演示业务员 B'];
export const operatingUnit = '安速货运';
const operator = '本地演示';

export const emptyDraft = {
  customer: '', channel: '', warehouse: '', volume: '', deliveryDate: '', salesperson: '',
  product: '', pieces: '', remark: '', waybillDraft: '', waybillLinks: [] as ReservationWaybillLink[],
};
export type ReservationDraft = typeof emptyDraft;
export type Reservation = Omit<ReservationDraft, 'volume' | 'pieces' | 'waybillDraft' | 'waybillLinks'> & {
  number: string;
  volume: number;
  pieces: number | null;
  pickedVolume: number;
  actualDate: string;
  status: ReservationStatus;
  submittedAt: string;
  submitter: string;
  logs: { action: string; time: string; operator: string }[];
  details: string[][];
  waybillLinks?: ReservationWaybillLink[];
  waybillSnapshots?: ReservationWaybill[];
};

export const detailColumns = [
  '运单号', '客户单号', '客户', '渠道', '件数', '收费重', '体积', '拣货方数',
  '主品名', '当前货站', '拣货货站', '创建时间', '拣货时间',
];

const sample: Reservation = {
  number: 'ASYL2611240001', customer: customers[0], channel: channels[0], warehouse: warehouses[0],
  volume: 2.5, deliveryDate: '2026-11-27', salesperson: salespeople[0], product: '演示配件', pieces: 4,
  remark: '本地示例预留单', pickedVolume: 0, actualDate: '', status: '已预约',
  submittedAt: '2026-11-24 10:00:00', submitter: operator, details: [],
  logs: [{ action: '新建预留单', time: '2026-11-24 10:00:00', operator }],
};
const initialOrders: Reservation[] = [
  sample,
  {
    ...sample, number: 'ASYL2611240002', customer: customers[1], channel: channels[1], warehouse: warehouses[1],
    deliveryDate: '2026-11-24', actualDate: '2026-11-24', volume: 1.2, pickedVolume: 1.2,
    status: '已完成', pieces: 2, remark: '示例货物已拣货',
    details: [['DEMO-WB-001', 'DEMO-REF-001', customers[1], channels[1], '2', '36', '1.2', '1.2',
      '演示配件', warehouses[1], warehouses[1], '2026-11-24 11:00:00', '2026-11-24 15:00:00']],
    logs: [{ action: '完成拣货', time: '2026-11-24 15:00:00', operator }, ...sample.logs],
  },
  {
    ...sample, number: 'ASYL2611240003', customer: customers[2], channel: channels[2], warehouse: warehouses[2],
    status: '已取消', remark: '示例预约已取消',
    logs: [{ action: '取消预留单', time: '2026-11-24 16:00:00', operator }, ...sample.logs],
  },
];

const mocks = createReservationMocks({ customers, channels, warehouses, salespeople });
export const reservationWaybillCatalog = mocks.catalog;

export function createReservationCatalog(waybills: Waybill[]): ReservationWaybill[] {
  const business = waybills.filter(waybill => waybill.waybillNo?.trim() && waybill.clientName?.trim()).map(waybill => {
    const number = waybill.waybillNo.trim();
    const customerNumber = waybill.customerOrderNo?.trim() ?? '';
    const customer = waybill.clientName.trim();
    return {
      id: `business:${waybill.id}`, number, customerNumber, customer, fbaNumber: waybill.fbaNo?.trim(),
      salesperson: waybill.salesman, merchandiser: waybill.merchandiser,
      detail: [number, customerNumber, customer, waybill.channel, '', '', '', '', waybill.productName,
        '', waybill.pickWarehouse || '', waybill.createTime, waybill.pickTime || ''],
      remark: '暂无拣货方数',
    };
  });
  return [...business, ...reservationWaybillCatalog];
}

export function reservationCatalogForOrder(catalog: ReservationWaybill[], order?: Reservation) {
  const snapshots = order?.waybillSnapshots;
  if (!snapshots?.length) return catalog;
  const historical = snapshots.filter(snapshot => !catalog.some(waybill =>
    waybillKey(waybill) === waybillKey(snapshot) && waybill.customer === order.customer));
  const historicalKeys = new Set(historical.map(waybillKey));
  return [...catalog.filter(waybill => !historicalKeys.has(waybillKey(waybill))), ...historical];
}

export const storageKey = 'ansu_reserved_warehouse_v1';

function migrateSavedWaybillNumbers(order: Reservation, catalog: ReservationWaybill[]): Reservation {
  if (!order.waybillLinks?.length) return order;
  const links = new Map<string, ReservationWaybillLink>();
  for (const link of order.waybillLinks) {
    const candidates = findWaybillCandidates(order.customer, link.number, catalog);
    // Preserve the selected identity when the stored alias was retired or renamed.
    const current = link.waybillNumbers.every(number => candidates.some(candidate => waybillKey(candidate) === number))
      ? [link]
      : link.waybillNumbers.map(key => ({ number: catalog.find(waybill => waybillKey(waybill) === key)?.number ?? link.number, waybillNumbers: [key] }));
    for (const entry of current) {
      const key = entry.number.toUpperCase();
      const previous = links.get(key);
      links.set(key, previous ? { ...previous, waybillNumbers: [...new Set([...previous.waybillNumbers, ...entry.waybillNumbers])] } : entry);
    }
  }
  return { ...order, waybillLinks: [...links.values()] };
}

export function loadReservations(catalog = reservationWaybillCatalog): Reservation[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (Array.isArray(saved)) {
      const existing = new Set(saved.map(order => order.number));
      return [...saved.map((order: Reservation) => migrateSavedWaybillNumbers(order, reservationCatalogForOrder(catalog, order))),
        ...mocks.orders.filter(order => !existing.has(order.number))];
    }
  } catch {
    // The examples remain available when browser storage cannot be read.
  }
  return [...initialOrders, ...mocks.orders];
}

export async function updateReservations(change: (orders: Reservation[]) => Reservation[], catalog = reservationWaybillCatalog) {
  const save = () => {
    const orders = change(loadReservations(catalog));
    try {
      localStorage.setItem(storageKey, JSON.stringify(orders));
    } catch {
      throw new Error('本地存储不可用，预留单未保存。');
    }
    return orders;
  };
  return navigator.locks ? navigator.locks.request(storageKey, save) : save();
}

function currentTime() {
  const date = new Date();
  const compactDay = date.toLocaleDateString('sv-SE').slice(2).replaceAll('-', '');
  return { time: date.toLocaleString('sv-SE'), prefix: `ASYL${compactDay}` };
}

function normalizeDraft(draft: ReservationDraft, label: string, catalog: ReservationWaybill[]) {
  const volume = Number(draft.volume);
  const pieces = draft.pieces.trim() ? Number(draft.pieces) : null;
  if (![draft.customer, draft.channel, draft.warehouse, draft.salesperson, draft.deliveryDate].every(value => value.trim())) {
    throw new Error(`${label}请填写客户、渠道、交仓地点及预计送仓时间。`);
  }
  if (!Number.isFinite(volume) || volume <= 0 || !/^\d+(\.\d{1,3})?$/.test(draft.volume)) {
    throw new Error(`${label}预留方数须大于 0，最多三位小数。`);
  }
  if (pieces !== null && (!Number.isSafeInteger(pieces) || pieces < 0)) {
    throw new Error(`${label}产品件数须为非负整数。`);
  }
  const dateTime = draft.deliveryDate.replace(' ', 'T');
  const date = new Date(`${dateTime.length === 10 ? `${dateTime}T00:00` : dateTime}Z`);
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(dateTime) ||
      !Number.isFinite(date.getTime()) || date.toISOString().slice(0, dateTime.length) !== dateTime) {
    throw new Error(`${label}请选择有效的预计送仓日期和时间。`);
  }
  if (draft.remark.length > 1000) throw new Error(`${label}备注最多支持 1000 字。`);
  const { waybillDraft, waybillLinks, ...fields } = draft;
  const links = resolveWaybillLinks(draft.customer, waybillDraft, waybillLinks, catalog);
  try {
    validateWaybillLinks(draft.customer, links, catalog);
  } catch (error) {
    throw new Error(`${label}${error instanceof Error ? error.message : '运单关联校验失败。'}`);
  }
  const waybillSnapshots = linkedWaybills(links, catalog).filter(waybill => waybill.id);
  return { ...fields, deliveryDate: dateTime.replace('T', ' '), waybillLinks: links, waybillSnapshots,
    product: draft.product.trim(), remark: draft.remark.trim(), volume, pieces };
}

const reservationKey = ({ customer, warehouse, channel }: ReservationDraft | Reservation) =>
  JSON.stringify([customer, warehouse, channel]);

export function getWaybillOwners(orders: Reservation[], editNumber?: string) {
  const owners = new Map<string, string>();
  for (const order of orders) {
    if (order.number === editNumber) continue;
    for (const number of linkedWaybillNumbers(order.waybillLinks)) {
      owners.set(number, `${order.number}（${order.status}）`);
    }
  }
  return owners;
}

export function saveDrafts(orders: Reservation[], drafts: ReservationDraft[], editNumber?: string,
  catalog = reservationWaybillCatalog): Reservation[] {
  const { time, prefix } = currentTime();
  const current = editNumber ? orders.find(order => order.number === editNumber && order.status === '已预约') : undefined;
  if (editNumber && !current) throw new Error('该预留单已变更，请刷新后重试。');
  const availableWaybills = reservationCatalogForOrder(catalog, current);
  const activeKeys = new Set(orders.filter(order => order.status === '已预约' && order.number !== editNumber).map(reservationKey));
  const waybillOwners = getWaybillOwners(orders, editNumber);
  const normalized = drafts.map((draft, index) => {
    const label = drafts.length > 1 ? `第 ${index + 1} 行：` : '';
    const data = normalizeDraft(draft, label, availableWaybills);
    const key = reservationKey(draft);
    if (activeKeys.has(key)) throw new Error(`${label}该客户在相同仓库和渠道下已有一条已预约预留单。`);
    activeKeys.add(key);
    for (const waybill of linkedWaybills(data.waybillLinks, availableWaybills)) {
      const key = waybillKey(waybill);
      const owner = waybillOwners.get(key);
      if (owner) throw new Error(`${label}运单 ${waybill.number} 已关联预留单 ${owner}，不可重复预留。`);
      waybillOwners.set(key, `本批第 ${index + 1} 行（待保存）`);
    }
    return data;
  });

  if (current) {
    if (normalized[0].volume < current.pickedVolume) throw new Error('预留方数不能小于已拣货方数。');
    const logs = [{ action: '编辑预留单', time, operator }, ...current.logs];
    return orders.map(order => order === current ? { ...order, ...normalized[0], logs } : order);
  }

  let sequence = Math.max(0, ...orders.filter(order => order.number.startsWith(prefix))
    .map(order => Number(order.number.slice(prefix.length))));
  const created = normalized.map(data => ({
    ...data, number: `${prefix}${String(++sequence).padStart(4, '0')}`, status: '已预约' as const,
    actualDate: '', pickedVolume: 0, submittedAt: time, submitter: operator, details: [],
    logs: [{ action: '新建预留单', time, operator }],
  }));
  return [...created, ...orders];
}

export function cancelReservations(orders: Reservation[], numbers: string[]): Reservation[] {
  const selected = new Set(numbers);
  if (orders.filter(order => selected.has(order.number) && order.status === '已预约').length !== selected.size) {
    throw new Error('部分预留单状态已变更，请重新勾选。');
  }
  const { time } = currentTime();
  return orders.map(order => selected.has(order.number) ? {
    ...order, status: '已取消', logs: [{ action: '取消预留单', time, operator }, ...order.logs],
  } : order);
}

export const remainingVolume = (order: Reservation) => Number((order.volume - order.pickedVolume).toFixed(3));
