// npm run admin:account — sets the studio's email and password (writes admin/.env)
import readline from 'node:readline/promises'
import { createAccount } from '../server/account.js'

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const email = (await rl.question('Email: ')).trim()
const password = await rl.question('Password (at least 10 characters): ')
rl.close()
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error('That email is not valid.')
if (password.length < 10) throw new Error('The password needs at least 10 characters.')
await createAccount(email, password)
console.log('\nSaved in admin/.env. Restart the dev server. For the online website, copy its three lines into Vercel → Environment Variables.')
