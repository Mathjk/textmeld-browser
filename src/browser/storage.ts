type Store = 'drafts' | 'fonts' | 'sessions'
const connections = new Map<string, Promise<IDBDatabase>>()

// Both names are used by version 1.4. Keep small per-project inputs separate
// from the source and pixel data so that typing never copies an entire image.
function database(name: Store) {
  const editor = name === 'sessions'
  const key = editor ? 'textmeld-browser-editor' : 'textmeld-browser-files-v1'
  let connection = connections.get(key)
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(key, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('drafts')
        if (!editor) request.result.createObjectStore('fonts')
      }
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close()
          connections.delete(key)
        }
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
    }).catch((error) => { connections.delete(key); throw error })
    connections.set(key, connection)
  }
  return connection
}

async function transaction(name: Store, mode: IDBTransactionMode = 'readonly') {
  const db = await database(name)
  const store = name === 'sessions' ? 'drafts' : name
  return db.transaction(store, mode).objectStore(store)
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function read<T>(name: Store, key: string): Promise<T | undefined> {
  return result((await transaction(name)).get(key))
}

export async function list<T>(name: Store): Promise<T[]> {
  return result((await transaction(name)).getAll())
}

export async function keys(name: Store) {
  return result((await transaction(name)).getAllKeys())
}

// Project one record at a time. Drafts can each contain many large masks.
export async function summaries<T, U>(name: Store, project: (record: T) => U): Promise<U[]> {
  const request = (await transaction(name)).openCursor()
  return new Promise((resolve, reject) => {
    const items: U[] = []
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return resolve(items)
      try {
        items.push(project(cursor.value))
        cursor.continue()
      } catch (error) { reject(error) }
    }
    request.onerror = () => reject(request.error)
  })
}

export async function change<T>(name: Store, key: string, update: (current?: T) => T | undefined) {
  const store = await transaction(name, 'readwrite')
  return new Promise<void>((resolve, reject) => {
    const transaction = store.transaction
    const query = store.get(key)
    let failure: unknown
    query.onsuccess = () => {
      try {
        const next = update(query.result)
        if (next === undefined) store.delete(key)
        else store.put(next, key)
      } catch (error) {
        failure = error
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('浏览器存储写入失败。'))
  })
}
