import * as React from 'react';
import { ChevronRight, PanelLeft } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import type { SidebarFramework } from './Sidebar';
import { loadFrameworkNav, type FrameworkNavPayload } from '@/lib/framework-nav';

const LazySidebar = React.lazy(() => import('./Sidebar'));

interface MobileFrameworkDrawerProps {
  config: SidebarFramework;
  initialData?: FrameworkNavPayload;
}

/** Mobile/tablet left-rail drawer so browsing families and controls never requires desktop width. */
export function MobileFrameworkDrawer({ config, initialData }: MobileFrameworkDrawerProps) {
  const [open, setOpen] = React.useState(false);
  const [hasOpened, setHasOpened] = React.useState(false);
  const [initialRequest, setInitialRequest] = React.useState<ReturnType<typeof loadFrameworkNav>>();
  const label = initialData?.name ?? config.name;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      if (initialData?.frameworkId !== config.id) {
        const request = loadFrameworkNav(config.id);
        // The sidebar displays errors once its lazy module has mounted.
        void request.catch(() => {});
        setInitialRequest(request);
      }
      setHasOpened(true);
    }
  };

  return (
    <div className="lg:hidden mb-5">
      <Sheet side="left" open={open} onOpenChange={handleOpenChange}>
        <SheetTrigger className="flex w-full min-h-[44px] items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/40 px-3.5 py-2.5 text-xs font-medium text-foreground hover:border-border transition-colors cursor-pointer">
          <span className="inline-flex items-center gap-2 min-w-0">
            <PanelLeft className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
            <span className="truncate">Browse {label}</span>
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
        </SheetTrigger>
        <SheetContent
          side="left"
          className="w-[88vw] max-w-sm p-0 flex flex-col bg-background border-r border-border"
        >
          <SheetHeader className="px-4 py-3 border-b border-border/60 shrink-0 pr-12">
            <SheetTitle className="text-sm font-semibold truncate">{label}</SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-3 py-4 scrollbar-thin overscroll-contain">
            {hasOpened && (
              <React.Suspense
                fallback={
                  <div className="p-4 text-xs text-muted-foreground">Loading controls…</div>
                }
              >
                <LazySidebar config={config} initialData={initialData} initialRequest={initialRequest} />
              </React.Suspense>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
