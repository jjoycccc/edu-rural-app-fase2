export interface OfflinePolicy {
  media: {
    maxFileSizeBytes: number;
    maxTotalCacheBytes: number;
    maxFileSizeOnMeteredBytes: number;
    allowedExtensions: string[];
  };
  power: {
    minBatteryLevel: number; // 0..1
  };
  sync: {
    batchSize: number;
    maxRetries: number;
  };
}

const MB = 1024 * 1024;

/** Valores usados si config/offline-policy.xml no se puede leer o es inválido. */
export const DEFAULT_OFFLINE_POLICY: OfflinePolicy = {
  media: {
    maxFileSizeBytes: 25 * MB,
    maxTotalCacheBytes: 200 * MB,
    maxFileSizeOnMeteredBytes: 8 * MB,
    allowedExtensions: ['mp4', 'mp3', 'm4a'],
  },
  power: { minBatteryLevel: 0.2 },
  sync: { batchSize: 10, maxRetries: 5 },
};
