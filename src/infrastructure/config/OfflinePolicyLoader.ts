import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import {
  DEFAULT_OFFLINE_POLICY,
  OfflinePolicy,
} from '../../domain/entities/OfflinePolicy';
import { parseOfflinePolicyXml } from './parseOfflinePolicyXml';

/**
 * Lee config/offline-policy.xml (empaquetado como asset) y lo valida.
 * Ante cualquier fallo devuelve los valores por defecto: la app nunca
 * debe quedarse sin restricciones ni dejar de iniciar por un XML dañado.
 */
export async function loadOfflinePolicy(): Promise<OfflinePolicy> {
  try {
    const asset = Asset.fromModule(
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../../../config/offline-policy.xml') as number
    );
    await asset.downloadAsync();
    const uri = asset.localUri ?? asset.uri;
    const xml = await FileSystem.readAsStringAsync(uri);
    return parseOfflinePolicyXml(xml);
  } catch (error) {
    console.warn('offline-policy.xml no disponible; se usan valores por defecto.', error);
    return DEFAULT_OFFLINE_POLICY;
  }
}
