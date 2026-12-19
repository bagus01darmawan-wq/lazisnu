export interface OptionListItem<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export function OptionList<T extends string>({ options, value, onChange, ariaLabel }: {
  options: Array<OptionListItem<T>>;
  value: T | null;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="option-list" role="radiogroup" aria-label={ariaLabel}>
      {options.map(option => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value}
          className={'option-item' + (value === option.value ? ' selected' : '')}
          onClick={() => onChange(option.value)}>
          <span className="option-radio" aria-hidden="true" />
          <span className="option-text">
            <span>{option.label}</span>
            {option.hint && <small>{option.hint}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}
