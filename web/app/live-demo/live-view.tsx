'use client';

import EmailSettings from '../../components/email-settings';
import { useEffect, useState } from 'react';
import ProductHeader from '../../components/product-header';
import OceanWaves from '../../components/ocean-waves';
import DesignAsset from '../../components/design-asset';
import type { DataSource, Measurement } from '../../lib/api';
import { completedDrains, expandDrainCycles } from '../../lib/chart-data';
import { useLiveRecording } from './use-live-recording';
import { DrainForecastChart, HistoryChart, RawDistanceChart, WaterLevelChart } from './charts';
import styles from './page.module.css';


const statusLabels = { learning: 'Empty baseline needed', unknown: 'Status unavailable', in_progress: 'Draining', normal: 'Normal', slow_drain: 'Slow drain', running_too_long: 'Running too long' };
const date = (value: string) => new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const readingTime = (value: string) => new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const READING_STALL_MS = 8000;
const EARLIER_READING_AGE_MS = 12000;

type ReadingProgress = {
  latestTimestamp: number | null;
  lastArrival: number;
  hasNewReading: boolean;
  confirmed: boolean;
};

function ReadingUpdates({ fast, enabled, expired, status, recent, depth, distance, unavailable, onToggle }: {
  fast: boolean; enabled: boolean; expired: boolean; status: string; recent?: Measurement;
  depth: number | null; distance: number | null; unavailable: boolean; onToggle: (enabled: boolean) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const sampleTime = recent ? Date.parse(recent.timestamp) : null;
  useEffect(() => {
    const update = () => { if (!document.hidden) setNow(Date.now()); };
    const resume = () => {
      if (document.hidden) return;
      const resumedAt = Date.now();
      setNow(resumedAt);
      setProgress(previous => previous && { ...previous, lastArrival: resumedAt, hasNewReading: false });
    };
    update();
    const timer = setInterval(update, 500);
    document.addEventListener('visibilitychange', resume);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', resume); };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) { setProgress(null); return; }
    const arrivedAt = Date.now();
    setProgress(previous => {
      if (!previous) return { latestTimestamp: sampleTime, lastArrival: arrivedAt, hasNewReading: false, confirmed: fast };
      const advanced = sampleTime !== null && (previous.latestTimestamp === null || sampleTime > previous.latestTimestamp);
      const justConfirmed = fast && !previous.confirmed;
      if (!advanced && !justConfirmed) return previous;
      return {
        latestTimestamp: advanced ? sampleTime : previous.latestTimestamp,
        lastArrival: arrivedAt,
        hasNewReading: previous.hasNewReading || advanced,
        confirmed: previous.confirmed || fast,
      };
    });
  }, [enabled, fast, sampleTime]);

  function toggle(next: boolean) {
    const changedAt = Date.now();
    setNow(changedAt);
    setProgress(next ? { latestTimestamp: sampleTime, lastArrival: changedAt, hasNewReading: false, confirmed: false } : null);
    onToggle(next);
  }

  const ageMs = sampleTime === null ? null : Math.max(0, now - sampleTime);
  const ageSeconds = ageMs === null ? null : Math.floor(ageMs / 1000);
  const age = ageSeconds === null ? '' : ageSeconds === 0 ? 'less than 1 second ago'
    : ageSeconds === 1 ? '1 second ago' : ageSeconds >= 60 ? 'over a minute ago' : `${ageSeconds} seconds ago`;
  let message = 'Monitoring updates arrive in groups. When the sink is idle, a change can take around 20 seconds to appear.';
  if (unavailable) message = 'Connection interrupted. Showing the last available readings.';
  else if (expired) message = 'Live updates ended. Normal monitoring has resumed.';
  else if (enabled) {
    if (!progress?.confirmed) message = status;
    else if (now - progress.lastArrival >= READING_STALL_MS) message = 'Readings are delayed. Check that the unit has power and Wi-Fi.';
    else if (!progress.hasNewReading || ageMs === null) message = 'Connected. Waiting for a new reading.';
    else if (ageMs > EARLIER_READING_AGE_MS) message = 'Receiving earlier readings. Waiting for a current reading.';
    else if (recent?.sensor.status !== 'ok') message = 'The unit is responding. Check that nothing is blocking the sensor.';
    else if (!fast) message = 'Readings are arriving. Faster updates are reconnecting.';
    else message = 'Live readings are arriving.';
  }

  return <section className={styles.card} aria-label="Reading updates">
    <label><input type="checkbox" role="switch" aria-label="Live updates" checked={enabled} onChange={event => toggle(event.target.checked)}/> Live updates</label>
    <p role="status">{message}</p>
    {recent && <p className={styles.caption}>
      Last reading at <time dateTime={recent.timestamp}>{readingTime(recent.timestamp)}</time>
      {age && ` · ${age}`}
      {depth !== null && ` · Water level ${Math.round(depth)} mm`}
      {depth === null && distance !== null && ` · Sensor distance ${Math.round(distance)} mm`}
    </p>}
    <p className={styles.caption}>Live updates start automatically for an active recording and run for up to five minutes. You can turn them back on here.</p>
  </section>;
}

export default function LiveView({ initialFixture = '', initialRecord = '', initialSource = 'sensor' }: { initialFixture?: string; initialRecord?: string; initialSource?: DataSource }) {
  const data = useLiveRecording(initialFixture, initialRecord, initialSource);
  const [range, setRange] = useState(30);
  const [query, setQuery] = useState('');
  const [preferDistance, setPreferDistance] = useState(false);
  const view = data.view;
  const fixtureName = data.fixtures.find(f => f.id === data.fixture)?.name || 'Live view';
  const recent = view?.record.measurements.at(-1);
  const calibrating = view?.record.record_type === 'calibration';
  const emptyReference = view?.record.calibration?.empty_distance_mm;
  const levels = view?.computed.water_levels ?? [];
  const rawReadings = view?.record.measurements ?? [];
  const lastValidDistance = rawReadings.findLast(r => r.sensor.status === 'ok' && r.sensor.distance_mm !== null);
  const firstAt = view?.computed.first_measurement_at ?? rawReadings[0]?.timestamp;
  const lastDistanceElapsed = lastValidDistance && firstAt
    ? (Date.parse(lastValidDistance.timestamp) - Date.parse(firstAt)) / 1000 : null;
  const matchedLevel = levels.find(point => point.elapsed_seconds === lastDistanceElapsed);
  const outsideReference = !calibrating && emptyReference != null && matchedLevel?.depth_mm === null;
  const canChooseChart = !calibrating && matchedLevel?.depth_mm != null;
  const showLevels = canChooseChart && !preferDistance;
  const distanceTitle = calibrating ? 'Measured distance to the empty sink'
    : emptyReference == null ? undefined : 'Measured sensor distance';
  const hasChart = showLevels || Boolean(lastValidDistance);
  const distance = recent?.sensor.status === 'ok' ? recent.sensor.distance_mm : null;
  const depth = distance != null ? matchedLevel?.depth_mm ?? null : null;
  const reading = showLevels ? depth : distance;
  const lastCycle = view?.computed.drain_cycles?.findLast(cycle => cycle.outcome === 'completed' && cycle.drainage_time_seconds !== null);
  const result = view?.record.result;
  const duration = result?.outcome === 'completed' ? result.drainage_time_seconds : lastCycle?.drainage_time_seconds;
  const showDrainSummary = showLevels && duration != null;
  const active = view?.record.recording_status === 'recording';
  const drainStatus = view?.computed.drain_status;
  const baseline = drainStatus?.baseline_seconds;
  const drainLabel=drainStatus?.status==='in_progress'&&drainStatus.elapsed_seconds===null?'Monitoring':drainStatus?statusLabels[drainStatus.status]:'';
  const status = data.error ? 'Connection interrupted' : !view ? 'No recording' : active && view.computed.stale ? 'Waiting for data' : drainStatus ? drainLabel : active ? 'Recording' : view.record.result?.outcome || 'Saved recording';
  const needsCalibration = view?.record.record_type === 'monitoring' && !view.record.calibration;
  const fixtureMatches = data.fixtures.filter(f => `${f.name} ${f.id}`.toLowerCase().includes(query.toLowerCase()));

  const recentDrains = completedDrains(expandDrainCycles(data.records), Infinity).slice(-7);
  const average = recentDrains.length
    ? recentDrains.reduce((sum, record) => sum + (record.result?.drainage_time_seconds ?? 0), 0) / recentDrains.length
    : null;
  const flagged = drainStatus?.status === 'slow_drain' || drainStatus?.status === 'running_too_long';
  const drainAlerts = data.alerts.filter(alert => ['slow_drain', 'running_too_long', 'worsening_trend'].includes(alert.type));
  const latestAlert = drainAlerts[0];
  const baselineDate = data.records
    .map(record => record.calibration?.drainage?.measured_at)
    .filter((value): value is string => Boolean(value))
    .sort().at(-1);
  const activity = [
    ...data.alerts.slice(0, baselineDate ? 4 : 5).map(alert => ({ id: alert.alert_id, label: alert.title, at: alert.occurred_at })),
    ...(baselineDate ? [{ id: 'baseline', label: 'Drain baseline taught', at: baselineDate }] : []),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const visibleActivity = activity.length ? activity : [
    ...(recent ? [{ id: 'measurement', label: 'Latest measurement', at: recent.timestamp }] : []),
    ...(view ? [{ id: 'recording', label: 'Recording started', at: view.record.created_at }] : []),
  ];

  const measurementChart = showLevels ? <WaterLevelChart points={levels} compact={showDrainSummary} /> : lastValidDistance ? <RawDistanceChart readings={rawReadings} startAt={firstAt} title={distanceTitle} /> : <p className={styles.recordingEmpty}>
    {data.loading ? 'Loading measurements…' : active ? recent ? 'The sensor is responding, but hasn’t returned a clear distance yet.' : 'Waiting for the first sensor reading.' : 'No sensor readings to show.'}
  </p>;

  return <>
    <a href="#live-content" className={styles.skipLink}>Skip to content</a>
    <ProductHeader active="live" query={query} onQuery={setQuery}/>

    <main id="live-content" className={styles.content}>
      <div className={styles.visualFrame}>
        <div className={styles.frameWaves}><OceanWaves bottom /></div>
        <a href="/dashboard" className={styles.back}>‹ Back to fleet</a>
        <div className={styles.titleRow}>
          <div className={styles.title}>
            <h1>{fixtureName}</h1>
            <div className={styles.meta}><span className={styles.tag}>{status}</span><span>{data.fixture || 'Choose a fixture'}{data.source === 'simulation' ? ' · Simulation' : ''}</span></div>
          </div>
          <div className={styles.titleActions}>
            <button className={styles.secondary} disabled aria-describedby="unsupported-actions">Mute alerts</button>
            <button className={styles.primary} disabled aria-describedby="unsupported-actions">Create work order</button>
          </div>
        </div>
        <span id="unsupported-actions" hidden>Alert muting and work orders are unavailable.</span>

        {query&&<div className={styles.searchResultsInline}>{fixtureMatches.map(f=><button key={f.id} className={styles.secondary} onClick={()=>{data.setFixture(f.id);setQuery('');}}>{f.name}</button>)}</div>}

        {data.error && <div className={styles.connection} role="alert">
          <p>{data.needsAuth ? 'Sign in to view your recordings.' : data.error}</p>
          {data.needsAuth && <a href="/login">Sign in to your account</a>}
        </div>}
        <p className={styles.loading} role="status" aria-live="polite">{data.loading ? 'Loading recordings…' : !data.error && !view ? data.fixture ? 'No recordings for this fixture and data source. Use Recording controls on the dashboard to begin.' : 'No saved fixtures or recordings were found.' : ''}</p>

        <div className={styles.columns} aria-busy={data.loading}>
          <div className={styles.leftColumn}>
            <section className={styles.card} aria-labelledby="last-test">
              <div className={styles.cardHeader}><h2 id="last-test">{view?.record.record_type === 'calibration' ? 'Calibration recording' : view?.record.record_type === 'monitoring' ? 'Monitoring recording' : 'Last drain test'}</h2><span>{view ? date(view.record.created_at) : 'No recording selected'}</span></div>
              {(view?.record.continued_from || view?.record.continued_in) && <nav aria-label="Monitoring windows" className={styles.measurementNote}>
                {view.record.continued_from && <a href={`/live-demo?fixture=${encodeURIComponent(data.fixture)}&source=${data.source}&record=${view.record.continued_from}`}>Previous recording window</a>}
                {view.record.continued_from && view.record.continued_in && ' · '}
                {view.record.continued_in && <a href={`/live-demo?fixture=${encodeURIComponent(data.fixture)}&source=${data.source}&record=${view.record.continued_in}`}>Next recording window</a>}
              </nav>}
              {!showDrainSummary && (hasChart || (calibrating && emptyReference != null) || duration != null) && <dl className={styles.recordingMetrics}>
                {calibrating && emptyReference != null && <div>
                  <dt>Saved empty-sink distance</dt>
                  <dd><strong>{emptyReference.toLocaleString(undefined, { maximumFractionDigits: 1 })}</strong> <span>mm</span></dd>
                </div>}
                {hasChart && <div>
                  <dt>{showLevels ? 'Latest water level' : 'Latest sensor distance'}</dt>
                  <dd>{reading != null ? <><strong>{reading.toLocaleString(undefined, { maximumFractionDigits: 1 })}</strong> <span>mm</span></> : 'No clear reading'}</dd>
                </div>}
                {duration != null && <div>
                  <dt>{lastCycle ? 'Last completed drain' : 'Measured drain time'}</dt>
                  <dd><strong>{duration.toFixed(1)}</strong> <span>s</span></dd>
                  {baseline != null && <dd className={styles.caption}>Usual drain time {baseline.toFixed(1)} s</dd>}
                </div>}
              </dl>}
              {outsideReference && <p className={styles.measurementNote}>Showing sensor distance because the latest valid echo falls outside the {emptyReference} mm empty-sink reference.</p>}
              {showDrainSummary ? <div className={styles.testBody}>
                <figure className={styles.tube}>
                  <DesignAsset file="f4251.svg" />
                  <figcaption className={styles.caption}>{lastCycle ? 'Water level illustration' : 'Starting level illustration'}</figcaption>
                </figure>
                <dl className={styles.drainSummary}>
                  <dt>{lastCycle ? 'Last completed drain' : 'Drain time'}</dt>
                  <dd className={`${styles.drainTime} ${duration >= 99.5 ? styles.longDuration : ''}`} title={`${duration.toFixed(1)} s`}><strong>{duration.toLocaleString(undefined, { maximumFractionDigits: duration >= 10 ? 0 : 1 })}</strong> <span>s</span></dd>
                  {baseline != null && <>
                    <dd className={styles.drainDelta}>{duration - baseline >= 0 ? '+' : ''}{(duration - baseline).toFixed(1)} s vs baseline</dd>
                    <dd className={styles.caption}>Usual drain time {baseline.toFixed(1)} s</dd>
                  </>}
                  {reading != null && <dd className={styles.caption}>Latest water level {reading.toFixed(1)} mm</dd>}
                </dl>
                {measurementChart}
              </div> : measurementChart}
              {canChooseChart && <button type="button" className={styles.secondary} onClick={() => setPreferDistance(value => !value)}>
                {showLevels ? 'Show sensor distance' : 'Show water level'}
              </button>}
              {calibrating && view.computed.calibration_message && <p className={styles.measurementNote}>{view.computed.calibration_message}</p>}
              {needsCalibration && <p className={styles.measurementNote}>{data.source === 'sensor' && data.fixture
                ? <a href={`/add-unit?fixture=${encodeURIComponent(data.fixture)}`}>Calibrate the empty sink</a> : 'This recording needs an empty-sink reference'} to see water level and drain time.</p>}
              {view?.record.record_type === 'drainage' && duration == null && <p className={styles.measurementNote}>{active ? 'Drain test in progress.' : 'This test ended without a measured drain time.'}</p>}
            </section>

            <section className={styles.card} aria-labelledby="history-title">
              <div className={styles.cardHeader}><h2 id="history-title">Drain time, last {range} days</h2><div className={styles.range} role="group" aria-label="History range">{[7, 30, 90].map(days => <button key={days} aria-pressed={range === days} onClick={() => setRange(days)}>{days}d</button>)}</div></div>
              <HistoryChart records={data.records} range={range} onSelect={data.setRecordId} presentation="line" baseline={baseline} tolerance={drainStatus?.tolerance_seconds} flaggedAt={latestAlert?.occurred_at} />
            </section>
          </div>

          <aside className={styles.rightColumn}>
            <section className={styles.card} aria-labelledby="flagged-title">
              <h2 id="flagged-title">{flagged ? 'Why it was flagged' : 'Drain monitoring'}</h2>
              <div className={styles.reason} role={drainStatus?.status === 'running_too_long' ? 'alert' : undefined}>
                {drainStatus?.status === 'running_too_long' && <strong>{drainLabel}</strong>}
                <p className={styles.description}>{drainStatus?.message ?? 'Save the empty-sink reference to begin monitoring.'}</p>
                {flagged && <a href={`/alerts?fixture=${encodeURIComponent(data.fixture)}&source=${data.source}`}>View alerts →</a>}
              </div>
              <dl className={styles.metrics}>
                <div><dt>Usual drain time</dt><dd>{baseline == null ? 'Learning from normal use' : `${baseline.toFixed(1)} s`}</dd></div>
                {average != null && <div><dt>Last {recentDrains.length} {recentDrains.length === 1 ? 'drain' : 'drains'}, average</dt><dd>{average.toFixed(1)} s</dd></div>}
                {average != null && baseline != null && <div><dt>Change from usual</dt><dd>{average >= baseline ? '+' : ''}{(average - baseline).toFixed(1)} s</dd></div>}
                {drainStatus?.repeated_slow && <div><dt>Repeated slowdown</dt><dd>Detected</dd></div>}
                <div><dt>Slow-drain threshold</dt><dd>{drainStatus?.slow_threshold_seconds == null ? 'Unavailable' : `${drainStatus.slow_threshold_seconds.toFixed(1)} s`}</dd></div>
              </dl>
            </section>
            <section className={styles.card}>
              <h2>Where this sensor sits</h2>
              <div className={styles.cutaway}><DesignAsset file="adace.svg" /></div>
              <p className={styles.placement}>{fixtureName === 'Live view' ? 'Select a fixture to see its location.' : fixtureName}</p>
            </section>
            <section className={styles.card} aria-labelledby="activity-title">
              <h2 id="activity-title">Activity</h2>
              {visibleActivity.length > 0 ? <ol className={styles.activity}>
                {visibleActivity.map(({ id, label, at }, index) => <li key={id}>
                  <DesignAsset file={(['fc4c2.svg', '77fd1.svg', '5fc4e.svg', 'ced81.svg'] as const)[Math.min(index, 3)]} />
                  <div><strong>{label}</strong><time dateTime={at}>{date(at)}</time></div>
                </li>)}
              </ol> : <p className={styles.caption}>Activity appears when a recording is selected.</p>}
            </section>
          </aside>
        </div>
      </div>
      <div className={`${styles.columns} ${styles.supplement}`}>
        <div className={styles.leftColumn}>
          {data.fixture && data.source === 'sensor' && (active
            ? <ReadingUpdates key={data.fixture} fast={data.live.active} enabled={data.demo} expired={data.demoExpired} status={data.live.message} recent={recent} depth={showLevels ? depth : null} distance={distance} unavailable={Boolean(data.error)} onToggle={data.setDemo}/>
            : !data.loading && !data.error && <section className={styles.card} aria-label="Reading updates">
              <h2>Live updates</h2>
              <p>{view ? 'You’re viewing a saved recording.' : 'No recording is selected.'} Open a live recording to watch the graph update.</p>
              {data.activeRecordingUrl
                ? <a className={styles.primary} href={data.activeRecordingUrl}>Open live recording</a>
                : <button type="button" className={styles.primary} disabled={data.startingMonitoring} onClick={() => void data.startMonitoring()}>
                  {data.startingMonitoring ? 'Starting monitoring…' : 'Start live monitoring'}
                </button>}
              {data.startError && <p role="alert">{data.startError}</p>}
            </section>)}
          <details className={styles.card}><summary>Drain-time forecast</summary><section aria-labelledby="forecast-title">
            <h2 id="forecast-title">Time left to drain</h2>
            <DrainForecastChart view={view} />
            <p className={styles.caption}>Seconds on the vertical axis. Estimates require valid calibration and a measurable fall in water level.</p>
          </section></details>
        </div>
        <div className={styles.rightColumn}>
          {data.fixture && <EmailSettings fixture={data.fixture} />}
          <details className={styles.card}><summary>Latest sensor readings</summary><section aria-labelledby="readings-title">
            <h2 id="readings-title">Latest sensor readings</h2>
            <dl className={styles.metrics}>
              {(['sensor'] as const).map((key) => <div key={key}><dt>Sensor distance</dt><dd>{recent?.[key].status === 'ok' && recent[key].distance_mm !== null ? `${recent[key].distance_mm.toFixed(1)} mm` : 'No valid reading'}</dd></div>)}
              <div><dt>Time left to drain</dt><dd>{view?.computed.forecast.seconds_remaining != null ? `${view.computed.forecast.seconds_remaining.toFixed(1)} s` : 'Not available'}</dd></div>
              <div><dt>Read at</dt><dd>{recent ? new Date(recent.timestamp).toLocaleString() : '—'}</dd></div>
            </dl>
          </section></details>

          <details className={styles.card}><summary>Recordings</summary><section aria-labelledby="recordings-title">
            <h2 id="recordings-title">Recordings</h2>
            <div className={styles.recordList}>
              {data.records.map(r => <button key={r.record_id} aria-pressed={data.recordId === r.record_id} onClick={() => data.setRecordId(r.record_id)}>
                <strong>{r.record_type} · {r.recording_status === 'recording' ? 'Live' : 'Saved'}</strong>
                <span>{date(r.created_at)}</span>
                <small>{r.measurement_count} readings{r.result?.drainage_time_seconds != null ? ` · ${r.result.drainage_time_seconds.toFixed(1)} s to drain` : ''}</small>
              </button>)}
              {!data.records.length && <p className={styles.caption}>No recordings for this device.</p>}
            </div>
          </section></details>

          <details className={styles.card}><summary>Recording details</summary><section aria-labelledby="details-title">
            <h2 id="details-title">Recording details</h2>
            <p className={styles.description}>These values come from the selected recording. A completed test alone does not establish a blockage or slowdown alert.</p>
            <dl className={styles.metrics}>
              <div><dt>Drain status</dt><dd>{drainStatus ? statusLabels[drainStatus.status] : '—'}</dd></div>
              <div><dt>Recording type</dt><dd>{view?.record.record_type || '—'}</dd></div>
              <div><dt>Measurements</dt><dd>{view?.computed.sample_count ?? '—'}</dd></div>
              <div><dt>Water-still-present limit</dt><dd>{drainStatus?.timeout_threshold_seconds == null ? '—' : `${drainStatus.timeout_threshold_seconds.toFixed(1)} s`}</dd></div>
              <div><dt>Empty calibration</dt><dd>{view ? view.record.calibration ? 'Available' : 'Not available' : '—'}</dd></div>
              <div><dt>Connection</dt><dd>{data.error ? 'Unavailable' : view ? active ? view.computed.stale ? 'Waiting for readings' : 'Recording in progress' : 'Saved recording' : '—'}</dd></div>
            </dl>
          </section></details>
        </div>
      </div>
      <div className={styles.recordingLinks}>
        {data.fixture && <a className={styles.back} href={`/add-unit?fixture=${encodeURIComponent(data.fixture)}`}>Guided drain setup →</a>}
        <a className={styles.managementLink} href="/dashboard">Open recording controls →</a>
        <details className={styles.recordingOptions}><summary>Device and recording options</summary><div className={styles.filters}>
          <label>Data source<select aria-label="Data source" value={data.source} onChange={event => data.setSource(event.target.value as DataSource)}><option value="sensor">Physical sensor</option><option value="simulation">Simulation recordings</option></select></label><button className={styles.secondary} onClick={data.refresh} disabled={data.loading}>Refresh</button>
        </div><section className={styles.deviceList} aria-label="Devices">{fixtureMatches.map(f=><button key={f.id} className={styles.deviceCard} aria-pressed={data.fixture===f.id} onClick={()=>{data.setFixture(f.id);setQuery('');}}><strong>{f.name}</strong><span>{f.id}</span></button>)}</section></details>
      </div>
    </main>
  </>;
}
