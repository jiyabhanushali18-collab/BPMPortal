// documentRules.js — What counts as an acceptable document upload (shared by submitting and by corrections)

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PER_TYPE = 5;
const MAX_PER_APPLICATION = 40;

// Decide the file type from its first bytes, not from the name or type the browser claims
function sniffType(buf) {
  if (buf.length >= 4 && buf.subarray(0, 4).toString('latin1') === '%PDF') return { mime: 'application/pdf', ext: '.pdf' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: '.png' };
  }
  return null;
}

module.exports = { MAX_BYTES, MAX_PER_TYPE, MAX_PER_APPLICATION, sniffType };
