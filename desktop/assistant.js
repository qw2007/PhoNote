'use strict';

const API_PROFILES = Object.freeze({
  'deepseek-api': { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', fixedUrl: true },
  'doubao-api': { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-1-pro-260915', fixedUrl: true },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  anthropic: { baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
});

const WEB_SITES = Object.freeze({
  'deepseek-web': { name: 'DeepSeek', url: 'https://chat.deepseek.com/', hosts: ['chat.deepseek.com'] },
  'doubao-web': { name: '豆包', url: 'https://www.doubao.com/chat/', hosts: ['www.doubao.com', 'doubao.com'] },
});

function hasApiProfile(mode) {
  return Object.hasOwn(API_PROFILES, mode);
}

function validateMode(mode) {
  if (mode !== 'off' && mode !== 'manual' && !hasApiProfile(mode) && !Object.hasOwn(WEB_SITES, mode)) {
    throw new Error('未知 AI 服务');
  }
  return mode;
}

function checkedBase(value) {
  const base = value.trim().replace(/\/+$/, '');
  const url = new URL(base);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('服务地址须为不含账号、查询参数的 HTTP(S) 地址');
  }
  return base;
}

async function encryptedSecret(value, vault) {
  if (!await vault.isAsyncEncryptionAvailable() ||
      (process.platform === 'linux' && vault.getSelectedStorageBackend() === 'basic_text')) {
    throw new Error('系统凭据存储不可用，请解锁系统密钥库后再保存');
  }
  return (await vault.encryptStringAsync(value)).toString('base64');
}

async function decryptSecret(ciphertext, vault) {
  if (!ciphertext) return '';
  try {
    return (await vault.decryptStringAsync(Buffer.from(ciphertext, 'base64'))).result;
  } catch {
    throw new Error('系统无法读取已保存的密钥，请在设置中重新输入或移除');
  }
}

function initialProfiles() {
  return Object.fromEntries(Object.entries(API_PROFILES).map(([id, item]) => [
    id, { baseUrl: item.baseUrl, model: item.model, encryptedKey: '' },
  ]));
}

// Migrate both historical plaintext fields in one write. The caller keeps the
// original file until encryption and the atomic replacement both succeed.
async function migrateSettings(raw, vault) {
  const next = { ...raw, aiProfiles: initialProfiles() };
  if (raw.apiKey) next.encryptedApiKey = await encryptedSecret(raw.apiKey, vault);
  const oldProvider = raw.aiMode === 'anthropic' || (!hasApiProfile(raw.aiMode) &&
      (raw.aiBaseUrl || '').includes('api.anthropic.com'))
    ? 'anthropic' : 'openai';
  const profile = next.aiProfiles[oldProvider];
  if (raw.aiBaseUrl) profile.baseUrl = raw.aiBaseUrl;
  if (raw.aiModel) profile.model = raw.aiModel;
  if (raw.aiApiKey) profile.encryptedKey = await encryptedSecret(raw.aiApiKey, vault);
  for (const key of ['apiKey', 'aiApiKey', 'aiModel', 'aiBaseUrl']) delete next[key];
  return next;
}

function changeKey(previous, supplied, endpointChanged, vault) {
  if (supplied === null) return '';
  if (typeof supplied === 'string' && supplied.trim()) return encryptedSecret(supplied.trim(), vault);
  // A key saved for one origin must never follow a change of service address.
  return endpointChanged ? '' : previous;
}

async function updateSettings(previous, patch, vault) {
  const next = { ...previous, aiProfiles: { ...previous.aiProfiles } };
  if (Object.hasOwn(patch, 'captureDisplayId')) {
    const id = patch.captureDisplayId;
    if (typeof id !== 'string' || (id !== '' && (!/^-?\d{1,16}$/.test(id) || id === '-1'))) {
      throw new Error('课件屏幕选择无效，请刷新后重新选择。');
    }
    next.captureDisplayId = id;
  }
  for (const key of ['notesDir', 'hotkey', 'bundleBackend', 'lanAccess', 'readonly', 'useTemplate']) {
    if (Object.hasOwn(patch, key)) next[key] = patch[key];
  }
  if (Object.hasOwn(patch, 'apiBase')) next.apiBase = checkedBase(patch.apiBase);
  next.encryptedApiKey = await changeKey(previous.encryptedApiKey, patch.apiKey,
    next.apiBase !== previous.apiBase, vault);
  next.aiMode = validateMode(patch.aiMode ?? previous.aiMode);
  if (hasApiProfile(next.aiMode)) {
    const defaults = API_PROFILES[next.aiMode];
    const previousProfile = previous.aiProfiles[next.aiMode];
    const profile = { ...previousProfile };
    if (patch.aiBaseUrl !== undefined && !defaults.fixedUrl) {
      profile.baseUrl = checkedBase(patch.aiBaseUrl || defaults.baseUrl);
    }
    if (patch.aiModel !== undefined) profile.model = patch.aiModel.trim() || defaults.model;
    profile.encryptedKey = await changeKey(previousProfile.encryptedKey, patch.aiApiKey,
      profile.baseUrl !== previousProfile.baseUrl, vault);
    next.aiProfiles[next.aiMode] = profile;
  }
  return next;
}

function publicSettings(settings) {
  const { encryptedApiKey, aiProfiles, ...publicValues } = settings;
  return {
    ...publicValues,
    hasApiKey: Boolean(encryptedApiKey),
    aiProfiles: Object.fromEntries(Object.entries(aiProfiles).map(([mode, profile]) => [
      mode, { baseUrl: profile.baseUrl, model: profile.model, hasKey: Boolean(profile.encryptedKey) },
    ])),
  };
}

function sidecarProfile(settings) {
  if (hasApiProfile(settings.aiMode)) {
    const profile = settings.aiProfiles[settings.aiMode];
    if (!profile.encryptedKey) return { mode: 'off' };
    const preset = API_PROFILES[settings.aiMode];
    return { ...profile, baseUrl: preset.fixedUrl ? preset.baseUrl : profile.baseUrl,
      mode: settings.aiMode === 'anthropic' ? 'anthropic' : 'openai' };
  }
  return { mode: settings.aiMode === 'off' ? 'off' : 'manual' };
}

function permittedPage(site, address) {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      site.hosts.includes(url.hostname);
  } catch {
    return false;
  }
}

function createWebAssistants({ BrowserWindow, session, shell }, workspace) {
  const windows = new Map();
  const sessions = new Map();
  function getSite(provider) {
    if (!Object.hasOwn(WEB_SITES, provider)) throw new Error('请选择 DeepSeek 网页版或豆包网页版');
    return WEB_SITES[provider];
  }
  function getSession(provider) {
    if (!sessions.has(provider)) {
      const isolated = session.fromPartition(`persist:phonote-${provider}`);
      const permitted = (_contents, permission) => permission === 'clipboard-sanitized-write';
      isolated.setPermissionCheckHandler(permitted);
      isolated.setPermissionRequestHandler((contents, permission, callback) => callback(permitted(contents, permission)));
      isolated.on('will-download', (event) => event.preventDefault());
      sessions.set(provider, isolated);
    }
    return sessions.get(provider);
  }
  return {
    async open(provider, target) {
      const site = getSite(provider);
      if (target === 'browser') return shell.openExternal(site.url);
      if (target !== 'window') throw new Error('未知网页打开方式');
      const existing = windows.get(provider);
      if (existing) {
        if (existing.isMinimized()) existing.restore();
        existing.focus();
        return;
      }
      const win = new BrowserWindow({
        parent: workspace(), title: site.name, width: 880, height: 780, show: false,
        webPreferences: { session: getSession(provider), sandbox: true, contextIsolation: true,
          nodeIntegration: false, webviewTag: false, navigateOnDragDrop: false },
      });
      windows.set(provider, win);
      win.once('closed', () => windows.delete(provider));
      // Authentication methods that leave the provider's own site use the
      // user's explicit "system browser" action and its native cookie jar.
      function guard(event) {
        if (event.isMainFrame !== false && !permittedPage(site, event.url)) event.preventDefault();
      }
      win.webContents.on('will-navigate', guard);
      win.webContents.on('will-redirect', guard);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.on('page-title-updated', (event) => event.preventDefault());
      try {
        await win.loadURL(site.url);
        if (!win.isDestroyed()) win.show();
      } catch {
        if (!win.isDestroyed()) win.destroy();
        throw new Error('官方网页在应用内未能打开，可选择“系统浏览器”');
      }
    },
    async clear(provider) {
      getSite(provider);
      windows.get(provider)?.destroy();
      const isolated = getSession(provider);
      await isolated.clearData();
      await isolated.clearAuthCache();
    },
  };
}

module.exports = { createWebAssistants, decryptSecret, initialProfiles, migrateSettings,
  permittedPage, publicSettings, sidecarProfile, updateSettings, WEB_SITES };
