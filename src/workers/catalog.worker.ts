import { createIndexedDbDriver } from '@/storage/indexed-db'
import { createCatalogEngine } from './catalog-engine'
import type { CatalogRequest, Numbered } from './protocol'

const handle = createCatalogEngine((answer) => self.postMessage(answer), createIndexedDbDriver(() => self.indexedDB))

self.onmessage = (event: MessageEvent<Numbered<CatalogRequest>>) => { void handle(event.data) }
