import { IconButton } from "@r4pm/components/ui";
import { XIcon } from "lucide-react";

interface RemoveButtonProps {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}

export default function RemoveButton({ label, disabled, onClick }: RemoveButtonProps) {
  return (
    <IconButton
      variant="ghost"
      color="gray"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <XIcon size={16} />
    </IconButton>
  );
}
