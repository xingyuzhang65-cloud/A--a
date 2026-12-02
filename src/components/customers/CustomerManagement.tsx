import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Plus, Search, Settings, Users } from 'lucide-react';
import CustomerEditor, { CustomerDialog } from './CustomerEditor';
import {
  canSaveCustomerSource, createCustomer, customerColumns as columns, customerColumnValue,
  customerOperator, customerOptions, customerStorageKey, customerTimestamp,
  emptyCustomerFilters, filterCustomers, loadCustomerStore, normalizeCustomerSourceOptions,
  readCustomerStore, serializeCustomersCsv, updateCustomer,
  type CustomerFields, type CustomerFilters, type CustomerRecord, type CustomerStore,
} from './customerData';
import './CustomerManagement.css';

const customerStatuses = ['未开户', '启用', '停用'] as const;

type DialogState =
  | { type: 'groups' | 'columns' | 'batch' | 'source-options' }
  | { type: 'editor'; id: string | null }
  | { type: 'log' | 'row' | 'reset-password'; id: string }
  | { type: 'assign'; ids: string[] }
  | { type: 'status'; ids: string[]; status: CustomerRecord['status']; action: string };

export default function CustomerManagement() {
  const [store, setStore] = useState(loadCustomerStore);
  const [draft, setDraft] = useState(emptyCustomerFilters);
  const [filters, setFilters] = useState(emptyCustomerFilters);
  const [filterError, setFilterError] = useState('');
  const [expandedFilters, setExpandedFilters] = useState(true);
  const [opened, setOpened] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [dialogError, setDialogError] = useState('');
  const [notice, setNotice] = useState('');
  const [sourceOptionsDraft, setSourceOptionsDraft] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupToEdit, setGroupToEdit] = useState('');
  const [assignedGroup, setAssignedGroup] = useState('');
  const [visibleColumns, setVisibleColumns] = useState<string[]>([]);
  const selectPage = useRef<HTMLInputElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === customerStorageKey) setStore(loadCustomerStore());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  useEffect(() => {
    function removeUnavailableSource(value: CustomerFilters) {
      if (!value.source || store.sourceOptions.includes(value.source)) return value;
      return { ...value, source: '' };
    }
    setDraft(removeUnavailableSource);
    setFilters(removeUnavailableSource);
  }, [store.sourceOptions]);

  const matching = filterCustomers(store.records, store.groups, filters);
  const openedCount = matching.filter(record => record.status !== '未开户').length;
  const matchingTab = matching.filter(record => (record.status !== '未开户') === opened);
  const pageCount = Math.max(1, Math.ceil(matchingTab.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const offset = (currentPage - 1) * pageSize;
  const rows = matchingTab.slice(offset, offset + pageSize);
  const selectedIds = new Set(selected);
  const selectedOnPage = rows.filter(record => selectedIds.has(record.id)).length;
  const selectedMatching = matchingTab.filter(record => selectedIds.has(record.id));
  const exportRows = selected.length ? selectedMatching : matchingTab;
  const displayedColumns = columns.filter(column => !store.hiddenColumns.includes(column.key));
  const groupNames = new Map<string, string>(store.groups.map(group => [group.id, group.name]));
  const activeRecord = dialog && 'id' in dialog ? store.records.find(record => record.id === dialog.id) : undefined;

  useEffect(() => {
    if (selectPage.current) selectPage.current.indeterminate = selectedOnPage > 0 && selectedOnPage < rows.length;
  }, [selectedOnPage, rows.length]);

  useEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = 0;
  }, [currentPage, filters, opened, pageSize]);

  function commit(update: (latest: CustomerStore) => CustomerStore | string) {
    try {
      const next = update(readCustomerStore());
      if (typeof next === 'string') return next;
      localStorage.setItem(customerStorageKey, JSON.stringify(next));
      setStore(next);
    } catch {
      return '本地保存失败。请检查浏览器存储空间，或移除较大的附件后重试。';
    }
  }

  function showDialog(next: DialogState | null) {
    setDialogError('');
    setDialog(next);
  }

  function finish(error: string | undefined, message: string, close = true) {
    if (error) {
      setDialogError(error);
      return;
    }
    if (close) showDialog(null);
    setNotice(message);
  }

  function goToFirstPage() {
    setSelected([]);
    setPage(1);
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.openedFrom && draft.openedTo && draft.openedFrom > draft.openedTo) {
      setFilterError('开户结束日期须晚于或等于开始日期。');
      return;
    }
    setFilterError('');
    setFilters(draft);
    if (draft.status) setOpened(draft.status !== '未开户');
    setPage(1);
  }

  function resetFilters() {
    setDraft(emptyCustomerFilters);
    setFilters(emptyCustomerFilters);
    setFilterError('');
    setPage(1);
  }

  function switchAccountTab(nextOpened: boolean) {
    if (nextOpened === opened) return;
    setOpened(nextOpened);
    function clearConflictingStatus(value: CustomerFilters) {
      if (!value.status || (value.status !== '未开户') === nextOpened) return value;
      return { ...value, status: '' };
    }
    setDraft(clearConflictingStatus);
    setFilters(clearConflictingStatus);
    goToFirstPage();
  }

  function saveSourceOptions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sourceOptions = normalizeCustomerSourceOptions(sourceOptionsDraft);
    if (!sourceOptions.length) {
      setDialogError('请至少保留一个客户来源选项。');
      return;
    }
    const removedFilter = filters.source && !sourceOptions.includes(filters.source);
    finish(
      commit(latest => ({ ...latest, sourceOptions })),
      removedFilter ? '客户来源配置已保存，查询已恢复为全部来源。' : '客户来源配置已保存。',
    );
  }

  function exportCustomers() {
    if (!exportRows.length) return;
    const csv = serializeCustomersCsv(exportRows, store.groups);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = '客户列表.csv';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice('已导出 ' + exportRows.length + ' 条客户记录。');
  }

  function saveEditor(fields: CustomerFields) {
    if (dialog?.type !== 'editor') return;
    const id = dialog.id;
    const error = commit(latest => {
      const original = id ? latest.records.find(record => record.id === id) : undefined;
      if (id && !original) return '客户记录已更新，请重新打开表单。';
      if (!canSaveCustomerSource(fields.source, latest.sourceOptions, original?.source)) {
        return '请选择当前可用的客户来源。';
      }
      return {
        ...latest,
        records: original
          ? latest.records.map(record => record.id === id ? updateCustomer(record, fields, '编辑客户资料') : record)
          : [createCustomer(fields, latest.records), ...latest.records],
      };
    });
    if (error) return error;
    finish(undefined, id ? '客户资料已更新。' : '已新增客户，可在未开户列表查看。');
    if (!id) {
      resetFilters();
      setOpened(false);
      goToFirstPage();
    }
  }

  function confirmStatus(ids: string[], status: CustomerRecord['status'], action: string) {
    const targets = new Set(ids);
    const error = commit(latest => ({
      ...latest,
      records: latest.records.map(record => {
        if (!targets.has(record.id) || record.status === status) return record;
        if (action === '开户' && record.status === '未开户') {
          return updateCustomer(record, {
            status, openedAt: customerTimestamp(), openedBy: customerOperator,
            login: record.code.toLowerCase(), statementTemplate: '单价包含',
          }, '客户开户');
        }
        if (action !== '开户' && record.status !== '未开户') return updateCustomer(record, { status }, action + '客户');
        return record;
      }),
    }));
    finish(error, action === '开户' ? '本地开户状态已更新，可在已开户列表查看。' : '客户状态已更新。');
    if (!error) setSelected(previous => previous.filter(id => !targets.has(id)));
  }

  function setCustomerGroup(ids: string[]) {
    const targets = new Set(ids);
    const error = commit(latest => {
      if (assignedGroup && !latest.groups.some(group => group.id === assignedGroup)) return latest;
      return {
        ...latest,
        records: latest.records.map(record => targets.has(record.id) && record.groupId !== assignedGroup
          ? updateCustomer(record, { groupId: assignedGroup }, assignedGroup ? '设置客户组' : '移出客户组')
          : record),
      };
    });
    finish(error, '客户分组已更新。');
    if (!error) setSelected(previous => previous.filter(id => !targets.has(id)));
  }

  function saveGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = groupName.trim();
    if (!name || loadCustomerStore().groups.some(group => group.name === name && group.id !== groupToEdit)) {
      setDialogError(name ? '客户组名称已存在。' : '请输入客户组名称。');
      return;
    }
    const error = commit(latest => ({
      ...latest,
      groups: groupToEdit
        ? latest.groups.map(group => group.id === groupToEdit ? { ...group, name } : group)
        : [...latest.groups, { id: crypto.randomUUID(), name }],
    }));
    finish(error, '客户组已保存。', false);
    if (!error) {
      setGroupName('');
      setGroupToEdit('');
      setDialogError('');
    }
  }

  function queryField(key: keyof CustomerFilters, label: string, options?: readonly string[], placeholder?: string) {
    const onChange = (value: string) => setDraft(previous => ({ ...previous, [key]: value }));
    return (
      <label className="customer-filter-field">
        <span>{label}</span>
        {options ? (
          <select value={draft[key]} onChange={event => onChange(event.target.value)}>
            <option value="">{key === 'source' ? '全部来源' : '全部'}</option>
            {options.map(option => <option key={option}>{option}</option>)}
          </select>
        ) : <input value={draft[key]} onChange={event => onChange(event.target.value)} placeholder={placeholder || label} />}
      </label>
    );
  }

  function openAssignment(ids: string[], groupId = '') {
    setAssignedGroup(groupId);
    showDialog({ type: 'assign', ids });
  }

  return (
    <main className="customer-page">
      <div className="customer-heading"><h1><Users size={21} aria-hidden="true" /> 客户管理</h1></div>
      <section className="customer-card customer-filters" aria-label="客户筛选">
        <div className="customer-section-heading">
          <h2>筛选客户</h2>
          <button type="button" className="customer-link" aria-expanded={expandedFilters} onClick={() => setExpandedFilters(!expandedFilters)}>
            {expandedFilters ? <><ChevronUp size={15} /> 收起筛选</> : <><ChevronDown size={15} /> 展开筛选</>}
          </button>
        </div>
        {expandedFilters && (
          <form onSubmit={search}>
            <div className="customer-filter-grid">
              {queryField('company', '公司名称')}
              {queryField('shortName', '客户简称', undefined, '支持空格或逗号分隔')}
              {queryField('sales', '业务', customerOptions.sales)}
              {queryField('follower', '跟单', customerOptions.follower)}
              <div className="customer-filter-field customer-date-field" role="group" aria-label="开户时间">
                <span>开户时间</span>
                <div>
                  <input type="date" aria-label="开户开始日期" value={draft.openedFrom} onChange={event => setDraft({ ...draft, openedFrom: event.target.value })} />
                  <span aria-hidden="true">至</span>
                  <input type="date" aria-label="开户结束日期" value={draft.openedTo} onChange={event => setDraft({ ...draft, openedTo: event.target.value })} />
                </div>
              </div>
              {queryField('groupName', '客户组名称')}
              {queryField('unit', '经营单位')}
              {queryField('showRates', '展示单价与运费', customerOptions.showRates)}
              {queryField('chatName', '客户群名称')}
              {queryField('code', '客户编码', undefined, '支持空格或逗号分隔')}
              {queryField('status', '状态', customerStatuses)}
              {queryField('level', '客户等级', customerOptions.level)}
              {queryField('source', '客户来源', store.sourceOptions)}
            </div>
            <div className="customer-filter-actions">
              <button type="submit" className="customer-button customer-primary"><Search size={15} /> 查询</button>
              <button type="button" className="customer-button" onClick={resetFilters}>重置</button>
              {filterError && <span className="customer-error" role="alert">{filterError}</span>}
            </div>
          </form>
        )}
      </section>

      <section className="customer-card customer-list" aria-label="客户列表">
        <div className="customer-tabs" aria-label="开户状态">
          <button type="button" aria-pressed={!opened} onClick={() => switchAccountTab(false)}>未开户 <span>{matching.length - openedCount}</span></button>
          <button type="button" aria-pressed={opened} onClick={() => switchAccountTab(true)}>已开户 <span>{openedCount}</span></button>
        </div>
        <div className="customer-tools">
          <button type="button" className="customer-button customer-primary" onClick={() => showDialog({ type: 'editor', id: null })}><Plus size={16} /> 新增客户</button>
          <button type="button" className="customer-button" onClick={() => {
            setGroupToEdit('');
            setGroupName('');
            showDialog({ type: 'groups' });
          }}>客户组管理</button>
          <button type="button" className="customer-button" disabled={!selectedMatching.length} onClick={() => showDialog({ type: 'batch' })}>批量操作 <ChevronDown size={15} /></button>
          <button type="button" className="customer-button" onClick={() => {
            setSourceOptionsDraft(store.sourceOptions.join('\n'));
            showDialog({ type: 'source-options' });
          }}>配置客户来源</button>
          <button type="button" className="customer-button" disabled={!exportRows.length} onClick={exportCustomers}><Download size={16} /> 导出</button>
          {selected.length > 0 && (
            <span className="customer-selection customer-muted">
              已选 {selected.length} 项{selectedMatching.length !== selected.length && '，当前结果 ' + selectedMatching.length + ' 项'}
              <button type="button" className="customer-link" onClick={() => setSelected([])}>清除选择</button>
            </span>
          )}
          <button type="button" className="customer-button customer-columns-button" onClick={() => {
            setVisibleColumns(displayedColumns.map(column => column.key));
            showDialog({ type: 'columns' });
          }}><Settings size={16} /> 表格设置</button>
        </div>
        <div className="customer-table-scroll" ref={scrollArea} tabIndex={0} aria-label="客户表格，可左右滚动">
          <table className="customer-table" style={{ minWidth: displayedColumns.reduce((width, column) => width + column.width, 278) }}>
            <colgroup>
              <col style={{ width: 42 }} /><col style={{ width: 42 }} />
              {displayedColumns.map(column => <col key={column.key} style={{ width: column.width }} />)}
              <col style={{ width: 194 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="customer-fixed-index">序号</th>
                <th scope="col" className="customer-fixed-check">
                  <input ref={selectPage} type="checkbox" aria-label="选择本页全部客户"
                    checked={rows.length > 0 && selectedOnPage === rows.length} disabled={!rows.length}
                    onChange={event => {
                      const ids = rows.map(record => record.id);
                      const checked = event.target.checked;
                      setSelected(previous => checked ? [...new Set([...previous, ...ids])] : previous.filter(id => !ids.includes(id)));
                    }} />
                </th>
                {displayedColumns.map(column => <th scope="col" key={column.key}>{column.title}</th>)}
                <th scope="col" className="customer-fixed-actions">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((record, index) => (
                <tr key={record.id} data-selected={selectedIds.has(record.id)}>
                  <td className="customer-fixed-index">{offset + index + 1}</td>
                  <td className="customer-fixed-check">
                    <input type="checkbox" aria-label={'选择' + record.shortName} checked={selectedIds.has(record.id)}
                      onChange={event => {
                        const checked = event.target.checked;
                        setSelected(previous => checked ? [...previous, record.id] : previous.filter(id => id !== record.id));
                      }} />
                  </td>
                  {displayedColumns.map(({ key }) => {
                    const value = customerColumnValue(record, key, groupNames);
                    return (
                      <td key={key} title={value || undefined} className={key === 'company' ? 'customer-company-cell' : key === 'sourceNote' ? 'customer-source-note' : undefined}>
                        {key === 'status' ? <span className="customer-status" data-status={record.status}>{value}</span>
                          : key === 'shortName' ? <button type="button" className="customer-link customer-name" onClick={() => showDialog({ type: 'editor', id: record.id })}>{value}</button>
                            : value || (key === 'source' || key === 'sourceNote' ? null : <span className="customer-muted">—</span>)}
                      </td>
                    );
                  })}
                  <td className="customer-fixed-actions">
                    <div className="customer-row-actions">
                      {record.status === '未开户' ? (
                        <button type="button" className="customer-link" onClick={() => showDialog({ type: 'status', ids: [record.id], status: '启用', action: '开户' })}>开户</button>
                      ) : (
                        <>
                          <button type="button" className={'customer-link' + (record.status === '启用' ? ' customer-danger' : '')} onClick={() => {
                            const status = record.status === '启用' ? '停用' : '启用';
                            showDialog({ type: 'status', ids: [record.id], status, action: status });
                          }}>{record.status === '启用' ? '停用' : '启用'}</button>
                          <button type="button" className="customer-link" onClick={() => showDialog({ type: 'reset-password', id: record.id })}>重置密码</button>
                        </>
                      )}
                      <button type="button" className="customer-link" onClick={() => showDialog({ type: 'log', id: record.id })}>日志</button>
                      <button type="button" className="customer-link" onClick={() => showDialog({ type: 'row', id: record.id })}>操作 <ChevronDown size={13} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="customer-empty">暂无符合条件的客户</p>}
        </div>
        <nav className="customer-pagination" aria-label="客户列表分页">
          <span>共 {matchingTab.length} 条</span>
          <label>每页
            <select value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}>
              {[10, 20, 50, 100].map(size => <option key={size}>{size}</option>)}
            </select>
          </label>
          <button type="button" className="customer-icon-button" aria-label="上一页" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={17} /></button>
          <label className="customer-page-select" aria-label="当前页">
            <select aria-label="跳转页码" value={currentPage} onChange={event => setPage(Number(event.target.value))}>
              {Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
            </select>
            <span>/ {pageCount} 页</span>
          </label>
          <button type="button" className="customer-icon-button" aria-label="下一页" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={17} /></button>
        </nav>
      </section>
      {notice && <button type="button" className="customer-notice" onClick={() => setNotice('')}><span role="status">{notice}</span> <span aria-hidden="true">×</span></button>}

      {dialog?.type === 'editor' && (!dialog.id || activeRecord) && (
        <CustomerEditor record={activeRecord || null} sourceOptions={store.sourceOptions} onClose={() => showDialog(null)} onSave={saveEditor} />
      )}
      {dialog && dialog.type !== 'editor' && (
        <CustomerDialog onClose={() => showDialog(null)} title={getDialogTitle(dialog)}>
          <div className="customer-dialog-body customer-small-body">
            {dialog.type === 'row' && activeRecord && (
              <div className="customer-dialog-options">
                <p>{activeRecord.shortName} · {activeRecord.code}</p>
                <button type="button" className="customer-button customer-outline" onClick={() => showDialog({ type: 'editor', id: activeRecord.id })}>编辑客户</button>
                <button type="button" className="customer-button" onClick={() => openAssignment([activeRecord.id], activeRecord.groupId)}>设置客户组</button>
              </div>
            )}
            {dialog.type === 'log' && activeRecord && (
              <>
                <p>{activeRecord.shortName} · {activeRecord.code}</p>
                <ul className="customer-log">{activeRecord.logs.map((entry, index) => (
                  <li key={index}><span>{entry.message}</span><time>{entry.time}</time></li>
                ))}</ul>
              </>
            )}
            {dialog.type === 'reset-password' && <p>重置密码需连接正式账号服务。本地页面可查看客户资料和操作记录。</p>}
            {dialog.type === 'status' && (
              <p>确认{dialog.action}{dialog.ids.length === 1
                ? '「' + (store.records.find(record => record.id === dialog.ids[0])?.shortName || '该客户') + '」'
                : '所选的 ' + dialog.ids.length + ' 位客户'}？</p>
            )}
            {dialog.type === 'batch' && (
              <div className="customer-dialog-options">
                <p>当前结果已选 {selectedMatching.length} 项</p>
                <button type="button" className="customer-button" onClick={() => openAssignment(selectedMatching.map(record => record.id))}>设置客户组</button>
                {opened ? (['启用', '停用'] as const).map(status => (
                  <button type="button" key={status} className="customer-button" onClick={() => showDialog({ type: 'status', ids: selectedMatching.map(record => record.id), status, action: status })}>批量{status}</button>
                )) : <button type="button" className="customer-button" onClick={() => showDialog({ type: 'status', ids: selectedMatching.map(record => record.id), status: '启用', action: '开户' })}>批量开户</button>}
              </div>
            )}
            {dialog.type === 'source-options' && (
              <form id="customer-source-options" className="customer-source-options-form" onSubmit={saveSourceOptions}>
                <p id="customer-source-options-hint" className="customer-muted">每行输入一个选项。新建、编辑和查询按这里的顺序显示。</p>
                <label className="customer-editor-field">
                  <span>客户来源选项</span>
                  <textarea rows={9} aria-describedby="customer-source-options-hint" value={sourceOptionsDraft} onChange={event => {
                    setSourceOptionsDraft(event.target.value);
                    setDialogError('');
                  }} />
                </label>
              </form>
            )}
            {dialog.type === 'assign' && (
              <label className="customer-editor-field"><span>客户组</span>
                <select value={assignedGroup} onChange={event => setAssignedGroup(event.target.value)}>
                  <option value="">未分组</option>
                  {store.groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
                </select>
              </label>
            )}
            {dialog.type === 'groups' && (
              <>
                <form className="customer-group-form" onSubmit={saveGroup}>
                  <label className="customer-editor-field"><span>客户组名称</span>
                    <input value={groupName} onChange={event => setGroupName(event.target.value)} maxLength={40} required />
                  </label>
                  <button type="submit" className="customer-button customer-primary">{groupToEdit ? '保存名称' : '新增客户组'}</button>
                  {groupToEdit && <button type="button" className="customer-button" onClick={() => { setGroupName(''); setGroupToEdit(''); }}>取消编辑</button>}
                </form>
                <ul className="customer-log">{store.groups.map(group => <li key={group.id}>
                  <span>{group.name}</span>
                  <button type="button" className="customer-link" onClick={() => { setGroupToEdit(group.id); setGroupName(group.name); setDialogError(''); }}>改名</button>
                </li>)}</ul>
              </>
            )}
            {dialog.type === 'columns' && (
              <div className="customer-column-grid">{columns.map(({ key, title }) => (
                <label key={key}>
                  <input type="checkbox" checked={visibleColumns.includes(key)} onChange={event => setVisibleColumns(event.target.checked
                    ? [...visibleColumns, key] : visibleColumns.filter(column => column !== key))} />
                  {title}
                </label>
              ))}</div>
            )}
          </div>
          <div className="customer-dialog-footer">
            {dialogError && <span className="customer-error" role="alert">{dialogError}</span>}
            <button type="button" className="customer-button" onClick={() => showDialog(null)}>{dialog.type === 'source-options' ? '取消' : '关闭'}</button>
            {dialog.type === 'source-options' && <button type="submit" form="customer-source-options" className="customer-button customer-primary">保存</button>}
            {dialog.type === 'status' && <button type="button" className="customer-button customer-primary" onClick={() => confirmStatus(dialog.ids, dialog.status, dialog.action)}>确定</button>}
            {dialog.type === 'assign' && <button type="button" className="customer-button customer-primary" onClick={() => setCustomerGroup(dialog.ids)}>保存</button>}
            {dialog.type === 'columns' && <button type="button" className="customer-button customer-primary" disabled={!visibleColumns.length} onClick={() => finish(
              commit(latest => ({ ...latest, hiddenColumns: columns.filter(column => !visibleColumns.includes(column.key)).map(column => column.key) })),
              '表格设置已保存。',
            )}>应用</button>}
          </div>
        </CustomerDialog>
      )}
    </main>
  );
}

function getDialogTitle(dialog: Exclude<DialogState, { type: 'editor' }>) {
  switch (dialog.type) {
    case 'groups': return '客户组管理';
    case 'columns': return '表格设置';
    case 'batch': return '批量操作';
    case 'source-options': return '配置客户来源';
    case 'log': return '操作日志';
    case 'row': return '客户操作';
    case 'reset-password': return '重置密码';
    case 'assign': return '设置客户组';
    case 'status': return '确认' + dialog.action;
  }
}
