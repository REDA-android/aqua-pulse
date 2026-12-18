import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('firestore.rules enforces default-deny catch-all and rules_version 2', () => {
  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules covers every collection declared in firebase-blueprint.json', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.ok(paths.includes('/users/{userId}'));
  assert.ok(paths.includes('/savedAnalyses/{analysisId}'));
  assert.ok(paths.includes('/chatSessions/{sessionId}'));
  assert.ok(paths.includes('/chatSessions/{sessionId}/messages/{messageId}'));
  assert.ok(paths.includes('/curatedItems/{itemId}'));
  assert.ok(paths.includes('/watchedZones/{zoneId}'));

  assert.match(rules, /match \/users\/\{userId\}/);
  assert.match(rules, /match \/savedAnalyses\/\{analysisId\}/);
  assert.match(rules, /match \/chatSessions\/\{sessionId\}/);
  assert.match(rules, /match \/messages\/\{messageId\}/);
  assert.match(rules, /match \/curatedItems\/\{itemId\}/);
  assert.match(rules, /match \/watchedZones\/\{zoneId\}/);
});

test('Dirty Dozen security gates are present (verified email, PII isolation, hasOnly, timestamps, master gate)', () => {
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /allow list: if false;/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /exists\(\/databases\/\$\(database\)\/documents\/chatSessions\/\$\(sessionId\)\)/);
  assert.match(rules, /isValidId\(analysisId\)/);
  assert.match(rules, /isValidId\(zoneId\)/);
  assert.match(rules, /isValidWatchedZone\(incoming\(\)\)/);
  assert.match(rules, /data\.aoiBbox is list && data\.aoiBbox\.size\(\) == 4/);
  assert.match(rules, /existing\(\)\.ownerId == request\.auth\.uid/);
  assert.match(rules, /\['standard', 'fast', 'search', 'maps', 'agent'\]/);
});
