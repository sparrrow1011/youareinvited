'use client';

import type { MealDish } from '@/lib/api';

export type MealChoices = Record<string, number>;

export const mealsChosen = (choices: MealChoices) => Object.values(choices).reduce((sum, n) => sum + n, 0);

export const sameMeals = (a: MealChoices, b: MealChoices) =>
  [...Object.keys(a), ...Object.keys(b)].every((id) => (a[id] || 0) === (b[id] || 0));

interface MealPickerProps {
  menu: MealDish[];
  choices: MealChoices;
  /** How many people are coming: one meal each. */
  people: number;
  disabled?: boolean;
  onChange: (choices: MealChoices) => void;
}

/** One person taps a dish; a party sets how many of each dish they want. */
export default function MealPicker({ menu, choices, people, disabled = false, onChange }: MealPickerProps) {
  const chosen = mealsChosen(choices);
  const single = people === 1 && chosen <= 1;
  const change = (id: string, count: number) => {
    const next = { ...choices, [id]: count };
    if (count <= 0) delete next[id];
    onChange(next);
  };

  return (
    <div className="gp-meals" role="group" aria-labelledby="gp-meals-h">
      <div className="gp-meals-hd">
        <b id="gp-meals-h">{people === 1 ? 'Choose your meal' : 'Choose your meals'}</b>
        {!single && <small aria-live="polite">{chosen} of {people} chosen</small>}
      </div>
      {menu.map((dish) => {
        const count = choices[dish.id] || 0;
        const text = (
          <span className="gp-meal-t">
            <b>{dish.name}</b>
            {dish.description && <small>{dish.description}</small>}
          </span>
        );
        return single ? (
          <button
            key={dish.id}
            type="button"
            className={`gp-meal${count ? ' on' : ''}`}
            aria-pressed={count > 0}
            disabled={disabled}
            onClick={() => onChange(count ? {} : { [dish.id]: 1 })}
          >
            {text}
            <span className="material-symbols-outlined ms" aria-hidden="true">
              {count ? 'check_circle' : 'radio_button_unchecked'}
            </span>
          </button>
        ) : (
          <div key={dish.id} className={`gp-meal${count ? ' on' : ''}`}>
            {text}
            <div className="gp-qty">
              <button type="button" aria-label={`One fewer ${dish.name}`} disabled={disabled || count === 0}
                onClick={() => change(dish.id, count - 1)}>
                <span className="material-symbols-outlined ms" aria-hidden="true">remove</span>
              </button>
              <span>{count}</span>
              <button type="button" aria-label={`One more ${dish.name}`} disabled={disabled || chosen >= people}
                onClick={() => change(dish.id, count + 1)}>
                <span className="material-symbols-outlined ms" aria-hidden="true">add</span>
              </button>
            </div>
          </div>
        );
      })}
      {chosen > people && (
        <p className="gp-err" role="alert">
          That&rsquo;s {chosen} meals for {people} {people === 1 ? 'person' : 'people'}. Take {chosen - people} off.
        </p>
      )}
    </div>
  );
}
