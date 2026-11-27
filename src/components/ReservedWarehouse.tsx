import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, RotateCcw, Search, Settings, X } from 'lucide-react';
import {
  cancelReservations, channels, createReservationCatalog, customers, detailColumns, emptyDraft, getWaybillOwners, loadReservations, operatingUnit,
  remainingVolume, reservationCatalogForOrder, reservationWaybillCatalog, salespeople, saveDrafts, statuses, storageKey, updateReservations, warehouses,
} from './reservationData';
import type { Reservation, ReservationDraft, ReservationStatus } from './reservationData';
import { linkedWaybillNumbers, linkedWaybills, matchesReservedWaybill, reservedPickingVolume, resolveWaybillLinks } from './reservationWaybills';
import type { ReservationWaybill } from './reservationWaybills';
import type { Waybill } from '../types';
import ReservationWaybillInput from './ReservationWaybillInput';
import './ReservedWarehouse.css';

const waybillNumberText = (order: Reservation) => order.waybillLinks?.map(link => link.number).join(' ') ?? '';
const waybillPickingVolume = (order: Reservation, catalog: ReservationWaybill[]) =>
  reservedPickingVolume(order.waybillLinks, reservationCatalogForOrder(catalog, order));

const columns: { title: string; value: (order: Reservation, catalog: ReservationWaybill[]) => string | number }[] = [
  { title: '预留单号', value: order => order.number },
  { title: '客户简称', value: order => order.customer },
  { title: '渠道', value: order => order.channel },
  { title: '预留仓库', value: order => order.warehouse },
  { title: '预留方数', value: order => order.volume },
  { title: '拣货方数', value: order => order.pickedVolume },
  { title: '未拣货方数', value: remainingVolume },
  { title: '业务员', value: order => order.salesperson },
  { title: '产品名称', value: order => order.product },
  { title: '件数', value: order => order.pieces ?? '' },
  { title: '国内送仓时间', value: order => order.deliveryDate },
  { title: '提交人', value: order => order.submitter },
  { title: '提交时间', value: order => order.submittedAt },
  { title: '备注', value: order => order.remark },
  { title: '预留运单号', value: order => waybillNumberText(order) || '—' },
  { title: '预留运单拣货方数', value: waybillPickingVolume },
];

const emptyFilters = {
  customer: '', merchandiser: '', channel: '', unit: '', salesperson: '', warehouse: '', number: '', waybillNumber: '',
  deliveryFrom: '', deliveryTo: '', actualFrom: '', actualTo: '',
};
type Filters = typeof emptyFilters;
const textFilters = [
  ['channel', '渠道'], ['warehouse', '交仓地点'], ['unit', '经营单位'], ['salesperson', '业务员'],
] as const;
const includes = (value: string, query: string) => value.toLowerCase().includes(query.trim().toLowerCase());
const within = (date: string, from: string, to: string) =>
  (!from && !to) || Boolean(date && (!from || date.slice(0, 10) >= from) && (!to || date.slice(0, 10) <= to));
const optionValues = (...lists: string[][]) => [...new Set(lists.flat().map(value => value?.trim()).filter(Boolean))];
type ReservationOptions = Record<'customer' | 'channel' | 'warehouse' | 'salesperson', string[]>;

function ReservationFilters({ draft, setDraft, onApply }: {
  draft: Filters; setDraft: (filters: Filters) => void; onApply: (filters: Filters) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof Filters, value: string) => { setDraft({ ...draft, [key]: value }); setError(''); };

  function query(event: FormEvent) {
    event.preventDefault();
    if ((draft.deliveryFrom && draft.deliveryTo && draft.deliveryFrom > draft.deliveryTo) ||
        (draft.actualFrom && draft.actualTo && draft.actualFrom > draft.actualTo)) {
      setError('开始日期不能晚于结束日期。');
      setExpanded(true);
      return;
    }
    setError('');
    onApply(draft);
  }

  return (
    <form className="rw-card rw-filters" aria-label="预留单筛选" noValidate onSubmit={query}>
      <div className="rw-filter-grid">
        <label>客户<input placeholder="客户" value={draft.customer} onChange={event => set('customer', event.target.value)} /></label>
        <label>跟单代表<input placeholder="跟单代表" value={draft.merchandiser} onChange={event => set('merchandiser', event.target.value)} /></label>
        <label>预留单号<input placeholder="预留单号" value={draft.number} onChange={event => set('number', event.target.value)} /></label>
        <label>预留运单号<textarea className="rw-waybill-search" rows={1} placeholder="单条模糊，多条精确" value={draft.waybillNumber}
          title="单条模糊匹配；多条按完整编号精确匹配，任一命中即可。支持空格、逗号或换行分隔。"
          onChange={event => set('waybillNumber', event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }} /></label>
        <div className="rw-actions rw-filter-actions">
          <button className="rw-primary" type="submit"><Search size={14} />查询</button>
          <button type="button" onClick={() => { setError(''); setDraft(emptyFilters); onApply(emptyFilters); }}><RotateCcw size={14} />重置</button>
          <button type="button" aria-expanded={expanded} aria-controls="rw-extra-filters" onClick={() => setExpanded(value => !value)}>
            <ChevronDown size={14} />{expanded ? '收起' : '展开'}
          </button>
        </div>
      </div>
      <div className="rw-extra-filters" id="rw-extra-filters" hidden={!expanded}>
        {textFilters.map(([key, label]) => (
          <label key={key}>{label}<input placeholder={label} value={draft[key]} onChange={event => set(key, event.target.value)} /></label>
        ))}
        <fieldset><legend>预计送仓时间</legend><div className="rw-range">
          <input aria-label="国内送仓开始日期" type="date" value={draft.deliveryFrom} max={draft.deliveryTo || undefined} onChange={event => set('deliveryFrom', event.target.value)} />
          <span aria-hidden="true">—</span>
          <input aria-label="国内送仓结束日期" type="date" value={draft.deliveryTo} min={draft.deliveryFrom || undefined} onChange={event => set('deliveryTo', event.target.value)} />
        </div></fieldset>
        <fieldset><legend>国内实际送仓时间</legend><div className="rw-range">
          <input aria-label="国内实际送仓开始日期" type="date" value={draft.actualFrom} max={draft.actualTo || undefined} onChange={event => set('actualFrom', event.target.value)} />
          <span aria-hidden="true">—</span>
          <input aria-label="国内实际送仓结束日期" type="date" value={draft.actualTo} min={draft.actualFrom || undefined} onChange={event => set('actualTo', event.target.value)} />
        </div></fieldset>
      </div>
      {error && <p className="rw-error" role="alert">{error}</p>}
    </form>
  );
}

function ReservationDialog({ title, editor, drawer, wide, close, children }: {
  title: string; editor?: 'create' | 'edit'; drawer?: 'batch'; wide?: boolean; close: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);

  return (
    <dialog ref={ref} className={`rw-dialog${editor ? ` rw-record-modal rw-${editor}-modal` : ''}${drawer ? ` rw-drawer rw-${drawer}-drawer` : ''}${wide ? ' rw-wide' : ''}`} aria-label={title}
      onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <header className="rw-dialog-header">
        <h2>{title}</h2>
        <button type="button" className="rw-icon" aria-label="关闭弹窗" onClick={close}><X size={18} /></button>
      </header>
      {children}
    </dialog>
  );
}

const fields = [
  { key: 'customer', label: '客户', options: true },
  { key: 'channel', label: '渠道', options: true },
  { key: 'volume', label: '预留方数', type: 'number', min: '0.001', step: '0.001' },
  { key: 'warehouse', label: '交仓地点', options: true },
  { key: 'deliveryDate', label: '预计送仓时间', type: 'datetime-local' },
] as const;
const extraFields = [
  { key: 'salesperson', label: '业务员', options: true, optional: true },
  { key: 'product', label: '产品名称', type: 'text', optional: true },
  { key: 'pieces', label: '产品件数', type: 'number', min: '0', step: '1', optional: true },
] as const;
type ReservationField = typeof fields[number] | typeof extraFields[number];

function ReservationControl({ id, field, label, value, options, change, required = !('optional' in field) }: {
  id?: string;
  field: ReservationField; label: string; value: string; options: ReservationOptions;
  change: (value: string) => void; required?: boolean;
}) {
  if ('options' in field) return <select id={id} aria-label={label} required={required} value={value} onChange={event => change(event.target.value)}>
    <option value="" disabled={required}>请选择</option>
    {options[field.key].map(option => <option key={option}>{option}</option>)}
  </select>;

  if (field.key === 'deliveryDate') return <div className={`rw-datetime${value ? '' : ' is-empty'}`}>
    <CalendarDays size={14} aria-hidden="true" />
    <input id={id} aria-label={label} type="datetime-local" required value={value} onChange={event => change(event.target.value)} onClick={event => {
      try { event.currentTarget.showPicker?.(); } catch { event.currentTarget.focus(); }
    }} />
    {!value && <span aria-hidden="true">选择日期时间</span>}
  </div>;

  return <input id={id} aria-label={label} required={required} type={field.type} value={value} min={'min' in field ? field.min : undefined}
    step={'step' in field ? field.step : undefined} placeholder="请输入" onChange={event => change(event.target.value)} />;
}

function ReservationRemark({ label, value, change, limit = 1000 }: { label: string; value: string; change: (value: string) => void; limit?: number }) {
  return <div className="rw-remark-input">
    <textarea aria-label={label} placeholder="请输入" rows={2} maxLength={limit} value={value} onChange={event => change(event.target.value)} />
    <small>{value.length} / {limit}</small>
  </div>;
}

function FormDialog({ order, orders, catalog, options, batch, saving, error, clearError, close, save }: {
  order?: Reservation; orders: Reservation[]; batch?: boolean; saving: boolean; error: string; clearError: () => void;
  catalog: ReservationWaybill[]; options: ReservationOptions;
  close: () => void; save: (drafts: ReservationDraft[]) => void;
}) {
  const nextId = useRef(1);
  const [items, setItems] = useState(() => [{ id: 0, draft: order ? {
    customer: order.customer, channel: order.channel, warehouse: order.warehouse, volume: String(order.volume),
    deliveryDate: order.deliveryDate.length === 10 ? `${order.deliveryDate}T00:00` : order.deliveryDate.replace(' ', 'T'),
    salesperson: order.salesperson, product: order.product,
    pieces: order.pieces?.toString() ?? '', remark: order.remark, waybillDraft: '', waybillLinks: order.waybillLinks ?? [],
  } : { ...emptyDraft } }]);

  function withCustomer(draft: ReservationDraft, customer: string): ReservationDraft {
    return { ...draft, customer, waybillDraft: '', waybillLinks: resolveWaybillLinks(customer, draft.waybillDraft, draft.waybillLinks, catalog) };
  }

  function changeDraft(id: number, update: Partial<ReservationDraft>) {
    setItems(current => current.map(item => {
      if (item.id !== id) return item;
      const draft = { ...item.draft, ...update };
      if (update.customer !== undefined && update.customer !== item.draft.customer) {
        draft.salesperson = catalog.find(waybill => waybill.customer === draft.customer &&
          waybill.salesperson && options.salesperson.includes(waybill.salesperson))?.salesperson ?? '';
      }
      return { ...item, draft: update.customer === undefined ? draft : withCustomer(draft, update.customer) };
    }));
    clearError();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const prepared = items.map(item => ({ ...item, draft: withCustomer(item.draft, item.draft.customer) }));
    setItems(prepared);
    save(prepared.map(({ draft }) => {
      const linked = linkedWaybills(draft.waybillLinks, catalog);
      const assigned = linked.find(waybill => waybill.salesperson)?.salesperson ??
        catalog.find(waybill => waybill.customer === draft.customer && waybill.salesperson)?.salesperson;
      return { ...draft, salesperson: draft.salesperson || assigned || salespeople[0] };
    }));
  }

  const savedOwners = getWaybillOwners(orders, order?.number);
  function ownersFor(id: number) {
    if (!batch) return savedOwners;
    const owners = new Map(savedOwners);
    items.forEach((item, index) => {
      if (item.id === id) return;
      for (const number of linkedWaybillNumbers(item.draft.waybillLinks)) {
        if (!owners.has(number)) owners.set(number, `本批第 ${index + 1} 条（待保存）`);
      }
    });
    return owners;
  }

  const [customerField, channelField, volumeField, warehouseField, deliveryField] = fields;
  const [salespersonField, productField, piecesField] = extraFields;
  const remarkLimit = Math.max(200, order?.remark.length ?? 0);

  function recordFields({ id, draft }: typeof items[number]) {
    function fieldControl(field: ReservationField, label: string = field.label, required = !('optional' in field)) {
      const controlId = batch ? `rw-batch-${id}-${field.key}` : `rw-form-${field.key}`;
      return <div className="rw-form-field">
        <label htmlFor={controlId}>{required && <b aria-hidden="true">*</b>}{label}</label>
        <ReservationControl id={controlId} field={field} label={label} value={draft[field.key]} options={options} required={required}
          change={value => changeDraft(id, { [field.key]: value })} />
      </div>;
    }
    return <div className="rw-form-grid rw-record-fields">
      {fieldControl(customerField)}{fieldControl(channelField)}
      {fieldControl(warehouseField, '预留仓位')}{fieldControl(volumeField)}
      {fieldControl(deliveryField, '国内送仓时间')}{fieldControl(salespersonField, '业务员', true)}
      {fieldControl(productField)}{fieldControl(piecesField)}
      <ReservationWaybillInput id={`reserved-waybill-numbers-${id}`} customer={draft.customer} catalog={catalog}
        owners={ownersFor(id)} links={draft.waybillLinks} draft={draft.waybillDraft}
        onChange={(waybillLinks, waybillDraft) => changeDraft(id, { waybillLinks, waybillDraft })} />
      <label className="rw-form-field rw-remark"><span>备注</span>
        <ReservationRemark label="备注" value={draft.remark} limit={remarkLimit} change={remark => changeDraft(id, { remark })} />
      </label>
    </div>;
  }

  return <ReservationDialog title={batch ? '批量预留' : order ? '编辑预留单' : '新建预留单'}
    drawer={batch ? 'batch' : undefined} editor={batch ? undefined : order ? 'edit' : 'create'} close={close}>
    <form className="rw-dialog-form" onSubmit={submit}>
      <div className="rw-dialog-body">
        {batch ? <>
          <div className="rw-batch-heading">
            <p>同一客户在同一仓库的同一渠道只能有一条预留单</p>
            <div className="rw-actions"><button type="button" className="rw-primary" disabled={saving} onClick={() => {
              const id = nextId.current++;
              setItems(current => [...current, { id, draft: { ...emptyDraft } }]);
              clearError();
            }}>新增</button></div>
          </div>
          <div className="rw-batch-cards">{items.map((item, index) => {
            const name = `第 ${index + 1} 条预留单`;
            return <fieldset className="rw-batch-card" key={item.id} aria-label={name} disabled={saving}>
              {items.length > 1 && <div className="rw-batch-card-heading">
                <span>{name}</span>
                <button type="button" aria-label={`删除${name}`} onClick={() => {
                  setItems(current => current.filter(entry => entry.id !== item.id));
                  clearError();
                }}>删除</button>
              </div>}
              {recordFields(item)}
            </fieldset>;
          })}</div>
        </> : <fieldset disabled={saving}>{recordFields(items[0])}</fieldset>}
        {error && <p className="rw-error" role="alert">{error}</p>}
      </div>
      <footer className="rw-actions rw-dialog-footer">
        <button type="submit" className="rw-primary" disabled={saving}>{saving ? '正在保存…' : order ? '保存' : '提交'}</button>
        <button type="button" onClick={close} disabled={saving}>取消</button>
      </footer>
    </form>
  </ReservationDialog>;
}

function ReservationPagination({ total, current, pageSize, changePage, changeSize, detail = false }: {
  total: number; current: number; pageSize: number; changePage: (page: number) => void;
  changeSize: (size: number) => void; detail?: boolean;
}) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  const pages = [...new Set([1, current - 1, current, current + 1, last])]
    .filter(page => page > 0 && page <= last).sort((a, b) => a - b);
  const prefix = detail ? '拣货明细' : '';

  return <nav className={`rw-pagination${detail ? ' rw-detail-pagination' : ''}`} aria-label={detail ? '拣货明细分页' : '预留单分页'}>
    <span>共 {total} 条</span>
    <select aria-label={`${prefix}每页条数`} value={pageSize} onChange={event => changeSize(Number(event.target.value))}>
      {[100, 50, 20].map(size => <option key={size} value={size}>{size} 条 / 页</option>)}
    </select>
    <button type="button" className="rw-icon" aria-label={`${prefix}上一页`} disabled={current === 1} onClick={() => changePage(current - 1)}><ChevronLeft size={16} /></button>
    {pages.map((page, index) => <Fragment key={page}>
      {index > 0 && page - pages[index - 1] > 1 && <span>…</span>}
      <button type="button" className={`rw-page-no${page === current ? ' is-current' : ''}`} aria-label={`${prefix}第 ${page} 页`}
        aria-current={page === current ? 'page' : undefined} onClick={() => changePage(page)}>{page}</button>
    </Fragment>)}
    <button type="button" className="rw-icon" aria-label={`${prefix}下一页`} disabled={current === last} onClick={() => changePage(current + 1)}><ChevronRight size={16} /></button>
    <label>前往 <input aria-label={`${prefix}前往页码`} type="number" min={1} max={last} value={current}
      onChange={event => changePage(Math.min(last, Math.max(1, Math.floor(Number(event.target.value) || 1))))} /> 页</label>
  </nav>;
}

function ReadOnlyDialog({ order, catalog, log, close }: { order: Reservation; catalog: ReservationWaybill[]; log?: boolean; close: () => void }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const sources = { ordinary: '普通匹配', reserved: '预留运单' };
  const headers = log ? ['操作时间', '操作人', '操作'] : [detailColumns[0], '匹配来源', ...detailColumns.slice(1), '备注'];
  const ordinary = [...new Map(order.details.map(row => [row[0], row])).values()];
  const rows = log ? order.logs.map(entry => [entry.time, entry.operator, entry.action]) : [
    ...ordinary.map(row => [row[0], sources.ordinary, ...row.slice(1), '—']),
    ...linkedWaybills(order.waybillLinks, reservationCatalogForOrder(catalog, order)).map(waybill =>
      [waybill.number, sources.reserved, ...waybill.detail.slice(1), waybill.remark || '—']),
  ];
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visible = log ? rows : rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return <ReservationDialog title={log ? '预留单日志' : '拣货明细'} close={close} wide={!log}>
    <div className="rw-dialog-body">
      <p className="rw-context">预留单号 {order.number}</p>
      {!log && <div className="rw-picking-summary" aria-label="拣货方数汇总">
        <span>拣货方数 <strong>{order.pickedVolume} m³</strong></span>
        <span>预留运单拣货方数 <strong>{waybillPickingVolume(order, catalog)} m³</strong></span>
      </div>}
      <div className="rw-table-wrap"><table className={`rw-table ${log ? '' : 'rw-detail'}`}>
        <thead><tr>{headers.map(header => <th scope="col" key={header}>{header}</th>)}</tr></thead>
        <tbody>{visible.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>
          {!log && column === 1 ? <span className={`rw-match-source${cell === sources.reserved ? ' rw-match-reserved' : ''}`}>{cell}</span> : cell}
        </td>)}</tr>)}
          {!visible.length && <tr><td className="rw-empty" colSpan={headers.length}>{log ? '暂无数据' : '暂无拣货明细'}</td></tr>}
        </tbody>
      </table></div>
      {!log && <ReservationPagination detail total={rows.length} current={currentPage} pageSize={pageSize}
        changePage={setPage} changeSize={size => { setPageSize(size); setPage(1); }} />}
    </div>
    {!log && <footer className="rw-actions rw-dialog-footer"><button type="button" onClick={close}>关闭</button></footer>}
  </ReservationDialog>;
}

type Panel = { kind: 'create' | 'batch' | 'settings' } |
  { kind: 'edit' | 'detail' | 'log'; order: Reservation } | { kind: 'cancel'; numbers: string[] };

function exportOrders(orders: Reservation[], visibleColumns: typeof columns, catalog: ReservationWaybill[]) {
  function csvCell(value: string | number) {
    const text = typeof value === 'string' && /^[\s]*[=+@-]/.test(value) ? `'${value}` : String(value);
    return `"${text.replaceAll('"', '""')}"`;
  }
  const data = [['状态', ...visibleColumns.map(column => column.title)],
    ...orders.map(order => [order.status, ...visibleColumns.map(column => column.value(order, catalog))])];
  const url = URL.createObjectURL(new Blob(['\uFEFF', data.map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = '预留单列表.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ReservedWarehouse({ waybills }: { waybills?: Waybill[] }) {
  const catalog = useMemo(() => waybills ? createReservationCatalog(waybills) : reservationWaybillCatalog, [waybills]);
  const [orders, setOrders] = useState(() => loadReservations(catalog));
  const [status, setStatus] = useState<ReservationStatus>('已预约');
  const [filters, setFilters] = useState(emptyFilters);
  const [draftFilters, setDraftFilters] = useState(emptyFilters);
  const [selection, setSelection] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setOrders(loadReservations(catalog));
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setOrders(loadReservations(catalog));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [catalog]);

  const options: ReservationOptions = {
    customer: optionValues(catalog.map(waybill => waybill.customer), customers, orders.map(order => order.customer)),
    channel: optionValues(waybills?.map(waybill => waybill.channel) ?? [], channels, orders.map(order => order.channel)),
    warehouse: optionValues(warehouses, waybills?.flatMap(waybill => [waybill.warehouseCode, waybill.pickWarehouse ?? '']) ?? [], orders.map(order => order.warehouse)),
    salesperson: optionValues(waybills?.map(waybill => waybill.salesman) ?? [], salespeople, orders.map(order => order.salesperson)),
  };

  const nums = filters.number.toLowerCase().split(/[\s,，]+/).filter(Boolean);
  const filtered = orders.filter(order => {
    const available = reservationCatalogForOrder(catalog, order);
    const contacts = linkedWaybills(order.waybillLinks, available).map(waybill => waybill.merchandiser ?? '');
    if (!contacts.some(Boolean)) contacts.push(catalog.find(waybill => waybill.customer === order.customer && waybill.merchandiser)?.merchandiser ?? '');
    return includes(order.customer, filters.customer) && includes(order.channel, filters.channel) &&
      contacts.some(contact => includes(contact, filters.merchandiser)) && includes(operatingUnit, filters.unit) &&
      includes(order.salesperson, filters.salesperson) && includes(order.warehouse, filters.warehouse) &&
      (!nums.length || nums.some(number => includes(order.number, number))) &&
      matchesReservedWaybill(order.waybillLinks, filters.waybillNumber, available) &&
      within(order.deliveryDate, filters.deliveryFrom, filters.deliveryTo) && within(order.actualDate, filters.actualFrom, filters.actualTo);
  });
  const visible = filtered.filter(order => order.status === status);
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = visible.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const visibleColumns = columns.filter(column => !hiddenColumns.includes(column.title));
  const allChecked = pageRows.length > 0 && pageRows.every(order => selection.includes(order.number));
  const selectedOrders = visible.filter(order => selection.includes(order.number));

  function applyFilters(value: Filters) { setFilters(value); setPage(1); setSelection([]); }
  function open(value: Panel) { setPanel(value); setError(''); setNotice(''); }
  function close() { if (!saving) setPanel(null); }

  async function persist(change: (current: Reservation[]) => Reservation[], message: (next: Reservation[]) => string, reset: boolean) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const next = await updateReservations(change, catalog);
      setOrders(next);
      setPanel(null);
      setNotice(message(next));
      setSelection([]);
      if (reset) {
        setStatus('已预约');
        applyFilters(emptyFilters);
        setDraftFilters(emptyFilters);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '操作失败，请重试。');
    } finally {
      setSaving(false);
    }
  }

  function save(drafts: ReservationDraft[]) {
    const editNumber = panel?.kind === 'edit' ? panel.order.number : undefined;
    void persist(current => saveDrafts(current, drafts, editNumber, catalog), next => editNumber ? `已保存 ${editNumber}` :
      `已生成 ${drafts.length} 条预留单：${next.slice(0, drafts.length).map(order => order.number).join('、')}`, true);
  }

  function togglePage() {
    const numbers = pageRows.map(order => order.number);
    setSelection(current => allChecked ? current.filter(number => !numbers.includes(number)) : [...new Set([...current, ...numbers])]);
  }

  return (
    <section className="rw-page" aria-label="预留仓">
      <ReservationFilters draft={draftFilters} setDraft={setDraftFilters} onApply={applyFilters} />
      <div className="rw-card rw-list">
        <div className="rw-tabs" role="tablist" aria-label="预留单状态">
          {statuses.map(tab => <button key={tab} role="tab" type="button" aria-selected={tab === status} onClick={() => {
            setStatus(tab); setPage(1); setSelection([]);
          }}>{tab} ({filtered.filter(order => order.status === tab).length})</button>)}
        </div>
        <div className="rw-toolbar">
          <div className="rw-actions">
            {status === '已预约' && <>
              <button type="button" className="rw-primary" onClick={() => open({ kind: 'batch' })}>批量预留</button>
              <button type="button" className="rw-primary" onClick={() => open({ kind: 'create' })}>新增预留</button>
              <button type="button" disabled={!selectedOrders.length} onClick={() => open({ kind: 'cancel', numbers: selectedOrders.map(order => order.number) })}>批量取消</button>
            </>}
            <button type="button" disabled={!visible.length} onClick={() => exportOrders(selectedOrders.length ? selectedOrders : visible, visibleColumns, catalog)}>导出预留单</button>
          </div>
          <button type="button" className="rw-icon" aria-label="列表设置" onClick={() => open({ kind: 'settings' })}><Settings size={17} /></button>
        </div>
        {notice && <p className="rw-notice" role="status">{notice}</p>}
        <div className="rw-table-wrap rw-list-body">
          <table className="rw-table">
            <thead><tr>
              <th scope="col">#</th>
              <th scope="col"><input type="checkbox" aria-label="全选本页预留单" checked={allChecked} disabled={!pageRows.length} onChange={togglePage} /></th>
              {visibleColumns.map(column => <th scope="col" key={column.title}>{column.title}</th>)}
              <th scope="col">操作</th>
            </tr></thead>
            <tbody>
              {pageRows.map((order, index) => {
                const checked = selection.includes(order.number);
                return <tr key={order.number} className={checked ? 'rw-selected' : undefined}>
                  <td>{(currentPage - 1) * pageSize + index + 1}</td>
                  <td><input type="checkbox" aria-label={`选择预留单 ${order.number}`} checked={checked} onChange={() => setSelection(current =>
                    checked ? current.filter(number => number !== order.number) : [...current, order.number])} /></td>
                  {visibleColumns.map(column => {
                    const value = column.value(order, catalog);
                    const copyable = column.title === '预留运单号' && value !== '—';
                    return <td key={column.title} className={copyable ? 'rw-copyable' : undefined}
                      title={copyable ? `${value}（双击选中）` : undefined}
                      onDoubleClick={copyable ? event => {
                        const range = document.createRange();
                        range.selectNodeContents(event.currentTarget);
                        const selection = window.getSelection();
                        selection?.removeAllRanges();
                        selection?.addRange(range);
                      } : undefined}>{value}</td>;
                  })}
                  <td><div className="rw-row-actions">
                    {order.status === '已预约' && <>
                      <button type="button" onClick={() => open({ kind: 'edit', order })}>编辑</button>
                      <button type="button" className="rw-danger" onClick={() => open({ kind: 'cancel', numbers: [order.number] })}>取消</button>
                    </>}
                    <button type="button" onClick={() => open({ kind: 'log', order })}>日志</button>
                    <button type="button" onClick={() => open({ kind: 'detail', order })}>明细</button>
                  </div></td>
                </tr>;
              })}
              {!pageRows.length && <tr><td className="rw-empty" colSpan={visibleColumns.length + 3}>暂无预留单</td></tr>}
            </tbody>
          </table>
        </div>
        <ReservationPagination total={visible.length} current={currentPage} pageSize={pageSize}
          changePage={setPage} changeSize={size => { setPageSize(size); setPage(1); setSelection([]); }} />
      </div>
      {(panel?.kind === 'create' || panel?.kind === 'batch' || panel?.kind === 'edit') &&
        <FormDialog order={panel.kind === 'edit' ? panel.order : undefined} orders={orders} batch={panel.kind === 'batch'}
          catalog={reservationCatalogForOrder(catalog, panel.kind === 'edit' ? panel.order : undefined)} options={options}
          saving={saving} error={error} clearError={() => setError('')} close={close} save={save} />}
      {(panel?.kind === 'log' || panel?.kind === 'detail') && <ReadOnlyDialog order={panel.order} catalog={catalog} log={panel.kind === 'log'} close={close} />}
      {panel?.kind === 'cancel' && <ReservationDialog title="取消预留单" close={close}>
        <div className="rw-dialog-body">
          <p>确认取消 {panel.numbers.length} 条预留单？</p>
          <p className="rw-context">{panel.numbers.join('、')}</p>
          {error && <p className="rw-error" role="alert">{error}</p>}
        </div>
        <footer className="rw-actions rw-dialog-footer">
          <button type="button" className="rw-primary" disabled={saving} onClick={() => void persist(
            current => cancelReservations(current, panel.numbers), () => `已取消 ${panel.numbers.length} 条预留单`, false)}>确认取消</button>
          <button type="button" disabled={saving} onClick={close}>返回</button>
        </footer>
      </ReservationDialog>}
      {panel?.kind === 'settings' && <ReservationDialog title="列表设置" close={close}>
        <div className="rw-dialog-body rw-settings">
          {columns.map(column => <label key={column.title}><input type="checkbox" checked={!hiddenColumns.includes(column.title)}
            disabled={column.title === '预留单号'} onChange={event => {
              const shown = event.target.checked;
              setHiddenColumns(current => shown ? current.filter(title => title !== column.title) : [...current, column.title]);
            }} />{column.title}</label>)}
        </div>
        <footer className="rw-actions rw-dialog-footer">
          <button type="button" onClick={() => setHiddenColumns([])}>恢复默认</button>
          <button type="button" className="rw-primary" onClick={close}>完成</button>
        </footer>
      </ReservationDialog>}
    </section>
  );
}
