import * as React from "react";

import { cn } from "@/lib/utils";
import { useReadOnly } from "@/components/ReadOnlyBoundary";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input"> & { "data-readonly-allow"?: boolean }>(
  ({ className, type, ...props }, ref) => {
    const readOnly = useReadOnly();
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className,
        )}
        ref={ref}
        {...props}
        disabled={props.disabled || (readOnly && !props["data-readonly-allow"])}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
