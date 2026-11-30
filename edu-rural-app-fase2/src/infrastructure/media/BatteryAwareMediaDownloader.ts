import * as Battery from 'expo-battery';
import * as FileSystem from 'expo-file-system/legacy';
import { Lesson } from '../../domain/entities/Lesson';
import {
  DEFAULT_OFFLINE_POLICY,
  OfflinePolicy,
} from '../../domain/entities/OfflinePolicy';
import { IMediaDownloaderPort, INetworkPort } from '../../domain/ports/HardwarePorts';
import { ILessonRepository } from '../../domain/repositories/ILessonRepository';

interface QueueEntry {
  lessonId: string;
  remoteUrl: string;
}

const MEDIA_DIR = `${FileSystem.documentDirectory}lessons_media/`;

export class BatteryAwareMediaDownloader implements IMediaDownloaderPort {
  private queue: QueueEntry[] = [];
  private isProcessing = false;
  private activeDownload: FileSystem.DownloadResumable | null = null;

  constructor(
    private readonly lessonRepo: ILessonRepository,
    private readonly networkPort: INetworkPort,
    private readonly policy: OfflinePolicy = DEFAULT_OFFLINE_POLICY
  ) {}

  async enqueueDeferredDownload(lessonId: string, remoteUrl: string): Promise<void> {
    const alreadyQueued = this.queue.some((item) => item.lessonId === lessonId);
    if (!alreadyQueued) {
      this.queue.push({ lessonId, remoteUrl });
      await this.lessonRepo.updateMediaStatus(lessonId, null, 'QUEUED');
    }

    // Inicia el procesamiento asíncrono controlado sin bloquear el hilo de UI
    void this.processNextInQueue();
  }

  async pauseAllDownloads(): Promise<void> {
    this.queue = [];
    if (this.activeDownload) {
      try {
        await this.activeDownload.pauseAsync();
      } catch {
        // Ignorar si ya había finalizado o perdido conexión
      } finally {
        this.activeDownload = null;
        this.isProcessing = false;
      }
    }
  }

  private async processNextInQueue(): Promise<void> {
    if (this.isProcessing || this.queue.length === 0) return;

    // 1. Verificar restricciones de batería y red antes de consumir radio celular
    const canRun = await this.hasOptimalConditions();
    if (!canRun) {
      // Mantiene los elementos en estado QUEUED para reintentar luego
      return;
    }

    // 2. Elegir el primer elemento que cumpla la política (peso, extensión, red limitada)
    this.isProcessing = true;
    let current: QueueEntry | null = null;
    let continueQueue = true;
    try {
      current = await this.pickNextEligible();
      if (!current) {
        // Nada descargable ahora (p. ej. archivos pesados en red limitada):
        // no se reintenta en bucle; se reanuda con el próximo enqueue.
        continueQueue = false;
        return;
      }

      await this.ensureMediaDirectory();
      await this.lessonRepo.updateMediaStatus(current.lessonId, null, 'DOWNLOADING');

      const extension = this.extractExtension(current.remoteUrl);
      const localTargetUri = `${MEDIA_DIR}${current.lessonId}.${extension}`;

      this.activeDownload = FileSystem.createDownloadResumable(
        current.remoteUrl,
        localTargetUri,
        {}
      );

      const result = await this.activeDownload.downloadAsync();

      if (result && result.status >= 200 && result.status < 300) {
        // El peso anunciado puede ser inexacto: se verifica el archivo real
        const info = await FileSystem.getInfoAsync(result.uri);
        const realSize = info.exists ? info.size : 0;
        if (realSize > this.policy.media.maxFileSizeBytes) {
          await FileSystem.deleteAsync(result.uri, { idempotent: true });
          await this.lessonRepo.updateMediaStatus(current.lessonId, null, 'BLOCKED_BY_POLICY');
        } else {
          await this.lessonRepo.updateMediaStatus(current.lessonId, result.uri, 'READY');
        }
      } else {
        await this.lessonRepo.updateMediaStatus(current.lessonId, null, 'FAILED');
      }
    } catch {
      // Ante caída de red 2G/3G, marcamos FAILED para reintentar cuando vuelva la señal
      if (current) {
        await this.lessonRepo.updateMediaStatus(current.lessonId, null, 'FAILED');
      }
    } finally {
      this.activeDownload = null;
      this.isProcessing = false;
      // Continuar secuencialmente con el siguiente archivo
      if (continueQueue) void this.processNextInQueue();
    }
  }

  /**
   * Recorre la cola y devuelve el primer elemento descargable ahora.
   * - Extensión no permitida o peso sobre el límite: BLOCKED_BY_POLICY (no se reintenta).
   * - Red lenta/limitada y archivo pesado: se deja en cola para una red mejor.
   * - Caché llena: libera las lecciones más antiguas hasta que quepa.
   */
  private async pickNextEligible(): Promise<QueueEntry | null> {
    const net = await this.networkPort.getCurrentStatus();
    const { media } = this.policy;

    for (const entry of [...this.queue]) {
      const lesson = await this.lessonRepo.getLessonById(entry.lessonId);
      const extension = this.extractExtension(entry.remoteUrl).toLowerCase();
      const size = lesson?.mediaSizeBytes ?? 0; // 0 = peso desconocido

      if (
        !lesson ||
        !media.allowedExtensions.includes(extension) ||
        size > media.maxFileSizeBytes ||
        size > media.maxTotalCacheBytes
      ) {
        this.removeFromQueue(entry.lessonId);
        if (lesson) {
          await this.lessonRepo.updateMediaStatus(entry.lessonId, null, 'BLOCKED_BY_POLICY');
        }
        continue;
      }

      if (net.isSlowOrMetered && size > media.maxFileSizeOnMeteredBytes) {
        continue; // sigue QUEUED hasta que haya una red mejor
      }

      await this.freeCacheSpaceFor(size, entry.lessonId);
      this.removeFromQueue(entry.lessonId);
      return entry;
    }
    return null;
  }

  private removeFromQueue(lessonId: string): void {
    this.queue = this.queue.filter((item) => item.lessonId !== lessonId);
  }

  /** Mantiene la caché multimedia por debajo de maxTotalCacheBytes (la más antigua sale primero). */
  private async freeCacheSpaceFor(incomingBytes: number, excludeLessonId: string): Promise<void> {
    const lessons = await this.lessonRepo.getLocalLessons();
    const cached = lessons
      .filter(
        (l: Lesson) =>
          l.downloadStatus === 'READY' && l.localMediaUri && l.id !== excludeLessonId
      )
      .sort((a, b) => a.updatedAt - b.updatedAt);

    let used = cached.reduce((sum, l) => sum + l.mediaSizeBytes, 0);
    for (const old of cached) {
      if (used + incomingBytes <= this.policy.media.maxTotalCacheBytes) break;
      await FileSystem.deleteAsync(old.localMediaUri!, { idempotent: true });
      await this.lessonRepo.updateMediaStatus(old.id, null, 'NOT_DOWNLOADED');
      used -= old.mediaSizeBytes;
    }
  }

  private async hasOptimalConditions(): Promise<boolean> {
    const net = await this.networkPort.getCurrentStatus();
    if (!net.isConnected) return false;

    const [batteryLevel, batteryState] = await Promise.all([
      Battery.getBatteryLevelAsync(),
      Battery.getBatteryStateAsync(),
    ]);

    const isCharging =
      batteryState === Battery.BatteryState.CHARGING ||
      batteryState === Battery.BatteryState.FULL;

    // batteryLevel devuelve -1 en emuladores sin batería simulada
    if (batteryLevel >= 0 && batteryLevel < this.policy.power.minBatteryLevel && !isCharging) {
      return false;
    }

    return true;
  }

  private async ensureMediaDirectory(): Promise<void> {
    const info = await FileSystem.getInfoAsync(MEDIA_DIR);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(MEDIA_DIR, { intermediates: true });
    }
  }

  private extractExtension(url: string): string {
    const cleanUrl = url.split('?')[0];
    const parts = cleanUrl.split('.');
    return parts.length > 1 ? parts.pop()! : 'mp4';
  }
}
