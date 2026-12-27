// Доменные ошибки расширенной приёмки («Принять и смержить PR»).

export class ApprovalPrNotFoundError extends Error {
  constructor(public readonly prNumber?: number) {
    super(
      prNumber !== undefined
        ? `Pull Request #${prNumber} не найден в репозитории проекта`
        : 'К задаче не привязан Pull Request',
    );
    this.name = 'ApprovalPrNotFoundError';
  }
}

export class ApprovalPrAlreadyClosedError extends Error {
  constructor(public readonly prNumber: number) {
    super(`PR #${prNumber} уже закрыт без слияния`);
    this.name = 'ApprovalPrAlreadyClosedError';
  }
}

export class ApprovalPrMergeConflictError extends Error {
  constructor(
    public readonly prNumber: number,
    public readonly reason: string,
  ) {
    super(`Не удалось смержить PR #${prNumber}: ${reason}`);
    this.name = 'ApprovalPrMergeConflictError';
  }
}
