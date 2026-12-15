import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { buildCart } from '../api/cart';
import type { CartLinkResponse } from '../api/cart';
import { ApiError } from '../api/client';
import { getRecommendations } from '../api/recommendations';
import type { RecommendationResponse } from '../api/recommendations';
import { ROUTES, recipePath } from '../app/routes';
import RecipeFacts from '../components/recipe/RecipeFacts';
import { useAuth } from '../auth/AuthContext';
import styles from './RecommendationsPage.module.css';

function minutesLabel(minutes: number | null): string {
  return minutes === null ? 'Время не указано' : `${minutes} мин`;
}

function difficultyLabel(difficulty: string | null): string {
  return difficulty ?? 'Сложность не указана';
}

/**
 * Recommendations screen: the recipes the baseline ranking or the stub ML module
 * offered for the fridge, allergies and ratings of the token owner.
 *
 * Every card shows what to buy (`missing_ingredients` of the answer); the whole
 * calculation stays on the server, the page only renders it.
 */
export default function RecommendationsPage() {
  const { token, logout } = useAuth();
  const [data, setData] = useState<RecommendationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [cartBusyId, setCartBusyId] = useState<number | null>(null);
  const [carts, setCarts] = useState<Record<number, CartLinkResponse | string>>({});

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!token) {
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const answer = await getRecommendations(token, signal);
        if (!signal.aborted) {
          setData(answer);
        }
      } catch (cause) {
        if (signal.aborted) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 401) {
          logout();
          return;
        }
        setData(null);
        setError(cause instanceof Error ? cause.message : 'Не удалось загрузить рекомендации');
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [logout, token],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load, reloadKey]);

  const handleCart = async (recipeId: number) => {
    if (!token) {
      return;
    }
    setCartBusyId(recipeId);
    setCarts((current) => {
      const next = { ...current };
      delete next[recipeId];
      return next;
    });
    try {
      const answer = await buildCart(token, { recipe_id: recipeId });
      setCarts((current) => ({ ...current, [recipeId]: answer }));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      const message =
        cause instanceof ApiError && cause.status === 503
          ? 'Интеграция с ВкусВилл выключена на этом стенде.'
          : cause instanceof ApiError && cause.status === 502
            ? 'ВкусВилл сейчас не отвечает. Попробуйте позже.'
            : 'Не удалось собрать корзину.';
      setCarts((current) => ({ ...current, [recipeId]: message }));
    } finally {
      setCartBusyId(null);
    }
  };
  if (!token) {
    return null;
  }

  if (loading && data === null) {
    return (
      <div className={styles.page}>
        <p className={styles.state} role="status">
          Подбираем рецепты…
        </p>
      </div>
    );
  }

  if (error || data === null) {
    return (
      <div className={styles.page}>
        <div className={styles.error} role="alert">
          <span>{error ?? 'Рекомендации недоступны'}</span>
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
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Рекомендации</h1>
        <p className={styles.lead}>
          Рецепты подобраны по продуктам в холодильнике, аллергиям и вашим оценкам. В каждой
          карточке видно, что нужно докупить.
        </p>
      </header>

      {data.recipes.length === 0 ? (
        <section className={styles.empty} aria-labelledby="empty-heading">
          <h2 id="empty-heading" className={styles.emptyTitle}>
            Пока нечего рекомендовать
          </h2>
          <p className={styles.emptyText}>
            Добавьте продукты в холодильник или оцените несколько рецептов — после этого появятся
            персональные рекомендации.
          </p>
          <div className={styles.emptyActions}>
            <Link to={ROUTES.fridge} className={styles.primaryLink}>
              Мой холодильник
            </Link>
            <Link to={ROUTES.preferences} className={styles.secondaryLink}>
              Профиль предпочтений
            </Link>
          </div>
        </section>
      ) : (
        <ul className={styles.grid}>
          {data.recipes.map((recipe) => {
            const missing = recipe.missing_ingredients ?? [];
            return (
              <li key={recipe.id} className={styles.card}>
                <h2 className={styles.cardTitle}>
                  <Link to={recipePath(recipe.id)} className={styles.cardLink}>
                    {recipe.name}
                  </Link>
                </h2>
                <p className={styles.meta}>
                  <span>{minutesLabel(recipe.cooking_time_minutes)}</span>
                  <span className={styles.dot} aria-hidden="true">
                    ·
                  </span>
                  <span>{difficultyLabel(recipe.difficulty_level)}</span>
                </p>
                <RecipeFacts recipe={recipe} />

                {missing.length === 0 ? (
                  <p className={styles.ready}>Все продукты есть в холодильнике</p>
                ) : (
                  <div className={styles.missing}>
                    <span className={styles.missingLabel}>Докупить</span>
                    <ul className={styles.chips}>
                      {missing.map((name) => (
                        <li key={name} className={styles.chip}>
                          {name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <button
                  type="button"
                  className={styles.cart}
                  disabled={cartBusyId === recipe.id}
                  onClick={() => void handleCart(recipe.id)}
                >
                  {cartBusyId === recipe.id ? 'Собираем корзину…' : 'Собрать корзину ВкусВилл'}
                </button>

                {carts[recipe.id] ? (
                  typeof carts[recipe.id] === 'string' ? (
                    <p className={styles.cartError} role="alert">
                      {carts[recipe.id] as string}
                    </p>
                  ) : (
                    <div className={styles.cartResult}>
                      <p className={styles.cartMessage}>
                        {(carts[recipe.id] as CartLinkResponse).message}
                      </p>
                      {(carts[recipe.id] as CartLinkResponse).matched.length > 0 ? (
                        <ul className={styles.cartList}>
                          {(carts[recipe.id] as CartLinkResponse).matched.map((item) => (
                            <li key={item.ingredient}>
                              {item.product_name}
                              {item.quantity > 1 ? ` × ${item.quantity}` : ''}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {(carts[recipe.id] as CartLinkResponse).unmatched.length > 0 ? (
                        <p className={styles.cartUnmatched}>
                          Не нашлось: {(carts[recipe.id] as CartLinkResponse).unmatched.join(', ')}
                        </p>
                      ) : null}
                      {(carts[recipe.id] as CartLinkResponse).link ? (
                        <a
                          className={styles.cartLink}
                          href={(carts[recipe.id] as CartLinkResponse).link as string}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          Открыть корзину ВкусВилл
                        </a>
                      ) : null}
                    </div>
                  )
                ) : null}

                <Link to={recipePath(recipe.id)} className={styles.open}>
                  Открыть рецепт
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
