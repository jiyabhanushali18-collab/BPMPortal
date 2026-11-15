// serverError.js — What the browser is told when something breaks on the server: never the technical details.
// The log gets the kind of error and where it happened, but not its message, because database messages can
// quote personal details (for example the email in a "duplicate key" error).
function logError(e) {
  const where = (e?.stack || '').split('\n')[1]?.trim() || '';
  console.error('Server error:', e?.name || 'Error', e?.code ?? '', where);
}

function serverError(res, e) {
  // Someone else saved the same record a moment earlier, so this change was refused rather than overwriting theirs
  if (e?.name === 'VersionError') {
    return res.status(409).json({ success: false, message: 'Someone else changed this application just now. Please refresh the page and try again.' });
  }
  logError(e);
  res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
}

module.exports = { serverError, logError };
