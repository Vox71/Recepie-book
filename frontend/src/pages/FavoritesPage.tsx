import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { ApiError } from '../api/client';
import { listFavorites, removeFavorite } from '../api/favorites';
import type { RecipeDto } from '../api/recipes';
import { ROUTES, recipePath } from '../app/routes';
import RecipeFacts from '../components/recipe/RecipeFacts';
import { useAuth } from '../auth/AuthContext';
import styles from './FavoritesPage.module.css';

/**
 * Favourites of the token owner: the list behind `GET /favorite_recipes`.
 *
 * Removing a row updates the list without a reload; a failed removal keeps the row and
 * reports the error, so the screen never shows a state the server does not have.
 */
export default function FavoritesPage() {
  const { token, logout } = useAuth();
  const [recipes, setRecipes] = useState<RecipeDto[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!token) {
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const data = await listFavorites(token, signal);
        if (!signal.aborted) {
          setRecipes(data);
        }
      } catch (cause) {
        if (signal.aborted) {
          return;
        }
        if (cause instanceof ApiError && cause.status === 401) {
          logout();
          return;
        }
        setRecipes(null);
        setError(cause instanceof Error ? cause.message : 'Не удалось загрузить избранное');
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

  const handleRemove = async (recipeId: number) => {
    if (!token) {
      return;
    }
    setRemovingId(recipeId);
    setRemoveError(null);
    try {
      await removeFavorite(token, recipeId);
      setRecipes((current) => (current ?? []).filter((recipe) => recipe.id !== recipeId));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      setRemoveError('Не удалось убрать рецепт из избранного. Попробуйте ещё раз.');
    } finally {
      setRemovingId(null);
    }
  };

  if (!token) {
    return null;
  }

  if (loading && recipes === null) {
    return (
      <div className={styles.page}>
        <p className={styles.state} role="status">
          Загружаем избранное…
        </p>
      </div>
    );
  }

  if (error || recipes === null) {
    return (
      <div className={styles.page}>
        <div className={styles.error} role="alert">
          <span>{error ?? 'Избранное недоступно'}</span>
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
        <h1 className={styles.title}>Избранное</h1>
        <p className={styles.lead}>
          Рецепты, которые вы сохранили. Отсюда их можно открыть или убрать.
        </p>
      </header>

      {removeError ? (
        <p className={styles.removeError} role="alert">
          {removeError}
        </p>
      ) : null}

      {recipes.length === 0 ? (
        <section className={styles.empty} aria-labelledby="favorites-empty">
          <h2 id="favorites-empty" className={styles.emptyTitle}>
            Пока ничего не сохранено
          </h2>
          <p className={styles.emptyText}>
            Найдите рецепт через поиск и добавьте его в избранное на странице рецепта.
          </p>
          <Link to={ROUTES.search} className={styles.emptyLink}>
            Перейти к поиску
          </Link>
        </section>
      ) : (
        <ul className={styles.list}>
          {recipes.map((recipe) => (
            <li key={recipe.id} className={styles.item}>
              <div>
                <h2 className={styles.itemTitle}>
                  <Link to={recipePath(recipe.id)} className={styles.itemLink}>
                    {recipe.name}
                  </Link>
                </h2>
                <p className={styles.ingredients}>{recipe.ingredients}</p>
                <RecipeFacts recipe={recipe} />
              </div>
              <button
                type="button"
                className={styles.remove}
                disabled={removingId === recipe.id}
                onClick={() => void handleRemove(recipe.id)}
              >
                {removingId === recipe.id ? 'Убираем…' : 'Убрать'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
