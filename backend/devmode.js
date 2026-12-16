// devmode.js — Whether this server is a development setup (test sign-in on). One check, used everywhere a test aid is
// allowed: DEV_LOGIN=true and never when NODE_ENV=production (the server also refuses to start with both).
module.exports = { enabled: () => process.env.DEV_LOGIN === 'true' && process.env.NODE_ENV !== 'production' };
