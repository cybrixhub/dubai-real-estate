import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { hashPassword } from './auth.js'

const FILE = process.env.AURELLE_DATA ? path.join(process.env.AURELLE_DATA, '.env') : path.join(process.cwd(), 'admin', '.env')
const KEYS = ['ADMIN_EMAIL', 'ADMIN_PASSWORD_HASH', 'SESSION_SECRET']

/** Local only: reads admin/.env (online, Vercel provides these). */
export async function loadEnv() {
  const text = await fs.readFile(FILE, 'utf8').catch(() => '')
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim())
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2]
  }
}

/** Saves the account (the password itself is never stored, only a salted scrypt hash). */
export async function createAccount(email, password) {
  const v = { ADMIN_EMAIL: email.trim(), ADMIN_PASSWORD_HASH: await hashPassword(password), SESSION_SECRET: crypto.randomBytes(48).toString('base64url') }
  await fs.writeFile(FILE, `# Private. Never commit or share this file.\n${KEYS.map((k) => `${k}=${v[k]}`).join('\n')}\n`, { mode: 0o600 })
  Object.assign(process.env, v)
}
