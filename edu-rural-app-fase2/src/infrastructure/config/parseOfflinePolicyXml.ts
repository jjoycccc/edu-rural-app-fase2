import { OfflinePolicy } from '../../domain/entities/OfflinePolicy';

const MB = 1024 * 1024;

function readTag(xml: string, tag: string): string {
  const match = new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`).exec(xml);
  if (!match) throw new Error(`Falta la etiqueta <${tag}> en offline-policy.xml`);
  return match[1];
}

function readNumber(xml: string, tag: string, min: number, max: number): number {
  const value = Number(readTag(xml, tag));
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`<${tag}> debe estar entre ${min} y ${max}`);
  }
  return value;
}

/**
 * Convierte el XML de restricciones en una OfflinePolicy validada.
 * Lanza un Error si falta una etiqueta o un valor está fuera de rango;
 * quien llama decide el respaldo (ver OfflinePolicyLoader).
 */
export function parseOfflinePolicyXml(rawXml: string): OfflinePolicy {
  const xml = rawXml.replace(/<!--[\s\S]*?-->/g, '');

  const extensions = readTag(xml, 'allowedExtensions')
    .split(',')
    .map((ext) => ext.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
  if (extensions.length === 0) {
    throw new Error('<allowedExtensions> no puede estar vacía');
  }

  const maxFileMB = readNumber(xml, 'maxFileSizeMB', 0.1, 2048);
  const maxCacheMB = readNumber(xml, 'maxTotalCacheMB', 1, 51200);
  if (maxFileMB > maxCacheMB) {
    throw new Error('<maxFileSizeMB> no puede superar <maxTotalCacheMB>');
  }

  return {
    media: {
      maxFileSizeBytes: Math.round(maxFileMB * MB),
      maxTotalCacheBytes: Math.round(maxCacheMB * MB),
      maxFileSizeOnMeteredBytes: Math.round(
        readNumber(xml, 'maxFileSizeOnMeteredMB', 0.1, 2048) * MB
      ),
      allowedExtensions: extensions,
    },
    power: {
      minBatteryLevel: readNumber(xml, 'minBatteryPercent', 0, 100) / 100,
    },
    sync: {
      batchSize: Math.round(readNumber(xml, 'batchSize', 1, 100)),
      maxRetries: Math.round(readNumber(xml, 'maxRetries', 1, 20)),
    },
  };
}
