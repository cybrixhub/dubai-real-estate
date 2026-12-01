// Vercel entry point. The code lives with the rest of the admin panel.
export { default } from '../admin/server/handler.js'
export const config = { api: { bodyParser: false } }
