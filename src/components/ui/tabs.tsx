"use client";

import { useId, useRef } from "react";
import { cn } from "./cn";

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly T[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const id = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function move(index: number, delta: number) {
    const next = (index + delta + items.length) % items.length;
    onChange(items[next]);
    refs.current[next]?.focus();
  }

  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 rounded-full bg-sunken p-1">
      {items.map((item, index) => {
        const selected = item === value;
        return (
          <button
            key={item}
            ref={(node) => { refs.current[index] = node; }}
            type="button"
            role="tab"
            id={`${id}-${item}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className={cn(
              "rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors",
              selected ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink",
            )}
            onClick={() => onChange(item)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") { event.preventDefault(); move(index, 1); }
              if (event.key === "ArrowLeft") { event.preventDefault(); move(index, -1); }
            }}
          >
            {item}
          </button>
        );
      })}
    </div>
  );
}
