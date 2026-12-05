import { getRequestId } from './envelope.js';

const LEVEL_RANK: Record<string, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60
};

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'csrftoken',
  'authorization',
  'cookie',
  'card',
  'cardnumber',
  'cvv',
  'pan',
  'email',
  'signedurl',
  'secret',
  'privatekey',
  'jwt_private_key',
  'encryption_key'
]);

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const URL_TOKEN_RE = /([?&](?:X-Amz-Signature|token|sig|signature)=)[^&\s]+/gi;

export function redactValue(val: unknown, depth = 0): unknown {
  if (depth > 5) return '[MAX_DEPTH]';
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') {
    return val.replace(EMAIL_RE, '[REDACTED_EMAIL]').replace(URL_TOKEN_RE, '$1[REDACTED]');
  }
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.map((item) => redactValue(item, depth + 1));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(val);
}

export interface Logger {
  info: (msg: string, fields?: Record<string, unknown>) => void;
  warn: (msg: string, fields?: Record<string, unknown>) => void;
  error: (msg: string, fields?: Record<string, unknown>) => void;
  debug: (msg: string, fields?: Record<string, unknown>) => void;
}

export function createLogger(minLevel = 'info', sink: (line: string) => void = (l) => {
  if (process.env.NODE_ENV !== 'test') process.stdout.write(`${l}\n`);
}): Logger {
  const minRank = LEVEL_RANK[minLevel] ?? 30;
  const emit = (level: string, msg: string, fields: Record<string, unknown> = {}) => {
    if ((LEVEL_RANK[level] ?? 30) < minRank) return;
    const record = {
      level,
      time: new Date().toISOString(),
      requestId: getRequestId(),
      msg: redactValue(msg),
      ...(redactValue(fields) as Record<string, unknown>)
    };
    sink(JSON.stringify(record));
  };
  return {
    debug: (m, f) => emit('debug', m, f),
    info: (m, f) => emit('info', m, f),
    warn: (m, f) => emit('warn', m, f),
    error: (m, f) => emit('error', m, f)
  };
}
