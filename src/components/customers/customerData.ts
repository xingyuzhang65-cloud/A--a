export const customerOptions = {
  unit: ['深圳安速', '广州安速', '苏州安速', '东莞安速', '厦门安速', '义乌安速'],
  follower: ['跟单一组', '跟单二组', '跟单三组'],
  sales: ['销售一组', '销售二组', '销售三组'],
  finance: ['财务一组', '财务二组'],
  credit: ['现结', '月结'],
  hold: ['停用', '启用'],
  level: ['普通客户', '重点客户'],
  billingPoint: ['拣货时间', '发货时间'],
  showRates: ['是', '否'],
  contract: ['未签订', '已签订'],
} as const;

export const defaultCustomerSourceOptions = ['展会', '活动', '陌拜', '转介绍', '小红书', '抖音', '视频号', '其他'] as const;

export function normalizeCustomerSourceOptions(text: string): string[] {
  return [...new Set(text.split(/\r\n|\n|\r/).map(line => line.trim()).filter(Boolean))];
}

export function canSaveCustomerSource(source: string, options: readonly string[], originalSource?: string): boolean {
  return source === originalSource || (source !== '' && options.includes(source));
}

export interface CustomerContact {
  name: string;
  phone: string;
  address: string;
  email: string;
}

export interface CustomerAttachment {
  id: string;
  name: string;
  url?: string;
}

export interface CustomerFields {
  shortName: string;
  unit: string;
  follower: string;
  sales: string;
  credit: string;
  hold: string;
  finance: string;
  level: string;
  source: string;
  sourceNote: string;
  billingPoint: string;
  showRates: string;
  contract: string;
  company: string;
  legalRepresentative: string;
  address: string;
  licenseNumber: string;
  attachments: CustomerAttachment[];
  chatName: string;
  contacts: CustomerContact[];
  sender: string;
  overseasContact: string;
}

export const emptyContact: CustomerContact = { name: '', phone: '', address: '', email: '' };
export const emptyCustomer: CustomerFields = {
  shortName: '', unit: '', follower: '', sales: '', credit: '现结', hold: '停用',
  finance: '', level: '普通客户', source: '', sourceNote: '',
  billingPoint: '拣货时间', showRates: '是', contract: '未签订',
  company: '', legalRepresentative: '', address: '', licenseNumber: '', attachments: [],
  chatName: '', contacts: [emptyContact], sender: '', overseasContact: '',
};

export interface CustomerRecord extends CustomerFields {
  id: string;
  code: string;
  groupId: string;
  statementTemplate: string;
  login: string;
  service: string;
  openedBy: string;
  openedAt: string;
  firstShipment: string;
  lastShipment: string;
  updatedBy: string;
  updatedAt: string;
  status: '未开户' | '启用' | '停用';
  contractEnd: string;
  creditStatus: string;
  contractRemaining: string;
  logs: { message: string; time: string }[];
}

export interface CustomerGroup {
  id: string;
  name: string;
}

export interface CustomerStore {
  records: CustomerRecord[];
  groups: CustomerGroup[];
  hiddenColumns: string[];
  sourceOptions: string[];
}

export const customerStorageKey = 'ans_customer_management_v1';
export const customerOperator = '本地操作员';

export type CustomerColumnKey = Exclude<keyof CustomerRecord, 'logs' | 'contacts' | 'attachments'>;

export const customerColumns: { key: CustomerColumnKey; title: string; width: number }[] = [
  { key: 'groupId', title: '客户组名称', width: 126 },
  { key: 'company', title: '公司名称', width: 184 },
  { key: 'shortName', title: '客户简称', width: 120 },
  { key: 'level', title: '客户等级', width: 104 },
  { key: 'source', title: '客户来源', width: 104 },
  { key: 'sourceNote', title: '来源说明', width: 214 },
  { key: 'code', title: '客户编码', width: 110 },
  { key: 'chatName', title: '客户群名称', width: 144 },
  { key: 'statementTemplate', title: '账单模板', width: 108 },
  { key: 'login', title: '登录账号', width: 108 },
  { key: 'sales', title: '业务员', width: 100 },
  { key: 'service', title: '客服', width: 100 },
  { key: 'follower', title: '跟单员', width: 100 },
  { key: 'finance', title: '财务', width: 100 },
  { key: 'credit', title: '账期', width: 84 },
  { key: 'openedBy', title: '开户人', width: 104 },
  { key: 'openedAt', title: '开户日期', width: 157 },
  { key: 'firstShipment', title: '最早走货时间', width: 157 },
  { key: 'lastShipment', title: '最后走货时间', width: 157 },
  { key: 'unit', title: '经营单位', width: 120 },
  { key: 'updatedBy', title: '更新人', width: 104 },
  { key: 'updatedAt', title: '更新时间', width: 157 },
  { key: 'status', title: '状态', width: 88 },
  { key: 'showRates', title: '展示单价与运费', width: 130 },
  { key: 'contractEnd', title: '合同到期日', width: 118 },
  { key: 'creditStatus', title: '期效状态', width: 105 },
  { key: 'contractRemaining', title: '距合同到期', width: 105 },
  { key: 'hold', title: '逾期扣货', width: 98 },
];

export function customerColumnValue(record: CustomerRecord, key: CustomerColumnKey, groupNames: ReadonlyMap<string, string>): string {
  return (key === 'groupId' ? groupNames.get(record.groupId) : record[key]) ?? '';
}

function csvCell(value: string): string {
  const safe = /^\s*[=+\-@]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function serializeCustomersCsv(records: readonly CustomerRecord[], groups: readonly CustomerGroup[]): string {
  const groupNames = new Map(groups.map(group => [group.id, group.name]));
  const header = customerColumns.map(column => csvCell(column.title)).join(',');
  const lines = records.map(record => customerColumns.map(column =>
    csvCell(customerColumnValue(record, column.key, groupNames)),
  ).join(','));
  return '\uFEFF' + [header, ...lines].join('\r\n');
}

export function customerTimestamp() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 19).replace('T', ' ');
}

export function createCustomer(fields: CustomerFields, records: readonly CustomerRecord[]): CustomerRecord {
  const latestCode = records.reduce((max, record) => {
    const sequence = Number(/^DEMO(\d+)$/.exec(record.code)?.[1] || 0);
    return Math.max(max, sequence);
  }, 0);
  const time = customerTimestamp();
  return {
    ...fields, id: crypto.randomUUID(), code: 'DEMO' + String(latestCode + 1).padStart(5, '0'),
    groupId: '', statementTemplate: '', login: '', service: '', openedBy: '', openedAt: '',
    firstShipment: '', lastShipment: '', updatedBy: customerOperator, updatedAt: time, status: '未开户',
    contractEnd: '', creditStatus: '', contractRemaining: '', logs: [{ message: '新增客户', time }],
  };
}

export function updateCustomer(record: CustomerRecord, changes: Partial<CustomerRecord>, message: string): CustomerRecord {
  const time = customerTimestamp();
  return {
    ...record, ...changes, updatedAt: time, updatedBy: customerOperator,
    logs: [{ message, time }, ...record.logs],
  };
}

const demoNames = [
  '远帆商贸', '嘉栩电商', '晨野科技', '禾屿家居', '景桥贸易', '方格供应链',
  '星湾数码', '林白纺织', '山原商贸', '青沐家居', '弥川用品', '澄海物流',
  '云杉科技', '禾风文具', '鲸舟贸易', '景岚服饰', '海棠电商', '栖原家居',
  '浦川商贸', '明屿科技', '望野科技', '橙木电商', '石湾贸易', '洛禾用品',
];

const demoSources: [source: string, note: string][] = [
  ['展会', '华东跨境电商展现场对接'],
  ['转介绍', '合作客户引荐，业务已回访'],
  ['活动', '跨境物流交流会咨询'],
  ['小红书', '通过跨境运输笔记私信咨询'],
  ['陌拜', '业务团队拜访后申请开户'],
  ['抖音', '观看国际物流直播后咨询'],
  ['视频号', '企业视频号私信咨询'],
  ['展会', '华南外贸展现场登记'],
  ['其他', '通过企业官网联系'],
];

function demoStore(): CustomerStore {
  const groups = [{ id: 'demo-retail', name: '零售客户组' }, { id: 'demo-cross-border', name: '跨境客户组' }];
  const records = demoNames.map((shortName, index): CustomerRecord => {
    const opened = index < 22;
    const date = '2026-11-' + String(30 - Math.floor(index / 3)).padStart(2, '0');
    const time = date + ' ' + String(17 - index % 5) + ':24:00';
    const [source, sourceNote] = demoSources[index] ?? ['', ''];
    return {
      ...emptyCustomer, shortName, company: shortName + '有限公司', chatName: shortName + '服务群',
      source, sourceNote, level: index % 4 === 1 ? '重点客户' : '普通客户',
      unit: customerOptions.unit[index % customerOptions.unit.length],
      sales: customerOptions.sales[index % customerOptions.sales.length],
      follower: customerOptions.follower[index % customerOptions.follower.length],
      finance: customerOptions.finance[index % customerOptions.finance.length],
      credit: index % 5 === 1 ? '月结' : '现结',
      showRates: index % 6 ? '是' : '否',
      hold: index % 5 ? '启用' : '停用',
      legalRepresentative: '示例法人',
      address: '示例市示例路 100 号',
      licenseNumber: 'DEMO-LICENSE-' + (index + 1),
      attachments: [{ id: 'demo-license-' + index, name: '营业执照（示例）' }],
      contacts: [{ name: '示例联系人', phone: '00000000000', address: '', email: '' }],
      id: 'demo-' + index, code: 'DEMO' + String(index + 1).padStart(5, '0'),
      groupId: index % 4 === 0 ? groups[0].id : index % 4 === 1 ? groups[1].id : '',
      status: opened ? (index === 8 ? '停用' : '启用') : '未开户',
      statementTemplate: opened ? '单价包含' : '', login: opened ? 'demo' + (index + 1) : '',
      service: index % 3 === 0 ? '客服一组' : '',
      openedBy: opened ? customerOperator : '', openedAt: opened ? time : '',
      firstShipment: index % 4 === 3 ? date + ' 20:15:00' : '',
      lastShipment: index % 4 === 3 ? '2026-11-30 08:20:00' : '',
      updatedBy: customerOperator, updatedAt: time, contractEnd: '', creditStatus: '', contractRemaining: '',
      logs: [{ message: opened ? '示例客户已开户' : '新增示例客户', time }],
    };
  });
  return { records, groups, hiddenColumns: [], sourceOptions: [...defaultCustomerSourceOptions] };
}

export function readCustomerStore(): CustomerStore {
  const saved = localStorage.getItem(customerStorageKey);
  if (saved === null) return demoStore();
  const data = JSON.parse(saved) as Partial<CustomerStore> | null;
  if (!data || !Array.isArray(data.records) || !Array.isArray(data.groups) || !Array.isArray(data.hiddenColumns)) {
    throw new Error('无法读取本地客户资料。');
  }
  const sourceOptions = Array.isArray(data.sourceOptions)
    ? normalizeCustomerSourceOptions(data.sourceOptions.filter(value => typeof value === 'string').join('\n'))
    : [];
  return {
    ...data,
    groups: data.groups,
    hiddenColumns: data.hiddenColumns,
    sourceOptions: sourceOptions.length ? sourceOptions : [...defaultCustomerSourceOptions],
    records: data.records.map(record => ({
      ...record,
      source: typeof record.source === 'string' ? record.source : '',
      sourceNote: typeof record.sourceNote === 'string' ? record.sourceNote : '',
    })),
  };
}

export function loadCustomerStore(): CustomerStore {
  try {
    return readCustomerStore();
  } catch {
    return demoStore();
  }
}

export const emptyCustomerFilters = {
  company: '', shortName: '', sales: '', follower: '', openedFrom: '', openedTo: '',
  groupName: '', unit: '', showRates: '', chatName: '', code: '', status: '', level: '', source: '',
};

export type CustomerFilters = typeof emptyCustomerFilters;

function matches(value: string, query: string) {
  return value.toLowerCase().includes(query.trim().toLowerCase());
}

function matchesAny(value: string, query: string) {
  const tokens = query.toLowerCase().split(/[\s,，、]+/).filter(Boolean);
  return !tokens.length || tokens.some(token => value.toLowerCase().includes(token));
}

export function filterCustomers(records: CustomerRecord[], groups: CustomerGroup[], filters: CustomerFilters) {
  const groupNames = new Map(groups.map(group => [group.id, group.name]));
  return records.filter(record =>
    matches(record.company, filters.company) &&
    matchesAny(record.shortName, filters.shortName) &&
    matchesAny(record.code, filters.code) &&
    matches(groupNames.get(record.groupId) || '', filters.groupName) &&
    matches(record.unit, filters.unit) &&
    matches(record.chatName, filters.chatName) &&
    (!filters.sales || record.sales === filters.sales) &&
    (!filters.follower || record.follower === filters.follower) &&
    (!filters.showRates || record.showRates === filters.showRates) &&
    (!filters.status || record.status === filters.status) &&
    (!filters.level || record.level === filters.level) &&
    (!filters.source || record.source === filters.source) &&
    (!filters.openedFrom || record.openedAt.slice(0, 10) >= filters.openedFrom) &&
    (!filters.openedTo || Boolean(record.openedAt && record.openedAt.slice(0, 10) <= filters.openedTo))
  );
}
