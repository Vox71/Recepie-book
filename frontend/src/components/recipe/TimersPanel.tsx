import { useEffect, useState } from 'react';

import type { TimerDto } from '../../api/timers';
import styles from './TimersPanel.module.css';

interface TimersPanelProps {
  timers: TimerDto[];
  /** Clock of the server at the moment of the answer (openapi.yaml: server_time). */
  serverTime: string | null;
  error: string | null;
  busyId: number | null;
  onCancel: (timerId: number) => void;
}

function formatRemaining(seconds: number): string {
  const total = Math.max(0, seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${pad(minutes)}:${pad(rest)}`;
}

/**
 * Running timers of the token owner with a local countdown.
 *
 * The countdown is `ends_at - (device clock + skew)`, where the skew is fixed once from
 * `server_time`: the server owns the deadline, so a wrong clock of the device or a slow
 * reload cannot move it.
 */
export default function TimersPanel({
  timers,
  serverTime,
  error,
  busyId,
  onCancel,
}: TimersPanelProps) {
  // ``clock`` is null until the first tick: until then the answer of the server
  // (remaining_seconds) is shown, so the first paint does not read the device clock
  // during render (react-hooks/purity) and no state is set synchronously in an effect.
  const [clock, setClock] = useState<{ now: number; skew: number } | null>(null);

  useEffect(() => {
    const parsed = serverTime ? Date.parse(serverTime) : Number.NaN;
    const skew = Number.isNaN(parsed) ? 0 : parsed - Date.now();
    const interval = window.setInterval(() => setClock({ now: Date.now(), skew }), 1000);
    return () => window.clearInterval(interval);
  }, [serverTime]);

  const rows = timers.map((timer) => {
    const ends = Date.parse(timer.ends_at);
    const remaining =
      clock === null || Number.isNaN(ends)
        ? timer.remaining_seconds
        : Math.max(0, Math.round((ends - (clock.now + clock.skew)) / 1000));
    return { ...timer, remaining };
  });
  const finished = rows.filter((row) => row.remaining === 0);

  return (
    <section className={styles.panel} aria-labelledby="timers-heading">
      <h2 id="timers-heading" className={styles.title}>
        Таймеры
      </h2>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className={styles.empty}>Активных таймеров нет.</p>
      ) : (
        <ul className={styles.list}>
          {rows.map((timer) => (
            <li key={timer.id} className={styles.item} data-finished={timer.remaining === 0}>
              <span className={styles.label}>{timer.label}</span>
              <span className={styles.time} aria-label={`Осталось: ${timer.label}`}>
                {timer.remaining === 0 ? 'Готово' : formatRemaining(timer.remaining)}
              </span>
              <button
                type="button"
                className={styles.cancel}
                disabled={busyId === timer.id}
                onClick={() => onCancel(timer.id)}
              >
                {busyId === timer.id ? 'Останавливаем…' : 'Остановить'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {finished.length > 0 ? (
        <p className={styles.finished} role="status">
          {finished.map((timer) => `Таймер «${timer.label}» завершён.`).join(' ')}
        </p>
      ) : null}
    </section>
  );
}
