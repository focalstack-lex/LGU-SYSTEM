// =============================================
// server/lib/ledger.js - Single source of truth for fund balances.
//
// Every route that validates or reports money must use these helpers. The
// event formula mirrors recompute_event_balance() in the database:
//   allocated + transfers in + allocations - transfers out - allocated expenses
// =============================================
const PAGE_SIZE = 1000; // the hosted API returns at most 1000 rows per request

const LEDGER_COLUMNS = 'id, event_id, type, amount, use_allocation, direction';
const INCOME_TYPES = ['donation', 'collection', 'allocation'];

// Reads every row of a query, one page at a time. A plain select stops
// silently at 1000 rows, which would make every balance wrong after that.
// buildQuery must return a fresh query with a stable order on each call.
async function fetchAllRows(buildQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return { data: rows, error: null };
  }
}

function fetchLedger(supabase, columns = LEDGER_COLUMNS) {
  return fetchAllRows(() => supabase.from('transactions').select(columns).order('id', { ascending: true }));
}

function emptyStats() {
  return { income: 0, expenses: 0, alloc_expenses: 0, transfers_in: 0, transfers_out: 0 };
}

function addToStats(stats, tx) {
  const amount = Number(tx.amount) || 0;
  if (tx.type === 'expense') {
    stats.expenses += amount;
    if (tx.use_allocation) stats.alloc_expenses += amount;
  } else if (tx.type === 'transfer') {
    if (tx.direction === 'in') stats.transfers_in += amount;
    else if (tx.direction === 'out') stats.transfers_out += amount;
  } else if (tx.type === 'allocation') {
    stats.transfers_in += amount;
  } else {
    stats.income += amount;
  }
  return stats;
}

// Totals for one event, given only that event's transactions.
function eventStats(txs) {
  return (txs || []).reduce(addToStats, emptyStats());
}

// Totals per event id for a whole ledger.
function statsByEvent(txs) {
  const map = new Map();
  for (const tx of txs || []) {
    if (!tx.event_id) continue;
    if (!map.has(tx.event_id)) map.set(tx.event_id, emptyStats());
    addToStats(map.get(tx.event_id), tx);
  }
  return map;
}

function eventRemaining(event, stats = emptyStats()) {
  return (Number(event.allocated_budget) || 0) + stats.transfers_in - stats.transfers_out - stats.alloc_expenses;
}

// General Fund position. Transfers between events do not touch it; a transfer
// out of the General Fund (no event_id) does.
function generalFund(txs, events) {
  let income = 0, generalExpense = 0, transferredOut = 0;
  for (const tx of txs || []) {
    const amount = Number(tx.amount) || 0;
    if (INCOME_TYPES.includes(tx.type)) income += amount;
    // An expense outside any event has no allocation to draw from, whatever its flag says.
    else if (tx.type === 'expense' && (!tx.use_allocation || !tx.event_id)) generalExpense += amount;
    else if (tx.type === 'transfer' && !tx.event_id) transferredOut += tx.direction === 'in' ? -amount : amount;
  }
  // Reserved for events = their allocations plus what was transferred to them.
  const allocated = (events || []).reduce((sum, e) => sum + (Number(e.allocated_budget) || 0), 0);
  const reserved = allocated + transferredOut;
  return { income, generalExpense, reserved, available: income - generalExpense - reserved };
}

// Full summary shared by the private and public report endpoints.
function summarize(txs, events) {
  const breakdown = { expense: 0, donation: 0, collection: 0, allocation: 0, transfer: 0, dashboard_expense: 0, total_system_expense: 0 };
  for (const tx of txs || []) breakdown[tx.type] = (breakdown[tx.type] || 0) + (Number(tx.amount) || 0);

  const fund = generalFund(txs, events);
  const stats = statsByEvent(txs);
  const deficits = (events || []).reduce((sum, e) => sum + Math.max(0, -eventRemaining(e, stats.get(e.id))), 0);
  breakdown.total_system_expense = breakdown.expense;
  breakdown.dashboard_expense = fund.generalExpense;

  return {
    totalIncome: fund.income,
    totalExpense: breakdown.expense,
    generalExpense: fund.generalExpense,
    reservedEnvelopes: fund.reserved,
    totalEnvelopeDeficits: deficits,
    availableGeneralFund: fund.available, // the limit new budgets are checked against
    remainingBalance: fund.available - deficits,
    breakdown,
  };
}

module.exports = { INCOME_TYPES, fetchAllRows, fetchLedger, eventStats, statsByEvent, eventRemaining, generalFund, summarize };
