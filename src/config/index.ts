import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

export type VectorDbProvider = 'qdrant' | 'pinecone';

function resolveVectorDbProvider(): VectorDbProvider {
  const configured = process.env.VECTOR_DB_PROVIDER?.trim().toLowerCase();
  if (configured === 'pinecone' || configured === 'qdrant') {
    return configured;
  }
  return process.env.PINECONE_API_KEY ? 'pinecone' : 'qdrant';
}

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads'),
  publicDir: path.resolve(process.cwd(), 'public'),
  auth: {
    enabled: process.env.AUTH_ENABLED !== 'false' && Boolean(process.env.AUTH_PASSWORD),
    password: process.env.AUTH_PASSWORD || '',
  },
  openai: {
    apiKey: process.env.OPENAI_API_KEY || '',
    chatModel: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
    embeddingModel: process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small',
  },
  vectorDb: {
    provider: resolveVectorDbProvider(),
  },
  qdrant: {
    url: process.env.QDRANT_URL || 'http://localhost:6002',
    collectionName: process.env.QDRANT_COLLECTION_NAME || 'rag_documents',
    apiKey: process.env.QDRANT_API_KEY || undefined,
  },
  pinecone: {
    apiKey: process.env.PINECONE_API_KEY || '',
    indexName: process.env.PINECONE_INDEX_NAME || 'rag-documents',
    namespace: process.env.PINECONE_NAMESPACE || undefined,
    cloud: (process.env.PINECONE_CLOUD || 'aws') as 'aws' | 'gcp' | 'azure',
    region: process.env.PINECONE_REGION || 'us-east-1',
    dimension: process.env.PINECONE_DIMENSION
      ? parseInt(process.env.PINECONE_DIMENSION, 10)
      : undefined,
  },
};
