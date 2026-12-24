import {
  AllowancePolicy,
  ArchivedTripRecord,
  FileFolder,
  MemberDirectoryEntry,
  StorageUsageStats,
  StoredFileMeta,
  TripBundle,
} from '../../types/trip';
import { DEFAULT_ALLOWANCE_POLICIES } from '../../utils/allowanceCalc';
import { uid } from '../../utils/format';

const DB_NAME = 'tripflow_local_v1';
const DB_VERSION = 1;

const STORES = {
  TRIPS: 'trip_bundles',
  FILES: 'file_blobs',
  POLICIES: 'allowance_policies',
  DIRECTORY: 'member_directory',
  ARCHIVES: 'pc_archives',
  META: 'app_meta',
} as const;

interface StoredFileRow extends StoredFileMeta {
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.TRIPS)) {
        db.createObjectStore(STORES.TRIPS, { keyPath: 'trip.id' });
      }
      if (!db.objectStoreNames.contains(STORES.FILES)) {
        const fs = db.createObjectStore(STORES.FILES, { keyPath: 'id' });
        fs.createIndex('tripId', 'tripId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.POLICIES)) {
        db.createObjectStore(STORES.POLICIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.DIRECTORY)) {
        db.createObjectStore(STORES.DIRECTORY, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.ARCHIVES)) {
        db.createObjectStore(STORES.ARCHIVES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txPromise<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      })
  );
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await txPromise<{ key: string; value: T } | undefined>(STORES.META, 'readonly', (s) => s.get(key));
  return row?.value;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  await txPromise(STORES.META, 'readwrite', (s) => s.put({ key, value }));
}

function getLocalTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function listTripBundles(): Promise<TripBundle[]> {
  const items = await txPromise<TripBundle[]>(STORES.TRIPS, 'readonly', (s) => s.getAll());
  const today = getLocalTodayYmd();
  const rankBucket = (b: TripBundle): number => {
    if (b.trip.status === 'archived') return 2;
    const endOrStart = b.trip.endDate || b.trip.startDate || '';
    return endOrStart >= today ? 0 : 1; // 0: 진행중/다가오는 출장, 1: 지난 출장(정산 등), 2: 이관 완료
  };
  return items
    .map((b) => ({
      ...b,
      hotels: b.hotels || [],
      relatedDocs: b.relatedDocs || [],
    }))
    .sort((a, b) => {
      const ba = rankBucket(a);
      const bb = rankBucket(b);
      if (ba !== bb) return ba - bb;
      // 진행중/다가오는 출장은 출발일이 가장 임박한 순(오름차순), 지난 출장은 최근 다녀온 순(내림차순)
      if (ba === 0) {
        return (a.trip.startDate || '9999-99-99').localeCompare(b.trip.startDate || '9999-99-99');
      }
      return (b.trip.startDate || '').localeCompare(a.trip.startDate || '');
    });
}

export async function getTripBundle(tripId: string): Promise<TripBundle | undefined> {
  return txPromise<TripBundle | undefined>(STORES.TRIPS, 'readonly', (s) => s.get(tripId));
}

export async function saveTripBundle(bundle: TripBundle): Promise<void> {
  const updated: TripBundle = {
    ...bundle,
    trip: {
      ...bundle.trip,
      updatedAt: new Date().toISOString(),
    },
  };
  await txPromise(STORES.TRIPS, 'readwrite', (s) => s.put(updated));
}

export async function deleteTripBundle(tripId: string): Promise<void> {
  await deleteFilesForTrip(tripId);
  await txPromise(STORES.TRIPS, 'readwrite', (s) => s.delete(tripId));
}

export async function saveFileBlob(
  tripId: string,
  folder: FileFolder,
  fileName: string,
  blob: Blob,
  existingId?: string
): Promise<StoredFileMeta> {
  const meta: StoredFileMeta = {
    id: existingId || uid(),
    tripId,
    folder,
    fileName,
    mimeType: blob.type || 'application/octet-stream',
    sizeBytes: blob.size,
    createdAt: new Date().toISOString(),
  };
  const row: StoredFileRow = { ...meta, blob };
  await txPromise(STORES.FILES, 'readwrite', (s) => s.put(row));
  return meta;
}

export async function getFileBlob(fileId: string): Promise<StoredFileRow | undefined> {
  return txPromise<StoredFileRow | undefined>(STORES.FILES, 'readonly', (s) => s.get(fileId));
}

export async function listFilesForTrip(tripId: string): Promise<StoredFileRow[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.FILES, 'readonly');
    const idx = tx.objectStore(STORES.FILES).index('tripId');
    const req = idx.getAll(tripId);
    req.onsuccess = () => resolve(req.result as StoredFileRow[]);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

export async function deleteFileBlob(fileId: string): Promise<void> {
  await txPromise(STORES.FILES, 'readwrite', (s) => s.delete(fileId));
}

export async function deleteFilesForTrip(tripId: string): Promise<number> {
  const files = await listFilesForTrip(tripId);
  for (const f of files) {
    await deleteFileBlob(f.id);
  }
  return files.length;
}

export async function listAllowancePolicies(): Promise<AllowancePolicy[]> {
  const items = await txPromise<AllowancePolicy[]>(STORES.POLICIES, 'readonly', (s) => s.getAll());
  if (items.length === 0) {
    for (const p of DEFAULT_ALLOWANCE_POLICIES) {
      await txPromise(STORES.POLICIES, 'readwrite', (s) => s.put(p));
    }
    return DEFAULT_ALLOWANCE_POLICIES;
  }
  return items;
}

export async function saveAllowancePolicy(policy: AllowancePolicy): Promise<void> {
  await txPromise(STORES.POLICIES, 'readwrite', (s) => s.put(policy));
}

export async function deleteAllowancePolicy(id: string): Promise<void> {
  await txPromise(STORES.POLICIES, 'readwrite', (s) => s.delete(id));
}

export async function listMemberDirectory(): Promise<MemberDirectoryEntry[]> {
  return txPromise<MemberDirectoryEntry[]>(STORES.DIRECTORY, 'readonly', (s) => s.getAll());
}

export async function saveMemberDirectoryEntry(entry: MemberDirectoryEntry): Promise<void> {
  await txPromise(STORES.DIRECTORY, 'readwrite', (s) => s.put(entry));
}

export async function deleteMemberDirectoryEntry(id: string): Promise<void> {
  await txPromise(STORES.DIRECTORY, 'readwrite', (s) => s.delete(id));
}

// PC 아카이브 보관함 (로컬 보관용)
export async function listArchivedTrips(): Promise<ArchivedTripRecord[]> {
  const items = await txPromise<ArchivedTripRecord[]>(STORES.ARCHIVES, 'readonly', (s) => s.getAll());
  return items.sort((a, b) => (b.archivedAt || '').localeCompare(a.archivedAt || ''));
}

export async function saveArchivedTrip(record: ArchivedTripRecord): Promise<void> {
  await txPromise(STORES.ARCHIVES, 'readwrite', (s) => s.put(record));
}

export async function deleteArchivedTrip(id: string): Promise<void> {
  await txPromise(STORES.ARCHIVES, 'readwrite', (s) => s.delete(id));
}

export async function computeStorageUsage(): Promise<StorageUsageStats> {
  const bundles = await listTripBundles();
  const policies = await txPromise<AllowancePolicy[]>(STORES.POLICIES, 'readonly', (s) => s.getAll());
  const directory = await txPromise<MemberDirectoryEntry[]>(STORES.DIRECTORY, 'readonly', (s) => s.getAll());
  const files = await txPromise<StoredFileRow[]>(STORES.FILES, 'readonly', (s) => s.getAll());

  const jsonStr = JSON.stringify({ bundles, policies, directory });
  const dbBytes = new TextEncoder().encode(jsonStr).length;
  const storageBytes = files.reduce((sum, f) => sum + (f.sizeBytes || f.blob?.size || 0), 0);

  return {
    dbBytes,
    dbLimitBytes: 500 * 1024 * 1024, // Supabase Free 500MB
    storageBytes,
    storageLimitBytes: 1024 * 1024 * 1024, // Supabase Free 1GB
    fileCount: files.length,
    tripCount: bundles.length,
  };
}
