// configCheck.js — The settings the server refuses to start without (server.js). The sign-in key in .env.example is
// public: anyone could make a sign-in for any account with it, the Administrator's too, so it is refused like a
// missing one.
const EXAMPLE_SECRET = 'your_jwt_secret_key_change_this_in_production';

// What is wrong, in a line for the server log, or null when the server may start
function configProblem(env) {
  const secret = env.JWT_SECRET || '';
  if (secret.length < 32) return 'JWT_SECRET is missing or too short (use at least 32 random characters).';
  if (secret === EXAMPLE_SECRET || /change[_ -]?this|your[_ -]?jwt/i.test(secret)) {
    return 'JWT_SECRET is the example from .env.example, which anyone can read. Make a new random one (see README.md).';
  }
  if (!env.GOOGLE_CLIENT_ID) return 'GOOGLE_CLIENT_ID is missing.';
  // The test sign-in must never be on in production
  if (env.DEV_LOGIN === 'true' && env.NODE_ENV === 'production') return 'DEV_LOGIN=true is not allowed when NODE_ENV=production.';
  return null;
}

module.exports = { configProblem, EXAMPLE_SECRET };
