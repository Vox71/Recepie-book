import type { RecipeDto, RecipeNutritionDto } from '../../api/recipes';
import styles from './RecipeFacts.module.css';

interface RecipeFactsProps {
  recipe: RecipeDto;
}

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return '—';
  }
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value);
}

function nutritionLine(nutrition: RecipeNutritionDto | null): string {
  if (!nutrition) {
    return 'КБЖУ не указано';
  }
  const total = [
    nutrition.calories_total,
    nutrition.protein_total,
    nutrition.fat_total,
    nutrition.carbs_total,
  ].some((value) => value !== null);
  const basis = total ? 'на всё блюдо' : 'на 100 г';
  const [calories, protein, fat, carbs] = total
    ? [
        nutrition.calories_total,
        nutrition.protein_total,
        nutrition.fat_total,
        nutrition.carbs_total,
      ]
    : [
        nutrition.calories_per_100g,
        nutrition.protein_per_100g,
        nutrition.fat_per_100g,
        nutrition.carbs_per_100g,
      ];
  if ([calories, protein, fat, carbs].every((value) => value === null)) {
    return 'КБЖУ не указано';
  }
  return `КБЖУ ${basis}: ${formatNumber(calories)} ккал · Б ${formatNumber(protein)} г · Ж ${formatNumber(fat)} г · У ${formatNumber(carbs)} г`;
}

function stepsLabel(count: number): string {
  if (count % 10 === 1 && count % 100 !== 11) {
    return 'шаг';
  }
  if ([2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100)) {
    return 'шага';
  }
  return 'шагов';
}

function detailLine(recipe: RecipeDto): { text: string; complete: boolean } {
  const stepCount = recipe.steps?.length ?? 0;
  if (stepCount > 0) {
    return { text: `Расписанный рецепт: ${stepCount} ${stepsLabel(stepCount)}`, complete: true };
  }
  if (recipe.instructions?.trim()) {
    return { text: 'Расписанный рецепт: есть инструкция', complete: true };
  }
  return { text: 'Без инструкции', complete: false };
}

/** Compact nutrition and detail facts shared by every recipe list screen. */
export default function RecipeFacts({ recipe }: RecipeFactsProps) {
  const detail = detailLine(recipe);
  return (
    <div className={styles.facts}>
      <p className={styles.nutrition}>{nutritionLine(recipe.nutrition)}</p>
      <p className={styles.detail} data-complete={detail.complete}>
        {detail.text}
      </p>
    </div>
  );
}
