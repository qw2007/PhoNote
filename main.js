'use strict';

const { app, BrowserWindow, clipboard, dialog, desktopCapturer, globalShortcut, ipcMain,
  Menu, nativeImage, safeStorage, screen, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const os = require('node:os');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { matchDisplays, selectCaptureSource } = require('./desktop/displays');
const { createWebAssistants, decryptSecret, initialProfiles, migrateSettings, publicSettings,
  sidecarProfile, updateSettings } = require('./desktop/assistant');

const DEFAULT_HOTKEY = 'Control+Alt+P';
const THUMBNAIL = { width: 1600, height: 1600 };
const JPEG_QUALITY = 85;

const DEFAULT_SETTINGS = {
  apiBase: 'http://127.0.0.1:8000',
  encryptedApiKey: '',
  notesDir: path.join(app.getPath('home'), 'PhoNote'),
  // 第二台设备 / 投屏场景：只读钥匙只能读，壳里也要把写入口收起来。
  readonly: false,
  // 新建笔记时套用平台内置骨架（lecture：定义 / 定理 / 易错点 / 例题）。
  useTemplate: true,
  // 打包版自带后端（phonote-backend.exe）：勾着就不用另外起平台。
  bundleBackend: true,
  // 截图热键（Electron accelerator 语法）。可 DIY：设置里录制新组合。
  hotkey: DEFAULT_HOTKEY,
  captureDisplayId: '',
  // 允许同一 Wi-Fi 下的手机访问手机版页面：后端改绑 0.0.0.0（默认只绑 127.0.0.1）。
  lanAccess: false,
  aiMode: 'off',
};

let mainWindow = null;
let editorReady = false;
const workspacePage = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
const assistants = createWebAssistants({ BrowserWindow, session, shell }, () => mainWindow);

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

let activeSettings = { ...DEFAULT_SETTINGS, aiProfiles: initialProfiles() };
async function loadSettings() {
  const defaults = { ...DEFAULT_SETTINGS, aiProfiles: initialProfiles() };
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return defaults;
    return { ...defaults, settingsWarning: '无法读取 settings.json，已使用默认设置。请修复或移走原配置后再保存。' };
  }
  try {
    if (!raw.aiProfiles) {
      raw = await migrateSettings(raw, safeStorage);
      persistSettings(raw);
    }
    const values = { ...defaults };
    for (const key of Object.keys(defaults)) {
      if (key !== 'aiProfiles' && typeof raw[key] === typeof defaults[key]) values[key] = raw[key];
    }
    for (const [mode, profile] of Object.entries(values.aiProfiles)) {
      const stored = raw.aiProfiles[mode];
      if (stored && typeof stored === 'object') {
        for (const field of Object.keys(profile)) {
          if (typeof stored[field] === 'string') profile[field] = stored[field];
        }
      }
    }
    return values;
  } catch {
    return { ...defaults, notesDir: typeof raw?.notesDir === 'string' ? raw.notesDir : defaults.notesDir,
      settingsWarning: '旧设置尚未迁移。请检查系统凭据存储与配置目录的读写权限后重试。' };
  }
}

function persistSettings(next) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  const temp = `${settingsPath()}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, settingsPath());
}

// ---------------------------------------------------------------- 内置后端

const backend = { child: null, port: null, base: null, status: 'stopped', error: null };
let stoppingBackend = Promise.resolve();
let quitting = false;
let shutdownComplete = false;

function backendExe() {
  if (!app.isPackaged) {
    return null;
  }
  return path.join(process.resourcesPath, 'app', 'backend', 'bin', 'phonote-backend.exe');
}

function pickPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(base, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) {
        return true;
      }
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw last || new Error('backend_timeout: 本地服务启动超时');
}

function backendArgs(settings, port, profile) {
  const args = ['--port', String(port), '--data-dir', settings.notesDir];
  if (settings.lanAccess === true) {
    args.push('--host', '0.0.0.0');
  }
  args.push('--ai-mode', profile.mode);
  if (profile.baseUrl) args.push('--ai-base-url', profile.baseUrl);
  if (profile.model) args.push('--ai-model', profile.model);
  return args;
}

const VIRTUAL_ADAPTER = /vEthernet|VMware|VirtualBox|Hyper-V|WSL|Docker|Loopback|Tailscale|ZeroTier/i;

function lanAddress() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(interfaces)) {
    for (const item of interfaces[name] || []) {
      if (item.family !== 'IPv4' || item.internal) {
        continue;
      }
      // 169.254.* 是「没连上」时系统自己编的地址，手机连不到它。
      if (item.address.startsWith('169.254.')) {
        continue;
      }
      candidates.push({ name, address: item.address, virtual: VIRTUAL_ADAPTER.test(name) });
    }
  }
  // 优先真网卡（Wi-Fi / 以太网）：手机连的是那个，不是 WSL 或虚拟机的地址。
  const real = candidates.find((item) => !item.virtual);
  return (real || candidates[0] || { address: null }).address;
}

function mobileUrl() {
  const settings = activeSettings;
  if (settings.lanAccess !== true || !backend.port) {
    return null;
  }
  const host = lanAddress();
  return host ? `http://${host}:${backend.port}/notes/api/m` : null;
}

function serverStatus() {
  return {
    status: backend.status,
    port: backend.port,
    base: backend.base,
    error: backend.error,
    mobileUrl: mobileUrl(),
  };
}

function sendServer() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('phonote:server', serverStatus());
  }
}

async function startBackend(settings) {
  const exe = backendExe();
  if (!exe || settings.bundleBackend === false) {
    backend.status = 'external';
    return backend;
  }
  if (!fs.existsSync(exe)) {
    backend.status = 'error';
    backend.error = `backend_missing: ${exe}`;
    return backend;
  }
  const port = await pickPort();
  let profile = sidecarProfile(settings);
  let credential = '';
  let credentialError = null;
  try {
    credential = await decryptSecret(profile.encryptedKey, safeStorage);
  } catch (error) {
    credentialError = error.message;
    profile = { mode: 'off' };
  }
  if (quitting) return backend;
  const child = spawn(exe, backendArgs(settings, port, profile), {
    windowsHide: true, env: { ...process.env, DRIVER_NOTES_LLM_API_KEY: credential },
  });
  child.on('error', () => {
    if (backend.child === child) {
      backend.status = 'error';
      backend.error = '无法启动内置后端';
      sendServer();
    }
  });
  child.stdout.on('data', (chunk) => console.log('[backend]', String(chunk).trim()));
  child.stderr.on('data', (chunk) => console.error('[backend]', String(chunk).trim()));
  child.on('exit', (code) => {
    if (backend.child === child) {
      backend.child = null;
      backend.base = null;
      backend.status = code === 0 ? 'stopped' : 'error';
      if (code !== 0) {
        backend.error = `backend_exit: ${code}`;
      }
      sendServer();
    }
  });
  backend.child = child;
  backend.port = port;
  backend.base = `http://127.0.0.1:${port}`;
  backend.status = 'starting';
  backend.error = credentialError;
  await waitForHealth(backend.base);
  backend.status = 'ready';
  return backend;
}

async function terminateBackend(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const closed = new Promise((resolve) => child.once('close', resolve));
  if (process.platform === 'win32') {
    // PyInstaller one-file uses a launcher plus a child that runs Uvicorn.
    const code = await new Promise((resolve) => {
      const killer = spawn(path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.once('error', () => resolve(-1));
      killer.once('close', resolve);
    });
    if (code !== 0 && child.exitCode === null && child.signalCode === null) child.kill();
  } else {
    child.kill();
  }
  await closed;
}

function stopBackend() {
  const child = backend.child;
  backend.child = null;
  backend.base = null;
  backend.port = null;
  backend.status = 'stopped';
  if (child) stoppingBackend = terminateBackend(child);
  return stoppingBackend;
}

async function restartBackend(settings) {
  await stopBackend();
  try {
    await startBackend(settings);
  } catch (error) {
    backend.status = 'error';
    backend.error = String(error.message || error);
  }
  sendServer();
}

function baseUrl(settings) {
  if (app.isPackaged && settings.bundleBackend !== false) {
    if (backend.status !== 'ready' || !backend.base) throw new Error('本机服务尚未就绪，请稍后重试');
    return backend.base;
  }
  return settings.apiBase.replace(/\/+$/, '');
}

async function rest(method, pathname, payload) {
  const settings = activeSettings;
  const base = baseUrl(settings);
  const headers = {};
  if (!backend.base && settings.encryptedApiKey) {
    headers['X-API-Key'] = await decryptSecret(settings.encryptedApiKey, safeStorage);
  }
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${base}/notes/api${pathname}`, {
    method,
    headers,
    redirect: 'error',
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  if (!response.ok) {
    let code = 'http_error';
    let message = `HTTP ${response.status}`;
    try {
      const body = await response.json();
      if (body && body.error) {
        code = body.error.code || code;
        message = body.error.message || message;
      }
    } catch (ignored) {
      // 非 JSON 的错误体（例如框架层 404）只保留状态码。
    }
    throw new Error(`${code}: ${message}`);
  }
  if (response.status === 204) {
    return null;
  }
  const type = response.headers.get('content-type') || '';
  return type.includes('application/json') ? response.json() : response.text();
}

async function listCaptureDisplays() {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 208, height: 128 } });
  const primaryId = screen.getPrimaryDisplay().id;
  return matchDisplays(sources, screen.getAllDisplays()).map(({ source, display }, index) => ({
    id: display ? String(display.id) : null,
    label: display?.label || source.name || `屏幕 ${index + 1}`,
    primary: display?.id === primaryId,
    preview: source.thumbnail.isEmpty() ? '' : source.thumbnail.toDataURL(),
  }));
}

async function captureScreen(chosenId) {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: THUMBNAIL });
  const source = selectCaptureSource(sources, screen.getAllDisplays(), screen.getPrimaryDisplay().id, chosenId);
  const image = source.thumbnail;
  if (image.isEmpty()) throw new Error('屏幕画面为空，请检查显示器连接和录屏权限。');
  const size = image.getSize();
  const jpeg = image.toJPEG(JPEG_QUALITY);
  return {
    base64: jpeg.toString('base64'),
    dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
    width: size.width,
    height: size.height,
    appTitle: source.name,
  };
}

async function captureIntoBuffer() {
  const settings = activeSettings;
  if (settings.readonly) {
    throw new Error('readonly: 只读模式不能截图入缓冲区');
  }
  const shot = await captureScreen(settings.captureDisplayId);
  const capture = await rest('POST', '/captures', {
    image_b64: shot.base64,
    source: 'shell',
    app_title: shot.appTitle,
    width: shot.width,
    height: shot.height,
  });
  return { capture, preview: shot.dataUrl };
}

// 热键状态：注册失败（被别的程序占用）要能告诉用户，而不是静默失灵。
let hotkeyState = { accelerator: DEFAULT_HOTKEY, registered: false, error: null };

function applyHotkey(settings) {
  globalShortcut.unregisterAll();
  const accelerator = settings.hotkey || DEFAULT_HOTKEY;
  hotkeyState = { accelerator, registered: false, error: null };
  if (settings.readonly) {
    hotkeyState.error = 'readonly: 只读模式不注册热键';
    return hotkeyState;
  }
  try {
    const ok = globalShortcut.register(accelerator, async () => {
      try {
        const payload = await captureIntoBuffer();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('phonote:captured', payload);
        }
      } catch (error) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('phonote:error', String(error.message || error));
        }
      }
    });
    hotkeyState.registered = ok;
    if (!ok) {
      hotkeyState.error = `hotkey_taken: ${accelerator} 被别的程序占用，换一个组合`;
    }
  } catch {
    hotkeyState.error = `hotkey_invalid: ${accelerator} 不是合法组合（需要修饰键 + 一个键）`;
  }
  return hotkeyState;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    backgroundColor: '#171717',
    ...(process.platform === 'win32' && {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#171717', symbolColor: '#eae7e1', height: 50 },
    }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.webContents.on('will-navigate', (event) => {
    if (event.url !== workspacePage) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const win = mainWindow;
  editorReady = false;
  win.on('close', (event) => {
    if (!editorReady || win.webContents.isDestroyed() || win.webContents.isCrashed()) return;
    event.preventDefault();
    win.webContents.send('phonote:save-before-close');
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // 使用应用内的工作区栏，隐藏 Electron 默认的 File / Help 菜单。
  Menu.setApplicationMenu(null);
  try {
    activeSettings = await loadSettings();
    await startBackend(activeSettings);
  } catch (error) {
    backend.status = 'error';
    backend.error = String(error.message || error);
  }
  createWindow();
  applyHotkey(activeSettings);
  sendServer();
  screen.on('display-removed', (_event, display) => {
    if (activeSettings.captureDisplayId === String(display.id) && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('phonote:error', '课件屏幕已断开。请打开设置，重新选择课件屏幕后再截图。');
    }
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('will-quit', (event) => {
  if (shutdownComplete) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  globalShortcut.unregisterAll();
  stopBackend().catch((error) => console.error('[backend] 退出失败', error)).finally(() => {
    shutdownComplete = true;
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

function handleWorkspace(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    if (!mainWindow || event.sender !== mainWindow.webContents || !frame ||
        frame !== mainWindow.webContents.mainFrame || frame.url !== workspacePage) {
      throw new Error('此操作仅限本机笔记工作区');
    }
    return handler(event, ...args);
  });
}

handleWorkspace('phonote:config', () => publicSettings(activeSettings));
handleWorkspace('phonote:displays', listCaptureDisplays);
handleWorkspace('phonote:editor-ready', () => { editorReady = true; });
handleWorkspace('phonote:finish-close', () => {
  editorReady = false;
  mainWindow.close();
});
async function saveConfig(patch) {
  const before = activeSettings;
  if (before.settingsWarning) throw new Error(before.settingsWarning);
  const next = await updateSettings(before, patch, safeStorage);
  if (next.captureDisplayId && next.captureDisplayId !== before.captureDisplayId &&
      !screen.getAllDisplays().some(display => String(display.id) === next.captureDisplayId)) {
    throw new Error('课件屏幕已断开，请刷新预览后重新选择。');
  }
  persistSettings(next);
  activeSettings = next;
  if (before.hotkey !== next.hotkey || before.readonly !== next.readonly) applyHotkey(next);
  const keys = ['bundleBackend', 'notesDir', 'lanAccess'];
  const profileChanged = JSON.stringify(sidecarProfile(before)) !== JSON.stringify(sidecarProfile(next));
  if (keys.some((key) => before[key] !== next[key]) || (next.bundleBackend && profileChanged)) {
    await restartBackend(next);
  }
  return publicSettings(next);
}
let saving = Promise.resolve();
handleWorkspace('phonote:save-config', (_event, patch) => {
  const operation = saving.then(() => saveConfig(patch));
  saving = operation.catch(() => {});
  return operation;
});
handleWorkspace('phonote:assistant-open', (_event, provider, target) => assistants.open(provider, target));
handleWorkspace('phonote:assistant-clear', (_event, provider) => assistants.clear(provider));
handleWorkspace('phonote:server-status', () => serverStatus());
handleWorkspace('phonote:hotkey-status', () => hotkeyState);
handleWorkspace('phonote:rest', (_event, request) =>
  rest(request.method || 'GET', request.path, request.body),
);
handleWorkspace('phonote:capture', () => captureIntoBuffer());
handleWorkspace('phonote:pick-folder', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});

async function readCapture(captureId) {
  const settings = activeSettings;
  const base = baseUrl(settings);
  const id = String(captureId || '');
  if (!id) {
    return null;
  }
  const headers = !backend.base && settings.encryptedApiKey
    ? { 'X-API-Key': await decryptSecret(settings.encryptedApiKey, safeStorage) } : {};
  const response = await fetch(`${base}/notes/api/captures/${encodeURIComponent(id)}/image`,
    { headers, redirect: 'error' });
  if (!response.ok) {
    return null;
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const type = response.headers.get('content-type') || 'image/webp';
  return { buffer, type };
}
handleWorkspace('phonote:image', async (_event, captureId) => {
  const image = await readCapture(captureId);
  return image ? `data:${image.type};base64,${image.buffer.toString('base64')}` : null;
});
handleWorkspace('phonote:copy-png', (_event, bytes) => {
  const image = nativeImage.createFromBuffer(Buffer.from(bytes));
  if (image.isEmpty()) throw new Error('无法解码此截图');
  clipboard.writeImage(image);
});

handleWorkspace('phonote:media-url', (_event, image) => {
  const settings = activeSettings;
  const sha = String(image.sha256 || '');
  const mediaType = String(image.media_type || '');
  if (sha.length < 4 || !mediaType.startsWith('image/')) {
    return null;
  }
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[mediaType];
  if (!ext) {
    return null;
  }
  const target = path.join(settings.notesDir, 'media', sha.slice(0, 2), sha.slice(2, 4), `${sha}.${ext}`);
  // Windows 路径必须走 pathToFileURL：手搓 file://D:/... 会被当成主机名 D。
  return fs.existsSync(target) ? pathToFileURL(target).href : null;
});

handleWorkspace('phonote:open-folder', (_event, folder) => {
  const settings = activeSettings;
  const target = folder === 'media' ? path.join(settings.notesDir, 'media') : settings.notesDir;
  shell.openPath(target);
});
