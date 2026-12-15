import { useState } from 'react';
import type { FormEvent } from 'react';

import styles from './TimerDialog.module.css';

interface TimerDialogProps {
  stepNumber: number;
  initialMinutes?: number | null;
  busy: boolean;
  error: string | null;
  onStart: (minutes: number, label: string) => void;
  onClose: () => void;
}

const DEFAULT_MINUTES = 10;
const MAX_MINUTES = 1440;

/**
 * Small form to start a timer for one step. `recipe_steps` has no per-step duration, so
 * the minutes default to the recipe cooking time (if known) and can be changed; the label
 * is prefilled with the step number and can be changed ("Духовка").
 */
export default function TimerDialog({
  stepNumber,
  initialMinutes,
  busy,
  error,
  onStart,
  onClose,
}: TimerDialogProps) {
  const [minutes, setMinutes] = useState(() => {
    if (initialMinutes === null || initialMinutes === undefined || initialMinutes <= 0) {
      return String(DEFAULT_MINUTES);
    }
    return String(Math.min(Math.round(initialMinutes), MAX_MINUTES));
  });
  const [label, setLabel] = useState(`Шаг ${stepNumber}`);
  const parsed = Number(minutes);
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_MINUTES;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid) {
      return;
    }
    onStart(parsed, label.trim() || `Шаг ${stepNumber}`);
  };

  return (
    <div className={styles.overlay} role="presentation">
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="timer-dialog-title"
      >
        <h2 id="timer-dialog-title" className={styles.title}>
          Таймер для шага {stepNumber}
        </h2>
        <form className={styles.form} onSubmit={handleSubmit}>
          <label className={styles.field}>
            <span className={styles.caption}>Минуты</span>
            <input
              className={styles.input}
              type="number"
              min={1}
              max={MAX_MINUTES}
              step={1}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              autoFocus
            />
          </label>
          <label className={styles.field}>
            <span className={styles.caption}>Подпись</span>
            <input
              className={styles.input}
              type="text"
              maxLength={100}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>

          {!valid ? (
            <p className={styles.hint}>Введите целое число минут от 1 до {MAX_MINUTES}.</p>
          ) : null}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}

          <div className={styles.actions}>
            <button type="button" className={styles.cancel} onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className={styles.start} disabled={!valid || busy}>
              {busy ? 'Запускаем…' : 'Запустить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
