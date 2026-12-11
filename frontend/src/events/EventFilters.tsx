import { Search, SlidersHorizontal } from 'lucide-react';
import type { FormEvent } from 'react';
import { Button, Field } from '../ui';
import { FILTER_LABELS, type FilterErrors, type FilterField, type FilterValues } from './filters';

export function filterInputId(field: FilterField): string {
  return `filter-${field}`;
}

/** Every filter except Name. On narrow screens these collapse behind More filters. */
export const ADVANCED_FILTERS: readonly FilterField[] = ['venue', 'category', 'from', 'to', 'minPrice', 'maxPrice'];

const PANEL_ID = 'event-filters-panel';

interface EventFiltersProps {
  values: FilterValues;
  errors: FilterErrors;
  /** Whether the advanced filters are open on narrow screens. Wider screens always show them. */
  expanded: boolean;
  /** How many advanced filters the current results use, shown on More filters while collapsed. */
  appliedAdvanced: number;
  onToggle(): void;
  onChange(field: FilterField, value: string): void;
  onApply(): void;
  onClear(): void;
}

/**
 * The filter form. Stays editable while a search runs, so a newer search can replace it.
 *
 * Layout: below md, Name and the buttons show and the other filters open with More filters
 * (collapsing only hides them with CSS, so typed values are kept). From md every filter shows.
 */
export function EventFilters({ values, errors, expanded, appliedAdvanced, onToggle, onChange, onApply, onClear }: EventFiltersProps) {
  const field = (
    name: FilterField,
    className: string,
    input: { type?: string; inputMode?: 'decimal'; placeholder?: string } = {},
  ) => (
    <Field
      label={FILTER_LABELS[name]}
      id={filterInputId(name)}
      name={name}
      value={values[name]}
      error={errors[name]}
      autoComplete="off"
      className={className}
      inputClassName="max-md:min-h-12"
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
      className="grid grid-cols-2 items-end gap-x-3.5 gap-y-3 rounded-2xl border border-line bg-paper p-3 max-[359px]:grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:p-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
    >
      <Field
        label={FILTER_LABELS.name}
        id={filterInputId('name')}
        name="name"
        value={values.name}
        error={errors.name}
        autoComplete="off"
        placeholder="Search by event name…"
        leading={<Search className="size-5" />}
        className="col-span-full lg:col-span-1"
        inputClassName="text-[17px] max-md:min-h-12"
        onChange={(event) => onChange('name', event.target.value)}
      />

      <Button
        type="button"
        variant="secondary"
        aria-expanded={expanded}
        aria-controls={PANEL_ID}
        aria-describedby={appliedAdvanced > 0 ? 'more-filters-applied' : undefined}
        onClick={onToggle}
        className={`max-md:min-h-12 md:hidden ${expanded ? 'border-ink-900 bg-page' : ''}`}
      >
        <SlidersHorizontal aria-hidden="true" className="size-[18px]" />
        More filters
        {appliedAdvanced > 0 && (
          <span aria-hidden="true" className="inline-grid h-[22px] min-w-[22px] place-items-center rounded-full bg-ink-900 px-1.5 text-[13px] font-bold text-paper">
            {appliedAdvanced}
          </span>
        )}
      </Button>
      {appliedAdvanced > 0 && (
        <span id="more-filters-applied" className="sr-only">
          {appliedAdvanced === 1 ? '1 filter applied' : `${appliedAdvanced} filters applied`}
        </span>
      )}

      {/* `contents` lets the panel's fields sit in the form's grid; collapsed, it's hidden below md only. */}
      <div id={PANEL_ID} className={expanded ? 'contents' : 'contents max-md:hidden'}>
        {field('venue', 'col-span-full md:col-span-1 md:col-start-1 md:row-start-2 lg:col-start-2 lg:row-start-1', { placeholder: 'Any venue…' })}
        {field('category', 'col-span-full md:col-span-1 md:col-start-2 md:row-start-2 lg:col-start-3 lg:row-start-1', { placeholder: 'Any category…' })}
        <div className="col-span-full grid grid-cols-2 gap-3.5 md:col-span-2 md:col-start-1 md:row-start-3 lg:col-span-1 lg:row-start-2">
          {field('from', '', { type: 'date' })}
          {field('to', '', { type: 'date' })}
        </div>
        {field('minPrice', 'max-[359px]:col-span-full md:col-start-1 md:row-start-4 lg:col-start-2 lg:row-start-2', { inputMode: 'decimal', placeholder: '0' })}
        {field('maxPrice', 'max-[359px]:col-span-full md:col-start-2 md:row-start-4 lg:col-start-3 lg:row-start-2', { inputMode: 'decimal', placeholder: '1499.50' })}
      </div>

      <Button type="submit" variant="ink" className="max-md:min-h-12 md:col-start-3 md:row-start-2 lg:col-start-4 lg:row-start-1">
        Apply filters
      </Button>
      <Button
        type="button"
        variant="secondary"
        onClick={onClear}
        className={`max-md:min-h-12 md:col-start-3 md:row-start-3 lg:col-start-4 lg:row-start-2 ${expanded ? '' : 'max-md:hidden'}`}
      >
        Clear filters
      </Button>
    </form>
  );
}
