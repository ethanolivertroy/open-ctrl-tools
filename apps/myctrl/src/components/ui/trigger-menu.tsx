import * as React from 'react';
import {
  TriggerMenu as UiTriggerMenu,
  TriggerMenuContent as UiTriggerMenuContent,
  TriggerMenuEmpty as UiTriggerMenuEmpty,
  TriggerMenuGroup as UiTriggerMenuGroup,
  TriggerMenuGroupLabel as UiTriggerMenuGroupLabel,
  TriggerMenuHint as UiTriggerMenuHint,
  TriggerMenuInput as UiTriggerMenuInput,
  TriggerMenuItem as UiTriggerMenuItem,
  TriggerMenuItemIcon as UiTriggerMenuItemIcon,
  TriggerMenuItems as UiTriggerMenuItems,
  TriggerMenuList as UiTriggerMenuList,
  TriggerMenuSeparator as UiTriggerMenuSeparator,
  TriggerMenuStatus as UiTriggerMenuStatus,
  createTriggerMenuController,
  textFieldAdapter,
  type EditorChange,
  type EditorReplaceOptions,
  type ListFilter,
  type ListItem,
  type ListSeparator,
  type TextEditorAdapter,
  type TextRange,
  type TextRect,
  type Token,
  type TokenInsert,
  type TriggerAfter,
  type TriggerArgument,
  type TriggerBoundary,
  type TriggerDefinition,
  type TriggerItemsLoader,
  type TriggerMatch,
  type TriggerMenuApi,
  type TriggerMenuChangeOptions,
  type TriggerMenuContentProps,
  type TriggerMenuContentState,
  type TriggerMenuController,
  type TriggerMenuData,
  type TriggerMenuDataGroup,
  type TriggerMenuDataItem,
  type TriggerMenuDismissReason,
  type TriggerMenuEmptyState,
  type TriggerMenuHintState,
  type TriggerMenuInputState,
  type TriggerMenuItemIconProps,
  type TriggerMenuItemIconState,
  type TriggerMenuItemProps,
  type TriggerMenuItemState,
  type TriggerMenuOpenChangeReason,
  type TriggerMenuOptions,
  type TriggerMenuPrimitive,
  type TriggerMenuProps,
  type TriggerMenuQueryChangeReason,
  type TriggerMenuSelectDetails,
  type TriggerMenuStatusState,
  type TriggerRule,
} from '@ui-sdk/react/trigger-menu';
import { cn } from '@/lib/utils';

function TriggerMenu<T = string>(props: TriggerMenuProps<T>) {
  return <UiTriggerMenu<T> {...props} />;
}

function TriggerMenuContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTriggerMenuContent>) {
  return (
    <UiTriggerMenuContent
      sideOffset={sideOffset}
      className={cn(
        'z-50 min-w-[260px] max-w-[min(92vw,400px)] max-h-72 overflow-y-auto rounded-xl border border-border bg-card p-1.5 text-foreground shadow-xl',
        'transition-all data-[ending]:opacity-0 data-[starting]:opacity-0 data-[starting]:scale-95 scrollbar-thin',
        className,
      )}
      {...props}
    />
  );
}

function TriggerMenuList({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTriggerMenuList>) {
  return <UiTriggerMenuList className={cn('space-y-0.5', className)} {...props} />;
}

function TriggerMenuItem<T = string>({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTriggerMenuItem<T>>) {
  return (
    <UiTriggerMenuItem<T>
      className={cn(
        'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-2 text-sm outline-none transition-colors',
        'hover:bg-muted/70 data-[highlighted]:bg-muted data-[highlighted]:text-foreground',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

function TriggerMenuItemIcon({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTriggerMenuItemIcon>) {
  return (
    <UiTriggerMenuItemIcon
      className={cn('inline-flex shrink-0 items-center justify-center text-muted-foreground', className)}
      {...props}
    />
  );
}

function TriggerMenuGroup({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTriggerMenuGroup>) {
  return <UiTriggerMenuGroup className={cn('py-1', className)} {...props} />;
}

function TriggerMenuGroupLabel({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTriggerMenuGroupLabel>) {
  return (
    <UiTriggerMenuGroupLabel
      className={cn(
        'px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

function TriggerMenuSeparator({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTriggerMenuSeparator>) {
  return <UiTriggerMenuSeparator className={cn('my-1 h-px bg-border/60', className)} {...props} />;
}

function TriggerMenuEmpty({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTriggerMenuEmpty>) {
  return (
    <UiTriggerMenuEmpty
      className={cn('px-3 py-4 text-center text-xs text-muted-foreground', className)}
      {...props}
    />
  );
}

const TriggerMenuInput = UiTriggerMenuInput;
const TriggerMenuItems = UiTriggerMenuItems;
const TriggerMenuStatus = UiTriggerMenuStatus;
const TriggerMenuHint = UiTriggerMenuHint;

export {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuGroup,
  TriggerMenuGroupLabel,
  TriggerMenuHint,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuItems,
  TriggerMenuList,
  TriggerMenuSeparator,
  TriggerMenuStatus,
  createTriggerMenuController,
  textFieldAdapter,
};
export type {
  EditorChange,
  EditorReplaceOptions,
  ListFilter,
  ListItem,
  ListSeparator,
  TextEditorAdapter,
  TextRange,
  TextRect,
  Token,
  TokenInsert,
  TriggerAfter,
  TriggerArgument,
  TriggerBoundary,
  TriggerDefinition,
  TriggerItemsLoader,
  TriggerMatch,
  TriggerMenuApi,
  TriggerMenuChangeOptions,
  TriggerMenuContentProps,
  TriggerMenuContentState,
  TriggerMenuController,
  TriggerMenuData,
  TriggerMenuDataGroup,
  TriggerMenuDataItem,
  TriggerMenuDismissReason,
  TriggerMenuEmptyState,
  TriggerMenuHintState,
  TriggerMenuInputState,
  TriggerMenuItemIconProps,
  TriggerMenuItemIconState,
  TriggerMenuItemProps,
  TriggerMenuItemState,
  TriggerMenuOpenChangeReason,
  TriggerMenuOptions,
  TriggerMenuPrimitive,
  TriggerMenuProps,
  TriggerMenuQueryChangeReason,
  TriggerMenuSelectDetails,
  TriggerMenuStatusState,
  TriggerRule,
};
