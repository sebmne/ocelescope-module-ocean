import { Button } from "@r4pm/components/ui";
import { UploadIcon } from "lucide-react";
import { type DragEvent, useRef, useState } from "react";

interface FilePickerProps {
  label: string;
  /** As for a file input. Dropped files can be of any kind. */
  accept: string;
  /** The name of the chosen file. */
  fileName?: string;
  loading?: boolean;
  onChange: (file: File) => void;
}

// Chooses a file, or takes one that is dropped on it.
export default function FilePicker({
  label,
  accept,
  fileName,
  loading,
  onChange,
}: FilePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const [isOver, setIsOver] = useState(false);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setIsOver(false);
    const file = event.dataTransfer.files[0];
    if (file && !loading) onChange(file);
  };

  return (
    <>
      <Button
        variant={isOver ? "soft" : "surface"}
        color={isOver ? undefined : "gray"}
        size="3"
        loading={loading}
        title={fileName}
        style={{ width: "100%", outline: "1px dashed var(--gray-8)", boxShadow: "none" }}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          // Without this, the browser opens the file.
          event.preventDefault();
          setIsOver(true);
        }}
        onDragLeave={() => setIsOver(false)}
        onDrop={drop}
      >
        <UploadIcon size={16} />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {fileName ?? label}
        </span>
      </Button>
      <input
        ref={input}
        type="file"
        accept={accept}
        aria-label={label}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Choosing the same file again is a change too.
          event.target.value = "";
          if (file) onChange(file);
        }}
      />
    </>
  );
}
