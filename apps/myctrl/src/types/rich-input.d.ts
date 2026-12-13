interface RichInputParsedToken {
  type: 'whitespace' | 'delimiter' | 'combinator' | 'keyword' | 'text';
  raw: string;
  start: number;
  end: number;
  operator?: string | null;
  delimiter?: string;
  role?: 'open' | 'close';
  pair?: string;
  combinator?: string;
  keyword?: string;
  keywordLower?: string;
  innerValue?: string;
  quoted?: boolean;
}

interface RichInputParsedQuery {
  raw: string;
  tokens: RichInputParsedToken[];
}

interface RichInputElement extends HTMLElement {
  value: string;
  placeholder: string;
  disabled: boolean;
  name: string;
  operators: string[];
  combinators: string[];
  delimiters: string[];
  readonly inputElement: HTMLInputElement | null;
  focus(options?: FocusOptions): void;
  blur(): void;
  select(): void;
  setSelectionRange(start: number, end: number, direction?: 'forward' | 'backward' | 'none'): void;
  getParsedQuery(): RichInputParsedQuery;
  getKeywords(): Array<{
    id: string;
    idLower: string;
    label: string;
    dataType: string;
    options: Array<{ value: string; label: string; text: string }>;
  }>;
  updateHighlights(): void;
  updateSuggestions(trigger?: string): void;
  hideSuggestions(): void;
}

declare module 'rich-input' {
  export class RichInput extends HTMLElement implements RichInputElement {
    static operators: string[] | string;
    static combinators: string[] | string;
    static delimiters: string[] | string;
    value: string;
    placeholder: string;
    disabled: boolean;
    name: string;
    operators: string[];
    combinators: string[];
    delimiters: string[];
    readonly inputElement: HTMLInputElement | null;
    focus(options?: FocusOptions): void;
    blur(): void;
    select(): void;
    setSelectionRange(start: number, end: number, direction?: 'forward' | 'backward' | 'none'): void;
    getParsedQuery(): RichInputParsedQuery;
    getKeywords(): Array<{
      id: string;
      idLower: string;
      label: string;
      dataType: string;
      options: Array<{ value: string; label: string; text: string }>;
    }>;
    updateHighlights(): void;
    updateSuggestions(trigger?: string): void;
    hideSuggestions(): void;
  }

  export const isOpaqueRangeSupported: boolean;
  export const isHighlightSupported: boolean;
  export const isContentEditableFallbackActive: boolean;
  export default RichInput;
}

declare namespace React {
  namespace JSX {
    interface IntrinsicElements {
      'rich-input': import('react').DetailedHTMLProps<
        import('react').HTMLAttributes<RichInputElement>,
        RichInputElement
      > & {
        name?: string;
        value?: string;
        placeholder?: string;
        disabled?: boolean;
        operators?: string;
        combinators?: string;
        delimiters?: string;
        'highlight-quotes'?: 'include' | 'exclude';
      };
    }
  }
}
