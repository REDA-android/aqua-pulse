import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateExactMassAndAdducts,
  computeDbe,
  formatHillFormula,
  parseChemicalFormula,
} from './cheminformatics.ts';

test('parseChemicalFormula parses simple and parenthesized formulas accurately', () => {
  const caffeine = parseChemicalFormula('C8H10N4O2');
  assert.deepEqual(caffeine, { C: 8, H: 10, N: 4, O: 2 });

  const dmso = parseChemicalFormula('(CH3)2SO');
  assert.deepEqual(dmso, { C: 2, H: 6, S: 1, O: 1 });

  const ferricyanide = parseChemicalFormula('K3[Fe(CN)6]');
  assert.deepEqual(ferricyanide, { K: 3, Fe: 1, C: 6, N: 6 });
});

test('parseChemicalFormula rejects malformed formulas and unknown elements', () => {
  assert.throws(() => parseChemicalFormula(''), /invalide/i);
  assert.throws(() => parseChemicalFormula('Xx4'), /non supporté/i);
  assert.throws(() => parseChemicalFormula('C6(H5'), /non fermé/i);
});

test('formatHillFormula formats Hill system ordering correctly', () => {
  assert.equal(formatHillFormula({ O: 2, N: 4, H: 10, C: 8 }), 'C8H10N4O2');
  assert.equal(formatHillFormula({ O: 4, S: 1, H: 2 }), 'H2O4S');
});

test('computeDbe calculates double bond equivalents correctly', () => {
  // Benzene C6H6 -> 6 - 6/2 + 1 = 4
  assert.equal(computeDbe({ C: 6, H: 6 }), 4);
  // Caffeine C8H10N4O2 -> 8 - 10/2 + 4/2 + 1 = 6
  assert.equal(computeDbe({ C: 8, H: 10, N: 4, O: 2 }), 6);
});

test('calculateExactMassAndAdducts computes caffeine exact mass and ESI+/ESI- m/z ions', () => {
  const res = calculateExactMassAndAdducts({ formula: 'C8H10N4O2' });
  // Caffeine monoisotopic mass = 8*12 + 10*1.007825 + 4*14.003074 + 2*15.9949146 = 194.080376 Da
  assert.ok(Math.abs(res.exactMassDa - 194.080376) < 0.0005);
  assert.equal(res.nominalMass, 194);
  assert.equal(res.dbe, 6);

  const mhPlus = res.adducts.find((a) => a.ion === '[M+H]+');
  const mNaPlus = res.adducts.find((a) => a.ion === '[M+Na]+');
  const mHMinus = res.adducts.find((a) => a.ion === '[M-H]-');

  assert.ok(mhPlus && Math.abs(mhPlus.mz - 195.0877) < 0.001);
  assert.ok(mNaPlus && Math.abs(mNaPlus.mz - 217.0696) < 0.001);
  assert.ok(mHMinus && Math.abs(mHMinus.mz - 193.0731) < 0.001);
});

test('calculateExactMassAndAdducts also supports raw exact mass mode', () => {
  const res = calculateExactMassAndAdducts({ exactMass: 300.1 });
  assert.equal(res.exactMassDa, 300.1);
  assert.equal(res.adducts.length, 14);
  const mhPlus = res.adducts.find((a) => a.ion === '[M+H]+');
  assert.ok(mhPlus && Math.abs(mhPlus.mz - 301.1073) < 0.001);
});
