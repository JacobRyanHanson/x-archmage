/**
 * Loads the catalog off the main thread: the download, the JSON, the rows made into cards and the search index. On
 * any message, sends the cards back in chunks, then `done` (or `error`).
 */
import { catalogChunks, fetchCatalog, type CatalogMessage } from './catalogData';

const send = (message: CatalogMessage, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });

self.onmessage = async () => {
  try {
    const data = await fetchCatalog();
    for (const chunk of catalogChunks(data)) send({ type: 'chunk', chunk }, [chunk.refs.buffer]);
    send({ type: 'done', version: data.version });
  } catch (error) {
    send({ type: 'error', error: String(error) });
  }
};
