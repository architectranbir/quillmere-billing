export type Me = { userId: number; displayName: string; isApprover: boolean };
export type TestUser = { signInName: string; displayName: string; description: string };
export type Project = {
  projectId: string; projectName: string | null; customerName: string | null; currency: string | null; dataAsOf: string | null; openAmount: number; billId: number | null; billStatus: string | null;
};
export type Line = {
  entryId: string; type: string; postingDate: string; grade: string | null; text: string | null; quantity: number; appliedRate: number | null; agreedRate: number | null;
  openAmount: number; bill: number; postpone: number; writeOff: number; reason: string | null;
};
export type Finding = { key: string; severity: 'Block' | 'Confirm' | 'Advice'; message: string; entryId: string | null };
export type Bill = {
  billId: number; projectId: string; projectName: string; customerName: string | null; currency: string; purchaseOrder: string | null; status: string; version: number; preparedBy: string; dataAsOf: string;
  sapDocument: string | null; contentHash: string | null; decisionComment: string | null; postingStatus: string | null; postingMessage: string | null;
};
export type BillView = {
  bill: Bill; lines: Line[]; findings: Finding[]; history: { at: string; who: string; action: string; detail: string | null }[]; writeOffLimit: number; needsSave: boolean; canEdit: boolean; canDecide: boolean;
};
export type Approval = {
  billId: number; projectName: string; customerName: string | null; currency: string; billAmount: number; postponeAmount: number; writeOffAmount: number; preparedBy: string; preparedAt: string;
};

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
  if (!response.ok) throw new ApiError(response.status, json?.detail ?? 'Something went wrong. Please try again.');
  return json as T;
}

export const get = <T,>(address: string) => call<T>('GET', address);
export const post = <T,>(address: string, body?: unknown) => call<T>('POST', address, body);

export const money = (value: number, currency: string | null) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency ?? 'GBP' }).format(value);
export const when = (value: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
export const day = (value: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
