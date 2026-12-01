import { useCallback, useMemo, useRef, useState } from "react";
import { WorkspaceLayout } from "./app/WorkspaceLayout";
import { BookshelfPage } from "./library/BookshelfPage";
import { BookProvider } from "./state/BookProvider";
import {
  createProject,
  deleteProject,
  duplicateProject,
  getActiveProjectId,
  listProjects,
  replaceProjectBook,
  replaceProjectMetadata,
  setActiveProjectId,
  type BookProject
} from "./state/projectStorage";

type AppView = "bookshelf" | "editor";

interface AppStartupState {
  projects: BookProject[];
  activeProjectId: string | null;
  error: string | null;
}

function errorMessage(error: unknown): string {
  if (!error || typeof error !== "object" || !("message" in error)) return "Local project storage could not be opened.";
  return typeof error.message === "string" && error.message.trim() ? error.message : "Local project storage could not be opened.";
}

function loadAppStartupState(): AppStartupState {
  try {
    const projects = listProjects();
    const storedId = getActiveProjectId();
    const activeProjectId = projects.some((project) => project.id === storedId) ? storedId : projects[0]?.id ?? null;
    return { projects, activeProjectId, error: null };
  } catch (error) {
    return { projects: [], activeProjectId: null, error: errorMessage(error) };
  }
}

export default function App() {
  const [initialState] = useState(loadAppStartupState);
  const [projects, setProjects] = useState<BookProject[]>(initialState.projects);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const [activeProjectId, setActiveProjectIdState] = useState<string | null>(initialState.activeProjectId);
  const [startupError, setStartupError] = useState<string | null>(initialState.error);
  const [view, setView] = useState<AppView>("bookshelf");

  const activeProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId) ?? projects[0] ?? null,
    [activeProjectId, projects]
  );

  const openProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setActiveProjectIdState(projectId);
    setView("editor");
  };

  const handleCreate = () => {
    const result = createProject({ title: "" });
    setProjects(result.projects);
    return result.project.id;
  };

  const handleCreateFromManuscript = (title: string, buildBook: (book: BookProject["book"]) => BookProject["book"]) => {
    const result = createProject({ title });
    const nextProjects = replaceProjectBook(result.projects, result.project.id, buildBook(result.project.book));
    projectsRef.current = nextProjects;
    setProjects(nextProjects);
    return result.project.id;
  };

  const handleDuplicate = (projectId: string) => {
    const result = duplicateProject(projectId, projects);
    if (!result) return;
    setProjects(result.projects);
  };

  const handleDelete = (projectId: string) => {
    const nextProjects = deleteProject(projectId);
    setProjects(nextProjects);
    if (projectId === activeProjectId) {
      setActiveProjectIdState(nextProjects[0]?.id ?? null);
    }
  };

  const replaceMetadata = useCallback(
    (projectId: string, metadata: Pick<BookProject["book"], "title" | "subtitle" | "author">) => {
      const nextProjects = replaceProjectMetadata(projectsRef.current, projectId, metadata);
      projectsRef.current = nextProjects;
      setProjects(nextProjects);
    },
    []
  );

  const replaceBook = useCallback((projectId: string, book: BookProject["book"]) => {
    const nextProjects = replaceProjectBook(projectsRef.current, projectId, book);
    projectsRef.current = nextProjects;
    setProjects(nextProjects);
  }, []);

  const handleBookChange = useCallback(
    (book: BookProject["book"]) => {
      if (!activeProjectId) return;
      replaceBook(activeProjectId, book);
    },
    [activeProjectId, replaceBook]
  );

  const retryStartup = () => {
    const nextState = loadAppStartupState();
    if (nextState.error) {
      setStartupError(nextState.error);
      return;
    }
    projectsRef.current = nextState.projects;
    setProjects(nextState.projects);
    setActiveProjectIdState(nextState.activeProjectId);
    setStartupError(null);
  };

  if (startupError) {
    return (
      <main className="bookshelf-page" aria-label="Storage recovery">
        <header className="bookshelf-header">
          <div>
            <p>Local bookshelf</p>
            <h1>Storage unavailable</h1>
          </div>
          <button type="button" onClick={retryStartup}>
            Retry local storage
          </button>
        </header>
        <p className="panel-status error" role="alert">
          {startupError}
        </p>
        <p className="bookshelf-backup-note">Your books have not been loaded. Restore local storage access or free space, then retry.</p>
      </main>
    );
  }

  if (view === "editor" && activeProject) {
    return (
      <BookProvider key={activeProject.id} initialBook={activeProject.book} onBookChange={handleBookChange}>
        <WorkspaceLayout activeProjectId={activeProject.id} onBackToShelf={() => setView("bookshelf")} />
      </BookProvider>
    );
  }

  return (
    <BookshelfPage
      projects={projects}
      onCreate={handleCreate}
      onCreateFromManuscript={handleCreateFromManuscript}
      onManage={replaceMetadata}
      onWrite={openProject}
      onReplaceBook={replaceBook}
      onDuplicate={handleDuplicate}
      onDelete={handleDelete}
    />
  );
}
