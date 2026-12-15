import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { RecipeDto } from '../api/recipes';
import RecipeFacts from '../components/recipe/RecipeFacts';

function recipe(overrides: Partial<RecipeDto> = {}): RecipeDto {
  return {
    id: 1,
    name: 'Суп',
    ingredients: 'вода — 1 л',
    ingredient_list: [],
    instructions: null,
    difficulty_level: null,
    source_url: null,
    cooking_time_minutes: null,
    servings: null,
    steps: [],
    nutrition: null,
    ...overrides,
  };
}

describe('recipe facts', () => {
  it('shows total nutrition and the number of steps', () => {
    render(
      <RecipeFacts
        recipe={recipe({
          instructions: 'Сварить.',
          steps: [
            { number: 1, text: 'Налить воду', image_url: null },
            { number: 2, text: 'Вскипятить', image_url: null },
          ],
          nutrition: {
            calories_total: 1200,
            protein_total: 50,
            fat_total: 30,
            carbs_total: 150,
            calories_per_100g: 100,
            protein_per_100g: 4,
            fat_per_100g: 2,
            carbs_per_100g: 12,
            source: 'povarenok',
          },
        })}
      />,
    );

    expect(screen.getByText(/КБЖУ на всё блюдо/)).toHaveTextContent(/1\s*200/);
    expect(screen.getByText('Расписанный рецепт: 2 шага')).toBeInTheDocument();
  });

  it('falls back to per-100g nutrition and plain instructions', () => {
    render(
      <RecipeFacts
        recipe={recipe({
          instructions: 'Смешать.',
          nutrition: {
            calories_total: null,
            protein_total: null,
            fat_total: null,
            carbs_total: null,
            calories_per_100g: 100,
            protein_per_100g: 4,
            fat_per_100g: 2,
            carbs_per_100g: 12,
            source: 'povarenok',
          },
        })}
      />,
    );

    expect(screen.getByText(/КБЖУ на 100 г/)).toBeInTheDocument();
    expect(screen.getByText('Расписанный рецепт: есть инструкция')).toBeInTheDocument();
  });

  it('marks a recipe without nutrition and instructions', () => {
    render(<RecipeFacts recipe={recipe()} />);

    expect(screen.getByText('КБЖУ не указано')).toBeInTheDocument();
    expect(screen.getByText('Без инструкции')).toBeInTheDocument();
  });
});
