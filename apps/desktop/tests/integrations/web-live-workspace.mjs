/** Read persisted product state without exporting credentials or browser storage. */
export async function readBrowserWorkspace(page) {
  return page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('tylina-workspaces');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const read = (store, key) => new Promise((resolve, reject) => {
        const request = database.transaction(store).objectStore(store).get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const session = await read('session', 'current');
      if (!session) return null;
      return (await read('workspaces', session.currentWorkspace.workspaceRootPath))?.workspace ?? null;
    } finally { database.close(); }
  });
}
