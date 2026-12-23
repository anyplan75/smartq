/**
 * SmartQ 허브 자체 로그인 — 이름·전화번호·비밀번호.
 * 계정 해시는 data/secrets 에만 두고, 스마트인터컴에는 연결하지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

interface AccountRow {
  name: string;
  phone: string;
  salt: string;
  hash: string;
}

const sessions = new Map<string, { name: string; phone: string; exp: number }>();

export function digitsPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length === 10 || digits.length === 11 ? digits : '';
}

function accountsFile(dataDir: string): string {
  const dir = path.join(dataDir, 'secrets');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, 'login-accounts.json');
}

function loadAccounts(dataDir: string): AccountRow[] {
  const file = accountsFile(dataDir);
  if (!fs.existsSync(file)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { accounts?: AccountRow[] };
    return Array.isArray(raw.accounts) ? raw.accounts.filter((a) => a?.phone && a?.hash && a?.salt) : [];
  } catch {
    return [];
  }
}

function saveAccounts(dataDir: string, accounts: AccountRow[]): void {
  const file = accountsFile(dataDir);
  fs.writeFileSync(file, JSON.stringify({ accounts }, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function hashPassword(password: string, saltHex: string): string {
  return scryptSync(password, Buffer.from(saltHex, 'hex'), 32).toString('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    if (ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

function mintSession(name: string, phone: string): { token: string; exp: number } {
  const token = randomBytes(24).toString('hex');
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 12;
  sessions.set(token, { name, phone, exp });
  return { token, exp };
}

export function loginOrRegister(
  dataDir: string,
  input: { name?: string; phone?: string; password?: string },
):
  | { ok: true; token: string; exp: number; name: string; phone: string; created: boolean }
  | { ok: false; status: number; message: string } {
  const name = String(input.name || '').trim();
  const phone = digitsPhone(String(input.phone || ''));
  const password = String(input.password || '').trim();
  if (!name) return { ok: false, status: 400, message: '이름을 입력하세요' };
  if (!phone) return { ok: false, status: 400, message: '전화번호는 숫자 10~11자리여야 합니다' };
  if (password.length < 4) return { ok: false, status: 400, message: '비밀번호는 4자 이상이어야 합니다' };

  const accounts = loadAccounts(dataDir);
  const prev = accounts.find((a) => a.phone === phone);
  if (!prev) {
    const salt = randomBytes(16).toString('hex');
    accounts.push({ name, phone, salt, hash: hashPassword(password, salt) });
    saveAccounts(dataDir, accounts);
    const minted = mintSession(name, phone);
    return { ok: true, ...minted, name, phone, created: true };
  }
  if (prev.name !== name || !safeEqualHex(hashPassword(password, prev.salt), prev.hash)) {
    return { ok: false, status: 401, message: '이름·전화번호·비밀번호를 확인하세요' };
  }
  const minted = mintSession(name, phone);
  return { ok: true, ...minted, name, phone, created: false };
}
