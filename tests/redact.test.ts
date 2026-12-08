import { expect, test } from './testing.ts'
import { isSafeValue, redactEnv } from '../hooks/redact.ts'

const SAMPLE = [
  '# Database',
  'DB_HOST=db.internal.example.com',
  'DB_PORT=5432',
  'DB_PASSWORD=hunter2',
  'export DEBUG=true',
  'FEATURE_X="false"',
  "RETRIES='3'",
  'TIMEOUT_MS=30000 # thirty seconds',
  'EMPTY=',
  'NULLISH=null',
  'PIN_CODE=1234',
  'ACCOUNT_NUMBER=123456789012',
  'BIG=12345678901234',
  'RATIO=0.75',
  'HEX=0xdeadbeef',
  'URL=${BASE}/path',
  'PRIVATE_KEY="-----BEGIN KEY-----',
  'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC',
  '-----END KEY-----"',
  'AFTER=yes',
  '# LOG_LEVEL=2',
  '# old token was abc123',
  'garbage line sk-live-abcdef',
  '',
].join('\r\n')

test('redactEnv keeps non-string values and line count, redacts the rest', () => {
  const out = redactEnv(SAMPLE).split('\n')
  expect(out).toEqual([
    '# [redacted comment]',
    'DB_HOST=[redacted]',
    'DB_PORT=5432',
    'DB_PASSWORD=[redacted]',
    'export DEBUG=true',
    'FEATURE_X="false"',
    "RETRIES='3'",
    'TIMEOUT_MS=30000',
    'EMPTY=',
    'NULLISH=null',
    'PIN_CODE=[redacted]',
    'ACCOUNT_NUMBER=[redacted]',
    'BIG=[redacted]',
    'RATIO=0.75',
    'HEX=[redacted]',
    'URL=[redacted]',
    'PRIVATE_KEY=[redacted]',
    '[redacted multiline value]',
    '[redacted multiline value]',
    'AFTER=yes',
    '# LOG_LEVEL=2',
    '# [redacted comment]',
    '[redacted line]',
    '',
  ])
  for (const secret of ['hunter2', 'MIIE', 'abc123', 'sk-live', 'db.internal', 'deadbeef']) expect(out.join('\n')).not.toContain(secret)
})

test('redactEnv: an unclosed quote redacts every following line', () => {
  expect(redactEnv('A="open\nB=1\nC=true')).toBe('A=[redacted]\n[redacted multiline value]\n[redacted multiline value]')
})

test('redactEnv: escaped quote inside a double-quoted value does not close it', () => {
  expect(redactEnv('A="x\\"\nB=1"\nC=2')).toBe('A=[redacted]\n[redacted multiline value]\nC=2')
})

test('isSafeValue: numbers under secret-like keys are redacted', () => {
  expect(isSafeValue('PORT', '8080')).toBe(true)
  expect(isSafeValue('API_KEY', '8080')).toBe(false)
  expect(isSafeValue('OTP_SEED', '123456')).toBe(false)
  expect(isSafeValue('API_KEY_ENABLED', 'true')).toBe(true)
  expect(isSafeValue('NAME', 'True')).toBe(true)
  expect(isSafeValue('NAME', 'alice')).toBe(false)
})
