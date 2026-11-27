import type { Reservation } from './reservationData';
import type { ReservationWaybill } from './reservationWaybills';

export const extraMockCustomers = ['演示客户 D', '演示客户 E', '演示客户 F', '演示客户 G', '演示客户 H', '演示客户 I'];

type MockOptions = {
  customers: string[];
  channels: string[];
  warehouses: string[];
  salespeople: string[];
};

type MockWaybillOptions = {
  suffix: string;
  customerNumber?: string;
  customer: string;
  channel: string;
  warehouse: string;
  product: string;
  pieces: number;
  volume: number;
  pickedVolume: number;
  createdAt: string;
  pickedAt: string;
  remark?: string;
};

const products = ['演示配件', '收纳用品', '家居灯饰', '运动用品', '办公耗材', '厨房用具', '包装材料', '宠物用品'];
const cancellationReasons = ['客户调整发货计划', '取消本次仓位预约', '改走其他渠道', '本批货物延期送仓'];
const statusGroups = [
  { status: '已预约', count: 11 },
  { status: '已完成', count: 43 },
  { status: '已取消', count: 94 },
] satisfies { status: Reservation['status']; count: number }[];

const pad = (number: number, length = 2) => String(number).padStart(length, '0');
const mockDay = (day: number) => new Date(Date.UTC(2026, 10, day)).toISOString().slice(0, 10);
const precision = (volume: number) => Number(volume.toFixed(3));

function createMockWaybill({
  suffix, customerNumber = `DEMO-REF-${suffix}`, customer, channel, warehouse, product, pieces, volume, pickedVolume, createdAt, pickedAt, remark,
}: MockWaybillOptions): ReservationWaybill {
  const number = `DEMO-WB-${suffix}`;
  return {
    number, customerNumber, customer, remark,
    detail: [number, customerNumber, customer, channel, String(pieces), String(Math.round(volume * 167)),
      String(volume), String(pickedVolume), product, warehouse, pickedAt ? warehouse : '', createdAt, pickedAt],
  };
}

export function createReservationMocks({ customers, channels, warehouses, salespeople }: MockOptions): {
  orders: Reservation[];
  catalog: ReservationWaybill[];
} {
  const catalog = customers.flatMap((customer, customerIndex) => [0, 1, 2].map(kind => {
    const channel = channels[(customerIndex + kind) % channels.length];
    const warehouse = warehouses[(customerIndex + kind) % warehouses.length];
    const volume = precision(0.786 + customerIndex * 0.26 + kind * 0.45);
    const suffix = `${String.fromCharCode(65 + customerIndex)}${kind + 1}`;
    return createMockWaybill({
      suffix, customerNumber: customerIndex === 0 && kind === 1 ? 'DEMO-REF-A1' : undefined, customer, channel, warehouse,
      product: products[(customerIndex + kind) % products.length], pieces: 8 + customerIndex + kind * 4, volume,
      pickedVolume: [0, precision(volume / 2), volume][kind], createdAt: `${mockDay(20 + kind)} 09:15:00`,
      pickedAt: kind ? `${mockDay(21 + kind)} 14:35:00` : '',
      remark: ['待拣货回传', '分批拣货中', '拣货已完成'][kind],
    });
  }));

  const bookingCustomers = customers.slice(3);
  const orders: Reservation[] = [];
  for (const { status, count } of statusGroups) {
    const booked = status === '已预约';
    const completed = status === '已完成';
    for (let index = 0; index < count; index++) {
      const serial = orders.length + 4;
      const customer = booked ? bookingCustomers[index % bookingCustomers.length] : customers[index % customers.length];
      const lane = booked ? index % bookingCustomers.length + Math.floor(index / bookingCustomers.length) : index + Math.floor(index / 3);
      const channel = channels[lane % channels.length];
      const warehouse = warehouses[(lane + (booked ? 0 : 1)) % warehouses.length];
      const salesperson = salespeople[(index + Number(completed)) % salespeople.length];
      const submittedDay = booked ? 23 - index : 21 - index % 20;
      const submittedDate = mockDay(submittedDay);
      const submittedAt = `${submittedDate} ${pad(9 + index % 8)}:${pad(index * 13 % 60)}:00`;
      const number = `ASYL${submittedDate.slice(2).replaceAll('-', '')}${pad(serial, 4)}`;
      const deliveryDate = mockDay(booked ? 26 + index : submittedDay + 2);
      const pickedSome = booked && index % 4 === 1;
      const actualDate = completed ? mockDay(submittedDay + 2 + index % 2) : pickedSome ? mockDay(24) : '';
      const volume = precision(0.742 + (serial * 971 % 8750) / 1000);
      const pickedVolume = completed ? volume : pickedSome ? precision(volume * 0.35) : 0;
      const pieces = 2 + (index * 5 % 47);
      const product = products[index % products.length];
      const details = pickedVolume > 0 ? [createMockWaybill({
        suffix: `ORD-${pad(serial, 3)}`, customer, channel, warehouse, product, pieces, volume,
        pickedVolume, createdAt: `${submittedDate} 17:10:00`, pickedAt: `${actualDate} 14:00:00`,
      }).detail] : [];

      const logs = [{ action: '新建预留单', time: submittedAt, operator: salesperson }];
      if (completed || pickedSome) {
        logs.unshift({ action: completed ? '完成拣货' : '部分拣货', time: `${actualDate} 14:00:00`, operator: '演示仓库' });
      }
      if (status === '已取消') {
        logs.unshift({ action: '取消预留单', time: `${mockDay(submittedDay + 1)} 11:30:00`, operator: salesperson });
      }
      const remark = completed ? '已完成送仓及拣货' : status === '已取消' ? cancellationReasons[index % cancellationReasons.length] :
        pickedSome ? '已提前送仓，分批拣货' : index % 3 === 0 ? '请提前联系仓库' : '';
      const order: Reservation = {
        number, customer, channel, warehouse, volume, deliveryDate, salesperson, product, pieces, remark,
        pickedVolume, actualDate, status, submittedAt, submitter: salesperson, logs, details,
      };

      if ((booked && index < 3) || (completed && index < customers.length)) {
        const linkedVolume = precision(volume / 5);
        const linkedPickedVolume = booked && index === 0 ? 0 : booked && index === 1 ? precision(linkedVolume / 2) : linkedVolume;
        const waybill = createMockWaybill({
          suffix: `RES-${pad(serial, 3)}`, customer, channel, warehouse, product, pieces: Math.ceil(pieces / 2),
          volume: linkedVolume, pickedVolume: linkedPickedVolume, createdAt: `${submittedDate} 17:20:00`,
          pickedAt: linkedPickedVolume ? `${actualDate || mockDay(24)} 15:05:00` : '',
          remark: linkedPickedVolume === 0 ? '待拣货回传' : linkedPickedVolume < linkedVolume ? '已回传部分拣货' : '已完成拣货',
        });
        catalog.push(waybill);
        const enteredNumber = index % 2 ? waybill.customerNumber : waybill.number;
        order.waybillLinks = [{ number: enteredNumber, waybillNumbers: [waybill.number] }];
      }
      orders.push(order);
    }
  }
  return { orders, catalog };
}
