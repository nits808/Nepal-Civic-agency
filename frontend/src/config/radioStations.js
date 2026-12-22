// ═══════════════════════════════════════════════════════════════
// Nepal FM Radio Stations — Single Source of Truth
// Pure ESM (shared by frontend widget, health CLI, and /api/radio-status)
// ═══════════════════════════════════════════════════════════════

export const NEPAL_FM_STATIONS = [
  // National & International
  {
    id: 'ujyaalo',
    name: 'Ujyaalo 90 Network',
    freq: '90.0 MHz',
    region: 'National',
    color: '#1a6aff',
    officialUrl: 'https://www.ujyaaloonline.com/',
    bitrateKbps: 112,
    streams: [
      { url: 'https://stream.zeno.fm/h527zwd11uquv', label: 'Zeno Primary', format: 'mp3' },
      { url: 'https://stream.zeno.fm/wtuvp08xq1duv', label: 'Zeno Backup',  format: 'mp3' },
    ],
  },
  {
    id: 'kantipur',
    name: 'Radio Kantipur',
    freq: '96.1 MHz',
    region: 'National',
    color: '#DC143C',
    officialUrl: 'https://radiokantipur.com/',
    bitrateKbps: 128,
    streams: [
      { url: 'https://radio-broadcast.ekantipur.com/stream', label: 'Official HTTPS', format: 'mp3' },
    ],
  },
  {
    id: 'bbc_nepali',
    name: 'BBC Nepali',
    freq: '103.0 MHz',
    region: 'International',
    color: '#bb1919',
    officialUrl: 'https://www.bbc.com/nepali',
    bitrateKbps: 56,
    streams: [
      { url: 'https://stream.live.vc.bbcmedia.co.uk/bbc_nepali_radio', label: 'BBC Live', format: 'mp3' },
    ],
  },
  {
    id: 'hits',
    name: 'Hits FM',
    freq: '91.2 MHz',
    region: 'Kathmandu',
    color: '#ec4899',
    officialUrl: 'https://www.hitsfm.com.np/',
    bitrateKbps: 64,
    streams: [
      { url: 'https://usa15.fastcast4u.com/proxy/hitsfm912?mp=/1', label: 'Fastcast4u', format: 'mp3' },
    ],
  },
  {
    id: 'cin_khabar',
    name: 'CIN Khabar News',
    freq: 'Network',
    region: 'National',
    color: '#10b981',
    officialUrl: 'https://www.cinkhabar.com/',
    bitrateKbps: 128,
    streams: [
      { url: 'https://streaming.softnep.net:10996/;stream.nsv&type=mp3', label: 'SoftNEP Primary', format: 'mp3' },
      { url: 'https://streaming.softnep.net:10996/stream',               label: 'SoftNEP Alt',     format: 'mp3' },
    ],
  },
  // Regional FMs
  {
    id: 'birgunj',
    name: 'Radio Birgunj',
    freq: '99.0 MHz',
    region: 'Madhesh',
    color: '#ef4444',
    officialUrl: 'https://www.radiobirgunj.com/live',
    bitrateKbps: 128,
    streams: [
      { url: 'https://streaming.softnep.net:10991/;stream.nsv&type=mp3', label: 'SoftNEP Official', format: 'mp3' },
      { url: 'https://streaming.softnep.net:10991/stream',               label: 'SoftNEP Alt',      format: 'mp3' },
    ],
  },
  {
    id: 'kalika',
    name: 'Kalika FM',
    freq: '95.2 MHz',
    region: 'Bagmati',
    color: '#f59e0b',
    officialUrl: 'https://www.kalikanews.com/',
    bitrateKbps: 128,
    streams: [
      { url: 'https://streaming.softnep.net:10828/stream',               label: 'SoftNEP HTTPS', format: 'mp3' },
      { url: 'https://streaming.softnep.net:10828/;stream.nsv&type=mp3', label: 'SoftNEP Alt',   format: 'mp3' },
    ],
  },
];
