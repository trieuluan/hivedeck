import { createFileRoute } from '@tanstack/react-router';
import { ProjectMemoriesPage } from '@/pages/projects/ProjectMemoriesPage';

// ADR-048: full-pane Project Memory management route using the `$projectId_`
// suffix so `/projects/{id}` continues to resolve without collision.
export const Route = createFileRoute('/_app/projects/$projectId_/memories')({
  component: ProjectMemoriesPage,
});
