import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import Sidebar, { type SidebarFramework } from './Sidebar';
import type { FrameworkNavPayload } from '@/lib/framework-nav';

interface DrawerState {
  open: boolean;
  config: SidebarFramework;
  initialData?: FrameworkNavPayload;
  initialRequest?: Promise<FrameworkNavPayload>;
}

let root: Root | null = null;
let setDrawerOpenExternal: ((open: boolean) => void) | null = null;

function MountedMobileFrameworkDrawer({
  config,
  initialData,
  initialRequest,
}: Omit<DrawerState, 'open'>) {
  const [open, setOpen] = React.useState(true);
  const label = initialData?.name ?? config.name;

  React.useEffect(() => {
    setDrawerOpenExternal = setOpen;
    return () => {
      if (setDrawerOpenExternal === setOpen) {
        setDrawerOpenExternal = null;
      }
    };
  }, []);

  return (
    <Sheet side="left" open={open} onOpenChange={setOpen}>
      <SheetContent
        side="left"
        className="w-[88vw] max-w-sm p-0 flex flex-col bg-background border-r border-border"
      >
        <SheetHeader className="px-4 py-3 border-b border-border/60 shrink-0 pr-12">
          <SheetTitle className="text-sm font-semibold truncate">{label}</SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-3 py-4 scrollbar-thin overscroll-contain">
          <Sidebar
            config={config}
            initialData={initialData}
            initialRequest={initialRequest}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function openMobileFrameworkDrawer(options: Omit<DrawerState, 'open'>) {
  if (setDrawerOpenExternal) {
    setDrawerOpenExternal(true);
    return;
  }
  const container = document.getElementById('myctrl-mobile-framework-drawer-portal');
  if (!container) return;
  if (!root) {
    root = createRoot(container);
  }
  root.render(
    <MountedMobileFrameworkDrawer
      config={options.config}
      initialData={options.initialData}
      initialRequest={options.initialRequest}
    />,
  );
}
