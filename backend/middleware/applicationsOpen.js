// While applications are closed (spec R18a) nothing about one can be made or changed; reading stays open
const { applicationsOpen } = require('../settings');
const { serverError } = require('../serverError');

module.exports = async function requireApplicationsOpen(req, res, next) {
  try {
    if (req.method === 'GET' || req.method === 'HEAD' || await applicationsOpen()) return next();
    res.status(403).json({ success: false, code: 'APPLICATIONS_CLOSED', message: 'Scholarship and loan applications are not open yet.' });
  } catch(e) { serverError(res, e); }
};
