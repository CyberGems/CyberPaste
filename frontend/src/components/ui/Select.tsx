import { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useTranslation } from 'react-i18next';

export interface SelectOption {
  label: string;
  value: string;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}

export function Select({
  value,
  onChange,
  options,
  placeholder,
  className,
  disabled,
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: SelectProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: ReturnType<typeof setTimeout> | null }>({
    buffer: '',
    timer: null,
  });
  const listboxId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    // Only reseat the active option when the list opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleSelect = (newValue: string) => {
    onChange(newValue);
    setIsOpen(false);
  };

  const handleSelectIndex = (index: number) => {
    const option = options[index];
    if (option) handleSelect(option.value);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || options.length === 0) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(
          selectedIndex >= 0
            ? (selectedIndex + delta + options.length) % options.length
            : delta > 0
              ? 0
              : options.length - 1
        );
      } else {
        setActiveIndex((prev) => (prev + delta + options.length) % options.length);
      }
      return;
    }

    if (!isOpen) return;

    if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleSelectIndex(activeIndex);
    } else if (event.key === 'Escape') {
      // preventDefault also tells host windows (Settings) not to treat this
      // Escape as their own close shortcut.
      event.preventDefault();
      setIsOpen(false);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const state = typeaheadRef.current;
      state.buffer += event.key.toLowerCase();
      if (state.timer) clearTimeout(state.timer);
      state.timer = setTimeout(() => {
        state.buffer = '';
        state.timer = null;
      }, 500);
      const match = options.findIndex((opt) => opt.label.toLowerCase().startsWith(state.buffer));
      if (match >= 0) setActiveIndex(match);
    }
  };

  return (
    <div
      className={twMerge('relative w-full', className)}
      ref={containerRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOpen(false);
        }
      }}
    >
      <button
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={isOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        onClick={() => !disabled && setIsOpen(!isOpen)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        className={clsx(
          'flex w-full items-center justify-between rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          disabled && 'cursor-not-allowed opacity-50',
          isOpen && 'border-ring'
        )}
      >
        <span className={clsx('min-w-0 truncate', !selectedOption && 'text-muted-foreground')}>
          {selectedOption ? selectedOption.label : placeholder || t('common.select')}
        </span>
        <ChevronDown
          size={12}
          aria-hidden="true"
          className={clsx(
            'ml-2 shrink-0 text-muted-foreground opacity-50 transition-transform duration-200',
            isOpen && 'rotate-180'
          )}
        />
      </button>

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={id}
          className="absolute left-0 top-full z-50 mt-1 w-full overflow-hidden rounded-[6px] border border-border bg-popover text-popover-foreground shadow-lg duration-100 animate-in fade-in-0 zoom-in-95"
        >
          <div className="max-h-60 overflow-y-auto py-1">
            {options.map((option, index) => (
              <div
                key={option.value}
                id={optionId(index)}
                role="option"
                aria-selected={option.value === value}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleSelect(option.value)}
                className={clsx(
                  'relative flex w-full cursor-default select-none items-center py-1.5 pl-3 pr-8 text-[12px] transition-colors hover:bg-accent hover:text-accent-foreground',
                  index === activeIndex && 'bg-accent text-accent-foreground',
                  option.value === value && 'font-medium'
                )}
              >
                <span className="truncate">{option.label}</span>
                {option.value === value && (
                  <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
                    <Check size={14} className="text-accent-foreground" />
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
