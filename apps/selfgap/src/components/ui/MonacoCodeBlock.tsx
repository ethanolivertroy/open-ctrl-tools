import { useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';

interface MonacoCodeBlockProps {
  code: string;
  language: string;
  height?: number | string;
  className?: string;
}

// Map our language names to Monaco language IDs
const LANGUAGE_MAP: Record<string, string> = {
  json: 'json',
  yaml: 'yaml',
  hcl: 'hcl',
  terraform: 'hcl',
  bash: 'shell',
  shell: 'shell',
  powershell: 'powershell',
  xml: 'xml',
  python: 'python',
  javascript: 'javascript',
  typescript: 'typescript',
};

// Theme configurations matching site themes
type SiteTheme = 'latte' | 'frappe' | 'macchiato' | 'mocha' | 'neo-terminal' | 'nord' | 'dracula' | 'zinc' | 'zinc-light' | 'gruvbox-dark' | 'gruvbox-light' | 'tokyo-night' | 'rose-pine' | 'solarized-dark' | 'solarized-light' | 'kanagawa';

const THEME_CONFIGS: Record<SiteTheme, { base: 'vs' | 'vs-dark'; colors: Record<string, string>; rules: Monaco.editor.ITokenThemeRule[] }> = {
  latte: {
    base: 'vs',
    colors: {
      'editor.background': '#eff1f5',
      'editor.foreground': '#4c4f69',
      'editor.lineHighlightBackground': '#e6e9ef',
      'editorLineNumber.foreground': '#8c8fa1',
      'editorLineNumber.activeForeground': '#5c5f77',
      'editor.selectionBackground': '#1e66f540',
    },
    rules: [
      { token: 'comment', foreground: '9ca0b0', fontStyle: 'italic' },
      { token: 'keyword', foreground: '8839ef' },
      { token: 'string', foreground: '40a02b' },
      { token: 'number', foreground: 'fe640b' },
      { token: 'type', foreground: '1e66f5' },
    ],
  },
  frappe: {
    base: 'vs-dark',
    colors: {
      'editor.background': '#303446',
      'editor.foreground': '#c6d0f5',
      'editor.lineHighlightBackground': '#414559',
      'editorLineNumber.foreground': '#737994',
      'editorLineNumber.activeForeground': '#a5adce',
      'editor.selectionBackground': '#8caaee40',
    },
    rules: [
      { token: 'comment', foreground: '737994', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'ca9ee6' },
      { token: 'string', foreground: 'a6d189' },
      { token: 'number', foreground: 'ef9f76' },
      { token: 'type', foreground: '8caaee' },
    ],
  },
  macchiato: {
    base: 'vs-dark',
    colors: {
      'editor.background': '#24273a',
      'editor.foreground': '#cad3f5',
      'editor.lineHighlightBackground': '#363a4f',
      'editorLineNumber.foreground': '#6e738d',
      'editorLineNumber.activeForeground': '#a5adcb',
      'editor.selectionBackground': '#8aadf440',
    },
    rules: [
      { token: 'comment', foreground: '6e738d', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'c6a0f6' },
      { token: 'string', foreground: 'a6da95' },
      { token: 'number', foreground: 'f5a97f' },
      { token: 'type', foreground: '8aadf4' },
    ],
  },
  mocha: {
    base: 'vs-dark',
    colors: {
      'editor.background': '#1e1e2e',
      'editor.foreground': '#cdd6f4',
      'editor.lineHighlightBackground': '#313244',
      'editorLineNumber.foreground': '#6c7086',
      'editorLineNumber.activeForeground': '#a6adc8',
      'editor.selectionBackground': '#89b4fa40',
    },
    rules: [
      { token: 'comment', foreground: '6c7086', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'cba6f7' },
      { token: 'string', foreground: 'a6e3a1' },
      { token: 'number', foreground: 'fab387' },
      { token: 'type', foreground: '89b4fa' },
    ],
  },
  'neo-terminal': {
    base: 'vs-dark',
    colors: {
      'editor.background': '#0a0a0a',
      'editor.foreground': '#00ff00',
      'editor.lineHighlightBackground': '#1a1a1a',
      'editorLineNumber.foreground': '#006600',
      'editorLineNumber.activeForeground': '#00cc00',
      'editor.selectionBackground': '#00ff0030',
    },
    rules: [
      { token: 'comment', foreground: '006600', fontStyle: 'italic' },
      { token: 'keyword', foreground: '00ffff' },
      { token: 'string', foreground: '00ff00' },
      { token: 'number', foreground: 'ffff00' },
      { token: 'type', foreground: '00ccff' },
    ],
  },
  nord: {
    base: 'vs-dark',
    colors: {
      'editor.background': '#2e3440',
      'editor.foreground': '#d8dee9',
      'editor.lineHighlightBackground': '#3b4252',
      'editorLineNumber.foreground': '#4c566a',
      'editorLineNumber.activeForeground': '#d8dee9',
      'editor.selectionBackground': '#88c0d040',
    },
    rules: [
      { token: 'comment', foreground: '616e88', fontStyle: 'italic' },
      { token: 'keyword', foreground: '81a1c1' },
      { token: 'string', foreground: 'a3be8c' },
      { token: 'number', foreground: 'b48ead' },
      { token: 'type', foreground: '8fbcbb' },
    ],
  },
  dracula: {
    base: 'vs-dark',
    colors: {
      'editor.background': '#282a36',
      'editor.foreground': '#f8f8f2',
      'editor.lineHighlightBackground': '#44475a',
      'editorLineNumber.foreground': '#6272a4',
      'editorLineNumber.activeForeground': '#f8f8f2',
      'editor.selectionBackground': '#bd93f940',
    },
    rules: [
      { token: 'comment', foreground: '6272a4', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'ff79c6' },
      { token: 'string', foreground: 'f1fa8c' },
      { token: 'number', foreground: 'bd93f9' },
      { token: 'type', foreground: '8be9fd' },
    ],
  },
  zinc: {
    base: 'vs-dark',
    colors: {
      'editor.background': '#09090b',
      'editor.foreground': '#fafafa',
      'editor.lineHighlightBackground': '#18181b',
      'editor.selectionBackground': '#3f3f46',
      'editorCursor.foreground': '#fafafa',
      'editorLineNumber.foreground': '#52525b',
      'editorLineNumber.activeForeground': '#a1a1aa',
    },
    rules: [
      { token: 'comment', foreground: '71717a', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'fafafa', fontStyle: 'bold' },
      { token: 'string', foreground: 'a1a1aa' },
      { token: 'number', foreground: 'd4d4d8' },
      { token: 'type', foreground: 'e4e4e7' },
      { token: 'function', foreground: 'fafafa' },
      { token: 'variable', foreground: 'f4f4f5' },
      { token: 'constant', foreground: 'd4d4d8' },
      { token: 'operator', foreground: 'a1a1aa' },
    ],
  },
  'zinc-light': {
    base: 'vs',
    colors: {
      'editor.background': '#fafafa',
      'editor.foreground': '#09090b',
      'editor.lineHighlightBackground': '#f4f4f5',
      'editor.selectionBackground': '#d4d4d8',
      'editorCursor.foreground': '#09090b',
      'editorLineNumber.foreground': '#a1a1aa',
      'editorLineNumber.activeForeground': '#52525b',
    },
    rules: [
      { token: 'comment', foreground: '71717a', fontStyle: 'italic' },
      { token: 'keyword', foreground: '18181b', fontStyle: 'bold' },
      { token: 'string', foreground: '52525b' },
      { token: 'number', foreground: '3f3f46' },
      { token: 'type', foreground: '27272a' },
      { token: 'function', foreground: '09090b' },
      { token: 'variable', foreground: '18181b' },
      { token: 'constant', foreground: '3f3f46' },
      { token: 'operator', foreground: '52525b' },
    ],
  },
  'gruvbox-dark': {
    base: 'vs-dark',
    colors: {
      'editor.background': '#282828',
      'editor.foreground': '#ebdbb2',
      'editor.lineHighlightBackground': '#3c3836',
      'editorLineNumber.foreground': '#665c54',
      'editorLineNumber.activeForeground': '#bdae93',
      'editor.selectionBackground': '#d3869b40',
    },
    rules: [
      { token: 'comment', foreground: '928374', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'fb4934' },
      { token: 'string', foreground: 'b8bb26' },
      { token: 'number', foreground: 'd3869b' },
      { token: 'type', foreground: '83a598' },
      { token: 'function', foreground: 'fabd2f' },
      { token: 'variable', foreground: 'ebdbb2' },
      { token: 'constant', foreground: 'd3869b' },
      { token: 'operator', foreground: 'fe8019' },
    ],
  },
  'gruvbox-light': {
    base: 'vs',
    colors: {
      'editor.background': '#fbf1c7',
      'editor.foreground': '#3c3836',
      'editor.lineHighlightBackground': '#ebdbb2',
      'editorLineNumber.foreground': '#a89984',
      'editorLineNumber.activeForeground': '#665c54',
      'editor.selectionBackground': '#b1628640',
    },
    rules: [
      { token: 'comment', foreground: '928374', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'cc241d' },
      { token: 'string', foreground: '98971a' },
      { token: 'number', foreground: 'b16286' },
      { token: 'type', foreground: '458588' },
      { token: 'function', foreground: 'd79921' },
      { token: 'variable', foreground: '3c3836' },
      { token: 'constant', foreground: 'b16286' },
      { token: 'operator', foreground: 'd65d0e' },
    ],
  },
  'tokyo-night': {
    base: 'vs-dark',
    colors: {
      'editor.background': '#1a1b26',
      'editor.foreground': '#c0caf5',
      'editor.lineHighlightBackground': '#24283b',
      'editorLineNumber.foreground': '#3b4261',
      'editorLineNumber.activeForeground': '#a9b1d6',
      'editor.selectionBackground': '#bb9af740',
    },
    rules: [
      { token: 'comment', foreground: '565f89', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'bb9af7' },
      { token: 'string', foreground: '9ece6a' },
      { token: 'number', foreground: 'ff9e64' },
      { token: 'type', foreground: '7aa2f7' },
      { token: 'function', foreground: '7dcfff' },
      { token: 'variable', foreground: 'c0caf5' },
      { token: 'constant', foreground: 'ff9e64' },
      { token: 'operator', foreground: '89ddff' },
    ],
  },
  'rose-pine': {
    base: 'vs-dark',
    colors: {
      'editor.background': '#191724',
      'editor.foreground': '#e0def4',
      'editor.lineHighlightBackground': '#1f1d2e',
      'editorLineNumber.foreground': '#6e6a86',
      'editorLineNumber.activeForeground': '#908caa',
      'editor.selectionBackground': '#c4a7e740',
    },
    rules: [
      { token: 'comment', foreground: '6e6a86', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'eb6f92' },
      { token: 'string', foreground: 'f6c177' },
      { token: 'number', foreground: 'ebbcba' },
      { token: 'type', foreground: '9ccfd8' },
      { token: 'function', foreground: 'c4a7e7' },
      { token: 'variable', foreground: 'e0def4' },
      { token: 'constant', foreground: 'ebbcba' },
      { token: 'operator', foreground: '31748f' },
    ],
  },
  'solarized-dark': {
    base: 'vs-dark',
    colors: {
      'editor.background': '#002b36',
      'editor.foreground': '#839496',
      'editor.lineHighlightBackground': '#073642',
      'editorLineNumber.foreground': '#586e75',
      'editorLineNumber.activeForeground': '#93a1a1',
      'editor.selectionBackground': '#268bd240',
    },
    rules: [
      { token: 'comment', foreground: '586e75', fontStyle: 'italic' },
      { token: 'keyword', foreground: '859900' },
      { token: 'string', foreground: '2aa198' },
      { token: 'number', foreground: 'd33682' },
      { token: 'type', foreground: '268bd2' },
      { token: 'function', foreground: 'b58900' },
      { token: 'variable', foreground: '839496' },
      { token: 'constant', foreground: 'cb4b16' },
      { token: 'operator', foreground: '839496' },
    ],
  },
  'solarized-light': {
    base: 'vs',
    colors: {
      'editor.background': '#fdf6e3',
      'editor.foreground': '#657b83',
      'editor.lineHighlightBackground': '#eee8d5',
      'editorLineNumber.foreground': '#93a1a1',
      'editorLineNumber.activeForeground': '#586e75',
      'editor.selectionBackground': '#268bd240',
    },
    rules: [
      { token: 'comment', foreground: '93a1a1', fontStyle: 'italic' },
      { token: 'keyword', foreground: '859900' },
      { token: 'string', foreground: '2aa198' },
      { token: 'number', foreground: 'd33682' },
      { token: 'type', foreground: '268bd2' },
      { token: 'function', foreground: 'b58900' },
      { token: 'variable', foreground: '657b83' },
      { token: 'constant', foreground: 'cb4b16' },
      { token: 'operator', foreground: '657b83' },
    ],
  },
  'kanagawa': {
    base: 'vs-dark',
    colors: {
      'editor.background': '#1f1f28',
      'editor.foreground': '#dcd7ba',
      'editor.lineHighlightBackground': '#2a2a37',
      'editorLineNumber.foreground': '#54546d',
      'editorLineNumber.activeForeground': '#c8c093',
      'editor.selectionBackground': '#957fb840',
    },
    rules: [
      { token: 'comment', foreground: '727169', fontStyle: 'italic' },
      { token: 'keyword', foreground: '957fb8' },
      { token: 'string', foreground: '98bb6c' },
      { token: 'number', foreground: 'd27e99' },
      { token: 'type', foreground: '7e9cd8' },
      { token: 'function', foreground: '7aa89f' },
      { token: 'variable', foreground: 'dcd7ba' },
      { token: 'constant', foreground: 'ffa066' },
      { token: 'operator', foreground: 'c0a36e' },
    ],
  },
};

// Get current site theme from DOM
function getCurrentSiteTheme(): SiteTheme {
  if (typeof document === 'undefined') return 'dracula';
  const theme = document.documentElement.getAttribute('data-theme');
  if (theme && theme in THEME_CONFIGS) {
    return theme as SiteTheme;
  }
  return 'dracula'; // fallback
}

export function MonacoCodeBlock({
  code,
  language,
  height = 'auto',
  className = ''
}: MonacoCodeBlockProps) {
  const [isClient, setIsClient] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [calculatedHeight, setCalculatedHeight] = useState<number>(100);
  const [currentTheme, setCurrentTheme] = useState<SiteTheme>('dracula');
  const monacoRef = useRef<typeof Monaco | null>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);

  // Ensure we only render Monaco on the client
  useEffect(() => {
    setIsClient(true);
    setCurrentTheme(getCurrentSiteTheme());
  }, []);

  // Listen for theme changes on the document
  useEffect(() => {
    if (!isClient) return;

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes' && mutation.attributeName === 'data-theme') {
          const newTheme = getCurrentSiteTheme();
          setCurrentTheme(newTheme);

          // Apply theme to Monaco if it's mounted
          if (monacoRef.current) {
            const themeName = `selfgap-${newTheme}`;
            monacoRef.current.editor.setTheme(themeName);
          }
        }
      });
    });

    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, [isClient]);

  // Calculate height based on line count
  useEffect(() => {
    if (height === 'auto' && code) {
      const lineCount = code.split('\n').length;
      const lineHeight = 18; // Monaco default line height
      const padding = 16; // Top and bottom padding
      const minHeight = 80;
      const maxHeight = 400;
      const calculated = Math.min(maxHeight, Math.max(minHeight, lineCount * lineHeight + padding));
      setCalculatedHeight(calculated);
    }
  }, [code, height]);

  const monacoLanguage = LANGUAGE_MAP[language.toLowerCase()] || 'plaintext';
  const finalHeight = height === 'auto' ? calculatedHeight : height;

  const handleEditorMount: OnMount = (editor, monaco) => {
    monacoRef.current = monaco;
    editorRef.current = editor;

    // Define all theme variants
    Object.entries(THEME_CONFIGS).forEach(([themeName, config]) => {
      monaco.editor.defineTheme(`selfgap-${themeName}`, {
        base: config.base,
        inherit: true,
        rules: config.rules,
        colors: config.colors,
      });
    });

    // Apply current theme
    const initialTheme = getCurrentSiteTheme();
    monaco.editor.setTheme(`selfgap-${initialTheme}`);

    // Disable context menu and other interactive features for read-only display
    editor.updateOptions({
      contextmenu: false,
      scrollBeyondLastLine: false,
      renderLineHighlight: 'none',
      hideCursorInOverviewRuler: true,
      overviewRulerLanes: 0,
      scrollbar: {
        vertical: 'hidden',
        horizontal: 'hidden',
        verticalScrollbarSize: 0,
        horizontalScrollbarSize: 0,
      },
    });
  };

  // Get theme config for styling
  const themeConfig = THEME_CONFIGS[currentTheme];
  const bgColor = themeConfig?.colors['editor.background'] || '#1e1e2e';
  const fgColor = themeConfig?.colors['editor.foreground'] || '#cdd6f4';

  // Fallback for SSR or if Monaco fails to load
  if (!isClient) {
    return (
      <div
        className={`rounded overflow-hidden ${className}`}
        style={{ backgroundColor: bgColor }}
      >
        <pre
          className="p-3 text-xs leading-relaxed overflow-x-auto"
          style={{ color: fgColor }}
        >
          <code>{code}</code>
        </pre>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`rounded overflow-hidden ${className}`}
      style={{ height: finalHeight }}
    >
      <Editor
        height="100%"
        language={monacoLanguage}
        value={code}
        theme={themeConfig?.base || 'vs-dark'}
        onMount={handleEditorMount}
        loading={
          <div
            className="h-full flex items-center justify-center"
            style={{ backgroundColor: bgColor }}
          >
            <span className="text-xs" style={{ color: fgColor, opacity: 0.5 }}>Loading editor...</span>
          </div>
        }
        options={{
          readOnly: true,
          minimap: { enabled: false },
          fontSize: 12,
          lineNumbers: 'on',
          lineNumbersMinChars: 3,
          folding: false,
          wordWrap: 'on',
          automaticLayout: true,
          scrollBeyondLastLine: false,
          renderLineHighlight: 'none',
          padding: { top: 8, bottom: 8 },
          domReadOnly: true,
          cursorStyle: 'line',
          cursorBlinking: 'solid',
          scrollbar: {
            vertical: 'hidden',
            horizontal: 'hidden',
            verticalScrollbarSize: 0,
            horizontalScrollbarSize: 0,
          },
        }}
      />
    </div>
  );
}
