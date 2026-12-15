const { test } = require('node:test');
const assert = require('node:assert/strict');
const { correctVerifierReason, validateReason, CorrectionError } = require('../verifierTextCorrection');

const reply = (status, text) => ({
  ok: true,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ status, text }) }] } }] }),
});

async function correct(original, status, suggestion, inspect = () => {}) {
  return correctVerifierReason(original, {
    apiKey: 'test-key', model: 'gemini-test',
    fetchImpl: async (url, options) => { inspect(url, JSON.parse(options.body), options.headers); return reply(status, suggestion); },
  });
}

test('corrects a simple spelling mistake', async () => {
  assert.deepEqual(await correct('your home adress is not complet plese add missing details', 'corrected', 'Your home address is incomplete. Please provide the missing details.'), {
    status: 'corrected', text: 'Your home address is incomplete. Please provide the missing details.',
  });
});

test('corrects several typing mistakes without changing the request', async () => {
  const message = 'pleese chek the form and add the missing detials';
  const suggestion = 'Please check the form and add the missing details.';
  assert.deepEqual(await correct(message, 'corrected', suggestion), { status: 'corrected', text: suggestion });
});

test('corrects grammar, sentence structure and punctuation', async () => {
  const suggestion = 'One person living in your home has not been included in the family. Please add them.';
  assert.deepEqual(await correct('one person live in home but not add in family', 'corrected', suggestion), { status: 'corrected', text: suggestion });
});

test('reports an already-correct message without replacing it', async () => {
  const original = 'Please add the missing fee receipt.';
  assert.deepEqual(await correct(original, 'unchanged', original), { status: 'unchanged', text: original });
});

test('prompt and output preserve an Indian name and phone number', async () => {
  const original = 'Kavya Patel, please call 9876501234 about the form.';
  const suggestion = 'Kavya Patel, please call 9876501234 about the form.';
  const result = await correct(original, 'corrected', suggestion, (url, body, headers) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
    assert.equal(headers['x-goog-api-key'], 'test-key');
    assert.match(body.contents[0].parts[0].text, /Preserve every name, local place name/);
    assert.match(body.contents[0].parts[0].text, /Kavya Patel, please call 9876501234/);
  });
  assert.deepEqual(result, { status: 'unchanged', text: original });
});

test('the correction prompt requires preserving meaning and facts', async () => {
  await correct('Please add the address proof.', 'corrected', 'Please provide the address proof.', (_url, body) => {
    const prompt = body.contents[0].parts[0].text;
    assert.match(prompt, /Never change the meaning or invent missing information/);
    assert.match(prompt, /meaning.*unclear/);
  });
});

test('empty or overlong input is rejected before calling the provider', async () => {
  assert.ok(validateReason('').error);
  assert.ok(validateReason('x'.repeat(301)).error);
  let called = false;
  await assert.rejects(correctVerifierReason('   ', { apiKey: 'test-key', fetchImpl: async () => { called = true; } }), CorrectionError);
  assert.equal(called, false);
});

test('provider failures become a safe manual-entry fallback', async () => {
  await assert.rejects(correctVerifierReason('Please add the receipt.', {
    apiKey: 'test-key', fetchImpl: async () => { throw new Error('provider error with private data'); },
  }), (err) => err.code === 'AI_UNAVAILABLE' && /edit and send the message yourself/.test(err.message) && !err.message.includes('private data'));
});

test('rejects a suggestion that changes phone, date or amount digits', async () => {
  await assert.rejects(correct('Call 9876501234 on 12/03/2026 about ₹5000.', 'corrected', 'Call 9876501235 on 12/03/2026 about ₹5000.'),
    (err) => err.code === 'AI_UNAVAILABLE' && /factual details/.test(err.message));
});

test('an unclear message returns no guessed rewrite', async () => {
  assert.deepEqual(await correct('tell them it is wrong maybe the old one', 'unclear', ''), { status: 'unclear', text: '' });
});
