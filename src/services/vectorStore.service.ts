import { VectorStore } from '@langchain/core/vectorstores';
import { OpenAIEmbeddings } from '@langchain/openai';
import { PineconeStore } from '@langchain/pinecone';
import { QdrantVectorStore } from '@langchain/qdrant';
import { Pinecone } from '@pinecone-database/pinecone';
import { QdrantClient } from '@qdrant/js-client-rest';
import { config, VectorDbProvider } from '../config';

const KNOWN_EMBEDDING_DIMENSIONS: Record<string, number> = {
  'text-embedding-3-small': 1536,
  'text-embedding-3-large': 3072,
  'text-embedding-ada-002': 1536,
};

const readyPineconeIndexes = new Set<string>();

export interface VectorStoreHandle {
  provider: VectorDbProvider;
  vectorStore: VectorStore;
}

export interface VectorStoreOptions {
  ensureExists?: boolean;
  provider?: VectorDbProvider;
}

/**
 * Create the shared OpenAIEmbeddings instance used for ingestion and retrieval.
 */
export function createEmbeddings(): OpenAIEmbeddings {
  return new OpenAIEmbeddings({
    model: config.openai.embeddingModel,
    apiKey: config.openai.apiKey,
  });
}

async function resolveEmbeddingDimension(embeddings: OpenAIEmbeddings): Promise<number> {
  if (config.pinecone.dimension && Number.isFinite(config.pinecone.dimension)) {
    return config.pinecone.dimension;
  }

  const known = KNOWN_EMBEDDING_DIMENSIONS[config.openai.embeddingModel];
  if (known) {
    return known;
  }

  const probe = await embeddings.embedQuery('dimension probe');
  return probe.length;
}

async function ensurePineconeIndex(
  client: Pinecone,
  indexName: string,
  embeddings: OpenAIEmbeddings
): Promise<void> {
  if (readyPineconeIndexes.has(indexName)) {
    return;
  }

  if (!/^[a-z0-9-]+$/.test(indexName)) {
    throw new Error(
      `Invalid PINECONE_INDEX_NAME "${indexName}". Use only lowercase letters, numbers, and hyphens.`
    );
  }

  const existing = await client.listIndexes();
  const exists = existing.indexes?.some((idx) => idx.name === indexName) ?? false;

  if (!exists) {
    const dimension = await resolveEmbeddingDimension(embeddings);
    console.log(
      `[Pinecone] Creating serverless index "${indexName}" (${config.pinecone.cloud}/${config.pinecone.region}, dim=${dimension})...`
    );
    await client.createIndex({
      name: indexName,
      dimension,
      metric: 'cosine',
      spec: {
        serverless: {
          cloud: config.pinecone.cloud,
          region: config.pinecone.region,
        },
      },
      waitUntilReady: true,
      suppressConflicts: true,
    });
  }

  readyPineconeIndexes.add(indexName);
}

function createQdrantClient(): QdrantClient {
  return new QdrantClient({
    url: config.qdrant.url,
    apiKey: config.qdrant.apiKey,
    checkCompatibility: false,
  });
}

function createPineconeClient(): Pinecone {
  if (!config.pinecone.apiKey) {
    throw new Error('PINECONE_API_KEY is not configured.');
  }
  return new Pinecone({ apiKey: config.pinecone.apiKey });
}

async function createQdrantStore(
  embeddings: OpenAIEmbeddings,
  ensureExists: boolean
): Promise<VectorStore> {
  const client = createQdrantClient();

  const vectorStore = new QdrantVectorStore(embeddings, {
    client,
    collectionName: config.qdrant.collectionName,
  });

  if (ensureExists) {
    await vectorStore.ensureCollection();
  }

  return vectorStore;
}

async function createPineconeStore(
  embeddings: OpenAIEmbeddings,
  ensureExists: boolean
): Promise<VectorStore> {
  const client = createPineconeClient();
  const indexName = config.pinecone.indexName;

  if (ensureExists) {
    await ensurePineconeIndex(client, indexName, embeddings);
  }

  const pineconeIndex = client.index(indexName);
  return PineconeStore.fromExistingIndex(embeddings, {
    pineconeIndex,
    namespace: config.pinecone.namespace,
  });
}

async function clearQdrantStore(): Promise<void> {
  const client = createQdrantClient();
  const { collections } = await client.getCollections();
  const exists = collections.some((c) => c.name === config.qdrant.collectionName);
  if (!exists) return;

  await client.delete(config.qdrant.collectionName, {
    wait: true,
    filter: {},
  });
}

async function clearPineconeStore(): Promise<void> {
  const client = createPineconeClient();
  const indexName = config.pinecone.indexName;
  const existing = await client.listIndexes();
  const exists = existing.indexes?.some((idx) => idx.name === indexName) ?? false;
  if (!exists) return;

  const pineconeIndex = client.index(indexName);
  const target = config.pinecone.namespace
    ? pineconeIndex.namespace(config.pinecone.namespace)
    : pineconeIndex;

  try {
    await target.deleteAll();
  } catch (err: any) {
    // Ignore 404 when the target namespace does not exist yet
    if (err?.status !== 404 && !String(err?.message || '').includes('404')) {
      throw err;
    }
  }
}

const VECTOR_STORE_CLEARERS: Record<VectorDbProvider, () => Promise<void>> = {
  qdrant: clearQdrantStore,
  pinecone: clearPineconeStore,
};

const VECTOR_STORE_FACTORIES: Record<
  VectorDbProvider,
  (embeddings: OpenAIEmbeddings, ensureExists: boolean) => Promise<VectorStore>
> = {
  qdrant: createQdrantStore,
  pinecone: createPineconeStore,
};

/**
 * Initialize and return the configured vector store (Qdrant or Pinecone).
 */
export async function getVectorStore(
  options: VectorStoreOptions = {}
): Promise<VectorStoreHandle> {
  const provider = options.provider ?? config.vectorDb.provider;
  const ensureExists = options.ensureExists ?? false;
  const embeddings = createEmbeddings();
  const vectorStore = await VECTOR_STORE_FACTORIES[provider](embeddings, ensureExists);

  return { provider, vectorStore };
}

/**
 * Remove all existing vectors from the configured vector store (Qdrant or Pinecone).
 */
export async function clearVectorStore(
  options: Pick<VectorStoreOptions, 'provider'> = {}
): Promise<void> {
  const provider = options.provider ?? config.vectorDb.provider;
  await VECTOR_STORE_CLEARERS[provider]();
}
