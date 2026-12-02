import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { FileText, Plus, Trash2, X } from 'lucide-react';
import { canSaveCustomerSource, customerOptions, emptyContact, emptyCustomer, type CustomerAttachment, type CustomerContact, type CustomerFields, type CustomerRecord } from './customerData';

type TextField = Exclude<keyof CustomerFields, 'attachments' | 'contacts'>;
type Entry = [key: TextField, label: string];

const basics: Entry[] = [
  ['shortName', '客户简称'], ['unit', '经营单位'], ['follower', '跟单'], ['sales', '业务员'],
  ['credit', '账期'], ['hold', '逾期扣货'], ['finance', '财务'], ['level', '客户等级'],
];
const billingAndContract: Entry[] = [
  ['billingPoint', '计费时间节点'], ['showRates', '展示单价与运费'], ['contract', '签订合同'],
];
const verification: Entry[] = [
  ['company', '公司名称'], ['legalRepresentative', '公司法人'],
  ['address', '详细地址'], ['licenseNumber', '营业执照号码'],
];

export function CustomerDialog({ title, onClose, children, drawer = false }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  drawer?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [title]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className={'customer-dialog' + (drawer ? ' customer-drawer' : '')}
      onCancel={event => { event.preventDefault(); onClose(); }}
    >
      <div className="customer-dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="customer-icon-button" aria-label="关闭" onClick={onClose}><X size={19} /></button>
      </div>
      {children}
    </dialog>
  );
}

function readAttachment(file: File): Promise<CustomerAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ id: crypto.randomUUID(), name: file.name, url: String(reader.result) });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function CustomerEditor({ record, sourceOptions, onClose, onSave }: {
  record: CustomerRecord | null;
  sourceOptions: readonly string[];
  onClose: () => void;
  onSave: (fields: CustomerFields) => string | undefined;
}) {
  const [fields, setFields] = useState<CustomerFields>(() => record
    ? Object.assign({}, emptyCustomer, Object.fromEntries(
      (Object.keys(emptyCustomer) as (keyof CustomerFields)[]).map(key => [key, record[key] ?? emptyCustomer[key]]),
    ))
    : emptyCustomer);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const attachmentButton = useRef<HTMLInputElement>(null);
  const sourceSelect = useRef<HTMLSelectElement>(null);
  const originalSource = record?.source ?? '';
  const hasHistoricalSource = originalSource !== '' && !sourceOptions.includes(originalSource);
  const sourceIsValid = canSaveCustomerSource(fields.source, sourceOptions, record ? originalSource : undefined);

  function setField(key: TextField, value: string) {
    setFields(previous => ({ ...previous, [key]: value }));
  }

  function updateContact(index: number, key: keyof CustomerContact, value: string) {
    setFields(previous => ({
      ...previous,
      contacts: previous.contacts.map((contact, position) => position === index ? { ...contact, [key]: value } : contact),
    }));
  }

  function adjustContacts(index?: number) {
    setFields(previous => ({
      ...previous,
      contacts: index === undefined ? [...previous.contacts, emptyContact] : previous.contacts.filter((_, position) => index !== position),
    }));
  }

  async function addAttachments(files: File[]) {
    setError('');
    if (!files.length) return;
    const accepted = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
    if (files.some(file => !accepted.includes(file.type) || file.size > 2 * 1024 * 1024)) {
      setError('请选择单个不超过 2 MB 的 JPG、PNG、WebP、GIF 或 PDF 文件。');
      return;
    }
    setReading(true);
    try {
      const attachments = await Promise.all(files.map(readAttachment));
      setFields(previous => ({ ...previous, attachments: [...previous.attachments, ...attachments] }));
    } catch {
      setError('附件读取失败，请重新选择文件。');
    } finally {
      setReading(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reading) return;
    const required: Entry[] = [...basics, ...billingAndContract, ...verification, ['chatName', '客户群名称']];
    const missing = required.find(([key]) => !fields[key].trim());
    if (missing) {
      setError('请填写' + missing[1] + '。');
      return;
    }
    if (!sourceIsValid) {
      setError('请选择当前可用的客户来源。');
      sourceSelect.current?.focus();
      return;
    }
    if (!fields.attachments.length) {
      setError('请添加营业执照。');
      attachmentButton.current?.focus();
      return;
    }
    if (fields.contacts.some(contact => !contact.name.trim() || !contact.phone.trim())) {
      setError('请填写每位联系人的姓名和联系电话。');
      return;
    }
    const cleaned = { ...fields };
    const textKeys: TextField[] = [...required.map(([key]) => key), 'sender', 'overseasContact'];
    for (const key of textKeys) cleaned[key] = fields[key].trim();
    cleaned.contacts = cleaned.contacts.map(({ name, phone, address, email }) => ({
      name: name.trim(), phone: phone.trim(), address: address.trim(), email: email.trim(),
    }));
    setError(onSave(cleaned) || '');
  }

  function field([key, label]: Entry) {
    const options = customerOptions[key as keyof typeof customerOptions];
    return (
      <label key={key} className="customer-editor-field">
        <span>{label}<span className="customer-required" aria-hidden="true"> *</span></span>
        {options ? (
          <select value={fields[key]} onChange={event => setField(key, event.target.value)} required>
            <option value="">请选择</option>
            {options.map(option => <option key={option}>{option}</option>)}
          </select>
        ) : (
          <input value={fields[key]} onChange={event => setField(key, event.target.value)} placeholder={'请输入' + label} required />
        )}
      </label>
    );
  }

  return (
    <CustomerDialog title={record ? '编辑客户' : '新增客户'} onClose={onClose} drawer>
      <form className="customer-drawer-form" onSubmit={submit}>
        <div className="customer-dialog-body">
          <section className="customer-editor-section">
            <h3>基础信息</h3>
            <div className="customer-editor-grid">
              {basics.map(field)}
              <label className="customer-editor-field">
                <span>客户来源{!record && <span className="customer-required" aria-hidden="true"> *</span>}</span>
                <select ref={sourceSelect} value={sourceIsValid ? fields.source : ''} onChange={event => setField('source', event.target.value)} required={!record}>
                  <option value="" disabled={!record || Boolean(originalSource)}>请选择客户来源</option>
                  {hasHistoricalSource && <option value={originalSource}>{originalSource}（历史来源）</option>}
                  {sourceOptions.map(option => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
              <label className="customer-editor-field">
                <span>来源说明</span>
                <textarea rows={2} value={fields.sourceNote} onChange={event => setField('sourceNote', event.target.value)} placeholder="选填，可记录展会、活动名称或转介绍情况" />
              </label>
              {billingAndContract.map(field)}
            </div>
          </section>
          <section className="customer-editor-section">
            <h3>认证资料</h3>
            <div className="customer-editor-grid">{verification.map(field)}</div>
            <div className="customer-attachment-field">
              <span>营业执照<span className="customer-required" aria-hidden="true"> *</span></span>
              <div className="customer-attachments">
                {fields.attachments.map(attachment => (
                  <div className="customer-attachment" key={attachment.id}>
                    {attachment.url?.startsWith('data:image/') ? (
                      <img src={attachment.url} alt="" />
                    ) : <FileText size={18} aria-hidden="true" />}
                    {attachment.url ? <a href={attachment.url} download={attachment.name} title={attachment.name}>{attachment.name}</a> : <span title={attachment.name}>{attachment.name}</span>}
                    <button type="button" className="customer-icon-button" aria-label={'移除' + attachment.name} onClick={() => setFields(previous => ({
                      ...previous, attachments: previous.attachments.filter(item => item.id !== attachment.id),
                    }))}><X size={15} /></button>
                  </div>
                ))}
                <label className="customer-upload">
                  <Plus size={16} aria-hidden="true" /> 添加营业执照
                  <input ref={attachmentButton} type="file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf" multiple disabled={reading}
                    onChange={(event: ChangeEvent<HTMLInputElement>) => {
                      const input: HTMLInputElement = event.currentTarget;
                      const files = Array.from(input.files || []);
                      input.value = '';
                      void addAttachments(files);
                    }} />
                </label>
              </div>
            </div>
          </section>
          <section className="customer-editor-section">
            <h3>联系人</h3>
            {field(['chatName', '客户群名称'])}
            {fields.contacts.map((contact, index) => (
              <fieldset className="customer-contact" key={index}>
                <legend>联系人 {index + 1}</legend>
                <div className="customer-editor-grid">
                  {([
                    ['name', '联系人', 'text', true], ['phone', '联系电话', 'tel', true],
                    ['address', '地址', 'text', false], ['email', '邮箱', 'email', false],
                  ] as const).map(([key, label, type, required]) => (
                    <label className="customer-editor-field" key={key}>
                      <span>{label}{required && <span className="customer-required" aria-hidden="true"> *</span>}</span>
                      <input value={contact[key]} type={type} onChange={event => updateContact(index, key, event.target.value)} placeholder={'请输入' + label} required={required} />
                    </label>
                  ))}
                </div>
                {index > 0 && <button type="button" className="customer-link customer-remove-contact" onClick={() => adjustContacts(index)}><Trash2 size={14} /> 移除联系人</button>}
              </fieldset>
            ))}
            <button type="button" className="customer-button customer-outline" onClick={() => adjustContacts()}><Plus size={15} /> 添加联系人</button>
          </section>
          <section className="customer-editor-section">
            <h3>其他信息</h3>
            <div className="customer-editor-grid">
              <label className="customer-editor-field"><span>货物发送人</span><textarea rows={3} value={fields.sender} onChange={event => setField('sender', event.target.value)} /></label>
              <label className="customer-editor-field"><span>境外通知人</span><textarea rows={3} value={fields.overseasContact} onChange={event => setField('overseasContact', event.target.value)} /></label>
            </div>
          </section>
        </div>
        <div className="customer-dialog-footer">
          {error && <span className="customer-error" role="alert">{error}</span>}
          <button type="button" className="customer-button" onClick={onClose}>取消</button>
          <button type="submit" className="customer-button customer-primary" disabled={reading}>{reading ? '读取附件中' : '确定'}</button>
        </div>
      </form>
    </CustomerDialog>
  );
}
