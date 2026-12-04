// Router JSON untuk sinkronisasi state klinik.
//
// GET  /api/state  -> { version, state }
// PUT  /api/state  <- { state }  -> { version }
//
// CORS dibuka agar halaman yang dibuka dari perangkat lain di jaringan lokal
// (mis. layar antrean) tetap bisa memanggil API ini. Jangan dibuka ke internet
// tanpa autentikasi; saat deploy, pindahkan endpoint ini ke Cloudflare Pages
// Functions dengan sesi staf dan D1.
import express from 'express';

export function createApiRouter({ store }) {
  if (!store) throw new Error('createApiRouter: store wajib diisi');

  const router = express.Router();

  router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  router.use(express.json({ limit: '4mb' }));

  router.get('/state', async (_req, res, next) => {
    try {
      res.json(await store.get());
    } catch (error) {
      next(error);
    }
  });

  router.put('/state', async (req, res, next) => {
    try {
      const data = await store.put(req.body?.state);
      res.json({ version: data.version });
    } catch (error) {
      if (error instanceof TypeError) {
        res.status(400).json({ error: { code: 'invalid_state', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.use((_req, res) => {
    res.setHeader('Allow', 'GET, PUT, OPTIONS');
    res.status(405).json({ error: { code: 'method_not_allowed' } });
  });

  return router;
}
