const express  = require('express');
const router   = express.Router();
const supabase = require('../lib/supabase');
const PDFDocument = require('pdfkit');
const ExcelJS    = require('exceljs');
const { isValidUUID } = require('../lib/validate');
const { INCOME_TYPES, fetchAllRows, fetchLedger, eventStats, statsByEvent, eventRemaining, summarize } = require('../lib/ledger');
const { logError } = require('../lib/logger');
const { requireOfficer } = require('../middleware/roles');

// Signs storage-backed receipt paths for export; legacy links pass through.
async function signReceipt(tx) {
  if (tx.receipt_url && tx.receipt_url.startsWith('receipts/')) {
    const { data, error } = await supabase.storage
      .from('receipts')
      .createSignedUrl(tx.receipt_url.replace(/^receipts\//, ''), 3600);
    if (!error && data?.signedUrl) {
      return { ...tx, receipt_url: data.signedUrl };
    }
  }
  return tx;
}

// Header values must be plain ASCII without quotes: a dash or an emoji in an
// event name makes setHeader throw.
function reportFilename(eventName, ext) {
  const slug = String(eventName || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `LGU-Report-${slug || 'Event'}.${ext}`;
}

// Robust date formatter: parses YYYY-MM-DD components directly to prevent UTC midnight timezone shift
function fmtDate(d) {
  if (!d) return '-';
  const match = String(d).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    return new Date(year, month, day).toLocaleDateString('en-PH', {
      year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila'
    });
  }
  return new Date(d).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila'
  });
}

function typeLabel(tx) {
  return tx.type.toUpperCase() + (tx.type === 'transfer' && tx.direction ? ` ${tx.direction.toUpperCase()}` : '');
}

// Income, net transfers and expenses of one event. Allocations recorded on the
// event are income here; transfers are listed separately because they only
// move money between budgets.
function reportTotals(transactions) {
  const sum = (test) => (transactions || []).filter(test).reduce((t, tx) => t + (Number(tx.amount) || 0), 0);
  const income = sum(tx => INCOME_TYPES.includes(tx.type));
  const expense = sum(tx => tx.type === 'expense');
  const netTransfers = sum(tx => tx.type === 'transfer' && tx.direction === 'in')
                     - sum(tx => tx.type === 'transfer' && tx.direction === 'out');
  return { income, expense, netTransfers, balance: income + netTransfers - expense };
}

// ── GET /api/reports/summary ──────────────────────────────────────────────────
router.get('/summary', async (req, res) => {
  const [{ data: txs, error: txErr }, { data: events, error: evErr }] = await Promise.all([
    fetchLedger(supabase),
    supabase.from('events').select('id, allocated_budget')
  ]);

  if (txErr) { logError('Report Summary Error', txErr); return res.status(500).json({ error: 'Failed to fetch report summary.' }); }
  if (evErr) { logError('Report Summary Error', evErr); return res.status(500).json({ error: 'Failed to fetch report summary.' }); }

  const s = summarize(txs, events);

  res.json({
    totalIncome: s.totalIncome,
    totalExpense: s.totalExpense,
    generalExpense: s.generalExpense,
    totalEnvelopeDeficits: s.totalEnvelopeDeficits,
    availableGeneralFund: s.availableGeneralFund,
    remainingBalance: s.remainingBalance,
    breakdown: {
      ...s.breakdown,
      reserved_envelopes: s.reservedEnvelopes,
      envelope_deficits: s.totalEnvelopeDeficits
    }
  });
});

// ── GET /api/reports/monthly ──────────────────────────────────────────────────
router.get('/monthly', async (req, res) => {
  const { data, error } = await fetchAllRows(() => supabase
    .from('transactions')
    .select('type, amount, transaction_date')
    .order('transaction_date', { ascending: true })
    .order('id', { ascending: true }));

  if (error) { logError('Monthly Report Error', error); return res.status(500).json({ error: 'Failed to fetch monthly report.' }); }

  const monthly = {};
  if (data && data.length > 0) {
    const firstMonthStr = (data[0].transaction_date || '').slice(0, 7) || '2026-01';
    const now = new Date();
    const lastMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    let [cy, cm] = firstMonthStr.split('-').map(Number);
    const [ey, em] = lastMonthStr.split('-').map(Number);

    while (cy < ey || (cy === ey && cm <= em)) {
      const key = `${cy}-${String(cm).padStart(2, '0')}`;
      monthly[key] = { income: 0, expense: 0 };
      cm++;
      if (cm > 12) { cm = 1; cy++; }
    }

    data.forEach(tx => {
      const month = (tx.transaction_date || '').slice(0, 7);
      if (!monthly[month]) monthly[month] = { income: 0, expense: 0 };
      if (tx.type === 'expense') monthly[month].expense += Number(tx.amount || 0);
      // Transfers only move money between budgets; they are not income.
      else if (INCOME_TYPES.includes(tx.type)) monthly[month].income += Number(tx.amount || 0);
    });
  }

  res.json(Object.entries(monthly).map(([month, d]) => ({
    month,
    income:    d.income,
    expense:   d.expense,
    remaining: d.income - d.expense
  })));
});

// ── GET /api/reports/events-summary ──────────────────────────────────────────
router.get('/events-summary', async (req, res) => {
  const [{ data: events, error: evtErr }, { data: transactions, error: txErr }] = await Promise.all([
    supabase.from('events').select('id, event_name, allocated_budget, remaining_budget, status').order('created_at', { ascending: false }),
    fetchLedger(supabase)
  ]);

  if (evtErr || txErr) { logError('Events Summary Error', evtErr || txErr); return res.status(500).json({ error: 'Failed to fetch events summary.' }); }

  const txStats = statsByEvent(transactions);

  res.json(events.map(ev => ({
    ...ev,
    computed_remaining: eventRemaining(ev, txStats.get(ev.id) || eventStats([]))
  })));
});

// ── GET /api/reports/pdf/:eventId ─────────────────────────────────────────────
router.get('/pdf/:eventId', requireOfficer, async (req, res) => {
  const { eventId } = req.params;

  if (!isValidUUID(eventId)) {
    return res.status(400).json({ error: 'Invalid ID format.' });
  }

  const [{ data: event, error: evtErr }, { data: transactions, error: txErr }] =
    await Promise.all([
      supabase.from('events').select('*').eq('id', eventId).single(),
      supabase.from('transactions').select('*').eq('event_id', eventId).order('transaction_date', { ascending: true })
    ]);

  if (evtErr) return res.status(404).json({ error: 'Event not found.' });
  if (txErr)  { logError('Report PDF Error', txErr); return res.status(500).json({ error: 'Failed to fetch transactions.' }); }

  // ── Build PDF ──
  const doc = new PDFDocument({ margin: 50, size: 'A4' });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${reportFilename(event.event_name, 'pdf')}"`);
  doc.pipe(res);

  const primary   = '#1a1f35';
  const accent    = '#6384ff';
  const textMuted = '#64748b';
  const pageWidth = doc.page.width - 100;

  // Header band
  doc.rect(0, 0, doc.page.width, 90).fill(primary);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18)
     .text('COE Financial Transparency System', 50, 22);
  doc.font('Helvetica').fontSize(10).fillColor('#a5b4fc')
     .text('College of Engineering - Cor Jesu College', 50, 46);
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#ffffff')
     .text('LIQUIDATION REPORT', 50, 64);

  doc.moveDown(3.2);

  // Event info card
  const infoY = doc.y;
  doc.roundedRect(50, infoY, pageWidth, 100, 8).fillAndStroke('#f8fafc', '#e2e8f0');
  doc.fillColor(primary).font('Helvetica-Bold').fontSize(14)
     .text(event.event_name, 66, infoY + 14, { width: pageWidth - 32 });

  // The built-in PDF fonts have no peso sign; it prints as "±".
  const fmt = n => `PHP ${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;

  const trueRemaining = eventRemaining(event, eventStats(transactions));
  const totals = reportTotals(transactions);

  doc.font('Helvetica').fontSize(9.5).fillColor(textMuted);
  doc.text(`Event Date: ${fmtDate(event.event_date)}`,        66, infoY + 36);
  doc.text(`Status: ${(event.status || 'N/A').toUpperCase()}`, 66, infoY + 52);
  doc.text(`Allocated Budget: ${fmt(event.allocated_budget)}`,  66, infoY + 68);
  doc.text(`Remaining Budget: ${fmt(trueRemaining)}`, 300, infoY + 68);
  doc.text(`Generated: ${new Date().toLocaleDateString('en-PH', { year:'numeric', month:'long', day:'numeric', hour:'2-digit', minute:'2-digit', timeZone: 'Asia/Manila' })}`, 66, infoY + 84);

  doc.moveDown(5.5);

  // Section heading
  doc.fillColor(accent).font('Helvetica-Bold').fontSize(11).text('TRANSACTION LEDGER', 50);
  doc.moveDown(0.4);

  // Table header
  const cols  = { date: 50, type: 130, desc: 215, amount: 430 };
  const thY   = doc.y;
  doc.rect(50, thY, pageWidth, 22).fill(primary);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
  doc.text('DATE',        cols.date,    thY + 7, { width: 75 });
  doc.text('TYPE',        cols.type,    thY + 7, { width: 80 });
  doc.text('DESCRIPTION', cols.desc,   thY + 7, { width: 210 });
  doc.text('AMOUNT',      cols.amount,  thY + 7, { width: 105, align: 'right' });

  // Table rows
  let rowY   = thY + 22;

  (transactions || []).forEach((tx, i) => {
    const bg   = i % 2 === 0 ? '#ffffff' : '#f8fafc';
    const rowH = 20;
    doc.rect(50, rowY, pageWidth, rowH).fill(bg);

    const isOutflow = tx.type === 'expense' || (tx.type === 'transfer' && tx.direction === 'out');
    const amtColor  = isOutflow ? '#ef4444' : '#10b981';

    doc.fillColor(textMuted).font('Helvetica').fontSize(8.5);
    doc.text(fmtDate(tx.transaction_date), cols.date,   rowY + 6, { width: 75 });
    doc.text(typeLabel(tx),                cols.type,   rowY + 6, { width: 80 });
    doc.text(tx.description || '-',        cols.desc,   rowY + 6, { width: 210 });
    doc.fillColor(amtColor).font('Helvetica-Bold')
       .text(fmt(tx.amount),              cols.amount, rowY + 6, { width: 105, align: 'right' });

    rowY += rowH;

    // New page if needed
    if (rowY > doc.page.height - 120) {
      doc.addPage();
      rowY = 50;
    }
  });

  // Summary footer
  const sumY = rowY + 12;
  doc.rect(50, sumY, pageWidth, 60).fillAndStroke('#f0f4ff', accent);
  doc.fillColor(primary).font('Helvetica-Bold').fontSize(9.5);
  doc.text(`Total Income:   ${fmt(totals.income)}`,       66,  sumY + 8);
  doc.text(`Net Transfers:  ${fmt(totals.netTransfers)}`, 66,  sumY + 24);
  doc.text(`Total Expenses: ${fmt(totals.expense)}`,      66,  sumY + 40);
  doc.fillColor(accent).fontSize(11)
     .text(`Net Cash Balance: ${fmt(totals.balance)}`, 280, sumY + 22);

  // Footer line. It sits inside the bottom margin, where pdfkit would otherwise
  // open a new page for it.
  doc.page.margins.bottom = 0;
  doc.fillColor(textMuted).font('Helvetica').fontSize(8)
     .text('This document is computer-generated from the COE Financial Transparency System. | Cor Jesu College - Digos City', 50, doc.page.height - 35, { align: 'center', width: pageWidth });

  doc.end();
});

// ── GET /api/reports/excel/:eventId ───────────────────────────────────────────
router.get('/excel/:eventId', requireOfficer, async (req, res) => {
  const { eventId } = req.params;

  if (!isValidUUID(eventId)) {
    return res.status(400).json({ error: 'Invalid ID format.' });
  }

  const [{ data: event, error: evtErr }, { data: transactions, error: txErr }] =
    await Promise.all([
      supabase.from('events').select('*').eq('id', eventId).single(),
      supabase.from('transactions').select('*').eq('event_id', eventId).order('transaction_date', { ascending: true })
    ]);

  if (evtErr) return res.status(404).json({ error: 'Event not found.' });
  if (txErr)  { logError('Report Excel Error', txErr); return res.status(500).json({ error: 'Failed to fetch transactions.' }); }

  const workbook  = new ExcelJS.Workbook();
  workbook.creator = 'COE Financial Transparency System';
  workbook.created  = new Date();

  const sheet = workbook.addWorksheet('Liquidation Report', {
    pageSetup: { paperSize: 9, orientation: 'landscape' }
  });

  // ── Column widths ──
  sheet.columns = [
    { key: 'date',    width: 18, header: 'Date' },
    { key: 'type',    width: 14, header: 'Type' },
    { key: 'desc',    width: 40, header: 'Description' },
    { key: 'donor',   width: 20, header: 'Donor / Note' },
    { key: 'amount',  width: 18, header: 'Amount (₱)' },
    { key: 'receipt', width: 40, header: 'Receipt URL' },
  ];

  // ── Title block ──
  sheet.mergeCells('A1:F1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = 'COE FINANCIAL TRANSPARENCY SYSTEM - LIQUIDATION REPORT';
  titleCell.font  = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
  titleCell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1a1f35' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 28;

  sheet.mergeCells('A2:F2');
  const subCell = sheet.getCell('A2');
  subCell.value = 'College of Engineering - Cor Jesu College, Digos City';
  subCell.font  = { italic: true, size: 10, color: { argb: 'FF64748b' } };
  subCell.alignment = { horizontal: 'center' };

  // ── Event Info ──
  const fmt = n => Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 });

  const trueRem = eventRemaining(event, eventStats(transactions));
  const totals = reportTotals(transactions);

  const infoRows = [
    ['Event Name:', event.event_name, '', 'Event Date:', fmtDate(event.event_date), ''],
    ['Status:',    (event.status || '').toUpperCase(), '', 'Allocated Budget:', `₱${fmt(event.allocated_budget)}`, ''],
    ['Generated:', new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }), '', 'Remaining Budget:', `₱${fmt(trueRem)}`, ''],
  ];

  infoRows.forEach((row, i) => {
    const r = sheet.addRow(row);
    r.getCell(1).font = { bold: true, color: { argb: 'FF64748b' } };
    r.getCell(4).font = { bold: true, color: { argb: 'FF64748b' } };
    r.getCell(2).font = { bold: true };
    r.getCell(5).font = { bold: true };
  });

  sheet.addRow([]); // spacer

  // ── Table header ──
  const headerRow = sheet.addRow(['Date', 'Type', 'Description', 'Donor / Note', 'Amount (₱)', 'Receipt URL']);
  headerRow.eachCell(cell => {
    cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1a1f35' } };
    cell.font      = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border    = { bottom: { style: 'thin', color: { argb: 'FF6384ff' } } };
  });
  headerRow.height = 22;

  const signedTransactions = await Promise.all((transactions || []).map(signReceipt));

  // ── Data rows ──
  (signedTransactions || []).forEach((tx, i) => {
    const isOutflow = tx.type === 'expense' || (tx.type === 'transfer' && tx.direction === 'out');

    const row = sheet.addRow([
      fmtDate(tx.transaction_date),
      typeLabel(tx),
      tx.description || '',
      tx.donor_name || '',
      Number(tx.amount),
      tx.receipt_url || '',
    ]);

    // Amount column styling
    row.getCell(5).numFmt = '₱#,##0.00';
    row.getCell(5).font   = { bold: true, color: { argb: isOutflow ? 'FFEF4444' : 'FF10B981' } };

    // Alternating row background
    if (i % 2 !== 0) {
      row.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      });
    }

    // Receipt hyperlink
    if (tx.receipt_url) {
      row.getCell(6).value = { text: 'View Receipt', hyperlink: tx.receipt_url };
      row.getCell(6).font  = { color: { argb: 'FF6384ff' }, underline: true };
    }
  });

  // ── Summary row ──
  sheet.addRow([]);
  const sumRow = sheet.addRow(['', '', '', 'Total Income:', totals.income, '']);
  sumRow.getCell(4).font = { bold: true };
  sumRow.getCell(5).numFmt = '₱#,##0.00';
  sumRow.getCell(5).font = { bold: true, color: { argb: 'FF10B981' } };

  const trfRow = sheet.addRow(['', '', '', 'Net Transfers:', totals.netTransfers, '']);
  trfRow.getCell(4).font = { bold: true };
  trfRow.getCell(5).numFmt = '₱#,##0.00';
  trfRow.getCell(5).font = { bold: true };

  const expRow = sheet.addRow(['', '', '', 'Total Expenses:', totals.expense, '']);
  expRow.getCell(4).font = { bold: true };
  expRow.getCell(5).numFmt = '₱#,##0.00';
  expRow.getCell(5).font = { bold: true, color: { argb: 'FFEF4444' } };

  const balRow = sheet.addRow(['', '', '', 'Net Cash Balance:', totals.balance, '']);
  balRow.getCell(4).font = { bold: true, size: 12, color: { argb: 'FF1a1f35' } };
  balRow.getCell(5).numFmt = '₱#,##0.00';
  balRow.getCell(5).font = { bold: true, size: 12, color: { argb: 'FF6384ff' } };
  balRow.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } };

  // Stream response
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${reportFilename(event.event_name, 'xlsx')}"`);

  await workbook.xlsx.write(res);
  res.end();
});

module.exports = router;
