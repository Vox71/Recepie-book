import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { ApiError } from '../api/client';
import type { RecipeDto } from '../api/recipes';
import {
  createUserRecipe,
  deleteUserRecipe,
  listUserRecipes,
  updateUserRecipe,
} from '../api/userRecipes';
import type { UserRecipeIngredientInput } from '../api/userRecipes';
import { recipePath } from '../app/routes';
import RecipeFacts from '../components/recipe/RecipeFacts';
import { useAuth } from '../auth/AuthContext';
import styles from './MyRecipesPage.module.css';

interface IngredientRow {
  name: string;
  grams: string;
}

const EMPTY_ROW: IngredientRow = { name: '', grams: '' };

function gramsOf(recipe: RecipeDto, name: string): string {
  const ingredient = recipe.ingredient_list.find((item) => item.name === name);
  const value = ingredient?.quantity_value;
  if (value === null || value === undefined) {
    return '';
  }
  return String(value);
}

/**
 * Own recipes: create, edit and delete through `/profile/recipes` (sprint 5, task 6).
 *
 * Ingredients are entered in grams — that is what the server stores as
 * `quantity_value` with the unit «г», so portions, the allergen filter and the
 * Vkusvill cart work for these recipes exactly as for imported ones.
 */
export default function MyRecipesPage() {
  const { token, logout } = useAuth();
  const [recipes, setRecipes] = useState<RecipeDto[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [instructions, setInstructions] = useState('');
  const [servings, setServings] = useState('');
  const [minutes, setMinutes] = useState('');
  const [rows, setRows] = useState<IngredientRow[]>([{ ...EMPTY_ROW }]);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!token) {
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const data = await listUserRecipes(token, signal);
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
        setError(cause instanceof Error ? cause.message : 'Не удалось загрузить рецепты');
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

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setInstructions('');
    setServings('');
    setMinutes('');
    setRows([{ ...EMPTY_ROW }]);
    setFormError(null);
  };

  const startEdit = (recipe: RecipeDto) => {
    setEditingId(recipe.id);
    setName(recipe.name);
    setInstructions(recipe.instructions ?? '');
    setServings(recipe.servings === null ? '' : String(recipe.servings));
    setMinutes(recipe.cooking_time_minutes === null ? '' : String(recipe.cooking_time_minutes));
    setRows(
      recipe.ingredient_list.length === 0
        ? [{ ...EMPTY_ROW }]
        : recipe.ingredient_list.map((item) => ({
            name: item.name,
            grams: gramsOf(recipe, item.name),
          })),
    );
    setFormError(null);
  };

  const handleRow = (index: number, field: keyof IngredientRow, value: string) => {
    setRows((current) =>
      current.map((row, position) => (position === index ? { ...row, [field]: value } : row)),
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      return;
    }
    const ingredients: UserRecipeIngredientInput[] = rows
      .filter((row) => row.name.trim() !== '')
      .map((row) => ({ name: row.name.trim(), grams: Number(row.grams) }));
    const invalid =
      ingredients.length === 0 ||
      ingredients.some((item) => !Number.isFinite(item.grams) || item.grams <= 0);
    if (!name.trim()) {
      setFormError('Введите название рецепта.');
      return;
    }
    if (invalid) {
      setFormError('Добавьте хотя бы один ингредиент и укажите граммы больше нуля.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const input = {
        name: name.trim(),
        ingredients,
        instructions: instructions.trim() || null,
        servings: servings.trim() ? Number(servings) : null,
        cooking_time_minutes: minutes.trim() ? Number(minutes) : null,
      };
      if (editingId === null) {
        await createUserRecipe(token, input);
      } else {
        await updateUserRecipe(token, editingId, input);
      }
      resetForm();
      setReloadKey((value) => value + 1);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      setFormError(
        cause instanceof ApiError && cause.status === 400
          ? 'Сервер отклонил рецепт: проверьте название и граммы.'
          : 'Не удалось сохранить рецепт.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (recipeId: number) => {
    if (!token) {
      return;
    }
    setBusyId(recipeId);
    setFormError(null);
    try {
      await deleteUserRecipe(token, recipeId);
      setRecipes((current) => (current ?? []).filter((recipe) => recipe.id !== recipeId));
      if (editingId === recipeId) {
        resetForm();
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        logout();
        return;
      }
      setFormError('Не удалось удалить рецепт.');
    } finally {
      setBusyId(null);
    }
  };

  if (!token) {
    return null;
  }

  if (loading && recipes === null) {
    return (
      <div className={styles.page}>
        <p className={styles.state} role="status">
          Загружаем ваши рецепты…
        </p>
      </div>
    );
  }

  if (error || recipes === null) {
    return (
      <div className={styles.page}>
        <div className={styles.error} role="alert">
          <span>{error ?? 'Рецепты недоступны'}</span>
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
        <h1 className={styles.title}>Мои рецепты</h1>
        <p className={styles.lead}>
          Свои блюда с ингредиентами в граммах. Они видны в общем поиске, а менять их можете только
          вы.
        </p>
      </header>

      <div className={styles.layout}>
        <section className={styles.listBlock} aria-labelledby="own-recipes">
          <h2 id="own-recipes" className={styles.blockTitle}>
            Сохранённые рецепты
          </h2>
          {recipes.length === 0 ? (
            <p className={styles.empty}>Пока нет своих рецептов — добавьте первый справа.</p>
          ) : (
            <ul className={styles.list}>
              {recipes.map((recipe) => (
                <li key={recipe.id} className={styles.item}>
                  <div>
                    <Link to={recipePath(recipe.id)} className={styles.itemLink}>
                      {recipe.name}
                    </Link>
                    <RecipeFacts recipe={recipe} />
                  </div>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.smallButton}
                      onClick={() => startEdit(recipe)}
                    >
                      Изменить
                    </button>
                    <button
                      type="button"
                      className={styles.smallButton}
                      disabled={busyId === recipe.id}
                      onClick={() => void handleDelete(recipe.id)}
                    >
                      {busyId === recipe.id ? 'Удаляем…' : 'Удалить'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.formBlock} aria-labelledby="recipe-form-heading">
          <h2 id="recipe-form-heading" className={styles.blockTitle}>
            {editingId === null ? 'Новый рецепт' : 'Редактирование'}
          </h2>
          <form className={styles.form} onSubmit={(event) => void handleSubmit(event)}>
            <label className={styles.field}>
              <span className={styles.caption}>Название</span>
              <input
                className={styles.input}
                type="text"
                maxLength={200}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>

            <fieldset className={styles.ingredients}>
              <legend className={styles.caption}>Ингредиенты, граммы</legend>
              <p className={styles.ingredientsHint}>
                Название можно ввести любое: если продукта ещё нет в каталоге, он сохранится как
                новый ингредиент этого рецепта.
              </p>
              {rows.map((row, index) => (
                <div key={index} className={styles.ingredientRow}>
                  <input
                    className={styles.input}
                    type="text"
                    aria-label={`Продукт ${index + 1}`}
                    placeholder="Продукт"
                    value={row.name}
                    onChange={(event) => handleRow(index, 'name', event.target.value)}
                  />
                  <input
                    className={styles.grams}
                    type="number"
                    aria-label={`Граммы ${index + 1}`}
                    min={1}
                    step={1}
                    placeholder="г"
                    value={row.grams}
                    onChange={(event) => handleRow(index, 'grams', event.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.removeIngredient}
                    aria-label={`Удалить продукт ${index + 1}`}
                    disabled={rows.length === 1}
                    onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={styles.addIngredient}
                onClick={() => setRows((current) => [...current, { ...EMPTY_ROW }])}
              >
                Добавить продукт
              </button>
            </fieldset>

            <label className={styles.field}>
              <span className={styles.caption}>Инструкция</span>
              <textarea
                className={styles.textarea}
                rows={3}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
              />
            </label>

            <div className={styles.pair}>
              <label className={styles.field}>
                <span className={styles.caption}>Порции</span>
                <input
                  className={styles.input}
                  type="number"
                  min={1}
                  max={100}
                  value={servings}
                  onChange={(event) => setServings(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.caption}>Время, мин</span>
                <input
                  className={styles.input}
                  type="number"
                  min={1}
                  max={1440}
                  value={minutes}
                  onChange={(event) => setMinutes(event.target.value)}
                />
              </label>
            </div>

            {formError ? (
              <p className={styles.formError} role="alert">
                {formError}
              </p>
            ) : null}

            <div className={styles.formActions}>
              {editingId !== null ? (
                <button type="button" className={styles.cancel} onClick={resetForm}>
                  Отмена
                </button>
              ) : null}
              <button type="submit" className={styles.submit} disabled={saving}>
                {saving ? 'Сохраняем…' : editingId === null ? 'Добавить рецепт' : 'Сохранить'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
