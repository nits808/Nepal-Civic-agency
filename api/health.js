export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  res.status(200).json({
    status: 'ok',
    service: 'ncig-backend',
    engine: 'turso-libsql',
    wsEnabled: Boolean(process.env.WS_ENABLED === 'true'),
  });
}
