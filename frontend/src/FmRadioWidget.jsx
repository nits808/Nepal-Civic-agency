import React, { useState, useEffect, useRef, useCallback } from 'react';
import { NEPAL_FM_STATIONS } from './config/radioStations.js';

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

function classifyMediaError(audio) {
  const code = audio?.error?.code;
  if (code === 2) return 'Network error — stream unreachable';
  if (code === 3) return 'Audio decode error';
  if (code === 4) return 'Stream offline or unsupported format';
  return 'Stream offline';
}

function getStationById(id) {
  return NEPAL_FM_STATIONS.find((s) => s.id === id) || NEPAL_FM_STATIONS[0];
}

export default function FmRadioWidget() {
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
  const [status, setStatus] = useState('idle'); // idle | connecting | playing | retrying | error
  const [activeStreamIdx, setActiveStreamIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState(null);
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
    if (nextStatus !== 'error') setErrorMsg(null);
  }, [clearTimers]);

  const startStreamRef = useRef(null);
  const handleFailureRef = useRef(null);

  const handleFailure = useCallback((message, fromAttempt) => {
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
      setErrorMsg(null);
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
    setErrorMsg(message || 'Stream offline');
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
    setErrorMsg(null);
    setStatus(isRetry ? 'retrying' : 'connecting');

    audio.pause();
    audio.src = candidate.url;
    audio.load();

    connectTimerRef.current = setTimeout(() => {
      handleFailureRef.current('Connection timed out', myAttempt);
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
          setErrorMsg('Playback blocked — click Play');
          return;
        }
        handleFailureRef.current('Stream offline', myAttempt);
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

  // Attach native <audio> listeners once (reads refs to avoid stale closures)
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
      setErrorMsg(null);
    };

    const onWaiting = () => {
      if (!wantPlayRef.current) return;
      setStatus((prev) => (prev === 'playing' ? 'connecting' : prev));
      if (!stallTimerRef.current && !connectTimerRef.current) {
        const myAttempt = attemptRef.current;
        stallTimerRef.current = setTimeout(() => {
          handleFailureRef.current('Connection timed out', myAttempt);
        }, STALL_TIMEOUT_MS);
      }
    };

    const onStalled = () => {
      if (!wantPlayRef.current || stallTimerRef.current || connectTimerRef.current) return;
      const myAttempt = attemptRef.current;
      stallTimerRef.current = setTimeout(() => {
        handleFailureRef.current('Connection timed out', myAttempt);
      }, STALL_TIMEOUT_MS);
    };

    const onEnded = () => {
      if (!wantPlayRef.current) return;
      handleFailureRef.current('Stream disconnected', attemptRef.current);
    };

    const onError = () => {
      if (!wantPlayRef.current) return;
      handleFailureRef.current(classifyMediaError(audio), attemptRef.current);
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
      setErrorMsg(null);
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

  // Sync volume & mute to audio element and persist prefs
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.volume = volume;
      audio.muted = muted;
    }
    writePrefs({ stationId, volume, muted });
  }, [stationId, volume, muted]);

  // Fetch cached server-side live status only when panel opens (5 min cooldown)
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
        // Silently ignore when endpoint is unavailable; player falls back directly
        lastStatusFetchRef.current = 0;
      });

    return () => ctrl.abort();
  }, [isOpen]);

  // Close panel on Escape while open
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
    setErrorMsg(null);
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

  // Lock-screen / media-key controls (progressive enhancement)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: activeStation.name,
        artist: `${activeStation.freq} · ${activeStation.region}`,
        album: 'Live Nepal FM',
      });
      navigator.mediaSession.setActionHandler('play', () => startStream(activeStationRef.current, getPreferredStreamIndex(activeStationRef.current)));
      navigator.mediaSession.setActionHandler('pause', () => stopPlayback('idle'));
      navigator.mediaSession.setActionHandler('previoustrack', () => stepStation(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => stepStation(1));
    } catch {
      // Browser may reject unsupported media session handlers
    }
  }, [activeStation, startStream, stopPlayback, stepStation, getPreferredStreamIndex]);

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
          aria-label={`Open Live Nepal FM player (${activeStation.name})`}
          aria-expanded="false"
          title={`${activeStation.name} (${activeStation.freq})`}
        >
          <span className="fm-icon" aria-hidden="true">📻</span>
          {isActive && <span className="fm-live-ring" style={{ borderColor: activeStation.color }} />}
        </button>
      )}

      {isOpen && (
        <div className="fm-panel" role="region" aria-label="Live Nepal FM Radio Player">
          <div className="fm-header" style={{ borderBottom: `2px solid ${activeStation.color}` }}>
            <div className="fm-header-title">
              <span aria-hidden="true" style={{ fontSize: '1.15rem' }}>📻</span>
              <span>Live Nepal FM</span>
            </div>
            <div className="fm-header-actions">
              <button
                type="button"
                className={`fm-list-toggle ${showList ? 'active' : ''}`}
                onClick={() => setShowList((v) => !v)}
                aria-label={showList ? 'Hide station list' : 'Show station list'}
                aria-expanded={showList}
                title="Stations"
              >
                {showList ? 'Player' : `Stations (${NEPAL_FM_STATIONS.length})`}
              </button>
              <button
                type="button"
                className="fm-close-btn"
                onClick={() => { setIsOpen(false); setShowList(false); }}
                aria-label="Minimize radio player"
                title="Minimize"
              >
                ✕
              </button>
            </div>
          </div>

          {showList ? (
            <div className="fm-station-list" role="listbox" aria-label="FM stations">
              {NEPAL_FM_STATIONS.map((s) => {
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
                      title={info ? (info.ok ? 'Stream online' : 'Stream currently unreachable') : 'Status unchecked'}
                      aria-hidden="true"
                    />
                    <span className="fm-station-item-main">
                      <span className="fm-station-item-name">{s.name}</span>
                      <span className="fm-station-item-sub">{s.freq} · {s.region}</span>
                    </span>
                    {selected && status === 'playing' && (
                      <span className="fm-playing-pill" style={{ color: s.color }}>Live</span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="fm-body">
              <div className="fm-station-info">
                <div className="fm-freq" style={{ color: activeStation.color }}>{activeStation.freq}</div>
                <div className="fm-name">{activeStation.name}</div>
                <div className="fm-meta">
                  {activeStation.region}
                  {displayBitrate ? ` · ${displayBitrate} kbps` : ''}
                  {status === 'playing' && activeStream?.label ? ` · ${activeStream.label}` : ''}
                </div>

                <div aria-live="polite">
                  {status === 'error' ? (
                    <div className="fm-status error">{errorMsg || 'Stream offline'}</div>
                  ) : isBusy ? (
                    <div className="fm-status loading">
                      {status === 'retrying' ? 'Reconnecting…' : 'Connecting…'}
                    </div>
                  ) : status === 'playing' ? (
                    <div className="fm-status playing" style={{ color: activeStation.color }}>
                      <span className="live-dot" style={{ background: activeStation.color }} />
                      Live Air
                    </div>
                  ) : (
                    <div className="fm-status paused">Paused</div>
                  )}
                </div>

                {status === 'error' && (
                  <div className="fm-error-actions">
                    <button
                      type="button"
                      className="fm-retry-btn"
                      onClick={() => startStream(activeStation, getPreferredStreamIndex(activeStation))}
                    >
                      Retry
                    </button>
                    {activeStation.officialUrl && (
                      <a
                        className="fm-official-link"
                        href={activeStation.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Official live page ↗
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
                  aria-label="Previous station"
                  title="Previous station"
                >
                  ⏮
                </button>
                <button
                  type="button"
                  className={`fm-play-btn ${isActive ? 'playing' : ''}`}
                  onClick={togglePlay}
                  aria-label={isActive ? 'Pause radio' : 'Play radio'}
                  aria-pressed={isActive}
                  style={isActive ? { background: activeStation.color, color: '#fff' } : undefined}
                >
                  {isBusy ? '⏳' : status === 'playing' ? '⏸' : '▶'}
                </button>
                <button
                  type="button"
                  className="fm-ctrl-btn"
                  onClick={() => stepStation(1)}
                  aria-label="Next station"
                  title="Next station"
                >
                  ⏭
                </button>
              </div>

              <div className="fm-volume">
                <button
                  type="button"
                  className="fm-mute-btn"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted || volume === 0 ? 'Unmute audio' : 'Mute audio'}
                  aria-pressed={muted}
                  title={muted ? 'Unmute' : 'Mute'}
                >
                  {muted || volume === 0 ? '🔇' : volume < 0.5 ? '🔉' : '🔊'}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={muted ? 0 : volume}
                  aria-label="Volume"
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
                    Official site ↗
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Hidden Native Audio Element — never populated until user presses Play */}
      <audio ref={audioRef} preload="none" />
    </div>
  );
}
