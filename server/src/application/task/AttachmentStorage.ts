import type { Readable } from 'node:stream';

// Port для хранилища бинарей-аттачей. Сейчас имплементируется через FS,
// в будущем можно подменить на S3/R2 — ничего не меняя в use-case'ах.

export type StoreInput = {
  readonly storageKey: string;
  readonly data: Buffer;
  readonly mimeType: string;
};

export type ReadResult = {
  readonly data: Buffer;
  readonly mimeType: string;
};

export type StatResult = {
  readonly sizeBytes: number;
};

export type StreamRange = {
  readonly start: number;
  readonly end: number;
};

export interface AttachmentStorage {
  put(input: StoreInput): Promise<void>;
  read(storageKey: string): Promise<ReadResult | null>;
  stat?(storageKey: string): Promise<StatResult | null>;
  openStream?(storageKey: string, range?: StreamRange): Readable;
  delete(storageKey: string): Promise<void>;
}
