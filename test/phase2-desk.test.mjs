import test from 'node:test';
import assert from 'node:assert/strict';
import { filterVolumeTerms } from '../src/navigation.js';

test('filterVolumeTerms ranks prefix matches ahead of substring and category matches', () => {
  const terms = [
    { slug: 'self-attention', term: 'Self-Attention', aka: ['Scaled Dot-Product'], category: 'Architecture' },
    { slug: 'attention', term: 'Attention', aka: [], category: 'Architecture' },
    { slug: 'activation', term: 'Activation Function', aka: ['Attentive Gate'], category: 'Foundations' },
    { slug: 'bert', term: 'BERT', aka: [], category: 'Attention Models' },
  ];
  const matches = filterVolumeTerms(terms, 'att');
  assert.deepEqual(
    matches.map((t) => t.slug),
    ['attention', 'activation', 'self-attention', 'bert']
  );
  assert.deepEqual(filterVolumeTerms(terms, ''), []);
  assert.equal(filterVolumeTerms(terms, 'att', { limit: 2 }).length, 2);
});
