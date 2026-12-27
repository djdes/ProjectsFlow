import type {
  MilestoneKind,
  MilestoneProgress,
  MilestoneStatus,
  MilestoneWithProgress,
} from '@/domain/milestone/Milestone';
import type {
  CreateMilestoneInput,
  MilestoneRepository,
  UpdateMilestoneInput,
} from '@/application/milestone/MilestoneRepository';
import { httpClient } from './httpClient';

type MilestoneDto = {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  kind: MilestoneKind;
  status: MilestoneStatus;
  startDate: string | null;
  dueDate: string | null;
  isPublic: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  progress: MilestoneProgress;
};

function fromDto(dto: MilestoneDto): MilestoneWithProgress {
  return {
    id: dto.id,
    projectId: dto.projectId,
    title: dto.title,
    description: dto.description ?? null,
    kind: dto.kind,
    status: dto.status,
    startDate: dto.startDate ?? null,
    dueDate: dto.dueDate ?? null,
    isPublic: Boolean(dto.isPublic),
    sortOrder: dto.sortOrder,
    createdAt: new Date(dto.createdAt),
    updatedAt: new Date(dto.updatedAt),
    progress: dto.progress,
  };
}

export class HttpMilestoneRepository implements MilestoneRepository {
  constructor(private readonly client: typeof httpClient = httpClient) {}

  async list(projectId: string): Promise<MilestoneWithProgress[]> {
    const res = await this.client.get<{ milestones: MilestoneDto[] }>(
      `/projects/${projectId}/milestones`,
    );
    return res.milestones.map(fromDto);
  }

  async create(projectId: string, input: CreateMilestoneInput): Promise<MilestoneWithProgress> {
    const res = await this.client.post<{ milestone: MilestoneDto }>(
      `/projects/${projectId}/milestones`,
      input,
    );
    return fromDto(res.milestone);
  }

  async update(
    projectId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
  ): Promise<MilestoneWithProgress> {
    const res = await this.client.patch<{ milestone: MilestoneDto }>(
      `/projects/${projectId}/milestones/${milestoneId}`,
      input,
    );
    return fromDto(res.milestone);
  }

  async remove(projectId: string, milestoneId: string): Promise<void> {
    await this.client.delete<void>(`/projects/${projectId}/milestones/${milestoneId}`);
  }
}
