# Aurelle Studio (admin panel)

Everything the panel needs is in this folder. Visitors never download any of it: it has its own build.

| | |
|---|---|
| On your computer | `npm run dev`, then open <http://localhost:5173/admin/> |
| Online | `https://your-domain/admin/` |

## Account

One account, kept in `admin/.env` as an email and a salted password hash. The file is private: it is ignored by git.
To change it: `npm run admin:account`.

## Online (Vercel)

The online website cannot write files, so it needs two things once:

1. **Storage**: Vercel → your project → Storage → Create → Blob with **Public** access, connect it to the
   project and select "Add a read-write token env var to this connection" (`BLOB_READ_WRITE_TOKEN`).
2. **Account**: Vercel → Settings → Environment Variables → add the three lines from `admin/.env`:
   `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`.

Then redeploy. What you save on your computer (`admin/data`) and what you save online are separate.

## Folders

- `src/` the panel (pages, sign-in, design)
- `src/reader/` reads floor plans: walls, doors, windows, printed names and sizes
- `server/` sign-in, checks and storage (`api/index.js` only points here)
- `data/` what was saved on this computer (ignored by git)
