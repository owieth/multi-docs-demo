import { HEX_COLOR } from '@/lib/constants';
import { useState } from 'react';

interface ColorFieldProps {
  id: string;
  label: string;
  pickerLabel: string;
  value: string;
  onChange: (value: string) => void;
}

export function ColorField({
  id,
  label,
  pickerLabel,
  value,
  onChange,
}: ColorFieldProps) {
  const [invalidText, setInvalidText] = useState<string | null>(null);
  const [showError, setShowError] = useState(false);
  const errorId = `${id}-error`;

  function applyColor(color: string) {
    setInvalidText(null);
    setShowError(false);
    onChange(color);
  }

  function handleTextChange(text: string) {
    const color = text.trim();
    if (HEX_COLOR.test(color)) {
      applyColor(color);
    } else {
      setInvalidText(text);
    }
  }

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-medium text-zinc-100"
      >
        {label}
      </label>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={pickerLabel}
          value={value}
          onChange={e => applyColor(e.target.value)}
          className="size-10 cursor-pointer rounded border border-zinc-600"
        />
        <input
          id={id}
          type="text"
          value={invalidText ?? value}
          onChange={e => handleTextChange(e.target.value)}
          onBlur={() => setShowError(invalidText !== null)}
          aria-invalid={showError}
          aria-describedby={showError ? errorId : undefined}
          className="w-full min-w-0 flex-1 rounded-md border border-zinc-600 bg-zinc-900 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-cyan-300 focus:outline-none focus:ring-1 focus:ring-cyan-300 aria-invalid:border-red-500"
        />
      </div>
      {showError && (
        <p
          id={errorId}
          role="alert"
          className="mt-2 text-xs text-pretty text-red-300"
        >
          Enter # and six hex digits. Still using {value}.
        </p>
      )}
    </div>
  );
}
