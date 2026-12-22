import React, { useState, useEffect, useRef, useCallback } from 'react';
import { NEPAL_FM_STATIONS } from './config/radioStations.js';
import { useLanguage } from './context/LanguageContext.jsx';
import { RADIO_LABELS_NE } from './i18n/dictionaries.js';
import { toDevanagariDigits } from './i18n/formatters.js';
import { ensurePureNepaliText } from './i18n/translator.js';

const STORAGE_KEY = 'ncig_radio_prefs_v1';
const CONNECT_TIMEOUT_MS = 8000;
const STALL_TIMEOUT_MS = 10000;
const MAX_RETRY_CYCLES = 2;
const BACKOFF_BASE_MS = 1500;
const STATUS_COOLDOWN_MS = 5 * 60 * 1000;

function readPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const stationExists = NEPAL_FM_STATIONS.some((s) => s.id === parsed?.stationId);
    const volume = typeof parsed?.volume === 'number' && !Number.isNaN(parsed.volume)
      ? Math.min(1, Math.max(0, parsed.volume))
      : 0.8;
    return {
      stationId: stationExists ? parsed.stationId : NEPAL_FM_STATIONS[0].id,
      volume,
      muted: Boolean(parsed?.muted),
    };
  } catch {
    return null;
  }
}

function writePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

function detachAudio(audio) {
  if (!audio) return;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

function classifyMediaErrorCode(audio) {
  const code = audio?.error?.code;
  if (code === 2) return 'network';
  if (code === 3) return 'decode';
  if (code === 4) return 'offline';
  return 'offline';
}

function getStationById(id) {
  return NEPAL_FM_STATIONS.find((s) => s.id === id) || NEPAL_FM_STATIONS[0];
}

function localizeStation(station, isNe) {
  if (!isNe) return station;
  return {
    ...station,
    name: RADIO_LABELS_NE.stations[station.id] || ensurePureNepaliText(station.name),
    freq: RADIO_LABELS_NE.freq[station.freq] || toDevanagariDigits(ensurePureNepaliText(station.freq)),
    region: RADIO_LABELS_NE.regions[station.region] || ensurePureNepaliText(station.region),
  };
}

function localizeStreamLabel(label, isNe) {
  if (!isNe || !label) return label;
  return RADIO_LABELS_NE.streams[label] || ensurePureNepaliText(label);
}

function localizeErrorKey(errKey, isNe) {
  if (!errKey) return isNe ? 'प्रसारण अफलाइन छ' : 'Stream offline';
  const map = isNe ? {
    network: 'नेटवर्क त्रुटि — प्रसारण सम्पर्कविहीन छ',
    decode: 'अडियो डिकोड त्रुटि',
    offline: 'प्रसारण अफलाइन वा असमर्थित ढाँचा',
    timeout: 'जडान समय समाप्त भयो',
    disconnected: 'प्रसारण विच्छेद भयो',
    blocked: 'प्लेब्याक रोकियो — प्ले थिच्नुहोस्',
  } : {
    network: 'Network error — stream unreachable',
    decode: 'Audio decode error',
    offline: 'Stream offline or unsupported format',
    timeout: 'Connection timed out',
    disconnected: 'Stream disconnected',
    blocked: 'Playback blocked — click Play',
  };
  return map[errKey] || (isNe ? ensurePureNepaliText(errKey) : errKey);
}

export default function FmRadioWidget() {
  const { isNe, formatNumber, t } = useLanguage();
  const initialPrefs = useRef(null);
  if (initialPrefs.current === null) {
    initialPrefs.current = readPrefs() || {
      stationId: NEPAL_FM_STATIONS[0].id,
      volume: 0.8,
      muted: false,
    };
  }

  const [isOpen, setIsOpen] = useState(false);
  const [stationId, setStationId] = useState(initialPrefs.current.stationId);
  const [status, setStatus] = useState('idle');
  const [activeStreamIdx, setActiveStreamIdx] = useState(0);
  const [errorKey, setErrorKey] = useState(null);
  const [volume, setVolume] = useState(initialPrefs.current.volume);
  const [muted, setMuted] = useState(initialPrefs.current.muted);
  const [showList, setShowList] = useState(false);
  const [stationStatuses, setStationStatuses] = useState({});

  const audioRef = useRef(null);
  const attemptRef = useRef(0);
  const connectTimerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const stallTimerRef = useRef(null);
  const wantPlayRef = useRef(false);
  const streamIdxRef = useRef(0);
  const retryCountRef = useRef(0);
  const activeStationRef = useRef(getStationById(initialPrefs.current.stationId));
  const stationStatusesRef = useRef({});
  const lastStatusFetchRef = useRef(0);

  const activeStation = getStationById(stationId);
  activeStationRef.current = activeStation;
  stationStatusesRef.current = stationStatuses;

  const displayStation = localizeStation(activeStation, isNe);

  const clearTimers = useCallback(() => {
    if (connectTimerRef.current) { clearTimeout(connectTimerRef.current); connectTimerRef.current = null; }
    if (retryTimerRef.current)   { clearTimeout(retryTimerRef.current);   retryTimerRef.current = null; }
    if (stallTimerRef.current)   { clearTimeout(stallTimerRef.current);   stallTimerRef.current = null; }
  }, []);

  const stopPlayback = useCallback((nextStatus = 'idle') => {
    wantPlayRef.current = false;
    attemptRef.current += 1;
    clearTimers();
    detachAudio(audioRef.current);
    setStatus(nextStatus);
    if (nextStatus !== 'error') setErrorKey(null);
  }, [clearTimers]);

  const startStreamRef = useRef(null);
  const handleFailureRef = useRef(null);

  const handleFailure = useCallback((messageKey, fromAttempt) => {
    if (fromAttempt !== attemptRef.current || !wantPlayRef.current) return;
    clearTimers();

    const station = activeStationRef.current;
    const nextIdx = streamIdxRef.current + 1;

    if (nextIdx < station.streams.length) {
      startStreamRef.current(station, nextIdx, { isRetry: true });
      return;
    }

    if (retryCountRef.current < MAX_RETRY_CYCLES) {
      const delay = BACKOFF_BASE_MS * (2 ** retryCountRef.current);
      retryCountRef.current += 1;
      setStatus('retrying');
      setErrorKey(null);
      detachAudio(audioRef.current);
      const scheduledAttempt = attemptRef.current;
      retryTimerRef.current = setTimeout(() => {
        if (scheduledAttempt !== attemptRef.current || !wantPlayRef.current) return;
        startStreamRef.current(station, 0, { isRetry: true });
      }, delay);
      return;
    }

    wantPlayRef.current = false;
    attemptRef.current += 1;
    detachAudio(audioRef.current);
    setStatus('error');
    setErrorKey(messageKey || 'offline');
  }, [clearTimers]);

  handleFailureRef.current = handleFailure;

  const startStream = useCallback((station, idx = 0, { isRetry = false } = {}) => {
    const audio = audioRef.current;
    if (!audio || !station?.streams?.length) return;

    const safeIdx = idx >= 0 && idx < station.streams.length ? idx : 0;
    const candidate = station.streams[safeIdx];

    wantPlayRef.current = true;
    activeStationRef.current = station;
    const myAttempt = ++attemptRef.current;
    streamIdxRef.current = safeIdx;
    if (!isRetry) retryCountRef.current = 0;

    clearTimers();
    setActiveStreamIdx(safeIdx);
    setErrorKey(null);
    setStatus(isRetry ? 'retrying' : 'connecting');

    audio.pause();
    audio.src = candidate.url;
    audio.load();

    connectTimerRef.current = setTimeout(() => {
      handleFailureRef.current('timeout', myAttempt);
    }, CONNECT_TIMEOUT_MS);

    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        if (myAttempt !== attemptRef.current || !wantPlayRef.current) return;
        if (err?.name === 'AbortError') return;
        if (err?.name === 'NotAllowedError') {
          wantPlayRef.current = false;
          attemptRef.current += 1;
          clearTimers();
          detachAudio(audio);
          setStatus('error');
          setErrorKey('blocked');
          return;
        }
        handleFailureRef.current('offline', myAttempt);
      });
    }
  }, [clearTimers]);

  startStreamRef.current = startStream;

  const getPreferredStreamIndex = useCallback((station) => {
    const info = stationStatusesRef.current[station.id];
    if (info?.ok && typeof info.activeUrlIndex === 'number' && station.streams[info.activeUrlIndex]) {
      return info.activeUrlIndex;
    }
    return 0;
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    audio.volume = volume;
    audio.muted = muted;

    const onPlaying = () => {
      if (!wantPlayRef.current) return;
      clearTimers();
      retryCountRef.current = 0;
      setStatus('playing');
      setErrorKey(null);
    };

    const onWaiting = () => {
      if (!wantPlayRef.current) return;
      setStatus((prev) => (prev === 'playing' ? 'connecting' : prev));
      if (!stallTimerRef.current && !connectTimerRef.current) {
        const myAttempt = attemptRef.current;
        stallTimerRef.current = setTimeout(() => {
          handleFailureRef.current('timeout', myAttempt);
        }, STALL_TIMEOUT_MS);
      }
    };

    const onStalled = () => {
      if (!wantPlayRef.current || stallTimerRef.current || connectTimerRef.current) return;
      const myAttempt = attemptRef.current;
      stallTimerRef.current = setTimeout(() => {
        handleFailureRef.current('timeout', myAttempt);
      }, STALL_TIMEOUT_MS);
    };

    const onEnded = () => {
      if (!wantPlayRef.current) return;
      handleFailureRef.current('disconnected', attemptRef.current);
    };

    const onError = () => {
      if (!wantPlayRef.current) return;
      handleFailureRef.current(classifyMediaErrorCode(audio), attemptRef.current);
    };

    const onRecovered = () => {
      if (!wantPlayRef.current || audio.paused || audio.readyState < 3) return;
      if (stallTimerRef.current) {
        clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      if (connectTimerRef.current) {
        clearTimeout(connectTimerRef.current);
        connectTimerRef.current = null;
      }
      retryCountRef.current = 0;
      setStatus((prev) => (prev === 'playing' ? prev : 'playing'));
      setErrorKey(null);
    };

    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('canplay', onRecovered);
    audio.addEventListener('canplaythrough', onRecovered);
    audio.addEventListener('timeupdate', onRecovered);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('stalled', onStalled);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      wantPlayRef.current = false;
      attemptRef.current += 1;
      clearTimers();
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('canplay', onRecovered);
      audio.removeEventListener('canplaythrough', onRecovered);
      audio.removeEventListener('timeupdate', onRecovered);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('stalled', onStalled);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      detachAudio(audio);
    };
  }, [clearTimers]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.volume = volume;
      audio.muted = muted;
    }
    writePrefs({ stationId, volume, muted });
  }, [stationId, volume, muted]);

  useEffect(() => {
    if (!isOpen) return;
    if (Date.now() - lastStatusFetchRef.current < STATUS_COOLDOWN_MS) return;

    const ctrl = new AbortController();
    lastStatusFetchRef.current = Date.now();

    fetch('/api/radio-status', { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.stations && typeof data.stations === 'object') {
          setStationStatuses(data.stations);
        }
      })
      .catch(() => {
        lastStatusFetchRef.current = 0;
      });

    return () => ctrl.abort();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setShowList(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const togglePlay = useCallback(() => {
    if (status === 'playing' || status === 'connecting' || status === 'retrying') {
      stopPlayback('idle');
    } else {
      startStream(activeStationRef.current, getPreferredStreamIndex(activeStationRef.current));
    }
  }, [status, stopPlayback, startStream, getPreferredStreamIndex]);

  const selectStation = useCallback((nextId, { autoStart = false } = {}) => {
    const next = getStationById(nextId);
    const shouldPlay = autoStart || wantPlayRef.current;
    setStationId(next.id);
    setActiveStreamIdx(0);
    setErrorKey(null);
    setShowList(false);

    if (shouldPlay) {
      startStream(next, getPreferredStreamIndex(next));
    } else if (status === 'error') {
      setStatus('idle');
    }
  }, [startStream, getPreferredStreamIndex, status]);

  const stepStation = useCallback((delta) => {
    const idx = NEPAL_FM_STATIONS.findIndex((s) => s.id === activeStationRef.current.id);
    const nextIdx = (idx + delta + NEPAL_FM_STATIONS.length) % NEPAL_FM_STATIONS.length;
    selectStation(NEPAL_FM_STATIONS[nextIdx].id);
  }, [selectStation]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: displayStation.name,
        artist: `${displayStation.freq} · ${displayStation.region}`,
        album: t('liveFmTitle'),
      });
      navigator.mediaSession.setActionHandler('play', () => startStream(activeStationRef.current, getPreferredStreamIndex(activeStationRef.current)));
      navigator.mediaSession.setActionHandler('pause', () => stopPlayback('idle'));
      navigator.mediaSession.setActionHandler('previoustrack', () => stepStation(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => stepStation(1));
    } catch {
      // Browser may reject unsupported media session handlers
    }
  }, [displayStation, t, startStream, stopPlayback, stepStation, getPreferredStreamIndex]);

  const isActive = status === 'playing' || status === 'connecting' || status === 'retrying';
  const isBusy = status === 'connecting' || status === 'retrying';
  const activeStream = activeStation.streams[activeStreamIdx] || activeStation.streams[0];
  const liveInfo = stationStatuses[activeStation.id];
  const displayBitrate = liveInfo?.bitrateKbps || activeStation.bitrateKbps;

  return (
    <div className={`fm-widget ${isOpen ? 'open' : 'closed'}`}>
      {!isOpen && (
        <button
          type="button"
          className="fm-bubble-btn"
          onClick={() => setIsOpen(true)}
          aria-label={isNe ? `प्रत्यक्ष नेपाल एफएम खोल्नुहोस् (${displayStation.name})` : `Open Live Nepal FM player (${displayStation.name})`}
          aria-expanded="false"
          title={`${displayStation.name} (${displayStation.freq})`}
        >
          <span className="fm-icon" aria-hidden="true">📻</span>
          {isActive && <span className="fm-live-ring" style={{ borderColor: activeStation.color }} />}
        </button>
      )}

      {isOpen && (
        <div className="fm-panel" role="region" aria-label={t('liveFmTitle')}>
          <div className="fm-header" style={{ borderBottom: `2px solid ${activeStation.color}` }}>
            <div className="fm-header-title">
              <span aria-hidden="true" style={{ fontSize: '1.15rem' }}>📻</span>
              <span>{t('liveFmTitle')}</span>
            </div>
            <div className="fm-header-actions">
              <button
                type="button"
                className={`fm-list-toggle ${showList ? 'active' : ''}`}
                onClick={() => setShowList((v) => !v)}
                aria-label={showList ? (isNe ? 'स्टेशन सूची लुकाउनुहोस्' : 'Hide station list') : (isNe ? 'स्टेशन सूची देखाउनुहोस्' : 'Show station list')}
                aria-expanded={showList}
                title={t('stations')}
              >
                {showList ? t('player') : `${t('stations')} (${formatNumber(NEPAL_FM_STATIONS.length)})`}
              </button>
              <button
                type="button"
                className="fm-close-btn"
                onClick={() => { setIsOpen(false); setShowList(false); }}
                aria-label={isNe ? 'रेडियो प्लेयर सानो पार्नुहोस्' : 'Minimize radio player'}
                title={isNe ? 'सानो पार्नुहोस्' : 'Minimize'}
              >
                ✕
              </button>
            </div>
          </div>

          {showList ? (
            <div className="fm-station-list" role="listbox" aria-label={t('stations')}>
              {NEPAL_FM_STATIONS.map((s) => {
                const ds = localizeStation(s, isNe);
                const selected = s.id === activeStation.id;
                const info = stationStatuses[s.id];
                const dotClass = info ? (info.ok ? 'online' : 'offline') : 'unknown';
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`fm-station-item ${selected ? 'selected' : ''}`}
                    style={selected ? { borderLeftColor: s.color } : undefined}
                    onClick={() => selectStation(s.id, { autoStart: true })}
                  >
                    <span
                      className={`fm-avail-dot ${dotClass}`}
                      title={info
                        ? (info.ok ? (isNe ? 'प्रसारण अनलाइन छ' : 'Stream online') : (isNe ? 'प्रसारण हाल अनुपलब्ध छ' : 'Stream currently unreachable'))
                        : (isNe ? 'स्थिति जाँच गरिएको छैन' : 'Status unchecked')}
                      aria-hidden="true"
                    />
                    <span className="fm-station-item-main">
                      <span className="fm-station-item-name">{ds.name}</span>
                      <span className="fm-station-item-sub">{ds.freq} · {ds.region}</span>
                    </span>
                    {selected && status === 'playing' && (
                      <span className="fm-playing-pill" style={{ color: s.color }}>{t('liveBadge')}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="fm-body">
              <div className="fm-station-info">
                <div className="fm-freq" style={{ color: activeStation.color }}>{displayStation.freq}</div>
                <div className="fm-name">{displayStation.name}</div>
                <div className="fm-meta">
                  {displayStation.region}
                  {displayBitrate ? ` · ${formatNumber(displayBitrate)} ${isNe ? 'केबीपीएस' : 'kbps'}` : ''}
                  {status === 'playing' && activeStream?.label ? ` · ${localizeStreamLabel(activeStream.label, isNe)}` : ''}
                </div>

                <div aria-live="polite">
                  {status === 'error' ? (
                    <div className="fm-status error">{localizeErrorKey(errorKey, isNe)}</div>
                  ) : isBusy ? (
                    <div className="fm-status loading">
                      {status === 'retrying' ? t('reconnecting') : t('connecting')}
                    </div>
                  ) : status === 'playing' ? (
                    <div className="fm-status playing" style={{ color: activeStation.color }}>
                      <span className="live-dot" style={{ background: activeStation.color }} />
                      {t('liveAir')}
                    </div>
                  ) : (
                    <div className="fm-status paused">{t('paused')}</div>
                  )}
                </div>

                {status === 'error' && (
                  <div className="fm-error-actions">
                    <button
                      type="button"
                      className="fm-retry-btn"
                      onClick={() => startStream(activeStation, getPreferredStreamIndex(activeStation))}
                    >
                      {t('retry')}
                    </button>
                    {activeStation.officialUrl && (
                      <a
                        className="fm-official-link"
                        href={activeStation.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {t('officialLivePage')}
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div className="fm-controls">
                <button
                  type="button"
                  className="fm-ctrl-btn"
                  onClick={() => stepStation(-1)}
                  aria-label={isNe ? 'अघिल्लो स्टेशन' : 'Previous station'}
                  title={isNe ? 'अघिल्लो स्टेशन' : 'Previous station'}
                >
                  ⏮
                </button>
                <button
                  type="button"
                  className={`fm-play-btn ${isActive ? 'playing' : ''}`}
                  onClick={togglePlay}
                  aria-label={isActive ? (isNe ? 'रेडियो रोक्नुहोस्' : 'Pause radio') : (isNe ? 'रेडियो बजाउनुहोस्' : 'Play radio')}
                  aria-pressed={isActive}
                  style={isActive ? { background: activeStation.color, color: '#fff' } : undefined}
                >
                  {isBusy ? '⏳' : status === 'playing' ? '⏸' : '▶'}
                </button>
                <button
                  type="button"
                  className="fm-ctrl-btn"
                  onClick={() => stepStation(1)}
                  aria-label={isNe ? 'अर्को स्टेशन' : 'Next station'}
                  title={isNe ? 'अर्को स्टेशन' : 'Next station'}
                >
                  ⏭
                </button>
              </div>

              <div className="fm-volume">
                <button
                  type="button"
                  className="fm-mute-btn"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted || volume === 0 ? (isNe ? 'आवाज खोल्नुहोस्' : 'Unmute audio') : (isNe ? 'मौन गर्नुहोस्' : 'Mute audio')}
                  aria-pressed={muted}
                  title={muted ? (isNe ? 'आवाज खोल्नुहोस्' : 'Unmute') : (isNe ? 'मौन गर्नुहोस्' : 'Mute')}
                >
                  {muted || volume === 0 ? '🔇' : volume < 0.5 ? '🔉' : '🔊'}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={muted ? 0 : volume}
                  aria-label={isNe ? 'आवाज स्तर' : 'Volume'}
                  onChange={(e) => {
                    const next = parseFloat(e.target.value);
                    setVolume(next);
                    if (next > 0 && muted) setMuted(false);
                  }}
                />
              </div>

              {activeStation.officialUrl && status !== 'error' && (
                <div className="fm-footer-link">
                  <a href={activeStation.officialUrl} target="_blank" rel="noopener noreferrer">
                    {t('officialSite')}
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <audio ref={audioRef} preload="none" />
    </div>
  );
}
