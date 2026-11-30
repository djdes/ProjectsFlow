import type { Project } from "@/domain/project/Project";
import type { ProjectMember } from "@/domain/project/ProjectMembership";
import type { ProjectAnalytics } from "@/domain/project/ProjectAnalytics";
import type {
  AppBackendDashboard,
  AppDashboardSettings,
  ProjectSite,
} from "@/application/project/ProjectRepository";

export type DashboardContentProps = {
  readonly project: Project;
  readonly dashboard: AppBackendDashboard;
  readonly site: ProjectSite | null;
  readonly analytics: ProjectAnalytics | null;
  readonly dashboardSettings: AppDashboardSettings;
  readonly members: readonly ProjectMember[];
  readonly canEdit: boolean;
  readonly onOpenPreview: () => void;
  readonly onOpenAutomation: () => void;
  readonly onProjectUpdated: (project: Project) => void;
  readonly onDashboardSettingsUpdated: (settings: AppDashboardSettings) => void;
  readonly onRefresh: () => void;
  readonly onToggleFavorite: (favorite: boolean) => Promise<void>;
};
