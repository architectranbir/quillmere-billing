// A small stand-in for SAP, for development and tests only. Made-up data, kept in memory.
// It is not SAP: addresses and field names are our own and must be compared with the real API description.
import { createServer } from 'node:http';

const time = (id, el, date, partner, grade, text, hours, rate) =>
  ({ entryId: id, billingElementId: el, type: 'Time', postingDate: date, partnerId: partner, grade, text, quantity: hours, appliedRate: rate, openAmount: hours * rate });

const start = () => ({
  mode: 'normal',
  bills: [],
  accruals: [],
  assignments: {
    9100000001: ['ALDER-01', 'BIRCH-01', 'DOGWOOD-01'],
    9100000002: ['CEDAR-01', 'ELDER-01', 'FIR-01'],
    9100000003: [],
    9100000006: ['CEDAR-01', 'FIR-01'],
  },
  projects: {
    'ALDER-01': project('ALDER-01', 'Alder annual review', '71000001', 'Alder Foods Ltd', 'PO-5501', 'Annual review fee', null, [['9200000001', 40]], [
      time('E-1001', 'ALDER-01.B1', '2026-12-02', '9200000001', 'Manager', 'Planning meeting', 8, 230),
      time('E-1002', 'ALDER-01.B1', '2026-12-03', '9200000002', 'Associate', 'Document review, November', 200, 120),
      { entryId: 'E-1003', billingElementId: 'ALDER-01.B1', type: 'Expense', postingDate: '2026-12-04', partnerId: '9200000001', text: 'Train to site', expenseType: 'Travel', quantity: 1, openAmount: 146.5 },
    ], 'Assurance'),
    'BIRCH-01': project('BIRCH-01', 'Birch controls advice', '71000002', 'Birch Transport Ltd', null, 'Controls advice', null, [['9200000003', 60]], [
      time('E-2001', 'BIRCH-01.B1', '2026-12-05', '9200000003', 'Manager', 'Walkthrough', 200, 230),
    ]),
    'CEDAR-01': project('CEDAR-01', 'Cedar system change', '71000003', 'Cedar Energy Ltd', 'PO-7710', 'System change', 'Risk review is open', [['9200000004', 80]], [
      time('E-3001', 'CEDAR-01.B1', '2026-12-08', '9200000004', 'Manager', 'Design work', 10, 240),
    ]),
    'DOGWOOD-01': project('DOGWOOD-01', 'Dogwood readiness check', '71000004', 'Dogwood Homes Ltd', 'PO-8820', 'Readiness check', null, [['9200000005', 120]], [
      time('E-4001', 'DOGWOOD-01.B1', '2026-12-10', '9200000005', 'Manager', 'Interviews', 100, 230),
    ], 'Tax'),
    // One project that breaks many rules at once.
    'ELDER-01': {
      ...project('ELDER-01', 'Elder market study', '71000005', 'Elder Holding GmbH', 'PO-9001', 'Market study', null, [['9200000006', 40], ['9200000007', 10, false]], [
        time('E-5001', 'ELDER-01.B1', '2026-12-11', '9200000006', 'Manager', 'Workshop', 10, 400),
        time('E-5002', 'ELDER-01.B1', '2026-12-12', '9200000007', 'Associate', 'Research', 6, 120),
        { ...time('E-5003', 'ELDER-01.B1', '2026-03-02', '9200000006', 'Manager', 'Early planning', 4, 230), timesPostponed: 3 },
      ]),
      billingCurrency: 'EUR', memberFirm: true, receivingCode: 'RC-4410', taxCode: 'RC0',
      exchangeRate: { fromCurrency: 'GBP', toCurrency: 'EUR', rate: 1.1642, rateDate: '2026-12-24', source: 'Central bank' },
    },
    // A fixed price: billed by milestones, with costs that are still on their way.
    'FIR-01': {
      ...project('FIR-01', 'Fir data migration', '71000006', 'Fir Logistics Ltd', 'PO-9100', 'Data migration', null, [['9200000008', 100]], [
        { entryId: 'M-6001', billingElementId: 'FIR-01.B1', type: 'Milestone', postingDate: '2026-12-01', dueOn: '2026-12-15', text: 'Test migration accepted', quantity: 1, openAmount: 30000 },
        { entryId: 'M-6002', billingElementId: 'FIR-01.B1', type: 'Milestone', postingDate: '2026-12-01', dueOn: '2099-03-31', text: 'Go-live', quantity: 1, openAmount: 45000 },
      ]),
      fixedPrice: true, contractValue: 125000, billedToDate: 50000, openCost: 48000,
      pendingItems: [
        { itemId: 'C-71', type: 'Expense', text: 'Travel claim waiting for a signature', amount: 1240.5, expectedOn: '2027-01-08' },
        { itemId: 'V-18', type: 'Invoice', text: 'Invoice for the test environment', amount: 2100, expectedOn: '2027-01-15' },
      ],
    },
  },
});

function project(projectId, projectName, customerId, customerName, purchaseOrder, element, blockReason, plan, openEntries, businessUnit = 'Advisory') {
  return {
    projectId, projectName, customerId, customerName, purchaseOrder, stage: 'P003', category: 'C', currency: 'GBP', startDate: '2026-07-01', endDate: '2027-06-30',
    profitCentre: 'PC-10', businessUnit, billingEmail: 'accounts@example.test', billingCurrency: 'GBP', taxCode: 'S20', fixedPrice: false, contractValue: null, billedToDate: 0, plannedMargin: 42,
    openCost: Math.round(openEntries.reduce((sum, e) => sum + e.openAmount, 0) * 55) / 100, plannedExpenses: [{ type: 'Travel', amount: 500 }], pendingItems: [], usesProjectBilling: true, changedOn: '2026-12-20T00:00:00Z',
    workPackages: [{ workPackageId: `${projectId}.1`, name: 'Delivery', startDate: '2026-07-01', endDate: '2027-06-30', blocked: false, changedOn: '2026-12-20T00:00:00Z' }],
    plannedHours: plan.map(([partnerId, hours, chargeable = true], i) => ({ workPackageId: `${projectId}.1`, demandId: `00${i + 1}0`, planVersion: '1', supplyId: `00${i + 1}0`, year: 2026, month: 12, partnerId, hours, chargeable })),
    billingElements: [{ billingElementId: `${projectId}.B1`, description: element, nextBillingDate: '2026-12-31', blockReason }],
    rates: [{ grade: 'Manager', hourlyRate: 230 }, { grade: 'Associate', hourlyRate: 120 }],
    openEntries: openEntries.map((e) => ({ workPackageId: e.type === 'Time' ? `${projectId}.1` : undefined, ...e })),
  };
}

let sap = start();

const body = async (req) => { let t = ''; for await (const c of req) t += c; return t ? JSON.parse(t) : {}; };

createServer(async (req, res) => {
  const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(value === undefined ? '' : JSON.stringify(value)); };
  try {
    const url = new URL(req.url, 'http://sap');
    const [, kind, id] = url.pathname.split('/').map(decodeURIComponent);
    const what = `${req.method} ${kind}`;

    if (what === 'GET health') return send(200, { ok: true });
    // Tests change the data and break the connection through these two addresses.
    if (what === 'POST reset') { sap = start(); return send(204); }
    if (what === 'POST control') {
      const c = await body(req);
      if (c.mode) sap.mode = c.mode;
      if (c.assignments) Object.assign(sap.assignments, c.assignments);
      for (const [p, change] of Object.entries(c.projects ?? {})) Object.assign(sap.projects[p], change, { changedOn: new Date().toISOString() });
      return send(204);
    }
    if (sap.mode === 'down') return send(503, { message: 'SAP is not available.' });

    if (what === 'GET assignments') return send(200, (sap.assignments[url.searchParams.get('partner')] ?? []).map((projectId) => ({ projectId, role: 'Manager' })));
    if (what === 'GET projects' && id) return sap.projects[id] ? send(200, sap.projects[id]) : send(404, { message: 'Unknown project.' });
    if (what === 'GET projects') {
      const since = url.searchParams.get('changedSince');
      return send(200, Object.values(sap.projects).filter((p) => !since || p.changedOn >= since).map(({ projectId, changedOn }) => ({ projectId, changedOn })));
    }
    if (what === 'GET accruals') return send(200, sap.accruals.filter((a) => a.reference === url.searchParams.get('reference')).map(({ document }) => ({ document })));
    if (what === 'POST accruals') {
      const a = await body(req);
      if (sap.accruals.some((x) => x.reference === a.reference)) return send(409, { message: 'This reference already exists.' });
      const p = sap.projects[a.projectId];
      const item = p?.pendingItems.find((x) => x.itemId === a.itemId);
      if (!item || item.amount !== a.amount) return send(422, { message: 'This item has changed in SAP.' });
      const document = String(80000001 + sap.accruals.length);
      sap.accruals.push({ document, ...a });
      p.pendingItems = p.pendingItems.filter((x) => x !== item);
      p.openEntries.push({ entryId: `A-${document}`, billingElementId: `${a.projectId}.B1`, type: 'Expense', postingDate: new Date().toISOString().slice(0, 10), text: item.text, quantity: 1, openAmount: item.amount });
      return send(201, { document });
    }
    if (what === 'GET bills') return send(200, sap.bills.filter((b) => b.reference === url.searchParams.get('reference')).map(({ document }) => ({ document })));
    if (what === 'POST bills') {
      const bill = await body(req);
      if (sap.bills.some((b) => b.reference === bill.reference)) return send(409, { message: 'This reference already exists.' });
      const p = sap.projects[bill.projectId];
      if (!p) return send(422, { message: 'Unknown project.' });
      for (const l of bill.lines) {
        const e = p.openEntries.find((x) => x.entryId === l.entryId);
        if (!e || e.openAmount !== l.bill + l.postpone + l.writeOff) return send(422, { message: `Entry ${l.entryId} has changed in SAP.` });
      }
      const document = String(90000001 + sap.bills.length);
      sap.bills.push({ document, ...bill });
      p.openEntries = p.openEntries
        .map((e) => { const l = bill.lines.find((x) => x.entryId === e.entryId); return l ? { ...e, openAmount: l.postpone } : e; })
        .filter((e) => e.openAmount !== 0);
      p.changedOn = new Date().toISOString();
      // The bill is saved, but the caller never hears about it. Happens once.
      if (sap.mode === 'lost-answer') { sap.mode = 'normal'; return req.socket.destroy(); }
      return send(201, { document });
    }
    return send(404, { message: 'Unknown address.' });
  } catch (e) {
    return send(400, { message: e.message });
  }
}).listen(4004, () => console.log('SAP stand-in on port 4004'));
