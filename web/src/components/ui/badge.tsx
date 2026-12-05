import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium leading-4 whitespace-nowrap',
  {
    variants: {
      variant: {
        neutral: 'border-borderHairline bg-surfaceSubtle text-inkMuted',
        accent: 'border-accentBorder bg-accentSoft text-accent',
        warning: 'border-warnBorder bg-warnBg text-warnText',
        critical: 'border-critBorder bg-critBg text-critText',
        success: 'border-okBorder bg-okBg text-okText',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
