import * as React from 'react';
import {
  Drawer as UiDrawer,
  DrawerBackdrop as UiDrawerBackdrop,
  DrawerClose as UiDrawerClose,
  DrawerContent as UiDrawerContent,
  DrawerDescription as UiDrawerDescription,
  DrawerTitle as UiDrawerTitle,
  DrawerTrigger as UiDrawerTrigger,
  type DrawerProps,
} from '@ui-sdk/react/drawer';
import { cva, type VariantProps } from 'class-variance-authority';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

type SheetSide = 'top' | 'right' | 'bottom' | 'left';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect;

interface SheetContextValue {
  side: SheetSide;
  setSide: (side: SheetSide) => void;
}

const SheetContext = React.createContext<SheetContextValue | null>(null);

function Sheet({ side: sideProp, ...props }: Omit<DrawerProps, 'side'> & { side?: SheetSide }) {
  const [side, setSide] = React.useState<SheetSide>(sideProp ?? 'right');

  React.useEffect(() => {
    if (sideProp) {
      setSide(sideProp);
    }
  }, [sideProp]);

  const contextValue = React.useMemo(
    () => ({ side, setSide }),
    [side],
  );

  return (
    <SheetContext.Provider value={contextValue}>
      <UiDrawer side={side} {...props} />
    </SheetContext.Provider>
  );
}

const SheetTrigger = UiDrawerTrigger;
const SheetClose = UiDrawerClose;

function SheetPortal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiDrawerBackdrop>) {
  return (
    <UiDrawerBackdrop
      data-slot="sheet-overlay"
      className={cn(
        'fixed inset-0 z-50 bg-black/70 transition-opacity data-[ending]:opacity-0 data-[starting]:opacity-0',
        className,
      )}
      {...props}
    />
  );
}

const sheetVariants = cva(
  'relative z-50 gap-4 bg-background p-6 shadow-2xl border-border',
  {
    variants: {
      side: {
        top: 'inset-x-0 border-b',
        bottom: 'inset-x-0 border-t',
        left: 'h-full w-[85vw] border-r sm:max-w-sm',
        right: 'h-full w-[85vw] border-l sm:max-w-sm',
      },
    },
    defaultVariants: {
      side: 'right',
    },
  },
);

export type SheetContentProps = Omit<
  React.ComponentPropsWithoutRef<typeof UiDrawerContent>,
  'className' | 'children'
> &
  VariantProps<typeof sheetVariants> & {
    children?: React.ReactNode;
    className?: string;
    showCloseButton?: boolean;
  };

function SheetContent({
  side,
  className,
  children,
  showCloseButton = true,
  ...props
}: SheetContentProps) {
  const ctx = React.useContext(SheetContext);
  const resolvedSide = side ?? ctx?.side ?? 'right';

  useIsomorphicLayoutEffect(() => {
    if (ctx && side !== undefined && side !== null && ctx.side !== side) {
      ctx.setSide(side);
    }
  }, [ctx, side]);

  return (
    <>
      <SheetOverlay />
      <UiDrawerContent
        data-slot="sheet-content"
        className={cn(sheetVariants({ side: resolvedSide }), className)}
        {...props}
      >
        {children}
        {showCloseButton && (
          <UiDrawerClose
            aria-label="Close"
            className="absolute right-2 top-2 inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
          >
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </UiDrawerClose>
        )}
      </UiDrawerContent>
    </>
  );
}

function SheetHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="sheet-header"
      className={cn('flex flex-col space-y-2 text-center sm:text-left', className)}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2', className)}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiDrawerTitle>) {
  return (
    <UiDrawerTitle
      data-slot="sheet-title"
      className={cn('text-lg font-semibold text-foreground', className)}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiDrawerDescription>) {
  return (
    <UiDrawerDescription
      data-slot="sheet-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetPortal,
  SheetOverlay,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
