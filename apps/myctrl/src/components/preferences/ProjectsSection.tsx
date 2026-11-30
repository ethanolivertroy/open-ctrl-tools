import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_PROJECT_ID } from '@/lib/db';
import {
  ACTIVE_PROJECT_CHANGED_EVENT,
  PROJECTS_CHANGED_EVENT,
  createProject,
  deleteProject,
  getActiveProjectId,
  getProjectSummaries,
  setActiveProject,
  type ProjectSummary,
} from '@/lib/storage/project-store';
import { useWindowEvents } from '@/hooks/useProjectChange';

type ProjectBusyAction =
  | { type: 'idle' }
  | { type: 'creating' }
  | { type: 'activating'; projectId: string }
  | { type: 'deleting'; projectId: string };

export function ProjectsSection() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState(DEFAULT_PROJECT_ID);
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [busyAction, setBusyAction] = useState<ProjectBusyAction>({ type: 'idle' });
  const [actionError, setActionError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const [summaries, currentProjectId] = await Promise.all([
        getProjectSummaries(),
        getActiveProjectId(),
      ]);
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setProjects(summaries);
      setActiveProjectId(currentProjectId);
    } catch {
      // Preserve current view on transient read errors
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useWindowEvents([PROJECTS_CHANGED_EVENT, ACTIVE_PROJECT_CHANGED_EVENT], load);

  const isBusy = busyAction.type !== 'idle';

  async function handleCreate() {
    if (!projectName.trim() || isBusy) return;
    setBusyAction({ type: 'creating' });
    setActionError(null);
    try {
      const project = await createProject(projectName.trim(), projectDescription.trim() || undefined);
      await setActiveProject(project.id);
      if (mountedRef.current) {
        setProjectName('');
        setProjectDescription('');
      }
      await load();
    } catch (err) {
      if (mountedRef.current) {
        setActionError(err instanceof Error ? err.message : 'Failed to create project.');
      }
    } finally {
      if (mountedRef.current) setBusyAction({ type: 'idle' });
    }
  }

  async function handleActivate(projectId: string) {
    if (isBusy) return;
    setBusyAction({ type: 'activating', projectId });
    setActionError(null);
    try {
      await setActiveProject(projectId);
      if (mountedRef.current) setActiveProjectId(projectId);
    } catch (err) {
      if (mountedRef.current) {
        setActionError(err instanceof Error ? err.message : 'Failed to switch active project.');
      }
    } finally {
      if (mountedRef.current) setBusyAction({ type: 'idle' });
    }
  }

  async function handleDelete(projectId: string, projectNameToDelete: string) {
    if (isBusy) return;
    if (!confirm(`Delete project "${projectNameToDelete}" and all of its assessments?`)) return;
    setBusyAction({ type: 'deleting', projectId });
    setActionError(null);
    try {
      await deleteProject(projectId);
      await load();
    } catch (err) {
      if (mountedRef.current) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete project.');
      }
    } finally {
      if (mountedRef.current) setBusyAction({ type: 'idle' });
    }
  }

  return (
    <section id="projects" className="space-y-4">
      <h2 className="text-xl font-semibold flex items-center gap-2">
        <span className="text-primary">{'>'}</span> Projects
      </h2>
      <p className="text-sm text-muted-foreground">
        Group gap assessments by system, client, or program.
      </p>

      <div className="grid gap-3">
        {projects.map(project => {
          const isActive = project.id === activeProjectId;
          const isDefault = project.id === DEFAULT_PROJECT_ID;
          return (
            <div
              key={project.id}
              className={`p-4 rounded-lg border transition-colors ${
                isActive ? 'border-primary bg-primary/5' : 'border-border bg-card'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{project.name}</h3>
                    {isActive && (
                      <span className="px-2 py-0.5 text-xs rounded-full bg-primary text-primary-foreground">
                        Active
                      </span>
                    )}
                    {isDefault && (
                      <span className="px-2 py-0.5 text-xs rounded-full border border-border text-muted-foreground">
                        Default
                      </span>
                    )}
                  </div>
                  {project.description && (
                    <p className="text-sm text-muted-foreground">{project.description}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {project.assessmentCount} assessment{project.assessmentCount !== 1 ? 's' : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {!isActive && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleActivate(project.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                      {busyAction.type === 'activating' && busyAction.projectId === project.id
                        ? 'Switching...'
                        : 'Make Active'}
                    </button>
                  )}
                  {!isDefault && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(project.id, project.name)}
                      className="px-3 py-1.5 text-xs rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 disabled:opacity-50"
                    >
                      {busyAction.type === 'deleting' && busyAction.projectId === project.id
                        ? 'Deleting...'
                        : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {actionError && (
        <p className="text-xs text-destructive" role="alert">
          {actionError}
        </p>
      )}

      <div className="p-4 rounded-lg border border-border bg-card space-y-3">
        <div>
          <h3 className="font-medium">Create Project</h3>
          <p className="text-xs text-muted-foreground mt-1">
            New assessments will save into whichever project is active.
          </p>
        </div>
        <input
          type="text"
          value={projectName}
          onChange={event => setProjectName(event.target.value)}
          placeholder="Project name"
          className="w-full px-3 py-2 text-sm rounded-md border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
        <textarea
          value={projectDescription}
          onChange={event => setProjectDescription(event.target.value)}
          placeholder="Optional description"
          rows={3}
          className="w-full px-3 py-2 text-sm rounded-md border border-border bg-background resize-none focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={!projectName.trim() || isBusy}
          className="px-4 py-2 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {busyAction.type === 'creating' ? 'Creating...' : 'Create Project'}
        </button>
      </div>
    </section>
  );
}
