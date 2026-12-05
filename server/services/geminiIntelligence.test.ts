import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cosineSimilarity,
  inferDocumentMimeType,
  rankCandidatesByEmbedding,
  validateDocumentUpload,
} from './geminiIntelligence.ts';

test('cosineSimilarity computes exact similarity scores', () => {
  assert.ok(Math.abs(cosineSimilarity([1, 0, 0], [1, 0, 0]) - 1) < 1e-9);
  assert.ok(Math.abs(cosineSimilarity([1, 0], [0, 1])) < 1e-9);
  assert.ok(Math.abs(cosineSimilarity([1, 1], [-1, -1]) + 1) < 1e-9);
  assert.equal(cosineSimilarity([], [1]), 0);
});

test('rankCandidatesByEmbedding orders candidates descending by cosine score', () => {
  const ranked = rankCandidatesByEmbedding(
    [1, 0],
    [
      { id: 'b', title: 'Orthogonal', text: 'B', vector: [0, 1] },
      { id: 'a', title: 'Aligned', text: 'A', vector: [0.9, 0.1] },
    ]
  );
  assert.equal(ranked[0].id, 'a');
  assert.ok(ranked[0].similarity > ranked[1].similarity);
});

test('inferDocumentMimeType detects standard office, PDF, data, and image formats', () => {
  assert.equal(inferDocumentMimeType('report.pdf'), 'application/pdf');
  assert.equal(
    inferDocumentMimeType('assay.docx'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(
    inferDocumentMimeType('metrics.xlsx'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  assert.equal(
    inferDocumentMimeType('slides.pptx'),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
  assert.throws(() => inferDocumentMimeType('archive.exe'), /Format non supporté/i);
});

test('validateDocumentUpload decodes base64 and enforces non-empty limits', () => {
  const b64 = Buffer.from('NDWI analysis sample', 'utf8').toString('base64');
  const validated = validateDocumentUpload({
    filename: 'sample.txt',
    mimeType: 'text/plain',
    base64Data: b64,
  });
  assert.equal(validated.mimeType, 'text/plain');
  assert.equal(validated.buffer.toString('utf8'), 'NDWI analysis sample');

  assert.throws(
    () =>
      validateDocumentUpload({
        filename: 'empty.txt',
        mimeType: 'text/plain',
        base64Data: '',
      }),
    /vide/i
  );
});
