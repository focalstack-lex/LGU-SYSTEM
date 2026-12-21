// =============================================
// server/lib/audit.js - Audit Logging
// =============================================
const supabase = require('./supabase');
const { logError } = require('./logger');

/**
 * Inserts an audit log entry for admin actions.
 * Never throws, so callers may fire and forget. Returns whether the entry was
 * saved, for callers that must not claim success without it.
 *
 * @param {string} userId    - Supabase user UUID
 * @param {string} action    - e.g. 'CREATE_EVENT', 'CREATE_TRANSACTION'
 * @param {object} details   - sanitized metadata about the action
 */
async function logAudit(userId, action, details = {}) {
  try {
    const { error } = await supabase.from('audit_logs').insert({
      user_id:    userId,
      action:     action,
      details:    details,
      created_at: new Date().toISOString(),
    });
    // The client reports failures in `error` instead of throwing.
    if (error) {
      logError('Audit', error);
      return false;
    }
    return true;
  } catch (err) {
    // Never crash the app over audit logging failure
    logError('Audit', err);
    return false;
  }
}

module.exports = { logAudit };
