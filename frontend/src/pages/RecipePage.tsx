import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';

import { ApiError } from '../api/client';
import { addFavorite, listFavorites, removeFavorite } from '../api/favorites';
import { cancelTimer, listActiveTimers, startTimer } from '../api/timers';
import type { ActiveTimersResponse } from '../api/timers';
import { listFridgeItems } from '../api/fridge';
import { getRating, rateRecipe, removeRating } from '../api/ratings';
import type { RatingValue } from '../api/ratings';
import { getRecipe } from '../api/recipes';
import type { RecipeDto } from '../api/recipes';
import { useAuth } from '../auth/AuthContext';
import Breadcrumbs from '../components/recipe/Breadcrumbs';
import IngredientsCard from '../components/recipe/IngredientsCard';
import NutritionCard from '../components/recipe/NutritionCard';
import PortionControl from '../components/recipe/PortionControl';
import RatingButtons from '../components/recipe/RatingButtons';
import RecipeCart from '../components/recipe/RecipeCart';
import TimerDialog from '../components/recipe/TimerDialog';
import TimersPanel from '../components/recipe/TimersPanel';
import RecipeHero from '../components/recipe/RecipeHero';
import StepsList from '../components/recipe/StepsList';
import { scaleNutrition, scaleQuantity } from '../components/recipe/portions';
import type { RecipeView } from '../components/recipe/types';
import styles from './RecipePage.module.css';

function parsePositiveInt(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim();
}

function isInFridge(name: string, products: string[]): boolean {
  const target = normalizeName(name);
  if (!target) {
    return false;
  }
  return products.some((product) => {
    const candidate = normalizeName(product);
    return candidate === target || candidate.includes(target) || target.includes(candidate);
  });
}

function sourceLabel(url: string | null): string {
  if (!url) {
    return '';
  }
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Открыть источник';
  }
}

function buildView(
  recipe: RecipeDto,
  servings: number | null,
  factor: number,
  fridgeProducts: string[] | null,
): RecipeView {
  return {
    id: recipe.id,
    title: recipe.name,
    minutes: recipe.cooking_time_minutes,
    difficulty: recipe.difficulty_level,
    servings,
    ingredients: recipe.ingredient_list.map((item) => ({
      name: item.name,
      quantity: scaleQuantity(item.quantity, factor),
      available: fridgeProducts === null ? null : isInFridge(item.name, fridgeProducts),
    })),
    steps: recipe.steps.map((step) => ({
      number: step.number,
      text: step.text,
      imageUrl: step.image_url,
    })),
    sourceUrl: recipe.source_url,
    sourceLabel: sourceLabel(recipe.source_url),
  };
}

/**
 * Recipe card on real data.
 *
 * The page is protected by `RequireAuth`; the token is used for `GET /recipes/{id}` and
 * for the optional fridge request. Portions are local display state: the arithmetic does
 * not need the token and the chosen value is not persisted unless a separate user setting
 * endpoint is added later.
 */
export default function RecipePage() {
  const { token, logout } = useAuth();
  const { recipeId } = useParams<{ recipeId: string }>();
  const [recipe, setRecipe] = useState<RecipeDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fridgeProducts, setFridgeProducts] = useState<string[] | null>(null);
  const [fridgeWarning, setFridgeWarning] = useState<string | null>(null);
  const [baseServings, setBaseServings] = useState<number | null>(null);
  const [selectedServings, setSelectedServings] = useState(1);
  const [baseInput, setBaseInput] = useState('');
  const [servingsInput, setServingsInput] = useState('1');
  const [rating, setRating] = useState<RatingValue | null>(null);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const [timers, setTimers] = useState<ActiveTimersResponse | null>(null);
  const [timersError, setTimersError] = useState<string | null>(null);
  const [timerBusyId, setTimerBusyId] = useState<number | null>(null);
  const [timerStep, setTimerStep] = useState<number | null>(null);
  const [timerStartBusy, setTimerStartBusy] = useState(false);
  const [timerStartError, setTimerStartError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!token || !recipeId) {
        return;
      }
      setLoading(true);
      setError(null);
      setFridgeWarning(null);
      try {
        const data = await getRecipe(token, recipeId, signal);
        if (signal.aborted) {
          return;
        }
        setRecipe(data);
        setBaseServings(data.servings);
        setBaseInput(data.servings === null ? '' : String(data.servings));
        setSelectedServings(data.servings ?? 1);
        setServingsInput(String(data.servings ?? 1));

        // Optional data: the favourite toggle simply starts unpressed when the list
        // cannot be loaded, and the recipe itself stays available.
        try {
          const favorites = await listFavorites(token, signal);
          if (!signal.aborted) {
            setIsFavorite(favorites.some((favorite) => favorite.id === Number(recipeId)));
          }
        } catch (cause) {
          if (cause instanceof ApiError && cause.status === 401) {
            logout();
            return;
          }
        }

        try {
          const fridge = await listFridgeItems(token, signal);
          if (!signal.aborted) {
            setFridgeProducts(fridge.map((item) => item.product_name));
          }
        } catch (cause) {
          if (signal.aborted) {
            return;
          }
          if (cause instanceof ApiError && cause.status === 401) {
            logout();
            return;
          }
          setFridgeProducts(null);
          setFridgeWarning('Не удалось получить состав холодильника.');
        }
      } catch (cause) {
        if (signal.aborted) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 401) {
          logout();
          return;
        }
        setRecipe(null);
        setError(
          cause instanceof ApiError && cause.status === 404
            ? 'Рецепт не найден'
            : cause instanceof Error
              ? cause.message
              : 'Не удалось загрузить рецепт',
        );
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [logout, recipeId, token],
  );

  useEffect(() => {
    const controller = new AbortController();
    // Defer one tick for the same reason as the fridge page: no synchronous setState
    // inside the effect, while unmount still aborts the request.
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load, reloadKey]);

  // The current decision is optional data: a failed request must not hide the recipe, so
  // the error is swallowed and the buttons simply start without a pressed state.
  useEffect(() => {
    const id = Number(recipeId);
    if (!token || !Number.isSafeInteger(id) || id <= 0) {
      return;
    }
    const controller = new AbortController();
    getRating(token, id, controller.signal)
      .then((status) => {
        if (!controller.signal.aborted) {
          setRating(status.value);
        }
      })
      .catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 401) {
          logout();
        }
      });
    return () => controller.abort();
  }, [logout, recipeId, reloadKey, token]);

  useEffect(() => {
    if (!token) {
      return;
    }
    const controller = new AbortController();
    listActiveTimers(token, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setTimers(data);
          setTimersError(null);
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 401) {
          logout();
          return;
        }
        setTimersError('Не удалось загрузить таймеры.');
      });
    return () => controller.abort();
  }, [logout, token]);

  const handleTimerStart = async (minutes: number, label: string) => {
    const id = Number(recipeId);
    if (!token || !Number.isSafeInteger(id) || id <= 0) {
      return;
    }
    setTimerStartBusy(true);
    setTimerStartError(null);
    try {
      const created = await startTimer(token, {
        recipe_id: id,
        duration_seconds: minutes * 60,
        label,
      });
      setTimers((current) => ({
        server_time: created.server_time,
        timers: [...(current?.timers ?? []), created.timer],
      }));
      setTimerStep(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      setTimerStartError('Не удалось запустить таймер. Попробуйте ещё раз.');
    } finally {
      setTimerStartBusy(false);
    }
  };

  const handleTimerCancel = async (timerId: number) => {
    if (!token) {
      return;
    }
    setTimerBusyId(timerId);
    setTimersError(null);
    try {
      await cancelTimer(token, timerId);
      setTimers((current) =>
        current === null
          ? current
          : { ...current, timers: current.timers.filter((timer) => timer.id !== timerId) },
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      setTimersError('Не удалось остановить таймер.');
    } finally {
      setTimerBusyId(null);
    }
  };

  const handleRatingChange = async (value: RatingValue) => {
    const id = Number(recipeId);
    if (!token || !Number.isSafeInteger(id) || id <= 0) {
      return;
    }
    setRatingBusy(true);
    setRatingError(null);
    try {
      if (rating === value) {
        await removeRating(token, id);
        setRating(null);
      } else {
        const saved = await rateRecipe(token, id, value);
        setRating(saved.value);
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      setRatingError('Не удалось сохранить оценку. Попробуйте ещё раз.');
    } finally {
      setRatingBusy(false);
    }
  };

  const handleFavoriteToggle = async () => {
    const id = Number(recipeId);
    if (!token || !Number.isSafeInteger(id) || id <= 0) {
      return;
    }
    setFavoriteBusy(true);
    setFavoriteError(null);
    try {
      if (isFavorite) {
        await removeFavorite(token, id);
        setIsFavorite(false);
      } else {
        await addFavorite(token, id);
        setIsFavorite(true);
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      setFavoriteError('Не удалось обновить избранное. Попробуйте ещё раз.');
    } finally {
      setFavoriteBusy(false);
    }
  };

  const baseValid = baseServings !== null && baseServings > 0;
  const selectedValid = parsePositiveInt(servingsInput) !== null;
  // While the input is invalid, keep the last valid serving count: the user must not see
  // the ingredients jump back to the source amounts after a mistyped value.
  const factor = baseValid ? selectedServings / baseServings : 1;
  const view = useMemo(
    () =>
      recipe === null
        ? null
        : buildView(recipe, baseValid ? selectedServings : null, factor, fridgeProducts),
    [baseValid, factor, fridgeProducts, recipe, selectedServings],
  );
  const nutrition = useMemo(
    () => scaleNutrition(recipe?.nutrition ?? null, factor, selectedServings),
    [factor, recipe, selectedServings],
  );

  const handleServingsChange = (value: string) => {
    setServingsInput(value);
    const parsed = parsePositiveInt(value);
    if (parsed !== null) {
      setSelectedServings(parsed);
    }
  };

  const handleBaseServingsChange = (value: string) => {
    setBaseInput(value);
    const parsed = parsePositiveInt(value);
    setBaseServings(parsed);
    if (parsed !== null && selectedServings === 1) {
      setSelectedServings(parsed);
      setServingsInput(String(parsed));
    }
  };

  const portionError =
    servingsInput.trim() !== '' && !selectedValid
      ? 'Введите целое положительное число порций'
      : baseInput.trim() !== '' && parsePositiveInt(baseInput) === null
        ? 'Введите целое положительное число порций рецепта'
        : null;

  if (!token) {
    return null;
  }

  if (loading && recipe === null) {
    return (
      <div className={styles.page} data-recipe-id={recipeId}>
        <p className={styles.state} role="status">
          Загружаем рецепт…
        </p>
      </div>
    );
  }

  if (error || view === null) {
    return (
      <div className={styles.page} data-recipe-id={recipeId}>
        <div className={styles.error} role="alert">
          <span>{error ?? 'Рецепт не найден'}</span>
          <button
            type="button"
            className={styles.retry}
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Повторить
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page} data-recipe-id={recipeId}>
      <Breadcrumbs title={view.title} />
      <RecipeHero
        recipe={view}
        favorite={isFavorite}
        favoriteBusy={favoriteBusy}
        onToggleFavorite={() => void handleFavoriteToggle()}
      />

      {favoriteError ? (
        <p className={styles.favoriteError} role="alert">
          {favoriteError}
        </p>
      ) : null}

      <RatingButtons
        value={rating}
        busy={ratingBusy}
        error={ratingError}
        onChange={(value) => void handleRatingChange(value)}
      />

      <TimersPanel
        timers={timers?.timers ?? []}
        serverTime={timers?.server_time ?? null}
        error={timersError}
        busyId={timerBusyId}
        onCancel={(timerId) => void handleTimerCancel(timerId)}
      />

      {timerStep !== null ? (
        <TimerDialog
          stepNumber={timerStep}
          initialMinutes={view.minutes}
          busy={timerStartBusy}
          error={timerStartError}
          onStart={(minutes, label) => void handleTimerStart(minutes, label)}
          onClose={() => {
            setTimerStep(null);
            setTimerStartError(null);
          }}
        />
      ) : null}

      {fridgeWarning ? <p className={styles.warning}>{fridgeWarning}</p> : null}

      <div className={styles.content}>
        <div className={styles.aside}>
          <PortionControl
            servings={servingsInput}
            baseServings={baseInput}
            needsBaseServings={!baseValid}
            error={portionError}
            disabled={!baseValid}
            onServingsChange={handleServingsChange}
            onBaseServingsChange={handleBaseServingsChange}
          />
          <IngredientsCard recipe={view} />
          <RecipeCart
            token={token}
            recipeId={Number(recipeId)}
            servings={selectedServings}
            onUnauthorized={logout}
          />
          <NutritionCard
            nutrition={nutrition}
            source={recipe?.nutrition?.source ?? null}
            servings={selectedServings}
          />
        </div>
        <StepsList
          steps={view.steps}
          sourceUrl={view.sourceUrl}
          sourceLabel={view.sourceLabel}
          onStartTimer={(stepNumber) => {
            setTimerStartError(null);
            setTimerStep(stepNumber);
          }}
        />
      </div>
    </div>
  );
}
