import type {
  ApplyIdeaPlanResult,
  IdeaPlanNode,
  IdeaPlanResult,
} from '@/domain/ai-planner/IdeaPlan';

export type PlanIdeaRequest = {
  readonly ideaText: string;
  readonly contextNotes?: string;
  readonly voiceTranscript?: string;
  readonly maxTasks?: number;
};

export type ApplyIdeaPlanRequest = {
  readonly summary?: string;
  readonly nodes: readonly IdeaPlanNode[];
  readonly autoStartRoots: boolean;
};

export type VoiceTranscriptionStatus = {
  readonly enabled: boolean;
};

export type IdeaPlannerRepository = {
  planIdea(projectId: string, input: PlanIdeaRequest): Promise<IdeaPlanResult>;
  applyPlan(projectId: string, input: ApplyIdeaPlanRequest): Promise<ApplyIdeaPlanResult>;
  getVoiceStatus(): Promise<VoiceTranscriptionStatus>;
  transcribeVoice(audio: Blob, filename: string): Promise<string>;
};
