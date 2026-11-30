import type { TelegramDraftAttachment } from '../TelegramTaskDraftRepository.js';
import type { TelegramAttachmentKind, TelegramMessage, TelegramUpdate } from './types.js';

export function extensionForMime(mimeType: string): string {
  const normalized = mimeType.split(';', 1)[0]?.trim().toLowerCase();
  switch (normalized) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    case 'video/mp4':
    case 'audio/mp4':
      return 'mp4';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/ogg':
      return 'ogg';
    default:
      return '';
  }
}

export function fallbackFilename(
  kind: TelegramAttachmentKind,
  messageId: number,
  mimeType: string,
): string {
  const ext = extensionForMime(mimeType);
  return `telegram-${kind}-${messageId}${ext ? `.${ext}` : ''}`;
}

export function largestPhoto(
  photos: NonNullable<NonNullable<TelegramUpdate['message']>['photo']> | undefined,
  messageId: number,
): TelegramDraftAttachment | null {
  if (!photos?.length) return null;
  const best = [...photos].sort((a, b) => {
    const sizeDiff = (b.file_size ?? 0) - (a.file_size ?? 0);
    return sizeDiff !== 0 ? sizeDiff : b.width * b.height - a.width * a.height;
  })[0];
  return best
    ? {
        key: best.file_unique_id ?? best.file_id,
        kind: 'photo',
        fileId: best.file_id,
        fileUniqueId: best.file_unique_id ?? null,
        filename: fallbackFilename('photo', messageId, 'image/jpeg'),
        mimeType: 'image/jpeg',
        width: best.width,
        height: best.height,
        duration: null,
        fileSize: best.file_size ?? null,
        targetSegmentIndexes: [],
      }
    : null;
}

export function messageAttachments(msg: TelegramMessage): TelegramDraftAttachment[] {
  const out: TelegramDraftAttachment[] = [];
  const seen = new Set<string>();
  const add = (attachment: TelegramDraftAttachment | null): void => {
    if (!attachment) return;
    const key = attachment.fileUniqueId ?? attachment.fileId;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(attachment);
  };

  add(largestPhoto(msg.photo, msg.message_id));

  const addFile = (
    kind: TelegramAttachmentKind,
    file: {
      readonly file_id: string;
      readonly file_unique_id?: string;
      readonly file_name?: string;
      readonly mime_type?: string;
      readonly file_size?: number;
      readonly width?: number;
      readonly height?: number;
      readonly duration?: number;
    } | undefined,
    fallbackMimeType: string,
  ): void => {
    if (!file) return;
    const mimeType = file.mime_type?.trim() || fallbackMimeType;
    add({
      key: file.file_unique_id ?? file.file_id,
      kind,
      fileId: file.file_id,
      fileUniqueId: file.file_unique_id ?? null,
      filename: file.file_name?.trim() || fallbackFilename(kind, msg.message_id, mimeType),
      mimeType,
      fileSize: file.file_size ?? null,
      width: file.width ?? null,
      height: file.height ?? null,
      duration: file.duration ?? null,
      targetSegmentIndexes: [],
    });
  };

  // Telegram also exposes an animation as `document` for backwards compatibility. Add the
  // richer animation field first and deduplicate by file_unique_id/file_id.
  addFile('animation', msg.animation, msg.animation?.file_name?.toLowerCase().endsWith('.gif')
    ? 'image/gif'
    : 'video/mp4');
  addFile('video', msg.video, 'video/mp4');
  addFile('audio', msg.audio, 'audio/mpeg');
  addFile('voice', msg.voice, 'audio/ogg');
  if (msg.video_note) {
    add({
      key: msg.video_note.file_unique_id ?? msg.video_note.file_id,
      kind: 'video_note',
      fileId: msg.video_note.file_id,
      fileUniqueId: msg.video_note.file_unique_id ?? null,
      filename: fallbackFilename('video_note', msg.message_id, 'video/mp4'),
      mimeType: 'video/mp4',
      fileSize: msg.video_note.file_size ?? null,
      width: msg.video_note.length,
      height: msg.video_note.length,
      duration: msg.video_note.duration,
      targetSegmentIndexes: [],
    });
  }
  addFile('document', msg.document, 'application/octet-stream');
  return out;
}

export function neutralMediaText(attachments: readonly TelegramDraftAttachment[]): string {
  if (attachments.length !== 1) return 'Файлы из Telegram';
  switch (attachments[0]?.kind) {
    case 'photo':
      return 'Фото из Telegram';
    case 'video':
    case 'video_note':
      return 'Видео из Telegram';
    case 'audio':
    case 'voice':
      return 'Аудио из Telegram';
    case 'animation':
      return 'Анимация из Telegram';
    default:
      return 'Файл из Telegram';
  }
}
