export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(404).json({
    ok: false,
    error: 'API endpoint not found',
    path: req.url || '',
  });
}
