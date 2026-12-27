import type {
  ProjectCodeFile,
  ProjectCodeRepository,
  ProjectCodeTree,
  SaveProjectCodeFileInput,
  SaveProjectCodeFileResult,
} from '@/application/project-code/ProjectCodeRepository';
import { httpClient, type HttpClient } from './httpClient';

export class HttpProjectCodeRepository implements ProjectCodeRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  getTree(projectId: string): Promise<ProjectCodeTree> {
    return this.client.get(`/projects/${encodeURIComponent(projectId)}/repository/tree`);
  }

  getFile(projectId: string, path: string): Promise<ProjectCodeFile> {
    return this.client.get(
      `/projects/${encodeURIComponent(projectId)}/repository/file?path=${encodeURIComponent(path)}`,
    );
  }

  saveFile(projectId: string, input: SaveProjectCodeFileInput): Promise<SaveProjectCodeFileResult> {
    return this.client.put(`/projects/${encodeURIComponent(projectId)}/repository/file`, input);
  }
}
