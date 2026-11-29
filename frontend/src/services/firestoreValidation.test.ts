import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLUEPRINT_LIMITS,
  sanitizeChatMode,
  sanitizeChatText,
  sanitizeId,
  sanitizeSavedAnalysisPayload,
} from './firestoreValidation';

test('sanitizeId strips invalid characters and bounds length to 128', () => {
  const longBadId = 'abc!@# ' + 'x'.repeat(200);
  const cleaned = sanitizeId(longBadId);
  assert.ok(cleaned.length <= BLUEPRINT_LIMITS.ID_MAX);
  assert.match(cleaned, BLUEPRINT_LIMITS.ID_REGEX);
});

test('sanitizeSavedAnalysisPayload enforces blueprint bounds and defaults', () => {
  const payload = sanitizeSavedAnalysisPayload(
    'user_123',
    {
      location: {
        name: 'A'.repeat(200),
        latitude: 145,
        longitude: -240,
        radius_m: 2000,
      },
      risk: {
        score: 125.6,
        level: 'CRITICAL',
        label: 'B'.repeat(200),
        factors: [],
      },
    },
    'NDWI_SUPER_LONG_INDEX_NAME_EXCEEDING_LIMIT_12345',
    'N'.repeat(700)
  );

  assert.equal(payload.ownerId, 'user_123');
  assert.equal(payload.placeName.length, BLUEPRINT_LIMITS.PLACE_NAME_MAX);
  assert.equal(payload.latitude, 90);
  assert.equal(payload.longitude, -180);
  assert.equal(payload.riskScore, 100);
  assert.equal(payload.riskLevel, 'CRITICAL');
  assert.equal(payload.riskLabel.length, BLUEPRINT_LIMITS.RISK_LABEL_MAX);
  assert.equal(payload.spectralIndex.length, BLUEPRINT_LIMITS.SPECTRAL_INDEX_MAX);
  assert.equal(payload.notes?.length, BLUEPRINT_LIMITS.NOTES_MAX);
});

test('sanitizeChatMode and sanitizeChatText enforce schema rules', () => {
  assert.equal(sanitizeChatMode('search'), 'search');
  assert.equal(sanitizeChatMode('maps'), 'maps');
  assert.equal(sanitizeChatMode('invalid'), 'standard');
  assert.equal(sanitizeChatText('x'.repeat(9000)).length, BLUEPRINT_LIMITS.CHAT_TEXT_MAX);
});
