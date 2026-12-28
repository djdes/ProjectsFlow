export class IntakeFormNotFoundError extends Error {
  constructor(identifier?: string) {
    super(identifier ? `Форма обращений «${identifier}» не найдена` : 'Форма обращений не найдена');
    this.name = 'IntakeFormNotFoundError';
  }
}

export class IntakeSlugInvalidError extends Error {
  constructor(message = 'Адрес формы должен содержать 3–80 латинских букв, цифр или дефисов') {
    super(message);
    this.name = 'IntakeSlugInvalidError';
  }
}

export class IntakeSlugTakenError extends Error {
  constructor(slug: string) {
    super(`Адрес «${slug}» уже используется другой формой`);
    this.name = 'IntakeSlugTakenError';
  }
}

export class IntakeTitleEmptyError extends Error {
  constructor() {
    super('Укажите название формы');
    this.name = 'IntakeTitleEmptyError';
  }
}

export class IntakeSpamDetectedError extends Error {
  constructor() {
    super('Отправка отклонена проверкой защиты от спама');
    this.name = 'IntakeSpamDetectedError';
  }
}

export class IntakeSubmissionInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IntakeSubmissionInvalidError';
  }
}

export class IntakeAttachmentInvalidError extends Error {
  constructor(
    public readonly reason: 'too_many' | 'too_large' | 'unsupported_type',
    message: string,
  ) {
    super(message);
    this.name = 'IntakeAttachmentInvalidError';
  }
}
