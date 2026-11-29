import * as React from 'react';
import {
  Popover as UiPopover,
  PopoverArrow as UiPopoverArrow,
  PopoverClose as UiPopoverClose,
  PopoverContent as UiPopoverContent,
  PopoverDescription as UiPopoverDescription,
  PopoverShortcut as UiPopoverShortcut,
  PopoverTitle as UiPopoverTitle,
  PopoverTrigger as UiPopoverTrigger,
  createPopoverController,
  type PopoverApi,
  type PopoverArrowState,
  type PopoverContentProps,
  type PopoverContentState,
  type PopoverController,
  type PopoverDismissReason,
  type PopoverFinalFocus,
  type PopoverInitialFocus,
  type PopoverOpenChangeReason,
  type PopoverOptions,
  type PopoverPayloadChangeReason,
  type PopoverPrimitive,
  type PopoverProps,
  type PopoverShortcutProps,
  type PopoverShortcutState,
  type PopoverTriggerProps,
  type PopoverTriggerState,
} from '@ui-sdk/react/popover';
import { cn } from '@/lib/utils';

const Popover = UiPopover;
const PopoverTrigger = UiPopoverTrigger;
const PopoverArrow = UiPopoverArrow;
const PopoverClose = UiPopoverClose;
const PopoverShortcut = UiPopoverShortcut;

function PopoverContent<Payload = unknown>({
  className,
  sideOffset = 8,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiPopoverContent<Payload>>) {
  return (
    <UiPopoverContent<Payload>
      sideOffset={sideOffset}
      className={cn(
        'z-50 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-card p-3.5 text-foreground shadow-xl outline-none',
        'transition-all data-[ending]:opacity-0 data-[starting]:opacity-0 data-[starting]:scale-95',
        className,
      )}
      {...props}
    />
  );
}

function PopoverTitle({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiPopoverTitle>) {
  return <UiPopoverTitle className={cn('text-sm font-semibold text-foreground', className)} {...props} />;
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiPopoverDescription>) {
  return <UiPopoverDescription className={cn('text-xs text-muted-foreground', className)} {...props} />;
}

export {
  Popover,
  PopoverArrow,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverShortcut,
  PopoverTitle,
  PopoverTrigger,
  createPopoverController,
};
export type {
  PopoverApi,
  PopoverArrowState,
  PopoverContentProps,
  PopoverContentState,
  PopoverController,
  PopoverDismissReason,
  PopoverFinalFocus,
  PopoverInitialFocus,
  PopoverOpenChangeReason,
  PopoverOptions,
  PopoverPayloadChangeReason,
  PopoverPrimitive,
  PopoverProps,
  PopoverShortcutProps,
  PopoverShortcutState,
  PopoverTriggerProps,
  PopoverTriggerState,
};
