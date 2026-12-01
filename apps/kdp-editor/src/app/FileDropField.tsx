import { useState } from "react";

interface FileDropFieldProps {
  inputLabel: string;
  accept: string;
  disabled?: boolean;
  title: string;
  hint: string;
  onFile: (file: File) => void;
  onInputKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
}

export function FileDropField({
  inputLabel,
  accept,
  disabled,
  title,
  hint,
  onFile,
  onInputKeyDown,
}: FileDropFieldProps) {
  const [dragging, setDragging] = useState(false);

  return (
    <label
      className={`file-drop-field${dragging ? " dragging" : ""}${disabled ? " disabled" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        const file = event.dataTransfer.files?.[0];
        if (file) onFile(file);
      }}
    >
      <input
        className="file-drop-input"
        type="file"
        aria-label={inputLabel}
        accept={accept}
        disabled={disabled}
        onKeyDown={onInputKeyDown}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onFile(file);
        }}
      />
      <span className="file-drop-icon" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M12 17V4" />
          <path d="M7 9l5-5 5 5" />
          <path d="M4 20h16" />
        </svg>
      </span>
      <span className="file-drop-text">
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
    </label>
  );
}
