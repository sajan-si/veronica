import test from 'node:test';
import assert from 'node:assert/strict';
import {summarySentences, verifiedSummary} from '../lib/flanSummary.mjs';

test('accepts exact evidence, rejects changed grades, values and unsupported text', () => {
  const facts = summarySentences({grade:'C',status:'scored'}, 'Sugar added 3 points. The score is 7, which gives grade C.', '');
  assert.equal(verifiedSummary(facts.join(' '), facts, 'C'), facts.join(' '));
  for (const text of ['The score is 8, which gives grade C.', 'The score is 7, which gives grade A.',
    facts[1] + ' It is safe for everyone.', facts[0], undefined]) {
    assert.equal(verifiedSummary(text, facts, 'C'), '');
  }
  assert.deepEqual(summarySentences({status:'insufficient_data'},'Missing data.', ''), []);
});
