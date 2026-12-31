import { type ComponentProps, useId } from "react";
import { Input } from "@/components/ui/input";

type Props = ComponentProps<typeof Input> & { label: string };

export function Field({ label, className, ...props }: Props) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <Input id={id} {...props} />
    </div>
  );
}
