const express = require('express');
const crypto = require('crypto');
const path = require('path');

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || '';
const TZ = 'America/Sao_Paulo';
const MAX_MESSAGES = 50;

const DEFAULT_PATIENT = 'Daniel Ribeiro';
const DEFAULT_UNIT = 'Hospital Nora Teixeira';
const PREPARATION = {
  consulta: 'chegue 15 minutos antes e leve documento com foto e carteirinha do plano.',
  exame: 'leve o pedido médico, documento com foto e carteirinha do plano. Siga as orientações de preparo do exame.'
};
const TYPES = ['scheduled', 'rescheduled', 'cancelled'];

const app = express();
app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const messages = [];
const clients = new Set();

function requireKey(req, res, next) {
  if (!API_KEY) return next();
  const header = req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(header);
  const b = Buffer.from(API_KEY);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return next();
  res.status(401).json({ ok: false, error: 'Chave de API inválida ou ausente (header x-api-key).' });
}

function parseDate(value) {
  const s = String(value || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else {
    m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return null;
    d = +m[1]; mo = +m[2]; y = +m[3];
  }
  const dt = new Date(Date.UTC(y, mo - 1, d, 12));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const weekday = dt.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' });
  return { y, mo, d, text: `${pad(d)}/${pad(mo)}/${y} (${weekday})`, short: `${pad(d)}/${pad(mo)}/${y}` };
}

function parseTime(value) {
  const m = String(value || '').trim().toLowerCase().match(/^(\d{1,2})(?:[:h](\d{2})?)?$/);
  if (!m) return null;
  const h = +m[1];
  const min = m[2] ? +m[2] : 0;
  if (h > 23 || min > 59) return null;
  return min === 0 ? `${h}h` : `${h}h${String(min).padStart(2, '0')}`;
}

function clean(value) {
  return typeof value === 'string' ? value.trim().slice(0, 120) : '';
}

function buildMessage(body) {
  const errors = [];
  const type = clean(body.type);
  if (!TYPES.includes(type)) errors.push(`type deve ser um de: ${TYPES.join(', ')}`);
  const specialty = clean(body.specialty);
  if (!specialty) errors.push('specialty é obrigatório');
  const date = parseDate(body.date);
  if (!date) errors.push('date inválida (use AAAA-MM-DD ou DD/MM/AAAA)');
  const time = parseTime(body.time);
  if (!time) errors.push('time inválido (use HH:MM)');

  let prevDate = null;
  let prevTime = null;
  if (body.previous_date || body.previous_time) {
    prevDate = parseDate(body.previous_date);
    prevTime = parseTime(body.previous_time);
    if (!prevDate || !prevTime) errors.push('previous_date e previous_time devem ser válidos juntos');
  }
  if (errors.length) return { errors };

  const kind = clean(body.kind) === 'exame' ? 'exame' : 'consulta';
  const patient = clean(body.patient_name) || DEFAULT_PATIENT;
  const firstName = patient.split(/\s+/)[0];
  const doctor = clean(body.doctor);
  const unit = clean(body.unit) || DEFAULT_UNIT;
  const rand = String(crypto.randomInt(1000, 10000));
  const yy = String(date.y).slice(2);
  const protocol = clean(body.protocol) ||
    `SC-${yy}${String(date.mo).padStart(2, '0')}${String(date.d).padStart(2, '0')}-${rand}`;

  const details = [{ text: specialty, bold: true }];
  if (doctor) details.push({ text: doctor });
  details.push({ text: `${date.text}, às ${time}` });
  details.push({ text: unit });
  if (type !== 'cancelled') details.push({ text: `Protocolo ${protocol}` });
  if (type === 'rescheduled' && prevDate && prevTime) {
    details.push({ text: `Horário anterior liberado: ${prevDate.short}, às ${prevTime}` });
  }

  const greetings = {
    scheduled: `Olá, ${firstName}. Seu agendamento foi confirmado.`,
    rescheduled: `Olá, ${firstName}. Seu agendamento foi reagendado.`,
    cancelled: `Olá, ${firstName}. Seu agendamento foi cancelado.`
  };
  const footers = {
    scheduled: 'Para remarcar ou cancelar, responda aqui.',
    rescheduled: 'Para remarcar ou cancelar, responda aqui.',
    cancelled: 'Para marcar um novo horário, responda aqui.'
  };
  const customPrep = clean(body.preparation);

  const now = new Date();
  return {
    message: {
      id: crypto.randomUUID(),
      type,
      receivedAt: now.toISOString(),
      time: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }),
      greeting: greetings[type],
      details,
      preparation: type === 'cancelled' ? null : (customPrep || PREPARATION[kind]),
      footer: footers[type],
      protocol
    }
  };
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}

app.get('/health', (req, res) => res.type('text').send('ok'));

app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
  });
});

app.get('/api/messages', (req, res) => res.json({ messages }));

app.post('/api/messages', requireKey, (req, res) => {
  const { message, errors } = buildMessage(req.body || {});
  if (errors) return res.status(400).json({ ok: false, errors });
  messages.push(message);
  if (messages.length > MAX_MESSAGES) messages.shift();
  broadcast('new-message', message);
  res.status(201).json({ ok: true, id: message.id, protocol: message.protocol, viewers: clients.size });
});

app.delete('/api/messages', requireKey, (req, res) => {
  messages.length = 0;
  broadcast('clear', {});
  res.json({ ok: true });
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, errors: ['JSON inválido no corpo da requisição'] });
  }
  console.error(err);
  res.status(500).json({ ok: false, error: 'Erro interno' });
});

app.listen(PORT, () => {
  console.log(`Celular de demo em http://localhost:${PORT}`);
  if (!API_KEY) console.log('Aviso: API_KEY não definida. A API está aberta (use só em testes locais).');
});
