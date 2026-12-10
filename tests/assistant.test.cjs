'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decryptSecret, migrateSettings, publicSettings, sidecarProfile, updateSettings,
  permittedPage, WEB_SITES } = require('../desktop/assistant');

function testVault() {
  const entries = [];
  return {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async (text) => Buffer.from(String(entries.push(text) - 1)),
    decryptStringAsync: async (buffer) => ({ result: entries[Number(buffer.toString())] }),
  };
}

test('migrate both keys without exposing plaintext or ciphertext through config', async () => {
  const vault = testVault();
  const next = await migrateSettings({ apiKey: 'platform-secret', apiBase: 'http://localhost:8000',
    aiMode: 'anthropic', aiBaseUrl: 'https://gateway.test', aiModel: 'legacy-model',
    aiApiKey: 'model-secret' }, vault);
  const visible = publicSettings(next);
  assert.equal(visible.hasApiKey, true);
  assert.equal(visible.aiProfiles.anthropic.hasKey, true);
  assert.equal(visible.aiProfiles.anthropic.model, 'legacy-model');
  assert.doesNotMatch(JSON.stringify(next), /platform-secret|model-secret/);
  assert.doesNotMatch(JSON.stringify(visible), /encryptedKey|encryptedApiKey|model-secret|platform-secret/);
  assert.equal(await decryptSecret(sidecarProfile(next).encryptedKey, vault), 'model-secret');
});

test('provider switches retain independent encrypted keys; changing URLs clears the former key', async () => {
  const vault = testVault();
  const start = await migrateSettings({ apiBase: 'http://localhost:8000', apiKey: 'p',
    aiMode: 'openai', aiApiKey: 'custom' }, vault);
  const official = await updateSettings(start, { aiMode: 'deepseek-api', aiApiKey: 'ds',
    aiBaseUrl: 'https://third-party.test' }, vault);
  assert.equal(sidecarProfile(official).baseUrl, 'https://api.deepseek.com');
  assert.equal(await decryptSecret(sidecarProfile(official).encryptedKey, vault), 'ds');
  const back = await updateSettings(official, { aiMode: 'openai', aiApiKey: '' }, vault);
  assert.equal(await decryptSecret(sidecarProfile(back).encryptedKey, vault), 'custom');
  const changed = await updateSettings(back, { aiBaseUrl: 'https://new.test/v1', apiBase: 'http://localhost:8100' }, vault);
  assert.equal(publicSettings(changed).hasApiKey, false);
  assert.equal(publicSettings(changed).aiProfiles.openai.hasKey, false);
  assert.equal(sidecarProfile(changed).mode, 'off');
  const removed = await updateSettings(official, { aiApiKey: null }, vault);
  assert.equal(publicSettings(removed).aiProfiles['deepseek-api'].hasKey, false);
  const web = await updateSettings(official, { aiMode: 'doubao-web' }, vault);
  assert.deepEqual(sidecarProfile(web), {mode: 'manual'});
});

test('login navigation is restricted to the selected official HTTPS site', () => {
  const site = WEB_SITES['deepseek-web'];
  assert.ok(permittedPage(site, 'https://chat.deepseek.com/sign_in'));
  for (const url of ['file:///test', 'https://chat.deepseek.com.example.test/', 'http://chat.deepseek.com/',
    'https://chat.deepseek.com@untrusted.test/', 'https://chat.deepseek.com:7890/', 'https://www.doubao.com/']) {
    assert.equal(permittedPage(site, url), false);
  }
});
