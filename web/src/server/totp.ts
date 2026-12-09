import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Codes from an authenticator app (RFC 6238, the 30-second six-digit codes every such app makes: Google
 * Authenticator, Microsoft Authenticator, 1Password, Apple's Passwords), for the admin's two-factor sign-in (question
 * 173). The app and the site share a secret, shown once as a QR code; each then makes the same code from the secret and
 * the time.
 */

const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** A new secret: 20 random bytes, as the apps expect, in base 32. */
export function newTotpSecret(): string {
  return base32(randomBytes(20));
}

export function base32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function fromBase32(text: string): Buffer {
  const clean = text.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error("Not base 32.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** The code for one 30-second step. */
function codeAt(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", secret).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const number = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(number).padStart(DIGITS, "0");
}

/** The code an app shows at `now`. */
export function totpCode(secret: string, now: Date): string {
  return codeAt(fromBase32(secret), Math.floor(now.getTime() / 1000 / STEP_SECONDS));
}

/**
 * The step a typed code belongs to, or null when it is not right: the current step, or the one before or after (a
 * phone's clock a little off, a code typed as it changed). The caller refuses a step already used, so that a code
 * seen over someone's shoulder cannot be used again.
 */
export function totpStepOf(secret: string, typed: string, now: Date): number | null {
  const code = typed.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return null;
  const key = fromBase32(secret);
  const step = Math.floor(now.getTime() / 1000 / STEP_SECONDS);
  for (const candidate of [step, step - 1, step + 1]) {
    if (timingSafeEqual(Buffer.from(codeAt(key, candidate)), Buffer.from(code))) return candidate;
  }
  return null;
}

/** The address an authenticator app reads from the QR code. */
export function otpauthUrl(secret: string, account: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}
