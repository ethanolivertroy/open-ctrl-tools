import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ChevronRightIcon } from 'lucide-react';

export interface CollapsibleExpandCommand {
  expanded: boolean;
  version: number;
}

const CollapsibleGroupContext = createContext<CollapsibleExpandCommand | null>(null);

export function CollapsibleGroupProvider({
  command,
  children,
}: {
  command: CollapsibleExpandCommand | null;
  children: ReactNode;
}) {
  return (
    <CollapsibleGroupContext.Provider value={command}>
      {children}
    </CollapsibleGroupContext.Provider>
  );
}

interface CollapsibleSectionProps {
  title: string;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  children: ReactNode;
}

export function CollapsibleSection({
  title,
  defaultOpen = false,
  forceOpen,
  children,
}: CollapsibleSectionProps) {
  const groupCommand = useContext(CollapsibleGroupContext);
  const [internalOpen, setInternalOpen] = useState(defaultOpen);

  useEffect(() => {
    if (groupCommand !== null) {
      setInternalOpen(groupCommand.expanded);
    }
  }, [groupCommand?.version, groupCommand?.expanded]);

  const isControlled = forceOpen !== undefined;
  const isOpen = isControlled ? forceOpen : internalOpen;

  return (
    <div className="border-t border-border/50">
      <button
        type="button"
        disabled={isControlled}
        onClick={() => {
          if (!isControlled) setInternalOpen((prev) => !prev);
        }}
        aria-expanded={isOpen}
        className="flex items-center gap-2 w-full py-2 px-4 text-xs font-medium text-muted-foreground uppercase tracking-wide hover:text-foreground transition-colors disabled:cursor-default"
      >
        <ChevronRightIcon
          className={`w-3.5 h-3.5 transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
        />
        {title}
      </button>
      <div
        inert={!isOpen}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:duration-0 ${
          isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div className="px-4 pb-3">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
