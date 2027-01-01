"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

export type ComboboxOption = {
  id: string;
  label: string;
};

export function SearchCombobox({
  id,
  label,
  value,
  placeholder,
  options,
  emptyLabel,
  invalid,
  describedBy,
  unfinished,
  onQueryChange,
  onSelect,
}: {
  /** What is written here has not been chosen, so it is not saved. */
  unfinished?: boolean;
  id: string;
  label: string;
  value: string;
  placeholder: string;
  options: ComboboxOption[];
  emptyLabel?: string | null;
  invalid?: boolean;
  describedBy?: string;
  onQueryChange: (query: string) => void;
  onSelect: (option: ComboboxOption) => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => {
    const next = [...options];
    if (emptyLabel) next.push({ id: "__custom__", label: emptyLabel });
    return next;
  }, [options, emptyLabel]);
  const activeIndex = Math.min(active, Math.max(items.length - 1, 0));

  useEffect(() => {
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, []);

  function choose(index: number) {
    const option = items[index];
    if (!option) return;
    onSelect(option);
    setOpen(false);
  }

  return (
    <div className="ex-combobox" ref={rootRef}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[activeIndex] ? `${listId}-${activeIndex}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        data-unfinished={unfinished || undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onQueryChange(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActive(Math.min(activeIndex + 1, Math.max(items.length - 1, 0)));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive(Math.max(activeIndex - 1, 0));
          } else if (event.key === "Enter" && open && items[activeIndex]) {
            event.preventDefault();
            choose(activeIndex);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open && value.trim() && items.length === 0 ? <p className="ex-field-note">No lo encontramos. Revisa cómo está escrito.</p> : null}
      {open && items.length > 0 ? (
        <ul id={listId} className="ex-combobox-list" role="listbox">
          {items.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={index === activeIndex ? "active" : undefined}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(index);
              }}
            >
              {option.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
