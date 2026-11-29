import * as React from 'react';
import {
  TokenInput as UiTokenInput,
  TokenInputEditor as UiTokenInputEditor,
  TokenInputToken as UiTokenInputToken,
  TokenInputTokenRemove as UiTokenInputTokenRemove,
  createTokenInputController,
  defaultCodec,
  fromText,
  toLabel,
  toText,
  type TextEditorAdapter,
  type TextRange,
  type Token,
  type TokenCodec,
  type TokenDeletion,
  type TokenInputApi,
  type TokenInputChangeOptions,
  type TokenInputController,
  type TokenInputEditorProps,
  type TokenInputEditorState,
  type TokenInputOptions,
  type TokenInputPrimitive,
  type TokenInputProps,
  type TokenInputSubmitDetails,
  type TokenInputTokenProps,
  type TokenInputTokenState,
  type TokenInputValue,
  type TokenInputValueChangeDetails,
  type TokenInputValueChangeReason,
  type TokenInsert,
  type UndoStackOptions,
} from '@ui-sdk/react/token-input';
import { cn } from '@/lib/utils';

function TokenInput(props: TokenInputProps) {
  return <UiTokenInput {...props} />;
}

function TokenInputEditor({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTokenInputEditor>) {
  return (
    <UiTokenInputEditor
      className={cn(
        'relative block w-full min-w-0 bg-transparent text-foreground outline-none',
        'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

function TokenInputToken({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTokenInputToken>) {
  return (
    <UiTokenInputToken
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-border bg-muted/80 px-1.5 py-0.5 text-xs font-medium leading-none text-foreground align-baseline transition-colors',
        'data-[selected]:ring-2 data-[selected]:ring-primary/50',
        className,
      )}
      {...props}
    />
  );
}

function TokenInputTokenRemove({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof UiTokenInputTokenRemove>) {
  return (
    <UiTokenInputTokenRemove
      className={cn(
        'inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground',
        'data-[disabled]:hidden data-[readonly]:hidden',
        className,
      )}
      {...props}
    />
  );
}

export {
  TokenInput,
  TokenInputEditor,
  TokenInputToken,
  TokenInputTokenRemove,
  createTokenInputController,
  defaultCodec,
  fromText,
  toLabel,
  toText,
};
export type {
  TextEditorAdapter,
  TextRange,
  Token,
  TokenCodec,
  TokenDeletion,
  TokenInputApi,
  TokenInputChangeOptions,
  TokenInputController,
  TokenInputEditorProps,
  TokenInputEditorState,
  TokenInputOptions,
  TokenInputPrimitive,
  TokenInputProps,
  TokenInputSubmitDetails,
  TokenInputTokenProps,
  TokenInputTokenState,
  TokenInputValue,
  TokenInputValueChangeDetails,
  TokenInputValueChangeReason,
  TokenInsert,
  UndoStackOptions,
};
