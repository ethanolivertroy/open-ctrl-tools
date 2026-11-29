import * as React from 'react';
import {
  Toolbar as UiToolbar,
  ToolbarButton as UiToolbarButton,
  ToolbarGroup as UiToolbarGroup,
  ToolbarInput as UiToolbarInput,
  ToolbarLink as UiToolbarLink,
  ToolbarSeparator as UiToolbarSeparator,
  createToolbarController,
  type ToolbarApi,
  type ToolbarButtonProps,
  type ToolbarButtonState,
  type ToolbarController,
  type ToolbarGroupProps,
  type ToolbarGroupState,
  type ToolbarInputProps,
  type ToolbarInputState,
  type ToolbarLinkState,
  type ToolbarOptions,
  type ToolbarOrientation,
  type ToolbarPrimitive,
  type ToolbarSeparatorState,
  type ToolbarState,
} from '@ui-sdk/react/toolbar';
import { cn } from '@/lib/utils';

function Toolbar({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiToolbar>) {
  return (
    <UiToolbar
      className={cn('flex flex-wrap items-center gap-2', className)}
      {...props}
    />
  );
}

function ToolbarButton({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiToolbarButton>) {
  return (
    <UiToolbarButton
      className={cn(
        'inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/70 bg-card/80 px-3 py-1.5 text-xs font-medium text-foreground/90 transition-colors',
        'hover:border-primary/45 hover:bg-card hover:text-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

function ToolbarLink({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiToolbarLink>) {
  return (
    <UiToolbarLink
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/80 px-3 py-1.5 text-xs font-medium text-foreground/90 transition-colors hover:border-primary/45 hover:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

function ToolbarGroup({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiToolbarGroup>) {
  return <UiToolbarGroup className={cn('flex items-center gap-1.5', className)} {...props} />;
}

function ToolbarSeparator({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiToolbarSeparator>) {
  return <UiToolbarSeparator className={cn('h-4 w-px bg-border/60', className)} {...props} />;
}

const ToolbarInput = UiToolbarInput;

export {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarInput,
  ToolbarLink,
  ToolbarSeparator,
  createToolbarController,
};
export type {
  ToolbarApi,
  ToolbarButtonProps,
  ToolbarButtonState,
  ToolbarController,
  ToolbarGroupProps,
  ToolbarGroupState,
  ToolbarInputProps,
  ToolbarInputState,
  ToolbarLinkState,
  ToolbarOptions,
  ToolbarOrientation,
  ToolbarPrimitive,
  ToolbarSeparatorState,
  ToolbarState,
};
