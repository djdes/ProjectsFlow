export class TimeEntryNotFoundError extends Error {
  constructor() {
    super('Запись времени не найдена');
    this.name = 'TimeEntryNotFoundError';
  }
}

export class TimeEntryValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeEntryValidationError';
  }
}

export class TimeEntryForbiddenError extends Error {
  constructor(message = 'Недостаточно прав для действия с записью времени') {
    super(message);
    this.name = 'TimeEntryForbiddenError';
  }
}

export class TimeEntryAlreadyStoppedError extends Error {
  constructor() {
    super('Таймер уже остановлен');
    this.name = 'TimeEntryAlreadyStoppedError';
  }
}
