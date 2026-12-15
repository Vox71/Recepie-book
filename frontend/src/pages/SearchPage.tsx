import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { ApiError } from '../api/client';
import { searchRecipes } from '../api/recipes';
import type { RecipeDto } from '../api/recipes';
import { recipePath } from '../app/routes';
import RecipeFacts from '../components/recipe/RecipeFacts';
import { useAuth } from '../auth/AuthContext';
import styles from './SearchPage.module.css';

const PAGE_SIZE = 20;

/**
 * Search of the catalogue by recipe name and ingredients (`GET /recipes?search=`).
 *
 * The request runs on submit, not on every keystroke: the catalogue is large and the
 * endpoint is paginated, so the page appends the next page with "Показать ещё".
 */
export default function SearchPage() {
  const { token, logout } = useAuth();
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [results, setResults] = useState<RecipeDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const run = async (search: string, offset: number, append: boolean) => {
    if (!token || !search.trim()) {
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const page = await searchRecipes(
        token,
        { search: search.trim(), limit: PAGE_SIZE, offset },
        controller.signal,
      );
      if (controller.signal.aborted) {
        return;
      }
      setResults((current) => (append ? [...current, ...page] : page));
    } catch (cause) {
      if (controller.signal.aborted) {
        return;
      }
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      if (!append) {
        setResults([]);
      }
      setError(cause instanceof Error ? cause.message : 'Не удалось выполнить поиск');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const search = query.trim();
    if (!search) {
      setSubmitted('');
      setResults([]);
      setError(null);
      return;
    }
    setSubmitted(search);
    void run(search, 0, false);
  };

  const handleMore = () => {
    void run(submitted, results.length, true);
  };

  if (!token) {
    return null;
  }

  const hasMore = results.length > 0 && results.length % PAGE_SIZE === 0;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Поиск рецептов</h1>
        <p className={styles.lead}>
          Ищем по названию и ингредиентам. Регистр и «ё» не важны: «свекла» найдёт «Салат из
          свёклы».
        </p>
      </header>

      <form className={styles.form} role="search" onSubmit={handleSubmit}>
        <input
          className={styles.input}
          type="search"
          aria-label="Поиск рецептов"
          placeholder="Например, молоко или каша"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={200}
        />
        <button type="submit" className={styles.submit} disabled={loading}>
          Найти
        </button>
      </form>

      {error ? (
        <div className={styles.error} role="alert">
          <span>{error}</span>
          <button
            type="button"
            className={styles.retry}
            onClick={() => void run(submitted, 0, false)}
          >
            Повторить
          </button>
        </div>
      ) : null}

      {loading && results.length === 0 ? (
        <p className={styles.state} role="status">
          Ищем рецепты…
        </p>
      ) : null}

      {!submitted && !loading && !error ? (
        <p className={styles.state}>Введите запрос, чтобы найти рецепты.</p>
      ) : null}

      {submitted && !loading && !error && results.length === 0 ? (
        <p className={styles.state}>По запросу «{submitted}» ничего не найдено.</p>
      ) : null}

      {results.length > 0 ? (
        <ul className={styles.list}>
          {results.map((recipe) => (
            <li key={recipe.id} className={styles.item}>
              <h2 className={styles.itemTitle}>
                <Link to={recipePath(recipe.id)} className={styles.itemLink}>
                  {recipe.name}
                </Link>
              </h2>
              <p className={styles.ingredients}>{recipe.ingredients}</p>
              <RecipeFacts recipe={recipe} />
            </li>
          ))}
        </ul>
      ) : null}

      {hasMore ? (
        <button type="button" className={styles.more} disabled={loading} onClick={handleMore}>
          {loading ? 'Загружаем…' : 'Показать ещё'}
        </button>
      ) : null}
    </div>
  );
}
