export type ReservationWaybill = {
  id?: string;
  number: string;
  customerNumber: string;
  fbaNumber?: string;
  customer: string;
  salesperson?: string;
  merchandiser?: string;
  detail: string[];
  remark?: string;
};

export type ReservationWaybillLink = { number: string; waybillNumbers: string[] };

const normalizeNumber = (number: string) => number.trim().toUpperCase();
const aliases = (waybill: ReservationWaybill) => [waybill.number, waybill.customerNumber];
export const parseWaybillNumbers = (text: string) => text.split(/[\s,，;；]+/).filter(Boolean);

export const waybillKey = (waybill: ReservationWaybill) => waybill.id ?? waybill.number;

export function findWaybillCandidates(customer: string, input: string, catalog: ReservationWaybill[]) {
  const target = normalizeNumber(input);
  if (!customer || !target) return [];
  return catalog.filter(waybill => waybill.customer === customer && aliases(waybill).some(number => normalizeNumber(number) === target));
}

export function resolveWaybillLinks(customer: string, draft: string, current: ReservationWaybillLink[], catalog: ReservationWaybill[]) {
  const inputs = new Map(current.map(link => [normalizeNumber(link.number), link]));
  for (const number of parseWaybillNumbers(draft)) {
    const key = normalizeNumber(number);
    if (!inputs.has(key)) inputs.set(key, { number, waybillNumbers: [] });
  }
  return [...inputs.values()].map(link => {
    const candidates = findWaybillCandidates(customer, link.number, catalog).map(waybillKey);
    return {
      number: link.number,
      waybillNumbers: candidates.length === 1 ? candidates : [...new Set(link.waybillNumbers)].filter(number => candidates.includes(number)),
    };
  });
}

export function validateWaybillLinks(customer: string, links: ReservationWaybillLink[], catalog: ReservationWaybill[]) {
  const missing = links.filter(link => !findWaybillCandidates(customer, link.number, catalog).length);
  if (missing.length) throw new Error(`以下编号未匹配当前客户的运单，请修正或移除：${missing.map(link => link.number).join('、')}`);
  const pending = links.filter(link => !link.waybillNumbers.length);
  if (pending.length) throw new Error(`请为以下编号勾选需要关联的运单：${pending.map(link => link.number).join('、')}`);
}

export const linkedWaybillNumbers = (links?: ReservationWaybillLink[]) =>
  [...new Set(links?.flatMap(link => link.waybillNumbers))];

export function linkedWaybills(links: ReservationWaybillLink[] | undefined, catalog: ReservationWaybill[]) {
  const numbers = linkedWaybillNumbers(links);
  return numbers.flatMap(number => catalog.find(waybill => waybillKey(waybill) === number) ?? []);
}

export function matchesReservedWaybill(links: ReservationWaybillLink[] | undefined, query: string, catalog: ReservationWaybill[]) {
  const terms = parseWaybillNumbers(query).map(normalizeNumber);
  if (!terms.length) return true;
  const numbers = new Set([
    ...linkedWaybills(links, catalog).flatMap(aliases),
  ].filter(Boolean).map(normalizeNumber));
  return terms.length === 1 ? [...numbers].some(number => number.includes(terms[0])) : terms.some(term => numbers.has(term));
}

export function reservedPickingVolume(links: ReservationWaybillLink[] | undefined, catalog: ReservationWaybill[]) {
  const volume = linkedWaybills(links, catalog).reduce((sum, waybill) => sum + (Number(waybill.detail[7]) || 0), 0);
  return Number(volume.toFixed(6));
}
