export type Me = { userId: number; displayName: string; isApprover: boolean; isSupport: boolean };
export type TestUser = { signInName: string; displayName: string; description: string };
export type Finding = { rule: string; key: string; severity: 'Block' | 'Confirm' | 'Advice'; message: string; entryId: string | null };
export type Project = {
  projectId: string; projectName: string | null; customerId: string | null; customerName: string | null; currency: string | null; businessUnit: string | null; startDate: string | null; endDate: string | null;
  billingDue: string | null; dataAsOf: string | null; openAmount: number; billId: number | null; billStatus: string | null; findings: Finding[];
  profitCentre?: string | null; managers?: string | null; writeOffAmount?: number | null; decided?: boolean; decisionComment?: string | null; changedAt?: string | null;
};
export type Line = {
  entryId: string; type: string; postingDate: string; grade: string | null; text: string | null; quantity: number; appliedRate: number | null; agreedRate: number | null;
  openAmount: number; bill: number; postpone: number; writeOff: number; reason: string | null; workPackage: string | null; dueOn: string | null; element?: string | null; personIsPlanned?: boolean; ageInDays?: number; timesPostponed?: number;
};
export type Money = {
  taxDescription: string | null; taxPercentage: number | null; exchangeRate: number | null; exchangeDate: string | null; exchangeSource: string | null;
  isFixedPrice: boolean; contractValue: number | null; billedToDate: number | null; openCost: number | null; plannedMargin: number | null;
};
export type Pending = { itemId: string; type: string; text: string; amount: number; expectedOn: string | null; accrualStatus: string | null; sapDocument: string | null; message: string | null };
export type Alert = { code: string; reference: string; openedAt: string; status: string | null; attempts: number | null; message: string | null };
export type Bill = {
  billId: number; projectId: string; projectName: string; customerName: string | null; currency: string; purchaseOrder: string | null; status: string; version: number; preparedBy: string; dataAsOf: string;
  sapDocument: string | null; contentHash: string | null; decisionComment: string | null; postingStatus: string | null; postingMessage: string | null; billingCurrency: string | null; businessUnit: string | null; requestedAt: string | null;
  customerId?: string | null; billingEmail?: string | null; isMemberFirm?: boolean; endClient?: string | null; receivingCode?: string | null; requestNote?: string | null;
};
export type BillView = {
  bill: Bill; lines: Line[]; findings: Finding[]; history: { at: string; who: string; action: string; detail: string | null }[]; writeOffLimit: number; approval: { everyBill: boolean; writeOffPercent: number; reason: string | null }; money: Money; text: { text: string; draftedByAi: boolean } | null; pending: Pending[]; needsSave: boolean; canEdit: boolean; canDecide: boolean; summary: string;
};
export type Approval = {
  billId: number; projectId: string; projectName: string; customerName: string | null; currency: string; billAmount: number; postponeAmount: number; writeOffAmount: number; writeOffLimit: number; requestedBy: string; requestedAt: string;
  status: string; decidedByMe: boolean; businessUnit?: string | null; openAmount?: number | null; bookings?: number; neededApproval?: boolean; decidedAt?: string | null; decisionComment?: string | null;
};
export type Source = { number: number; document: string; title: string; section: string; version: string; text: string };
export type Answer = { answer: string; kind: 'Data' | 'Model' | 'Refused' | 'HeldBack' | 'Off' | 'Failed'; sources: Source[] };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function call<T>(method: string, address: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(address, {
      method,
      headers: { 'X-Quillmere': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'There is no connection. Please check your network and try again.');
  }
  const text = await response.text();
  const json = text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : undefined;
  if (!response.ok) throw new ApiError(response.status, json?.detail ?? (response.status === 429 ? 'That was a lot of questions. Please wait a minute.' : 'Something went wrong. Please try again.'));
  return json as T;
}

export const get = <T,>(address: string) => call<T>('GET', address);
export const post = <T,>(address: string, body?: unknown) => call<T>('POST', address, body);

export const money = (value: number, currency: string | null) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency ?? 'GBP' }).format(value);
const two = (n: number) => String(n).padStart(2, '0');
export const day = (value: string) => { const d = new Date(value); return `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`; };
export const when = (value: string) => { const d = new Date(value); return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`; };
export const daysSince = (value: string) => Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000);
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The billing period is the current month. */
export const period = (now = new Date()) => ({ name: new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(now), range: `01.${two(now.getMonth() + 1)} – ${two(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())}.${two(now.getMonth() + 1)}.${now.getFullYear()}` });
