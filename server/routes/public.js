// =============================================
// server/routes/public.js - Public Transparency Routes
//
// Read-only, unauthenticated public views of financial summaries and
// events. Gated behind the PUBLIC_TRANSPARENCY_MODE feature flag.
// Conservative field set: only aggregates and sanitized transaction
// metadata (type, amount, date, description). No donor names, no
// user IDs, no receipt URLs.
// =============================================
const express  = require('express');
const router   = express.Router();
const supabase = require('../lib/supabase');
const { fetchLedger, eventStats, statsByEvent, eventRemaining, summarize } = require('../lib/ledger');
const { logError } = require('../lib/logger');

// Middleware to check feature flag
function requirePublicMode(req, res, next) {
  if (process.env.PUBLIC_TRANSPARENCY_MODE !== 'true') {
    return res.status(403).json({ error: 'Public transparency mode is not enabled.' });
  }
  next();
}

// GET /api/public/status - Check if public viewer mode is enabled
router.get('/status', (req, res) => {
  res.json({ enabled: process.env.PUBLIC_TRANSPARENCY_MODE === 'true' });
});

// GET /api/public/summary - Sanitized overall financial aggregates
router.get('/summary', requirePublicMode, async (req, res) => {
  try {
    const [{ data: txs, error: txErr }, { data: events, error: evErr }] = await Promise.all([
      fetchLedger(supabase),
      supabase.from('events').select('id, allocated_budget')
    ]);

    if (txErr || evErr) {
      logError('Public Summary Error', txErr || evErr);
      return res.status(500).json({ error: 'Failed to fetch public summary.' });
    }

    const s = summarize(txs, events);

    res.json({
      totalIncome: s.totalIncome,
      totalExpense: s.totalExpense,
      netCashBalance: s.totalIncome - s.totalExpense,
      remainingBalance: s.remainingBalance,
      totalEnvelopeDeficits: s.totalEnvelopeDeficits,
      breakdown: {
        donation: s.breakdown.donation,
        collection: s.breakdown.collection,
        allocation: s.breakdown.allocation,
        general_expense: s.generalExpense,
        reserved_envelopes: s.reservedEnvelopes,
        envelope_deficits: s.totalEnvelopeDeficits
      }
    });
  } catch (err) {
    logError('Public Summary Exception', err);
    res.status(500).json({ error: 'Failed to fetch public summary.' });
  }
});

// GET /api/public/events - Sanitized event list and anonymized transaction totals
router.get('/events', requirePublicMode, async (req, res) => {
  try {
    const [{ data: events, error: evtErr }, { data: transactions, error: txErr }] = await Promise.all([
      supabase.from('events').select('id, event_name, description, event_date, status, allocated_budget, funding_source').neq('status', 'archived').order('created_at', { ascending: false }),
      fetchLedger(supabase)
    ]);

    if (evtErr || txErr) {
      logError('Public Events Error', evtErr || txErr);
      return res.status(500).json({ error: 'Failed to fetch public events.' });
    }

    const txStats = statsByEvent(transactions);

    const publicEvents = (events || []).map(ev => {
      const stats = txStats.get(ev.id) || eventStats([]);

      return {
        id: ev.id,
        event_name: ev.event_name,
        description: ev.description,
        event_date: ev.event_date,
        status: ev.status,
        funding_source: ev.funding_source || 'General Fund',
        allocated_budget: Number(ev.allocated_budget) || 0,
        computed_expenses: stats.expenses,
        computed_remaining: eventRemaining(ev, stats)
      };
    });

    res.json(publicEvents);
  } catch (err) {
    logError('Public Events Exception', err);
    res.status(500).json({ error: 'Failed to fetch public events.' });
  }
});

module.exports = router;
