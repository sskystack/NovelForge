export function importTask<T>(owner: string, update?: { value: T | null }): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("novelforge-import-tasks", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("manuscripts");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const transaction = db.transaction("manuscripts", update ? "readwrite" : "readonly");
      const store = transaction.objectStore("manuscripts");
      const operation = !update ? store.get(owner)
        : update.value === null ? store.delete(owner)
        : store.put(update.value, owner);
      transaction.oncomplete = () => {
        db.close();
        resolve(operation.result);
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}
