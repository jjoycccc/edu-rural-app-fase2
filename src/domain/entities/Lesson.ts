export type DownloadStatus =
  | 'NOT_DOWNLOADED'
  | 'QUEUED'
  | 'DOWNLOADING'
  | 'READY'
  | 'FAILED'
  | 'BLOCKED_BY_POLICY'; // excede los límites de config/offline-policy.xml

export interface Lesson {
  id: string;
  title: string;
  subject: string;
  summaryText: string;          // Disponible siempre offline
  remoteMediaUrl: string;       // URL del audio/video comprimido
  localMediaUri: string | null; // Ruta en la caché local persistente
  mediaSizeBytes: number;
  downloadStatus: DownloadStatus;
  updatedAt: number;
}