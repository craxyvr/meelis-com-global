const express = require('express');
const http = require('http');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const APP_SECRET = process.env.APP_SECRET || 'change-this-secret-on-render';
const EDITOR_PASSWORD = process.env.EDITOR_PASSWORD || 'edvyn004';
const USE_DB = !!process.env.DATABASE_URL;
const pool = USE_DB ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false }) : null;

const defaults = {
  files: {
    oliver: `Oliver Peil Files\n\nThis page is a fictional website file. Oliver is written like a made-up internet character in Meelis.Com lore. He became known for a tiny joke song called “Onga Bonga Shakaday”, which somehow got 5 views and 1 like. After that, the story says he got pulled into a weird courtroom drama with Edvyn and a fake argument about song lyrics.\n\nEverything here is parody/roleplay. It is not a real report about a real person. The file says Oliver later became part of the Suur Jahu stories, where rumors, jokes, island borders, and secret files all turned into one big Meelis.Com mystery.`,
    war: `The Great War Of Suur Jahu\n\nThe Great War of Suur Jahu began when Meelis started a conflict against Edvyn. Edvyn’s country was powerful and had an alliance with Vitja. At first, Edvyn sent Vitja to attack Meelis, but Vitja and Meelis later formed their own alliance and secretly planned to strike back against Edvyn.\n\nEdvyn did not know what was coming and Suur Jahu was not ready. News spread that Suur Jahu was under attack, and a large part of its land was taken. In the capital, people protested and demanded a new president, saying Edvyn had failed them. Later, Edvyn gave a speech that calmed the crowd, and many people began supporting him again.\n\nAfter the speech, Edvyn was relaxing in his office when Meelis and Vitja broke in. They demanded that Edvyn hand over his land and come with them. Edvyn escaped into the basement and hid until they left. After that, he and his men moved into a bunker, where they planned a counterattack.\n\nFrom the bunker, Suur Jahu launched a strong strike against Meelis and Vitja. For a while, there was peace, but then Meelis and Vitja attacked again and took over Suur Jahu. Edvyn escaped by ship to Kaevatsi Laid, a strong island country with heavy defenses.\n\nMeelis and Vitja tried to send a MIRV at the island, but Edvyn stopped it in time. They then sailed toward the island with a battleship, but it hit a sea mine and they had to escape in lifeboats. Back home, Meelis was planning in his office when Vitja stormed in and said they would never win. They were forced to return Suur Jahu to Edvyn, because if they refused, Edvyn would have taken over both of them.\n\nTo be continued...`,
    kaevats: `Kaevats Files\n\n████████ REDACTED DOSSIER ████████\n\nThis is a fictional/roleplay secret file for Meelis.Com. Names, countries, islands, and events are part of the story world and are not real accusations.\n\nEdvyn Kaevats is described as the secret Master ████████ of Tallinn in the lore. Many details are hidden behind black bars. The file claims that Kaevatsi Laid became a guarded island state after the fall of Suur Jahu, with secret bunkers, sea mines, and classified plans.\n\nKnown lore notes:\n• Kaevatsi Laid = green territory.\n• Suur Jahu = red territory.\n• Vitjas area = yellow territory.\n• Oliver’s land = blue territory.\n• Mine Zone = dangerous sea defense area.\n\nEverything else is classified until the timer ends.\n\n████████ END OF FILE ████████`
  },
  releaseAt: Date.now() + 2 * 24 * 60 * 60 * 1000,
  news: [],
  logs: [],
  leaderboard: []
};

const memory = new Map();
for (const [k, v] of Object.entries(defaults)) memory.set(k, v);

async function initDb() {
  if (!USE_DB) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value JSONB NOT NULL)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS accounts (
    username TEXT PRIMARY KEY,
    pass_hash TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    last_seen BIGINT NOT NULL DEFAULT 0
  )`);
  for (const [key, value] of Object.entries(defaults)) {
    await pool.query(`INSERT INTO kv_store (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING`, [key, JSON.stringify(value)]);
  }
}
async function getKV(key) {
  if (!USE_DB) return memory.has(key) ? memory.get(key) : defaults[key];
  const r = await pool.query('SELECT value FROM kv_store WHERE key=$1', [key]);
  if (r.rows[0]) return r.rows[0].value;
  return defaults[key];
}
async function setKV(key, value) {
  if (!USE_DB) { memory.set(key, value); return; }
  await pool.query(`INSERT INTO kv_store (key, value) VALUES ($1, $2::jsonb)
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [key, JSON.stringify(value)]);
}
async function getState() {
  const [files, releaseAt, news, logs, leaderboard] = await Promise.all([
    getKV('files'), getKV('releaseAt'), getKV('news'), getKV('logs'), getKV('leaderboard')
  ]);
  return { files, releaseAt, news, logs, leaderboard, usingDatabase: USE_DB };
}
async function addLog(text, username = 'system') {
  const logs = await getKV('logs') || [];
  logs.unshift({ text: String(text).slice(0, 180), username, time: Date.now() });
  await setKV('logs', logs.slice(0, 80));
  return logs;
}
function signToken(username) {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 30;
  const data = `${username}:${exp}`;
  const sig = crypto.createHmac('sha256', APP_SECRET).update(data).digest('hex');
  return `${data}:${sig}`;
}
function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split(':');
  if (parts.length !== 3) return null;
  const [username, expRaw, sig] = parts;
  const exp = Number(expRaw);
  if (!username || !exp || Date.now() > exp) return null;
  const expected = crypto.createHmac('sha256', APP_SECRET).update(`${username}:${exp}`).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return username;
}
async function listAccounts() {
  if (!USE_DB) return Array.from(memory.get('accounts') || []).map(([username, user]) => ({ username, createdAt: user.createdAt, lastSeen: user.lastSeen || 0 }));
  const r = await pool.query('SELECT username, created_at, last_seen FROM accounts ORDER BY created_at DESC LIMIT 200');
  return r.rows.map(row => ({ username: row.username, createdAt: Number(row.created_at), lastSeen: Number(row.last_seen) || 0 }));
}
async function setLastSeen(username, time) {
  if (!username) return;
  if (!USE_DB) {
    const accounts = memory.get('accounts') || new Map();
    const user = accounts.get(username);
    if (user) user.lastSeen = time;
    memory.set('accounts', accounts);
    return;
  }
  await pool.query('UPDATE accounts SET last_seen=$2 WHERE username=$1', [username, time]);
}
async function authSignup(username, password) {
  username = String(username || '').trim().slice(0, 24);
  password = String(password || '');
  if (!/^[a-zA-Z0-9 _.-]{2,24}$/.test(username)) throw new Error('Use 2-24 letters/numbers/spaces only.');
  if (password.length < 3 || password.length > 80) throw new Error('Password must be 3-80 characters.');
  const passHash = await bcrypt.hash(password, 10);
  const now = Date.now();
  if (!USE_DB) {
    const accounts = memory.get('accounts') || new Map();
    if (accounts.has(username)) throw new Error('That name already exists.');
    accounts.set(username, { passHash, createdAt: now, lastSeen: now });
    memory.set('accounts', accounts);
    return { username, token: signToken(username) };
  }
  try {
    await pool.query('INSERT INTO accounts (username, pass_hash, created_at, last_seen) VALUES ($1,$2,$3,$4)', [username, passHash, now, now]);
    return { username, token: signToken(username) };
  } catch (e) {
    if (String(e.code) === '23505') throw new Error('That name already exists.');
    throw e;
  }
}
async function authLogin(username, password) {
  username = String(username || '').trim().slice(0, 24);
  password = String(password || '');
  let user;
  if (!USE_DB) {
    const accounts = memory.get('accounts') || new Map();
    user = accounts.get(username);
  } else {
    const r = await pool.query('SELECT username, pass_hash FROM accounts WHERE username=$1', [username]);
    user = r.rows[0] ? { username: r.rows[0].username, passHash: r.rows[0].pass_hash } : null;
  }
  if (!user) throw new Error('Wrong username or password.');
  const ok = await bcrypt.compare(password, user.passHash);
  if (!ok) throw new Error('Wrong username or password.');
  await setLastSeen(username, Date.now());
  return { username, token: signToken(username) };
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
app.use(express.json({ limit: '1mb' }));
app.use(express.static('public'));

app.get('/api/health', (req, res) => res.json({ ok: true, database: USE_DB }));
app.get('/api/state', async (req, res) => res.json({ ...(await getState()), accounts: await listAccounts(), online: onlineUsers() }));
app.post('/api/signup', async (req, res) => {
  try { const out = await authSignup(req.body.username, req.body.password); await addLog('created an account', out.username); await emitAll(); res.json(out); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/login', async (req, res) => {
  try { const out = await authLogin(req.body.username, req.body.password); await addLog('logged in', out.username); await emitAll(); res.json(out); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

const sockets = new Map();
function onlineUsers() {
  const counts = new Map();
  for (const user of sockets.values()) if (user) counts.set(user, (counts.get(user) || 0) + 1);
  return Array.from(counts.keys()).map(username => ({ username, online: true }));
}
async function emitAll() {
  const state = await getState();
  io.emit('state', { ...state, accounts: await listAccounts(), online: onlineUsers() });
}
io.on('connection', async socket => {
  const username = verifyToken(socket.handshake.auth && socket.handshake.auth.token);
  sockets.set(socket.id, username);
  if (username) await setLastSeen(username, Date.now());
  socket.emit('state', { ...(await getState()), accounts: await listAccounts(), online: onlineUsers() });
  await emitAll();

  socket.on('ping-user', async () => {
    const user = sockets.get(socket.id);
    if (user) await setLastSeen(user, Date.now());
    await emitAll();
  });
  socket.on('save-file', async payload => {
    try {
      const user = verifyToken(payload && payload.token);
      if (!user) return socket.emit('error-msg', 'Log in first.');
      if ((payload.editPassword || '') !== EDITOR_PASSWORD) return socket.emit('error-msg', 'Wrong editor password.');
      const key = String(payload.key || '');
      if (!['oliver', 'war', 'kaevats'].includes(key)) return socket.emit('error-msg', 'Bad file name.');
      const files = await getKV('files');
      files[key] = String(payload.text || '').slice(0, 20000);
      await setKV('files', files);
      await addLog(`edited ${key}`, user);
      await emitAll();
    } catch (e) { socket.emit('error-msg', e.message); }
  });
  socket.on('reset-timer', async payload => {
    try {
      const user = verifyToken(payload && payload.token);
      if (!user) return socket.emit('error-msg', 'Log in first.');
      if ((payload.editPassword || '') !== EDITOR_PASSWORD) return socket.emit('error-msg', 'Wrong editor password.');
      await setKV('releaseAt', Date.now() + 2 * 24 * 60 * 60 * 1000);
      await addLog('reset the 2-day timer', user);
      await emitAll();
    } catch (e) { socket.emit('error-msg', e.message); }
  });
  socket.on('post-news', async payload => {
    try {
      const user = verifyToken(payload && payload.token);
      if (!user) return socket.emit('error-msg', 'Log in first.');
      const news = await getKV('news') || [];
      news.unshift({ title: String(payload.title || 'Untitled').slice(0, 80), body: String(payload.body || '').slice(0, 2000), user, time: Date.now() });
      await setKV('news', news.slice(0, 100));
      await addLog('posted news', user);
      await emitAll();
    } catch (e) { socket.emit('error-msg', e.message); }
  });
  socket.on('score', async payload => {
    try {
      const user = verifyToken(payload && payload.token) || 'guest';
      const game = String(payload.game || 'Game').slice(0, 24);
      const score = Math.max(0, Math.floor(Number(payload.score) || 0));
      const board = await getKV('leaderboard') || [];
      board.push({ user, game, score, time: Date.now() });
      board.sort((a, b) => b.score - a.score);
      await setKV('leaderboard', board.slice(0, 50));
      await emitAll();
    } catch (e) { socket.emit('error-msg', e.message); }
  });
  socket.on('disconnect', async () => {
    const user = sockets.get(socket.id);
    sockets.delete(socket.id);
    if (user && !Array.from(sockets.values()).includes(user)) await setLastSeen(user, Date.now());
    await emitAll();
  });
});

initDb().then(() => server.listen(PORT, () => console.log(`Meelis.Com running on ${PORT}. DB=${USE_DB}`))).catch(err => {
  console.error(err);
  process.exit(1);
});
