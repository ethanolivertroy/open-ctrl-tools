const navPromises = new Map<string, Promise<FrameworkNavPayload | null>>();

export interface FrameworkNavPayload {
  frameworkId: string;
  name: string;
  version: string;
  basePath: string;
  loaded: boolean;
  families: Record<string, string>;
  controls: Array<{ control_id: string; title: string; family: string }>;
}

export function loadFrameworkNav(frameworkId: string): Promise<FrameworkNavPayload | null> {
  let cached = navPromises.get(frameworkId);
  if (!cached) {
    cached = fetch(`/data/frameworks/nav/${encodeURIComponent(frameworkId)}.json`, {
      headers: { accept: 'application/json' },
    })
      .then(async (response) => {
        if (response.status === 404) {
          navPromises.delete(frameworkId);
          return null;
        }
        if (!response.ok) {
          throw new Error(`Failed to fetch nav for ${frameworkId} (${response.status})`);
        }
        return (await response.json()) as FrameworkNavPayload;
      })
      .catch((err) => {
        navPromises.delete(frameworkId);
        throw err;
      });
    navPromises.set(frameworkId, cached);
  }
  return cached;
}
