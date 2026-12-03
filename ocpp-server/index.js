'use strict';

const http = require('http');
const WebSocket = require('ws');
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const PORT = process.env.PORT || 8080;
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const API_SECRET = process.env.OCPP_API_SECRET || 'dev-secret';

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('[OCPP] WARNING: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// In-memory charger connections: { chargerId: { ws, currentTransactionId, meterStart } }
const chargers = {};
// Active billing intervals: { chargerId: intervalId }
const chargingIntervals = {};
// Charging constants
const CHARGER_POWER_KW = 7.2;
const PRICE_PER_KWH = 0.15;
const BILLING_INTERVAL_MS = 60000;
// Pending calls waiting for response: { msgId: { resolve, reject, timer } }
const pending = {};
let callId = 1;

// --- OCPP helpers ---

function ocppCall(ws, action, payload) {
  return new Promise((resolve, reject) => {
    const id = String(callId++);
    const timer = setTimeout(() => {
      delete pending[id];
      reject(new Error('Timeout waiting for ' + action + ' response'));
    }, 15000);
    pending[id] = { resolve, reject, timer };
    ws.send(JSON.stringify([2, id, action, payload]));
  });
}

// --- OCPP message handlers ---

async function handleBootNotification(chargerId, payload) {
  console.log('[' + chargerId + '] BootNotification:', payload.chargePointModel, payload.firmwareVersion);
  const updateData = {};
  if (payload.chargePointVendor) updateData.vendor = payload.chargePointVendor;
  if (payload.chargePointModel) updateData.model = payload.chargePointModel;
  if (payload.firmwareVersion) updateData.firmware = payload.firmwareVersion;
  if (payload.chargePointSerialNumber) updateData.serial_number = payload.chargePointSerialNumber;
  if (Object.keys(updateData).length) {
    await supabase.from('chargers').update(updateData).eq('id', chargerId);
  }
  return { currentTime: new Date().toISOString(), interval: 300, status: 'Accepted' };
}

async function handleStatusNotification(chargerId, payload) {
  console.log('[' + chargerId + '] Status: ' + payload.status + ' (connector ' + payload.connectorId + ')');
  if (payload.connectorId <= 1) {
    const statusMap = {
      Available: 'Available', Preparing: 'Preparing', Charging: 'Charging',
      SuspendedEV: 'Charging', SuspendedEVSE: 'Charging', Finishing: 'Finishing',
      Reserved: 'Reserved', Unavailable: 'Unavailable', Faulted: 'Faulted',
    };
    const status = statusMap[payload.status] || payload.status;
    await supabase.from('chargers').update({ status }).eq('id', chargerId);
  }
  return {};
}

async function handleStartTransaction(chargerId, payload) {
  console.log('[' + chargerId + '] StartTransaction meter=' + payload.meterStart + ' idTag=' + payload.idTag);
  const transactionId = Date.now();
  if (chargers[chargerId]) {
    chargers[chargerId].currentTransactionId = transactionId;
    chargers[chargerId].meterStart = payload.meterStart || 0;
  }

  const userId = payload.idTag || null;

  // Insert session record using correct DB schema (no meter_start, no transaction_id columns)
  try {
    await supabase.from('charging_sessions').insert({
      charger_id: chargerId,
      user_id: userId,
      started_at: new Date().toISOString(),
      status: 'active',
      cost: 0,
      connector_id: payload.connectorId || 1,
    });
    console.log('[' + chargerId + '] Session created for user: ' + userId);
  } catch (e) {
    console.error('[' + chargerId + '] Session insert error:', e.message);
  }

  // Start real-time billing interval
  if (chargingIntervals[chargerId]) clearInterval(chargingIntervals[chargerId]);

  if (userId) {
    const costPerInterval = (CHARGER_POWER_KW * PRICE_PER_KWH * BILLING_INTERVAL_MS) / 3600000;
    chargingIntervals[chargerId] = setInterval(async function() {
      try {
        const { data: balData } = await supabase
          .from('user_balances').select('balance').eq('user_id', userId).maybeSingle();
        if (!balData || balData.balance <= 0) {
          clearInterval(chargingIntervals[chargerId]);
          delete chargingIntervals[chargerId];
          const charger = chargers[chargerId];
          if (charger && charger.ws.readyState === 1 && charger.currentTransactionId) {
            ocppCall(charger.ws, 'RemoteStopTransaction', { transactionId: charger.currentTransactionId })
              .catch(function(e) { console.error('[' + chargerId + '] RemoteStop error:', e.message); });
          }
          console.log('[' + chargerId + '] Balance exhausted, stopping charge for user: ' + userId);
          return;
        }
        const newBal = Math.max(0, balData.balance - costPerInterval);
        await supabase.from('user_balances').update({ balance: newBal }).eq('user_id', userId);
        console.log('[' + chargerId + '] Billed $' + costPerInterval.toFixed(4) + ' -> balance $' + newBal.toFixed(4));
      } catch (e) {
        console.error('[' + chargerId + '] Billing error:', e.message);
      }
    }, BILLING_INTERVAL_MS);
  }

  return { transactionId, idTagInfo: { status: 'Accepted' } };
}

async function handleStopTransaction(chargerId, payload) {
  console.log('[' + chargerId + '] StopTransaction txId=' + payload.transactionId + ' meterStop=' + payload.meterStop);

  // Stop real-time billing
  if (chargingIntervals[chargerId]) {
    clearInterval(chargingIntervals[chargerId]);
    delete chargingIntervals[chargerId];
  }

  // Use meterStart stored in memory from StartTransaction
  const meterStart = (chargers[chargerId] && chargers[chargerId].meterStart != null)
    ? chargers[chargerId].meterStart : 0;
  const energyWh = (payload.meterStop || 0) - meterStart;
  const energyKwh = Math.max(0, energyWh / 1000);

  // Fetch active session to calculate duration
  const { data: session } = await supabase
    .from('charging_sessions')
    .select('id, started_at')
    .eq('charger_id', chargerId)
    .eq('status', 'active')
    .maybeSingle();

  const durationSeconds = (session && session.started_at)
    ? Math.round((Date.now() - new Date(session.started_at).getTime()) / 1000)
    : 0;
  const cost = parseFloat((energyKwh * PRICE_PER_KWH).toFixed(4));

  await supabase.from('charging_sessions')
    .update({
      status: 'completed',
      ended_at: new Date().toISOString(),
      energy_kwh: energyKwh,
      duration_seconds: durationSeconds,
      cost: cost,
      stop_reason: payload.reason || null,
    })
    .eq('charger_id', chargerId).eq('status', 'active');

  await supabase.from('chargers').update({ status: 'Available' }).eq('id', chargerId);
  if (chargers[chargerId]) chargers[chargerId].currentTransactionId = null;
  return { idTagInfo: { status: 'Accepted' } };
}

// --- Express REST API ---

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok', chargers: Object.keys(chargers), time: new Date().toISOString() });
});

app.get('/chargers', (req, res) => {
  const auth = req.headers['x-api-secret'] || req.headers.authorization;
  if (auth !== API_SECRET && auth !== 'Bearer ' + API_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const list = Object.entries(chargers).map(([id, c]) => ({
    id,
    connected: c.ws.readyState === WebSocket.OPEN,
    currentTransactionId: c.currentTransactionId,
  }));
  res.json({ chargers: list });
});

// Alias for backward compatibility
app.get('/api/chargers', (req, res) => { res.redirect(307, '/chargers'); });

app.post('/remote-start', async (req, res) => {
  const auth = req.headers['x-api-secret'] || req.headers.authorization;
  if (auth !== API_SECRET && auth !== 'Bearer ' + API_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { chargerId, idTag, connectorId } = req.body;
  const charger = chargers[chargerId];
  if (!charger || charger.ws.readyState !== WebSocket.OPEN) {
    return res.status(404).json({ error: 'Charger not connected' });
  }
  try {
    const result = await ocppCall(charger.ws, 'RemoteStartTransaction', {
      idTag: idTag || 'REMOTE',
      connectorId: connectorId || 1,
    });
    res.json({ success: true, result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/remote-stop', async (req, res) => {
  const auth = req.headers['x-api-secret'] || req.headers.authorization;
  if (auth !== API_SECRET && auth !== 'Bearer ' + API_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { chargerId, transactionId } = req.body;
  const charger = chargers[chargerId];
  if (!charger || charger.ws.readyState !== WebSocket.OPEN) {
    return res.status(404).json({ error: 'Charger not connected' });
  }
  const txId = transactionId || charger.currentTransactionId;
  if (!txId) {
    return res.status(400).json({ error: 'No active transaction' });
  }
  try {
    const result = await ocppCall(charger.ws, 'RemoteStopTransaction', { transactionId: txId });
    res.json({ success: true, result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// --- Server setup ---

const server = http.createServer(app);

const wss = new WebSocket.Server({
  server,
  handleProtocols: (protocols) => {
    if (protocols.has('ocpp1.6')) return 'ocpp1.6';
    return false;
  },
});

wss.on('connection', (ws, request) => {
  const url = request.url || '';
  const parts = url.split('/');
  const chargerId = decodeURIComponent(parts[parts.length - 1] || 'UNKNOWN');
  console.log('[OCPP] Connected: ' + chargerId + ' from ' + request.socket.remoteAddress);
  chargers[chargerId] = { ws, currentTransactionId: null, meterStart: null };

  ws.on('message', async (rawData) => {
    let msg;
    try { msg = JSON.parse(rawData.toString()); }
    catch (e) { console.error('[OCPP] Invalid JSON'); return; }

    const [type, msgId, ...rest] = msg;

    if (type === 3) {
      const cb = pending[msgId];
      if (cb) { clearTimeout(cb.timer); delete pending[msgId]; cb.resolve(rest[0]); }
      return;
    }
    if (type === 4) {
      const cb = pending[msgId];
      if (cb) { clearTimeout(cb.timer); delete pending[msgId]; cb.reject(new Error('OCPP error: ' + rest[0])); }
      return;
    }
    if (type === 2) {
      const [action, payload] = rest;
      let response;
      try {
        switch (action) {
          case 'BootNotification': response = await handleBootNotification(chargerId, payload); break;
          case 'Heartbeat': response = { currentTime: new Date().toISOString() }; break;
          case 'StatusNotification': response = await handleStatusNotification(chargerId, payload); break;
          case 'Authorize': response = { idTagInfo: { status: 'Accepted' } }; break;
          case 'StartTransaction': response = await handleStartTransaction(chargerId, payload); break;
          case 'StopTransaction': response = await handleStopTransaction(chargerId, payload); break;
          case 'MeterValues': response = {}; break;
          case 'DataTransfer': response = { status: 'Accepted' }; break;
          default:
            console.log('[' + chargerId + '] Unknown action: ' + action);
            response = {};
        }
        ws.send(JSON.stringify([3, msgId, response]));
      } catch (err) {
        console.error('[' + chargerId + '] Error handling ' + action + ':', err.message);
        ws.send(JSON.stringify([4, msgId, 'InternalError', err.message, {}]));
      }
    }
  });

  ws.on('close', (code) => {
    console.log('[OCPP] Disconnected: ' + chargerId + ' (' + code + ')');
    if (chargingIntervals[chargerId]) {
      clearInterval(chargingIntervals[chargerId]);
      delete chargingIntervals[chargerId];
    }
    delete chargers[chargerId];
  });

  ws.on('error', (err) => console.error('[OCPP] Error ' + chargerId + ':', err.message));

  const pingInterval = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.ping();
    else clearInterval(pingInterval);
  }, 60000);
});

server.listen(PORT, () => {
  console.log('[OCPP] Server on port ' + PORT);
  console.log('[OCPP] WebSocket: ws://host:' + PORT + '/ocpp/<chargerId>');
  console.log('[OCPP] REST API: http://host:' + PORT + '/health');
});
app.post('/get-configuration', async (req, res) => {
  const auth = req.headers['x-api-secret'] || req.headers.authorization;
  if (auth !== API_SECRET && auth !== 'Bearer ' + API_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { chargerId, keys } = req.body;
  const charger = chargers[chargerId];
  if (!charger || charger.ws.readyState !== WebSocket.OPEN) {
    return res.status(404).json({ error: 'Charger not connected' });
  }
  try {
    const payload = keys && keys.length ? { key: keys } : {};
    const result = await ocppCall(charger.ws, 'GetConfiguration', payload);
    res.json({ success: true, result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/change-configuration', async (req, res) => {
  const auth = req.headers['x-api-secret'] || req.headers.authorization;
  if (auth !== API_SECRET && auth !== 'Bearer ' + API_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { chargerId, key, value } = req.body;
  const charger = chargers[chargerId];
  if (!charger || charger.ws.readyState !== WebSocket.OPEN) {
    return res.status(404).json({ error: 'Charger not connected' });
  }
  try {
    const result = await ocppCall(charger.ws, 'ChangeConfiguration', { key, value: String(value) });
    res.json({ success: true, result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

