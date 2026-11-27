import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, CircleAlert, Link2, X } from 'lucide-react';
import {
  findWaybillCandidates, parseWaybillNumbers, resolveWaybillLinks, waybillKey,
} from './reservationWaybills';
import type { ReservationWaybill, ReservationWaybillLink } from './reservationWaybills';
import './ReservationWaybillInput.css';

type Props = {
  id: string;
  customer: string;
  catalog: ReservationWaybill[];
  links: ReservationWaybillLink[];
  draft: string;
  owners: ReadonlyMap<string, string>;
  onChange: (links: ReservationWaybillLink[], draft: string) => void;
};

export default function ReservationWaybillInput({ id, customer, catalog, links, draft, owners, onChange }: Props) {
  const [openNumber, setOpenNumber] = useState('');
  const [entryNotice, setEntryNotice] = useState('');
  const [position, setPosition] = useState({ left: 12, top: 12, width: 360 });
  const editor = useRef<HTMLTextAreaElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const editorBox = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement>(null);
  const popup = useRef<HTMLElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintId = `${id}-hint`;
  const conflictId = `${id}-conflicts`;
  const detailId = `${id}-detail`;
  const entries = links.map(link => {
    const candidates = findWaybillCandidates(customer, link.number, catalog);
    const available = candidates.filter(candidate => !owners.has(waybillKey(candidate)));
    const conflicts = candidates.filter(candidate => owners.has(waybillKey(candidate)) &&
      (!available.length || link.waybillNumbers.includes(waybillKey(candidate))));
    const tone = !customer ? 'pending' : !candidates.length || conflicts.length ? 'error' :
      link.waybillNumbers.length ? 'linked' : 'pending';
    return { link, candidates, available, conflicts, tone };
  });
  const conflictingWaybills = [...new Map(entries.flatMap(entry => entry.conflicts.map(waybill => [waybillKey(waybill), waybill] as const))).values()];
  const active = entries.find(entry => entry.link.number === openNumber);
  const pending = entries.filter(entry => entry.tone !== 'linked').length;
  const popupRoot = field.current?.closest('dialog');

  function cancelClose() {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }

  function closePopup() {
    cancelClose();
    setOpenNumber('');
  }

  function scheduleClose() {
    cancelClose();
    closeTimer.current = setTimeout(closePopup, 180);
  }

  function showPopup(number: string, target: HTMLElement) {
    cancelClose();
    anchor.current = target;
    setOpenNumber(number);
  }

  function dismissPopup() {
    closePopup();
    focusInput();
  }

  useLayoutEffect(() => {
    if (!openNumber || !anchor.current || !popup.current || !editorBox.current) return;
    const box = anchor.current.getBoundingClientRect();
    const inputBox = editorBox.current.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 24);
    const height = popup.current.getBoundingClientRect().height;
    const top = inputBox.bottom + height + 12 < window.innerHeight ? inputBox.bottom + 7 : Math.max(12, inputBox.top - height - 7);
    setPosition({ left: Math.max(12, Math.min(box.left, window.innerWidth - width - 12)), top, width });
  }, [openNumber, active?.candidates.length, active?.available.length, active?.conflicts.length, active?.link.waybillNumbers.length]);

  useEffect(() => {
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!field.current?.contains(target) && !popup.current?.contains(target)) closePopup();
    };
    const scroll = (event: Event) => { if (!popup.current?.contains(event.target as Node)) closePopup(); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', closePopup);
    return () => {
      cancelClose();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', closePopup);
    };
  }, []);

  useEffect(() => { closePopup(); setEntryNotice(''); }, [customer]);

  function commit(value: string) {
    const numbers = parseWaybillNumbers(value);
    if (!numbers.length) return;
    const resolved = resolveWaybillLinks(customer, value, links, catalog);
    onChange(resolved, '');
    setEntryNotice(links.length + numbers.length > resolved.length ? '重复输入的编号已自动合并。' : '');
  }

  function focusInput() {
    editor.current?.focus();
  }

  function removeConflicts() {
    const cleaned = entries.flatMap(({ link, conflicts, available }) => {
      if (!conflicts.length) return [link];
      if (!available.length) return [];
      return [{ ...link, waybillNumbers: link.waybillNumbers.filter(number => !owners.has(number)) }];
    });
    onChange(cleaned, draft);
    closePopup();
    setEntryNotice('已移除重复运单，其他已填内容已保留。');
    focusInput();
  }

  return (
    <div ref={field} className="rw-waybill-field" onKeyDown={event => {
      if (event.key === 'Escape' && active) {
        event.preventDefault();
        event.stopPropagation();
        dismissPopup();
      }
    }}>
      <label className="rw-waybill-label" htmlFor={id}>预留运单号</label>
      <div className="rw-waybill-entry">
        <div ref={editorBox} className={`rw-waybill-editor${conflictingWaybills.length ? ' has-conflicts' : ''}`} onClick={event => {
          if (event.target === event.currentTarget) focusInput();
        }}>
          {entries.map(({ link, tone, conflicts, candidates }) => (
            <span className={`rw-waybill-tag is-${tone}`} key={link.number} onMouseEnter={event => showPopup(link.number, event.currentTarget)}
              onMouseLeave={scheduleClose}>
              <button type="button" className="rw-waybill-tag-number" aria-label={`查看编号 ${link.number} 关联信息`}
                aria-haspopup="dialog" aria-expanded={active?.link === link} aria-controls={active?.link === link ? detailId : undefined}
                onFocus={event => showPopup(link.number, event.currentTarget.parentElement!)} onBlur={scheduleClose}
                onClick={event => {
                  showPopup(link.number, event.currentTarget.parentElement!);
                  if (event.detail === 0) window.requestAnimationFrame?.(() => {
                    const target = popup.current?.querySelector<HTMLElement>('input:not([disabled])') ?? popup.current?.querySelector('button');
                    target?.focus();
                  });
                }}>
                {tone === 'linked' ? <Link2 size={12} aria-hidden="true" /> : <CircleAlert size={12} aria-hidden="true" />}
                <span>{link.number}</span>
                {conflicts.length ? <small>重复预留</small> : candidates.length > 1 &&
                  <small>{link.waybillNumbers.length ? `已选 ${link.waybillNumbers.length} 票` : '待选运单'}</small>}
              </button>
              <button type="button" className="rw-waybill-tag-remove" aria-label={`移除编号 ${link.number}`}
                onMouseDown={event => event.preventDefault()}
                onClick={() => {
                  onChange(links.filter(item => item !== link), draft);
                  closePopup();
                }}><X size={12} aria-hidden="true" /></button>
            </span>
          ))}
          <textarea ref={editor} id={id} aria-invalid={conflictingWaybills.length > 0}
            aria-describedby={conflictingWaybills.length ? `${hintId} ${conflictId}` : hintId} rows={1} value={draft}
            placeholder={links.length ? '继续输入或粘贴单号…' : '输入或粘贴单号，支持逗号、空格、换行分隔'}
            onFocus={closePopup}
            onChange={event => { onChange(links, event.target.value); setEntryNotice(''); }}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              commit(event.currentTarget.value);
            }}
            onBlur={event => commit(event.currentTarget.value)}
            onPaste={event => {
              const pasted = event.clipboardData.getData('text/plain');
              if (!pasted) return;
              event.preventDefault();
              const input = event.currentTarget;
              commit(input.value.slice(0, input.selectionStart) + pasted + input.value.slice(input.selectionEnd));
            }} />
        </div>
        <p id={hintId} className="rw-waybill-hint">支持系统运单号、客户单号。粘贴、回车或失焦自动识别。</p>
        <p className="rw-waybill-hint">同一运单仅可关联一个预留单。</p>
        {entryNotice && <p className="rw-waybill-hint" role="status">{entryNotice}</p>}
        {conflictingWaybills.length > 0 && <div id={conflictId} className="rw-waybill-conflicts">
          <div role="status">
            <strong>{conflictingWaybills.length} 票运单重复预留，暂无法保存</strong>
            <ul>{conflictingWaybills.map(waybill => <li key={waybillKey(waybill)}>运单 {waybill.number} 已关联预留单 {owners.get(waybillKey(waybill))}</li>)}</ul>
          </div>
          <button type="button" onClick={removeConflicts}>移除全部重复运单</button>
        </div>}
        {!conflictingWaybills.length && pending > 0 && <p className="rw-waybill-status" role="status">有 {pending} 个编号待处理，悬浮或点击标签查看详情。</p>}
        {active && popupRoot && createPortal(<section ref={popup} className="rw-waybill-candidates" id={detailId}
          role="dialog" aria-label={`编号 ${active.link.number} 关联详情`} style={position}
          onMouseEnter={cancelClose} onMouseLeave={scheduleClose} onFocus={cancelClose}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) scheduleClose(); }}>
          <header>
            <strong>{active.link.number}</strong>
            <button type="button" className="rw-waybill-tag-remove" aria-label="关闭编号详情" onClick={dismissPopup}><X size={14} aria-hidden="true" /></button>
          </header>
          {!customer ? <p className="rw-waybill-status">请先选择客户，选择后将重新识别。</p> :
            !active.candidates.length ? <p className="rw-waybill-status is-error">未匹配当前客户的运单，请核对编号或移除。</p> : <>
              {active.candidates.length > 1 ? <div className="rw-waybill-candidate-summary" role="status">
                <p>匹配到 {active.candidates.length} 票运单，请选择需要关联的运单。</p>
                <div><span>可关联 {active.available.length} 票</span><span>已占用 {active.candidates.length - active.available.length} 票</span>
                  <span>已选 {active.link.waybillNumbers.length} 票</span></div>
                <p>{active.available.length ? '仅关联勾选的运单，未选运单不影响保存。' : '全部运单已被其他预留单占用，当前编号无法关联。'}</p>
              </div> : !active.conflicts.length && <p className="rw-waybill-status is-linked"><CheckCircle2 size={13} aria-hidden="true" />识别成功，可关联</p>}
              {active.conflicts.length > 0 && <p className="rw-waybill-status is-error">对应运单已被占用，请调整关联选择或移除编号。</p>}
              <ul className="rw-waybill-candidate-list">
                {active.candidates.map(waybill => {
                  const key = waybillKey(waybill);
                  const owner = owners.get(key);
                  const selected = active.link.waybillNumbers.includes(key);
                  return <li key={key}>
                    <div className="rw-waybill-candidate-heading"><strong>{waybill.number}</strong>
                      <span className={owner ? 'is-occupied' : 'is-available'}>{owner ? '已占用' : '可关联'}</span></div>
                    {active.candidates.length > 1 && <label className="rw-waybill-choice">
                      <input type="checkbox" checked={selected} disabled={Boolean(owner) && !selected}
                        aria-label={`关联运单 ${waybill.number}`} onChange={event => {
                          const checked = event.currentTarget.checked;
                          if (checked && owner) return;
                          onChange(links.map(link => link === active.link ? {
                            ...link,
                            waybillNumbers: checked ? [...link.waybillNumbers, key] :
                              link.waybillNumbers.filter(number => number !== key),
                          } : link), draft);
                        }} />
                      关联此运单
                    </label>}
                    <dl>
                      <div><dt>系统运单号</dt><dd>{waybill.number}</dd></div>
                      <div><dt>客户单号</dt><dd>{waybill.customerNumber || '—'}</dd></div>
                      <div><dt>FBA号</dt><dd>{waybill.fbaNumber || '—'}</dd></div>
                    </dl>
                    {owner && <p className="rw-waybill-status is-error">已关联预留单 {owner}</p>}
                  </li>;
                })}
              </ul>
            </>}
        </section>, popupRoot)}
      </div>
    </div>
  );
}
