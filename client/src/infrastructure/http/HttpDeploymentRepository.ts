import type { DeploymentRepository } from '@/application/deployment/DeploymentRepository';
import type { DeploymentStatus } from '@/domain/deployment/DeploymentStatus';
import { httpClient, type HttpClient } from './httpClient';

export class HttpDeploymentRepository implements DeploymentRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  getStatus(): Promise<DeploymentStatus> {
    return this.client.get<DeploymentStatus>('/platform/deployment');
  }
}
