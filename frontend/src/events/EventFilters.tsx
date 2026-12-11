import type { FormEvent } from 'react';
import { Button, Field } from '../ui';
import { FILTER_LABELS, type FilterErrors, type FilterField, type FilterValues } from './filters';

export function filterInputId(field: FilterField): string {
  return `filter-${field}`;
}

interface EventFiltersProps {
  values: FilterValues;
  errors: FilterErrors;
  onChange(field: FilterField, value: string): void;
  onApply(): void;
  onClear(): void;
}

/** The filter form. Stays editable while a search runs, so a newer search can replace it. */
export function EventFilters({ values, errors, onChange, onApply, onClear }: EventFiltersProps) {
  const field = (name: FilterField, input: { type?: string; inputMode?: 'decimal'; placeholder?: string } = {}) => (
    <Field
      label={FILTER_LABELS[name]}
      id={filterInputId(name)}
      name={name}
      value={values[name]}
      error={errors[name]}
      onChange={(event) => onChange(name, event.target.value)}
      {...input}
    />
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    onApply();
  }

  return (
    <form
      role="search"
      aria-label="Filter events"
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-4 rounded-md border border-slate-200 p-4"
    >
      <h2 className="text-lg font-semibold text-slate-900">Filters</h2>
      {field('name')}
      {field('venue')}
      {field('category')}
      <div className="grid grid-cols-2 gap-3">
        {field('from', { type: 'date' })}
        {field('to', { type: 'date' })}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {field('minPrice', { inputMode: 'decimal', placeholder: '0' })}
        {field('maxPrice', { inputMode: 'decimal', placeholder: '1499.50' })}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit">Apply filters</Button>
        <Button type="button" variant="secondary" onClick={onClear}>
          Clear filters
        </Button>
      </div>
    </form>
  );
}
